-- =============================================================
--  Dieta (modul jídelníčku) – integrace aplikace „Hubnu!“ (_DIETA)
--  MySQL / MariaDB, InnoDB, utf8mb4
--
--  Tabulky jsou v DB tréninkového deníku a uživatele berou z users
--  (user_id -> users.id); vlastní tabulka uživatelů se nezakládá.
--  Názvy tabulek jsou oproti původní dietní DB (knoppcz02) s prefixem
--  `diet_`: jidlo -> diet_foods, pohyb -> diet_activities,
--  den -> diet_entries, vaha -> diet_weights. Původní sloupec `usr`
--  je `user_id`.
--
--  Skript je idempotentní (IF NOT EXISTS) – dá se pustit i víckrát.
--
--  Data z původní dietní DB (potraviny + aktivity uživatele 1) přenáší
--  sql/diet_import.sql (idempotentní, pouští se až po téhle migraci).
-- =============================================================

SET NAMES utf8mb4;

-- -------------------------------------------------------------
-- 1) diet_foods ... číselník potravin (kcal a makra na porci)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS diet_foods (
    id         INT NOT NULL AUTO_INCREMENT,
    user_id    INT NOT NULL,
    name       VARCHAR(120) NOT NULL,
    kcal       INT NOT NULL DEFAULT 0,          -- kcal na 1 porci
    protein    INT NOT NULL DEFAULT 0,          -- g bílkovin
    carbs      INT NOT NULL DEFAULT 0,          -- g sacharidů
    sugar      INT NOT NULL DEFAULT 0,          -- g cukrů
    fat        INT NOT NULL DEFAULT 0,          -- g tuků
    fatty      INT NOT NULL DEFAULT 0,          -- g mastných kyselin
    fav        TINYINT NOT NULL DEFAULT 0,      -- oblíbené (nahoře v nabídce)
    created_at DATETIME DEFAULT NULL,
    updated_at DATETIME DEFAULT NULL,
    PRIMARY KEY (id),
    KEY idx_diet_foods_user (user_id, name),
    CONSTRAINT fk_diet_foods_user
        FOREIGN KEY (user_id) REFERENCES users (id)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- 2) diet_activities ... číselník pohybových aktivit (kcal za hodinu)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS diet_activities (
    id         INT NOT NULL AUTO_INCREMENT,
    user_id    INT NOT NULL,
    name       VARCHAR(120) NOT NULL,
    kcal       INT NOT NULL DEFAULT 0,          -- kcal za hodinu
    created_at DATETIME DEFAULT NULL,
    updated_at DATETIME DEFAULT NULL,
    PRIMARY KEY (id),
    KEY idx_diet_activities_user (user_id, name),
    CONSTRAINT fk_diet_activities_user
        FOREIGN KEY (user_id) REFERENCES users (id)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- 3) diet_entries ... zápisy příjmu a výdeje (původní tabulka `den`)
--    Příjem = kladné kcal, výdej = záporné kcal (stejné pravidlo jako
--    v původní aplikaci). food_id / activity_id jsou jen čísla bez FK –
--    smazaná potravina nesmí vzít s sebou historii zápisů.
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS diet_entries (
    id          INT NOT NULL AUTO_INCREMENT,
    user_id     INT NOT NULL,
    entry_at    DATETIME NOT NULL,              -- datum a čas zápisu
    food_id     INT DEFAULT NULL,               -- odkaz na diet_foods (příjem)
    activity_id INT DEFAULT NULL,               -- odkaz na diet_activities (výdej)
    name        VARCHAR(120) NOT NULL,          -- název v okamžiku zápisu
    kcal        INT NOT NULL DEFAULT 0,         -- + příjem / − výdej
    protein     INT NOT NULL DEFAULT 0,         -- makra jen u příjmu
    carbs       INT NOT NULL DEFAULT 0,
    sugar       INT NOT NULL DEFAULT 0,
    fat         INT NOT NULL DEFAULT 0,
    fatty       INT NOT NULL DEFAULT 0,
    hours       DOUBLE DEFAULT NULL,            -- doba výdeje v hodinách
    meal        INT NOT NULL DEFAULT 0,         -- zařazení: 1–5 jídlo, 10–11 pohyb
    PRIMARY KEY (id),
    KEY idx_diet_entries_user_at (user_id, entry_at),
    CONSTRAINT fk_diet_entries_user
        FOREIGN KEY (user_id) REFERENCES users (id)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- 4) diet_weights ... vážení (jeden záznam na den)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS diet_weights (
    id         INT NOT NULL AUTO_INCREMENT,
    user_id    INT NOT NULL,
    weighed_on DATE NOT NULL,
    weight_kg  DOUBLE NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_diet_weights_user_day (user_id, weighed_on),
    CONSTRAINT fk_diet_weights_user
        FOREIGN KEY (user_id) REFERENCES users (id)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
