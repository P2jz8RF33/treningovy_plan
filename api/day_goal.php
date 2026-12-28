<?php
/**
 * API – splnění cíle dne z nahrané GPX aktivity (modal „Nová aktivita“).
 *
 * POST /api/day_goal.php
 *   JSON: date (RRRR-MM-DD), sport_type_id, distance_m (nepovinné), duration_s (nepovinné)
 *
 * Cíl = položka plánovaného tréninku (day_training_items) na daný den, která má
 * stejný sport jako aktivita a je definovaná délkou a/nebo časem:
 *   - jen délka  -> aktivita musí mít distance_m > distance_m cíle
 *   - jen čas    -> aktivita musí mít duration_s > time_s cíle
 *   - oboje      -> musí být překročeno oboje (délka i čas)
 * Položka bez délky i času se jako cíl nebere (nedá se ověřit).
 *
 * Když je cíl splněn a trénink ještě není označený jako splněný, API ho označí
 * (is_completed = 1, completed_at = NOW()). Už splněný trénink se nemění –
 * splnění se počítá jen jednou, takže opakované nahrání GPX (nebo víc aktivit
 * ve stejný den) na stav nemá vliv; výsledek se ale vrátí dál, aby modal mohl
 * i tak ukázat, že cíl byl splněn. Když uživatel trénink ručně odznačí,
 * další nahrání splňujícího GPX ho zase označí jako splněný.
 *
 * Odpověď (data):
 *   { date, sport_type_id,
 *     goals: [{day_training_id, training_name, item_id, item_name,
 *              distance_m, time_s, was_completed, is_completed}],
 *     marked: [day_training_id, ...] }   // co bylo teď nově označeno splněné
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

require_method('POST');
check_csrf();

$userId = current_user_id();
$body = json_body();

$goalDate = goal_date($body);
$goalSport = goal_sport($body);
$goalDistance = goal_measure($body, 'distance_m', 'Vzdálenost');
$goalDuration = goal_measure($body, 'duration_s', 'Čas');

json_ok(find_day_goals($userId, $goalDate, $goalSport, $goalDistance, $goalDuration));

// =================================================================
// Vyhledání cílů a označení splněných tréninků
// =================================================================

/**
 * Najde plánované tréninky daného dne se stejným sportem jako aktivita,
 * ověří překročení cíle a splněné tréninky označí jako splněné.
 *
 * @return array<string, mixed>
 */
function find_day_goals(int $userId, string $date, int $sportId, ?int $distance, ?int $duration): array
{
    $stmt = db()->prepare(
        'SELECT dt.id AS day_training_id, dt.name AS training_name, dt.is_completed,
                dti.id AS item_id, dti.name AS item_name, dti.distance_m, dti.time_s
           FROM day_trainings dt
           JOIN plan_days pd ON pd.id = dt.plan_day_id
           JOIN plans p ON p.id = pd.plan_id
           JOIN day_training_items dti ON dti.day_training_id = dt.id
          WHERE dt.user_id = :uid
            AND dt.is_deleted = 0
            AND p.user_id = :uid2
            AND p.is_deleted = 0
            AND pd.date = :date
            AND dti.sport_type_id = :sport
            AND (COALESCE(dti.distance_m, 0) > 0 OR COALESCE(dti.time_s, 0) > 0)
          ORDER BY dt.sort_order ASC, dt.id ASC, dti.sort_order ASC, dti.id ASC'
    );

    $stmt->execute([
        'uid'   => $userId,
        'uid2'  => $userId,
        'date'  => $date,
        'sport' => $sportId,
    ]);

    $goals = [];
    $marked = [];
    $seenTraining = [];

    foreach ($stmt->fetchAll() as $row) {
        $goalDistance = $row['distance_m'] === null ? 0 : (int) $row['distance_m'];
        $goalTime = $row['time_s'] === null ? 0 : (int) $row['time_s'];

        if (!goal_met($goalDistance, $goalTime, $distance, $duration)) {
            continue;
        }

        $trainingId = (int) $row['day_training_id'];

        // jeden splněný cíl na trénink stačí (víc položek = pořád jedno splnění)
        if (isset($seenTraining[$trainingId])) {
            continue;
        }

        $seenTraining[$trainingId] = true;

        $wasCompleted = (int) $row['is_completed'] === 1;

        if (!$wasCompleted) {
            mark_training_completed($trainingId, $userId);
            $marked[] = $trainingId;
        }

        $goals[] = [
            'day_training_id' => $trainingId,
            'training_name'   => (string) ($row['training_name'] ?? ''),
            'item_id'         => (int) $row['item_id'],
            'item_name'       => $row['item_name'] === null ? null : (string) $row['item_name'],
            'distance_m'      => $row['distance_m'] === null ? null : (int) $row['distance_m'],
            'time_s'          => $row['time_s'] === null ? null : (int) $row['time_s'],
            'was_completed'   => $wasCompleted,
            'is_completed'    => true,
        ];
    }

    return [
        'date'          => $date,
        'sport_type_id' => $sportId,
        'goals'         => $goals,
        'marked'        => $marked,
    ];
}

/**
 * Je cíl splněný? Cíl definovaný jen délkou (nebo jen časem) se ověřuje jen
 * tou hodnotou, cíl s oběma hodnotami musí být překročený v obou (gpx > cíl).
 * Rovnost nestačí – „Stačí ověření, že gpx délka > cíl délka“ (to samé u času).
 */
function goal_met(int $goalDistance, int $goalTime, ?int $distance, ?int $duration): bool
{
    if ($goalDistance <= 0 && $goalTime <= 0) {
        return false;
    }

    if ($goalDistance > 0 && ($distance === null || $distance <= $goalDistance)) {
        return false;
    }

    if ($goalTime > 0 && ($duration === null || $duration <= $goalTime)) {
        return false;
    }

    return true;
}

/**
 * Označí trénink jako splněný. Už splněný trénink se nemění (completed_at
 * zůstane původní, splnění se nepočítá dvakrát).
 */
function mark_training_completed(int $dayTrainingId, int $userId): void
{
    $stmt = db()->prepare(
        'UPDATE day_trainings
            SET is_completed = 1,
                completed_at = COALESCE(completed_at, NOW()),
                updated_at   = NOW()
          WHERE id = :id
            AND user_id = :uid
            AND is_deleted = 0
            AND is_completed = 0'
    );

    $stmt->execute([
        'id'  => $dayTrainingId,
        'uid' => $userId,
    ]);
}

// =================================================================
// Validace vstupů
// =================================================================

/**
 * Povinné datum RRRR-MM-DD (musí být reálné datum).
 *
 * @param array<string, mixed> $input
 */
function goal_date(array $input): string
{
    $value = $input['date'] ?? null;
    $raw = is_scalar($value) ? trim((string) $value) : '';

    if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $raw, $m) !== 1
        || !checkdate((int) $m[2], (int) $m[3], (int) $m[1])) {
        json_err('Datum musí být platné datum ve formátu RRRR-MM-DD.', 400);
    }

    return $raw;
}

/**
 * Povinný sport aktivity – musí existovat v číselníku.
 *
 * @param array<string, mixed> $input
 */
function goal_sport(array $input): int
{
    $value = $input['sport_type_id'] ?? null;

    if ($value === null || $value === '') {
        json_err('Sport je povinný údaj.', 400);
    }

    if (is_bool($value) || !is_scalar($value) || preg_match('/^\d+$/', trim((string) $value)) !== 1) {
        json_err('Sport musí být celé číslo.', 400);
    }

    $sportId = (int) trim((string) $value);

    if ($sportId < 1) {
        json_err('Sport musí být celé číslo.', 400);
    }

    $stmt = db()->prepare('SELECT 1 FROM sport_types WHERE id = ?');
    $stmt->execute([$sportId]);

    if ($stmt->fetchColumn() === false) {
        json_err('Vybraný sport neexistuje.', 400);
    }

    return $sportId;
}

/**
 * Nepovinná hodnota aktivity (délka v metrech / čas v sekundách).
 * Prázdné / null = aktivita hodnotu nemá (cíl definovaný tou hodnotou pak
 * splněný být nemůže).
 *
 * @param array<string, mixed> $input
 */
function goal_measure(array $input, string $key, string $label): ?int
{
    $value = $input[$key] ?? null;

    if ($value === null || $value === '') {
        return null;
    }

    if (is_bool($value) || !is_scalar($value) || preg_match('/^\d+$/', trim((string) $value)) !== 1) {
        json_err($label . ' musí být celé číslo.', 400);
    }

    $int = (int) trim((string) $value);

    if ($int < 0 || $int > 2000000) {
        json_err($label . ' musí být v rozsahu 0 až 2000000.', 400);
    }

    return $int;
}
