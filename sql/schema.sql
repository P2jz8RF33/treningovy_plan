-- =============================================================
--  Tréninkové plány - databázové schéma
--  MySQL / MariaDB, InnoDB, utf8mb4
--  Spustit jako první, potom seed.sql
--
--  Navazující migrace (až po tomhle skriptu):
--    sql/auth.sql            - tabulka users (přihlášení)
--    sql/gpx_alias.sql       - aliasy sportů z GPX/TCX
--    sql/gpx_activities.sql  - gpx_activities (aktivity z hodinek,
--                              vlastní tabulka mimo plánovač)
--    sql/gpx_activity_points.sql - body tras GPX aktivit (mapy, fáze 23)
-- =============================================================

SET NAMES utf8mb4;

-- -------------------------------------------------------------
-- 1) sport_types ... číselník sportů (bez user_id, sdílený)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sport_types (
    id          INT NOT NULL AUTO_INCREMENT,
    code        VARCHAR(30) NOT NULL,
    name        VARCHAR(50) NOT NULL,
    icon        VARCHAR(50) DEFAULT NULL,          -- bootstrap icon class, např. "bi-bicycle"
    gpx_alias   VARCHAR(255) DEFAULT NULL,         -- aliasy z GPX/TCX oddělené |, např. "Biking|Cycling"
    sort        INT NOT NULL DEFAULT 0,
    PRIMARY KEY (id),
    UNIQUE KEY uq_sport_types_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- 2) training_units ... knihovna tréninkových jednotek
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS training_units (
    id            INT NOT NULL AUTO_INCREMENT,
    user_id       INT NOT NULL,
    sport_type_id INT DEFAULT NULL,
    name          VARCHAR(100) NOT NULL,
    distance_m    INT DEFAULT NULL,
    time_s        INT DEFAULT NULL,
    note          VARCHAR(255) DEFAULT NULL,
    is_deleted    TINYINT NOT NULL DEFAULT 0,
    created_at    DATETIME DEFAULT NULL,
    updated_at    DATETIME DEFAULT NULL,
    PRIMARY KEY (id),
    KEY idx_units_user_deleted (user_id, is_deleted),
    KEY idx_units_sport_type (sport_type_id),
    CONSTRAINT fk_units_sport_type
        FOREIGN KEY (sport_type_id) REFERENCES sport_types (id)
        ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- 3) trainings ... šablony tréninků (např. "posilovna")
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS trainings (
    id          INT NOT NULL AUTO_INCREMENT,
    user_id     INT NOT NULL,
    name        VARCHAR(100) NOT NULL,
    description TEXT DEFAULT NULL,
    is_deleted  TINYINT NOT NULL DEFAULT 0,
    created_at  DATETIME DEFAULT NULL,
    updated_at  DATETIME DEFAULT NULL,
    PRIMARY KEY (id),
    KEY idx_trainings_user_deleted (user_id, is_deleted)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- 4) training_items ... vazba šablona -> jednotka (jen vazby, lze mazat natvrdo)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS training_items (
    id               INT NOT NULL AUTO_INCREMENT,
    training_id      INT NOT NULL,
    training_unit_id INT NOT NULL,
    sort_order       INT NOT NULL DEFAULT 0,
    PRIMARY KEY (id),
    KEY idx_training_items_training (training_id, sort_order),
    KEY idx_training_items_unit (training_unit_id),
    CONSTRAINT fk_training_items_training
        FOREIGN KEY (training_id) REFERENCES trainings (id)
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_training_items_unit
        FOREIGN KEY (training_unit_id) REFERENCES training_units (id)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- 5) plans ... plány (období od-do)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS plans (
    id         INT NOT NULL AUTO_INCREMENT,
    user_id    INT NOT NULL,
    name       VARCHAR(100) NOT NULL,
    date_from  DATE NOT NULL,
    date_to    DATE NOT NULL,
    is_default TINYINT NOT NULL DEFAULT 0,
    is_deleted TINYINT NOT NULL DEFAULT 0,
    created_at DATETIME DEFAULT NULL,
    updated_at DATETIME DEFAULT NULL,
    PRIMARY KEY (id),
    KEY idx_plans_user_deleted (user_id, is_deleted),
    KEY idx_plans_dates (date_from, date_to)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- 6) plan_days ... jednotlivé dny plánu (generuje se z date_from..date_to)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS plan_days (
    id      INT NOT NULL AUTO_INCREMENT,
    plan_id INT NOT NULL,
    date    DATE NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_plan_days_plan_date (plan_id, date),
    CONSTRAINT fk_plan_days_plan
        FOREIGN KEY (plan_id) REFERENCES plans (id)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- 7) day_trainings ... denní tréninky (KOPIE šablony, bez FK na šablonu)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS day_trainings (
    id              INT NOT NULL AUTO_INCREMENT,
    plan_day_id     INT NOT NULL,
    user_id         INT NOT NULL,
    name            VARCHAR(100) NOT NULL,
    series_id       CHAR(36) DEFAULT NULL,          -- UUID série, NULL = není v sérii
    series_position INT DEFAULT NULL,
    series_length   INT DEFAULT NULL,
    is_completed    TINYINT NOT NULL DEFAULT 0,
    completed_at    DATETIME DEFAULT NULL,
    sort_order      INT NOT NULL DEFAULT 0,
    is_deleted      TINYINT NOT NULL DEFAULT 0,
    created_at      DATETIME DEFAULT NULL,
    updated_at      DATETIME DEFAULT NULL,
    PRIMARY KEY (id),
    KEY idx_day_trainings_plan_day (plan_day_id, is_deleted),
    KEY idx_day_trainings_series (series_id),
    CONSTRAINT fk_day_trainings_plan_day
        FOREIGN KEY (plan_day_id) REFERENCES plan_days (id)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- 8) day_training_items ... SNAPSHOT položek denního tréninku
--    POZOR: žádné FK na training_units ani trainings!
--    sport_type_id je jen číslo (kvůli smazání sportu v číselníku neztratíme info)
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS day_training_items (
    id              INT NOT NULL AUTO_INCREMENT,
    day_training_id INT NOT NULL,
    sort_order      INT NOT NULL DEFAULT 0,
    sport_type_id   INT DEFAULT NULL,
    name            VARCHAR(100) DEFAULT NULL,
    distance_m      INT DEFAULT NULL,
    time_s          INT DEFAULT NULL,
    note            VARCHAR(255) DEFAULT NULL,
    PRIMARY KEY (id),
    KEY idx_day_training_items_day_training (day_training_id, sort_order),
    KEY idx_day_training_items_sport (sport_type_id),
    CONSTRAINT fk_day_training_items_day_training
        FOREIGN KEY (day_training_id) REFERENCES day_trainings (id)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -------------------------------------------------------------
-- 9) day_training_files ... nahrané GPX soubory denního tréninku
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS day_training_files (
    id              INT NOT NULL AUTO_INCREMENT,
    day_training_id INT NOT NULL,
    filename        VARCHAR(255) NOT NULL,          -- původní název pro uživatele
    path            VARCHAR(500) NOT NULL,          -- náhodný název na disku
    size            INT NOT NULL DEFAULT 0,
    uploaded_at     DATETIME DEFAULT NULL,
    PRIMARY KEY (id),
    KEY idx_day_training_files_day_training (day_training_id),
    CONSTRAINT fk_day_training_files_day_training
        FOREIGN KEY (day_training_id) REFERENCES day_trainings (id)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
