<?php
/**
 * API – šablony tréninků (trainings).
 *
 * GET          ... seznam šablon uživatele (bez položek, ty má na starosti
 *                  /api/training_items.php)
 * POST         ... nová šablona   (JSON: name, description)
 * PUT    ?id=N ... úprava šablony (JSON: name, description)
 * DELETE ?id=N ... soft delete (is_deleted = 1)
 *
 * Vše je vázané na current_user_id(), cizí šablonu nelze číst ani měnit.
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

// Sloupce šablony (jednotné pro GET i návraty z CRUD)
const TRAINING_COLUMNS = 't.id, t.name, t.description, t.created_at, t.updated_at';

$method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
require_method('GET', 'POST', 'PUT', 'DELETE');

$userId = current_user_id();

switch ($method) {
    // -------------------------------------------------------------
    // GET – seznam šablon
    // -------------------------------------------------------------
    case 'GET':
        $stmt = db()->prepare(
            'SELECT ' . TRAINING_COLUMNS . '
               FROM trainings t
              WHERE t.user_id = :uid
                AND t.is_deleted = 0
              ORDER BY t.name, t.id'
        );

        $stmt->execute(['uid' => $userId]);

        json_ok(array_map('map_training', $stmt->fetchAll()));

    // -------------------------------------------------------------
    // POST – nová šablona
    // -------------------------------------------------------------
    case 'POST':
        check_csrf();

        $data = validate_training_input(json_body());

        $stmt = db()->prepare(
            'INSERT INTO trainings
                (user_id, name, description, is_deleted, created_at, updated_at)
             VALUES
                (:uid, :name, :description, 0, NOW(), NOW())'
        );

        $stmt->execute([
            'uid'         => $userId,
            'name'        => $data['name'],
            'description' => $data['description'],
        ]);

        json_ok(fetch_training((int) db()->lastInsertId(), $userId));

    // -------------------------------------------------------------
    // PUT – úprava šablony
    // -------------------------------------------------------------
    case 'PUT':
        check_csrf();

        $id = require_training_id();

        if (fetch_training($id, $userId) === null) {
            json_err('Šablona nenalezena.', 404);
        }

        $data = validate_training_input(json_body());

        $stmt = db()->prepare(
            'UPDATE trainings
                SET name        = :name,
                    description = :description,
                    updated_at  = NOW()
              WHERE id = :id
                AND user_id = :uid
                AND is_deleted = 0'
        );

        $stmt->execute([
            'name'        => $data['name'],
            'description' => $data['description'],
            'id'          => $id,
            'uid'         => $userId,
        ]);

        json_ok(fetch_training($id, $userId));

    // -------------------------------------------------------------
    // DELETE – soft delete
    // -------------------------------------------------------------
    case 'DELETE':
        check_csrf();

        $id = require_training_id();

        if (fetch_training($id, $userId) === null) {
            json_err('Šablona nenalezena.', 404);
        }

        $stmt = db()->prepare(
            'UPDATE trainings
                SET is_deleted = 1,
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
 * Převede řádek z DB na výstup pro klienta (inty jako inty, NULL jako null).
 */
function map_training(array $row): array
{
    return [
        'id'          => (int) $row['id'],
        'name'        => (string) $row['name'],
        'description' => $row['description'] === null ? null : (string) $row['description'],
        'created_at'  => $row['created_at'],
        'updated_at'  => $row['updated_at'],
    ];
}

/**
 * Načte jednu šablonu uživatele (jen nesmazanou) nebo null.
 */
function fetch_training(int $id, int $userId): ?array
{
    $stmt = db()->prepare(
        'SELECT ' . TRAINING_COLUMNS . '
           FROM trainings t
          WHERE t.id = :id
            AND t.user_id = :uid
            AND t.is_deleted = 0'
    );

    $stmt->execute(['id' => $id, 'uid' => $userId]);
    $row = $stmt->fetch();

    return $row === false ? null : map_training($row);
}

/**
 * Přečte a ověří ?id=N z URL.
 */
function require_training_id(): int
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
 * Zvaliduje vstup z JSON těla a vrátí ho v jednotné podobě.
 *
 * @return array{name:string,description:?string}
 */
function validate_training_input(array $input): array
{
    // --- název (povinný, max 100 znaků jako VARCHAR(100)) ---
    $name = trim((string) ($input['name'] ?? ''));

    if ($name === '') {
        json_err('Název šablony je povinný.', 400);
    }

    if (mb_strlen($name, 'UTF-8') > 100) {
        json_err('Název může mít nejvýše 100 znaků.', 400);
    }

    // --- popis (nepovinný, TEXT -> hlídáme rozumný strop) ---
    $description = trim((string) ($input['description'] ?? ''));

    if ($description === '') {
        $description = null;
    } elseif (mb_strlen($description, 'UTF-8') > 2000) {
        json_err('Popis může mít nejvýše 2000 znaků.', 400);
    }

    return [
        'name'        => $name,
        'description' => $description,
    ];
}
