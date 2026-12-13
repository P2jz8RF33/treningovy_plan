/**
 * Calendar – kalendářní mřížka aktuálního plánu (routa #/kalendar).
 *
 * Calendar.render(planId) načte detail plánu (GET /api/plans.php?id=N) a vykreslí
 * mřížku měsíců od date_from do date_to. Dny mimo rozsah plánu jsou šedé
 * a neklikatelné. Dnešní den (jen uvnitř rozsahu plánu) nese třídu `is-today`
 * a aria-current="date"; modrý prstenec kreslí CSS jako `outline` s odstupem
 * vně buňky, aby nepřebil barvu splnění (fáze 17).
 *
 * Tréninky (fáze 11): GET /api/day_trainings.php?plan_id=N vrací pro každý
 * trénink datum, plan_day_id, is_completed, DISTINCT ikony sportů a položky
 * snapshotu. Podle nich buňka dne dostane stav (`data-state`, barva pozadí +
 * rámečku) a klik zavolá Calendar.openDay(), který otevře modal dne
 * (fáze 13, assets/js/modals/day.js).
 *
 * Buňka dne (fáze 21) vypadá jako mini agenda: za každý trénink jeho NÁZEV
 * a pod ním ikony jednotek (jedna ikona = jedna jednotka v pořadí agenda,
 * tooltip nese název jednotky a její vzdálenost/čas, např. „1km bazen, 1 km“).
 * Když se stejný sport v tréninku opakuje (procházka, posilování, procházka),
 * kreslí se ikona vícekrát – buňka zobrazí všechny aktivity. Do buňky se vejdou
 * MAX_TRAININGS tréninky (počítá se s max. 3 na den), zbytek schová „+N“;
 * stejně tak MAX_ICONS ikon na trénink.
 *
 * Stavy buňky (barvy podle zadání, fáze 22): `none` (žádný trénink -> bílá),
 * `missed` (den už je tady nebo v minulosti a není splněn ANI JEDEN trénink ->
 * červená), `trained` (splněn jen někdo z tréninků dne -> žlutá), `done`
 * (splněny VŠECHNY tréninky dne -> zelená) a `planned` (naplánováno do
 * budoucna, zatím nic splněno -> bílá).
 *
 * Názvy sportů k ikonám bere tooltip z číselníku GET /api/sport_types.php.
 *
 * Data o dnech (GET /api/plan_days.php) dávají plan_day_id i dnům bez tréninku,
 * takže modal dne (fáze 13) umí vložit trénink i do prázdného dne. Když endpoint
 * selže, mřížka se nakreslí dál a plan_day_id se bere z tréninků.
 *
 * Agenda (fáze 16): pravý sloupec ukazuje DNEŠNÍ tréninky ze všech plánů
 * uživatele (GET /api/day_trainings.php?action=today). Data chodí seskupená
 * podle plánu, karta tréninku nese seznam položek a přepínač „splněno“
 * (PUT /api/day_trainings.php?id=N&action=completed) a klik na kartu otevře
 * modal dne (Calendar.openDay -> DayModal). Agenda se překresluje při startu
 * SPA, po každé změně (App.refreshCalendar volá renderAgenda) a tlačítkem 🔄
 * v hlavičce agendy.
 *
 * Fáze 20: pod dnešní agendou je DRUHÁ, vizuálně i funkčně stejná karta pro
 * ZÍTŘEK (GET ?action=tomorrow). Když zítra žádný trénink není, karta ukáže
 * „Odpočinkový den 🌿“ – nikdy nezůstane prázdná. Obě karty se načítají
 * paralelně a každá má vlastní 🔄 i vlastní prázdný/chybový stav.
 *
 * Markup se staví celý v JS (index.php obsahuje jen prázdný #view-calendar),
 * stejně jako to dělají modaly.
 */
const Calendar = {
    /**
     * Názvy měsíců a dnů týdne – jediný zdroj je `Ui` (ui.js), aby se popisky
     * kalendáře plánů a GPX kalendáře (fáze 1) nerozešly.
     */
    MONTH_NAMES: Ui.MONTH_NAMES,
    WEEKDAYS: Ui.WEEKDAYS,

    /** Názvy dnů pro hlavičku agendy, index = weekdayIndex() (0 = pondělí). */
    DAY_NAMES: ['Pondělí', 'Úterý', 'Středa', 'Čtvrtek', 'Pátek', 'Sobota', 'Neděle'],

    /** Kolik tréninků se vejde do buňky dne (zbytek se schová do „+N“). */
    MAX_TRAININGS: 3,

    /** Kolik ikon jednotek se vejde k jednomu tréninku (zbytek do „+N“). */
    MAX_ICONS: 4,

    /**
     * Stavy buňky -> CSS třídy. Vlastní `is-*` třídy nesou sémantiku (a testují se),
     * bootstrap utility drží konvenci zadání (bg-*-subtle / border-*).
     *
     * - `done`    = splněny všechny tréninky dne -> zelená
     * - `trained` = splněn jen někdo z tréninků dne -> žlutá
     * - `planned` = do budoucna a nic splněno -> bílá
     * - `missed`  = den už je tady / v minulosti a nic splněno -> červená
     */
    STATE_CLASSES: {
        done: ['is-done', 'bg-success-subtle', 'border-success'],
        trained: ['is-trained', 'bg-warning-subtle', 'border-warning'],
        planned: ['is-planned', 'bg-white'],
        missed: ['is-missed', 'bg-danger-subtle', 'border-danger']
    },

    /** Detail aktuálního plánu a data pro buňky (plní render). */
    plan: null,
    days: [],
    dayTrainings: [],

    /** Tréninky seskupené podle data: "YYYY-MM-DD" -> { date, planDayId, trainings }. */
    trainingsByDate: new Map(),

    /** Id dnů plánu podle data: "YYYY-MM-DD" -> plan_day_id (i pro dny bez tréninku). */
    dayIdsByDate: new Map(),

    /**
     * Číselník sportů (ikona -> název / sort), načítá se jednou za život stránky.
     * Buňka dne staví tooltipy z názvů jednotek (fáze 21), takže k ikonám už
     * číselník nepotřebuje – zůstává kvůli resetSports() (SportModal) a jako
     * záložní zdroj názvů sportů pro UI.
     */
    sports: [],
    sportsLoaded: false,
    sportNames: {},
    sportSort: {},

    /** Aktivní bootstrap tooltipy – před překreslením se musí uklidit. */
    tooltips: [],
    selectedDate: null,

    /** Agenda dne (fáze 16): skupiny podle plánu z GET ?action=today. */
    agenda: [],
    agendaSeq: 0,

    /** Agenda zítřka (fáze 20): stejná struktura jako `agenda`, jen ?action=tomorrow. */
    agendaTomorrow: [],
    agendaTomorrowSeq: 0,

    els: {},
    initialized: false,

    /** Počítadlo renderů – pomalejší (starší) odpověď nesmí přepsat novější. */
    renderSeq: 0,

    /** Jednorázová inicializace – postaví layout kalendáře a agendy. */
    init() {
        if (this.initialized) {
            return;
        }

        // Mřížky měsíců a agenda se staví do #calendarLayout – lišta
        // s výběrem plánu a Akcemi je statický markup v index.php, takže ji
        // init() nepřepisuje (App.initNavbar ji potřebuje už při startu).
        const root = document.getElementById('calendarLayout');

        if (!root) {
            return;
        }

        // Rozložení (fáze 19): na < xl je vše pod sebou a agenda jde NAHORU
        // (order-1) – na mobilu je „Dnes“ to první, co uživatel řeší, a 7 sloupců
        // kalendáře potřebuje plnou šířku. Od xl výš zůstává 9/3 vedle sebe
        // (order-xl-* vrátí DOM pořadí: kalendář vlevo, agenda vpravo).
        //
        // Fáze 20: v pravém sloupci jsou DVĚ stejné karty – „Dnes“ a „Zítra“ –
        // zabalené do .agenda-stack. Sticky je na sloupci (ne na kartách), jinak
        // by se dvě karty s vlastním `top: 4.75rem` při scrollu překryly.
        root.innerHTML = [
            '<div class="row g-3">',
            '  <div class="col-12 col-xl-9 order-2 order-xl-1">',
            '    <div id="calendarMonths" class="calendar-months"></div>',
            '  </div>',
            '  <div class="col-12 col-xl-3 order-1 order-xl-2">',
            '    <div class="agenda-stack" data-role="agenda-stack">',
            '      <div class="card calendar-agenda">',
            '        <div class="card-header py-2 d-flex align-items-center justify-content-between gap-2">',
            '          <span class="small fw-semibold text-truncate agenda-title" id="agendaTitle">Dnes</span>',
            '          <button type="button" class="btn btn-sm btn-light agenda-refresh" id="btnAgendaRefresh"',
            '                  title="Obnovit agendu" aria-label="Obnovit agendu">',
            '            <i class="bi bi-arrow-clockwise"></i>',
            '          </button>',
            '        </div>',
            '        <div class="card-body" id="agendaBody">',
            '          <p class="small text-muted mb-0" id="agendaPlaceholder">Načítám agendu…</p>',
            '        </div>',
            '      </div>',
            '      <div class="card calendar-agenda agenda-tomorrow">',
            '        <div class="card-header py-2 d-flex align-items-center justify-content-between gap-2">',
            '          <span class="small fw-semibold text-truncate agenda-title" id="agendaTomorrowTitle">Zítra</span>',
            '          <button type="button" class="btn btn-sm btn-light agenda-refresh" id="btnAgendaTomorrowRefresh"',
            '                  title="Obnovit agendu zítřka" aria-label="Obnovit agendu zítřka">',
            '            <i class="bi bi-arrow-clockwise"></i>',
            '          </button>',
            '        </div>',
            '        <div class="card-body" id="agendaTomorrowBody">',
            '          <p class="small text-muted mb-0" id="agendaTomorrowPlaceholder">Načítám agendu…</p>',
            '        </div>',
            '      </div>',
            '    </div>',
            '  </div>',
            '</div>'
        ].join('');

        this.els = {
            months: document.getElementById('calendarMonths'),
            agendaStack: document.querySelector('#view-calendar .agenda-stack'),
            agendaTitle: document.getElementById('agendaTitle'),
            agendaBody: document.getElementById('agendaBody'),
            agendaRefresh: document.getElementById('btnAgendaRefresh'),
            agenda: document.getElementById('agendaPlaceholder'),
            agendaTomorrowTitle: document.getElementById('agendaTomorrowTitle'),
            agendaTomorrowBody: document.getElementById('agendaTomorrowBody'),
            agendaTomorrowRefresh: document.getElementById('btnAgendaTomorrowRefresh')
        };

        // ruční obnovení agendy (🔄 v hlavičce) – každá karta má svoje
        if (this.els.agendaRefresh) {
            this.els.agendaRefresh.addEventListener('click', () => this.renderAgenda());
        }

        if (this.els.agendaTomorrowRefresh) {
            this.els.agendaTomorrowRefresh.addEventListener('click', () => this.renderAgenda());
        }

        this.initialized = true;
    },

    /**
     * Načte plán a vykreslí mřížku všech měsíců jeho rozsahu.
     * @param {number|null} planId
     * @returns {Promise<object|null>} načtený plán (nebo null při chybě / bez plánu)
     */
    async render(planId) {
        this.init();

        const id = Number(planId) || 0;
        const seq = ++this.renderSeq;

        if (!id) {
            this.plan = null;
            this.days = [];
            this.dayTrainings = [];
            this.trainingsByDate = new Map();
            this.dayIdsByDate = new Map();

            this.renderMessage('Zatím žádný plán', 'Vytvoř ho tlačítkem „Nový plán“ v horní liště.');

            return null;
        }

        let plan;

        try {
            plan = await Api.get('/api/plans.php', { id: id });
        } catch (e) {
            if (seq === this.renderSeq) {
                this.renderMessage('Plán se nepodařilo načíst', e.message);
            }

            return null;
        }

        const days = await this.loadDays(id);
        const dayTrainings = await this.loadDayTrainings(id);

        // číselník sportů je potřeba pro tooltipy ikon (načítá se jen jednou)
        await this.loadSports();

        // mezitím se mohl vybrat jiný plán -> tento (pomalejší) výsledek zahodíme
        if (seq !== this.renderSeq) {
            return null;
        }

        this.plan = plan;
        this.days = days;
        this.dayTrainings = dayTrainings;
        this.trainingsByDate = this.groupTrainings(dayTrainings);
        this.dayIdsByDate = this.buildDayIds(days);

        this.renderPlan(plan);

        return plan;
    },

    /** Detaily dnů plánu (plan_days) – id dne se hodí i pro dny bez tréninku. */
    async loadDays(planId) {
        try {
            const data = await Api.get('/api/plan_days.php', { plan_id: planId });

            return Array.isArray(data) ? data : [];
        } catch (e) {
            return [];
        }
    },

    /** Tréninky ve dnech plánu (day_trainings, fáze 11) – chyba = prázdná mřížka. */
    async loadDayTrainings(planId) {
        try {
            const data = await Api.get('/api/day_trainings.php', { plan_id: planId });

            return Array.isArray(data) ? data : [];
        } catch (e) {
            return [];
        }
    },

    /**
     * Číselník sportů (GET /api/sport_types.php) – z ikon udělá názvy pro tooltipy.
     * Načítá se jednou za život stránky; při chybě se ikony zobrazí bez názvu.
     */
    async loadSports() {
        if (this.sportsLoaded) {
            return this.sports;
        }

        this.sportsLoaded = true;

        try {
            const data = await Api.get('/api/sport_types.php');
            this.sports = Array.isArray(data) ? data : [];
        } catch (e) {
            this.sports = [];
        }

        this.sportNames = {};
        this.sportSort = {};

        this.sports.forEach((sport) => {
            if (sport && sport.icon) {
                this.sportNames[sport.icon] = sport.name;
                this.sportSort[sport.icon] = Number(sport.sort) || 0;
            }
        });

        return this.sports;
    },

    /**
     * Zahodí cache číselníku sportů (volá SportModal po úpravě sportů) –
     * příští render si ikony a tooltipy načte znovu ze serveru.
     */
    resetSports() {
        this.sports = [];
        this.sportsLoaded = false;
        this.sportNames = {};
        this.sportSort = {};
    },

    /**
     * Seskupí tréninky podle data dne.
     * @param {Array} list tréninky z GET /api/day_trainings.php?plan_id=N
     * @returns {Map<string, {date: string, planDayId: number|null, trainings: Array}>}
     */
    groupTrainings(list) {
        const map = new Map();

        (Array.isArray(list) ? list : []).forEach((training) => {
            const date = String((training && training.date) || '');

            if (!date) {
                return;
            }

            const bucket = map.get(date) || { date: date, planDayId: null, trainings: [] };

            bucket.trainings.push(training);

            // plan_day_id je pro celý den stejné – stačí první nenulové
            if (bucket.planDayId === null && training.plan_day_id !== null && training.plan_day_id !== undefined) {
                bucket.planDayId = Number(training.plan_day_id);
            }

            map.set(date, bucket);
        });

        return map;
    },

    /**
     * Mapa datum -> plan_day_id z GET /api/plan_days.php.
     * Díky ní má i den bez tréninku svoje id a modal dne do něj umí vložit trénink.
     *
     * @param {Array} days [{id, date}, ...]
     * @returns {Map<string, number>}
     */
    buildDayIds(days) {
        const map = new Map();

        (Array.isArray(days) ? days : []).forEach((day) => {
            const date = String((day && day.date) || '');
            const id = Number(day && day.id);

            if (date && id > 0) {
                map.set(date, id);
            }
        });

        return map;
    },

    /** Prázdná / chybová zpráva místo mřížky. */
    renderMessage(title, text) {
        if (!this.els.months) {
            return;
        }

        this.els.months.textContent = '';

        const card = document.createElement('div');
        card.className = 'card calendar-empty';

        const body = document.createElement('div');
        body.className = 'card-body text-center py-5';

        const icon = document.createElement('i');
        icon.className = 'bi bi-calendar3 d-block fs-3 text-secondary mb-2';

        const heading = document.createElement('p');
        heading.className = 'fw-semibold mb-1';
        heading.textContent = title;

        const note = document.createElement('p');
        note.className = 'small text-muted mb-0';
        note.textContent = text;

        body.append(icon, heading, note);
        card.appendChild(body);
        this.els.months.appendChild(card);
    },

    /** Vykreslí karty měsíců pro celý rozsah plánu (se stavem dnů a ikonami sportů). */
    renderPlan(plan) {
        if (!this.els.months) {
            return;
        }

        // staré tooltipy visí na elementech, které právě mažeme
        this.disposeTooltips();
        this.els.months.textContent = '';

        const from = this.parse(plan.date_from);
        const to = this.parse(plan.date_to);

        if (!from || !to || from > to) {
            this.renderMessage('Plán nemá platné období', 'Zkontroluj datum od a datum do.');
            return;
        }

        const today = this.iso(new Date());

        this.monthsBetween(from, to).forEach(({ year, month }) => {
            this.els.months.appendChild(this.buildMonth(year, month, from, to, today));
        });

        this.highlightSelected();
        this.initTooltips();
    },

    /** Seznam měsíců (year, month) od data do data, včetně krajních. */
    monthsBetween(from, to) {
        const months = [];
        const lastYear = to.getFullYear();
        const lastMonth = to.getMonth();

        let year = from.getFullYear();
        let month = from.getMonth();

        while (year < lastYear || (year === lastYear && month <= lastMonth)) {
            months.push({ year: year, month: month });

            month++;

            if (month > 11) {
                month = 0;
                year++;
            }
        }

        return months;
    },

    /**
     * Karta jednoho měsíce: hlavička s názvem + grid 7 sloupců.
     * Buňky před/po rozsahu plánu jsou šedé a neklikatelné (disabled).
     *
     * Mřížku (hlavička Po–Ne, padding sousedních měsíců, dopočet lead/trail)
     * staví sdílený helper `Ui.renderMonthGrid` – stejný používá GPX kalendář
     * (fáze 1). Kalendář si do něj dodává vlastní buňky s tréninky a klikem.
     */
    buildMonth(year, month, from, to, todayIso) {
        const card = document.createElement('section');
        card.className = 'card calendar-month';
        card.setAttribute('data-month', year + '-' + this.pad(month + 1));

        const header = document.createElement('div');
        header.className = 'card-header py-2';

        const title = document.createElement('h2');
        title.className = 'h6 mb-0 calendar-month-title';
        title.textContent = this.MONTH_NAMES[month] + ' ' + year;

        header.appendChild(title);

        const body = document.createElement('div');
        body.className = 'card-body';

        const grid = Ui.renderMonthGrid(year, month, {
            from: from,
            to: to,
            today: todayIso,
            buildCell: (info) => this.buildDayCell(info.date, from, to, info.otherMonth, todayIso)
        });

        body.appendChild(grid);
        card.append(header, body);

        return card;
    },

    /**
     * Jedna buňka dne.
     *
     * Buňka v rozsahu nese stav podle tréninků daného dne (`data-state`) a ikony
     * sportů; klik na ni otevře modal dne (DayModal) s tréninky daného dne.
     *
     * Dnešní den (fáze 17) dostane třídu `is-today`, title „Dnes – …“ a
     * aria-current="date". Zvýrazňuje se jen uvnitř rozsahu plánu – buňka mimo
     * rozsah zůstane disabled a bez prstence, takže po přepnutí na plán, který
     * dnešek neobsahuje, zvýraznění zmizí.
     *
     * @param {Date} date
     * @param {Date} from   první den plánu
     * @param {Date} to     poslední den plánu
     * @param {boolean} otherMonth  buňka patří sousednímu měsíci (padding)
     * @param {string} todayIso     dnešní datum jako YYYY-MM-DD
     */
    buildDayCell(date, from, to, otherMonth, todayIso) {
        const value = this.iso(date);
        const inRange = !otherMonth && date >= from && date <= to;
        const bucket = this.trainingsByDate.get(value) || null;
        const state = inRange ? this.dayState(bucket, value, todayIso) : 'none';

        // plan_day_id bereme z tréninku, jinak z plan_days (prázdný den)
        const planDayId = (bucket && bucket.planDayId !== null)
            ? bucket.planDayId
            : (this.dayIdsByDate.get(value) || null);

        // Dnešní den se pozná podle "YYYY-MM-DD" z lokálního data (žádné UTC),
        // takže zvýraznění se posouvá samo a funguje i zítra.
        const isToday = inRange && value === todayIso;

        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'calendar-day';
        cell.setAttribute('data-date', value);
        cell.setAttribute('data-state', state);
        cell.title = isToday ? 'Dnes – ' + Ui.fmtDate(value) : Ui.fmtDate(value);

        if (inRange) {
            cell.classList.add('is-in-range');
        } else {
            cell.classList.add('is-out-of-range');
            cell.disabled = true;
            cell.setAttribute('aria-disabled', 'true');
        }

        if (otherMonth) {
            cell.classList.add('is-other-month');
        }

        if (isToday) {
            cell.classList.add('is-today');
            // čtečka obrazovky: „dnešní den“ v měsíční mřížce
            cell.setAttribute('aria-current', 'date');
        }

        // barva buňky podle stavu (zelená / žlutá / červená, naplánovaná bílá)
        (this.STATE_CLASSES[state] || []).forEach((cls) => cell.classList.add(cls));

        const number = document.createElement('span');
        number.className = 'calendar-day-num';
        number.textContent = String(date.getDate());

        // prostor pro ikony tréninků
        const content = document.createElement('span');
        content.className = 'calendar-day-body';
        content.setAttribute('data-role', 'day-body');

        if (inRange && bucket) {
            this.buildDayTrainings(bucket.trainings, content);
        }

        cell.append(number, content);

        if (inRange) {
            // i prázdný den má plan_day_id (plan_days), takže do něj jde vložit trénink
            cell.addEventListener('click', () => this.openDay(planDayId, value));
        }

        return cell;
    },

    /**
     * Stav buňky podle tréninků dne (barvy podle zadání, fáze 22).
     *
     * - `none`    žádný trénink -> neutrální bílá
     * - `done`    všechny tréninky dne is_completed -> zelená (platí i pro
     *             budoucí den, kde uživatel tréninky předčasně odškrtl)
     * - `trained` aspoň jeden, ale ne všechny is_completed -> žlutá
     * - `planned` nic nesplněno a den ještě nepřišel -> bílá (jen naplánováno)
     * - `missed`  nic nesplněno a den už je tady nebo v minulosti -> červená
     *
     * Pořadí podmínek drží zadání: „žádný odtrénovaný = červená, aspoň jeden =
     * žlutá, všechny = zelená, naplánované do budoucna = bílá“. Dnešek se do
     * budoucna nepočítá (proto ostré `>`), takže dnešní den bez splněného
     * tréninku svítí červeně.
     *
     * @param {{trainings: Array}|null} bucket
     * @param {string} value    datum buňky (YYYY-MM-DD)
     * @param {string} todayIso dnešní datum (YYYY-MM-DD)
     * @returns {string} none|done|trained|planned|missed
     */
    dayState(bucket, value, todayIso) {
        const trainings = (bucket && Array.isArray(bucket.trainings)) ? bucket.trainings : [];

        if (!trainings.length) {
            return 'none';
        }

        // všechny tréninky dne splněné -> zelená
        if (trainings.every((t) => this.isCompleted(t))) {
            return 'done';
        }

        // aspoň jeden odtrénovaný trénink -> žlutá
        if (trainings.some((t) => this.isCompleted(t))) {
            return 'trained';
        }

        // ISO data jdou porovnávat jako řetězce (stejná délka i tvar)
        return String(value) > String(todayIso) ? 'planned' : 'missed';
    },

    /** is_completed z API (boolean) – tolerantně i 1 / "1". */
    isCompleted(training) {
        const flag = training ? training.is_completed : null;

        return flag === true || flag === 1 || flag === '1';
    },

    /**
     * Vykreslí tréninky dne do buňky (fáze 21): za každý trénink název
     * a pod ním ikony jeho jednotek. Vejdou se MAX_TRAININGS tréninky,
     * zbytek schová „+N“ (počítá se s max. 3 tréninky na den).
     *
     * @param {Array} trainings tréninky dne z GET /api/day_trainings.php?plan_id=N
     * @param {HTMLElement} content element [data-role="day-body"]
     */
    buildDayTrainings(trainings, content) {
        const list = Array.isArray(trainings) ? trainings : [];

        if (!list.length || !content) {
            return;
        }

        list.slice(0, this.MAX_TRAININGS).forEach((training) => {
            content.appendChild(this.buildDayTraining(training));
        });

        if (list.length > this.MAX_TRAININGS) {
            const rest = list.length - this.MAX_TRAININGS;

            const more = document.createElement('span');
            more.className = 'calendar-day-more';
            more.textContent = '+' + rest;
            more.setAttribute('title', this.moreTrainingsTitle(rest));

            content.appendChild(more);
        }
    },

    /**
     * Jeden trénink v buňce dne: malý nadpis s názvem a pod ním ikony jednotek.
     * Splněný trénink má `is-completed` (zešedlý název) – v buňce se tak pozná
     * i den, kde je splněno jen něco.
     *
     * @param {object} training
     * @returns {HTMLElement}
     */
    buildDayTraining(training) {
        const data = training || {};

        const wrap = document.createElement('span');
        wrap.className = 'calendar-day-training' + (this.isCompleted(data) ? ' is-completed' : '');
        wrap.setAttribute('data-training-id', String(data.id === undefined ? '' : data.id));

        const name = document.createElement('span');
        name.className = 'calendar-day-training-name';
        name.textContent = data.name || 'Trénink';
        // CSS název zkracuje na jeden řádek (ellipsis) – title drží celý text
        name.title = name.textContent;

        wrap.append(name, this.buildUnitIcons(data));

        return wrap;
    },

    /**
     * Ikony jednotek jednoho tréninku (max. MAX_ICONS + „+N“), každá s tooltipem
     * „název jednotky, vzdálenost, čas“.
     *
     * @param {object} training
     * @returns {HTMLElement}
     */
    buildUnitIcons(training) {
        const icons = this.unitIcons(training);

        const wrap = document.createElement('span');
        wrap.className = 'calendar-day-unit-icons';

        icons.slice(0, this.MAX_ICONS).forEach((entry) => {
            const badge = document.createElement('span');
            badge.className = 'calendar-day-icon';
            badge.setAttribute('data-icon', entry.icon);
            badge.setAttribute('data-bs-toggle', 'tooltip');
            badge.setAttribute('role', 'img');
            badge.setAttribute('aria-label', entry.label);
            badge.setAttribute('title', entry.label);

            const glyph = document.createElement('i');
            glyph.className = 'bi ' + entry.icon;

            badge.appendChild(glyph);
            wrap.appendChild(badge);
        });

        if (icons.length > this.MAX_ICONS) {
            const rest = icons.length - this.MAX_ICONS;

            const more = document.createElement('span');
            more.className = 'calendar-day-more';
            more.textContent = '+' + rest;
            more.setAttribute('title', this.moreUnitsTitle(rest));

            wrap.appendChild(more);
        }

        return wrap;
    },

    /**
     * Ikony jednotek tréninku – JEDNA IKONA NA JEDNOTKU, v pořadí položek
     * (sort_order z API), takže buňka dne ukáže všechny aktivity tréninku.
     *
     * Když má trénink dvě jednotky stejného sportu (např. „procházka 1 km“,
     * „posilování 50 min“, „procházka 1 km“), kreslí se ikona procházky
     * dvakrát – jednou za každou jednotku a v pořadí, v jakém jsou v agendě.
     * Duplicity proto NEslučujeme (dřív se stejný sport kreslil jen jednou
     * a popisky se spojovaly do jednoho tooltipu „… / …“).
     *
     * @param {object} training
     * @returns {Array<{icon: string, label: string}>}
     */
    unitIcons(training) {
        const items = Array.isArray(training && training.items) ? training.items : [];

        return items
            .filter((item) => !!(item && item.sport_icon))
            .map((item) => ({ icon: String(item.sport_icon), label: this.unitLabel(item) }));
    },

    /**
     * Popisek jednotky do tooltipu: název + vzdálenost + čas
     * (např. „1km bazen, 1 km“). Prázdné hodnoty se přeskočí.
     *
     * @param {object} item položka snapshotu (name, sport_name, distance_m, time_s)
     * @returns {string}
     */
    unitLabel(item) {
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

    /** „+1“ -> „1 další trénink“, „+3“ -> „3 další tréninky“, „+5“ -> „5 dalších tréninků“. */
    moreTrainingsTitle(count) {
        if (count === 1) {
            return '1 další trénink';
        }

        return count < 5 ? count + ' další tréninky' : count + ' dalších tréninků';
    },

    /** „+1“ -> „1 další jednotka“, „+3“ -> „3 další jednotky“, „+5“ -> „5 dalších jednotek“. */
    moreUnitsTitle(count) {
        if (count === 1) {
            return '1 další jednotka';
        }

        return count < 5 ? count + ' další jednotky' : count + ' dalších jednotek';
    },

    /** Zapne bootstrap tooltipy na ikonách jednotek (volá se po každém renderu). */
    initTooltips() {
        this.disposeTooltips();

        if (!this.els.months || typeof bootstrap === 'undefined' || !bootstrap.Tooltip) {
            return;
        }

        this.els.months.querySelectorAll('[data-bs-toggle="tooltip"]').forEach((el) => {
            try {
                this.tooltips.push(new bootstrap.Tooltip(el));
            } catch (e) {
                // tooltip je jen kosmetika – title atribut zůstává jako fallback
            }
        });
    },

    /** Uklidí tooltipy před překreslením mřížky. */
    disposeTooltips() {
        (this.tooltips || []).forEach((tip) => {
            try {
                tip.dispose();
            } catch (e) {
                // už je pryč
            }
        });

        this.tooltips = [];
    },

    /**
     * Klik na buňku dne – označí ji jako vybranou a otevře modal dne (fáze 13).
     *
     * @param {number|null} planDayId id dne plánu (null = neznámé, dohledá se podle data)
     * @param {string} date           YYYY-MM-DD
     * @param {number|null} planId    plán dne (agenda ho zná i pro cizí plán; null = aktuální)
     * @returns {object} payload (pro testy)
     */
    openDay(planDayId, date, planId) {
        const value = String(date || '');
        const bucket = this.trainingsByDate.get(value) || null;

        // prázdný den nemá trénink, ale plan_day_id z plan_days má
        const dayId = (planDayId === null || planDayId === undefined || planDayId === '')
            ? (this.dayIdsByDate.get(value) || null)
            : Number(planDayId);

        // agenda může ukazovat den z jiného plánu než je zobrazený v kalendáři
        const ownerId = (planId === null || planId === undefined || planId === '')
            ? (this.plan ? this.plan.id : null)
            : Number(planId);

        const payload = {
            plan_id: ownerId,
            plan_day_id: dayId,
            date: value,
            trainings: bucket ? bucket.trainings.length : 0
        };

        this.selectedDate = value;
        this.highlightSelected();

        if (typeof DayModal !== 'undefined' && typeof DayModal.open === 'function') {
            DayModal.open(dayId, value);
        }

        return payload;
    },

    /** Zvýrazní buňku posledního kliknutí (přežije i překreslení). */
    highlightSelected() {
        if (!this.els.months || !this.selectedDate) {
            return;
        }

        this.els.months.querySelectorAll('.calendar-day.is-selected').forEach((el) => {
            el.classList.remove('is-selected');
        });

        const cell = this.els.months.querySelector('.calendar-day[data-date="' + this.selectedDate + '"]');

        if (cell) {
            cell.classList.add('is-selected');
        }
    },

    /* ---------------- agenda dne (fáze 16) ---------------- */

    /**
     * Načte agendu DVOU dnů ze všech plánů a vykreslí obě karty:
     *   - „Dnes“  -> GET ?action=today,
     *   - „Zítra“ -> GET ?action=tomorrow (stejná data, jen jiný den).
     *
     * Oba requesty jdou paralelně; když jeden selže, druhá karta se vykreslí dál.
     * Starší (pomalejší) odpověď nesmí přepsat novější – hlídá to agendaSeq
     * (zvlášť pro každou kartu).
     *
     * @returns {Promise<Array>} skupiny dnešní agendy (pro testy)
     */
    async renderAgenda() {
        this.init();

        if (!this.els.agendaBody) {
            return [];
        }

        const seq = ++this.agendaSeq;
        const seqTomorrow = ++this.agendaTomorrowSeq;

        const [today, tomorrow] = await Promise.all([
            this.fetchAgenda('today'),
            this.fetchAgenda('tomorrow')
        ]);

        if (seq === this.agendaSeq) {
            if (today.ok) {
                this.agenda = today.groups;
                this.renderAgendaList();
            } else {
                this.renderAgendaMessage('Agendu se nepodařilo načíst', today.error);
            }
        }

        if (seqTomorrow === this.agendaTomorrowSeq) {
            if (tomorrow.ok) {
                this.agendaTomorrow = tomorrow.groups;
                this.renderAgendaTomorrowList();
            } else {
                this.renderAgendaMessage('Agendu zítřka se nepodařilo načíst', tomorrow.error,
                    this.els.agendaTomorrowBody, 'agenda-error-tomorrow');
            }
        }

        return this.agenda;
    },

    /**
     * Jeden request agendy (`action` = today | tomorrow).
     *
     * Chyba se vrací jako hodnota (ne výjimkou), aby výpadek jednoho dne
     * nezabil i druhou kartu.
     *
     * @param {string} action today|tomorrow
     * @returns {Promise<{ok: boolean, groups: Array, error: string}>}
     */
    async fetchAgenda(action) {
        try {
            const groups = await Api.get('/api/day_trainings.php', { action: action });

            return { ok: true, groups: Array.isArray(groups) ? groups : [], error: '' };
        } catch (e) {
            return { ok: false, groups: [], error: (e && e.message) ? e.message : 'neznámá chyba' };
        }
    },

    /** Vykreslí hlavičku s dnešním datem a karty dnešních tréninků. */
    renderAgendaList() {
        const body = this.els.agendaBody;

        if (!body) {
            return;
        }

        body.textContent = '';
        this.setAgendaTitle(this.todayDate());

        if (!this.agenda.length) {
            body.appendChild(this.buildAgendaEmpty());

            return;
        }

        const list = document.createElement('div');
        list.className = 'agenda-list';
        list.id = 'agendaList';
        list.setAttribute('data-role', 'agenda-list');

        this.agenda.forEach((group) => list.appendChild(this.buildAgendaPlan(group)));

        body.appendChild(list);
    },

    /**
     * Vykreslí kartu ZÍTŘKA – stejná struktura jako dnešní agenda (fáze 20).
     * Když zítra není žádný trénink, ukáže „Odpočinkový den 🌿“.
     */
    renderAgendaTomorrowList() {
        const body = this.els.agendaTomorrowBody;

        if (!body) {
            return;
        }

        body.textContent = '';
        this.setAgendaTomorrowTitle(this.tomorrowDate());

        if (!this.agendaTomorrow.length) {
            body.appendChild(this.buildAgendaRestDay());

            return;
        }

        const list = document.createElement('div');
        list.className = 'agenda-list';
        list.id = 'agendaTomorrowList';
        list.setAttribute('data-role', 'agenda-list-tomorrow');

        this.agendaTomorrow.forEach((group) => list.appendChild(this.buildAgendaPlan(group)));

        body.appendChild(list);
    },

    /** Prázdný stav agendy – dnešní den nemá žádný trénink. */
    buildAgendaEmpty() {
        const note = document.createElement('p');
        note.className = 'small text-muted mb-0 agenda-empty';
        note.id = 'agendaPlaceholder';
        note.setAttribute('data-role', 'agenda-empty');
        note.textContent = 'Dnes žádný trénink 🎉';

        return note;
    },

    /**
     * Prázdný stav ZÍTŘKA: zítra žádný trénink -> „Odpočinkový den 🌿“.
     *
     * Karta nikdy nezůstane prázdná; `data-role` je schválně jiný než u dneška
     * (`agenda-empty`), aby se prázdné stavy obou karet nedaly splést.
     */
    buildAgendaRestDay() {
        const wrap = document.createElement('div');
        wrap.className = 'agenda-empty agenda-rest-day';
        wrap.id = 'agendaTomorrowPlaceholder';
        wrap.setAttribute('data-role', 'agenda-empty-tomorrow');

        const heading = document.createElement('p');
        heading.className = 'small fw-semibold mb-1';
        heading.textContent = 'Odpočinkový den 🌿';

        const note = document.createElement('p');
        note.className = 'small text-muted mb-0';
        note.textContent = 'Zítra nemáš naplánovaný žádný trénink.';

        wrap.append(heading, note);

        return wrap;
    },

    /**
     * Chybová zpráva místo karet (např. výpadek API).
     *
     * @param {string} title
     * @param {string} text
     * @param {HTMLElement} [target] kam zprávu vypsat (default = dnešní agenda)
     * @param {string} [role] data-role nadpisu (default = agenda-error)
     */
    renderAgendaMessage(title, text, target, role) {
        const body = target || this.els.agendaBody;

        if (!body) {
            return;
        }

        body.textContent = '';

        const heading = document.createElement('p');
        heading.className = 'small fw-semibold mb-1 agenda-error';
        heading.setAttribute('data-role', role || 'agenda-error');
        heading.textContent = title;

        const note = document.createElement('p');
        note.className = 'small text-muted mb-0';
        note.textContent = String(text || '');

        body.append(heading, note);
    },

    /** Dnešní datum (lokálně, o půlnoci) – agenda zobrazuje dnešek. */
    todayDate() {
        const now = new Date();

        return new Date(now.getFullYear(), now.getMonth(), now.getDate());
    },

    /** Zítřejší datum (lokálně, o půlnoci) – druhá karta agendy (fáze 20). */
    tomorrowDate() {
        const today = this.todayDate();

        return new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    },

    /**
     * Text hlavičky agendy: „{prefix} — Pondělí 5. 10.“
     * @param {string} prefix Dnes|Zítra
     * @param {Date} date
     * @returns {string}
     */
    agendaTitleText(prefix, date) {
        return prefix + ' — ' + this.DAY_NAMES[this.weekdayIndex(date)]
            + ' ' + date.getDate() + '. ' + (date.getMonth() + 1) + '.';
    },

    /**
     * Hlavička agendy: „Dnes — Pondělí 5. 10.“
     * @returns {string} vypsaný text (pro testy)
     */
    setAgendaTitle(date) {
        const text = this.agendaTitleText('Dnes', date);

        if (this.els.agendaTitle) {
            this.els.agendaTitle.textContent = text;
            this.els.agendaTitle.title = Ui.fmtDate(date);
        }

        return text;
    },

    /**
     * Hlavička zítřejší agendy: „Zítra — Úterý 6. 10.“
     * @returns {string} vypsaný text (pro testy)
     */
    setAgendaTomorrowTitle(date) {
        const text = this.agendaTitleText('Zítra', date);

        if (this.els.agendaTomorrowTitle) {
            this.els.agendaTomorrowTitle.textContent = text;
            this.els.agendaTomorrowTitle.title = Ui.fmtDate(date);
        }

        return text;
    },

    /** Jedna skupina agendy: nadpis „plán: {name}“ a pod ním karty tréninků. */
    buildAgendaPlan(group) {
        const data = group || {};
        const trainings = Array.isArray(data.trainings) ? data.trainings : [];

        const section = document.createElement('section');
        section.className = 'agenda-plan';
        section.setAttribute('data-role', 'agenda-plan');
        section.setAttribute('data-plan-id', String(data.plan_id === undefined ? '' : data.plan_id));

        const heading = document.createElement('h3');
        heading.className = 'agenda-plan-name';
        heading.setAttribute('data-role', 'agenda-plan-name');
        heading.textContent = 'plán: ' + (data.plan_name || 'bez názvu');
        heading.title = heading.textContent;

        section.appendChild(heading);
        trainings.forEach((training) => section.appendChild(this.buildAgendaCard(training, data)));

        return section;
    },

    /**
     * Karta jednoho dnešního tréninku: název, přepínač „splněno“, položky.
     * Klik kamkoliv mimo přepínač otevře modal dne (DayModal).
     */
    buildAgendaCard(training, group) {
        const data = training || {};
        const source = group || {};
        const date = String(data.date || source.date || '');
        const dayId = (data.plan_day_id !== null && data.plan_day_id !== undefined)
            ? Number(data.plan_day_id)
            : (source.plan_day_id === undefined ? null : source.plan_day_id);
        const done = this.isCompleted(data);

        const card = document.createElement('article');
        card.className = 'agenda-card' + (done ? ' is-completed' : '');
        card.setAttribute('data-role', 'agenda-card');
        card.setAttribute('data-training-id', String(data.id === undefined ? '' : data.id));
        card.setAttribute('data-plan-day-id', String(dayId === null ? '' : dayId));
        card.setAttribute('data-date', date);
        card.setAttribute('role', 'button');
        card.tabIndex = 0;
        card.title = 'Otevřít den' + (date ? ' ' + Ui.fmtDate(date) : '');

        const head = document.createElement('div');
        head.className = 'agenda-card-head';

        const name = document.createElement('span');
        name.className = 'agenda-card-name';
        name.textContent = data.name || 'Trénink';
        // CSS název zkracuje na jeden řádek (ellipsis) – title drží celý text
        name.title = name.textContent;

        head.append(name, this.buildAgendaToggle(data, done));
        card.append(head, this.buildAgendaItems(data));

        card.addEventListener('click', (e) => {
            // přepínač „splněno“ nesmí zároveň otevřít modal dne
            if (e.target && e.target.closest && e.target.closest('[data-role="agenda-toggle"]')) {
                return;
            }

            this.openDay(dayId, date, source.plan_id);
        });

        card.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                this.openDay(dayId, date, source.plan_id);
            }
        });

        return card;
    },

    /** Přepínač „splněno“ (PUT /api/day_trainings.php?id=N&action=completed). */
    buildAgendaToggle(training, checked) {
        const wrap = document.createElement('div');
        wrap.className = 'form-check form-switch agenda-toggle';
        wrap.setAttribute('data-role', 'agenda-toggle');

        const input = document.createElement('input');
        input.type = 'checkbox';
        input.className = 'form-check-input';
        input.id = 'agendaDone' + training.id;
        input.checked = !!checked;
        input.setAttribute('data-role', 'agenda-toggle');
        input.setAttribute('data-training-id', String(training.id));
        input.title = 'Splněno';
        input.setAttribute('aria-label', 'Splněno: ' + (training.name || 'trénink'));

        const label = document.createElement('label');
        label.className = 'form-check-label agenda-toggle-label';
        label.setAttribute('for', input.id);
        label.textContent = 'splněno';

        input.addEventListener('change', () => this.toggleAgenda(training, input));

        wrap.append(input, label);

        return wrap;
    },

    /** Seznam položek tréninku v kartě agendy (ikona, název, vzdálenost · čas). */
    buildAgendaItems(training) {
        const items = Array.isArray(training.items) ? training.items : [];

        const list = document.createElement('ul');
        list.className = 'day-training-items agenda-card-items';

        if (!items.length) {
            const empty = document.createElement('li');
            empty.className = 'day-training-item text-muted';
            empty.textContent = 'Bez položek.';
            list.appendChild(empty);

            return list;
        }

        items.forEach((item) => {
            const li = document.createElement('li');
            li.className = 'day-training-item';
            li.setAttribute('data-item-id', String(item.id === undefined ? '' : item.id));

            const icon = document.createElement('i');
            icon.className = 'bi ' + (item.sport_icon || 'bi-dot');
            icon.setAttribute('aria-hidden', 'true');

            const name = document.createElement('span');
            name.className = 'day-training-item-name';
            name.textContent = item.name || item.sport_name || 'Položka';

            li.append(icon, name);

            const meta = this.itemMeta(item);

            if (meta) {
                const metaEl = document.createElement('span');
                metaEl.className = 'day-training-item-meta';
                metaEl.textContent = meta;
                li.appendChild(metaEl);
            }

            list.appendChild(li);
        });

        return list;
    },

    /** „5 km · 30:00“ z hodnot položky (prázdné hodnoty se přeskočí). */
    itemMeta(item) {
        const parts = [];

        if (item.distance_m) {
            parts.push(Ui.fmtDistance(item.distance_m));
        }

        if (item.time_s) {
            parts.push(Ui.fmtTime(item.time_s));
        }

        return parts.join(' · ');
    },

    /**
     * Přepne „splněno“ u tréninku z agendy a obnoví agendu i kalendář.
     * Při chybě se přepínač vrátí do původního stavu.
     *
     * @param {object} training trénink z agendy
     * @param {HTMLInputElement} input přepínač v kartě
     */
    async toggleAgenda(training, input) {
        const id = Number(training && training.id) || 0;

        if (!id) {
            return;
        }

        const flag = input && input.checked ? 1 : 0;

        input.disabled = true;

        try {
            await Api.put('/api/day_trainings.php?id=' + id + '&action=completed', { is_completed: flag });

            Ui.toast(flag ? 'Trénink splněn.' : 'Trénink je zpět nesplněný.');
            this.refreshAll();
        } catch (e) {
            // UI nesmí lhát o datech – vrátíme zaškrtnutí zpátky
            input.checked = flag !== 1;
            Ui.toast('Změna stavu selhala: ' + e.message, 'danger');
        } finally {
            input.disabled = false;
        }
    },

    /** Překreslí kalendář (barvy dnů) i agendu – používá se po každé změně dat. */
    refreshAll() {
        if (typeof App !== 'undefined' && typeof App.refreshCalendar === 'function') {
            App.refreshCalendar();

            return;
        }

        this.render(this.plan ? this.plan.id : null);
        this.renderAgenda();
    },

    /** 0 = pondělí, 6 = neděle (getDay má 0 = neděle) – viz Ui.weekdayIndex. */
    weekdayIndex(date) {
        return Ui.weekdayIndex(date);
    },

    /** Date -> "YYYY-MM-DD" (lokálně, bez posunu časového pásma) – viz Ui.isoDate. */
    iso(date) {
        return Ui.isoDate(date);
    },

    /** "2026-10-01" -> Date (lokálně); neplatné -> null. */
    parse(value) {
        const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);

        return match
            ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
            : null;
    },

    pad(n) {
        return String(n).padStart(2, '0');
    }
};
