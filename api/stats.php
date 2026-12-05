<?php
/**
 * API – statistiky tréninků (fáze 22).
 *
 * GET ?plan_id=N&sport_id=N&group_by=plan|sport|day
 *   ... agregace naplánovaného a odtrénovaného objemu z denních tréninků
 *       (day_trainings + snapshot day_training_items). Odpověď:
 *         filters   – použité filtry, dnešní datum, rozsah, bucket časové osy,
 *                     plány a sporty pro dropdowny
 *         kpi       – planned / completed / remaining / missed + success_rate
 *         timeline  – hodnoty po dnech (u dlouhých rozsahů po týdnech/měsících)
 *                     včetně průběžného součtu (`cumulative`) – ten počítá
 *                     server, klient ho jen vykreslí
 *         breakdown – rozpad podle plánu / sportu / dne + total (patička)
 *
 * `group_by` je nepovinný: když chybí (nebo je nesmyslný), odvodí se z filtrů:
 *   bez filtrů          -> 'plan'  (všechny plány, rozpad podle plánu)
 *   jen plan_id         -> 'sport'
 *   jen sport_id        -> 'plan'
 *   plan_id + sport_id  -> 'day'   (poslední úroveň drilldownu)
 * Explicitní hodnota z URL má přednost – hodí se pro API i pro testy.
 *
 * Pravidla výpočtu:
 *  - úspěšnost = odtrénované / naplánované tréninky, ale jen tréninky
 *    s datem <= CURDATE() (budoucí tréninky ještě nejsou „mine“),
 *  - vzdálenost a čas sčítají jen položky s vyplněnou hodnotou, položky bez
 *    distance_m/time_s (např. posilování) vstupují jen do počtů,
 *  - „odtrénováno“ se počítá k datu v plánu (ne k completed_at), aby se
 *    objem nerozsypal podle dne, kdy uživatel odklikl „hotovo“,
 *  - soft smazané plány i tréninky se ignorují, vše je vázané na uživatele.
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

require_method('GET');

$userId = current_user_id();

$planId  = optional_id_param('plan_id');
$sportId = optional_id_param('sport_id');

// Nepovinné vynucení úrovně rozpadu; prázdné / neplatné = odvodit z filtrů.
$groupByParam = optional_group_by_param();

// Dnešní datum počítá server (stejně jako agenda) – prohlížeč a DB se tak
// nerozejdou v časovém pásmu.
$today = (string) db()->query('SELECT CURDATE()')->fetchColumn();

$plans = list_user_plans($userId);

// Cizí / neexistující plán = 404 (stejně jako require_owned_plan jinde).
if ($planId !== null && !in_array($planId, array_column($plans, 'id'), true)) {
    json_err('Plán nenalezen.', 404);
}

$sports = list_scope_sports($userId, $planId);

if ($sportId !== null) {
    $extra = fetch_sport_type($sportId);

    // Sport mimo číselník = 404 (stejná logika jako u plánu).
    if ($extra === null) {
        json_err('Sport nenalezen.', 404);
    }

    // Vybraný sport musí zůstat v dropdownu, i když v datech není (např. po
    // smazání tréninků) – jinak by UI ztratilo aktivní filtr.
    if (!in_array($sportId, array_column($sports, 'id'), true)) {
        $sports[] = $extra;
    }
}

[$trainings, $items] = load_scope($userId, $planId, $sportId);

// Grafy fáze W kreslí rozpad podle sportu i podle plánu najednou, takže
// potřebují i data „o úroveň výš“: sport bez filtru sportu a plán bez filtru
// plánu. Dotazy se kešují (load_scope), takže se stejná data nenačítají dvakrát.
$facets = ['sport' => null, 'plan' => null];

[$sportTrainings, $sportItems] = load_scope($userId, $planId, null);
$facets['sport'] = facet_breakdown('sport', $plans, $sportTrainings, $sportItems, $today);

// Graf podle plánu se zobrazuje jen při „všechny plány“, jinde by neměl co
// kreslit – data (a dotazy) si tím pádem ušetříme.
if ($planId === null) {
    [$planTrainings, $planItems] = load_scope($userId, null, $sportId);
    $facets['plan'] = facet_breakdown('plan', $plans, $planTrainings, $planItems, $today);
}

json_ok(aggregate_stats(
    $plans,
    $sports,
    $trainings,
    $items,
    $planId,
    $sportId,
    $groupByParam,
    $today,
    $facets
));

// =================================================================
// Agregace
// =================================================================

/**
 * Poskládá celou odpověď z tréninků (počty, úspěšnost) a položek (objem).
 *
 * @param array<int, array<string, mixed>> $plans
 * @param array<int, array<string, mixed>> $sports sporty v rozsahu (do dropdownu)
 * @param array<int, array<string, mixed>> $trainings
 * @param array<int, array<string, mixed>> $items
 * @param string|null $groupBy vynucená úroveň rozpadu (null = odvodit z filtrů)
 * @param array<string, array<string, mixed>|null> $facets rozpady pro grafy (plan / sport)
 * @return array<string, mixed>
 */
function aggregate_stats(
    array $plans,
    array $sports,
    array $trainings,
    array $items,
    ?int $planId,
    ?int $sportId,
    ?string $groupBy,
    string $today,
    array $facets = []
): array {
    $groupBy = resolve_group_by($planId, $sportId, $groupBy);

    $state     = collect_rows($plans, $trainings, $items, $today);
    $kpi       = $state['kpi'];
    $remaining = diff_metrics($kpi['planned'], $kpi['completed']);
    $success   = success_rate($state['upTo'], $state['upToDone']);

    // --- časová osa (bucket podle délky rozsahu) ------------------------
    $range  = resolve_range($plans, $planId, $state['dayRows'], $today);
    $bucket = resolve_bucket($range['from'], $range['to']);

    $timeline = build_timeline($state['dayRows'], $bucket);

    // --- rozpad pro tabulku (aktuální úroveň drilldownu) ---------------
    $rows = build_breakdown_rows($groupBy, $state['planRows'], $state['sportRows'], $state['dayRows']);

    return [
        'filters' => [
            'plan_id'  => $planId,
            'sport_id' => $sportId,
            'group_by' => $groupBy,
            'today'    => $today,
            'range'    => $range,
            'bucket'   => $bucket,
            'plans'    => $plans,
            'sports'   => $sports,
        ],
        'kpi' => [
            'planned'       => $kpi['planned'],
            'completed'     => $kpi['completed'],
            'remaining'     => $remaining,
            'missed'        => $state['missed'],
            'success_rate'  => $success,
            'success_scope' => [
                'up_to'           => $today,
                'trainings_count' => $state['upTo'],
                'completed_count' => $state['upToDone'],
            ],
        ],
        'timeline'  => $timeline,
        'breakdown' => [
            'group_by' => $groupBy,
            'rows'     => $rows,
            'total'    => [
                'planned'      => $kpi['planned'],
                'completed'    => $kpi['completed'],
                'remaining'    => $remaining,
                'success_rate' => $success,
            ],
        ],
        // Fáze W: samostatné grafy rozpadu (sport + plán). Stejná data na jiné
        // úrovni, aby šly kreslit oba grafy naráz; null = graf se nekreslí.
        'breakdowns' => [
            'plan'  => $facets['plan'] ?? null,
            'sport' => $facets['sport'] ?? null,
        ],
        'empty' => $kpi['planned']['trainings_count'] === 0,
    ];
}

/**
 * Jeden průchod daty: KPI, řádky rozpadu (plán / sport / den), „po termínu“
 * a počítadla úspěšnosti. Používá ho hlavní odpověď i rozpady pro grafy,
 * aby se čísla počítala na jednom místě.
 *
 * @param array<int, array<string, mixed>> $plans
 * @param array<int, array<string, mixed>> $trainings
 * @param array<int, array<string, mixed>> $items
 * @return array<string, mixed>
 */
function collect_rows(array $plans, array $trainings, array $items, string $today): array
{
    $planNames = [];

    foreach ($plans as $plan) {
        $planNames[(int) $plan['id']] = (string) $plan['name'];
    }

    $kpi = ['planned' => zero_metrics(), 'completed' => zero_metrics()];

    /** @var array<int, array<string, mixed>> $planRows */
    $planRows = [];
    /** @var array<string, array<string, mixed>> $sportRows klíč = sport_type_id nebo "none" */
    $sportRows = [];
    /** @var array<string, array<string, mixed>> $dayRows */
    $dayRows = [];

    $upTo     = 0;
    $upToDone = 0;

    // --- 1) tréninky: počty a úspěšnost (i tréninky bez položek) ---------
    foreach ($trainings as $training) {
        $rowPlanId = (int) $training['plan_id'];
        $date      = (string) $training['date'];
        $done      = ((int) $training['is_completed']) === 1;

        if (!isset($planRows[$rowPlanId])) {
            $planRows[$rowPlanId] = base_row(
                $rowPlanId,
                $planNames[$rowPlanId] ?? ('Plán #' . $rowPlanId),
                null,
                0
            );
        }

        if (!isset($dayRows[$date])) {
            $dayRows[$date] = base_row(null, $date, null, 0);
        }

        $planRows[$rowPlanId]['planned']['trainings_count']++;
        $dayRows[$date]['planned']['trainings_count']++;
        $kpi['planned']['trainings_count']++;

        if ($done) {
            $planRows[$rowPlanId]['completed']['trainings_count']++;
            $dayRows[$date]['completed']['trainings_count']++;
            $kpi['completed']['trainings_count']++;
        }

        if ($date <= $today) {
            $upTo++;
            $planRows[$rowPlanId]['up_to']++;

            if ($done) {
                $upToDone++;
                $planRows[$rowPlanId]['up_to_done']++;
            }
        }
    }

    // --- 2) položky: objem + rozpad podle sportu ------------------------
    foreach ($items as $item) {
        $rowPlanId  = (int) $item['plan_id'];
        $date       = (string) $item['date'];
        $done       = ((int) $item['is_completed']) === 1;
        $trainingId = (int) $item['day_training_id'];
        $distance   = $item['distance_m'] === null ? null : (int) $item['distance_m'];
        $time       = $item['time_s'] === null ? null : (int) $item['time_s'];

        $sportKey = $item['sport_type_id'] === null ? 'none' : (string) (int) $item['sport_type_id'];

        if (!isset($sportRows[$sportKey])) {
            $sportRows[$sportKey] = sport_row($item);
        }

        if (!isset($planRows[$rowPlanId])) {
            $planRows[$rowPlanId] = base_row(
                $rowPlanId,
                $planNames[$rowPlanId] ?? ('Plán #' . $rowPlanId),
                null,
                0
            );
        }

        if (!isset($dayRows[$date])) {
            $dayRows[$date] = base_row(null, $date, null, 0);
        }

        add_item_values($sportRows[$sportKey]['planned'], $distance, $time);
        add_item_values($planRows[$rowPlanId]['planned'], $distance, $time);
        add_item_values($dayRows[$date]['planned'], $distance, $time);
        add_item_values($kpi['planned'], $distance, $time);

        if ($done) {
            add_item_values($sportRows[$sportKey]['completed'], $distance, $time);
            add_item_values($planRows[$rowPlanId]['completed'], $distance, $time);
            add_item_values($dayRows[$date]['completed'], $distance, $time);
            add_item_values($kpi['completed'], $distance, $time);
        }

        // Trénink se do počtů sportu počítá jen jednou, i když má víc položek
        // stejného sportu (např. dva během v jednom tréninku).
        if (!isset($sportRows[$sportKey]['seen'][$trainingId])) {
            $sportRows[$sportKey]['seen'][$trainingId] = true;
            $sportRows[$sportKey]['planned']['trainings_count']++;

            if ($done) {
                $sportRows[$sportKey]['completed']['trainings_count']++;
            }

            if ($date <= $today) {
                $sportRows[$sportKey]['up_to']++;

                if ($done) {
                    $sportRows[$sportKey]['up_to_done']++;
                }
            }
        }
    }

    // --- 3) „po termínu“ = co mělo být hotové do dneška a není ----------
    $missed = zero_metrics();

    foreach ($dayRows as $date => $row) {
        if ((string) $date >= $today) {
            continue;
        }

        sum_metrics($missed, diff_metrics($row['planned'], $row['completed']));
    }

    return [
        'kpi'       => $kpi,
        'planRows'  => $planRows,
        'sportRows' => $sportRows,
        'dayRows'   => $dayRows,
        'missed'    => $missed,
        'upTo'      => $upTo,
        'upToDone'  => $upToDone,
    ];
}

/**
 * Rozpad pro samostatný graf (fáze W) – stejná data jako tabulka, jen jiná
 * úroveň. `total` slouží jako součet pro osu Y a pro popisek grafu.
 *
 * @param array<int, array<string, mixed>> $plans
 * @param array<int, array<string, mixed>> $trainings
 * @param array<int, array<string, mixed>> $items
 * @return array<string, mixed>
 */
function facet_breakdown(string $groupBy, array $plans, array $trainings, array $items, string $today): array
{
    $state     = collect_rows($plans, $trainings, $items, $today);
    $planned   = $state['kpi']['planned'];
    $completed = $state['kpi']['completed'];

    return [
        'group_by' => $groupBy,
        'rows'     => build_breakdown_rows($groupBy, $state['planRows'], $state['sportRows'], $state['dayRows']),
        'total'    => [
            'planned'      => $planned,
            'completed'    => $completed,
            'remaining'    => diff_metrics($planned, $completed),
            'success_rate' => success_rate($state['upTo'], $state['upToDone']),
        ],
    ];
}

/**
 * Úspěšnost jako podíl 0–1 (null = není z čeho počítat).
 */
function success_rate(int $upTo, int $upToDone): ?float
{
    return $upTo > 0 ? round($upToDone / $upTo, 4) : null;
}

/**
 * Prázdná sada metrik (vzdálenost v metrech, čas v sekundách).
 *
 * @return array<string, int>
 */
function zero_metrics(): array
{
    return ['distance_m' => 0, 'time_s' => 0, 'trainings_count' => 0, 'units_count' => 0];
}

/**
 * Základ jednoho řádku rozpadu (plán / sport / den).
 *
 * `up_to` a `up_to_done` jsou jen pomocná počítadla pro úspěšnost na řádku,
 * `seen` slouží k deduplikaci tréninků u sportu – do výstupu nejdou.
 *
 * @return array<string, mixed>
 */
function base_row(?int $id, string $label, ?string $icon, int $sort): array
{
    return [
        'id'         => $id,
        'label'      => $label,
        'icon'       => $icon,
        'sort'       => $sort,
        'planned'    => zero_metrics(),
        'completed'  => zero_metrics(),
        'up_to'      => 0,
        'up_to_done' => 0,
        'seen'       => [],
    ];
}

/**
 * Řádek rozpadu podle sportu z první položky daného sportu.
 *
 * Sport může být z číselníku smazaný (snapshot položky na něj dál ukazuje),
 * proto se počítá s „Neznámý sport“; položky bez sportu mají vlastní skupinu
 * „Bez sportu“ a nedá se na ně drilldownem filtrovat.
 *
 * @param array<string, mixed> $item
 * @return array<string, mixed>
 */
function sport_row(array $item): array
{
    if ($item['sport_type_id'] === null) {
        return base_row(null, 'Bez sportu', null, 9998);
    }

    if ($item['sport_name'] === null) {
        return base_row((int) $item['sport_type_id'], 'Neznámý sport', null, 9999);
    }

    return base_row(
        (int) $item['sport_type_id'],
        (string) $item['sport_name'],
        $item['sport_icon'] === null ? null : (string) $item['sport_icon'],
        (int) $item['sport_sort']
    );
}

/**
 * Přičte hodnoty jedné položky do metrik (NULL = položka bez hodnoty).
 *
 * @param array<string, int> $metrics
 */
function add_item_values(array &$metrics, ?int $distance, ?int $time): void
{
    $metrics['distance_m'] += (int) $distance;
    $metrics['time_s']     += (int) $time;
    $metrics['units_count']++;
}

/**
 * Součet dvou sad metrik.
 *
 * @param array<string, int> $target
 * @param array<string, int> $source
 */
function sum_metrics(array &$target, array $source): void
{
    foreach (['distance_m', 'time_s', 'trainings_count', 'units_count'] as $key) {
        $target[$key] += (int) $source[$key];
    }
}

/**
 * Rozdíl metrik (planned - completed), nikdy záporný.
 *
 * @param array<string, int> $planned
 * @param array<string, int> $completed
 * @return array<string, int>
 */
function diff_metrics(array $planned, array $completed): array
{
    $out = zero_metrics();

    foreach (['distance_m', 'time_s', 'trainings_count', 'units_count'] as $key) {
        $out[$key] = max(0, (int) $planned[$key] - (int) $completed[$key]);
    }

    return $out;
}

// =================================================================
// Rozpad a časová osa
// =================================================================

/**
 * Úroveň rozpadu: explicitní `group_by` z URL, jinak podle filtrů
 * (viz dokumentace nahoře).
 */
function resolve_group_by(?int $planId, ?int $sportId, ?string $requested = null): string
{
    $allowed = ['plan', 'sport', 'day'];

    if ($requested !== null && in_array($requested, $allowed, true)) {
        return $requested;
    }

    if ($planId !== null && $sportId !== null) {
        return 'day';
    }

    return $planId === null ? 'plan' : 'sport';
}

/**
 * Připraví řádky tabulky pro zvolenou úroveň.
 *
 * Každý řádek nese i `drilldown` = filtr, který má klik na řádek nastavit;
 * díky tomu klient nezná pravidla drilldownu a jen aplikuje, co dostal.
 *
 * @param array<int, array<string, mixed>> $planRows
 * @param array<string, array<string, mixed>> $sportRows
 * @param array<string, array<string, mixed>> $dayRows
 * @return array<int, array<string, mixed>>
 */
function build_breakdown_rows(string $groupBy, array $planRows, array $sportRows, array $dayRows): array
{
    $rows = [];

    if ($groupBy === 'plan') {
        $list = array_values($planRows);

        usort($list, static fn (array $a, array $b): int => strcasecmp((string) $a['label'], (string) $b['label']));

        foreach ($list as $row) {
            $rows[] = map_breakdown_row($row, ['plan_id' => (int) $row['id']]);
        }

        return $rows;
    }

    if ($groupBy === 'sport') {
        uasort($sportRows, static function (array $a, array $b): int {
            return [$a['sort'], (string) $a['label']] <=> [$b['sort'], (string) $b['label']];
        });

        foreach ($sportRows as $row) {
            $rows[] = map_breakdown_row(
                $row,
                $row['id'] === null ? null : ['sport_id' => (int) $row['id']]
            );
        }

        return $rows;
    }

    ksort($dayRows);

    foreach ($dayRows as $row) {
        $rows[] = map_breakdown_row($row, null); // den = poslední úroveň drilldownu
    }

    return $rows;
}

/**
 * Převede interní řádek na výstup pro klienta.
 *
 * @param array<string, mixed> $row
 * @param array<string, int>|null $drilldown
 * @return array<string, mixed>
 */
function map_breakdown_row(array $row, ?array $drilldown): array
{
    return [
        'id'           => $row['id'],
        'label'        => (string) $row['label'],
        'icon'         => $row['icon'],
        'planned'      => $row['planned'],
        'completed'    => $row['completed'],
        'remaining'    => diff_metrics($row['planned'], $row['completed']),
        'success_rate' => $row['up_to'] > 0 ? round($row['up_to_done'] / $row['up_to'], 4) : null,
        'drilldown'    => $drilldown,
    ];
}

/**
 * Rozsah dat pro časovou osu: bere se z dat, u prázdného filtru z plánu.
 *
 * @param array<int, array<string, mixed>> $plans
 * @param array<string, array<string, mixed>> $dayRows
 * @return array{from:string,to:string}
 */
function resolve_range(array $plans, ?int $planId, array $dayRows, string $today): array
{
    if ($dayRows !== []) {
        $dates = array_keys($dayRows);
        sort($dates);

        return ['from' => (string) $dates[0], 'to' => (string) $dates[count($dates) - 1]];
    }

    if ($planId !== null) {
        foreach ($plans as $plan) {
            if ((int) $plan['id'] === $planId) {
                return ['from' => (string) $plan['date_from'], 'to' => (string) $plan['date_to']];
            }
        }
    }

    if ($plans !== []) {
        $froms = array_map(static fn (array $p): string => (string) $p['date_from'], $plans);
        $tos   = array_map(static fn (array $p): string => (string) $p['date_to'], $plans);

        sort($froms);
        sort($tos);

        return ['from' => $froms[0], 'to' => $tos[count($tos) - 1]];
    }

    return ['from' => $today, 'to' => $today];
}

/**
 * Hrubost časové osy: den (do 120 dní), týden (do 2 let), jinak měsíc.
 */
function resolve_bucket(string $from, string $to): string
{
    $days = (int) (new DateTimeImmutable($from))->diff(new DateTimeImmutable($to))->days + 1;

    if ($days <= 120) {
        return 'day';
    }

    return $days <= 730 ? 'week' : 'month';
}

/**
 * Posčítá dny do bucketů (den / týden od pondělí / měsíc od prvního dne)
 * a doplní průběžný součet (`cumulative`) – kumulativ se počítá tady, aby si
 * ho klient (graf) nemusel skládat sám a nikdy se nerozešel s tabulkou.
 *
 * @param array<string, array<string, mixed>> $dayRows
 * @return array<int, array<string, mixed>>
 */
function build_timeline(array $dayRows, string $bucket): array
{
    if ($dayRows === []) {
        return [];
    }

    ksort($dayRows);

    $buckets = [];

    foreach ($dayRows as $date => $row) {
        $key = $bucket === 'day' ? (string) $date : bucket_start((string) $date, $bucket);

        if (!isset($buckets[$key])) {
            $buckets[$key] = ['date' => $key, 'planned' => zero_metrics(), 'completed' => zero_metrics()];
        }

        sum_metrics($buckets[$key]['planned'], $row['planned']);
        sum_metrics($buckets[$key]['completed'], $row['completed']);
    }

    ksort($buckets);

    $timeline  = [];
    $cumulated = ['planned' => zero_metrics(), 'completed' => zero_metrics()];

    foreach ($buckets as $bucketRow) {
        sum_metrics($cumulated['planned'], $bucketRow['planned']);
        sum_metrics($cumulated['completed'], $bucketRow['completed']);

        $bucketRow['cumulative'] = [
            'planned'   => $cumulated['planned'],
            'completed' => $cumulated['completed'],
        ];

        $timeline[] = $bucketRow;
    }

    return $timeline;
}

/**
 * První den bucketu (pondělí týdne / první den měsíce) jako YYYY-MM-DD.
 */
function bucket_start(string $date, string $bucket): string
{
    $day = new DateTimeImmutable($date);

    return $bucket === 'week'
        ? $day->modify('monday this week')->format('Y-m-d')
        : $day->format('Y-m-01');
}

// =================================================================
// Dotazy
// =================================================================

/**
 * Plány uživatele (pro validaci filtru a dropdown).
 *
 * @return array<int, array<string, mixed>>
 */
function list_user_plans(int $userId): array
{
    $stmt = db()->prepare(
        'SELECT p.id, p.name, p.date_from, p.date_to, p.is_default
           FROM plans p
          WHERE p.user_id = :uid
            AND p.is_deleted = 0
          ORDER BY p.created_at DESC, p.id DESC'
    );

    $stmt->execute(['uid' => $userId]);

    return array_map(static fn (array $row): array => [
        'id'         => (int) $row['id'],
        'name'       => (string) $row['name'],
        'date_from'  => (string) $row['date_from'],
        'date_to'    => (string) $row['date_to'],
        'is_default' => ((int) $row['is_default']) === 1,
    ], $stmt->fetchAll());
}

/**
 * Sporty, které se v rozsahu (plán / všechny plány) opravdu vyskytují.
 * Díky tomu nejde v UI vybrat sport, který v datech není.
 *
 * @return array<int, array<string, mixed>>
 */
function list_scope_sports(int $userId, ?int $planId): array
{
    $planSql = $planId === null ? '' : ' AND pd.plan_id = :pid';

    // st.sort musí být v SELECTu, jinak MariaDB DISTINCT + ORDER BY odmítne.
    $stmt = db()->prepare(
        'SELECT DISTINCT st.id, st.name, st.icon, st.sort
           FROM day_training_items dti
           JOIN day_trainings dt ON dt.id = dti.day_training_id
           JOIN plan_days pd ON pd.id = dt.plan_day_id
           JOIN plans p ON p.id = pd.plan_id
           JOIN sport_types st ON st.id = dti.sport_type_id
          WHERE p.user_id = :uid
            AND dt.user_id = :uid2
            AND p.is_deleted = 0
            AND dt.is_deleted = 0' . $planSql . '
          ORDER BY st.sort, st.name'
    );

    $params = ['uid' => $userId, 'uid2' => $userId];

    if ($planId !== null) {
        $params['pid'] = $planId;
    }

    $stmt->execute($params);

    return array_map(static fn (array $row): array => [
        'id'   => (int) $row['id'],
        'name' => (string) $row['name'],
        'icon' => $row['icon'] === null ? null : (string) $row['icon'],
    ], $stmt->fetchAll());
}

/**
 * Jeden sport z číselníku (i když se v datech nevyskytuje) nebo null.
 *
 * @return array<string, mixed>|null
 */
function fetch_sport_type(int $sportId): ?array
{
    $stmt = db()->prepare('SELECT id, name, icon FROM sport_types WHERE id = :id');
    $stmt->execute(['id' => $sportId]);

    $row = $stmt->fetch();

    if ($row === false) {
        return null;
    }

    return [
        'id'   => (int) $row['id'],
        'name' => (string) $row['name'],
        'icon' => $row['icon'] === null ? null : (string) $row['icon'],
    ];
}

/**
 * Dvojice (tréninky, položky) pro daný scope s keší – hlavní odpověď a rozpady
 * pro grafy často chtějí stejná data, takže se každý scope načte jen jednou.
 *
 * Filtr sportu zužuje i množinu tréninků – jinak by do počtů a úspěšnosti
 * vstoupily i tréninky, které ten sport vůbec neobsahují. Trénink bez položek
 * tím při sport filtru správně zmizí.
 *
 * @return array{0:array<int, array<string, mixed>>,1:array<int, array<string, mixed>>}
 */
function load_scope(int $userId, ?int $planId, ?int $sportId): array
{
    static $cache = [];

    $key = $userId . ':' . ($planId ?? 0) . ':' . ($sportId ?? 0);

    if (isset($cache[$key])) {
        return $cache[$key];
    }

    $trainings = list_scope_trainings($userId, $planId);
    $items     = list_scope_items($userId, $planId, $sportId);

    if ($sportId !== null) {
        $withSport = [];

        foreach ($items as $item) {
            $withSport[(int) $item['day_training_id']] = true;
        }

        $trainings = array_values(array_filter(
            $trainings,
            static fn (array $training): bool => isset($withSport[(int) $training['id']])
        ));
    }

    $cache[$key] = [$trainings, $items];

    return $cache[$key];
}

/**
 * Tréninky v rozsahu (počty a příznak hotovo – objem jde z položek).
 *
 * @return array<int, array<string, mixed>>
 */
function list_scope_trainings(int $userId, ?int $planId): array
{
    $planSql = $planId === null ? '' : ' AND pd.plan_id = :pid';

    $stmt = db()->prepare(
        'SELECT dt.id, pd.plan_id, pd.date, dt.is_completed
           FROM day_trainings dt
           JOIN plan_days pd ON pd.id = dt.plan_day_id
           JOIN plans p ON p.id = pd.plan_id
          WHERE p.user_id = :uid
            AND dt.user_id = :uid2
            AND p.is_deleted = 0
            AND dt.is_deleted = 0' . $planSql . '
          ORDER BY pd.date, dt.id'
    );

    $params = ['uid' => $userId, 'uid2' => $userId];

    if ($planId !== null) {
        $params['pid'] = $planId;
    }

    $stmt->execute($params);

    return $stmt->fetchAll();
}

/**
 * Položky snapshotů (objem + sport) v rozsahu, případně jen jeden sport.
 *
 * @return array<int, array<string, mixed>>
 */
function list_scope_items(int $userId, ?int $planId, ?int $sportId): array
{
    $planSql  = $planId === null ? '' : ' AND pd.plan_id = :pid';
    $sportSql = $sportId === null ? '' : ' AND dti.sport_type_id = :sid';

    $stmt = db()->prepare(
        'SELECT dti.day_training_id, dti.distance_m, dti.time_s, dti.sport_type_id,
                st.name AS sport_name, st.icon AS sport_icon, st.sort AS sport_sort,
                pd.plan_id, pd.date, dt.is_completed
           FROM day_training_items dti
           JOIN day_trainings dt ON dt.id = dti.day_training_id
           JOIN plan_days pd ON pd.id = dt.plan_day_id
           JOIN plans p ON p.id = pd.plan_id
           LEFT JOIN sport_types st ON st.id = dti.sport_type_id
          WHERE p.user_id = :uid
            AND dt.user_id = :uid2
            AND p.is_deleted = 0
            AND dt.is_deleted = 0' . $planSql . $sportSql . '
          ORDER BY pd.date, dti.day_training_id, dti.sort_order, dti.id'
    );

    $params = ['uid' => $userId, 'uid2' => $userId];

    if ($planId !== null) {
        $params['pid'] = $planId;
    }

    if ($sportId !== null) {
        $params['sid'] = $sportId;
    }

    $stmt->execute($params);

    return $stmt->fetchAll();
}

/**
 * Nepovinné kladné celé číslo z URL (prázdné = null, nečíselné = 400).
 */
function optional_id_param(string $key): ?int
{
    if (!isset($_GET[$key]) || $_GET[$key] === '') {
        return null;
    }

    $id = filter_var($_GET[$key], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);

    if ($id === false) {
        json_err('Parametr ' . $key . ' musí být kladné celé číslo.', 400);
    }

    return $id;
}

/**
 * Nepovinná úroveň rozpadu z URL (plan|sport|day).
 *
 * Neplatná hodnota se nehlásí chybou – spadne na default podle filtrů
 * (viz resolve_group_by), aby si starý odkaz vždy vykreslil něco smysluplného.
 */
function optional_group_by_param(): ?string
{
    if (!isset($_GET['group_by']) || !is_string($_GET['group_by']) || $_GET['group_by'] === '') {
        return null;
    }

    $value = strtolower(trim($_GET['group_by']));

    return in_array($value, ['plan', 'sport', 'day'], true) ? $value : null;
}
