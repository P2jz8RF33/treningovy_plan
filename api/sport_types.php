<?php
/**
 * API – číselník sportů.
 *
 * GET    ... seznam všech sportů (id, code, name, icon, sort, units_count),
 *            seřazeno podle sort, name
 * POST   ... nový sport   (JSON: code, name, icon, sort)
 * PUT    ?id=N ... úprava sportu (JSON: stejné položky)
 * DELETE ?id=N ... smazání sportu (jen když ho nepoužívá žádná jednotka)
 *
 * Číselník je sdílený (bez user_id), takže ho vidí všichni uživatelé.
 * Mazání hlídá cizí klíč z training_units (ON DELETE RESTRICT) – sport, který
 * některá jednotka používá, proto vrátí 409 s vysvětlením a v DB zůstane.
 * Snímky v day_training_items na číselník žádný FK nemají, takže smazání sportu
 * historii tréninků nijak nezmění.
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

// Sloupce sportu včetně počtu jednotek (stejné pro GET i návraty z CRUD)
const SPORT_COLUMNS = 'st.id, st.code, st.name, st.icon, st.sort,
                       (SELECT COUNT(*)
                          FROM training_units tu
                         WHERE tu.sport_type_id = st.id) AS units_count';

$method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
require_method('GET', 'POST', 'PUT', 'DELETE');

switch ($method) {
    // -------------------------------------------------------------
    // GET – seznam sportů
    // -------------------------------------------------------------
    case 'GET':
        $stmt = db()->query(
            'SELECT ' . SPORT_COLUMNS . '
               FROM sport_types st
              ORDER BY st.sort, st.name'
        );

        json_ok(array_map('map_sport', $stmt->fetchAll()));

    // -------------------------------------------------------------
    // POST – nový sport
    // -------------------------------------------------------------
    case 'POST':
        check_csrf();

        $data = validate_sport_input(json_body());

        try {
            $stmt = db()->prepare(
                'INSERT INTO sport_types (code, name, icon, sort)
                 VALUES (:code, :name, :icon, :sort)'
            );

            $stmt->execute([
                'code' => $data['code'],
                'name' => $data['name'],
                'icon' => $data['icon'],
                'sort' => $data['sort'],
            ]);
        } catch (PDOException $e) {
            // jedinečný kód může podstrčit i souběžný request (validace výše je jen prevence)
            if ((string) $e->getCode() === '23000') {
                json_err(sport_code_exists_message($data['code']), 409);
            }

            throw $e;
        }

        json_ok(fetch_sport((int) db()->lastInsertId()));

    // -------------------------------------------------------------
    // PUT – úprava sportu
    // -------------------------------------------------------------
    case 'PUT':
        check_csrf();

        $id = require_sport_id();

        if (fetch_sport($id) === null) {
            json_err('Sport nenalezen.', 404);
        }

        $data = validate_sport_input(json_body(), $id);

        try {
            $stmt = db()->prepare(
                'UPDATE sport_types
                    SET code = :code,
                        name = :name,
                        icon = :icon,
                        sort = :sort
                  WHERE id = :id'
            );

            $stmt->execute([
                'code' => $data['code'],
                'name' => $data['name'],
                'icon' => $data['icon'],
                'sort' => $data['sort'],
                'id'   => $id,
            ]);
        } catch (PDOException $e) {
            if ((string) $e->getCode() === '23000') {
                json_err(sport_code_exists_message($data['code']), 409);
            }

            throw $e;
        }

        json_ok(fetch_sport($id));

    // -------------------------------------------------------------
    // DELETE – smazání sportu (natvrdo, číselník nemá is_deleted)
    // -------------------------------------------------------------
    case 'DELETE':
        check_csrf();

        $id = require_sport_id();
        $sport = fetch_sport($id);

        if ($sport === null) {
            json_err('Sport nenalezen.', 404);
        }

        $used = used_units_label($id);

        if ($used !== null) {
            json_err(
                'Sport „' . $sport['name'] . '“ nelze smazat – používá ho ' . $used . '.',
                409
            );
        }

        $stmt = db()->prepare('DELETE FROM sport_types WHERE id = :id');
        $stmt->execute(['id' => $id]);

        json_ok(['id' => $id, 'deleted' => true]);
}

// =================================================================
// Pomocné funkce
// =================================================================

/**
 * Převede řádek z DB na výstup pro klienta (inty jako inty, NULL jako null).
 */
function map_sport(array $row): array
{
    return [
        'id'          => (int) $row['id'],
        'code'        => (string) $row['code'],
        'name'        => (string) $row['name'],
        'icon'        => $row['icon'] === null ? null : (string) $row['icon'],
        'sort'        => (int) $row['sort'],
        'units_count' => (int) ($row['units_count'] ?? 0),
    ];
}

/**
 * Načte jeden sport z číselníku (nebo null).
 */
function fetch_sport(int $id): ?array
{
    $stmt = db()->prepare(
        'SELECT ' . SPORT_COLUMNS . '
           FROM sport_types st
          WHERE st.id = :id'
    );

    $stmt->execute(['id' => $id]);
    $row = $stmt->fetch();

    return $row === false ? null : map_sport($row);
}

/**
 * Přečte a ověří ?id=N z URL.
 */
function require_sport_id(): int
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
 * Hláška pro duplicitní kód sportu.
 */
function sport_code_exists_message(string $code): string
{
    return 'Sport s kódem „' . $code . '“ už existuje.';
}

/**
 * Text s počtem jednotek vázaných na sport (české skloňování), nebo null.
 * Počítají se i soft-smazané jednotky – cizí klíč je blokuje taky.
 */
function used_units_label(int $sportId): ?string
{
    $stmt = db()->prepare('SELECT COUNT(*) FROM training_units WHERE sport_type_id = ?');
    $stmt->execute([$sportId]);
    $count = (int) $stmt->fetchColumn();

    if ($count === 0) {
        return null;
    }

    if ($count === 1) {
        return '1 jednotka';
    }

    if ($count >= 2 && $count <= 4) {
        return $count . ' jednotky';
    }

    return $count . ' jednotek';
}

/**
 * Zvaliduje vstup z JSON těla a vrátí ho v jednotné podobě.
 *
 * @param int|null $id u PUT id upravovaného sportu (kód smí zůstat stejný)
 * @return array{code:string,name:string,icon:?string,sort:int}
 */
function validate_sport_input(array $input, ?int $id = null): array
{
    // --- kód (povinný, malá písmena/číslice/pomlčka/podtržítko, max 30) ---
    $code = strtolower(trim((string) ($input['code'] ?? '')));

    if ($code === '') {
        json_err('Kód sportu je povinný.', 400);
    }

    if (mb_strlen($code, 'UTF-8') > 30) {
        json_err('Kód může mít nejvýše 30 znaků.', 400);
    }

    if (preg_match('/^[a-z0-9_-]+$/', $code) !== 1) {
        json_err('Kód může obsahovat jen malá písmena, číslice, pomlčku a podtržítko.', 400);
    }

    // --- název (povinný, max 50 znaků jako VARCHAR(50)) ---
    $name = trim((string) ($input['name'] ?? ''));

    if ($name === '') {
        json_err('Název sportu je povinný.', 400);
    }

    if (mb_strlen($name, 'UTF-8') > 50) {
        json_err('Název může mít nejvýše 50 znaků.', 400);
    }

    // --- ikona (nepovinná, třída Bootstrap Icons, např. "bi-bicycle") ---
    $icon = trim((string) ($input['icon'] ?? ''));

    if ($icon === '') {
        $icon = null;
    } elseif (mb_strlen($icon, 'UTF-8') > 50) {
        json_err('Ikona může mít nejvýše 50 znaků.', 400);
    } elseif (preg_match('/^bi-[a-z0-9-]+$/', $icon) !== 1) {
        json_err('Ikona musí být třída Bootstrap Icons, např. „bi-bicycle“.', 400);
    }

    // --- pořadí (nepovinné, celé číslo >= 0, výchozí 0) ---
    $sort = 0;

    if (array_key_exists('sort', $input) && $input['sort'] !== null && $input['sort'] !== '') {
        $sort = filter_var($input['sort'], FILTER_VALIDATE_INT, ['options' => ['min_range' => 0]]);

        if ($sort === false) {
            json_err('Pořadí musí být nezáporné celé číslo.', 400);
        }
    }

    // --- jedinečnost kódu (u PUT mimo upravovaný záznam) ---
    $sql = 'SELECT 1 FROM sport_types WHERE code = :code';
    $params = ['code' => $code];

    if ($id !== null) {
        $sql .= ' AND id <> :id';
        $params['id'] = $id;
    }

    $stmt = db()->prepare($sql);
    $stmt->execute($params);

    if ($stmt->fetchColumn() !== false) {
        json_err(sport_code_exists_message($code), 409);
    }

    return [
        'code' => $code,
        'name' => $name,
        'icon' => $icon,
        'sort' => $sort,
    ];
}


