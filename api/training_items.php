<?php
/**
 * API – složení šablony tréninku (training_items).
 *
 * GET    ?training_id=N ... položky šablony v pořadí (JOIN na training_units)
 * POST                     ... přidání jednotky na konec (JSON: training_id, training_unit_id)
 * POST   ?action=reorder   ... přepis pořadí (JSON: training_id, ordered_ids: [3,1,2])
 * DELETE ?id=N             ... fyzické smazání položky (vazba, ne jednotka)
 *
 * Přístup je vždy ověřen přes vlastníka šablony (trainings.user_id) a přes
 * vlastníka jednotky (training_units.user_id).
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

// Sloupce položky + detaily jednotky a sportu (jednotné pro GET i návraty z CRUD)
const ITEM_COLUMNS = 'ti.id, ti.training_id, ti.training_unit_id, ti.sort_order,
                      tu.sport_type_id, tu.name, tu.distance_m, tu.time_s, tu.note,
                      st.code AS sport_code, st.name AS sport_name, st.icon AS sport_icon';

$method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
require_method('GET', 'POST', 'DELETE');

$userId = current_user_id();

switch ($method) {
    // -------------------------------------------------------------
    // GET – položky šablony
    // -------------------------------------------------------------
    case 'GET':
        $trainingId = require_training_id_param();
        require_training($trainingId, $userId);

        json_ok(fetch_items($trainingId));

    // -------------------------------------------------------------
    // POST – nová položka na konec / reorder
    // -------------------------------------------------------------
    case 'POST':
        check_csrf();

        $body = json_body();

        if (requested_action($body) === 'reorder') {
            json_ok(reorder_items($userId, $body));
        }

        $trainingId = require_int_field($body, 'training_id', 'Šablona');
        require_training($trainingId, $userId);

        $unitId = require_int_field($body, 'training_unit_id', 'Jednotka');

        // jednotka musí existovat, patřit uživateli a nesmí být smazaná
        $stmt = db()->prepare(
            'SELECT 1 FROM training_units
              WHERE id = :id AND user_id = :uid AND is_deleted = 0'
        );
        $stmt->execute(['id' => $unitId, 'uid' => $userId]);

        if ($stmt->fetchColumn() === false) {
            json_err('Vybraná jednotka neexistuje.', 400);
        }

        // nová položka jde vždy na konec
        $stmt = db()->prepare(
            'SELECT COALESCE(MAX(sort_order), -1) + 1 FROM training_items WHERE training_id = ?'
        );
        $stmt->execute([$trainingId]);
        $sortOrder = (int) $stmt->fetchColumn();

        $stmt = db()->prepare(
            'INSERT INTO training_items (training_id, training_unit_id, sort_order)
             VALUES (:tid, :unit, :sort)'
        );
        $stmt->execute(['tid' => $trainingId, 'unit' => $unitId, 'sort' => $sortOrder]);

        json_ok(fetch_item((int) db()->lastInsertId(), $userId));

    // -------------------------------------------------------------
    // DELETE – fyzické smazání položky
    // -------------------------------------------------------------
    case 'DELETE':
        check_csrf();

        $id = require_item_id();

        $stmt = db()->prepare(
            'DELETE ti
               FROM training_items ti
               JOIN trainings t ON t.id = ti.training_id
              WHERE ti.id = :id
                AND t.user_id = :uid
                AND t.is_deleted = 0'
        );
        $stmt->execute(['id' => $id, 'uid' => $userId]);

        if ($stmt->rowCount() === 0) {
            json_err('Položka nenalezena.', 404);
        }

        json_ok(['id' => $id, 'deleted' => true]);
}

// =================================================================
// Pomocné funkce
// =================================================================

/**
 * Převede řádek z DB na výstup pro klienta (inty jako inty, NULL jako null).
 */
function map_item(array $row): array
{
    return [
        'id'               => (int) $row['id'],
        'training_id'      => (int) $row['training_id'],
        'training_unit_id' => (int) $row['training_unit_id'],
        'sort_order'       => (int) $row['sort_order'],
        'sport_type_id'    => $row['sport_type_id'] === null ? null : (int) $row['sport_type_id'],
        'name'             => (string) $row['name'],
        'distance_m'       => $row['distance_m'] === null ? null : (int) $row['distance_m'],
        'time_s'           => $row['time_s'] === null ? null : (int) $row['time_s'],
        'note'             => $row['note'] === null ? null : (string) $row['note'],
        'sport_code'       => $row['sport_code'] === null ? null : (string) $row['sport_code'],
        'sport_name'       => $row['sport_name'] === null ? null : (string) $row['sport_name'],
        'sport_icon'       => $row['sport_icon'] === null ? null : (string) $row['sport_icon'],
    ];
}

/**
 * Položky jedné šablony v pořadí (bez jednotek smazaných z knihovny).
 */
function fetch_items(int $trainingId): array
{
    $stmt = db()->prepare(
        'SELECT ' . ITEM_COLUMNS . '
           FROM training_items ti
           JOIN training_units tu ON tu.id = ti.training_unit_id
           LEFT JOIN sport_types st ON st.id = tu.sport_type_id
          WHERE ti.training_id = :tid
            AND tu.is_deleted = 0
          ORDER BY ti.sort_order, ti.id'
    );

    $stmt->execute(['tid' => $trainingId]);

    return array_map('map_item', $stmt->fetchAll());
}

/**
 * Načte jednu položku (včetně detailů jednotky) nebo null.
 */
function fetch_item(int $id, int $userId): ?array
{
    $stmt = db()->prepare(
        'SELECT ' . ITEM_COLUMNS . '
           FROM training_items ti
           JOIN trainings t ON t.id = ti.training_id
           JOIN training_units tu ON tu.id = ti.training_unit_id
           LEFT JOIN sport_types st ON st.id = tu.sport_type_id
          WHERE ti.id = :id
            AND t.user_id = :uid
            AND t.is_deleted = 0'
    );

    $stmt->execute(['id' => $id, 'uid' => $userId]);
    $row = $stmt->fetch();

    return $row === false ? null : map_item($row);
}

/**
 * Ověří, že šablona existuje a patří uživateli (jinak 404).
 */
function require_training(int $id, int $userId): void
{
    $stmt = db()->prepare(
        'SELECT 1 FROM trainings WHERE id = :id AND user_id = :uid AND is_deleted = 0'
    );
    $stmt->execute(['id' => $id, 'uid' => $userId]);

    if ($stmt->fetchColumn() === false) {
        json_err('Šablona nenalezena.', 404);
    }
}

/**
 * Přečte a ověří ?training_id=N z URL.
 */
function require_training_id_param(): int
{
    $id = filter_var(
        $_GET['training_id'] ?? null,
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => 1]]
    );

    if ($id === false) {
        json_err('Chybí nebo je neplatné training_id.', 400);
    }

    return $id;
}

/**
 * Přečte a ověří ?id=N z URL.
 */
function require_item_id(): int
{
    $id = filter_var(
        $_GET['id'] ?? null,
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => 1]]
    );

    if ($id === false) {
        json_err('Chybí nebo je neplatné id.', 400);
    }

    return $id;
}

/**
 * Povinné kladné celé číslo z JSON těla.
 */
function require_int_field(array $body, string $key, string $label): int
{
    if (!isset($body[$key]) || $body[$key] === '') {
        json_err('Chybí pole ' . $key . ' (' . $label . ').', 400);
    }

    $value = filter_var($body[$key], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);

    if ($value === false) {
        json_err('Pole ' . $key . ' (' . $label . ') musí být kladné celé číslo.', 400);
    }

    return $value;
}

/**
 * Akce z URL (?action=reorder) nebo z těla requestu.
 */
function requested_action(array $body): string
{
    $action = $_GET['action'] ?? ($body['action'] ?? '');

    return is_string($action) ? strtolower(trim($action)) : '';
}

/**
 * Přepíše pořadí položek šablony podle pole ordered_ids (index = sort_order).
 * Vrací nový stav seznamu.
 */
function reorder_items(int $userId, array $body): array
{
    $trainingId = require_int_field($body, 'training_id', 'Šablona');
    require_training($trainingId, $userId);

    $ids = $body['ordered_ids'] ?? null;

    if (!is_array($ids) || $ids === []) {
        json_err('Chybí pole ordered_ids (neprázdné pole id položek).', 400);
    }

    // --- validace id ---
    $clean = [];

    foreach (array_values($ids) as $raw) {
        $id = filter_var($raw, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);

        if ($id === false) {
            json_err('ordered_ids musí obsahovat jen kladná celá čísla.', 400);
        }

        if (in_array($id, $clean, true)) {
            json_err('ordered_ids obsahuje duplicitní id (' . $id . ').', 400);
        }

        $clean[] = $id;
    }

    // --- všechny položky musí patřit dané šabloně ---
    $placeholders = implode(',', array_fill(0, count($clean), '?'));
    $stmt = db()->prepare(
        'SELECT id FROM training_items
          WHERE training_id = ? AND id IN (' . $placeholders . ')'
    );
    $stmt->execute(array_merge([$trainingId], $clean));

    $found = array_map('intval', $stmt->fetchAll(PDO::FETCH_COLUMN));

    foreach ($clean as $id) {
        if (!in_array($id, $found, true)) {
            json_err('Položka ' . $id . ' do této šablony nepatří.', 400);
        }
    }

    // --- přepis sort_order (index pole = nové pořadí) ---
    $pdo = db();
    $pdo->beginTransaction();

    try {
        $update = $pdo->prepare(
            'UPDATE training_items SET sort_order = :sort WHERE id = :id AND training_id = :tid'
        );

        foreach ($clean as $index => $id) {
            $update->execute(['sort' => $index, 'id' => $id, 'tid' => $trainingId]);
        }

        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }

    return fetch_items($trainingId);
}
