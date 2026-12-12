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
 *   sport_hint         odhad sportu, když soubor říká jen "Other" (Walking/Running/…), jinak NULL
 *   activity_type_code kód ze sport_types.code (mapováno přes gpx_alias) nebo NULL
 *   activity_name      název trasy (GPX <trk><name>), jinak NULL
 *   started_at         DateTimeImmutable v Europe/Prague (nebo NULL)
 *   activity_date      'Y-m-d' v Europe/Prague (nebo NULL) – datum se počítá v Praze, ne v UTC
 *   duration_s         celkový čas včetně pauz (int|null)
 *   moving_time_s      čas v pohybu z trackpointů (int|null, NULL = nelze spočítat)
 *   distance_m         vzdálenost (int|null)
 *   avg_hr, max_hr     tepy (int|null)
 *   hr1_s … hr5_s      časy v HR zónách v sekundách (int|null, null = bez HR dat);
 *                      meze zón jsou v config.php → HR_ZONES
 *   hr_zones_source    'points' (z trackpointů), 'laps' (odhad z průměru kol)
 *                      nebo null (žádná HR data)
 *   hr_zones_bands     meze zón použité pro výpočet (pro popisky v UI)
 *   calories           kcal (int|null)
 *   avg_cadence        kadence (int|null)
 *   max_cadence        maximální kadence (int|null)
 *   steps              záběry (plavání) / tempa (veslování) z ns3:Steps (int|null)
 *   avg_speed_mps      průměrná rychlost m/s (float|null, 2 desetinná místa)
 *   max_speed_mps      maximální rychlost m/s (float|null)
 *   elevation_gain_m   nastoupané metry (int|null)
 *   elevation_loss_m   sestoupené metry (int|null)
 *   avg_power_w        průměrné watty (int|null)
 *   max_power_w        maximální watty (int|null)
 *   raw_analysis_json  všechny souhrnné statistiky (bez trackpointů) pro pozdější
 *                      zpracování: source, sport, časy, vzdálenost, rychlosti, HR,
 *                      kadence, výšky, power, teplota, hr_zones, splits, laps
 *                      (NULL = ze souboru se nepodařilo nic spočítat)
 *   track_points       body trasy pro mapu (fáze 23): pole [lat, lon, ele]
 *                      (ele chybí, když soubor výšku nemá); max. MAX_TRACK_POINTS
 *                      bodů, rovnoměrně podvzorkované, souřadnice na 6 míst.
 *                      Do raw_analysis_json se záměrně nedávají (jsou velké).
 *   warnings           pole hlášek pro uživatele (nejsou to chyby)
 *
 * Chybějící data = NULL + hláška ve warnings. RuntimeException padá jen když
 * soubor nejde přečíst, není to platné XML nebo to není TCX/GPX.
 *
 * Tepové zóny se nastavují v config.php (HR_ZONES – meze v bpm, HR_MAX).
 * Když tam HR_ZONES není, spočítají se z HR_MAX procenty (60/70/80/90 %).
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

    /**
     * Meze zón v % maxima – používají se jen jako náhrada, když v config.php
     * není HR_ZONES (60 % = začátek Z2, 90 % = začátek Z5).
     */
    private const HR_ZONE_PERCENT_BOUNDS = [60, 70, 80, 90];

    /** Názvy zón pro popisky, když je config.php neuvádí. */
    private const HR_ZONE_DEFAULT_NAMES = ['zahřátí', 'lehká', 'aerobní', 'prahová', 'maximální'];

    /** Cache mezí zón podle maxima (počítá se pro každý bod). */
    private static array $bandsCache = [];

    /** Kolik bajtů ze začátku souboru stačí na detekci formátu. */
    private const DETECT_BYTES = 8192;

    /** Menší celková vzdálenost = hodinky vzdálenost nezaznamenaly (rotoped, kardio). */
    private const MIN_DISTANCE_M = 1.0;

    /** Verze struktury raw_analysis_json (pro pozdější zpracování). */
    public const ANALYSIS_VERSION = 2;

    /**
     * Maximum bodů trasy v `track_points` (a tím i v gpx_activity_points).
     *
     * 2 000 bodů stačí na plynulou trasu i v detailu (při 6 desetinných
     * místech je to ~0,1 m) a zároveň to udrží JSON parse odpovědi i zápis
     * do DB v rozumné velikosti (jedna aktivita = max. ~60 kB bodů).
     * Delší trasy se rovnoměrně podvzorkují (první a poslední bod zůstávají),
     * takže tvar trasy i její začátek/konec sedí.
     */
    public const MAX_TRACK_POINTS = 2000;

    /** Sporty, u kterých nemá cenu věřit názvu a zkusí se odhad z dat. */
    private const VAGUE_SPORTS = ['other', 'unknown', 'workout', 'training', 'activity'];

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

        // Body trasy pro mapu (fáze 23) – jen pro klienta / DB, do
        // raw_analysis_json se nedávají (jsou velké a nejsou to statistiky).
        $result['track_points'] = self::track_points(
            is_array($draft['points'] ?? null) ? $draft['points'] : []
        );

        // mapování sportu na číselník (case/mezery/interpunkce nehrají roli)
        // 1) co napsaly hodinky, 2) když je to jen "Other", odhad z dat
        $raw      = $result['activity_type_raw'];
        $hint     = $result['sport_hint'];
        $code     = self::map_sport(is_string($raw) ? $raw : null, $sportMap);
        $hintCode = $code === null ? self::map_sport($hint, $sportMap) : null;

        if ($hintCode !== null) {
            $code = $hintCode;
        }

        // hlášku dávej jen když je mapování vůbec nastavené (jinak by to
        // u každého souboru spamovalo do doby, než se doplní gpx_alias)
        if ($code === null && $sportMap !== []) {
            $label = is_string($raw) && $raw !== '' ? $raw : ($hint ?? '');

            if ($label !== '') {
                $warnings[] = 'Sport „' . $label . '“ se nepodařilo namapovat na číselník sportů.';
            }
        }

        $result['activity_type_code'] = $code;
        $result['warnings']           = $warnings;

        // kód sportu i do JSONu (konzument nemusí mít mapu k dispozici)
        if (is_array($result['raw_analysis_json'])) {
            $result['raw_analysis_json']['sport']['code'] = $code;
        }

        return $result;
    }

    /**
     * Jeden název sportu → kód z číselníku (null = nenamapováno).
     *
     * @param array<string, string> $sportMap
     */
    private static function map_sport(?string $value, array $sportMap): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }

        $key = self::normalize_alias($value);

        return $key === '' ? null : ($sportMap[$key] ?? null);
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

    /**
     * Prázdný koncept (draft) – společný pro TCX i GPX, aby se klíče nerozjely.
     *
     * @return array<string, mixed>
     */
    private static function empty_draft(): array
    {
        return [
            'activity_type_raw' => null,
            'activity_name'     => null,
            'started_at'        => null,
            'duration_s'        => null,
            'distance_m'        => null,
            'avg_hr'            => null,
            'max_hr'            => null,
            'calories'          => null,
            'cadence_lap'       => null,
            'max_cadence_lap'   => null,
            'max_speed_mps'     => null,
            'moving_time_s'     => null,
            'steps'             => null,
            'laps'              => [],
            'points'            => [],
        ];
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
        $draft = self::empty_draft();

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

        $totalTime   = 0.0;
        $hasTime     = false;
        $totalDist   = 0.0;
        $hasDist     = false;
        $calories    = 0;
        $hasCal      = false;
        $hrWeighted  = 0.0;
        $hrWeight    = 0.0;
        $maxHr       = null;
        $cadWeighted = 0.0;
        $cadWeight   = 0.0;
        $maxCadence  = null;
        $maxSpeed    = null;
        $steps       = null;
        $points      = [];
        $lapList     = [];

        foreach ($laps as $lap) {
            $lapTime = self::num($lap, 'TotalTimeSeconds');

            if ($lapTime !== null) {
                $lapTime    = max(0.0, $lapTime);
                $totalTime += $lapTime;
                $hasTime    = true;
            }

            $lapDist = self::num($lap, 'DistanceMeters');

            if ($lapDist !== null) {
                $lapDist    = max(0.0, $lapDist);
                $totalDist += $lapDist;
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

            // Kadence kola: starší zápis ji má v <Cadence>, Garmin v extensions
            // (ns3:AvgRunCadence / ns3:AvgBikeCadence) → vážený průměr podle času
            $lapCad = self::first_not_null(
                self::num($lap, 'Cadence'),
                self::extension_num($lap, ['AvgRunCadence', 'AvgBikeCadence', 'AvgCadence'])
            );

            if ($lapCad !== null) {
                $weight       = ($lapTime !== null && $lapTime > 0) ? $lapTime : 1.0;
                $cadWeighted += $lapCad * $weight;
                $cadWeight   += $weight;
            }

            $lapMaxCad = self::extension_num($lap, ['MaxRunCadence', 'MaxBikeCadence', 'MaxCadence']);

            if ($lapMaxCad !== null) {
                $maxCadence = $maxCadence === null ? (int) round($lapMaxCad) : max($maxCadence, (int) round($lapMaxCad));
            }

            // ns3:Steps = záběry (plavání) nebo tempa (veslování)
            $lapSteps = self::extension_num($lap, ['Steps']);

            if ($lapSteps !== null) {
                $steps = (int) round(($steps ?? 0) + $lapSteps);
            }

            $lapSpeed = self::num($lap, 'MaximumSpeed');

            if ($lapSpeed !== null) {
                $maxSpeed = $maxSpeed === null ? $lapSpeed : max($maxSpeed, $lapSpeed);
            }

            $lapSpeedAvg = self::extension_num($lap, ['AvgSpeed']);

            $lapParsed = [];

            foreach (self::kids($lap, 'Track') as $track) {
                foreach (self::kids($track, 'Trackpoint') as $point) {
                    $lapParsed[] = self::tcx_point($point);
                }
            }

            foreach ($lapParsed as $point) {
                $points[] = $point;
            }

            $lapList[] = [
                'index'         => count($lapList) + 1,
                'time_s'        => $lapTime === null ? null : (int) round($lapTime),
                'distance_m'    => $lapDist === null ? null : (int) round($lapDist),
                'avg_hr'        => $lapHr,
                'max_hr'        => $lapMaxHr,
                'calories'      => $lapCal === null ? null : (int) round($lapCal),
                'avg_speed_mps' => $lapSpeedAvg === null ? null : round($lapSpeedAvg, 2),
                'max_speed_mps' => $lapSpeed === null ? null : round($lapSpeed, 2),
                'avg_cadence'   => $lapCad === null ? null : (int) round($lapCad),
                'max_cadence'   => $lapMaxCad === null ? null : (int) round($lapMaxCad),
                'steps'         => $lapSteps === null ? null : (int) round($lapSteps),
                'points'        => count($lapParsed),
            ];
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

        $draft['max_hr']          = $maxHr;
        $draft['cadence_lap']     = $cadWeight > 0 ? (int) round($cadWeighted / $cadWeight) : null;
        $draft['max_cadence_lap'] = $maxCadence;
        $draft['max_speed_mps']   = $maxSpeed;
        $draft['steps']           = $steps;
        $draft['laps']            = $lapList;
        $draft['points']          = $points;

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

        // Kadence: standardní <Cadence> (bike), Garmin ji u běhu dává do ns3:RunCadence
        $cadence = self::first_not_null(
            self::num($tp, 'Cadence'),
            self::extension_num($tp, ['RunCadence', 'BikeCadence', 'cad'])
        );

        return [
            't'     => ($time !== null && $time !== '') ? self::iso_timestamp($time) : null,
            'dist'  => self::num($tp, 'DistanceMeters'),
            'ele'   => self::num($tp, 'AltitudeMeters'),
            'lat'   => $position === null ? null : self::num($position, 'LatitudeDegrees'),
            'lon'   => $position === null ? null : self::num($position, 'LongitudeDegrees'),
            'hr'    => self::hr_of(self::kid($tp, 'HeartRateBpm')),
            'cad'   => self::int_or_null($cadence),
            'power' => self::extension_num($tp, ['Watts', 'Power', 'power']),
            'temp'  => self::extension_num($tp, ['Temp', 'temp']),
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
        $draft = self::empty_draft();

        // <metadata><time> = čas exportu/začátku (u indoor souborů jediný čas v GPX)
        $metadata = self::kid($xml, 'metadata');
        $metaTime = $metadata === null ? null : self::text($metadata, 'time');
        $metaTs   = ($metaTime !== null && $metaTime !== '') ? self::iso_timestamp($metaTime) : null;

        $metaName = $metadata === null ? null : self::first_value($metadata, ['name']);

        $tracks = self::kids($xml, 'trk');

        if ($tracks === []) {
            $warnings[] = 'GPX neobsahuje žádnou trasu (trk).';
            self::gpx_fallback_start($draft, $metaTs, $warnings);

            return $draft;
        }

        if (count($tracks) > 1) {
            $warnings[] = 'GPX obsahuje víc tras, načtena první.';
        }

        $track = $tracks[0];

        // <trk><name> = název trasy („Praha Běh“), jen pro informaci
        $name = self::text($track, 'name');

        if ($name === null || $name === '') {
            $name = $metaName;
        }

        $draft['activity_name'] = ($name === null || $name === '') ? null : $name;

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
                    'temp'  => self::extension_num($pt, ['atemp', 'temp', 'Temp']),
                ];
            }
        }

        $draft['points'] = $points;

        if ($points === []) {
            $warnings[] = 'GPX neobsahuje žádné trackpointy.';
            self::gpx_fallback_start($draft, $metaTs, $warnings);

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
            self::gpx_fallback_start($draft, $metaTs, $warnings);
        } else {
            $draft['started_at'] = self::timestamp_datetime($firstTs);

            if ($lastTs !== null && $lastTs > $firstTs) {
                $draft['duration_s'] = $lastTs - $firstTs;
            }
        }

        return $draft;
    }

    /**
     * GPX bez použitelných časů: vezmi <metadata><time> (jinak datum chybí).
     *
     * @param array<string, mixed> $draft
     * @param array<int, string>   $warnings
     */
    private static function gpx_fallback_start(array &$draft, ?int $metaTs, array &$warnings): void
    {
        if ($metaTs !== null) {
            $draft['started_at'] = self::timestamp_datetime($metaTs);
            $warnings[]          = 'Trackpointy neobsahují čas, použit čas z <metadata>.';

            return;
        }

        $warnings[] = 'Soubor neobsahuje časy, dobu trvání nelze spočítat.';
    }

    // =================================================================
    // Trasa pro mapu (fáze 23)
    // =================================================================

    /**
     * Z trackpointů udělá body trasy pro mapu / gpx_activity_points.
     *
     * Formát: `[lat, lon, ele]`, případně `[lat, lon]` když soubor výšku
     * nemá – přesně to bere Leaflet (`L.latLng([lat, lng, alt])`), takže
     * klient ani DB nic nepřevádí.
     *
     * Body bez pozice (indoor aktivity), nuly a nesmyslné souřadnice se
     * zahazují. Delší trasy se rovnoměrně podvzorkují na MAX_TRACK_POINTS –
     * první a poslední bod zůstávají, aby trasa začínala a končila tam,
     * kde skutečně začala a skončila.
     *
     * @param array<int, array<string, mixed>> $points interní body parseru
     * @return array<int, array<int, float|int>> [[lat, lon, ele], …]
     */
    private static function track_points(array $points): array
    {
        $clean = [];

        foreach ($points as $point) {
            if (!is_array($point)) {
                continue;
            }

            $lat = $point['lat'] ?? null;
            $lon = $point['lon'] ?? null;

            if ($lat === null || $lon === null) {
                continue;
            }

            $lat = (float) $lat;
            $lon = (float) $lon;

            // GPS glitch / poškozený soubor
            if (!is_finite($lat) || !is_finite($lon) || abs($lat) > 90 || abs($lon) > 180) {
                continue;
            }

            if ($lat === 0.0 && $lon === 0.0) {
                continue;
            }

            $ele = $point['ele'] ?? null;
            $row = [round($lat, 6), round($lon, 6)];

            if ($ele !== null && is_finite((float) $ele)) {
                $row[] = (int) round((float) $ele);
            }

            $clean[] = $row;
        }

        $total = count($clean);
        $max   = self::MAX_TRACK_POINTS;

        if ($total <= $max) {
            return $clean;
        }

        // rovnoměrné podvzorkování: indexy 0 … total-1 rozprostřené na max bodů
        $out       = [];
        $lastIndex = -1;

        for ($i = 0; $i < $max - 1; $i++) {
            $index = (int) floor($i * ($total - 1) / ($max - 1));

            if ($index === $lastIndex) {
                continue;
            }

            $out[]     = $clean[$index];
            $lastIndex = $index;
        }

        // poslední bod drží konec trasy, i když ho podvzorkování přeskočilo
        $out[] = $clean[$total - 1];

        return $out;
    }

    // =================================================================
    // Výpočty ze trackpointů (společné pro TCX i GPX)
    // =================================================================

    /**
     * Z trackpointů spočítá pohybový čas, výšky, zóny, splity a doplňkové údaje.
     *
     * Pozor: nulová vzdálenost (rotoped, kardio) se bere jako „vzdálenost
     * nezaznamenána“ – jinak by všechno vypadalo jako stání a pohybový čas
     * by byl 0.
     *
     * @param array<int, array<string, mixed>> $points
     * @return array<string, mixed>
     */
    private static function analyse(array $points, int $hrMax): array
    {
        $res = [
            'started_at'        => null,
            'ended_at'          => null,
            'duration_s'        => null,
            'distance_m'        => null,
            'moving_time_s'     => null,
            'avg_hr'            => null,
            'max_hr'            => null,
            'avg_cadence'       => null,
            'max_cadence'       => null,
            'avg_power_w'       => null,
            'max_power_w'       => null,
            'avg_speed_mps'     => null,
            'max_speed_mps'     => null,
            'elevation_gain_m'  => null,
            'elevation_loss_m'  => null,
            'min_elevation_m'   => null,
            'max_elevation_m'   => null,
            'avg_temperature_c' => null,
            'min_temperature_c' => null,
            'max_temperature_c' => null,
            'has_position'      => false,
            'has_distance'      => false,
            'hr_zones'          => null,
            'splits'            => [],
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
        $hasPos  = false;

        for ($i = 0; $i < $count; $i++) {
            $point = $points[$i];

            if ($point['lat'] !== null && $point['lon'] !== null) {
                $hasPos = true;
            }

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

            // Nulová vzdálenost = hodinky ji nezaznamenaly (rotoped, kardio).
            // Pak se z ní nesmí počítat pohyb ani rychlost – jinak by vyšlo
            // "všechno je stání" a pohybový čas by byl 0.
            if ($furthest < self::MIN_DISTANCE_M) {
                $cum     = array_fill(0, $count, null);
                $hasCum  = false;
                $furthest = null;
            }

            $res['distance_m']   = $furthest;
            $res['has_distance'] = $hasCum;
        }

        $res['has_position'] = $hasPos;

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

            if ($lastTs !== null) {
                $res['ended_at'] = self::timestamp_datetime($lastTs);
            }
        }

        // --- průchod dvojicemi bodů ------------------------------------
        $moving      = 0.0;
        $movingKnown = false;
        $gain        = 0.0;
        $loss        = 0.0;
        $eleSeen     = false;
        $eleRef      = null;      // poslední započítaná výška (potlačení šumu)
        $minEle      = null;
        $maxEle      = null;
        $maxSpeed    = null;
        $hrSum       = 0;
        $hrCount     = 0;
        $hrPeak      = null;
        $cadSum      = 0;
        $cadCount    = 0;
        $cadPeak     = null;
        $powerSum    = 0.0;
        $powerCount  = 0;
        $powerPeak   = null;
        $tempSum     = 0.0;
        $tempCount   = 0;
        $tempMin     = null;
        $tempMax     = null;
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
                $cadPeak = $cadPeak === null ? $point['cad'] : max($cadPeak, $point['cad']);
            }

            if ($point['power'] !== null) {
                $powerSum += (float) $point['power'];
                $powerCount++;
                $powerPeak = $powerPeak === null
                    ? (int) round((float) $point['power'])
                    : max($powerPeak, (int) round((float) $point['power']));
            }

            $temp = $point['temp'] ?? null;

            if ($temp !== null) {
                $tempSum += (float) $temp;
                $tempCount++;
                $tempMin = $tempMin === null ? (float) $temp : min($tempMin, (float) $temp);
                $tempMax = $tempMax === null ? (float) $temp : max($tempMax, (float) $temp);
            }

            if ($point['ele'] !== null) {
                $ele = (float) $point['ele'];

                // Výšky se sčítají proti poslední započítané hodnotě: změny
                // menší než 1,5 m jsou jen šum výškoměru (spec 5). Proti
                // sčítání dvojic to neztrací plynulá stoupání z malých kroků.
                if ($eleRef === null) {
                    $eleRef = $ele;
                } else {
                    $diff = $ele - $eleRef;

                    if ($diff >= self::ELEVATION_NOISE_M) {
                        $gain  += $diff;
                        $eleRef = $ele;
                    } elseif ($diff <= -self::ELEVATION_NOISE_M) {
                        $loss  += -$diff;
                        $eleRef = $ele;
                    }
                }

                $minEle = $minEle === null ? $ele : min($minEle, $ele);
                $maxEle = $maxEle === null ? $ele : max($maxEle, $ele);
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
            $res['min_elevation_m']  = $minEle === null ? null : round($minEle, 1);
            $res['max_elevation_m']  = $maxEle === null ? null : round($maxEle, 1);
        }

        if ($hrCount > 0) {
            $res['avg_hr'] = (int) round($hrSum / $hrCount);
            $res['max_hr'] = $hrPeak;
        }

        if ($cadCount > 0) {
            $res['avg_cadence'] = (int) round($cadSum / $cadCount);
            $res['max_cadence'] = $cadPeak;
        }

        if ($tempCount > 0) {
            $res['avg_temperature_c'] = round($tempSum / $tempCount, 1);
            $res['min_temperature_c'] = $tempMin;
            $res['max_temperature_c'] = $tempMax;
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
     * Průměrné HR se počítá z bodů celého kilometru (ne jen z okolí průletu).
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
        $from   = 0;    // index, odkud začíná právě měřený kilometr (kvůli avg_hr)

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

                $from = $i;
                $nextKm++;
            }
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
     * dopočítá se z trackpointů (spec 2 a 3). Do raw_analysis_json se ukládají
     * všechny souhrnné statistiky (bez trackpointů) pro pozdější zpracování.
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
        $maxCad   = self::first_not_null($draft['max_cadence_lap'] ?? null, $stats['max_cadence']);
        $maxSpeed = self::first_not_null($draft['max_speed_mps'] ?? null, $stats['max_speed_mps']);

        // pohybový čas nemůže být delší než celkový (trackpointy občas přetečou kola)
        if ($moving !== null && $duration !== null && $moving > $duration) {
            $moving = $duration;
        }

        // Bez vzdálenosti (rotoped, kardio) se pohyb z dat nepozná
        if ($moving === null && $duration !== null && $duration > 0) {
            $moving     = $duration;
            $warnings[] = 'Pohybový čas nelze z dat určit, použit celkový čas.';
        }

        $stopped = ($duration !== null && $moving !== null && $duration > $moving)
            ? $duration - $moving
            : null;

        // průměrná rychlost = vzdálenost / celkový čas (spec 3)
        $avgSpeed = null;
        $base     = self::first_not_null($duration, $moving);

        if ($distance !== null && $distance > 0 && $base !== null && $base > 0) {
            $avgSpeed = round((float) $distance / (float) $base, 2);
        }

        if ($avgSpeed === null) {
            $avgSpeed = $stats['avg_speed_mps'];
        }

        $distanceInt = $distance === null ? null : (int) round((float) $distance);
        $maxSpeedOut = $maxSpeed === null ? null : round((float) $maxSpeed, 2);
        $pace        = ($avgSpeed !== null && $avgSpeed > 0) ? (int) round(1000 / $avgSpeed) : null;

        $zones  = $stats['hr_zones'];
        $splits = $stats['splits'];
        $laps   = is_array($draft['laps'] ?? null) ? $draft['laps'] : [];

        // Odkud zóny jsou: z trackpointů (přesné), nebo z agregátů kol (odhad)
        $zonesSource = $zones === null ? null : 'points';

        // Trackpointy bez vzdálenosti (bazén, trenažér) → splity aspoň z kol
        if ($splits === [] && $laps !== []) {
            $splits = self::splits_from_laps($laps);
        }

        // Bez HR v bodech (trenažér, bazén) → zóny aspoň z průměrného HR kol
        if ($zones === null && $laps !== []) {
            $zones = self::zones_from_laps($laps, $hrMax);

            if ($zones !== null) {
                $zonesSource = 'laps';
                $warnings[]  = 'Zóny dopočítány z průměrného HR kol (odhad).';
            }
        }

        if ($zones === null && $points !== []) {
            $warnings[] = 'Soubor neobsahuje HR data, zóny nebudou spočítány.';
        }

        $hint = self::sport_hint($draft['activity_type_raw'] ?? null, $draft, $distanceInt, $avgSpeed);

        $endedAt = $stats['ended_at'];

        if (!$endedAt instanceof DateTimeImmutable && $startedAt instanceof DateTimeImmutable && $duration !== null) {
            $endedAt = $startedAt->modify('+' . $duration . ' seconds');
        }

        $analysis = null;

        // JSON = všechny souhrnné statistiky (trackpointy se záměrně neukládají)
        if ($zones !== null || $splits !== [] || $laps !== []) {
            $analysis = [
                'version'           => self::ANALYSIS_VERSION,
                'source'            => [
                    'format' => $format,
                    'name'   => $draft['activity_name'] ?? null,
                    'points' => count($points),
                ],
                'sport'             => [
                    'raw'  => $draft['activity_type_raw'] ?? null,
                    'hint' => $hint,
                    'code' => null,     // doplní self::parse() po namapování
                ],
                'started_at'        => $startedAt instanceof DateTimeImmutable
                    ? $startedAt->format(DateTimeInterface::ATOM)
                    : null,
                'ended_at'          => $endedAt instanceof DateTimeImmutable
                    ? $endedAt->format(DateTimeInterface::ATOM)
                    : null,
                'duration_s'        => $duration,
                'moving_time_s'     => $moving,
                'stopped_time_s'    => $stopped,
                'distance_m'        => $distanceInt,
                'avg_speed_mps'     => $avgSpeed,
                'max_speed_mps'     => $maxSpeedOut,
                'avg_pace_s_per_km' => $pace,
                'avg_hr'            => $avgHr,
                'max_hr'            => $maxHr,
                'hr_max_set'        => $hrMax,
                'avg_cadence'       => $cadence,
                'max_cadence'       => $maxCad,
                'calories'          => $draft['calories'] ?? null,
                'steps'             => $draft['steps'] ?? null,
                'elevation'         => [
                    'gain_m' => $stats['elevation_gain_m'],
                    'loss_m' => $stats['elevation_loss_m'],
                    'min_m'  => $stats['min_elevation_m'],
                    'max_m'  => $stats['max_elevation_m'],
                ],
                'power'             => [
                    'avg_w' => $stats['avg_power_w'],
                    'max_w' => $stats['max_power_w'],
                ],
                'temperature'       => [
                    'avg_c' => $stats['avg_temperature_c'],
                    'min_c' => $stats['min_temperature_c'],
                    'max_c' => $stats['max_temperature_c'],
                ],
                'data_presence'     => [
                    'position'    => $stats['has_position'],
                    'distance'    => $stats['has_distance'],
                    'hr'          => $avgHr !== null,
                    'cadence'     => $cadence !== null,
                    'power'       => $stats['avg_power_w'] !== null,
                    'elevation'   => $stats['elevation_gain_m'] !== null,
                    'temperature' => $stats['avg_temperature_c'] !== null,
                ],
                'hr_zones'          => $zones,
                'hr_zones_source'   => $zonesSource,
                'hr_zones_bands'    => self::hr_zone_bands($hrMax),
                'splits'            => $splits,
                'laps'              => $laps,
            ];
        }

        return [
            'source_format'      => $format,
            'activity_type_raw'  => $draft['activity_type_raw'] ?? null,
            'sport_hint'         => $hint,
            'activity_type_code' => null,
            'activity_name'      => $draft['activity_name'] ?? null,
            'started_at'         => $startedAt,
            'activity_date'      => $startedAt instanceof DateTimeImmutable
                ? $startedAt->format('Y-m-d')
                : null,
            'duration_s'         => $duration,
            'moving_time_s'      => $moving,
            'distance_m'         => $distanceInt,
            'avg_hr'             => $avgHr,
            'max_hr'             => $maxHr,
            // Časy v zónách jako ploché sloupce pro formulář/DB (null = bez HR)
            'hr1_s'              => $zones['z1'] ?? null,
            'hr2_s'              => $zones['z2'] ?? null,
            'hr3_s'              => $zones['z3'] ?? null,
            'hr4_s'              => $zones['z4'] ?? null,
            'hr5_s'              => $zones['z5'] ?? null,
            'hr_zones_source'    => $zonesSource,
            'hr_zones_bands'     => self::hr_zone_bands($hrMax),
            'calories'           => $draft['calories'] ?? null,
            'avg_cadence'        => $cadence,
            'max_cadence'        => $maxCad,
            'steps'              => $draft['steps'] ?? null,
            'avg_speed_mps'      => $avgSpeed,
            'max_speed_mps'      => $maxSpeedOut,
            'elevation_gain_m'   => $stats['elevation_gain_m'],
            'elevation_loss_m'   => $stats['elevation_loss_m'],
            'avg_power_w'        => $stats['avg_power_w'],
            'max_power_w'        => $stats['max_power_w'],
            'raw_analysis_json'  => $analysis,
            'warnings'           => $warnings,
        ];
    }

    /**
     * Splity z agregátů kol – pro soubory, kde trackpointy nemají vzdálenost
     * (bazén, trenažér). Čas průletu kilometru se v rámci kola interpoluje
     * lineárně, proto má takový split příznak 'estimated'.
     *
     * @param array<int, array<string, mixed>> $laps
     * @return array<int, array<string, mixed>>
     */
    private static function splits_from_laps(array $laps): array
    {
        $splits  = [];
        $cumDist = 0.0;
        $cumTime = 0.0;
        $nextKm  = 1;

        foreach ($laps as $lap) {
            $lapDist = (float) ($lap['distance_m'] ?? 0);
            $lapTime = (float) ($lap['time_s'] ?? 0);

            // kolo bez vzdálenosti (pauza, přechod) jen posune čas
            if ($lapDist <= 0 || $lapTime <= 0) {
                $cumTime += $lapTime;

                continue;
            }

            while ($cumDist + $lapDist >= $nextKm * self::SPLIT_DISTANCE_M) {
                $need  = $nextKm * self::SPLIT_DISTANCE_M - $cumDist;
                $ratio = max(0.0, min(1.0, $need / $lapDist));

                $splits[] = [
                    'km'        => $nextKm,
                    'time_s'    => (int) round($cumTime + $ratio * $lapTime),
                    'avg_hr'    => $lap['avg_hr'] ?? null,
                    'estimated' => true,
                ];

                $nextKm++;
            }

            $cumDist += $lapDist;
            $cumTime += $lapTime;
        }

        return $splits;
    }

    /**
     * Odhad sportu, když soubor neříká nic použitelného (TCX Sport="Other",
     * GPX bez <type>). Vychází z tvaru dat:
     *   záběry + vzdálenost           → Swimming (bazén)
     *   záběry bez vzdálenosti        → Rowing (veslování)
     *   žádná vzdálenost ani rychlost → IndoorCardio (kardio, posilovna)
     *   rychlost ≥ 2 m/s              → Running
     *   jinak                         → Walking
     *
     * @param array<string, mixed> $draft
     */
    private static function sport_hint(
        ?string $raw,
        array $draft,
        ?int $distance,
        ?float $avgSpeed
    ): ?string {
        $key = $raw === null ? '' : self::normalize_alias($raw);

        // jasně pojmenovaný sport – není co odhadovat
        if ($key !== '' && !in_array($key, self::VAGUE_SPORTS, true)) {
            return null;
        }

        $steps = $draft['steps'] ?? null;
        $dist  = (float) ($distance ?? 0);

        if ($steps !== null && $dist > 0) {
            return 'Swimming';
        }

        if ($steps !== null) {
            return 'Rowing';
        }

        if ($avgSpeed === null || $avgSpeed <= 0) {
            return 'IndoorCardio';
        }

        // běh vs. chůze rozhodne rychlost (kadenci mají oba)
        return $avgSpeed >= 2.0 ? 'Running' : 'Walking';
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
     * Meze HR zón v bpm – pro výpočet i pro popisky ve formuláři.
     *
     * Zdroj je HR_ZONES v config.php (jediné místo, kde se zóny nastavují).
     * Když tam není (nebo je rozbitá), spočítají se procenty z maxima
     * (60/70/80/90 %) – stejná pásma jako dřív.
     *
     * @param int|null $hrMax jiné maximum, než je v config.php (testy, override)
     * @return array<int, array{key: string, name: string, from: ?int, to: ?int}>
     *         `from` = dolní mez VČETNĚ (null = otevřená dolů),
     *         `to`   = horní mez MIMO (null = otevřená nahoru)
     */
    public static function hr_zone_bands(?int $hrMax = null): array
    {
        $max = ($hrMax === null || $hrMax <= 0) ? self::hr_max() : $hrMax;

        if (isset(self::$bandsCache[$max])) {
            return self::$bandsCache[$max];
        }

        $configured = self::hr_zone_config();
        $names      = self::HR_ZONE_DEFAULT_NAMES;
        $tops       = [];

        if ($configured !== null) {
            $tops  = $configured['tops'];
            $names = $configured['names'];
            $base  = self::hr_max();

            // Jiné maximum (testy, volba hr_max) → meze se přepočítají poměrem,
            // aby pásma zůstala stejná jako v configu při HR_MAX.
            if ($base > 0 && $base !== $max) {
                $tops = array_map(
                    static fn (?int $value): ?int => $value === null
                        ? null
                        : (int) round($value * $max / $base),
                    $tops
                );
            }
        } else {
            foreach (self::HR_ZONE_PERCENT_BOUNDS as $percent) {
                $tops[] = (int) round($max * $percent / 100);
            }

            $tops[] = null;   // poslední zóna je otevřená nahoru
        }

        $bands = [];
        $from  = null;

        foreach ($tops as $index => $to) {
            $bands[] = [
                'key'  => 'z' . ($index + 1),
                'name' => $names[$index] ?? (self::HR_ZONE_DEFAULT_NAMES[$index] ?? ''),
                'from' => $from,
                'to'   => $to,
            ];

            $from = $to;
        }

        self::$bandsCache[$max] = $bands;

        return $bands;
    }

    /**
     * Načte a zkontroluje HR_ZONES z config.php.
     *
     * @return array{tops: array<int, ?int>, names: array<int, string>}|null
     *         null = config zóny nemá nebo jsou rozbité (pak se počítá procenty)
     */
    private static function hr_zone_config(): ?array
    {
        if (!defined('HR_ZONES') || !is_array(HR_ZONES) || count(HR_ZONES) !== 5) {
            return null;
        }

        $zones = array_values(HR_ZONES);
        $last  = count($zones) - 1;
        $tops  = [];
        $names = [];
        $prev  = -1;

        foreach ($zones as $index => $zone) {
            if (!is_array($zone)) {
                return null;
            }

            $name = (isset($zone['name']) && is_scalar($zone['name']))
                ? trim((string) $zone['name'])
                : '';

            $to = $zone['to'] ?? null;

            if ($to === null) {
                // otevřenou horní mez smí mít jen poslední zóna
                if ($index !== $last) {
                    return null;
                }
            } else {
                $to = (int) $to;

                // meze musí růst, jinak je tabulka v configu špatně
                if ($to <= $prev) {
                    return null;
                }

                $prev = $to;
            }

            $tops[]  = $to;
            $names[] = $name !== '' ? $name : (self::HR_ZONE_DEFAULT_NAMES[$index] ?? '');
        }

        return ['tops' => $tops, 'names' => $names];
    }

    /**
     * HR zóna podle mezí z config.php (HR_ZONES).
     *
     * Zóny jsou otevřené: cokoli pod první mezí je Z1 (zahřátí), cokoli nad
     * poslední mezí je Z5 (maximum) – žádná hodnota se nezahazuje. Chybějící
     * HR (null nebo 0 z rozbitého čidla) zónu nemá.
     */
    private static function zone_for_hr(?int $hr, int $hrMax): ?string
    {
        if ($hr === null || $hr <= 0) {
            return null;
        }

        $bands = self::hr_zone_bands($hrMax);

        foreach ($bands as $band) {
            if ($band['to'] === null || $hr < $band['to']) {
                return $band['key'];
            }
        }

        return $bands[count($bands) - 1]['key'];
    }

    /**
     * Zóny z agregátů kol – pro soubory bez trackpointů (trenažér, bazén).
     *
     * Celý čas kola se započítá do zóny podle průměrného HR kola. Skutečné
     * rozložení neznáme, je to tedy odhad – volající to dá do hlášek a do
     * raw JSON jako hr_zones_source = 'laps'.
     *
     * @param array<int, array<string, mixed>> $laps
     * @return array<string, int>|null null = žádné kolo nemá čas ani HR
     */
    private static function zones_from_laps(array $laps, int $hrMax): ?array
    {
        $seconds = [];
        $known   = false;

        foreach ($laps as $lap) {
            $time = (int) ($lap['time_s'] ?? 0);
            $hr   = $lap['avg_hr'] ?? null;

            if ($time <= 0 || $hr === null) {
                continue;
            }

            $zone = self::zone_for_hr((int) $hr, $hrMax);

            if ($zone === null) {
                continue;
            }

            $seconds[$zone] = ($seconds[$zone] ?? 0) + $time;
            $known          = true;
        }

        if (!$known) {
            return null;
        }

        $zones = [];

        foreach (self::hr_zone_bands($hrMax) as $band) {
            $zones[$band['key']] = $seconds[$band['key']] ?? 0;
        }

        return $zones;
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
