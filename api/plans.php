<?php
/**
 * API – p  lány tréninků (plans + generované plan_days).
 *
 * GET                          ... seznam plánů uživatele
 *                                  (id, name, date_from, date_to, is_default, created_at)
 * GET    ?id=N                 ... detail plánu + days_count a has_default (pro UI)
 * POST                         ... nový plán (JSON: name, date_from, date_to)
 *                                  – vytvoří plán a vygeneruje plan_days pro všechny dny
 *                                  – první plán uživatele se rovnou stane výchozím
 * POST   ?action=set_default&id=N ... nastaví plán jako výchozí (vždy jen jeden)
 * PUT    ?id=N                 ... přejmenování (JSON: name); rozsah date_from/date_to je neměnný
 * DELETE ?id=N                 ... soft delete (is_deleted = 1, is_default = 0)
 *
 * Vše je vázané na current_user_id(), cizí plán nelze číst ani měnit.
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

// Sloupce plánu (jednotné pro GET i návraty z CRUD)
const PLAN_COLUMNS = 'p.id, p.name, p.date_from, p.date_to, p.is_default, p.created_at, p.updated_at';

// Strop rozsahu plánu – ochrana proti generování statisíců řádků v plan_days
const PLAN_MAX_DAYS = 3660;

$method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
require_method('GET', 'POST', 'PUT', 'DELETE');

$userId = current_user_id();

switch ($method) {
    // -------------------------------------------------------------
    // GET – seznam plánů / detail jednoho plánu
    // -------------------------------------------------------------
    case 'GET':
        $idParam = $_GET['id'] ?? null;

        if ($idParam !== null && $idParam !== '') {
            json_ok(fetch_plan_detail(require_plan_id(), $userId));
        }

        $stmt = db()->prepare(
            'SELECT ' . PLAN_COLUMNS . '
               FROM plans p
              WHERE p.user_id = :uid
                AND p.is_deleted = 0
              ORDER BY p.created_at DESC, p.id DESC'
        );

        $stmt->execute(['uid' => $userId]);

        json_ok(array_map('map_plan', $stmt->fetchAll()));

    // -------------------------------------------------------------
    // POST – nový plán nebo nastavení výchozího plánu
    // -------------------------------------------------------------
    case 'POST':
        check_csrf();

        $body = json_body();

        if (requested_action($body) === 'set_default') {
            json_ok(set_default_plan($userId, $body));
        }

        json_ok(create_plan($userId, validate_plan_input($body)));

    // -------------------------------------------------------------
    // PUT – přejmenování plánu (rozsah se needituje)
    // -------------------------------------------------------------
    case 'PUT':
        check_csrf();

        $id = require_plan_id();

        if (fetch_plan($id, $userId) === null) {
            json_err('Plán nenalezen.', 404);
        }

        $data = validate_plan_name(json_body());

        $stmt = db()->prepare(
            'UPDATE plans
                SET name       = :name,
                    updated_at = NOW()
              WHERE id = :id
                AND user_id = :uid
                AND is_deleted = 0'
        );

        $stmt->execute([
            'name' => $data['name'],
            'id'   => $id,
            'uid'  => $userId,
        ]);

        json_ok(fetch_plan_detail($id, $userId));

    // -------------------------------------------------------------
    // DELETE – soft delete (výchozí příznak se uvolní)
    // -------------------------------------------------------------
    case 'DELETE':
        check_csrf();

        $id = require_plan_id();

        if (fetch_plan($id, $userId) === null) {
            json_err('Plán nenalezen.', 404);
        }

        $stmt = db()->prepare(
            'UPDATE plans
                SET is_deleted = 1,
                    is_default = 0,
                    updated_at = NOW()
              WHERE id = :id
                AND user_id = :uid
                AND is_deleted = 0'
        );

        $stmt->execute(['id' => $id, 'uid' => $userId]);

        json_ok(['id' => $id, 'is_deleted' => 1]);
}

// =================================================================
// Pomocné funkce
// =================================================================

/**
 * Převede řádek z DB na výstup pro klienta (inty jako inty, příznaky jako bool).
 */
function map_plan(array $row): array
{
    return [
        'id'         => (int) $row['id'],
        'name'       => (string) $row['name'],
        'date_from'  => $row['date_from'],
        'date_to'    => $row['date_to'],
        'is_default' => (bool) (int) $row['is_default'],
        'created_at' => $row['created_at'],
        'updated_at' => $row['updated_at'],
    ];
}

/**
 * Načte jeden plán uživatele (jen nesmazaný) nebo null.
 */
function fetch_plan(int $id, int $userId): ?array
{
    $stmt = db()->prepare(
        'SELECT ' . PLAN_COLUMNS . '
           FROM plans p
          WHERE p.id = :id
            AND p.user_id = :uid
            AND p.is_deleted = 0'
    );

    $stmt->execute(['id' => $id, 'uid' => $userId]);
    $row = $stmt->fetch();

    return $row === false ? null : map_plan($row);
}

/**
 * Detail plánu pro UI: samotný plán + počet dnů + info, jestli uživatel
 * nějaký výchozí plán má (pro rozhodování, zda zobrazit „nastavit výchozí“).
 */
function fetch_plan_detail(int $id, int $userId): array
{
    $plan = fetch_plan($id, $userId);

    if ($plan === null) {
        json_err('Plán nenalezen.', 404);
    }

    $stmt = db()->prepare('SELECT COUNT(*) FROM plan_days WHERE plan_id = :id');
    $stmt->execute(['id' => $id]);

    $plan['days_count'] = (int) $stmt->fetchColumn();
    $plan['has_default'] = user_has_default($userId);

    return $plan;
}

/**
 * Má uživatel nějaký výchozí plán? (v DB je vždy nejvýš jeden)
 */
function user_has_default(int $userId): bool
{
    $stmt = db()->prepare(
        'SELECT 1 FROM plans
          WHERE user_id = :uid AND is_default = 1 AND is_deleted = 0
          LIMIT 1'
    );

    $stmt->execute(['uid' => $userId]);

    return $stmt->fetchColumn() !== false;
}

/**
 * Založí plán a vygeneruje pro něj plan_days (date_from..date_to včetně).
 * První plán uživatele se automaticky stane výchozím.
 *
 * @param array{name:string,date_from:string,date_to:string} $data
 */
function create_plan(int $userId, array $data): array
{
    $pdo = db();
    $pdo->beginTransaction();

    try {
        // --- první (nesmazaný) plán uživatele = výchozí ---
        $stmt = $pdo->prepare('SELECT COUNT(*) FROM plans WHERE user_id = :uid AND is_deleted = 0');
        $stmt->execute(['uid' => $userId]);

        $isDefault = ((int) $stmt->fetchColumn()) === 0 ? 1 : 0;

        $stmt = $pdo->prepare(
            'INSERT INTO plans
                (user_id, name, date_from, date_to, is_default, is_deleted, created_at, updated_at)
             VALUES
                (:uid, :name, :from, :to, :default, 0, NOW(), NOW())'
        );

        $stmt->execute([
            'uid'     => $userId,
            'name'    => $data['name'],
            'from'    => $data['date_from'],
            'to'      => $data['date_to'],
            'default' => $isDefault,
        ]);

        $planId = (int) $pdo->lastInsertId();

        insert_plan_days($pdo, $planId, $data['date_from'], $data['date_to']);

        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }

    return fetch_plan_detail($planId, $userId);
}

/**
 * Vygeneruje plan_days pro každý den od $from do $to (včetně).
 * Volá se uvnitř transakce – při chybě se vše vrátí.
 *
 * @return int počet vložených dnů
 */
function insert_plan_days(PDO $pdo, int $planId, string $from, string $to): int
{
    $stmt = $pdo->prepare('INSERT INTO plan_days (plan_id, date) VALUES (:pid, :date)');

    $day = new DateTimeImmutable($from);
    $end = new DateTimeImmutable($to);

    $count = 0;

    while ($day <= $end) {
        $stmt->execute(['pid' => $planId, 'date' => $day->format('Y-m-d')]);
        $count++;
        $day = $day->modify('+1 day');
    }

    return $count;
}

/**
 * Nastaví plán jako výchozí – nejdřív zruší příznak všem ostatním.
 * Vrací potvrzení pro klienta.
 */
function set_default_plan(int $userId, array $body = []): array
{
    $id = require_plan_id($body);

    if (fetch_plan($id, $userId) === null) {
        json_err('Plán nenalezen.', 404);
    }

    $pdo = db();
    $pdo->beginTransaction();

    try {
        $stmt = $pdo->prepare(
            'UPDATE plans
                SET is_default = 0,
                    updated_at = NOW()
              WHERE user_id = :uid
                AND is_default = 1'
        );
        $stmt->execute(['uid' => $userId]);

        $stmt = $pdo->prepare(
            'UPDATE plans
                SET is_default = 1,
                    updated_at = NOW()
              WHERE id = :id
                AND user_id = :uid
                AND is_deleted = 0'
        );
        $stmt->execute(['id' => $id, 'uid' => $userId]);

        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }

    return ['id' => $id, 'is_default' => true];
}

/**
 * Přečte a ověří id plánu – primárně z URL (?id=N), případně z JSON těla.
 */
function require_plan_id(array $body = []): int
{
    $raw = $_GET['id'] ?? ($body['id'] ?? null);

    $id = filter_var($raw, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);

    if ($id === false) {
        json_err('Chybí nebo je neplatné id.', 400);
    }

    return $id;
}

/**
 * Akce z URL (?action=set_default) nebo z těla requestu.
 */
function requested_action(array $body = []): string
{
    $action = $_GET['action'] ?? ($body['action'] ?? '');

    return is_string($action) ? strtolower(trim($action)) : '';
}

/**
 * Zvaliduje vstup pro POST – název + rozsah plánu.
 *
 * @return array{name:string,date_from:string,date_to:string}
 */
function validate_plan_input(array $input): array
{
    $data = validate_plan_name($input);

    $from = validate_plan_date($input, 'date_from', 'Datum od');
    $to = validate_plan_date($input, 'date_to', 'Datum do');

    if ($from > $to) {
        json_err('Datum od musí být stejné nebo dřívější než datum do.', 400);
    }

    // --- rozsah musí být rozumně velký (plan_days = 1 řádek na den) ---
    $days = (int) (new DateTimeImmutable($from))->diff(new DateTimeImmutable($to))->days + 1;

    if ($days > PLAN_MAX_DAYS) {
        json_err('Rozsah plánu může být nejvýše ' . PLAN_MAX_DAYS . ' dní.', 400);
    }

    $data['date_from'] = $from;
    $data['date_to'] = $to;

    return $data;
}

/**
 * Zvaliduje název plánu (povinný, max 100 znaků jako VARCHAR(100)).
 *
 * @return array{name:string}
 */
function validate_plan_name(array $input): array
{
    $name = trim((string) ($input['name'] ?? ''));

    if ($name === '') {
        json_err('Název plánu je povinný.', 400);
    }

    if (mb_strlen($name, 'UTF-8') > 100) {
        json_err('Název může mít nejvýše 100 znaků.', 400);
    }

    return ['name' => $name];
}

/**
 * Zvaliduje datum ve formátu YYYY-MM-DD a vrátí ho normalizované.
 * Neexistující datum (např. 2026-02-31) je chyba 400.
 */
function validate_plan_date(array $input, string $key, string $label): string
{
    $value = trim((string) ($input[$key] ?? ''));

    if ($value === '') {
        json_err($label . ' je povinné.', 400);
    }

    $date = DateTimeImmutable::createFromFormat('!Y-m-d', $value);

    if ($date === false || $date->format('Y-m-d') !== $value) {
        json_err($label . ' musí být platné datum ve formátu YYYY-MM-DD.', 400);
    }

    return $date->format('Y-m-d');
}
