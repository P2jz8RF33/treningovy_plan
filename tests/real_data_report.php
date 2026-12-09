<?php
/**
 * Report z reálných GPX/TCX souborů (tests/real_gpx_data).
 *
 * Pro každou složku (jedna aktivita) porovná, co vyšlo z GPX a co z TCX,
 * a volitelně vypíše/uloží celý raw_analysis_json (všechny souhrnné
 * statistiky bez trackpointů) – to je přesně to, co se ukládá do DB.
 *
 * Spuštění:
 *   php tests/real_data_report.php                 ... porovnání GPX vs TCX
 *   php tests/real_data_report.php --json          ... porovnání + JSON na výstup
 *   php tests/real_data_report.php --out=tmp       ... JSONy do složky tmp/
 */

declare(strict_types=1);

require_once __DIR__ . '/../config/config.php';   // HR_MAX + HR_ZONES (meze zón)
require_once __DIR__ . '/../lib/ActivityParser.php';

$dir      = __DIR__ . '/real_gpx_data';
$showJson = in_array('--json', $argv, true);
$outDir   = null;

foreach ($argv as $arg) {
    if (str_starts_with($arg, '--out=')) {
        $outDir = substr($arg, 6);
    }
}

// stejné aliasy jako v DB (report nesmí záviset na DB)
$map = [
    'Running|Run|Jogging|Treadmill|TrailRunning' => 'beh',
    'Walking|Walk|Hike|Hiking'                   => 'chuze',
    'Biking|Cycling|Bike|IndoorCycling'          => 'cyklistika',
    'Swimming|Swim|PoolSwimming|LapSwimming'     => 'plavani',
    'Cardio|IndoorCardio|Elliptical'             => 'kardio',
    'Rowing|IndoorRowing|RowingMachine'          => 'kardio',
];

/** Hodnota pro tabulku (null = „-“). */
function fmt($value): string
{
    if ($value === null) {
        return '-';
    }

    if (is_bool($value)) {
        return $value ? 'ano' : 'ne';
    }

    if (is_float($value)) {
        return (string) round($value, 2);
    }

    if (is_array($value)) {
        return (string) json_encode($value, JSON_UNESCAPED_UNICODE);
    }

    return (string) $value;
}

/**
 * Hodnota z raw_analysis_json podle cesty („elevation.min_m“).
 *
 * @param array<string, mixed>|null $json
 */
function j(?array $json, string $path): string
{
    if ($json === null) {
        return '-';
    }

    $node = $json;

    foreach (explode('.', $path) as $key) {
        if (!is_array($node) || !array_key_exists($key, $node)) {
            return '-';
        }

        $node = $node[$key];
    }

    return fmt($node);
}

/**
 * Zarovnání na šířku ve znacích (česká diakritika je v UTF-8 víc bajtů).
 */
function pad(string $text, int $width): string
{
    $len = function_exists('mb_strlen') ? mb_strlen($text, 'UTF-8') : strlen($text);

    return $text . str_repeat(' ', max(0, $width - $len));
}

$folders = glob($dir . '/*', GLOB_ONLYDIR) ?: [];
sort($folders);

if ($folders === []) {
    fwrite(STDERR, "Ve složce tests/real_gpx_data nejsou žádné podsložky.\n");
    exit(1);
}

if ($outDir !== null && !is_dir($outDir)) {
    mkdir($outDir, 0775, true);
}

$saved = 0;

/** Jedna buňka tabulky pro daný výsledek parsování. */
function cell(?array $r, string $key): string
{
    if ($r === null) {
        return '-';
    }

    // průměr i maximum do jedné buňky
    if ($key === 'avg_hr') {
        return fmt($r['avg_hr'] ?? null) . ' / ' . fmt($r['max_hr'] ?? null);
    }

    if ($key === 'avg_cadence') {
        return fmt($r['avg_cadence'] ?? null) . ' / ' . fmt($r['max_cadence'] ?? null);
    }

    if ($key === 'elevation_gain_m') {
        return fmt($r['elevation_gain_m'] ?? null) . ' / ' . fmt($r['elevation_loss_m'] ?? null);
    }

    if ($key === 'avg_power_w') {
        return fmt($r['avg_power_w'] ?? null) . ' / ' . fmt($r['max_power_w'] ?? null);
    }

    $value = $r[$key] ?? null;

    if ($value instanceof DateTimeImmutable) {
        return $value->format('Y-m-d H:i:s');
    }

    return fmt($value);
}

$rows = [
    'sport (raw)'                => 'activity_type_raw',
    'sport (odhad)'              => 'sport_hint',
    'sport (kód)'                => 'activity_type_code',
    'název trasy'                => 'activity_name',
    'datum'                      => 'activity_date',
    'start'                      => 'started_at',
    'duration_s'                 => 'duration_s',
    'moving_time_s'              => 'moving_time_s',
    'distance_m'                 => 'distance_m',
    'avg / max HR'               => 'avg_hr',
    'avg / max kadence'          => 'avg_cadence',
    'steps'                      => 'steps',
    'avg_speed_mps'              => 'avg_speed_mps',
    'max_speed_mps'              => 'max_speed_mps',
    'elevation gain / loss (m)'  => 'elevation_gain_m',
    'avg / max power (W)'        => 'avg_power_w',
    'calories'                   => 'calories',
];

$jsonRows = [
    'stopped_time_s',
    'avg_pace_s_per_km',
    'hr_max_set',
    'elevation.min_m',
    'elevation.max_m',
    'temperature.avg_c',
    'data_presence.position',
    'data_presence.distance',
    'data_presence.cadence',
    'data_presence.power',
    'data_presence.temperature',
];

foreach ($folders as $folder) {
    $files = glob($folder . '/*') ?: [];
    $name  = basename($folder);

    $res = [];

    foreach ($files as $file) {
        $ext = strtolower((string) pathinfo($file, PATHINFO_EXTENSION));

        try {
            $res[$ext] = ActivityParser::parse($file, ['sport_map' => $map]);
        } catch (Throwable $e) {
            echo "!! $name/$ext: " . $e->getMessage() . "\n";
        }
    }

    $gpx = $res['gpx'] ?? null;
    $tcx = $res['tcx'] ?? null;

    echo str_repeat('=', 78) . "\n";
    echo $name . "\n";
    echo str_repeat('=', 78) . "\n";
    echo pad('metrika', 26) . pad('GPX', 24) . "TCX\n";

    foreach ($rows as $label => $key) {
        echo pad($label, 26) . pad(cell($gpx, $key), 24) . cell($tcx, $key) . "\n";
    }

    // statistiky, které nemají vlastní sloupec (jsou jen v JSONu)
    foreach ($jsonRows as $path) {
        echo pad('JSON: ' . $path, 32)
            . pad(j($gpx['raw_analysis_json'] ?? null, $path), 24)
            . j($tcx['raw_analysis_json'] ?? null, $path) . "\n";
    }

    foreach ([['GPX', $gpx], ['TCX', $tcx]] as [$label, $r]) {
        if ($r === null) {
            continue;
        }

        $json  = $r['raw_analysis_json'];
        $laps  = is_array($json) ? count($json['laps'] ?? []) : 0;
        $split = is_array($json) ? count($json['splits'] ?? []) : 0;

        printf(
            "%-26s %s\n",
            $label . ': JSON',
            $json === null
                ? 'NULL (nic se nepodařilo spočítat)'
                : 'laps=' . $laps . ', splits=' . $split . ', zóny=' . json_encode($json['hr_zones'] ?? null)
        );

        if ($r['warnings'] !== []) {
            echo pad($label . ': warnings', 26) . implode(' | ', $r['warnings']) . "\n";
        }

        if ($outDir !== null && $json !== null) {
            $target = rtrim($outDir, '/\\') . '/' . $name . '-' . strtolower($label) . '.json';
            file_put_contents(
                $target,
                json_encode($json, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n"
            );
            $saved++;
        }

        if ($showJson && $json !== null) {
            echo "\n--- $label raw_analysis_json ---\n";
            echo json_encode($json, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n";
        }
    }

    echo "\n";
}

if ($outDir !== null) {
    echo 'Uloženo ' . $saved . " JSON souborů do $outDir\n";
}
