<?php
/**
 * API – statistiky dashboardu „Plán vs. GPX“ (sekce pod kalendářem, #/dashboard).
 *
 * GET /api/dashboard_stats.php[?plan_id=N][&sport_id=N]
 *   plan_id=0 / chybí ... všechny plány uživatele (společné období od–do)
 *   plan_id=N          ... jen zadaný plán (musí patřit přihlášenému uživateli)
 *   sport_id=0 / chybí ... všechny sporty
 *   sport_id=N         ... jen položky plánu a GPX aktivity daného sportu
 *
 * Proč vlastní endpoint: dashboard potřebuje spojit tréninkový plán
 * (day_trainings + day_training_items) s reálnými GPX aktivitami
 * (gpx_activities) do jednoho přehledu – KPI karty, kumulativní progres,
 * podíl sportů, HR zóny, rozpady podle sportu a podle plánu a mapu všech tras.
 * Počítá se tady na serveru (jeden request), aby se karty, grafy ani tabulky
 * nemohly rozejít. Ostatní endpointy (tréninky, GPX data, statistiky) se
 * nemění – tenhle soubor je navíc.
 *
 * Odpověď (json_ok → data):
 *   filters   {plan_id, sport_id}
 *   plans     [{id, name, date_from, date_to, is_default}]  ... pro filtr plánu
 *   sports    [{id, code, name, icon}]                      ... pro filtr sportu
 *   scope     {from, to, today, plan_count, gpx_from, gpx_to, gpx_count, gpx_active_days}
 *   kpi       {plan_distance_m, done_distance_m, gpx_distance_m, gpx_ratio_pct,
 *              trainings_total, trainings_done, success_pct,
 *              overdue_count, overdue_distance_m,
 *              gpx_count, gpx_duration_s, gpx_moving_time_s, gpx_avg_distance_m,
 *              avg_hr, max_hr, elevation_gain_m, calories}
 *   progress  {days: [YYYY-MM-DD…],
 *              plan: {distance_m: [], time_s: [], count: []},
 *              done: {…}, gpx: {…}}
 *              ... kumulativní řady po dnech; GPX řada končí posledním GPX dnem (pak null)
 *   share     [{sport_type_id, code, name, icon, count, distance_m, duration_s,
 *              elevation_gain_m, share_pct}]   ... podíl sportů (GPX), sestupně
 *   sport_table [{sport_type_id, code, name, icon, plan_distance_m, done_distance_m,
 *              gpx_distance_m, gpx_duration_s, gpx_elevation_gain_m, gpx_count}]
 *   sport_total {plan_distance_m, done_distance_m, gpx_distance_m, gpx_duration_s,
 *              gpx_elevation_gain_m}
 *   hr        {zones: [z1..z5], total_s, activities}
 *   hr_bands  [{key, name, from, to}] ... meze zón z config.php (HR_ZONES)
 *   plan_breakdown [{plan_id, name, date_from, date_to, planned_m, planned_count,
 *              done_m, done_count, remaining_m, remaining_count, gpx_m, gpx_count,
 *              success_pct}]
 *   bars_plan_id ... který plán ukázat v pruhovém grafu (vybraný / nejnovější)
 *   map       {count, hidden, distance_m,
 *              sports: [{sport_type_id, code, name, icon, count}],
 *              tracks: [{id, activity_date, sport_type_id, distance_m,
 *                        points: [[lat, lon, ele?]…]]}}
 *
 * Vše je vázané na current_user_id() a is_deleted = 0 – stejně jako
 * /api/gpx_activities.php a /api/plans.php, takže čísla sedí s kalendářem.
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

require_method('GET');

/** Maximum bodů trasy na aktivitu v mapě všech tras (stejný způsob ořezu jako gpx_activities). */
const DSTATS_MAP_POINTS = 120;

/** Maximum aktivit v mapě všech tras – starší se vynechají a klient dostane `hidden`. */
const DSTATS_MAP_ACTIVITIES = 200;

/** Strop dnů kumulativního progresu (plán má max 3660 dní, víc nedává smysl). */
const DSTATS_PROGRESS_MAX_DAYS = 3700;

$userId  = current_user_id();
$planId  = dstat_query_id('plan_id');
$sportId = dstat_query_id('sport_id');

$allPlans = dstat_plans($userId);

if ($planId > 0) {
    $selectedPlan = null;

    foreach ($allPlans as $plan) {
        if ($plan['id'] === $planId) {
            $selectedPlan = $plan;
            break;
        }
    }

    if ($selectedPlan === null) {
        json_err('Plán nenalezen.', 404);
    }

    $periodPlans = [$selectedPlan];
} else {
    $periodPlans = $allPlans;
}

$sportCatalog = dstat_sports();

if ($sportId > 0 && !isset($sportCatalog[$sportId])) {
    json_err('Neznámý sport.', 400);
}

// období = od–do přes zahrnuté plány (bez plánů = null → řídí se GPX aktivitami)
$from = null;
$to   = null;

foreach ($periodPlans as $plan) {
    if ($from === null || $plan['date_from'] < $from) {
        $from = $plan['date_from'];
    }

    if ($to === null || $plan['date_to'] > $to) {
        $to = $plan['date_to'];
    }
}

// GPX aktivity v období (bez filtru sportu – z nich se skládá i nabídka sportů)
$activities = dstat_activities($userId, $from, $to);

// bez plánů: období podle GPX aktivit (aktivity jsou řazené vzestupně podle data)
if ($from === null && $activities !== []) {
    $from = $activities[0]['date'];
    $to   = $activities[count($activities) - 1]['date'];
}

$trainings = $periodPlans === []
    ? []
    : dstat_trainings($userId, array_map(static fn (array $plan): int => $plan['id'], $periodPlans));

json_ok(dstat_build($planId, $sportId, $periodPlans, $allPlans, $sportCatalog, $activities, $trainings, $from, $to, date('Y-m-d')));

/* ------------------------------------------------------------------
 * Data z databáze
 * ------------------------------------------------------------------ */

/** Kladné celé číslo z query stringu (0 = bez filtru). */
function dstat_query_id(string $key): int
{
    $raw = $_GET[$key] ?? null;

    if ($raw === null || $raw === '') {
        return 0;
    }

    if (!is_scalar($raw) || preg_match('/^\d{1,9}$/', trim((string) $raw)) !== 1) {
        json_err('Neplatný parametr „' . $key . '“.', 400);
    }

    return (int) trim((string) $raw);
}

/** Plány uživatele (chronologicky) – pro filtr i rozpad podle plánu. */
function dstat_plans(int $userId): array
{
    $stmt = db()->prepare(
        'SELECT p.id, p.name, p.date_from, p.date_to, p.is_default
           FROM plans p
          WHERE p.user_id = :uid AND p.is_deleted = 0
          ORDER BY p.date_from ASC, p.id ASC'
    );

    $stmt->execute(['uid' => $userId]);

    $plans = [];

    foreach ($stmt->fetchAll() as $row) {
        $plans[] = [
            'id'         => (int) $row['id'],
            'name'       => (string) $row['name'],
            'date_from'  => substr((string) $row['date_from'], 0, 10),
            'date_to'    => substr((string) $row['date_to'], 0, 10),
            'is_default' => (int) $row['is_default'] === 1,
        ];
    }

    return $plans;
}

/** Číselník sportů (id -> meta). */
function dstat_sports(): array
{
    $rows = db()->query('SELECT id, code, name, icon FROM sport_types ORDER BY sort ASC, name ASC')->fetchAll();

    $out = [];

    foreach ($rows as $row) {
        $id = (int) $row['id'];

        $out[$id] = [
            'id'   => $id,
            'code' => (string) $row['code'],
            'name' => (string) $row['name'],
            'icon' => $row['icon'] === null ? null : (string) $row['icon'],
        ];
    }

    return $out;
}

/**
 * GPX aktivity uživatele (v období, pokud je zadané), vzestupně podle data.
 * Vrací jen sloupce potřebné pro statistiky (body tras řeší dstat_points).
 */
function dstat_activities(int $userId, ?string $from, ?string $to): array
{
    $sql = 'SELECT a.id, a.activity_date, a.sport_type_id,
                   a.duration_s, a.moving_time_s, a.distance_m,
                   a.avg_hr, a.max_hr, a.elevation_gain_m, a.calories,
                   a.hr1_s, a.hr2_s, a.hr3_s, a.hr4_s, a.hr5_s
              FROM gpx_activities a
             WHERE a.user_id = :uid AND a.is_deleted = 0';

    $params = ['uid' => $userId];

    if ($from !== null && $to !== null) {
        $sql .= ' AND a.activity_date BETWEEN :from AND :to';
        $params['from'] = $from;
        $params['to']   = $to;
    }

    $sql .= ' ORDER BY a.activity_date ASC, a.id ASC';

    $stmt = db()->prepare($sql);
    $stmt->execute($params);

    $out = [];

    foreach ($stmt->fetchAll() as $row) {
        $out[] = [
            'id'               => (int) $row['id'],
            'date'             => substr((string) $row['activity_date'], 0, 10),
            'sport_type_id'    => $row['sport_type_id'] === null ? null : (int) $row['sport_type_id'],
            'duration_s'       => (int) ($row['duration_s'] ?? 0),
            'moving_time_s'    => (int) ($row['moving_time_s'] ?? 0),
            'distance_m'       => (int) ($row['distance_m'] ?? 0),
            'avg_hr'           => $row['avg_hr'] === null ? null : (int) $row['avg_hr'],
            'max_hr'           => $row['max_hr'] === null ? null : (int) $row['max_hr'],
            'elevation_gain_m' => (int) ($row['elevation_gain_m'] ?? 0),
            'calories'         => (int) ($row['calories'] ?? 0),
            'hr_zones'         => [
                (int) ($row['hr1_s'] ?? 0),
                (int) ($row['hr2_s'] ?? 0),
                (int) ($row['hr3_s'] ?? 0),
                (int) ($row['hr4_s'] ?? 0),
                (int) ($row['hr5_s'] ?? 0),
            ],
        ];
    }

    return $out;
}
/**
 * Tréninky (day_trainings) v plánech + jejich položky – pro plánovou část.
 * Jeden řádek = trénink (i bez položek), položky jsou v `items`.
 *
 * @param int[] $planIds
 * @return array<int, array{id: int, date: string, plan_id: int, completed: bool,
 *                          items: array<int, array{sport_type_id: ?int, distance_m: int, time_s: int}>}>
 */
function dstat_trainings(int $userId, array $planIds): array
{
    $ids = array_values(array_unique(array_filter(
        array_map('intval', $planIds),
        static fn (int $id): bool => $id > 0
    )));

    if ($ids === []) {
        return [];
    }

    $in = implode(',', array_fill(0, count($ids), '?'));

    $sql = 'SELECT dt.id AS dt_id, pd.date AS day_date, pd.plan_id AS plan_id, dt.is_completed,
                   dti.sport_type_id, dti.distance_m, dti.time_s
              FROM day_trainings dt
              JOIN plan_days pd ON pd.id = dt.plan_day_id
              JOIN plans p ON p.id = pd.plan_id
              LEFT JOIN day_training_items dti ON dti.day_training_id = dt.id
             WHERE dt.user_id = ? AND dt.is_deleted = 0
               AND p.user_id = ? AND p.is_deleted = 0
               AND pd.plan_id IN (' . $in . ')
             ORDER BY pd.date ASC, dt.sort_order ASC, dt.id ASC, dti.sort_order ASC, dti.id ASC';

    $stmt = db()->prepare($sql);
    $stmt->execute(array_merge([$userId, $userId], $ids));

    $out = [];

    foreach ($stmt->fetchAll() as $row) {
        $id = (int) $row['dt_id'];

        if (!isset($out[$id])) {
            $out[$id] = [
                'id'        => $id,
                'date'      => substr((string) $row['day_date'], 0, 10),
                'plan_id'   => (int) $row['plan_id'],
                'completed' => (int) $row['is_completed'] === 1,
                'items'     => [],
            ];
        }

        // LEFT JOIN: trénink bez položek má všechny tři sloupce NULL
        if ($row['sport_type_id'] !== null || $row['distance_m'] !== null || $row['time_s'] !== null) {
            $out[$id]['items'][] = [
                'sport_type_id' => $row['sport_type_id'] === null ? null : (int) $row['sport_type_id'],
                'distance_m'    => (int) ($row['distance_m'] ?? 0),
                'time_s'        => (int) ($row['time_s'] ?? 0),
            ];
        }
    }

    return array_values($out);
}

/**
 * Body tras aktivit pro mapu všech tras (stejný ořez jako
 * gpx_activities.php: fetch_points_for_activities – první/poslední bod
 * vždy zůstává, mezi tím každý CEIL(cnt / limit)-tý bod).
 *
 * @param int[] $activityIds
 * @return array<int, array<int, array<int, float|int>>> id aktivity -> body
 */
function dstat_points(array $activityIds, int $maxPoints): array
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
        // starší DB bez migrace / bez window funkcí – mapa všech tras nebude
        return [];
    }

    $out = [];

    foreach ($rows as $row) {
        $id    = (int) $row['activity_id'];
        $point = [(float) $row['lat'], (float) $row['lon']];

        if ($row['ele_m'] !== null && $row['ele_m'] !== '') {
            $point[] = (int) $row['ele_m'];
        }

        $out[$id][] = $point;
    }

    return $out;
}

/**
 * Meze HR zón z config.php ve stejném tvaru, jaký vrací
 * /api/gpx_stats.php (klient z nich skládá popisky „Z1 – zahřátí“).
 *
 * @return array<int, array{key: string, name: string, from: ?int, to: ?int}>
 */
function dstat_hr_bands(): array
{
    $bands = [];
    $from  = null;

    foreach (HR_ZONES as $index => $zone) {
        $to = isset($zone['to']) && $zone['to'] !== null ? (int) $zone['to'] : null;

        $bands[] = [
            'key'  => 'z' . ($index + 1),
            'name' => (string) ($zone['name'] ?? ''),
            'from' => $from,
            'to'   => $to,
        ];

        $from = $to;
    }

    return $bands;
}
/* ------------------------------------------------------------------
 * Výpočet odpovědi
 * ------------------------------------------------------------------ */

/**
 * Sestaví celou odpověď z načtených dat. Filtr sportu se aplikuje tady
 * (data jsou načtená pro všechny sporty, aby šla sestavit i nabídka sportů).
 */
function dstat_build(
    int $planId,
    int $sportId,
    array $periodPlans,
    array $allPlans,
    array $sportCatalog,
    array $activities,
    array $trainings,
    ?string $from,
    ?string $to,
    string $today
): array {
    $matchSport = static fn (?int $sid): bool => $sportId === 0 || $sid === $sportId;

    // popisek sportu včetně „Ostatní“ pro záznamy bez sportu (sport_type_id = NULL)
    $meta = static function (?int $sid) use ($sportCatalog): array {
        if ($sid !== null && isset($sportCatalog[$sid])) {
            return [
                'sport_type_id' => $sid,
                'code'          => $sportCatalog[$sid]['code'],
                'name'          => $sportCatalog[$sid]['name'],
                'icon'          => $sportCatalog[$sid]['icon'],
            ];
        }

        return ['sport_type_id' => $sid, 'code' => null, 'name' => 'Ostatní', 'icon' => 'bi-three-dots'];
    };

    /* ---------- plán: tréninky s filtrem sportu ---------- */

    $planTrainings = [];

    foreach ($trainings as $training) {
        $distance = 0;
        $time     = 0;
        $hasSport = $sportId === 0;

        foreach ($training['items'] as $item) {
            if (!$matchSport($item['sport_type_id'])) {
                continue;
            }

            $hasSport = true;
            $distance += $item['distance_m'];
            $time += $item['time_s'];
        }

        // při filtru sportu trénink bez tohoto sportu do plánu nepatří
        if (!$hasSport) {
            continue;
        }

        $planTrainings[] = [
            'id'         => $training['id'],
            'date'       => $training['date'],
            'plan_id'    => $training['plan_id'],
            'completed'  => $training['completed'],
            'distance_m' => $distance,
            'time_s'     => $time,
        ];
    }

    /* ---------- GPX aktivity s filtrem sportu ---------- */

    $gpx = array_values(array_filter(
        $activities,
        static fn (array $activity): bool => $matchSport($activity['sport_type_id'])
    ));

    $planDistance    = 0;
    $planCount       = count($planTrainings);
    $doneDistance    = 0;
    $doneCount       = 0;
    $overdueCount    = 0;
    $overdueDistance = 0;
    $planByDay       = [];
    $doneByDay       = [];

    foreach ($planTrainings as $training) {
        $day = $training['date'];

        if (!isset($planByDay[$day])) {
            $planByDay[$day] = ['distance_m' => 0, 'time_s' => 0, 'count' => 0];
        }

        $planByDay[$day]['distance_m'] += $training['distance_m'];
        $planByDay[$day]['time_s'] += $training['time_s'];
        $planByDay[$day]['count'] += 1;
        $planDistance += $training['distance_m'];

        if ($training['completed']) {
            $doneDistance += $training['distance_m'];
            $doneCount += 1;

            if (!isset($doneByDay[$day])) {
                $doneByDay[$day] = ['distance_m' => 0, 'time_s' => 0, 'count' => 0];
            }

            $doneByDay[$day]['distance_m'] += $training['distance_m'];
            $doneByDay[$day]['time_s'] += $training['time_s'];
            $doneByDay[$day]['count'] += 1;
        } elseif ($day < $today) {
            // nesplněný trénink v minulosti = po termínu
            $overdueCount += 1;
            $overdueDistance += $training['distance_m'];
        }
    }

    $gpxCount      = count($gpx);
    $gpxDistance   = 0;
    $gpxDuration   = 0;
    $gpxMoving     = 0;
    $gpxElevation  = 0;
    $gpxCalories   = 0;
    $avgHrSum      = 0;
    $avgHrWeight   = 0;
    $maxHr         = null;
    $zones         = [0, 0, 0, 0, 0];
    $hrActivities  = 0;
    $gpxByDay      = [];
    $gpxActiveDays = [];
    $gpxFirst      = null;
    $gpxLast       = null;

    foreach ($gpx as $activity) {
        $gpxDistance += $activity['distance_m'];
        $gpxDuration += $activity['duration_s'];
        $gpxMoving += $activity['moving_time_s'];
        $gpxElevation += $activity['elevation_gain_m'];
        $gpxCalories += $activity['calories'];

        // průměrné tepy = vážený průměr podle času (delší aktivita váží víc)
        if ($activity['avg_hr'] !== null) {
            $weight = $activity['duration_s'] > 0 ? $activity['duration_s'] : 1;
            $avgHrSum += $activity['avg_hr'] * $weight;
            $avgHrWeight += $weight;
        }

        if ($activity['max_hr'] !== null && ($maxHr === null || $activity['max_hr'] > $maxHr)) {
            $maxHr = $activity['max_hr'];
        }

        $zoneSum = 0;

        foreach ($activity['hr_zones'] as $zoneIndex => $seconds) {
            $zones[$zoneIndex] += $seconds;
            $zoneSum += $seconds;
        }

        if ($zoneSum > 0) {
            $hrActivities += 1;
        }

        $day = $activity['date'];

        if (!isset($gpxByDay[$day])) {
            $gpxByDay[$day] = ['distance_m' => 0, 'time_s' => 0, 'count' => 0];
        }

        $gpxByDay[$day]['distance_m'] += $activity['distance_m'];
        $gpxByDay[$day]['time_s'] += $activity['duration_s'];
        $gpxByDay[$day]['count'] += 1;
        $gpxActiveDays[$day] = true;

        if ($gpxFirst === null || $day < $gpxFirst) {
            $gpxFirst = $day;
        }

        if ($gpxLast === null || $day > $gpxLast) {
            $gpxLast = $day;
        }
    }

    $zoneTotal  = array_sum($zones);
    $successPct = $planCount > 0 ? (int) round($doneCount / $planCount * 100) : null;
    $ratioPct   = $planDistance > 0 ? (int) round($gpxDistance / $planDistance * 100) : null;
    $avgHr      = $avgHrWeight > 0 ? (int) round($avgHrSum / $avgHrWeight) : null;
    $gpxAvgDist = $gpxCount > 0 ? (int) round($gpxDistance / $gpxCount) : null;

    /* ---------- nabídka sportů do filtru (bez sportovního filtru) ---------- */

    $present = [];

    foreach ($trainings as $training) {
        foreach ($training['items'] as $item) {
            if ($item['sport_type_id'] !== null) {
                $present[$item['sport_type_id']] = true;
            }
        }
    }

    foreach ($activities as $activity) {
        if ($activity['sport_type_id'] !== null) {
            $present[$activity['sport_type_id']] = true;
        }
    }

    $sportOptions = [];

    foreach ($sportCatalog as $id => $sport) {   // pořadí podle číselníku (sort, name)
        if (isset($present[$id])) {
            $sportOptions[] = [
                'id'   => (int) $id,
                'code' => $sport['code'],
                'name' => $sport['name'],
                'icon' => $sport['icon'],
            ];
        }
    }

    /* ---------- podíl sportů (GPX) – donut ---------- */

    $shareMap = [];

    foreach ($gpx as $activity) {
        // klíč 0 = aktivita bez sportu (zobrazí se jako „Ostatní“)
        $key = $activity['sport_type_id'] === null ? 0 : $activity['sport_type_id'];

        if (!isset($shareMap[$key])) {
            $shareMap[$key] = $meta($activity['sport_type_id']) + [
                'count'            => 0,
                'distance_m'       => 0,
                'duration_s'       => 0,
                'elevation_gain_m' => 0,
            ];
        }

        $shareMap[$key]['count'] += 1;
        $shareMap[$key]['distance_m'] += $activity['distance_m'];
        $shareMap[$key]['duration_s'] += $activity['duration_s'];
        $shareMap[$key]['elevation_gain_m'] += $activity['elevation_gain_m'];
    }

    $share = array_values($shareMap);

    usort($share, static function (array $a, array $b): int {
        return [$b['distance_m'], $b['count'], $a['name']] <=> [$a['distance_m'], $a['count'], $b['name']];
    });

    // procenta: zaokrouhlit a případný rozdíl dorovnat u největší položky (součet = 100)
    $shareSum = 0;

    foreach ($share as &$shareRow) {
        $shareRow['share_pct'] = $gpxDistance > 0
            ? (int) round($shareRow['distance_m'] / $gpxDistance * 100)
            : 0;
        $shareSum += $shareRow['share_pct'];
    }

    unset($shareRow);

    if ($share !== [] && $gpxDistance > 0) {
        $share[0]['share_pct'] += 100 - $shareSum;
    }

    /* ---------- rozpad podle sportu (plán + GPX) ---------- */

    $tableMap = [];

    $touchSport = static function (int $key) use (&$tableMap, $meta): void {
        if (!isset($tableMap[$key])) {
            $tableMap[$key] = $meta($key === 0 ? null : $key) + [
                'plan_distance_m'       => 0,
                'done_distance_m'       => 0,
                'gpx_distance_m'        => 0,
                'gpx_duration_s'        => 0,
                'gpx_elevation_gain_m'  => 0,
                'gpx_count'             => 0,
            ];
        }
    };

    foreach ($trainings as $training) {
        foreach ($training['items'] as $item) {
            if (!$matchSport($item['sport_type_id'])) {
                continue;
            }

            $key = $item['sport_type_id'] === null ? 0 : $item['sport_type_id'];
            $touchSport($key);
            $tableMap[$key]['plan_distance_m'] += $item['distance_m'];

            if ($training['completed']) {
                $tableMap[$key]['done_distance_m'] += $item['distance_m'];
            }
        }
    }

    foreach ($gpx as $activity) {
        $key = $activity['sport_type_id'] === null ? 0 : $activity['sport_type_id'];
        $touchSport($key);
        $tableMap[$key]['gpx_distance_m'] += $activity['distance_m'];
        $tableMap[$key]['gpx_duration_s'] += $activity['duration_s'];
        $tableMap[$key]['gpx_elevation_gain_m'] += $activity['elevation_gain_m'];
        $tableMap[$key]['gpx_count'] += 1;
    }

    $sportTable = array_values($tableMap);

    usort($sportTable, static function (array $a, array $b): int {
        return [
            $b['plan_distance_m'] + $b['gpx_distance_m'], $a['name'],
        ] <=> [
            $a['plan_distance_m'] + $a['gpx_distance_m'], $b['name'],
        ];
    });

    $sportTotal = [
        'plan_distance_m'      => 0,
        'done_distance_m'      => 0,
        'gpx_distance_m'       => 0,
        'gpx_duration_s'       => 0,
        'gpx_elevation_gain_m' => 0,
    ];

    foreach ($sportTable as $tableRow) {
        $sportTotal['plan_distance_m'] += $tableRow['plan_distance_m'];
        $sportTotal['done_distance_m'] += $tableRow['done_distance_m'];
        $sportTotal['gpx_distance_m'] += $tableRow['gpx_distance_m'];
        $sportTotal['gpx_duration_s'] += $tableRow['gpx_duration_s'];
        $sportTotal['gpx_elevation_gain_m'] += $tableRow['gpx_elevation_gain_m'];
    }

    /* ---------- rozpad podle plánu ---------- */

    $planBreakdown = [];
    $barsPlanId    = null;

    foreach ($periodPlans as $plan) {
        $pPlanned = 0;
        $pPlannedCount = 0;
        $pDone = 0;
        $pDoneCount = 0;

        foreach ($planTrainings as $training) {
            if ($training['plan_id'] !== $plan['id']) {
                continue;
            }

            $pPlanned += $training['distance_m'];
            $pPlannedCount += 1;

            if ($training['completed']) {
                $pDone += $training['distance_m'];
                $pDoneCount += 1;
            }
        }

        // GPX aktivity se počítají jen v rozsahu daného plánu
        $pGpx = 0;
        $pGpxCount = 0;

        foreach ($activities as $activity) {
            if (!$matchSport($activity['sport_type_id'])) {
                continue;
            }

            if ($activity['date'] < $plan['date_from'] || $activity['date'] > $plan['date_to']) {
                continue;
            }

            $pGpx += $activity['distance_m'];
            $pGpxCount += 1;
        }

        $planBreakdown[] = [
            'plan_id'         => $plan['id'],
            'name'            => $plan['name'],
            'date_from'       => $plan['date_from'],
            'date_to'         => $plan['date_to'],
            'planned_m'       => $pPlanned,
            'planned_count'   => $pPlannedCount,
            'done_m'          => $pDone,
            'done_count'      => $pDoneCount,
            'remaining_m'     => max(0, $pPlanned - $pDone),
            'remaining_count' => max(0, $pPlannedCount - $pDoneCount),
            'gpx_m'           => $pGpx,
            'gpx_count'       => $pGpxCount,
            'success_pct'     => $pPlannedCount > 0 ? (int) round($pDoneCount / $pPlannedCount * 100) : null,
        ];
    }

    // pruhový graf: vybraný plán, jinak nejnovější (nejvyšší date_to)
    if ($planId > 0) {
        $barsPlanId = $planId;
    } elseif ($periodPlans !== []) {
        $newest = null;

        foreach ($periodPlans as $plan) {
            if ($newest === null || $plan['date_to'] > $newest['date_to']) {
                $newest = $plan;
            }
        }

        $barsPlanId = $newest['id'];
    }

    /* ---------- kumulativní progres po dnech ---------- */

    $progressDays = [];
    $planSeries   = ['distance_m' => [], 'time_s' => [], 'count' => []];
    $doneSeries   = ['distance_m' => [], 'time_s' => [], 'count' => []];
    $gpxSeries    = ['distance_m' => [], 'time_s' => [], 'count' => []];

    if ($from !== null && $to !== null) {
        try {
            $cursor = new DateTimeImmutable($from);
            $end    = new DateTimeImmutable($to);
        } catch (Throwable $e) {
            $cursor = null;
            $end    = null;
        }

        $planCum = ['distance_m' => 0, 'time_s' => 0, 'count' => 0];
        $doneCum = ['distance_m' => 0, 'time_s' => 0, 'count' => 0];
        $gpxCum  = ['distance_m' => 0, 'time_s' => 0, 'count' => 0];

        $guard = 0;

        while ($cursor !== null && $end !== null && $cursor <= $end && $guard < DSTATS_PROGRESS_MAX_DAYS) {
            $day = $cursor->format('Y-m-d');
            $progressDays[] = $day;

            if (isset($planByDay[$day])) {
                $planCum['distance_m'] += $planByDay[$day]['distance_m'];
                $planCum['time_s'] += $planByDay[$day]['time_s'];
                $planCum['count'] += $planByDay[$day]['count'];
            }

            if (isset($doneByDay[$day])) {
                $doneCum['distance_m'] += $doneByDay[$day]['distance_m'];
                $doneCum['time_s'] += $doneByDay[$day]['time_s'];
                $doneCum['count'] += $doneByDay[$day]['count'];
            }

            foreach (['distance_m', 'time_s', 'count'] as $metric) {
                $planSeries[$metric][] = $planCum[$metric];
                $doneSeries[$metric][] = $doneCum[$metric];
            }

            // GPX řada končí posledním dnem s aktivitou (graf pak nemá čáru do prázdna)
            if ($gpxLast !== null && $day <= $gpxLast) {
                if (isset($gpxByDay[$day])) {
                    $gpxCum['distance_m'] += $gpxByDay[$day]['distance_m'];
                    $gpxCum['time_s'] += $gpxByDay[$day]['time_s'];
                    $gpxCum['count'] += $gpxByDay[$day]['count'];
                }

                foreach (['distance_m', 'time_s', 'count'] as $metric) {
                    $gpxSeries[$metric][] = $gpxCum[$metric];
                }
            } else {
                foreach (['distance_m', 'time_s', 'count'] as $metric) {
                    $gpxSeries[$metric][] = null;
                }
            }

            $cursor = $cursor->modify('+1 day');
            $guard += 1;
        }
    }

    /* ---------- mapa všech tras (GPX) ---------- */

    $mapSource = $gpx;
    $mapHidden = 0;

    if (count($mapSource) > DSTATS_MAP_ACTIVITIES) {
        $mapHidden = count($mapSource) - DSTATS_MAP_ACTIVITIES;
        $mapSource = array_slice($mapSource, -DSTATS_MAP_ACTIVITIES);  // poslední (nejnovější) aktivity
    }

    $pointsByActivity = dstat_points(
        array_map(static fn (array $activity): int => $activity['id'], $mapSource),
        DSTATS_MAP_POINTS
    );

    $mapTracks       = [];
    $mapDistanceM    = 0;
    $mapSportCounts  = [];

    foreach ($mapSource as $activity) {
        $points = $pointsByActivity[$activity['id']] ?? [];

        if ($points === []) {
            continue;   // aktivita bez bodů trasy se do mapy nevykreslí
        }

        $mapTracks[] = [
            'id'            => $activity['id'],
            'activity_date' => $activity['date'],
            'sport_type_id' => $activity['sport_type_id'],
            'distance_m'    => $activity['distance_m'],
            'points'        => $points,
        ];

        $mapDistanceM += $activity['distance_m'];

        $key = $activity['sport_type_id'] === null ? 0 : $activity['sport_type_id'];

        if (!isset($mapSportCounts[$key])) {
            $mapSportCounts[$key] = $meta($activity['sport_type_id']) + ['count' => 0];
        }

        $mapSportCounts[$key]['count'] += 1;
    }

    $mapSports = array_values($mapSportCounts);

    usort($mapSports, static function (array $a, array $b): int {
        return [$b['count'], $a['name']] <=> [$a['count'], $b['name']];
    });

    /* ---------- odpověď ---------- */

    return [
        'filters'  => ['plan_id' => $planId, 'sport_id' => $sportId],
        'plans'    => $allPlans,
        'sports'   => $sportOptions,
        'scope'    => [
            'from'            => $from,
            'to'              => $to,
            'today'           => $today,
            'plan_count'      => count($periodPlans),
            'gpx_from'        => $gpxFirst,
            'gpx_to'          => $gpxLast,
            'gpx_count'       => $gpxCount,
            'gpx_active_days' => count($gpxActiveDays),
        ],
        'kpi'      => [
            'plan_distance_m'     => $planDistance,
            'done_distance_m'     => $doneDistance,
            'gpx_distance_m'      => $gpxDistance,
            'gpx_ratio_pct'       => $ratioPct,
            'trainings_total'     => $planCount,
            'trainings_done'      => $doneCount,
            'success_pct'         => $successPct,
            'overdue_count'       => $overdueCount,
            'overdue_distance_m'  => $overdueDistance,
            'gpx_count'           => $gpxCount,
            'gpx_duration_s'      => $gpxDuration,
            'gpx_moving_time_s'   => $gpxMoving,
            'gpx_avg_distance_m'  => $gpxAvgDist,
            'avg_hr'              => $avgHr,
            'max_hr'              => $maxHr,
            'elevation_gain_m'    => $gpxElevation,
            'calories'            => $gpxCalories,
        ],
        'progress' => [
            'days' => $progressDays,
            'plan' => $planSeries,
            'done' => $doneSeries,
            'gpx'  => $gpxSeries,
        ],
        'share'          => $share,
        'sport_table'    => $sportTable,
        'sport_total'    => $sportTotal,
        'hr'             => [
            'zones'      => $zones,
            'total_s'    => $zoneTotal,
            'activities' => $hrActivities,
        ],
        'hr_bands'       => dstat_hr_bands(),
        'plan_breakdown' => $planBreakdown,
        'bars_plan_id'   => $barsPlanId,
        'map'            => [
            'count'      => count($mapTracks),
            'hidden'     => $mapHidden,
            'distance_m' => $mapDistanceM,
            'sports'     => $mapSports,
            'tracks'     => $mapTracks,
        ],
    ];
}



