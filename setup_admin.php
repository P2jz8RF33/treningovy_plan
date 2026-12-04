<?php
/**
 * JEDNORÁZOVÝ skript: vytvoří prvního uživatele s id = 1.
 *
 * Proč id = 1: všechny existující řádky v DB (trainings, training_units,
 * plans, day_trainings…) mají user_id = 1, takže první účet musí mít stejné id.
 *
 * Použití (z příkazové řádky, v rootu aplikace):
 *   php setup_admin.php                  → zeptá se na jméno i heslo
 *   php setup_admin.php admin            → zeptá se jen na heslo
 *   php setup_admin.php admin Heslo123   → neptá se na nic
 *
 * Skript je idempotentní: když uživatel s id=1 existuje, nic nemění.
 * PO POUŽITÍ SMAZAT – obsahuje cestu k DB a nikdy se nepoužívá opakovaně.
 */

declare(strict_types=1);

// Jen z konzole – přes web by tohle mohl spustit kdokoli.
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit("Tento skript lze spustit jen z příkazové řádky.\n");
}

require_once __DIR__ . '/config/config.php';

/**
 * Vypíše chybu a skončí s nenulovým kódem.
 */
function fail(string $msg): void
{
    fwrite(STDERR, 'CHYBA: ' . $msg . "\n");
    exit(1);
}

/** Přečte řádek z konzole (trim). */
function ask(string $prompt, string $default = ''): string
{
    echo $prompt;
    $line = fgets(STDIN);

    if ($line === false) {
        return $default;
    }

    $line = trim($line);

    return $line === '' ? $default : $line;
}

// ------------------------------------------------------------------
// 1) Připojení k DB
// ------------------------------------------------------------------
$dsn = 'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=' . DB_CHARSET;

try {
    $pdo = new PDO($dsn, DB_USER, DB_PASS, [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
    ]);
} catch (PDOException $e) {
    fail('nepřipojil jsem se k databázi ' . DB_NAME . ' na ' . DB_HOST . ' (' . $e->getMessage() . ')');
}

echo "Databáze: " . DB_NAME . " @ " . DB_HOST . "\n";

// ------------------------------------------------------------------
// 2) Existuje tabulka users?
// ------------------------------------------------------------------
try {
    $pdo->query('SELECT 1 FROM users LIMIT 1');
} catch (PDOException $e) {
    fail("tabulka 'users' neexistuje – pusť nejdřív sql/auth.sql (třeba v Admineru).");
}

// ------------------------------------------------------------------
// 3) Už tam id = 1 je?
// ------------------------------------------------------------------
$stmt = $pdo->prepare('SELECT id, username FROM users WHERE id = 1');
$stmt->execute();
$existing = $stmt->fetch();

if (is_array($existing)) {
    echo "Uživatel id=1 už existuje (" . $existing['username'] . ") – přeskakuji, nic neměním.\n";
    echo "Heslo tímhle skriptem měnit nelze. Změna: v Admineru\n";
    echo "  UPDATE users SET password_hash = '<hash>' WHERE id = 1;\n";
    echo "kde hash vygeneruješ přes: php -r \"echo password_hash('NoveHeslo', PASSWORD_DEFAULT);\"\n";
    exit(0);
}

// ------------------------------------------------------------------
// 4) Vstupy (argumenty → dotaz jen na to, co chybí)
// ------------------------------------------------------------------
$args     = array_slice($argv, 1);
$username = $args[0] ?? '';
$password = $args[1] ?? '';

if ($username === '') {
    $username = ask('Uživatelské jméno [admin]: ', 'admin');
}

if ($password === '') {
    echo "POZOR: heslo bude při psaní vidět (Windows nemá 'stty -echo').\n";
    $password = ask('Heslo (min. 6 znaků): ');
}

// ------------------------------------------------------------------
// 5) Validace
// ------------------------------------------------------------------
if (!preg_match('/^[A-Za-z0-9._-]{3,50}$/', $username)) {
    fail('jméno musí mít 3–50 znaků a jen písmena, číslice, tečku, podtržítko nebo pomlčku.');
}

if (strlen($password) < 6) {
    fail('heslo musí mít aspoň 6 znaků.');
}

$stmt = $pdo->prepare('SELECT id FROM users WHERE username = :u LIMIT 1');
$stmt->execute(['u' => $username]);

if ($stmt->fetch() !== false) {
    fail('uživatel "' . $username . '" už existuje (ale s jiným id) – zvol jiné jméno.');
}

// ------------------------------------------------------------------
// 6) Vložení
// ------------------------------------------------------------------
$hash = password_hash($password, PASSWORD_DEFAULT);

if (!is_string($hash) || $hash === '') {
    fail('nepodařilo se vytvořit hash hesla.');
}

try {
    $stmt = $pdo->prepare(
        'INSERT INTO users (id, username, password_hash, is_active, created_at, updated_at)
         VALUES (1, :u, :h, 1, NOW(), NOW())'
    );
    $stmt->execute(['u' => $username, 'h' => $hash]);
} catch (PDOException $e) {
    fail('vložení selhalo (' . $e->getMessage() . ')');
}

// ------------------------------------------------------------------
// 7) Kontrola, že se hash opravdu ověří
// ------------------------------------------------------------------
$stmt = $pdo->prepare('SELECT id, username, password_hash FROM users WHERE id = 1');
$stmt->execute();
$created = $stmt->fetch();

if (!is_array($created) || !password_verify($password, (string) $created['password_hash'])) {
    fail('uživatel se vložil, ale password_verify(heslo, hash) neprošlo – heslo si nastav znovu.');
}

echo "\nHotovo: uživatel \"" . $created['username'] . "\" (id=" . $created['id'] . ") byl vytvořen.\n";
echo "  hash: " . $created['password_hash'] . "\n";
echo "  ověření hesla: OK\n\n";
echo "Přihlas se na login.php. Potom tenhle soubor SMAŽ (setup_admin.php).\n";
