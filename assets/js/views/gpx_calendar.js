/**
 * GpxCalendar – stránka „GPX data“ (routa #/gpx_data).
 *
 * Fáze 1: jen kostra – měsíční mřížka s navigací ◀ ▶ a prázdný stav. Žádná
 * data se zatím nenačítají, buňky dne nesou jen číslo dne.
 *
 * Mřížku nestaví vlastní logikou: používá sdílený helper
 * `Ui.renderMonthGrid(year, month, options)` (assets/js/ui.js), který vznikl
 * extrakcí z `Calendar.buildMonth`. Hlavička Po–Ne, padding dnů ze sousedních
 * měsíců i dopočet `lead/trail` jsou tak na jednom místě pro oba kalendáře –
 * kalendář plánů si do helperu dodává vlastní buňky (tréninky, klik), GPX
 * kalendář nechá výchozí neklikatelnou buňku s číslem dne.
 *
 * Markup (hlavička, navigace, prázdný stav) drží index.php v sekci
 * #view-gpx-data, tenhle modul jen plní #gpxCalendarGrid a popisek měsíce.
 *
 * Stav je jediný objekt `{ year, month }` (month je 0-based jako getMonth()),
 * takže se měsíc dá přednastavit i z testů / z hashe.
 */
const GpxCalendar = {
    /** Aktuální měsíc mřížky; `month` je 0-based (0 = leden). */
    state: { year: 0, month: 0 },

    /** Cache elementů sekce #view-gpx-data (plní cacheEls). */
    els: {},

    /** Navigace se napojuje jen jednou, i když se do view vracíme. */
    bound: false,

    initialized: false,

    /**
     * Vstup na routu #/gpx_data – nastaví aktuální měsíc a vykreslí mřížku.
     * Volá se z App.route() při každém vstupu (stejně jako Calendar.render).
     *
     * @returns {{year: number, month: number}}
     */
    init() {
        this.cacheEls();

        const now = new Date();

        this.state = { year: now.getFullYear(), month: now.getMonth() };
        this.initialized = true;

        this.render();

        return this.state;
    },

    /** Alias pro konvenci ostatních views (Library.activate / Stats.activate). */
    activate() {
        return this.init();
    },

    /**
     * Obnova pohledu po změně dat (uložení aktivity z modalu „Nová aktivita“).
     *
     * Na rozdíl od init() drží nastavený měsíc – když se uživatel proklikal
     * na jiný měsíc, nemá ho uložení aktivity vrátit na dnešek. Zatím jen
     * překreslí mřížku (data se ještě nenačítají, fáze 1); až bude kalendář
     * aktivity načítat (fáze 6), přibude sem i fetch měsíce.
     *
     * @returns {HTMLElement|null} překreslená mřížka (null = view není v DOM)
     */
    refresh() {
        this.cacheEls();

        return this.render();
    },

    /** Cache elementů + jednorázové napojení tlačítek ◀ ▶. */
    cacheEls() {
        this.els = {
            root: document.getElementById('view-gpx-data'),
            title: document.getElementById('gpxCalendarTitle'),
            grid: document.getElementById('gpxCalendarGrid'),
            empty: document.getElementById('gpxCalendarEmpty'),
            prev: document.getElementById('gpxPrevMonth'),
            next: document.getElementById('gpxNextMonth')
        };

        if (this.bound) {
            return;
        }

        if (this.els.prev) {
            this.els.prev.addEventListener('click', () => this.prevMonth());
        }

        if (this.els.next) {
            this.els.next.addEventListener('click', () => this.nextMonth());
        }

        this.bound = true;
    },

    /** Popisek měsíce v hlavičce: „Únor 2026“. */
    monthTitle() {
        return Ui.MONTH_NAMES[this.state.month] + ' ' + this.state.year;
    },

    /**
     * Vykreslí mřížku aktuálního měsíce (bez dat) a popisek v hlavičce.
     * Prázdný stav je statický v index.php – dokud data nejsou, je vidět pořád.
     */
    render() {
        if (!this.els.grid) {
            return null;
        }

        const title = this.monthTitle();

        if (this.els.title) {
            this.els.title.textContent = title;
        }

        this.els.grid.textContent = '';

        // sdílený generátor mřížky – defaultní buňky (jen číslo dne),
        // dnešek zvýrazníme stejně jako v kalendáři plánů
        const grid = Ui.renderMonthGrid(this.state.year, this.state.month, {
            today: Ui.isoDate(new Date())
        });

        this.els.grid.appendChild(grid);

        return grid;
    },

    /** ◀ Předchozí měsíc. */
    prevMonth() {
        return this.shiftMonth(-1);
    },

    /** ▶ Další měsíc. */
    nextMonth() {
        return this.shiftMonth(1);
    },

    /**
     * Posun mřížky o `delta` měsíců.
     * Date sám normalizuje přetečení (prosinec + 1 = leden dalšího roku),
     * takže se rok nikde ručně nepřepočítává.
     *
     * @param {number} delta -1 | +1 (klidně i víc)
     * @returns {{year: number, month: number}}
     */
    shiftMonth(delta) {
        const base = new Date(this.state.year, this.state.month + (Number(delta) || 0), 1);

        this.state = { year: base.getFullYear(), month: base.getMonth() };
        this.cacheEls();
        this.render();

        return this.state;
    }
};
