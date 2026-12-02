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
    <div id="view-library" style="display:none"></div>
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
<script src="<?= htmlspecialchars($base, ENT_QUOTES, 'UTF-8') ?>/assets/js/app.js"></script>
</body>
</html>
