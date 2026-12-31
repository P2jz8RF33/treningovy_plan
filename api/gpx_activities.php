<?php
/**
 * API – GPX/TCX aktivity (tabulka gpx_activities).
 *
 * Vlastní, na plánovači nezávislá data: nic se nepropisuje do
 * day_trainings ani day_training_items (GPX import je izolovaný).
 *
 * GET    ?month=YYYY-MM ... aktivity měsíce (kalendář „GPX data“)
 * GET    ?from=Y-m-d&to=Y-m-d ... aktivity v rozsahu (oba parametry najednou)
 * GET    ?id=N ... detail včetně raw_analysis_json a `points` (body trasy)
 * GET    ?points=1 ... k seznamu aktivit přidá `points` (body tras pro mapu,
 *                      podvzorkované na ACTIVITY_MAP_POINTS bodů na aktivitu)
 * GET    (bez parametrů) ... posledních 500 aktivit
 * POST              ... nová aktivita (JSON, volitelně `track_points`)
 * PUT    ?id=N      ... úprava aktivity (JSON, nahrazuje celý záznam;
 *                      `track_points` nahradí body trasy, chybí = beze změny)
 * DELETE ?id=N      ... soft delete (is_deleted = 1)
 *
 * Vše je vázané na current_user_id(): cizí aktivita se chová jako 404.
 *
 * Body trasy (fáze 23) chodí z modalu jako `track_points` a ukládají se do
 * tabulky gpx_activity_points – jedna aktivita = jeden až MAX bodů.
 * Přijímají se dvě podoby:
 *   - string „lat,lon[,ele];lat,lon[,ele];…“ – tak to posílá web (fáze 24),
 *   - pole [[lat, lon, ele], …] – původní formát, zůstává kvůli kompatibilitě.
 *
 * Proč string: produkční Apache/WAF (mod_security) rozpadá JSON tělo na
 * jednotlivé argumenty a request s víc než ~1000 z nich odmítne rovnou
 * (HTML „400 Bad Request“ od Apache, PHP se vůbec nespustí). 1080 bodů jako
 * pole polí = 3240 argumentů → 400, zatímco stejná data v jednom řetězci
 * (i 25 kB) projdou. Neposílat proto body trasy ani raw_analysis_json jako
 * hluboko vnořená pole, ale jako string.
 *
 * Kadence (avg_cadence) je jeden obecný údaj – podle sportu znamená
 * kroky/min (běh, chůze) nebo záběry/min (plavání, veslování); API
 * proto žádnou jednotku nevyžaduje ani neukládá.
 *
 * Časy v HR zónách (hr1_s…hr5_s) jsou sekundy; meze zón, se kterými se
 * počítají, drží config.php → HR_ZONES. Ukládají se přesně tak, jak přišly
 * z parseru – součet zón se s duration_s neporovnává (parser počítá zóny
 * z trackpointů a součet se může o pár sekund rozejít; uživateli kvůli tomu
 * nebudeme blokovat uložení).
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

// Sloupce aktivity (bez raw JSON – ten se posílá jen u detailu, je velký)
const ACTIVITY_COLUMNS = 'a.id, a.activity_date, a.started_at, a.ended_at, a.activity_name,
                          a.sport_type_id, a.sport_raw, a.sport_hint,
                          a.duration_s, a.moving_time_s, a.stopped_time_s, a.distance_m,
                          a.avg_speed_mps, a.max_speed_mps,
                          a.avg_hr, a.max_hr, a.avg_cadence,
                          a.hr1_s, a.hr2_s, a.hr3_s, a.hr4_s, a.hr5_s,
                          a.calories, a.steps,
                          a.elevation_gain_m, a.elevation_loss_m,
                          a.avg_power_w, a.max_power_w,
                          a.analysis_version, a.created_at, a.updated_at,
                          st.code AS sport_code, st.name AS sport_name, st.icon AS sport_icon';

/** Dopočet sloupců pro detail (raw_analysis_json). */
const ACTIVITY_RAW_COLUMNS = ', a.raw_analysis_json';

/** Maximální počet aktivit v seznamu bez filtru. */
const ACTIVITY_LIST_LIMIT = 500;

/**
 * Maximum bodů trasy na jednu aktivitu (stejná mez jako
 * ActivityParser::MAX_TRACK_POINTS – parser víc bodů nepošle).
 */
const ACTIVITY_MAX_POINTS = 2000;

/**
 * Kolik bodů na aktivitu se posílá v seznamu (`?points=1`) – mapa měsíce
 * a mapy ve statistikách jsou malé, 200 bodů na trasu je až až.
 *
 * Ořez dělá databáze krokem `CEIL(počet / limit)`, takže se posílá
 * nejvýš 200 bodů (klidně o pár méně) a první/poslední bod vždy zůstává.
 */
const ACTIVITY_MAP_POINTS = 200;

$method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
require_method('GET', 'POST', 'PUT', 'DELETE');

$userId = current_user_id();

switch ($method) {
    // -------------------------------------------------------------
    // GET – detail / seznam aktivit
    // -------------------------------------------------------------
    case 'GET':
        if (isset($_GET['id']) && $_GET['id'] !== '') {
            $row = fetch_activity(require_activity_id(), $userId, true);

            if ($row === null) {
                json_err('Aktivita nenalezena.', 404);
            }

            // detail nese i body trasy pro mapu (fáze 23)
            $activity           = $row;   // fetch_activity() už vrací mapované pole
            $activity['points'] = fetch_activity_points((int) $row['id']);

            json_ok($activity);
        }

        [$from, $to] = activity_range_from_query();

        $sql = 'SELECT ' . ACTIVITY_COLUMNS . '
                  FROM gpx_activities a
                  LEFT JOIN sport_types st ON st.id = a.sport_type_id
                 WHERE a.user_id = :uid
                   AND a.is_deleted = 0';

        $params = ['uid' => $userId];

        if ($from !== null) {
            $sql .= ' AND a.activity_date BETWEEN :from AND :to';
            $params['from'] = $from;
            $params['to'] = $to;
        }

        $sql .= ' ORDER BY a.activity_date DESC, a.started_at DESC, a.id DESC';

        if ($from === null) {
            $sql .= ' LIMIT ' . ACTIVITY_LIST_LIMIT;
        }

        $stmt = db()->prepare($sql);
        $stmt->execute($params);

        $rows       = $stmt->fetchAll();
        $activities = array_map('map_activity', $rows);

        // ?points=1 – body tras k seznamu (mapa měsíce / statistiky)
        if (activity_wants_points()) {
            $byActivity = fetch_points_for_activities(array_map('map_activity_id', $rows));

            foreach ($activities as &$activity) {
                $activity['points'] = $byActivity[$activity['id']] ?? [];
            }

            unset($activity);
        }

        json_ok($activities);

    // -------------------------------------------------------------
    // POST – nová aktivita
    // -------------------------------------------------------------
    case 'POST':
        check_csrf();

        $data = validate_activity_input(json_body());

        $stmt = db()->prepare(
            'INSERT INTO gpx_activities
                (user_id, activity_date, started_at, ended_at, activity_name,
                 sport_type_id, sport_raw, sport_hint,
                 duration_s, moving_time_s, stopped_time_s, distance_m,
                 avg_speed_mps, max_speed_mps, avg_hr, max_hr, avg_cadence,
                 hr1_s, hr2_s, hr3_s, hr4_s, hr5_s,
                 calories, steps, elevation_gain_m, elevation_loss_m,
                 avg_power_w, max_power_w, analysis_version, raw_analysis_json,
                 is_deleted, created_at, updated_at)
             VALUES
                (:uid, :date, :started, :ended, :name,
                 :sport, :sport_raw, :sport_hint,
                 :duration, :moving, :stopped, :distance,
                 :avg_speed, :max_speed, :avg_hr, :max_hr, :cadence,
                 :hr1, :hr2, :hr3, :hr4, :hr5,
                 :calories, :steps, :gain, :loss,
                 :avg_power, :max_power, :analysis_version, :raw_json,
                 0, NOW(), NOW())'
        );

        // aktivita + body trasy = jedna transakce (bez bodů by mapa chyběla)
        $pdo = db();
        $pdo->beginTransaction();

        try {
            $stmt->execute(activity_params($data, $userId));

            $id = (int) $pdo->lastInsertId();

            save_activity_points($id, $data['track_points'] ?? []);

            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();

            throw $e;
        }

        json_ok(activity_detail($id, $userId));

    // -------------------------------------------------------------
    // PUT – úprava aktivity
    // -------------------------------------------------------------
    case 'PUT':
        check_csrf();

        $id = require_activity_id();

        if (fetch_activity($id, $userId) === null) {
            json_err('Aktivita nenalezena.', 404);
        }

        $data = validate_activity_input(json_body());

        $stmt = db()->prepare(
            'UPDATE gpx_activities
                SET activity_date     = :date,
                    started_at        = :started,
                    ended_at          = :ended,
                    activity_name     = :name,
                    sport_type_id     = :sport,
                    sport_raw         = :sport_raw,
                    sport_hint        = :sport_hint,
                    duration_s        = :duration,
                    moving_time_s     = :moving,
                    stopped_time_s    = :stopped,
                    distance_m        = :distance,
                    avg_speed_mps     = :avg_speed,
                    max_speed_mps     = :max_speed,
                    avg_hr            = :avg_hr,
                    max_hr            = :max_hr,
                    hr1_s             = :hr1,
                    hr2_s             = :hr2,
                    hr3_s             = :hr3,
                    hr4_s             = :hr4,
                    hr5_s             = :hr5,
                    avg_cadence       = :cadence,
                    calories          = :calories,
                    steps             = :steps,
                    elevation_gain_m  = :gain,
                    elevation_loss_m  = :loss,
                    avg_power_w       = :avg_power,
                    max_power_w       = :max_power,
                    analysis_version  = :analysis_version,
                    raw_analysis_json = :raw_json,
                    updated_at        = NOW()
              WHERE id = :id
                AND user_id = :uid
                AND is_deleted = 0'
        );

        $stmt->execute(activity_params($data, $userId) + ['id' => $id]);

        // body trasy: chybí-li v requestu `track_points`, zůstanou původní
        if ($data['track_points'] !== null) {
            $pdo = db();
            $pdo->beginTransaction();

            try {
                save_activity_points($id, $data['track_points']);
                $pdo->commit();
            } catch (Throwable $e) {
                $pdo->rollBack();

                throw $e;
            }
        }

        json_ok(activity_detail($id, $userId));

    // -------------------------------------------------------------
    // DELETE – soft delete
    // -------------------------------------------------------------
    case 'DELETE':
        check_csrf();

        $id = require_activity_id();

        if (fetch_activity($id, $userId) === null) {
            json_err('Aktivita nenalezena.', 404);
        }

        $stmt = db()->prepare(
            'UPDATE gpx_activities
                SET is_deleted = 1,
                    updated_at = NOW()
              WHERE id = :id
                AND user_id = :uid
                AND is_deleted = 0'
        );

        $stmt->execute(['id' => $id, 'uid' => $userId]);

        // Body trasy už nejsou potřeba: soft delete aktivitu jen schová, ale
        // tisíce bodů by v DB zůstávaly navěky (a v mapách se stejně neukážou).
        try {
            db()->prepare('DELETE FROM gpx_activity_points WHERE activity_id = :id')
                ->execute(['id' => $id]);
        } catch (Throwable $e) {
            // tabulka nemusí existovat (starší DB bez migrace)
        }

        json_ok(['id' => $id, 'is_deleted' => 1]);
}

// =================================================================
// Pomocné funkce – čtení
// =================================================================

/**
 * Převede řádek z DB na výstup pro klienta (inty jako inty, NULL jako null).
 *
 * @param array<string, mixed> $row
 * @param bool $withRaw připojit i raw_analysis_json (detail)
 * @return array<string, mixed>
 */
function map_activity(array $row, bool $withRaw = false): array
{
    $out = [
        'id'               => (int) $row['id'],
        'activity_date'    => (string) $row['activity_date'],
        'started_at'       => text_or_null($row['started_at']),
        'ended_at'         => text_or_null($row['ended_at']),
        'activity_name'    => text_or_null($row['activity_name']),
        'sport_type_id'    => int_or_null($row['sport_type_id']),
        'sport_raw'        => text_or_null($row['sport_raw']),
        'sport_hint'       => text_or_null($row['sport_hint']),
        'sport_code'       => text_or_null($row['sport_code']),
        'sport_name'       => text_or_null($row['sport_name']),
        'sport_icon'       => text_or_null($row['sport_icon']),
        'duration_s'       => (int) $row['duration_s'],
        'moving_time_s'    => int_or_null($row['moving_time_s']),
        'stopped_time_s'   => int_or_null($row['stopped_time_s']),
        'distance_m'       => int_or_null($row['distance_m']),
        'avg_speed_mps'    => float_or_null($row['avg_speed_mps']),
        'max_speed_mps'    => float_or_null($row['max_speed_mps']),
        'avg_hr'           => int_or_null($row['avg_hr']),
        'max_hr'           => int_or_null($row['max_hr']),
        'hr1_s'            => int_or_null($row['hr1_s']),
        'hr2_s'            => int_or_null($row['hr2_s']),
        'hr3_s'            => int_or_null($row['hr3_s']),
        'hr4_s'            => int_or_null($row['hr4_s']),
        'hr5_s'            => int_or_null($row['hr5_s']),
        'avg_cadence'      => int_or_null($row['avg_cadence']),
        'calories'         => int_or_null($row['calories']),
        'steps'            => int_or_null($row['steps']),
        'elevation_gain_m' => int_or_null($row['elevation_gain_m']),
        'elevation_loss_m' => int_or_null($row['elevation_loss_m']),
        'avg_power_w'      => int_or_null($row['avg_power_w']),
        'max_power_w'      => int_or_null($row['max_power_w']),
        'analysis_version' => int_or_null($row['analysis_version']),
        'created_at'       => text_or_null($row['created_at']),
        'updated_at'       => text_or_null($row['updated_at']),
    ];

    if ($withRaw) {
        $decoded = null;

        if ($row['raw_analysis_json'] !== null && $row['raw_analysis_json'] !== '') {
            $decoded = json_decode((string) $row['raw_analysis_json'], true);
        }

        $out['raw_analysis_json'] = is_array($decoded) ? $decoded : null;
    }

    return $out;
}

/**
 * Načte jednu aktivitu uživatele (jen nesmazanou) nebo null.
 *
 * @return array<string, mixed>|null
 */
function fetch_activity(int $id, int $userId, bool $withRaw = false): ?array
{
    $stmt = db()->prepare(
        'SELECT ' . ACTIVITY_COLUMNS . ($withRaw ? ACTIVITY_RAW_COLUMNS : '') . '
           FROM gpx_activities a
           LEFT JOIN sport_types st ON st.id = a.sport_type_id
          WHERE a.id = :id
            AND a.user_id = :uid
            AND a.is_deleted = 0'
    );

    $stmt->execute(['id' => $id, 'uid' => $userId]);

    $row = $stmt->fetch();

    return $row === false ? null : map_activity($row, $withRaw);
}

/**
 * Detail aktivity pro odpověď POST/PUT: mapovaná aktivita + body trasy.
 *
 * @return array<string, mixed>
 */
function activity_detail(int $id, int $userId): array
{
    $activity = fetch_activity($id, $userId, true);

    if ($activity === null) {
        json_err('Aktivita nenalezena.', 404);
    }

    $activity['points'] = fetch_activity_points($id);

    return $activity;
}

// =================================================================
// Pomocné funkce – body trasy (fáze 23, tabulka gpx_activity_points)
// =================================================================

/**
 * Chce klient k seznamu aktivit i body tras? (`?points=1`)
 * Přijímá i `points=true/yes` kvůli ručnímu zkoušení v prohlížeči.
 */
function activity_wants_points(): bool
{
    $raw = $_GET['points'] ?? null;

    if ($raw === null || $raw === '') {
        return false;
    }

    return !in_array(strtolower((string) $raw), ['0', 'false', 'no', 'off'], true);
}

/** id z řádku aktivity (pro array_map nad fetchAll()). */
function map_activity_id(array $row): int
{
    return (int) $row['id'];
}

/**
 * Body trasy jedné aktivity jako [[lat, lon, ele], …] pro Leaflet.
 *
 * `ele` se vynechá, když aktivita výšku nemá – klient pak dostane
 * [lat, lon] a bod bere stejně.
 *
 * @param int $activityId
 * @param int $maxPoints 0 = všechny uložené body
 * @return array<int, array<int, float|int>>
 */
function fetch_activity_points(int $activityId, int $maxPoints = 0): array
{
    try {
        $stmt = db()->prepare(
            'SELECT lat, lon, ele_m
               FROM gpx_activity_points
              WHERE activity_id = :id
              ORDER BY seq'
        );

        $stmt->execute(['id' => $activityId]);

        $rows = $stmt->fetchAll();
    } catch (Throwable $e) {
        // tabulka ještě není (neběžela migrace) – mapa prostě nebude
        return [];
    }

    $points = array_map('map_point_row', $rows);

    return $maxPoints > 0 ? downsample_points($points, $maxPoints) : $points;
}

/**
 * Body tras pro víc aktivit najednou (mapa měsíce / statistik).
 *
 * Počet bodů na aktivitu omezuje už databáze (ROW_NUMBER + COUNT nad oknem),
 * takže se do PHP netahají tisíce bodů u každé aktivity – do mapy jich
 * stačí ACTIVITY_MAP_POINTS.
 *
 * @param int[] $activityIds
 * @param int   $maxPoints na aktivitu
 * @return array<int, array<int, array<int, float|int>>> id aktivity -> body
 */
function fetch_points_for_activities(array $activityIds, int $maxPoints = ACTIVITY_MAP_POINTS): array
{
    $ids = array_values(array_unique(array_filter(
        array_map('intval', $activityIds),
        static fn (int $id): bool => $id > 0
    )));

    if ($ids === []) {
        return [];
    }

    $limit = max(2, $maxPoints);
    $in    = implode(',', array_fill(0, count($ids), '?'));

    $sql = 'SELECT activity_id, lat, lon, ele_m
              FROM (
                    SELECT activity_id, seq, lat, lon, ele_m,
                           ROW_NUMBER() OVER (PARTITION BY activity_id ORDER BY seq) AS rn,
                           COUNT(*) OVER (PARTITION BY activity_id) AS cnt
                      FROM gpx_activity_points
                     WHERE activity_id IN (' . $in . ')
                   ) t
             WHERE rn = 1
                OR rn = cnt
                OR rn % GREATEST(1, CEIL(cnt / ?)) = 0
             ORDER BY activity_id, seq';

    try {
        $stmt = db()->prepare($sql);

        $params   = $ids;
        $params[] = $limit;

        $stmt->execute($params);

        $rows = $stmt->fetchAll();
    } catch (Throwable $e) {
        // starší DB bez migrace / bez window funkcí – mapa měsíce nebude
        return [];
    }

    $out = [];

    foreach ($rows as $row) {
        $id = (int) $row['activity_id'];

        if (!isset($out[$id])) {
            $out[$id] = [];
        }

        $out[$id][] = map_point_row($row);
    }

    return $out;
}

/**
 * Řádek z gpx_activity_points -> bod pro Leaflet.
 * DECIMAL chodí z PDO jako string, proto přetypování na float.
 *
 * @param array<string, mixed> $row
 * @return array<int, float|int>
 */
function map_point_row(array $row): array
{
    $point = [(float) $row['lat'], (float) $row['lon']];

    if ($row['ele_m'] !== null && $row['ele_m'] !== '') {
        $point[] = (int) $row['ele_m'];
    }

    return $point;
}

/**
 * Rovnoměrné podvzorkování bodů (první a poslední zůstávají) – pro mapy,
 * kde není potřeba plná hustota.
 *
 * @param array<int, array<int, float|int>> $points
 * @return array<int, array<int, float|int>>
 */
function downsample_points(array $points, int $maxPoints): array
{
    $total = count($points);

    if ($maxPoints < 2 || $total <= $maxPoints) {
        return $points;
    }

    $out       = [];
    $lastIndex = -1;

    for ($i = 0; $i < $maxPoints - 1; $i++) {
        $index = (int) floor($i * ($total - 1) / ($maxPoints - 1));

        if ($index === $lastIndex) {
            continue;
        }

        $out[]     = $points[$index];
        $lastIndex = $index;
    }

    $out[] = $points[$total - 1];

    return $out;
}

/**
 * Nahradí body trasy aktivity (delete + dávkový insert).
 * Volá se uvnitř transakce volajícího.
 *
 * @param int   $activityId
 * @param array<int, array{lat: float, lon: float, ele: ?int}> $points
 */
function save_activity_points(int $activityId, array $points): void
{
    $pdo = db();

    try {
        $pdo->prepare('DELETE FROM gpx_activity_points WHERE activity_id = :id')
            ->execute(['id' => $activityId]);
    } catch (Throwable $e) {
        if ($points === []) {
            return;   // prázdná trasa a chybějící tabulka = není co ukládat
        }

        throw new RuntimeException(
            'Tabulka gpx_activity_points chybí – v databázi chybí migrace bodů tras.',
            0,
            $e
        );
    }

    if ($points === []) {
        return;
    }

    // po dávkách, ať se vejde limit placeholders v prepared statementu
    $seq = 0;

    foreach (array_chunk($points, 400) as $chunk) {
        $values = [];
        $params = [];

        foreach ($chunk as $i => $point) {
            // každý řádek má vlastní placeholdery – nativní prepare v MySQL
            // nedovolí jeden pojmenovaný parametr použít víckrát
            $values[]         = '(:aid' . $i . ', :seq' . $i . ', :lat' . $i . ', :lon' . $i . ', :ele' . $i . ')';
            $params['aid' . $i] = $activityId;
            $params['seq' . $i] = $seq++;
            $params['lat' . $i] = $point['lat'];
            $params['lon' . $i] = $point['lon'];
            $params['ele' . $i] = $point['ele'];
        }

        $sql = 'INSERT INTO gpx_activity_points (activity_id, seq, lat, lon, ele_m)
                VALUES ' . implode(', ', $values);

        $pdo->prepare($sql)->execute($params);
    }
}

/**
 * Rozsah dat z query stringu:
 *   ?month=YYYY-MM  -> celý měsíc
 *   ?from=&to=      -> vlastní rozsah (oba, nebo žádný)
 *
 * @return array{0: ?string, 1: ?string} [from, to] nebo [null, null]
 */
function activity_range_from_query(): array
{
    $month = $_GET['month'] ?? null;

    if ($month !== null && $month !== '') {
        $raw = is_scalar($month) ? trim((string) $month) : '';

        if (preg_match('/^(\d{4})-(\d{2})$/', $raw, $m) !== 1
            || (int) $m[2] < 1 || (int) $m[2] > 12
            || (int) $m[1] < 1900 || (int) $m[1] > 2999) {
            json_err('Neplatný měsíc (očekává se RRRR-MM).', 400);
        }

        $from = new DateTimeImmutable($raw . '-01');

        return [$from->format('Y-m-d'), $from->format('Y-m-t')];
    }

    $from = $_GET['from'] ?? null;
    $to   = $_GET['to'] ?? null;

    if (($from === null || $from === '') && ($to === null || $to === '')) {
        return [null, null];
    }

    $fromDate = opt_date(['from' => $from], 'from', 'Datum od');
    $toDate   = opt_date(['to' => $to], 'to', 'Datum do');

    if ($fromDate === null || $toDate === null) {
        json_err('Zadej oba parametry from i to (RRRR-MM-DD).', 400);
    }

    if ($fromDate > $toDate) {
        json_err('Datum od musí být menší nebo rovno datu do.', 400);
    }

    return [$fromDate, $toDate];
}

/**
 * Přečte a ověří ?id=N z URL.
 */
function require_activity_id(): int
{
    $id = filter_var(
        $_GET['id'] ?? null,
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => 1]]
    );

    if ($id === false) {
        json_err('Chybí nebo je neplatné id.', 400);
    }

    return (int) $id;
}

// =================================================================
// Pomocné funkce – validace
// =================================================================

/**
 * Nepovinné celé číslo v rozsahu (null / "" -> null).
 *
 * @param array<string, mixed> $input
 */
function opt_int(array $input, string $key, string $label, int $min, int $max): ?int
{
    $value = $input[$key] ?? null;

    if ($value === null || $value === '') {
        return null;
    }

    if (is_bool($value) || !is_scalar($value) || preg_match('/^-?\d+$/', trim((string) $value)) !== 1) {
        json_err($label . ' musí být celé číslo.', 400);
    }

    $int = (int) trim((string) $value);

    if ($int < $min || $int > $max) {
        json_err($label . ' musí být v rozsahu ' . $min . ' až ' . $max . '.', 400);
    }

    return $int;
}

/**
 * Povinné celé číslo v rozsahu.
 *
 * @param array<string, mixed> $input
 */
function require_int(array $input, string $key, string $label, int $min, int $max): int
{
    $value = opt_int($input, $key, $label, $min, $max);

    if ($value === null) {
        json_err($label . ' je povinný údaj.', 400);
    }

    return $value;
}

/**
 * Nepovinné desetinné číslo v rozsahu (zaokrouhlí na $decimals).
 *
 * @param array<string, mixed> $input
 */
function opt_number(array $input, string $key, string $label, float $min, float $max, int $decimals = 3): ?float
{
    $value = $input[$key] ?? null;

    if ($value === null || $value === '') {
        return null;
    }

    if (is_bool($value) || !is_scalar($value) || !is_numeric(trim((string) $value))) {
        json_err($label . ' musí být číslo.', 400);
    }

    $num = (float) trim((string) $value);

    if (!is_finite($num) || $num < $min || $num > $max) {
        json_err($label . ' musí být v rozsahu ' . $min . ' až ' . $max . '.', 400);
    }

    return round($num, $decimals);
}

/**
 * Nepovinné datum RRRR-MM-DD (null / "" -> null).
 *
 * @param array<string, mixed> $input
 */
function opt_date(array $input, string $key, string $label): ?string
{
    $value = $input[$key] ?? null;

    if ($value === null || $value === '') {
        return null;
    }

    $raw = is_scalar($value) ? trim((string) $value) : '';

    if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $raw, $m) !== 1
        || !checkdate((int) $m[2], (int) $m[3], (int) $m[1])) {
        json_err($label . ' musí být platné datum ve formátu RRRR-MM-DD.', 400);
    }

    return $raw;
}

/**
 * Nepovinné datum a čas (RRRR-MM-DD HH:MM[:SS] i s „T“) -> "Y-m-d H:i:s".
 *
 * @param array<string, mixed> $input
 */
function opt_datetime(array $input, string $key, string $label): ?string
{
    $value = $input[$key] ?? null;

    if ($value === null || $value === '') {
        return null;
    }

    $raw = is_scalar($value) ? trim((string) $value) : '';

    if (preg_match('/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/', $raw, $m) !== 1
        || !checkdate((int) $m[2], (int) $m[3], (int) $m[1])) {
        json_err($label . ' musí být platné datum a čas (RRRR-MM-DD HH:MM).', 400);
    }

    $hour   = (int) ($m[4] ?? 0);
    $minute = (int) ($m[5] ?? 0);
    $second = (int) ($m[6] ?? 0);

    if ($hour > 23 || $minute > 59 || $second > 59) {
        json_err($label . ' musí být platné datum a čas (RRRR-MM-DD HH:MM).', 400);
    }

    return sprintf('%s-%s-%s %02d:%02d:%02d', $m[1], $m[2], $m[3], $hour, $minute, $second);
}

/**
 * Nepovinný text (trim, max. $max znaků, "" -> null).
 *
 * @param array<string, mixed> $input
 */
function opt_text(array $input, string $key, string $label, int $max): ?string
{
    $value = $input[$key] ?? null;

    if ($value === null || $value === '') {
        return null;
    }

    if (is_bool($value) || !is_scalar($value)) {
        json_err($label . ' musí být text.', 400);
    }

    $text = trim((string) $value);

    if ($text === '') {
        return null;
    }

    if (mb_strlen($text, 'UTF-8') > $max) {
        json_err($label . ' může mít nejvýše ' . $max . ' znaků.', 400);
    }

    return $text;
}

/**
 * Nepovinný raw_analysis_json: pole/objekt i JSON string -> normalizovaný JSON string.
 *
 * @param array<string, mixed> $input
 */
function opt_raw_json(array $input): ?string
{
    $value = $input['raw_analysis_json'] ?? null;

    if ($value === null || $value === '') {
        return null;
    }

    if (is_string($value)) {
        $value = json_decode($value, true);

        if (!is_array($value)) {
            json_err('raw_analysis_json musí být platný JSON.', 400);
        }
    }

    if (!is_array($value)) {
        json_err('raw_analysis_json musí být pole nebo objekt.', 400);
    }

    $json = json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

    if ($json === false) {
        json_err('raw_analysis_json se nepodařilo převést na JSON.', 400);
    }

    if (strlen($json) > 2000000) {
        json_err('raw_analysis_json je příliš velký (max 2 MB).', 400);
    }

    return $json;
}

/**
 * Sport musí existovat v číselníku (stejná pravidla jako u jednotek).
 */
function require_sport(int $sportTypeId): int
{
    $stmt = db()->prepare('SELECT 1 FROM sport_types WHERE id = ?');
    $stmt->execute([$sportTypeId]);

    if ($stmt->fetchColumn() === false) {
        json_err('Vybraný sport neexistuje.', 400);
    }

    return $sportTypeId;
}

/**
 * Rozbalí body trasy z kompaktního řetězce „lat,lon[,ele];lat,lon[,ele];…“.
 *
 * Prázdné položky (např. koncový „;“) se přeskakují; validaci hodnot dělá
 * až `validate_track_points()` stejně jako u pole.
 *
 * @return array<int, array<int, string>>
 */
function track_points_from_string(string $raw): array
{
    $raw = trim($raw);

    if ($raw === '') {
        return [];
    }

    // 2000 bodů × ~30 znaků ≈ 60 kB; víc nemá smysl ani parsovat
    if (strlen($raw) > 200000) {
        json_err('Body trasy jsou příliš dlouhé (max 200 000 znaků).', 400);
    }

    $points = [];

    foreach (explode(';', $raw) as $item) {
        $item = trim($item);

        if ($item === '') {
            continue;
        }

        $points[] = explode(',', $item);
    }

    return $points;
}

/**
 * Body trasy z requestu (fáze 23).
 *
 * Návratová hodnota rozlišuje tři stavy:
 *   - null = klíč `track_points` v requestu chybí (u PUT se body nemění),
 *   - []   = explicitně prázdné (trasa se smaže / aktivita ji nemá),
 *   - pole = nové body [[lat, lon, ele], …] k uložení.
 *
 * Vstup může být string „lat,lon[,ele];…“ (web, fáze 24 – jeden argument
 * pro WAF) nebo pole polí (původní formát, kompatibilita a přímé volání API).
 *
 * @param array<string, mixed> $input
 * @return array<int, array{lat: float, lon: float, ele: ?int}>|null
 */
function validate_track_points(array $input): ?array
{
    if (!array_key_exists('track_points', $input)) {
        return null;
    }

    $raw = $input['track_points'];

    if ($raw === null) {
        return [];
    }

    if (is_string($raw)) {
        $raw = track_points_from_string($raw);
    }

    if (!is_array($raw)) {
        json_err('Body trasy musí být pole souřadnic nebo text „lat,lon,ele;…“.', 400);
    }

    $points = [];

    foreach ($raw as $point) {
        if (!is_array($point) || count($point) < 2) {
            json_err('Každý bod trasy musí být [lat, lon] nebo [lat, lon, ele].', 400);
        }

        $lat = $point[0] ?? null;
        $lon = $point[1] ?? null;

        if (!is_numeric($lat) || !is_numeric($lon)) {
            json_err('Souřadnice bodu trasy musí být čísla.', 400);
        }

        $lat = (float) $lat;
        $lon = (float) $lon;

        if (abs($lat) > 90 || abs($lon) > 180) {
            json_err('Souřadnice bodu trasy je mimo rozsah (-90…90, -180…180).', 400);
        }

        $ele = null;

        if (array_key_exists(2, $point) && $point[2] !== null && $point[2] !== '') {
            if (!is_numeric($point[2])) {
                json_err('Výška bodu trasy musí být číslo.', 400);
            }

            $ele = (int) round((float) $point[2]);

            if ($ele < -1000 || $ele > 9000) {
                json_err('Výška bodu trasy je mimo rozsah (-1000…9000 m).', 400);
            }
        }

        $points[] = ['lat' => round($lat, 6), 'lon' => round($lon, 6), 'ele' => $ele];
    }

    if (count($points) > ACTIVITY_MAX_POINTS) {
        json_err('Trasa má víc než ' . ACTIVITY_MAX_POINTS . ' bodů.', 400);
    }

    return $points;
}

/**
 * Zvaliduje vstup z JSON těla a vrátí ho v jednotné podobě.
 *
 * @param array<string, mixed> $input
 * @return array<string, mixed>
 */
function validate_activity_input(array $input): array
{
    $startedAt = opt_datetime($input, 'started_at', 'Začátek');
    $date      = opt_date($input, 'activity_date', 'Datum');

    // datum se dá odvodit ze začátku (parser ho má jen v started_at)
    if ($date === null && $startedAt !== null) {
        $date = substr($startedAt, 0, 10);
    }

    if ($date === null) {
        json_err('Datum aktivity je povinný údaj.', 400);
    }

    $duration = require_int($input, 'duration_s', 'Čas', 1, 604800);
    $moving   = opt_int($input, 'moving_time_s', 'Aktivní čas', 0, 604800);

    // aktivní čas nikdy nepřesáhne celkový čas (stejná invarianta jako v parseru)
    if ($moving !== null && $moving > $duration) {
        $moving = $duration;
    }

    $stopped = ($moving === null)
        ? opt_int($input, 'stopped_time_s', 'Doba stání', 0, 604800)
        : max(0, $duration - $moving);

    $avgHr = opt_int($input, 'avg_hr', 'Průměrné HR', 0, 300);
    $maxHr = opt_int($input, 'max_hr', 'Max HR', 0, 300);

    if ($avgHr !== null && $maxHr !== null && $maxHr < $avgHr) {
        json_err('Max HR nemůže být menší než průměrné HR.', 400);
    }

    // Časy v HR zónách (stejné meze jako v config.php → HR_ZONES).
    // Ukládají se tak, jak přišly – součet proti duration_s se záměrně
    // nekontroluje: parser počítá zóny z trackpointů a hodnota se může
    // o pár sekund rozejít (jiné meze zón v době záznamu, HR vzorky navíc).
    // Uložení kvůli tomu neblokujeme, jinak nejde nahrát jinak platná aktivita.
    $zoneTimes = [];

    foreach ([1, 2, 3, 4, 5] as $zoneIndex) {
        $zoneKey             = 'hr' . $zoneIndex . '_s';
        $zoneTimes[$zoneKey] = opt_int($input, $zoneKey, 'Čas v HR zóně ' . $zoneIndex, 0, 604800);
    }

    $avgPower = opt_int($input, 'avg_power_w', 'Průměrný výkon', 0, 3000);
    $maxPower = opt_int($input, 'max_power_w', 'Max výkon', 0, 3000);

    if ($avgPower !== null && $maxPower !== null && $maxPower < $avgPower) {
        json_err('Max výkon nemůže být menší než průměrný výkon.', 400);
    }

    $avgSpeed = opt_number($input, 'avg_speed_mps', 'Průměrná rychlost', 0, 100);
    $maxSpeed = opt_number($input, 'max_speed_mps', 'Max rychlost', 0, 100);

    if ($avgSpeed !== null && $maxSpeed !== null && $maxSpeed < $avgSpeed) {
        json_err('Max rychlost nemůže být menší než průměrná.', 400);
    }

    $endedAt = opt_datetime($input, 'ended_at', 'Konec');

    if ($endedAt === null && $startedAt !== null) {
        $endedAt = (new DateTimeImmutable($startedAt))
            ->modify('+' . $duration . ' seconds')
            ->format('Y-m-d H:i:s');
    }

    return [
        'activity_date'     => $date,
        'started_at'        => $startedAt,
        'ended_at'          => $endedAt,
        'activity_name'     => opt_text($input, 'activity_name', 'Název', 100),
        'sport_type_id'     => require_sport(require_int($input, 'sport_type_id', 'Sport', 1, PHP_INT_MAX)),
        'sport_raw'         => opt_text($input, 'sport_raw', 'Sport ze souboru', 50),
        'sport_hint'        => opt_text($input, 'sport_hint', 'Odhad sportu', 50),
        'duration_s'        => $duration,
        'moving_time_s'     => $moving,
        'stopped_time_s'    => $stopped,
        'distance_m'        => opt_int($input, 'distance_m', 'Vzdálenost', 0, 2000000),
        'avg_speed_mps'     => $avgSpeed,
        'max_speed_mps'     => $maxSpeed,
        'avg_hr'            => $avgHr,
        'max_hr'            => $maxHr,
        'hr1_s'             => $zoneTimes['hr1_s'],
        'hr2_s'             => $zoneTimes['hr2_s'],
        'hr3_s'             => $zoneTimes['hr3_s'],
        'hr4_s'             => $zoneTimes['hr4_s'],
        'hr5_s'             => $zoneTimes['hr5_s'],
        'avg_cadence'       => opt_int($input, 'avg_cadence', 'Kadence', 0, 300),
        'calories'          => opt_int($input, 'calories', 'Kalorie', 0, 30000),
        'steps'             => opt_int($input, 'steps', 'Kroky', 0, 300000),
        'elevation_gain_m'  => opt_int($input, 'elevation_gain_m', 'Převýšení +', 0, 30000),
        'elevation_loss_m'  => opt_int($input, 'elevation_loss_m', 'Převýšení −', 0, 30000),
        'avg_power_w'       => $avgPower,
        'max_power_w'       => $maxPower,
        'analysis_version'  => opt_int($input, 'analysis_version', 'Verze analýzy', 1, 32767),
        'raw_analysis_json' => opt_raw_json($input),
        'track_points'      => validate_track_points($input),
    ];
}

/**
 * Pojmenované parametry pro INSERT i UPDATE.
 *
 * @param array<string, mixed> $data výstup validate_activity_input()
 * @return array<string, mixed>
 */
function activity_params(array $data, int $userId): array
{
    return [
        'uid'              => $userId,
        'date'             => $data['activity_date'],
        'started'          => $data['started_at'],
        'ended'            => $data['ended_at'],
        'name'             => $data['activity_name'],
        'sport'            => $data['sport_type_id'],
        'sport_raw'        => $data['sport_raw'],
        'sport_hint'       => $data['sport_hint'],
        'duration'         => $data['duration_s'],
        'moving'           => $data['moving_time_s'],
        'stopped'          => $data['stopped_time_s'],
        'distance'         => $data['distance_m'],
        'avg_speed'        => $data['avg_speed_mps'],
        'max_speed'        => $data['max_speed_mps'],
        'avg_hr'           => $data['avg_hr'],
        'max_hr'           => $data['max_hr'],
        'hr1'              => $data['hr1_s'],
        'hr2'              => $data['hr2_s'],
        'hr3'              => $data['hr3_s'],
        'hr4'              => $data['hr4_s'],
        'hr5'              => $data['hr5_s'],
        'cadence'          => $data['avg_cadence'],
        'calories'         => $data['calories'],
        'steps'            => $data['steps'],
        'gain'             => $data['elevation_gain_m'],
        'loss'             => $data['elevation_loss_m'],
        'avg_power'        => $data['avg_power_w'],
        'max_power'        => $data['max_power_w'],
        'analysis_version' => $data['analysis_version'],
        'raw_json'         => $data['raw_analysis_json'],
    ];
}

// =================================================================
// Pomocné funkce – mapování skalárů
// =================================================================

/** @param mixed $value */
function int_or_null($value): ?int
{
    return ($value === null || $value === '') ? null : (int) $value;
}

/** @param mixed $value */
function float_or_null($value): ?float
{
    return ($value === null || $value === '') ? null : (float) $value;
}

/** @param mixed $value */
function text_or_null($value): ?string
{
    return ($value === null || $value === '') ? null : (string) $value;
}
