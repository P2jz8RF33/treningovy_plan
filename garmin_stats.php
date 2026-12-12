<?php
declare(strict_types=1);
date_default_timezone_set('Europe/Prague');

// ========== NAČTENÍ DAT ==========
$dataRoot = __DIR__ . '/data';
$availableDates = [];
if (is_dir($dataRoot)) {
    foreach (glob($dataRoot . '/*', GLOB_ONLYDIR) as $d) {
        $n = basename($d);
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $n)) $availableDates[] = $n;
    }
    rsort($availableDates);
}

$date = $_GET['date'] ?? ($availableDates[0] ?? date('Y-m-d'));
if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) $date = date('Y-m-d');
$dataDir = $dataRoot . '/' . $date;
$dateFmt = date('j.n.Y', strtotime($date));

function loadJson(string $p): ?array {
    if (!is_file($p)) return null;
    $raw = file_get_contents($p);
    if ($raw === false || $raw === '') return null;
    $d = json_decode($raw, true);
    return is_array($d) ? $d : null;
}

function fmtDuration($s): string {
    $s = (int)round((float)$s);
    $h = intdiv($s, 3600); $m = intdiv($s % 3600, 60);
    if ($h > 0) return sprintf('%dh %02dm', $h, $m);
    if ($m > 0) return sprintf('%dm %02ds', $m, $s % 60);
    return $s . 's';
}
function fmtDist($m): string {
    $m = (float)$m;
    if ($m >= 1000) return number_format($m / 1000, 2, ',', ' ') . ' km';
    return number_format($m, 0, ',', ' ') . ' m';
}
function num($n): string { return number_format((float)$n, 0, ',', ' '); }
function esc($v): string { return htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8'); }

/**
 * Rekurzivní renderer libovolného JSON pole/objektu.
 * Skaláry vypíše, vnořené struktury jako <details>.
 */
function renderTree($data, int $level = 0): string {
    if ($data === null) return '<span class="text-muted fst-italic">null</span>';
    if (is_bool($data)) return $data ? '<span class="text-success">true</span>' : '<span class="text-danger">false</span>';
    if (is_string($data) && $data === '') return '<span class="text-muted fst-italic">""</span>';
    if (is_scalar($data)) return esc($data);
    if (!is_array($data)) return '';
    if (empty($data)) return '<span class="text-muted fst-italic">prázdné</span>';

    $isList = array_keys($data) === range(0, count($data) - 1);

    // Krátký indexovaný seznam skalárů: [1,2,3]
    if ($isList && !is_array($data[0])) {
        return '<code>[' . implode(', ', array_map('renderTree', $data)) . ']</code>';
    }

    $out = '<ul class="list-unstyled mb-0 ps-2" style="border-left:2px solid #e9ecef;">';
    foreach ($data as $k => $v) {
        $out .= '<li class="mb-1">';
        $label = $isList ? "[$k]" : $k;
        if (is_array($v) && !empty($v)) {
            $isVList = array_keys($v) === range(0, count($v) - 1);
            $badge = $isVList ? count($v) . '×' : 'obj';
            $out .= '<details class="json-node"><summary style="cursor:pointer;">'
                  . '<span class="text-primary fw-semibold">' . esc($label) . '</span> '
                  . '<span class="badge bg-light text-dark border" style="font-size:.7rem;">' . $badge . '</span>'
                  . '</summary>'
                  . renderTree($v, $level + 1)
                  . '</details>';
        } else {
            $out .= '<span class="text-muted small">' . esc($label) . ':</span> '
                  . '<span>' . renderTree($v, $level + 1) . '</span>';
        }
        $out .= '</li>';
    }
    $out .= '</ul>';
    return $out;
}

/**
 * Krátký náhled – když je v poli moc položek, zobrazí prvních N.
 */
function renderPreview($arr, int $limit = 3): string {
    if (!is_array($arr) || empty($arr)) return '';
    $total = count($arr);
    $preview = array_slice($arr, 0, $limit, true);
    $html = renderTree($preview);
    if ($total > $limit) {
        $html .= '<div class="small text-muted mt-1">… a dalších ' . ($total - $limit) . ' položek</div>';
    }
    return $html;
}

$files = [
    'summary'     => 'daily_summary.json',
    'hrv'         => 'hrv.json',
    'sleep'       => 'sleep.json',
    'stress'      => 'stress.json',
    'steps'       => 'steps.json',
    'bodyBattery' => 'body_battery.json',
    'activities'  => 'activities.json',
    'weight'      => 'weight.json',
    'user'        => 'user_settings.json',
];

$data = [];
foreach ($files as $key => $fname) {
    $data[$key] = loadJson("$dataDir/$fname");
}

// KPI souhrn
$stepsVal   = (int)($data['steps'][0]['totalSteps'] ?? 0);
$stepsGoal  = (int)($data['steps'][0]['stepGoal']   ?? 0);
$sleepTotal = (int)($data['sleep']['sleepTimeSeconds'] ?? 0);
$sleepScore = $data['sleep']['sleepScores']['overall']['value'] ?? null;
$restHr     = $data['summary']['restingHeartRate'] ?? null;
$stressAvg  = $data['summary']['averageStressLevel'] ?? null;
$bbLatest   = $data['summary']['bodyBatteryMostRecentValue'] ?? null;
$actCount   = is_array($data['activities']) ? count($data['activities']) : 0;
$actKcal    = 0;
if (is_array($data['activities'])) foreach ($data['activities'] as $a) $actKcal += (int)($a['calories'] ?? 0);

// Grafy – data
$bbPoints = [];
if (!empty($data['bodyBattery'][0]['bodyBatteryValuesArray'])) {
    foreach ($data['bodyBattery'][0]['bodyBatteryValuesArray'] as $pt) {
        $bbPoints[] = [date('H:i', (int)($pt[0] / 1000)), (int)$pt[1]];
    }
}
$hrvPoints = [];
if (!empty($data['hrv']['hrvReadings'])) {
    foreach ($data['hrv']['hrvReadings'] as $r) {
        $t = $r['readingTimeLocal'] ?? '';
        $time = preg_match('/(\d{2}:\d{2})/', $t, $m) ? $m[1] : '';
        $hrvPoints[] = [$time, (int)($r['hrvValue'] ?? 0)];
    }
}

// Asset paths
function assetPath(array $candidates): string {
    foreach ($candidates as $c) if (is_file(__DIR__ . '/' . $c)) return $c;
    return $candidates[0];
}
$bsCss   = assetPath(['vendor/bootstrap/css/bootstrap.min.css', 'vendor/bootstrap/dist/css/bootstrap.min.css']);
$bsJs    = assetPath(['vendor/bootstrap/js/bootstrap.bundle.min.js', 'vendor/bootstrap/dist/js/bootstrap.bundle.min.js']);
$bsIcons = assetPath(['vendor/bootstrap-icons/bootstrap-icons.css', 'vendor/bootstrap-icons/font/bootstrap-icons.css']);
$jq      = assetPath(['vendor/jquery/jquery.min.js', 'vendor/jquery/dist/jquery.min.js']);
$hc      = assetPath(['vendor/highcharts/highcharts.js', 'vendor/highcharts/code/highcharts.js']);

$jsonFlags = JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT;
?>
<!DOCTYPE html>
<html lang="cs">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Garmin data – <?= esc($dateFmt) ?></title>
<link rel="stylesheet" href="<?= esc($bsCss) ?>">
<link rel="stylesheet" href="<?= esc($bsIcons) ?>">
<script src="<?= esc($jq) ?>"></script>
<script src="<?= esc($hc) ?>"></script>
<script src="<?= esc($bsJs) ?>"></script>
<style>
    body { background: #f5f6f8; font-size: 14px; }
    .card { border-radius: 10px; border: none; }
    .card-header { background: #fff; border-bottom: 1px solid #eee; font-weight: 600; padding: .6rem 1rem; }
    .chart { min-height: 220px; }
    .json-node summary { list-style: none; }
    .json-node summary::-webkit-details-marker { display: none; }
    .json-node summary::before { content: "▸ "; color: #999; display: inline-block; width: 1em; transition: transform .1s; }
    .json-node[open] > summary::before { content: "▾ "; }
    pre.raw { font-size: .78rem; background: #212529; color: #e9ecef; padding: 1rem; border-radius: 6px; max-height: 500px; overflow: auto; }
    .kpi-val { font-size: 1.5rem; font-weight: 600; line-height: 1.1; }
    .kpi-icon { font-size: 1.6rem; }
    .kv-label { color: #6c757d; }
    .tab-pane { padding-top: 1rem; }
    .stat-list li { padding: .35rem 0; border-bottom: 1px solid #f0f0f0; }
    .stat-list li:last-child { border-bottom: none; }
    table.detail-table td, table.detail-table th { font-size: .82rem; }
</style>
</head>
<body>
<div class="container-fluid py-3" style="max-width:1500px;">

    <!-- HLAVIČKA -->
    <div class="d-flex flex-wrap align-items-center justify-content-between mb-3 gap-2">
        <div>
            <h1 class="h4 mb-0"><i class="bi bi-database"></i> Garmin data – kompletní dump</h1>
            <div class="text-muted"><?= esc($dateFmt) ?> · složka <code>data/<?= esc($date) ?>/</code></div>
        </div>
        <?php if (count($availableDates) > 1): ?>
        <form class="d-flex align-items-center gap-2" method="get">
            <label class="small text-muted mb-0">Den:</label>
            <select name="date" class="form-select form-select-sm" onchange="this.form.submit()">
                <?php foreach ($availableDates as $d): ?>
                    <option value="<?= esc($d) ?>" <?= $d === $date ? 'selected' : '' ?>><?= esc(date('j.n.Y', strtotime($d))) ?></option>
                <?php endforeach; ?>
            </select>
        </form>
        <?php endif; ?>
    </div>

    <?php if (!is_dir($dataDir)): ?>
        <div class="alert alert-warning">Složka <code>data/<?= esc($date) ?></code> neexistuje.</div>
    <?php else: ?>

    <!-- KPI -->
    <div class="row g-2 mb-3">
        <div class="col-6 col-md-3 col-lg-2"><div class="card shadow-sm"><div class="card-body py-2 text-center">
            <i class="bi bi-shoe-prints kpi-icon text-primary"></i>
            <div class="kpi-val"><?= num($stepsVal) ?></div>
            <div class="small text-muted">kroků<?= $stepsGoal ? ' / ' . num($stepsGoal) : '' ?></div>
        </div></div></div>
        <div class="col-6 col-md-3 col-lg-2"><div class="card shadow-sm"><div class="card-body py-2 text-center">
            <i class="bi bi-fire kpi-icon text-danger"></i>
            <div class="kpi-val"><?= num($data['summary']['activeKilocalories'] ?? 0) ?></div>
            <div class="small text-muted">aktivní kcal</div>
        </div></div></div>
        <div class="col-6 col-md-3 col-lg-2"><div class="card shadow-sm"><div class="card-body py-2 text-center">
            <i class="bi bi-moon-stars kpi-icon" style="color:#6366f1;"></i>
            <div class="kpi-val"><?= $sleepTotal ? fmtDuration($sleepTotal) : '—' ?></div>
            <div class="small text-muted">spánek<?= $sleepScore !== null ? ' · skóre ' . (int)$sleepScore : '' ?></div>
        </div></div></div>
        <div class="col-6 col-md-3 col-lg-2"><div class="card shadow-sm"><div class="card-body py-2 text-center">
            <i class="bi bi-heart-pulse kpi-icon text-danger"></i>
            <div class="kpi-val"><?= $restHr !== null ? (int)$restHr : '—' ?></div>
            <div class="small text-muted">klidové TF (bpm)</div>
        </div></div></div>
        <div class="col-6 col-md-3 col-lg-2"><div class="card shadow-sm"><div class="card-body py-2 text-center">
            <i class="bi bi-emoji-smile kpi-icon text-warning"></i>
            <div class="kpi-val"><?= $stressAvg ?? '—' ?></div>
            <div class="small text-muted">Ø stres</div>
        </div></div></div>
        <div class="col-6 col-md-3 col-lg-2"><div class="card shadow-sm"><div class="card-body py-2 text-center">
            <i class="bi bi-battery-half kpi-icon text-success"></i>
            <div class="kpi-val"><?= $bbLatest ?? '—' ?></div>
            <div class="small text-muted">body battery</div>
        </div></div></div>
    </div>

    <!-- TABS -->
    <ul class="nav nav-tabs" role="tablist">
        <li class="nav-item"><a class="nav-link active" data-bs-toggle="tab" href="#tab-overview"><i class="bi bi-grid"></i> Přehled</a></li>
        <li class="nav-item"><a class="nav-link" data-bs-toggle="tab" href="#tab-summary"><i class="bi bi-calendar-check"></i> Souhrn</a></li>
        <li class="nav-item"><a class="nav-link" data-bs-toggle="tab" href="#tab-hrv"><i class="bi bi-activity"></i> HRV</a></li>
        <li class="nav-item"><a class="nav-link" data-bs-toggle="tab" href="#tab-sleep"><i class="bi bi-moon-stars"></i> Spánek</a></li>
        <li class="nav-item"><a class="nav-link" data-bs-toggle="tab" href="#tab-stress"><i class="bi bi-emoji-smile"></i> Stres</a></li>
        <li class="nav-item"><a class="nav-link" data-bs-toggle="tab" href="#tab-steps"><i class="bi bi-shoe-prints"></i> Kroky</a></li>
        <li class="nav-item"><a class="nav-link" data-bs-toggle="tab" href="#tab-bb"><i class="bi bi-battery-half"></i> Body Battery</a></li>
        <li class="nav-item"><a class="nav-link" data-bs-toggle="tab" href="#tab-act"><i class="bi bi-collection-play"></i> Aktivity</a></li>
        <li class="nav-item"><a class="nav-link" data-bs-toggle="tab" href="#tab-weight"><i class="bi bi-person-standing"></i> Váha</a></li>
        <li class="nav-item"><a class="nav-link" data-bs-toggle="tab" href="#tab-user"><i class="bi bi-person-gear"></i> Uživatel</a></li>
        <li class="nav-item"><a class="nav-link" data-bs-toggle="tab" href="#tab-raw"><i class="bi bi-file-code"></i> RAW JSON</a></li>
    </ul>

    <div class="tab-content">

        <!-- ========== OVERVIEW ========== -->
        <div class="tab-pane fade show active" id="tab-overview">
            <div class="row g-3 mb-3">
                <div class="col-lg-6">
                    <div class="card shadow-sm h-100"><div class="card-header"><i class="bi bi-battery-half"></i> Body Battery v průběhu dne</div>
                        <div class="card-body">
                            <?php if ($bbPoints): ?><div id="bbChart" class="chart"></div>
                            <?php else: ?><div class="text-muted text-center py-4">chybí data</div><?php endif; ?>
                        </div>
                    </div>
                </div>
                <div class="col-lg-6">
                    <div class="card shadow-sm h-100"><div class="card-header"><i class="bi bi-activity"></i> HRV v průběhu noci</div>
                        <div class="card-body">
                            <?php if ($hrvPoints): ?><div id="hrvChart" class="chart"></div>
                            <?php else: ?><div class="text-muted text-center py-4">chybí data</div><?php endif; ?>
                        </div>
                    </div>
                </div>
            </div>

            <div class="row g-3">
                <?php
                $sections = [
                    ['summary', 'Souhrn', 'calendar-check'],
                    ['sleep', 'Spánek', 'moon-stars'],
                    ['activities', 'Aktivity', 'collection-play'],
                    ['hrv', 'HRV', 'activity'],
                ];
                foreach ($sections as [$key, $label, $icon]):
                    $arr = $data[$key];
                    if ($arr === null): ?>
                        <div class="col-md-6"><div class="card shadow-sm"><div class="card-header"><i class="bi bi-<?= $icon ?>"></i> <?= $label ?></div>
                            <div class="card-body text-muted">Soubor chybí.</div></div></div>
                    <?php else: ?>
                        <div class="col-md-6"><div class="card shadow-sm h-100"><div class="card-header"><i class="bi bi-<?= $icon ?>"></i> <?= $label ?> – náhled</div>
                            <div class="card-body small"><?= renderPreview($arr, 4) ?></div>
                            <div class="card-footer bg-white py-2"><a href="#tab-<?= $key === 'summary' ? 'summary' : ($key === 'activities' ? 'act' : $key) ?>" class="small text-decoration-none" data-bs-toggle="tab">zobrazit vše →</a></div>
                        </div></div>
                    <?php endif;
                endforeach; ?>
            </div>
        </div>

        <!-- ========== SUMMARY ========== -->
        <div class="tab-pane fade" id="tab-summary">
            <div class="card shadow-sm"><div class="card-header"><i class="bi bi-calendar-check"></i> daily_summary.json – kompletní obsah</div>
                <div class="card-body">
                    <?= $data['summary'] !== null ? renderTree($data['summary']) : '<div class="text-muted">Soubor chybí.</div>' ?>
                </div>
            </div>
        </div>

        <!-- ========== HRV ========== -->
        <div class="tab-pane fade" id="tab-hrv">
            <?php if ($data['hrv'] === null): ?>
                <div class="alert alert-warning">Soubor chybí.</div>
            <?php else: ?>
            <div class="row g-3">
                <div class="col-lg-6">
                    <div class="card shadow-sm h-100"><div class="card-header"><i class="bi bi-info-circle"></i> hrvSummary – souhrn</div>
                        <div class="card-body">
                            <?= renderTree($data['hrv']['hrvSummary'] ?? []) ?>
                        </div>
                    </div>
                </div>
                <div class="col-lg-6">
                    <div class="card shadow-sm h-100"><div class="card-header"><i class="bi bi-graph-up"></i> Graf HRV</div>
                        <div class="card-body">
                            <?php if ($hrvPoints): ?><div id="hrvChart2" class="chart"></div><?php else: ?><div class="text-muted">Žádná čtení.</div><?php endif; ?>
                        </div>
                    </div>
                </div>
            </div>
            <div class="card shadow-sm mt-3"><div class="card-header"><i class="bi bi-list"></i> hrvReadings (<?= is_array($data['hrv']['hrvReadings'] ?? null) ? count($data['hrv']['hrvReadings']) : 0 ?> čtení)</div>
                <div class="card-body p-0" style="max-height:500px;overflow:auto;">
                    <?php if (!empty($data['hrv']['hrvReadings'])): ?>
                    <table class="table table-sm table-striped mb-0 detail-table">
                        <thead class="table-light sticky-top"><tr><th>#</th><th>HRV (ms)</th><th>GMT</th><th>Lokální</th></tr></thead>
                        <tbody>
                        <?php foreach ($data['hrv']['hrvReadings'] as $i => $r): ?>
                            <tr>
                                <td><?= $i + 1 ?></td>
                                <td><strong><?= (int)($r['hrvValue'] ?? 0) ?></strong></td>
                                <td><?= esc($r['readingTimeGMT'] ?? '') ?></td>
                                <td><?= esc($r['readingTimeLocal'] ?? '') ?></td>
                            </tr>
                        <?php endforeach; ?>
                        </tbody>
                    </table>
                    <?php endif; ?>
                </div>
            </div>
            <div class="card shadow-sm mt-3"><div class="card-header"><i class="bi bi-file-code"></i> Ostatní pole z hrv.json</div>
                <div class="card-body">
                    <?php
                    $rest = $data['hrv'];
                    unset($rest['hrvSummary'], $rest['hrvReadings']);
                    echo renderTree($rest);
                    ?>
                </div>
            </div>
            <?php endif; ?>
        </div>

        <!-- ========== SLEEP ========== -->
        <div class="tab-pane fade" id="tab-sleep">
            <?php if ($data['sleep'] === null): ?>
                <div class="alert alert-warning">Soubor chybí.</div>
            <?php else: ?>
            <div class="card shadow-sm"><div class="card-header"><i class="bi bi-moon-stars"></i> sleep.json – kompletní obsah</div>
                <div class="card-body"><?= renderTree($data['sleep']) ?></div>
            </div>
            <?php endif; ?>
        </div>

        <!-- ========== STRESS ========== -->
        <div class="tab-pane fade" id="tab-stress">
            <?php if ($data['stress'] === null): ?>
                <div class="alert alert-warning">Soubor chybí.</div>
            <?php else: ?>
            <div class="card shadow-sm"><div class="card-header"><i class="bi bi-emoji-smile"></i> stress.json – kompletní obsah</div>
                <div class="card-body"><?= renderTree($data['stress']) ?></div>
            </div>
            <?php endif; ?>
        </div>

        <!-- ========== STEPS ========== -->
        <div class="tab-pane fade" id="tab-steps">
            <?php if ($data['steps'] === null): ?>
                <div class="alert alert-warning">Soubor chybí.</div>
            <?php else: ?>
            <div class="card shadow-sm"><div class="card-header"><i class="bi bi-shoe-prints"></i> steps.json – kompletní obsah</div>
                <div class="card-body"><?= renderTree($data['steps']) ?></div>
            </div>
            <?php endif; ?>
        </div>

        <!-- ========== BODY BATTERY ========== -->
        <div class="tab-pane fade" id="tab-bb">
            <?php if ($data['bodyBattery'] === null): ?>
                <div class="alert alert-warning">Soubor chybí.</div>
            <?php else: ?>
            <div class="row g-3">
                <div class="col-lg-7">
                    <div class="card shadow-sm h-100"><div class="card-header"><i class="bi bi-battery-half"></i> Graf Body Battery</div>
                        <div class="card-body">
                            <?php if ($bbPoints): ?><div id="bbChart2" class="chart"></div><?php else: ?><div class="text-muted">Žádná data.</div><?php endif; ?>
                        </div>
                    </div>
                </div>
                <div class="col-lg-5">
                    <div class="card shadow-sm h-100"><div class="card-header"><i class="bi bi-list"></i> Hodnoty (<?= count($bbPoints) ?> bodů)</div>
                        <div class="card-body p-0" style="max-height:280px;overflow:auto;">
                            <table class="table table-sm mb-0 detail-table">
                                <thead class="table-light sticky-top"><tr><th>Čas</th><th class="text-end">BB</th><th class="text-end">Timestamp</th></tr></thead>
                                <tbody>
                                <?php foreach (($data['bodyBattery'][0]['bodyBatteryValuesArray'] ?? []) as $pt): ?>
                                    <tr>
                                        <td><?= date('H:i', (int)($pt[0] / 1000)) ?></td>
                                        <td class="text-end"><strong><?= (int)$pt[1] ?></strong></td>
                                        <td class="text-end small text-muted"><?= (int)$pt[0] ?></td>
                                    </tr>
                                <?php endforeach; ?>
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>
            <?php
            $bbRest = $data['bodyBattery'];
            if (isset($bbRest[0]['bodyBatteryValuesArray'])) unset($bbRest[0]['bodyBatteryValuesArray']);
            ?>
            <div class="card shadow-sm mt-3"><div class="card-header"><i class="bi bi-file-code"></i> Ostatní pole z body_battery.json</div>
                <div class="card-body"><?= renderTree($bbRest) ?></div>
            </div>
            <?php endif; ?>
        </div>

        <!-- ========== AKTIVITY ========== -->
        <div class="tab-pane fade" id="tab-act">
            <?php if ($data['activities'] === null): ?>
                <div class="alert alert-warning">Soubor chybí.</div>
            <?php elseif (empty($data['activities'])): ?>
                <div class="alert alert-info">Žádné aktivity.</div>
            <?php else:
                $acts = $data['activities'];
                $sumDur = 0; $sumDist = 0; $sumKcal = 0; $sumElev = 0;
                foreach ($acts as $a) {
                    $sumDur  += (float)($a['duration'] ?? 0);
                    $sumDist += (float)($a['distance'] ?? 0);
                    $sumKcal += (int)($a['calories'] ?? 0);
                    $sumElev += (float)($a['elevationGain'] ?? 0);
                }
            ?>
            <div class="card shadow-sm mb-3"><div class="card-header d-flex justify-content-between align-items-center flex-wrap gap-2">
                <span><i class="bi bi-collection-play"></i> activities.json – <?= count($acts) ?> aktivit</span>
                <span class="small text-muted">
                    <?= fmtDuration($sumDur) ?> · <?= fmtDist($sumDist) ?> · <?= num($sumKcal) ?> kcal · <?= (int)$sumElev ?> m
                </span>
            </div>
            <div class="card-body p-0">
                <table class="table table-sm table-hover mb-0 detail-table align-middle">
                    <thead class="table-light">
                        <tr>
                            <th>#</th><th>Název</th><th>Datum/čas</th><th>Typ</th>
                            <th class="text-end">Vzdál.</th><th class="text-end">Trvání</th>
                            <th class="text-end">Ø TF</th><th class="text-end">Max TF</th>
                            <th class="text-end">kcal</th><th class="text-end">Převýš.</th>
                            <th></th>
                        </tr>
                    </thead>
                    <tbody>
                    <?php foreach ($acts as $i => $a):
                        $aid = (int)($a['activityId'] ?? 0);
                    ?>
                        <tr>
                            <td><?= $i + 1 ?></td>
                            <td><?= esc($a['activityName'] ?? '—') ?></td>
                            <td class="small"><?= esc($a['startTimeLocal'] ?? '') ?></td>
                            <td><span class="badge bg-secondary"><?= esc($a['activityType']['typeKey'] ?? '?') ?></span></td>
                            <td class="text-end"><?= fmtDist($a['distance'] ?? 0) ?></td>
                            <td class="text-end"><?= fmtDuration($a['duration'] ?? 0) ?></td>
                            <td class="text-end"><?= (int)($a['averageHR'] ?? 0) ?></td>
                            <td class="text-end"><?= (int)($a['maxHR'] ?? 0) ?></td>
                            <td class="text-end"><?= num($a['calories'] ?? 0) ?></td>
                            <td class="text-end"><?= (int)($a['elevationGain'] ?? 0) ?> m</td>
                            <td><button class="btn btn-sm btn-outline-secondary py-0 px-2" data-bs-toggle="collapse" data-bs-target="#act-<?= $aid ?>"><i class="bi bi-arrows-expand"></i></button></td>
                        </tr>
                        <tr class="collapse" id="act-<?= $aid ?>">
                            <td colspan="11" class="bg-light">
                                <div class="p-2"><?= renderTree($a) ?></div>
                            </td>
                        </tr>
                    <?php endforeach; ?>
                    </tbody>
                </table>
            </div>
            </div>
            <?php endif; ?>
        </div>

        <!-- ========== VÁHA ========== -->
        <div class="tab-pane fade" id="tab-weight">
            <?php if ($data['weight'] === null): ?>
                <div class="alert alert-warning">Soubor chybí.</div>
            <?php else: ?>
            <div class="card shadow-sm"><div class="card-header"><i class="bi bi-person-standing"></i> weight.json – kompletní obsah</div>
                <div class="card-body"><?= renderTree($data['weight']) ?></div>
            </div>
            <?php endif; ?>
        </div>

        <!-- ========== UŽIVATEL ========== -->
        <div class="tab-pane fade" id="tab-user">
            <?php if ($data['user'] === null): ?>
                <div class="alert alert-warning">Soubor chybí (není vázaný na den – hledá se v <code>data/user_settings.json</code>).</div>
            <?php else: ?>
            <div class="card shadow-sm"><div class="card-header"><i class="bi bi-person-gear"></i> user_settings.json – kompletní obsah</div>
                <div class="card-body"><?= renderTree($data['user']) ?></div>
            </div>
            <?php endif; ?>
        </div>

        <!-- ========== RAW JSON ========== -->
        <div class="tab-pane fade" id="tab-raw">
            <div class="card shadow-sm"><div class="card-header"><i class="bi bi-file-code"></i> RAW JSON – všechny soubory</div>
                <div class="card-body">
                    <div class="accordion" id="rawAcc">
                    <?php
                    $rawFiles = $files;
                    $rawFiles['user'] = '../user_settings.json';
                    foreach ($rawFiles as $key => $fname):
                        $path = ($key === 'user') ? "$dataRoot/user_settings.json" : "$dataDir/$fname";
                        $exists = is_file($path);
                        $content = $exists ? file_get_contents($path) : null;
                        $pretty = null;
                        if ($content !== null) {
                            $parsed = json_decode($content, true);
                            if ($parsed !== null) $pretty = json_encode($parsed, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
                            else $pretty = $content;
                        }
                    ?>
                        <div class="accordion-item">
                            <h2 class="accordion-header">
                                <button class="accordion-button collapsed" data-bs-toggle="collapse" data-bs-target="#raw-<?= $key ?>">
                                    <code><?= esc($key === 'user' ? 'user_settings.json' : $fname) ?></code>
                                    <span class="ms-2 small text-muted">
                                        <?= $exists ? number_format(strlen($content)) . ' B' : '— chybí' ?>
                                    </span>
                                </button>
                            </h2>
                            <div id="raw-<?= $key ?>" class="accordion-collapse collapse">
                                <div class="accordion-body p-0">
                                    <?php if ($exists): ?>
                                        <pre class="raw mb-0"><?= esc($pretty) ?></pre>
                                    <?php else: ?>
                                        <div class="p-3 text-muted">Soubor neexistuje.</div>
                                    <?php endif; ?>
                                </div>
                            </div>
                        </div>
                    <?php endforeach; ?>
                    </div>
                </div>
            </div>
        </div>

    </div><!-- /tab-content -->
    <?php endif; ?>
</div>

<script>
Highcharts.setOptions({
    chart: { backgroundColor: 'transparent', style: { fontFamily: 'system-ui, -apple-system, sans-serif' } },
    credits: { enabled: false },
    title: { text: null },
    legend: { itemStyle: { fontWeight: 'normal', fontSize: '12px' } }
});

// Taby – zachovat přes reload
document.addEventListener('DOMContentLoaded', function() {
    var saved = sessionStorage.getItem('garminActiveTab');
    if (saved) {
        var t = document.querySelector('.nav-tabs a[href="#' + saved + '"]');
        if (t) new bootstrap.Tab(t).show();
    }
    document.querySelectorAll('.nav-tabs a').forEach(function(el) {
        el.addEventListener('shown.bs.tab', function(e) {
            sessionStorage.setItem('garminActiveTab', e.target.hash.substring(1));
        });
    });
    // Po přepnutí tabu překreslit grafy (Highcharts občas blbne se skrytými kontejnery)
    document.querySelectorAll('.nav-tabs a').forEach(function(el) {
        el.addEventListener('shown.bs.tab', function(e) {
            document.querySelectorAll(e.target.hash + ' .chart').forEach(function(c) {
                if (window.Highcharts && Highcharts.charts) {
                    Highcharts.charts.forEach(function(ch) {
                        if (ch && ch.renderTo === c) ch.reflow();
                    });
                }
            });
        });
    });
});

// Graf Body Battery (na dvou místech – Overview + BB tab)
function buildBBChart(containerId) {
    if (!document.getElementById(containerId)) return;
    Highcharts.chart(containerId, {
        chart: { type: 'area', height: 240 },
        xAxis: { categories: <?= json_encode(array_column($bbPoints, 0), $jsonFlags) ?>, tickmarkPlacement: 'on' },
        yAxis: { min: 0, max: 100, title: { text: null } },
        tooltip: { valueSuffix: ' BB' },
        legend: { enabled: false },
        plotOptions: { area: { marker: { enabled: true, radius: 3 }, lineWidth: 2, color: '#22c55e',
            fillColor: { linearGradient: {x1:0,y1:0,x2:0,y2:1}, stops: [[0,'rgba(34,197,94,0.4)'],[1,'rgba(34,197,94,0.05)']] } } },
        series: [{ name: 'Body Battery', data: <?= json_encode(array_map('intval', array_column($bbPoints, 1)), $jsonFlags) ?> }]
    });
}
function buildHrvChart(containerId) {
    if (!document.getElementById(containerId)) return;
    Highcharts.chart(containerId, {
        chart: { type: 'line', height: 240 },
        xAxis: { categories: <?= json_encode(array_column($hrvPoints, 0), $jsonFlags) ?>, labels: { step: Math.ceil(max(1, count($hrvPoints)) / 12) } },
        yAxis: { title: { text: null } },
        tooltip: { valueSuffix: ' ms' },
        legend: { enabled: false },
        plotOptions: { line: { marker: { enabled: false }, color: '#6366f1', lineWidth: 1.5 } },
        series: [{ name: 'HRV', data: <?= json_encode(array_map('intval', array_column($hrvPoints, 1)), $jsonFlags) ?> }]
    });
}
buildBBChart('bbChart');
buildBBChart('bbChart2');
buildHrvChart('hrvChart');
buildHrvChart('hrvChart2');
</script>
</body>
</html>