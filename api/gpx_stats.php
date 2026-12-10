<?php
/**
 * API – celkové statistiky GPX aktivit (fáze 8).
 *
 * GET /api/gpx_stats.php                 ... všechna data uživatele
 * GET /api/gpx_stats.php?month=YYYY-MM   ... jen zadaný měsíc
 *
 * Proč vlastní endpoint: stránka „Statistiky GPX“ i karty pod měsíční
 * mřížkou potřebují součty přes všechny aktivity, které by se z klienta
 * počítaly jen přes stránkovaný seznam (limit 500). Tady je spočítá DB.
 *
 * Odpověď (obal json_ok → data):
 *   scope    {month, from, to}       ... null = všechna data
 *   totals   {count, distance_m, duration_s, moving_time_s, elevation_gain_m,
 *             elevation_loss_m, calories, steps, avg_hr, max_hr,
 *             hr_zones[5], hr_zones_total_s, hr_activities, active_days,
 *             first_date, last_date}
 *   by_sport [{sport_type_id, sport_code, sport_name, sport_icon, count,
 *             distance_m, duration_s, elevation_gain_m, hr_zones[5]}]
 *   by_month [{month, count, distance_m, duration_s, elevation_gain_m,
 *             hr_zones[5]}]
 *   hr_bands [ {key, name, from, to} ] ... meze z config.php (HR_ZONES)
 *
 * Vše je vázané na current_user_id() a is_deleted = 0 – stejně jako
 * /api/gpx_activities.php, takže čísla vždy sedí s kalendářem GPX dat.
 * Součty vrací server jako čísla (PDO vrací DECIMAL jako string).
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

$method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
require_method('GET');

$userId = current_user_id();
$scope  = stats_scope_from_query();

$where  = 'a.user_id = :uid AND a.is_deleted = 0';
$params = ['uid' => $userId];

if ($scope['from'] !== null) {
    $where .= ' AND a.activity_date BETWEEN :from AND :to';
    $params['from'] = $scope['from'];
    $params['to']   = $scope['to'];
}

json_ok([
    'scope'    => $scope,
    'totals'   => stats_totals($where, $params),
    'by_sport' => stats_by_sport($where, $params),
    'by_month' => stats_by_month($where, $params),
    'hr_bands' => stats_hr_bands(),
]);

/* ------------------------------------------------------------------
 * Rozsah z query stringu
 * ------------------------------------------------------------------ */

/**
 * ?month=YYYY-MM -> celý měsíc; bez parametru = všechna data.
 * Validace je stejná jako v gpx_activities.php, aby se obě stránky
 * chovaly na stejný vstup stejně (neplatný měsíc = 400).
 *
 * @return array{month: ?string, from: ?string, to: ?string}
 */
function stats_scope_from_query(): array
{
    $month = $_GET['month'] ?? null;

    if ($month === null || $month === '') {
        return ['month' => null, 'from' => null, 'to' => null];
    }

    $raw = is_scalar($month) ? trim((string) $month) : '';

    if (preg_match('/^(\d{4})-(\d{2})$/', $raw, $m) !== 1
        || (int) $m[2] < 1 || (int) $m[2] > 12
        || (int) $m[1] < 1900 || (int) $m[1] > 2999) {
        json_err('Neplatný měsíc (očekává se RRRR-MM).', 400);
    }

    $from = new DateTimeImmutable($raw . '-01');

    return [
        'month' => $raw,
        'from'  => $from->format('Y-m-d'),
        'to'    => $from->format('Y-m-t'),
    ];
}

/* ------------------------------------------------------------------
 * Součty
 * ------------------------------------------------------------------ */

/** Souhrn za celý rozsah (jedna řada i pro prázdný výsledek). */
function stats_totals(string $where, array $params): array
{
    $zoneSum = 'COALESCE(a.hr1_s, 0) + COALESCE(a.hr2_s, 0) + COALESCE(a.hr3_s, 0)'
        . ' + COALESCE(a.hr4_s, 0) + COALESCE(a.hr5_s, 0)';

    $sql = 'SELECT COUNT(*) AS cnt,
                   COALESCE(SUM(a.distance_m), 0)       AS distance_m,
                   COALESCE(SUM(a.duration_s), 0)       AS duration_s,
                   COALESCE(SUM(a.moving_time_s), 0)    AS moving_time_s,
                   COALESCE(SUM(a.elevation_gain_m), 0) AS elevation_gain_m,
                   COALESCE(SUM(a.elevation_loss_m), 0) AS elevation_loss_m,
                   COALESCE(SUM(a.calories), 0)         AS calories,
                   COALESCE(SUM(a.steps), 0)            AS steps,
                   ROUND(AVG(a.avg_hr))                 AS avg_hr,
                   MAX(a.max_hr)                        AS max_hr,
                   COALESCE(SUM(a.hr1_s), 0) AS hr1_s,
                   COALESCE(SUM(a.hr2_s), 0) AS hr2_s,
                   COALESCE(SUM(a.hr3_s), 0) AS hr3_s,
                   COALESCE(SUM(a.hr4_s), 0) AS hr4_s,
                   COALESCE(SUM(a.hr5_s), 0) AS hr5_s,
                   SUM(CASE WHEN ' . $zoneSum . ' > 0 THEN 1 ELSE 0 END) AS hr_activities,
                   COUNT(DISTINCT a.activity_date) AS active_days,
                   MIN(a.activity_date) AS first_date,
                   MAX(a.activity_date) AS last_date
              FROM gpx_activities a
             WHERE ' . $where;

    $stmt = db()->prepare($sql);
    $stmt->execute($params);
    $row = $stmt->fetch() ?: [];

    $zones = [];
    $zoneTotal = 0;

    for ($i = 1; $i <= 5; $i++) {
        $seconds = (int) ($row['hr' . $i . '_s'] ?? 0);
        $zones[] = $seconds;
        $zoneTotal += $seconds;
    }

    return [
        'count'            => (int) ($row['cnt'] ?? 0),
        'distance_m'       => (int) ($row['distance_m'] ?? 0),
        'duration_s'       => (int) ($row['duration_s'] ?? 0),
        'moving_time_s'    => (int) ($row['moving_time_s'] ?? 0),
        'elevation_gain_m' => (int) ($row['elevation_gain_m'] ?? 0),
        'elevation_loss_m' => (int) ($row['elevation_loss_m'] ?? 0),
        'calories'         => (int) ($row['calories'] ?? 0),
        'steps'            => (int) ($row['steps'] ?? 0),
        'avg_hr'           => $row['avg_hr'] === null ? null : (int) round((float) $row['avg_hr']),
        'max_hr'           => $row['max_hr'] === null ? null : (int) $row['max_hr'],
        'hr_zones'         => $zones,
        'hr_zones_total_s' => $zoneTotal,
        'hr_activities'    => (int) ($row['hr_activities'] ?? 0),
        'active_days'      => (int) ($row['active_days'] ?? 0),
        'first_date'       => $row['first_date'] === null ? null : (string) $row['first_date'],
        'last_date'        => $row['last_date'] === null ? null : (string) $row['last_date'],
    ];
}

/** Rozpad podle sportu (sestupně podle vzdálenosti, pak podle počtu). */
function stats_by_sport(string $where, array $params): array
{
    $sql = 'SELECT a.sport_type_id,
                   st.code AS sport_code,
                   st.name AS sport_name,
                   st.icon AS sport_icon,
                   COUNT(*) AS cnt,
                   COALESCE(SUM(a.distance_m), 0)       AS distance_m,
                   COALESCE(SUM(a.duration_s), 0)       AS duration_s,
                   COALESCE(SUM(a.elevation_gain_m), 0) AS elevation_gain_m,
                   COALESCE(SUM(a.hr1_s), 0) AS hr1_s,
                   COALESCE(SUM(a.hr2_s), 0) AS hr2_s,
                   COALESCE(SUM(a.hr3_s), 0) AS hr3_s,
                   COALESCE(SUM(a.hr4_s), 0) AS hr4_s,
                   COALESCE(SUM(a.hr5_s), 0) AS hr5_s
              FROM gpx_activities a
              LEFT JOIN sport_types st ON st.id = a.sport_type_id
             WHERE ' . $where . '
             GROUP BY a.sport_type_id, st.code, st.name, st.icon
             ORDER BY distance_m DESC, cnt DESC, sport_name ASC';

    $stmt = db()->prepare($sql);
    $stmt->execute($params);

    $rows = [];

    foreach ($stmt->fetchAll() as $row) {
        $rows[] = [
            'sport_type_id'    => $row['sport_type_id'] === null ? null : (int) $row['sport_type_id'],
            'sport_code'       => $row['sport_code'] === null ? null : (string) $row['sport_code'],
            'sport_name'       => $row['sport_name'] === null ? null : (string) $row['sport_name'],
            'sport_icon'       => $row['sport_icon'] === null ? null : (string) $row['sport_icon'],
            'count'            => (int) $row['cnt'],
            'distance_m'       => (int) $row['distance_m'],
            'duration_s'       => (int) $row['duration_s'],
            'elevation_gain_m' => (int) $row['elevation_gain_m'],
            'hr_zones'         => [
                (int) $row['hr1_s'],
                (int) $row['hr2_s'],
                (int) $row['hr3_s'],
                (int) $row['hr4_s'],
                (int) $row['hr5_s'],
            ],
        ];
    }

    return $rows;
}

/** Rozpad podle měsíců (vzestupně, klient kreslí progres). */
function stats_by_month(string $where, array $params): array
{
    $sql = 'SELECT DATE_FORMAT(a.activity_date, "%Y-%m") AS month_key,
                   COUNT(*) AS cnt,
                   COALESCE(SUM(a.distance_m), 0)       AS distance_m,
                   COALESCE(SUM(a.duration_s), 0)       AS duration_s,
                   COALESCE(SUM(a.elevation_gain_m), 0) AS elevation_gain_m,
                   COALESCE(SUM(a.hr1_s), 0) AS hr1_s,
                   COALESCE(SUM(a.hr2_s), 0) AS hr2_s,
                   COALESCE(SUM(a.hr3_s), 0) AS hr3_s,
                   COALESCE(SUM(a.hr4_s), 0) AS hr4_s,
                   COALESCE(SUM(a.hr5_s), 0) AS hr5_s
              FROM gpx_activities a
             WHERE ' . $where . '
             GROUP BY month_key
             ORDER BY month_key ASC';

    $stmt = db()->prepare($sql);
    $stmt->execute($params);

    $rows = [];

    foreach ($stmt->fetchAll() as $row) {
        $rows[] = [
            'month'            => (string) $row['month_key'],
            'count'            => (int) $row['cnt'],
            'distance_m'       => (int) $row['distance_m'],
            'duration_s'       => (int) $row['duration_s'],
            'elevation_gain_m' => (int) $row['elevation_gain_m'],
            'hr_zones'         => [
                (int) $row['hr1_s'],
                (int) $row['hr2_s'],
                (int) $row['hr3_s'],
                (int) $row['hr4_s'],
                (int) $row['hr5_s'],
            ],
        ];
    }

    return $rows;
}

/* ------------------------------------------------------------------
 * Meze HR zón
 * ------------------------------------------------------------------ */

/**
 * Meze zón z config.php ve stejném tvaru, jaký vrací
 * ActivityParser::hr_zone_bands() – klient z nich skládá popisky
 * („Z1 – zahřátí, do 101 bpm“), takže se UI nerozejde s parserem.
 *
 * @return array<int, array{key: string, name: string, from: ?int, to: ?int}>
 */
function stats_hr_bands(): array
{
    $bands = [];
    $from  = null;

    foreach (HR_ZONES as $index => $zone) {
        $to = isset($zone['to']) && $zone['to'] !== null ? (int) $zone['to'] : null;

        $bands[] = [
            'key'  => 'z' . ($index + 1),
            'name' => (string) ($zone['name'] ?? ''),
            'from' => $from,
            'to'   => $to,
        ];

        $from = $to;
    }

    return $bands;
}
