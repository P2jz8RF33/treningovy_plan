/**
 * GpxCalendar – stránka „GPX data“ (routa #/gpx_data).
 *
 * Fáze 6: mřížku plní aktivitami z tabulky `gpx_activities`.
 *
 *  - data: `GET /api/gpx_activities.php?month=YYYY-MM` (endpoint vznikl ve
 *    fázi 5; zadání fáze 6 mu říká `day_activities.php`, ale GPX data jsou
 *    vlastní, na plánovači nezávislá tabulka, takže zůstalo jméno
 *    `gpx_activities.php` – viz rozhodnutí z fáze 5),
 *  - odpověď je ploché pole sestupně, tady se seskupí podle `activity_date`,
 *  - buňka dne: max 3 aktivity (ikona sportu + vzdálenost/čas), zbytek „+N“,
 *  - klik na aktivitu = toast s detailem (detail modal přijde v další fázi),
 *    klik na den = modal se seznamem aktivit dne (#gpxDayModal),
 *  - pod mřížkou souhrn měsíce, prázdný měsíc = text „Žádné aktivity…“.
 *
 * Mřížku nestaví vlastní logikou: používá sdílený helper
 * `Ui.renderMonthGrid(year, month, options)` (assets/js/ui.js), který vznikl
 * extrakcí z `Calendar.buildMonth`. Hlavička Po–Ne, padding dnů ze sousedních
 * měsíců i dopočet `lead/trail` jsou tak na jednom místě pro oba kalendáře.
 * Dny bez aktivit kreslí `Ui.buildStaticDayCell` (jen číslo dne), dny
 * s aktivitami si staví vlastní buňku – ale se stejnými třídami, takže vizuál
 * (border, padding, poměr) sedí s tréninkovým kalendářem; barvy splnění
 * se nepoužívají, GPX data žádný stav plnění nemají.
 *
 * Markup (hlavička, navigace, prázdný stav, souhrn, modal dne) drží index.php
 * v sekci #view-gpx-data, tenhle modul jen plní #gpxCalendarGrid, popisek
 * měsíce, souhrn a seznam aktivit dne.
 *
 * Stav drží `state` (měsíc + seskupená data). `month` je 0-based jako
 * getMonth(), takže se měsíc dá přednastavit i z testů / z hashe.
 */
const GpxCalendar = {
    /** Kolik aktivit se vejde do buňky; zbytek se schová do „+N“. */
    MAX_PER_DAY: 3,

    /**
     * Stav pohledu: měsíc mřížky + aktivity seskupené podle data.
     * `activities` je mapa „YYYY-MM-DD“ -> pole aktivit, `loaded` = data
     * měsíce už dorazila (do té doby drží prázdný stav výchozí text).
     */
    state: { year: 0, month: 0, activities: {}, loaded: false, loading: false },

    /** Cache elementů sekce #view-gpx-data (plní cacheEls). */
    els: {},

    /** Navigace se napojuje jen jednou, i když se do view vracíme. */
    bound: false,

    initialized: false,

    /** Chyba posledního načtení (text pro prázdný stav), null = bez chyby. */
    error: null,

    /** Pořadové číslo posledního requestu – pozdní odpověď se zahazuje. */
    loadSeq: 0,

    /** Instance modalů (drží se, dokud je stejný markup v DOM). */
    dayModal: null,
    dayModalEl: null,

    /**
     * Vstup na routu #/gpx_data – nastaví aktuální měsíc, vykreslí prázdnou
     * mřížku (aby uživatel nekoukal na prázdno) a načte data měsíce.
     * Volá se z App.route() při každém vstupu (stejně jako Calendar.render).
     *
     * @returns {{year: number, month: number}}
     */
    init() {
        this.cacheEls();

        const now = new Date();

        this.state = {
            year: now.getFullYear(),
            month: now.getMonth(),
            activities: {},
            loaded: false,
            loading: false
        };
        this.error = null;
        this.initialized = true;

        this.render();
        this.loadMonth();

        return { year: this.state.year, month: this.state.month };
    },

    /** Alias pro konvenci ostatních views (Library.activate / Stats.activate). */
    activate() {
        return this.init();
    },

    /**
     * Obnova pohledu po změně dat (uložení aktivity z modalu „Nová aktivita“).
     *
     * Na rozdíl od init() drží nastavený měsíc – když se uživatel proklikal
     * na jiný měsíc, nemá ho uložení aktivity vrátit na dnešek. Mřížku
     * překreslí okamžitě (ze starých dat) a data měsíce dotáhne znovu.
     *
     * @returns {HTMLElement|null} překreslená mřížka (null = view není v DOM)
     */
    refresh() {
        this.cacheEls();

        if (!this.els.grid) {
            return null;
        }

        const grid = this.render();

        this.loadMonth();

        return grid;
    },

    /** Cache elementů + jednorázové napojení tlačítek ◀ ▶. */
    cacheEls() {
        this.els = {
            root: document.getElementById('view-gpx-data'),
            title: document.getElementById('gpxCalendarTitle'),
            grid: document.getElementById('gpxCalendarGrid'),
            empty: document.getElementById('gpxCalendarEmpty'),
            summary: document.getElementById('gpxCalendarSummary'),
            prev: document.getElementById('gpxPrevMonth'),
            next: document.getElementById('gpxNextMonth'),
            dayModal: document.getElementById('gpxDayModal'),
            dayModalTitle: document.getElementById('gpxDayModalTitle'),
            dayModalList: document.getElementById('gpxDayModalList')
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

    /** Měsíc pro API: „2026-02“. */
    monthKey() {
        const month = String(this.state.month + 1).padStart(2, '0');

        return this.state.year + '-' + month;
    },

    /**
     * Načte aktivity aktuálního měsíce a překreslí mřížku.
     *
     * Rychlé klikaní ◀ ▶ posílá víc requestů; odpověď na už neplatný měsíc
     * se zahazuje podle `loadSeq` (jinak by se mohla data staršího měsíce
     * propsat do novější mřížky).
     *
     * @returns {Promise<Object|null>} mapa aktivit podle data (null = odpověď se zahodila)
     */
    async loadMonth() {
        const seq = ++this.loadSeq;

        this.state.loading = true;

        let rows = null;
        let error = null;

        try {
            rows = await Api.get('/api/gpx_activities.php', { month: this.monthKey() });
        } catch (e) {
            error = e;
        }

        if (seq !== this.loadSeq) {
            return null;
        }

        this.state.loading = false;
        this.state.loaded = true;
        this.state.activities = this.groupByDate(rows);
        this.error = error ? error.message : null;

        this.render();

        if (error) {
            Ui.toast('Aktivity se nepodařilo načíst: ' + error.message, 'danger');
        }

        return this.state.activities;
    },

    /**
     * Ploché pole aktivit -> mapa „YYYY-MM-DD“ -> pole aktivit.
     * Pořadí v rámci dne drží to, co vrátilo API (started_at sestupně).
     */
    groupByDate(rows) {
        const map = {};

        (Array.isArray(rows) ? rows : []).forEach((activity) => {
            const iso = String((activity && activity.activity_date) || '').slice(0, 10);

            if (!iso) {
                return;
            }

            if (!map[iso]) {
                map[iso] = [];
            }

            map[iso].push(activity);
        });

        return map;
    },

    /** Všechny aktivity aktuálního měsíce jako ploché pole (pro souhrn). */
    monthList() {
        return Object.keys(this.state.activities || {})
            .sort()
            .reduce((all, iso) => all.concat(this.state.activities[iso]), []);
    },

    /**
     * Vykreslí mřížku aktuálního měsíce s aktivitami, popisek v hlavičce,
     * souhrn pod mřížkou a rozhodne o prázdném stavu.
     */
    render() {
        if (!this.els.grid) {
            return null;
        }

        if (this.els.title) {
            this.els.title.textContent = this.monthTitle();
        }

        const grid = Ui.renderMonthGrid(this.state.year, this.state.month, {
            today: Ui.isoDate(new Date()),
            buildCell: (info) => this.buildDayCell(info)
        });

        this.els.grid.textContent = '';
        this.els.grid.appendChild(grid);

        this.renderSummary();
        this.toggleEmpty();

        return grid;
    },

    /**
     * Buňka dne: bez aktivit jen číslo (stejná buňka jako ve fázi 1),
     * s aktivitami max `MAX_PER_DAY` řádků + „+N“ a klik na seznam dne.
     *
     * @param {{date: Date, iso: string, otherMonth: boolean}} info
     */
    buildDayCell(info) {
        const list = (!info.otherMonth && Array.isArray(this.state.activities[info.iso]))
            ? this.state.activities[info.iso]
            : [];
        const todayIso = Ui.isoDate(new Date());

        if (list.length === 0) {
            return Ui.buildStaticDayCell(info, todayIso);
        }

        const cell = document.createElement('div');
        cell.className = 'calendar-day gpx-day has-activities';
        cell.setAttribute('data-date', info.iso);
        cell.setAttribute('role', 'button');
        cell.setAttribute('tabindex', '0');
        cell.title = Ui.fmtDate(info.iso) + ' – ' + this.countLabel(list.length);

        if (info.otherMonth) {
            cell.classList.add('is-other-month');
        }

        if (info.iso === todayIso) {
            cell.classList.add('is-today');
            cell.setAttribute('aria-current', 'date');
            cell.title = 'Dnes – ' + cell.title;
        }

        const number = document.createElement('span');
        number.className = 'calendar-day-num';
        number.textContent = String(info.date.getDate());
        cell.appendChild(number);

        const body = document.createElement('div');
        body.className = 'calendar-day-body gpx-day-body';

        list.slice(0, this.MAX_PER_DAY).forEach((activity) => {
            body.appendChild(this.buildActivityChip(activity));
        });

        if (list.length > this.MAX_PER_DAY) {
            const more = document.createElement('button');
            more.type = 'button';
            more.className = 'gpx-day-more';
            more.setAttribute('data-more', String(list.length - this.MAX_PER_DAY));
            more.textContent = '+' + (list.length - this.MAX_PER_DAY);
            more.title = 'Zobrazit všechny aktivity (' + list.length + ')';
            more.addEventListener('click', (e) => {
                e.stopPropagation();
                this.showDay(info.iso);
            });

            body.appendChild(more);
        }

        cell.appendChild(body);

        // klik na buňku (mimo aktivitu) = seznam aktivit dne
        cell.addEventListener('click', () => this.showDay(info.iso));
        cell.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                this.showDay(info.iso);
            }
        });

        return cell;
    },

    /** Řádek aktivity v buňce dne: ikona sportu + vzdálenost (nebo čas). */
    buildActivityChip(activity) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'gpx-activity';
        chip.setAttribute('data-activity-id', String(activity.id));

        const icon = document.createElement('i');
        icon.className = 'bi ' + (activity.sport_icon || 'bi-activity');

        const text = document.createElement('span');
        text.className = 'gpx-activity-text';
        text.textContent = this.activityChipText(activity);

        chip.append(icon, text);
        chip.title = this.activityTitle(activity);
        chip.addEventListener('click', (e) => {
            e.stopPropagation();
            this.showActivity(activity);
        });

        return chip;
    },

    /** Souhrn pod mřížkou: „Prosinec 2026: 3 aktivity · 12,4 km · 1:30:20“. */
    renderSummary() {
        const el = this.els.summary;

        if (!el) {
            return null;
        }

        const text = this.summaryText();

        el.textContent = text;
        el.style.display = text === '' ? 'none' : '';

        return el;
    },

    /** Text souhrnu měsíce ('' = žádná data, souhrn se schová). */
    summaryText() {
        const list = this.monthList();

        if (list.length === 0) {
            return '';
        }

        let meters = 0;
        let seconds = 0;

        list.forEach((activity) => {
            meters += Number(activity.distance_m) || 0;
            seconds += Number(activity.duration_s) || 0;
        });

        const parts = [this.monthTitle() + ': ' + this.countLabel(list.length)];

        if (meters > 0) {
            parts.push(Ui.fmtDistance(meters));
        }

        if (seconds > 0) {
            parts.push(Ui.fmtTime(seconds));
        }

        return parts.join(' · ');
    },

    /**
     * Prázdný stav pod mřížkou: při chybě řekne, co se pokazilo, jinak
     * „Žádné aktivity v tomto měsíci.“ – a schová se, jakmile data jsou.
     */
    toggleEmpty() {
        const el = this.els.empty;

        if (!el) {
            return null;
        }

        const hasAny = this.monthList().length > 0;

        el.textContent = this.error
            ? 'Aktivity se nepodařilo načíst: ' + this.error
            : 'Žádné aktivity v tomto měsíci.';
        el.style.display = hasAny ? 'none' : '';

        return el;
    },

    /* ---------------- seznam aktivit dne ---------------- */

    /**
     * Klik na den: otevře seznam aktivit dne (modal), nebo – když markup
     * chybí – aspoň toast. Detail samotné aktivity řeší `showActivity`.
     */
    showDay(iso) {
        const day = String(iso || '');
        const list = Array.isArray(this.state.activities[day]) ? this.state.activities[day] : [];

        if (list.length === 0) {
            return null;
        }

        if (this.openDayModal(day, list)) {
            return day;
        }

        Ui.toast(
            Ui.fmtDate(day) + ': ' + list.map((a) => this.activityTitle(a)).join(' | '),
            'info',
            8000
        );

        return day;
    },

    /** Naplní a otevře #gpxDayModal; false = markup/bootstrap není k dispozici. */
    openDayModal(day, list) {
        const el = this.els.dayModal;

        if (!el || typeof bootstrap === 'undefined' || !bootstrap.Modal) {
            return false;
        }

        if (this.els.dayModalTitle) {
            this.els.dayModalTitle.textContent = Ui.fmtDate(day) + ' – ' + this.countLabel(list.length);
        }

        if (this.els.dayModalList) {
            this.els.dayModalList.textContent = '';
            list.forEach((activity) => {
                this.els.dayModalList.appendChild(this.buildDayRow(activity));
            });
        }

        if (!this.dayModal || this.dayModalEl !== el) {
            this.dayModal = new bootstrap.Modal(el);
            this.dayModalEl = el;
        }

        this.dayModal.show();

        return true;
    },

    /** Řádek v seznamu aktivit dne (ikona, název, čas začátku, údaje). */
    buildDayRow(activity) {
        const row = document.createElement('div');
        row.className = 'gpx-day-item';
        row.setAttribute('data-activity-id', String(activity.id));

        const icon = document.createElement('span');
        icon.className = 'gpx-day-item-icon';
        const iconEl = document.createElement('i');
        iconEl.className = 'bi ' + (activity.sport_icon || 'bi-activity');
        icon.appendChild(iconEl);

        const main = document.createElement('div');
        main.className = 'gpx-day-item-main';

        const title = document.createElement('div');
        title.className = 'gpx-day-item-title';
        title.textContent = this.activityName(activity);

        const start = this.activityTime(activity);

        if (start) {
            const time = document.createElement('span');
            time.className = 'gpx-day-item-time';
            time.textContent = start;
            title.appendChild(time);
        }

        const meta = document.createElement('div');
        meta.className = 'gpx-day-item-meta';
        meta.textContent = this.activityMeta(activity) || 'bez dalších údajů';

        main.append(title, meta);
        row.append(icon, main);

        return row;
    },

    /**
     * Klik na aktivitu v buňce: prozatím toast se souhrnem – detail aktivity
     * (modal s mapou a grafy) přijde v další fázi, tenhle handler se pak
     * jen přesměruje na něj.
     */
    showActivity(activity) {
        if (!activity) {
            return null;
        }

        return Ui.toast(this.activityTitle(activity), 'info', 5000);
    },

    /* ---------------- texty aktivity ---------------- */

    /** Název sportu z číselníku („Běh“), fallback na raw hodnotu z GPX. */
    activitySport(activity) {
        return String((activity && (activity.sport_name || activity.sport_raw)) || '');
    },

    /** Zobrazovaný název: activity_name -> sport -> „Aktivita“. */
    activityName(activity) {
        const name = String((activity && activity.activity_name) || '').trim();

        return name || this.activitySport(activity) || 'Aktivita';
    },

    /** „08:15“ z `started_at` (DATETIME „YYYY-MM-DD HH:MM:SS“). */
    activityTime(activity) {
        const raw = String((activity && activity.started_at) || '');
        const match = raw.match(/[T ](\d{2}):(\d{2})/);

        return match ? match[1] + ':' + match[2] : '';
    },

    /** Údaje aktivity jedním řádkem: vzdálenost · čas · start · tepy … */
    activityMeta(activity) {
        if (!activity) {
            return '';
        }

        const parts = [];
        const distance = Ui.fmtDistance(activity.distance_m);
        const duration = Ui.fmtTime(activity.duration_s);
        const start = this.activityTime(activity);

        if (distance) {
            parts.push(distance);
        }

        if (duration) {
            parts.push(duration);
        }

        if (start) {
            parts.push(start);
        }

        if (activity.avg_hr) {
            parts.push(activity.avg_hr + (activity.max_hr ? '/' + activity.max_hr : '') + ' tepů');
        }

        if (activity.avg_cadence) {
            parts.push(activity.avg_cadence + '/min');
        }

        if (activity.elevation_gain_m) {
            parts.push('stoupání ' + activity.elevation_gain_m + ' m');
        }

        return parts.join(' · ');
    },

    /** Titulek/toast: „Běh – 5,2 km · 30:30 · 08:15“ (sport jen když je jiný než název). */
    activityTitle(activity) {
        const name = this.activityName(activity);
        const sport = this.activitySport(activity);
        const meta = this.activityMeta(activity);
        const parts = [];

        if (sport && sport !== name) {
            parts.push(sport);
        }

        parts.push(name);

        if (meta) {
            parts.push(meta);
        }

        return parts.join(' – ');
    },

    /** Text do buňky: vzdálenost, jinak čas, jinak pomlčka. */
    activityChipText(activity) {
        return Ui.fmtDistance(activity && activity.distance_m)
            || Ui.fmtTime(activity && activity.duration_s)
            || '—';
    },

    /** „1 aktivita“ / „3 aktivity“ / „12 aktivit“. */
    countLabel(count) {
        const n = Number(count) || 0;

        if (n === 1) {
            return '1 aktivita';
        }

        if (n >= 2 && n <= 4) {
            return n + ' aktivity';
        }

        return n + ' aktivit';
    },

    /* ---------------- navigace ---------------- */

    /** ◀ Předchozí měsíc. */
    prevMonth() {
        return this.shiftMonth(-1);
    },

    /** ▶ Další měsíc. */
    nextMonth() {
        return this.shiftMonth(1);
    },

    /**
     * Posun mřížky o `delta` měsíců a načtení dat nového měsíce.
     * Date sám normalizuje přetečení (prosinec + 1 = leden dalšího roku),
     * takže se rok nikde ručně nepřepočítává.
     *
     * @param {number} delta -1 | +1 (klidně i víc)
     * @returns {{year: number, month: number}}
     */
    shiftMonth(delta) {
        const base = new Date(this.state.year, this.state.month + (Number(delta) || 0), 1);

        this.state = {
            year: base.getFullYear(),
            month: base.getMonth(),
            activities: {},
            loaded: false,
            loading: false
        };
        this.error = null;

        this.cacheEls();
        this.render();
        this.loadMonth();

        return { year: this.state.year, month: this.state.month };
    }
};




