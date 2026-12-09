-- =============================================================
--  Tréninkové plány - seed data (číselník sportů)
--  Spustit po schema.sql. Lze pustit opakovaně (idempotentní).
-- =============================================================

SET NAMES utf8mb4;

INSERT INTO sport_types (code, name, icon, sort) VALUES
    ('beh',           'Běh',           'bi-person-walking',  10),
    ('cyklistika',    'Cyklistika',    'bi-bicycle',         15),
    ('plavani',       'Plavání',       'bi-water',           20),
    ('posilovani',    'Posilování',    'bi-lightning-charge', 30),
    ('kardio',        'Kardio',        'bi-heart-pulse',     40),
    ('chuze',         'Chůze',         'bi-person-walk',     50),
    ('nordicwalking', 'Nordic walking', 'bi-person-arms-up',  60)
ON DUPLICATE KEY UPDATE
    name = VALUES(name),
    icon = VALUES(icon),
    sort = VALUES(sort);
