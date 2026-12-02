<?php
/**
 * API – číselník sportů.
 *
 * GET ... seznam všech sportů (id, code, name, icon, sort), seřazeno podle sort, name
 *
 * Číselník je sdílený (bez user_id), proto jen pro čtení.
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

require_method('GET');

$stmt = db()->query(
    'SELECT id, code, name, icon, sort
       FROM sport_types
      ORDER BY sort, name'
);

$sports = [];

foreach ($stmt->fetchAll() as $row) {
    $sports[] = [
        'id'   => (int) $row['id'],
        'code' => (string) $row['code'],
        'name' => (string) $row['name'],
        'icon' => $row['icon'] === null ? null : (string) $row['icon'],
        'sort' => (int) $row['sort'],
    ];
}

json_ok($sports);
