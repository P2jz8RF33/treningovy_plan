<?php
/**
 * API – denní tréninky v plánu (day_trainings + snapshot day_training_items).
 *
 * GET    ?plan_id=N            ... všechny tréninky plánu pro kalendář
 *                                  (id, plan_day_id, name, is_completed, series_id,
 *                                   date, sport_icons = DISTINCT ikony položek,
 *                                   items = položky snapshotu s ikonou sportu, fáze 21 –
 *                                   buňka kalendáře kreslí název tréninku + ikony jednotek)
 * GET    ?plan_day_id=N        ... všechny tréninky jednoho dne + items + files
 * GET    ?action=today         ... dnešní tréninky ze VŠECH plánů uživatele
 *                                  (agenda v pravém sloupci, fáze 16), seskupené
 *                                  podle plánu:
 *                                  [{plan_id, plan_name, plan_day_id, date,
 *                                    trainings: [{id, plan_day_id, name,
 *                                                 is_completed, sort_order,
 *                                                 series_id, date, items}]}]
 * GET    ?action=tomorrow      ... to samé pro ZÍTŘEK (druhá karta agendy, fáze 20)
 * POST                         ... vložení ze šablony (JSON: plan_day_id, training_id)
 *                                  – vytvoří KOPII šablony (snapshot), takže pozdější
 *                                    změna jednotky v knihovně denní trénink nezmění
 * PUT    ?id=N                 ... přejmenování (JSON: name)
 * PUT    ?id=N&action=items    ... úprava hodnot existujících položek
 *                                  (JSON: items: [{id, name?, distance_m?, time_s?, note?}])
 *                                  – položky se nepřidávají ani neodebírají
 * PUT    ?id=N&action=completed ... hotovo/nehotovo (JSON: is_completed: 0|1),
 *                                  s tím se nastaví i completed_at
 * DELETE ?id=N                 ... soft delete (is_deleted = 1)
 *
 * Série (series_id) se tady neřeší – patří do /api/day_training_series.php (fáze 14).
 * Vše je vázané na current_user_id(), cizí trénink nelze číst ani měnit.
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

// Sloupce denního tréninku + datum dne (jednotné pro GET i návraty z CRUD)
const DAY_TRAINING_COLUMNS = 'dt.id, dt.plan_day_id, dt.name, dt.is_completed, dt.completed_at,
                              dt.series_id, dt.series_position, dt.series_length,
                              dt.sort_order, dt.created_at, dt.updated_at, pd.date';

// Sloupce snapshot položky + připojené údaje o sportu
const DAY_ITEM_COLUMNS = 'dti.id, dti.day_training_id, dti.sort_order, dti.sport_type_id,
                          dti.name, dti.distance_m, dti.time_s, dti.note,
                          st.code AS sport_code, st.name AS sport_name, st.icon AS sport_icon';

$method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
require_method('GET', 'POST', 'PUT', 'DELETE');

$userId = current_user_id();

switch ($method) {
    // -------------------------------------------------------------
    // GET – tréninky celého plánu (kalendář) / jednoho dne (detail)
    // -------------------------------------------------------------
    case 'GET':
        // agenda (fáze 16): dnešní tréninky napříč všemi plány uživatele
        // agenda (fáze 20): ?action=tomorrow = totéž pro zítřek (druhá karta)
        $agendaAction = strtolower(trim((string) ($_GET['action'] ?? '')));

        if ($agendaAction === 'today') {
            json_ok(list_today_trainings($userId));
        }

        if ($agendaAction === 'tomorrow') {
            json_ok(list_tomorrow_trainings($userId));
        }

        if (isset($_GET['plan_day_id']) && $_GET['plan_day_id'] !== '') {
            json_ok(list_day_trainings(require_id_param('plan_day_id', 'Den plánu'), $userId));
        }

        if (isset($_GET['plan_id']) && $_GET['plan_id'] !== '') {
            json_ok(list_plan_trainings(require_id_param('plan_id', 'Plán'), $userId));
        }

        json_err('Chybí plan_id, plan_day_id, action=today nebo action=tomorrow.', 400);

    // -------------------------------------------------------------
    // POST – vložení tréninku ze šablony (snapshot)
    // -------------------------------------------------------------
    case 'POST':
        check_csrf();

        json_ok(insert_from_template($userId, json_body()));

    // -------------------------------------------------------------
    // PUT – přejmenování / hodnoty položek / hotovo
    // -------------------------------------------------------------
    case 'PUT':
        check_csrf();

        $id = require_id_param('id', 'Trénink');

        if (fetch_day_training($id, $userId) === null) {
            json_err('Trénink nenalezen.', 404);
        }

        $body = json_body();

        switch (requested_action($body)) {
            case '':
                json_ok(rename_day_training($id, $userId, $body));

            case 'items':
                json_ok(update_day_training_items($id, $userId, $body));

            case 'completed':
                json_ok(set_completed($id, $userId, $body));
        }

        json_err('Neznámá akce.', 400);

    // -------------------------------------------------------------
    // DELETE – soft delete (sérii řeší až /api/day_training_series.php, fáze 14)
    // -------------------------------------------------------------
    case 'DELETE':
        check_csrf();

        $id = require_id_param('id', 'Trénink');

        if (fetch_day_training($id, $userId) === null) {
            json_err('Trénink nenalezen.', 404);
        }

        $stmt = db()->prepare(
            'UPDATE day_trainings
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
// GET – kalendář (celý plán)
// =================================================================

/**
 * Tréninky celého plánu v pořadí podle data dne a sort_order.
 *
 * Fáze 21: ke každému tréninku se přidávají i `items` (snapshot položek
 * s ikonou sportu, názvem a hodnotami), protože buňka kalendáře už nekreslí
 * jen DISTINCT ikony sportů, ale název tréninku + ikony jeho jednotek
 * s tooltipem. `sport_icons` zůstává kvůli zpětné kompatibilitě.
 *
 * @return array<int, array<string, mixed>>
 */
function list_plan_trainings(int $planId, int $userId): array
{
    require_owned_plan($planId, $userId);

    $stmt = db()->prepare(
        'SELECT dt.id, dt.plan_day_id, dt.name, dt.is_completed, dt.series_id,
                dt.sort_order, pd.date,
                (SELECT GROUP_CONCAT(DISTINCT st.icon ORDER BY st.icon)
                   FROM day_training_items dti
                   JOIN sport_types st ON st.id = dti.sport_type_id
                  WHERE dti.day_training_id = dt.id
                    AND st.icon IS NOT NULL) AS sport_icons
           FROM day_trainings dt
           JOIN plan_days pd ON pd.id = dt.plan_day_id
           JOIN plans p ON p.id = pd.plan_id
          WHERE pd.plan_id = :pid
            AND p.user_id = :uid
            AND p.is_deleted = 0
            AND dt.is_deleted = 0
          ORDER BY pd.date, dt.sort_order, dt.id'
    );

    $stmt->execute(['pid' => $planId, 'uid' => $userId]);

    $rows = $stmt->fetchAll();

    if ($rows === []) {
        return [];
    }

    // položky všech tréninků jedním dotazem (stejná funkce jako u detailu dne)
    $items = fetch_items_for_trainings(array_map('intval', array_column($rows, 'id')));

    return array_map(
        static function (array $row) use ($items): array {
            return map_calendar_training($row, $items[(int) $row['id']] ?? []);
        },
        $rows
    );
}

/**
 * Převede řádek na položku kalendáře (ikony sportů jako pole + položky snapshotu).
 *
 * @param array<string, mixed> $row
 * @param array<int, array<string, mixed>> $items položky tréninku (ikona, název, hodnoty)
 */
function map_calendar_training(array $row, array $items = []): array
{
    return [
        'id'           => (int) $row['id'],
        'plan_day_id'  => (int) $row['plan_day_id'],
        'name'         => (string) $row['name'],
        'is_completed' => (bool) (int) $row['is_completed'],
        'series_id'    => $row['series_id'] === null ? null : (string) $row['series_id'],
        'date'         => (string) $row['date'],
        'sport_icons'  => $row['sport_icons'] === null
            ? []
            : explode(',', (string) $row['sport_icons']),
        'items'        => $items,
    ];
}

// =================================================================
// GET ?action=today / ?action=tomorrow – agenda dne (fáze 16, 20)
// =================================================================

/**
 * Dnešní tréninky napříč VŠEMI plány uživatele, seskupené podle plánu.
 *
 * @return array<int, array<string, mixed>>
 */
function list_today_trainings(int $userId): array
{
    return list_agenda_trainings($userId, 0);
}

/**
 * Zítřejší tréninky napříč VŠEMI plány uživatele (druhá karta agendy, fáze 20).
 *
 * @return array<int, array<string, mixed>>
 */
function list_tomorrow_trainings(int $userId): array
{
    return list_agenda_trainings($userId, 1);
}

/**
 * Tréninky jednoho dne (offset 0 = dnes, 1 = zítra) ze všech plánů uživatele.
 *
 * Seskupuje se podle id plánu (dva plány klidně můžou mít stejný název),
 * pořadí skupin drží ORDER BY p.name a v rámci plánu ORDER BY dt.sort_order.
 * Položky (snapshot) se načtou jedním dotazem pro všechny tréninky dne.
 *
 * Den se počítá na serveru (CURDATE()), takže agenda „Dnes/Zítra“ sedí i když
 * se prohlížeč a databáze rozcházejí v časovém pásmu.
 *
 * @param int $dayOffset 0 = dnes, 1 = zítra (celé číslo se vkládá do SQL,
 *                       proto ho před použitím castujeme a ořezáváme)
 * @return array<int, array<string, mixed>>
 */
function list_agenda_trainings(int $userId, int $dayOffset): array
{
    $offset = max(0, $dayOffset);

    $stmt = db()->prepare(
        'SELECT dt.id, dt.plan_day_id, dt.name, dt.is_completed, dt.series_id,
                dt.sort_order, pd.date, p.id AS plan_id, p.name AS plan_name
           FROM day_trainings dt
           JOIN plan_days pd ON pd.id = dt.plan_day_id
           JOIN plans p ON p.id = pd.plan_id
          WHERE dt.user_id = :uid
            AND pd.date = DATE_ADD(CURDATE(), INTERVAL ' . $offset . ' DAY)
            AND dt.is_deleted = 0
            AND p.is_deleted = 0
          ORDER BY p.name, dt.sort_order, dt.id'
    );

    $stmt->execute(['uid' => $userId]);

    $rows = $stmt->fetchAll();

    if ($rows === []) {
        return [];
    }

    $ids   = array_map('intval', array_column($rows, 'id'));
    $items = fetch_items_for_trainings($ids);

    $groups = [];

    foreach ($rows as $row) {
        $planId = (int) $row['plan_id'];
        $id     = (int) $row['id'];

        if (!isset($groups[$planId])) {
            $groups[$planId] = [
                'plan_id'     => $planId,
                'plan_name'   => (string) $row['plan_name'],
                'plan_day_id' => (int) $row['plan_day_id'],
                'date'        => (string) $row['date'],
                'trainings'   => [],
            ];
        }

        $groups[$planId]['trainings'][] = [
            'id'           => $id,
            'plan_day_id'  => (int) $row['plan_day_id'],
            'name'         => (string) $row['name'],
            'is_completed' => (bool) (int) $row['is_completed'],
            'sort_order'   => (int) $row['sort_order'],
            'series_id'    => $row['series_id'] === null ? null : (string) $row['series_id'],
            'date'         => (string) $row['date'],
            'items'        => $items[$id] ?? [],
        ];
    }

    return array_values($groups);
}

// =================================================================
// GET – detail jednoho dne
// =================================================================

/**
 * Všechny tréninky jednoho dne včetně položek a nahraných souborů.
 *
 * @return array<int, array<string, mixed>>
 */
function list_day_trainings(int $planDayId, int $userId): array
{
    require_owned_plan_day($planDayId, $userId);

    $stmt = db()->prepare(
        'SELECT ' . DAY_TRAINING_COLUMNS . '
           FROM day_trainings dt
           JOIN plan_days pd ON pd.id = dt.plan_day_id
           JOIN plans p ON p.id = pd.plan_id
          WHERE dt.plan_day_id = :did
            AND p.user_id = :uid
            AND p.is_deleted = 0
            AND dt.is_deleted = 0
          ORDER BY dt.sort_order, dt.id'
    );

    $stmt->execute(['did' => $planDayId, 'uid' => $userId]);

    $rows = $stmt->fetchAll();

    if ($rows === []) {
        return [];
    }

    $ids   = array_map('intval', array_column($rows, 'id'));
    $items = fetch_items_for_trainings($ids);
    $files = fetch_files_for_trainings($ids);

    $out = [];

    foreach ($rows as $row) {
        $id = (int) $row['id'];

        $out[] = map_day_training($row, $items[$id] ?? [], $files[$id] ?? []);
    }

    return $out;
}

/**
 * Jeden denní trénink uživatele (jen nesmazaný) včetně položek a souborů.
 */
function fetch_day_training(int $id, int $userId): ?array
{
    $stmt = db()->prepare(
        'SELECT ' . DAY_TRAINING_COLUMNS . '
           FROM day_trainings dt
           JOIN plan_days pd ON pd.id = dt.plan_day_id
           JOIN plans p ON p.id = pd.plan_id
          WHERE dt.id = :id
            AND p.user_id = :uid
            AND p.is_deleted = 0
            AND dt.is_deleted = 0'
    );

    $stmt->execute(['id' => $id, 'uid' => $userId]);

    $row = $stmt->fetch();

    if ($row === false) {
        return null;
    }

    $items = fetch_items_for_trainings([$id]);
    $files = fetch_files_for_trainings([$id]);

    return map_day_training($row, $items[$id] ?? [], $files[$id] ?? []);
}

/**
 * Převede řádek denního tréninku na výstup pro klienta.
 */
function map_day_training(array $row, array $items, array $files): array
{
    return [
        'id'              => (int) $row['id'],
        'plan_day_id'     => (int) $row['plan_day_id'],
        'name'            => (string) $row['name'],
        'date'            => (string) $row['date'],
        'is_completed'    => (bool) (int) $row['is_completed'],
        'completed_at'    => $row['completed_at'],
        'series_id'       => $row['series_id'] === null ? null : (string) $row['series_id'],
        'series_position' => $row['series_position'] === null ? null : (int) $row['series_position'],
        'series_length'   => $row['series_length'] === null ? null : (int) $row['series_length'],
        'sort_order'      => (int) $row['sort_order'],
        'created_at'      => $row['created_at'],
        'updated_at'      => $row['updated_at'],
        'items'           => $items,
        'files'           => $files,
    ];
}

/**
 * Položky pro více denních tréninků najednou, seskupené podle day_training_id.
 *
 * @param array<int, int> $ids
 * @return array<int, array<int, array<string, mixed>>>
 */
function fetch_items_for_trainings(array $ids): array
{
    if ($ids === []) {
        return [];
    }

    $placeholders = implode(',', array_fill(0, count($ids), '?'));

    $stmt = db()->prepare(
        'SELECT ' . DAY_ITEM_COLUMNS . '
           FROM day_training_items dti
           LEFT JOIN sport_types st ON st.id = dti.sport_type_id
          WHERE dti.day_training_id IN (' . $placeholders . ')
          ORDER BY dti.day_training_id, dti.sort_order, dti.id'
    );

    $stmt->execute($ids);

    $grouped = [];

    foreach ($stmt->fetchAll() as $row) {
        $grouped[(int) $row['day_training_id']][] = map_day_item($row);
    }

    return $grouped;
}

/**
 * Soubory (GPX) pro více denních tréninků najednou, seskupené podle tréninku.
 * Cesta na disku se klientovi neposílá.
 *
 * @param array<int, int> $ids
 * @return array<int, array<int, array<string, mixed>>>
 */
function fetch_files_for_trainings(array $ids): array
{
    if ($ids === []) {
        return [];
    }

    $placeholders = implode(',', array_fill(0, count($ids), '?'));

    $stmt = db()->prepare(
        'SELECT id, day_training_id, filename, size, uploaded_at
           FROM day_training_files
          WHERE day_training_id IN (' . $placeholders . ')
          ORDER BY day_training_id, uploaded_at, id'
    );

    $stmt->execute($ids);

    $grouped = [];

    foreach ($stmt->fetchAll() as $row) {
        $grouped[(int) $row['day_training_id']][] = [
            'id'              => (int) $row['id'],
            'day_training_id' => (int) $row['day_training_id'],
            'filename'        => (string) $row['filename'],
            'size'            => (int) $row['size'],
            'uploaded_at'     => $row['uploaded_at'],
        ];
    }

    return $grouped;
}

/**
 * Převede řádek snapshot položky na výstup pro klienta.
 */
function map_day_item(array $row): array
{
    return [
        'id'              => (int) $row['id'],
        'day_training_id' => (int) $row['day_training_id'],
        'sort_order'      => (int) $row['sort_order'],
        'sport_type_id'   => $row['sport_type_id'] === null ? null : (int) $row['sport_type_id'],
        'name'            => $row['name'] === null ? null : (string) $row['name'],
        'distance_m'      => $row['distance_m'] === null ? null : (int) $row['distance_m'],
        'time_s'          => $row['time_s'] === null ? null : (int) $row['time_s'],
        'note'            => $row['note'] === null ? null : (string) $row['note'],
        'sport_code'      => $row['sport_code'] === null ? null : (string) $row['sport_code'],
        'sport_name'      => $row['sport_name'] === null ? null : (string) $row['sport_name'],
        'sport_icon'      => $row['sport_icon'] === null ? null : (string) $row['sport_icon'],
    ];
}

// =================================================================
// POST – vložení ze šablony (snapshot)
// =================================================================

/**
 * Vytvoří denní trénink jako kopii šablony.
 *
 * Hodnoty jednotek se do day_training_items zkopírují teď – denní trénink je
 * snapshot, takže pozdější změna jednotky v knihovně se ho netýká.
 *
 * @return array<string, mixed> nový trénink včetně položek
 */
function insert_from_template(int $userId, array $body): array
{
    $planDayId  = require_int_field($body, 'plan_day_id', 'Den plánu');
    $trainingId = require_int_field($body, 'training_id', 'Šablona');

    require_owned_plan_day($planDayId, $userId);

    $training = fetch_owned_training($trainingId, $userId);

    if ($training === null) {
        json_err('Šablona nenalezena.', 404);
    }

    $templateItems = fetch_template_items($trainingId);

    $pdo = db();
    $pdo->beginTransaction();

    try {
        // nový trénink jde vždy na konec dne
        $stmt = $pdo->prepare(
            'SELECT COALESCE(MAX(sort_order), -1) + 1
               FROM day_trainings
              WHERE plan_day_id = :did
                AND is_deleted = 0'
        );
        $stmt->execute(['did' => $planDayId]);
        $sortOrder = (int) $stmt->fetchColumn();

        $stmt = $pdo->prepare(
            'INSERT INTO day_trainings
                (plan_day_id, user_id, name, series_id, series_position, series_length,
                 is_completed, completed_at, sort_order, is_deleted, created_at, updated_at)
             VALUES
                (:did, :uid, :name, NULL, NULL, NULL, 0, NULL, :sort, 0, NOW(), NOW())'
        );

        $stmt->execute([
            'did'  => $planDayId,
            'uid'  => $userId,
            'name' => $training['name'],
            'sort' => $sortOrder,
        ]);

        $newId = (int) $pdo->lastInsertId();

        $insertItem = $pdo->prepare(
            'INSERT INTO day_training_items
                (day_training_id, sort_order, sport_type_id, name, distance_m, time_s, note)
             VALUES
                (:dtid, :sort, :sport, :name, :distance, :time, :note)'
        );

        // pořadí položek šablony zůstává zachované (0..n-1)
        foreach ($templateItems as $index => $item) {
            $insertItem->execute([
                'dtid'     => $newId,
                'sort'     => $index,
                'sport'    => $item['sport_type_id'],
                'name'     => $item['name'],
                'distance' => $item['distance_m'],
                'time'     => $item['time_s'],
                'note'     => $item['note'],
            ]);
        }

        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }

    return fetch_day_training($newId, $userId);
}

/**
 * Šablona uživatele (jen id a název) nebo null.
 */
function fetch_owned_training(int $id, int $userId): ?array
{
    $stmt = db()->prepare(
        'SELECT id, name
           FROM trainings
          WHERE id = :id
            AND user_id = :uid
            AND is_deleted = 0'
    );

    $stmt->execute(['id' => $id, 'uid' => $userId]);
    $row = $stmt->fetch();

    return $row === false ? null : ['id' => (int) $row['id'], 'name' => (string) $row['name']];
}

/**
 * Hodnoty jednotek šablony v pořadí (podklad pro snapshot).
 *
 * @return array<int, array<string, mixed>>
 */
function fetch_template_items(int $trainingId): array
{
    $stmt = db()->prepare(
        'SELECT tu.sport_type_id, tu.name, tu.distance_m, tu.time_s, tu.note
           FROM training_items ti
           JOIN training_units tu ON tu.id = ti.training_unit_id
          WHERE ti.training_id = :tid
            AND tu.is_deleted = 0
          ORDER BY ti.sort_order, ti.id'
    );

    $stmt->execute(['tid' => $trainingId]);

    return array_map(static function (array $row): array {
        return [
            'sport_type_id' => $row['sport_type_id'] === null ? null : (int) $row['sport_type_id'],
            'name'          => $row['name'] === null ? null : (string) $row['name'],
            'distance_m'    => $row['distance_m'] === null ? null : (int) $row['distance_m'],
            'time_s'        => $row['time_s'] === null ? null : (int) $row['time_s'],
            'note'          => $row['note'] === null ? null : (string) $row['note'],
        ];
    }, $stmt->fetchAll());
}

// =================================================================
// PUT – přejmenování, hodnoty položek, hotovo
// =================================================================

/**
 * Přejmenuje denní trénink (název není vázaný na šablonu).
 *
 * @return array<string, mixed>
 */
function rename_day_training(int $id, int $userId, array $body): array
{
    $name = validate_training_name($body);

    $stmt = db()->prepare(
        'UPDATE day_trainings
            SET name       = :name,
                updated_at = NOW()
          WHERE id = :id
            AND user_id = :uid
            AND is_deleted = 0'
    );

    $stmt->execute(['name' => $name, 'id' => $id, 'uid' => $userId]);

    return fetch_day_training($id, $userId);
}

/**
 * Upraví hodnoty existujících položek denního tréninku.
 *
 * Položky se nepřidávají ani neodebírají – mění se jen předané hodnoty
 * (name, distance_m, time_s, note). Nepředané klíče zůstávají beze změny.
 *
 * @return array<string, mixed>
 */
function update_day_training_items(int $id, int $userId, array $body): array
{
    $input = $body['items'] ?? null;

    if (!is_array($input) || $input === []) {
        json_err('Chybí pole items (neprázdné pole položek).', 400);
    }

    // položky, které k tréninku opravdu patří
    $stmt = db()->prepare('SELECT id FROM day_training_items WHERE day_training_id = :dtid');
    $stmt->execute(['dtid' => $id]);

    $existing = array_map('intval', $stmt->fetchAll(PDO::FETCH_COLUMN));

    $updates = [];

    foreach (array_values($input) as $raw) {
        if (!is_array($raw)) {
            json_err('Každá položka musí být objekt.', 400);
        }

        $itemId = filter_var(
            $raw['id'] ?? null,
            FILTER_VALIDATE_INT,
            ['options' => ['min_range' => 1]]
        );

        if ($itemId === false) {
            json_err('Každá položka musí mít platné id.', 400);
        }

        if (!in_array($itemId, $existing, true)) {
            json_err('Položka ' . $itemId . ' do tohoto tréninku nepatří.', 400);
        }

        if (isset($updates[$itemId])) {
            json_err('Položka ' . $itemId . ' je v requestu víckrát.', 400);
        }

        $set = [];

        if (array_key_exists('name', $raw)) {
            $set['name'] = validate_optional_text($raw['name'], 100, 'Název položky');
        }

        if (array_key_exists('distance_m', $raw)) {
            $set['distance_m'] = validate_optional_int($raw['distance_m'], 'Vzdálenost');
        }

        if (array_key_exists('time_s', $raw)) {
            $set['time_s'] = validate_optional_int($raw['time_s'], 'Čas');
        }

        if (array_key_exists('note', $raw)) {
            $set['note'] = validate_optional_text($raw['note'], 255, 'Poznámka');
        }

        $updates[$itemId] = $set;
    }

    $pdo = db();
    $pdo->beginTransaction();

    try {
        foreach ($updates as $itemId => $set) {
            if ($set === []) {
                continue;
            }

            $assignments = [];
            $params      = ['id' => $itemId, 'dtid' => $id];

            foreach ($set as $column => $value) {
                $assignments[]      = $column . ' = :' . $column;
                $params[$column]    = $value;
            }

            $stmt = $pdo->prepare(
                'UPDATE day_training_items
                    SET ' . implode(', ', $assignments) . '
                  WHERE id = :id
                    AND day_training_id = :dtid'
            );

            $stmt->execute($params);
        }

        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }

    return fetch_day_training($id, $userId);
}

/**
 * Označí trénink jako hotový / nehotový a nastaví kvůli tomu completed_at.
 *
 * @return array<string, mixed>
 */
function set_completed(int $id, int $userId, array $body): array
{
    $flag = normalise_completed($body['is_completed'] ?? null);

    // IF() kvůli completed_at; dva placeholdery, protože nativní prepared
    // statementy nedovolí použít stejný pojmenovaný parametr dvakrát.
    $stmt = db()->prepare(
        'UPDATE day_trainings
            SET is_completed = :flag,
                completed_at = IF(:flag2 = 1, NOW(), NULL),
                updated_at   = NOW()
          WHERE id = :id
            AND user_id = :uid
            AND is_deleted = 0'
    );

    $stmt->execute([
        'flag'  => $flag,
        'flag2' => $flag,
        'id'    => $id,
        'uid'   => $userId,
    ]);

    return fetch_day_training($id, $userId);
}

// =================================================================
// Ověření vlastnictví a vstupů
// =================================================================

/**
 * Ověří, že plán existuje a patří uživateli (jinak 404).
 */
function require_owned_plan(int $planId, int $userId): void
{
    $stmt = db()->prepare(
        'SELECT 1 FROM plans
          WHERE id = :id AND user_id = :uid AND is_deleted = 0'
    );

    $stmt->execute(['id' => $planId, 'uid' => $userId]);

    if ($stmt->fetchColumn() === false) {
        json_err('Plán nenalezen.', 404);
    }
}

/**
 * Ověří, že den plánu existuje a jeho plán patří uživateli (jinak 404).
 */
function require_owned_plan_day(int $planDayId, int $userId): void
{
    $stmt = db()->prepare(
        'SELECT 1
           FROM plan_days pd
           JOIN plans p ON p.id = pd.plan_id
          WHERE pd.id = :id
            AND p.user_id = :uid
            AND p.is_deleted = 0'
    );

    $stmt->execute(['id' => $planDayId, 'uid' => $userId]);

    if ($stmt->fetchColumn() === false) {
        json_err('Den plánu nenalezen.', 404);
    }
}

/**
 * Přečte a ověří kladné celé číslo z URL (např. ?id=N).
 */
function require_id_param(string $key, string $label): int
{
    $id = filter_var(
        $_GET[$key] ?? null,
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => 1]]
    );

    if ($id === false) {
        json_err('Chybí nebo je neplatné ' . $key . ' (' . $label . ').', 400);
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
 * Akce z URL (?action=items) nebo z těla requestu.
 */
function requested_action(array $body): string
{
    $action = $_GET['action'] ?? ($body['action'] ?? '');

    return is_string($action) ? strtolower(trim($action)) : '';
}

// =================================================================
// Validace hodnot
// =================================================================

/**
 * Zvaliduje název tréninku (povinný, max 100 znaků jako VARCHAR(100)).
 */
function validate_training_name(array $input): string
{
    $name = trim((string) ($input['name'] ?? ''));

    if ($name === '') {
        json_err('Název tréninku je povinný.', 400);
    }

    if (mb_strlen($name, 'UTF-8') > 100) {
        json_err('Název může mít nejvýše 100 znaků.', 400);
    }

    return $name;
}

/**
 * Nepovinný text (NULL nebo prázdný = null), hlídá strop znaků.
 */
function validate_optional_text($value, int $max, string $label): ?string
{
    if ($value === null) {
        return null;
    }

    if (!is_scalar($value)) {
        json_err($label . ' musí být text.', 400);
    }

    $text = trim((string) $value);

    if ($text === '') {
        return null;
    }

    if (mb_strlen($text, 'UTF-8') > $max) {
        json_err($label . ' může mít nejvýše ' . $max . ' znaků.', 400);
    }

    return $text;
}

/**
 * Nepovinné nezáporné celé číslo (NULL nebo prázdný = null).
 */
function validate_optional_int($value, string $label): ?int
{
    if ($value === null || $value === '') {
        return null;
    }

    $int = filter_var($value, FILTER_VALIDATE_INT, ['options' => ['min_range' => 0]]);

    if ($int === false) {
        json_err($label . ' musí být nezáporné celé číslo.', 400);
    }

    return $int;
}

/**
 * is_completed z těla requestu převede na 0/1 (jiná hodnota = 400).
 */
function normalise_completed($raw): int
{
    $value = null;

    if ($raw === true || $raw === 1 || $raw === '1') {
        $value = 1;
    } elseif ($raw === false || $raw === 0 || $raw === '0') {
        $value = 0;
    }

    if ($value === null) {
        json_err('Pole is_completed musí být 0 nebo 1.', 400);
    }

    return $value;
}





