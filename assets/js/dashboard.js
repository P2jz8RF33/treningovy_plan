/**
 * Dashboard – logika stránky dashboard.php (routa #/dashboard, „Přehled (Plán + GPX)“).
 *
 * Ostatní (modaly, knihovna, statistiky, GPX data i statistiky GPX) je
 * stávající kód z index.php; tenhle modul řeší jen dashboard:
 *
 *   1. Přidá do App routu #/dashboard (výchozí routa dashboard.php) a obalením
 *      App.route() / App.refreshCalendar() / GpxCalendar.refresh() hlídá, aby
 *      se dashboard po každé změně dat překreslil. Žádný existující soubor se
 *      neměnil, jen se za běhu obalují hotové funkce.
 *   2. Načte data ze stávajících API:
 *        GET /api/day_trainings.php?plan_id=N   (tréninky plánu včetně items)
 *        GET /api/plan_days.php?plan_id=N       (id dnů plánu – i prázdných)
 *        GET /api/gpx_activities.php?month=RRRR-MM&points=1 (aktivity + body tras)
 *   3. Měsíční mřížka se dvojími daty (plán + GPX): barva buňky podle stavu dne
 *      (zelená = splněno, žlutá = částečně, červená = nesplněno, bílá =
 *      naplánováno/budoucí), jména tréninků s ikonou sportu a dole GPX štítky.
 *   4. Inspektor dne: tréninky plánu (každý s vlastním „Splněno“ – PUT
 *      /api/day_trainings.php?id=N&action=completed), GPX aktivity dne (klik =
 *      detail aktivity, hover = zvýraznění trasy) a mapa všech tras dne.
 *   5. „Akce“ (nový plán / default / kopie / smazat / sporty) volá stávající
 *      App.* a modaly – jen s jinými ID, aby se nebily s lištou kalendáře.
 *
 * Formátování a texty aktivit berou hotové pomocné funkce Ui (fmtDate,
 * fmtTime, fmtDistance, isoDate, monthCells, MONTH_NAMES) a GpxCalendar
 * (activityName, activityTime), takže se logika s aplikací nerozchází.
 */
const Dashboard = {
    /** Routa dashboardu (hash). */
    ROUTE: '#/dashboard',

    /** Názvy dnů pro hlavičku inspektoru, index = Ui.weekdayIndex() (0 = pondělí). */
    DAY_NAMES: ['Pondělí', 'Úterý', 'Středa', 'Čtvrtek', 'Pátek', 'Sobota', 'Neděle'],

    /** Kolik tréninků se vejde do buňky dne (zbytek schová „+N“). */
    MAX_PLAN_ROWS: 3,

    /**
     * Stav dashboardu. `year`/`month` je zobrazený měsíc, `selected` vybraný
     * den (YYYY-MM-DD). Data se drží pro zobrazený měsíc (GPX) a pro celý plán
     * (tréninky) – stejně jako to dělá kalendář plánů.
     */
    state: {
        year: 0,
        month: 0,
        selected: '',
        plan: null,
        days: [],
        trainings: [],
        trainingsByDate: new Map(),
        dayIdsByDate: new Map(),
        gpxRows: [],
        gpxByDate: {},
        loading: false,
        loaded: false,
        error: '',
        seq: 0
    },

    /** Cache elementů dashboardu (plní init). */
    els: null,
    bound: false,

    /** Instance GpxMap nad #dashDayMap (null = ještě nevznikla / bez tras). */
    dayMap: null,

    /* ---------------- inicializace ---------------- */

    /** Jednorázová inicializace: cache elementů + napojení tlačítek. */
    init() {
        if (this.bound) {
            return;
        }

        const root = document.getElementById('view-dashboard');

        if (!root) {
            return;
        }

        this.els = {
            planBtn: document.getElementById('dashPlanBtn'),
            planLabel: document.getElementById('dashPlanLabel'),
            planMenu: document.getElementById('dashPlanMenu'),
            gpxChip: document.getElementById('dashGpxChipText'),
            planChip: document.getElementById('dashPlanChipText'),

            newPlan: document.getElementById('dashBtnNewPlan'),
            setDefault: document.getElementById('dashBtnSetDefaultPlan'),
            copyPlan: document.getElementById('dashBtnCopyPlan'),
            deletePlan: document.getElementById('dashBtnDeletePlan'),
            editSports: document.getElementById('dashBtnEditSports'),

            dayTitle: document.getElementById('dashDayTitle'),
            dayBadge: document.getElementById('dashDayBadge'),
            dayTotal: document.getElementById('dashDayTotal'),
            planHeading: document.getElementById('dashPlanHeading'),
            editDay: document.getElementById('dashEditDayBtn'),
            planList: document.getElementById('dashPlanList'),
            planEmpty: document.getElementById('dashPlanEmpty'),
            planNote: document.getElementById('dashPlanNote'),
            gpxCount: document.getElementById('dashGpxCount'),
            gpxList: document.getElementById('dashGpxList'),
            gpxEmpty: document.getElementById('dashGpxEmpty'),

            mapHeading: document.getElementById('dashMapHeading'),
            mapMeta: document.getElementById('dashMapMeta'),
            dayMap: document.getElementById('dashDayMap'),
            mapEmpty: document.getElementById('dashMapEmpty'),

            monthTitle: document.getElementById('dashMonthTitle'),
            prev: document.getElementById('dashPrevMonth'),
            next: document.getElementById('dashNextMonth'),
            today: document.getElementById('dashToday'),
            grid: document.getElementById('dashGrid'),
            monthSummary: document.getElementById('dashMonthSummary')
        };

        const now = new Date();

        this.state.year = now.getFullYear();
        this.state.month = now.getMonth();
        this.state.selected = Ui.isoDate(now);

        this.bindButtons();

        // modaly (detail aktivity, seznam dne) jsou z GpxCalendar – ten si musí
        // načíst své elementy, protože jeho init() se na dashboardu nevolá
        if (typeof GpxCalendar !== 'undefined' && typeof GpxCalendar.cacheEls === 'function') {
            try {
                GpxCalendar.cacheEls();
            } catch (e) {
                // bez modalu funguje dashboard dál, jen detail aktivity nepůjde otevřít
            }
        }

        this.bound = true;
        this.renderPlanBar();
    },

    /** Napojení tlačítek dashboardu (kalendář, Akce, úprava dne, výběr plánu). */
    bindButtons() {
        const els = this.els;

        if (els.prev) {
            els.prev.addEventListener('click', () => this.shiftMonth(-1));
        }

        if (els.next) {
            els.next.addEventListener('click', () => this.shiftMonth(1));
        }

        if (els.today) {
            els.today.addEventListener('click', () => this.goToday());
        }

        if (els.editDay) {
            els.editDay.addEventListener('click', () => this.openDayModal());
        }

        // vlastní dropdown plánu (app.js obsluhuje jen lištu kalendáře)
        if (els.planMenu) {
            els.planMenu.addEventListener('click', (e) => {
                const item = e.target.closest('[data-dash-plan-id]');

                if (item && typeof App !== 'undefined') {
                    App.selectPlan(Number(item.getAttribute('data-dash-plan-id')));
                }
            });
        }

        // Akce plánu – stejná logika jako v liště kalendáře (App / modaly)
        if (els.newPlan) {
            els.newPlan.addEventListener('click', () => {
                if (typeof PlanModal !== 'undefined') {
                    PlanModal.open();
                }
            });
        }

        if (els.setDefault) {
            els.setDefault.addEventListener('click', () => {
                if (typeof App !== 'undefined') {
                    App.setDefaultPlan();
                }
            });
        }

        if (els.copyPlan) {
            els.copyPlan.addEventListener('click', () => {
                if (typeof CopyPlanModal !== 'undefined' && typeof App !== 'undefined') {
                    CopyPlanModal.open(App.currentPlan());
                }
            });
        }

        if (els.deletePlan) {
            els.deletePlan.addEventListener('click', () => {
                if (typeof App !== 'undefined') {
                    App.deletePlan();
                }
            });
        }

        if (els.editSports) {
            els.editSports.addEventListener('click', () => {
                if (typeof SportModal !== 'undefined') {
                    SportModal.open();
                }
            });
        }
    },

    /** Je dashboard zrovna aktivní routa? (podle hashe) */
    isActive() {
        if (typeof App === 'undefined' || typeof App.parseHash !== 'function') {
            return false;
        }

        return App.parseHash().route === this.ROUTE;
    },

    /** Vstup na routu #/dashboard – inicializace + načtení dat. */
    activate() {
        this.init();

        if (!this.els) {
            return null;
        }

        return this.load();
    },

    /** Obnova dat po změně (plán, trénink, aktivita) – drží měsíc i vybraný den. */
    reload() {
        this.init();

        if (!this.els) {
            return null;
        }

        return this.load();
    },

    /** Aktuální plán z App (nebo null). */
    currentPlan() {
        if (typeof App === 'undefined' || typeof App.currentPlan !== 'function') {
            return null;
        }

        const plan = App.currentPlan();

        return plan && plan.id ? plan : null;
    },

    /* ---------------- načítání dat ---------------- */

    /**
     * Načte tréninky plánu, dny plánu a GPX aktivity zobrazeného měsíce
     * (paralelně) a překreslí celý dashboard. Starší odpověď nesmí přepsat
     * novější (hlídá `seq` – rychlé přepínání měsíců/plánů).
     *
     * @returns {Promise<object|null>} stav dashboardu (null = odpověď se zahodila)
     */
    async load() {
        this.init();

        if (!this.els) {
            return null;
        }

        const seq = ++this.state.seq;
        const plan = this.currentPlan();
        const planId = plan ? Number(plan.id) : null;

        this.state.loading = true;

        let gpxRows = [];
        let trainings = [];
        let days = [];
        let gpxError = '';

        try {
            const results = await Promise.all([
                Api.get('/api/gpx_activities.php', { month: this.monthKey(), points: 1 }),
                planId ? Api.get('/api/day_trainings.php', { plan_id: planId }) : Promise.resolve([]),
                planId ? Api.get('/api/plan_days.php', { plan_id: planId }) : Promise.resolve([])
            ]);

            gpxRows = Array.isArray(results[0]) ? results[0] : [];
            trainings = Array.isArray(results[1]) ? results[1] : [];
            days = Array.isArray(results[2]) ? results[2] : [];
        } catch (e) {
            gpxError = (e && e.message) ? e.message : 'data se nepodařilo načíst';
        }

        // mezitím se mohl změnit měsíc / plán -> tenhle (starší) výsledek zahodíme
        if (seq !== this.state.seq) {
            return null;
        }

        this.state.loading = false;
        this.state.loaded = true;
        this.state.plan = plan;
        this.state.gpxRows = gpxRows;
        this.state.gpxByDate = this.groupGpx(gpxRows);
        this.state.trainings = trainings;
        this.state.trainingsByDate = this.groupTrainings(trainings);
        this.state.days = days;
        this.state.dayIdsByDate = this.buildDayIds(days);
        this.state.error = gpxError;

        this.ensureSelection();

        this.renderPlanBar();
        this.renderToolbar();
        this.renderInspector();
        this.renderGrid();
        this.renderMonthSummary();
        this.renderDayMap();

        if (gpxError) {
            Ui.toast('Aktivity se nepodařilo načíst: ' + gpxError, 'danger');
        }

        return this.state;
    },

    /** Ploché pole aktivit -> mapa „YYYY-MM-DD“ -> pole aktivit. */
    groupGpx(rows) {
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

    /** Tréninky plánu -> mapa „YYYY-MM-DD“ -> pole tréninků. */
    groupTrainings(list) {
        const map = new Map();

        (Array.isArray(list) ? list : []).forEach((training) => {
            const iso = String((training && training.date) || '').slice(0, 10);

            if (!iso) {
                return;
            }

            if (!map.has(iso)) {
                map.set(iso, []);
            }

            map.get(iso).push(training);
        });

        return map;
    },

    /** Mapa datum -> plan_day_id z GET /api/plan_days.php (i pro prázdné dny). */
    buildDayIds(days) {
        const map = new Map();

        (Array.isArray(days) ? days : []).forEach((day) => {
            const iso = String((day && day.date) || '').slice(0, 10);
            const id = Number(day && day.id);

            if (iso && id > 0) {
                map.set(iso, id);
            }
        });

        return map;
    },

    /* ---------------- pomocné výpočty ---------------- */

    /** Měsíc pro API: „2026-12“. */
    monthKey() {
        return this.state.year + '-' + String(this.state.month + 1).padStart(2, '0');
    },

    /** Je den v zobrazeném měsíci? */
    inMonth(iso) {
        return String(iso || '').slice(0, 7) === this.monthKey();
    },

    /** Je den v rozsahu aktuálního plánu? */
    inPlanRange(iso) {
        const plan = this.state.plan;

        if (!plan || !plan.date_from || !plan.date_to) {
            return false;
        }

        const from = String(plan.date_from).slice(0, 10);
        const to = String(plan.date_to).slice(0, 10);
        const value = String(iso || '').slice(0, 10);

        return value !== '' && value >= from && value <= to;
    },

    /** Když vybraný den není v zobrazeném měsíci, vyber dnešek / první den měsíce. */
    ensureSelection() {
        if (this.inMonth(this.state.selected)) {
            return;
        }

        const todayIso = Ui.isoDate(new Date());

        this.state.selected = this.inMonth(todayIso)
            ? todayIso
            : this.isoOf(this.state.year, this.state.month, 1);
    },

    /** „YYYY-MM-DD“ -> Date (lokálně, bez posunu časového pásma); neplatné -> null. */
    parseIso(value) {
        const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);

        return match
            ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
            : null;
    },

    /** (rok, měsíc 0–11, den) -> „YYYY-MM-DD“. */
    isoOf(year, month, day) {
        return Ui.isoDate(new Date(year, month, day));
    },

    /** is_completed z API (boolean) – tolerantně i 1 / "1". */
    isCompleted(training) {
        const flag = training ? training.is_completed : null;

        return flag === true || flag === 1 || flag === '1';
    },

    /** plan_day_id vybraného dne (z tréninku, jinak z plan_days); null = neznámé. */
    dayPlanId(iso) {
        const trainings = this.state.trainingsByDate.get(iso) || [];

        for (let i = 0; i < trainings.length; i++) {
            const id = Number(trainings[i] && trainings[i].plan_day_id);

            if (id > 0) {
                return id;
            }
        }

        const id = this.state.dayIdsByDate.get(iso);

        return id ? Number(id) : null;
    },

    /**
     * Stav dne: `done` (všechny tréninky splněné), `trained` (aspoň jeden),
     * `missed` (nic a den už je tady / v minulosti), `planned` (budoucí),
     * `gpx` (bez plánu, ale s GPX aktivitou) nebo `none`.
     */
    dayState(iso, trainings, gpxList) {
        const list = Array.isArray(trainings) ? trainings : [];
        const todayIso = Ui.isoDate(new Date());

        if (list.length) {
            if (list.every((t) => this.isCompleted(t))) {
                return 'done';
            }

            if (list.some((t) => this.isCompleted(t))) {
                return 'trained';
            }

            return String(iso) > todayIso ? 'planned' : 'missed';
        }

        if (Array.isArray(gpxList) && gpxList.length) {
            return 'gpx';
        }

        return String(iso) > todayIso ? 'planned' : 'none';
    },

    /** Součet GPX aktivit (počet, metry, sekundy). */
    dayGpxTotals(list) {
        let count = 0;
        let meters = 0;
        let seconds = 0;

        (Array.isArray(list) ? list : []).forEach((activity) => {
            count += 1;
            meters += Number(activity && activity.distance_m) || 0;
            seconds += Number(activity && activity.duration_s) || 0;
        });

        return { count: count, meters: meters, seconds: seconds };
    },

    /** Součet GPX aktivit celého zobrazeného měsíce. */
    monthGpxTotals() {
        return this.dayGpxTotals(this.state.gpxRows);
    },

    /**
     * Plán v zobrazeném měsíci: kolik dnů s tréninkem je v rozsahu plánu
     * a kolik z nich je celých splněných (štítek „Plán splněn: 14 / 25 dnů“).
     */
    monthPlanStats() {
        let total = 0;
        let done = 0;

        this.state.trainingsByDate.forEach((trainings, iso) => {
            if (!this.inMonth(iso) || !this.inPlanRange(iso) || !trainings.length) {
                return;
            }

            total += 1;

            if (trainings.every((t) => this.isCompleted(t))) {
                done += 1;
            }
        });

        return { total: total, done: done };
    },

    /** 1 -> tvar[0], 2–4 -> tvar[1], jinak tvar[2] (české skloňování). */
    countWord(count, forms) {
        const n = Math.abs(Number(count) || 0);

        if (n === 1) {
            return forms[0];
        }

        return (n >= 2 && n <= 4) ? forms[1] : forms[2];
    },

    /* ---------------- vykreslování: lišta ---------------- */

    /** Vybraný plán v liště + položky dropdownu + stav tlačítek „Akce“. */
    renderPlanBar() {
        const els = this.els;

        if (!els) {
            return null;
        }

        const plans = (typeof App !== 'undefined' && Array.isArray(App.plans)) ? App.plans : [];
        const current = this.currentPlan();
        const hasPlan = current !== null;
        const isDefault = hasPlan && current.is_default === true;

        if (els.planLabel) {
            els.planLabel.textContent = hasPlan ? current.name : 'žádný';
        }

        if (els.planBtn) {
            els.planBtn.title = hasPlan
                ? Ui.fmtDate(current.date_from) + ' – ' + Ui.fmtDate(current.date_to)
                : 'Zatím žádný plán';
        }

        if (els.planMenu) {
            els.planMenu.textContent = '';

            if (!plans.length) {
                const li = document.createElement('li');
                const span = document.createElement('span');
                span.className = 'dropdown-item-text small text-muted';
                span.textContent = 'Zatím žádné plány';
                li.appendChild(span);
                els.planMenu.appendChild(li);
            } else {
                plans.forEach((plan) => els.planMenu.appendChild(this.buildPlanMenuItem(plan, current)));
            }
        }

        if (els.setDefault) {
            els.setDefault.disabled = !hasPlan || isDefault;
            els.setDefault.title = isDefault
                ? 'Tento plán je výchozí'
                : 'Nastavit tento plán jako výchozí';

            const icon = els.setDefault.querySelector('i');

            if (icon) {
                icon.className = 'bi ' + (isDefault ? 'bi-star-fill' : 'bi-star');
            }
        }

        if (els.copyPlan) {
            els.copyPlan.disabled = !hasPlan;
            els.copyPlan.title = hasPlan
                ? 'Zkopírovat plán „' + current.name + '“'
                : 'Zkopírovat plán';
        }

        if (els.deletePlan) {
            els.deletePlan.disabled = !hasPlan;
        }

        return els.planMenu || null;
    },

    /** Jedna položka dropdownu plánu (tlačítko s data-dash-plan-id). */
    buildPlanMenuItem(plan, current) {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'dropdown-item d-flex align-items-center gap-2';
        btn.setAttribute('data-dash-plan-id', String(plan.id));

        const name = document.createElement('span');
        name.className = 'text-truncate';
        name.textContent = plan.name;
        btn.appendChild(name);

        if (plan.is_default) {
            const star = document.createElement('i');
            star.className = 'bi bi-star-fill text-warning ms-auto flex-shrink-0';
            star.setAttribute('title', 'Výchozí plán');
            btn.appendChild(star);
        }

        if (current && Number(current.id) === Number(plan.id)) {
            btn.classList.add('active');
            btn.setAttribute('aria-current', 'true');
        }

        btn.title = Ui.fmtDate(plan.date_from) + ' – ' + Ui.fmtDate(plan.date_to);

        li.appendChild(btn);

        return li;
    },

    /** Štítky měsíce v liště: GPX souhrn (počet · km · čas) a splněné dny plánu. */
    renderToolbar() {
        const els = this.els;

        if (!els) {
            return;
        }

        const gpx = this.monthGpxTotals();

        if (els.gpxChip) {
            const parts = ['GPX: ' + gpx.count + ' ' + this.countWord(gpx.count, ['aktivita', 'aktivity', 'aktivit'])];

            if (gpx.meters > 0) {
                parts.push(Ui.fmtDistance(gpx.meters));
            }

            if (gpx.seconds > 0) {
                parts.push(Ui.fmtTime(gpx.seconds));
            }

            els.gpxChip.textContent = parts.join(' · ');
        }

        if (els.planChip) {
            const stats = this.monthPlanStats();

            els.planChip.textContent = stats.total
                ? 'Plán splněn: ' + stats.done + ' / ' + stats.total + ' ' + this.countWord(stats.total, ['den', 'dny', 'dní'])
                : 'Plán splněn: – / – dnů';
        }
    },

    /** Souhrn pod mřížkou: „Prosinec 2026: 32 aktivit · 110,6 km · 26:33:53“. */
    renderMonthSummary() {
        const els = this.els;

        if (!els || !els.monthSummary) {
            return;
        }

        const gpx = this.monthGpxTotals();
        const title = Ui.MONTH_NAMES[this.state.month] + ' ' + this.state.year;

        if (!gpx.count) {
            els.monthSummary.textContent = title + ': žádné GPX aktivity';
            return;
        }

        const parts = [title + ': ' + gpx.count + ' ' + this.countWord(gpx.count, ['aktivita', 'aktivity', 'aktivit'])];

        if (gpx.meters > 0) {
            parts.push(Ui.fmtDistance(gpx.meters));
        }

        if (gpx.seconds > 0) {
            parts.push(Ui.fmtTime(gpx.seconds));
        }

        els.monthSummary.textContent = parts.join(' · ');
    },

    /* ---------------- vykreslování: inspektor dne ---------------- */

    /**
     * Inspektor vybraného dne: hlavička (datum + stav + součet GPX), tréninky
     * plánu (každý s vlastním „Splněno“), GPX aktivity dne.
     *
     * @returns {{date: string, trainings: number, gpx: number}} přehled pro testy
     */
    renderInspector() {
        const els = this.els;

        if (!els) {
            return null;
        }

        const iso = this.state.selected;
        const trainings = this.state.trainingsByDate.get(iso) || [];
        const gpxList = this.state.gpxByDate[iso] || [];
        const plan = this.state.plan;
        const inRange = this.inPlanRange(iso);
        const date = this.parseIso(iso);

        // hlavička: „Pondělí 14. 12. 2026“ + stavový štítek
        if (els.dayTitle) {
            els.dayTitle.textContent = (date ? this.DAY_NAMES[Ui.weekdayIndex(date)] + ' ' : '') + Ui.fmtDate(iso);
        }

        const badge = this.dayBadge(iso, trainings, gpxList);

        if (els.dayBadge) {
            els.dayBadge.textContent = '';
            els.dayBadge.className = 'dash-badge ' + badge.cls;

            if (badge.icon) {
                const icon = document.createElement('i');
                icon.className = 'bi ' + badge.icon;
                icon.setAttribute('aria-hidden', 'true');
                els.dayBadge.appendChild(icon);
            }

            const text = document.createElement('span');
            text.textContent = badge.text;
            els.dayBadge.appendChild(text);
        }

        // součet GPX za den: „Celkem GPX: 2:14:52 · 10,6 km“
        const totals = this.dayGpxTotals(gpxList);

        if (els.dayTotal) {
            const parts = [];

            if (totals.seconds > 0) {
                parts.push(Ui.fmtTime(totals.seconds));
            }

            if (totals.meters > 0) {
                parts.push(Ui.fmtDistance(totals.meters));
            }

            if (!totals.count) {
                els.dayTotal.textContent = 'Bez GPX';
            } else if (parts.length) {
                els.dayTotal.textContent = 'Celkem GPX: ' + parts.join(' · ');
            } else {
                els.dayTotal.textContent = 'Celkem GPX: ' + totals.count + ' '
                    + this.countWord(totals.count, ['aktivita', 'aktivity', 'aktivit']);
            }
        }

        // tréninky plánu
        if (els.planHeading) {
            els.planHeading.textContent = trainings.length
                ? 'Tréninkový plán (' + trainings.length + ' '
                    + this.countWord(trainings.length, ['položka', 'položky', 'položek']) + ')'
                : 'Tréninkový plán';
        }

        // úprava dne jde jen pro den, který v plánu existuje (má plan_day_id)
        if (els.editDay) {
            els.editDay.disabled = !(plan && inRange && this.dayPlanId(iso));
        }

        if (els.planList) {
            els.planList.textContent = '';
            trainings.forEach((training) => els.planList.appendChild(this.buildPlanRow(training)));
        }

        let emptyText = '';
        let noteText = '';

        if (!plan) {
            noteText = 'Zatím žádný plán – vytvoř ho v „Akce → Nový plán“.';
        } else if (!inRange) {
            noteText = 'Den je mimo rozsah plánu „' + plan.name + '“ ('
                + Ui.fmtDate(plan.date_from) + ' – ' + Ui.fmtDate(plan.date_to) + ').';
        } else if (!trainings.length) {
            emptyText = 'Žádný trénink – přidej ho tlačítkem „Upravit den“.';
        }

        if (els.planEmpty) {
            if (emptyText) {
                els.planEmpty.textContent = emptyText;
            }

            els.planEmpty.classList.toggle('d-none', !emptyText);
        }

        if (els.planNote) {
            els.planNote.textContent = noteText;
            els.planNote.classList.toggle('d-none', !noteText);
        }

        // GPX aktivity dne
        if (els.gpxCount) {
            els.gpxCount.textContent = gpxList.length + ' '
                + this.countWord(gpxList.length, ['aktivita', 'aktivity', 'aktivit']);
        }

        if (els.gpxList) {
            els.gpxList.textContent = '';
            gpxList.forEach((activity) => els.gpxList.appendChild(this.buildGpxRow(activity)));
        }

        if (els.gpxEmpty) {
            els.gpxEmpty.classList.toggle('d-none', gpxList.length > 0);
        }

        return { date: iso, trainings: trainings.length, gpx: gpxList.length };
    },

    /** Řádek tréninku v inspektoru: ikona, název, položky, vlastní „Splněno“. */
    buildPlanRow(training) {
        const row = document.createElement('div');
        row.className = 'dash-plan-item' + (this.isCompleted(training) ? ' is-completed' : '');
        row.setAttribute('data-training-id', String(training && training.id !== undefined ? training.id : ''));
        row.title = 'Kliknutím otevřeš úpravu dne (přidání, úprava, smazání tréninku)';

        const main = document.createElement('div');
        main.className = 'dash-plan-main';

        const title = document.createElement('div');
        title.className = 'dash-plan-title';

        const icon = document.createElement('i');
        icon.className = 'bi ' + this.trainingIcon(training);
        icon.setAttribute('aria-hidden', 'true');

        const name = document.createElement('span');
        name.className = 'dash-plan-name';
        name.textContent = (training && training.name) || 'Trénink';

        title.append(icon, name);

        const meta = document.createElement('div');
        meta.className = 'dash-plan-meta';
        meta.textContent = this.trainingMeta(training);

        main.append(title, meta);

        const actions = document.createElement('div');
        actions.className = 'dash-plan-actions';

        const label = document.createElement('label');
        label.className = 'dash-check';
        label.title = 'Označit trénink jako splněný';

        const input = document.createElement('input');
        input.type = 'checkbox';
        input.className = 'dash-plan-toggle';
        input.checked = this.isCompleted(training);
        input.addEventListener('click', (e) => e.stopPropagation());
        input.addEventListener('change', () => this.toggleTraining(training, input));

        const text = document.createElement('span');
        text.textContent = 'Splněno';

        label.append(input, text);
        actions.appendChild(label);

        row.append(main, actions);

        // klik mimo zaškrtávací políčko = úprava dne v modalu
        row.addEventListener('click', (e) => {
            if (e.target.closest('.dash-plan-actions')) {
                return;
            }

            this.openDayModal();
        });

        return row;
    },

    /** Ikona sportu tréninku (první položka s ikonou), fallback obecná ikona. */
    trainingIcon(training) {
        const items = (training && Array.isArray(training.items)) ? training.items : [];

        for (let i = 0; i < items.length; i++) {
            if (items[i] && items[i].sport_icon) {
                return String(items[i].sport_icon);
            }
        }

        return 'bi-clipboard-check';
    },

    /** Popis tréninku jedním řádkem: „1 km běh · Stroje v parku 1:00:00“. */
    trainingMeta(training) {
        const items = (training && Array.isArray(training.items)) ? training.items : [];

        return items
            .map((item) => this.itemLabel(item))
            .filter((label) => !!label)
            .join(' · ');
    },

    /** Popisek položky tréninku (název + vzdálenost + čas) – stejný jako v kalendáři. */
    itemLabel(item) {
        const data = item || {};
        const parts = [String(data.name || data.sport_name || '').trim()];

        if (data.distance_m) {
            parts.push(Ui.fmtDistance(data.distance_m));
        }

        if (data.time_s) {
            parts.push(Ui.fmtTime(data.time_s));
        }

        return parts.filter((part) => !!part).join(', ');
    },

    /** Řádek GPX aktivity v inspektoru (ikona, název + start, údaje, „Detail →“). */
    buildGpxRow(activity) {
        const row = document.createElement('div');
        row.className = 'dash-gpx-row';
        row.setAttribute('data-activity-id', String(activity && activity.id !== undefined ? activity.id : ''));
        row.setAttribute('role', 'button');
        row.setAttribute('tabindex', '0');

        const iconWrap = document.createElement('span');
        iconWrap.className = 'dash-gpx-icon';

        const icon = document.createElement('i');
        icon.className = 'bi ' + ((activity && activity.sport_icon) || 'bi-activity');
        icon.setAttribute('aria-hidden', 'true');
        iconWrap.appendChild(icon);

        const main = document.createElement('div');
        main.className = 'dash-gpx-main';

        const title = document.createElement('div');
        title.className = 'dash-gpx-title';
        title.textContent = this.activityName(activity);

        const start = this.activityTime(activity);

        if (start) {
            const time = document.createElement('span');
            time.className = 'dash-gpx-time';
            time.textContent = start;
            title.appendChild(time);
        }

        const meta = document.createElement('div');
        meta.className = 'dash-gpx-meta';
        meta.textContent = this.gpxMeta(activity);

        main.append(title, meta);

        const link = document.createElement('span');
        link.className = 'dash-gpx-link';
        link.textContent = 'Detail →';

        row.append(iconWrap, main, link);

        const open = (e) => {
            if (e) {
                e.preventDefault();
                e.stopPropagation();
            }

            this.openActivity(activity, row);
        };

        row.addEventListener('click', open);
        row.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                open(e);
            }
        });

        // hover nad řádkem zvýrazní trasu v mapě dne a naopak
        row.addEventListener('mouseenter', () => this.highlightTrack(activity.id, true));
        row.addEventListener('mouseleave', () => this.highlightTrack(activity.id, false));

        return row;
    },

    /** Údaje aktivity jedním řádkem (bez času startu – ten je v titulku). */
    gpxMeta(activity) {
        if (!activity) {
            return '';
        }

        const parts = [];
        const distance = Ui.fmtDistance(activity.distance_m);
        const duration = Ui.fmtTime(activity.duration_s);

        if (distance) {
            parts.push(distance);
        }

        if (duration) {
            parts.push(duration);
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

    /** Název aktivity – stejná logika jako v GPX kalendáři (activity_name → sport). */
    activityName(activity) {
        if (typeof GpxCalendar !== 'undefined' && typeof GpxCalendar.activityName === 'function') {
            return GpxCalendar.activityName(activity);
        }

        return String((activity && (activity.activity_name || activity.sport_name)) || 'Aktivita');
    },

    /** Čas startu „08:15“ – stejná logika jako v GPX kalendáři. */
    activityTime(activity) {
        if (typeof GpxCalendar !== 'undefined' && typeof GpxCalendar.activityTime === 'function') {
            return GpxCalendar.activityTime(activity);
        }

        const raw = String((activity && activity.started_at) || '');
        const match = raw.match(/[T ](\d{2}):(\d{2})/);

        return match ? match[1] + ':' + match[2] : '';
    },

    /**
     * Stavový štítek dne: text, CSS třída a ikona.
     *
     * @returns {{text: string, cls: string, icon: string}}
     */
    dayBadge(iso, trainings, gpxList) {
        const list = Array.isArray(trainings) ? trainings : [];
        const gpx = Array.isArray(gpxList) ? gpxList.length : 0;
        const todayIso = Ui.isoDate(new Date());

        if (list.length) {
            const done = list.filter((t) => this.isCompleted(t)).length;

            if (done === list.length) {
                return {
                    text: 'Splněno (' + done + ' / ' + list.length + ')',
                    cls: 'dash-badge-good',
                    icon: 'bi-check-circle'
                };
            }

            if (done > 0) {
                return {
                    text: 'Částečně splněno (' + done + ' / ' + list.length + ')',
                    cls: 'dash-badge-partial',
                    icon: 'bi-hourglass-split'
                };
            }

            if (String(iso) > todayIso) {
                return { text: 'Naplánováno', cls: 'dash-badge-neutral', icon: 'bi-calendar-event' };
            }

            if (String(iso) === todayIso) {
                return { text: 'Čeká na splnění', cls: 'dash-badge-partial', icon: 'bi-hourglass-split' };
            }

            return { text: 'Nesplněno', cls: 'dash-badge-bad', icon: 'bi-x-circle' };
        }

        if (gpx) {
            return { text: 'GPX bez plánu', cls: 'dash-badge-gpx', icon: 'bi-activity' };
        }

        if (String(iso) > todayIso) {
            return { text: 'Budoucí', cls: 'dash-badge-neutral', icon: 'bi-calendar' };
        }

        return { text: 'Bez záznamu', cls: 'dash-badge-neutral', icon: '' };
    },

    /* ---------------- vykreslování: měsíční mřížka ---------------- */

    /** Vykreslí mřížku zobrazeného měsíce (7 sloupců, buňky s plánem + GPX). */
    renderGrid() {
        const els = this.els;

        if (!els || !els.grid) {
            return null;
        }

        const todayIso = Ui.isoDate(new Date());

        if (els.monthTitle) {
            els.monthTitle.textContent = Ui.MONTH_NAMES[this.state.month] + ' ' + this.state.year;
        }

        els.grid.textContent = '';

        const fragment = document.createDocumentFragment();

        Ui.monthCells(this.state.year, this.state.month).forEach((info) => {
            fragment.appendChild(this.buildCell(info, todayIso));
        });

        els.grid.appendChild(fragment);

        return els.grid;
    },

    /**
     * Buňka dne: číslo, stavová ikona / „Dnes“, jména tréninků s ikonou sportu
     * a dole GPX štítky (vzdálenost + počet) nebo textový stav.
     *
     * @param {{date: Date, iso: string, otherMonth: boolean}} info
     * @param {string} todayIso dnešní datum YYYY-MM-DD
     * @returns {HTMLElement}
     */
    buildCell(info, todayIso) {
        const iso = info.iso;
        const other = !!info.otherMonth;
        const trainings = other ? [] : (this.state.trainingsByDate.get(iso) || []);
        const gpxList = other ? [] : (this.state.gpxByDate[iso] || []);
        const state = other ? 'none' : this.dayState(iso, trainings, gpxList);
        const isToday = !other && iso === todayIso;

        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'dash-cell state-' + state;
        cell.setAttribute('data-date', iso);
        cell.setAttribute('data-state', state);
        cell.disabled = other;
        cell.title = Ui.fmtDate(iso) + (isToday ? ' (dnes)' : '');

        if (other) {
            cell.classList.add('is-other-month');
        }

        if (isToday) {
            cell.classList.add('is-today');
            cell.setAttribute('aria-current', 'date');
        }

        if (iso === this.state.selected) {
            cell.classList.add('is-selected');
            cell.setAttribute('aria-pressed', 'true');
        }

        // horní řádek: číslo dne + ikona stavu / štítek Dnes
        const top = document.createElement('span');
        top.className = 'dash-cell-top';

        const num = document.createElement('span');
        num.className = 'dash-day-num';
        num.textContent = String(info.date.getDate());
        top.appendChild(num);

        if (isToday) {
            const flag = document.createElement('span');
            flag.className = 'dash-day-flag flag-today';
            flag.textContent = 'Dnes';
            top.appendChild(flag);
        } else if (!other) {
            const badge = this.dayBadge(iso, trainings, gpxList);

            if (badge.icon) {
                const flag = document.createElement('span');
                flag.className = 'dash-day-flag';

                const icon = document.createElement('i');
                icon.className = 'bi ' + badge.icon;
                icon.setAttribute('aria-hidden', 'true');
                flag.appendChild(icon);
                flag.setAttribute('title', badge.text);
                top.appendChild(flag);
            }
        }

        cell.appendChild(top);

        // tréninky plánu (max. MAX_PLAN_ROWS, zbytek „+N“)
        const planWrap = document.createElement('span');
        planWrap.className = 'dash-cell-plan';

        trainings.slice(0, this.MAX_PLAN_ROWS).forEach((training) => {
            const rowEl = document.createElement('span');
            rowEl.className = 'dash-plan-row';

            const icon = document.createElement('i');
            icon.className = 'bi ' + this.trainingIcon(training);
            icon.setAttribute('aria-hidden', 'true');

            const name = document.createElement('span');
            name.textContent = (training && training.name) || 'Trénink';

            rowEl.append(icon, name);
            planWrap.appendChild(rowEl);
        });

        if (trainings.length > this.MAX_PLAN_ROWS) {
            const more = document.createElement('span');
            more.className = 'dash-cell-more';
            more.textContent = '+' + (trainings.length - this.MAX_PLAN_ROWS);
            planWrap.appendChild(more);
        }

        if (planWrap.childNodes.length) {
            cell.appendChild(planWrap);
        }

        // spodní řádek: GPX štítky, jinak textový stav dne
        const foot = this.buildCellFoot(iso, trainings, gpxList, todayIso);

        if (foot) {
            cell.appendChild(foot);
        }

        if (!other) {
            cell.addEventListener('click', () => this.selectDay(iso));
        }

        return cell;
    },

    /**
     * Spodní řádek buňky: GPX štítky (vzdálenost / čas + „+N GPX“), nebo
     * textový stav dne („Ručně splněno“, „Bez GPX“, „Budoucí“). Prázdný řádek
     * se nevrací vůbec (žádná zbytečná čárkovaná linka).
     *
     * @returns {HTMLElement|null}
     */
    buildCellFoot(iso, trainings, gpxList, todayIso) {
        const foot = document.createElement('span');
        foot.className = 'dash-cell-foot';

        if (gpxList.length) {
            const totals = this.dayGpxTotals(gpxList);
            const chip = document.createElement('span');
            chip.className = 'dash-chip-gpx';
            chip.textContent = totals.meters > 0
                ? Ui.fmtDistance(totals.meters)
                : (totals.seconds > 0 ? Ui.fmtTime(totals.seconds) : 'GPX');
            foot.appendChild(chip);

            if (gpxList.length > 1) {
                const more = document.createElement('span');
                more.className = 'dash-chip-more';
                more.textContent = '+' + (gpxList.length - 1) + ' GPX';
                foot.appendChild(more);
            }

            return foot;
        }

        const text = this.cellFootText(iso, trainings, todayIso);

        if (!text) {
            return null;
        }

        foot.textContent = text;

        return foot;
    },

    /** Textový stav dne v buňce (když nejsou GPX data). */
    cellFootText(iso, trainings, todayIso) {
        const list = Array.isArray(trainings) ? trainings : [];

        if (list.length) {
            if (list.every((t) => this.isCompleted(t))) {
                return 'Ručně splněno';
            }

            return String(iso) > todayIso ? 'Naplánováno' : 'Bez GPX';
        }

        return String(iso) > todayIso ? 'Budoucí' : '';
    },

    /* ---------------- interakce ---------------- */

    /** Výběr dne klikem na buňku (inspektor + mapa dne se překreslí). */
    selectDay(iso) {
        const value = String(iso || '');

        if (!value) {
            return null;
        }

        this.state.selected = value;

        if (this.els && this.els.grid) {
            this.els.grid.querySelectorAll('.dash-cell.is-selected').forEach((el) => {
                el.classList.remove('is-selected');
                el.removeAttribute('aria-pressed');
            });

            const cell = this.els.grid.querySelector('.dash-cell[data-date="' + value + '"]');

            if (cell) {
                cell.classList.add('is-selected');
                cell.setAttribute('aria-pressed', 'true');
            }
        }

        this.renderInspector();
        this.renderDayMap();

        return value;
    },

    /** Přepne měsíc (◀ ▶) a načte data; výběr dne se srovná na nový měsíc. */
    shiftMonth(delta) {
        let month = this.state.month + delta;
        let year = this.state.year;

        while (month < 0) {
            month += 12;
            year -= 1;
        }

        while (month > 11) {
            month -= 12;
            year += 1;
        }

        this.state.month = month;
        this.state.year = year;
        this.ensureSelection();

        return this.load();
    },

    /** Skok na dnešní den (měsíc + výběr). */
    goToday() {
        const now = new Date();

        this.state.year = now.getFullYear();
        this.state.month = now.getMonth();
        this.state.selected = Ui.isoDate(now);

        return this.load();
    },

    /**
     * Přepínač „Splněno“ u tréninku v inspektoru – stejné API jako agenda
     * v kalendáři (PUT /api/day_trainings.php?id=N&action=completed).
     * Po úspěchu se dashboard načte znovu (barvy buněk, štítky, počty).
     */
    async toggleTraining(training, input) {
        const id = Number(training && training.id) || 0;

        if (!id) {
            return null;
        }

        const flag = input && input.checked ? 1 : 0;

        if (input) {
            input.disabled = true;
        }

        try {
            await Api.put('/api/day_trainings.php?id=' + id + '&action=completed', { is_completed: flag });
            Ui.toast(flag ? 'Trénink splněn.' : 'Trénink je zpět nesplněný.');

            return await this.load();
        } catch (e) {
            // UI nesmí lhát o datech – vrátíme zaškrtnutí zpátky
            if (input) {
                input.checked = flag !== 1;
                input.disabled = false;
            }

            Ui.toast('Změna stavu selhala: ' + e.message, 'danger');

            return null;
        }
    },

    /** Otevře modal dne (přidání / úprava / smazání tréninků) pro vybraný den. */
    openDayModal() {
        const iso = this.state.selected;
        const dayId = this.dayPlanId(iso);

        if (typeof DayModal === 'undefined' || typeof DayModal.open !== 'function') {
            Ui.toast('Modal dne se nepodařilo otevřít.', 'danger');

            return null;
        }

        if (!dayId) {
            Ui.toast('Den nemá v plánu záznam – vyber plán, který tenhle den obsahuje.', 'info');

            return null;
        }

        this.setActiveRow(null, false);

        return DayModal.open(dayId, iso);
    },

    /** Otevře detail aktivity (stávající modal GpxCalendar) a zvýrazní řádek. */
    openActivity(activity, row) {
        if (activity && activity.id !== undefined) {
            this.setActiveRow(activity.id, true);
        }

        if (typeof GpxCalendar !== 'undefined' && typeof GpxCalendar.showActivity === 'function') {
            GpxCalendar.showActivity(activity);

            return activity ? activity.id : null;
        }

        Ui.toast(
            (row && row.textContent) || 'Detail aktivity se nepodařilo otevřít.',
            'info',
            5000
        );

        return null;
    },

    /** Zvýrazní / zruší zvýraznění trasy v mapě dne (hover řádku aktivity). */
    highlightTrack(id, on) {
        if (!this.dayMap || typeof this.dayMap.highlight !== 'function') {
            return false;
        }

        if (on && typeof this.dayMap.clearHighlight === 'function') {
            this.dayMap.clearHighlight();
        }

        return this.dayMap.highlight(id, !!on);
    },

    /** Označí řádek GPX aktivity v inspektoru (aktivní / hover z mapy). */
    setActiveRow(id, on) {
        if (!this.els || !this.els.gpxList) {
            return false;
        }

        if (id === null || id === undefined) {
            this.els.gpxList.querySelectorAll('.dash-gpx-row.is-active').forEach((row) => {
                row.classList.remove('is-active');
            });

            return true;
        }

        const row = this.els.gpxList.querySelector('.dash-gpx-row[data-activity-id="' + String(id) + '"]');

        if (!row) {
            return false;
        }

        row.classList.toggle('is-active', !!on);

        return true;
    },

    /**
     * Mapa všech tras vybraného dne (GpxMap – stejná mechanika jako v modalu
     * dne). Bez tras se mapa schová a ukáže se prázdný stav.
     *
     * @returns {Object|null} instance GpxMap (null = žádné trasy / bez Leafletu)
     */
    renderDayMap() {
        const els = this.els;

        if (!els || !els.dayMap) {
            return null;
        }

        const list = this.state.gpxByDate[this.state.selected] || [];
        const tracks = list
            .filter((activity) => Array.isArray(activity.points) && activity.points.length > 1)
            .map((activity, index) => ({
                id: activity.id,
                points: activity.points,
                color: GpxMap.color(index),
                onEnter: (id) => this.setActiveRow(id, true),
                onLeave: (id) => this.setActiveRow(id, false)
            }));

        const totals = this.dayGpxTotals(list);

        if (els.mapHeading) {
            els.mapHeading.textContent = tracks.length
                ? 'Mapa dne (' + tracks.length + ' ' + this.countWord(tracks.length, ['trasa', 'trasy', 'tras']) + ')'
                : 'Mapa dne';
        }

        if (els.mapMeta) {
            const parts = [];

            if (totals.meters > 0) {
                parts.push(Ui.fmtDistance(totals.meters));
            }

            if (totals.seconds > 0) {
                parts.push(Ui.fmtTime(totals.seconds));
            }

            els.mapMeta.textContent = parts.join(' · ');
        }

        const hideMap = () => {
            els.dayMap.classList.add('d-none');

            if (els.mapEmpty) {
                els.mapEmpty.classList.remove('d-none');
            }
        };

        if (!tracks.length || typeof GpxMap === 'undefined') {
            if (this.dayMap) {
                this.dayMap.setTracks([]);
            }

            hideMap();

            return null;
        }

        if (els.mapEmpty) {
            els.mapEmpty.classList.add('d-none');
        }

        els.dayMap.classList.remove('d-none');

        const map = this.dayMap || GpxMap.create(els.dayMap);

        if (!map) {
            hideMap();

            return null;
        }

        this.dayMap = map;
        map.setTracks(tracks);
        map.invalidate();
        map.fit();

        return map;
    },

};

/* -------------------------------------------------------------------------
 * Napojení na stávající SPA (assets/js/app.js) – žádný existující soubor se
 * nemění, jen se za běhu obalí hotové funkce:
 *   - App.routes + App.viewMeta + App.defaultRoute: přibude routa #/dashboard
 *     (výchozí routa dashboard.php), #/kalendar zůstává (klasický kalendář),
 *   - App.route: po přepnutí na #/dashboard se dashboard inicializuje/načte,
 *   - App.refreshCalendar: když je dashboard aktivní, překreslí se dashboard
 *     (skrytý kalendář plánů se kreslit nemusí),
 *   - App.renderPlans: po načtení/změně plánů se srovná i lišta dashboardu
 *     (dropdown plánu a tlačítka Akce),
 *   - GpxCalendar.refresh: po uložení/smazání aktivity se překreslí dashboard.
 * ---------------------------------------------------------------------- */
(function patchApp() {
    if (typeof App === 'undefined') {
        return;
    }

    App.routes['#/dashboard'] = 'view-dashboard';
    App.defaultRoute = '#/dashboard';
    App.viewMeta['#/dashboard'] = { label: 'Přehled', icon: 'bi-speedometer2', group: 'plans' };

    const baseRoute = App.route.bind(App);

    App.route = function () {
        const hash = baseRoute();

        if (hash === Dashboard.ROUTE) {
            Dashboard.activate();
        }

        return hash;
    };

    const baseRefresh = App.refreshCalendar.bind(App);

    App.refreshCalendar = function () {
        if (Dashboard.isActive()) {
            return Dashboard.reload();
        }

        return baseRefresh();
    };

    const baseRenderPlans = App.renderPlans.bind(App);

    App.renderPlans = function () {
        const result = baseRenderPlans();

        Dashboard.renderPlanBar();

        return result;
    };

    if (typeof GpxCalendar !== 'undefined' && typeof GpxCalendar.refresh === 'function') {
        const baseGpxRefresh = GpxCalendar.refresh.bind(GpxCalendar);

        GpxCalendar.refresh = function () {
            const result = baseGpxRefresh();

            if (Dashboard.isActive()) {
                Dashboard.reload();
            }

            return result;
        };
    }
})();
