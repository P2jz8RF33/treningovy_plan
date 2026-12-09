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
// Sportovní metriky
// ------------------------------------------------------------------
// Maximální tepová frekvence pro výpočet HR zón v ActivityParseru
// (fáze 3 – natvrdo; časem se přesune do uživatelského nastavení)
define('HR_MAX', 180);
