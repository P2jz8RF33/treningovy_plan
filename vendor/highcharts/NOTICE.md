# Highcharts (vendor)

Knihovna pro grafy na stránce statistik (`assets/js/views/stats.js`, routa `#/stats`).

| | |
|---|---|
| Verze | 13.1.1 |
| Soubory | `highcharts.js`, `modules/accessibility.js` |
| Zdroj | https://code.highcharts.com/13.1.1/ (npm balíček `highcharts@13.1.1`) |
| Licence | **CC BY-NC 4.0** – nekomerční použití (viz https://www.highcharts.com/license) |

## Proč je knihovna uložená u projektu

Aplikace se nasazuje i na místa bez přístupu k internetu (a CDN `code.highcharts.com`
bývá na firemních sítích blokované), takže se Highcharts servíruje z `vendor/`
stejně jako Bootstrap, jQuery a Dropzone.

## Licence – co to znamená pro provoz

- Licence CC BY-NC povoluje **nekomerční** použití zdarma; komerční nasazení
  vyžaduje zakoupenou licenci (https://shop.highcharts.com/).
- Přiřazení autora je součástí licence, proto je v grafech zapnutý credits
  odkaz (`credits.enabled: true` v konfiguraci grafů) – **nevypínat ho**.
- Při upgradu knihovny je potřeba zkontrolovat licenční podmínky znovu
  (Highcharts je od verze 12 nabízen i pod jinými licencemi).

## Upgrade

1. Stáhnout `highcharts.js` (a `modules/accessibility.js`) nové verze.
2. Přepsat soubory v tomto adresáři.
3. Upravit tabulku výše (verze + zdroj).
4. Spustit `stats22-test.js` (kontroluje, že se grafy vykreslí a drilldown funguje).
