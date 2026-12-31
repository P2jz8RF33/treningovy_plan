/**
 * Dieta – stránka jídelníčku (routa #/dieta, položka „Dieta“ v navbaru).
 *
 * Integrace původní aplikace „Hubnu!“ (_DIETA): příjem / výdej / váha, Přehled
 * (grafy po dnech, poměr, makra), Detail dne, Zápisy a Vývoj váhy. Data jsou
 * z /api/diet.php (tabulky diet_foods, diet_activities, diet_entries,
 * diet_weights), uživatel = přihlášený uživatel tréninkového deníku.
 *
 * Zadávání (příjem / výdej / váha) je v modalu #dietEntryModal (modals/diet.js,
 * tlačítko „Přidat příjem/výdej“ v navbaru i v liště stránky), číselníky
 * potravin a aktivit v modalech #dietFoodModal / #dietActivityModal (dropdown
 * „Nastavení“ v liště stránky).
 *
 * Modul zároveň nabízí sdílené vykreslení pro dashboard (Přehled po dnech,
 * Zápisy posledního týdne, text do buňky kalendáře „příjem/výdej (rozdíl)“),
 * aby se obě místa nepočítala každé po svém.
 */
const Diet = {
    /** Routa stránky. */
    ROUTE: '#/dieta',

    /** Zařazení zápisu (stejná čísla i popisky jako v původní dietní aplikaci). */
    URCENI: {
        meal: [
            { value: 1, label: 'Snídaně' },
            { value: 2, label: 'Svačina' },
            { value: 3, label: 'Oběd' },
            { value: 4, label: 'Večeře' },
            { value: 5, label: 'Neplánované' }
        ],
        activity: [
            { value: 10, label: 'Pravidelné' },
            { value: 11, label: 'Náhodné' }
        ]
    },

    /** Barvy řádků podle zařazení (Bootstrap „subtle“ utility). */
    URCENI_CLASSES: {
        0: 'bg-body-secondary',
        1: 'bg-warning-subtle',
        2: 'bg-success-subtle',
        3: 'bg-info-subtle',
        4: 'bg-primary-subtle',
        5: 'bg-danger-subtle border-start border-3 border-danger fw-semibold',
        10: 'bg-secondary-subtle',
        11: 'bg-danger-subtle border-start border-3 border-danger fw-semibold'
    },

    /** Cache elementů sekce #view-diet (plní cacheEls). */
    els: null,
    bound: false,

    /** Highcharts instance podle id kontejneru (před překreslením se ničí). */
    charts: {},

    /** Stav stránky + cache číselníků (sdílí i modaly). */
    state: {
        interval: 'month',
        timelineInterval: 'week',
        weightInterval: 'month',
        foods: [],
        activities: [],
        foodsLoaded: false,
        activitiesLoaded: false,
        stats: null,
        dayDate: '',
        seq: 0
    },

    /* ---------------- inicializace ---------------- */

    /** Je dieta zrovna aktivní routa? (podle hashe) */
    isActive() {
        if (typeof App === 'undefined' || typeof App.parseHash !== 'function') {
            return false;
        }

        return App.parseHash().route === this.ROUTE;
    },

    /** Vstup na routu #/dieta – cache elementů, napojení a načtení dat. */
    activate() {
        this.init();

        if (!this.els) {
            return null;
        }

        return this.refresh();
    },

    /** Jednorázová inicializace: cache elementů + napojení událostí. */
    init() {
        this.cacheEls();

        if (!this.els || this.bound) {
            return;
        }

        this.bind();
        this.bound = true;
    },

    /** Cache elementů sekce #view-diet. */
    cacheEls() {
        const root = document.getElementById('view-diet');

        if (!root) {
            this.els = null;

            return;
        }

        this.els = {
            root: root,
            todayIncome: document.getElementById('dietTodayIncome'),
            todayExpense: document.getElementById('dietTodayExpense'),
            todayBalance: document.getElementById('dietTodayBalance'),
            lastWeight: document.getElementById('dietLastWeight'),
            intervalGroup: document.getElementById('dietIntervalGroup'),
            timelineGroup: document.getElementById('dietTimelineGroup'),
            weightGroup: document.getElementById('dietWeightGroup'),
            ratioText: document.getElementById('dietRatioText'),
            dayDate: document.getElementById('dietDayDate'),
            dayTotal: document.getElementById('dietDayTotal'),
            dayItems: document.getElementById('dietDayItems'),
            timeline: document.getElementById('dietTimeline'),
            timelineInfo: document.getElementById('dietTimelineInfo'),
            btnEntry: document.getElementById('btnDietEntry'),
            btnFoods: document.getElementById('btnDietFoods'),
            btnActivities: document.getElementById('btnDietActivities')
        };
    },

    /** Napojení tlačítek, přepínačů období a mazání zápisů. */
    bind() {
        const els = this.els;
        const root = els.root;

        if (els.btnEntry) {
            els.btnEntry.addEventListener('click', () => {
                if (typeof DietEntryModal !== 'undefined') {
                    DietEntryModal.open();
                }
            });
        }

        if (els.btnFoods) {
            els.btnFoods.addEventListener('click', () => {
                if (typeof DietFoodModal !== 'undefined') {
                    DietFoodModal.open();
                }
            });
        }

        if (els.btnActivities) {
            els.btnActivities.addEventListener('click', () => {
                if (typeof DietActivityModal !== 'undefined') {
                    DietActivityModal.open();
                }
            });
        }

        if (els.intervalGroup) {
            els.intervalGroup.addEventListener('click', (e) => {
                const btn = e.target.closest('button[data-interval]');

                if (btn) {
                    this.setInterval(btn.getAttribute('data-interval'));
                }
            });
        }

        if (els.timelineGroup) {
            els.timelineGroup.addEventListener('click', (e) => {
                const btn = e.target.closest('button[data-tinterval]');

                if (btn) {
                    this.setTimelineInterval(btn.getAttribute('data-tinterval'));
                }
            });
        }

        if (els.weightGroup) {
            els.weightGroup.addEventListener('click', (e) => {
                const btn = e.target.closest('button[data-winterval]');

                if (btn) {
                    this.setWeightInterval(btn.getAttribute('data-winterval'));
                }
            });
        }

        if (els.dayDate) {
            els.dayDate.value = Ui.isoDate(new Date());
            els.dayDate.addEventListener('change', () => this.loadDay(els.dayDate.value || Ui.isoDate(new Date())));
        }

        // mazání zápisu (košík v Detailu dne i v Zápisech)
        root.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-diet-entry-delete]');

            if (btn) {
                this.deleteEntry(Number(btn.getAttribute('data-diet-entry-delete')) || 0);
            }
        });
    },

    /** Přepínač Přehledu (týden / měsíc / rok / celkově) – přepne i Zápisy. */
    setInterval(interval) {
        if (['week', 'month', 'year', 'all'].indexOf(interval) === -1) {
            return false;
        }

        this.state.interval = interval;
        this.markActive(this.els.intervalGroup, 'data-interval', interval);
        this.loadStats();

        // týden/měsíc v Přehledu přepne i Zápisy; rok/celkově ne (bylo by jich moc)
        if (['week', 'month'].indexOf(interval) !== -1) {
            this.setTimelineInterval(interval, true);
            this.loadTimeline();
        }

        return true;
    },

    /** Přepínač Zápisů (Den / Týden / Měsíc) – na Přehledu nezávislý. */
    setTimelineInterval(interval, silent) {
        if (['day', 'week', 'month'].indexOf(interval) === -1) {
            return false;
        }

        this.state.timelineInterval = interval;
        this.markActive(this.els.timelineGroup, 'data-tinterval', interval);

        if (!silent) {
            this.loadTimeline();
        }

        return true;
    },

    /** Přepínač Vývoje váhy (Týden / Měsíc / Rok / Celkově). */
    setWeightInterval(interval) {
        if (['week', 'month', 'year', 'all'].indexOf(interval) === -1) {
            return false;
        }

        this.state.weightInterval = interval;
        this.markActive(this.els.weightGroup, 'data-winterval', interval);
        this.loadStats();

        return true;
    },

    /** Zvýrazní aktivní tlačítko ve skupině. */
    markActive(group, attr, value) {
        if (!group) {
            return;
        }

        group.querySelectorAll('button[' + attr + ']').forEach((btn) => {
            btn.classList.toggle('active', btn.getAttribute(attr) === value);
        });
    },

    /* ---------------- načítání dat ---------------- */

    /** Obnova stránky po změně dat (zápis, potravina, aktivita). */
    refresh() {
        if (!this.els) {
            return Promise.resolve(null);
        }

        return Promise.all([
            this.loadStats(),
            this.loadDay(this.state.dayDate || Ui.isoDate(new Date())),
            this.loadTimeline()
        ]);
    },

    /**
     * Obnova pohledů po změně dietních dat – dieta (když je aktivní) a
     * dashboard (Přehled, Zápisy, mřížka). Ostatní routy si data načtou
     * samy při vstupu.
     */
    notifyChanged() {
        if (this.isActive() && this.els) {
            Promise.resolve(this.refresh()).catch(() => {});
        }

        if (typeof Dashboard !== 'undefined' && typeof Dashboard.isActive === 'function' && Dashboard.isActive()) {
            Promise.resolve(Dashboard.reload()).catch(() => {});
        }
    },

    /** GET ?action=stats – Přehled, poměr, makra a Vývoj váhy. */
    async loadStats() {
        const seq = ++this.state.seq;

        try {
            const data = await Api.get('/api/diet.php', {
                action: 'stats',
                interval: this.state.interval,
                winterval: this.state.weightInterval
            });

            if (seq !== this.state.seq) {
                return null;
            }

            this.state.stats = data;
            this.renderStats(data || {});

            return data;
        } catch (e) {
            if (seq === this.state.seq) {
                Ui.toast('Dietu se nepodařilo načíst: ' + e.message, 'danger');
            }

            return null;
        }
    },

    /** GET ?action=day – Detail dne (položky + součty). */
    async loadDay(date) {
        const iso = date || Ui.isoDate(new Date());

        this.state.dayDate = iso;

        try {
            const data = await Api.get('/api/diet.php', { action: 'day', date: iso });

            if (this.state.dayDate === iso) {
                this.renderDay(data || {});
            }

            return data;
        } catch (e) {
            Ui.toast('Detail dne se nepodařilo načíst: ' + e.message, 'danger');

            return null;
        }
    },

    /** GET ?action=days – Zápisy (posledních 1 / 7 / 30 dní). */
    async loadTimeline() {
        try {
            const data = await Api.get('/api/diet.php', {
                action: 'days',
                interval: this.state.timelineInterval
            });

            this.renderTimeline(data || {});

            return data;
        } catch (e) {
            Ui.toast('Zápisy se nepodařilo načíst: ' + e.message, 'danger');

            return null;
        }
    },

    /** Načte číselník potravin (pro select v modalu zápisu). */
    async loadFoods(force) {
        if (this.state.foodsLoaded && !force) {
            return this.state.foods;
        }

        const rows = await Api.get('/api/diet.php', { action: 'foods' });

        this.state.foods = Array.isArray(rows) ? rows : [];
        this.state.foodsLoaded = true;

        return this.state.foods;
    },

    /** Načte číselník aktivit (pro select v modalu zápisu). */
    async loadActivities(force) {
        if (this.state.activitiesLoaded && !force) {
            return this.state.activities;
        }

        const rows = await Api.get('/api/diet.php', { action: 'activities' });

        this.state.activities = Array.isArray(rows) ? rows : [];
        this.state.activitiesLoaded = true;

        return this.state.activities;
    },

    /** Smaže zápis (s potvrzením) a obnoví pohledy. */
    async deleteEntry(id) {
        if (!id) {
            return false;
        }

        const ok = await Ui.confirm('Smazat tento zápis?', 'Smazat');

        if (!ok) {
            return false;
        }

        try {
            await Api.post('/api/diet.php?action=entry_delete', { id: id });
            Ui.toast('Zápis smazán.');
            this.notifyChanged();

            return true;
        } catch (e) {
            Ui.toast('Zápis se nepodařilo smazat: ' + e.message, 'danger');

            return false;
        }
    },

    /* ---------------- formátování a pomocné výpočty ---------------- */

    /** Číslo na text (české oddělovače, max. daný počet desetinných míst). */
    fmtNum(value, digits) {
        const n = Number(value || 0);

        return n.toLocaleString('cs-CZ', { maximumFractionDigits: digits === undefined ? 0 : digits });
    },

    /** „1 234 kcal“ */
    fmtKcal(value) {
        return this.fmtNum(value) + ' kcal';
    },

    /** „2026-12-08“ -> „8. 12.“ */
    shortDate(iso) {
        const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);

        return m ? Number(m[3]) + '. ' + Number(m[2]) + '.' : '';
    },

    /** „2026-12-08“ -> Date na poledne (přechod času nesmí rozhodit den). */
    isoDate(iso) {
        return new Date(String(iso || '').slice(0, 10) + 'T12:00:00');
    },

    /** „2026-12-08“ -> „Po“ (zkrácený název dne). */
    weekdayLabel(iso) {
        const label = this.isoDate(iso).toLocaleDateString('cs-CZ', { weekday: 'short' });

        return label ? label.charAt(0).toUpperCase() + label.slice(1) : '';
    },

    /** „2026-12-08“ -> „8. 12.“ */
    dayMonthLabel(iso) {
        return this.isoDate(iso).toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric' });
    },

    /** Popisek zařazení (1 = Snídaně … 5 = Neplánované, 10/11 = pohyb). */
    urceniLabel(value) {
        const v = Number(value);
        let label = '';

        this.URCENI.meal.concat(this.URCENI.activity).forEach((item) => {
            if (item.value === v) {
                label = item.label;
            }
        });

        return label;
    },

    /**
     * Text do buňky kalendáře: „příjem/výdej (rozdíl)“ – jen čísla, např.
     * „1650/1900 (+250)“ (rozdíl = příjem − výdej).
     */
    cellText(day) {
        const d = day || {};
        const income = Math.round(Number(d.income) || 0);
        const expense = Math.round(Number(d.expense) || 0);
        const balance = income - expense;
        const sign = balance > 0 ? '+' : (balance < 0 ? '-' : '');

        return income + '/' + expense + ' (' + sign + Math.abs(balance) + ')';
    },

    /**
     * Třída barvy buňky: výdej větší než příjem = zeleně (hubneme),
     * jinak červeně.
     */
    cellClass(day) {
        const d = day || {};

        return Number(d.expense) > Number(d.income) ? 'is-good' : 'is-bad';
    },

    /* ---------------- grafy (Highcharts) ---------------- */

    /** Vytvoří / překreslí graf do kontejneru (stará instance se zničí). */
    chart(id, options) {
        const el = document.getElementById(id);

        if (!el || typeof Highcharts === 'undefined') {
            return null;
        }

        Ui.initHighcharts();

        if (this.charts[id]) {
            this.charts[id].destroy();
            delete this.charts[id];
        }

        const base = {
            chart: { backgroundColor: 'transparent', style: { fontFamily: 'inherit' } },
            credits: { enabled: false },
            title: { text: null }
        };
        const cfg = Object.assign({}, base, options);

        cfg.chart = Object.assign({}, base.chart, options.chart || {});
        this.charts[id] = Highcharts.chart(el, cfg);

        return this.charts[id];
    },

    /**
     * Graf „Příjem a výdej po dnech“ (sloupce + bilance) – používá ho stránka
     * Dieta i dashboard (proto samostatná metoda).
     */
    renderBalanceChart(id, days, options) {
        const opts = options || {};
        const categories = [];
        const income = [];
        const expense = [];
        const balance = [];

        (Array.isArray(days) ? days : []).forEach((d) => {
            categories.push(this.shortDate(d.date));
            income.push(Number(d.income) || 0);
            expense.push(-1 * (Number(d.expense) || 0));
            balance.push(Number(d.balance) || 0);
        });

        const target = Number(opts.dailyTarget) || 0;
        const plotLines = target ? [{
            value: target,
            color: '#0d6efd',
            width: 1,
            dashStyle: 'Dash',
            label: { text: 'cíl ' + this.fmtNum(target), style: { color: '#0d6efd', fontSize: '11px' } }
        }] : [];

        return this.chart(id, {
            chart: { type: 'column' },
            xAxis: { categories: categories, crosshair: true },
            yAxis: { title: { text: 'kcal' }, plotLines: plotLines },
            tooltip: {
                shared: true,
                valueSuffix: ' kcal',
                pointFormatter: function () {
                    return '<span style="color:' + this.color + '">●</span> ' + this.series.name +
                        ': <b>' + Diet.fmtNum(Math.abs(this.y)) + '</b> kcal<br/>';
                }
            },
            plotOptions: {
                column: { borderWidth: 0, groupPadding: 0.08, pointPadding: 0.02 },
                series: { animation: false }
            },
            series: [
                { name: 'Příjem', data: income, color: '#0d6efd' },
                { name: 'Výdej', data: expense, color: '#198754' },
                { name: 'Bilance', type: 'spline', data: balance, color: '#6c757d', dashStyle: 'ShortDash', marker: { enabled: false } }
            ]
        });
    },

    /** Graf „Příjem a výdej – poměr“ (koláč) + popisek pod ním. */
    renderRatio(ratio) {
        const r = ratio || { income: 0, expense: 0 };
        const total = Number(r.income || 0) + Number(r.expense || 0);

        this.chart('dietChartRatio', {
            chart: { type: 'pie' },
            tooltip: { pointFormat: '<b>{point.y}</b> kcal ({point.percentage:.1f} %)' },
            plotOptions: {
                pie: {
                    allowPointSelect: true,
                    cursor: 'pointer',
                    dataLabels: { format: '{point.percentage:.0f} %', style: { fontSize: '11px' } },
                    showInLegend: true
                }
            },
            legend: { itemStyle: { fontSize: '12px', fontWeight: 'normal' } },
            series: [{
                name: '',
                animation: false,
                colorByPoint: true,
                data: [
                    { name: 'Příjem', y: Number(r.income || 0), color: '#0d6efd' },
                    { name: 'Výdej', y: Number(r.expense || 0), color: '#198754' }
                ]
            }]
        });

        if (this.els && this.els.ratioText) {
            this.els.ratioText.textContent = total > 0
                ? 'Příjem ' + this.fmtKcal(r.income) + ' · výdej ' + this.fmtKcal(r.expense)
                : 'Žádná data.';
        }
    },

    /** Graf „Příjem podle složení (g)“ – skládané sloupce maker. */
    renderMacros(days) {
        const categories = [];
        const protein = [];
        const carbs = [];
        const sugar = [];
        const fat = [];
        const fatty = [];

        (Array.isArray(days) ? days : []).forEach((d) => {
            categories.push(this.shortDate(d.date));
            protein.push(Number(d.protein) || 0);
            carbs.push(Number(d.carbs) || 0);
            sugar.push(Number(d.sugar) || 0);
            fat.push(Number(d.fat) || 0);
            fatty.push(Number(d.fatty) || 0);
        });

        this.chart('dietChartMacros', {
            chart: { type: 'column' },
            xAxis: { categories: categories },
            yAxis: { title: { text: 'g' }, min: 0 },
            tooltip: { shared: true, valueSuffix: ' g' },
            plotOptions: {
                column: { stacking: 'normal', borderWidth: 0, groupPadding: 0.08, pointPadding: 0.02 },
                series: { animation: false }
            },
            series: [
                { name: 'Bílkoviny', data: protein, color: '#0d6efd' },
                { name: 'Sacharidy', data: carbs, color: '#ffc107' },
                { name: 'Cukry', data: sugar, color: '#fd7e14' },
                { name: 'Tuky', data: fat, color: '#dc3545' },
                { name: 'M. kyseliny', data: fatty, color: '#6f42c1' }
            ]
        });
    },

    /** Graf „Vývoj váhy“ (křivka + cíl). */
    renderWeight(points, targets) {
        const categories = [];
        const values = [];
        const list = Array.isArray(points) ? points : [];

        list.forEach((p) => {
            categories.push(this.shortDate(p.date));
            values.push(Number(p.kg) || 0);
        });

        const target = targets && Number(targets.weight) ? Number(targets.weight) : 0;
        const plotLines = target ? [{
            value: target,
            color: '#fd7e14',
            width: 1,
            dashStyle: 'Dash',
            label: { text: 'cíl ' + this.fmtNum(target) + ' kg', style: { color: '#fd7e14', fontSize: '11px' } }
        }] : [];

        this.chart('dietChartWeight', {
            chart: { type: 'spline' },
            xAxis: { categories: categories },
            yAxis: { title: { text: 'kg' }, plotLines: plotLines, allowDecimals: true },
            tooltip: { valueSuffix: ' kg', valueDecimals: 1 },
            plotOptions: {
                spline: { marker: { enabled: list.length < 40, radius: 3 }, lineWidth: 2 },
                series: { animation: false }
            },
            series: [{ name: 'Váha', data: values, color: '#fd7e14' }]
        });
    },

    /* ---------------- vykreslení stránky ---------------- */

    /** Přehled – dnešní souhrn, poslední váha a všechny grafy. */
    renderStats(data) {
        const els = this.els || {};
        const today = (data && data.today) || { income: 0, expense: 0, balance: 0 };
        const targets = (data && data.targets) || {};

        if (els.todayIncome) {
            els.todayIncome.textContent = this.fmtNum(today.income);
        }

        if (els.todayExpense) {
            els.todayExpense.textContent = this.fmtNum(today.expense);
        }

        if (els.todayBalance) {
            els.todayBalance.textContent = (today.balance > 0 ? '+' : '') + this.fmtNum(today.balance);

            const badge = els.todayBalance.closest('.badge');

            if (badge) {
                badge.classList.toggle('text-bg-warning', today.balance >= 0);
                badge.classList.toggle('text-bg-danger', today.balance < 0);
            }
        }

        if (els.lastWeight) {
            els.lastWeight.textContent = data && data.last_weight
                ? 'Váha ' + this.fmtNum(data.last_weight.kg, 1) + ' kg · ' + this.shortDate(data.last_weight.date)
                : 'Váha bez záznamu';
        }

        this.renderBalanceChart('dietChartBalance', (data && data.days) || [], { dailyTarget: targets.daily });
        this.renderRatio(data && data.ratio);
        this.renderMacros((data && data.days) || []);
        this.renderWeight((data && data.weight) || [], targets);
    },

    /** Detail dne – seznam položek, součty a koláč podle složení. */
    renderDay(data) {
        const els = this.els || {};
        const items = Array.isArray(data.items) ? data.items : [];
        const income = Number(data.income || 0);
        const expense = Number(data.expense || 0);
        const balance = data.balance === undefined ? income - expense : Number(data.balance);

        if (els.dayItems) {
            els.dayItems.textContent = '';
            items.forEach((item) => els.dayItems.appendChild(this.buildEntryLi(item)));

            if (!items.length) {
                const li = document.createElement('li');
                li.className = 'list-group-item text-body-secondary px-0';
                li.textContent = 'Žádné zápisy.';
                els.dayItems.appendChild(li);
            }
        }

        if (els.dayTotal) {
            els.dayTotal.textContent = items.length
                ? 'Příjem ' + this.fmtKcal(income) + ' · výdej ' + this.fmtKcal(expense)
                    + ' · bilance ' + (balance > 0 ? '+' : '') + this.fmtKcal(balance)
                : '–';
        }

        const pieData = (data.pie || []).map((p) => ({ name: p.name, y: p.kcal }));
        const hasData = pieData.length > 0;

        if (!hasData) {
            pieData.push({ name: 'Bez záznamů', y: 1, color: '#dee2e6' });
        }

        this.chart('dietChartDay', {
            chart: { type: 'pie' },
            tooltip: { enabled: hasData, pointFormat: '<b>{point.y}</b> kcal' },
            plotOptions: {
                pie: {
                    borderWidth: 0,
                    dataLabels: {
                        enabled: hasData,
                        format: '{point.percentage:.0f} %',
                        style: { fontSize: '10px' }
                    },
                    showInLegend: false
                }
            },
            series: [{ name: '', colorByPoint: true, animation: false, data: pieData }]
        });
    },

    /** Řádek položky v Detailu dne (čas, název, kcal, košík). */
    buildEntryLi(item) {
        const li = document.createElement('li');
        li.className = 'list-group-item d-flex justify-content-between align-items-center gap-2 px-0';

        const left = document.createElement('div');
        left.className = 'text-truncate';

        const time = document.createElement('span');
        time.className = 'text-body-secondary me-1';
        time.textContent = item.time || '';

        const name = document.createElement('span');
        name.textContent = item.name || '';

        left.append(time, name);

        const right = document.createElement('div');
        right.className = 'd-flex align-items-center gap-2 text-nowrap';

        const value = document.createElement('span');
        value.className = item.income ? 'text-primary' : 'text-success';
        value.textContent = (item.income ? '+' : '−') + this.fmtNum(Math.abs(Number(item.kcal) || 0)) + ' kcal';

        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'btn btn-sm btn-link text-danger p-0';
        del.title = 'Smazat';
        del.setAttribute('data-diet-entry-delete', String(item.id));
        del.innerHTML = '<i class="bi bi-x-circle"></i>';

        right.append(value, del);
        li.append(left, right);

        return li;
    },

    /** Zápisy (posledních 1 / 7 / 30 dní) do stránky. */
    renderTimeline(data) {
        const els = this.els || {};
        const items = Array.isArray(data.items) ? data.items : [];
        const days = Array.isArray(data.days) && data.days.length ? data.days : [Ui.isoDate(new Date())];
        const today = days[days.length - 1];

        if (els.timelineInfo) {
            els.timelineInfo.textContent = (days.length > 1
                ? this.shortDate(days[0]) + ' – ' + this.shortDate(today)
                : this.shortDate(today)) + ' · ' + this.fmtNum(items.length) + ' zápisů';
        }

        if (!els.timeline) {
            return;
        }

        els.timeline.textContent = '';
        els.timeline.appendChild(this.buildTimeline(data, { deletable: true }));
    },

    /**
     * Řada sloupců dnů se zápisy (používá stránka Dieta i dashboard).
     * `options.deletable` = přidat košík k zápisu (na dashboardu ne).
     */
    buildTimeline(data, options) {
        const opts = options || {};
        const items = Array.isArray(data && data.items) ? data.items : [];
        let days = Array.isArray(data && data.days) ? data.days : [];

        if (!days.length) {
            days = [Ui.isoDate(new Date())];
        }

        const today = days[days.length - 1];
        const byDay = {};

        items.forEach((item) => {
            if (!byDay[item.date]) {
                byDay[item.date] = [];
            }

            byDay[item.date].push(item);
        });

        const row = document.createElement('div');
        row.className = 'diet-timeline-row';

        days.forEach((date) => {
            row.appendChild(this.buildDayBox(date, byDay[date] || [], {
                isToday: date === today,
                single: days.length === 1,
                deletable: opts.deletable !== false
            }));
        });

        return row;
    },

    /** Jeden den v Zápisech: hlavička, součty a seznam zápisů. */
    buildDayBox(date, items, options) {
        const opts = options || {};
        const box = document.createElement('div');

        box.className = 'diet-day-box';
        box.setAttribute('data-day', date);

        if (opts.isToday) {
            box.classList.add('is-today');
        }

        if (opts.single) {
            box.classList.add('is-single');
        }

        let income = 0;
        let expense = 0;

        items.forEach((item) => {
            const kcal = Number(item.kcal) || 0;

            if (kcal >= 0) {
                income += kcal;
            } else {
                expense += Math.abs(kcal);
            }
        });

        const head = document.createElement('div');
        head.className = 'diet-day-head';

        const dayName = document.createElement('span');
        dayName.className = 'diet-day-name';
        dayName.textContent = this.weekdayLabel(date);

        if (opts.isToday) {
            const badge = document.createElement('span');
            badge.className = 'badge text-bg-primary ms-1';
            badge.textContent = 'dnes';
            dayName.appendChild(badge);
        }

        const dayDate = document.createElement('span');
        dayDate.className = 'text-body-secondary fw-normal';
        dayDate.textContent = this.dayMonthLabel(date);

        head.append(dayName, dayDate);
        box.appendChild(head);

        const totals = document.createElement('div');
        totals.className = 'diet-day-totals';
        totals.textContent = 'Příjem ' + this.fmtNum(income) + ' · Výdej ' + this.fmtNum(expense);
        box.appendChild(totals);

        const list = document.createElement('div');
        list.className = 'diet-day-list';

        if (!items.length) {
            const empty = document.createElement('div');
            empty.className = 'diet-day-empty';
            empty.textContent = '–';
            list.appendChild(empty);
        }

        items.forEach((item) => list.appendChild(this.buildTimelineRow(item, opts.deletable)));

        box.appendChild(list);

        return box;
    },

    /** Řádek zápisu v Zápisech (barva podle zařazení, kcal, případně košík). */
    buildTimelineRow(item, deletable) {
        const kcal = Math.abs(Number(item.kcal) || 0);
        const label = this.urceniLabel(item.meal);
        const title = (item.time || '') + (label ? ' · ' + label : '') + ' · ' + this.fmtNum(kcal) + ' kcal';

        const row = document.createElement('div');
        row.className = 'diet-timeline-item ' + (this.URCENI_CLASSES[item.meal] || this.URCENI_CLASSES[0]);
        row.title = title;

        const name = document.createElement('span');
        name.className = 'diet-timeline-name';
        name.textContent = (item.name || '') + ' ';

        const value = document.createElement('span');
        value.className = item.income ? 'text-primary' : 'text-success';
        value.textContent = '(' + this.fmtNum(kcal) + ')';
        name.appendChild(value);

        row.appendChild(name);

        if (deletable) {
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'btn btn-sm btn-link text-danger p-0 lh-1';
            del.title = 'Smazat';
            del.setAttribute('data-diet-entry-delete', String(item.id));
            del.innerHTML = '<i class="bi bi-x-circle"></i>';
            row.appendChild(del);
        }

        return row;
    }
};
