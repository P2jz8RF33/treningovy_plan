<?php
/**
 * Přihlašovací stránka – stojí mimo SPA (index.php).
 *
 * Záměrně nenačítá api/bootstrap.php: ten v single-user režimu dosazuje
 * $_SESSION['user_id'] = 1, takže by login stránka vždycky přesměrovala.
 *
 * Úspěšné přihlášení obstarává api/auth.php?action=login (JS níže).
 */

declare(strict_types=1);

require_once __DIR__ . '/lib/app.php';

app_session_start();

// Přihlášený nemá na login co dělat.
// FÁZE B: „opravdu přihlášen“ = v session je i jméno (nastavuje ho jen
// úspěšný login v api/auth.php), protože user_id zatím dosazuje bootstrap.php.
if (!empty($_SESSION['user_id']) && !empty($_SESSION['username'])) {
    header('Location: index.php');
    exit;
}

// CSRF token pro formulář – stejný klíč, jaký kontroluje check_csrf() v API.
if (empty($_SESSION['csrf_token']) || !is_string($_SESSION['csrf_token'])) {
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
}
$csrf = (string) $_SESSION['csrf_token'];

// Login stránku necachovat (jinak se po odhlášení vrátí tlačítkem Zpět).
header('Cache-Control: no-store, no-cache, must-revalidate');
?>
<!DOCTYPE html>
<html lang="cs">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Přihlášení – Tréninkové plány</title>

    <link rel="stylesheet" href="<?= asset_url('/vendor/bootstrap/css/bootstrap.min.css') ?>">
    <link rel="stylesheet" href="<?= asset_url('/vendor/bootstrap-icons/bootstrap-icons.css') ?>">
    <link rel="stylesheet" href="<?= asset_url('/assets/css/app.css') ?>">
</head>
<body class="bg-light">

<main class="min-vh-100 d-flex align-items-center justify-content-center p-3">
    <div class="card shadow-sm w-100" style="max-width: 400px;">
        <div class="card-body p-4">
            <h1 class="h4 text-center mb-1">
                <span aria-hidden="true">🏋️</span> Tréninkové plány
            </h1>
            <p class="text-muted text-center mb-4">Přihlášení</p>

            <form id="loginForm"
                  action="<?= htmlspecialchars(rtrim(BASE_URL, '/') . '/api/auth.php?action=login', ENT_QUOTES, 'UTF-8') ?>"
                  method="post">
                <input type="hidden" name="csrf_token"
                       value="<?= htmlspecialchars($csrf, ENT_QUOTES, 'UTF-8') ?>">

                <div class="mb-3">
                    <label for="username" class="form-label">Jméno</label>
                    <input type="text" class="form-control" id="username" name="username"
                           autocomplete="username" autocapitalize="none" spellcheck="false"
                           maxlength="50" required autofocus>
                </div>

                <div class="mb-3">
                    <label for="password" class="form-label">Heslo</label>
                    <input type="password" class="form-control" id="password" name="password"
                           autocomplete="current-password" required>
                </div>

                <div id="loginError" class="text-danger small mb-3" role="alert" aria-live="polite"></div>

                <button type="submit" class="btn btn-primary w-100" id="loginSubmit">
                    Přihlásit se
                </button>
            </form>
        </div>
    </div>
</main>

<script>
    window.APP_BASE = '<?= htmlspecialchars(rtrim(BASE_URL, '/'), ENT_QUOTES, 'UTF-8') ?>';
</script>
<script src="<?= asset_url('/assets/js/login.js') ?>"></script>
</body>
</html>
