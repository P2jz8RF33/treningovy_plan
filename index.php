<?php
/**  
 * SPA entry – HTML shell.
 * Views (kalendář / knihovna / statistiky) si renderuje JS, tady je jen kostra.
 */

declare(strict_types=1);

require_once __DIR__ . '/config/config.php';
require_once __DIR__ . '/lib/app.php';
// Meze HR zón pro popisky ve formuláři – stejný zdroj jako parser (config.php)
require_once __DIR__ . '/lib/ActivityParser.php';

// Ochrana SPA: bez přihlášení nemá smysl posílat HTML aplikace (a hash routy
// jako #/kalendar by jinak byly dostupné komukoli z přímého odkazu).
app_session_start();

if (empty($_SESSION['user_id'])) {
    header('Location: login.php', true, 302);
    exit;
}

$base = rtrim(BASE_URL, '/'); // '' = relativní cesty

// HTML shell se nesmí cachovat – jinak prohlížeč po nahrání na server použije
// staré odkazy na JS/CSS (a starý frontend hlásí neplatný CSRF token).
header('Cache-Control: no-cache, must-revalidate');

// Cesta k assetu s cache-bustingem (?v=<čas změny souboru>) – stejná funkce
// jako v login.php, aby se obě stránky chovaly jednotně.
$asset = 'asset_url';

// Jméno přihlášeného uživatele do navbaru (dropdown uživatele). Session běží
// (app_session_start výše), takže ho máme bez dalšího dotazu do DB.
$userName = trim((string) ($_SESSION['username'] ?? ''));

if ($userName === '') {
    $userName = 'Uživatel';
}

// HR zóny do formuláře „Nová aktivita“: meze i názvy jsou v config.php
// (HR_ZONES), takže popisek políček ukazuje přesně pásma, se kterými počítá
// parser. `to` je mez mimo (do 101 bpm = Z1), proto se v popisku odečítá 1.
$hrBands = ActivityParser::hr_zone_bands();

$hrZoneLabel = static function (array $band, int $index): string {
    $label = 'Z' . ($index + 1);

    if ($band['name'] !== '') {
        $label .= ' – ' . $band['name'];
    }

    if ($band['from'] === null && $band['to'] !== null) {
        return $label . ' (do ' . ($band['to'] - 1) . ' bpm)';
    }

    if ($band['from'] !== null && $band['to'] === null) {
        return $label . ' (' . $band['from'] . ' bpm a výš)';
    }

    if ($band['from'] === null || $band['to'] === null) {
        return $label;
    }

    return $label . ' (' . $band['from'] . '–' . ($band['to'] - 1) . ' bpm)';
};
?>
<!DOCTYPE html>
<html lang="cs">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Tréninkové plány</title>

    <link rel="stylesheet" href="<?= $asset('/vendor/bootstrap/css/bootstrap.min.css') ?>">
    <link rel="stylesheet" href="<?= $asset('/vendor/bootstrap-icons/bootstrap-icons.css') ?>">
    <link rel="stylesheet" href="<?= $asset('/vendor/dropzone/dropzone.min.css') ?>">
    <!-- Leaflet 1.9.4 (fáze 23) – mapy tras z GPX bodů; knihovna je lokálně -->
    <link rel="stylesheet" href="<?= $asset('/vendor/leaflet/leaflet.css') ?>">
    <link rel="stylesheet" href="<?= $asset('/assets/css/app.css') ?>">
    <!-- vzhled dashboardu (výchozí routa #/dashboard, prefix dash-) -->
    <link rel="stylesheet" href="<?= $asset('/assets/css/dashboard.css') ?>">
    <!-- dieta (routa #/dieta + dietní sekce dashboardu) -->
    <link rel="stylesheet" href="<?= $asset('/assets/css/diet.css') ?>">
	<link rel="icon" href="/favicons/favicon.ico" sizes="any">
	<link rel="apple-touch-icon" sizes="180x180" href="/favicons/apple-touch-icon.png">
	<link rel="icon" type="image/png" sizes="32x32" href="/favicons/favicon-32x32.png">
	<link rel="icon" type="image/png" sizes="16x16" href="/favicons/favicon-16x16.png">
	<link rel="manifest" href="/favicons/site.webmanifest">
	<link rel="stylesheet" href="/css/custom.css?ver=<?php echo rand(10,100);?> ">
</head>
<body>

<!--
    Hlavní navbar (přepracování UI):
      vlevo     značka (logo + název „Tréninkové plány“) – klik = dashboard
      za ní     odkaz „Dashboard“ (výchozí pohled #/dashboard), „Příjem/výdej“
                (#/dieta, jídelníček) a dva dropdowny –
                „Tréninkové plány | Knihovna | Statistiky“ a
                „GPX data | Statistiky GPX“ (dřív jeden dropdown Zobrazení)
      vpravo    „Přidat GPX“ (nová aktivita), „Přidat příjem/výdej“ (dieta)
                a úplně vpravo menu uživatele

    Výběr aktuálního plánu ani Akce plánu v navbaru nejsou – týkají se jen
    plánování, takže mají vlastní lištu v kalendáři (#calendarToolbar níže)
    a vlastní lištu v dashboardu (#dashToolbar). ID prvků zůstala stejná,
    takže handlery v assets/js/app.js (initNavbar) fungují beze změny logiky.
-->
<nav id="mainNavbar" class="navbar navbar-expand-lg navbar-light bg-white border-bottom fixed-top py-2">
    <div class="container-fluid d-flex align-items-center gap-2">

        <!-- vlevo: značka (vzhled = text, klik = dashboard) -->
        <a class="navbar-brand d-flex align-items-center gap-2 mb-0" href="#/dashboard">
            <span aria-hidden="true"><img src="/favicons/favicon-32x32.png" /></span>
            <span class="d-none d-md-inline">Tréninkové plány</span>
        </a>

        <!-- hamburger: jen na < lg, otevírá menu i akce vpravo -->
        <button class="navbar-toggler" type="button"
                data-bs-toggle="collapse" data-bs-target="#mainNavbarContent"
                aria-controls="mainNavbarContent" aria-expanded="false" aria-label="Menu">
            <span class="navbar-toggler-icon"></span>
        </button>

        <div class="collapse navbar-collapse" id="mainNavbarContent">

            <ul class="navbar-nav flex-row flex-wrap align-items-center gap-1 me-auto" id="mainMenu">

                <!-- a) dashboard – výchozí pohled (plán + GPX) -->
                <li class="nav-item">
                    <a class="btn btn-sm btn-light nav-icon-btn" id="navDashboardLink"
                       href="#/dashboard" data-route="#/dashboard" title="Dashboard (plán + GPX)">
                        <i class="bi bi-speedometer2" aria-hidden="true"></i>
                        <span class="d-none d-lg-inline ms-1">Dashboard</span>
                    </a>
                </li>

                <!-- b) dieta – jídelníček (příjem / výdej / váha) -->
                <li class="nav-item">
                    <a class="btn btn-sm btn-light nav-icon-btn" id="navDietLink"
                       href="#/dieta" data-route="#/dieta" title="Příjem/výdej (jídelníček, váha)">
                        <i class="bi bi-egg-fried" aria-hidden="true"></i>
                        <span class="d-none d-lg-inline ms-1">Příjem/výdej</span>
                    </a>
                </li>

                <!-- c) plánování: kalendář / knihovna / statistiky -->
                <li class="nav-item dropdown">
                    <button type="button" id="viewDropdownBtn"
                            class="btn btn-sm btn-light nav-icon-btn dropdown-toggle"
                            data-bs-toggle="dropdown" aria-expanded="false" title="Tréninkové plány">
                        <i class="bi bi-calendar3" id="viewDropdownIcon"></i>
                        <span class="d-none d-lg-inline ms-1" id="viewDropdownLabel">Tréninkové plány</span>
                    </button>
                    <ul class="dropdown-menu" id="viewDropdownMenu"
                        aria-labelledby="viewDropdownBtn">
                        <li>
                            <a class="dropdown-item" href="#/kalendar" data-route="#/kalendar">
                                <i class="bi bi-calendar3"></i>Tréninkové plány
                            </a>
                        </li>
                        <li>
                            <a class="dropdown-item" href="#/treninky" data-route="#/treninky">
                                <i class="bi bi-collection"></i>Knihovna
                            </a>
                        </li>
                        <li>
                            <a class="dropdown-item" href="#/stats" data-route="#/stats">
                                <i class="bi bi-bar-chart-line"></i>Statistiky
                            </a>
                        </li>
                    </ul>
                </li>

                <!-- d) GPX: data / statistiky -->
                <li class="nav-item dropdown">
                    <button type="button" id="gpxViewDropdownBtn"
                            class="btn btn-sm btn-light nav-icon-btn dropdown-toggle"
                            data-bs-toggle="dropdown" aria-expanded="false" title="GPX">
                        <i class="bi bi-activity" id="gpxViewDropdownIcon"></i>
                        <span class="d-none d-lg-inline ms-1" id="gpxViewDropdownLabel">GPX</span>
                    </button>
                    <ul class="dropdown-menu" id="gpxViewDropdownMenu"
                        aria-labelledby="gpxViewDropdownBtn">
                        <li>
                            <a class="dropdown-item" href="#/gpx_data" data-route="#/gpx_data">
                                <i class="bi bi-activity"></i>GPX data
                            </a>
                        </li>
                        <li>
                            <a class="dropdown-item" href="#/gpx_stats" data-route="#/gpx_stats">
                                <i class="bi bi-graph-up"></i>Statistiky GPX
                            </a>
                        </li>
                    </ul>
                </li>
            </ul>

            <!-- vpravo: „Přidat GPX“ a úplně vpravo menu uživatele -->
            <div class="d-flex align-items-center gap-1 ms-auto">

                <!-- nová aktivita (fáze 2/4) – otevírá modal #addActivityModal;
                     „+“ bylo zrušeno, tlačítko má plný popisek -->
                <button type="button" id="btnAddActivity"
                        class="btn btn-sm btn-primary px-2" title="Přidat GPX">
                    <span>Přidat GPX</span>
                </button>

                <!-- dieta: příjem / výdej / váha – otevírá modal #dietEntryModal -->
                <button type="button" id="btnAddDietEntry"
                        class="btn btn-sm btn-success px-2" title="Přidat příjem/výdej">
                    <span>Přidat příjem/výdej</span>
                </button>

                <!-- uživatel + odhlášení (úplně vpravo) -->
                <div class="dropdown">
                    <button type="button" id="userDropdownBtn"
                            class="btn btn-sm btn-light nav-icon-btn dropdown-toggle"
                            data-bs-toggle="dropdown" aria-expanded="false"
                            title="Přihlášen jako <?= htmlspecialchars($userName, ENT_QUOTES, 'UTF-8') ?>">
                        <i class="bi bi-person-circle"></i>
                        <span class="d-none d-lg-inline"><?= htmlspecialchars($userName, ENT_QUOTES, 'UTF-8') ?></span>
                    </button>
                    <ul class="dropdown-menu dropdown-menu-end" aria-labelledby="userDropdownBtn">
                        <li>
                            <span class="dropdown-item-text small text-muted">Přihlášen jako</span>
                        </li>
                        <li>
                            <span class="dropdown-item-text fw-semibold py-0"><?= htmlspecialchars($userName, ENT_QUOTES, 'UTF-8') ?></span>
                        </li>
                        <li><hr class="dropdown-divider"></li>
                        <li>
                            <button type="button" class="dropdown-item" id="btnLogout">
                                <i class="bi bi-box-arrow-right"></i>Odhlásit se
                            </button>
                        </li>
                    </ul>
                </div>
            </div>
        </div>
    </div>
</nav>

<main id="app" class="container-fluid pt-5 mt-4">
    <!--
        Dashboard / Přehled (Plán + GPX) – routa #/dashboard, výchozí pohled SPA.
        Markup drží index.php, plní ho assets/js/dashboard.js:
          - lišta: výběr aktuálního plánu a souhrny měsíce (GPX + plán),
          - inspektor dne: tréninky plánu (s vlastním „Splněno“) a GPX aktivity,
            vpravo mapa všech tras dne (den bez GPX mapu vůbec nezobrazí),
          - měsíční mřížka se dvojími daty (plán + GPX) a navigací měsíců,
          - statistiky „Plán vs. GPX“ (#dashStats) POD kalendářem – vlastní
            modul DashStats a endpoint GET /api/dashboard_stats.php.
    -->
    <div id="view-dashboard" class="dash">

        <!-- lišta: aktuální plán + souhrny měsíce -->
        <section class="dash-toolbar" id="dashToolbar">
            <div class="dash-toolbar-main">
                <div class="dash-field">
                    <span class="dash-field-label">Aktuální plán:</span>
                    <div class="dropdown" id="dashPlanDropdown">
                        <button type="button" id="dashPlanBtn"
                                class="dash-btn dropdown-toggle" data-bs-toggle="dropdown"
                                aria-expanded="false" title="Vybrat plán">
                            <span id="dashPlanLabel">žádný</span>
                        </button>
                        <ul class="dropdown-menu" id="dashPlanMenu" aria-labelledby="dashPlanBtn">
                            <li><span class="dropdown-item-text small text-muted">Zatím žádné plány</span></li>
                        </ul>
                    </div>
                </div>

                <span class="dash-sep d-none d-sm-block" aria-hidden="true"></span>

                <div class="dash-chips">
                    <span class="dash-chip dash-chip-gpx" id="dashGpxChip"
                          title="GPX aktivity za zobrazený měsíc">
                        <i class="bi bi-signpost-split" aria-hidden="true"></i>
                        <span id="dashGpxChipText">GPX: 0 aktivit</span>
                    </span>
                    <span class="dash-chip dash-chip-plan" id="dashPlanChip"
                          title="Splněné dny plánu v zobrazeném měsíci">
                        <i class="bi bi-check-circle" aria-hidden="true"></i>
                        <span id="dashPlanChipText">Plán splněn: – / – dnů</span>
                    </span>
                </div>
            </div>
        </section>

        <!-- inspektor vybraného dne: vlevo plán + GPX, vpravo mapa všech tras dne -->
        <section class="dash-inspector" id="dashInspector" aria-live="polite">
            <div class="dash-inspector-left">
                <div class="dash-inspector-head">
                    <div class="dash-inspector-title">
                        <h2 id="dashDayTitle">–</h2>
                        <span class="dash-badge dash-badge-neutral" id="dashDayBadge"></span>
                    </div>
                </div>

                <div class="dash-section">
                    <div class="dash-section-head">
                        <span class="dash-section-title" id="dashPlanHeading">Tréninkový plán</span>
                        <button type="button" class="dash-link-btn" id="dashEditDayBtn" disabled
                                title="Upravit tréninky dne (přidat, upravit, smazat)">
                            <i class="bi bi-pencil-square" aria-hidden="true"></i> Upravit den
                        </button>
                    </div>
                    <div id="dashPlanList" class="dash-plan-list"></div>
                    <p class="dash-empty d-none" id="dashPlanEmpty">Žádný trénink v tento den.</p>
                    <p class="dash-note d-none" id="dashPlanNote"></p>
                </div>

                <div class="dash-section">
                    <div class="dash-section-head">
                        <span class="dash-section-title" id="dashGpxCount">0 aktivit</span>
                    </div>
                    <div id="dashGpxList" class="dash-gpx-list"></div>
                </div>
            </div>

            <!-- mapa dne: bez GPX (bez tras) se celý panel schová – prázdný stav se neukazuje -->
            <div class="dash-inspector-right" id="dashMapPanel">
                <div class="dash-map-head">
                    <span class="dash-section-title" id="dashMapHeading">Mapa dne</span>
                    <span class="dash-total" id="dashMapMeta"></span>
                </div>
                <div class="dash-map-box">
                    <div id="dashDayMap" class="gpx-map dash-map" data-role="dash-day-map"></div>
                </div>
            </div>
        </section>

        <!-- měsíční mřížka se dvojími daty (plán + GPX) -->
        <section class="dash-calendar" id="dashCalendar">
            <div class="dash-cal-head">
                <div class="dash-cal-title-wrap">
                    <h1 id="dashMonthTitle">–</h1>
                </div>
                <div class="dash-cal-nav">
                    <button type="button" id="dashPrevMonth" class="dash-icon-btn"
                            title="Předchozí měsíc" aria-label="Předchozí měsíc">
                        <i class="bi bi-chevron-left" aria-hidden="true"></i>
                    </button>
                    <button type="button" id="dashToday" class="dash-btn"
                            title="Přejít na dnešní den">Dnes</button>
                    <button type="button" id="dashNextMonth" class="dash-icon-btn"
                            title="Další měsíc" aria-label="Další měsíc">
                        <i class="bi bi-chevron-right" aria-hidden="true"></i>
                    </button>
                </div>
            </div>

            <div class="dash-weekdays" aria-hidden="true">
                <span>PO</span><span>ÚT</span><span>ST</span><span>ČT</span>
                <span>PÁ</span><span>SO</span><span>NE</span>
            </div>

            <!-- buňky měsíce kreslí Dashboard.renderGrid() v dashboard.js -->
            <div id="dashGrid" class="dash-grid"></div>
        </section>

        <!--
            Statistiky pod kalendářem – plní DashStats
            v assets/js/dashboard.js, data počítá GET /api/dashboard_stats.php:
              - nadpis = jeden řádek „Prosinec: 1. 12. – 31. 12. (k 27. 12. · 34
                aktivit · 15 aktivních dnů)“, filtry plánu a sportu,
              - 4 KPI karty (vzdálenost GPX vs. plán, úspěšnost plánu, čas a
                aktivity GPX, tepy/stoupání/energie),
              - progres (Vzdálenost / Čas / Tréninky) + podíl sportů (donut)
                a HR zóny,
              - porovnání sportů (plán vs. GPX) a plnění plánů,
              - mapa všech tras (GPX) s filtrem podle sportu.
        -->
        <section class="dash-stats" id="dashStats" aria-labelledby="dashStatsTitle">
            <div class="dash-stats-head">
                <div class="dash-stats-title-wrap">
                    <h2 id="dashStatsTitle">–</h2>
                </div>
                <div class="dash-stats-filters">
                    <label class="dash-stats-filter" for="dashStatsPlan">
                        <i class="bi bi-calendar3" aria-hidden="true"></i>
                        <select id="dashStatsPlan" class="form-select form-select-sm"
                                aria-label="Filtr plánu"></select>
                    </label>
                    <label class="dash-stats-filter" for="dashStatsSport">
                        <i class="bi bi-person-walking" aria-hidden="true"></i>
                        <select id="dashStatsSport" class="form-select form-select-sm"
                                aria-label="Filtr sportu"></select>
                    </label>
                </div>
            </div>

            <!-- 4 KPI karty -->
            <div class="dash-stats-kpi" id="dashStatsKpi"></div>

            <!-- kumulativní progres + podíl sportů / HR zóny -->
            <div class="dash-stats-row">
                <article class="dash-stats-card dash-stats-progress-card">
                    <div class="dash-stats-card-head">
                        <h3>Naplánováno vs. odtrénováno v plánu vs. reálná GPX data</h3>
                        <div class="dash-stats-tabs" role="tablist" id="dashStatsMetricTabs" aria-label="Metrika grafu">
                            <button type="button" data-metric="distance" class="is-active" role="tab"
                                    aria-selected="true">Vzdálenost</button>
                            <button type="button" data-metric="time" role="tab" aria-selected="false">Čas</button>
                            <button type="button" data-metric="workouts" role="tab" aria-selected="false">Tréninky</button>
                        </div>
                    </div>
                    <div class="dash-stats-legend" id="dashStatsProgressLegend"></div>
                    <div id="dashStatsProgressChart" class="dash-stats-chart"></div>
                    <p class="dash-stats-placeholder d-none" id="dashStatsProgressEmpty">
                        Pro kumulativní progres chybí období plánu.
                    </p>
                </article>

                <article class="dash-stats-card dash-stats-share-card">
                    <div class="dash-stats-card-head">
                        <h3>Podíl sportů (GPX)</h3>
                        <span class="dash-stats-mono" id="dashStatsSportTotal"></span>
                    </div>
                    <div class="dash-stats-donut-wrap">
                        <div id="dashStatsSportChart" class="dash-stats-donut"></div>
                        <ul class="dash-stats-sport-legend" id="dashStatsSportLegend"></ul>
                    </div>
                    <p class="dash-stats-placeholder d-none" id="dashStatsSportEmpty">
                        Zatím žádné GPX aktivity v období.
                    </p>

                    <div class="dash-stats-hr">
                        <div class="dash-stats-card-head">
                            <h3 id="dashStatsHrTitle">HR zóny</h3>
                        </div>
                        <div id="dashStatsHr"></div>
                        <p class="dash-stats-placeholder d-none" id="dashStatsHrEmpty">
                            Aktivity v období nemají HR zóny.
                        </p>
                    </div>
                </article>
            </div>

            <!-- rozpad podle sportu + rozpad podle plánu -->
            <div class="dash-stats-row">
                <article class="dash-stats-card">
                    <div class="dash-stats-card-head">
                        <h3>Porovnání naplánovaných tréninků a reálných GPX dat</h3>
                    </div>
                    <div class="dash-stats-table-wrap" id="dashStatsSportTable"></div>
                </article>

                <article class="dash-stats-card">
                    <div class="dash-stats-card-head">
                        <h3>Plnění jednotlivých tréninkových plánů v období</h3>
                        <span class="dash-stats-pill" id="dashStatsPlanCount"></span>
                    </div>
                    <div class="dash-stats-plan-bars" id="dashStatsPlanBars"></div>
                    <div class="dash-stats-table-wrap" id="dashStatsPlanTable"></div>
                </article>
            </div>

            <!-- celková mapa všech tras (GPX) -->
            <article class="dash-stats-card dash-stats-map-card">
                <div class="dash-stats-card-head">
                    <h3 id="dashStatsMapSub"></h3>
                    <div class="dash-stats-map-chips" id="dashStatsMapChips"
                         role="group" aria-label="Filtr tras na mapě"></div>
                </div>
                <div class="dash-stats-map-box" id="dashStatsMapBox">
                    <div id="dashStatsMap" class="gpx-map dash-stats-map" data-role="dash-stats-map"></div>
                </div>
                <p class="dash-stats-placeholder d-none" id="dashStatsMapEmpty">
                    Žádné GPX trasy k vykreslení v tomto výběru.
                </p>
            </article>
        </section>

        <!--
            Dieta (úplně dole, pod mapou): nadpis „Dieta“ s barevnými štítky
            (příjem / výdej / poměr / váha) a čtyři grafy z #/dieta – Příjem
            a výdej po dnech, Příjem a výdej poměr, Příjem podle složení
            a Váha. Všechny grafy mají rozsah podle aktuálního tréninkového
            plánu (od–do). Plní Dashboard.renderDiet() z
            GET /api/diet.php?action=dashboard&month=&from=&to=; grafy kreslí
            sdílené metody z views/diet.js (Diet.renderBalanceChart, …).
        -->
        <section class="dash-stats dash-diet" id="dashDiet" aria-labelledby="dashDietTitle">
            <div class="dash-diet-head">
                <h2 id="dashDietTitle">Dieta</h2>
                <div class="dash-diet-chips">
                    <span class="badge text-bg-primary" title="Příjem v období plánu">
                        <i class="bi bi-arrow-down-circle"></i> Příjem <span id="dashDietChipIncome">0</span> kcal
                    </span>
                    <span class="badge text-bg-success" title="Výdej v období plánu">
                        <i class="bi bi-arrow-up-circle"></i> Výdej <span id="dashDietChipExpense">0</span> kcal
                    </span>
                    <span class="badge text-bg-warning" title="Poměr příjmu a výdeje v období plánu">
                        <i class="bi bi-pie-chart"></i> Poměr <span id="dashDietChipRatio">–</span>
                    </span>
                    <span class="badge text-bg-info" title="Poslední vážení v období plánu">
                        <i class="bi bi-speedometer2"></i> Váha <span id="dashDietChipWeight">–</span>
                    </span>
                </div>
                <span class="dash-stats-mono ms-auto" id="dashDietRange"></span>
            </div>

            <p class="dash-stats-placeholder d-none" id="dashDietEmpty">
                V tomto období nejsou žádné dietní zápisy.
            </p>

            <div class="dash-stats-row" id="dashDietCharts">
                <article class="dash-stats-card dash-stats-progress-card">
                    <div class="dash-stats-card-head">
                        <h3>Příjem a výdej <span class="dash-diet-sub">po dnech</span></h3>
                    </div>
                    <div id="dashDietBalanceChart" class="dash-stats-chart" style="height:280px"></div>
                </article>
                <article class="dash-stats-card dash-stats-share-card">
                    <div class="dash-stats-card-head">
                        <h3>Příjem a výdej <span class="dash-diet-sub">poměr</span></h3>
                    </div>
                    <div id="dashDietRatioChart" class="dash-stats-chart" style="height:280px"></div>
                </article>
                <article class="dash-stats-card dash-stats-progress-card">
                    <div class="dash-stats-card-head">
                        <h3>Příjem <span class="dash-diet-sub">podle složení (g)</span></h3>
                    </div>
                    <div id="dashDietMacrosChart" class="dash-stats-chart" style="height:280px"></div>
                </article>
                <article class="dash-stats-card dash-stats-share-card">
                    <div class="dash-stats-card-head">
                        <h3>Váha <span class="dash-diet-sub">kg</span></h3>
                    </div>
                    <div id="dashDietWeightChart" class="dash-stats-chart" style="height:280px"></div>
                </article>
            </div>
        </section>

    </div>

    <!--
        Dieta (routa #/dieta) – modul jídelníčku (původní aplikace „Hubnu!“
        z _DIETA). Markup drží index.php, plní ho assets/js/views/diet.js;
        data jsou z /api/diet.php (diet_foods, diet_activities, diet_entries,
        diet_weights). Zadávání (příjem / výdej / váha) je v modalu
        #dietEntryModal – otevírá ho tlačítko „Přidat příjem/výdej“ v hlavním
        navbaru; číselníky potravin a aktivit jsou v modalech z dropdownu
        „Nastavení“ v liště stránky.
    -->
    <div id="view-diet" style="display:none">

        <div class="card calendar-toolbar mb-3" id="dietToolbar">
            <div class="card-body py-2 d-flex flex-wrap align-items-center justify-content-between gap-2">
                <div class="d-flex align-items-center gap-2">
                    <span class="h5 mb-0" id="dietToolbarTitle">Dieta</span>
                </div>
                <div class="d-flex align-items-center gap-2">
                    <div class="dropdown">
                        <button type="button" id="dietSettingsBtn"
                                class="btn btn-sm btn-light nav-icon-btn dropdown-toggle"
                                data-bs-toggle="dropdown" aria-expanded="false" title="Nastavení">
                            <i class="bi bi-gear"></i>
                            <span class="ms-1">Nastavení</span>
                        </button>
                        <ul class="dropdown-menu dropdown-menu-end" id="dietSettingsMenu"
                            aria-labelledby="dietSettingsBtn">
                            <li>
                                <button type="button" class="dropdown-item" id="btnDietFoods">
                                    <i class="bi bi-egg-fried"></i>Jídlo
                                </button>
                            </li>
                            <li>
                                <button type="button" class="dropdown-item" id="btnDietActivities">
                                    <i class="bi bi-person-walking"></i>Výdej
                                </button>
                            </li>
                        </ul>
                    </div>
                </div>
            </div>
        </div>

        <!-- dnešní souhrn (plní Diet.renderStats) -->
        <div class="d-flex flex-wrap align-items-center gap-2 mb-3" id="dietTodayBar">
            <span class="badge text-bg-primary" title="Příjem dnes">
                <i class="bi bi-arrow-down-circle"></i> <span id="dietTodayIncome">0</span> kcal
            </span>
            <span class="badge text-bg-success" title="Výdej dnes">
                <i class="bi bi-arrow-up-circle"></i> <span id="dietTodayExpense">0</span> kcal
            </span>
            <span class="badge text-bg-warning" title="Bilance dnes">
                <i class="bi bi-plus-slash-minus"></i> <span id="dietTodayBalance">0</span> kcal
            </span>
            <span class="text-body-secondary small ms-1" id="dietLastWeight">–</span>
        </div>

        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 my-3">
            <h2 class="h5 mb-0">Přehled</h2>
            <div class="btn-group" role="group" id="dietIntervalGroup">
                <button type="button" class="btn btn-outline-secondary" data-interval="week">Týden</button>
                <button type="button" class="btn btn-outline-secondary active" data-interval="month">Měsíc</button>
                <button type="button" class="btn btn-outline-secondary" data-interval="year">Rok</button>
                <button type="button" class="btn btn-outline-secondary" data-interval="all">Celkově</button>
            </div>
        </div>

        <div class="row g-3">
            <div class="col-12 col-xl-8">
                <div class="card h-100">
                    <div class="card-header">
                        <i class="bi bi-graph-up"></i> Příjem a výdej
                        <span class="small text-body-secondary">po dnech</span>
                    </div>
                    <div class="card-body">
                        <div id="dietChartBalance" style="height:340px"></div>
                    </div>
                </div>
            </div>

            <div class="col-12 col-xl-4">
                <div class="card h-100">
                    <div class="card-header">
                        <i class="bi bi-pie-chart"></i> Příjem a výdej
                        <span class="small text-body-secondary">poměr</span>
                    </div>
                    <div class="card-body">
                        <div id="dietChartRatio" style="height:300px"></div>
                        <div class="small text-body-secondary text-center" id="dietRatioText">–</div>
                    </div>
                </div>
            </div>

            <div class="col-12 col-xl-8">
                <div class="card h-100">
                    <div class="card-header">
                        <i class="bi bi-bar-chart-steps"></i> Příjem
                        <span class="small text-body-secondary">podle složení (g)</span>
                    </div>
                    <div class="card-body">
                        <div id="dietChartMacros" style="height:320px"></div>
                    </div>
                </div>
            </div>

            <div class="col-12 col-xl-4">
                <div class="card h-100">
                    <div class="card-header d-flex justify-content-between align-items-center gap-2">
                        <span><i class="bi bi-calendar3"></i> Detail dne</span>
                        <input type="date" class="form-control form-control-sm w-auto" id="dietDayDate">
                    </div>
                    <div class="card-body">
                        <div id="dietChartDay" style="height:200px"></div>
                        <div class="small text-body-secondary text-center mb-2" id="dietDayTotal">–</div>
                        <ul class="list-group list-group-flush small" id="dietDayItems"
                            style="max-height:170px;overflow:auto"></ul>
                    </div>
                </div>
            </div>

            <div class="col-12">
                <div class="card">
                    <div class="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
                        <span>
                            <i class="bi bi-clock-history"></i> Zápisy
                            <span class="small text-body-secondary ms-1" id="dietTimelineInfo"></span>
                        </span>
                        <div class="btn-group btn-group-sm" role="group" id="dietTimelineGroup" aria-label="Období zápisů">
                            <button type="button" class="btn btn-outline-secondary" data-tinterval="day">Den</button>
                            <button type="button" class="btn btn-outline-secondary active" data-tinterval="week">Týden</button>
                            <button type="button" class="btn btn-outline-secondary" data-tinterval="month">Měsíc</button>
                        </div>
                    </div>
                    <div class="card-body">
                        <div class="d-flex gap-2 overflow-auto pb-1" id="dietTimeline"></div>
                    </div>
                </div>
            </div>

            <div class="col-12">
                <div class="card">
                    <div class="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
                        <span>
                            <i class="bi bi-speedometer2"></i> Vývoj váhy
                            <span class="small text-body-secondary ms-1">kg</span>
                        </span>
                        <div class="btn-group btn-group-sm" role="group" id="dietWeightGroup" aria-label="Období vývoje váhy">
                            <button type="button" class="btn btn-outline-secondary" data-winterval="week">Týden</button>
                            <button type="button" class="btn btn-outline-secondary active" data-winterval="month">Měsíc</button>
                            <button type="button" class="btn btn-outline-secondary" data-winterval="year">Rok</button>
                            <button type="button" class="btn btn-outline-secondary" data-winterval="all">Celkově</button>
                        </div>
                    </div>
                    <div class="card-body">
                        <div id="dietChartWeight" style="height:260px"></div>
                    </div>
                </div>
            </div>
        </div>
    </div>

    <!--
        Kalendář (routa #/kalendar) – vlastní lišta na šířku kalendáře:
          vlevo  výběr aktuálního plánu (přesunutý z hlavního navbaru)
          vpravo Akce plánu (nový / default / kopie / smazání / sporty)
        Týká se to jen plánování tréninků, proto to není v hlavním navbaru.
        Markup drží index.php, obsah lišty plní App.initNavbar()/renderPlans(),
        mřížku měsíců pak Calendar.render() do #calendarLayout.
    -->
    <div id="view-calendar" style="display:none">
        <div class="card calendar-toolbar mb-3" id="calendarToolbar">
            <div class="card-body py-2 d-flex flex-wrap align-items-center justify-content-between gap-2">
                <div id="planBar" class="d-flex align-items-center gap-2">
                    <span class="text-muted small d-none d-sm-inline">Aktuální plán:</span>
                    <div class="dropdown" id="planDropdown">
                        <button type="button" id="planDropdownBtn"
                                class="btn btn-sm btn-light border dropdown-toggle text-truncate"
                                data-bs-toggle="dropdown" aria-expanded="false">
                            <span id="planDropdownLabel">žádný</span>
                        </button>
                        <ul class="dropdown-menu" id="plansDropdownMenu">
                            <li><span class="dropdown-item-text small text-muted">Zatím žádné plány</span></li>
                        </ul>
                    </div>
                </div>

                <div class="dropdown">
                    <button type="button" id="planActionsBtn"
                            class="btn btn-sm btn-light nav-icon-btn dropdown-toggle"
                            data-bs-toggle="dropdown" aria-expanded="false" title="Akce plánu">
                        <i class="bi bi-gear"></i>
                        <span class="ms-1">Akce</span>
                    </button>
                    <ul class="dropdown-menu dropdown-menu-end" id="planActionsMenu"
                        aria-labelledby="planActionsBtn">
                        <li>
                            <button type="button" class="dropdown-item" id="btnNewPlan">
                                <i class="bi bi-plus-lg"></i>Nový plán
                            </button>
                        </li>
                        <li>
                            <button type="button" class="dropdown-item" id="btnSetDefaultPlan" disabled
                                    title="Nastavit jako výchozí plán">
                                <i class="bi bi-star"></i>Nastavit jako default
                            </button>
                        </li>
                        <li>
                            <button type="button" class="dropdown-item" id="btnCopyPlan" disabled
                                    title="Zkopírovat plán">
                                <i class="bi bi-clipboard"></i>Zkopírovat plán
                            </button>
                        </li>
                        <li>
                            <button type="button" class="dropdown-item text-danger" id="btnDeletePlan" disabled
                                    title="Smazat plán">
                                <i class="bi bi-trash"></i>Smazat plán
                            </button>
                        </li>
                        <li><hr class="dropdown-divider"></li>
                        <li>
                            <button type="button" class="dropdown-item" id="btnEditSports"
                                    title="Editovat sporty">
                                <i class="bi bi-tags"></i>Editovat sporty
                            </button>
                        </li>
                    </ul>
                </div>
            </div>
        </div>

        <!-- mřížky měsíců + agenda; plní Calendar.init() -->
        <div id="calendarLayout"></div>
    </div>
    <div id="view-library" style="display:none">
        <!-- Rozložení (fáze 19): do xl jsou tři sloupce pod sebou (na mobilu
             šablony -> složení -> jednotky, tedy přesně v pořadí v DOM),
             od xl výš 3 / 5 / 4 vedle sebe jako dřív. -->
        <div class="row g-3">
            <div class="col-12 col-xl-3">
                <div class="card h-100">
                    <div class="card-header py-2 d-flex align-items-center justify-content-between gap-2">
                        <span class="small fw-semibold">Šablony</span>
                        <button type="button" id="btnNewTraining" class="btn btn-sm btn-primary">
                            <i class="bi bi-plus-lg"></i> Nový trénink
                        </button>
                    </div>
                    <div class="card-body">
                        <div id="trainingsList"></div>
                    </div>
                </div>
            </div>

            <div class="col-12 col-xl-5">
                <div class="card h-100">
                    <div class="card-header py-2 d-flex align-items-center justify-content-between gap-2">
                        <span class="small fw-semibold text-truncate" id="compositionTitle">Složení</span>
                        <span class="badge rounded-pill text-bg-light" id="compositionCount">0</span>
                    </div>
                    <div class="card-body">
                        <p class="small text-muted mb-2 d-none" id="compositionDescription"></p>
                        <div id="trainingItemsList"></div>
                        <p class="text-muted small text-center mb-0" id="compositionEmpty">
                            Vyber trénink vlevo a přidej jednotky zprava
                        </p>
                    </div>
                </div>
            </div>

            <div class="col-12 col-xl-4">
                <div class="card h-100">
                    <div class="card-header py-2 d-flex align-items-center justify-content-between gap-2">
                        <span class="small fw-semibold">Dostupné jednotky</span>
                        <button type="button" id="btnNewUnit" class="btn btn-sm btn-primary">
                            <i class="bi bi-plus-lg"></i> Nová jednotka
                        </button>
                    </div>
                    <div class="card-body">
                        <div class="row g-2 mb-3">
                            <div class="col-7">
                                <select id="librarySportFilter" class="form-select form-select-sm" aria-label="Filtr podle sportu">
                                    <option value="">Všechny sporty</option>
                                </select>
                            </div>
                            <div class="col-5">
                                <input type="search" id="librarySearch" class="form-control form-control-sm"
                                       placeholder="Hledat…" aria-label="Hledat jednotku">
                            </div>
                        </div>
                        <div id="unitsList"></div>
                    </div>
                </div>
            </div>
        </div>
    </div>

    <!-- statistiky (fáze 22) – KPI karty, grafy, rozpad; plní views/stats.js -->
    <div id="view-stats" style="display:none"></div>

    <!--
        GPX data (fáze 1 + 6) – měsíční mřížka s navigací ◀ ▶, aktivitami
        v buňkách, souhrnem měsíce a prázdným stavem. Statický markup drží
        index.php, mřížku plní views/gpx_calendar.js přes sdílený generátor
        Ui.renderMonthGrid (stejný jako kalendář plánů); data tahá z
        GET /api/gpx_activities.php?month=RRRR-MM.
    -->
    <div id="view-gpx-data" style="display:none">
        <div class="row g-3">
            <div class="col-12">
                <div class="card">
                    <div class="card-header py-2 d-flex align-items-center justify-content-between gap-2">
                        <span class="small fw-semibold">GPX data</span>
                        <div class="gpx-calendar-nav">
                            <button type="button" id="gpxPrevMonth" class="btn btn-sm btn-light"
                                    title="Předchozí měsíc" aria-label="Předchozí měsíc">
                                <i class="bi bi-chevron-left"></i>
                            </button>
                            <span class="gpx-month-label" id="gpxCalendarTitle" aria-live="polite">—</span>
                            <button type="button" id="gpxNextMonth" class="btn btn-sm btn-light"
                                    title="Další měsíc" aria-label="Další měsíc">
                                <i class="bi bi-chevron-right"></i>
                            </button>
                        </div>
                    </div>
                    <div class="card-body">
                        <!-- mřížku (hlavička Po–Ne + buňky s aktivitami) vykresluje GpxCalendar.render() -->
                        <div id="gpxCalendarGrid"></div>
                        <!-- prázdný stav / chyba načtení – přepíná GpxCalendar.toggleEmpty() -->
                        <p class="gpx-calendar-empty" id="gpxCalendarEmpty" data-role="gpx-empty">
                            Žádné aktivity v tomto měsíci.
                        </p>
                        <!-- souhrn měsíce – plní GpxCalendar.renderSummary() -->
                        <p class="gpx-calendar-summary" id="gpxCalendarSummary" data-role="gpx-summary"
                           style="display:none"></p>
                    </div>
                </div>
            </div>

            <!--
                statistiky měsíce (fáze 8) – karty, HR zóny a dva grafy.
                Kreslí je GpxCalendar.renderMonthStats() z aktivit měsíce;
                když měsíc žádné aktivity nemá, karta se schová.
            -->
            <div class="col-12" id="gpxMonthStats" style="display:none">
                <div class="card">
                    <div class="card-header py-2 d-flex align-items-center justify-content-between gap-2">
                        <div class="d-flex flex-column">
                            <span class="small fw-semibold">Statistiky měsíce</span>
                            <span class="text-muted stats-chart-subtitle" id="gpxMonthStatsSubtitle">
                                souhrn aktivit zobrazeného měsíce
                            </span>
                        </div>
                        <a class="btn btn-sm btn-light" href="#/gpx_stats">
                            <i class="bi bi-graph-up"></i> Celkové statistiky
                        </a>
                    </div>
                    <div class="card-body">
                        <div class="row g-2" id="gpxMonthKpi"></div>

                        <div class="mt-3">
                            <div class="d-flex align-items-baseline justify-content-between gap-2">
                                <span class="small fw-semibold">HR zóny</span>
                                <span class="text-muted stats-chart-subtitle" id="gpxMonthZoneTotal"></span>
                            </div>
                            <div id="gpxMonthZoneBar"></div>
                            <p class="text-muted small mb-0 d-none" id="gpxMonthZoneEmpty">
                                V tomto měsíci nejsou vyplněné HR zóny.
                            </p>
                        </div>

                        <div class="row g-3 mt-1">
                            <div class="col-12 col-xl-6">
                                <div class="small fw-semibold mb-1">Kumulativní vzdálenost</div>
                                <div class="stats-chart" id="gpxMonthDistanceChart"></div>
                            </div>
                            <div class="col-12 col-xl-6">
                                <div class="small fw-semibold mb-1">Vzdálenost podle sportu</div>
                                <div class="stats-chart" id="gpxMonthSportChart"></div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <!--
                mapa měsíce (fáze 23) – dole pod statistikami: všechny trasy
                aktivit zobrazeného měsíce. Kreslí ho GpxCalendar.renderMonthMap(),
                hover nad aktivitou v mřížce zvýrazní její trasu a naopak.
            -->
            <div class="col-12" id="gpxMonthMapCard" style="display:none">
                <div class="card">
                    <div class="card-header py-2 d-flex flex-wrap align-items-center justify-content-between gap-2">
                        <span class="small fw-semibold">Mapa měsíce</span>
                    </div>
                    <div class="card-body">
                        <div id="gpxMonthMap" class="gpx-map gpx-map-month" data-role="gpx-month-map"></div>
                        <p class="small text-muted mb-0 mt-1 d-none" id="gpxMonthMapEmpty" data-role="gpx-month-map-empty">
                            Žádné trasy k zobrazení.
                        </p>
                    </div>
                </div>
            </div>
        </div>
    </div>

    <!--
        celkové statistiky GPX (fáze 8) – agregace všech aktivit.
        Markup i obsah plní views/gpx_stats.js; data počítá
        GET /api/gpx_stats.php (jedna odpověď = karty, grafy i tabulka).
        Dole je mapa všech tras (fáze 23) – kreslí ji GpxStats.
    -->
    <div id="view-gpx-stats" style="display:none"></div>
</main>

<!--
    modal seznamu aktivit dne (fáze 6, přepracováno) – markup drží index.php,
    plní ho GpxCalendar.openDayModal() (assets/js/views/gpx_calendar.js).
    Široký modal se dvěma sloupci: vlevo seznam aktivit dne se souhrnem,
    vpravo velká mapa všech tras dne (hover řádek <-> trasa). Klik na řádek
    otevře detail aktivity (#gpxActivityModal, fáze 8).
-->
<div class="modal fade" id="gpxDayModal" tabindex="-1" aria-labelledby="gpxDayModalTitle" aria-hidden="true">
    <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable modal-xl gpx-day-dialog">
        <div class="modal-content">
            <div class="modal-header">
                <h5 class="modal-title" id="gpxDayModalTitle">Aktivity dne</h5>
                <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavřít"></button>
            </div>
            <div class="modal-body">
                <div class="row g-3">
                    <!-- vlevo: seznam aktivit dne + souhrn -->
                    <div class="col-12 col-lg-4">
                        <div id="gpxDayModalList"></div>
                        <!-- souhrn dne (fáze 23): celkový čas a vzdálenost -->
                        <p class="gpx-day-summary mb-0" id="gpxDayModalSummary" data-role="gpx-day-summary"
                           style="display:none"></p>
                    </div>

                    <!-- vpravo: velká mapa všech tras dne -->
                    <div class="col-12 col-lg-8">
                        <div class="d-none h-100" id="gpxDayModalMapWrap" data-role="gpx-day-map-wrap">
                            <div class="d-flex align-items-center gap-2 mb-1">
                                <i class="bi bi-map"></i>
                                <span class="small fw-semibold">Mapa dne</span>
                            </div>
                            <div id="gpxDayModalMap" class="gpx-map gpx-map-day"
                                 data-role="gpx-day-map"></div>
                        </div>
                    </div>
                </div>
            </div>
            <div class="modal-footer">
                <button type="button" class="btn btn-light" data-bs-dismiss="modal">Zavřít</button>
            </div>
        </div>
    </div>
</div>

<!--
    detail aktivity (fáze 8, přepracováno) – široký dvousloupcový modal:
    vlevo souhrn (KPI), HR zóny, tempo po kilometrech a kadence, vpravo mapa
    trasy a pod ní nižší výškový profil. Markup drží index.php, plní ho
    GpxCalendar.showActivity() z GET /api/gpx_activities.php?id=N (detail nese
    raw_analysis_json se splity a body trasy s výškou pro profil).
-->
<div class="modal fade" id="gpxActivityModal" tabindex="-1" aria-labelledby="gpxActivityModalTitle" aria-hidden="true">
    <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable modal-xl gpx-activity-dialog">
        <div class="modal-content">
            <div class="modal-header">
                <div class="d-flex flex-column">
                    <h5 class="modal-title" id="gpxActivityModalTitle">Aktivita</h5>
                    <span class="text-muted small" id="gpxActivityModalSubtitle"></span>
                </div>
                <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavřít"></button>
            </div>
            <div class="modal-body">
                <div class="alert alert-danger d-none" id="gpxActivityModalError" role="alert"></div>

                <div class="row g-3">
                    <!-- vlevo: souhrn, HR zóny a grafy tempa + kadence -->
                    <div class="col-12 col-lg-5">
                        <div class="row g-2" id="gpxActivityModalKpi"></div>

                        <div class="card mt-3">
                            <div class="card-header py-2 d-flex align-items-baseline justify-content-between gap-2">
                                <span class="small fw-semibold">HR zóny</span>
                                <span class="text-muted stats-chart-subtitle" id="gpxActivityModalZoneTotal"></span>
                            </div>
                            <div class="card-body py-2">
                                <div id="gpxActivityModalZones"></div>
                                <p class="text-muted small mb-0 d-none" id="gpxActivityModalZonesEmpty">
                                    Aktivita nemá vyplněné HR zóny.
                                </p>
                            </div>
                        </div>

                        <div class="card mt-3">
                            <div class="card-header py-2">
                                <span class="small fw-semibold" id="gpxActivityPaceTitle">Tempo / rychlost</span>
                            </div>
                            <div class="card-body py-2">
                                <div class="stats-chart gpx-detail-chart" id="gpxActivityPaceChart"></div>
                            </div>
                        </div>

                        <div class="card mt-3">
                            <div class="card-header py-2">
                                <span class="small fw-semibold">Kadence</span>
                            </div>
                            <div class="card-body py-2">
                                <div class="stats-chart gpx-detail-chart" id="gpxActivityCadenceChart"></div>
                            </div>
                        </div>
                    </div>

                    <!-- vpravo: mapa trasy + pod ní (nižší) výškový profil -->
                    <div class="col-12 col-lg-7">
                        <!-- mapa trasy (fáze 23) – zobrazí se jen když má aktivita uložené body -->
                        <div class="d-none" id="gpxActivityModalMapWrap" data-role="gpx-activity-map-wrap">
                            <div class="d-flex align-items-center gap-2 mb-1">
                                <i class="bi bi-map"></i>
                                <span class="small fw-semibold">Mapa trasy</span>
                                <span class="text-muted small" id="gpxActivityModalMapMeta"></span>
                            </div>
                            <div id="gpxActivityModalMap" class="gpx-map gpx-map-detail" data-role="gpx-activity-map"></div>
                        </div>

                        <!-- výškový profil: hover nad grafem ukazuje pin na mapě -->
                        <div class="card mt-3 d-none" id="gpxActivityElevationWrap">
                            <div class="card-header py-2 d-flex align-items-baseline justify-content-between gap-2">
                                <span class="small fw-semibold">Výškový profil</span>
                                <span class="text-muted stats-chart-subtitle" id="gpxActivityElevationMeta"></span>
                            </div>
                            <div class="card-body py-2">
                                <div class="stats-chart gpx-detail-chart gpx-elevation-chart"
                                     id="gpxActivityElevationChart"></div>
                            </div>
                        </div>
                    </div>
                </div>

                <p class="text-muted small mb-0 mt-2" id="gpxActivityModalNote"></p>
            </div>
            <div class="modal-footer">
                <button type="button" class="btn btn-outline-danger me-auto" id="gpxActivityDeleteBtn"
                        title="Smazat aktivitu">
                    <i class="bi bi-trash"></i> Smazat
                </button>
                <button type="button" class="btn btn-light" data-bs-dismiss="modal">Zavřít</button>
            </div>
        </div>
    </div>
</div>

<!-- modal dne (fáze 13) – markup drží index.php, plní ho assets/js/modals/day.js -->
<div class="modal fade" id="dayModal" tabindex="-1" aria-labelledby="dayModalTitle" aria-hidden="true">
    <div class="modal-dialog modal-dialog-centered modal-lg modal-dialog-scrollable">
        <div class="modal-content">
            <div class="modal-header">
                <h5 class="modal-title" id="dayModalTitle">Den</h5>
                <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavřít"></button>
            </div>
            <div class="modal-body">
                <div class="alert alert-danger d-none" data-role="error" role="alert"></div>
                <div id="dayTrainingsList"></div>
                <p class="text-muted small text-center py-3 mb-0 d-none" id="dayTrainingsEmpty">
                    Zatím žádný trénink – přidej ho tlačítkem níže.
                </p>
                <button type="button" class="btn btn-primary" id="btnAddDayTraining">
                    <i class="bi bi-plus-lg"></i> Přidat trénink
                </button>
            </div>
            <div class="modal-footer">
                <button type="button" class="btn btn-light" data-bs-dismiss="modal">Zavřít</button>
            </div>
        </div>
    </div>
</div>

<!-- modal opakování (fáze 14) – markup drží index.php, plní ho assets/js/modals/series.js -->
<div class="modal fade" id="repeatModal" tabindex="-1" aria-labelledby="repeatModalTitle" aria-hidden="true">
    <div class="modal-dialog modal-dialog-centered">
        <div class="modal-content">
            <form class="needs-validation" novalidate>
                <div class="modal-header">
                    <h5 class="modal-title" id="repeatModalTitle">Opakovat trénink</h5>
                    <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavřít"></button>
                </div>
                <div class="modal-body">
                    <div class="alert alert-danger d-none" data-role="error" role="alert"></div>
                    <p class="mb-3">
                        <span class="text-muted small d-block">Trénink</span>
                        <strong data-role="training-name"></strong>
                    </p>
                    <label class="form-label" for="repeatEveryN">Opakovat každých</label>
                    <div class="input-group has-validation">
                        <input type="number" class="form-control" id="repeatEveryN" name="every_n_days"
                               min="1" max="365" step="1" value="7" required>
                        <span class="input-group-text">dní</span>
                        <div class="invalid-feedback">Zadej počet dní (1–365).</div>
                    </div>
                    <p class="form-text mb-0" data-role="info"></p>
                </div>
                <div class="modal-footer">
                    <button type="button" class="btn btn-light" data-bs-dismiss="modal">Zrušit</button>
                    <button type="submit" class="btn btn-primary" data-action="repeat-save">Vytvořit řadu</button>
                </div>
            </form>
        </div>
    </div>
</div>

<!-- modal kopírování plánu (fáze 17) – markup drží index.php, plní ho assets/js/modals/copy_plan.js -->
<div class="modal fade" id="copyPlanModal" tabindex="-1" aria-labelledby="copyPlanModalTitle" aria-hidden="true">
    <div class="modal-dialog modal-dialog-centered">
        <div class="modal-content">
            <form class="needs-validation" novalidate>
                <div class="modal-header">
                    <h5 class="modal-title" id="copyPlanModalTitle">Zkopírovat plán</h5>
                    <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavřít"></button>
                </div>
                <div class="modal-body">
                    <div class="alert alert-danger d-none" data-role="error" role="alert"></div>
                    <p class="mb-3">
                        <span class="text-muted small d-block">Zdrojový plán</span>
                        <strong data-role="source-name"></strong>
                        <span class="text-muted small d-block" data-role="source-range"></span>
                    </p>

                    <div class="mb-3">
                        <span class="form-label d-block">Kam zkopírovat</span>
                        <div class="form-check">
                            <input class="form-check-input" type="radio" name="copy_mode"
                                   id="copyModeNextMonth" value="next_month" checked>
                            <label class="form-check-label" for="copyModeNextMonth">Do příštího měsíce</label>
                        </div>
                        <div class="form-check">
                            <input class="form-check-input" type="radio" name="copy_mode"
                                   id="copyModeFromDate" value="from_date">
                            <label class="form-check-label" for="copyModeFromDate">Od data…</label>
                        </div>
                    </div>

                    <div class="mb-3 d-none" data-role="target-wrap">
                        <label class="form-label" for="copyTargetDate">Datum od</label>
                        <input type="date" class="form-control" id="copyTargetDate" name="target_date">
                        <div class="invalid-feedback">Zadej datum, od kterého má kopie začínat.</div>
                    </div>

                    <div class="mb-3">
                        <label class="form-label" for="copyPlanName">Název nového plánu</label>
                        <input type="text" class="form-control" id="copyPlanName" name="name"
                               maxlength="100" required>
                        <div class="invalid-feedback">Zadej název plánu (max. 100 znaků).</div>
                    </div>

                    <p class="form-text mb-0" data-role="preview"></p>
                </div>
                <div class="modal-footer">
                    <button type="button" class="btn btn-light" data-bs-dismiss="modal">Zrušit</button>
                    <button type="submit" class="btn btn-primary" data-action="copy-save">Zkopírovat</button>
                </div>
            </form>
        </div>
    </div>
</div>

<!--
    modal nové aktivity (fáze 2/4, dvousloupcové rozložení fáze 23) – markup
    drží index.php, logiku (otevření, reset, dropzone, parsování souboru,
    mapa trasy, uložení) má assets/js/modals/activity.js.
    Nahraný GPX/TCX se posílá na POST /api/activity_parse.php, který vrátí
    summary z ActivityParseru (+ body trasy) – tím se vyplní formulář, banner,
    hlášky a mapa. Uložení posílá summary i body do tabulek gpx_activities
    a gpx_activity_points (vlastní GPX data, mimo plánovač).
-->
<div class="modal fade" id="addActivityModal" tabindex="-1" aria-labelledby="addActivityModalTitle" aria-hidden="true">
    <div class="modal-dialog modal-dialog-centered modal-xl modal-dialog-scrollable modal-fullscreen-md-down">
        <div class="modal-content">
            <div class="modal-header">
                <h5 class="modal-title" id="addActivityModalTitle">Nová aktivita</h5>
                <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavřít"></button>
            </div>

            <!--
                .modal-body je zároveň plocha pro drag&drop (overlay níže) a drží
                dvousloupcové rozložení (fáze 23): vlevo formulář, vpravo zdroj
                dat (dropzone) a pod ním mapa trasy. Dropzone i první sada údajů
                jsou tak vidět bez scrollování.
            -->
            <div class="modal-body" id="addActivityBody">
                <!-- overlay: zobrazí ho třída .dragging-over na .modal-body -->
                <div class="activity-drop-overlay" aria-hidden="true">
                    <i class="bi bi-file-earmark-arrow-up"></i>
                    <span>Přetáhni sem GPX/TCX</span>
                </div>

                <div class="row g-3 activity-layout">
                    <!-- levý sloupec: formulář -->
                    <div class="col-12 col-lg-7">
                        <form id="addActivityForm" novalidate>
                    <!-- povinné údaje -->
                    <div class="row g-3">
                        <div class="col-12 col-md-4">
                            <label class="form-label" for="actDate">Datum <span class="req-star">*</span></label>
                            <input type="date" class="form-control" id="actDate" name="date" required>
                        </div>
                        <div class="col-12 col-md-4">
                            <label class="form-label" for="actSport">Sport <span class="req-star">*</span></label>
                            <select class="form-select" id="actSport" name="sport_type_id" required>
                                <option value="">— vyber sport —</option>
                            </select>
                        </div>
                        <div class="col-12 col-md-4">
                            <label class="form-label" for="actDuration">Čas <span class="req-star">*</span></label>
                            <input type="text" class="form-control" id="actDuration" name="duration"
                                   placeholder="hh:mm:ss" autocomplete="off" required>
                        </div>

                        <!-- důležité údaje -->
                        <div class="col-12 col-md-4">
                            <label class="form-label" for="actDistance">Vzdálenost</label>
                            <div class="input-group">
                                <input type="number" class="form-control" id="actDistance" name="distance"
                                       min="0" step="1" placeholder="–">
                                <span class="input-group-text">m</span>
                            </div>
                        </div>
                        <div class="col-12 col-md-4">
                            <label class="form-label" for="actAvgHr">Průměrné HR</label>
                            <div class="input-group">
                                <input type="number" class="form-control" id="actAvgHr" name="avg_hr"
                                       min="0" max="300" step="1" placeholder="–">
                                <span class="input-group-text">bpm</span>
                            </div>
                        </div>
                        <div class="col-12 col-md-4">
                            <label class="form-label" for="actMaxHr">Max HR</label>
                            <div class="input-group">
                                <input type="number" class="form-control" id="actMaxHr" name="max_hr"
                                       min="0" max="300" step="1" placeholder="–">
                                <span class="input-group-text">bpm</span>
                            </div>
                        </div>
                    </div>

                    <p class="form-text mt-2 mb-2"><span class="req-star">*</span> povinný údaj</p>

                    <!-- další údaje – celý formulář je vidět hned (žádné schovávání),
                         aby uživatel na první pohled poznal, co se z GPX/TCX vyplnilo -->
                    <hr class="my-3">
                    <div class="d-flex align-items-center gap-2 mb-2">
                        <i class="bi bi-sliders"></i>
                        <span class="small fw-semibold">Další údaje</span>
                        <span class="small text-muted">– vyplní se z nahraného souboru, můžeš je upravit</span>
                    </div>

                    <div id="activityMoreFields">
                        <div class="row g-3">
                            <div class="col-12 col-md-6">
                                <label class="form-label" for="actStartedAt">Začátek</label>
                                <input type="datetime-local" class="form-control" id="actStartedAt" name="started_at">
                            </div>
                            <div class="col-12 col-md-6">
                                <label class="form-label" for="actMovingTime">Aktivní čas</label>
                                <input type="text" class="form-control" id="actMovingTime" name="moving_time"
                                       placeholder="hh:mm:ss" autocomplete="off">
                            </div>
                            <div class="col-12 col-md-6">
                                <label class="form-label" for="actCalories">Kalorie</label>
                                <div class="input-group">
                                    <input type="number" class="form-control" id="actCalories" name="calories"
                                           min="0" step="1" placeholder="–">
                                    <span class="input-group-text">kcal</span>
                                </div>
                            </div>
                            <div class="col-12 col-md-6">
                                <label class="form-label" for="actCadence">Kadence</label>
                                <input type="number" class="form-control" id="actCadence" name="avg_cadence"
                                       min="0" max="300" step="1" placeholder="–">
                            </div>
                            <div class="col-12 col-md-6">
                                <label class="form-label" for="actElevGain">Převýšení +</label>
                                <div class="input-group">
                                    <input type="number" class="form-control" id="actElevGain" name="elevation_gain"
                                           min="0" step="1" placeholder="–">
                                    <span class="input-group-text">m</span>
                                </div>
                            </div>
                            <div class="col-12 col-md-6">
                                <label class="form-label" for="actElevLoss">Převýšení −</label>
                                <div class="input-group">
                                    <input type="number" class="form-control" id="actElevLoss" name="elevation_loss"
                                           min="0" step="1" placeholder="–">
                                    <span class="input-group-text">m</span>
                                </div>
                            </div>
                            <div class="col-12 col-md-6">
                                <label class="form-label" for="actAvgSpeed">Průměrná rychlost</label>
                                <div class="input-group">
                                    <input type="number" class="form-control" id="actAvgSpeed" name="avg_speed"
                                           min="0" step="0.1" placeholder="–">
                                    <span class="input-group-text">km/h</span>
                                </div>
                            </div>
                            <div class="col-12 col-md-6">
                                <label class="form-label" for="actMaxSpeed">Max rychlost</label>
                                <div class="input-group">
                                    <input type="number" class="form-control" id="actMaxSpeed" name="max_speed"
                                           min="0" step="0.1" placeholder="–">
                                    <span class="input-group-text">km/h</span>
                                </div>
                            </div>
                            <div class="col-12 col-md-6">
                                <label class="form-label" for="actAvgPower">Průměrný výkon</label>
                                <div class="input-group">
                                    <input type="number" class="form-control" id="actAvgPower" name="avg_power"
                                           min="0" step="1" placeholder="–">
                                    <span class="input-group-text">W</span>
                                </div>
                            </div>
                            <div class="col-12 col-md-6">
                                <label class="form-label" for="actMaxPower">Max výkon</label>
                                <div class="input-group">
                                    <input type="number" class="form-control" id="actMaxPower" name="max_power"
                                           min="0" step="1" placeholder="–">
                                    <span class="input-group-text">W</span>
                                </div>
                            </div>
                        </div>

                        <!-- HR zóny – časy v jednotlivých pásmech. Meze a názvy
                             jsou v config.php (HR_ZONES), parser je používá
                             stejné, takže popisek = skutečné pásmo. -->
                        <div class="mt-3">
                            <div class="d-flex flex-wrap align-items-center gap-2 mb-2">
                                <i class="bi bi-heart-pulse"></i>
                                <span class="small fw-semibold">Zóny srdečního tepu</span>
                                <span class="small text-muted">– časy se dopočítají ze souboru (body nebo kola)</span>
                            </div>
                            <div class="row g-3">
                                <?php foreach ($hrBands as $bandIndex => $hrBand): ?>
                                    <div class="col-6 col-md-4">
                                        <label class="form-label" for="actHr<?= $bandIndex + 1 ?>">
                                            <?= htmlspecialchars($hrZoneLabel($hrBand, $bandIndex), ENT_QUOTES, 'UTF-8') ?>
                                        </label>
                                        <input type="text" class="form-control" id="actHr<?= $bandIndex + 1 ?>"
                                               name="hr<?= $bandIndex + 1 ?>_s" placeholder="hh:mm:ss" autocomplete="off">
                                    </div>
                                <?php endforeach; ?>
                            </div>
                        </div>
                    </div>
                        </form>
                    </div>

                    <!--
                        pravý sloupec (fáze 23): dropzone nahoře, pod ním hlášky
                        k souboru a mapa trasy. Dropzone je zároveň klikací plocha –
                        otevře výběr souboru (drag & drop funguje nad celým modalem).
                    -->
                    <div class="col-12 col-lg-5">
                        <div class="activity-source activity-dropzone" id="activityDropzone"
                             role="button" tabindex="0" aria-label="Přetáhni sem GPX/TCX nebo vyber soubor">
                            <div class="d-flex align-items-center gap-2 mb-1">
                                <i class="bi bi-file-earmark-arrow-up"></i>
                                <span class="small fw-semibold">Zdroj dat</span>
                            </div>
                            <p class="small text-muted mb-2">
                                Přetáhni sem GPX/TCX (nebo klikni) – formulář se vyplní sám
                                a v mapě se hned zobrazí trasa. Soubor se nikam neukládá,
                                jen se z něj přečtou hodnoty a body trasy.
                            </p>
                            <div class="d-flex flex-wrap align-items-center gap-2">
                                <button type="button" class="btn btn-sm btn-outline-primary" id="activityPickFileBtn">
                                    <i class="bi bi-folder2-open"></i> Vybrat soubor
                                </button>
                                <span class="small text-muted text-truncate" id="activityFileName">žádný soubor</span>
                            </div>
                            <input type="file" id="activityFileInput" class="d-none" accept=".gpx,.tcx,.xml">
                        </div>

                        <!-- banner zdroje dat – plní se po úspěšném parsování souboru -->
                        <div id="activitySourceBanner" class="alert alert-info d-none mt-2" role="status" style="display:none"></div>

                        <!-- chyba parseru (poškozený / nepodporovaný soubor) -->
                        <div id="activityParseError" class="alert alert-danger d-none mt-2" role="alert" style="display:none"></div>

                        <!-- hlášky parseru (víc sportů, chybějící HR…) – uživatel může pokračovat -->
                        <div id="activityParseWarnings" class="alert alert-warning d-none mt-2" role="alert" style="display:none"></div>

                        <!-- mapa trasy z nahraného souboru (Leaflet, fáze 23) -->
                        <div class="activity-map mt-2">
                            <div class="d-flex align-items-center gap-2 mb-1">
                                <i class="bi bi-map"></i>
                                <span class="small fw-semibold">Mapa trasy</span>
                            </div>
                            <div id="activityMap" class="gpx-map gpx-map-activity" data-role="activity-map"></div>
                            <p class="small text-muted mb-0 mt-1" id="activityMapEmpty" data-role="activity-map-empty">
                                Trasa se zobrazí po nahrání souboru s GPS body.
                            </p>
                        </div>

                        <!-- splnění cíle dne (kontrola po nahrání souboru a při změně sportu) -->
                        <div id="activityGoal" class="alert alert-success d-none mt-2 mb-0" data-role="activity-goal"
                             role="status" aria-live="polite" style="display:none"></div>
                    </div>
                </div>
            </div>

            <div class="modal-footer">
                <button type="button" class="btn btn-light" data-bs-dismiss="modal">Zrušit</button>
                <button type="button" class="btn btn-primary" id="activitySaveBtn">Uložit</button>
            </div>
        </div>
    </div>
</div>

<div id="toastContainer"></div>

<script>
    window.APP_BASE = '<?= htmlspecialchars($base, ENT_QUOTES, 'UTF-8') ?>';
    // Meze HR zón z config.php (stejný zdroj jako parser) – popisky zón
    // v grafech a legenda v UI tak nikdy nesedí na jiná pásma než výpočet.
    window.APP_HR_BANDS = <?= json_encode($hrBands, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) ?>;
</script>
<script src="<?= $asset('/vendor/jquery/jquery.min.js') ?>"></script>
<script src="<?= $asset('/vendor/bootstrap/js/bootstrap.bundle.min.js') ?>"></script>
<script src="<?= $asset('/vendor/dropzone/dropzone.min.js') ?>"></script>
<script src="<?= $asset('/vendor/highcharts/highcharts.js') ?>"></script>
<script src="<?= $asset('/vendor/highcharts/modules/accessibility.js') ?>"></script>
<script src="<?= $asset('/vendor/leaflet/leaflet.js') ?>"></script>
<script src="<?= $asset('/assets/js/api.js') ?>"></script>
<script src="<?= $asset('/assets/js/ui.js') ?>"></script>
<script src="<?= $asset('/assets/js/map.js') ?>"></script>
<script src="<?= $asset('/assets/js/views/calendar.js') ?>"></script>
<script src="<?= $asset('/assets/js/views/library.js') ?>"></script>
<script src="<?= $asset('/assets/js/views/stats.js') ?>"></script>
<script src="<?= $asset('/assets/js/views/gpx_calendar.js') ?>"></script>
<script src="<?= $asset('/assets/js/views/gpx_stats.js') ?>"></script>
<script src="<?= $asset('/assets/js/views/diet.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/unit.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/sport.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/training.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/plan.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/day.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/series.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/copy_plan.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/activity.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/diet.js') ?>"></script>
<script src="<?= $asset('/assets/js/app.js') ?>"></script>
<!-- dashboard (routa #/dashboard) – až po app.js, obaluje jeho refresh funkce -->
<script src="<?= $asset('/assets/js/dashboard.js') ?>"></script>
</body>
</html>
