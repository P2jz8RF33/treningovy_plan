<?php
/**
 * Starý vstupní bod dashboardu.
 *
 * Dashboard (Přehled: plán + GPX) je součástí SPA – routa #/dashboard
 * v index.php (markup #view-dashboard, logika assets/js/dashboard.js).
 * Tenhle soubor zůstává jen kvůli starým odkazům a záložkám: přesměruje
 * na index.php#/dashboard (nepřihlášeného uživatele pak index.php pošle
 * na login.php).
 */

declare(strict_types=1);

header('Location: index.php#/dashboard', true, 302);
exit;
