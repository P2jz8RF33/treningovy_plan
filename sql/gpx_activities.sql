-- =============================================================
--  GPX/TCX aktivity – VLASTNÍ tabulka mimo plánovač (fáze 4)
--
--  Spustit po schema.sql a gpx_alias.sql (např. v Admineru).
--  Skript je idempotentní (IF NOT EXISTS) – dá se pustit i víckrát.
--
--  Proč samostatná tabulka: GPX/TCX import se do plánovače nijak
--  nepropisuje. Žádné FK na day_trainings / day_training_items –
--  aktivita z hodinek je jen záznam v „GPX datech“, plán o ní neví.
--
--  Sloupce odpovídají tomu, co vrací ActivityParser (summary
--  statistiky). raw_analysis_json drží celý výstup parseru
--  (ANALYSIS_VERSION, sport, zóny, splity, lapy) – BEZ trackpointů.
--  Body trasy pro mapu jsou od fáze 23 ve vlastní tabulce
--  gpx_activity_points (sql/gpx_activity_points.sql) – sem se neukládají,
--  aby seznam aktivit netahal tisíce bodů.
--
--  Kadence (avg_cadence) je schválně jeden obecný údaj bez jednotky:
--  podle sportu znamená kroky/min (běh, chůze) nebo záběry/min
--  (plavání, veslování). Uživatel to pozná z typu aktivity, proto
--  se nikde nefixuje význam ani „ot/min“.
-- =============================================================

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS gpx_activities (
    id                INT NOT NULL AUTO_INCREMENT,
    user_id           INT NOT NULL,
    activity_date     DATE NOT NULL,                 -- den pro kalendář GPX dat
    started_at        DATETIME DEFAULT NULL,         -- přesný začátek (pokud ho soubor má)
    ended_at          DATETIME DEFAULT NULL,         -- dopočítá se začátek + čas
    activity_name     VARCHAR(100) DEFAULT NULL,     -- název z GPX/TCX (např. „Ranní běh“)
    sport_type_id     INT DEFAULT NULL,              -- mapování na číselník (bez FK – snapshot)
    sport_raw         VARCHAR(50) DEFAULT NULL,      -- co bylo v souboru (Running, Other…)
    sport_hint        VARCHAR(50) DEFAULT NULL,      -- odhad z tvaru dat (Walking, Rowing…)
    duration_s        INT NOT NULL DEFAULT 0,        -- celkový čas
    moving_time_s     INT DEFAULT NULL,              -- aktivní čas (bez stání)
    stopped_time_s    INT DEFAULT NULL,              -- duration_s - moving_time_s
    distance_m        INT DEFAULT NULL,
    avg_speed_mps     DECIMAL(7,3) DEFAULT NULL,     -- m/s (kvůli přesnosti, klient ukazuje km/h)
    max_speed_mps     DECIMAL(7,3) DEFAULT NULL,
    avg_hr            SMALLINT DEFAULT NULL,
    max_hr            SMALLINT DEFAULT NULL,
    hr1_s             INT DEFAULT NULL,              -- čas v zóně Z1 v sekundách
    hr2_s             INT DEFAULT NULL,              -- meze a názvy zón: config.php → HR_ZONES
    hr3_s             INT DEFAULT NULL,              -- (NULL = aktivita bez HR dat)
    hr4_s             INT DEFAULT NULL,
    hr5_s             INT DEFAULT NULL,
    avg_cadence       SMALLINT DEFAULT NULL,         -- kroky/min nebo záběry/min podle sportu
    calories          INT DEFAULT NULL,
    steps             INT DEFAULT NULL,              -- kroky (běh/chůze) i záběry (plavání/veslování)
    elevation_gain_m  INT DEFAULT NULL,
    elevation_loss_m  INT DEFAULT NULL,
    avg_power_w       SMALLINT DEFAULT NULL,
    max_power_w       SMALLINT DEFAULT NULL,
    analysis_version  SMALLINT DEFAULT NULL,         -- verze raw_analysis_json (ActivityParser::ANALYSIS_VERSION)
    raw_analysis_json LONGTEXT DEFAULT NULL,         -- kompletní summary JSON (bez trackpointů)
    is_deleted        TINYINT NOT NULL DEFAULT 0,
    created_at        DATETIME DEFAULT NULL,
    updated_at        DATETIME DEFAULT NULL,
    PRIMARY KEY (id),
    KEY idx_gpx_activities_user_date (user_id, is_deleted, activity_date),
    KEY idx_gpx_activities_sport (sport_type_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Doplnění sloupců do už existující tabulky (starší databáze).
-- Na nové instalaci (tabulka výše je vytvořená) se nic neděje – sloupce už jsou.
-- ALTER TABLE gpx_activities
--     ADD COLUMN hr1_s INT DEFAULT NULL AFTER max_hr,
--     ADD COLUMN hr2_s INT DEFAULT NULL AFTER hr1_s,
--     ADD COLUMN hr3_s INT DEFAULT NULL AFTER hr2_s,
--     ADD COLUMN hr4_s INT DEFAULT NULL AFTER hr3_s,
--     ADD COLUMN hr5_s INT DEFAULT NULL AFTER hr4_s;

-- Kontrola po spuštění
SELECT id, user_id, activity_date, sport_type_id, duration_s, distance_m, avg_cadence,
       hr1_s, hr2_s, hr3_s, hr4_s, hr5_s
  FROM gpx_activities
 ORDER BY activity_date DESC
 LIMIT 20;
