/**
 * Stats – statistiky (routa #/stats, fáze 22, grafy fáze W).
 *
 * Všechna čísla počítá server (GET /api/stats.php), tahle stránka jen kreslí:
 *   - filtr v URL (#/stats?plan=1&sport=2) je jediný zdroj pravdy; ovládací
 *     prvky mění hash a překreslení zajistí router (App.route -> Stats.activate),
 *     takže funguje i tlačítko Zpět a odkaz na konkrétní pohled jde poslat,
 *   - KPI karty, tři grafy i tabulka vznikají z jedné odpovědi, takže se nikdy
 *     nemůžou rozjet proti sobě,
 *   - přepínač metriky (vzdálenost / čas / tréninky) jen překreslí grafy z už
 *     načtených dat – bez dalšího requestu.
 *
 * Grafy:
 *   1) #statsTimelineChart – kumulativní progres v čase (naplánováno vs. hotovo),
 *   2) #statsSportChart    – rozpad podle sportu (vždy, paleta barev sportů),
 *   3) #statsPlanChart     – rozpad podle plánu (jen při „všechny plány“).
 * Rozpady 2) a 3) chodí ze serveru jako `breakdowns.sport` / `breakdowns.plan`
 * (stejná data jako tabulka, jen jiná úroveň), takže se dají kreslit oba naráz.
 *
 * Drilldown: každý řádek rozpadu (i sloupec grafu) nese `drilldown` = filtr,
 * který se má aplikovat (plán -> sport -> den). Klient tedy nezná pravidla
 * drilldownu, jen aplikuje, co server pošle; na poslední úrovni je null.
 */
const Stats = {
    /** Naposledy načtená odpověď API (null = ještě nic / chyba). */
    data: null,

    /** Ochrana proti doručení starší odpovědi, než je ta poslední. */
    requestId: 0,

    /** Zvolená metrika grafů – všechna data chodí najednou. */
    metric: 'distance',

    /** Highcharts instance podle klíčů (kreslí se do divů v render()). */
    charts: { timeline: null, sport: null, plan: null },

    /** true = Highcharts už dostal globální setOptions. */
    chartsReady: false,

    /** Výška grafů: desktop / mobil (stejná čísla jako v app.css). */
    CHART_HEIGHT: 300,
    CHART_HEIGHT_MOBILE: 250,

    /** Nabídka přepínače metriky (label = text na tlačítku). */
    METRICS: [
        { key: 'distance', label: 'Vzdálenost' },
        { key: 'time', label: 'Čas' },
        { key: 'count', label: 'Tréninky' }
    ],

    /**
     * Paleta pro sloupce podle sportu (Bootstrap 5 tóny + pár doplňkových).
     * Sporty nad 7 se cyklí – rozpad podle sportu jich tolik nemívá.
     */
    SPORT_COLORS: ['#0d6efd', '#198754', '#fd7e14', '#6f42c1', '#20c997', '#dc3545', '#ffc107'],

    /** Popisky úrovní rozpadu (titulek karty + hlavička prvního sloupce). */
    GROUP_LABELS: {
        sport: { title: 'Rozpad podle sportu', column: 'Sport' },
        plan: { title: 'Rozpad podle plánu', column: 'Plán' },
        day: { title: 'Rozpad podle dne', column: 'Den' }
    },

    /* ---------------- filtry a router ---------------- */

    /**
     * Filtry z hashe (#/stats?plan=1&sport=2). Neplatné hodnoty = null.
     * @returns {{planId: (number|null), sportId: (number|null)}}
     */
    filtersFromHash() {
        const params = (typeof App !== 'undefined' && typeof App.currentParams === 'function')
            ? App.currentParams()
            : {};

        return {
            planId: this.toId(params.plan),
            sportId: this.toId(params.sport)
        };
    },

    /** "12" -> 12, prázdné / nesmyslné -> null. */
    toId(value) {
        const num = Number(value);

        return (value === null || value === undefined || value === '' || !isFinite(num) || num <= 0)
            ? null
            : Math.round(num);
    },

    /** Hash pro dané filtry (prázdné filtry = čisté #/stats). */
    hashFor(filters) {
        const params = [];

        if (filters.planId) {
            params.push('plan=' + filters.planId);
        }

        if (filters.sportId) {
            params.push('sport=' + filters.sportId);
        }

        return '#/stats' + (params.length ? '?' + params.join('&') : '');
    },

    /**
     * Aplikuje změnu filtrů. Mění se jen předané klíče, zbytek zůstává.
     * Nový hash = push (ne replace), takže Zpět vrací předchozí pohled.
     *
     * @param {{planId?: (number|null), sportId?: (number|null)}} patch
     */
    applyFilters(patch) {
        const current = this.filtersFromHash();
        const has = (key) => Object.prototype.hasOwnProperty.call(patch, key);

        const next = {
            planId: has('planId') ? this.toId(patch.planId) : current.planId,
            sportId: has('sportId') ? this.toId(patch.sportId) : current.sportId
        };

        const hash = this.hashFor(next);

        if (location.hash === hash) {
            this.activate();
            return;
        }

        location.hash = hash;
    },

    /** Drilldown z řádku / bodu grafu (null = poslední úroveň, nic se neděje). */
    onDrilldown(drilldown) {
        if (!drilldown || typeof drilldown !== 'object') {
            return;
        }

        const current = this.filtersFromHash();

        this.applyFilters({
            planId: drilldown.plan_id === undefined ? current.planId : drilldown.plan_id,
            sportId: drilldown.sport_id === undefined ? current.sportId : drilldown.sport_id
        });
    },

    /* ---------------- načtení dat ---------------- */

    /** Volá se při každém vstupu na #/stats (router). */
    async activate() {
        const root = document.getElementById('view-stats');

        if (!root) {
            return;
        }

        await this.load();
    },

    /** Načte statistiky pro filtry z URL a překreslí stránku. */
    async load() {
        const root = document.getElementById('view-stats');
        const filters = this.filtersFromHash();
        const id = ++this.requestId;

        if (root) {
            Ui.loading(root, true);
        }

        // Kolečko i v grafech – při drilldownu zůstávají na obrazovce stará
        // data, takže musí být vidět, že se počítá nový stav.
        this.showLoading();

        try {
            const data = await Api.get('/api/stats.php', {
                plan_id: filters.planId,
                sport_id: filters.sportId
            });

            if (id !== this.requestId) {
                return; // mezitím se přepnul filtr, tahle odpověď je stará
            }

            this.data = data;
            this.render();
        } catch (e) {
            if (id !== this.requestId) {
                return;
            }

            this.data = null;
            this.showError(e.message);
        } finally {
            if (root) {
                Ui.loading(root, false);
            }
        }
    },

    /* ---------------- vykreslení stránky ---------------- */

    /** Překreslí celou stránku z this.data (bez requestu). */
    render() {
        const root = document.getElementById('view-stats');
        const data = this.data;

        if (!root || !data) {
            return;
        }

        this.destroyCharts();
        root.textContent = '';

        root.appendChild(this.buildToolbar(data));

        if (!data.filters.plans.length) {
            root.appendChild(this.buildEmptyState(
                'Zatím žádný plán',
                'Statistiky se počítají z denních tréninků – nejdřív vytvoř plán a naplánuj do něj tréninky.',
                '#/kalendar',
                'Přejít do kalendáře'
            ));
            return;
        }

        if (data.empty) {
            root.appendChild(this.buildEmptyState(
                'Pro tento filtr nejsou žádná data',
                'V rozsahu nejsou žádné tréninky. Zkus jiný plán nebo zruš filtr sportu.',
                null,
                null,
                true
            ));
            return;
        }

        root.appendChild(this.buildKpi(data));
        root.appendChild(this.buildChartRow(data));
        root.appendChild(this.buildTable(data));

        this.drawCharts(data);
    },

    /** Chybová karta (server nedostupný, 404 na plán…). */
    showError(message) {
        const root = document.getElementById('view-stats');

        if (!root) {
            return;
        }

        this.destroyCharts();
        root.textContent = '';

        const alert = this.node('div', 'alert alert-danger d-flex flex-wrap align-items-center gap-2');
        alert.setAttribute('role', 'alert');
        alert.appendChild(this.node('span', 'flex-grow-1', 'Statistiky se nepodařilo načíst: ' + message));

        const retry = this.node('button', 'btn btn-sm btn-light', 'Zkusit znovu');
        retry.type = 'button';
        retry.addEventListener('click', () => this.load());
        alert.appendChild(retry);

        root.appendChild(alert);
    },

    /** Prázdný stav (žádný plán / žádná data pro filtr). */
    buildEmptyState(title, text, href, linkText, withReset) {
        const card = this.node('div', 'card stats-empty');
        const body = this.node('div', 'card-body text-center');

        const icon = this.node('div', 'stats-empty-icon');
        icon.appendChild(this.node('i', 'bi bi-bar-chart-line'));
        body.appendChild(icon);

        body.appendChild(this.node('h5', 'mt-2 mb-1', title));
        body.appendChild(this.node('p', 'text-muted mb-3', text));

        const actions = this.node('div', 'd-flex flex-wrap justify-content-center gap-2');

        if (href && linkText) {
            const link = this.node('a', 'btn btn-primary btn-sm', linkText);
            link.href = href;
            actions.appendChild(link);
        }

        if (withReset) {
            const reset = this.node('button', 'btn btn-light btn-sm', 'Zrušit filtry');
            reset.type = 'button';
            reset.addEventListener('click', () => this.applyFilters({ planId: null, sportId: null }));
            actions.appendChild(reset);
        }

        if (actions.childElementCount) {
            body.appendChild(actions);
        }

        card.appendChild(body);

        return card;
    },

    /* ---------------- toolbar (filtr + breadcrumb) ---------------- */

    /** Lišta: breadcrumb s rozsahem vlevo, selecty plánu a sportu vpravo. */
    buildToolbar(data) {
        const wrap = this.node('div', 'stats-toolbar d-flex flex-wrap align-items-end justify-content-between gap-2 mb-3');

        const left = this.node('div', 'd-flex flex-column gap-1');
        left.appendChild(this.buildBreadcrumb(data));
        left.appendChild(this.node('div', 'small text-muted', this.scopeText(data)));
        wrap.appendChild(left);

        const right = this.node('div', 'd-flex flex-wrap gap-2');
        right.appendChild(this.buildPlanSelect(data));
        right.appendChild(this.buildSportSelect(data));
        wrap.appendChild(right);

        return wrap;
    },

    /**
     * Breadcrumb aktuálního filtru. „Všechny plány“ je vždy odkaz zpět na
     * root, plán a sport se z něj dají odebírat postupně.
     */
    buildBreadcrumb(data) {
        const nav = this.node('nav', 'stats-breadcrumb');
        nav.setAttribute('aria-label', 'Filtr statistik');

        const filters = data.filters;
        const plan = filters.plans.find((p) => Number(p.id) === Number(filters.plan_id)) || null;
        const sport = filters.sports.find((s) => Number(s.id) === Number(filters.sport_id)) || null;

        if (!plan && !sport) {
            const current = this.node('span', 'stats-crumb stats-crumb-current', 'Všechny plány');
            current.setAttribute('aria-current', 'page');
            nav.appendChild(current);

            return nav;
        }

        nav.appendChild(this.buildCrumbButton('Všechny plány', { planId: null, sportId: null }));

        if (plan) {
            nav.appendChild(this.node('span', 'stats-crumb-sep', '›'));

            if (sport) {
                nav.appendChild(this.buildCrumbButton(plan.name, { planId: plan.id, sportId: null }));
            } else {
                const current = this.node('span', 'stats-crumb stats-crumb-current', plan.name);
                current.setAttribute('aria-current', 'page');
                nav.appendChild(current);
            }
        }

        if (sport) {
            nav.appendChild(this.node('span', 'stats-crumb-sep', '›'));
            const current = this.node('span', 'stats-crumb stats-crumb-current', sport.name);
            current.setAttribute('aria-current', 'page');
            nav.appendChild(current);
        }

        return nav;
    },

    /** Breadcrumbová položka, která umí filtr odebrat. */
    buildCrumbButton(label, patch) {
        const btn = this.node('button', 'stats-crumb', label);
        btn.type = 'button';
        btn.addEventListener('click', () => this.applyFilters(patch));

        return btn;
    },

    /** „Rozsah 1. 2. 2026 – 30. 4. 2026 · úspěšnost k 12. 2. 2026“ */
    scopeText(data) {
        const filters = data.filters;

        return 'Rozsah ' + Ui.fmtDate(filters.range.from) + ' – ' + Ui.fmtDate(filters.range.to)
            + ' · úspěšnost k ' + Ui.fmtDate(filters.today);
    },

    /** Select plánu (prázdná hodnota = všechny plány). */
    buildPlanSelect(data) {
        const select = document.createElement('select');
        select.className = 'form-select form-select-sm stats-filter-select';
        select.id = 'statsPlanFilter';
        select.setAttribute('aria-label', 'Filtr podle plánu');

        const all = document.createElement('option');
        all.value = '';
        all.textContent = 'Všechny plány';
        select.appendChild(all);

        data.filters.plans.forEach((plan) => {
            const option = document.createElement('option');
            option.value = String(plan.id);
            option.textContent = plan.name;
            option.selected = Number(plan.id) === Number(data.filters.plan_id);
            select.appendChild(option);
        });

        select.addEventListener('change', () => this.applyFilters({ planId: this.toId(select.value) }));

        return select;
    },

    /** Select sportu (jen sporty, které se v rozsahu opravdu vyskytují). */
    buildSportSelect(data) {
        const select = document.createElement('select');
        select.className = 'form-select form-select-sm stats-filter-select';
        select.id = 'statsSportFilter';
        select.setAttribute('aria-label', 'Filtr podle sportu');

        const all = document.createElement('option');
        all.value = '';
        all.textContent = 'Všechny sporty';
        select.appendChild(all);

        data.filters.sports.forEach((sport) => {
            const option = document.createElement('option');
            option.value = String(sport.id);
            option.textContent = sport.name;
            option.selected = Number(sport.id) === Number(data.filters.sport_id);
            select.appendChild(option);
        });

        select.addEventListener('change', () => this.applyFilters({ sportId: this.toId(select.value) }));

        return select;
    },

    /* ---------------- KPI karty ---------------- */

    /**
     * Čtyři karty: naplánováno / odtrénováno / zbývá (+ po termínu) /
     * úspěšnost. Hlavní číslo je vzdálenost, pod ní čas a počty.
     */
    buildKpi(data) {
        const row = this.node('div', 'row g-3 mb-3');
        const kpi = data.kpi;

        row.appendChild(this.buildKpiCard({
            title: 'Naplánováno',
            icon: 'bi-calendar-check',
            tone: 'primary',
            metrics: kpi.planned,
            sub: this.metricsSummary(kpi.planned)
        }));

        row.appendChild(this.buildKpiCard({
            title: 'Odtrénováno',
            icon: 'bi-check2-circle',
            tone: 'success',
            metrics: kpi.completed,
            sub: this.metricsSummary(kpi.completed)
        }));

        row.appendChild(this.buildKpiCard({
            title: 'Zbývá',
            icon: 'bi-hourglass-split',
            tone: 'warning',
            metrics: kpi.remaining,
            sub: this.metricsSummary(kpi.remaining),
            note: this.missedText(kpi.missed)
        }));

        row.appendChild(this.buildSuccessCard(kpi));

        return row;
    },

    /** Jedna KPI karta (velké číslo + doplňkové hodnoty + volná poznámka). */
    buildKpiCard(spec) {
        const col = this.node('div', 'col-12 col-sm-6 col-xl-3');
        const card = this.node('div', 'card h-100 stats-kpi stats-kpi-' + spec.tone);
        const body = this.node('div', 'card-body py-3');

        const head = this.node('div', 'd-flex align-items-center gap-2 mb-1');
        head.appendChild(this.node('i', 'bi ' + spec.icon + ' stats-kpi-icon'));
        head.appendChild(this.node('span', 'stats-kpi-title', spec.title));
        body.appendChild(head);

        body.appendChild(this.node('div', 'stats-kpi-main', this.fmtKm(spec.metrics.distance_m)));
        body.appendChild(this.node('div', 'stats-kpi-sub', spec.sub));

        if (spec.note) {
            body.appendChild(this.node('div', 'stats-kpi-note', spec.note));
        }

        card.appendChild(body);
        col.appendChild(card);

        return col;
    },

    /** Karta úspěšnosti – procenta + progress bar + poměr tréninků. */
    buildSuccessCard(kpi) {
        const rate = kpi.success_rate;
        const scope = kpi.success_scope || {};
        const col = this.node('div', 'col-12 col-sm-6 col-xl-3');
        const card = this.node('div', 'card h-100 stats-kpi stats-kpi-info');
        const body = this.node('div', 'card-body py-3');

        const head = this.node('div', 'd-flex align-items-center gap-2 mb-1');
        head.appendChild(this.node('i', 'bi bi-speedometer2 stats-kpi-icon'));
        head.appendChild(this.node('span', 'stats-kpi-title', 'Úspěšnost'));
        body.appendChild(head);

        body.appendChild(this.node('div', 'stats-kpi-main', this.fmtPercent(rate)));

        const bar = this.node('div', 'progress stats-kpi-progress');
        bar.setAttribute('role', 'progressbar');
        bar.setAttribute('aria-valuemin', '0');
        bar.setAttribute('aria-valuemax', '100');
        bar.setAttribute('aria-valuenow', String(Math.round((rate || 0) * 100)));

        const fill = this.node('div', 'progress-bar bg-info');
        fill.style.width = Math.round((rate || 0) * 100) + '%';
        bar.appendChild(fill);
        body.appendChild(bar);

        body.appendChild(this.node(
            'div',
            'stats-kpi-sub',
            Number(scope.trainings_count) > 0
                ? String(scope.completed_count) + ' z ' + String(scope.trainings_count)
                    + ' tréninků do ' + Ui.fmtDate(scope.up_to)
                : 'zatím žádný trénink po termínu'
        ));

        card.appendChild(body);
        col.appendChild(card);

        return col;
    },

    /** „5 h · 3 tréninky · 4 jednotky“ – vedlejší řádek KPI karty. */
    metricsSummary(metrics) {
        const parts = [];

        if (metrics.time_s > 0) {
            parts.push(this.fmtHours(metrics.time_s));
        }

        parts.push(this.fmtCount(metrics.trainings_count, 'trénink', 'tréninky', 'tréninků'));

        if (metrics.units_count > 0) {
            parts.push(this.fmtCount(metrics.units_count, 'jednotka', 'jednotky', 'jednotek'));
        }

        return parts.join(' · ');
    },

    /** Poznámka na kartě „Zbývá“ – co už mělo být hotové a není. */
    missedText(missed) {
        if (!missed || (missed.trainings_count === 0 && missed.distance_m === 0 && missed.time_s === 0)) {
            return '';
        }

        return 'po termínu ' + this.fmtCount(missed.trainings_count, 'trénink', 'tréninky', 'tréninků')
            + ', ' + this.fmtKm(missed.distance_m);
    },

    /* ---------------- grafy ---------------- */

    /**
     * Grafy: kumulativní progres přes celou šířku a pod ním rozpad podle
     * sportu + podle plánu. Graf podle plánu se kreslí jen při „všechny plány“
     * (`breakdowns.plan` chybí) – jinak by jen opakoval filtr.
     */
    buildChartRow(data) {
        const wrap = this.node('div', 'stats-charts');

        const timelineRow = this.node('div', 'row g-3 mb-3');
        const timelineCol = this.node('div', 'col-12');
        timelineCol.appendChild(this.buildChartCard({
            title: 'Kumulativní progres',
            subtitle: 'naplánováno vs. odtrénováno v čase',
            chartId: 'statsTimelineChart',
            extra: [this.buildMetricToggle()]
        }));
        timelineRow.appendChild(timelineCol);
        wrap.appendChild(timelineRow);

        const planRows = this.planRows(data);
        const breakdownRow = this.node('div', 'row g-3 mb-3');

        const sportCol = this.node('div', planRows ? 'col-12 col-xl-6' : 'col-12');
        sportCol.appendChild(this.buildChartCard({
            title: 'Rozpad podle sportu',
            subtitle: 'klikni na sloupec pro detail sportu',
            chartId: 'statsSportChart',
            extra: []
        }));
        breakdownRow.appendChild(sportCol);

        if (planRows) {
            const planCol = this.node('div', 'col-12 col-xl-6');
            planCol.appendChild(this.buildChartCard({
                title: 'Rozpad podle plánu',
                subtitle: 'klikni na sloupec pro detail plánu',
                chartId: 'statsPlanChart',
                extra: []
            }));
            breakdownRow.appendChild(planCol);
        }

        wrap.appendChild(breakdownRow);

        return wrap;
    },

    /** Karta s grafem (titulek, podtitulek a místo pro HTML Highcharts). */
    buildChartCard(spec) {
        const card = this.node('div', 'card h-100');
        const header = this.node('div', 'card-header py-2 d-flex align-items-center justify-content-between gap-2');

        const titles = this.node('div', 'd-flex flex-column');
        titles.appendChild(this.node('span', 'small fw-semibold', spec.title));
        titles.appendChild(this.node('span', 'text-muted stats-chart-subtitle', spec.subtitle));
        header.appendChild(titles);

        if (spec.extra && spec.extra.length) {
            const right = this.node('div', 'd-flex align-items-center gap-1');
            spec.extra.forEach((node) => right.appendChild(node));
            header.appendChild(right);
        }

        card.appendChild(header);

        const body = this.node('div', 'card-body py-2');
        const chart = this.node('div', 'stats-chart');
        chart.id = spec.chartId;
        body.appendChild(chart);
        card.appendChild(body);

        return card;
    },

    /** Přepínač metriky (km / hodiny / tréninky) – jen překreslí grafy. */
    buildMetricToggle() {
        const group = this.node('div', 'btn-group btn-group-sm');
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', 'Metrika grafů');

        this.METRICS.forEach((metric) => {
            const active = metric.key === this.metric;
            const btn = this.node('button', 'btn btn-outline-secondary' + (active ? ' active' : ''), metric.label);
            btn.type = 'button';
            btn.setAttribute('data-metric', metric.key);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
            btn.addEventListener('click', () => this.setMetric(metric.key));
            group.appendChild(btn);
        });

        return group;
    },

    /** Změna metriky – přepočítá grafy i tabulku z už načtených dat. */
    setMetric(key) {
        if (this.metric === key || !this.data) {
            return;
        }

        this.metric = key;
        this.render();
    },

    /** Roztočí „Načítám…“ v existujících grafech (během requestu). */
    showLoading() {
        if (typeof Highcharts === 'undefined') {
            return;
        }

        Object.keys(this.charts).forEach((key) => {
            const chart = this.charts[key];

            if (chart && typeof chart.showLoading === 'function') {
                try {
                    chart.showLoading('Načítám…');
                } catch (e) {
                    // graf mohl být mezitím zlikvidován – nic se neděje
                }
            }
        });
    },

    /** Zruší existující Highcharts instance (před překreslením). */
    destroyCharts() {
        ['timeline', 'sport', 'plan'].forEach((key) => {
            const chart = this.charts[key];

            if (chart && typeof chart.destroy === 'function') {
                try {
                    chart.destroy();
                } catch (e) {
                    // graf už mohl být z DOM odstraněn – nic se neděje
                }
            }

            this.charts[key] = null;
        });
    },

    /**
     * Vykreslí tři grafy. Když Highcharts chybí, ukáže se místo grafu
     * vysvětlující text – tabulka a KPI karty fungují dál.
     */
    drawCharts(data) {
        if (typeof Highcharts === 'undefined') {
            ['statsTimelineChart', 'statsSportChart', 'statsPlanChart'].forEach((id) => {
                this.chartPlaceholder(id, 'Graf se nepodařilo načíst (Highcharts není dostupný).');
            });

            return;
        }

        this.initChartOptions();

        this.chartTimeline(data);
        this.chartBreakdown('sport', 'statsSportChart', this.sportRows(data), data);
        this.chartBreakdown('plan', 'statsPlanChart', this.planRows(data), data);
    },

    /** Graf 1: kumulativní progres (nebo text, když metrika nemá data). */
    chartTimeline(data) {
        if (!this.timelineHasValues(data, this.metric)) {
            this.chartPlaceholder(
                'statsTimelineChart',
                'Pro tuto metriku nejsou v rozsahu žádná data – zkus jinou (vzdálenost / čas / tréninky).'
            );

            return;
        }

        this.charts.timeline = Highcharts.chart('statsTimelineChart', this.timelineOptions(data, this.metric));
    },

    /** Graf 2/3: sloupcový rozpad (null řádky = graf se nekreslí). */
    chartBreakdown(key, chartId, rows, data) {
        if (!rows) {
            return;
        }

        if (!this.rowsHaveValues(rows, this.metric)) {
            this.chartPlaceholder(chartId, 'Pro tuto metriku nejsou v rozsahu žádná data.');

            return;
        }

        const options = key === 'sport'
            ? this.sportChartOptions(data, this.metric, rows)
            : this.planChartOptions(data, this.metric, rows);

        this.charts[key] = Highcharts.chart(chartId, options);
    },

    /** Text místo grafu (prázdná data / chybějící knihovna). */
    chartPlaceholder(chartId, text) {
        const el = document.getElementById(chartId);

        if (!el) {
            return;
        }

        el.textContent = '';
        el.classList.add('stats-chart-empty');
        el.appendChild(this.node('p', 'text-muted small text-center mb-0 px-3', text));
    },

    /** Jednorázové nastavení Highcharts (čeština v popiscích a oddělovače). */
    initChartOptions() {
        if (this.chartsReady) {
            return;
        }

        Highcharts.setOptions({
            lang: {
                thousandsSep: ' ',
                decimalPoint: ',',
                months: [
                    'leden', 'únor', 'březen', 'duben', 'květen', 'červen',
                    'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'
                ],
                shortMonths: ['led', 'úno', 'bře', 'dub', 'kvě', 'čvn', 'čvc', 'srp', 'zář', 'říj', 'lis', 'pro'],
                weekdays: ['neděle', 'pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota'],
                rangeSelectorZoom: 'Rozsah'
            },
            credits: {
                enabled: true,
                text: 'Highcharts',
                href: 'https://www.highcharts.com?credits'
            }
        });

        this.chartsReady = true;
    },

    /* ---------------- hodnoty metriky ---------------- */

    /** Hodnota metrik pro zvolenou metriku (km / hodiny / počet tréninků). */
    metricValue(metrics, metric) {
        if (metric === 'time') {
            return Number(metrics.time_s || 0) / 3600;
        }

        if (metric === 'count') {
            return Number(metrics.trainings_count || 0);
        }

        return Number(metrics.distance_m || 0) / 1000;
    },

    /** Jednotka do tooltipu a osy Y. */
    metricUnit(metric) {
        if (metric === 'time') {
            return 'h';
        }

        return metric === 'count' ? '' : 'km';
    },

    /** Titulek osy Y. */
    metricAxisTitle(metric) {
        if (metric === 'time') {
            return 'hodiny';
        }

        return metric === 'count' ? 'tréninky' : 'km';
    },

    /** Má časová osa pro tuto metriku co kreslit? */
    timelineHasValues(data, metric) {
        return data.timeline.some((row) => this.metricValue(row.planned, metric) > 0
            || this.metricValue(row.completed, metric) > 0);
    },

    /**
     * Řádky pro graf podle sportu. Server posílá rozpad podle sportu vždy
     * (`breakdowns.sport`, počítaný bez filtru sportu, aby šly ostatní sporty
     * ztlumit); fallback je aktuální rozpad, kdyby pole chybělo (starší API).
     */
    sportRows(data) {
        if (data.breakdowns && data.breakdowns.sport) {
            return data.breakdowns.sport.rows;
        }

        return data.breakdown.group_by === 'sport' ? data.breakdown.rows : [];
    },

    /**
     * Řádky pro graf podle plánu; null = graf se vůbec nekreslí (je vybraný
     * konkrétní plán, takže rozpad podle plánu nedává smysl).
     */
    planRows(data) {
        if (data.breakdowns && data.breakdowns.plan) {
            return data.breakdowns.plan.rows;
        }

        if (!data.filters.plan_id && data.breakdown.group_by === 'plan') {
            return data.breakdown.rows;
        }

        return null;
    },

    /** Mají řádky pro tuto metriku co kreslit? */
    rowsHaveValues(rows, metric) {
        return (rows || []).some((row) => this.metricValue(row.planned, metric) > 0
            || this.metricValue(row.completed, metric) > 0);
    },

    /**
     * „5 km / 3 km (60 %)“ – naplánováno / odtrénováno s podílem. Používá se
     * v tooltipech všech grafů, aby čísla vypadala všude stejně.
     */
    pairText(planned, completed, metric) {
        const unit = this.metricUnit(metric);
        const suffix = unit ? ' ' + unit : '';
        const fmt = (value) => Number(value || 0).toLocaleString('cs-CZ', { maximumFractionDigits: 1 });
        const percent = Number(planned) > 0
            ? ' (' + Math.round((Number(completed) / Number(planned)) * 100) + ' %)'
            : '';

        return fmt(planned) + suffix + ' / ' + fmt(completed) + suffix + percent;
    },

    /** „2026-12-01“ -> „1. 12.“ (popisek do tooltipu časové osy). */
    shortDate(date) {
        const parts = String(date).split('-');

        if (parts.length < 3) {
            return String(date);
        }

        return Number(parts[2]) + '. ' + Number(parts[1]) + '.';
    },

    /**
     * Řady pro časovou osu. Server posílá u každého bucketu i průběžný součet
     * (`cumulative`) – ten se použije přednostně; když chybí, sečte se tady.
     */
    timelineSeries(data, metric) {
        const planned = [];
        const completed = [];
        let sumPlanned = 0;
        let sumCompleted = 0;

        data.timeline.forEach((row) => {
            if (row.cumulative) {
                sumPlanned = this.metricValue(row.cumulative.planned, metric);
                sumCompleted = this.metricValue(row.cumulative.completed, metric);
            } else {
                sumPlanned += this.metricValue(row.planned, metric);
                sumCompleted += this.metricValue(row.completed, metric);
            }

            const x = this.utcFromDate(row.date);
            planned.push([x, this.round(sumPlanned)]);
            completed.push([x, this.round(sumCompleted)]);
        });

        return { planned, completed };
    },

    /** "2026-02-12" -> UTC timestamp (Highcharts datetime, bez posunu pásma). */
    utcFromDate(date) {
        const parts = String(date).split('-');

        return Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2] || 1));
    },

    /** Zaokrouhlení na jedno desetinné místo (grafy netřeba jemnější). */
    round(value) {
        return Math.round(Number(value) * 10) / 10;
    },

    /* ---------------- konfigurace grafů ---------------- */

    /** Kumulativní plocha: naplánováno vs. odtrénováno. */
    timelineOptions(data, metric) {
        const series = this.timelineSeries(data, metric);
        const self = this;
        const labels = { day: '%e. %b', week: '%e. %b', month: '%b %y' };

        // x -> datum bucketu, aby tooltip ukázal přesně to, co poslal server
        const dates = {};

        data.timeline.forEach((row) => {
            dates[this.utcFromDate(row.date)] = row.date;
        });

        return {
            chart: {
                type: 'area',
                height: this.CHART_HEIGHT,
                backgroundColor: 'transparent',
                spacing: [10, 12, 8, 8]
            },
            title: { text: null },
            xAxis: {
                type: 'datetime',
                title: { text: null },
                dateTimeLabelFormats: labels[data.filters.bucket] ? {
                    day: labels[data.filters.bucket],
                    week: labels[data.filters.bucket],
                    month: labels[data.filters.bucket]
                } : undefined,
                tickPixelInterval: 90
            },
            yAxis: {
                min: 0,
                title: { text: this.metricAxisTitle(metric) },
                labels: { format: '{value}' }
            },
            tooltip: {
                shared: true,
                formatter: function () {
                    const values = this.points ? this.points.map((point) => point.y) : [this.y];
                    const date = dates[this.x] ? self.shortDate(dates[this.x]) : String(this.key || '');

                    return '<b>' + date + ':</b> ' + self.pairText(values[0] || 0, values[1] || 0, metric);
                }
            },
            legend: { align: 'left', verticalAlign: 'top', y: -4 },
            plotOptions: {
                series: { animation: false, states: { hover: { lineWidthPlus: 0 } } },
                area: {
                    lineWidth: 2,
                    fillOpacity: 0.12,
                    marker: { enabled: false, radius: 3, symbol: 'circle' }
                }
            },
            credits: { enabled: true },
            accessibility: {
                enabled: true,
                keyboardNavigation: { enabled: true },
                description: 'Kumulativní součet naplánovaných a odtrénovaných hodnot v čase.'
            },
            responsive: {
                rules: [{
                    condition: { maxWidth: 576 },
                    chartOptions: {
                        chart: { height: this.CHART_HEIGHT_MOBILE },
                        legend: { align: 'left', verticalAlign: 'top', y: -2 },
                        yAxis: { title: { text: null } }
                    }
                }]
            },
            series: [
                { name: 'Naplánováno', color: '#0d6efd', data: series.planned },
                { name: 'Odtrénováno', color: '#198754', data: series.completed }
            ]
        };
    },

    /**
     * Graf 2: rozpad podle sportu. Každý sport má barvu z palety; když je
     * filtr sportu aktivní, ostatní sporty se ztlumí, aby vybraný vyskočil.
     * Kliknutí na sloupec aplikuje filtr z `row.drilldown`.
     */
    sportChartOptions(data, metric, rows) {
        const activeSport = data.filters.sport_id === null || data.filters.sport_id === undefined
            ? null
            : Number(data.filters.sport_id);

        return this.barChartOptions({
            rows,
            metric,
            tooltipLabel: (row) => row.label,
            description: 'Rozpad naplánovaných a odtrénovaných hodnot podle sportů; kliknutím na sloupec se přidá filtr sportu.',
            pointColor: (row, index, kind) => this.sportPointColor(row, index, activeSport, kind)
        });
    },

    /**
     * Graf 3: rozpad podle plánu (jen při „všechny plány“). Popisek v tooltipu
     * nese i rozsah plánu, aby šlo poznat, o který plán jde.
     */
    planChartOptions(data, metric, rows) {
        const plansById = {};

        (data.filters.plans || []).forEach((plan) => {
            plansById[Number(plan.id)] = plan;
        });

        return this.barChartOptions({
            rows,
            metric,
            description: 'Rozpad naplánovaných a odtrénovaných hodnot podle plánů; kliknutím na sloupec se přidá filtr plánu.',
            tooltipLabel: (row) => {
                const plan = plansById[Number(row.id)] || null;

                if (!plan) {
                    return row.label;
                }

                return row.label + ' (' + this.shortDate(plan.date_from) + '–' + this.shortDate(plan.date_to) + ')';
            }
        });
    },

    /**
     * Společný základ obou sloupcových grafů: dvě řady (naplánováno /
     * odtrénováno), klikatelné sloupce, tooltip „Běh: 30 km / 20 km (67 %)“
     * a responzivní výška (300 px, na mobilu 250 px).
     */
    barChartOptions(spec) {
        const rows = spec.rows;
        const metric = spec.metric;
        const self = this;

        const points = (kind) => rows.map((row, index) => {
            const point = {
                y: this.round(this.metricValue(row[kind], metric)),
                name: row.label
            };

            const color = spec.pointColor ? spec.pointColor(row, index, kind) : null;

            if (color) {
                point.color = color;
            }

            return point;
        });

        const onClick = function () {
            const row = rows[this.index] || null;

            if (row) {
                self.onDrilldown(row.drilldown);
            }
        };

        return {
            chart: {
                type: 'column',
                height: this.CHART_HEIGHT,
                backgroundColor: 'transparent',
                spacing: [10, 12, 8, 8]
            },
            title: { text: null },
            xAxis: {
                categories: rows.map((row) => row.label),
                crosshair: true,
                labels: {
                    rotation: rows.length > 6 ? -30 : 0,
                    style: { fontSize: '11px' }
                }
            },
            yAxis: {
                min: 0,
                title: { text: this.metricAxisTitle(metric) },
                allowDecimals: metric !== 'count'
            },
            tooltip: {
                shared: true,
                formatter: function () {
                    const point = this.points ? this.points[0].point : this.point;
                    const row = rows[point.index] || null;

                    if (!row) {
                        return false;
                    }

                    return '<b>' + spec.tooltipLabel(row) + '</b>: ' + self.pairText(
                        self.metricValue(row.planned, metric),
                        self.metricValue(row.completed, metric),
                        metric
                    );
                }
            },
            legend: { align: 'left', verticalAlign: 'top', y: -4 },
            plotOptions: {
                column: {
                    borderWidth: 0,
                    borderRadius: 3,
                    groupPadding: 0.1,
                    cursor: 'pointer',
                    animation: false,
                    point: { events: { click: onClick } }
                }
            },
            credits: { enabled: true },
            accessibility: {
                enabled: true,
                keyboardNavigation: { enabled: true },
                description: spec.description
            },
            responsive: {
                rules: [{
                    condition: { maxWidth: 576 },
                    chartOptions: {
                        chart: { height: this.CHART_HEIGHT_MOBILE },
                        legend: { align: 'left', verticalAlign: 'top', y: -2 },
                        xAxis: { labels: { rotation: -45, style: { fontSize: '10px' } } },
                        yAxis: { title: { text: null } }
                    }
                }]
            },
            series: [
                { name: 'Naplánováno', color: '#0d6efd', data: points('planned') },
                { name: 'Odtrénováno', color: '#198754', data: points('completed') }
            ]
        };
    },

    /**
     * Barva sloupce sportu: plný odstín = naplánováno, ztlumený = odtrénováno,
     * a při aktivním filtru sportu se ostatní sporty ztlumí na 30 %.
     */
    sportPointColor(row, index, activeSportId, kind) {
        const base = this.SPORT_COLORS[index % this.SPORT_COLORS.length];
        const dimmed = activeSportId !== null && (row.id === null || Number(row.id) !== activeSportId);

        if (typeof Highcharts.color !== 'function') {
            return dimmed ? '#dee2e6' : base;
        }

        const color = Highcharts.color(base);

        if (dimmed) {
            return color.setOpacity(0.3).get();
        }

        return kind === 'completed' ? color.setOpacity(0.55).get() : color.get();
    },

    /* ---------------- tabulka rozpadu ---------------- */

    /**
     * Tabulka rozpadu (plán / sport / den) s patičkou „Celkem“.
     * Řádky s `drilldown` jsou klikací (myší i Enterem/mezerníkem).
     */
    buildTable(data) {
        const groupBy = data.breakdown.group_by;
        const meta = this.GROUP_LABELS[groupBy] || this.GROUP_LABELS.sport;
        const rows = data.breakdown.rows;

        const card = this.node('div', 'card');
        const header = this.node('div', 'card-header py-2 d-flex align-items-center justify-content-between gap-2');

        const titles = this.node('div', 'd-flex flex-column');
        titles.appendChild(this.node('span', 'small fw-semibold', meta.title));
        titles.appendChild(this.node('span', 'text-muted stats-chart-subtitle', 'klikni na řádek pro detail'));
        header.appendChild(titles);
        header.appendChild(this.node('span', 'badge rounded-pill text-bg-light', String(rows.length)));
        card.appendChild(header);

        const wrap = this.node('div', 'table-responsive');
        const table = document.createElement('table');
        table.className = 'table table-sm table-hover align-middle mb-0 stats-table';
        table.id = 'statsTable';

        table.appendChild(this.buildTableHead(meta.column));
        table.appendChild(this.buildTableBody(rows, groupBy));
        table.appendChild(this.buildTableFoot(data.breakdown.total));

        table.addEventListener('click', (e) => this.onTableActivate(e, rows));
        table.addEventListener('keydown', (e) => this.onTableActivate(e, rows));

        wrap.appendChild(table);
        card.appendChild(wrap);

        return card;
    },

    /** Klik / Enter / mezerník na řádku tabulky = drilldown. */
    onTableActivate(event, rows) {
        const isKeyboard = event.type === 'keydown';

        if (isKeyboard && event.key !== 'Enter' && event.key !== ' ') {
            return;
        }

        const tr = event.target.closest('tr[data-row-index]');

        if (!tr) {
            return;
        }

        const row = rows[Number(tr.getAttribute('data-row-index'))] || null;

        if (!row || !row.drilldown) {
            return;
        }

        if (isKeyboard) {
            event.preventDefault();
        }

        this.onDrilldown(row.drilldown);
    },

    /** Hlavička tabulky – první sloupec se jmenuje podle úrovně rozpadu. */
    buildTableHead(columnLabel) {
        const thead = document.createElement('thead');
        const tr = document.createElement('tr');
        const labels = [columnLabel, 'Naplánováno', 'Odtrénováno', 'Zbývá', 'Úspěšnost'];

        labels.forEach((label, index) => {
            const th = this.node('th', index === 0 ? 'text-start' : 'text-end', label);
            th.setAttribute('scope', 'col');
            tr.appendChild(th);
        });

        thead.appendChild(tr);

        return thead;
    },

    /** Tělo tabulky – jeden řádek na plán / sport / den. */
    buildTableBody(rows, groupBy) {
        const tbody = document.createElement('tbody');

        rows.forEach((row, index) => {
            tbody.appendChild(this.buildTableRow(row, index, groupBy));
        });

        return tbody;
    },

    /** Jeden řádek rozpadu (popisek + tři hodnoty + úspěšnost). */
    buildTableRow(row, index, groupBy) {
        const tr = document.createElement('tr');
        tr.className = 'stats-row' + (row.drilldown ? ' stats-row-drillable' : '');
        tr.setAttribute('data-row-index', String(index));

        if (row.drilldown) {
            tr.tabIndex = 0;
            tr.setAttribute('role', 'button');
            tr.title = 'Zobrazit detail';

            if (row.drilldown.plan_id !== undefined) {
                tr.setAttribute('data-plan-id', String(row.drilldown.plan_id));
            }

            if (row.drilldown.sport_id !== undefined) {
                tr.setAttribute('data-sport-id', String(row.drilldown.sport_id));
            }
        }

        const labelCell = this.node('td', 'text-start');

        if (row.icon) {
            labelCell.appendChild(this.node('i', 'bi ' + row.icon + ' stats-row-icon'));
        }

        labelCell.appendChild(this.node(
            'span',
            'stats-row-label',
            groupBy === 'day' ? Ui.fmtDate(row.label) : row.label
        ));
        tr.appendChild(labelCell);

        tr.appendChild(this.metricCell(row.planned));
        tr.appendChild(this.metricCell(row.completed));
        tr.appendChild(this.metricCell(row.remaining));
        tr.appendChild(this.rateCell(row.success_rate));

        return tr;
    },

    /** Patička s celkovými součty (řádek „Celkem“). */
    buildTableFoot(total) {
        const tfoot = document.createElement('tfoot');
        const tr = document.createElement('tr');
        tr.className = 'stats-total-row';

        const label = this.node('th', 'text-start', 'Celkem');
        label.setAttribute('scope', 'row');
        tr.appendChild(label);

        tr.appendChild(this.metricCell(total.planned));
        tr.appendChild(this.metricCell(total.completed));
        tr.appendChild(this.metricCell(total.remaining));
        tr.appendChild(this.rateCell(total.success_rate));

        tfoot.appendChild(tr);

        return tfoot;
    },

    /** Buňka s hodnotou zvolené metriky + doplňkovými údaji pod ní. */
    metricCell(metrics) {
        const cell = this.node('td', 'text-end');
        cell.appendChild(this.node('div', 'stats-cell-main', this.fmtMetric(metrics, this.metric)));

        const sub = this.formatSecondary(metrics);

        if (sub) {
            cell.appendChild(this.node('div', 'stats-cell-sub', sub));
        }

        return cell;
    },

    /** Buňka úspěšnosti (barevně podle toho, jak to jde). */
    rateCell(rate) {
        const cell = this.node('td', 'text-end');
        const span = this.node('span', 'stats-rate', this.fmtPercent(rate));

        if (rate !== null && rate !== undefined && isFinite(Number(rate))) {
            const value = Number(rate);
            span.classList.add(value >= 0.8 ? 'stats-rate-good' : (value >= 0.5 ? 'stats-rate-mid' : 'stats-rate-bad'));
        }

        cell.appendChild(span);

        return cell;
    },

    /* ---------------- formátování ---------------- */

    /** Hodnota metrik podle zvolené metriky (km / hodiny / počet tréninků). */
    fmtMetric(metrics, metric) {
        if (metric === 'time') {
            return this.fmtHours(metrics.time_s);
        }

        if (metric === 'count') {
            return this.fmtCount(metrics.trainings_count, 'trénink', 'tréninky', 'tréninků');
        }

        return this.fmtKm(metrics.distance_m);
    },

    /** Doplňkové údaje pod hlavní hodnotou (vše kromě zvolené metriky). */
    formatSecondary(metrics) {
        const parts = [];

        if (this.metric !== 'distance' && Number(metrics.distance_m) > 0) {
            parts.push(this.fmtKm(metrics.distance_m));
        }

        if (this.metric !== 'time' && Number(metrics.time_s) > 0) {
            parts.push(this.fmtHours(metrics.time_s));
        }

        if (this.metric !== 'count') {
            parts.push(this.fmtCount(metrics.trainings_count, 'trénink', 'tréninky', 'tréninků'));
        }

        return parts.join(' · ');
    },

    /** Metry -> „12,4 km“ (prázdné = „0 km“). */
    fmtKm(meters) {
        const km = Number(meters || 0) / 1000;

        return km.toLocaleString('cs-CZ', {
            minimumFractionDigits: 0,
            maximumFractionDigits: 1
        }) + ' km';
    },

    /** Sekundy -> „5,5 h“ (prázdné = „0 h“). */
    fmtHours(seconds) {
        const hours = Number(seconds || 0) / 3600;

        return hours.toLocaleString('cs-CZ', {
            minimumFractionDigits: 0,
            maximumFractionDigits: 1
        }) + ' h';
    },

    /** Počet se správným českým skloněním: 1 trénink / 3 tréninky / 5 tréninků. */
    fmtCount(value, one, few, many) {
        const num = Number(value) || 0;

        let word = many;

        if (num === 1) {
            word = one;
        } else if (num >= 2 && num <= 4) {
            word = few;
        }

        return num + ' ' + word;
    },

    /** 0.6667 -> „67 %“, null -> „—“ (žádný trénink po termínu). */
    fmtPercent(rate) {
        if (rate === null || rate === undefined || !isFinite(Number(rate))) {
            return '—';
        }

        return Math.round(Number(rate) * 100) + ' %';
    },

    /** Zkratka pro vytvoření elementu s třídou (a případným textem). */
    node(tag, className, text) {
        const el = document.createElement(tag);

        if (className) {
            el.className = className;
        }

        if (text !== undefined && text !== null) {
            el.textContent = String(text);
        }

        return el;
    }
};










