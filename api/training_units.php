<?php
/**
 * API – knihovna tréninkových jednotek.
 *
 * GET    ?sport_id=N ... seznam jednotek uživatele (volitelný filtr podle sportu)
 * POST               ... nová jednotka   (JSON: sport_type_id, name, distance_m, time_s, note)
 * PUT    ?id=N       ... úprava jednotky (JSON: stejné položky)
 * DELETE ?id=N       ... soft delete (is_deleted = 1)
 *
 * Všechno je vázané na current_user_id(), cizí jednotku nelze číst ani měnit.
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

// Sloupce jednotky včetně připojených údajů o sportu (jednotné pro GET i návraty z CRUD)
const UNIT_COLUMNS = 'tu.id, tu.sport_type_id, tu.name, tu.distance_m, tu.time_s, tu.note,
                      tu.created_at, tu.updated_at,
                      st.code AS sport_code, st.name AS sport_name, st.icon AS sport_icon';

$method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
require_method('GET', 'POST', 'PUT', 'DELETE');

$userId = current_user_id();

switch ($method) {
    // -------------------------------------------------------------
    // GET – seznam jednotek
    // -------------------------------------------------------------
    case 'GET':
        $sportId = null;

        if (isset($_GET['sport_id']) && $_GET['sport_id'] !== '') {
            $sportId = filter_var(
                $_GET['sport_id'],
                FILTER_VALIDATE_INT,
                ['options' => ['min_range' => 1]]
            );

            if ($sportId === false) {
                json_err('Neplatné sport_id.', 400);
            }
        }

        $sql = 'SELECT ' . UNIT_COLUMNS . '
                  FROM training_units tu
                  JOIN sport_types st ON st.id = tu.sport_type_id
                 WHERE tu.user_id = :uid
                   AND tu.is_deleted = 0';

        $params = ['uid' => $userId];

        if ($sportId !== null) {
            $sql .= ' AND tu.sport_type_id = :sport';
            $params['sport'] = $sportId;
        }

        $sql .= ' ORDER BY st.sort, st.name, tu.name';

        $stmt = db()->prepare($sql);
        $stmt->execute($params);

        json_ok(array_map('map_unit', $stmt->fetchAll()));

    // -------------------------------------------------------------
    // POST – nová jednotka
    // -------------------------------------------------------------
    case 'POST':
        check_csrf();

        $data = validate_unit_input(json_body());

        $stmt = db()->prepare(
            'INSERT INTO training_units
                (user_id, sport_type_id, name, distance_m, time_s, note, is_deleted, created_at, updated_at)
             VALUES
                (:uid, :sport, :name, :distance, :time, :note, 0, NOW(), NOW())'
        );

        $stmt->execute([
            'uid'      => $userId,
            'sport'    => $data['sport_type_id'],
            'name'     => $data['name'],
            'distance' => $data['distance_m'],
            'time'     => $data['time_s'],
            'note'     => $data['note'],
        ]);

        json_ok(fetch_unit((int) db()->lastInsertId(), $userId));

    // -------------------------------------------------------------
    // PUT – úprava jednotky
    // -------------------------------------------------------------
    case 'PUT':
        check_csrf();

        $id = require_unit_id();

        if (fetch_unit($id, $userId) === null) {
            json_err('Jednotka nenalezena.', 404);
        }

        $data = validate_unit_input(json_body());

        $stmt = db()->prepare(
            'UPDATE training_units
                SET sport_type_id = :sport,
                    name          = :name,
                    distance_m    = :distance,
                    time_s        = :time,
                    note          = :note,
                    updated_at    = NOW()
              WHERE id = :id
                AND user_id = :uid
                AND is_deleted = 0'
        );

        $stmt->execute([
            'sport'    => $data['sport_type_id'],
            'name'     => $data['name'],
            'distance' => $data['distance_m'],
            'time'     => $data['time_s'],
            'note'     => $data['note'],
            'id'       => $id,
            'uid'      => $userId,
        ]);

        json_ok(fetch_unit($id, $userId));

    // -------------------------------------------------------------
    // DELETE – soft delete
    // -------------------------------------------------------------
    case 'DELETE':
        check_csrf();

        $id = require_unit_id();

        if (fetch_unit($id, $userId) === null) {
            json_err('Jednotka nenalezena.', 404);
        }

        $stmt = db()->prepare(
            'UPDATE training_units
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
function map_unit(array $row): array
{
    return [
        'id'            => (int) $row['id'],
        'sport_type_id' => (int) $row['sport_type_id'],
        'name'          => (string) $row['name'],
        'distance_m'    => $row['distance_m'] === null ? null : (int) $row['distance_m'],
        'time_s'        => $row['time_s'] === null ? null : (int) $row['time_s'],
        'note'          => $row['note'] === null ? null : (string) $row['note'],
        'sport_code'    => (string) $row['sport_code'],
        'sport_name'    => (string) $row['sport_name'],
        'sport_icon'    => $row['sport_icon'] === null ? null : (string) $row['sport_icon'],
        'created_at'    => $row['created_at'],
        'updated_at'    => $row['updated_at'],
    ];
}

/**
 * Načte jednu jednotku uživatele (jen nesmazanou) nebo null.
 */
function fetch_unit(int $id, int $userId): ?array
{
    $stmt = db()->prepare(
        'SELECT ' . UNIT_COLUMNS . '
           FROM training_units tu
           JOIN sport_types st ON st.id = tu.sport_type_id
          WHERE tu.id = :id
            AND tu.user_id = :uid
            AND tu.is_deleted = 0'
    );

    $stmt->execute(['id' => $id, 'uid' => $userId]);
    $row = $stmt->fetch();

    return $row === false ? null : map_unit($row);
}

/**
 * Přečte a ověří ?id=N z URL.
 */
function require_unit_id(): int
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
 * Nepovinné celé číslo >= 0 (null / "" -> null).
 */
function optional_int(array $input, string $key, string $label): ?int
{
    $value = $input[$key] ?? null;

    if ($value === null || $value === '') {
        return null;
    }

    if (is_string($value) && preg_match('/^\d+$/', trim($value)) !== 1) {
        json_err($label . ' musí být nezáporné celé číslo.', 400);
    }

    $int = filter_var($value, FILTER_VALIDATE_INT, ['options' => ['min_range' => 0]]);

    if ($int === false) {
        json_err($label . ' musí být nezáporné celé číslo.', 400);
    }

    return $int;
}

/**
 * Zvaliduje vstup z JSON těla a vrátí ho v jednotné podobě.
 *
 * @return array{name:string,sport_type_id:int,distance_m:?int,time_s:?int,note:?string}
 */
function validate_unit_input(array $input): array
{
    // --- název (povinný, max 100 znaků jako VARCHAR(100)) ---
    $name = trim((string) ($input['name'] ?? ''));

    if ($name === '') {
        json_err('Název jednotky je povinný.', 400);
    }

    if (mb_strlen($name, 'UTF-8') > 100) {
        json_err('Název může mít nejvýše 100 znaků.', 400);
    }

    // --- sport (povinný, musí existovat v číselníku) ---
    $sportTypeId = filter_var(
        $input['sport_type_id'] ?? null,
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => 1]]
    );

    if ($sportTypeId === false) {
        json_err('Sport je povinný.', 400);
    }

    $stmt = db()->prepare('SELECT 1 FROM sport_types WHERE id = ?');
    $stmt->execute([$sportTypeId]);

    if ($stmt->fetchColumn() === false) {
        json_err('Vybraný sport neexistuje.', 400);
    }

    // --- nepovinné položky ---
    $distance = optional_int($input, 'distance_m', 'Vzdálenost');
    $time = optional_int($input, 'time_s', 'Čas');

    $note = trim((string) ($input['note'] ?? ''));

    if ($note === '') {
        $note = null;
    } elseif (mb_strlen($note, 'UTF-8') > 255) {
        json_err('Poznámka může mít nejvýše 255 znaků.', 400);
    }

    return [
        'name'          => $name,
        'sport_type_id' => $sportTypeId,
        'distance_m'    => $distance,
        'time_s'        => $time,
        'note'          => $note,
    ];
}
