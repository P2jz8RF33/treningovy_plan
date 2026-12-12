<?php
/**
 * Garmin Personal API – denní snapshot
 * Bere data pouze pro aktuální den, ukládá do data/YYYY-MM-DD/
 */

// Timezone pro "dnešek"
date_default_timezone_set('Europe/Prague');

// ========== KONFIGURACE (klíč je v garmin_api.php, mimo git) ==========
require __DIR__ . '/garmin_api.php';

$api       = $garminApiKey;
$dataDir   = $garminDataDir;
$tokenFile = $dataDir . '/garmin_token.json';

$today   = date('Y-m-d');
$dateDir = $dataDir . '/' . $today;

if (!is_dir($dataDir)) {
    mkdir($dataDir, 0755, true);
}
if (!is_dir($dateDir)) {
    mkdir($dateDir, 0755, true);
}

$isCli = (PHP_SAPI === 'cli');

// ========== JWT HELPERS ==========
function jwtExp(string $token): ?int {
    $parts = explode('.', $token);
    if (count($parts) !== 3) {
        return null;
    }
    $payload = $parts[1];
    $payload .= str_repeat('=', (4 - strlen($payload) % 4) % 4);
    $decoded = base64_decode(strtr($payload, '-_', '+/'));
    if ($decoded === false) {
        return null;
    }
    $claims = json_decode($decoded, true);
    return isset($claims['exp']) ? (int)$claims['exp'] : null;
}

function getAccessToken(string $apiKey, string $tokenFile): string {
    if (file_exists($tokenFile)) {
        $cache = json_decode(file_get_contents($tokenFile), true);
        if (isset($cache['access_token'], $cache['expires_at']) && $cache['expires_at'] > time() + 60) {
            return $cache['access_token'];
        }
    }

    $ch = curl_init('https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token');
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER     => ['Authorization: ApiKey ' . $apiKey],
        CURLOPT_TIMEOUT        => 15,
    ]);
    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($httpCode !== 200) {
        throw new RuntimeException("Token endpoint vrátil HTTP $httpCode: $response");
    }

    $token = trim($response);
    if ($token === '') {
        throw new RuntimeException('Token endpoint vrátil prázdnou odpověď.');
    }
    if (!preg_match('/^[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+$/', $token)) {
        throw new RuntimeException('Token endpoint nevrátil platný JWT: ' . substr($token, 0, 80) . '...');
    }

    $exp = jwtExp($token) ?? (time() + 23 * 3600);
    $expiresAt = $exp - 60;

    file_put_contents($tokenFile, json_encode([
        'access_token' => $token,
        'expires_at'   => $expiresAt,
    ], JSON_PRETTY_PRINT));
    chmod($tokenFile, 0600);

    return $token;
}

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
        CURLOPT_HTTPHEADER     => ['Authorization: Bearer ' . $token],
        CURLOPT_TIMEOUT        => 30,
    ]);
    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($httpCode === 401) {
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
 * Uloží odpověď do data/YYYY-MM-DD/ a volitelně zobrazí.
 */
function showAndSave(string $label, string $filename, $data): void {
    global $dateDir, $isCli;

    file_put_contents($dateDir . '/' . $filename . '.json', json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));

    $formatted = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
    if ($isCli) {
        echo "\n=== $label ===\n";
        echo $formatted . "\n";
    } else {
        echo "<h2 style=\"font-family:monospace;margin-top:2em;\">" . htmlspecialchars($label) . "</h2>";
        echo "<pre style=\"background:#f5f5f5;padding:1em;border:1px solid #ccc;overflow:auto;max-height:600px;\">";
        echo htmlspecialchars($formatted);
        echo "</pre>";
    }
}

// ========== SPUŠTĚNÍ ==========
if (!$isCli) {
    echo "<!DOCTYPE html><html lang=\"cs\"><head><meta charset=\"utf-8\"><title>Garmin – denní snapshot $today</title></head><body>";
    echo "<h1>Garmin – denní snapshot</h1>";
    echo "<p>Datum: <strong>$today</strong> · ukládám do <code>data/$today/</code></p>";
}

try {
    // 1. Uživatelské nastavení (ukládám do kořene data/, není vázané na den)
    $settings = garminRequest('/userprofile-service/userprofile/settings');
    file_put_contents($dataDir . '/user_settings.json', json_encode($settings, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));

    // 2. Denní souhrn
    $summary = garminRequest('/usersummary-service/usersummary/daily', ['calendarDate' => $today]);
    showAndSave("Denní souhrn – $today", 'daily_summary', $summary);

    // 3. Spánek
    $sleep = garminRequest('/sleep-service/sleep/dailySleep', ['date' => $today]);
    showAndSave("Spánek – $today", 'sleep', $sleep);

    // 4. HRV
    $hrv = garminRequest("/hrv-service/hrv/$today");
    showAndSave("HRV – $today", 'hrv', $hrv);

    // 5. Body Battery (rozsah = dnešek)
    $bodyBattery = garminRequest('/wellness-service/wellness/bodyBattery/reports/daily', [
        'startDate' => $today,
        'endDate'   => $today,
    ]);
    showAndSave('Body Battery', 'body_battery', $bodyBattery);

    // 6. Kroky (rozsah = dnešek)
    $steps = garminRequest("/usersummary-service/stats/steps/daily/$today/$today");
    showAndSave('Kroky', 'steps', $steps);

    // 7. Stres (rozsah = dnešek)
    $stress = garminRequest("/usersummary-service/stats/stress/daily/$today/$today");
    showAndSave('Stres', 'stress', $stress);

    // 8. Aktivity (jen dnešek)
    $activities = garminRequest('/activitylist-service/activities/search/activities', [
        'startDate' => $today,
        'endDate'   => $today,
        'start'     => 0,
        'limit'     => 50,
    ]);
    showAndSave('Aktivity', 'activities', $activities);

    // 9. Váha (jen dnešek) – volitelně
    try {
        $weight = garminRequest("/weight-service/weight/range/$today/$today");
        showAndSave('Váha', 'weight', $weight);
    } catch (Throwable $e) {
        $msg = 'Váha nedostupná: ' . $e->getMessage();
        if ($isCli) {
            echo "\n($msg)\n";
        } else {
            echo "<p><em>" . htmlspecialchars($msg) . "</em></p>";
        }
    }

    if (!$isCli) {
        echo "<p style=\"color:green;font-weight:bold;\">Hotovo. Soubory v <code>data/$today/</code>.</p>";
    } else {
        echo "\nHotovo. Soubory v data/$today/\n";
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