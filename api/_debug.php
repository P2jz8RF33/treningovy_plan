<?php
/**
 * DOČASNÝ diagnostický skript – až problém vyřešíme, SMAŽ HO.
 * Otevři v prohlížeči: /api/_debug.php
 */

ini_set('display_errors', '1');
ini_set('log_errors', '1');
error_reporting(E_ALL);

$out = [];
$out[] = 'PHP verze: ' . PHP_VERSION;
$out[] = 'SAPI: ' . PHP_SAPI;
$out[] = 'output_buffering: ' . (ini_get('output_buffering') !== '' ? ini_get('output_buffering') : '(prazdne)');
$out[] = 'session.save_path: ' . (session_save_path() !== '' ? session_save_path() : '(default)');
$out[] = 'pdo_mysql: ' . (extension_loaded('pdo_mysql') ? 'ano' : 'NE');
$out[] = 'mbstring: ' . (extension_loaded('mbstring') ? 'ano' : 'NE');
$out[] = 'fileinfo: ' . (extension_loaded('fileinfo') ? 'ano' : 'NE');
$out[] = 'open_basedir: ' . (ini_get('open_basedir') !== '' ? ini_get('open_basedir') : '(neni)');
$out[] = str_repeat('-', 60);

$out[] = '1) config.php';
try {
    require __DIR__ . '/../config/config.php';
    $out[] = '   OK: DB_HOST=' . DB_HOST . ' DB_NAME=' . DB_NAME . ' DB_USER=' . DB_USER
        . ' DB_PASS=' . (DB_PASS === '' ? '(prazdne)' : '(vyplneno, ' . strlen(DB_PASS) . ' znaku)');
} catch (Throwable $e) {
    $out[] = '   CHYBA: ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine();
    exit(implode("\n", $out) . "\n");
}

$out[] = '2) bootstrap.php';
try {
    require __DIR__ . '/bootstrap.php';
    ini_set('display_errors', '1');
    $out[] = '   OK: nacten, user_id=' . ($_SESSION['user_id'] ?? '?')
        . ', csrf=' . substr(csrf_token(), 0, 12) . '...';
} catch (Throwable $e) {
    $out[] = '   CHYBA: ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine();
    exit(implode("\n", $out) . "\n");
}

$out[] = '3) PDO dotaz';
try {
    $st = db()->query('SELECT COUNT(*) AS c FROM sport_types');
    $row = $st->fetch();
    $out[] = '   OK: pripojeno, sport_types=' . (int) $row['c'] . ' radku';
} catch (Throwable $e) {
    $out[] = '   CHYBA: ' . $e->getMessage();
}

$out[] = str_repeat('-', 60);
$out[] = 'KONEC. (Tento soubor potom smaz: /api/_debug.php)';

header('Content-Type: text/plain; charset=utf-8');
echo implode("\n", $out) . "\n";
