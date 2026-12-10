<?php
/**
 * API – parsování GPX/TCX pro modal „Nová aktivita“ (fáze 4).
 *
 * POST (multipart/form-data: file = GPX/TCX soubor)
 *   - CSRF se posílá v hlavičce X-CSRF-Token (modal ji nastavuje u fetch),
 *     jako záloha se přijme i pole csrf_token v těle multipartu.
 *   - Soubor se jen přečte a zparsuje (ActivityParser::parse()) – NIKAM se
 *     neukládá, cesta na disku se klientovi neposílá. Dočasný soubor po
 *     requestu smaže PHP samo (tmp_name), takže po nás nezůstane nic.
 *   - Odpověď: { ok: true, data: { data: <summary parseru>, filename: "…" } }
 *     `data` obsahuje stejné klíče jako ukládání (gpx_activities):
 *     activity_date, activity_type_code, duration_s, distance_m, avg_hr, …
 *     a `track_points` = body trasy pro mapu ([lat, lon, ele]), které modal
 *     hned vykreslí a při uložení je pošle do gpx_activity_points (fáze 23).
 *
 * Chyby parseru i validace souboru jdou jako 400 s hláškou
 * „Soubor se nepodařilo přečíst: …“ – modal je zobrazí jako alert a uživatel
 * může data vyplnit ručně.
 *
 * Ostatní metody = 405 (endpoint jen přijímá soubor).
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/../lib/ActivityParser.php';

/** Povolené přípony (GPX, TCX; .xml bereme kvůli exportům z jiných aplikací). */
const PARSE_EXTENSIONS = ['gpx', 'tcx', 'xml'];

/** MIME typy, které se u GPX/TCX reálně objevují (finfo podle obsahu). */
const PARSE_MIME_TYPES = [
    'application/gpx+xml',
    'application/vnd.garmin.tcx+xml',
    'application/xml',
    'text/xml',
    'text/plain',
    'application/octet-stream',
];

// =================================================================
// Pomocné funkce
// =================================================================

/**
 * Velikost z php.ini („2M“, „8M“, „512K“) v bajtech (0 = limit není).
 */
function parse_ini_bytes(string $key): int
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
function parse_effective_max_size(): int
{
    $limits = [MAX_UPLOAD_SIZE];

    foreach (['upload_max_filesize', 'post_max_size'] as $key) {
        $bytes = parse_ini_bytes($key);

        if ($bytes > 0) {
            $limits[] = $bytes;
        }
    }

    return min($limits);
}

/** Velikost pro hlášky („10 MB“). */
function parse_format_size(int $bytes): string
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
 * Když je tělo requestu větší než post_max_size, PHP zahodí $_POST i $_FILES –
 * bez téhle kontroly by uživatel dostal matoucí „Nebyl nahrán žádný soubor“.
 */
function parse_check_post_max_size(): void
{
    $length  = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
    $postMax = parse_ini_bytes('post_max_size');

    if ($length > 0 && $postMax > 0 && $length > $postMax && !$_POST && !$_FILES) {
        json_err('Soubor je příliš velký (max ' . parse_format_size(parse_effective_max_size()) . ').', 400);
    }
}

/** MIME typu souboru (null = finfo není k dispozici). */
function parse_detect_mime(string $path): ?string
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

/** Vypadá obsah jako GPX/TCX? (kvůli souborům, které finfo vidí jako text/plain) */
function parse_looks_supported(string $path): bool
{
    $head = @file_get_contents($path, false, null, 0, 4096);

    if (!is_string($head) || $head === '') {
        return false;
    }

    return stripos($head, '<gpx') !== false
        || stripos($head, 'TrainingCenterDatabase') !== false;
}

/**
 * Povolený typ? Přípona musí být .gpx/.tcx/.xml a obsah musí vypadat jako
 * GPX nebo TCX (MIME bývá u exportů nepřesné, proto rozhoduje i obsah).
 */
function parse_type_allowed(string $tmpPath, string $originalName): bool
{
    $extension = strtolower((string) pathinfo($originalName, PATHINFO_EXTENSION));

    if (!in_array($extension, PARSE_EXTENSIONS, true)) {
        return false;
    }

    // obsah rozhoduje vždycky – přejmenovaný .txt na .gpx neprojde
    if (!parse_looks_supported($tmpPath)) {
        return false;
    }

    $mime = parse_detect_mime($tmpPath);

    // finfo není k dispozici / vrátí obecný text – obsah už jsme ověřili
    if ($mime === null) {
        return true;
    }

    return in_array($mime, PARSE_MIME_TYPES, true) || parse_looks_supported($tmpPath);
}

/** Původní název: bez cest, bez řídících znaků, max. 255 znaků. */
function parse_clean_filename(string $name): string
{
    $name = basename(str_replace('\\', '/', $name));
    $name = (string) preg_replace('/[\x00-\x1F\x7F]/u', '', $name);
    $name = trim($name);

    if ($name === '' || $name === '.' || $name === '..') {
        return 'aktivita';
    }

    return function_exists('mb_substr') ? mb_substr($name, 0, 255, 'UTF-8') : substr($name, 0, 255);
}

// =================================================================
// POST – zpracování souboru
// =================================================================

/**
 * Připraví data parseru pro JSON: DateTimeImmutable -> string, warnings = pole.
 *
 * @param array<string, mixed> $parsed
 * @return array<string, mixed>
 */
function parse_normalize(array $parsed): array
{
    if (isset($parsed['started_at']) && $parsed['started_at'] instanceof DateTimeInterface) {
        $parsed['started_at'] = $parsed['started_at']->format('Y-m-d H:i:s');
    }

    if (!isset($parsed['warnings']) || !is_array($parsed['warnings'])) {
        $parsed['warnings'] = [];
    }

    return $parsed;
}

/**
 * Zpracuje nahraný soubor: validace -> ActivityParser::parse().
 * Soubor se nikam neukládá – jen se přečte dočasný soubor od PHP.
 *
 * @return array{data: array<string, mixed>, filename: string}
 */
function parse_upload(): array
{
    parse_check_post_max_size();

    if (!isset($_FILES['file']) || !is_array($_FILES['file'])) {
        json_err('Nebyl nahrán žádný soubor (pole „file“).', 400);
    }

    $upload = $_FILES['file'];
    $error  = (int) ($upload['error'] ?? UPLOAD_ERR_NO_FILE);

    if ($error === UPLOAD_ERR_INI_SIZE || $error === UPLOAD_ERR_FORM_SIZE) {
        json_err('Soubor je příliš velký (max ' . parse_format_size(parse_effective_max_size()) . ').', 400);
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

    if ($size > parse_effective_max_size()) {
        json_err('Soubor je příliš velký (max ' . parse_format_size(parse_effective_max_size()) . ').', 400);
    }

    $filename = parse_clean_filename((string) ($upload['name'] ?? ''));

    if (!parse_type_allowed($tmpPath, $filename)) {
        json_err('Nahrát lze jen GPX nebo TCX soubor (.gpx, .tcx, .xml).', 400);
    }

    try {
        $parsed = ActivityParser::parse($tmpPath);
    } catch (RuntimeException $e) {
        json_err('Soubor se nepodařilo přečíst: ' . $e->getMessage(), 400);
    } catch (Throwable $e) {
        // cokoli nečekaného = soubor se nepodařilo zpracovat (ne 500 s hláškou
        // o SQL – modal má ukázat rozumnou hlášku a nechat uživatele vyplnit ručně)
        json_err('Soubor se nepodařilo přečíst: ' . $e->getMessage(), 400);
    }

    return [
        'data'     => parse_normalize($parsed),
        'filename' => $filename,
    ];
}

// =================================================================
// Router
// =================================================================

require_method('POST');
check_csrf();

json_ok(parse_upload());
