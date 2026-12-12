<?php
/**
 * Garmin Personal API – průzkum dostupných dat
 * Spuštění: CLI i web.
 * Vyžaduje: PHP 8.2, cURL, zapisovatelná složka /data
 */

// ========== KONFIGURACE ==========
$api = ''; // <-- sem vlož svůj Personal API klíč z Garmin Connect
$dataDir = __DIR__ . '/data';
$tokenFile = $dataDir . '/garmin_token.json';

// ========== PŘÍPRAVA ==========
if (!is_dir($dataDir)) {
    mkdir($dataDir, 0755, true);
}

$isCli = (PHP_SAPI === 'cli');

/**
 * Získá platný access token (s cache na disku).
 */
function getAccessToken(string $apiKey, string $tokenFile): string {
    // Zkusíme cache
    if (file_exists($tokenFile)) {
        $cache = json_decode(file_get_contents($tokenFile), true);
        if (isset($cache['access_token'], $cache['expires_at']) && $cache['expires_at'] > time() + 60) {
            return $cache['access_token'];
        }
    }

    // Výměna klíče za token
    $ch = curl_init('https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token');
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER     => [
            'Authorization: ApiKey ' . $apiKey,
        ],
        CURLOPT_TIMEOUT        => 15,
    ]);
    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($httpCode !== 200) {
        throw new RuntimeException("Token endpoint vrátil HTTP $httpCode: $response");
    }

    $data = json_decode($response, true);
    if (!isset($data['access_token'])) {
        throw new RuntimeException('V odpovědi token endpointu chybí access_token: ' . $response);
    }

    // Uložíme cache (předpokládáme 24 h, ale pro jistotu 23 h)
    $expiresAt = time() + (23 * 3600);
    file_put_contents($tokenFile, json_encode([
        'access_token' => $data['access_token'],
        'expires_at'   => $expiresAt,
    ], JSON_PRETTY_PRINT));
    chmod($tokenFile, 0600);

    return $data['access_token'];
}

/**
 * Zavolá daný endpoint Personal API.
 *
 * @param string $endpoint Cesta bez base URL, např. '/usersummary-service/usersummary/daily'
 * @param array  $params   Query parametry
 * @return array Dekódovaná JSON odpověď
 */
function garminRequest(string $endpoint, array $params = []): array {
    global $api, $tokenFile;

    $token = getAccessToken($api, $tokenFile);
    $url = 'https://personal.connectapi.garmin.com' . $endpoint;
    if ($params) {
        $url .= '?' . http_build_query($params);
    }

    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER     => [
            'Authorization: Bearer ' . $token,
        ],
        CURLOPT_TIMEOUT        => 30,
    ]);
    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($httpCode === 401) {
        // Token mohl expirovat – smažeme cache a zkusíme jednou znovu
        @unlink($tokenFile);
        return garminRequest($endpoint, $params);
    }
    if ($httpCode !== 200) {
        throw new RuntimeException("Endpoint $endpoint vrátil HTTP $httpCode: " . substr($response, 0, 500));
    }

    $data = json_decode($response, true);
    if ($data === null) {
        throw new RuntimeException("Endpoint $endpoint nevrátil validní JSON: " . substr($response, 0, 500));
    }
    return $data;
}

/**
 * Uloží odpověď do /data a zobrazí ji formátovaně.
 */
function showAndSave(string $label, string $filename, $data): void {
    global $dataDir, $isCli;

    // Uložení
    file_put_contents($dataDir . '/' . $filename . '.json', json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));

    // Zobrazení
    $formatted = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
    if ($isCli) {
        echo "\n=== $label ===\n";
        echo $formatted . "\n";
    } else {
        echo "<h2 style=\"font-family:monospace;margin-top:2em;\">$label</h2>";
        echo "<pre style=\"background:#f5f5f5;padding:1em;border:1px solid #ccc;overflow:auto;max-height:600px;\">";
        echo htmlspecialchars($formatted);
        echo "</pre>";
    }
}

// ========== SPUŠTĚNÍ ==========
$endDate   = date('Y-m-d');
$startDate = date('Y-m-d', strtotime('-2 days'));

if (!$isCli) {
    echo "<!DOCTYPE html><html lang=\"cs\"><head><meta charset=\"utf-8\"><title>Garmin Personal API – průzkum</title></head><body>";
    echo "<h1>Garmin Personal API – průzkum dat</h1>";
    echo "<p>Období: <strong>$startDate</strong> – <strong>$endDate</strong></p>";
}

try {
    // 1. Ověření uživatele (user settings)
    $settings = garminRequest('/userprofile-service/userprofile/settings');
    showAndSave('Uživatelské nastavení', 'user_settings', $settings);

    // 2. Denní souhrny pro každý den v rozsahu
    $days = [];
    $current = strtotime($startDate);
    $last    = strtotime($endDate);
    while ($current <= $last) {
        $days[] = date('Y-m-d', $current);
        $current = strtotime('+1 day', $current);
    }

    foreach ($days as $day) {
        $summary = garminRequest('/usersummary-service/usersummary/daily', ['date' => $day]);
        showAndSave("Denní souhrn – $day", "daily_summary_$day", $summary);
    }

    // 3. Spánek (pro každý den)
    foreach ($days as $day) {
        $sleep = garminRequest('/sleep-service/sleep/dailySleep', ['date' => $day]);
        showAndSave("Spánek – $day", "sleep_$day", $sleep);
    }

    // 4. HRV (pro každý den)
    foreach ($days as $day) {
        $hrv = garminRequest("/hrv-service/hrv/$day");
        showAndSave("HRV – $day", "hrv_$day", $hrv);
    }

    // 5. Body Battery (rozsah)
    $bodyBattery = garminRequest('/wellness-service/wellness/bodyBattery/reports/daily', [
        'startDate' => $startDate,
        'endDate'   => $endDate,
    ]);
    showAndSave('Body Battery – rozsah', 'body_battery_range', $bodyBattery);

    // 6. Kroky (rozsah)
    $steps = garminRequest("/usersummary-service/stats/steps/daily/$startDate/$endDate");
    showAndSave('Kroky – rozsah', 'steps_range', $steps);

    // 7. Stres (rozsah)
    $stress = garminRequest("/usersummary-service/stats/stress/daily/$startDate/$endDate");
    showAndSave('Stres – rozsah', 'stress_range', $stress);

    // 8. Aktivity (rozsah) – první stránka
    $activities = garminRequest('/activitylist-service/activities/search/activities', [
        'startDate' => $startDate,
        'endDate'   => $endDate,
        'start'     => 0,
        'limit'     => 20,
    ]);
    showAndSave('Aktivity – rozsah', 'activities_range', $activities);

    // 9. Volitelně: váha (rozsah)
    try {
        $weight = garminRequest("/weight-service/weight/range/$startDate/$endDate");
        showAndSave('Váha – rozsah', 'weight_range', $weight);
    } catch (Throwable $e) {
        if ($isCli) {
            echo "\n(Váha nedostupná: " . $e->getMessage() . ")\n";
        } else {
            echo "<p><em>Váha nedostupná: " . htmlspecialchars($e->getMessage()) . "</em></p>";
        }
    }

} catch (Throwable $e) {
    if ($isCli) {
        fwrite(STDERR, "CHYBA: " . $e->getMessage() . "\n");
    } else {
        echo "<p style=\"color:red;\"><strong>CHYBA:</strong> " . htmlspecialchars($e->getMessage()) . "</p>";
    }
    exit(1);
}

if (!$isCli) {
    echo "</body></html>";
}