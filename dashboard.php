<?php
/**
 * Dashboard – „Přehled (Plán + GPX)“.
 *
 * Nová stránka podle návrhu v _Design (lišta s plánem a souhrny, inspektor
 * dne, měsíční mřížka se dvojími daty: tréninkový plán + reálná GPX data).
 * index.php ani žádný jiný existující soubor se neměnil – dashboard.php je
 * samostatná stránka, která používá stejné modaly, views (knihovna,
 * statistiky, GPX data, statistiky GPX) a API jako SPA v index.php:
 *
 *   - horní navbar je převzatý z index.php (stejná ID, takže handlery v
 *     assets/js/app.js fungují beze změny) + přibyla položka „Přehled“
 *     (routa #/dashboard, výchozí routa této stránky),
 *   - „Akce“ (nový plán / default / kopie / smazat / sporty) je vlastní
 *     kopie lišty z index.php, ale s ID `dash*` – logiku volá
 *     assets/js/dashboard.js přes App / PlanModal / CopyPlanModal / SportModal,
 *   - modaly (den, aktivita, GPX den, opakování, kopie plánu, nová aktivita)
 *     jsou převzaté z index.php, protože je plní stávající JS,
 *   - skrytá klasická views (#view-calendar, #view-library, #view-stats,
 *     #view-gpx-data, #view-gpx-stats) zůstávají v DOM, takže přes navbar
 *     je dál dostupné plánování, knihovna, statistiky, GPX data i statistiky.
 *
 * Vlastní logika dashboardu (mřížka, inspektor dne, mapa dne, přepínač
 * Splněno, přepínání měsíců) je v assets/js/dashboard.js, styl v
 * assets/css/dashboard.css. Data jdou výhradně ze stávajících API:
 *   GET  /api/plans.php, /api/plan_days.php, /api/day_trainings.php,
 *   GET  /api/gpx_activities.php?month=RRRR-MM&points=1,
 *   PUT  /api/day_trainings.php?id=N&action=completed (přepínač Splněno).
 */

declare(strict_types=1);

require_once __DIR__ . '/config/config.php';
require_once __DIR__ . '/lib/app.php';
// Meze HR zón pro popisky ve formuláři „Nová aktivita“ – stejný zdroj jako parser
require_once __DIR__ . '/lib/ActivityParser.php';

// Stejná ochrana jako index.php: bez přihlášení přesměrovat na login.
app_session_start();

if (empty($_SESSION['user_id'])) {
    header('Location: login.php', true, 302);
    exit;
}

$base = rtrim(BASE_URL, '/'); // '' = relativní cesty

// HTML shell se nesmí cachovat – stejně jako v index.php.
header('Cache-Control: no-cache, must-revalidate');

$asset = 'asset_url';

$userName = trim((string) ($_SESSION['username'] ?? ''));

if ($userName === '') {
    $userName = 'Uživatel';
}

// HR zóny do formuláře „Nová aktivita“ (modal je převzatý z index.php).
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
    <title>Přehled – Tréninkové plány</title>

    <link rel="stylesheet" href="<?= $asset('/vendor/bootstrap/css/bootstrap.min.css') ?>">
    <link rel="stylesheet" href="<?= $asset('/vendor/bootstrap-icons/bootstrap-icons.css') ?>">
    <link rel="stylesheet" href="<?= $asset('/vendor/dropzone/dropzone.min.css') ?>">
    <!-- Leaflet 1.9.4 (mapa dne) – knihovna je lokálně -->
    <link rel="stylesheet" href="<?= $asset('/vendor/leaflet/leaflet.css') ?>">
    <link rel="stylesheet" href="<?= $asset('/assets/css/app.css') ?>">
    <!-- vzhled dashboardu (prefix dash-), jen tahle stránka -->
    <link rel="stylesheet" href="<?= $asset('/assets/css/dashboard.css') ?>">
    <link rel="apple-touch-icon" sizes="180x180" href="/favicons/apple-touch-icon.png">
    <link rel="icon" type="image/png" sizes="32x32" href="/favicons/favicon-32x32.png">
    <link rel="icon" type="image/png" sizes="16x16" href="/favicons/favicon-16x16.png">
    <link rel="manifest" href="/favicons/site.webmanifest">
</head>
<body>

<!--
    Hlavní navbar – převzatý z index.php (stejná ID, stejné handlery v app.js).
    Jediné rozdíly: v menu plánování přibyl první odkaz „Přehled (Plán + GPX)“
    (routa #/dashboard = tato stránka) a značka míří taky na #/dashboard.
-->
<nav id="mainNavbar" class="navbar navbar-expand-lg navbar-light bg-white border-bottom fixed-top py-2">
    <div class="container-fluid d-flex align-items-center gap-2">

        <!-- vlevo: značka (vzhled = text, klik = dashboard) -->
        <a class="navbar-brand d-flex align-items-center gap-2 mb-0" href="#/dashboard">
            <span aria-hidden="true"><img src="/favicons/favicon-32x32.png" alt=""></span>
            <span class="d-none d-md-inline">Tréninkové plány</span>
        </a>

        <button class="navbar-toggler" type="button"
                data-bs-toggle="collapse" data-bs-target="#mainNavbarContent"
                aria-controls="mainNavbarContent" aria-expanded="false" aria-label="Menu">
            <span class="navbar-toggler-icon"></span>
        </button>

        <div class="collapse navbar-collapse" id="mainNavbarContent">

            <ul class="navbar-nav flex-row flex-wrap align-items-center gap-1 me-auto" id="mainMenu">

                <!-- a) plánování: přehled / kalendář / knihovna / statistiky -->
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
                            <a class="dropdown-item" href="#/dashboard" data-route="#/dashboard">
                                <i class="bi bi-speedometer2"></i>Přehled (Plán + GPX)
                            </a>
                        </li>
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

                <!-- b) GPX: data / statistiky -->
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

            <div class="d-flex align-items-center gap-1 ms-auto">

                <button type="button" id="btnAddActivity"
                        class="btn btn-sm btn-primary px-2" title="Přidat GPX">
                    <span>Přidat GPX</span>
                </button>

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
        Přehled (Plán + GPX) – routa #/dashboard, výchozí pohled této stránky.
        Markup drží dashboard.php, plní ho assets/js/dashboard.js:
          - lišta: výběr plánu, souhrny měsíce (GPX + plán), legenda, Akce,
          - inspektor dne: tréninky plánu (s vlastním „Splněno“) + GPX aktivity
            + mapa všech tras dne,
          - měsíční mřížka se dvojími daty (plán + GPX) a navigací měsíců.
    -->
    <div id="view-dashboard" class="dash" style="display:none">

        <!-- lišta: plán + souhrny + legenda + Akce -->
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

            <div class="dash-toolbar-actions">
                <div class="dash-legend">
                    <span><span class="dash-dot dash-dot-plan" aria-hidden="true"></span>Plánovaná aktivita</span>
                    <span><span class="dash-dot dash-dot-gpx" aria-hidden="true"></span>Reálná GPX data</span>
                </div>

                <!-- Akce plánu – stejné položky jako v liště kalendáře v index.php,
                     logiku volá dashboard.js přes App / PlanModal / CopyPlanModal / SportModal -->
                <div class="dropdown">
                    <button type="button" id="dashActionsBtn"
                            class="dash-btn dropdown-toggle" data-bs-toggle="dropdown"
                            aria-expanded="false" title="Akce plánu">
                        <i class="bi bi-gear" aria-hidden="true"></i>
                        <span>Akce</span>
                    </button>
                    <ul class="dropdown-menu dropdown-menu-end" id="dashActionsMenu"
                        aria-labelledby="dashActionsBtn">
                        <li>
                            <button type="button" class="dropdown-item" id="dashBtnNewPlan">
                                <i class="bi bi-plus-lg"></i>Nový plán
                            </button>
                        </li>
                        <li>
                            <button type="button" class="dropdown-item" id="dashBtnSetDefaultPlan" disabled
                                    title="Nastavit jako výchozí plán">
                                <i class="bi bi-star"></i>Nastavit jako default
                            </button>
                        </li>
                        <li>
                            <button type="button" class="dropdown-item" id="dashBtnCopyPlan" disabled
                                    title="Zkopírovat plán">
                                <i class="bi bi-clipboard"></i>Zkopírovat plán
                            </button>
                        </li>
                        <li>
                            <button type="button" class="dropdown-item text-danger" id="dashBtnDeletePlan" disabled
                                    title="Smazat plán">
                                <i class="bi bi-trash"></i>Smazat plán
                            </button>
                        </li>
                        <li><hr class="dropdown-divider"></li>
                        <li>
                            <button type="button" class="dropdown-item" id="dashBtnEditSports"
                                    title="Editovat sporty">
                                <i class="bi bi-tags"></i>Editovat sporty
                            </button>
                        </li>
                    </ul>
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
                    <span class="dash-total" id="dashDayTotal"></span>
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
                        <span class="dash-section-title">Reálná GPX data</span>
                        <span class="dash-count" id="dashGpxCount">0 aktivit</span>
                    </div>
                    <div id="dashGpxList" class="dash-gpx-list"></div>
                    <p class="dash-empty d-none" id="dashGpxEmpty">Žádná GPX aktivita v tento den.</p>
                </div>
            </div>

            <div class="dash-inspector-right">
                <div class="dash-map-head">
                    <span class="dash-section-title" id="dashMapHeading">Mapa dne</span>
                    <span class="dash-total" id="dashMapMeta"></span>
                </div>
                <div class="dash-map-box">
                    <div id="dashDayMap" class="gpx-map dash-map" data-role="dash-day-map"></div>
                    <div class="dash-map-empty d-none" id="dashMapEmpty">
                        <i class="bi bi-map" aria-hidden="true"></i>
                        <span>Žádná GPX trasa k vykreslení</span>
                    </div>
                </div>
            </div>
        </section>

        <!-- měsíční mřížka se dvojími daty (plán + GPX) -->
        <section class="dash-calendar" id="dashCalendar">
            <div class="dash-cal-head">
                <div class="dash-cal-title-wrap">
                    <h1 id="dashMonthTitle">–</h1>
                    <span class="dash-hint">Kliknutím na den zobrazíte srovnání plánu a GPX</span>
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

            <div class="dash-cal-foot">
                <span class="dash-total" id="dashMonthSummary"></span>
                <span class="dash-links">
                    <a class="dash-link" href="#/gpx_data">
                        GPX data <i class="bi bi-arrow-right" aria-hidden="true"></i>
                    </a>
                    <a class="dash-link" href="#/gpx_stats">
                        Statistiky GPX <i class="bi bi-arrow-right" aria-hidden="true"></i>
                    </a>
                    <a class="dash-link" href="#/stats">
                        Statistiky plánů <i class="bi bi-arrow-right" aria-hidden="true"></i>
                    </a>
                </span>
            </div>
        </section>
    </div>

    <!--
        Klasické views ze SPA (index.php) – v dashboard.php zůstávají skryté,
        ale plně funkční, takže přes navbar je dál dostupné plánování
        (kalendář plánů), knihovna, statistiky, GPX data i statistiky GPX.
        Markup je převzatý z index.php beze změny (stejná ID pro stávající JS).
    -->

    <!-- kalendář plánů (routa #/kalendar) – lišta s plánem a Akcemi + mřížky -->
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

    <!-- knihovna (routa #/treninky) – šablony, složení, dostupné jednotky -->
    <div id="view-library" style="display:none">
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

    <!-- statistiky plánů (routa #/stats) – KPI karty, grafy, rozpad; plní views/stats.js -->
    <div id="view-stats" style="display:none"></div>

    <!-- GPX data (routa #/gpx_data) – měsíční mřížka, statistiky měsíce, mapa měsíce -->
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
                        <div id="gpxCalendarGrid"></div>
                        <p class="gpx-calendar-empty" id="gpxCalendarEmpty" data-role="gpx-empty">
                            Žádné aktivity v tomto měsíci.
                        </p>
                        <p class="gpx-calendar-summary" id="gpxCalendarSummary" data-role="gpx-summary"
                           style="display:none"></p>
                    </div>
                </div>
            </div>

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

    <!-- celkové statistiky GPX (routa #/gpx_stats) – markup i obsah plní views/gpx_stats.js -->
    <div id="view-gpx-stats" style="display:none"></div>
</main>

<!--
    Následující modaly jsou převzaté z index.php (stejná ID, stejné markupy),
    protože je plní stávající moduly: GpxCalendar (detail aktivity, seznam
    aktivit dne), DayModal (tréninky dne), SeriesModal, CopyPlanModal
    a ActivityModal (nová aktivita z GPX/TCX). Bez nich by tlačítka
    v dashboardu neměla kam psát.
-->

<!-- seznam aktivit dne + velká mapa všech tras dne (plní GpxCalendar.openDayModal) -->
<div class="modal fade" id="gpxDayModal" tabindex="-1" aria-labelledby="gpxDayModalTitle" aria-hidden="true">
    <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable modal-xl gpx-day-dialog">
        <div class="modal-content">
            <div class="modal-header">
                <h5 class="modal-title" id="gpxDayModalTitle">Aktivity dne</h5>
                <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavřít"></button>
            </div>
            <div class="modal-body">
                <div class="row g-3">
                    <div class="col-12 col-lg-4">
                        <div id="gpxDayModalList"></div>
                        <p class="gpx-day-summary mb-0" id="gpxDayModalSummary" data-role="gpx-day-summary"
                           style="display:none"></p>
                    </div>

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

<!-- detail aktivity (fáze 8/25) – široký dvousloupcový modal, plní GpxCalendar.showActivity() -->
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

                    <div class="col-12 col-lg-7">
                        <div class="d-none" id="gpxActivityModalMapWrap" data-role="gpx-activity-map-wrap">
                            <div class="d-flex align-items-center gap-2 mb-1">
                                <i class="bi bi-map"></i>
                                <span class="small fw-semibold">Mapa trasy</span>
                                <span class="text-muted small" id="gpxActivityModalMapMeta"></span>
                            </div>
                            <div id="gpxActivityModalMap" class="gpx-map gpx-map-detail" data-role="gpx-activity-map"></div>
                        </div>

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

<!-- modal dne (fáze 13) – plní ho assets/js/modals/day.js (přidání/úprava/smazání tréninků) -->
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

<!-- modal opakování (fáze 14) – plní ho assets/js/modals/series.js -->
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

<!-- modal kopírování plánu (fáze 17) – plní ho assets/js/modals/copy_plan.js -->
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

<!-- modal nové aktivity (GPX/TCX) – plní ho assets/js/modals/activity.js (převzato z index.php) -->
<div class="modal fade" id="addActivityModal" tabindex="-1" aria-labelledby="addActivityModalTitle" aria-hidden="true">
    <div class="modal-dialog modal-dialog-centered modal-xl modal-dialog-scrollable modal-fullscreen-md-down">
        <div class="modal-content">
            <div class="modal-header">
                <h5 class="modal-title" id="addActivityModalTitle">Nová aktivita</h5>
                <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavřít"></button>
            </div>

            <div class="modal-body" id="addActivityBody">
                <div class="activity-drop-overlay" aria-hidden="true">
                    <i class="bi bi-file-earmark-arrow-up"></i>
                    <span>Přetáhni sem GPX/TCX</span>
                </div>

                <div class="row g-3 activity-layout">
                    <!-- levý sloupec: formulář -->
                    <div class="col-12 col-lg-7">
                        <form id="addActivityForm" novalidate>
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

                                <!-- HR zóny – časy v pásmech; meze a názvy jsou v config.php (HR_ZONES) -->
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

                    <!-- pravý sloupec: dropzone, hlášky k souboru, mapa trasy -->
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

                        <!-- mapa trasy z nahraného souboru (Leaflet) -->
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
<script src="<?= $asset('/assets/js/modals/unit.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/sport.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/training.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/plan.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/day.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/series.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/copy_plan.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/activity.js') ?>"></script>
<script src="<?= $asset('/assets/js/app.js') ?>"></script>
<!-- logika dashboardu (routa #/dashboard) – až po app.js, aby mohla přidat routu -->
<script src="<?= $asset('/assets/js/dashboard.js') ?>"></script>















</body>
</html>
