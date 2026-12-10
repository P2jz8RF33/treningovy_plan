-- =============================================================
--  Body trasy GPX aktivit (fáze 23)
--
--  Spustit po gpx_activities.sql (např. v Admineru).
--  Skript je idempotentní (IF NOT EXISTS) – dá se pustit i víckrát.
--
--  Proč samostatná tabulka a ne sloupec v gpx_activities:
--    - body jsou velká data (jedna aktivita = až 2 000 bodů), takže by
--      zbytečně nafukovaly každý SELECT seznamu aktivit,
--    - mapa měsíce/statistik potřebuje body pro víc aktivit najednou
--      (JOIN + WHERE activity_id IN (…)) a body jde mazat po aktivitě,
--    - case na budoucí filtrování podle oblasti / výšky.
--
--  Formát je zvolený tak, aby se s ním dobře pracovalo v Leafletu:
--  klient dostane z API pole `points` = [[lat, lon, ele], …] a to Leaflet
--  bere přímo (L.latLng([lat, lng, alt])). Proto jsou souřadnice
--  v desetinných stupních (ne v metrech S-JTSK) a výška v celých metrech.
--
--  seq = pořadí bodu v trase (0 = start); PRIMARY KEY (activity_id, seq)
--  drží pořadí i jedinečnost. Parser posílá body rovnoměrně podvzorkované
--  (ActivityParser::MAX_TRACK_POINTS), takže sloupec vystačí na 65 535 bodů.
--
--  Výška (ele_m) je NULL, když soubor výšku nemá (indoor aktivity) –
--  v klientovi pak bod vypadá jako [lat, lon] a výškový profil se nekreslí.
-- =============================================================

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS gpx_activity_points (
    activity_id INT NOT NULL,
    seq         SMALLINT UNSIGNED NOT NULL,     -- pořadí bodu v trase (0 = start)
    lat         DECIMAL(9,6) NOT NULL,          -- zeměpisná šířka (stupně, 6 míst ≈ 0,1 m)
    lon         DECIMAL(9,6) NOT NULL,          -- zeměpisná délka
    ele_m       SMALLINT DEFAULT NULL,          -- výška v metrech (NULL = bez výšky)
    PRIMARY KEY (activity_id, seq),
    CONSTRAINT fk_gpx_points_activity
        FOREIGN KEY (activity_id) REFERENCES gpx_activities (id)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Kontrola po spuštění: kolik bodů mají poslední aktivity
SELECT activity_id, COUNT(*) AS points, MIN(seq) AS first_seq, MAX(seq) AS last_seq
  FROM gpx_activity_points
 GROUP BY activity_id
 ORDER BY activity_id DESC
 LIMIT 10;
