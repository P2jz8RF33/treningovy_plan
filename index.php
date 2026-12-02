<?php
/**
 * SPA entry – HTML shell.
 * Views (kalendář / knihovna) si renderuje JS, tady je jen kostra.
 */

declare(strict_types=1);

require_once __DIR__ . '/config/config.php';

$base = rtrim(BASE_URL, '/'); // '' = relativní cesty
?>
<!DOCTYPE html>
<html lang="cs">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Tréninkové plány</title>

    <link rel="stylesheet" href="<?= htmlspecialchars($base, ENT_QUOTES, 'UTF-8') ?>/vendor/bootstrap/css/bootstrap.min.css">
    <link rel="stylesheet" href="<?= htmlspecialchars($base, ENT_QUOTES, 'UTF-8') ?>/vendor/bootstrap-icons/bootstrap-icons.css">
    <link rel="stylesheet" href="<?= htmlspecialchars($base, ENT_QUOTES, 'UTF-8') ?>/assets/css/app.css">
</head>
<body>

<nav id="mainNavbar" class="navbar navbar-expand navbar-light bg-white border-bottom fixed-top">
    <div class="container-fluid">
        <a class="navbar-brand d-flex align-items-center gap-2" href="#/kalendar">
            <i class="bi bi-calendar3"></i>
            <span>Tréninkové plány</span>
        </a>
        <ul class="navbar-nav me-auto" id="mainMenu">
            <!-- tlačítka menu doplníme v další fázi (data-route="#/kalendar" atd.) -->
        </ul>
    </div>
</nav>

<main id="app" class="container-fluid pt-5 mt-4">
    <div id="view-calendar"></div>
    <div id="view-library" style="display:none">
        <div class="row g-3">
            <div class="col-3">
                <div class="card h-100">
                    <div class="card-header py-2 small fw-semibold">Šablony</div>
                    <div class="card-body">
                        <p class="text-muted small mb-0">Šablony (přijde v další fázi)</p>
                    </div>
                </div>
            </div>

            <div class="col-5">
                <div class="card h-100">
                    <div class="card-header py-2 small fw-semibold">Složení</div>
                    <div class="card-body">
                        <p class="text-muted small mb-0">Složení (přijde v další fázi)</p>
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

<div id="toastContainer"></div>

<script>
    window.APP_BASE = '<?= htmlspecialchars($base, ENT_QUOTES, 'UTF-8') ?>';
</script>
<script src="<?= htmlspecialchars($base, ENT_QUOTES, 'UTF-8') ?>/vendor/jquery/jquery.min.js"></script>
<script src="<?= htmlspecialchars($base, ENT_QUOTES, 'UTF-8') ?>/vendor/bootstrap/js/bootstrap.bundle.min.js"></script>
<script src="<?= htmlspecialchars($base, ENT_QUOTES, 'UTF-8') ?>/vendor/dropzone/dropzone.min.js"></script>
<script src="<?= htmlspecialchars($base, ENT_QUOTES, 'UTF-8') ?>/assets/js/api.js"></script>
<script src="<?= htmlspecialchars($base, ENT_QUOTES, 'UTF-8') ?>/assets/js/ui.js"></script>
<script src="<?= htmlspecialchars($base, ENT_QUOTES, 'UTF-8') ?>/assets/js/views/library.js"></script>
<script src="<?= htmlspecialchars($base, ENT_QUOTES, 'UTF-8') ?>/assets/js/modals/unit.js"></script>
<script src="<?= htmlspecialchars($base, ENT_QUOTES, 'UTF-8') ?>/assets/js/app.js"></script>
</body>
</html>
