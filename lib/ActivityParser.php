<?php
/**
 * ActivityParser – načte TCX nebo GPX soubor a vrátí agregované údaje o aktivitě.
 *
 * Fáze 3: jen samotné parsování – žádné UI, žádný zápis do DB.
 * Volá se z API ve fázi 4: ActivityParser::parse($_FILES['file']['tmp_name'])
 *
 * Co vrací (asociativní pole):
 *   source_format      'tcx' | 'gpx'
 *   activity_type_raw  sport tak, jak ho zapsaly hodinky (Sport="Biking", <type>cycling</type>)
 *   activity_type_code kód ze sport_types.code (mapováno přes gpx_alias) nebo NULL
 *   started_at         DateTimeImmutable v Europe/Prague (nebo NULL)
 *   activity_date      'Y-m-d' v Europe/Prague (nebo NULL) – datum se počítá v Praze, ne v UTC
 *   duration_s         celkový čas včetně pauz (int|null)
 *   moving_time_s      čas v pohybu z trackpointů (int|null, NULL = nelze spočítat)
 *   distance_m         vzdálenost (int|null)
 *   avg_hr, max_hr     tepy (int|null)
 *   calories           kcal (int|null)
 *   avg_cadence        kadence (int|null)
 *   avg_speed_mps      průměrná rychlost m/s (float|null, 2 desetinná místa)
 *   max_speed_mps      maximální rychlost m/s (float|null)
 *   elevation_gain_m   nastoupané metry (int|null)
 *   elevation_loss_m   sestoupené metry (int|null)
 *   avg_power_w        průměrné watty (int|null)
 *   max_power_w        maximální watty (int|null)
 *   raw_analysis_json  ['hr_zones' => [...], 'splits' => [...]] nebo NULL
 *   warnings           pole hlášek pro uživatele (nejsou to chyby)
 *
 * Chybějící data = NULL + hláška ve warnings. RuntimeException padá jen když
 * soubor nejde přečíst, není to platné XML nebo to není TCX/GPX.
 *
 * Používá se konstanta HR_MAX z config.php (nemusí být definovaná – pak 180).
 */

declare(strict_types=1);

final class ActivityParser
{
    public const FORMAT_TCX = 'tcx';
    public const FORMAT_GPX = 'gpx';

    /** Všechny časy se převádějí sem (spec 9). */
    public const TIMEZONE = 'Europe/Prague';

    /** Výchozí max. tepová frekvence, když v config.php není HR_MAX. */
    public const DEFAULT_HR_MAX = 180;

    /** Delší mezera mezi trackpointy = díra v záznamu (do pohybu se nepočítá). */
    private const MAX_GAP_S = 60;

    /** Menší rozdíl výšky než 1,5 m je šum výškoměru (spec 5). */
    private const ELEVATION_NOISE_M = 1.5;

    /** Délka splitu v metrech (spec 7). */
    private const SPLIT_DISTANCE_M = 1000.0;

    /** Z kratších úseků maximální rychlost nepočítáme (šum GPS). */
    private const MAX_SPEED_MIN_DT_S = 3;

    /** Kolik bajtů ze začátku souboru stačí na detekci formátu. */
    private const DETECT_BYTES = 8192;

    // =================================================================
    // Veřejné API
    // =================================================================

    /**
     * Přečte soubor a vrátí agregáty aktivity.
     *
     * @param string $path    cesta k souboru (u uploadu tmp_name)
     * @param array{
     *     sport_map?: array<string,string>,
     *     hr_max?: int
     * } $options  sport_map = vlastní mapa alias=>code (přeskočí DB, hodí se do testů),
     *             hr_max = jiná max. TF než z config.php
     * @return array<string, mixed>
     * @throws RuntimeException soubor nejde přečíst / není XML / není TCX ani GPX
     */
    public static function parse(string $path, array $options = []): array
    {
        // spec 9: všechny DateTime jsou v pražském čase
        date_default_timezone_set(self::TIMEZONE);

        $format = self::detect_format($path);
        $xml    = self::load_xml($path);

        $sportMap = array_key_exists('sport_map', $options)
            ? self::normalize_map((array) $options['sport_map'])
            : self::sport_map_from_db();

        $hrMax = isset($options['hr_max']) ? (int) $options['hr_max'] : self::hr_max();
        if ($hrMax <= 0) {
            $hrMax = self::DEFAULT_HR_MAX;
        }

        $warnings = [];
        $draft    = $format === self::FORMAT_TCX
            ? self::parse_tcx($xml, $warnings)
            : self::parse_gpx($xml, $warnings);

        $result = self::assemble($format, $draft, $hrMax, $warnings);

        // mapování sportu na číselník (case/mezery/interpunkce nehrají roli)
        $raw  = $result['activity_type_raw'];
        $code = null;

        if (is_string($raw) && $raw !== '') {
            $key  = self::normalize_alias($raw);
            $code = $key === '' ? null : ($sportMap[$key] ?? null);

            // hlášku dávej jen když je mapování vůbec nastavené (jinak by to
            // u každého souboru spamovalo do doby, než se doplní gpx_alias)
            if ($code === null && $sportMap !== []) {
                $warnings[] = 'Sport „' . $raw . '“ se nepodařilo namapovat na číselník sportů.';
            }
        }

        $result['activity_type_code'] = $code;
        $result['warnings']           = $warnings;

        return $result;
    }

    /**
     * Detekce formátu podle kořenového elementu (spec 1).
     *
     * Čte se jen začátek souboru – první skutečný element po prologu/komentáři.
     *
     * @throws RuntimeException
     */
    public static function detect_format(string $path): string
    {
        if (!is_file($path) || !is_readable($path)) {
            throw new RuntimeException('Soubor se nepodařilo přečíst.');
        }

        $head = @file_get_contents($path, false, null, 0, self::DETECT_BYTES);

        if (!is_string($head) || $head === '') {
            throw new RuntimeException('Soubor se nepodařilo přečíst.');
        }

        $head = self::strip_bom($head);
        // komentáře pryč, aby <gpx> v komentáři neovlivnil detekci
        $head = (string) preg_replace('/<!--.*?-->/s', '', $head);

        // první element = za "<" následuje písmeno/podtržítko
        // (přeskočí XML prolog, DOCTYPE, komentáře i bílé znaky)
        if (preg_match('/<[ \t\r\n]*([A-Za-z_][A-Za-z0-9_.:\-]*)/', $head, $m) !== 1) {
            throw new RuntimeException('Neznámý formát souboru (chybí kořenový element).');
        }

        $root = strtolower($m[1]);

        // prefix namespace pryč (např. "tcx:TrainingCenterDatabase")
        $colon = strrpos($root, ':');

        if ($colon !== false) {
            $root = substr($root, $colon + 1);
        }

        if ($root === 'trainingcenterdatabase') {
            return self::FORMAT_TCX;
        }

        if ($root === 'gpx') {
            return self::FORMAT_GPX;
        }

        throw new RuntimeException('Neznámý formát souboru (očekávám TCX nebo GPX).');
    }

    /**
     * Mapa sportů z DB: klíč = normalizovaný alias, hodnota = sport_types.code.
     *
     * Sloupec gpx_alias je pipe-separated ("Biking|Cycling"), takže jeden sport
     * může mít víc aliasů. Když sloupec v DB ještě není (starší instalace) nebo
     * je DB nedostupná, vrátí prázdné pole – parser tím pádem jen nenamapuje
     * sport (activity_type_code = NULL), ale nic nespadne.
     *
     * @return array<string, string>
     */
    public static function sport_map_from_db(): array
    {
        static $cache = null;

        if ($cache !== null) {
            return $cache;
        }

        $pdo = self::connect();

        if ($pdo === null) {
            return $cache = [];
        }

        try {
            if (!self::has_column($pdo, 'sport_types', 'gpx_alias')) {
                return $cache = [];
            }

            $rows = $pdo->query(
                "SELECT code, gpx_alias
                   FROM sport_types
                  WHERE gpx_alias IS NOT NULL AND gpx_alias <> ''
                  ORDER BY sort, id"
            )->fetchAll();
        } catch (Throwable $e) {
            // DB nemusí být dostupná (CLI test, výpadek) – mapování je nepovinné
            return $cache = [];
        }

        $map = [];

        foreach ($rows as $row) {
            $code = (string) ($row['code'] ?? '');

            if ($code === '') {
                continue;
            }

            foreach (explode('|', (string) $row['gpx_alias']) as $alias) {
                $key = self::normalize_alias($alias);

                // první sport vyhrává (když má dva sporty stejný alias)
                if ($key !== '' && !isset($map[$key])) {
                    $map[$key] = $code;
                }
            }
        }

        return $cache = $map;
    }

    /**
     * Vlastní mapa alias=>code na normalizované klíče (kvůli case/mezerám).
     * Klíč smí být i pipe-separated ("Biking|Cycling") jako v DB.
     *
     * @param array<string, string> $map
     * @return array<string, string>
     */
    private static function normalize_map(array $map): array
    {
        $out = [];

        foreach ($map as $alias => $code) {
            if (!is_string($code) || $code === '') {
                continue;
            }

            foreach (explode('|', (string) $alias) as $one) {
                $key = self::normalize_alias($one);

                if ($key !== '' && !isset($out[$key])) {
                    $out[$key] = $code;
                }
            }
        }

        return $out;
    }

    /**
     * Normalizace názvu sportu pro porovnání: malá písmena, bez mezer a interpunkce.
     * "Trail Running", "trailrunning" i "Trail-Running" → "trailrunning".
     */
    private static function normalize_alias(string $alias): string
    {
        $alias = function_exists('mb_strtolower')
            ? mb_strtolower(trim($alias), 'UTF-8')
            : strtolower(trim($alias));

        return (string) preg_replace('/[^a-z0-9]+/u', '', $alias);
    }

    /** Max. TF pro HR zóny (config.php → HR_MAX, jinak 180). */
    private static function hr_max(): int
    {
        return defined('HR_MAX') ? (int) HR_MAX : self::DEFAULT_HR_MAX;
    }

    /**
     * PDO připojení pro mapování sportů: primárně db() z api/bootstrap.php
     * (když je načtený), jinak vlastní spojení z konstant config.php.
     * Null = DB není k dispozici.
     */
    private static function connect(): ?PDO
    {
        static $pdo = null;
        static $tried = false;

        if ($tried) {
            return $pdo;
        }

        $tried = true;

        if (function_exists('db')) {
            try {
                $existing = db();

                if ($existing instanceof PDO) {
                    $pdo = $existing;
                }
            } catch (Throwable $e) {
                $pdo = null;
            }
        }

        if ($pdo instanceof PDO) {
            return $pdo;
        }

        // Parser může běžet i bez api/bootstrap.php (CLI test) – config si načte sám
        if (!defined('DB_NAME') && is_file(__DIR__ . '/../config/config.php')) {
            require_once __DIR__ . '/../config/config.php';
        }

        if (!defined('DB_NAME')) {
            return null;
        }

        $host   = defined('DB_HOST') ? (string) DB_HOST : '127.0.0.1';
        $dbName = (string) DB_NAME;
        $charset = defined('DB_CHARSET') ? (string) DB_CHARSET : 'utf8mb4';

        try {
            $pdo = new PDO(
                'mysql:host=' . $host . ';dbname=' . $dbName . ';charset=' . $charset,
                defined('DB_USER') ? (string) DB_USER : '',
                defined('DB_PASS') ? (string) DB_PASS : '',
                [
                    PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
                    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                    PDO::ATTR_EMULATE_PREPARES   => false,
                    PDO::ATTR_TIMEOUT            => 3,
                ]
            );
        } catch (Throwable $e) {
            $pdo = null;
        }

        return $pdo;
    }

    /** Má tabulka sloupec? (kvůli instalacím bez gpx_alias) */
    private static function has_column(PDO $pdo, string $table, string $column): bool
    {
        if (preg_match('/^[a-z0-9_]+$/', $table) !== 1 || preg_match('/^[a-z0-9_]+$/', $column) !== 1) {
            return false;
        }

        try {
            $stmt = $pdo->query("SHOW COLUMNS FROM " . $table . " LIKE " . $pdo->quote($column));

            return $stmt !== false && $stmt->fetch() !== false;
        } catch (Throwable $e) {
            return false;
        }
    }

    // =================================================================
    // Načtení XML
    // =================================================================

    /**
     * Načte soubor jako SimpleXML. Entity se nenačítají z okolí (LIBXML_NONET).
     *
     * @throws RuntimeException když soubor není platné XML
     */
    private static function load_xml(string $path): SimpleXMLElement
    {
        $raw = @file_get_contents($path);

        if (!is_string($raw)) {
            throw new RuntimeException('Soubor se nepodařilo přečíst.');
        }

        if (trim($raw) === '') {
            throw new RuntimeException('Soubor je prázdný.');
        }

        $previous = libxml_use_internal_errors(true);
        libxml_clear_errors();

        $xml = simplexml_load_string($raw, SimpleXMLElement::class, LIBXML_NONET | LIBXML_COMPACT);

        $errors = libxml_get_errors();
        libxml_clear_errors();
        libxml_use_internal_errors($previous);

        if ($xml === false) {
            $detail = isset($errors[0]) ? trim($errors[0]->message) : '';

            throw new RuntimeException(
                'Soubor není platné XML' . ($detail !== '' ? ' (' . $detail . ')' : '') . '.'
            );
        }

        return $xml;
    }

    /** UTF-8 BOM na začátku souboru (některé editory ho přidají). */
    private static function strip_bom(string $text): string
    {
        return str_starts_with($text, "\xEF\xBB\xBF") ? substr($text, 3) : $text;
    }

    // =================================================================
    // TCX
    // =================================================================

    /**
     * TCX = TrainingCenterDatabase → Activities/Activity/Lap/Track/Trackpoint.
     *
     * @param array<int, string> $warnings
     * @return array<string, mixed> koncept (draft) pro self::assemble()
     */
    private static function parse_tcx(SimpleXMLElement $xml, array &$warnings): array
    {
        $draft = [
            'activity_type_raw' => null,
            'started_at'        => null,
            'duration_s'        => null,
            'distance_m'        => null,
            'avg_hr'            => null,
            'max_hr'            => null,
            'calories'          => null,
            'cadence_lap'       => null,
            'max_speed_mps'     => null,
            'moving_time_s'     => null,
            'points'            => [],
        ];

        $activities = self::kids($xml, 'Activities');

        if ($activities === []) {
            $warnings[] = 'TCX neobsahuje žádnou aktivitu.';

            return $draft;
        }

        $list = self::kids($activities[0], 'Activity');

        if ($list === []) {
            $warnings[] = 'TCX neobsahuje žádnou aktivitu.';

            return $draft;
        }

        // Multisport (triatlon) = víc <Activity>, bereme první (spec 2)
        if (count($list) > 1) {
            $warnings[] = 'TCX obsahuje víc sportů, načten první.';
        }

        $activity = $list[0];
        $draft['activity_type_raw'] = self::attr($activity, 'Sport');

        // <Id> = ISO 8601 čas začátku v UTC
        $id = self::text($activity, 'Id');

        if ($id !== null && $id !== '') {
            $draft['started_at'] = self::iso_datetime($id);

            if ($draft['started_at'] === null) {
                $warnings[] = 'Čas začátku (Id) se nepodařilo přečíst.';
            }
        }

        $laps = self::kids($activity, 'Lap');

        if ($laps === []) {
            $warnings[] = 'TCX neobsahuje žádné kolo (Lap).';
        }

        $totalTime  = 0.0;
        $hasTime    = false;
        $totalDist  = 0.0;
        $hasDist    = false;
        $calories   = 0;
        $hasCal     = false;
        $hrWeighted = 0.0;
        $hrWeight   = 0.0;
        $maxHr      = null;
        $cadWeighted = 0.0;
        $cadWeight   = 0.0;
        $maxSpeed   = null;
        $points     = [];

        foreach ($laps as $lap) {
            $lapTime = self::num($lap, 'TotalTimeSeconds');

            if ($lapTime !== null) {
                $lapTime    = max(0.0, $lapTime);
                $totalTime += $lapTime;
                $hasTime    = true;
            }

            $lapDist = self::num($lap, 'DistanceMeters');

            if ($lapDist !== null) {
                $totalDist += max(0.0, $lapDist);
                $hasDist    = true;
            }

            $lapCal = self::num($lap, 'Calories');

            if ($lapCal !== null) {
                $calories += (int) round($lapCal);
                $hasCal    = true;
            }

            // průměrné HR jednotlivých kol → vážený průměr podle času kola
            $lapHr = self::hr_of(self::kid($lap, 'AverageHeartRateBpm'));

            if ($lapHr !== null) {
                $weight      = ($lapTime !== null && $lapTime > 0) ? $lapTime : 1.0;
                $hrWeighted += $lapHr * $weight;
                $hrWeight   += $weight;
            }

            $lapMaxHr = self::hr_of(self::kid($lap, 'MaximumHeartRateBpm'));

            if ($lapMaxHr !== null) {
                $maxHr = $maxHr === null ? $lapMaxHr : max($maxHr, $lapMaxHr);
            }

            // kadence kola (TCX Lap/Cadence = průměr kola) → vážený průměr
            $lapCad = self::num($lap, 'Cadence');

            if ($lapCad !== null) {
                $weight       = ($lapTime !== null && $lapTime > 0) ? $lapTime : 1.0;
                $cadWeighted += $lapCad * $weight;
                $cadWeight   += $weight;
            }

            $lapSpeed = self::num($lap, 'MaximumSpeed');

            if ($lapSpeed !== null) {
                $maxSpeed = $maxSpeed === null ? $lapSpeed : max($maxSpeed, $lapSpeed);
            }

            foreach (self::kids($lap, 'Track') as $track) {
                foreach (self::kids($track, 'Trackpoint') as $point) {
                    $points[] = self::tcx_point($point);
                }
            }
        }

        if ($hasTime) {
            $draft['duration_s'] = (int) round($totalTime);
        }

        if ($hasDist) {
            $draft['distance_m'] = $totalDist;
        }

        if ($hasCal) {
            $draft['calories'] = $calories;
        }

        if ($hrWeight > 0) {
            $draft['avg_hr'] = (int) round($hrWeighted / $hrWeight);
        }

        $draft['max_hr']        = $maxHr;
        $draft['cadence_lap']   = $cadWeight > 0 ? (int) round($cadWeighted / $cadWeight) : null;
        $draft['max_speed_mps'] = $maxSpeed;
        $draft['points']        = $points;

        // Bez trackpointů (treadmill, bazén) zůstávají jen agregáty kol (spec 2)
        if ($points === []) {
            $warnings[] = 'Soubor neobsahuje trackpointy, některé metriky dopočítány z lap agregátů.';
            $draft['moving_time_s'] = $hasTime ? (int) round($totalTime) : null;
        }

        return $draft;
    }

    /**
     * Jeden TCX <Trackpoint> → interní bod.
     *
     * @return array<string, mixed>
     */
    private static function tcx_point(SimpleXMLElement $tp): array
    {
        $position = self::kid($tp, 'Position');
        $time     = self::text($tp, 'Time');

        return [
            't'     => ($time !== null && $time !== '') ? self::iso_timestamp($time) : null,
            'dist'  => self::num($tp, 'DistanceMeters'),
            'ele'   => self::num($tp, 'AltitudeMeters'),
            'lat'   => $position === null ? null : self::num($position, 'LatitudeDegrees'),
            'lon'   => $position === null ? null : self::num($position, 'LongitudeDegrees'),
            'hr'    => self::hr_of(self::kid($tp, 'HeartRateBpm')),
            'cad'   => self::int_or_null(self::num($tp, 'Cadence')),
            'power' => self::extension_num($tp, ['Watts', 'Power', 'power']),
        ];
    }

    // =================================================================
    // GPX
    // =================================================================

    /**
     * GPX → první <trk>, všechny <trkseg>/<trkpt>.
     *
     * Vzdálenost se počítá haversinem (GPX nemá kumulativní vzdálenost),
     * tepy/kadenci/power bereme z <extensions> (Garmin: gpxtpx:hr, gpxtpx:cad).
     *
     * @param array<int, string> $warnings
     * @return array<string, mixed>
     */
    private static function parse_gpx(SimpleXMLElement $xml, array &$warnings): array
    {
        $draft = [
            'activity_type_raw' => null,
            'started_at'        => null,
            'duration_s'        => null,
            'distance_m'        => null,
            'avg_hr'            => null,
            'max_hr'            => null,
            'calories'          => null,
            'cadence_lap'       => null,
            'max_speed_mps'     => null,
            'moving_time_s'     => null,
            'points'            => [],
        ];

        $tracks = self::kids($xml, 'trk');

        if ($tracks === []) {
            $warnings[] = 'GPX neobsahuje žádnou trasu (trk).';

            return $draft;
        }

        if (count($tracks) > 1) {
            $warnings[] = 'GPX obsahuje víc tras, načtena první.';
        }

        $track = $tracks[0];

        // <trk><type> = sport (u Garminu/Stravy), někdy až v extensions
        $type = self::text($track, 'type');

        if ($type === null || $type === '') {
            $extensions = self::kid($track, 'Extensions');
            $type       = $extensions === null ? null : self::first_value($extensions, ['type']);
        }

        $draft['activity_type_raw'] = ($type === null || $type === '') ? null : $type;

        $points = [];

        foreach (self::kids($track, 'trkseg') as $segment) {
            foreach (self::kids($segment, 'trkpt') as $pt) {
                $time = self::text($pt, 'time');

                $points[] = [
                    't'     => ($time !== null && $time !== '') ? self::iso_timestamp($time) : null,
                    'dist'  => null,
                    'ele'   => self::num($pt, 'ele'),
                    'lat'   => self::attr_num($pt, 'lat'),
                    'lon'   => self::attr_num($pt, 'lon'),
                    'hr'    => self::int_or_null(self::extension_num($pt, ['hr'])),
                    'cad'   => self::int_or_null(self::extension_num($pt, ['cad'])),
                    'power' => self::int_or_null(self::extension_num($pt, ['power', 'Power', 'watts'])),
                ];
            }
        }

        $draft['points'] = $points;

        if ($points === []) {
            $warnings[] = 'GPX neobsahuje žádné trackpointy.';

            return $draft;
        }

        // Čas začátku: první trackpoint s časem, jinak <metadata><time>
        $firstTs = null;
        $lastTs  = null;

        foreach ($points as $point) {
            if ($point['t'] === null) {
                continue;
            }

            if ($firstTs === null) {
                $firstTs = $point['t'];
            }

            $lastTs = $point['t'];
        }

        if ($firstTs === null) {
            $metadata  = self::kid($xml, 'metadata');
            $metaTime  = $metadata === null ? null : self::text($metadata, 'time');
            $metaTs    = ($metaTime !== null && $metaTime !== '') ? self::iso_timestamp($metaTime) : null;

            if ($metaTs !== null) {
                $draft['started_at'] = self::timestamp_datetime($metaTs);
                $warnings[]          = 'Trackpointy neobsahují čas, použit čas z <metadata>.';
            } else {
                $warnings[] = 'Soubor neobsahuje časy, dobu trvání nelze spočítat.';
            }
        } else {
            $draft['started_at'] = self::timestamp_datetime($firstTs);

            if ($lastTs !== null && $lastTs > $firstTs) {
                $draft['duration_s'] = $lastTs - $firstTs;
            }
        }

        return $draft;
    }

    // =================================================================
    // Výpočty ze trackpointů (společné pro TCX i GPX)
    // =================================================================

    /**
     * Z trackpointů spočítá pohybový čas, výšky, zóny, splity a doplňkové údaje.
     *
     * @param array<int, array<string, mixed>> $points
     * @return array<string, mixed>
     */
    private static function analyse(array $points, int $hrMax): array
    {
        $res = [
            'started_at'       => null,
            'duration_s'       => null,
            'distance_m'       => null,
            'moving_time_s'    => null,
            'avg_hr'           => null,
            'max_hr'           => null,
            'avg_cadence'      => null,
            'avg_power_w'      => null,
            'max_power_w'      => null,
            'avg_speed_mps'    => null,
            'max_speed_mps'    => null,
            'elevation_gain_m' => null,
            'elevation_loss_m' => null,
            'hr_zones'         => null,
            'splits'           => [],
        ];

        $count = count($points);

        if ($count === 0) {
            return $res;
        }

        // --- kumulativní vzdálenost ------------------------------------
        // TCX: DistanceMeters roste s ujetou vzdáleností (funguje i v bazénu).
        // GPX: haversine mezi po sobě jdoucími body; body bez pozice se přeskočí.
        $cum     = [];
        $running = 0.0;
        $hasCum  = false;

        for ($i = 0; $i < $count; $i++) {
            $point = $points[$i];

            if ($point['dist'] !== null) {
                $running = max($running, (float) $point['dist']);
                $cum[$i] = $running;
                $hasCum  = true;
            } elseif ($point['lat'] !== null && $point['lon'] !== null) {
                if ($i > 0 && $points[$i - 1]['lat'] !== null && $points[$i - 1]['lon'] !== null) {
                    $running += self::haversine(
                        (float) $points[$i - 1]['lat'],
                        (float) $points[$i - 1]['lon'],
                        (float) $point['lat'],
                        (float) $point['lon']
                    );
                }

                $cum[$i] = $running;
                $hasCum  = true;
            } else {
                $cum[$i] = null;
            }
        }

        if ($hasCum) {
            $furthest = 0.0;

            foreach ($cum as $value) {
                if ($value !== null && $value > $furthest) {
                    $furthest = $value;
                }
            }

            $res['distance_m'] = $furthest;
        }

        // --- časy ------------------------------------------------------
        $firstTs = null;
        $lastTs  = null;

        foreach ($points as $point) {
            if ($point['t'] === null) {
                continue;
            }

            if ($firstTs === null) {
                $firstTs = $point['t'];
            }

            $lastTs = $point['t'];
        }

        if ($firstTs !== null) {
            $res['started_at'] = self::timestamp_datetime($firstTs);

            if ($lastTs !== null && $lastTs > $firstTs) {
                $res['duration_s'] = $lastTs - $firstTs;
            }
        }

        // --- průchod dvojicemi bodů ------------------------------------
        $moving      = 0.0;
        $movingKnown = false;
        $gain        = 0.0;
        $loss        = 0.0;
        $eleSeen     = false;
        $prevEle     = null;
        $maxSpeed    = null;
        $hrSum       = 0;
        $hrCount     = 0;
        $hrPeak      = null;
        $cadSum      = 0;
        $cadCount    = 0;
        $powerSum    = 0.0;
        $powerCount  = 0;
        $powerPeak   = null;
        $zones       = ['z1' => 0.0, 'z2' => 0.0, 'z3' => 0.0, 'z4' => 0.0, 'z5' => 0.0];
        $zonesKnown  = false;

        for ($i = 0; $i < $count; $i++) {
            $point = $points[$i];

            if ($point['hr'] !== null) {
                $hrSum += $point['hr'];
                $hrCount++;
                $hrPeak = $hrPeak === null ? $point['hr'] : max($hrPeak, $point['hr']);
            }

            if ($point['cad'] !== null) {
                $cadSum += $point['cad'];
                $cadCount++;
            }

            if ($point['power'] !== null) {
                $powerSum += (float) $point['power'];
                $powerCount++;
                $powerPeak = $powerPeak === null
                    ? (int) round((float) $point['power'])
                    : max($powerPeak, (int) round((float) $point['power']));
            }

            if ($point['ele'] !== null) {
                if ($prevEle !== null) {
                    $diff = (float) $point['ele'] - $prevEle;

                    // menší rozdíl = šum výškoměru (spec 5)
                    if (abs($diff) >= self::ELEVATION_NOISE_M) {
                        if ($diff > 0) {
                            $gain += $diff;
                        } else {
                            $loss += -$diff;
                        }
                    }
                }

                $prevEle = (float) $point['ele'];
                $eleSeen = true;
            }

            if ($i === 0) {
                continue;
            }

            $previous = $points[$i - 1];

            if ($point['t'] === null || $previous['t'] === null) {
                continue;
            }

            $dt = $point['t'] - $previous['t'];

            // díra v záznamu (víc než 60 s) se nepočítá nikam (spec 4 a 6)
            if ($dt <= 0 || $dt > self::MAX_GAP_S) {
                continue;
            }

            $moved = null;

            if ($cum[$i] !== null && $cum[$i - 1] !== null) {
                $moved       = $cum[$i] - $cum[$i - 1];
                $movingKnown = true;

                // stojí (vzdálenost se nezměnila) → čas se do pohybu nepočítá
                if ($moved > 0) {
                    $moving += $dt;
                }
            }

            $zone = self::zone_for_hr($point['hr'], $hrMax);

            if ($zone !== null) {
                $zones[$zone] += $dt;
                $zonesKnown    = true;
            }

            if ($moved !== null && $moved > 0 && $dt >= self::MAX_SPEED_MIN_DT_S) {
                $speed = $moved / $dt;

                if ($maxSpeed === null || $speed > $maxSpeed) {
                    $maxSpeed = $speed;
                }
            }
        }

        if ($movingKnown) {
            $res['moving_time_s'] = (int) round($moving);
        }

        if ($eleSeen) {
            $res['elevation_gain_m'] = (int) round($gain);
            $res['elevation_loss_m'] = (int) round($loss);
        }

        if ($hrCount > 0) {
            $res['avg_hr'] = (int) round($hrSum / $hrCount);
            $res['max_hr'] = $hrPeak;
        }

        if ($cadCount > 0) {
            $res['avg_cadence'] = (int) round($cadSum / $cadCount);
        }

        if ($powerCount > 0) {
            $res['avg_power_w'] = (int) round($powerSum / $powerCount);
            $res['max_power_w'] = $powerPeak;
        }

        if ($zonesKnown) {
            $res['hr_zones'] = array_map(
                static fn (float $seconds): int => (int) round($seconds),
                $zones
            );
        }

        if ($maxSpeed !== null) {
            $res['max_speed_mps'] = round($maxSpeed, 2);
        }

        if ($firstTs !== null) {
            $res['splits'] = self::splits($points, $cum, $firstTs);
        }

        return $res;
    }

    /**
     * Splity po 1 km (spec 7): čas průletu kilometru a průměrné HR v něm.
     *
     * @param array<int, array<string, mixed>> $points
     * @param array<int, float|null>           $cum
     * @return array<int, array<string, mixed>>
     */
    private static function splits(array $points, array $cum, int $firstTs): array
    {
        $count  = count($points);
        $splits = [];
        $nextKm = 1;
        $from   = 0;    // první index aktuálního kilometru (kvůli avg_hr)

        for ($i = 1; $i < $count; $i++) {
            if ($cum[$i] === null || $cum[$i - 1] === null) {
                continue;
            }

            // jeden krok může přeskočit víc kilometrů (řídké vzorkování)
            while ($cum[$i] >= $nextKm * self::SPLIT_DISTANCE_M) {
                $crossed = null;

                if ($points[$i]['t'] !== null && $points[$i - 1]['t'] !== null) {
                    $span = $cum[$i] - $cum[$i - 1];
                    $stop = $nextKm * self::SPLIT_DISTANCE_M;

                    $ratio = $span > 0 ? ($stop - $cum[$i - 1]) / $span : 1.0;
                    $ratio = max(0.0, min(1.0, $ratio));

                    $crossed = $points[$i - 1]['t']
                        + $ratio * ($points[$i]['t'] - $points[$i - 1]['t']);
                }

                if ($crossed !== null) {
                    $splits[] = [
                        'km'     => $nextKm,
                        'time_s' => (int) round($crossed - $firstTs),
                        'avg_hr' => self::slice_avg_hr($points, $from, $i),
                    ];
                }

                $nextKm++;
            }

            $from = $i;
        }

        return $splits;
    }

    /**
     * Průměrné HR z bodů <from, to> (null = v úseku žádné HR není).
     *
     * @param array<int, array<string, mixed>> $points
     */
    private static function slice_avg_hr(array $points, int $from, int $to): ?int
    {
        $sum   = 0;
        $count = 0;

        for ($i = $from; $i <= $to; $i++) {
            if ($points[$i]['hr'] === null) {
                continue;
            }

            $sum += $points[$i]['hr'];
            $count++;
        }

        return $count === 0 ? null : (int) round($sum / $count);
    }

    // =================================================================
    // Spojení agregátů z kol a z trackpointů
    // =================================================================

    /**
     * Sestaví výstupní pole: agregáty z <Lap> mají přednost, co chybí,
     * dopočítá se z trackpointů (spec 2 a 3).
     *
     * @param array<string, mixed> $draft
     * @param array<int, string>   $warnings
     * @return array<string, mixed>
     */
    private static function assemble(string $format, array $draft, int $hrMax, array &$warnings): array
    {
        $points = is_array($draft['points'] ?? null) ? $draft['points'] : [];
        $stats  = self::analyse($points, $hrMax);

        $startedAt = $draft['started_at'] ?? null;

        if (!$startedAt instanceof DateTimeImmutable) {
            $startedAt = $stats['started_at'];
        }

        if (!$startedAt instanceof DateTimeImmutable) {
            $warnings[] = 'Soubor neobsahuje čas začátku, datum aktivity chybí.';
        }

        $duration = self::first_not_null($draft['duration_s'] ?? null, $stats['duration_s']);
        $distance = self::first_not_null($draft['distance_m'] ?? null, $stats['distance_m']);
        $moving   = self::first_not_null($stats['moving_time_s'], $draft['moving_time_s'] ?? null);
        $avgHr    = self::first_not_null($draft['avg_hr'] ?? null, $stats['avg_hr']);
        $maxHr    = self::first_not_null($draft['max_hr'] ?? null, $stats['max_hr']);
        $cadence  = self::first_not_null($draft['cadence_lap'] ?? null, $stats['avg_cadence']);
        $maxSpeed = self::first_not_null($draft['max_speed_mps'] ?? null, $stats['max_speed_mps']);

        // průměrná rychlost = vzdálenost / celkový čas (spec 3)
        $avgSpeed = null;
        $base     = self::first_not_null($duration, $moving);

        if ($distance !== null && $distance > 0 && $base !== null && $base > 0) {
            $avgSpeed = round((float) $distance / (float) $base, 2);
        }

        if ($avgSpeed === null) {
            $avgSpeed = $stats['avg_speed_mps'];
        }

        $zones  = $stats['hr_zones'];
        $splits = $stats['splits'];

        if ($zones === null && $points !== []) {
            $warnings[] = 'Soubor neobsahuje HR data, zóny nebudou spočítány.';
        }

        $analysis = null;

        if ($zones !== null || $splits !== []) {
            $analysis = ['hr_zones' => $zones, 'splits' => $splits];
        }

        return [
            'source_format'      => $format,
            'activity_type_raw'  => $draft['activity_type_raw'] ?? null,
            'activity_type_code' => null,
            'started_at'         => $startedAt,
            'activity_date'      => $startedAt instanceof DateTimeImmutable
                ? $startedAt->format('Y-m-d')
                : null,
            'duration_s'         => $duration,
            'moving_time_s'      => $moving,
            'distance_m'         => $distance === null ? null : (int) round((float) $distance),
            'avg_hr'             => $avgHr,
            'max_hr'             => $maxHr,
            'calories'           => $draft['calories'] ?? null,
            'avg_cadence'        => $cadence,
            'avg_speed_mps'      => $avgSpeed,
            'max_speed_mps'      => $maxSpeed === null ? null : round((float) $maxSpeed, 2),
            'elevation_gain_m'   => $stats['elevation_gain_m'],
            'elevation_loss_m'   => $stats['elevation_loss_m'],
            'avg_power_w'        => $stats['avg_power_w'],
            'max_power_w'        => $stats['max_power_w'],
            'raw_analysis_json'  => $analysis,
            'warnings'           => $warnings,
        ];
    }

    // =================================================================
    // Pomocné funkce: XML, čísla, čas, matematika
    // =================================================================

    /**
     * Všichni potomci daného jména (namespace-agnosticky).
     *
     * SimpleXML zpřístupňuje prvky bez prefixu rovnou přes vlastnost; když
     * dokument používá prefix (např. ns3:Activity), zkusíme XPath podle
     * local-name(), takže je jedno, jaký prefix soubor má.
     *
     * @return array<int, SimpleXMLElement>
     */
    private static function kids(SimpleXMLElement $element, string $name): array
    {
        $out = [];

        if (count($element->{$name}) > 0) {
            foreach ($element->{$name} as $child) {
                $out[] = $child;
            }

            return $out;
        }

        $found = $element->xpath('./*[local-name()="' . $name . '"]');

        if (is_array($found)) {
            foreach ($found as $child) {
                $out[] = $child;
            }
        }

        return $out;
    }

    /** První potomek daného jména nebo null. */
    private static function kid(SimpleXMLElement $element, string $name): ?SimpleXMLElement
    {
        $children = self::kids($element, $name);

        return $children === [] ? null : $children[0];
    }

    /** Text potomka (null = potomek není, '' = je prázdný). */
    private static function text(SimpleXMLElement $element, string $name): ?string
    {
        $child = self::kid($element, $name);

        return $child === null ? null : trim((string) $child);
    }

    /** Číslo z potomka (null = chybí nebo to není číslo). */
    private static function num(SimpleXMLElement $element, string $name): ?float
    {
        $text = self::text($element, $name);

        return ($text === null || $text === '' || !is_numeric($text)) ? null : (float) $text;
    }

    /** Hodnota atributu (null = atribut není). */
    private static function attr(SimpleXMLElement $element, string $name): ?string
    {
        $attributes = $element->attributes();

        if ($attributes === null) {
            return null;
        }

        // iterace místo count() – attributes() není seznam prvků a count()
        // u atributů nevrací spolehlivě; iterace projde i hodnotu "0"
        foreach ($attributes as $key => $value) {
            if ($key !== $name) {
                continue;
            }

            $text = trim((string) $value);

            return $text === '' ? null : $text;
        }

        return null;
    }

    /** Číslo z atributu (null = chybí nebo to není číslo). */
    private static function attr_num(SimpleXMLElement $element, string $name): ?float
    {
        $value = self::attr($element, $name);

        return ($value === null || !is_numeric($value)) ? null : (float) $value;
    }

    /**
     * Číslo z první nalezené značky kdekoliv v podstromu (namespace-agnosticky).
     * GPX: gpxtpx:hr / gpxtpx:cad / power, TCX: ns3:Watts apod.
     *
     * @param array<int, string> $names názvy značek v pořadí priority
     */
    private static function extension_num(SimpleXMLElement $element, array $names): ?float
    {
        $value = self::first_value($element, $names);

        return ($value === null || !is_numeric($value)) ? null : (float) $value;
    }

    /**
     * Text první nalezené značky kdekoliv v podstromu (namespace-agnosticky).
     *
     * @param array<int, string> $names
     */
    private static function first_value(SimpleXMLElement $element, array $names): ?string
    {
        foreach ($names as $name) {
            $found = $element->xpath('.//*[local-name()="' . $name . '"]');

            if (!is_array($found)) {
                continue;
            }

            foreach ($found as $node) {
                $value = trim((string) $node);

                if ($value !== '') {
                    return $value;
                }
            }
        }

        return null;
    }

    /** HR z <HeartRateBpm><Value>, případně z textu samotného elementu. */
    private static function hr_of(?SimpleXMLElement $element): ?int
    {
        if ($element === null) {
            return null;
        }

        $value = self::num($element, 'Value');

        if ($value === null) {
            $raw = trim((string) $element);

            if ($raw === '' || !is_numeric($raw)) {
                return null;
            }

            $value = (float) $raw;
        }

        return $value > 0 ? (int) round($value) : null;
    }

    /** Float → int nebo null. */
    private static function int_or_null(?float $value): ?int
    {
        return $value === null ? null : (int) round($value);
    }

    /** ISO 8601 čas (UTC, "Z") → DateTimeImmutable v Europe/Prague. */
    private static function iso_datetime(string $value): ?DateTimeImmutable
    {
        $timestamp = self::iso_timestamp($value);

        return $timestamp === null ? null : self::timestamp_datetime($timestamp);
    }

    /** ISO 8601 čas → unixový timestamp (null = nepodařilo se přečíst). */
    private static function iso_timestamp(string $value): ?int
    {
        $value = trim($value);

        if ($value === '') {
            return null;
        }

        try {
            // timezone v řetězci (Z / +02:00) má přednost před výchozí
            $date = new DateTimeImmutable($value, new DateTimeZone('UTC'));
        } catch (Throwable $e) {
            return null;
        }

        return $date->getTimestamp();
    }

    /** Unixový timestamp → DateTimeImmutable v Europe/Prague. */
    private static function timestamp_datetime(int $timestamp): DateTimeImmutable
    {
        return (new DateTimeImmutable('@' . $timestamp))->setTimezone(new DateTimeZone(self::TIMEZONE));
    }

    /** Vzdálenost dvou souřadnic v metrech (haversine). */
    private static function haversine(float $lat1, float $lon1, float $lat2, float $lon2): float
    {
        $earth = 6371000.0;
        $dLat  = deg2rad($lat2 - $lat1);
        $dLon  = deg2rad($lon2 - $lon1);

        $a = sin($dLat / 2) ** 2
            + cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * sin($dLon / 2) ** 2;

        return 2 * $earth * asin(min(1.0, sqrt($a)));
    }

    /**
     * HR zóna podle % maxima (spec 6). Mimo 50–100 % vrací null
     * (takové hodnoty se do zón vůbec nezapočítávají).
     */
    private static function zone_for_hr(?int $hr, int $hrMax): ?string
    {
        if ($hr === null || $hrMax <= 0) {
            return null;
        }

        $percent = $hr / $hrMax * 100;

        if ($percent < 50 || $percent > 100) {
            return null;
        }

        if ($percent < 60) {
            return 'z1';
        }

        if ($percent < 70) {
            return 'z2';
        }

        if ($percent < 80) {
            return 'z3';
        }

        if ($percent < 90) {
            return 'z4';
        }

        return 'z5';
    }

    /**
     * První hodnota, která není null.
     *
     * @param mixed $first
     * @param mixed $second
     * @return mixed
     */
    private static function first_not_null($first, $second)
    {
        return $first !== null ? $first : $second;
    }
}
