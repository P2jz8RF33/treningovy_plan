<?php
/**
 * Konfigurace aplikace "Tréninkové plány".
 * Jediné místo, kde se mění připojení k DB a cesty.
 *
 * POZOR: tento soubor obsahuje credentials -> nedává se do gitu s reálným heslem.
 */

declare(strict_types=1);

// ------------------------------------------------------------------
// Databáze
// ------------------------------------------------------------------
define('DB_HOST', '127.0.0.1');
define('DB_NAME', 'knoppcz10');
define('DB_USER', 'knoppcz011');
define('DB_PASS', 'U9h7TbxJ');
define('DB_CHARSET', 'utf8mb4');

// ------------------------------------------------------------------
// Cesty a URL
// ------------------------------------------------------------------
// Fyzická cesta na disku, kam padají nahrané GPX soubory (končí lomítkem!)
define('UPLOAD_DIR', __DIR__ . '/../uploads/gpx/');

// Základ URL aplikace - prázdné = relativní (app běží v rootu domény)
define('BASE_URL', '');

// Maximální velikost nahrávaného souboru (10 MB)
define('MAX_UPLOAD_SIZE', 10 * 1024 * 1024);

// ------------------------------------------------------------------
// Sportovní metriky – tepové zóny
// ------------------------------------------------------------------
// Maximální tepová frekvence. Je to jen orientační údaj o uživateli
// (ukládá se do raw_analysis_json jako hr_max_set) – meze zón se
// nastavují níže v HR_ZONES, ne procenty z tohoto čísla.
define('HR_MAX', 170);

// ------------------------------------------------------------------
// Dieta (modul jídelníčku, integrace „Hubnu!“ z _DIETA)
// ------------------------------------------------------------------
// Referenční linka v grafu Příjem a výdej (kcal) a cílová váha (kg).
define('DIET_DAILY_TARGET', 2150);
define('DIET_WEIGHT_TARGET', 100);

// Meze HR zón v bpm – VŠECHNO NA JEDNOM MÍSTĚ.
//
// Každá zóna má jen horní mez `to`; dolní mez se bere z předchozí zóny.
// `to` je mez OTEVŘENÁ (hodnota už patří do další zóny):
//   Z1 do 101 bpm | Z2 102–118 | Z3 119–135 | Z4 136–152 | Z5 153 a výš
//
// První zóna je otevřená dolů (cokoli pod 102 bpm = zahřátí), poslední
// nahoru (cokoli nad 153 bpm = maximum). Meze musí růst, poslední zóna
// má `to` = null. Tabulku čte ActivityParser (výpočet zón) i formulář
// „Nová aktivita“ (popisky polí), takže se zóny mění jen tady.
const HR_ZONES = [
    ['key' => 'z1', 'name' => 'zahřátí',   'to' => 102],    // do 101 bpm
    ['key' => 'z2', 'name' => 'lehká',     'to' => 119],    // 102–118 bpm
    ['key' => 'z3', 'name' => 'aerobní',   'to' => 136],    // 119–135 bpm
    ['key' => 'z4', 'name' => 'prahová',   'to' => 153],    // 136–152 bpm
    ['key' => 'z5', 'name' => 'maximální', 'to' => null],   // 153 bpm a výš
];
