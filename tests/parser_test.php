<?php
/**
 * CLI test parseru TCX/GPX (fáze 3) – bez DB, bez přihlášení.
 *
 * Spuštění:  php tests/parser_test.php
 * Návratový kód: 0 = vše prošlo, 1 = aspoň jeden test selhal.
 *
 * Fixtury v tests/fixtures vygeneroval tests/make_fixtures.php (jsou to malé
 * soubory simulující data z hodinek – TCX cyklistika, treadmill, multisport,
 * GPX bez HR i s HR v extensions, meze HR zón a tři rozbité soubory).
 */

declare(strict_types=1);

require_once __DIR__ . '/../config/config.php';   // HR_MAX + HR_ZONES (meze zón)
require_once __DIR__ . '/../lib/ActivityParser.php';

$fixtures = __DIR__ . '/fixtures';

$passed = 0;
$failed = 0;
$notes  = [];

/**
 * Jeden test: výraz musí být true.
 */
function check(string $label, bool $condition, string $detail = ''): void
{
    global $passed, $failed;

    if ($condition) {
        $passed++;
        echo "  PASS  $label\n";

        return;
    }

    $failed++;
    echo "  FAIL  $label" . ($detail !== '' ? ' (' . $detail . ')' : '') . "\n";
}

/** Test, že hodnota odpovídá očekávané (pro skaláry). */
function check_same(string $label, $expected, $actual): void
{
    $ok = $expected === $actual;

    check(
        $label,
        $ok,
        $ok ? '' : 'očekáváno ' . var_export($expected, true) . ', vráceno ' . var_export($actual, true)
    );
}

/** Test, že číslo je v rozsahu (tolerance pro dopočítané metriky). */
function check_between(string $label, float $min, float $max, $actual): void
{
    $ok = is_int($actual) || is_float($actual) ? ($actual >= $min && $actual <= $max) : false;

    check($label, $ok, $ok ? '' : 'očekáváno ' . $min . '..' . $max . ', vráceno ' . var_export($actual, true));
}

/** Test, že volání vyhodí RuntimeException s daným textem. */
function check_throws(string $label, callable $fn, string $needle = ''): void
{
    try {
        $fn();
    } catch (RuntimeException $e) {
        check($label, $needle === '' || str_contains($e->getMessage(), $needle), $e->getMessage());

        return;
    } catch (Throwable $e) {
        check($label, false, 'jiná výjimka: ' . get_class($e) . ': ' . $e->getMessage());

        return;
    }

    check($label, false, 'výjimka nepřišla');
}

/** Součet zón. */
function zone_sum(?array $zones): int
{
    return $zones === null ? -1 : array_sum($zones);
}

echo "=== 1) TCX – cyklistika (cycling.tcx) ===\n";

$map  = ['Biking|Cycling' => 'cyklistika', 'Running' => 'beh', 'Walking' => 'chuze'];
$tcx  = ActivityParser::parse($fixtures . '/cycling.tcx', ['sport_map' => $map]);

check_same('source_format', 'tcx', $tcx['source_format']);
check_same('activity_type_raw', 'Biking', $tcx['activity_type_raw']);
check_same('activity_type_code (mapováno)', 'cyklistika', $tcx['activity_type_code']);
check('started_at je DateTimeImmutable', $tcx['started_at'] instanceof DateTimeImmutable);
check_same(
    'started_at je v Europe/Prague',
    'Europe/Prague',
    $tcx['started_at'] instanceof DateTimeInterface ? $tcx['started_at']->getTimezone()->getName() : ''
);
check_same('started_at (22:30 UTC → 00:30 Praha)', '2026-06-02 00:30:00', $tcx['started_at']->format('Y-m-d H:i:s'));
check_same('activity_date (pražské datum, ne UTC)', '2026-06-02', $tcx['activity_date']);
check_same('duration_s', 865, $tcx['duration_s']);
check_same('moving_time_s', 865, $tcx['moving_time_s']);
check_same('distance_m', 5000, $tcx['distance_m']);
check_same('avg_hr', 110, $tcx['avg_hr']);
check_same('max_hr', 134, $tcx['max_hr']);
check_same('calories', 300, $tcx['calories']);
check_same('avg_cadence (z Lap)', 80, $tcx['avg_cadence']);
check_between('avg_speed_mps ≈ 5,78', 5.75, 5.82, $tcx['avg_speed_mps']);
check_between('max_speed_mps 6–8', 6.0, 8.0, $tcx['max_speed_mps']);
check('elevation_gain_m > 0', is_int($tcx['elevation_gain_m']) && $tcx['elevation_gain_m'] > 0);
check('elevation_loss_m > 0', is_int($tcx['elevation_loss_m']) && $tcx['elevation_loss_m'] > 0);
check_same('avg_power_w (bez power dat)', null, $tcx['avg_power_w']);
check_same('warnings (žádné)', [], $tcx['warnings']);

$zones = $tcx['raw_analysis_json']['hr_zones'] ?? null;
check('hr_zones má 5 zón', is_array($zones) && count($zones) === 5);
check('součet zón ≈ duration_s', abs(zone_sum($zones) - 865) <= 5, 'součet = ' . zone_sum($zones));

// meze zón se čtou z config.php (HR_ZONES) – jedno místo pro nastavení
$bands = ActivityParser::hr_zone_bands();
check_same('meze zón z config.php (102/119/136/153)', [102, 119, 136, 153], array_slice(array_column($bands, 'to'), 0, 4));
check_same(
    'názvy zón z config.php',
    ['zahřátí', 'lehká', 'aerobní', 'prahová', 'maximální'],
    array_column($bands, 'name')
);
check_same('ANALYSIS_VERSION (nová struktura se zónami)', 2, $tcx['raw_analysis_json']['version'] ?? null);
check_same('zdroj zón = trackpointy', 'points', $tcx['raw_analysis_json']['hr_zones_source'] ?? null);
check('zóny Z4/Z5 prázdné (HR 90–134)', ($zones['z4'] ?? -1) === 0 && ($zones['z5'] ?? -1) === 0, json_encode($zones));
check(
    'ploché hr1_s…hr5_s = zóny z raw JSON',
    [$tcx['hr1_s'], $tcx['hr2_s'], $tcx['hr3_s'], $tcx['hr4_s'], $tcx['hr5_s']] === array_values((array) $zones),
    json_encode([$tcx['hr1_s'], $tcx['hr2_s'], $tcx['hr3_s'], $tcx['hr4_s'], $tcx['hr5_s']])
);

$splits = $tcx['raw_analysis_json']['splits'] ?? [];
check_same('počet splitů', 5, count($splits));
check_same('split[0] km', 1, $splits[0]['km'] ?? null);
check_same('split[4] km', 5, $splits[4]['km'] ?? null);
check(
    'časy splitů rostou',
    isset($splits[4]['time_s']) && $splits[0]['time_s'] < $splits[1]['time_s']
        && $splits[1]['time_s'] < $splits[2]['time_s']
        && $splits[2]['time_s'] < $splits[3]['time_s']
        && $splits[3]['time_s'] < $splits[4]['time_s']
);
check_between('poslední split ≈ 865 s', 855, 866, $splits[4]['time_s'] ?? null);
check('split má avg_hr', is_int($splits[0]['avg_hr'] ?? null) && $splits[0]['avg_hr'] > 0);

// jiná max. TF = stejná pásma přepočítaná poměrem (test volby hr_max)
$tcxHigh   = ActivityParser::parse($fixtures . '/cycling.tcx', ['sport_map' => $map, 'hr_max' => 200]);
$highZones = $tcxHigh['raw_analysis_json']['hr_zones'] ?? null;
check_same(
    'hr_max 200 → meze zón 120/140/160/180',
    [120, 140, 160, 180],
    array_slice(array_column(ActivityParser::hr_zone_bands(200), 'to'), 0, 4)
);
check(
    'hr_max 200 → žádná zóna Z3–Z5',
    ($highZones['z3'] ?? -1) === 0 && ($highZones['z4'] ?? -1) === 0 && ($highZones['z5'] ?? -1) === 0,
    json_encode($highZones)
);
check(
    'hr_max 200 → součet zón = 865 (i nízké HR patří do Z1)',
    abs(zone_sum($highZones) - 865) <= 2,
    'součet = ' . zone_sum($highZones)
);

$notes[] = 'cycling.tcx: gain ' . $tcx['elevation_gain_m'] . ' m, loss ' . $tcx['elevation_loss_m']
    . ' m, zóny ' . json_encode($zones) . ', splity ' . json_encode($splits);

echo "\n=== 2) TCX bez trackpointů (treadmill.tcx) ===\n";

$tread = ActivityParser::parse($fixtures . '/treadmill.tcx', ['sport_map' => $map]);

check_same('activity_type_raw', 'Running', $tread['activity_type_raw']);
check_same('activity_type_code', 'beh', $tread['activity_type_code']);
check_same('duration_s', 1800, $tread['duration_s']);
check_same('moving_time_s = duration_s (fallback)', 1800, $tread['moving_time_s']);
check_same('distance_m', 5000, $tread['distance_m']);
check_same('avg_hr', 140, $tread['avg_hr']);
check_same('max_hr', 160, $tread['max_hr']);
check_same('calories', 400, $tread['calories']);
check_same('avg_cadence (z Lap)', 84, $tread['avg_cadence']);
check_same('started_at (06:15 UTC → 08:15 Praha)', '2026-06-02 08:15:00', $tread['started_at']->format('Y-m-d H:i:s'));
check_same(
    'raw_analysis_json: zóny z průměrného HR kol (avg 140 → Z4 1800 s)',
    1800,
    $tread['raw_analysis_json']['hr_zones']['z4'] ?? null
);
check_same('raw_analysis_json: zdroj zón = laps', 'laps', $tread['raw_analysis_json']['hr_zones_source'] ?? null);
check_same('hr1_s…hr5_s: Z4 = 1800 s', 1800, $tread['hr4_s']);
check_same(
    'hr1_s…hr5_s: ostatní zóny 0',
    [0, 0, 0, 0],
    [$tread['hr1_s'], $tread['hr2_s'], $tread['hr3_s'], $tread['hr5_s']]
);
check(
    'warning o odhadu zón z kol',
    in_array('Zóny dopočítány z průměrného HR kol (odhad).', $tread['warnings'], true),
    implode(' | ', $tread['warnings'])
);
check(
    'raw_analysis_json: splits z kol (5 km bez trackpointů)',
    count($tread['raw_analysis_json']['splits'] ?? []) === 5
        && ($tread['raw_analysis_json']['splits'][0]['estimated'] ?? false) === true,
    json_encode($tread['raw_analysis_json']['splits'] ?? [])
);
check_same('raw_analysis_json: kolo je v laps', 1, count($tread['raw_analysis_json']['laps'] ?? []));
check_same('raw_analysis_json: sport.code', 'beh', $tread['raw_analysis_json']['sport']['code'] ?? null);
check(
    'warning o chybějících trackpointech',
    in_array('Soubor neobsahuje trackpointy, některé metriky dopočítány z lap agregátů.', $tread['warnings'], true)
);

echo "\n=== 3) Multisport (multisport.tcx) ===\n";

$multi = ActivityParser::parse($fixtures . '/multisport.tcx', ['sport_map' => $map]);

check_same('activity_type_raw (první sport)', 'Biking', $multi['activity_type_raw']);
check_same('duration_s (první aktivita)', 865, $multi['duration_s']);
check(
    'warning o víc sportech',
    in_array('TCX obsahuje víc sportů, načten první.', $multi['warnings'], true),
    implode(' | ', $multi['warnings'])
);

echo "\n=== 4) Díra v záznamu a stání (gap.tcx) ===\n";

$gap = ActivityParser::parse($fixtures . '/gap.tcx');

check_same('duration_s (z Lap)', 300, $gap['duration_s']);
check_same('moving_time_s (díra 180 s a stání ignorovány)', 30, $gap['moving_time_s']);

echo "\n=== 5) GPX bez HR (walk.gpx) ===\n";

$walk = ActivityParser::parse($fixtures . '/walk.gpx', ['sport_map' => $map]);

check_same('source_format', 'gpx', $walk['source_format']);
check_same('activity_type_raw', 'walking', $walk['activity_type_raw']);
check_same('activity_type_code (velikost písmen nevadí)', 'chuze', $walk['activity_type_code']);
check_same('duration_s (49 × 10 s)', 490, $walk['duration_s']);
check_between('distance_m ≈ 2,5 km (haversine)', 2300, 2800, $walk['distance_m']);
check_same('avg_hr (v GPX není)', null, $walk['avg_hr']);
check_same('max_hr (v GPX není)', null, $walk['max_hr']);
check_same('hr_zones = null', null, $walk['raw_analysis_json']['hr_zones'] ?? null);
check_same('hr1_s…hr5_s = null (bez HR dat)', null, $walk['hr1_s']);
check_same('počet splitů (2 celé km)', 2, count($walk['raw_analysis_json']['splits'] ?? []));
check('elevation_gain_m > 0', is_int($walk['elevation_gain_m']) && $walk['elevation_gain_m'] > 0);
check(
    'avg_speed_mps = distance / duration',
    is_float($walk['avg_speed_mps']) && abs($walk['avg_speed_mps'] - round($walk['distance_m'] / 490, 2)) < 0.02
);
check(
    'warning o chybějících HR datech',
    in_array('Soubor neobsahuje HR data, zóny nebudou spočítány.', $walk['warnings'], true),
    implode(' | ', $walk['warnings'])
);

// --- body trasy pro mapu (fáze 23) ---------------------------------
$track = $walk['track_points'] ?? null;

check('track_points: pole bodů trasy', is_array($track) && count($track) === 50, is_array($track) ? (string) count($track) : gettype($track));
check(
    'track_points: bod = [lat, lon, ele]',
    is_array($track) && is_array($track[0]) && count($track[0]) === 3
        && abs($track[0][0] - 50.08) < 0.000001 && abs($track[0][1] - 14.43) < 0.000001
        && $track[0][2] === 250,
    is_array($track) ? json_encode($track[0] ?? null) : '–'
);
check(
    'track_points: poslední bod = konec trasy',
    is_array($track) && abs(end($track)[0] - $track[count($track) - 1][0]) < 1e-9
        && end($track) !== $track[0],
    is_array($track) ? json_encode(end($track)) : '–'
);
check(
    'track_points: všechny souřadnice v rozsahu a bez [0,0]',
    is_array($track) && array_reduce($track, function (bool $ok, array $point): bool {
        return $ok && abs((float) $point[0]) <= 90 && abs((float) $point[1]) <= 180
            && !((float) $point[0] === 0.0 && (float) $point[1] === 0.0);
    }, true)
);
check(
    'track_points: bez GPS bodů (treadmill) = prázdné pole',
    ($tread['track_points'] ?? null) === [],
    is_array($tread) ? json_encode($tread['track_points'] ?? null) : '–'
);
check(
    'track_points nejsou v raw_analysis_json',
    !isset($walk['raw_analysis_json']['track_points']) && !isset($walk['raw_analysis_json']['points'])
);

echo "\n=== 6) GPX s HR v extensions (run-hr.gpx) ===\n";

$run = ActivityParser::parse($fixtures . '/run-hr.gpx', ['sport_map' => $map]);

check_same('activity_type_raw', 'running', $run['activity_type_raw']);
check_between('duration_s (19 × 10 s)', 189, 191, $run['duration_s']);
check_between('distance_m ≈ 1,1 km', 1000, 1300, $run['distance_m']);
check_between('avg_hr z gpxtpx:hr', 138, 142, $run['avg_hr']);
check_between('max_hr z gpxtpx:hr', 149, 151, $run['max_hr']);
check_between('avg_cadence z gpxtpx:cad', 81, 83, $run['avg_cadence']);

$runZones = $run['raw_analysis_json']['hr_zones'] ?? null;
check('hr_zones nejsou null', is_array($runZones));
check('součet zón ≈ 190 s', abs(zone_sum($runZones) - 190) <= 5, 'součet = ' . zone_sum($runZones));
check(
    'HR 130–150 → jen Z3 (119–135) a Z4 (136–152)',
    ($runZones['z1'] ?? -1) === 0 && ($runZones['z2'] ?? -1) === 0 && ($runZones['z5'] ?? -1) === 0
        && ($runZones['z4'] ?? 0) > ($runZones['z3'] ?? 0),
    json_encode($runZones)
);
check_same('počet splitů (1 celý km)', 1, count($run['raw_analysis_json']['splits'] ?? []));
check('splity mají avg_hr z extensions', is_int($run['raw_analysis_json']['splits'][0]['avg_hr'] ?? null));

$notes[] = 'walk.gpx: distance ' . $walk['distance_m'] . ' m, gain ' . $walk['elevation_gain_m'] . ' m';
$notes[] = 'run-hr.gpx: distance ' . $run['distance_m'] . ' m, zóny ' . json_encode($runZones);

echo "\n=== 7) Výkon z extensions (power.tcx) ===\n";

$power = ActivityParser::parse($fixtures . '/power.tcx', ['sport_map' => $map]);

check_same('avg_power_w (ns3:Watts)', 200, $power['avg_power_w']);
check_same('max_power_w (ns3:Watts)', 250, $power['max_power_w']);
check_same('distance_m', 200, $power['distance_m']);
check_same('moving_time_s', 20, $power['moving_time_s']);

echo "\n=== 8) HR zóny: meze a clamp (hr-clamp.tcx) ===\n";

$clamp      = ActivityParser::parse($fixtures . '/hr-clamp.tcx', ['sport_map' => $map]);
$clampZones = $clamp['raw_analysis_json']['hr_zones'] ?? null;

check_same('duration_s (5 × 10 s)', 50, $clamp['duration_s']);
check_same(
    'meze: 101 → Z1, 102 → Z2, 152 → Z4, 153 i 175 → Z5',
    ['z1' => 10, 'z2' => 10, 'z3' => 0, 'z4' => 10, 'z5' => 20],
    $clampZones
);
check_same(
    'ploché hr1_s…hr5_s ze stejných dat',
    [10, 10, 0, 10, 20],
    [$clamp['hr1_s'], $clamp['hr2_s'], $clamp['hr3_s'], $clamp['hr4_s'], $clamp['hr5_s']]
);
check(
    'součet zón = 50 s (nic se nezahazuje)',
    zone_sum($clampZones) === 50,
    'součet = ' . zone_sum($clampZones)
);

echo "\n=== 9) Chybové stavy ===\n";

check_throws('neexistující soubor', static fn (): array => ActivityParser::parse($fixtures . '/neexistuje.tcx'));
check_throws(
    'text přejmenovaný na .tcx',
    static fn (): array => ActivityParser::parse($fixtures . '/notxml.tcx'),
    'Neznámý formát souboru'
);
check_throws(
    'poškozené XML',
    static fn (): array => ActivityParser::parse($fixtures . '/broken-xml.tcx'),
    'není platné XML'
);
check_throws(
    'jiný formát (kml)',
    static fn (): array => ActivityParser::parse($fixtures . '/unknown.xml'),
    'Neznámý formát souboru'
);

echo "\n=== 10) Detekce formátu a mapování sportů ===\n";

check_same('detect_format TCX', 'tcx', ActivityParser::detect_format($fixtures . '/cycling.tcx'));
check_same('detect_format GPX', 'gpx', ActivityParser::detect_format($fixtures . '/walk.gpx'));

// prázdná mapa = sport se nenamapuje, ale nic nespadne
$noMap = ActivityParser::parse($fixtures . '/cycling.tcx', ['sport_map' => []]);
check_same('bez mapy → activity_type_code NULL', null, $noMap['activity_type_code']);

// mapování z DB (funguje jen když je DB dostupná a sloupec gpx_alias existuje)
try {
    $dbMap = ActivityParser::sport_map_from_db();
} catch (Throwable $e) {
    $dbMap    = [];
    $notes[]  = 'sport_map_from_db() výjimka: ' . $e->getMessage();
}

if ($dbMap === []) {
    $notes[] = 'sport_map_from_db(): prázdná mapa (DB nedostupná nebo chybí sloupec gpx_alias) – přeskakuji';
} else {
    check('sport_map_from_db() vrací aliasy', count($dbMap) > 0);
    $notes[] = 'sport_map_from_db(): ' . count($dbMap) . ' aliasů, např. '
        . implode(', ', array_slice(array_keys($dbMap), 0, 5));
}

echo "\n=== 11) Reálná data (tests/real_gpx_data) ===\n";

// stejné aliasy jako v DB (test nesmí záviset na DB)
$realMap = [
    'Running|Run|Jogging|Treadmill|TrailRunning' => 'beh',
    'Walking|Walk|Hike|Hiking'                   => 'chuze',
    'Biking|Cycling|Bike|IndoorCycling'          => 'cyklistika',
    'Swimming|Swim|PoolSwimming|LapSwimming'     => 'plavani',
    'Cardio|IndoorCardio|Elliptical'             => 'kardio',
    'Rowing|IndoorRowing|RowingMachine'          => 'kardio',
];

$realDir = __DIR__ . '/real_gpx_data';

/** Číslo ± tolerance. */
function check_close(string $label, $expected, $actual, float $tolerance): void
{
    $ok = is_int($actual) || is_float($actual)
        ? abs((float) $actual - (float) $expected) <= $tolerance
        : false;

    check($label, $ok, $ok ? '' : 'očekáváno ' . $expected . ' ±' . $tolerance . ', vráceno ' . var_export($actual, true));
}

if (!is_dir($realDir)) {
    $notes[] = 'tests/real_gpx_data chybí – sekce s reálnými daty přeskočena';
} else {
    $folders = glob($realDir . '/*', GLOB_ONLYDIR) ?: [];
    sort($folders);

    // --- 10a) všechny soubory se musí naparsovat ------------------
    $parsed = [];

    foreach ($folders as $folder) {
        foreach (glob($folder . '/*') ?: [] as $file) {
            $ext = strtolower((string) pathinfo($file, PATHINFO_EXTENSION));

            try {
                $parsed[basename($folder)][$ext] = ActivityParser::parse($file, ['sport_map' => $realMap]);
                check(basename($folder) . '/' . basename($file) . ' se naparsoval', true);
            } catch (Throwable $e) {
                check(
                    basename($folder) . '/' . basename($file) . ' se naparsoval',
                    false,
                    get_class($e) . ': ' . $e->getMessage()
                );
            }
        }
    }

    // --- 10b) GPX a TCX stejné aktivity: stejný sport i datum -----
    foreach ($parsed as $folder => $files) {
        $gpx = $files['gpx'] ?? null;
        $tcx = $files['tcx'] ?? null;

        if ($gpx === null || $tcx === null) {
            continue;
        }

        check_same($folder . ': GPX i TCX → stejný sport', $gpx['activity_type_code'], $tcx['activity_type_code']);
        check_same($folder . ': GPX i TCX → stejné datum', $gpx['activity_date'], $tcx['activity_date']);
        check($folder . ': datum není NULL', $tcx['activity_date'] !== null);
        check_same($folder . ': source_format GPX', 'gpx', $gpx['source_format']);
        check_same($folder . ': source_format TCX', 'tcx', $tcx['source_format']);
    }

    // --- 10c) běh: oba formáty musí dát skoro stejná čísla --------
    $behGpx = $parsed['beh']['gpx'] ?? null;
    $behTcx = $parsed['beh']['tcx'] ?? null;

    if ($behGpx !== null && $behTcx !== null) {
        check_close('beh: vzdálenost GPX vs TCX (m)', $behTcx['distance_m'], $behGpx['distance_m'], 100);
        check_close('beh: doba GPX vs TCX (s)', $behTcx['duration_s'], $behGpx['duration_s'], 60);
        check_same('beh: avg_hr stejné', $behTcx['avg_hr'], $behGpx['avg_hr']);
        check_same('beh: max_hr stejné', $behTcx['max_hr'], $behGpx['max_hr']);
        check_same('beh: kadence TCX (ns3:RunCadence) = GPX (gpxtpx:cad)', $behTcx['avg_cadence'], $behGpx['avg_cadence']);
        check_same('beh TCX: max_cadence (ns3:MaxRunCadence)', 84, $behTcx['max_cadence']);
        check_same('beh: HR zóny stejné', $behGpx['raw_analysis_json']['hr_zones'], $behTcx['raw_analysis_json']['hr_zones']);
        check_same('beh GPX: 16 splitů', 16, count($behGpx['raw_analysis_json']['splits']));
        check_same('beh TCX: 16 splitů', 16, count($behTcx['raw_analysis_json']['splits']));
        check_close(
            'beh: čas 1. km GPX vs TCX (s)',
            $behTcx['raw_analysis_json']['splits'][0]['time_s'],
            $behGpx['raw_analysis_json']['splits'][0]['time_s'],
            5
        );
        check_same('beh: elevation gain stejný', $behTcx['elevation_gain_m'], $behGpx['elevation_gain_m']);
        check_same('beh: elevation loss stejný', $behTcx['elevation_loss_m'], $behGpx['elevation_loss_m']);
        check_same('beh TCX: 17 kol v laps', 17, count($behTcx['raw_analysis_json']['laps']));
        check_same('beh GPX: název trasy', 'Praha Běh', $behGpx['activity_name']);
        check_close('beh GPX: teplota z gpxtpx:atemp (°C)', 20.6, $behGpx['raw_analysis_json']['temperature']['avg_c'], 0.1);
        check_same('beh TCX: teplotu neobsahuje', null, $behTcx['raw_analysis_json']['temperature']['avg_c']);
        check_same('beh TCX: calories', 1490, $behTcx['calories']);
        check_same('beh GPX: calories nejsou', null, $behGpx['calories']);
    }

    // --- 10d) chůze: TCX má Sport="Other", sport se odhadne z dat --
    $chuzeGpx = $parsed['chuze']['gpx'] ?? null;
    $chuzeTcx = $parsed['chuze']['tcx'] ?? null;

    if ($chuzeGpx !== null && $chuzeTcx !== null) {
        check_same('chuze TCX: raw sport', 'Other', $chuzeTcx['activity_type_raw']);
        check_same('chuze TCX: odhad sportu', 'Walking', $chuzeTcx['sport_hint']);
        check_close('chuze: vzdálenost GPX vs TCX (m)', $chuzeTcx['distance_m'], $chuzeGpx['distance_m'], 100);
        check_same('chuze: avg_hr stejné', $chuzeTcx['avg_hr'], $chuzeGpx['avg_hr']);
        check_same('chuze TCX: kadence (ns3:AvgRunCadence)', 51, $chuzeTcx['avg_cadence']);
        check_same('chuze TCX: 7 splitů', 7, count($chuzeTcx['raw_analysis_json']['splits']));
        check_same('chuze GPX: 7 splitů', 7, count($chuzeGpx['raw_analysis_json']['splits']));
    }

    // --- 10e) indoor: TCX má data, GPX jen datum z <metadata> ------
    $kardioGpx = $parsed['kardio']['gpx'] ?? null;
    $kardioTcx = $parsed['kardio']['tcx'] ?? null;

    if ($kardioGpx !== null && $kardioTcx !== null) {
        check_same('kardio TCX: odhad sportu', 'IndoorCardio', $kardioTcx['sport_hint']);
        check_same('kardio TCX: duration_s', 3829, $kardioTcx['duration_s']);
        check_same('kardio TCX: pohyb = celkový čas (bez vzdálenosti)', 3829, $kardioTcx['moving_time_s']);
        check_same('kardio TCX: distance_m', 0, $kardioTcx['distance_m']);
        check_same('kardio TCX: avg_hr', 117, $kardioTcx['avg_hr']);
        check_same('kardio TCX: calories', 455, $kardioTcx['calories']);
        check_same('kardio GPX: bez trackpointů nemá dobu', null, $kardioGpx['duration_s']);
        check_same('kardio GPX: datum z <metadata>', '2026-12-07', $kardioGpx['activity_date']);
    }

    $plavTcx = $parsed['plavani']['tcx'] ?? null;

    if ($plavTcx !== null) {
        check_same('plavani TCX: odhad sportu', 'Swimming', $plavTcx['sport_hint']);
        check_same('plavani TCX: záběry z ns3:Steps', 849, $plavTcx['steps']);
        check_same('plavani TCX: distance_m', 1100, $plavTcx['distance_m']);
        check_same('plavani TCX: pohyb = celkový čas', $plavTcx['duration_s'], $plavTcx['moving_time_s']);
        check_same('plavani TCX: 1 split z kola', 1, count($plavTcx['raw_analysis_json']['splits']));
        check_same(
            'plavani TCX: split je označený jako odhad',
            true,
            $plavTcx['raw_analysis_json']['splits'][0]['estimated'] ?? null
        );
    }

    $bikeGpx = $parsed['rotoped']['gpx'] ?? null;
    $bikeTcx = $parsed['rotoped']['tcx'] ?? null;

    if ($bikeGpx !== null && $bikeTcx !== null) {
        check_same('rotoped GPX: sport (indoor_cycling)', 'cyklistika', $bikeGpx['activity_type_code']);
        check_same('rotoped TCX: sport (Biking)', 'cyklistika', $bikeTcx['activity_type_code']);
        check_same('rotoped TCX: duration_s', 1831, $bikeTcx['duration_s']);
        check_same('rotoped TCX: pohyb = celkový čas', 1831, $bikeTcx['moving_time_s']);
        check_same('rotoped TCX: avg_hr', 138, $bikeTcx['avg_hr']);
        check_same('rotoped TCX: max_hr', 160, $bikeTcx['max_hr']);
    }

    $rowTcx = $parsed['veslovani unitr']['tcx'] ?? null;

    if ($rowTcx !== null) {
        check_same('veslování TCX: odhad sportu', 'Rowing', $rowTcx['sport_hint']);
        check_same('veslování TCX: sport (Rowing → kardio)', 'kardio', $rowTcx['activity_type_code']);
        check_same('veslování TCX: tempa z ns3:Steps', 898, $rowTcx['steps']);
        check_same('veslování TCX: duration_s', 1812, $rowTcx['duration_s']);
    }

    // --- 10f) JSON: souhrnné statistiky, žádné trackpointy ---------
    if ($behTcx !== null) {
        $json = $behTcx['raw_analysis_json'];

        check_same('JSON: verze', ActivityParser::ANALYSIS_VERSION, $json['version'] ?? null);
        check_same('JSON: formát', 'tcx', $json['source']['format'] ?? null);
        check_same('JSON: sport.code', 'beh', $json['sport']['code'] ?? null);
        check_same('JSON: 1311 bodů (jen počet)', 1311, $json['source']['points'] ?? null);
        check_same('JSON: elevation min', 185.6, $json['elevation']['min_m'] ?? null);
        check_same('JSON: elevation max', 270.2, $json['elevation']['max_m'] ?? null);
        check_same('JSON: bez pauzy → stopped_time_s NULL', null, $json['stopped_time_s'] ?? null);
        check_close('JSON: avg_pace_s_per_km', 410, $json['avg_pace_s_per_km'] ?? null, 5);
        check_same('JSON: data_presence.hr', true, $json['data_presence']['hr'] ?? null);
        check_same('JSON: data_presence.position', true, $json['data_presence']['position'] ?? null);
        check_same('JSON: data_presence.distance', true, $json['data_presence']['distance'] ?? null);
        check_same('JSON: hr_max_set (HR_MAX z config.php)', HR_MAX, $json['hr_max_set'] ?? null);
        check('JSON: hr_zones_bands odpovídá configu', is_array($json['hr_zones_bands'] ?? null)
            && array_slice(array_column($json['hr_zones_bands'], 'to'), 0, 4) === array_slice(array_column(ActivityParser::hr_zone_bands(), 'to'), 0, 4));
    }

    $notes[] = 'reálná data: ' . count($folders) . ' složek (beh, chuze, kardio, plavani, rotoped, veslování unitr)';
}

// --- 11) vzorek z gpx_chyba/ – soubor není poškozený, parser ho přečte ------
// U této aktivity padalo na produkci ukládání (400 „součet zón je větší než
// čas“). Test hlídá, že data jsou v pořádku a parser z nich dostane rozumné
// hodnoty – chyba byla ve validaci, ne v souboru.
$badSample = __DIR__ . '/../gpx_chyba/activity_25311200628.gpx';

if (is_file($badSample)) {
    echo "\n== gpx_chyba/activity_25311200628.gpx ==\n";

    $sample      = ActivityParser::parse($badSample);
    $sampleZones = (int) $sample['hr1_s'] + (int) $sample['hr2_s'] + (int) $sample['hr3_s']
        + (int) $sample['hr4_s'] + (int) $sample['hr5_s'];

    check_same('gpx_chyba: formát gpx', 'gpx', $sample['source_format']);
    check_same('gpx_chyba: trvání 5232 s (1:27:12)', 5232, $sample['duration_s']);
    check_same('gpx_chyba: 1080 bodů trasy', 1080, count($sample['track_points']));
    check_same('gpx_chyba: vzdálenost 4218 m', 4218, $sample['distance_m']);
    check('gpx_chyba: HR 80 / 118 bpm', $sample['avg_hr'] === 80 && $sample['max_hr'] === 118,
        $sample['avg_hr'] . ' / ' . $sample['max_hr']);
    check('gpx_chyba: zóny Z1 5015 s + Z2 217 s', (int) $sample['hr1_s'] === 5015 && (int) $sample['hr2_s'] === 217,
        $sample['hr1_s'] . ' / ' . $sample['hr2_s']);
    check('gpx_chyba: součet zón = 5232 s', $sampleZones === 5232, 'součet = ' . $sampleZones);
    check('gpx_chyba: parser nic nevytkl (soubor je v pořádku)', $sample['warnings'] === [],
        json_encode($sample['warnings'], JSON_UNESCAPED_UNICODE));
} else {
    $notes[] = 'gpx_chyba: vzorek v repu není – test přeskočen';
}

echo "\n------------------------------------------------------------------\n";
echo "PASS: $passed, FAIL: $failed\n";

foreach ($notes as $note) {
    echo 'INFO: ' . $note . "\n";
}

echo $failed === 0 ? "VŠE OK\n" : "NĚCO SELHALO\n";

exit($failed === 0 ? 0 : 1);
