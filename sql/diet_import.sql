-- =============================================================
--  Dieta – import potravin a aktivit z původní aplikace „Hubnu!“
-- =============================================================
-- Zdroj: _DIETA/_DB/knoppcz02.sql (původní dietní DB, uživatel usr = 1)
-- Cíl:   tabulky diet_foods a diet_activities v DB tréninkového deníku
--        (sql/diet.sql), uživatel user_id = 1 (users.id v deníku).
--
-- Mapování sloupců:
--   jidlo: jmeno -> name, kal -> kcal, bilkoviny -> protein, sacharidy -> carbs,
--          cukry -> sugar, tuky -> fat, mastne -> fatty, fav -> fav (0/1)
--   pohyb: jmeno -> name, kal -> kcal (kcal za hodinu)
--   usr (vždy 1) -> user_id = 1
--
-- Přenáší se jen číselníky (potraviny a aktivity) – zápisy (den) a váha (vaha) ne.
-- Skript je idempotentní: řádek se vloží jen když stejný ještě neexistuje
-- (user_id + název + hodnoty), takže se dá pustit i víckrát.
-- Předpoklad: už proběhla migrace sql/diet.sql a existuje uživatel id = 1.
--
-- Počet řádků: potraviny 175, aktivity 20.
-- =============================================================

SET NAMES utf8mb4;

-- -------------------------------------------------------------
-- Potraviny (175 řádků, původní tabulka `jidlo`)
-- -------------------------------------------------------------

INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'Babovka', 359, 8, 60, 13, 13, 3, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'Babovka' AND kcal = 359 AND protein = 8 AND carbs = 60 AND sugar = 13 AND fat = 13 AND fatty = 3);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'Sunkovy chlebicek', 215, 6, 23, 1, 12, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'Sunkovy chlebicek' AND kcal = 215 AND protein = 6 AND carbs = 23 AND sugar = 1 AND fat = 12 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'sunka', 191, 20, 3, 2, 6, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'sunka' AND kcal = 191 AND protein = 20 AND carbs = 3 AND sugar = 2 AND fat = 6 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'toustovy chleba tmavy', 67, 3, 13, 1, 1, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'toustovy chleba tmavy' AND kcal = 67 AND protein = 3 AND carbs = 13 AND sugar = 1 AND fat = 1 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'pomazankove maslo', 36, 1, 2, 1, 4, 2, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'pomazankove maslo' AND kcal = 36 AND protein = 1 AND carbs = 2 AND sugar = 1 AND fat = 4 AND fatty = 2);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'mleko 250', 120, 9, 13, 12, 4, 3, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'mleko 250' AND kcal = 120 AND protein = 9 AND carbs = 13 AND sugar = 12 AND fat = 4 AND fatty = 3);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'mleko krabice', 476, 34, 49, 47, 15, 9, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'mleko krabice' AND kcal = 476 AND protein = 34 AND carbs = 49 AND sugar = 47 AND fat = 15 AND fatty = 9);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'kava velky hrnek', 163, 6, 10, 9, 3, 0, 1, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'kava velky hrnek' AND kcal = 163 AND protein = 6 AND carbs = 10 AND sugar = 9 AND fat = 3 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'eidam 50g', 131, 15, 1, 1, 8, 6, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'eidam 50g' AND kcal = 131 AND protein = 15 AND carbs = 1 AND sugar = 1 AND fat = 8 AND fatty = 6);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'sunkovy chlebicek', 179, 6, 23, 0, 10, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'sunkovy chlebicek' AND kcal = 179 AND protein = 6 AND carbs = 23 AND sugar = 0 AND fat = 10 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'sunka schwarzwald', 251, 26, 1, 0, 15, 7, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'sunka schwarzwald' AND kcal = 251 AND protein = 26 AND carbs = 1 AND sugar = 0 AND fat = 15 AND fatty = 7);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'quiche', 478, 17, 38, 0, 38, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'quiche' AND kcal = 478 AND protein = 17 AND carbs = 38 AND sugar = 0 AND fat = 38 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'cokolada horka', 143, 2, 8, 7, 11, 7, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'cokolada horka' AND kcal = 143 AND protein = 2 AND carbs = 8 AND sugar = 7 AND fat = 11 AND fatty = 7);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'kava latte', 131, 9, 13, 13, 4, 2, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'kava latte' AND kcal = 131 AND protein = 9 AND carbs = 13 AND sugar = 13 AND fat = 4 AND fatty = 2);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'rybi prsty', 179, 12, 15, 2, 8, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'rybi prsty' AND kcal = 179 AND protein = 12 AND carbs = 15 AND sugar = 2 AND fat = 8 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'kukurice solena', 110, 2, 18, 0, 5, 2, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'kukurice solena' AND kcal = 110 AND protein = 2 AND carbs = 18 AND sugar = 0 AND fat = 5 AND fatty = 2);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'kureci junior', 96, 5, 1, 0, 17, 5, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'kureci junior' AND kcal = 96 AND protein = 5 AND carbs = 1 AND sugar = 0 AND fat = 17 AND fatty = 5);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'carbo snack', 98, 2, 23, 18, 0, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'carbo snack' AND kcal = 98 AND protein = 2 AND carbs = 23 AND sugar = 18 AND fat = 0 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'excelent protein bar', 371, 20, 36, 23, 15, 9, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'excelent protein bar' AND kcal = 371 AND protein = 20 AND carbs = 36 AND sugar = 23 AND fat = 15 AND fatty = 9);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'hranolky kfc', 179, 3, 24, 8, 2, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'hranolky kfc' AND kcal = 179 AND protein = 3 AND carbs = 24 AND sugar = 8 AND fat = 2 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'kure kridla kfc', 406, 25, 24, 1, 28, 5, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'kure kridla kfc' AND kcal = 406 AND protein = 25 AND carbs = 24 AND sugar = 1 AND fat = 28 AND fatty = 5);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'coleslaw kfc', 155, 2, 15, 10, 10, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'coleslaw kfc' AND kcal = 155 AND protein = 2 AND carbs = 15 AND sugar = 10 AND fat = 10 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'kfc stehno kure', 287, 22, 10, 1, 20, 5, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'kfc stehno kure' AND kcal = 287 AND protein = 22 AND carbs = 10 AND sugar = 1 AND fat = 20 AND fatty = 5);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'spagety se syrem', 502, 21, 59, 4, 23, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'spagety se syrem' AND kcal = 502 AND protein = 21 AND carbs = 59 AND sugar = 4 AND fat = 23 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'gulas veprovy', 174, 9, 6, 1, 14, 2, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'gulas veprovy' AND kcal = 174 AND protein = 9 AND carbs = 6 AND sugar = 1 AND fat = 14 AND fatty = 2);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'knedliky', 239, 8, 46, 3, 4, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'knedliky' AND kcal = 239 AND protein = 8 AND carbs = 46 AND sugar = 3 AND fat = 4 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'nakladana zelenina mix 100g', 41, 2, 8, 5, 1, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'nakladana zelenina mix 100g' AND kcal = 41 AND protein = 2 AND carbs = 8 AND sugar = 5 AND fat = 1 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'sadlo 1 chleba', 120, 0, 0, 0, 15, 5, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'sadlo 1 chleba' AND kcal = 120 AND protein = 0 AND carbs = 0 AND sugar = 0 AND fat = 15 AND fatty = 5);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'cinska pytlikova polevka', 86, 2, 12, 1, 4, 2, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'cinska pytlikova polevka' AND kcal = 86 AND protein = 2 AND carbs = 12 AND sugar = 1 AND fat = 4 AND fatty = 2);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'vajicko / vejce', 76, 7, 1, 0, 6, 2, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'vajicko / vejce' AND kcal = 76 AND protein = 7 AND carbs = 1 AND sugar = 0 AND fat = 6 AND fatty = 2);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'chleba', 48, 2, 10, 0, 1, 0, 1, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'chleba' AND kcal = 48 AND protein = 2 AND carbs = 10 AND sugar = 0 AND fat = 1 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'ryze', 120, 3, 27, 1, 1, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'ryze' AND kcal = 120 AND protein = 3 AND carbs = 27 AND sugar = 1 AND fat = 1 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'cina smes', 179, 20, 6, 0, 9, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'cina smes' AND kcal = 179 AND protein = 20 AND carbs = 6 AND sugar = 0 AND fat = 9 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'grilovana zelenina', 96, 2, 7, 0, 7, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'grilovana zelenina' AND kcal = 96 AND protein = 2 AND carbs = 7 AND sugar = 0 AND fat = 7 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'rybi salat s majonezou', 108, 2, 3, 2, 10, 2, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'rybi salat s majonezou' AND kcal = 108 AND protein = 2 AND carbs = 3 AND sugar = 2 AND fat = 10 AND fatty = 2);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'rohlik', 131, 5, 25, 0, 2, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'rohlik' AND kcal = 131 AND protein = 5 AND carbs = 25 AND sugar = 0 AND fat = 2 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'kakaove rezy', 287, 5, 22, 15, 18, 10, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'kakaove rezy' AND kcal = 287 AND protein = 5 AND carbs = 22 AND sugar = 15 AND fat = 18 AND fatty = 10);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'halusky', 359, 10, 45, 0, 20, 7, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'halusky' AND kcal = 359 AND protein = 10 AND carbs = 45 AND sugar = 0 AND fat = 20 AND fatty = 7);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'fornetti s parkem', 526, 15, 33, 0, 40, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'fornetti s parkem' AND kcal = 526 AND protein = 15 AND carbs = 33 AND sugar = 0 AND fat = 40 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'sekana', 167, 10, 4, 0, 6, 6, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'sekana' AND kcal = 167 AND protein = 10 AND carbs = 4 AND sugar = 0 AND fat = 6 AND fatty = 6);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'bramborova kase', 167, 3, 25, 0, 7, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'bramborova kase' AND kcal = 167 AND protein = 3 AND carbs = 25 AND sugar = 0 AND fat = 7 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'hovezi polevka', 203, 9, 4, 0, 1, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'hovezi polevka' AND kcal = 203 AND protein = 9 AND carbs = 4 AND sugar = 0 AND fat = 1 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'happy day rauch dzus 0.5l', 227, 4, 48, 48, 1, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'happy day rauch dzus 0.5l' AND kcal = 227 AND protein = 4 AND carbs = 48 AND sugar = 48 AND fat = 1 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'cheesburger mcdonald', 311, 16, 30, 16, 13, 6, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'cheesburger mcdonald' AND kcal = 311 AND protein = 16 AND carbs = 30 AND sugar = 16 AND fat = 13 AND fatty = 6);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'bile vino', 131, 1, 4, 0, 0, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'bile vino' AND kcal = 131 AND protein = 1 AND carbs = 4 AND sugar = 0 AND fat = 0 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'fazolova', 108, 6, 5, 1, 1, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'fazolova' AND kcal = 108 AND protein = 6 AND carbs = 5 AND sugar = 1 AND fat = 1 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'selska basta', 621, 34, 72, 12, 21, 4, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'selska basta' AND kcal = 621 AND protein = 34 AND carbs = 72 AND sugar = 12 AND fat = 21 AND fatty = 4);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'dort sachr', 167, 2, 24, 20, 7, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'dort sachr' AND kcal = 167 AND protein = 2 AND carbs = 24 AND sugar = 20 AND fat = 7 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'losos', 139, 26, 4, 0, 17, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'losos' AND kcal = 139 AND protein = 26 AND carbs = 4 AND sugar = 0 AND fat = 17 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'linecky rohlicek', 179, 2, 20, 10, 10, 5, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'linecky rohlicek' AND kcal = 179 AND protein = 2 AND carbs = 20 AND sugar = 10 AND fat = 10 AND fatty = 5);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'kachna, zeli, knedlik', 693, 27, 1, 0, 63, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'kachna, zeli, knedlik' AND kcal = 693 AND protein = 27 AND carbs = 1 AND sugar = 0 AND fat = 63 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'cokolada na vareni', 526, 4, 60, 55, 57, 19, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'cokolada na vareni' AND kcal = 526 AND protein = 4 AND carbs = 60 AND sugar = 55 AND fat = 57 AND fatty = 19);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'korbaciky', 263, 24, 3, 0, 17, 11, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'korbaciky' AND kcal = 263 AND protein = 24 AND carbs = 3 AND sugar = 0 AND fat = 17 AND fatty = 11);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'karbanatek', 263, 12, 8, 0, 20, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'karbanatek' AND kcal = 263 AND protein = 12 AND carbs = 8 AND sugar = 0 AND fat = 20 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'croissant', 263, 6, 31, 8, 10, 7, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'croissant' AND kcal = 263 AND protein = 6 AND carbs = 31 AND sugar = 8 AND fat = 10 AND fatty = 7);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'jogurt kunin', 132, 9, 9, 8, 8, 5, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'jogurt kunin' AND kcal = 132 AND protein = 9 AND carbs = 9 AND sugar = 8 AND fat = 8 AND fatty = 5);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'kvetavkova polevka', 48, 2, 5, 1, 3, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'kvetavkova polevka' AND kcal = 48 AND protein = 2 AND carbs = 5 AND sugar = 1 AND fat = 3 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'rostenka', 574, 30, 18, 0, 40, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'rostenka' AND kcal = 574 AND protein = 30 AND carbs = 18 AND sugar = 0 AND fat = 40 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'okurkovy salat', 48, 1, 12, 10, 1, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'okurkovy salat' AND kcal = 48 AND protein = 1 AND carbs = 12 AND sugar = 10 AND fat = 1 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'brambory', 108, 2, 24, 9, 1, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'brambory' AND kcal = 108 AND protein = 2 AND carbs = 24 AND sugar = 9 AND fat = 1 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'misa rez', 239, 12, 30, 20, 8, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'misa rez' AND kcal = 239 AND protein = 12 AND carbs = 30 AND sugar = 20 AND fat = 8 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'sunka na chleba', 48, 6, 0, 0, 4, 0, 1, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'sunka na chleba' AND kcal = 48 AND protein = 6 AND carbs = 0 AND sugar = 0 AND fat = 4 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'ryzovy chlebicek 2ks', 60, 2, 12, 0, 1, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'ryzovy chlebicek 2ks' AND kcal = 60 AND protein = 2 AND carbs = 12 AND sugar = 0 AND fat = 1 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'kolac tvaroh', 359, 18, 42, 23, 14, 8, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'kolac tvaroh' AND kcal = 359 AND protein = 18 AND carbs = 42 AND sugar = 23 AND fat = 14 AND fatty = 8);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'susene maso norma', 61, 15, 1, 0, 1, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'susene maso norma' AND kcal = 61 AND protein = 15 AND carbs = 1 AND sugar = 0 AND fat = 1 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'arasidy 20g', 120, 5, 5, 0, 10, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'arasidy 20g' AND kcal = 120 AND protein = 5 AND carbs = 5 AND sugar = 0 AND fat = 10 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'hrachova polevka', 203, 13, 36, 4, 1, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'hrachova polevka' AND kcal = 203 AND protein = 13 AND carbs = 36 AND sugar = 4 AND fat = 1 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'uzene', 131, 16, 2, 1, 6, 2, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'uzene' AND kcal = 131 AND protein = 16 AND carbs = 2 AND sugar = 1 AND fat = 6 AND fatty = 2);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'palacinky amolety se spenatem', 287, 16, 28, 4, 3, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'palacinky amolety se spenatem' AND kcal = 287 AND protein = 16 AND carbs = 28 AND sugar = 4 AND fat = 3 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'mila susenky', 287, 4, 24, 18, 18, 13, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'mila susenky' AND kcal = 287 AND protein = 4 AND carbs = 24 AND sugar = 18 AND fat = 18 AND fatty = 13);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'big shock', 239, 0, 60, 60, 0, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'big shock' AND kcal = 239 AND protein = 0 AND carbs = 60 AND sugar = 60 AND fat = 0 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'slanina anglicka', 311, 8, 0, 0, 30, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'slanina anglicka' AND kcal = 311 AND protein = 8 AND carbs = 0 AND sugar = 0 AND fat = 30 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'hovezi rostena dusena', 287, 56, 0, 0, 4, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'hovezi rostena dusena' AND kcal = 287 AND protein = 56 AND carbs = 0 AND sugar = 0 AND fat = 4 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'skvarkova placka', 550, 4, 50, 0, 35, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'skvarkova placka' AND kcal = 550 AND protein = 4 AND carbs = 50 AND sugar = 0 AND fat = 35 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'linecke rohlicky baleni', 1076, 0, 140, 45, 60, 16, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'linecke rohlicky baleni' AND kcal = 1076 AND protein = 0 AND carbs = 140 AND sugar = 45 AND fat = 60 AND fatty = 16);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'margotka', 454, 8, 60, 53, 0, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'margotka' AND kcal = 454 AND protein = 8 AND carbs = 60 AND sugar = 53 AND fat = 0 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'kureci polevka', 234, 10, 40, 0, 10, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'kureci polevka' AND kcal = 234 AND protein = 10 AND carbs = 40 AND sugar = 0 AND fat = 10 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'protein bar combat crunch', 263, 23, 30, 0, 8, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'protein bar combat crunch' AND kcal = 263 AND protein = 23 AND carbs = 30 AND sugar = 0 AND fat = 8 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'puding dr oetker', 167, 5, 24, 16, 3, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'puding dr oetker' AND kcal = 167 AND protein = 5 AND carbs = 24 AND sugar = 16 AND fat = 3 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'slehacka', 143, 2, 2, 2, 16, 10, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'slehacka' AND kcal = 143 AND protein = 2 AND carbs = 2 AND sugar = 2 AND fat = 16 AND fatty = 10);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'stroganof', 239, 14, 5, 0, 20, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'stroganof' AND kcal = 239 AND protein = 14 AND carbs = 5 AND sugar = 0 AND fat = 20 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'klobasa krecek', 717, 32, 2, 0, 65, 18, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'klobasa krecek' AND kcal = 717 AND protein = 32 AND carbs = 2 AND sugar = 0 AND fat = 65 AND fatty = 18);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'rybicky giana', 287, 21, 8, 7, 17, 4, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'rybicky giana' AND kcal = 287 AND protein = 21 AND carbs = 8 AND sugar = 7 AND fat = 17 AND fatty = 4);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'parenica', 287, 26, 2, 0, 11, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'parenica' AND kcal = 287 AND protein = 26 AND carbs = 2 AND sugar = 0 AND fat = 11 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'kolinka', 287, 9, 55, 3, 1, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'kolinka' AND kcal = 287 AND protein = 9 AND carbs = 55 AND sugar = 3 AND fat = 1 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'veprovy platek', 287, 41, 0, 0, 10, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'veprovy platek' AND kcal = 287 AND protein = 41 AND carbs = 0 AND sugar = 0 AND fat = 10 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'kulate susenky 2 ks', 239, 2, 30, 15, 10, 7, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'kulate susenky 2 ks' AND kcal = 239 AND protein = 2 AND carbs = 30 AND sugar = 15 AND fat = 10 AND fatty = 7);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'coca cola sklenice', 0, 0, 0, 0, 0, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'coca cola sklenice' AND kcal = 0 AND protein = 0 AND carbs = 0 AND sugar = 0 AND fat = 0 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'proteinbar nutrend maly', 215, 11, 21, 13, 9, 5, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'proteinbar nutrend maly' AND kcal = 215 AND protein = 11 AND carbs = 21 AND sugar = 13 AND fat = 9 AND fatty = 5);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'zelny salat s krenem', 26, 1, 5, 1, 1, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'zelny salat s krenem' AND kcal = 26 AND protein = 1 AND carbs = 5 AND sugar = 1 AND fat = 1 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'zverinovy gulas jelen', 502, 42, 5, 0, 40, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'zverinovy gulas jelen' AND kcal = 502 AND protein = 42 AND carbs = 5 AND sugar = 0 AND fat = 40 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'toust', 227, 14, 26, 0, 6, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'toust' AND kcal = 227 AND protein = 14 AND carbs = 26 AND sugar = 0 AND fat = 6 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'fazole mexiko', 167, 16, 12, 9, 4, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'fazole mexiko' AND kcal = 167 AND protein = 16 AND carbs = 12 AND sugar = 9 AND fat = 4 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'pita chleb chleba', 120, 4, 22, 1, 4, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'pita chleb chleba' AND kcal = 120 AND protein = 4 AND carbs = 22 AND sugar = 1 AND fat = 4 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'birell', 120, 0, 25, 12, 0, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'birell' AND kcal = 120 AND protein = 0 AND carbs = 25 AND sugar = 12 AND fat = 0 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'tatranka', 191, 2, 20, 13, 10, 7, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'tatranka' AND kcal = 191 AND protein = 2 AND carbs = 20 AND sugar = 13 AND fat = 10 AND fatty = 7);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'file', 478, 32, 28, 1, 29, 3, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'file' AND kcal = 478 AND protein = 32 AND carbs = 28 AND sugar = 1 AND fat = 29 AND fatty = 3);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'dunajska klobasa', 454, 22, 1, 0, 41, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'dunajska klobasa' AND kcal = 454 AND protein = 22 AND carbs = 1 AND sugar = 0 AND fat = 41 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'spanelsky ptacek', 287, 25, 5, 0, 13, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'spanelsky ptacek' AND kcal = 287 AND protein = 25 AND carbs = 5 AND sugar = 0 AND fat = 13 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'langos', 502, 18, 66, 4, 18, 6, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'langos' AND kcal = 502 AND protein = 18 AND carbs = 66 AND sugar = 4 AND fat = 18 AND fatty = 6);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'mrkvovy salat', 72, 1, 15, 14, 1, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'mrkvovy salat' AND kcal = 72 AND protein = 1 AND carbs = 15 AND sugar = 14 AND fat = 1 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'parek', 287, 14, 4, 0, 24, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'parek' AND kcal = 287 AND protein = 14 AND carbs = 4 AND sugar = 0 AND fat = 24 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'gulasova polevka', 131, 8, 11, 1, 6, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'gulasova polevka' AND kcal = 131 AND protein = 8 AND carbs = 11 AND sugar = 1 AND fat = 6 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'lupinky s mlekem', 502, 15, 95, 50, 16, 5, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'lupinky s mlekem' AND kcal = 502 AND protein = 15 AND carbs = 95 AND sugar = 50 AND fat = 16 AND fatty = 5);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'korbaciky', 120, 15, 1, 0, 5, 3, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'korbaciky' AND kcal = 120 AND protein = 15 AND carbs = 1 AND sugar = 0 AND fat = 5 AND fatty = 3);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'tortila', 134, 4, 22, 1, 3, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'tortila' AND kcal = 134 AND protein = 4 AND carbs = 22 AND sugar = 1 AND fat = 3 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'sendvic kupovany', 430, 22, 50, 8, 16, 4, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'sendvic kupovany' AND kcal = 430 AND protein = 22 AND carbs = 50 AND sugar = 8 AND fat = 16 AND fatty = 4);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'ruska zmrzlina', 167, 3, 22, 17, 7, 4, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'ruska zmrzlina' AND kcal = 167 AND protein = 3 AND carbs = 22 AND sugar = 17 AND fat = 7 AND fatty = 4);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'spekacek 2x', 430, 10, 1, 0, 45, 20, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'spekacek 2x' AND kcal = 430 AND protein = 10 AND carbs = 1 AND sugar = 0 AND fat = 45 AND fatty = 20);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'zelnacka', 382, 10, 40, 0, 20, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'zelnacka' AND kcal = 382 AND protein = 10 AND carbs = 40 AND sugar = 0 AND fat = 20 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'misa zmrzlina', 131, 3, 12, 10, 7, 6, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'misa zmrzlina' AND kcal = 131 AND protein = 3 AND carbs = 12 AND sugar = 10 AND fat = 7 AND fatty = 6);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'kinder vajicko vejce', 120, 2, 10, 10, 7, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'kinder vajicko vejce' AND kcal = 120 AND protein = 2 AND carbs = 10 AND sugar = 10 AND fat = 7 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'pribinacek', 191, 7, 17, 14, 16, 11, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'pribinacek' AND kcal = 191 AND protein = 7 AND carbs = 17 AND sugar = 14 AND fat = 16 AND fatty = 11);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'muffin', 96, 2, 20, 8, 3, 2, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'muffin' AND kcal = 96 AND protein = 2 AND carbs = 20 AND sugar = 8 AND fat = 3 AND fatty = 2);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'ledova kava kafe norma', 203, 8, 22, 22, 10, 6, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'ledova kava kafe norma' AND kcal = 203 AND protein = 8 AND carbs = 22 AND sugar = 22 AND fat = 10 AND fatty = 6);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'bih shock tycinka', 287, 2, 34, 28, 15, 13, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'bih shock tycinka' AND kcal = 287 AND protein = 2 AND carbs = 34 AND sugar = 28 AND fat = 15 AND fatty = 13);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'lednacek zmrzlina', 96, 1, 8, 8, 6, 5, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'lednacek zmrzlina' AND kcal = 96 AND protein = 1 AND carbs = 8 AND sugar = 8 AND fat = 6 AND fatty = 5);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'pribinacek', 239, 10, 19, 19, 15, 10, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'pribinacek' AND kcal = 239 AND protein = 10 AND carbs = 19 AND sugar = 19 AND fat = 15 AND fatty = 10);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'rajska polevka', 239, 4, 35, 5, 10, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'rajska polevka' AND kcal = 239 AND protein = 4 AND carbs = 35 AND sugar = 5 AND fat = 10 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'frape se zmrzlinou', 335, 14, 52, 51, 6, 4, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'frape se zmrzlinou' AND kcal = 335 AND protein = 14 AND carbs = 52 AND sugar = 51 AND fat = 6 AND fatty = 4);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'tonic 250', 72, 0, 16, 16, 0, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'tonic 250' AND kcal = 72 AND protein = 0 AND carbs = 16 AND sugar = 16 AND fat = 0 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'parek v rohliku', 239, 12, 26, 1, 10, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'parek v rohliku' AND kcal = 239 AND protein = 12 AND carbs = 26 AND sugar = 1 AND fat = 10 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'proteinovy koktejl semix', 120, 16, 9, 3, 1, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'proteinovy koktejl semix' AND kcal = 120 AND protein = 16 AND carbs = 9 AND sugar = 3 AND fat = 1 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'emco mysli tycinka', 215, 3, 32, 15, 9, 5, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'emco mysli tycinka' AND kcal = 215 AND protein = 3 AND carbs = 32 AND sugar = 15 AND fat = 9 AND fatty = 5);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'sunkova klobasa steinex', 179, 12, 6, 2, 12, 3, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'sunkova klobasa steinex' AND kcal = 179 AND protein = 12 AND carbs = 6 AND sugar = 2 AND fat = 12 AND fatty = 3);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'kakaove rezy', 263, 5, 25, 15, 17, 11, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'kakaove rezy' AND kcal = 263 AND protein = 5 AND carbs = 25 AND sugar = 15 AND fat = 17 AND fatty = 11);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'pecene kure 1/4', 359, 62, 1, 1, 12, 5, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'pecene kure 1/4' AND kcal = 359 AND protein = 62 AND carbs = 1 AND sugar = 1 AND fat = 12 AND fatty = 5);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'spenat', 48, 4, 6, 1, 1, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'spenat' AND kcal = 48 AND protein = 4 AND carbs = 6 AND sugar = 1 AND fat = 1 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'pomazanka makrela', 198, 20, 2, 1, 12, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'pomazanka makrela' AND kcal = 198 AND protein = 20 AND carbs = 2 AND sugar = 1 AND fat = 12 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'nudle cina vlnite', 120, 0, 20, 1, 5, 3, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'nudle cina vlnite' AND kcal = 120 AND protein = 0 AND carbs = 20 AND sugar = 1 AND fat = 5 AND fatty = 3);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'preclik', 155, 5, 31, 1, 1, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'preclik' AND kcal = 155 AND protein = 5 AND carbs = 31 AND sugar = 1 AND fat = 1 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'protein bar nutramind', 335, 30, 33, 22, 8, 4, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'protein bar nutramind' AND kcal = 335 AND protein = 30 AND carbs = 33 AND sugar = 22 AND fat = 8 AND fatty = 4);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'Zavin', 263, 6, 55, 12, 5, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'Zavin' AND kcal = 263 AND protein = 6 AND carbs = 55 AND sugar = 12 AND fat = 5 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'Malinovka limonada tocena', 120, 1, 25, 25, 0, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'Malinovka limonada tocena' AND kcal = 120 AND protein = 1 AND carbs = 25 AND sugar = 25 AND fat = 0 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'tunak mala konzerva', 191, 26, 0, 0, 10, 2, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'tunak mala konzerva' AND kcal = 191 AND protein = 26 AND carbs = 0 AND sugar = 0 AND fat = 10 AND fatty = 2);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'kaiserka', 143, 5, 25, 1, 2, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'kaiserka' AND kcal = 143 AND protein = 5 AND carbs = 25 AND sugar = 1 AND fat = 2 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'panenka grilovana', 478, 55, 5, 1, 25, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'panenka grilovana' AND kcal = 478 AND protein = 55 AND carbs = 5 AND sugar = 1 AND fat = 25 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'paprika gril', 72, 5, 11, 1, 1, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'paprika gril' AND kcal = 72 AND protein = 5 AND carbs = 11 AND sugar = 1 AND fat = 1 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'cheescake tvaroh', 311, 15, 30, 1, 12, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'cheescake tvaroh' AND kcal = 311 AND protein = 15 AND carbs = 30 AND sugar = 1 AND fat = 12 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'merunkove knedliky', 406, 15, 55, 5, 12, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'merunkove knedliky' AND kcal = 406 AND protein = 15 AND carbs = 55 AND sugar = 5 AND fat = 12 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'hranolky', 359, 4, 60, 1, 12, 2, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'hranolky' AND kcal = 359 AND protein = 4 AND carbs = 60 AND sugar = 1 AND fat = 12 AND fatty = 2);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'masove kulicky ikea', 478, 30, 1, 1, 30, 15, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'masove kulicky ikea' AND kcal = 478 AND protein = 30 AND carbs = 1 AND sugar = 1 AND fat = 30 AND fatty = 15);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'kvetakove placicky', 239, 1, 1, 1, 17, 2, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'kvetakove placicky' AND kcal = 239 AND protein = 1 AND carbs = 1 AND sugar = 1 AND fat = 17 AND fatty = 2);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'zadelavane kure', 359, 40, 10, 1, 15, 5, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'zadelavane kure' AND kcal = 359 AND protein = 40 AND carbs = 10 AND sugar = 1 AND fat = 15 AND fatty = 5);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'Sprite', 48, 1, 10, 10, 1, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'Sprite' AND kcal = 48 AND protein = 1 AND carbs = 10 AND sugar = 10 AND fat = 1 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'jatrova pastika na chleba', 36, 1, 1, 1, 3, 1, 1, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'jatrova pastika na chleba' AND kcal = 36 AND protein = 1 AND carbs = 1 AND sugar = 1 AND fat = 3 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'kecup', 36, 1, 7, 2, 1, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'kecup' AND kcal = 36 AND protein = 1 AND carbs = 7 AND sugar = 2 AND fat = 1 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'Vosi hnizda', 406, 7, 60, 7, 16, 5, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'Vosi hnizda' AND kcal = 406 AND protein = 7 AND carbs = 60 AND sugar = 7 AND fat = 16 AND fatty = 5);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'rizek veprovy', 359, 30, 4, 1, 22, 8, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'rizek veprovy' AND kcal = 359 AND protein = 30 AND carbs = 4 AND sugar = 1 AND fat = 22 AND fatty = 8);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'rybi polevka', 167, 12, 15, 3, 5, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'rybi polevka' AND kcal = 167 AND protein = 12 AND carbs = 15 AND sugar = 3 AND fat = 5 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'nutra-go protein bar', 241, 19, 25, 2, 11, 8, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'nutra-go protein bar' AND kcal = 241 AND protein = 19 AND carbs = 25 AND sugar = 2 AND fat = 11 AND fatty = 8);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'Vanocka 3 platky cca ctvrtina', 348, 10, 60, 13, 9, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'Vanocka 3 platky cca ctvrtina' AND kcal = 348 AND protein = 10 AND carbs = 60 AND sugar = 13 AND fat = 9 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'Kruti rolada', 287, 50, 5, 1, 8, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'Kruti rolada' AND kcal = 287 AND protein = 50 AND carbs = 5 AND sugar = 1 AND fat = 8 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'Nadivka', 311, 12, 23, 1, 25, 3, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'Nadivka' AND kcal = 311 AND protein = 12 AND carbs = 23 AND sugar = 1 AND fat = 25 AND fatty = 3);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'sulc', 299, 26, 1, 1, 20, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'sulc' AND kcal = 299 AND protein = 26 AND carbs = 1 AND sugar = 1 AND fat = 20 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'kozi syr pena president', 36, 0, 1, 1, 3, 2, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'kozi syr pena president' AND kcal = 36 AND protein = 0 AND carbs = 1 AND sugar = 1 AND fat = 3 AND fatty = 2);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'kus kus maso, zelenina', 359, 12, 38, 5, 17, 2, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'kus kus maso, zelenina' AND kcal = 359 AND protein = 12 AND carbs = 38 AND sugar = 5 AND fat = 17 AND fatty = 2);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'smazenka chleba vejce syr', 191, 8, 26, 1, 5, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'smazenka chleba vejce syr' AND kcal = 191 AND protein = 8 AND carbs = 26 AND sugar = 1 AND fat = 5 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'Aspilovy zavitek', 191, 10, 10, 6, 12, 4, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'Aspilovy zavitek' AND kcal = 191 AND protein = 10 AND carbs = 10 AND sugar = 6 AND fat = 12 AND fatty = 4);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'Lupaneka', 191, 8, 14, 14, 11, 8, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'Lupaneka' AND kcal = 191 AND protein = 8 AND carbs = 14 AND sugar = 14 AND fat = 11 AND fatty = 8);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'lipanek', 191, 8, 14, 14, 11, 8, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'lipanek' AND kcal = 191 AND protein = 8 AND carbs = 14 AND sugar = 14 AND fat = 11 AND fatty = 8);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'koprova omacka', 228, 6, 19, 8, 14, 4, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'koprova omacka' AND kcal = 228 AND protein = 6 AND carbs = 19 AND sugar = 8 AND fat = 14 AND fatty = 4);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'pizza', 837, 33, 72, 8, 42, 19, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'pizza' AND kcal = 837 AND protein = 33 AND carbs = 72 AND sugar = 8 AND fat = 42 AND fatty = 19);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'Jablko', 85, 1, 19, 16, 1, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'Jablko' AND kcal = 85 AND protein = 1 AND carbs = 19 AND sugar = 16 AND fat = 1 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'Svarak svařené vino', 96, 0, 26, 25, 0, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'Svarak svařené vino' AND kcal = 96 AND protein = 0 AND carbs = 26 AND sugar = 25 AND fat = 0 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'Lasagne', 311, 13, 30, 5, 17, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'Lasagne' AND kcal = 311 AND protein = 13 AND carbs = 30 AND sugar = 5 AND fat = 17 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'noky spenat', 406, 10, 88, 1, 1, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'noky spenat' AND kcal = 406 AND protein = 10 AND carbs = 88 AND sugar = 1 AND fat = 1 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'protein rozpustny whey', 378, 70, 7, 2, 7, 4, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'protein rozpustny whey' AND kcal = 378 AND protein = 70 AND carbs = 7 AND sugar = 2 AND fat = 7 AND fatty = 4);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'Termix kunin', 120, 7, 19, 16, 2, 2, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'Termix kunin' AND kcal = 120 AND protein = 7 AND carbs = 19 AND sugar = 16 AND fat = 2 AND fatty = 2);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'zavin strudl', 287, 6, 60, 12, 6, 2, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'zavin strudl' AND kcal = 287 AND protein = 6 AND carbs = 60 AND sugar = 12 AND fat = 6 AND fatty = 2);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'Corny tycinka', 215, 0, 69, 32, 24, 19, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'Corny tycinka' AND kcal = 215 AND protein = 0 AND carbs = 69 AND sugar = 32 AND fat = 24 AND fatty = 19);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'banan', 96, 2, 22, 19, 1, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'banan' AND kcal = 96 AND protein = 2 AND carbs = 22 AND sugar = 19 AND fat = 1 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'pivo 10', 179, 1, 10, 0, 0, 0, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'pivo 10' AND kcal = 179 AND protein = 1 AND carbs = 10 AND sugar = 0 AND fat = 0 AND fatty = 0);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'bageta kureci', 550, 16, 64, 4, 24, 1, 0, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'bageta kureci' AND kcal = 550 AND protein = 16 AND carbs = 64 AND sugar = 4 AND fat = 24 AND fatty = 1);
INSERT INTO diet_foods (user_id, name, kcal, protein, carbs, sugar, fat, fatty, fav, created_at, updated_at)
SELECT 1, 'kava nescafe', 48, 2, 2, 2, 2, 1, 1, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_foods WHERE user_id = 1 AND name = 'kava nescafe' AND kcal = 48 AND protein = 2 AND carbs = 2 AND sugar = 2 AND fat = 2 AND fatty = 1);

-- -------------------------------------------------------------
-- Aktivity (20 řádků, původní tabulka `pohyb`, kcal za hodinu)
-- -------------------------------------------------------------

INSERT INTO diet_activities (user_id, name, kcal, created_at, updated_at)
SELECT 1, 'Posilovani v parku', 789, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_activities WHERE user_id = 1 AND name = 'Posilovani v parku' AND kcal = 789);
INSERT INTO diet_activities (user_id, name, kcal, created_at, updated_at)
SELECT 1, 'Chuze', 229, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_activities WHERE user_id = 1 AND name = 'Chuze' AND kcal = 229);
INSERT INTO diet_activities (user_id, name, kcal, created_at, updated_at)
SELECT 1, 'Kolo', 645, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_activities WHERE user_id = 1 AND name = 'Kolo' AND kcal = 645);
INSERT INTO diet_activities (user_id, name, kcal, created_at, updated_at)
SELECT 1, 'Pomaly beh', 502, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_activities WHERE user_id = 1 AND name = 'Pomaly beh' AND kcal = 502);
INSERT INTO diet_activities (user_id, name, kcal, created_at, updated_at)
SELECT 1, 'Kolo 150t/min', 1033, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_activities WHERE user_id = 1 AND name = 'Kolo 150t/min' AND kcal = 1033);
INSERT INTO diet_activities (user_id, name, kcal, created_at, updated_at)
SELECT 1, 'Kolo 140 t/min', 961, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_activities WHERE user_id = 1 AND name = 'Kolo 140 t/min' AND kcal = 961);
INSERT INTO diet_activities (user_id, name, kcal, created_at, updated_at)
SELECT 1, 'Kolo 130 t/min', 884, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_activities WHERE user_id = 1 AND name = 'Kolo 130 t/min' AND kcal = 884);
INSERT INTO diet_activities (user_id, name, kcal, created_at, updated_at)
SELECT 1, 'beh 8km/h', 837, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_activities WHERE user_id = 1 AND name = 'beh 8km/h' AND kcal = 837);
INSERT INTO diet_activities (user_id, name, kcal, created_at, updated_at)
SELECT 1, 'plavani', 884, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_activities WHERE user_id = 1 AND name = 'plavani' AND kcal = 884);
INSERT INTO diet_activities (user_id, name, kcal, created_at, updated_at)
SELECT 1, 'rizeni auta', 120, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_activities WHERE user_id = 1 AND name = 'rizeni auta' AND kcal = 120);
INSERT INTO diet_activities (user_id, name, kcal, created_at, updated_at)
SELECT 1, 'beh 10km/h', 1028, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_activities WHERE user_id = 1 AND name = 'beh 10km/h' AND kcal = 1028);
INSERT INTO diet_activities (user_id, name, kcal, created_at, updated_at)
SELECT 1, 'nordic walking 6,5 km/h', 645, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_activities WHERE user_id = 1 AND name = 'nordic walking 6,5 km/h' AND kcal = 645);
INSERT INTO diet_activities (user_id, name, kcal, created_at, updated_at)
SELECT 1, 'Posilování - nestabilní plochy', 550, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_activities WHERE user_id = 1 AND name = 'Posilování - nestabilní plochy' AND kcal = 550);
INSERT INTO diet_activities (user_id, name, kcal, created_at, updated_at)
SELECT 1, 'bosu / nestabilni podlozky', 478, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_activities WHERE user_id = 1 AND name = 'bosu / nestabilni podlozky' AND kcal = 478);
INSERT INTO diet_activities (user_id, name, kcal, created_at, updated_at)
SELECT 1, 'Sjezdove lyzovani stredni', 813, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_activities WHERE user_id = 1 AND name = 'Sjezdove lyzovani stredni' AND kcal = 813);
INSERT INTO diet_activities (user_id, name, kcal, created_at, updated_at)
SELECT 1, 'inline brusle rovina tempo', 837, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_activities WHERE user_id = 1 AND name = 'inline brusle rovina tempo' AND kcal = 837);
INSERT INTO diet_activities (user_id, name, kcal, created_at, updated_at)
SELECT 1, 'rezani dreva', 598, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_activities WHERE user_id = 1 AND name = 'rezani dreva' AND kcal = 598);
INSERT INTO diet_activities (user_id, name, kcal, created_at, updated_at)
SELECT 1, 'stipani dreva', 502, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_activities WHERE user_id = 1 AND name = 'stipani dreva' AND kcal = 502);
INSERT INTO diet_activities (user_id, name, kcal, created_at, updated_at)
SELECT 1, 'kettlebell', 311, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_activities WHERE user_id = 1 AND name = 'kettlebell' AND kcal = 311);
INSERT INTO diet_activities (user_id, name, kcal, created_at, updated_at)
SELECT 1, 'cinka obourucni', 478, NOW(), NOW() FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM diet_activities WHERE user_id = 1 AND name = 'cinka obourucni' AND kcal = 478);
