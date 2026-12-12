/**
 * GpxStats – celkové statistiky GPX (routa #/gpx_stats, fáze 8).
 *
 * Všechna čísla počítá server (GET /api/gpx_stats.php), stránka jen kreslí:
 *   - KPI karty (aktivity, vzdálenost, čas, stoupání, tepy, energie),
 *   - HR zóny jako 100% bar (Ui.buildZoneBar – stejný komponent jako detail
 *     aktivity, takže barvy i popisky pásem sedí),
 *   - sloupcový graf vzdálenosti podle měsíců,
 *   - koláčový graf podílu sportů,
 *   - tabulku rozpadu podle sportu (počty, km, čas, stoupání, podíl),
 *   - mapu všech tras (fáze 23, #gpxStatsMap) dole: hover nad sportem
 *     v rozpadu zvýrazní jeho trasy a hover nad trasou zvýrazní řádek sportu.
 *
 * Data chodí jedním requestem (statistiky) + jedním pro body tras
 * (`/api/gpx_activities.php?points=1`), takže se karty, grafy ani tabulka
 * nemůžou rozejít. Endpoint umí i `?month=YYYY-MM`, ale stránka záměrně
 * zobrazuje celou historii – měsíční souhrn řeší karta pod kalendářem
 * (#gpxMonthStats).
 *
 * Markup si view staví sám (v index.php je jen prázdný #view-gpx-stats),
 * stejně jako Stats – router volá jen activate().
 */
const GpxStats = {
    /** Cache view + poslední odpověď API (null = ještě nic / chyba). */
    view: null,
    data: null,

    /** Aktivity s body tras (GET /api/gpx_activities.php?points=1). */
    activities: [],

    /** Mapa všech tras (GpxMap, fáze 23) a rejstřík sport -> id tras. */
    map: null,
    sportTrackIds: {},
    activitySports: {},

    /** Ochrana proti doručení starší odpovědi, než je ta poslední. */
    requestId: 0,

    /** Highcharts instance (před překreslením se ničí). */
    charts: { month: null, sport: null },

    /** true = Ui.initHighcharts() už proběhl. */
    chartsReady: false,

    /** Výška grafů: desktop / mobil (stejná čísla jako v app.css). */
    CHART_HEIGHT: 300,
    CHART_HEIGHT_MOBILE: 250,

    /** Paleta koláče – sporty nad 8 se cyklí. */
    PIE_COLORS: ['#0d6efd', '#198754', '#fd7e14', '#6f42c1', '#20c997', '#dc3545', '#ffc107', '#0dcaf0'],

    /* ---------------- vstup na routu ---------------- */

    /**
     * Vstup na #/gpx_stats – připraví view, ukáže „Načítám…“ a stáhne data.
     * Volá se z App.route() při každém vstupu na routu.
     *
     * @returns {Promise<Object|null>}
     */
    activate() {
        this.view = document.getElementById('view-gpx-stats');

        if (!this.view) {
            return null;
        }

        this.renderLoading();

        return this.load();
    },

    /**
     * Načte agregaci všech aktivit a překreslí stránku.
     * Pozdní odpověď (rychlý přechod jinam a zpět) se zahazuje podle requestId.
     *
     * @returns {Promise<Object|null>} data odpovědi (null = chyba / zahazeno)
     */
    async load() {
        const seq = ++this.requestId;

        try {
            // statistiky + aktivity s body tras (mapa dole) paralelně
            const [data, activities] = await Promise.all([
                Api.get('/api/gpx_stats.php'),
                Api.get('/api/gpx_activities.php', { points: 1 }).catch(() => [])
            ]);

            if (seq !== this.requestId) {
                return null;
            }

            this.data = data;
            this.activities = Array.isArray(activities) ? activities : [];
            this.render();

            return data;
        } catch (e) {
            if (seq !== this.requestId) {
                return null;
            }

            this.showError(e.message);
            Ui.toast('Statistiky se nepodařilo načíst: ' + e.message, 'danger');

            return null;
        }
    },

    /* ---------------- stavy stránky ---------------- */

    /** Prázdný view se spinnerem (data ještě nejsou). */
    renderLoading() {
        if (!this.view) {
            return null;
        }

        this.destroyMap();
        this.view.textContent = '';

        const card = this.node('div', 'card');
        const body = this.node('div', 'card-body text-center text-muted py-5');
        body.append(this.node('i', 'bi bi-hourglass-split me-2'), document.createTextNode('Načítám statistiky…'));
        card.appendChild(body);
        this.view.appendChild(card);

        return card;
    },

    /** Chybový stav (bez dat není co kreslit). */
    showError(message) {
        if (!this.view) {
            return null;
        }

        this.destroyCharts();
        this.destroyMap();
        this.view.textContent = '';

        const card = this.node('div', 'card stats-empty');
        const body = this.node('div', 'card-body text-center py-5');

        const retry = this.node('button', 'btn btn-sm btn-primary', 'Zkusit znovu');
        retry.type = 'button';
        retry.addEventListener('click', () => {
            this.renderLoading();
            this.load();
        });

        body.append(
            this.node('i', 'bi bi-exclamation-triangle stats-empty-icon d-block mb-2'),
            this.node('p', 'fw-semibold mb-1', 'Statistiky se nepodařilo načíst.'),
            this.node('p', 'text-muted small mb-3', message || ''),
            retry
        );
        card.appendChild(body);
        this.view.appendChild(card);

        return card;
    },

    /** Prázdný stav: žádné aktivity (karty ani grafy nemají co ukázat). */
    buildEmptyState() {
        const card = this.node('div', 'card stats-empty');
        const body = this.node('div', 'card-body text-center py-5');

        const link = this.node('a', 'btn btn-sm btn-primary');
        link.href = '#/gpx_data';
        link.append(this.node('i', 'bi bi-calendar3'), document.createTextNode(' Přejít na GPX data'));

        body.append(
            this.node('i', 'bi bi-activity stats-empty-icon d-block mb-2'),
            this.node('p', 'fw-semibold mb-1', 'Zatím žádné GPX aktivity.'),
            this.node(
                'p',
                'text-muted small mb-3',
                'Nahraj aktivitu tlačítkem „+ Přidat“ v navbaru – statistiky se pak spočítají samy.'
            ),
            link
        );
        card.appendChild(body);

        return card;
    },

    /* ---------------- vykreslení ---------------- */

    /** Celá stránka: hlavička, KPI, HR zóny, grafy a tabulka sportů. */
    render() {
        if (!this.view || !this.data) {
            return null;
        }

        this.destroyCharts();
        this.destroyMap();
        this.view.textContent = '';

        const totals = this.data.totals || {};

        this.view.appendChild(this.buildHeader());

        if (!totals.count) {
            this.view.appendChild(this.buildEmptyState());

            return this.view;
        }

        this.view.appendChild(this.buildKpi());

        const zoneRow = this.node('div', 'row g-3 mb-3');
        const zoneCol = this.node('div', 'col-12');
        zoneCol.appendChild(this.buildZoneCard());
        zoneRow.appendChild(zoneCol);
        this.view.appendChild(zoneRow);

        this.view.appendChild(this.buildChartRow());
        this.view.appendChild(this.buildSportTable());
        this.view.appendChild(this.buildMapCard());

        this.drawCharts();
        this.drawMap();

        return this.view;
    },

    /** Hlavička: rozsah dat, počet aktivit a odkazy (GPX data / obnovit). */
    buildHeader() {
        const totals = this.data.totals || {};

        const card = this.node('div', 'card mb-3');
        const head = this.node('div', 'card-header py-2 d-flex flex-wrap align-items-center justify-content-between gap-2');

        const titles = this.node('div', 'd-flex flex-column');
        titles.appendChild(this.node('span', 'small fw-semibold', 'Statistiky GPX'));

        const range = (totals.first_date && totals.last_date)
            ? Ui.fmtDate(totals.first_date) + ' – ' + Ui.fmtDate(totals.last_date)
            : 'zatím žádná data';
        titles.appendChild(this.node(
            'span',
            'text-muted stats-chart-subtitle',
            range + ' · ' + this.countLabel(totals.count) + ' · '
                + this.countLabel(totals.active_days, 'aktivní den', 'aktivní dny', 'aktivních dní')
        ));
        head.appendChild(titles);

        const actions = this.node('div', 'd-flex align-items-center gap-2');

        const back = this.node('a', 'btn btn-sm btn-light');
        back.href = '#/gpx_data';
        back.title = 'Zpět na měsíční mřížku GPX dat';
        back.append(this.node('i', 'bi bi-calendar3'), document.createTextNode(' GPX data'));

        const refresh = this.node('button', 'btn btn-sm btn-light');
        refresh.type = 'button';
        refresh.title = 'Načíst statistiky znovu';
        refresh.appendChild(this.node('i', 'bi bi-arrow-clockwise'));
        refresh.addEventListener('click', () => {
            this.renderLoading();
            this.load();
        });

        actions.append(back, refresh);
        head.appendChild(actions);
        card.appendChild(head);

        return card;
    },


    /** KPI karty – jedno číslo na kartu, zdroj = totals z API. */
    buildKpi() {
        const totals = this.data.totals || {};
        const row = this.node('div', 'row g-2 mb-3');

        const specs = [
            {
                key: 'count',
                icon: 'bi-activity',
                title: 'Aktivity',
                value: String(totals.count || 0),
                sub: this.countLabel(totals.active_days, 'aktivní den', 'aktivní dny', 'aktivních dní'),
                variant: 'primary'
            },
            {
                key: 'distance',
                icon: 'bi-signpost-split',
                title: 'Vzdálenost',
                value: this.distanceText(totals.distance_m),
                sub: totals.count ? this.averageText(totals.distance_m, totals.count) : '',
                variant: 'success'
            },
            {
                key: 'duration',
                icon: 'bi-stopwatch',
                title: 'Celkový čas',
                value: this.timeText(totals.duration_s),
                sub: totals.moving_time_s ? 'v pohybu ' + this.timeText(totals.moving_time_s) : '',
                variant: 'info'
            },
            {
                key: 'elevation',
                icon: 'bi-graph-up-arrow',
                title: 'Stoupání',
                value: this.elevationText(totals.elevation_gain_m),
                sub: totals.elevation_loss_m ? 'klesání ' + this.elevationText(totals.elevation_loss_m) : '',
                variant: 'warning'
            },
            {
                key: 'hr',
                icon: 'bi-heart-pulse',
                title: 'Ø tepy',
                value: totals.avg_hr ? totals.avg_hr + ' bpm' : '–',
                sub: totals.max_hr ? 'max ' + totals.max_hr + ' bpm' : '',
                variant: 'danger'
            },
            {
                key: 'energy',
                icon: 'bi-fire',
                title: 'Energie',
                value: totals.calories ? this.number(totals.calories) + ' kcal' : '–',
                sub: totals.steps ? this.number(totals.steps) + ' kroků' : '',
                variant: 'secondary'
            }
        ];

        specs.forEach((spec) => {
            const col = this.node('div', 'col-6 col-md-4 col-xl-2');
            col.appendChild(Ui.buildStatCard(spec));
            row.appendChild(col);
        });

        return row;
    },

    /** Karta HR zón – sdílený 100% bar + součet času v zónách. */
    buildZoneCard() {
        const totals = this.data.totals || {};

        const card = this.node('div', 'card');
        const head = this.node('div', 'card-header py-2 d-flex align-items-baseline justify-content-between gap-2');
        const titles = this.node('div', 'd-flex flex-column');
        titles.appendChild(this.node('span', 'small fw-semibold', 'HR zóny'));
        titles.appendChild(this.node('span', 'text-muted stats-chart-subtitle', 'podíl času v pásmech ze všech aktivit s tepy'));
        head.appendChild(titles);

        const total = this.node(
            'span',
            'text-muted stats-chart-subtitle',
            totals.hr_activities
                ? this.timeText(totals.hr_zones_total_s) + ' v zónách · ' + this.countLabel(totals.hr_activities) + ' s HR'
                : ''
        );
        head.appendChild(total);
        card.appendChild(head);

        const body = this.node('div', 'card-body py-3');
        const bar = Ui.buildZoneBar(totals.hr_zones);

        if (!bar) {
            body.appendChild(this.node('p', 'text-muted small mb-0', 'Zatím žádná aktivita nemá vyplněné HR zóny.'));
        } else {
            body.appendChild(bar);
        }

        card.appendChild(body);

        return card;
    },

    /** Dvě karty s grafy: vzdálenost podle měsíců + podíl sportů. */
    buildChartRow() {
        const wrap = this.node('div', 'stats-charts');

        const row = this.node('div', 'row g-3 mb-3');

        const monthCol = this.node('div', 'col-12 col-xl-7');
        monthCol.appendChild(this.buildChartCard({
            title: 'Vzdálenost podle měsíců',
            subtitle: 'součet kilometrů v každém měsíci',
            chartId: 'gpxStatsMonthChart'
        }));

        const sportCol = this.node('div', 'col-12 col-xl-5');
        sportCol.appendChild(this.buildChartCard({
            title: 'Podíl sportů',
            subtitle: this.sportShareSubtitle(),
            chartId: 'gpxStatsSportChart'
        }));

        row.append(monthCol, sportCol);
        wrap.appendChild(row);

        return wrap;
    },

    /** Karta s grafem (titulek, podtitulek a místo pro Highcharts). */
    buildChartCard(spec) {
        const card = this.node('div', 'card h-100');
        const head = this.node('div', 'card-header py-2 d-flex flex-column');

        head.appendChild(this.node('span', 'small fw-semibold', spec.title));
        head.appendChild(this.node('span', 'text-muted stats-chart-subtitle', spec.subtitle));
        card.appendChild(head);

        const body = this.node('div', 'card-body py-2');
        const chart = this.node('div', 'stats-chart');
        chart.id = spec.chartId;
        body.appendChild(chart);
        card.appendChild(body);

        return card;
    },


    /* ---------------- grafy ---------------- */

    /** Zruší existující Highcharts instance (před překreslením). */
    destroyCharts() {
        ['month', 'sport'].forEach((key) => {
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
     * Vykreslí oba grafy. Když Highcharts chybí, ukáže se místo grafu
     * vysvětlující text – karty i tabulka fungují dál.
     */
    drawCharts() {
        if (typeof Highcharts === 'undefined') {
            ['gpxStatsMonthChart', 'gpxStatsSportChart'].forEach((id) => {
                this.chartPlaceholder(id, 'Graf se nepodařilo načíst (Highcharts není dostupný).');
            });

            return;
        }

        if (!this.chartsReady) {
            Ui.initHighcharts();
            this.chartsReady = true;
        }

        this.chartMonths();
        this.chartSports();
    },

    /** Graf 1: sloupcový součet vzdálenosti po měsících. */
    chartMonths() {
        const rows = Array.isArray(this.data.by_month) ? this.data.by_month.slice() : [];

        if (!rows.length) {
            this.chartPlaceholder('gpxStatsMonthChart', 'Zatím žádná data.');

            return null;
        }

        const self = this;
        const totalMeters = rows.reduce((sum, row) => sum + (Number(row.distance_m) || 0), 0);

        const points = rows.map((row) => ({
            y: Math.round((Number(row.distance_m) || 0) / 100) / 10,
            name: this.monthLabel(row.month)
        }));

        this.charts.month = Highcharts.chart('gpxStatsMonthChart', {
            chart: {
                type: 'column',
                height: this.CHART_HEIGHT,
                backgroundColor: 'transparent',
                spacing: [10, 12, 8, 8]
            },
            title: { text: null },
            xAxis: {
                categories: rows.map((row) => this.monthShortLabel(row.month)),
                crosshair: true,
                labels: {
                    rotation: rows.length > 8 ? -45 : 0,
                    style: { fontSize: '11px' }
                }
            },
            yAxis: {
                min: 0,
                title: { text: totalMeters > 0 ? 'km' : 'km (bez vzdálenosti)' },
                allowDecimals: true
            },
            tooltip: {
                formatter: function () {
                    const row = rows[this.index] || null;

                    if (!row) {
                        return false;
                    }

                    const parts = [Ui.fmtDistance(row.distance_m) || '0 km'];

                    if (row.duration_s) {
                        parts.push(Ui.fmtTime(row.duration_s));
                    }

                    parts.push(self.countLabel(row.count));

                    return '<b>' + self.monthLabel(row.month) + '</b><br>' + parts.join(' · ');
                }
            },
            legend: { enabled: false },
            plotOptions: {
                column: {
                    borderWidth: 0,
                    borderRadius: 3,
                    color: '#0d6efd',
                    groupPadding: 0.1,
                    animation: false,
                    dataLabels: {
                        enabled: rows.length <= 12,
                        formatter: function () {
                            return this.y > 0 ? this.y + ' km' : '';
                        },
                        style: { fontSize: '10px', fontWeight: 'normal' }
                    }
                }
            },
            credits: { enabled: true },
            accessibility: {
                enabled: true,
                keyboardNavigation: { enabled: true },
                description: 'Sloupcový graf součtu vzdálenosti podle měsíců.'
            },
            responsive: {
                rules: [{
                    condition: { maxWidth: 576 },
                    chartOptions: {
                        chart: { height: this.CHART_HEIGHT_MOBILE },
                        xAxis: { labels: { rotation: -45, style: { fontSize: '10px' } } },
                        yAxis: { title: { text: null } }
                    }
                }]
            },
            series: [{
                name: 'Vzdálenost',
                data: points
            }]
        });

        return this.charts.month;
    },


    /** Graf 2: koláč podílu sportů (vzdálenost, jinak čas, jinak počet). */
    chartSports() {
        const share = this.sportShareRows();

        if (!share.rows.length) {
            this.chartPlaceholder('gpxStatsSportChart', 'Zatím žádná data.');

            return null;
        }

        const self = this;

        this.charts.sport = Highcharts.chart('gpxStatsSportChart', {
            chart: {
                type: 'pie',
                height: this.CHART_HEIGHT,
                backgroundColor: 'transparent',
                spacing: [10, 12, 8, 8]
            },
            title: { text: null },
            tooltip: {
                formatter: function () {
                    return '<b>' + this.point.name + '</b>: ' + share.formatter(this.point);
                }
            },
            legend: {
                align: 'center',
                verticalAlign: 'bottom',
                itemStyle: { fontWeight: 'normal', fontSize: '11px' }
            },
            plotOptions: {
                pie: {
                    innerSize: '45%',
                    borderWidth: 0,
                    animation: false,
                    showInLegend: true,
                    dataLabels: {
                        enabled: true,
                        format: '{point.percentage:.0f} %',
                        style: { fontSize: '11px', textOutline: 'none' }
                    }
                }
            },
            credits: { enabled: true },
            accessibility: {
                enabled: true,
                keyboardNavigation: { enabled: true },
                description: 'Koláčový graf ' + share.description + '.'
            },
            responsive: {
                rules: [{
                    condition: { maxWidth: 576 },
                    chartOptions: {
                        chart: { height: this.CHART_HEIGHT_MOBILE },
                        legend: { itemStyle: { fontSize: '10px' } }
                    }
                }]
            },
            series: [{
                name: share.seriesName,
                data: share.rows.map((row, index) => ({
                    name: row.label,
                    y: row.value,
                    color: self.PIE_COLORS[index % self.PIE_COLORS.length]
                }))
            }]
        });

        return this.charts.sport;
    },

    /** Text místo grafu (prázdná data / chybějící knihovna). */
    chartPlaceholder(chartId, text) {
        const el = document.getElementById(chartId);

        if (!el) {
            return null;
        }

        el.textContent = '';
        el.classList.add('stats-chart-empty');
        el.appendChild(this.node('p', 'text-muted small text-center mb-0 px-3', text));

        return el;
    },


    /* ---------------- podíl sportů ---------------- */

    /**
     * Data pro koláč: dokud mají aktivity vzdálenost, dělí se podle ní;
     * jinak podle času a nakonec podle počtu aktivit (posilovna, plavání
     * v bazénu bez GPS apod. mají vzdálenost nulovou).
     *
     * @returns {{rows: Array<{label: string, value: number}>, seriesName: string, description: string, formatter: Function}}
     */
    sportShareRows() {
        const list = Array.isArray(this.data.by_sport) ? this.data.by_sport : [];

        const totalDistance = list.reduce((sum, row) => sum + (Number(row.distance_m) || 0), 0);
        const totalDuration = list.reduce((sum, row) => sum + (Number(row.duration_s) || 0), 0);

        let metric = 'distance';

        if (totalDistance <= 0) {
            metric = totalDuration > 0 ? 'time' : 'count';
        }

        const suffix = metric === 'distance' ? ' km' : (metric === 'time' ? ' h' : '×');

        const rows = list.map((row) => {
            let value;

            if (metric === 'distance') {
                value = Math.round((Number(row.distance_m) || 0) / 100) / 10;      // km na 1 desetinné místo
            } else if (metric === 'time') {
                value = Math.round((Number(row.duration_s) || 0) / 360) / 10;      // hodiny na 1 desetinné místo
            } else {
                value = Number(row.count) || 0;
            }

            return { label: this.sportLabel(row), value: value };
        }).filter((row) => row.value > 0);

        return {
            rows: rows,
            seriesName: metric === 'distance' ? 'Vzdálenost' : (metric === 'time' ? 'Čas' : 'Aktivity'),
            description: metric === 'distance'
                ? 'podílu vzdálenosti podle sportu'
                : (metric === 'time' ? 'podílu času podle sportu' : 'podílu počtu aktivit podle sportu'),
            formatter: (point) => this.number(point.y) + suffix + ' (' + Math.round(point.percentage) + ' %)'
        };
    },

    /** Podtitulek karty s koláčem – podle toho, co se dělí. */
    sportShareSubtitle() {
        const list = Array.isArray(this.data.by_sport) ? this.data.by_sport : [];
        const totalDistance = list.reduce((sum, row) => sum + (Number(row.distance_m) || 0), 0);
        const totalDuration = list.reduce((sum, row) => sum + (Number(row.duration_s) || 0), 0);

        if (totalDistance > 0) {
            return 'podíl vzdálenosti podle sportu';
        }

        return totalDuration > 0 ? 'podíl času podle sportu' : 'podíl počtu aktivit podle sportu';
    },


    /* ---------------- tabulka sportů ---------------- */

    /** Tabulka rozpadu podle sportu + řádek součtu (stejná čísla jako koláč). */
    buildSportTable() {
        const list = Array.isArray(this.data.by_sport) ? this.data.by_sport : [];
        const totals = this.data.totals || {};

        const card = this.node('div', 'card');
        const head = this.node('div', 'card-header py-2 d-flex flex-column');
        head.appendChild(this.node('span', 'small fw-semibold', 'Rozpad podle sportu'));
        head.appendChild(this.node('span', 'text-muted stats-chart-subtitle', 'součty za celé období'));
        card.appendChild(head);

        const body = this.node('div', 'card-body p-0');
        const table = this.node('table', 'table table-sm stats-table align-middle mb-0');

        const thead = this.node('thead');
        const headRow = this.node('tr');
        ['Sport', 'Aktivity', 'Vzdálenost', 'Čas', 'Stoupání', 'Podíl'].forEach((label) => {
            const th = this.node('th', 'text-muted fw-normal small', label);
            th.scope = 'col';
            headRow.appendChild(th);
        });
        thead.appendChild(headRow);
        table.appendChild(thead);

        const tbody = this.node('tbody');
        const totalDistance = list.reduce((sum, row) => sum + (Number(row.distance_m) || 0), 0);
        const totalCount = list.reduce((sum, row) => sum + (Number(row.count) || 0), 0);

        list.forEach((row) => {
            const tr = this.node('tr');
            tr.setAttribute('data-sport-id', row.sport_type_id === null || row.sport_type_id === undefined
                ? 'null'
                : String(row.sport_type_id));

            // hover nad sportem zvýrazní jeho trasy v mapě (fáze 23)
            tr.addEventListener('mouseenter', () => this.highlightSport(row.sport_type_id, true));
            tr.addEventListener('mouseleave', () => this.highlightSport(row.sport_type_id, false));

            const nameCell = this.node('th');
            nameCell.scope = 'row';
            const name = this.node('span', 'stats-cell-main');
            name.append(
                this.node('i', 'bi ' + (row.sport_icon || 'bi-activity') + ' stats-row-icon'),
                document.createTextNode(this.sportLabel(row))
            );
            nameCell.appendChild(name);
            tr.appendChild(nameCell);

            const share = totalDistance > 0
                ? ((Number(row.distance_m) || 0) / totalDistance) * 100
                : (totalCount > 0 ? ((Number(row.count) || 0) / totalCount) * 100 : 0);

            tr.appendChild(this.node('td', 'text-nowrap', this.countLabel(row.count)));
            tr.appendChild(this.node('td', 'stats-cell-main', this.distanceText(row.distance_m)));
            tr.appendChild(this.node('td', 'text-nowrap', this.timeText(row.duration_s)));
            tr.appendChild(this.node('td', 'text-nowrap', this.elevationText(row.elevation_gain_m)));
            tr.appendChild(this.node('td', 'stats-cell-sub', Math.round(share) + ' %'));

            tbody.appendChild(tr);
        });

        if (!list.length) {
            const tr = this.node('tr');
            const td = this.node('td', 'text-center text-muted small py-3', 'Zatím žádná data.');
            td.colSpan = 6;
            tr.appendChild(td);
            tbody.appendChild(tr);
        }

        table.appendChild(tbody);

        // součtový řádek – bere se z totals, aby seděl s KPI kartami
        const tfoot = this.node('tfoot');
        const footRow = this.node('tr', 'stats-total-row');
        footRow.appendChild(this.node('td', '', 'Celkem'));
        footRow.appendChild(this.node('td', 'text-nowrap', this.countLabel(totals.count)));
        footRow.appendChild(this.node('td', 'text-nowrap', this.distanceText(totals.distance_m)));
        footRow.appendChild(this.node('td', 'text-nowrap', this.timeText(totals.duration_s)));
        footRow.appendChild(this.node('td', 'text-nowrap', this.elevationText(totals.elevation_gain_m)));
        footRow.appendChild(this.node('td', '', '100 %'));
        tfoot.appendChild(footRow);
        table.appendChild(tfoot);

        body.appendChild(table);
        card.appendChild(body);

        return card;
    },


    /* ---------------- mapa všech tras (fáze 23) ---------------- */

    /** Karta s mapou všech tras (dole pod tabulkou sportů). */
    buildMapCard() {
        const card = this.node('div', 'card mt-3');
        card.id = 'gpxStatsMapCard';

        const head = this.node('div', 'card-header py-2 d-flex flex-wrap align-items-center justify-content-between gap-2');
        const titles = this.node('div', 'd-flex flex-column');
        titles.appendChild(this.node('span', 'small fw-semibold', 'Mapa všech tras'));
        titles.appendChild(this.node(
            'span',
            'text-muted stats-chart-subtitle',
            'najeď na sport v rozpadu – jeho trasy se zvýrazní, a naopak'
        ));
        head.appendChild(titles);
        card.appendChild(head);

        const body = this.node('div', 'card-body');
        const mapEl = this.node('div', 'gpx-map gpx-map-stats');
        mapEl.id = 'gpxStatsMap';

        const empty = this.node('p', 'small text-muted mb-0 mt-1', 'Zatím žádné trasy k zobrazení.');
        empty.id = 'gpxStatsMapEmpty';

        body.append(mapEl, empty);
        card.appendChild(body);

        return card;
    },

    /**
     * Trasy pro mapu: každá aktivita s body = jedna trasa, barva podle sportu
     * (stejné pořadí jako řádky rozpadu, aby barva seděla s tabulkou).
     *
     * @returns {Array<Object>} tracks pro GpxMap.setTracks()
     */
    mapTracks() {
        this.sportTrackIds = {};
        this.activitySports = {};

        if (typeof GpxMap === 'undefined') {
            return [];
        }

        const list = (Array.isArray(this.activities) ? this.activities : [])
            .filter((activity) => Array.isArray(activity.points) && activity.points.length > 1);

        return list.map((activity) => {
            const sportKey = activity.sport_type_id === null || activity.sport_type_id === undefined
                ? 'null'
                : String(activity.sport_type_id);

            if (!this.sportTrackIds[sportKey]) {
                this.sportTrackIds[sportKey] = [];
            }

            this.sportTrackIds[sportKey].push(activity.id);
            this.activitySports[String(activity.id)] = sportKey;

            return {
                id: activity.id,
                points: activity.points,
                color: this.sportColor(activity.sport_type_id),
                weight: 2,
                opacity: 0.75,
                onEnter: (id) => this.highlightActivitySport(id, true),
                onLeave: (id) => this.highlightActivitySport(id, false)
            };
        });
    },

    /**
     * Vykreslí mapu všech tras. Když žádná aktivita body nemá (nebo chybí
     * Leaflet), karta s mapou se schová – prázdná mapa nemá cenu.
     *
     * @returns {Object|null} instance GpxMap
     */
    drawMap() {
        const card = document.getElementById('gpxStatsMapCard');
        const el = document.getElementById('gpxStatsMap');
        const empty = document.getElementById('gpxStatsMapEmpty');

        if (!card || !el) {
            return null;
        }

        const tracks = this.mapTracks();

        if (!tracks.length) {
            card.style.display = 'none';

            return null;
        }

        const map = this.map || GpxMap.create(el);

        if (!map) {
            card.style.display = 'none';

            return null;
        }

        this.map = map;
        card.style.display = '';

        if (empty) {
            empty.classList.add('d-none');
        }

        map.setTracks(tracks);
        map.invalidate();
        map.fit();

        return map;
    },

    /** Zruší mapu (před překreslením stránky / při chybě). */
    destroyMap() {
        if (this.map) {
            this.map.destroy();
            this.map = null;
        }

        return null;
    },

    /** Barva sportu podle pořadí v rozpadu (stejná paleta jako koláč). */
    sportColor(sportTypeId) {
        const list = Array.isArray(this.data && this.data.by_sport) ? this.data.by_sport : [];
        const key = sportTypeId === null || sportTypeId === undefined ? 'null' : String(sportTypeId);
        const index = list.findIndex((row) => (row.sport_type_id === null || row.sport_type_id === undefined
            ? 'null'
            : String(row.sport_type_id)) === key);

        return GpxMap.color(index < 0 ? 0 : index);
    },

    /**
     * Zvýrazní trasy jednoho sportu v mapě + jeho řádek v rozpadu.
     *
     * @param {number|null} sportTypeId
     * @param {boolean} on
     * @returns {number} počet zvýrazněných tras
     */
    highlightSport(sportTypeId, on) {
        const key = sportTypeId === null || sportTypeId === undefined ? 'null' : String(sportTypeId);
        const ids = this.sportTrackIds[key] || [];

        if (this.map) {
            ids.forEach((id) => this.map.highlight(id, on));
        }

        if (this.view) {
            Array.from(this.view.querySelectorAll('[data-sport-id]')).forEach((row) => {
                if (row.getAttribute('data-sport-id') === key) {
                    row.classList.toggle('is-highlight', !!on);
                }
            });
        }

        return ids.length;
    },

    /** Hover nad trasou: zvýrazní sport, ke kterému aktivita patří. */
    highlightActivitySport(activityId, on) {
        return this.highlightSport(this.activitySports[String(activityId)] || null, on);
    },


    /* ---------------- texty a formátování ---------------- */

    /**
     * Krátké názvy měsíců pro osu grafu (stejné jako Highcharts > lang.shortMonths,
     * jen malými písmeny a bez diakritických zkratek, které by se na ose míchaly).
     */
    MONTH_SHORT: ['led', 'úno', 'bře', 'dub', 'kvě', 'čvn', 'čvc', 'srp', 'zář', 'říj', 'lis', 'pro'],

    /** "2026-02" -> "únor 2026" (titulek/tooltip). */
    monthLabel(key) {
        const match = String(key || '').match(/^(\d{4})-(\d{2})$/);

        if (!match) {
            return String(key || '');
        }

        const month = Number(match[2]) - 1;

        return (Ui.MONTH_NAMES[month] || match[2]) + ' ' + match[1];
    },

    /** "2026-02" -> "úno 26" (popisek osy, ať se vejde i 12 měsíců). */
    monthShortLabel(key) {
        const match = String(key || '').match(/^(\d{4})-(\d{2})$/);

        if (!match) {
            return String(key || '');
        }

        return (this.MONTH_SHORT[Number(match[2]) - 1] || match[2]) + ' ' + match[1].slice(2);
    },

    /** "1 aktivita" / "3 aktivity" / "12 aktivit" (volitelně jiné skloňování). */
    countLabel(count, one, few, many) {
        const n = Number(count) || 0;

        if (n === 1) {
            return '1 ' + (one || 'aktivita');
        }

        if (n >= 2 && n <= 4) {
            return n + ' ' + (few || 'aktivity');
        }

        return n + ' ' + (many || 'aktivit');
    },

    /** Vzdálenost nebo „–“ (Ui.fmtDistance vrací pro 0 prázdný string). */
    distanceText(meters) {
        return Ui.fmtDistance(meters) || '–';
    },

    /** Čas nebo „–“. */
    timeText(seconds) {
        return Ui.fmtTime(seconds) || '–';
    },

    /** Stoupání v metrech nebo „–“. */
    elevationText(meters) {
        const value = Math.round(Number(meters) || 0);

        return value > 0 ? this.number(value) + ' m' : '–';
    },

    /** Průměr na aktivitu: „Ø 6,2 km na aktivitu“ ('' = bez dat). */
    averageText(meters, count) {
        const total = Number(meters) || 0;
        const n = Number(count) || 0;

        if (total <= 0 || n <= 0) {
            return '';
        }

        return 'Ø ' + Ui.fmtDistance(total / n) + ' na aktivitu';
    },

    /** Číslo s oddělovačem tisíců (cs-CZ). */
    number(value) {
        const num = Number(value) || 0;

        return num.toLocaleString('cs-CZ');
    },

    /** Popisek sportu: název z číselníku, jinak kód, jinak „Neuvedeno“. */
    sportLabel(row) {
        return String((row && (row.sport_name || row.sport_code)) || 'Neuvedeno');
    },

    /** Zkratka pro vytváření elementů (stejně jako Stats.node). */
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

