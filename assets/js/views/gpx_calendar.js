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
 *  - klik na aktivitu = detail aktivity (#gpxActivityModal, fáze 8): vlevo
 *    KPI, HR zóny, tempo po kilometrech a kadence, vpravo mapa trasy
 *    a pod ní výškový profil (hover nad profilem ukáže pin na mapě),
 *    klik na den = modal se seznamem aktivit dne (#gpxDayModal),
 *  - pod mřížkou souhrn měsíce a karta se statistikami měsíce (#gpxMonthStats:
 *    KPI, HR zóny, kumulativní vzdálenost, vzdálenost podle sportu),
 *  - mapa měsíce (fáze 23, #gpxMonthMap) dole pod statistikami: všechny trasy
 *    aktivit měsíce, hover nad aktivitou v mřížce zvýrazní její trasu a naopak,
 *  - detail aktivity i modal dne mají vlastní mapu (stejné zvýrazňování),
 *  - prázdný měsíc = text „Žádné aktivity…“ a karta statistik se schová.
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

    /** Detail aktivity (#gpxActivityModal) + jeho grafy a načtená data. */
    activityModal: null,
    activityModalEl: null,
    pendingDetail: null,
    detailCharts: { pace: null, cadence: null, elevation: null },
    detailChartsDrawn: false,
    detailEventsBound: false,
    /** Napojené události myši nad výškovým profilem (odpojí se při zrušení grafu). */
    profileHandlers: null,
    /** Kolik bodů výškového profilu se posílá do grafu (výkon + čitelnost). */
    ELEVATION_MAX_POINTS: 320,
    /** Mapa trasy v detailu aktivity (GpxMap, fáze 23) – null = ještě není. */
    activityMap: null,

    /** Aktivita otevřená v detailu (řádek seznamu / odpověď API) – pro Smazat. */
    currentActivity: null,

    /** Grafy měsíčních statistik (kreslí se do #gpxMonthStats). */
    monthCharts: { distance: null, sport: null },

    /** Mapa měsíce (#gpxMonthMap, fáze 23) – instance GpxMap nebo null. */
    monthMap: null,

    /** Mapa dne v #gpxDayModal (fáze 23) + napojené události modalu. */
    dayMap: null,
    dayEventsBound: false,

    /**
     * Podpis dat, ze kterých jsou měsíční grafy nakreslené. `render()` se volá
     * i po `refresh()` a při každém překreslení mřížky; když se data nezměnila,
     * grafy se zbytečně neničí a nekreslí znovu (výrazně rychlejší a bez blikání).
     */
    monthChartsSignature: '',

    /** Výška grafů v měsíční kartě (drží se nízko, ať se vejde i tabulka). */
    MONTH_CHART_HEIGHT: 260,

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
     * @returns {HTMLElement|null} překreslená mřížka (null = view není v DOM
     *         nebo se ještě neinicializoval – pak není co načítat)
     */
    refresh() {
        this.cacheEls();

        // View se ještě nikdy neinicializoval (uživatel je jinde, typicky na
        // dashboardu, a ukládá aktivitu z modalu „Nová aktivita“): stav nemá
        // platný měsíc (year/month = 0), takže by se vykreslila nesmyslná
        // mřížka a API by vrátilo 400 „Neplatný měsíc“. Data se načtou až při
        // vstupu na #/gpx_data (init()).
        if (!this.els.grid || !this.initialized) {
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
            dayModalList: document.getElementById('gpxDayModalList'),
            daySummary: document.getElementById('gpxDayModalSummary'),
            dayMapWrap: document.getElementById('gpxDayModalMapWrap'),
            dayMap: document.getElementById('gpxDayModalMap'),

            // karta statistik měsíce (fáze 8)
            monthStats: document.getElementById('gpxMonthStats'),
            monthStatsSubtitle: document.getElementById('gpxMonthStatsSubtitle'),
            monthKpi: document.getElementById('gpxMonthKpi'),
            monthZoneBar: document.getElementById('gpxMonthZoneBar'),
            monthZoneTotal: document.getElementById('gpxMonthZoneTotal'),
            monthZoneEmpty: document.getElementById('gpxMonthZoneEmpty'),

            // mapa měsíce (fáze 23)
            monthMapCard: document.getElementById('gpxMonthMapCard'),
            monthMap: document.getElementById('gpxMonthMap'),
            monthMapEmpty: document.getElementById('gpxMonthMapEmpty'),

            // detail aktivity (fáze 8)
            activityModal: document.getElementById('gpxActivityModal'),
            activityTitle: document.getElementById('gpxActivityModalTitle'),
            activitySubtitle: document.getElementById('gpxActivityModalSubtitle'),
            activityError: document.getElementById('gpxActivityModalError'),
            activityKpi: document.getElementById('gpxActivityModalKpi'),
            activityZones: document.getElementById('gpxActivityModalZones'),
            activityZoneTotal: document.getElementById('gpxActivityModalZoneTotal'),
            activityZonesEmpty: document.getElementById('gpxActivityModalZonesEmpty'),
            activityPaceTitle: document.getElementById('gpxActivityPaceTitle'),
            activityNote: document.getElementById('gpxActivityModalNote'),
            activityMapWrap: document.getElementById('gpxActivityModalMapWrap'),
            activityMap: document.getElementById('gpxActivityModalMap'),
            activityMapMeta: document.getElementById('gpxActivityModalMapMeta'),
            activityElevationWrap: document.getElementById('gpxActivityElevationWrap'),
            activityElevationChart: document.getElementById('gpxActivityElevationChart'),
            activityElevationMeta: document.getElementById('gpxActivityElevationMeta'),
            activityDelete: document.getElementById('gpxActivityDeleteBtn')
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

        this.bindDetailEvents();

        // mapa v modalu dne: rozměry až po zobrazení, po zavření zrušit
        if (this.els.dayModal && !this.dayEventsBound) {
            this.els.dayModal.addEventListener('shown.bs.modal', () => {
                if (this.dayMap) {
                    this.dayMap.invalidate();
                    this.dayMap.fit();
                }
            });
            this.els.dayModal.addEventListener('hidden.bs.modal', () => this.destroyDayMap());

            this.dayEventsBound = true;
        }

        this.bound = true;
    },

    /**
     * Události detailu aktivity: po otevření modalu se dokreslí grafy
     * (Highcharts potřebuje viditelný container, jinak nemá šířku),
     * po zavření se instance zničí, aby příště nevznikla duplicita.
     */
    bindDetailEvents() {
        if (this.detailEventsBound || !this.els.activityModal) {
            return false;
        }

        // Smazat aktivitu přímo z detailu (potvrzení + soft delete v API)
        if (this.els.activityDelete) {
            this.els.activityDelete.addEventListener('click', () => this.deleteCurrentActivity());
        }

        this.els.activityModal.addEventListener('shown.bs.modal', () => {
            // Grafy se kreslí až tady (container musí být viditelný) – pokud už
            // je detail stihl nakreslit po dotazení dat, jen se přepočítá šířka
            // (mohl vzniknout ve skrytém modalu s nulovými rozměry).
            if (!this.detailChartsDrawn) {
                this.drawActivityCharts();
            } else {
                ['pace', 'cadence', 'elevation'].forEach((key) => {
                    const chart = this.detailCharts[key];

                    if (chart && typeof chart.reflow === 'function') {
                        chart.reflow();
                    }
                });
            }

            // mapa trasu dostane až po dotazení detailu; tady jen dopočítá
            // rozměry, protože Leaflet potřebuje viditelný kontejner
            if (this.activityMap) {
                this.activityMap.invalidate();
            }
        });
        this.els.activityModal.addEventListener('hidden.bs.modal', () => {
            this.destroyActivityCharts();
            this.destroyActivityMap();
            this.pendingDetail = null;
        });

        this.detailEventsBound = true;

        return true;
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
            rows = await Api.get('/api/gpx_activities.php', { month: this.monthKey(), points: 1 });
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
        this.renderMonthStats();
        this.renderMonthMap();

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

        // hover nad aktivitou zvýrazní její trasu v mapě měsíce (fáze 23)
        chip.addEventListener('mouseenter', () => this.highlightActivity(activity.id, true));
        chip.addEventListener('mouseleave', () => this.highlightActivity(activity.id, false));
        chip.addEventListener('focus', () => this.highlightActivity(activity.id, true));
        chip.addEventListener('blur', () => this.highlightActivity(activity.id, false));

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

    /* ---------------- mapa měsíce (fáze 23) ---------------- */

    /**
     * Vykreslí mapu měsíce: všechny trasy aktivit zobrazeného měsíce.
     * Karta se schová, když žádná aktivita body trasy nemá (indoor sporty).
     *
     * Volá se z render() při každém překreslení mřížky; setTracks() vždycky
     * začíná na čisté mapě, takže se při změně měsíce nic neduplikuje.
     *
     * @returns {Object|null} instance GpxMap (null = bez tras / bez Leafletu)
     */
    renderMonthMap() {
        const card = this.els.monthMapCard;
        const el = this.els.monthMap;

        if (!card || !el) {
            return null;
        }

        const tracks = this.monthMapTracks();

        card.style.display = tracks.length ? '' : 'none';

        if (this.els.monthMapEmpty) {
            this.els.monthMapEmpty.classList.toggle('d-none', tracks.length > 0);
        }

        if (!tracks.length || typeof GpxMap === 'undefined') {
            this.destroyMonthMap();

            return null;
        }

        const map = this.monthMap || GpxMap.create(el);

        if (!map) {
            return null;
        }

        this.monthMap = map;

        // karta je vidět až teď – invalidate() dá mapě rozměry a přiblíží
        map.setTracks(tracks);
        map.invalidate();
        map.fit();

        return map;
    },

    /**
     * Trasy měsíce pro mapu: každá aktivita s body = jedna trasa.
     * Hover nad trasou zvýrazní aktivitu v mřížce a naopak.
     *
     * @returns {Array<Object>} tracks pro GpxMap.setTracks()
     */
    monthMapTracks() {
        const list = this.monthList().filter((activity) => Array.isArray(activity.points) && activity.points.length > 1);

        return list.map((activity, index) => ({
            id: activity.id,
            points: activity.points,
            color: GpxMap.color(index),
            onEnter: (id) => this.highlightActivity(id, true),
            onLeave: (id) => this.highlightActivity(id, false)
        }));
    },

    /**
     * Zvýrazní aktivitu na obou stranách: trasu v mapě a odpovídající
     * prvek v mřížce / seznamu dne (stejné `data-activity-id`).
     *
     * @param {number|string} id
     * @param {boolean} on
     * @returns {number} kolik prvků v DOM se zvýraznilo
     */
    highlightActivity(id, on) {
        // trasa v mapě měsíce i v mapě dne (obě mohou být otevřené)
        if (this.monthMap) {
            this.monthMap.highlight(id, on);
        }

        if (this.dayMap) {
            this.dayMap.highlight(id, on);
        }

        const selector = '[data-activity-id="' + id + '"]';
        const targets = [];

        [this.els.grid, this.els.dayModalList].forEach((root) => {
            if (!root) {
                return;
            }

            Array.prototype.push.apply(targets, Array.from(root.querySelectorAll(selector)));
        });

        targets.forEach((target) => target.classList.toggle('is-highlight', !!on));

        return targets.length;
    },

    /** Zruší mapu měsíce (žádné trasy / odchod z pohledu). */
    destroyMonthMap() {
        if (this.monthMap) {
            this.monthMap.destroy();
            this.monthMap = null;
        }

        return null;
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

        // souhrn dne (čas + vzdálenost) a mapa všech tras dne (fáze 23)
        this.renderDaySummary(list);
        this.renderDayMap(list);

        if (!this.dayModal || this.dayModalEl !== el) {
            this.dayModal = new bootstrap.Modal(el);
            this.dayModalEl = el;
        }

        this.dayModal.show();

        return true;
    },

    /**
     * Souhrn v modalu dne: celkový čas a vzdálenost za den (fáze 23).
     * Prázdné hodnoty se vynechají, ať text nezní jako „0 m“.
     *
     * @param {Array<Object>} list aktivity dne
     * @returns {HTMLElement|null}
     */
    renderDaySummary(list) {
        const el = this.els.daySummary;

        if (!el) {
            return null;
        }

        let seconds = 0;
        let meters = 0;

        (Array.isArray(list) ? list : []).forEach((activity) => {
            seconds += Number(activity.duration_s) || 0;
            meters += Number(activity.distance_m) || 0;
        });

        if (!seconds && !meters) {
            el.style.display = 'none';

            return el;
        }

        const parts = ['Celkem za den'];

        if (seconds > 0) {
            parts.push(Ui.fmtTime(seconds));
        }

        if (meters > 0) {
            parts.push(Ui.fmtDistance(meters));
        }

        el.textContent = parts[0] + ': ' + parts.slice(1).join(' · ');
        el.style.display = '';

        return el;
    },

    /**
     * Mapa všech tras dne v modalu (#gpxDayModalMap, fáze 23).
     * Bez bodů se sekce schová (den z indoor souborů žádnou trasu nemá).
     *
     * @param {Array<Object>} list aktivity dne
     * @returns {Object|null} instance GpxMap
     */
    renderDayMap(list) {
        const wrap = this.els.dayMapWrap;
        const el = this.els.dayMap;

        if (!wrap || !el) {
            return null;
        }

        const tracks = (Array.isArray(list) ? list : [])
            .filter((activity) => Array.isArray(activity.points) && activity.points.length > 1)
            .map((activity, index) => ({
                id: activity.id,
                points: activity.points,
                color: GpxMap.color(index),
                onEnter: (id) => this.highlightActivity(id, true),
                onLeave: (id) => this.highlightActivity(id, false)
            }));

        if (!tracks.length || typeof GpxMap === 'undefined') {
            this.destroyDayMap();
            wrap.classList.add('d-none');

            return null;
        }

        const map = this.dayMap || GpxMap.create(el);

        if (!map) {
            wrap.classList.add('d-none');

            return null;
        }

        this.dayMap = map;
        wrap.classList.remove('d-none');

        map.setTracks(tracks);
        map.invalidate();
        map.fit();

        return map;
    },

    /** Zruší mapu dne (po zavření modalu). */
    destroyDayMap() {
        if (this.dayMap) {
            this.dayMap.destroy();
            this.dayMap = null;
        }

        return null;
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

        // hover nad řádkem zvýrazní trasu v mapě dne a naopak (fáze 23)
        row.addEventListener('mouseenter', () => this.highlightActivity(activity.id, true));
        row.addEventListener('mouseleave', () => this.highlightActivity(activity.id, false));

        // klik na řádek = detail aktivity (seznam dne se přitom zavře)
        row.setAttribute('role', 'button');
        row.setAttribute('tabindex', '0');
        row.classList.add('is-clickable');

        const open = (e) => {
            if (e) {
                e.stopPropagation();
                e.preventDefault();
            }

            this.openActivityFromDay(activity);
        };

        row.addEventListener('click', open);
        row.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                open(e);
            }
        });

        return row;
    },

    /**
     * Zavře seznam aktivit dne a otevře detail aktivity.
     * Otevírá se až po `hidden.bs.modal` (dvě Bootstrap modaly nad sebou
     * jinak nechají na stránce backdrop); časovač je pojistka pro případ,
     * že událost nedorazí.
     */
    openActivityFromDay(activity) {
        const el = this.els.dayModal;

        if (!el || !this.dayModal) {
            return this.showActivity(activity);
        }

        let fired = false;
        const open = () => {
            if (fired) {
                return;
            }

            fired = true;
            el.removeEventListener('hidden.bs.modal', open);
            this.showActivity(activity);
        };

        el.addEventListener('hidden.bs.modal', open);
        this.dayModal.hide();
        setTimeout(open, 400);

        return null;
    },

    /* ---------------- detail aktivity (fáze 8) ---------------- */

    /**
     * Klik na aktivitu: otevře #gpxActivityModal a dotáhne detail
     * (GET /api/gpx_activities.php?id=N – nese raw_analysis_json se splity).
     *
     * Základ (název, km, čas, HR zóny) se vyplní hned z řádku seznamu, aby
     * modal neblikal prázdný; po odpovědi se doplní KPI, zóny a grafy.
     * Když markup nebo bootstrap chybí (stará cache), zůstane aspoň toast.
     *
     * @returns {Promise<number|null>} id aktivity (null = nebylo co otevřít)
     */
    async showActivity(activity) {
        if (!activity) {
            return null;
        }

        if (!this.els.activityModal || typeof bootstrap === 'undefined' || !bootstrap.Modal) {
            return Ui.toast(this.activityTitle(activity), 'info', 5000);
        }

        this.pendingDetail = null;
        this.destroyActivityCharts();
        this.fillActivityBase(activity);
        this.openActivityModal();

        try {
            const detail = await Api.get('/api/gpx_activities.php', { id: activity.id });

            this.pendingDetail = detail;
            this.fillActivityDetail(detail);
            this.drawActivityCharts();
        } catch (e) {
            this.showActivityError('Detail aktivity se nepodařilo načíst: ' + e.message);
        }

        return activity.id;
    },

    /** Otevře (nebo znovu použije) instanci modalu detailu aktivity. */
    openActivityModal() {
        const el = this.els.activityModal;

        if (!el || typeof bootstrap === 'undefined' || !bootstrap.Modal) {
            return false;
        }

        if (!this.activityModal || this.activityModalEl !== el) {
            this.activityModal = new bootstrap.Modal(el);
            this.activityModalEl = el;
        }

        this.activityModal.show();

        return true;
    },

    /**
     * Základ modalu z řádku seznamu – jde vyplnit bez requestu, takže
     * uživatel vidí data hned a detail se jen doplní.
     */
    fillActivityBase(activity) {
        const els = this.els;

        // aktuální aktivita pro tlačítko Smazat (řádek seznamu i odpověď API)
        if (activity && activity.id !== null && activity.id !== undefined) {
            this.currentActivity = activity;
        }

        if (els.activityError) {
            els.activityError.classList.add('d-none');
            els.activityError.textContent = '';
        }

        if (els.activityTitle) {
            els.activityTitle.textContent = this.activityName(activity);
        }

        if (els.activitySubtitle) {
            const start = this.activityTime(activity);
            const sport = this.activitySport(activity);
            const parts = [Ui.fmtDate(activity.activity_date)];

            if (start) {
                parts.push(start);
            }

            if (sport && sport !== this.activityName(activity)) {
                parts.push(sport);
            }

            els.activitySubtitle.textContent = parts.join(' · ');
        }

        this.renderDetailKpi(activity);
        this.renderDetailZones(this.activityZones(activity));

        // mapa: seznam může nést body (mapa měsíce je načtená s ?points=1),
        // takže se trasa ukáže hned; detail ji pak nahradí plnou podobou
        this.drawActivityMap(activity.points || []);

        if (els.activityPaceTitle) {
            els.activityPaceTitle.textContent = 'Tempo / rychlost';
        }

        // profil z předchozí aktivity by ve starém modalu zůstal – schovat,
        // dokud nedorazí detail s body trasy nové aktivity
        this.resetElevationProfile();

        if (els.activityNote) {
            els.activityNote.textContent = 'Načítám detail aktivity…';
        }

        return activity;
    },

    /** Doplní modal z detailu (obsahuje raw_analysis_json a body trasy). */
    fillActivityDetail(detail) {
        this.fillActivityBase(detail);

        const splits = this.activitySplits(detail);

        if (this.els.activityPaceTitle) {
            this.els.activityPaceTitle.textContent = splits.length ? 'Tempo po kilometrech' : 'Tempo / rychlost';
        }

        if (this.els.activityNote) {
            this.els.activityNote.textContent = this.detailNote(detail);
        }

        return detail;
    },

    /* ---------------- mapa trasy v detailu (fáze 23) ---------------- */

    /**
     * Vykreslí trasu aktivity do mapy v modalu detailu. Bez bodů mapu
     * schová (aktivita z indoor souboru žádnou trasu nemá).
     *
     * @param {Array<Array<number>>|null} points body [lat, lon, ele]
     * @returns {number} počet nakreslených tras (0 = mapa schovaná)
     */
    drawActivityMap(points) {
        const wrap = this.els.activityMapWrap;
        const el = this.els.activityMap;
        const cleaned = (typeof GpxMap !== 'undefined') ? GpxMap.cleanPoints(points) : [];

        if (!wrap || !el) {
            return 0;
        }

        if (!cleaned.length || typeof GpxMap === 'undefined') {
            this.destroyActivityMap();
            wrap.classList.add('d-none');

            if (this.els.activityMapMeta) {
                this.els.activityMapMeta.textContent = '';
            }

            return 0;
        }

        const map = this.activityMap || GpxMap.create(el);

        if (!map) {
            wrap.classList.add('d-none');

            return 0;
        }

        this.activityMap = map;

        const count = map.setTracks([{
            id: 'activity',
            points: cleaned,
            color: GpxMap.color(0),
            weight: 4
        }]);

        map.fit();
        wrap.classList.remove('d-none');

        if (this.els.activityMapMeta) {
            this.els.activityMapMeta.textContent = '· ' + cleaned.length + ' bodů trasy';
        }

        return count;
    },

    /** Zruší mapu detailu (při zavření modalu / otevření jiné aktivity). */
    destroyActivityMap() {
        if (this.activityMap) {
            this.activityMap.destroy();
            this.activityMap = null;
        }

        if (this.els.activityMapWrap) {
            this.els.activityMapWrap.classList.add('d-none');
        }

        return null;
    },

    /** Chybová hláška v modalu (detail se nepodařilo načíst). */
    showActivityError(message) {
        const el = this.els.activityError;

        if (el) {
            el.textContent = message;
            el.classList.remove('d-none');
        }

        if (this.els.activityNote) {
            this.els.activityNote.textContent = '';
        }

        this.destroyActivityCharts();
        this.resetElevationProfile();
        this.detailPlaceholder('gpxActivityPaceChart', 'Detail se nepodařilo načíst.');
        this.detailPlaceholder('gpxActivityCadenceChart', 'Detail se nepodařilo načíst.');

        return el;
    },

    /**
     * Smaže aktivitu otevřenou v detailu (DELETE ?id=N = soft delete v API).
     *
     * Po potvrzení se modal zavře a mřížka měsíce se obnoví stejnou cestou
     * jako po uložení nové aktivity (refresh()), takže aktivita zmizí
     * z kalendáře, souhrnu i mapy měsíce.
     *
     * @returns {Promise<number|null>} id smazané aktivity (null = zrušeno / chyba)
     */
    async deleteCurrentActivity() {
        const activity = this.currentActivity;

        if (!activity) {
            return null;
        }

        const ok = await Ui.confirm(
            'Smazat aktivitu „' + this.activityName(activity) + '“ ('
                + Ui.fmtDate(activity.activity_date) + ')?',
            'Smazat'
        );

        if (!ok) {
            return null;
        }

        const btn = this.els.activityDelete;

        if (btn) {
            btn.disabled = true;
        }

        try {
            await Api.delete('/api/gpx_activities.php?id=' + activity.id);
            Ui.toast('Aktivita smazána.');
            this.currentActivity = null;

            if (this.activityModal) {
                this.activityModal.hide();
            }

            // obnova pohledu: mřížka, souhrn, statistiky i mapa měsíce
            this.refresh();
        } catch (e) {
            this.showActivityError('Smazání aktivity se nepodařilo: ' + e.message);
        } finally {
            if (btn) {
                btn.disabled = false;
            }
        }

        return activity.id;
    },

    /** Zóny aktivity jako pole sekund Z1…Z5 (detail i řádek seznamu). */
    activityZones(activity) {
        return Ui.ZONE_KEYS.map((key, index) => {
            const value = activity ? Number(activity['hr' + (index + 1) + '_s']) : 0;

            return (isFinite(value) && value > 0) ? value : 0;
        });
    },

    /** KPI položky detailu – jen údaje, které aktivita opravdu má. */
    detailKpiItems(activity) {
        const raw = (activity && activity.raw_analysis_json) || {};
        const items = [];
        const push = (icon, title, value, sub) => {
            if (value === null || value === undefined || value === '') {
                return;
            }

            items.push({ icon: icon, title: title, value: String(value), sub: sub || '' });
        };

        if (Number(activity.distance_m) > 0) {
            push('bi-signpost-split', 'Vzdálenost', Ui.fmtDistance(activity.distance_m));
        }

        if (Number(activity.duration_s) > 0) {
            const moving = Number(activity.moving_time_s) || 0;
            push(
                'bi-stopwatch',
                'Čas',
                Ui.fmtTime(activity.duration_s),
                (moving > 0 && moving !== Number(activity.duration_s)) ? 'v pohybu ' + Ui.fmtTime(moving) : ''
            );
        }

        const pace = this.paceSeconds(activity);
        if (pace > 0) {
            push('bi-speedometer2', 'Tempo', this.paceText(pace) + ' /km', this.speedText(activity.avg_speed_mps));
        }

        if (Number(activity.avg_hr) > 0) {
            push(
                'bi-heart-pulse',
                'Tepy',
                activity.avg_hr + ' bpm',
                Number(activity.max_hr) > 0 ? 'max ' + activity.max_hr + ' bpm' : ''
            );
        }

        if (Number(activity.avg_cadence) > 0) {
            push(
                'bi-arrow-repeat',
                'Kadence',
                activity.avg_cadence + ' /min',
                Number(raw.max_cadence) > 0 ? 'max ' + raw.max_cadence + ' /min' : ''
            );
        }

        if (Number(activity.elevation_gain_m) > 0 || Number(activity.elevation_loss_m) > 0) {
            push(
                'bi-graph-up-arrow',
                'Stoupání',
                Number(activity.elevation_gain_m) > 0 ? this.number(activity.elevation_gain_m) + ' m' : '–',
                Number(activity.elevation_loss_m) > 0 ? 'klesání ' + this.number(activity.elevation_loss_m) + ' m' : ''
            );
        }

        if (Number(activity.avg_power_w) > 0) {
            push(
                'bi-lightning-charge',
                'Výkon',
                this.number(activity.avg_power_w) + ' W',
                Number(activity.max_power_w) > 0 ? 'max ' + this.number(activity.max_power_w) + ' W' : ''
            );
        }

        if (Number(activity.calories) > 0) {
            push('bi-fire', 'Energie', this.number(activity.calories) + ' kcal');
        }

        const temperature = raw.temperature || {};
        const tempAvg = Number(temperature.avg_c);

        if (temperature.avg_c !== null && temperature.avg_c !== undefined && Number.isFinite(tempAvg)) {
            const min = Number(temperature.min_c);
            const max = Number(temperature.max_c);
            const sub = (Number.isFinite(min) && Number.isFinite(max))
                ? this.number(min) + '–' + this.number(max) + ' °C'
                : '';

            push('bi-thermometer-half', 'Teplota', this.number(tempAvg) + ' °C', sub);
        }

        return items;
    },

    /** KPI karty v modalu detailu (bez dat se ukáže hláška). */
    renderDetailKpi(activity) {
        const container = this.els.activityKpi;

        if (!container) {
            return null;
        }

        container.textContent = '';

        const items = this.detailKpiItems(activity);

        if (!items.length) {
            const col = document.createElement('div');
            col.className = 'col-12';
            const text = document.createElement('p');
            text.className = 'text-muted small mb-0';
            text.textContent = 'Aktivita nemá vyplněné žádné údaje.';
            col.appendChild(text);
            container.appendChild(col);

            return container;
        }

        items.forEach((item) => {
            const col = document.createElement('div');
            // levý sloupec modalu je užší než stránka statistik – na lg jsou
            // karty dvě vedle sebe, tři se vejdou až na širokém monitoru
            col.className = 'col-6 col-xl-4';
            col.appendChild(Ui.buildStatCard({
                key: item.title,
                icon: item.icon,
                title: item.title,
                value: item.value,
                sub: item.sub,
                variant: 'secondary'
            }));
            container.appendChild(col);
        });

        return container;
    },

    /** HR zóny v modalu: sdílený 100% bar, nebo hláška „nemá zóny“. */
    renderDetailZones(zones) {
        const barEl = this.els.activityZones;
        const emptyEl = this.els.activityZonesEmpty;
        const totalEl = this.els.activityZoneTotal;

        if (!barEl) {
            return null;
        }

        barEl.textContent = '';

        const total = (zones || []).reduce((sum, value) => sum + (Number(value) || 0), 0);
        const bar = Ui.buildZoneBar(zones);

        if (bar) {
            barEl.appendChild(bar);

            if (emptyEl) {
                emptyEl.classList.add('d-none');
            }

            if (totalEl) {
                totalEl.textContent = Ui.fmtTime(total) + ' v zónách';
            }
        } else {
            if (emptyEl) {
                emptyEl.classList.remove('d-none');
            }

            if (totalEl) {
                totalEl.textContent = '';
            }
        }

        return barEl;
    },

    /* ---------------- grafy v detailu ---------------- */

    /** Zruší Highcharts instance detailu (před novým otevřením / zavřením). */
    destroyActivityCharts() {
        this.detailChartsDrawn = false;

        // události myši nad výškovým profilem visí na kontejneru, který
        // Highcharts po destroy() nechává – bez odpojení by se hromadily
        if (this.profileHandlers) {
            const handlers = this.profileHandlers;

            try {
                handlers.container.removeEventListener('mousemove', handlers.move);
                handlers.container.removeEventListener('mouseleave', handlers.leave);
            } catch (e) {
                // kontejner už mohl být z DOM pryč
            }

            this.profileHandlers = null;
        }

        ['pace', 'cadence', 'elevation'].forEach((key) => {
            const chart = this.detailCharts[key];

            if (chart && typeof chart.destroy === 'function') {
                try {
                    chart.destroy();
                } catch (e) {
                    // graf už mohl být z DOM odstraněn – nic se neděje
                }
            }

            this.detailCharts[key] = null;
        });

        return null;
    },

    /**
     * Schová výškový profil (jiná aktivita / chyba načtení) a sundá pin
     * z mapy. Karta se zobrazí až tehdy, když detail nese body s výškou.
     */
    resetElevationProfile() {
        this.hideProfilePin();

        if (this.els.activityElevationWrap) {
            this.els.activityElevationWrap.classList.add('d-none');
        }

        if (this.els.activityElevationMeta) {
            this.els.activityElevationMeta.textContent = '';
        }

        return null;
    },

    /** Text místo grafu v modalu detailu (chybí data / Highcharts). */
    detailPlaceholder(chartId, text) {
        const el = document.getElementById(chartId);

        if (!el) {
            return null;
        }

        el.textContent = '';
        el.classList.add('stats-chart-empty');
        const p = document.createElement('p');
        p.className = 'text-muted small text-center mb-0 px-3';
        p.textContent = text;
        el.appendChild(p);

        return el;
    },

    /**
     * Vykreslí oba grafy detailu. Volá se po otevření modalu (container musí
     * být viditelný, jinak Highcharts nezná šířku) i po dotažení detailu.
     */
    drawActivityCharts() {
        const detail = this.pendingDetail;

        if (!detail) {
            return null;
        }

        const paceEl = document.getElementById('gpxActivityPaceChart');
        const cadenceEl = document.getElementById('gpxActivityCadenceChart');
        const elevationEl = document.getElementById('gpxActivityElevationChart');

        if (!paceEl || !cadenceEl) {
            return null;
        }

        this.destroyActivityCharts();
        [paceEl, cadenceEl, elevationEl].forEach((el) => {
            if (!el) {
                return;
            }

            el.classList.remove('stats-chart-empty');
            el.textContent = '';
        });

        if (typeof Highcharts === 'undefined') {
            this.detailPlaceholder('gpxActivityPaceChart', 'Graf se nepodařilo načíst (Highcharts není dostupný).');
            this.detailPlaceholder('gpxActivityCadenceChart', 'Graf se nepodařilo načíst (Highcharts není dostupný).');

            return null;
        }

        Ui.initHighcharts();
        this.drawPaceChart(detail);
        this.drawCadenceChart(detail);
        this.drawElevationChart(detail);
        this.detailChartsDrawn = true;

        return true;
    },

    /**
     * Graf tempa: když soubor nese mezičasy po kilometrech, kreslí se čas
     * na km (odhady z kol světlejší barvou); jinak se ukáže aspoň průměr
     * a maximální rychlost, aby karta nebyla prázdná.
     *
     * Pozor: parser ukládá `splits[].time_s` jako KUMULATIVNÍ čas (5:00,
     * 10:00, 15:00…), proto se do grafu berou přes splitLaps() – jinak by
     * každý sloupec rostl o celou předchozí část trasy.
     */
    drawPaceChart(detail) {
        const splits = this.splitLaps(this.activitySplits(detail));
        const self = this;

        if (splits.length) {
            this.detailCharts.pace = Highcharts.chart('gpxActivityPaceChart', {
                chart: {
                    type: 'column',
                    height: 220,
                    backgroundColor: 'transparent',
                    spacing: [8, 10, 6, 6]
                },
                title: { text: null },
                xAxis: {
                    categories: splits.map((split) => String(split.km || '') + '.'),
                    labels: { style: { fontSize: '10px' } }
                },
                yAxis: {
                    min: 0,
                    title: { text: 'čas na km' },
                    labels: {
                        formatter: function () {
                            return self.paceText(this.value);
                        },
                        style: { fontSize: '10px' }
                    }
                },
                tooltip: {
                    formatter: function () {
                        const split = splits[this.index] || null;

                        if (!split) {
                            return false;
                        }

                        const parts = [self.paceText(split.time_s) + ' /km'];

                        if (Number(split.cumulative) > 0) {
                            parts.push('celkem ' + Ui.fmtTime(split.cumulative));
                        }

                        if (Number(split.avg_hr) > 0) {
                            parts.push(split.avg_hr + ' bpm');
                        }

                        if (split.estimated) {
                            parts.push('odhad z kol');
                        }

                        return '<b>' + (split.km || '') + '. km</b><br>' + parts.join(' · ');
                    }
                },
                legend: { enabled: false },
                plotOptions: {
                    column: {
                        borderWidth: 0,
                        borderRadius: 2,
                        animation: false,
                        dataLabels: {
                            enabled: splits.length <= 10,
                            formatter: function () {
                                return self.paceText(this.y);
                            },
                            style: { fontSize: '9px', fontWeight: 'normal' }
                        }
                    }
                },
                credits: { enabled: false },
                accessibility: {
                    enabled: true,
                    description: 'Čas na kilometr v jednotlivých kilometrech aktivity.'
                },
                series: [{
                    name: 'Tempo',
                    data: splits.map((split) => ({
                        y: Math.round(Number(split.time_s) || 0),
                        color: split.estimated ? '#86b7fe' : '#0d6efd'
                    }))
                }]
            });

            return this.detailCharts.pace;
        }

        const avg = Number(detail.avg_speed_mps) || 0;
        const max = Number(detail.max_speed_mps) || 0;

        if (avg <= 0 && max <= 0) {
            this.detailPlaceholder('gpxActivityPaceChart', 'Soubor neobsahuje rychlost ani mezičasy.');

            return null;
        }

        const data = [];

        if (avg > 0) {
            data.push({ name: 'Ø', y: Math.round(avg * 36) / 10, color: '#0d6efd' });
        }

        if (max > 0) {
            data.push({ name: 'max', y: Math.round(max * 36) / 10, color: '#198754' });
        }

        this.detailCharts.pace = Highcharts.chart('gpxActivityPaceChart', {
            chart: {
                type: 'column',
                height: 220,
                backgroundColor: 'transparent',
                spacing: [8, 10, 6, 6]
            },
            title: { text: null },
            xAxis: {
                categories: data.map((point) => point.name),
                labels: { style: { fontSize: '11px' } }
            },
            yAxis: {
                min: 0,
                title: { text: 'km/h' }
            },
            tooltip: {
                formatter: function () {
                    return '<b>' + this.point.name + '</b>: ' + self.number(this.y) + ' km/h';
                }
            },
            legend: { enabled: false },
            plotOptions: {
                column: {
                    borderWidth: 0,
                    borderRadius: 2,
                    animation: false,
                    dataLabels: {
                        enabled: true,
                        formatter: function () {
                            return self.number(this.y) + ' km/h';
                        },
                        style: { fontSize: '10px', fontWeight: 'normal' }
                    }
                }
            },
            credits: { enabled: false },
            accessibility: {
                enabled: true,
                description: 'Průměrná a maximální rychlost aktivity.'
            },
            series: [{ name: 'Rychlost', data: data }]
        });

        return this.detailCharts.pace;
    },

    /**
     * Graf kadence. Data jsou jen průměr a maximum (per-trackpoint kadence
     * se neukládá), proto dva sloupce – víc by UI jen předstíralo.
     */
    drawCadenceChart(detail) {
        const raw = detail.raw_analysis_json || {};
        const avg = Number(detail.avg_cadence) || 0;
        const max = Number(raw.max_cadence) || 0;

        if (avg <= 0 && max <= 0) {
            this.detailPlaceholder('gpxActivityCadenceChart', 'Soubor neobsahuje kadenci.');

            return null;
        }

        const self = this;
        const data = [];

        if (avg > 0) {
            data.push({ name: 'Ø', y: avg, color: '#0d6efd' });
        }

        if (max > 0) {
            data.push({ name: 'max', y: max, color: '#198754' });
        }

        this.detailCharts.cadence = Highcharts.chart('gpxActivityCadenceChart', {
            chart: {
                type: 'column',
                height: 220,
                backgroundColor: 'transparent',
                spacing: [8, 10, 6, 6]
            },
            title: { text: null },
            xAxis: {
                categories: data.map((point) => point.name),
                labels: { style: { fontSize: '11px' } }
            },
            yAxis: {
                min: 0,
                title: { text: '/min' }
            },
            tooltip: {
                formatter: function () {
                    return '<b>' + this.point.name + '</b>: ' + self.number(this.y) + ' /min';
                }
            },
            legend: { enabled: false },
            plotOptions: {
                column: {
                    borderWidth: 0,
                    borderRadius: 2,
                    animation: false,
                    dataLabels: {
                        enabled: true,
                        formatter: function () {
                            return self.number(this.y);
                        },
                        style: { fontSize: '10px', fontWeight: 'normal' }
                    }
                }
            },
            credits: { enabled: false },
            accessibility: {
                enabled: true,
                description: 'Průměrná a maximální kadence aktivity.'
            },
            series: [{ name: 'Kadence', data: data }]
        });

        return this.detailCharts.cadence;
    },

    /* ---------------- výškový profil v detailu ---------------- */

    /**
     * Vzdálenost dvou bodů trasy v metrech (haversine). Body jsou
     * `[lat, lon(, ele)]`, výška se ignoruje.
     *
     * @param {Array<number>} a
     * @param {Array<number>} b
     * @returns {number} metry (0 = neplatné body)
     */
    distanceMeters(a, b) {
        const lat1 = Number(a && a[0]);
        const lon1 = Number(a && a[1]);
        const lat2 = Number(b && b[0]);
        const lon2 = Number(b && b[1]);

        if (![lat1, lon1, lat2, lon2].every((value) => isFinite(value))) {
            return 0;
        }

        const rad = Math.PI / 180;
        const dLat = (lat2 - lat1) * rad;
        const dLon = (lon2 - lon1) * rad;
        const h = Math.sin(dLat / 2) * Math.sin(dLat / 2)
            + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        const clamp = Math.min(1, Math.sqrt(h));

        return 2 * 6371000 * Math.asin(clamp);
    },

    /**
     * Výškový profil trasy: kumulativní vzdálenost (km), nadmořská výška (m)
     * a souřadnice bodu (pro pin v mapě při hoveru nad grafem).
     *
     * Body bez výšky dostanou nejbližší známou hodnotu (GPX občas výšku
     * u části bodů nemá); když výšku nemá nikdo, vrací [] a karta se schová.
     * Profil se podvzorkuje na ELEVATION_MAX_POINTS bodů – graf i hledání
     * pinu tak zůstanou rychlé i u tisíce bodů trasy.
     *
     * @param {Array<Array<number>>} points body trasy [lat, lon, ele]
     * @returns {Array<{km: number, ele: number, lat: number, lon: number}>}
     */
    elevationProfile(points) {
        const cleaned = (typeof GpxMap !== 'undefined') ? GpxMap.cleanPoints(points) : [];

        if (cleaned.length < 2) {
            return [];
        }

        const raw = [];
        let metres = 0;
        let lastEle = null;
        let hasEle = false;

        cleaned.forEach((point, index) => {
            if (index > 0) {
                metres += this.distanceMeters(cleaned[index - 1], point);
            }

            const ele = Number(point[2]);

            if (point[2] !== null && point[2] !== undefined && isFinite(ele)) {
                lastEle = ele;
                hasEle = true;
            }

            raw.push({
                km: metres / 1000,
                ele: lastEle,
                lat: Number(point[0]),
                lon: Number(point[1])
            });
        });

        if (!hasEle) {
            return [];
        }

        // body na začátku bez výšky: doplní se první známá hodnota
        const firstEle = raw.find((point) => point.ele !== null).ele;

        raw.forEach((point) => {
            if (point.ele === null) {
                point.ele = firstEle;
            }
        });

        if (raw.length <= this.ELEVATION_MAX_POINTS) {
            return raw;
        }

        const step = (raw.length - 1) / (this.ELEVATION_MAX_POINTS - 1);
        const sampled = [];

        for (let i = 0; i < this.ELEVATION_MAX_POINTS; i += 1) {
            sampled.push(raw[Math.round(i * step)]);
        }

        return sampled;
    },

    /** Nejbližší bod profilu ke vzdálenosti v km (null = prázdný profil). */
    nearestProfilePoint(profile, km) {
        const list = Array.isArray(profile) ? profile : [];
        const target = Number(km);

        if (!list.length || !isFinite(target)) {
            return null;
        }

        let best = list[0];
        let bestDiff = Math.abs(best.km - target);

        list.forEach((point) => {
            const diff = Math.abs(point.km - target);

            if (diff < bestDiff) {
                best = point;
                bestDiff = diff;
            }
        });

        return best;
    },

    /** Pin v mapě detailu na bodu profilu (hover nad grafem výšky). */
    showProfilePin(point) {
        const map = this.activityMap;

        if (!point || !map || typeof map.showPin !== 'function') {
            return false;
        }

        return map.showPin(point.lat, point.lon);
    },

    /** Sundá pin z mapy detailu (konec hoveru nad grafem výšky). */
    hideProfilePin() {
        const map = this.activityMap;

        return (map && typeof map.hidePin === 'function') ? map.hidePin() : false;
    },

    /**
     * Napojí pohyb myši nad grafem výšky na pin v mapě: z pixelu se přes
     * `chart.pointer.getCoordinates()` zjistí kilometry a z nich nejbližší
     * bod profilu, který se v mapě zvýrazní (GpxMap.showPin). Po opuštění
     * grafu pin zmizí.
     *
     * @param {Array<Object>} profile výstup elevationProfile()
     * @returns {boolean} true = události napojené
     */
    bindElevationHover(profile) {
        const chart = this.detailCharts.elevation;
        const container = chart && chart.container;
        const list = Array.isArray(profile) ? profile : [];

        if (!container || typeof chart.pointer === 'undefined' || !list.length) {
            return false;
        }

        const move = (event) => {
            if (!chart.pointer || typeof chart.pointer.getCoordinates !== 'function') {
                return;
            }

            const rect = container.getBoundingClientRect();
            const coords = chart.pointer.getCoordinates({
                chartX: event.clientX - rect.left,
                chartY: event.clientY - rect.top
            });
            const xAxis = (coords && Array.isArray(coords.xAxis)) ? coords.xAxis : [];
            const km = xAxis.length ? Number(xAxis[0].value) : NaN;

            if (!isFinite(km)) {
                return;
            }

            this.showProfilePin(this.nearestProfilePoint(list, km));
        };

        const leave = () => this.hideProfilePin();

        container.addEventListener('mousemove', move);
        container.addEventListener('mouseleave', leave);

        this.profileHandlers = { container: container, move: move, leave: leave };

        return true;
    },

    /** Kilometry s jedním desetinným místem („12,4 km“). */
    kmText(km) {
        const value = Number(km);

        if (!isFinite(value)) {
            return '';
        }

        return value.toLocaleString('cs-CZ', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' km';
    },

    /**
     * Graf výškového profilu pod mapou (nižší než tempo/kadence). Osa X jsou
     * ujeté kilometry, osa Y nadmořská výška; hover nad grafem ukáže pin
     * na stejném místě trasy v mapě.
     *
     * @returns {Object|null} instance grafu (null = bez výšek / bez Highcharts)
     */
    drawElevationChart(detail) {
        const el = this.els.activityElevationChart || document.getElementById('gpxActivityElevationChart');
        const wrap = this.els.activityElevationWrap || document.getElementById('gpxActivityElevationWrap');
        const meta = this.els.activityElevationMeta || document.getElementById('gpxActivityElevationMeta');
        const profile = this.elevationProfile(detail && detail.points);

        this.resetElevationProfile();

        if (!el || profile.length < 2 || typeof Highcharts === 'undefined') {
            return null;
        }

        const self = this;
        const elevation = profile.map((point) => Math.round(point.ele));
        const data = profile.map((point, index) => [
            Math.round(point.km * 1000) / 1000,
            elevation[index]
        ]);

        // karta musí být vidět dřív, než Highcharts změří kontejner – jinak
        // by graf vznikl s nulovou šířkou a zůstal tak
        if (wrap) {
            wrap.classList.remove('d-none');
        }

        el.classList.remove('stats-chart-empty');
        el.textContent = '';

        this.detailCharts.elevation = Highcharts.chart(el, {
            chart: {
                type: 'area',
                height: 170,
                backgroundColor: 'transparent',
                spacing: [6, 10, 4, 6]
            },
            title: { text: null },
            xAxis: {
                crosshair: { width: 1, color: '#adb5bd' },
                labels: {
                    formatter: function () {
                        return self.kmText(this.value);
                    },
                    style: { fontSize: '10px' }
                }
            },
            yAxis: {
                title: { text: null },
                labels: {
                    formatter: function () {
                        return self.number(this.value) + ' m';
                    },
                    style: { fontSize: '10px' }
                },
                startOnTick: false,
                endOnTick: false
            },
            tooltip: {
                formatter: function () {
                    return '<b>' + self.kmText(this.x) + '</b><br>'
                        + self.number(Math.round(this.y)) + ' m n. m.';
                }
            },
            legend: { enabled: false },
            plotOptions: {
                area: {
                    animation: false,
                    lineWidth: 1.5,
                    marker: { enabled: false },
                    stickyTracking: true,
                    color: '#198754',
                    fillColor: 'rgba(25, 135, 84, .18)'
                }
            },
            credits: { enabled: false },
            accessibility: {
                enabled: true,
                description: 'Výškový profil trasy podle ujetých kilometrů.'
            },
            series: [{
                name: 'Výška',
                data: data,
                color: '#198754',
                fillColor: 'rgba(25, 135, 84, .18)'
            }]
        });

        if (meta) {
            const min = Math.min.apply(null, elevation);
            const max = Math.max.apply(null, elevation);

            meta.textContent = this.number(Math.round(min)) + '–' + this.number(Math.round(max))
                + ' m · ' + this.kmText(profile[profile.length - 1].km);
        }

        this.bindElevationHover(profile);

        return this.detailCharts.elevation;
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

    /* ---------------- čísla pro detail ---------------- */

    /** Mezičasy po kilometrech z raw JSON (jen ty s kladným časem). */
    activitySplits(activity) {
        // `time_s` je kumulativní čas průletu km – pro graf se přepočítá
        // na čas na kilometr ve splitLaps()
        const raw = (activity && activity.raw_analysis_json) || {};

        if (!Array.isArray(raw.splits)) {
            return [];
        }

        return raw.splits.filter((split) => split && Number(split.time_s) > 0);
    },

    /**
     * Mezičasy jako čas na kilometr (ne kumulativní čas).
     *
     * Parser i API ukládají `splits[].time_s` jako čas průletu kilometru od
     * startu (1. km = 5:00, 2. km = 10:00, 3. km = 15:00). Graf tempa má ale
     * ukazovat čas jednotlivých kilometrů, takže se počítá rozdíl proti
     * předchozímu splitu; `cumulative` zůstává pro tooltip.
     *
     * @param {Array<Object>} splits výstup activitySplits()
     * @returns {Array<Object>} splits s `time_s` = čas na km a `cumulative`
     */
    splitLaps(splits) {
        let previous = 0;

        return (Array.isArray(splits) ? splits : []).map((split) => {
            const cumulative = Math.max(0, Math.round(Number(split.time_s) || 0));
            const lap = Math.max(0, cumulative - previous);

            previous = Math.max(previous, cumulative);

            return Object.assign({}, split, {
                time_s: lap,
                cumulative: cumulative
            });
        });
    },

    /**
     * Tempo v sekundách na kilometr: primárně `raw.avg_pace_s_per_km`,
     * jinak dopočet z průměrné rychlosti (m/s). 0 = tempo neznáme.
     */
    paceSeconds(activity) {
        const raw = (activity && activity.raw_analysis_json) || {};
        const saved = Number(raw.avg_pace_s_per_km);

        if (isFinite(saved) && saved > 0) {
            return saved;
        }

        const speed = Number(activity && activity.avg_speed_mps);

        return (isFinite(speed) && speed > 0) ? 1000 / speed : 0;
    },

    /** Sekundy na km -> „5:12“ (tempo). */
    paceText(seconds) {
        const total = Math.round(Number(seconds) || 0);

        if (total <= 0) {
            return '–';
        }

        const pad = (n) => String(n).padStart(2, '0');

        return Math.floor(total / 60) + ':' + pad(total % 60);
    },

    /** Rychlost m/s -> „10,4 km/h“ ('' = neznámá). */
    speedText(mps) {
        const speed = Number(mps);

        if (!isFinite(speed) || speed <= 0) {
            return '';
        }

        return (speed * 3.6).toLocaleString('cs-CZ', { maximumFractionDigits: 1 }) + ' km/h';
    },

    /** Číslo s oddělovačem tisíců (cs-CZ). */
    number(value) {
        return (Number(value) || 0).toLocaleString('cs-CZ');
    },

    /** Poznámka pod grafy: co soubor obsahoval a co je dopočítané. */
    detailNote(detail) {
        const raw = (detail && detail.raw_analysis_json) || {};
        const splits = this.activitySplits(detail);
        const parts = [];

        if (splits.length) {
            const estimated = splits.filter((split) => split.estimated).length;
            parts.push(splits.length + ' mezičasů po km'
                + (estimated ? ' (' + estimated + ' dopočítaných z kol)' : ''));
        } else {
            parts.push('Soubor neobsahuje mezičasy po kilometrech – tempo je jen průměr a maximum.');
        }

        if (!Number(detail.avg_cadence) && !Number(raw.max_cadence)) {
            parts.push('Kadence v souboru není.');
        }

        if (raw.hr_zones_source === 'points') {
            parts.push('HR zóny z trackpointů.');
        } else if (raw.hr_zones_source === 'laps') {
            parts.push('HR zóny odhadem z průměrů kol.');
        }

        if (Array.isArray(raw.warnings) && raw.warnings.length) {
            parts.push('Upozornění: ' + raw.warnings.join('; '));
        }

        return parts.join(' · ');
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
    },

    /** Barvy sloupců podle sportu (měsíční graf vzdálenosti). */
    SPORT_COLORS: ['#0d6efd', '#198754', '#fd7e14', '#6f42c1', '#20c997', '#dc3545', '#ffc107'],

    /* ---------------- statistiky měsíce (fáze 8) ---------------- */

    /**
     * Součty z aktivit zobrazeného měsíce (bez dalšího requestu – data už
     * máme v `state.activities`). Vrací i data pro grafy: kumulativní
     * vzdálenost po dnech a vzdálenost podle sportu.
     */
    monthStatsData() {
        const list = this.monthList();
        const stats = {
            count: list.length,
            distance_m: 0,
            duration_s: 0,
            moving_time_s: 0,
            elevation_gain_m: 0,
            hr_sum: 0,
            hr_count: 0,
            max_hr: 0,
            zones: [0, 0, 0, 0, 0],
            by_day: [],
            by_sport: []
        };

        const days = {};
        const sports = {};

        list.forEach((activity) => {
            const meters = Number(activity.distance_m) || 0;
            const seconds = Number(activity.duration_s) || 0;
            const iso = String(activity.activity_date || '').slice(0, 10);

            stats.distance_m += meters;
            stats.duration_s += seconds;
            stats.moving_time_s += Number(activity.moving_time_s) || 0;
            stats.elevation_gain_m += Number(activity.elevation_gain_m) || 0;

            if (Number(activity.avg_hr) > 0) {
                stats.hr_sum += Number(activity.avg_hr);
                stats.hr_count += 1;
            }

            stats.max_hr = Math.max(stats.max_hr, Number(activity.max_hr) || 0);

            this.activityZones(activity).forEach((value, index) => {
                stats.zones[index] += value;
            });

            if (iso) {
                days[iso] = (days[iso] || 0) + meters;
            }

            const label = this.activitySport(activity) || 'Neuvedeno';
            const icon = activity.sport_icon || 'bi-activity';
            const key = label + '|' + icon;

            if (!sports[key]) {
                sports[key] = { label: label, icon: icon, distance_m: 0, duration_s: 0, count: 0 };
            }

            sports[key].distance_m += meters;
            sports[key].duration_s += seconds;
            sports[key].count += 1;
        });

        let cumulative = 0;

        stats.by_day = Object.keys(days).sort().map((iso) => {
            cumulative += days[iso];

            return {
                iso: iso,
                day: Number(iso.slice(8, 10)),
                distance_m: days[iso],
                cumulative_m: cumulative
            };
        });

        stats.by_sport = Object.keys(sports)
            .map((key) => sports[key])
            .sort((a, b) => (b.distance_m - a.distance_m) || (b.count - a.count));

        return stats;
    },






    /**
     * Karta statistik pod mřížkou: KPI, HR zóny a dva grafy.
     * Prázdný měsíc kartu schová (a zruší grafy, aby nezůstaly viset).
     */
    renderMonthStats() {
        const card = this.els.monthStats;

        if (!card) {
            return null;
        }

        const stats = this.monthStatsData();
        const visible = stats.count > 0;

        card.style.display = visible ? '' : 'none';

        if (!visible) {
            this.destroyMonthCharts();
            this.monthChartsSignature = '';

            return null;
        }

        if (this.els.monthStatsSubtitle) {
            this.els.monthStatsSubtitle.textContent = this.monthTitle() + ' · ' + this.countLabel(stats.count);
        }

        this.renderMonthKpi(stats);
        this.renderMonthZones(stats);

        // stejná data jako minule a grafy existují -> jen je nech být
        const signature = this.monthChartSignature(stats);

        if (signature === this.monthChartsSignature
            && this.monthCharts.distance && this.monthCharts.sport) {
            return card;
        }

        this.monthChartsSignature = signature;
        this.drawMonthCharts(stats);

        return card;
    },

    /** Podpis dat měsíční karty – podle něj se pozná, zda grafy překreslit. */
    monthChartSignature(stats) {
        return [
            this.monthKey(),
            stats.count,
            stats.distance_m,
            stats.duration_s,
            stats.zones.join('-'),
            stats.by_day.map((day) => day.day + ':' + day.distance_m).join(','),
            stats.by_sport.map((row) => row.label + ':' + row.distance_m).join(',')
        ].join('|');
    },

    /** Čtyři KPI karty měsíce (aktivity, km, čas, stoupání + tepy). */
    renderMonthKpi(stats) {
        const container = this.els.monthKpi;

        if (!container) {
            return null;
        }

        container.textContent = '';

        const avgHr = stats.hr_count ? Math.round(stats.hr_sum / stats.hr_count) : 0;
        const hrSub = avgHr
            ? 'Ø ' + avgHr + ' bpm' + (stats.max_hr ? ' · max ' + stats.max_hr : '')
            : '';

        const specs = [
            {
                key: 'month-count',
                icon: 'bi-activity',
                title: 'Aktivity',
                value: String(stats.count),
                sub: this.countLabel(stats.by_day.length, 'den s aktivitou', 'dny s aktivitou', 'dní s aktivitou'),
                variant: 'primary'
            },
            {
                key: 'month-distance',
                icon: 'bi-signpost-split',
                title: 'Vzdálenost',
                value: Ui.fmtDistance(stats.distance_m) || '–',
                sub: stats.distance_m > 0
                    ? 'Ø ' + Ui.fmtDistance(stats.distance_m / Math.max(1, stats.count)) + ' na aktivitu'
                    : '',
                variant: 'success'
            },
            {
                key: 'month-duration',
                icon: 'bi-stopwatch',
                title: 'Čas',
                value: Ui.fmtTime(stats.duration_s) || '–',
                sub: stats.moving_time_s > 0 ? 'v pohybu ' + Ui.fmtTime(stats.moving_time_s) : '',
                variant: 'info'
            },
            {
                key: 'month-elevation',
                icon: 'bi-graph-up-arrow',
                title: 'Stoupání',
                value: stats.elevation_gain_m > 0 ? this.number(stats.elevation_gain_m) + ' m' : '–',
                sub: hrSub,
                variant: 'warning'
            }
        ];

        specs.forEach((spec) => {
            const col = document.createElement('div');
            col.className = 'col-6 col-lg-3';
            col.appendChild(Ui.buildStatCard(spec));
            container.appendChild(col);
        });

        return container;
    },

    /** HR zóny měsíce: sdílený bar + hláška, když zóny nejsou vyplněné. */
    renderMonthZones(stats) {
        const holder = this.els.monthZoneBar;
        const empty = this.els.monthZoneEmpty;
        const totalEl = this.els.monthZoneTotal;

        if (!holder) {
            return null;
        }

        holder.textContent = '';

        const total = stats.zones.reduce((sum, value) => sum + value, 0);
        const bar = Ui.buildZoneBar(stats.zones);

        if (bar) {
            holder.appendChild(bar);

            if (empty) {
                empty.classList.add('d-none');
            }

            if (totalEl) {
                totalEl.textContent = Ui.fmtTime(total) + ' v zónách';
            }
        } else {
            if (empty) {
                empty.classList.remove('d-none');
            }

            if (totalEl) {
                totalEl.textContent = '';
            }
        }

        return holder;
    },


    /* ---------------- grafy měsíce ---------------- */

    /** Zruší Highcharts instance měsíční karty. */
    destroyMonthCharts() {
        ['distance', 'sport'].forEach((key) => {
            const chart = this.monthCharts[key];

            if (chart && typeof chart.destroy === 'function') {
                try {
                    chart.destroy();
                } catch (e) {
                    // graf už mohl být z DOM odstraněn – nic se neděje
                }
            }

            this.monthCharts[key] = null;
        });

        return null;
    },

    /** Text místo grafu v měsíční kartě (chybí data / Highcharts). */
    monthChartPlaceholder(chartId, text) {
        const el = document.getElementById(chartId);

        if (!el) {
            return null;
        }

        el.textContent = '';
        el.classList.add('stats-chart-empty');
        const p = document.createElement('p');
        p.className = 'text-muted small text-center mb-0 px-3';
        p.textContent = text;
        el.appendChild(p);

        return el;
    },

    /** Vykreslí oba grafy měsíce (bez Highcharts ukáže text místo grafu). */
    drawMonthCharts(stats) {
        const distanceEl = document.getElementById('gpxMonthDistanceChart');
        const sportEl = document.getElementById('gpxMonthSportChart');

        if (!distanceEl || !sportEl) {
            return null;
        }

        this.destroyMonthCharts();
        [distanceEl, sportEl].forEach((el) => {
            el.classList.remove('stats-chart-empty');
            el.textContent = '';
        });

        if (typeof Highcharts === 'undefined') {
            this.monthChartPlaceholder('gpxMonthDistanceChart', 'Graf se nepodařilo načíst (Highcharts není dostupný).');
            this.monthChartPlaceholder('gpxMonthSportChart', 'Graf se nepodařilo načíst (Highcharts není dostupný).');

            return null;
        }

        Ui.initHighcharts();
        this.drawMonthDistanceChart(stats);
        this.drawMonthSportChart(stats);

        return true;
    },

    /** Graf 1: kumulativní vzdálenost v měsíci (jen dny s aktivitou). */
    drawMonthDistanceChart(stats) {
        if (!stats.by_day.length) {
            this.monthChartPlaceholder('gpxMonthDistanceChart', 'V tomto měsíci nejsou data.');

            return null;
        }

        const monthName = Ui.MONTH_NAMES[this.state.month] || '';

        this.monthCharts.distance = Highcharts.chart('gpxMonthDistanceChart', {
            chart: {
                type: 'area',
                height: this.MONTH_CHART_HEIGHT,
                backgroundColor: 'transparent',
                spacing: [8, 12, 6, 6]
            },
            title: { text: null },
            xAxis: {
                categories: stats.by_day.map((day) => day.day + '.'),
                tickLength: 0,
                labels: { style: { fontSize: '10px' } }
            },
            yAxis: {
                min: 0,
                title: { text: 'km' },
                labels: { style: { fontSize: '10px' } }
            },
            tooltip: {
                formatter: function () {
                    const day = stats.by_day[this.index] || null;

                    if (!day) {
                        return false;
                    }

                    const parts = [
                        Ui.fmtDistance(day.distance_m) || '0 km',
                        'celkem ' + (Ui.fmtDistance(day.cumulative_m) || '0 km')
                    ];

                    return '<b>' + day.day + '. ' + monthName + '</b><br>' + parts.join(' · ');
                }
            },
            legend: { enabled: false },
            plotOptions: {
                area: {
                    lineWidth: 2,
                    color: '#0d6efd',
                    fillColor: 'rgba(13, 110, 253, .12)',
                    marker: { enabled: true, radius: 3 },
                    animation: false
                }
            },
            credits: { enabled: false },
            accessibility: {
                enabled: true,
                description: 'Kumulativní vzdálenost v průběhu měsíce.'
            },
            series: [{
                name: 'Kumulativně',
                data: stats.by_day.map((day) => Math.round(day.cumulative_m / 100) / 10)
            }]
        });

        return this.monthCharts.distance;
    },


    /** Graf 2: vzdálenost podle sportu v měsíci (sloupce). */
    drawMonthSportChart(stats) {
        const total = stats.by_sport.reduce((sum, row) => sum + row.distance_m, 0);

        if (!stats.by_sport.length) {
            this.monthChartPlaceholder('gpxMonthSportChart', 'V tomto měsíci nejsou data.');

            return null;
        }

        if (total <= 0) {
            this.monthChartPlaceholder('gpxMonthSportChart', 'Aktivity v tomto měsíci nemají vzdálenost.');

            return null;
        }

        const self = this;

        this.monthCharts.sport = Highcharts.chart('gpxMonthSportChart', {
            chart: {
                type: 'column',
                height: this.MONTH_CHART_HEIGHT,
                backgroundColor: 'transparent',
                spacing: [8, 12, 6, 6]
            },
            title: { text: null },
            xAxis: {
                categories: stats.by_sport.map((row) => row.label),
                tickLength: 0,
                labels: {
                    rotation: stats.by_sport.length > 4 ? -30 : 0,
                    style: { fontSize: '10px' }
                }
            },
            yAxis: {
                min: 0,
                title: { text: 'km' },
                labels: { style: { fontSize: '10px' } }
            },
            tooltip: {
                formatter: function () {
                    const row = stats.by_sport[this.index] || null;

                    if (!row) {
                        return false;
                    }

                    const parts = [Ui.fmtDistance(row.distance_m) || '0 km'];

                    if (row.duration_s > 0) {
                        parts.push(Ui.fmtTime(row.duration_s));
                    }

                    parts.push(self.countLabel(row.count));

                    return '<b>' + row.label + '</b><br>' + parts.join(' · ');
                }
            },
            legend: { enabled: false },
            plotOptions: {
                column: {
                    borderWidth: 0,
                    borderRadius: 3,
                    animation: false,
                    dataLabels: {
                        enabled: true,
                        formatter: function () {
                            return this.y > 0 ? self.number(this.y) + ' km' : '';
                        },
                        style: { fontSize: '10px', fontWeight: 'normal' }
                    }
                }
            },
            credits: { enabled: false },
            accessibility: {
                enabled: true,
                description: 'Vzdálenost podle sportů v zobrazeném měsíci.'
            },
            series: [{
                name: 'Vzdálenost',
                data: stats.by_sport.map((row, index) => ({
                    y: Math.round(row.distance_m / 100) / 10,
                    color: this.SPORT_COLORS[index % this.SPORT_COLORS.length]
                }))
            }]
        });

        return this.monthCharts.sport;
    }
};

