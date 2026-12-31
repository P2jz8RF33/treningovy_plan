<?php
/**
 * API – dieta (modul jídelníčku, integrace aplikace „Hubnu!“ z _DIETA).
 *
 * Jeden endpoint s ?action=… – přihlášení i CSRF řeší bootstrap.php
 * (uživatel = current_user_id(), tedy users.id tréninkového deníku).
 *
 * GET  ?action=foods                     seznam potravin
 * GET  ?action=activities                seznam pohybových aktivit
 * GET  ?action=stats&interval=&winterval=  denní agregace pro grafy (Přehled, váha)
 * GET  ?action=day&date=RRRR-MM-DD       detail dne (položky + součty)
 * GET  ?action=days&interval=day|week|month   zápisy za posledních 1/7/30 dní
 * GET  ?action=month&month=RRRR-MM       součty po dnech v měsíci
 * GET  ?action=dashboard&month=RRRR-MM   podklad pro dashboard (měsíc + zápisy týdne)
 *
 * POST ?action=food_save | food_delete
 *      ?action=activity_save | activity_delete
 *      ?action=entry_income | entry_expense | entry_weight | entry_delete
 *
 * Příjem je kladné kcal, výdej záporné kcal (stejné pravidlo jako v původní
 * dietní aplikaci) – součty se počítají podle znaménka.
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

$action = (string) ($_GET['action'] ?? '');

$getActions = ['foods', 'activities', 'stats', 'day', 'days', 'month', 'dashboard'];
$postActions = [
    'food_save', 'food_delete', 'activity_save', 'activity_delete',
    'entry_income', 'entry_expense', 'entry_weight', 'entry_delete'
];

if (in_array($action, $postActions, true)) {
    require_method('POST');
    check_csrf();
} elseif (in_array($action, $getActions, true)) {
    require_method('GET');
} else {
    require_method('GET', 'POST');
    json_err('Neznámá akce.', 404);
}

$userId = current_user_id();

// =================================================================
// GET – číselníky a výpisy
// =================================================================

switch ($action) {

    case 'foods':
        json_ok(array_map('diet_food_row', diet_user_rows('diet_foods', $userId)));
        break;

    case 'activities':
        json_ok(array_map('diet_activity_row', diet_user_rows('diet_activities', $userId)));
        break;

    case 'stats':
        json_ok(diet_stats_payload(
            $userId,
            diet_interval($_GET['interval'] ?? 'month'),
            diet_interval($_GET['winterval'] ?? ($_GET['interval'] ?? 'month'))
        ));
        break;

    case 'day':
        json_ok(diet_day_payload($userId, diet_date($_GET['date'] ?? null)));
        break;

    case 'days':
        json_ok(diet_timeline($userId, diet_timeline_interval($_GET['interval'] ?? 'week')));
        break;

    case 'month':
        json_ok(diet_month_payload($userId, diet_month($_GET['month'] ?? null)));
        break;

    case 'dashboard':
        json_ok(diet_dashboard_payload(
            $userId,
            diet_month($_GET['month'] ?? null),
            diet_optional_date($_GET['from'] ?? null, 'Datum od'),
            diet_optional_date($_GET['to'] ?? null, 'Datum do')
        ));
        break;
}

// =================================================================
// POST – zápisy (JSON tělo)
// =================================================================

$body = json_body();

switch ($action) {

    case 'food_save':
        json_ok(diet_food_save($userId, $body));
        break;

    case 'food_delete':
        json_ok(['deleted' => diet_delete_row('diet_foods', $userId, $body)]);
        break;

    case 'activity_save':
        json_ok(diet_activity_save($userId, $body));
        break;

    case 'activity_delete':
        json_ok(['deleted' => diet_delete_row('diet_activities', $userId, $body)]);
        break;

    case 'entry_income':
        json_ok(diet_entry_income($userId, $body));
        break;

    case 'entry_expense':
        json_ok(diet_entry_expense($userId, $body));
        break;

    case 'entry_weight':
        json_ok(diet_entry_weight($userId, $body));
        break;

    case 'entry_delete':
        json_ok(['deleted' => diet_delete_row('diet_entries', $userId, $body)]);
        break;
}

// =================================================================
// Pomocné funkce – čtení z DB
// =================================================================

/**
 * @param array<int, mixed> $params
 * @return array<int, array<string, mixed>>
 */
function diet_fetch_all(string $sql, array $params = []): array
{
    $stmt = db()->prepare($sql);
    $stmt->execute($params);

    return $stmt->fetchAll();
}

/**
 * @param array<int, mixed> $params
 * @return array<string, mixed>|null
 */
function diet_fetch_one(string $sql, array $params = []): ?array
{
    $stmt = db()->prepare($sql);
    $stmt->execute($params);

    $row = $stmt->fetch();

    return $row === false ? null : $row;
}

/**
 * Řádky číselníku přihlášeného uživatele (potraviny / aktivity).
 *
 * @return array<int, array<string, mixed>>
 */
function diet_user_rows(string $table, int $userId): array
{
    $order = $table === 'diet_foods' ? 'ORDER BY fav DESC, name ASC' : 'ORDER BY name ASC';

    return diet_fetch_all('SELECT * FROM ' . $table . ' WHERE user_id = ? ' . $order, [$userId]);
}

/**
 * Řádek číselníku / zápisu přihlášeného uživatele (null = neexistuje / cizí).
 *
 * @return array<string, mixed>|null
 */
function diet_find_own(string $table, int $userId, int $id): ?array
{
    return diet_fetch_one('SELECT * FROM ' . $table . ' WHERE id = ? AND user_id = ?', [$id, $userId]);
}

/**
 * Smaže řádek přihlášeného uživatele (potravina / aktivita / zápis).
 */
function diet_delete_row(string $table, int $userId, array $input): int
{
    $id = diet_int($input['id'] ?? 0, 1, 1000000000);

    if ($id === null) {
        json_err('Chybí nebo je neplatné id.', 400);
    }

    $stmt = db()->prepare('DELETE FROM ' . $table . ' WHERE id = ? AND user_id = ?');
    $stmt->execute([$id, $userId]);

    return $stmt->rowCount();
}

// =================================================================
// Pomocné funkce – potraviny a aktivity
// =================================================================

/** Potravina pro JSON (stejné klíče jako v původní dietní aplikaci). */
function diet_food_row(array $r): array
{
    return [
        'id'      => (int) $r['id'],
        'name'    => (string) $r['name'],
        'kcal'    => (int) $r['kcal'],
        'protein' => (int) $r['protein'],
        'carbs'   => (int) $r['carbs'],
        'sugar'   => (int) $r['sugar'],
        'fat'     => (int) $r['fat'],
        'fatty'   => (int) $r['fatty'],
        'fav'     => ((int) $r['fav']) === 1,
    ];
}

/** Aktivita pro JSON. */
function diet_activity_row(array $r): array
{
    return [
        'id'   => (int) $r['id'],
        'name' => (string) $r['name'],
        'kcal' => (int) $r['kcal'],
    ];
}

/** Nová / upravená potravina (id = 0 / chybí = nová). */
function diet_food_save(int $userId, array $input): array
{
    $id   = diet_int($input['id'] ?? 0, 0, 1000000000) ?? 0;
    $name = diet_str($input['name'] ?? '', 120);

    if ($name === '') {
        json_err('Zadej název potraviny.', 400);
    }

    $kcal = diet_int($input['kcal'] ?? 0, 0, 20000) ?? 0;

    if ($kcal <= 0) {
        json_err('Zadej kcal potraviny.', 400);
    }

    $protein = diet_int($input['protein'] ?? 0, 0, 2000) ?? 0;
    $carbs   = diet_int($input['carbs'] ?? 0, 0, 2000) ?? 0;
    $sugar   = diet_int($input['sugar'] ?? 0, 0, 2000) ?? 0;
    $fat     = diet_int($input['fat'] ?? 0, 0, 2000) ?? 0;
    $fatty   = diet_int($input['fatty'] ?? 0, 0, 2000) ?? 0;
    $fav     = empty($input['fav']) ? 0 : 1;

    if ($id > 0) {
        if (diet_find_own('diet_foods', $userId, $id) === null) {
            json_err('Potravina neexistuje.', 404);
        }

        $stmt = db()->prepare(
            'UPDATE diet_foods
                SET name = ?, kcal = ?, protein = ?, carbs = ?, sugar = ?, fat = ?, fatty = ?,
                    fav = ?, updated_at = NOW()
              WHERE id = ? AND user_id = ?'
        );
        $stmt->execute([$name, $kcal, $protein, $carbs, $sugar, $fat, $fatty, $fav, $id, $userId]);
    } else {
        $stmt = db()->prepare(
            'INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())'
        );
        $stmt->execute([$userId, $name, $kcal, $protein, $carbs, $sugar, $fat, $fatty, $fav]);
        $id = (int) db()->lastInsertId();
    }

    $row = diet_find_own('diet_foods', $userId, $id);

    return diet_food_row($row === null ? [] : $row);
}

/** Nová / upravená pohybová aktivita (kcal za hodinu). */
function diet_activity_save(int $userId, array $input): array
{
    $id   = diet_int($input['id'] ?? 0, 0, 1000000000) ?? 0;
    $name = diet_str($input['name'] ?? '', 120);
    $kcal = diet_int($input['kcal'] ?? 0, 0, 20000) ?? 0;

    if ($name === '') {
        json_err('Zadej název aktivity.', 400);
    }

    if ($kcal <= 0) {
        json_err('Zadej kcal aktivity za hodinu.', 400);
    }

    if ($id > 0) {
        if (diet_find_own('diet_activities', $userId, $id) === null) {
            json_err('Aktivita neexistuje.', 404);
        }

        $stmt = db()->prepare(
            'UPDATE diet_activities SET name = ?, kcal = ?, updated_at = NOW() WHERE id = ? AND user_id = ?'
        );
        $stmt->execute([$name, $kcal, $id, $userId]);
    } else {
        $stmt = db()->prepare(
            'INSERT INTO diet_activities (user_id, name, kcal, created_at, updated_at) VALUES (?, ?, ?, NOW(), NOW())'
        );
        $stmt->execute([$userId, $name, $kcal]);
        $id = (int) db()->lastInsertId();
    }

    $row = diet_find_own('diet_activities', $userId, $id);

    return diet_activity_row($row === null ? [] : $row);
}

// =================================================================
// Pomocné funkce – zápisy příjmu, výdeje a váhy
// =================================================================

/** Zápis příjmu: potravina × počet porcí (jeden řádek na porci). */
function diet_entry_income(int $userId, array $input): array
{
    $foodId    = diet_int($input['food_id'] ?? 0, 1, 1000000000);
    $multi     = diet_int($input['multi'] ?? 1, 1, 50) ?? 1;
    $meal      = diet_meal($input['meal'] ?? 1, false);
    $yesterday = !empty($input['yesterday']);

    $food = $foodId === null ? null : diet_find_own('diet_foods', $userId, $foodId);

    if ($food === null) {
        json_err('Vyber potravinu.', 422);
    }

    $when = date('Y-m-d H:i:s', $yesterday ? strtotime('-1 day') : time());
    $kcal = (int) $food['kcal'];
    $pdo  = db();

    $stmt = $pdo->prepare(
        'INSERT INTO diet_entries (user_id, entry_at, food_id, name, kcal, protein, carbs, sugar, fat, fatty, meal)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );

    $pdo->beginTransaction();

    try {
        for ($i = 0; $i < $multi; $i++) {
            $stmt->execute([
                $userId, $when, $foodId, (string) $food['name'],
                $kcal,
                (int) $food['protein'], (int) $food['carbs'], (int) $food['sugar'],
                (int) $food['fat'], (int) $food['fatty'],
                $meal,
            ]);
        }
        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        error_log('[dieta] entry_income: ' . $e->getMessage());
        json_err('Uložení se nepovedlo.', 500);
    }

    return ['inserted' => $multi, 'kcal' => $kcal * $multi];
}

/** Zápis výdeje: aktivita × hodiny (kcal se uloží záporné). */
function diet_entry_expense(int $userId, array $input): array
{
    $activityId = diet_int($input['activity_id'] ?? 0, 1, 1000000000);
    $hours      = diet_float($input['hours'] ?? 0, 0, 24) ?? 0;
    $meal       = diet_meal($input['meal'] ?? 10, true);
    $yesterday  = !empty($input['yesterday']);

    if ($hours <= 0) {
        json_err('Zadej čas (hodiny).', 422);
    }

    $activity = $activityId === null ? null : diet_find_own('diet_activities', $userId, $activityId);

    if ($activity === null) {
        json_err('Vyber aktivitu.', 422);
    }

    $kcal = (int) round($hours * (int) $activity['kcal']);
    $when = date('Y-m-d H:i:s', $yesterday ? strtotime('-1 day') : time());

    $stmt = db()->prepare(
        'INSERT INTO diet_entries (user_id, entry_at, activity_id, name, kcal, hours, meal)
         VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    $stmt->execute([$userId, $when, $activityId, (string) $activity['name'], -1 * $kcal, $hours, $meal]);

    return ['inserted' => 1, 'kcal' => $kcal];
}

/** Váha: jeden záznam na den, nové vážení přepíše dnešní hodnotu. */
function diet_entry_weight(int $userId, array $input): array
{
    $weight = diet_float($input['weight'] ?? 0, 0, 1000) ?? 0;

    if ($weight < 20 || $weight > 300) {
        json_err('Zadej váhu v rozsahu 20–300 kg.', 422);
    }

    $today = date('Y-m-d');

    $stmt = db()->prepare(
        'INSERT INTO diet_weights (user_id, weighed_on, weight_kg) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE weight_kg = VALUES(weight_kg)'
    );
    $stmt->execute([$userId, $today, $weight]);

    return ['date' => $today, 'weight' => $weight];
}

// =================================================================
// Pomocné funkce – agregace pro grafy a výpisy
// =================================================================

/**
 * Denní součty (příjem, výdej, bilance, makra jen z příjmu) v rozsahu
 * <from, to); null = bez omezení na té straně.
 *
 * @return array<int, array<string, mixed>>
 */
function diet_day_totals(int $userId, ?string $fromDateTime, ?string $toDateTime): array
{
    $sql    = "SELECT DATE(entry_at) AS d,
                      SUM(CASE WHEN kcal > 0 THEN kcal ELSE 0 END) AS income,
                      SUM(CASE WHEN kcal < 0 THEN -kcal ELSE 0 END) AS expense,
                      SUM(CASE WHEN kcal > 0 THEN protein ELSE 0 END) AS protein,
                      SUM(CASE WHEN kcal > 0 THEN carbs ELSE 0 END) AS carbs,
                      SUM(CASE WHEN kcal > 0 THEN sugar ELSE 0 END) AS sugar,
                      SUM(CASE WHEN kcal > 0 THEN fat ELSE 0 END) AS fat,
                      SUM(CASE WHEN kcal > 0 THEN fatty ELSE 0 END) AS fatty
                 FROM diet_entries
                WHERE user_id = ?";
    $params = [$userId];

    if ($fromDateTime !== null) {
        $sql     .= ' AND entry_at >= ?';
        $params[] = $fromDateTime;
    }

    if ($toDateTime !== null) {
        $sql     .= ' AND entry_at < ?';
        $params[] = $toDateTime;
    }

    $sql .= ' GROUP BY DATE(entry_at) ORDER BY d ASC';

    $out = [];

    foreach (diet_fetch_all($sql, $params) as $r) {
        $income  = (int) $r['income'];
        $expense = (int) $r['expense'];
        $date    = (string) $r['d'];

        $out[] = [
            'date'    => $date,
            'ts'      => diet_day_ts($date),
            'income'  => $income,
            'expense' => $expense,
            'balance' => $income - $expense,
            'protein' => (int) $r['protein'],
            'carbs'   => (int) $r['carbs'],
            'sugar'   => (int) $r['sugar'],
            'fat'     => (int) $r['fat'],
            'fatty'   => (int) $r['fatty'],
        ];
    }

    return $out;
}

/** Součet dnešních zápisů (nezávisle na zvoleném intervalu). */
function diet_today_totals(int $userId): array
{
    $row = diet_fetch_one(
        'SELECT SUM(CASE WHEN kcal > 0 THEN kcal ELSE 0 END) AS income,
                SUM(CASE WHEN kcal < 0 THEN -kcal ELSE 0 END) AS expense
           FROM diet_entries
          WHERE user_id = ? AND entry_at >= ? AND entry_at < ?',
        [$userId, date('Y-m-d 00:00:00'), date('Y-m-d 00:00:00', strtotime('+1 day'))]
    );

    $income  = (int) ($row['income'] ?? 0);
    $expense = (int) ($row['expense'] ?? 0);

    return ['income' => $income, 'expense' => $expense, 'balance' => $income - $expense];
}

/** Podklad pro graf Vývoj váhy (jeden záznam na den) + poslední vážení. */
function diet_weight_data(int $userId, ?string $fromDate, ?string $toDate = null): array
{
    $sql    = 'SELECT weighed_on AS d, weight_kg FROM diet_weights WHERE user_id = ?';
    $params = [$userId];

    if ($fromDate !== null) {
        $sql     .= ' AND weighed_on >= ?';
        $params[] = $fromDate;
    }

    if ($toDate !== null) {
        $sql     .= ' AND weighed_on <= ?';
        $params[] = $toDate;
    }

    $sql .= ' ORDER BY weighed_on ASC, id ASC';

    $byDate = [];

    foreach (diet_fetch_all($sql, $params) as $r) {
        $byDate[(string) $r['d']] = (float) $r['weight_kg'];
    }

    $weight = [];

    foreach ($byDate as $date => $kg) {
        $weight[] = ['date' => $date, 'ts' => diet_day_ts($date), 'kg' => $kg];
    }

    $last = diet_fetch_one(
        'SELECT weighed_on AS d, weight_kg FROM diet_weights WHERE user_id = ? ORDER BY weighed_on DESC, id DESC LIMIT 1',
        [$userId]
    );

    return [
        'weight'      => $weight,
        'last_weight' => $last === null ? null : [
            'date' => (string) $last['d'],
            'ts'   => diet_day_ts((string) $last['d']),
            'kg'   => (float) $last['weight_kg'],
        ],
    ];
}

/** Odpověď pro GET ?action=stats (Přehled, poměr, makra, vývoj váhy). */
function diet_stats_payload(int $userId, string $interval, string $winterval): array
{
    $from = diet_interval_start($interval);

    $days = diet_day_totals(
        $userId,
        $from === null ? null : $from . ' 00:00:00',
        date('Y-m-d 00:00:00', strtotime('+1 day'))
    );

    $sumIncome  = 0;
    $sumExpense = 0;

    foreach ($days as $d) {
        $sumIncome  += $d['income'];
        $sumExpense += $d['expense'];
    }

    $wFrom   = diet_interval_start($winterval);
    $weights = diet_weight_data($userId, $wFrom);

    return [
        'interval'    => $interval,
        'from'        => $from,
        'days'        => $days,
        'winterval'   => $winterval,
        'weight'      => $weights['weight'],
        'ratio'       => ['income' => $sumIncome, 'expense' => $sumExpense],
        'summary'     => [
            'income'  => $sumIncome,
            'expense' => $sumExpense,
            'balance' => $sumIncome - $sumExpense,
        ],
        'today'       => diet_today_totals($userId),
        'last_weight' => $weights['last_weight'],
        'targets'     => ['daily' => DIET_DAILY_TARGET, 'weight' => DIET_WEIGHT_TARGET],
        'units'       => 'kcal',
    ];
}

/** Odpověď pro GET ?action=day (položky dne + součty + podklad pro koláč). */
function diet_day_payload(int $userId, string $date): array
{
    $rows = diet_fetch_all(
        'SELECT id, DATE_FORMAT(entry_at, "%H:%i") AS cas, name, kcal, meal
           FROM diet_entries
          WHERE user_id = ? AND entry_at >= ? AND entry_at < ?
          ORDER BY entry_at ASC, id ASC',
        [$userId, $date . ' 00:00:00', date('Y-m-d 00:00:00', strtotime($date . ' +1 day'))]
    );

    $items   = [];
    $pie     = [];
    $income  = 0;
    $expense = 0;

    foreach ($rows as $r) {
        $kcal = (int) $r['kcal'];

        // příjem = kladné kcal, výdej = záporné kcal (stejné pravidlo jako ve stats)
        if ($kcal > 0) {
            $income += $kcal;
        } elseif ($kcal < 0) {
            $expense += -$kcal;
        }

        $items[] = [
            'id'     => (int) $r['id'],
            'time'   => (string) $r['cas'],
            'name'   => (string) $r['name'],
            'kcal'   => $kcal,
            'income' => $kcal >= 0,
            'meal'   => (int) $r['meal'],
        ];

        $name = (string) $r['name'];

        if (!isset($pie[$name])) {
            $pie[$name] = ['name' => $name, 'kcal' => 0];
        }

        $pie[$name]['kcal'] += abs($kcal);
    }

    return [
        'date'    => $date,
        'items'   => $items,
        'pie'     => array_values($pie),
        'income'  => $income,
        'expense' => $expense,
        'balance' => $income - $expense,
    ];
}

/** Zápisy za posledních 1 / 7 / 30 dní (dnešek je vždy vpravo). */
function diet_timeline(int $userId, string $interval): array
{
    $today = new DateTimeImmutable('today');
    $count = ['day' => 1, 'week' => 7, 'month' => 30][$interval];

    $days = [];

    for ($i = $count - 1; $i >= 0; $i--) {
        $days[] = $today->modify('-' . $i . ' days')->format('Y-m-d');
    }

    $rows = diet_fetch_all(
        'SELECT id, DATE(entry_at) AS d, DATE_FORMAT(entry_at, "%H:%i") AS cas, name, kcal, meal
           FROM diet_entries
          WHERE user_id = ? AND entry_at >= ? AND entry_at < ?
          ORDER BY entry_at ASC, id ASC
          LIMIT 5000',
        [
            $userId,
            $days[0] . ' 00:00:00',
            $today->modify('+1 day')->format('Y-m-d') . ' 00:00:00',
        ]
    );

    return [
        'interval' => $interval,
        'days'     => $days,
        'items'    => array_map(static function (array $r): array {
            $kcal = (int) $r['kcal'];

            return [
                'id'     => (int) $r['id'],
                'date'   => (string) $r['d'],
                'time'   => (string) $r['cas'],
                'name'   => (string) $r['name'],
                'kcal'   => $kcal,
                'income' => $kcal >= 0,
                'meal'   => (int) $r['meal'],
            ];
        }, $rows),
    ];
}

/**
 * Součty po dnech v měsíci (RRRR-MM) – jen income/expense/balance.
 *
 * @return array<int, array{date: string, income: int, expense: int, balance: int}>
 */
function diet_month_days(int $userId, string $month): array
{
    $from = new DateTimeImmutable($month . '-01');

    $totals = diet_day_totals(
        $userId,
        $from->format('Y-m-d') . ' 00:00:00',
        $from->modify('first day of next month')->format('Y-m-d') . ' 00:00:00'
    );

    return array_map(static fn (array $d): array => [
        'date'    => $d['date'],
        'income'  => $d['income'],
        'expense' => $d['expense'],
        'balance' => $d['balance'],
    ], $totals);
}

/** Souhrn měsíce: měsíc, dny se součty a celkový součet. */
function diet_month_payload(int $userId, string $month): array
{
    $days    = diet_month_days($userId, $month);
    $income  = 0;
    $expense = 0;

    foreach ($days as $d) {
        $income  += $d['income'];
        $expense += $d['expense'];
    }

    return [
        'month'   => $month,
        'days'    => $days,
        'summary' => [
            'income'  => $income,
            'expense' => $expense,
            'balance' => $income - $expense,
        ],
    ];
}

/**
 * Statistiky za vlastní rozsah dat (od–do, včetně) – pro čtyři grafy v dietní
 * sekci dashboardu, kde je rozsah daný aktuálním tréninkovým plánem.
 */
function diet_range_stats(int $userId, string $fromDate, string $toDate): array
{
    $days = diet_day_totals(
        $userId,
        $fromDate . ' 00:00:00',
        date('Y-m-d 00:00:00', strtotime($toDate . ' +1 day'))
    );

    $sumIncome  = 0;
    $sumExpense = 0;

    foreach ($days as $d) {
        $sumIncome  += $d['income'];
        $sumExpense += $d['expense'];
    }

    $weights = diet_weight_data($userId, $fromDate, $toDate);

    return [
        'from'    => $fromDate,
        'to'      => $toDate,
        'days'    => $days,
        'weight'  => $weights['weight'],
        'ratio'   => ['income' => $sumIncome, 'expense' => $sumExpense],
        'summary' => [
            'income'  => $sumIncome,
            'expense' => $sumExpense,
            'balance' => $sumIncome - $sumExpense,
        ],
        'targets' => ['daily' => DIET_DAILY_TARGET, 'weight' => DIET_WEIGHT_TARGET],
    ];
}

/**
 * Podklad pro dashboard: součty po dnech zobrazeného měsíce (mřížka
 * kalendáře – „kcal příjem/výdej (rozdíl)“ v buňce dne) a statistiky za
 * rozsah aktuálního plánu (čtyři grafy v dietní sekci úplně dole).
 * Rozsah from/to je nepovinný – bez něj jsou statistiky null.
 */
function diet_dashboard_payload(int $userId, string $month, ?string $fromDate = null, ?string $toDate = null): array
{
    $payload = diet_month_payload($userId, $month);

    if (($fromDate === null) !== ($toDate === null)) {
        json_err('Zadej oba parametry from i to (RRRR-MM-DD).', 400);
    }

    if ($fromDate !== null && $toDate !== null && $fromDate > $toDate) {
        json_err('Datum od musí být menší nebo rovno datu do.', 400);
    }

    $payload['range'] = $fromDate === null ? null : ['from' => $fromDate, 'to' => $toDate];
    $payload['stats'] = $fromDate === null ? null : diet_range_stats($userId, $fromDate, $toDate);

    return $payload;
}

// =================================================================
// Validace vstupů
// =================================================================

/** Celé číslo z JSONu v rozsahu <min, max>; neplatné = null. */
function diet_int($value, int $min, int $max): ?int
{
    if ($value === null || $value === '' || is_bool($value) || !is_scalar($value)) {
        return null;
    }

    $raw = str_replace(',', '.', trim((string) $value));

    if (!is_numeric($raw)) {
        return null;
    }

    $n = (int) round((float) $raw);

    return ($n < $min || $n > $max) ? null : $n;
}

/** Desetinné číslo z JSONu v rozsahu <min, max>; neplatné = null. */
function diet_float($value, float $min, float $max): ?float
{
    if ($value === null || $value === '' || is_bool($value) || !is_scalar($value)) {
        return null;
    }

    $raw = str_replace(',', '.', trim((string) $value));

    if (!is_numeric($raw)) {
        return null;
    }

    $n = (float) $raw;

    return ($n < $min || $n > $max) ? null : $n;
}

/** Textové pole (trim, sjednocené mezery, oříznutí na max znaků). */
function diet_str($value, int $max): string
{
    $s = trim((string) ($value ?? ''));
    $s = preg_replace('/\s+/u', ' ', $s) ?? '';

    return mb_substr($s, 0, $max, 'UTF-8');
}

/** Datum RRRR-MM-DD (prázdné = dnes); neplatné = 400. */
function diet_date($value): string
{
    $raw = is_scalar($value) ? trim((string) $value) : '';

    if ($raw === '') {
        return date('Y-m-d');
    }

    if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $raw, $m) !== 1
        || !checkdate((int) $m[2], (int) $m[3], (int) $m[1])) {
        json_err('Datum musí být platné datum ve formátu RRRR-MM-DD.', 400);
    }

    return $raw;
}

/** Nepovinné datum RRRR-MM-DD (prázdné = null); neplatné = 400. */
function diet_optional_date($value, string $label): ?string
{
    if ($value === null || $value === '') {
        return null;
    }

    $raw = is_scalar($value) ? trim((string) $value) : '';

    if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $raw, $m) !== 1
        || !checkdate((int) $m[2], (int) $m[3], (int) $m[1])) {
        json_err($label . ' musí být platné datum ve formátu RRRR-MM-DD.', 400);
    }

    return $raw;
}

/** Měsíc RRRR-MM; neplatný = 400. */
function diet_month($value): string
{
    $raw = is_scalar($value) ? trim((string) $value) : '';

    if (preg_match('/^(\d{4})-(\d{2})$/', $raw, $m) !== 1
        || (int) $m[2] < 1 || (int) $m[2] > 12
        || (int) $m[1] < 1900 || (int) $m[1] > 2999) {
        json_err('Neplatný měsíc (očekává se RRRR-MM).', 400);
    }

    return $raw;
}

/** Interval Přehledu (týden / měsíc / rok / celkově), neznámý = měsíc. */
function diet_interval($value): string
{
    $v = is_scalar($value) ? (string) $value : '';

    return in_array($v, ['week', 'month', 'year', 'all'], true) ? $v : 'month';
}

/** Interval Zápisů (den / týden / měsíc), neznámý = týden. */
function diet_timeline_interval($value): string
{
    $v = is_scalar($value) ? (string) $value : '';

    return in_array($v, ['day', 'week', 'month'], true) ? $v : 'week';
}

/** Začátek intervalu (Y-m-d) pro week/month/year; 'all' = null (bez omezení). */
function diet_interval_start(string $interval): ?string
{
    switch ($interval) {
        case 'week':
            return date('Y-m-d', strtotime('-7 days'));
        case 'month':
            return date('Y-m-d', strtotime('-1 month'));
        case 'year':
            return date('Y-m-d', strtotime('-1 year'));
        default:
            return null;
    }
}

/** Zařazení zápisu: jídlo 0–5 (výchozí 1), pohyb 10–11 (výchozí 10). */
function diet_meal($value, bool $activity): int
{
    $n       = diet_int($value, -1000, 1000);
    $allowed = $activity ? [10, 11] : [0, 1, 2, 3, 4, 5];
    $default = $activity ? 10 : 1;

    return ($n !== null && in_array($n, $allowed, true)) ? $n : $default;
}

/** Datum (Y-m-d) -> unix timestamp v ms (poledne, ať nezlobí přechod času). */
function diet_day_ts(string $date): int
{
    return ((int) strtotime($date . ' 12:00:00')) * 1000;
}
