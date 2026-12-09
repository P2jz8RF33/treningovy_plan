-- =============================================================
--  Mapování sportů z GPX/TCX na číselník (fáze 3)
--
--  Spustit po schema.sql / seed.sql (např. v Admineru).
--  Skript je idempotentní – dá se pustit i opakovaně.
--
--  Sloupec sport_types.gpx_alias je pipe-separated seznam názvů, které
--  zapisují hodinky (TCX: Sport="Biking", GPX: <type>running</type>).
--  ActivityParser porovnává bez ohledu na velikost písmen, mezery
--  a interpunkci ("Trail Running" == "trailrunning").
-- =============================================================

SET NAMES utf8mb4;

-- -------------------------------------------------------------
-- 1) Nový sloupec (MariaDB umí IF NOT EXISTS)
-- -------------------------------------------------------------
ALTER TABLE sport_types
    ADD COLUMN IF NOT EXISTS gpx_alias VARCHAR(255) DEFAULT NULL
        COMMENT 'aliasy z GPX/TCX oddělené |, např. Biking|Cycling'
    AFTER icon;

-- -------------------------------------------------------------
-- 2) Aliasy pro sporty, které v číselníku už jsou
--    (když některý kód v DB není, UPDATE prostě nic neudělá)
--
--    Hodnoty vycházejí z reálných souborů Garmin Connect
--    (tests/real_gpx_data): GPX <type> = running, walking, indoor_cardio,
--    lap_swimming, indoor_cycling, indoor_rowing; TCX Sport = Running,
--    Biking nebo Other.
--    ActivityParser navíc umí sport odhadnout z dat (TCX Sport="Other"),
--    a to hodnotami Swimming / Rowing / IndoorCardio / Running / Walking –
--    proto musí být tyhle názvy v aliasech taky.
-- -------------------------------------------------------------
UPDATE sport_types SET gpx_alias = 'Running|Run|Jogging|Treadmill|TrailRunning|Trail Running|VirtualRun|RaceRunning'
 WHERE code = 'beh';

UPDATE sport_types SET gpx_alias = 'Swimming|Swim|PoolSwimming|LapSwimming|OpenWaterSwimming|Open Water'
 WHERE code = 'plavani';

UPDATE sport_types SET gpx_alias = 'Walking|Walk|Hike|Hiking|CasualWalking|IndoorWalking'
 WHERE code = 'chuze';

UPDATE sport_types SET gpx_alias = 'NordicWalking|Nordic Walking'
 WHERE code = 'nordicwalking';

-- "Other" tu záměrně není: TCX Sport="Other" nemá vypovídací hodnotu
-- a parser ho řeší odhadem z dat (viz sport_hint v ActivityParseru).
UPDATE sport_types SET gpx_alias = 'StrengthTraining|Strength|WeightTraining|Workout|IndoorStrength'
 WHERE code = 'posilovani';

-- IndoorCycling tu být nesmí – patří do cyklistiky (níž)
UPDATE sport_types SET gpx_alias = 'Cardio|IndoorCardio|Elliptical|Rowing|IndoorRowing|RowingMachine|StairClimbing|JumpRope'
 WHERE code = 'kardio';

-- -------------------------------------------------------------
-- 3) Cyklistika v číselníku chybí – doplní se, jen když tam není
--    (název/ikonu si klidně upravte podle sebe)
-- -------------------------------------------------------------
INSERT INTO sport_types (code, name, icon, sort, gpx_alias)
SELECT 'cyklistika', 'Cyklistika', 'bi-bicycle', 10, 'Biking|Cycling|Bike|RoadCycling|Road Cycling|MountainBiking|Mountain Biking|MTB|GravelCycling|IndoorCycling|VirtualRide|Zwift'
 WHERE NOT EXISTS (SELECT 1 FROM sport_types WHERE code = 'cyklistika');

-- Kdyby sport 'cyklistika' už existoval (jen bez aliasů), doplní se aliasy:
UPDATE sport_types
   SET gpx_alias = 'Biking|Cycling|Bike|RoadCycling|Road Cycling|MountainBiking|Mountain Biking|MTB|GravelCycling|IndoorCycling|VirtualRide|Zwift'
 WHERE code = 'cyklistika' AND (gpx_alias IS NULL OR gpx_alias = '');

-- -------------------------------------------------------------
-- 4) Kontrola
-- -------------------------------------------------------------
SELECT id, code, name, gpx_alias
  FROM sport_types
 ORDER BY sort, id;
