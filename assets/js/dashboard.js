/**
 * Dashboard – logika výchozího pohledu SPA (routa #/dashboard, „Přehled: plán + GPX“).
 *
 * Dashboard je součástí index.php (markup #view-dashboard, routa v app.js);
 * tenhle modul řeší jen jeho obsah:
 *
 *   1. Obalí App.refreshCalendar / App.renderPlans / GpxCalendar.refresh, aby
 *      se dashboard po každé změně dat (plán, trénink, aktivita) překreslil.
 *      Routu #/dashboard a výchozí routu má app.js, ten taky volá
 *      Dashboard.activate() při vstupu na dashboard.
 *   2. Načte data ze stávajících API (vše za období aktuálního plánu od–do,
 *      bez plánu za aktuální měsíc):
 *        GET /api/day_trainings.php?plan_id=N   (tréninky plánu včetně items)
 *        GET /api/plan_days.php?plan_id=N       (id dnů plánu – i prázdných)
 *        GET /api/gpx_activities.php?from=&to=&points=1 (aktivity + body tras)
 *        GET /api/diet.php?action=dashboard&month=RRRR-MM&from=&to= (dieta –
 *            statistiky za rozsah aktuálního plánu: dny pro mřížku a čtyři
 *            grafy úplně dole; nepovinné – když dieta selže, dashboard jede dál)
 *   3. Kalendář řídí „Aktuální plán:“ (bez listování měsíci): za každý měsíc
 *      období jeden blok se dvojími daty (plán + GPX) – barva buňky podle stavu
 *      dne (zelená = splněno, žlutá = částečně, červená = nesplněno, bílá =
 *      naplánováno/budoucí), jména tréninků s ikonou sportu a dole GPX štítky.
 *   4. Inspektor dne: tréninky plánu (každý s vlastním „Splněno“ – PUT
 *      /api/day_trainings.php?id=N&action=completed), GPX aktivity dne (klik =
 *      detail aktivity, hover = zvýraznění trasy) a mapa všech tras dne.
 *      Den bez GPX mapu vůbec nezobrazí (žádné prázdné stavy): panel mapy se
 *      schová a levý sloupec inspektoru se roztáhne na celou šířku.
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
     * Stav dashboardu. `range` je období aktuálního plánu (date_from – date_to;
     * bez platného plánu aktuální měsíc), `months` měsíce, které období pokrývá
     * (kalendář je bez listování – řídí ho „Aktuální plán:“), `selected` je
     * vybraný den (YYYY-MM-DD). GPX data se drží za celé období, tréninky za
     * celý plán.
     */
    state: {
        range: { from: '', to: '' },
        months: [],
        selected: '',
        plan: null,
        days: [],
        trainings: [],
        trainingsByDate: new Map(),
        dayIdsByDate: new Map(),
        gpxRows: [],
        gpxByDate: {},
        // dieta (GET /api/diet.php?action=dashboard): statistiky za období plánu
        diet: null,
        dietByDate: {},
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

            inspector: document.getElementById('dashInspector'),
            dayTitle: document.getElementById('dashDayTitle'),
            dayBadge: document.getElementById('dashDayBadge'),
            planHeading: document.getElementById('dashPlanHeading'),
            editDay: document.getElementById('dashEditDayBtn'),
            planList: document.getElementById('dashPlanList'),
            planEmpty: document.getElementById('dashPlanEmpty'),
            planNote: document.getElementById('dashPlanNote'),
            gpxCount: document.getElementById('dashGpxCount'),
            gpxList: document.getElementById('dashGpxList'),

            mapPanel: document.getElementById('dashMapPanel'),
            mapHeading: document.getElementById('dashMapHeading'),
            mapMeta: document.getElementById('dashMapMeta'),
            dayMap: document.getElementById('dashDayMap'),

            monthTitle: document.getElementById('dashMonthTitle'),
            grid: document.getElementById('dashGrid'),

            // dietní sekce úplně dole (nadpis + štítky + čtyři grafy)
            dietChipIncome: document.getElementById('dashDietChipIncome'),
            dietChipExpense: document.getElementById('dashDietChipExpense'),
            dietChipRatio: document.getElementById('dashDietChipRatio'),
            dietChipWeight: document.getElementById('dashDietChipWeight'),
            dietRange: document.getElementById('dashDietRange'),
            dietEmpty: document.getElementById('dashDietEmpty'),
            dietCharts: document.getElementById('dashDietCharts')
        };

        const now = new Date();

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

    /** Napojení tlačítek dashboardu (úprava dne, výběr plánu). */
    bindButtons() {
        const els = this.els;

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
     * Načte tréninky plánu, dny plánu, GPX aktivity a dietu za období
     * aktuálního plánu (od–do; bez plánu aktuální měsíc) paralelně a překreslí
     * celý dashboard. Starší odpověď nesmí přepsat novější (hlídá `seq` –
     * rychlé přepínání plánů).
     *
     * @param {{stats?: boolean}} [options] stats: false = nepřenačítat sekci
     *        Statistiky (ta na období plánu nezávisí – používá se jen při
     *        obnově dat, která se statistik netýkají)
     * @returns {Promise<object|null>} stav dashboardu (null = odpověď se zahodila)
     */
    async load(options) {
        this.init();

        if (!this.els) {
            return null;
        }

        const withStats = !options || options.stats !== false;
        const seq = ++this.state.seq;
        const plan = this.currentPlan();
        const planId = plan ? Number(plan.id) : null;
        const range = this.planRange(plan);

        this.state.loading = true;

        let gpxRows = [];
        let trainings = [];
        let days = [];
        let dietData = null;
        let gpxError = '';

        try {
            const results = await Promise.all([
                Api.get('/api/gpx_activities.php', { from: range.from, to: range.to, points: 1 }),
                planId ? Api.get('/api/day_trainings.php', { plan_id: planId }) : Promise.resolve([]),
                planId ? Api.get('/api/plan_days.php', { plan_id: planId }) : Promise.resolve([]),
                // dieta není kritická – když selže (např. chybí migrace), dashboard jede dál
                Api.get('/api/diet.php', {
                    action: 'dashboard',
                    month: range.from.slice(0, 7),
                    from: range.from,
                    to: range.to
                }).catch(() => null)
            ]);

            gpxRows = Array.isArray(results[0]) ? results[0] : [];
            trainings = Array.isArray(results[1]) ? results[1] : [];
            days = Array.isArray(results[2]) ? results[2] : [];
            dietData = results[3] && Array.isArray(results[3].days) ? results[3] : null;
        } catch (e) {
            gpxError = (e && e.message) ? e.message : 'data se nepodařilo načíst';
        }

        // mezitím se mohl změnit plán -> tenhle (starší) výsledek zahodíme
        if (seq !== this.state.seq) {
            return null;
        }

        this.state.loading = false;
        this.state.loaded = true;
        this.state.plan = plan;
        this.state.range = range;
        this.state.months = this.monthsInRange(range.from, range.to);
        this.state.gpxRows = gpxRows;
        this.state.gpxByDate = this.groupGpx(gpxRows);
        this.state.trainings = trainings;
        this.state.trainingsByDate = this.groupTrainings(trainings);
        this.state.days = days;
        this.state.dayIdsByDate = this.buildDayIds(days);
        this.state.error = gpxError;
        this.state.diet = dietData;
        this.state.dietByDate = this.groupDietDays(dietData);

        this.ensureSelection();

        this.renderPlanBar();
        this.renderToolbar();
        this.renderInspector();
        this.renderGrid();
        this.renderMonthSummary();
        this.renderDayMap();
        this.renderDiet();

        // statistiky pod kalendářem (vlastní endpoint, řídí se aktuálním plánem
        // z lišty) – po každé změně dat (plán, trénink, aktivita) se načtou znovu
        if (withStats && typeof DashStats !== 'undefined') {
            Promise.resolve(DashStats.reload()).catch(() => {});
        }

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

    /** Dny měsíce z diety (income/expense/balance) -> mapa „YYYY-MM-DD“ -> den. */
    groupDietDays(diet) {
        const map = {};
        // dny za celé období plánu (stats.days) – pro mřížku kalendáře;
        // starší/zkrácená odpověď může mít jen měsíční `days`
        const list = (diet && diet.stats && Array.isArray(diet.stats.days))
            ? diet.stats.days
            : ((diet && Array.isArray(diet.days)) ? diet.days : []);

        list.forEach((day) => {
            const iso = String((day && day.date) || '').slice(0, 10);

            if (iso) {
                map[iso] = day;
            }
        });

        return map;
    },

    /**
     * Období dashboardu podle aktuálního plánu: date_from – date_to. Bez
     * platného plánu se vezme aktuální měsíc (první až poslední den), aby
     * kalendář i dieta nebyly prázdné.
     *
     * @returns {{from: string, to: string}}
     */
    planRange(plan) {
        const from = plan ? String(plan.date_from || '').slice(0, 10) : '';
        const to = plan ? String(plan.date_to || '').slice(0, 10) : '';
        const valid = /^\d{4}-\d{2}-\d{2}$/.test(from)
            && /^\d{4}-\d{2}-\d{2}$/.test(to)
            && from <= to;

        if (valid) {
            return { from: from, to: to };
        }

        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth();

        return {
            from: this.isoOf(year, month, 1),
            to: this.isoOf(year, month, new Date(year, month + 1, 0).getDate())
        };
    },

    /**
     * Měsíce ({year, month}) pokryté obdobím od–do (včetně) – každý měsíc
     * má v dashboardu vlastní blok mřížky. Pojistka (max. 60 měsíců) brání
     * zacyklení při nesmyslném rozsahu.
     */
    monthsInRange(from, to) {
        const start = this.parseIso(from);
        const end = this.parseIso(to);

        if (!start || !end || start > end) {
            return [];
        }

        const out = [];
        let year = start.getFullYear();
        let month = start.getMonth();
        const lastYear = end.getFullYear();
        const lastMonth = end.getMonth();

        for (let i = 0; i < 60 && (year < lastYear || (year === lastYear && month <= lastMonth)); i++) {
            out.push({ year: year, month: month });

            month += 1;

            if (month > 11) {
                month = 0;
                year += 1;
            }
        }

        return out;
    },

    /**
     * Dietní sekce úplně dole (pod mapou): nadpis „Dieta“ s barevnými štítky
     * (příjem / výdej / poměr / váha) a čtyři grafy – Příjem a výdej po dnech,
     * Příjem a výdej poměr, Příjem podle složení a Váha. Data i rozsah
     * (aktuální tréninkový plán od–do) dodává API ve `state.diet.stats`;
     * grafy kreslí sdílené metody z views/diet.js. Bez dat = placeholder.
     */
    renderDiet() {
        const els = this.els;

        if (!els || !els.dietCharts || typeof Diet === 'undefined') {
            return null;
        }

        const diet = this.state.diet || null;
        const stats = (diet && diet.stats) || null;
        const days = (stats && Array.isArray(stats.days)) ? stats.days : [];
        const weights = (stats && Array.isArray(stats.weight)) ? stats.weight : [];
        const targets = (stats && stats.targets) || {};
        const hasData = days.length > 0 || weights.length > 0;

        els.dietCharts.classList.toggle('d-none', !hasData);

        if (els.dietEmpty) {
            els.dietEmpty.classList.toggle('d-none', hasData);
        }

        this.renderDietChips(stats, hasData);

        if (els.dietRange) {
            els.dietRange.textContent = diet && diet.range
                ? Ui.fmtDate(diet.range.from) + ' – ' + Ui.fmtDate(diet.range.to)
                : '';
        }

        if (hasData) {
            Diet.renderBalanceChart('dashDietBalanceChart', days, { dailyTarget: targets.daily });
            Diet.renderRatioChart('dashDietRatioChart', stats.ratio);
            Diet.renderMacrosChart('dashDietMacrosChart', days);
            Diet.renderWeightChart('dashDietWeightChart', weights, targets);
        }

        return els.dietCharts;
    },

    /** Barevné štítky v nadpisu dietní sekce (součty za období plánu). */
    renderDietChips(stats, hasData) {
        const els = this.els;
        const summary = (stats && stats.summary) || { income: 0, expense: 0, balance: 0 };
        const weights = (stats && Array.isArray(stats.weight)) ? stats.weight : [];
        const income = Number(summary.income) || 0;
        const expense = Number(summary.expense) || 0;
        const total = income + expense;

        if (els.dietChipIncome) {
            els.dietChipIncome.textContent = hasData ? Diet.fmtNum(income) : '0';
        }

        if (els.dietChipExpense) {
            els.dietChipExpense.textContent = hasData ? Diet.fmtNum(expense) : '0';
        }

        if (els.dietChipRatio) {
            els.dietChipRatio.textContent = hasData && total > 0
                ? Math.round((income / total) * 100) + ' / ' + Math.round((expense / total) * 100) + ' %'
                : '–';
        }

        if (els.dietChipWeight) {
            const last = weights.length ? weights[weights.length - 1] : null;

            els.dietChipWeight.textContent = last ? Diet.fmtNum(last.kg, 1) + ' kg' : '–';
        }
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

    /** Když vybraný den není v období plánu, vyber dnešek / první den období. */
    ensureSelection() {
        const range = this.state.range || {};
        const selected = String(this.state.selected || '');

        if (!range.from || !range.to) {
            return;
        }

        if (selected >= range.from && selected <= range.to) {
            return;
        }

        const todayIso = Ui.isoDate(new Date());

        this.state.selected = (todayIso >= range.from && todayIso <= range.to)
            ? todayIso
            : range.from;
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

    /** Součet GPX aktivit za období aktuálního plánu. */
    monthGpxTotals() {
        return this.dayGpxTotals(this.state.gpxRows);
    },

    /**
     * Plán v období aktuálního plánu: kolik dnů s tréninkem je v rozsahu plánu
     * a kolik z nich je celých splněných (štítek „Plán splněn: 14 / 25 dnů“).
     */
    monthPlanStats() {
        let total = 0;
        let done = 0;

        this.state.trainingsByDate.forEach((trainings, iso) => {
            if (!this.inPlanRange(iso) || !trainings.length) {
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

    /**
     * Čas pro dashboard: hodiny:minuty, sekundy zaokrouhlené na minuty
     * („2:32:38“ -> „2:33“, „28:48:49“ -> „28:49“). Pod hodinu zůstává
     * „minuty:sekundy“ („13:34“), prázdné/neplatné -> ''.
     */
    fmtClock(seconds) {
        const total = Number(seconds);

        if (!isFinite(total) || total <= 0) {
            return '';
        }

        if (total < 3600) {
            return Ui.fmtTime(total);
        }

        const minutes = Math.round(total / 60);
        const pad = (n) => String(n).padStart(2, '0');

        return Math.floor(minutes / 60) + ':' + pad(minutes % 60);
    },

    /**
     * Datum pro dashboard: v aktuálním roce bez roku („26. 12.“), jinak
     * s rokem („26. 12. 2027“). Bere ISO řetězec i Date.
     */
    fmtDay(value) {
        let year = 0;
        let month = 0;
        let day = 0;

        if (value instanceof Date) {
            year = value.getFullYear();
            month = value.getMonth() + 1;
            day = value.getDate();
        } else {
            const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);

            if (!match) {
                return Ui.fmtDate(value);
            }

            year = Number(match[1]);
            month = Number(match[2]);
            day = Number(match[3]);
        }

        return (year === new Date().getFullYear())
            ? day + '. ' + month + '.'
            : day + '. ' + month + '. ' + year;
    },

    /* ---------------- vykreslování: lišta ---------------- */

    /** Vybraný plán v liště + položky dropdownu (stejný zdroj jako App.renderPlans). */
    renderPlanBar() {
        const els = this.els;

        if (!els) {
            return null;
        }

        const plans = (typeof App !== 'undefined' && Array.isArray(App.plans)) ? App.plans : [];
        const current = this.currentPlan();
        const hasPlan = current !== null;

        if (els.planLabel) {
            els.planLabel.textContent = hasPlan ? current.name : 'žádný';
        }

        if (els.planBtn) {
            els.planBtn.title = hasPlan
                ? this.fmtDay(current.date_from) + ' – ' + this.fmtDay(current.date_to)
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

        btn.title = this.fmtDay(plan.date_from) + ' – ' + this.fmtDay(plan.date_to);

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
                parts.push(this.fmtClock(gpx.seconds));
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

    /**
     * Nadpis kalendáře = období aktuálního plánu + souhrn GPX za období:
     * „Prosinec 2026: 34 aktivit · 117,7 km · 29:07“ (jeden měsíc), u víc měsíců
     * „Prosinec 2026 – Únor 2027: …“ (bez GPX jen popisek období).
     */
    renderMonthSummary() {
        const els = this.els;

        if (!els || !els.monthTitle) {
            return;
        }

        const gpx = this.monthGpxTotals();
        const months = this.state.months || [];
        let title = '';

        if (months.length) {
            const first = Ui.MONTH_NAMES[months[0].month] + ' ' + months[0].year;
            const lastMonth = months[months.length - 1];
            const last = Ui.MONTH_NAMES[lastMonth.month] + ' ' + lastMonth.year;

            title = months.length === 1 ? first : first + ' – ' + last;
        }

        if (!gpx.count) {
            els.monthTitle.textContent = title;
            return;
        }

        const parts = [gpx.count + ' ' + this.countWord(gpx.count, ['aktivita', 'aktivity', 'aktivit'])];

        if (gpx.meters > 0) {
            parts.push(Ui.fmtDistance(gpx.meters));
        }

        if (gpx.seconds > 0) {
            parts.push(this.fmtClock(gpx.seconds));
        }

        els.monthTitle.textContent = title + ': ' + parts.join(' · ');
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

        // hlavička: „Pondělí 14. 12.“ + stavový štítek
        if (els.dayTitle) {
            els.dayTitle.textContent = (date ? this.DAY_NAMES[Ui.weekdayIndex(date)] + ' ' : '') + this.fmtDay(iso);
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
            noteText = 'Zatím žádný plán – vytvoř ho v „Tréninkové plány → Akce → Nový plán“.';
        } else if (!inRange) {
            noteText = 'Den je mimo rozsah plánu „' + plan.name + '“ ('
                + this.fmtDay(plan.date_from) + ' – ' + this.fmtDay(plan.date_to) + ').';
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

        // GPX aktivity dne – počet stačí (0 aktivit = není co zobrazit, žádný prázdný text)
        if (els.gpxCount) {
            els.gpxCount.textContent = gpxList.length + ' '
                + this.countWord(gpxList.length, ['aktivita', 'aktivity', 'aktivit']);
        }

        if (els.gpxList) {
            els.gpxList.textContent = '';
            gpxList.forEach((activity) => els.gpxList.appendChild(this.buildGpxRow(activity)));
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
            parts.push(this.fmtClock(data.time_s));
        }

        return parts.filter((part) => !!part).join(', ');
    },

    /** Řádek GPX aktivity v inspektoru (ikona, název + start, údaje) – klikatelný celý. */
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

        // celý řádek je klikatelný – žádné tlačítko „Detail“
        row.append(iconWrap, main);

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
        const duration = this.fmtClock(activity.duration_s);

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

    /**
     * Vykreslí mřížku za období aktuálního plánu: za každý měsíc v `state.months`
     * jeden blok (nadpis měsíce + hlavička Po–Ne + buňky s plánem a GPX).
     */
    renderGrid() {
        const els = this.els;

        if (!els || !els.grid) {
            return null;
        }

        const todayIso = Ui.isoDate(new Date());
        const months = (Array.isArray(this.state.months) && this.state.months.length)
            ? this.state.months
            : [{ year: new Date().getFullYear(), month: new Date().getMonth() }];

        els.grid.textContent = '';

        const fragment = document.createDocumentFragment();

        months.forEach((ym) => {
            fragment.appendChild(this.buildMonthBlock(ym, todayIso));
        });

        els.grid.appendChild(fragment);

        return els.grid;
    },

    /** Jeden měsíc mřížky: nadpis („Prosinec 2026“) + Po–Ne + buňky dnů. */
    buildMonthBlock(ym, todayIso) {
        const block = document.createElement('div');
        block.className = 'dash-month';
        block.setAttribute('data-month', ym.year + '-' + String(ym.month + 1).padStart(2, '0'));

        const title = document.createElement('div');
        title.className = 'dash-month-title';
        title.textContent = Ui.MONTH_NAMES[ym.month] + ' ' + ym.year;
        block.appendChild(title);

        const head = document.createElement('div');
        head.className = 'dash-weekdays';
        head.setAttribute('aria-hidden', 'true');

        Ui.WEEKDAYS.forEach((name) => {
            const span = document.createElement('span');
            span.textContent = String(name).toUpperCase();
            head.appendChild(span);
        });

        block.appendChild(head);

        const grid = document.createElement('div');
        grid.className = 'dash-grid';

        Ui.monthCells(ym.year, ym.month).forEach((info) => {
            grid.appendChild(this.buildCell(info, todayIso));
        });

        block.appendChild(grid);

        return block;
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
        cell.setAttribute('data-state', state);
        cell.disabled = other;
        cell.title = this.fmtDay(iso) + (isToday ? ' (dnes)' : '');

        // výplňové buňky sousedních měsíců nejsou dny mřížky (nemají data-date):
        // jinak by se při víc měsících dal den najít dvakrát (výplň + vlastní buňka)
        if (other) {
            cell.classList.add('is-other-month');
        } else {
            cell.setAttribute('data-date', iso);

            if (iso === this.state.selected) {
                cell.classList.add('is-selected');
                cell.setAttribute('aria-pressed', 'true');
            }
        }

        if (isToday) {
            cell.classList.add('is-today');
            cell.setAttribute('aria-current', 'date');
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

        // dieta: pod datum dne čísla „příjem/výdej (rozdíl)“ – zeleně, když
        // výdej převýšil příjem, jinak červeně (stejné pravidlo jako na stránce Dieta)
        const diet = other ? null : this.state.dietByDate[iso];

        if (diet && typeof Diet !== 'undefined') {
            const dietEl = document.createElement('span');
            dietEl.className = 'dash-cell-diet ' + Diet.cellClass(diet);
            dietEl.textContent = Diet.cellText(diet);
            dietEl.title = 'Dieta: příjem ' + Diet.fmtNum(diet.income) + ' / výdej ' + Diet.fmtNum(diet.expense)
                + ' kcal (rozdíl ' + (Number(diet.balance) > 0 ? '+' : '') + Diet.fmtNum(diet.balance) + ')';
            cell.appendChild(dietEl);
        }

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
     * Spodní řádek buňky: GPX štítky (součet vzdálenosti / času za den +
     * počet aktivit „2× GPX“), nebo textový stav dne („Ručně splněno“,
     * „Naplánováno“, „Budoucí“). Prázdný řádek se nevrací vůbec (žádná
     * zbytečná čárkovaná linka); den bez GPX žádný text nemá – barva buňky
     * stav ukazuje sama.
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
                : (totals.seconds > 0 ? this.fmtClock(totals.seconds) : 'GPX');
            chip.title = gpxList.length > 1
                ? 'Celkem za den (' + gpxList.length + ' ' + this.countWord(gpxList.length, ['aktivita', 'aktivity', 'aktivit']) + ')'
                : 'GPX aktivita';
            foot.appendChild(chip);

            // štítek nese součet všech aktivit dne, takže číslo = kolik aktivit
            // se do součtu počítá (2 aktivity -> „2× GPX“, ne „+1 GPX“)
            if (gpxList.length > 1) {
                const more = document.createElement('span');
                more.className = 'dash-chip-more';
                more.textContent = gpxList.length + '× GPX';
                more.title = gpxList.length + ' '
                    + this.countWord(gpxList.length, ['aktivita', 'aktivity', 'aktivit']) + ' v tento den';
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

            return String(iso) > todayIso ? 'Naplánováno' : '';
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
     * dne). Den bez GPX (bez tras) mapu vůbec nezobrazí: schová se celý panel
     * mapy a levý sloupec inspektoru se roztáhne na celou šířku – žádný
     * prázdný stav (uživatel pozná, že není co zobrazit).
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
                parts.push(this.fmtClock(totals.seconds));
            }

            els.mapMeta.textContent = parts.join(' · ');
        }

        const hideMap = () => {
            els.dayMap.classList.add('d-none');

            if (els.mapPanel) {
                els.mapPanel.classList.add('d-none');
            }

            if (els.inspector) {
                els.inspector.classList.add('is-no-map');
            }
        };

        if (!tracks.length || typeof GpxMap === 'undefined') {
            if (this.dayMap) {
                this.dayMap.setTracks([]);
            }

            hideMap();

            return null;
        }

        if (els.mapPanel) {
            els.mapPanel.classList.remove('d-none');
        }

        if (els.inspector) {
            els.inspector.classList.remove('is-no-map');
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
 * Napojení na SPA (assets/js/app.js): routu #/dashboard, výchozí routu i volání
 * Dashboard.activate() má app.js. Tady se jen obalí refresh funkce, aby se
 * dashboard překreslil po každé změně dat:
 *   - App.refreshCalendar: po změně plánu / tréninku (modal dne) se překreslí
 *     kalendář (jako dřív) a k tomu dashboard, když je zrovna aktivní,
 *   - App.renderPlans: po načtení / změně plánů se srovná lišta dashboardu
 *     (dropdown aktuálního plánu),
 *   - GpxCalendar.refresh: po uložení / smazání aktivity se překreslí dashboard.
 * ---------------------------------------------------------------------- */
/* =========================================================================
 * DashStats – sekce „Statistiky: Plán vs. GPX“ pod kalendářem dashboardu.
 *
 * Všechna čísla počítá server (GET /api/dashboard_stats.php?plan_id=&sport_id=);
 * modul jen kreslí z odpovědi API:
 *   - hlavička s rozsahem období + filtr plánu a sportu,
 *   - 4 KPI karty (vzdálenost GPX vs. plán, úspěšnost plánu, čas a aktivity
 *     GPX, tepy/stoupání/energie),
 *   - kumulativní progres (Highcharts, přepínač Vzdálenost / Čas / Tréninky),
 *   - podíl sportů (donut) + HR zóny (Ui.buildZoneBar – stejný bar jako
 *     v detailu aktivity a ve statistikách GPX),
 *   - rozpad podle sportu a rozpad podle plánu (tabulky + pruhy),
 *   - celková mapa všech tras (GpxMap) s filtrem podle sportu.
 *
 * Endpoint vrací i body tras (ořezané na 120 bodů na aktivitu, max 200 aktivit),
 * takže mapa nepotřebuje další request. Plán se v sekci nevybírá – bere se vždy
 * aktuální plán z lišty („Aktuální plán:“), filtr je jen podle sportu.
 * ========================================================================= */
const DashStats = {
    /** Cache elementů (plní init). */
    els: null,
    bound: false,

    /** Poslední odpověď API (null = ještě nic / chyba). */
    data: null,

    /** Ochrana proti doručení starší odpovědi (rychlé přepínání filtrů). */
    seq: 0,

    /** Stav sekce: sport (0 = všechny), metrika grafu. Plán = aktuální plán z lišty. */
    state: { sportId: 0, metric: 'distance', loaded: false },

    /** Highcharts instance (před překreslením se ničí). */
    charts: { progress: null, sport: null },

    /** Mapa všech tras (GpxMap) + filtr podle sportu ('all' | id, 0 = bez sportu). */
    map: null,
    mapFilter: 'all',

    /** Rejstřík sport -> index barvy (plní render, používá sportColor). */
    colorIndex: null,

    /** Barvy sportů podle návrhu (modrá, tyrkysová, oranžová, pak doplňky). */
    COLORS: ['#0047C1', '#0F766E', '#B45309', '#7C3AED', '#BE185D', '#0369A1', '#15803D', '#64748B'],

    /** Krátké názvy měsíců do popisků osy X grafu. */
    SHORT_MONTHS: ['led', 'úno', 'bře', 'dub', 'kvě', 'čvn', 'čvc', 'srp', 'zář', 'říj', 'lis', 'pro'],

    /* ---------------- inicializace ---------------- */

    init() {
        if (this.bound) {
            return;
        }

        const root = document.getElementById('dashStats');

        if (!root) {
            return;
        }

        this.els = {
            title: document.getElementById('dashStatsTitle'),
            sportSelect: document.getElementById('dashStatsSport'),
            kpi: document.getElementById('dashStatsKpi'),
            metricTabs: document.getElementById('dashStatsMetricTabs'),
            legend: document.getElementById('dashStatsProgressLegend'),
            chart: document.getElementById('dashStatsProgressChart'),
            progressEmpty: document.getElementById('dashStatsProgressEmpty'),
            sportTotal: document.getElementById('dashStatsSportTotal'),
            sportChart: document.getElementById('dashStatsSportChart'),
            sportLegend: document.getElementById('dashStatsSportLegend'),
            sportEmpty: document.getElementById('dashStatsSportEmpty'),
            hrTitle: document.getElementById('dashStatsHrTitle'),
            hr: document.getElementById('dashStatsHr'),
            hrEmpty: document.getElementById('dashStatsHrEmpty'),
            planCount: document.getElementById('dashStatsPlanCount'),
            planBars: document.getElementById('dashStatsPlanBars'),
            planTable: document.getElementById('dashStatsPlanTable'),
            sportTable: document.getElementById('dashStatsSportTable'),
            mapSub: document.getElementById('dashStatsMapSub'),
            mapChips: document.getElementById('dashStatsMapChips'),
            mapBox: document.getElementById('dashStatsMapBox'),
            map: document.getElementById('dashStatsMap'),
            mapEmpty: document.getElementById('dashStatsMapEmpty')
        };

        this.bind();
        this.bound = true;
    },

    /** Napojení ovládacích prvků sekce (filtr sportu, přepínač metriky, filtr mapy). */
    bind() {
        const els = this.els;

        if (els.sportSelect) {
            els.sportSelect.addEventListener('change', () => {
                this.state.sportId = Number(els.sportSelect.value) || 0;
                this.load();
            });
        }

        if (els.metricTabs) {
            els.metricTabs.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-metric]');

                if (!btn) {
                    return;
                }

                this.state.metric = btn.getAttribute('data-metric');
                this.renderTabs();
                this.renderProgress();
            });
        }

        if (els.mapChips) {
            els.mapChips.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-map-sport]');

                if (!btn) {
                    return;
                }

                this.mapFilter = btn.getAttribute('data-map-sport');
                this.renderMap();
            });
        }
    },

    /** Obnova po změně dat dashboardu (plán, trénink, aktivita) – drží filtr sportu. */
    reload() {
        return this.load();
    },

    /**
     * Id aktuálního plánu z lišty dashboardu („Aktuální plán:“) – podle něj se
     * statistiky filtrují. 0 = žádný plán (pak API bere všechny plány).
     */
    planId() {
        if (typeof Dashboard !== 'undefined' && typeof Dashboard.currentPlan === 'function') {
            const plan = Dashboard.currentPlan();

            if (plan && plan.id) {
                return Number(plan.id);
            }
        }

        return 0;
    },

    /** Načte statistiky pro aktuální plán a zvolený sport, překreslí sekci. */
    async load() {
        this.init();

        const els = this.els;

        if (!els) {
            return null;
        }

        const seq = ++this.seq;

        try {
            const data = await Api.get('/api/dashboard_stats.php', {
                plan_id: this.planId(),
                sport_id: this.state.sportId
            });

            if (seq !== this.seq) {
                return null;
            }

            this.data = data;
            this.state.loaded = true;
            this.mapFilter = 'all';      // nový výběr = všechny trasy
            this.render();

            return data;
        } catch (e) {
            if (seq !== this.seq) {
                return null;
            }

            this.showError(e && e.message ? e.message : 'data se nepodařilo načíst');

            return null;
        }
    },

    /* ---------------- vykreslení ---------------- */

    /** Překreslí celou sekci z poslední odpovědi API. */
    render() {
        if (!this.data || !this.els) {
            return false;
        }

        this.colorIndex = null;   // barvy sportů podle nového pořadí
        this.retryCount = 0;      // nová data = znovu lze zkusit kreslení grafů

        this.renderFilters();
        this.renderScope();
        this.renderKpi();
        this.renderTabs();
        this.renderProgress();
        this.renderShare();
        this.renderHr();
        this.renderSportTable();
        this.renderPlanBreakdown();
        this.renderMap();

        return true;
    },

    /** Chybový stav: sekce zůstane, jen s hláškou místo dat. */
    showError(message) {
        try {
            if (this.els && this.els.title) {
                this.els.title.textContent = 'Statistiky se nepodařilo načíst: ' + message;
            }
        } catch (e) {
            // okno už může být zavřené (testy) – chyba se jen spolkne
        }
    },

    /* ---------------- pomocné funkce ---------------- */

    /** Vytvoří element s třídou a textem. */
    node(tag, className, text) {
        const el = document.createElement(tag);

        if (className) {
            el.className = className;
        }

        if (text !== undefined && text !== null) {
            el.textContent = String(text);
        }

        return el;
    },

    /** České skloňování podle počtu. */
    countWord(n, forms) {
        if (typeof Dashboard !== 'undefined' && typeof Dashboard.countWord === 'function') {
            return Dashboard.countWord(n, forms);
        }

        const num = Math.abs(Number(n) || 0);

        return (num >= 2 && num <= 4) ? forms[1] : forms[2];
    },

    /** Klíč sportu pro mapy/barvy: null sport = 0 („Ostatní“). */
    sportKey(sportId) {
        return (sportId === null || sportId === undefined) ? 0 : Number(sportId);
    },

    /** Barva sportu – stejné pořadí jako v podílu sportů (první je modrá). */
    sportColor(sportId) {
        if (!this.colorIndex) {
            const index = {};
            let next = 0;
            const add = (sid) => {
                const key = this.sportKey(sid);

                if (index[key] === undefined) {
                    index[key] = next;
                    next += 1;
                }
            };

            const d = this.data || {};
            (d.share || []).forEach((row) => add(row.sport_type_id));
            (d.sport_table || []).forEach((row) => add(row.sport_type_id));
            ((d.map && d.map.sports) || []).forEach((row) => add(row.sport_type_id));

            this.colorIndex = index;
        }

        const idx = this.colorIndex[this.sportKey(sportId)];

        return this.COLORS[(idx === undefined ? 0 : idx) % this.COLORS.length];
    },

    /** „110,6 km“ / „128 km“ (metry > 0), jinak „–“. */
    fmtKm(meters) {
        const value = Number(meters) || 0;

        return value > 0 ? Ui.fmtDistance(value) : '–';
    },

    /** Kilometry s jedním desetinným místem (tabulky): „69,0 km“, 0 → „–“. */
    fmtKm1(meters) {
        const value = Number(meters) || 0;

        if (value <= 0) {
            return '–';
        }

        return (value / 1000).toLocaleString('cs-CZ', {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1
        }) + ' km';
    },

    /** Metry převýšení: „639 m“, 0 → „–“. */
    fmtMeters(meters) {
        const value = Number(meters) || 0;

        return value > 0 ? Math.round(value).toLocaleString('cs-CZ') + ' m' : '–';
    },

    /** Čas: hodiny:minuty se zaokrouhlenými sekundami („26:34“), 0 → „–“. */
    fmtTime(seconds) {
        const value = Number(seconds) || 0;

        return value > 0 ? Dashboard.fmtClock(value) : '–';
    },

    /** Datum bez roku v aktuálním roce („26. 12.“), jinak s rokem. */
    fmtDay(value) {
        return Dashboard.fmtDay(value);
    },

    /** Celé číslo s oddělovačem tisíců: „8 469“. */
    fmtInt(value) {
        return Math.round(Number(value) || 0).toLocaleString('cs-CZ');
    },

    /**
     * Má kontejner rozměry? Do nulového (skrytý pohled, prostředí bez layoutu –
     * např. jsdom v testech) Highcharts nekreslíme: kreslení by nemělo smysl
     * a jen by blokovalo stránku.
     */
    canDraw(el) {
        return !!el && (el.clientWidth > 0 || el.clientHeight > 0);
    },

    /**
     * Odložený pokus o kreslení grafů, až kontejner dostane rozměry
     * (max. 5 pokusů po 400 ms; další překreslení přijde při změně filtru).
     */
    retryCharts() {
        this.retryCount = (this.retryCount || 0) + 1;

        if (this.retryTimer || this.retryCount > 5) {
            return;
        }

        this.retryTimer = setTimeout(() => {
            this.retryTimer = null;

            if (this.data) {
                this.renderProgress();
                this.renderShare();
            }
        }, 400);
    },

    /* ---------------- hlavička, filtry, KPI ---------------- */

    /** Pomocná položka selectu. */
    option(value, label) {
        const opt = document.createElement('option');
        opt.value = value;
        opt.textContent = label;

        return opt;
    },

    /** Naplní selecty plánu a sportu podle dat z API (drží zvolené hodnoty). */
    renderFilters() {
        const els = this.els;
        const d = this.data;

        if (els.sportSelect) {
            els.sportSelect.textContent = '';
            els.sportSelect.appendChild(this.option('0', 'Všechny sporty'));
            (d.sports || []).forEach((sport) => {
                els.sportSelect.appendChild(this.option(String(sport.id), sport.name));
            });

            // vybraný sport v období není → zpět na „všechny sporty“
            if (this.state.sportId > 0 && !(d.sports || []).some((s) => Number(s.id) === this.state.sportId)) {
                this.state.sportId = 0;
                this.load();
                return;
            }

            els.sportSelect.value = String(this.state.sportId);
        }
    },

    /** Předpona hlavičky s názvem plánu: „Prosinec: “ / „Všechny plány: “ / „“ (bez plánu). */
    planPrefix() {
        const d = this.data || {};
        const plans = d.plans || [];
        const count = (d.scope && d.scope.plan_count) || 0;

        if (count <= 0) {
            return '';
        }

        const planId = (d.filters && d.filters.plan_id) || 0;

        if (planId > 0) {
            const plan = plans.find((p) => Number(p.id) === Number(planId));

            return plan ? plan.name + ': ' : '';
        }

        if (count === 1 && plans.length === 1) {
            return plans[0].name + ': ';
        }

        return 'Všechny plány: ';
    },

    /**
     * Hlavička sekce = jeden řádek:
     * „Prosinec: 1. 12. – 31. 12. (k 27. 12. · 34 aktivit · 15 aktivních dnů)“
     * (při více plánech „Všechny plány: …“, bez plánu jen „1. 12. – 31. 12. (…)“).
     */
    renderScope() {
        const els = this.els;

        if (!els || !els.title) {
            return;
        }

        const s = this.data.scope || {};

        if (!s.from || !s.to) {
            els.title.textContent = 'Žádná data';
            return;
        }

        const asOf = (s.today && s.today < s.to) ? s.today : s.to;
        const gpx = (s.gpx_count > 0)
            ? s.gpx_count + ' ' + this.countWord(s.gpx_count, ['aktivita', 'aktivity', 'aktivit'])
                + ' · ' + s.gpx_active_days + ' '
                + this.countWord(s.gpx_active_days, ['aktivní den', 'aktivní dny', 'aktivních dnů'])
            : 'bez GPX aktivit';

        els.title.textContent = this.planPrefix()
            + this.fmtDay(s.from) + ' – ' + this.fmtDay(s.to)
            + ' (k ' + this.fmtDay(asOf) + ' · ' + gpx + ')';
    },

    /** 4 KPI karty: vzdálenost GPX vs. plán, úspěšnost plánu, čas GPX, tepy a energie. */
    renderKpi() {
        const box = this.els.kpi;

        if (!box) {
            return;
        }

        const k = this.data.kpi || {};
        const has = (value) => value !== null && value !== undefined;

        box.textContent = '';

        // 1) vzdálenost GPX vs. plán
        box.appendChild(this.buildKpiCard({
            cls: 'is-gpx',
            icon: 'bi-rulers',
            label: 'Vzdálenost (GPX vs. plán)',
            value: k.gpx_distance_m > 0 ? Ui.fmtDistance(k.gpx_distance_m) : '–',
            of: k.plan_distance_m > 0 ? '/ ' + Ui.fmtDistance(k.plan_distance_m) : '',
            footLeft: 'V plánech odtrénováno: ' + (k.done_distance_m > 0 ? Ui.fmtDistance(k.done_distance_m) : '0 km'),
            badge: has(k.gpx_ratio_pct) ? k.gpx_ratio_pct + ' %' : '–'
        }));

        // 2) úspěšnost plánu (+ pruh a tréninky po termínu)
        const overdue = 'Po termínu: ' + (k.overdue_count || 0) + ' '
            + this.countWord(k.overdue_count || 0, ['trénink', 'tréninky', 'tréninků'])
            + (k.overdue_distance_m > 0 ? ' · ' + Ui.fmtDistance(k.overdue_distance_m) : '');

        box.appendChild(this.buildKpiCard({
            cls: 'is-plan',
            icon: 'bi-check2-circle',
            label: 'Úspěšnost plánu',
            value: has(k.success_pct) ? k.success_pct + ' %' : '–',
            of: k.trainings_total > 0
                ? k.trainings_done + ' z ' + k.trainings_total + ' '
                    + this.countWord(k.trainings_total, ['tréninku', 'tréninků', 'tréninků'])
                : 'žádný trénink v období',
            stacked: true,
            progress: has(k.success_pct) ? k.success_pct : 0,
            footLeft: overdue,
            footClass: (k.overdue_count || 0) > 0 ? 'dash-stats-kpi-warn' : ''
        }));

        // 3) reálný čas a aktivity (GPX)
        box.appendChild(this.buildKpiCard({
            cls: 'is-time',
            icon: 'bi-stopwatch',
            label: 'Reálný čas & aktivity (GPX)',
            value: this.fmtTime(k.gpx_duration_s),
            footLeft: (k.gpx_count || 0) + ' ' + this.countWord(k.gpx_count || 0, ['aktivita', 'aktivity', 'aktivit'])
                + (k.gpx_avg_distance_m > 0 ? ' · Ø ' + Ui.fmtDistance(k.gpx_avg_distance_m) : ''),
            footRight: k.gpx_moving_time_s > 0 ? 'v pohybu ' + this.fmtTime(k.gpx_moving_time_s) : '',
            footRightClass: 'dash-stats-kpi-ok'
        }));

        // 4) tepy, stoupání a energie
        box.appendChild(this.buildKpiCard({
            cls: 'is-hr',
            icon: 'bi-heart-pulse',
            label: 'Tepy, stoupání & energie',
            value: has(k.avg_hr) ? k.avg_hr + ' bpm' : '–',
            of: has(k.max_hr) ? 'max ' + k.max_hr + ' bpm' : '',
            footLeft: 'Stoupání: ' + (k.elevation_gain_m > 0 ? this.fmtMeters(k.elevation_gain_m) : '0 m'),
            footRight: (k.calories || 0) > 0 ? this.fmtInt(k.calories) + ' kcal' : '',
            footRightClass: 'dash-stats-kpi-ok'
        }));
    },

    /** Jedna KPI karta podle specifikace. */
    buildKpiCard(spec) {
        const card = this.node('article', 'dash-stats-kpi-card' + (spec.cls ? ' ' + spec.cls : ''));

        const top = this.node('div', 'dash-stats-kpi-top');
        top.appendChild(this.node('span', 'dash-stats-kpi-label', spec.label));

        const icon = this.node('i', 'bi ' + (spec.icon || 'bi-dot'));
        icon.setAttribute('aria-hidden', 'true');
        top.appendChild(icon);
        card.appendChild(top);

        const main = this.node('div', 'dash-stats-kpi-main');
        main.appendChild(this.node('span', 'dash-stats-kpi-value', spec.value || '–'));

        if (spec.of) {
            main.appendChild(this.node('span', 'dash-stats-kpi-of', spec.of));
        }

        card.appendChild(main);

        const foot = this.node('div', 'dash-stats-kpi-foot' + (spec.stacked ? ' is-stack' : ''));

        if (spec.progress !== undefined && spec.progress !== null) {
            const bar = this.node('div', 'dash-stats-kpi-bar');
            const fill = this.node('span');
            const width = Math.min(100, Math.max(0, Math.round(Number(spec.progress) || 0)));
            fill.style.width = width + '%';
            bar.appendChild(fill);
            foot.appendChild(bar);
        }

        if (spec.footLeft) {
            foot.appendChild(this.node('span', spec.footClass || '', spec.footLeft));
        }

        if (spec.badge) {
            foot.appendChild(this.node('span', 'dash-stats-kpi-badge' + (spec.badgeClass ? ' ' + spec.badgeClass : ''), spec.badge));
        }

        if (spec.footRight) {
            foot.appendChild(this.node('span', spec.footRightClass || '', spec.footRight));
        }

        card.appendChild(foot);

        return card;
    },

    /* ---------------- kumulativní progres ---------------- */

    /** Zvýrazní aktivní metriku v přepínači Vzdálenost / Čas / Tréninky. */
    renderTabs() {
        const tabs = this.els.metricTabs;

        if (!tabs) {
            return;
        }

        tabs.querySelectorAll('[data-metric]').forEach((btn) => {
            const active = btn.getAttribute('data-metric') === this.state.metric;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-selected', active ? 'true' : 'false');
        });
    },

    /** Popisek osy X: „2. 12.“ */
    dayLabel(iso) {
        const match = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);

        if (!match) {
            return String(iso || '');
        }

        const month = Number(match[2]) - 1;

        return Number(match[3]) + '. ' + (this.SHORT_MONTHS[month] || String(month + 1));
    },

    /** Kumulativní progres: 3 řady (plán / odtrénováno / GPX) v aktuální metrice. */
    renderProgress() {
        const els = this.els;
        const p = (this.data && this.data.progress) || {};
        const days = p.days || [];
        const metric = this.state.metric;
        const key = metric === 'time' ? 'time_s' : (metric === 'workouts' ? 'count' : 'distance_m');
        const factor = metric === 'distance' ? 1 / 1000 : (metric === 'time' ? 1 / 3600 : 1);

        const seriesOf = (group) => ((group && Array.isArray(group[key])) ? group[key] : [])
            .map((value) => ((value === null || value === undefined) ? null : value * factor));

        const planData = seriesOf(p.plan);
        const doneData = seriesOf(p.done);
        const gpxData = seriesOf(p.gpx);

        const lastOf = (list) => {
            for (let i = list.length - 1; i >= 0; i--) {
                if (list[i] !== null && list[i] !== undefined) {
                    return list[i];
                }
            }

            return 0;
        };

        const legendValue = (value, kind) => {
            if (metric === 'distance') {
                return Ui.fmtDistance(Math.round(value * 1000)) || '0 km';
            }

            if (metric === 'time') {
                // hodnota je v hodinách -> zpět na sekundy a čas jako H:MM (sekundy zaokrouhlené)
                return Dashboard.fmtClock(Math.round(value * 3600)) || '0:00';
            }

            const count = Math.round(value);

            return count + ' ' + (kind === 'gpx'
                ? this.countWord(count, ['aktivita', 'aktivity', 'aktivit'])
                : this.countWord(count, ['trénink', 'tréninky', 'tréninků']));
        };

        // legenda nad grafem (hodnoty se mění podle metriky)
        if (els.legend) {
            els.legend.textContent = '';

            [
                { name: 'Naplánováno', color: '#0047C1', value: legendValue(lastOf(planData), 'plan') },
                { name: 'GPX realita', color: '#0F766E', value: legendValue(lastOf(gpxData), 'gpx') },
                { name: 'Odtrénováno v plánu', color: '#15803D', value: legendValue(lastOf(doneData), 'done') }
            ].forEach((item) => {
                const wrap = this.node('span', 'dash-stats-legend-item');
                const dot = this.node('span', 'dash-stats-legend-dot');
                dot.style.backgroundColor = item.color;

                wrap.appendChild(dot);
                wrap.appendChild(document.createTextNode(item.name + ' ('));
                wrap.appendChild(this.node('span', 'dash-stats-legend-value', item.value));
                wrap.appendChild(document.createTextNode(')'));
                els.legend.appendChild(wrap);
            });
        }

        const hasDays = days.length > 0;

        if (els.progressEmpty) {
            els.progressEmpty.classList.toggle('d-none', hasDays);
        }

        if (els.chart) {
            els.chart.classList.toggle('d-none', !hasDays);
        }

        if (this.charts.progress) {
            this.charts.progress.destroy();
            this.charts.progress = null;
        }

        if (!hasDays || typeof Highcharts === 'undefined') {
            return;
        }

        if (!this.canDraw(els.chart)) {
            this.retryCharts();
            return;
        }

        Ui.initHighcharts();

        // u času se osa Y i tooltip zobrazují jako hodiny:minuty (sekundy zaokrouhlené)
        const yLabels = { style: { fontSize: '10px', color: '#64748B' } };
        let tooltip;

        if (metric === 'time') {
            yLabels.formatter = function () {
                return Dashboard.fmtClock(Math.round(this.value * 3600)) || '0:00';
            };

            tooltip = {
                shared: true,
                pointFormatter: function () {
                    return '<span style="color:' + this.color + '">●</span> ' + this.series.name + ': <b>'
                        + (Dashboard.fmtClock(Math.round(this.y * 3600)) || '0:00') + '</b>';
                }
            };
        } else {
            tooltip = {
                shared: true,
                valueDecimals: metric === 'workouts' ? 0 : 1,
                valueSuffix: metric === 'distance' ? ' km' : ''
            };
        }

        this.charts.progress = Highcharts.chart(els.chart, {
            chart: { type: 'area', height: 260, backgroundColor: 'transparent', spacing: [10, 8, 6, 8], animation: false },
            title: { text: null },
            credits: { enabled: false },
            legend: { enabled: false },
            xAxis: {
                categories: days.map((day) => this.dayLabel(day)),
                tickLength: 0,
                lineColor: '#E2E8F0',
                labels: {
                    style: { fontSize: '10px', color: '#64748B' },
                    autoRotation: false,
                    step: Math.max(1, Math.ceil(days.length / 8))
                }
            },
            yAxis: {
                min: 0,
                title: { text: null },
                gridLineColor: '#E2E8F0',
                labels: yLabels
            },
            tooltip: tooltip,
            plotOptions: {
                series: { animation: false, marker: { enabled: false }, lineWidth: 2.2, connectNulls: false },
                area: { fillOpacity: 0.16, lineWidth: 2.2, threshold: 0 }
            },
            series: [
                { name: 'Naplánováno', type: 'area', data: planData, color: '#0047C1', fillColor: '#DBE1FF', zIndex: 1 },
                { name: 'Odtrénováno v plánu', type: 'area', data: doneData, color: '#15803D', fillColor: '#DCFCE7', zIndex: 2 },
                { name: 'GPX realita', type: 'line', data: gpxData, color: '#0F766E', dashStyle: 'Dash', lineWidth: 2.5, zIndex: 3 }
            ]
        });
    },

    /* ---------------- podíl sportů + HR zóny ---------------- */

    /** Podíl sportů (GPX): donut s počtem aktivit uvnitř + legenda s procenty a km. */
    renderShare() {
        const els = this.els;
        const d = this.data || {};
        const rows = d.share || [];
        const totalM = (d.kpi && d.kpi.gpx_distance_m) || 0;
        const totalCount = (d.kpi && d.kpi.gpx_count) || 0;
        const hasRows = rows.length > 0;

        if (els.sportTotal) {
            els.sportTotal.textContent = totalM > 0 ? Ui.fmtDistance(totalM) : '';
        }

        if (els.sportLegend) {
            els.sportLegend.textContent = '';

            rows.forEach((row) => {
                const li = this.node('li');
                const wrap = this.node('span', 'dash-stats-legend-item');
                const dot = this.node('span', 'dash-stats-legend-dot');
                dot.style.backgroundColor = this.sportColor(row.sport_type_id);

                wrap.appendChild(dot);
                wrap.appendChild(document.createTextNode(row.name));
                wrap.title = row.count + ' ' + this.countWord(row.count, ['aktivita', 'aktivity', 'aktivit'])
                    + ' · ' + (Dashboard.fmtClock(row.duration_s) || '–');

                li.append(wrap, this.node('span', 'dash-stats-mono', row.share_pct + ' % · ' + this.fmtKm1(row.distance_m)));
                els.sportLegend.appendChild(li);
            });
        }

        if (els.sportEmpty) {
            els.sportEmpty.classList.toggle('d-none', hasRows);
        }

        if (els.sportChart) {
            els.sportChart.classList.toggle('d-none', !hasRows);
        }

        if (this.charts.sport) {
            this.charts.sport.destroy();
            this.charts.sport = null;
        }

        if (!hasRows || typeof Highcharts === 'undefined') {
            return;
        }

        if (!this.canDraw(els.sportChart)) {
            this.retryCharts();
            return;
        }

        Ui.initHighcharts();

        this.charts.sport = Highcharts.chart(els.sportChart, {
            chart: {
                type: 'pie',
                height: 140,
                width: 140,
                backgroundColor: 'transparent',
                spacing: [0, 0, 0, 0],
                animation: false
            },
            title: {
                text: String(totalCount),
                align: 'center',
                verticalAlign: 'middle',
                y: 6,
                style: { fontSize: '15px', fontWeight: '700', color: '#0F172A' }
            },
            credits: { enabled: false },
            legend: { enabled: false },
            tooltip: { pointFormatter: function () { return this.tip; } },
            plotOptions: {
                pie: {
                    innerSize: '68%',
                    size: '100%',
                    borderWidth: 0,
                    dataLabels: { enabled: false },
                    showInLegend: false,
                    states: { hover: { brightness: 0 } }
                }
            },
            series: [{
                name: 'Podíl sportů',
                data: rows.map((row) => ({
                    name: row.name,
                    y: row.distance_m,
                    color: this.sportColor(row.sport_type_id),
                    tip: row.name + ': ' + this.fmtKm1(row.distance_m) + ' (' + row.share_pct + ' %, '
                        + row.count + ' ' + this.countWord(row.count, ['aktivita', 'aktivity', 'aktivit']) + ')'
                }))
            }]
        });
    },

    /**
     * HR zóny: nadpis „HR zóny – 34 aktivit s HR“, 100% bar a legenda zón.
     * Bar je stejný komponent jako jinde v appce (Ui.buildZoneBar), jen
     * legenda a tooltipy mají časy zaokrouhlené na minuty („15:10“).
     */
    renderHr() {
        const els = this.els;
        const hr = (this.data && this.data.hr) || { zones: [], total_s: 0, activities: 0 };
        const total = Number(hr.total_s) || 0;
        const activities = Number(hr.activities) || 0;

        if (els.hrTitle) {
            els.hrTitle.textContent = activities > 0
                ? 'HR zóny – ' + activities + ' '
                    + this.countWord(activities, ['aktivita', 'aktivity', 'aktivit']) + ' s HR'
                : 'HR zóny';
        }

        if (!els.hr) {
            return;
        }

        els.hr.textContent = '';

        const bar = (total > 0 && typeof Ui.buildZoneBar === 'function')
            ? Ui.buildZoneBar(hr.zones, { showLegend: false })
            : null;

        if (bar) {
            const values = Ui.ZONE_KEYS.map((key, index) => Math.max(0, Math.floor(Number((hr.zones || [])[index]) || 0)));

            // tooltipy segmentů: „Z1 – zahřátí: 15:10 (53 %)“ (sekundy zaokrouhlené)
            Array.from(bar.querySelectorAll('.zone-segment')).forEach((segment) => {
                const index = Ui.ZONE_KEYS.indexOf(segment.getAttribute('data-zone'));
                const value = values[index] || 0;
                const percent = Math.round((value / total) * 100);

                segment.title = Ui.zoneLabel(index) + ': ' + Dashboard.fmtClock(value) + ' (' + percent + ' %)';
            });

            bar.appendChild(this.buildHrLegend(values, total));
            els.hr.appendChild(bar);
        }

        if (els.hrEmpty) {
            els.hrEmpty.classList.toggle('d-none', !!bar);
        }
    },

    /** Legenda HR zón pod barem – stejné třídy jako Ui.buildZoneLegend, časy H:MM. */
    buildHrLegend(values, total) {
        const legend = this.node('div', 'zone-legend');

        values.forEach((value, index) => {
            const item = this.node('span', 'zone-legend-item');
            item.setAttribute('data-zone', Ui.ZONE_KEYS[index]);

            const dot = this.node('span', 'zone-legend-dot');
            dot.style.backgroundColor = Ui.ZONE_COLORS[index] || '#6c757d';

            const label = this.node('span', '',
                Ui.zoneLabel(index) + ': ' + (value > 0 ? Dashboard.fmtClock(value) : '–')
                + ' (' + (total > 0 ? Math.round((value / total) * 100) : 0) + ' %)');

            const range = Ui.zoneRange(index);

            if (range) {
                item.title = range;
            }

            item.append(dot, label);
            legend.appendChild(item);
        });

        return legend;
    },

    /* ---------------- rozpady (podle sportu, podle plánu) ---------------- */

    /** Tabulka „Rozpad podle sportu“: plán / splněno / GPX / čas / stoupání + řádek Celkem. */
    renderSportTable() {
        const box = this.els.sportTable;

        if (!box) {
            return;
        }

        box.textContent = '';

        const rows = (this.data && this.data.sport_table) || [];
        const total = (this.data && this.data.sport_total) || {};

        if (!rows.length) {
            box.appendChild(this.node('p', 'dash-stats-row-empty', 'Zatím žádná data v tomto výběru.'));
            return;
        }

        const table = this.node('table', 'dash-stats-table');
        const thead = this.node('thead');
        const head = this.node('tr');

        ['Sport', 'Plán (km)', 'Splněno', 'GPX (km)', 'Čas GPX', 'Stoupání'].forEach((label, index) => {
            const th = this.node('th', index > 0 ? 'is-num' : '', label);
            th.setAttribute('scope', 'col');
            head.appendChild(th);
        });

        thead.appendChild(head);
        table.appendChild(thead);

        const tbody = this.node('tbody');

        rows.forEach((row) => {
            const tr = this.node('tr');
            tr.setAttribute('data-sport-id', String(this.sportKey(row.sport_type_id)));
            tr.setAttribute('data-sport-name', row.name);

            const nameTd = this.node('td');
            const nameWrap = this.node('span', 'dash-stats-sport-cell');

            if (row.icon) {
                const icon = this.node('i', 'bi ' + row.icon);
                icon.setAttribute('aria-hidden', 'true');
                nameWrap.appendChild(icon);
            }

            nameWrap.appendChild(document.createTextNode(row.name));
            nameTd.appendChild(nameWrap);
            tr.appendChild(nameTd);

            tr.appendChild(this.node('td', 'is-num' + (row.plan_distance_m > 0 ? '' : ' is-muted'),
                this.fmtKm1(row.plan_distance_m)));

            // splněno: zeleně při ≥ 50 % plánu, oranžově jinak, šedě když nic
            const doneRatio = row.plan_distance_m > 0 ? row.done_distance_m / row.plan_distance_m : 0;
            const doneClass = row.done_distance_m <= 0 ? ' is-muted' : (doneRatio >= 0.5 ? ' is-good' : ' is-warn');
            tr.appendChild(this.node('td', 'is-num' + doneClass, this.fmtKm1(row.done_distance_m)));

            tr.appendChild(this.node('td', 'is-num' + (row.gpx_distance_m > 0 ? ' is-gpx' : ' is-muted'),
                this.fmtKm1(row.gpx_distance_m)));

            tr.appendChild(this.node('td', 'is-num' + (row.gpx_duration_s > 0 ? '' : ' is-muted'),
                this.fmtTime(row.gpx_duration_s)));

            tr.appendChild(this.node('td', 'is-num' + (row.gpx_elevation_gain_m > 0 ? '' : ' is-muted'),
                this.fmtMeters(row.gpx_elevation_gain_m)));

            tbody.appendChild(tr);
        });

        table.appendChild(tbody);

        const tfoot = this.node('tfoot');
        const totalRow = this.node('tr');

        totalRow.appendChild(this.node('td', '', 'Celkem'));
        totalRow.appendChild(this.node('td', 'is-num', this.fmtKm1(total.plan_distance_m)));
        totalRow.appendChild(this.node('td', 'is-num' + (total.done_distance_m > 0 ? ' is-good' : ' is-muted'),
            this.fmtKm1(total.done_distance_m)));
        totalRow.appendChild(this.node('td', 'is-num' + (total.gpx_distance_m > 0 ? ' is-gpx' : ' is-muted'),
            this.fmtKm1(total.gpx_distance_m)));
        totalRow.appendChild(this.node('td', 'is-num', this.fmtTime(total.gpx_duration_s)));
        totalRow.appendChild(this.node('td', 'is-num', this.fmtMeters(total.gpx_elevation_gain_m)));

        tfoot.appendChild(totalRow);
        table.appendChild(tfoot);

        box.appendChild(table);
    },

    /** „128 km · 59 tr.“ do tabulky rozpadu podle plánu. */
    fmtKmCount(meters, count) {
        const km = (Number(meters) > 0) ? Ui.fmtDistance(meters) : '0 km';

        return km + ' · ' + (Number(count) || 0) + ' tr.';
    },

    /** Pruhy + tabulka „Rozpad podle plánu“ (pruhy = vybraný plán, jinak nejnovější). */
    renderPlanBreakdown() {
        const els = this.els;
        const rows = (this.data && this.data.plan_breakdown) || [];
        const barsId = this.data ? this.data.bars_plan_id : null;

        if (els.planCount) {
            els.planCount.textContent = rows.length
                ? rows.length + ' ' + this.countWord(rows.length, ['aktivní plán', 'aktivní plány', 'aktivních plánů'])
                : 'žádný plán';
        }

        // pruhový graf (Naplánováno / Odtrénováno / GPX celkem)
        if (els.planBars) {
            els.planBars.textContent = '';

            const bars = rows.find((row) => Number(row.plan_id) === Number(barsId)) || rows[0] || null;

            if (!bars) {
                els.planBars.appendChild(this.node('p', 'dash-stats-row-empty', 'Zatím žádný plán.'));
            } else {
                const head = this.node('div', 'dash-stats-plan-bars-head');
                head.appendChild(this.node('strong', '', bars.name));

                const pct = (bars.success_pct === null || bars.success_pct === undefined) ? null : bars.success_pct;
                const pctClass = pct === null ? 'is-muted' : (pct >= 50 ? 'is-good' : 'is-warn');
                head.appendChild(this.node('span', 'dash-stats-mono ' + pctClass,
                    (pct === null ? '–' : pct + ' %') + ' úspěšnost'));
                els.planBars.appendChild(head);

                const widthOf = (value) => (bars.planned_m > 0
                    ? Math.min(100, Math.max(0, Math.round((value / bars.planned_m) * 100)))
                    : 0);

                [
                    { label: 'Naplánováno', cls: 'is-plan', value: bars.planned_m },
                    { label: 'Odtrénováno', cls: 'is-done', value: bars.done_m },
                    { label: 'GPX celkem', cls: 'is-gpx', value: bars.gpx_m }
                ].forEach((item) => {
                    const row = this.node('div', 'dash-stats-plan-bar-row');
                    row.appendChild(this.node('span', '', item.label));

                    const track = this.node('div', 'dash-stats-plan-bar-track');
                    const fill = this.node('span', 'dash-stats-plan-bar-fill ' + item.cls);
                    fill.style.width = widthOf(item.value) + '%';
                    track.appendChild(fill);

                    row.appendChild(track);
                    row.appendChild(this.node('span', 'dash-stats-plan-bar-value',
                        item.value > 0 ? Ui.fmtDistance(item.value) : '0 km'));
                    els.planBars.appendChild(row);
                });
            }
        }

        // tabulka plánů
        if (!els.planTable) {
            return;
        }

        els.planTable.textContent = '';

        if (!rows.length) {
            els.planTable.appendChild(this.node('p', 'dash-stats-row-empty', 'Zatím žádný plán.'));
            return;
        }

        const table = this.node('table', 'dash-stats-table');
        const thead = this.node('thead');
        const head = this.node('tr');

        ['Plán', 'Naplánováno', 'Odtrénováno', 'Zbývá', 'Úspěšnost'].forEach((label, index) => {
            const th = this.node('th', index > 0 ? 'is-num' : '', label);
            th.setAttribute('scope', 'col');
            head.appendChild(th);
        });

        thead.appendChild(head);
        table.appendChild(thead);

        const tbody = this.node('tbody');

        rows.forEach((row) => {
            const tr = this.node('tr');
            tr.setAttribute('data-plan-row', String(row.plan_id));

            tr.appendChild(this.node('td', 'dash-stats-sport-cell', row.name));
            tr.appendChild(this.node('td', 'is-num', this.fmtKmCount(row.planned_m, row.planned_count)));
            tr.appendChild(this.node('td', 'is-num', this.fmtKmCount(row.done_m, row.done_count)));
            tr.appendChild(this.node('td', 'is-num', this.fmtKmCount(row.remaining_m, row.remaining_count)));

            const pct = (row.success_pct === null || row.success_pct === undefined) ? null : row.success_pct;
            const pctClass = pct === null ? 'is-muted' : (pct >= 50 ? 'is-good' : 'is-warn');
            tr.appendChild(this.node('td', 'is-num ' + pctClass, pct === null ? '–' : pct + ' %'));

            tbody.appendChild(tr);
        });

        table.appendChild(tbody);
        els.planTable.appendChild(table);
    },

    /* ---------------- mapa všech tras (GPX) ---------------- */

    /** Trasy pro mapu podle zvoleného filtru sportu ('all' | id | 0 = bez sportu). */
    mapTracksFor(filter) {
        const tracks = (this.data && this.data.map && this.data.map.tracks) || [];

        if (filter === 'all') {
            return tracks;
        }

        const key = Number(filter) || 0;

        return tracks.filter((track) => this.sportKey(track.sport_type_id) === key);
    },

    /** Mapa všech tras: štítky filtrů podle sportu, popisek a GpxMap. */
    renderMap() {
        const els = this.els;
        const map = (this.data && this.data.map) || { count: 0, hidden: 0, distance_m: 0, sports: [], tracks: [] };
        const tracks = this.mapTracksFor(this.mapFilter);
        const hasTracks = tracks.length > 0;

        // štítky filtrů: Všechny (n) + jednotlivé sporty (počty aktivit s trasou)
        if (els.mapChips) {
            els.mapChips.textContent = '';

            if ((map.count || 0) > 0) {
                const chips = [{ value: 'all', name: 'Všechny', count: map.count }].concat(
                    (map.sports || []).map((sport) => ({
                        value: String(this.sportKey(sport.sport_type_id)),
                        name: sport.name,
                        count: sport.count
                    }))
                );

                chips.forEach((chip) => {
                    const active = this.mapFilter === chip.value;
                    const btn = this.node('button', 'dash-stats-map-chip' + (active ? ' is-active' : ''),
                        chip.name + ' (' + chip.count + ')');
                    btn.type = 'button';
                    btn.setAttribute('data-map-sport', chip.value);
                    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
                    els.mapChips.appendChild(btn);
                });
            }
        }

        // popisek: počet vykreslených aktivit a km (při filtru jen za vybraný sport)
        if (els.mapSub) {
            if (!hasTracks) {
                els.mapSub.textContent = '';
            } else {
                const distance = tracks.reduce((sum, track) => sum + (Number(track.distance_m) || 0), 0);
                const parts = [];

                if (this.mapFilter !== 'all') {
                    const active = (map.sports || []).find(
                        (sport) => String(this.sportKey(sport.sport_type_id)) === String(this.mapFilter)
                    );

                    if (active) {
                        parts.push(active.name);
                    }
                }

                parts.push(tracks.length + ' vykreslených GPX aktivit');

                if (distance > 0) {
                    parts.push(Ui.fmtDistance(distance) + ' celkem');
                }

                if (this.mapFilter === 'all' && (map.hidden || 0) > 0) {
                    parts.push('starších ' + map.hidden + ' aktivit se do mapy nevešlo');
                }

                els.mapSub.textContent = parts.join(' · ');
            }
        }

        const hideMap = () => {
            if (els.mapBox) {
                els.mapBox.classList.add('d-none');
            }

            if (els.mapEmpty) {
                els.mapEmpty.classList.remove('d-none');
            }
        };

        const showMap = () => {
            if (els.mapBox) {
                els.mapBox.classList.remove('d-none');
            }

            if (els.mapEmpty) {
                els.mapEmpty.classList.add('d-none');
            }
        };

        if (!hasTracks || typeof GpxMap === 'undefined') {
            if (this.map) {
                this.map.setTracks([]);
            }

            hideMap();

            return null;
        }

        showMap();

        const list = tracks.map((track) => ({
            id: track.id,
            points: track.points,
            color: this.sportColor(track.sport_type_id),
            weight: 2.5,
            opacity: 0.85
        }));

        const instance = this.map || GpxMap.create(els.map);

        if (!instance) {
            hideMap();

            return null;
        }

        this.map = instance;
        instance.setTracks(list);
        instance.invalidate();
        instance.fit();

        return instance;
    },
};


(function patchApp() {
    if (typeof App === 'undefined') {
        return;
    }

    const baseRefresh = App.refreshCalendar.bind(App);

    App.refreshCalendar = function () {
        const result = baseRefresh();

        if (Dashboard.isActive()) {
            Promise.resolve(Dashboard.reload()).catch(() => {});
        }

        return result;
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
                Promise.resolve(Dashboard.reload()).catch(() => {});
            }

            return result;
        };
    }
})();