<?php
/**
 * API – přihlášení, odhlášení a stav relace.
 *
 * POST ?action=login  ... ověří jméno + heslo a nastaví session
 *                         (tělo jako multipart/form-data nebo urlencoded:
 *                          username, password, csrf_token)
 * GET  ?action=check  ... {"logged":bool,"username":string|null} – veřejné,
 *                         pro budoucí použití (frontend / jiné stránky)
 * POST ?action=logout ... zruší session (CSRF jako u ostatních POSTů)
 *
 * POZOR: tenhle endpoint musí zůstat dostupný i bez přihlášení – ve fázi C,
 * až bootstrap.php začne vracet 401, patří sem výjimka (stejně jako
 * bootstrap.php?action=csrf).
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

// Rate limiting – kolik neúspěšných pokusů a v jakém okně (v sekundách).
const LOGIN_MAX_ATTEMPTS   = 5;
const LOGIN_WINDOW_SECONDS = 600; // 10 minut

// Náhodný bcrypt hash pro password_verify u neexistujícího účtu – aby ověření
// trvalo stejně dlouho a nešlo z času poznat, která jména existují.
const LOGIN_DUMMY_HASH = '$2y$10$usesomesillystringfore7hnbRJHxXVLeakoG8K30oukPsA.ztMG';

$action = (string) ($_GET['action'] ?? '');

switch ($action) {
    // -------------------------------------------------------------
    // POST ?action=login – přihlášení
    // -------------------------------------------------------------
    case 'login':
        require_post();
        check_csrf();

        // Kdo je opravdu přihlášený, poznáme podle $_SESSION['username']
        // (nastavuje se jen tady po úspěšném ověření). FÁZE B: bootstrap.php
        // zatím dosazuje $_SESSION['user_id'] = 1, takže auto-dosazenou
        // identitu před ověřením zahodíme – jinak by i neúspěšný pokus
        // vypadal jako přihlášený a login.php by přesměroval na index.php.
        if (!empty($_SESSION['username'])) {
            json_ok(['redirect' => 'index.php']);
        }
        unset($_SESSION['user_id'], $_SESSION['username']);

        $username = trim((string) ($_POST['username'] ?? ''));
        $password = (string) ($_POST['password'] ?? '');

        if ($username === '' || $password === '') {
            json_err('Vyplň jméno i heslo.', 400);
        }

        // --- Rate limiting -------------------------------------------
        $now      = time();
        $attempts = $_SESSION['login_attempts'] ?? null;

        if (!is_array($attempts)
            || !isset($attempts['count'], $attempts['first'])
            || ($now - (int) $attempts['first']) >= LOGIN_WINDOW_SECONDS
        ) {
            $attempts = ['count' => 0, 'first' => $now];
        }

        if ((int) $attempts['count'] >= LOGIN_MAX_ATTEMPTS) {
            $waitMin = (int) ceil((LOGIN_WINDOW_SECONDS - ($now - (int) $attempts['first'])) / 60);
            json_err(
                'Příliš mnoho pokusů o přihlášení, zkus to znovu za '
                . max(1, $waitMin) . ' min.',
                429
            );
        }

        // --- Ověření -------------------------------------------------
        $stmt = db()->prepare(
            'SELECT id, username, password_hash
               FROM users
              WHERE username = :u
                AND is_active = 1
              LIMIT 1'
        );
        $stmt->execute(['u' => $username]);
        $user = $stmt->fetch();

        $hash = is_array($user) ? (string) $user['password_hash'] : LOGIN_DUMMY_HASH;

        // Stejná hláška pro neexistující účet i pro špatné heslo – nic
        // neprozrazujeme (jinak jde ověřit, která jména v systému jsou).
        if (!is_array($user) || !password_verify($password, $hash)) {
            $attempts['count'] = (int) $attempts['count'] + 1;
            $_SESSION['login_attempts'] = $attempts;

            json_err('Neplatné jméno nebo heslo.', 401);
        }

        // --- Úspěch --------------------------------------------------
        // Nové ID relace (ochrana proti session fixation).
        session_regenerate_id(true);

        $_SESSION['user_id']  = (int) $user['id'];
        $_SESSION['username'] = (string) $user['username'];

        // Po přihlášení nový CSRF token (starý platil pro nepřihlášenou relaci).
        unset($_SESSION['login_attempts'], $_SESSION['csrf_token']);

        json_ok([
            'redirect' => 'index.php',
            'username' => $_SESSION['username'],
        ]);

    // -------------------------------------------------------------
    // GET ?action=check – stav relace (veřejné)
    // -------------------------------------------------------------
    case 'check':
        require_method('GET');

        // FÁZE B: bootstrap.php zatím dosazuje user_id = 1, proto se „přihlášen“
        // určuje podle jména v session – to nastavuje jen úspěšný login.
        $loggedIn = !empty($_SESSION['username']);

        json_ok([
            'logged'   => $loggedIn,
            'username' => $loggedIn ? (string) $_SESSION['username'] : null,
        ]);

    // -------------------------------------------------------------
    // POST ?action=logout – odhlášení
    // -------------------------------------------------------------
    case 'logout':
        require_post();
        check_csrf();

        $_SESSION = [];

        if (ini_get('session.use_cookies')) {
            $params = session_get_cookie_params();
            setcookie(
                (string) session_name(),
                '',
                [
                    'expires'  => time() - 42000,
                    'path'     => $params['path'],
                    'domain'   => $params['domain'],
                    'secure'   => (bool) $params['secure'],
                    'httponly' => (bool) $params['httponly'],
                    'samesite' => $params['samesite'] ?? 'Lax',
                ]
            );
        }

        session_destroy();

        json_ok(['redirect' => 'login.php']);

    // -------------------------------------------------------------
    default:
        json_err('Neznámá akce (očekávám login, check nebo logout).', 400);
}
