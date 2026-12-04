<?php
/**
 * SPA entry – HTML shell.
 * Views (kalendář / knihovna) si renderuje JS, tady je jen kostra.
 */

declare(strict_types=1);

require_once __DIR__ . '/config/config.php';
require_once __DIR__ . '/lib/app.php';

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
    <link rel="stylesheet" href="<?= $asset('/assets/css/app.css') ?>">
</head>
<body>

<nav id="mainNavbar" class="navbar navbar-expand navbar-light bg-white border-bottom fixed-top py-2">
    <div class="container-fluid d-flex align-items-center gap-3">
        <a class="navbar-brand d-flex align-items-center gap-2 mb-0" href="#/kalendar">
            <span aria-hidden="true">🏋️</span>
            <span class="d-none d-md-inline">Tréninkové plány</span>
        </a>

        <div class="d-flex align-items-center gap-2 flex-grow-1 justify-content-center" id="planBar">
            <button type="button" id="btnNewPlan" class="btn btn-sm btn-primary text-nowrap">
                <i class="bi bi-plus-lg"></i> Nový plán
            </button>

            <div class="dropdown" id="planDropdown">
                <button type="button" id="planDropdownBtn"
                        class="btn btn-sm btn-light border dropdown-toggle"
                        data-bs-toggle="dropdown" aria-expanded="false">
                    <span class="text-muted">Aktuální plán:</span>
                    <span id="planDropdownLabel">žádný</span>
                </button>
                <ul class="dropdown-menu" id="plansDropdownMenu">
                    <li><span class="dropdown-item-text small text-muted">Zatím žádné plány</span></li>
                </ul>
            </div>
        </div>

        <ul class="navbar-nav flex-row align-items-center gap-1" id="mainMenu">
            <li class="nav-item">
                <button type="button" id="btnSetDefaultPlan" class="btn btn-sm btn-light nav-icon-btn"
                        disabled title="Nastavit jako výchozí plán">
                    <i class="bi bi-star"></i>
                    <span class="d-none d-lg-inline">Nastavit default</span>
                </button>
            </li>
            <li class="nav-item">
                <button type="button" id="btnCopyPlan" class="btn btn-sm btn-light nav-icon-btn"
                        disabled title="Zkopírovat plán">
                    <i class="bi bi-clipboard"></i>
                    <span class="d-none d-lg-inline">Zkopírovat plán</span>
                </button>
            </li>
            <li class="nav-item">
                <button type="button" id="btnDeletePlan" class="btn btn-sm btn-light nav-icon-btn text-danger"
                        disabled title="Smazat plán">
                    <i class="bi bi-trash"></i>
                    <span class="d-none d-lg-inline">Smazat plán</span>
                </button>
            </li>
            <li class="nav-item">
                <a class="nav-link" href="#/treninky" data-route="#/treninky" title="Knihovna tréninků">
                    <i class="bi bi-collection"></i>
                    <span class="d-none d-lg-inline">Knihovna</span>
                </a>
            </li>
            <li class="nav-item">
                <button type="button" id="btnEditSports" class="btn btn-sm btn-light nav-icon-btn"
                        title="Editovat sporty">
                    <i class="bi bi-tags"></i>
                    <span class="d-none d-lg-inline">Editovat sporty</span>
                </button>
            </li>
        </ul>
    </div>
</nav>

<main id="app" class="container-fluid pt-5 mt-4">
    <div id="view-calendar"></div>
    <div id="view-library" style="display:none">
        <div class="row g-3">
            <div class="col-3">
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

            <div class="col-5">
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

            <div class="col-4">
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
</main>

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

<div id="toastContainer"></div>

<script>
    window.APP_BASE = '<?= htmlspecialchars($base, ENT_QUOTES, 'UTF-8') ?>';
</script>
<script src="<?= $asset('/vendor/jquery/jquery.min.js') ?>"></script>
<script src="<?= $asset('/vendor/bootstrap/js/bootstrap.bundle.min.js') ?>"></script>
<script src="<?= $asset('/vendor/dropzone/dropzone.min.js') ?>"></script>
<script src="<?= $asset('/assets/js/api.js') ?>"></script>
<script src="<?= $asset('/assets/js/ui.js') ?>"></script>
<script src="<?= $asset('/assets/js/views/calendar.js') ?>"></script>
<script src="<?= $asset('/assets/js/views/library.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/unit.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/sport.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/training.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/plan.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/day.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/series.js') ?>"></script>
<script src="<?= $asset('/assets/js/modals/copy_plan.js') ?>"></script>
<script src="<?= $asset('/assets/js/app.js') ?>"></script>
</body>
</html>
