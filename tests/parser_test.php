<?php
/**
 * CLI test parseru TCX/GPX (fáze 3) – bez DB, bez přihlášení.
 *
 * Spuštění:  php tests/parser_test.php
 * Návratový kód: 0 = vše prošlo, 1 = aspoň jeden test selhal.
 *
 * Fixtury v tests/fixtures vygeneroval tests/make_fixtures.php (jsou to malé
 * soubory simulující data z hodinek – TCX cyklistika, treadmill, multisport,
 * GPX bez HR i s HR v extensions a tři rozbité soubory).
 */

declare(strict_types=1);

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

// jiná max. TF = jiné zóny (test konfigurovatelného hr_max)
$tcxHigh = ActivityParser::parse($fixtures . '/cycling.tcx', ['sport_map' => $map, 'hr_max' => 200]);
$highZones = $tcxHigh['raw_analysis_json']['hr_zones'] ?? null;
check('hr_max 200 → žádná zóna Z4/Z5', ($highZones['z4'] ?? -1) === 0 && ($highZones['z5'] ?? -1) === 0);
check(
    'hr_max 200 → součet zón > 0 a <= 865 (nízké HR mimo zóny)',
    zone_sum($highZones) > 0 && zone_sum($highZones) <= 865,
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
check_same('raw_analysis_json (žádné zóny ani splity)', null, $tread['raw_analysis_json']);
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

echo "\n=== 8) Chybové stavy ===\n";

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

echo "\n=== 9) Detekce formátu a mapování sportů ===\n";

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

echo "\n------------------------------------------------------------------\n";
echo "PASS: $passed, FAIL: $failed\n";

foreach ($notes as $note) {
    echo 'INFO: ' . $note . "\n";
}

echo $failed === 0 ? "VŠE OK\n" : "NĚCO SELHALO\n";

exit($failed === 0 ? 0 : 1);
