<?php
/**
 * API – dny plánu (plan_days).
 *
 * GET ?plan_id=N ... všechny dny plánu (id, date) seřazené podle data
 *
 * Dny se generují už při založení plánu (/api/plans.php), proto je endpoint
 * jen pro čtení. Kalendář díky němu zná plan_day_id i u dne, kde zatím žádný
 * trénink není – modal dne (fáze 13) do takového dne umí trénink vložit.
 *
 * Vše je vázané na current_user_id(), cizí plán nejde číst.
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

require_method('GET');

$userId = current_user_id();

$planId = filter_var(
    $_GET['plan_id'] ?? null,
    FILTER_VALIDATE_INT,
    ['options' => ['min_range' => 1]]
);

if ($planId === false) {
    json_err('Chybí nebo je neplatné plan_id.', 400);
}

// plán musí existovat a patřit uživateli (jinak 404, ne prázdný seznam)
$stmt = db()->prepare(
    'SELECT 1 FROM plans
      WHERE id = :id AND user_id = :uid AND is_deleted = 0'
);

$stmt->execute(['id' => $planId, 'uid' => $userId]);

if ($stmt->fetchColumn() === false) {
    json_err('Plán nenalezen.', 404);
}

$stmt = db()->prepare(
    'SELECT id, date
       FROM plan_days
      WHERE plan_id = :pid
      ORDER BY date, id'
);

$stmt->execute(['pid' => $planId]);

$days = [];

foreach ($stmt->fetchAll() as $row) {
    $days[] = [
        'id'   => (int) $row['id'],
        'date' => (string) $row['date'],
    ];
}

json_ok($days);
