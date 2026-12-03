<?php
/**
 * API bootstrap – společný základ pro všechny /api/*.php endpointy.
 *
 * Co dělá:
 *  - načte config
 *  - spustí session a nastaví $_SESSION['user_id'] (zatím single-user = 1)
 *  - poskytne PDO připojení (db())
 *  - JSON helpery (json_ok / json_err)
 *  - CSRF ochranu (csrf_token / check_csrf)
 *  - kontrolu metody (require_post) a aktuálního uživatele (current_user_id)
 *
 * Použití v endpointu:
 *   require_once __DIR__ . '/bootstrap.php';
 *   require_post();
 *   check_csrf();
 *   json_ok(['neco' => 1]);
 *
 * Přímé otevření /api/bootstrap.php?action=csrf vrací JSON s CSRF tokenem
 * (používá frontend při inicializaci).
 */

declare(strict_types=1);

require_once __DIR__ . '/../config/config.php';

// ------------------------------------------------------------------
// Chyby nikdy nesmí rozbít JSON odpověď (žádné HTML warningy)
// ------------------------------------------------------------------
error_reporting(E_ALL);
ini_set('display_errors', '0');
ini_set('log_errors', '1');

// ------------------------------------------------------------------
// Session
// ------------------------------------------------------------------
if (session_status() === PHP_SESSION_NONE) {
    $isHttps = (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off')
        || (($_SERVER['SERVER_PORT'] ?? '') === '443');

    session_set_cookie_params([
        'lifetime' => 0,
        'path'     => '/',
        'httponly' => true,
        'secure'   => $isHttps,
        'samesite' => 'Lax',
    ]);
    session_start();
}

// Zatím single-user: když v session není uživatel, dosadíme 1.
// Celý kód ale pracuje s user_id, takže přihlášení půjde doplnit později.
if (!isset($_SESSION['user_id'])) {
    $_SESSION['user_id'] = 1;
}

// ------------------------------------------------------------------
// PDO – lazy singleton
// ------------------------------------------------------------------
function db(): PDO
{
    static $pdo = null;

    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $dsn = 'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=' . DB_CHARSET;

    $pdo = new PDO($dsn, DB_USER, DB_PASS, [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false, // skutečné prepared statements
    ]);

    return $pdo;
}

// ------------------------------------------------------------------
// JSON helpery
// ------------------------------------------------------------------

/**
 * Úspěšná odpověď: {"ok":true,"data":...} + exit
 *
 * @param mixed $data
 */
function json_ok($data = []): void
{
    http_response_code(200);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(
        ['ok' => true, 'data' => $data],
        JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
    );
    exit;
}

/**
 * Chybová odpověď: {"ok":false,"error":"..."} + exit
 */
function json_err(string $msg, int $code = 400): void
{
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(
        ['ok' => false, 'error' => $msg],
        JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
    );
    exit;
}

// Neodchycená výjimka (např. DB nedostupná) = JSON 500, ne HTML stránka
set_exception_handler(static function (Throwable $e): void {
    error_log('[API] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());

    $host = (string) ($_SERVER['SERVER_NAME'] ?? '');
    $isLocal = in_array($host, ['localhost', '127.0.0.1', '::1', '[::1]'], true);

    json_err(
        $isLocal ? 'Chyba serveru: ' . $e->getMessage() : 'Chyba serveru.',
        500
    );
});

// ------------------------------------------------------------------
// CSRF
// ------------------------------------------------------------------

/**
 * Vrátí CSRF token, případně ho vygeneruje a uloží do session.
 */
function csrf_token(): string
{
    if (!isset($_SESSION['csrf_token']) || !is_string($_SESSION['csrf_token']) || $_SESSION['csrf_token'] === '') {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }

    return $_SESSION['csrf_token'];
}

/**
 * Ověří hlavičku X-CSRF-Token proti hodnotě v session.
 * U multipart formulářů (nahrání souboru) se přijme i pole `csrf_token`
 * v těle – některá prostředí hlavičku X-CSRF-Token zahodí.
 * Při neúspěchu ukončí request s 403 (důvod je v hlášce, ať se dá dohledat,
 * proč token nesedí – chybějící cookie, vypršelá relace, jiný token).
 */
function check_csrf(): void
{
    $sent = '';

    if (isset($_SERVER['HTTP_X_CSRF_TOKEN']) && is_string($_SERVER['HTTP_X_CSRF_TOKEN'])) {
        $sent = $_SERVER['HTTP_X_CSRF_TOKEN'];
    } elseif (function_exists('getallheaders')) {
        foreach (getallheaders() as $name => $value) {
            if (strcasecmp((string) $name, 'X-CSRF-Token') === 0) {
                $sent = (string) $value;
                break;
            }
        }
    }

    if ($sent === '' && isset($_POST['csrf_token']) && is_string($_POST['csrf_token'])) {
        $sent = $_POST['csrf_token'];
    }

    $expected = $_SESSION['csrf_token'] ?? '';
    $cookieName = (string) session_name();
    $hasCookie = isset($_COOKIE[$cookieName]) && is_string($_COOKIE[$cookieName]) && $_COOKIE[$cookieName] !== '';

    if (is_string($expected) && $expected !== '' && $sent !== '' && hash_equals($expected, $sent)) {
        return;
    }

    if (!$hasCookie && $sent === '') {
        $reason = 'request nemá token ani session cookie';
    } elseif ($sent === '') {
        $reason = 'request neobsahuje token';
    } elseif (!$hasCookie) {
        $reason = 'chybí session cookie (prohlížeč ji neposlal)';
    } elseif (!is_string($expected) || $expected === '') {
        $reason = 'relace vypršela';
    } else {
        $reason = 'token nesouhlasí s relací';
    }

    json_err('Neplatný CSRF token (' . $reason . '). Obnov stránku a zkus to znovu.', 403);
}

// ------------------------------------------------------------------
// Metoda / uživatel
// ------------------------------------------------------------------

/**
 * Povolí jen uvedené HTTP metody (jinak 405 s hlavičkou Allow).
 *
 * @param string ...$methods např. require_method('GET', 'POST')
 */
function require_method(string ...$methods): void
{
    $allowed = array_map('strtoupper', $methods);
    $current = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));

    if (!in_array($current, $allowed, true)) {
        header('Allow: ' . implode(', ', $allowed));
        json_err('Povolená metoda je ' . implode(', ', $allowed) . '.', 405);
    }
}

/**
 * Povolí jen POST (jinak 405).
 */
function require_post(): void
{
    require_method('POST');
}

/**
 * Přečte JSON tělo requestu (u POST/PUT/DELETE).
 * Prázdné tělo = [], neplatný JSON = 400.
 */
function json_body(): array
{
    $raw = file_get_contents('php://input');

    if ($raw === false || trim($raw) === '') {
        return [];
    }

    $data = json_decode($raw, true);

    if (!is_array($data)) {
        json_err('Neplatný JSON v těle requestu.', 400);
    }

    return $data;
}

/**
 * ID přihlášeného uživatele (zatím vždy 1).
 */
function current_user_id(): int
{
    return (int) ($_SESSION['user_id'] ?? 1);
}

// ------------------------------------------------------------------
// Přímý přístup na /api/bootstrap.php?action=csrf
// (když je soubor pouze includován, tato část se nespustí)
// ------------------------------------------------------------------
if (basename((string) ($_SERVER['SCRIPT_FILENAME'] ?? '')) === 'bootstrap.php') {
    $action = $_GET['action'] ?? '';

    if ($action === 'csrf') {
        json_ok(['csrf' => csrf_token()]);
    }

    json_err('Neznámá akce.', 400);
}
