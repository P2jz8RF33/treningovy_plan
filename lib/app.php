<?php
/**
 * Společné helpery pro PHP stránky i API.
 *
 * Proč samostatný soubor: session se startuje na třech místech
 * (api/bootstrap.php, login.php, index.php) a všude musí mít stejné
 * parametry cookie – jinak by prohlížeč mohl držet víc relací.
 * Stejně tak cache-busting odkazů na assety (?v=<čas změny>).
 */

declare(strict_types=1);

require_once __DIR__ . '/../config/config.php';

/**
 * Spustí session se stejnými parametry pro celou aplikaci.
 * Když už session běží (nebo je po session_destroy()), nic nedělá.
 */
function app_session_start(): void
{
    if (session_status() !== PHP_SESSION_NONE) {
        return;
    }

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

/**
 * Cesta k assetu s cache-bustingem (?v=<čas změny souboru>) – po nahrání nové
 * verze na server si prohlížeč neveme starý soubor z cache.
 *
 * @param string $path cesta začínající "/" (např. "/assets/css/app.css")
 */
function asset_url(string $path): string
{
    $base = rtrim(BASE_URL, '/');       // '' = relativní cesty
    $file = dirname(__DIR__) . $path;   // lib/ leží v rootu aplikace

    $version = is_file($file) ? (string) filemtime($file) : '1';

    return htmlspecialchars($base . $path . '?v=' . $version, ENT_QUOTES, 'UTF-8');
}
