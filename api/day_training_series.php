<?php
/**
 * API – série denních tréninků (fáze 14).
 *
 * POST                       ... rozkopíruje denní trénink každých N dní do konce plánu
 *                                (JSON: day_training_id, every_n_days)
 *                                Zdroj se stane 1. členem řady, kopie 2..N; kopie jsou
 *                                snapshot (vlastní day_training_items), series_id drží
 *                                všechny pohromadě.
 * PUT    ?action=series      ... hromadná editace všech aktivních členů řady
 *                                (JSON: series_id, name?, items?)
 *                                items = [{id, name?, distance_m?, time_s?, note?}];
 *                                id může patřit kterémukoli členovi – hodnoty se podle
 *                                sort_order přepíšou všem členům (i ručně upraveným).
 * DELETE ?series_id=UUID     ... soft delete všech aktivních členů řady
 *
 * Vše je vázané na current_user_id() – cizí řadu nelze číst ani měnit.
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

$method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
require_method('POST', 'PUT', 'DELETE');

$userId = current_user_id();

switch ($method) {
    // -------------------------------------------------------------
    // POST – rozkopírování tréninku každých N dní do konce plánu
    // -------------------------------------------------------------
    case 'POST':
        check_csrf();

        json_ok(repeat_training($userId, json_body()));

    // -------------------------------------------------------------
    // PUT – hromadná editace řady (název + hodnoty položek)
    // -------------------------------------------------------------
    case 'PUT':
        check_csrf();

        $body   = json_body();
        $action = requested_action($body);

        if ($action !== '' && $action !== 'series') {
            json_err('Neznámá akce.', 400);
        }

        json_ok(update_series($userId, $body));

    // -------------------------------------------------------------
    // DELETE – soft delete celé řady
    // -------------------------------------------------------------
    case 'DELETE':
        check_csrf();

        json_ok(delete_series($userId, require_series_param()));
}

json_err('Neznámá akce.', 400);

// =================================================================
// POST – opakování
// =================================================================

/**
 * Rozkopíruje trénink každých N dní do konce plánu a celou řadu označí
 * společným series_id.
 *
 * @return array<string, mixed> series_id, series_length, created, dates, training_ids
 */
function repeat_training(int $userId, array $body): array
{
    $trainingId = require_int_field($body, 'day_training_id', 'Denní trénink', 1, 2147483647);
    $everyN     = require_int_field($body, 'every_n_days', 'Opakovat každých dní', 1, 365);

    $source = fetch_series_source($trainingId, $userId);

    if ($source === null) {
        json_err('Trénink nenalezen.', 404);
    }

    if ($source['series_id'] !== null) {
        json_err('Trénink už je součástí řady – uprav nebo smaž celou řadu.', 400);
    }

    // které dny plánu se mají naplnit (date + N, + 2N, … <= date_to)
    $dates = collect_repeat_dates($source['date'], $source['date_to'], $everyN);

    if ($dates === []) {
        json_err('Do konce plánu se nevejde žádná kopie – zvol menší interval.', 400);
    }

    $dayIdsByDate = fetch_plan_day_ids($source['plan_id'], $dates);

    if ($dayIdsByDate === []) {
        json_err('V plánu chybí dny pro opakování.', 400);
    }

    $seriesId = uuid_v4();
    $length   = count($dayIdsByDate) + 1;
    $items    = fetch_day_item_values($trainingId);

    $pdo = db();
    $pdo->beginTransaction();

    $createdIds = [$trainingId];

    try {
        // zdroj = první člen řady
        $stmt = $pdo->prepare(
            'UPDATE day_trainings
                SET series_id       = :sid,
                    series_position = 1,
                    series_length   = :len,
                    updated_at      = NOW()
              WHERE id = :id
                AND user_id = :uid
                AND is_deleted = 0'
        );

        $stmt->execute(['sid' => $seriesId, 'len' => $length, 'id' => $trainingId, 'uid' => $userId]);

        $maxSort = $pdo->prepare(
            'SELECT COALESCE(MAX(sort_order), -1) + 1
               FROM day_trainings
              WHERE plan_day_id = :did
                AND is_deleted = 0'
        );

        $insertTraining = $pdo->prepare(
            'INSERT INTO day_trainings
                (plan_day_id, user_id, name, series_id, series_position, series_length,
                 is_completed, completed_at, sort_order, is_deleted, created_at, updated_at)
             VALUES
                (:did, :uid, :name, :sid, :pos, :len, 0, NULL, :sort, 0, NOW(), NOW())'
        );

        $insertItem = $pdo->prepare(
            'INSERT INTO day_training_items
                (day_training_id, sort_order, sport_type_id, name, distance_m, time_s, note)
             VALUES
                (:dtid, :sort, :sport, :name, :distance, :time, :note)'
        );

        $position = 1;

        foreach ($dayIdsByDate as $planDayId) {
            $position++;

            // kopie jde vždy na konec dne (stejně jako vkládání ze šablony)
            $maxSort->execute(['did' => $planDayId]);
            $sortOrder = (int) $maxSort->fetchColumn();

            $insertTraining->execute([
                'did'  => $planDayId,
                'uid'  => $userId,
                'name' => $source['name'],
                'sid'  => $seriesId,
                'pos'  => $position,
                'len'  => $length,
                'sort' => $sortOrder,
            ]);

            $newId = (int) $pdo->lastInsertId();

            // snapshot položek zdroje (nová id, stejné pořadí a hodnoty)
            foreach ($items as $index => $item) {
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

            $createdIds[] = $newId;
        }

        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }

    return [
        'series_id'     => $seriesId,
        'series_length' => $length,
        'created'       => count($dayIdsByDate),
        'dates'         => array_keys($dayIdsByDate),
        'training_ids'  => $createdIds,
    ];
}

/**
 * Data zdrojového tréninku + rozsah jeho plánu (nebo null, když neexistuje).
 *
 * @return array<string, mixed>|null
 */
function fetch_series_source(int $id, int $userId): ?array
{
    $stmt = db()->prepare(
        'SELECT dt.id, dt.name, dt.series_id, dt.plan_day_id,
                pd.date, pd.plan_id, p.date_to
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

    return [
        'id'          => (int) $row['id'],
        'name'        => (string) $row['name'],
        'series_id'   => $row['series_id'] === null ? null : (string) $row['series_id'],
        'plan_day_id' => (int) $row['plan_day_id'],
        'date'        => (string) $row['date'],
        'plan_id'     => (int) $row['plan_id'],
        'date_to'     => (string) $row['date_to'],
    ];
}

/**
 * Data, na která se mají kopie rozkopírovat (date + N, + 2N, … <= date_to).
 *
 * @return array<int, string> data YYYY-MM-DD
 */
function collect_repeat_dates(string $from, string $dateTo, int $everyNDays): array
{
    $dates  = [];
    $cursor = new DateTimeImmutable($from);
    $end    = new DateTimeImmutable($dateTo);
    $step   = '+' . $everyNDays . ' days';

    while (true) {
        $cursor = $cursor->modify($step);

        if ($cursor > $end) {
            break;
        }

        $dates[] = $cursor->format('Y-m-d');
    }

    return $dates;
}

/**
 * Mapa datum => plan_day_id pro zadaná data jednoho plánu.
 *
 * @param array<int, string> $dates
 * @return array<string, int>
 */
function fetch_plan_day_ids(int $planId, array $dates): array
{
    if ($dates === []) {
        return [];
    }

    $placeholders = implode(',', array_fill(0, count($dates), '?'));

    $stmt = db()->prepare(
        'SELECT id, date
           FROM plan_days
          WHERE plan_id = ?
            AND date IN (' . $placeholders . ')
          ORDER BY date'
    );

    $stmt->execute(array_merge([$planId], $dates));

    $out = [];

    foreach ($stmt->fetchAll() as $row) {
        $out[(string) $row['date']] = (int) $row['id'];
    }

    return $out;
}

/**
 * Hodnoty položek tréninku v pořadí (podklad pro kopie).
 *
 * @return array<int, array<string, mixed>>
 */
function fetch_day_item_values(int $dayTrainingId): array
{
    $stmt = db()->prepare(
        'SELECT sport_type_id, name, distance_m, time_s, note
           FROM day_training_items
          WHERE day_training_id = :dtid
          ORDER BY sort_order, id'
    );

    $stmt->execute(['dtid' => $dayTrainingId]);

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
// PUT – hromadná editace řady
// =================================================================

/**
 * Přepíše název a/nebo hodnoty položek všem aktivním členům řady.
 *
 * @return array<string, mixed> series_id, affected, items, name
 */
function update_series(int $userId, array $body): array
{
    $seriesId = require_uuid_field($body, 'series_id');
    $members  = fetch_series_member_ids($seriesId, $userId);

    if ($members === []) {
        json_err('Řada nenalezena.', 404);
    }

    $name      = array_key_exists('name', $body) ? validate_training_name($body) : null;
    $itemSets  = array_key_exists('items', $body)
        ? build_series_item_updates($body['items'], $members)
        : [];

    if ($name === null && $itemSets === []) {
        json_err('Není co změnit – pošli name nebo items.', 400);
    }

    $pdo = db();
    $pdo->beginTransaction();

    try {
        if ($name !== null) {
            $stmt = $pdo->prepare(
                'UPDATE day_trainings
                    SET name = :name, updated_at = NOW()
                  WHERE series_id = :sid
                    AND user_id = :uid
                    AND is_deleted = 0'
            );

            $stmt->execute(['name' => $name, 'sid' => $seriesId, 'uid' => $userId]);
        }

        if ($itemSets !== []) {
            $placeholders = implode(',', array_fill(0, count($members), '?'));

            foreach ($itemSets as $sortOrder => $set) {
                $assignments = [];
                $values      = [];

                foreach ($set as $column => $value) {
                    $assignments[] = $column . ' = ?';
                    $values[]      = $value;
                }

                // hodnoty ze zdrojového dne se přepíšou všem členům na stejném sort_order
                $stmt = $pdo->prepare(
                    'UPDATE day_training_items
                        SET ' . implode(', ', $assignments) . '
                      WHERE day_training_id IN (' . $placeholders . ')
                        AND sort_order = ?'
                );

                $stmt->execute(array_merge($values, $members, [$sortOrder]));
            }
        }

        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }

    return [
        'series_id' => $seriesId,
        'affected'  => count($members),
        'items'     => count($itemSets),
        'name'      => $name,
    ];
}

/**
 * Z validovaných položek requestu udělá mapu sort_order => změněné sloupce.
 *
 * Id položek patří jednomu konkrétnímu členovi řady; sort_order se používá
 * proto, aby se stejná hodnota zapsala i ostatním členům (mají vlastní id).
 *
 * @param mixed $input
 * @param array<int, int> $members
 * @return array<int, array<string, mixed>>
 */
function build_series_item_updates($input, array $members): array
{
    if (!is_array($input) || $input === []) {
        json_err('Pole items musí být neprázdné pole položek.', 400);
    }

    $placeholders = implode(',', array_fill(0, count($members), '?'));

    // id -> sort_order pro všechny položky všech členů
    $stmt = db()->prepare(
        'SELECT id, sort_order
           FROM day_training_items
          WHERE day_training_id IN (' . $placeholders . ')'
    );

    $stmt->execute($members);

    $orderByItem = [];

    foreach ($stmt->fetchAll() as $row) {
        $orderByItem[(int) $row['id']] = (int) $row['sort_order'];
    }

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

        if (!isset($orderByItem[$itemId])) {
            json_err('Položka ' . $itemId . ' do této řady nepatří.', 400);
        }

        $sortOrder = $orderByItem[$itemId];

        if (isset($updates[$sortOrder])) {
            json_err('Položka s pořadím ' . $sortOrder . ' je v requestu víckrát.', 400);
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

        if ($set !== []) {
            $updates[$sortOrder] = $set;
        }
    }

    return $updates;
}

// =================================================================
// DELETE – soft delete celé řady
// =================================================================

/**
 * Soft-smaže všechny aktivní členy řady.
 *
 * @return array<string, mixed> series_id, deleted
 */
function delete_series(int $userId, string $seriesId): array
{
    if (fetch_series_member_ids($seriesId, $userId) === []) {
        json_err('Řada nenalezena.', 404);
    }

    $stmt = db()->prepare(
        'UPDATE day_trainings dt
           JOIN plan_days pd ON pd.id = dt.plan_day_id
           JOIN plans p ON p.id = pd.plan_id
            SET dt.is_deleted = 1,
                dt.updated_at = NOW()
          WHERE dt.series_id = :sid
            AND p.user_id = :uid
            AND p.is_deleted = 0
            AND dt.is_deleted = 0'
    );

    $stmt->execute(['sid' => $seriesId, 'uid' => $userId]);

    return ['series_id' => $seriesId, 'deleted' => $stmt->rowCount()];
}

/**
 * Id všech aktivních členů řady, které patří uživateli (v pořadí podle data).
 *
 * @return array<int, int>
 */
function fetch_series_member_ids(string $seriesId, int $userId): array
{
    $stmt = db()->prepare(
        'SELECT dt.id
           FROM day_trainings dt
           JOIN plan_days pd ON pd.id = dt.plan_day_id
           JOIN plans p ON p.id = pd.plan_id
          WHERE dt.series_id = :sid
            AND p.user_id = :uid
            AND p.is_deleted = 0
            AND dt.is_deleted = 0
          ORDER BY pd.date, dt.sort_order, dt.id'
    );

    $stmt->execute(['sid' => $seriesId, 'uid' => $userId]);

    return array_map('intval', $stmt->fetchAll(PDO::FETCH_COLUMN));
}

// =================================================================
// Vstupy a validace
// =================================================================

/**
 * Povinné celé číslo z JSON těla v rozsahu min..max.
 */
function require_int_field(array $body, string $key, string $label, int $min = 1, int $max = 3650): int
{
    if (!isset($body[$key]) || $body[$key] === '') {
        json_err('Chybí pole ' . $key . ' (' . $label . ').', 400);
    }

    $value = filter_var(
        $body[$key],
        FILTER_VALIDATE_INT,
        ['options' => ['min_range' => $min, 'max_range' => $max]]
    );

    if ($value === false) {
        json_err('Pole ' . $key . ' (' . $label . ') musí být celé číslo ' . $min . '–' . $max . '.', 400);
    }

    return $value;
}

/**
 * series_id z těla requestu (UUID), jinak 400.
 */
function require_uuid_field(array $body, string $key): string
{
    if (!isset($body[$key]) || $body[$key] === '') {
        json_err('Chybí pole ' . $key . ' (řada).', 400);
    }

    return validate_uuid($body[$key], 'series_id');
}

/**
 * series_id z URL (?series_id=UUID), jinak 400.
 */
function require_series_param(): string
{
    if (!isset($_GET['series_id']) || $_GET['series_id'] === '') {
        json_err('Chybí series_id (řada).', 400);
    }

    return validate_uuid($_GET['series_id'], 'series_id');
}

/**
 * Zvaliduje UUID (u série v4, ale tvar stačí) a vrátí ho malými písmeny.
 */
function validate_uuid($value, string $label): string
{
    if (!is_scalar($value)) {
        json_err($label . ' musí být UUID.', 400);
    }

    $uuid = strtolower(trim((string) $value));

    if (preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $uuid) !== 1) {
        json_err($label . ' musí být UUID (např. 1b4e28ba-2fa1-4b0c-9f0c-2f7f4b4f9a11).', 400);
    }

    return $uuid;
}

/**
 * Akce z URL (?action=series) nebo z těla requestu.
 */
function requested_action(array $body): string
{
    $action = $_GET['action'] ?? ($body['action'] ?? '');

    return is_string($action) ? strtolower(trim($action)) : '';
}

/**
 * Náhodné UUID v4 (series_id).
 */
function uuid_v4(): string
{
    $bytes = random_bytes(16);

    $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40); // verze 4
    $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80); // varianta RFC 4122

    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($bytes), 4));
}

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
