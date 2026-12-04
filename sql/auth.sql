-- =============================================================
--  Tréninkové plány - autentizace (FÁZE A)
--  Vytvoří tabulku users. Nic nemaže, nic nedropuje!
--
--  POZOR: nespouštěj znovu schema.sql - jen tahle migrace.
--  Po spuštění:  php setup_admin.php  (vytvoří vzorového uživatele id=1)
--
--  Proč zrovna id=1: všechna stávající data (training_units, trainings,
--  plans, day_trainings) mají user_id = 1. Kdyby vzorový uživatel dostal
--  jiné id, data by se osiřela.
--
--  Skript je idempotentní (IF NOT EXISTS) - dá se pustit i víckrát.
-- =============================================================

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS users (
    id            INT NOT NULL AUTO_INCREMENT,
    username      VARCHAR(50) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,           -- password_hash(..., PASSWORD_DEFAULT)
    is_active     TINYINT NOT NULL DEFAULT 1,      -- 0 = účet zablokován (nepřihlásí se)
    created_at    DATETIME DEFAULT NULL,
    updated_at    DATETIME DEFAULT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_users_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
