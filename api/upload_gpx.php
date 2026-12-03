<?php
/**
 * API – GPX soubory denního tréninku (tabulka day_training_files).
 *
 * POST   (multipart/form-data: file = soubor, day_training_id = id tréninku)
 *        ... nahrání GPX. CSRF se posílá v hlavičce X-CSRF-Token (Dropzone
 *            ji nastavuje v options.headers); jako záloha se přijme i pole
 *            csrf_token v těle multipartu. Kontroluje se:
 *              - přípona .gpx
 *              - MIME (finfo): application/gpx+xml, application/xml, text/xml;
 *                GPX bez XML hlavičky hlásí finfo jako text/plain – pak musí
 *                obsah začínat elementem <gpx (jinak je odmítnut)
 *              - velikost <= MAX_UPLOAD_SIZE a <= upload_max_filesize /
 *                post_max_size z php.ini (efektivní limit je v hlášce)
 *            Na disku dostane náhodné jméno (bin2hex(random_bytes(16)) . '.gpx'),
 *            v DB zůstává původní název kvůli stahování.
 * GET    ?file_id=N ... stažení souboru (Content-Disposition: attachment)
 * DELETE ?file_id=N ... smazání souboru z disku i z DB
 *
 * Vše je vázané na current_user_id(): cizí / smazaný trénink i soubor se chovají
 * jako 404. Cesta na disku se klientovi nikdy neposílá.
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

/** Povolené MIME typy GPX (dle RFC). */
const GPX_MIME_TYPES = ['application/gpx+xml', 'application/xml', 'text/xml'];

/** MIME, které finfo vrátí u GPX bez XML hlavičky – rozhodne obsah. */
const GPX_FALLBACK_MIME_TYPES = ['text/plain', 'application/octet-stream', 'application/x-gpx+xml'];

/** Povolená přípona nahraného souboru. */
const GPX_EXTENSION = 'gpx';

// Sloupce souboru (+ path jen pro práci na serveru, klientovi se neposílá)
const GPX_FILE_COLUMNS = 'f.id, f.day_training_id, f.filename, f.path, f.size, f.uploaded_at';

// =================================================================
// Pomocné funkce
// =================================================================

/**
 * file_id z query stringu (případně z JSON těla u DELETE).
 */
function gpx_require_file_id(): int
{
    $fileId = $_GET['file_id'] ?? null;

    if ($fileId === null || $fileId === '') {
        $body   = json_body();
        $fileId = $body['file_id'] ?? null;
    }

    if (!is_scalar($fileId) || !ctype_digit((string) $fileId) || (int) $fileId < 1) {
        json_err('Chybí platné file_id.', 400);
    }

    return (int) $fileId;
}

/**
 * Soubor uživatele (jen nesmazaný trénink v nesmazaném plánu) nebo null.
 *
 * @return array<string, mixed>|null
 */
function gpx_fetch_file(int $fileId, int $userId): ?array
{
    $stmt = db()->prepare(
        'SELECT ' . GPX_FILE_COLUMNS . '
           FROM day_training_files f
           JOIN day_trainings dt ON dt.id = f.day_training_id
           JOIN plan_days pd ON pd.id = dt.plan_day_id
           JOIN plans p ON p.id = pd.plan_id
          WHERE f.id = :id
            AND p.user_id = :uid
            AND p.is_deleted = 0
            AND dt.is_deleted = 0'
    );

    $stmt->execute(['id' => $fileId, 'uid' => $userId]);

    $row = $stmt->fetch();

    return $row === false ? null : $row;
}

/**
 * Ověří, že denní trénink existuje, patří uživateli a není smazaný.
 */
function gpx_require_training(int $dayTrainingId, int $userId): void
{
    $stmt = db()->prepare(
        'SELECT dt.id
           FROM day_trainings dt
           JOIN plan_days pd ON pd.id = dt.plan_day_id
           JOIN plans p ON p.id = pd.plan_id
          WHERE dt.id = :id
            AND p.user_id = :uid
            AND p.is_deleted = 0
            AND dt.is_deleted = 0'
    );

    $stmt->execute(['id' => $dayTrainingId, 'uid' => $userId]);

    if ($stmt->fetch() === false) {
        json_err('Trénink nenalezen.', 404);
    }
}

/**
 * Soubor na klienta (bez cesty na disku).
 *
 * @param array<string, mixed> $row
 * @return array<string, mixed>
 */
function gpx_map_file(array $row): array
{
    return [
        'id'              => (int) $row['id'],
        'day_training_id' => (int) $row['day_training_id'],
        'filename'        => (string) $row['filename'],
        'size'            => (int) $row['size'],
        'uploaded_at'     => $row['uploaded_at'],
    ];
}

/**
 * MIME typu souboru (null = finfo není k dispozici).
 */
function gpx_detect_mime(string $path): ?string
{
    if (!function_exists('finfo_open')) {
        return null;
    }

    $finfo = finfo_open(FILEINFO_MIME_TYPE);

    if ($finfo === false) {
        return null;
    }

    $mime = finfo_file($finfo, $path);
    finfo_close($finfo);

    return is_string($mime) && $mime !== '' ? strtolower($mime) : null;
}

/**
 * Vypadá obsah jako GPX? (kvůli souborům bez XML hlavičky)
 */
function gpx_looks_like_gpx(string $path): bool
{
    $head = @file_get_contents($path, false, null, 0, 4096);

    if (!is_string($head) || $head === '') {
        return false;
    }

    // XML hlavička + kořenový element <gpx
    return stripos($head, '<gpx') !== false;
}

/**
 * Povolený typ? Přípona musí být .gpx a MIME musí odpovídat obsahu.
 */
function gpx_type_allowed(string $tmpPath, string $originalName): bool
{
    if (strtolower((string) pathinfo($originalName, PATHINFO_EXTENSION)) !== GPX_EXTENSION) {
        return false;
    }

    $mime = gpx_detect_mime($tmpPath);

    // finfo nemusí být k dispozici – pak rozhodla přípona
    if ($mime === null) {
        return true;
    }

    if (in_array($mime, GPX_MIME_TYPES, true)) {
        return true;
    }

    return in_array($mime, GPX_FALLBACK_MIME_TYPES, true) && gpx_looks_like_gpx($tmpPath);
}

/**
 * Původní název: bez cest, bez řídících znaků, max. 255 znaků.
 */
function gpx_clean_filename(string $name): string
{
    $name = basename(str_replace('\\', '/', $name));
    $name = (string) preg_replace('/[\x00-\x1F\x7F]/u', '', $name);
    $name = trim($name);

    if ($name === '' || $name === '.' || $name === '..') {
        return 'trénink.gpx';
    }

    $name = function_exists('mb_substr') ? mb_substr($name, 0, 255, 'UTF-8') : substr($name, 0, 255);

    return $name;
}


/**
 * Fyzická cesta k souboru na disku (null = podvržená hodnota v DB).
 * V DB je jen náhodné jméno, cokoli s lomítkem je neplatné.
 */
function gpx_disk_path(string $storedName): ?string
{
    if ($storedName === '' || basename($storedName) !== $storedName) {
        return null;
    }

    return UPLOAD_DIR . $storedName;
}

/**
 * Velikost pro chybové hlášky ("10 MB").
 */
function gpx_format_size(int $bytes): string
{
    if ($bytes >= 1024 * 1024) {
        return round($bytes / (1024 * 1024)) . ' MB';
    }

    if ($bytes >= 1024) {
        return round($bytes / 1024) . ' kB';
    }

    return $bytes . ' B';
}

/**
 * Velikost z php.ini („2M“, „8M“, „512K“) v bajtech (0 = limit není).
 */
function gpx_ini_bytes(string $key): int
{
    $raw = trim((string) ini_get($key));

    if ($raw === '') {
        return 0;
    }

    $unit = strtolower(substr($raw, -1));
    $num  = (float) $raw;

    if ($unit === 'g') {
        return (int) ($num * 1024 * 1024 * 1024);
    }

    if ($unit === 'm') {
        return (int) ($num * 1024 * 1024);
    }

    if ($unit === 'k') {
        return (int) ($num * 1024);
    }

    return (int) $num;
}

/**
 * Efektivní maximum souboru = menší z MAX_UPLOAD_SIZE a limitů PHP
 * (upload_max_filesize / post_max_size), aby hláška odpovídala realitě.
 */
function gpx_effective_max_size(): int
{
    $limits = [MAX_UPLOAD_SIZE];

    foreach (['upload_max_filesize', 'post_max_size'] as $key) {
        $bytes = gpx_ini_bytes($key);

        if ($bytes > 0) {
            $limits[] = $bytes;
        }
    }

    return min($limits);
}

/**
 * Když je tělo requestu větší než post_max_size, PHP zahodí $_POST i $_FILES –
 * bez téhle kontroly by uživatel dostal matoucí „Chybí day_training_id“.
 */
function gpx_check_post_max_size(): void
{
    $length  = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
    $postMax = gpx_ini_bytes('post_max_size');

    if ($length > 0 && $postMax > 0 && $length > $postMax && !$_POST && !$_FILES) {
        json_err('Soubor je příliš velký (max ' . gpx_format_size(gpx_effective_max_size()) . ').', 400);
    }
}

/**
 * ASCII varianta názvu pro hlavičku Content-Disposition (fallback pro staré klienty).
 */
function gpx_ascii_filename(string $name): string
{
    $ascii = (string) preg_replace('/[^A-Za-z0-9._-]+/', '_', $name);
    $ascii = trim($ascii, '_');

    return $ascii === '' ? 'soubor.gpx' : $ascii;
}

// =================================================================
// POST – nahrání GPX
// =================================================================

/**
 * Uloží nahraný soubor na disk a zapíše ho do day_training_files.
 *
 * @return array<string, mixed> nový soubor
 */
function gpx_upload(int $userId): array
{
    gpx_check_post_max_size();

    $rawTrainingId = $_POST['day_training_id'] ?? null;

    if (!is_scalar($rawTrainingId) || !ctype_digit((string) $rawTrainingId) || (int) $rawTrainingId < 1) {
        json_err('Chybí platné day_training_id.', 400);
    }

    $dayTrainingId = (int) $rawTrainingId;

    gpx_require_training($dayTrainingId, $userId);

    if (!isset($_FILES['file']) || !is_array($_FILES['file'])) {
        json_err('Nebyl nahrán žádný soubor (pole „file“).', 400);
    }

    $upload = $_FILES['file'];
    $error  = (int) ($upload['error'] ?? UPLOAD_ERR_NO_FILE);

    if ($error === UPLOAD_ERR_INI_SIZE || $error === UPLOAD_ERR_FORM_SIZE) {
        json_err('Soubor je příliš velký (max ' . gpx_format_size(gpx_effective_max_size()) . ').', 400);
    }

    if ($error !== UPLOAD_ERR_OK) {
        json_err('Nahrání souboru selhalo (kód ' . $error . ').', 400);
    }

    $tmpPath = (string) ($upload['tmp_name'] ?? '');

    if ($tmpPath === '' || !is_uploaded_file($tmpPath)) {
        json_err('Nahrání souboru selhalo.', 400);
    }

    $size = @filesize($tmpPath);

    if ($size === false || $size <= 0) {
        json_err('Soubor je prázdný.', 400);
    }

    if ($size > MAX_UPLOAD_SIZE) {
        json_err('Soubor je příliš velký (max ' . gpx_format_size(gpx_effective_max_size()) . ').', 400);
    }

    $originalName = gpx_clean_filename((string) ($upload['name'] ?? ''));

    if (!gpx_type_allowed($tmpPath, $originalName)) {
        json_err('Nahrát lze jen GPX soubor (.gpx).', 400);
    }

    if (!is_dir(UPLOAD_DIR) && !@mkdir(UPLOAD_DIR, 0775, true) && !is_dir(UPLOAD_DIR)) {
        json_err('Chybí složka pro nahrávání (uploads/gpx).', 500);
    }

    $storedName = bin2hex(random_bytes(16)) . '.' . GPX_EXTENSION;
    $target     = UPLOAD_DIR . $storedName;

    if (!move_uploaded_file($tmpPath, $target)) {
        json_err('Soubor se nepodařilo uložit na server.', 500);
    }

    @chmod($target, 0644);

    try {
        $stmt = db()->prepare(
            'INSERT INTO day_training_files (day_training_id, filename, path, size, uploaded_at)
             VALUES (:did, :name, :path, :size, NOW())'
        );

        $stmt->execute([
            'did'  => $dayTrainingId,
            'name' => $originalName,
            'path' => $storedName,
            'size' => (int) $size,
        ]);

        $fileId = (int) db()->lastInsertId();
    } catch (Throwable $e) {
        // když zápis do DB neprojde, na disku nezůstane osiřelý soubor
        @unlink($target);

        throw $e;
    }

    $row = gpx_fetch_file($fileId, $userId);

    if ($row === null) {
        json_err('Soubor se nepodařilo uložit.', 500);
    }

    return gpx_map_file($row);
}

// =================================================================
// DELETE – smazání souboru
// =================================================================

/**
 * Smaže soubor z disku i z DB.
 *
 * @return array<string, mixed>
 */
function gpx_delete(int $fileId, int $userId): array
{
    $row = gpx_fetch_file($fileId, $userId);

    if ($row === null) {
        json_err('Soubor nenalezen.', 404);
    }

    $path = gpx_disk_path((string) $row['path']);

    if ($path !== null && is_file($path)) {
        @unlink($path);
    }

    $stmt = db()->prepare('DELETE FROM day_training_files WHERE id = :id');
    $stmt->execute(['id' => $fileId]);

    return ['deleted' => 1, 'file_id' => $fileId];
}

// =================================================================
// GET – stažení souboru
// =================================================================

/**
 * Pošle soubor jako přílohu (původní název, UTF-8 i ASCII varianta).
 */
function gpx_download(int $fileId, int $userId): void
{
    $row = gpx_fetch_file($fileId, $userId);

    if ($row === null) {
        json_err('Soubor nenalezen.', 404);
    }

    $path = gpx_disk_path((string) $row['path']);

    if ($path === null || !is_file($path)) {
        json_err('Soubor na disku chybí.', 404);
    }

    $name = (string) $row['filename'];
    $size = (int) @filesize($path);

    while (ob_get_level() > 0) {
        ob_end_clean();
    }

    http_response_code(200);
    header('Content-Type: application/gpx+xml; charset=utf-8');
    header('Content-Length: ' . $size);
    header(
        'Content-Disposition: attachment; filename="' . gpx_ascii_filename($name) . '"; '
        . "filename*=UTF-8''" . rawurlencode($name)
    );
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: private, max-age=0, must-revalidate');

    readfile($path);
    exit;
}

// =================================================================
// Router
// =================================================================

require_method('GET', 'POST', 'DELETE');

$userId = current_user_id();

switch (strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'))) {
    // -------------------------------------------------------------
    // GET – stažení GPX (odpověď je soubor, ne JSON)
    // -------------------------------------------------------------
    case 'GET':
        gpx_download(gpx_require_file_id(), $userId);
        break;

    // -------------------------------------------------------------
    // POST – nahrání GPX (multipart)
    // -------------------------------------------------------------
    case 'POST':
        check_csrf();

        json_ok(['file' => gpx_upload($userId)]);
        break;

    // -------------------------------------------------------------
    // DELETE – smazání GPX z disku i z DB
    // -------------------------------------------------------------
    case 'DELETE':
        check_csrf();

        json_ok(gpx_delete(gpx_require_file_id(), $userId));
        break;
}

