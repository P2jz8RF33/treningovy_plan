<?php
/**
 * API – kopírování plánu (fáze 17).
 *
 * POST ?action=next_month  (JSON: source_plan_id, name?)
 *   – nový plán posunutý o jeden měsíc: date_from i date_to +1 měsíc
 *     (stejný den, nebo poslední den měsíce; 31. 10. + 1 měsíc = 30. 11.)
 *   – výchozí název „{name} - kopie“
 *
 * POST ?action=from_date   (JSON: source_plan_id, target_date, new_name?|name?)
 *   – nový plán začíná v target_date, offset = target_date - source.date_from
 *     a zachová délku: date_to = target_date + (source.date_to - source.date_from)
 *
 * Co se kopíruje:
 *   - plán           (user_id, is_default = 0, nové datumy)
 *   - plan_days      (každý den nového rozsahu, stejně jako POST /api/plans.php)
 *   - day_trainings  (name + sort_order, is_completed = 0, completed_at = NULL)
 *   - řady tréninků  (nové series_id, přečíslované pozice 1..N) – kopie tvoří
 *                    vlastní řadu, takže „Změnit/Smazat celou řadu“ funguje
 *                    i v novém plánu, ale změny se nepřenášejí do zdroje
 *   - day_training_items (snapshot položek – název, sport, vzdálenost, čas, pozn.)
 * Co se NEKOPÍRUJE:
 *   - day_training_files (GPX) – nové tréninky začínají bez souborů
 *   - dny bez tréninků zůstávají prázdné
 *
 * Vše je vázané na current_user_id(), cizí plán nelze kopírovat.
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

// Strop rozsahu nového plánu – stejná ochrana jako v /api/plans.php
const COPY_MAX_DAYS = 3660;

// Název plánu je VARCHAR(100)
const COPY_NAME_MAX = 100;

// Výchozí přípona názvu kopie
const COPY_NAME_SUFFIX = ' - kopie';

require_method('POST');
check_csrf();

$userId = current_user_id();
$body   = json_body();
$action = requested_action($body);

switch ($action) {
    // -------------------------------------------------------------
    // Kopie do příštího měsíce (obě data +1 měsíc se zalomením dne)
    // -------------------------------------------------------------
    case 'next_month':
        $source = fetch_source_plan(
            require_int_field($body, 'source_plan_id', 'Zdrojový plán'),
            $userId
        );

        json_ok(copy_plan(
            $userId,
            $source,
            add_months_clamped($source['date_from'], 1),
            add_months_clamped($source['date_to'], 1),
            copy_name($body, $source['name']),
            'next_month'
        ));

    // -------------------------------------------------------------
    // Kopie od zvoleného data (posun celé struktury o offset dní)
    // -------------------------------------------------------------
    case 'from_date':
        $source = fetch_source_plan(
            require_int_field($body, 'source_plan_id', 'Zdrojový plán'),
            $userId
        );

        $targetDate = validate_copy_date($body, 'target_date', 'Datum od');
        $spanDays   = days_between($source['date_from'], $source['date_to']);

        json_ok(copy_plan(
            $userId,
            $source,
            $targetDate,
            shift_days($targetDate, $spanDays),
            copy_name($body, $source['name']),
            'from_date'
        ));
}

json_err('Neznámá akce – použij action=next_month nebo action=from_date.', 400);

// =================================================================
// Vlastní kopie plánu
// =================================================================

/**
 * Zkopíruje všechny aktivní denní tréninky zdrojového plánu do cílových dnů.
 *
 * Nový trénink má vždy is_completed = 0 a completed_at = NULL. Řady se
 * zachovávají: každá zdrojová řada dostane v kopii vlastní UUID a pozice
 * 1..N, takže v novém plánu jde dál používat „Změnit v celé řadě“ /
 * „Smazat celou řadu“, ale zásah zůstane jen v kopii (zdroj se nemění).
 * Soubory (GPX) se nekopírují.
 *
 * @param array<string, int> $targetDays mapa datum -> plan_day_id nového plánu
 * @return array{trainings:int,items:int,skipped:int,series:int}
 */
function copy_source_trainings(
    PDO $pdo,
    int $userId,
    int $sourcePlanId,
    array $targetDays,
    string $mode,
    int $offsetDays
): array {
    $stmt = $pdo->prepare(
        'SELECT dt.id, dt.name, dt.sort_order, dt.series_id, pd.date
           FROM day_trainings dt
           JOIN plan_days pd ON pd.id = dt.plan_day_id
          WHERE pd.plan_id = :pid
            AND dt.user_id = :uid
            AND dt.is_deleted = 0
          ORDER BY pd.date, dt.sort_order, dt.id'
    );

    $stmt->execute(['pid' => $sourcePlanId, 'uid' => $userId]);

    $rows = $stmt->fetchAll();

    $insertTraining = $pdo->prepare(
        'INSERT INTO day_trainings
            (plan_day_id, user_id, name, series_id, series_position, series_length,
             is_completed, completed_at, sort_order, is_deleted, created_at, updated_at)
         VALUES
            (:did, :uid, :name, :sid, :pos, :len, 0, NULL, :sort, 0, NOW(), NOW())'
    );

    // snapshot položek jedním dotazem (kopíruje se pořadí i hodnoty)
    $insertItems = $pdo->prepare(
        'INSERT INTO day_training_items
            (day_training_id, sort_order, sport_type_id, name, distance_m, time_s, note)
         SELECT :new, sort_order, sport_type_id, name, distance_m, time_s, note
           FROM day_training_items
          WHERE day_training_id = :src
          ORDER BY sort_order, id'
    );

    // 1. průchod – kam který trénink padne a kolik členů mají řady v kopii
    $planned       = [];
    $seriesMembers = [];
    $skipped       = 0;

    foreach ($rows as $row) {
        $sourceDate = (string) $row['date'];
        $targetDate = $mode === 'next_month'
            ? add_months_clamped($sourceDate, 1)
            : shift_days($sourceDate, $offsetDays);

        if (!isset($targetDays[$targetDate])) {
            $skipped++;
            continue;
        }

        $seriesId = $row['series_id'] === null ? null : (string) $row['series_id'];

        if ($seriesId !== null) {
            $seriesMembers[$seriesId] = ($seriesMembers[$seriesId] ?? 0) + 1;
        }

        $planned[] = [
            'id'     => (int) $row['id'],
            'name'   => (string) $row['name'],
            'sort'   => (int) $row['sort_order'],
            'day'    => $targetDays[$targetDate],
            'series' => $seriesId,
        ];
    }

    // 2. průchod – každá řada dostane vlastní UUID a pozice 1..N podle data;
    // jediný člen řady v kopii řadu netvoří (nedal by se opakovat ani hromadně
    // editovat), proto zůstane bez series_*
    $seriesUuid  = [];
    $seriesNext  = [];

    foreach ($seriesMembers as $sourceSeriesId => $count) {
        if ($count >= 2) {
            $seriesUuid[$sourceSeriesId] = uuid_v4();
            $seriesNext[$sourceSeriesId] = 0;
        }
    }

    $usedSort  = [];
    $trainings = 0;
    $items     = 0;

    foreach ($planned as $row) {
        $targetDayId = $row['day'];
        $seriesId    = null;
        $seriesPos   = null;
        $seriesLen   = null;

        if ($row['series'] !== null && isset($seriesUuid[$row['series']])) {
            $seriesId  = $seriesUuid[$row['series']];
            $seriesPos = ++$seriesNext[$row['series']];
            $seriesLen = $seriesMembers[$row['series']];
        }

        // pořadí ze zdroje; když se dvě zdrojová data slijí do jednoho cílového
        // dne (zalomení 30./31. + 1 měsíc), nový trénink jde na konec dne
        $sort = $row['sort'];

        if (isset($usedSort[$targetDayId][$sort])) {
            $sort = $usedSort[$targetDayId] === []
                ? 0
                : max(array_keys($usedSort[$targetDayId])) + 1;
        }

        $usedSort[$targetDayId][$sort] = true;

        $insertTraining->execute([
            'did'  => $targetDayId,
            'uid'  => $userId,
            'name' => $row['name'],
            'sid'  => $seriesId,
            'pos'  => $seriesPos,
            'len'  => $seriesLen,
            'sort' => $sort,
        ]);

        $newTrainingId = (int) $pdo->lastInsertId();

        $insertItems->execute(['new' => $newTrainingId, 'src' => $row['id']]);

        $items += $insertItems->rowCount();
        $trainings++;
    }

    return [
        'trainings' => $trainings,
        'items'     => $items,
        'skipped'   => $skipped,
        'series'    => count($seriesUuid),
    ];
}

/**
 * Vytvoří kopii plánu včetně dnů, tréninků a snapshotů položek.
 *
 * Vše běží v jedné transakci – když cokoli selže, v DB nezůstane
 * rozpracovaný plán. Cílové dny se hledají podle data v novém plánu;
 * když den v cíli neexistuje (nemělo by nastat), trénink se přeskočí.
 *
 * @param array<string, mixed> $source zdrojový plán (id, name, date_from, date_to)
 * @return array<string, mixed> nový plán + počty zkopírovaných věcí
 */
function copy_plan(
    int $userId,
    array $source,
    string $newFrom,
    string $newTo,
    string $newName,
    string $mode
): array {
    validate_copy_range($newFrom, $newTo);

    $pdo = db();
    $pdo->beginTransaction();

    try {
        $stmt = $pdo->prepare(
            'INSERT INTO plans
                (user_id, name, date_from, date_to, is_default, is_deleted, created_at, updated_at)
             VALUES
                (:uid, :name, :from, :to, 0, 0, NOW(), NOW())'
        );

        $stmt->execute([
            'uid'  => $userId,
            'name' => $newName,
            'from' => $newFrom,
            'to'   => $newTo,
        ]);

        $newPlanId = (int) $pdo->lastInsertId();

        $daysCount = insert_plan_days($pdo, $newPlanId, $newFrom, $newTo);

        // mapa datum -> plan_day_id v novém plánu
        $stmt = $pdo->prepare('SELECT id, date FROM plan_days WHERE plan_id = :pid');
        $stmt->execute(['pid' => $newPlanId]);

        $targetDays = [];

        foreach ($stmt->fetchAll() as $row) {
            $targetDays[(string) $row['date']] = (int) $row['id'];
        }

        // posun zdrojových dnů: buď +1 měsíc, nebo o fixní offset dní
        $offsetDays = $mode === 'from_date'
            ? days_between((string) $source['date_from'], $newFrom)
            : 0;

        $stats = copy_source_trainings(
            $pdo,
            $userId,
            (int) $source['id'],
            $targetDays,
            $mode,
            $offsetDays
        );

        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }

    return [
        'id'                => $newPlanId,
        'name'              => $newName,
        'date_from'         => $newFrom,
        'date_to'           => $newTo,
        'is_default'        => false,
        'days_count'        => $daysCount,
        'copied_trainings'  => $stats['trainings'],
        'copied_items'      => $stats['items'],
        'copied_series'     => $stats['series'],
        'skipped_trainings' => $stats['skipped'],
        'source_plan_id'    => (int) $source['id'],
        'mode'              => $mode,
    ];
}

// =================================================================
// plan_days
// =================================================================

/**
 * Vygeneruje plan_days pro každý den od $from do $to (včetně).
 * Stejné chování jako insert_plan_days() v /api/plans.php – tamní endpoint
 * ale nejde includovat (spouští hned svůj switch).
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

// =================================================================
// Datumové pomocníky
// =================================================================

/**
 * Posun data o N měsíců se zalomením na poslední den cílového měsíce
 * (31. 1. + 1 měsíc = 28./29. 2., 31. 10. + 1 měsíc = 30. 11.).
 */
function add_months_clamped(string $date, int $months): string
{
    $source = new DateTimeImmutable($date);
    $target = $source->modify('first day of this month')
        ->modify(($months < 0 ? '-' : '+') . abs($months) . ' month');

    $day = min((int) $source->format('j'), (int) $target->format('t'));

    return $target
        ->setDate((int) $target->format('Y'), (int) $target->format('n'), $day)
        ->format('Y-m-d');
}

/**
 * Posun data o N dní (záporné N = zpět).
 */
function shift_days(string $date, int $days): string
{
    return (new DateTimeImmutable($date))
        ->modify(($days < 0 ? '-' : '+') . abs($days) . ' day')
        ->format('Y-m-d');
}

/**
 * Počet dní mezi dvěma datumy (date_to - date_from); oba ve formátu YYYY-MM-DD.
 */
function days_between(string $from, string $to): int
{
    return (int) (new DateTimeImmutable($from))->diff(new DateTimeImmutable($to))->days;
}

// =================================================================
// Vstupy a validace
// =================================================================

/**
 * Načte zdrojový plán uživatele (jen nesmazaný) nebo ukončí request 404.
 *
 * @return array<string, mixed>
 */
function fetch_source_plan(int $id, int $userId): array
{
    $stmt = db()->prepare(
        'SELECT id, name, date_from, date_to
           FROM plans
          WHERE id = :id
            AND user_id = :uid
            AND is_deleted = 0'
    );

    $stmt->execute(['id' => $id, 'uid' => $userId]);

    $row = $stmt->fetch();

    if ($row === false) {
        json_err('Plán nenalezen.', 404);
    }

    return [
        'id'        => (int) $row['id'],
        'name'      => (string) $row['name'],
        'date_from' => (string) $row['date_from'],
        'date_to'   => (string) $row['date_to'],
    ];
}

/**
 * Název nového plánu: z těla requestu (name / new_name), jinak „{zdroj} - kopie“.
 * Příliš dlouhý výchozí název se zkrátí, aby se vešel do VARCHAR(100).
 */
function copy_name(array $body, string $sourceName): string
{
    $raw  = $body['name'] ?? ($body['new_name'] ?? null);
    $name = is_scalar($raw) ? trim((string) $raw) : '';

    if ($name === '') {
        $room = COPY_NAME_MAX - mb_strlen(COPY_NAME_SUFFIX, 'UTF-8');
        $name = mb_substr($sourceName, 0, $room, 'UTF-8') . COPY_NAME_SUFFIX;
    }

    if (mb_strlen($name, 'UTF-8') > COPY_NAME_MAX) {
        json_err('Název může mít nejvýše ' . COPY_NAME_MAX . ' znaků.', 400);
    }

    return $name;
}

/**
 * Ověří rozsah nového plánu (od <= do, max COPY_MAX_DAYS dní).
 */
function validate_copy_range(string $from, string $to): void
{
    if ($from > $to) {
        json_err('Datum od musí být stejné nebo dřívější než datum do.', 400);
    }

    if (days_between($from, $to) + 1 > COPY_MAX_DAYS) {
        json_err('Rozsah plánu může být nejvýše ' . COPY_MAX_DAYS . ' dní.', 400);
    }
}

/**
 * Zvaliduje datum z JSON těla (YYYY-MM-DD, musí existovat).
 */
function validate_copy_date(array $body, string $key, string $label): string
{
    $value = trim((string) ($body[$key] ?? ''));

    if ($value === '') {
        json_err($label . ' je povinné.', 400);
    }

    $date = DateTimeImmutable::createFromFormat('!Y-m-d', $value);

    if ($date === false || $date->format('Y-m-d') !== $value) {
        json_err($label . ' musí být platné datum ve formátu YYYY-MM-DD.', 400);
    }

    return $date->format('Y-m-d');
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
 * Akce z URL (?action=from_date) nebo z JSON těla.
 */
function requested_action(array $body): string
{
    $action = $_GET['action'] ?? ($body['action'] ?? '');

    return is_string($action) ? strtolower(trim($action)) : '';
}

/**
 * Náhodné UUID v4 pro series_id zkopírované řady.
 * Stejná implementace jako uuid_v4() v /api/day_training_series.php – tamní
 * endpoint ale nejde includovat (spouští hned svůj switch).
 */
function uuid_v4(): string
{
    $bytes = random_bytes(16);

    $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40); // verze 4
    $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80); // varianta RFC 4122

    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($bytes), 4));
}

