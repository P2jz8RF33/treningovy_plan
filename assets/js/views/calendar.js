/**
 * Calendar – kalendářní mřížka aktuálního plánu (routa #/kalendar).
 *
 * Calendar.render(planId) načte detail plánu (GET /api/plans.php?id=N) a vykreslí
 * mřížku měsíců od date_from do date_to. Dny mimo rozsah plánu jsou šedé
 * a neklikatelné, dnešní den má zvýrazněný rámeček.
 *
 * Tréninky (fáze 11): GET /api/day_trainings.php?plan_id=N vrací pro každý
 * trénink datum, plan_day_id, is_completed a DISTINCT ikony sportů. Podle nich
 * buňka dne dostane stav (`data-state`, barva pozadí + rámečku), ikony sportů
 * (max. 3 + „+N“) a klik zavolá Calendar.openDay(), který otevře modal dne
 * (fáze 13, assets/js/modals/day.js).
 *
 * Stavy buňky: `none` (žádný trénink), `done` (vše splněno), `pending`
 * (něco nesplněno, den ještě není pryč) a `missed` (něco nesplněno v minulosti).
 *
 * Názvy sportů k ikonám bere tooltip z číselníku GET /api/sport_types.php.
 *
 * Data o dnech (GET /api/plan_days.php) dávají plan_day_id i dnům bez tréninku,
 * takže modal dne (fáze 13) umí vložit trénink i do prázdného dne. Když endpoint
 * selže, mřížka se nakreslí dál a plan_day_id se bere z tréninků.
 *
 * Markup se staví celý v JS (index.php obsahuje jen prázdný #view-calendar),
 * stejně jako to dělají modaly.
 */
const Calendar = {
    MONTH_NAMES: [
        'Leden', 'Únor', 'Březen', 'Duben', 'Květen', 'Červen',
        'Červenec', 'Srpen', 'Září', 'Říjen', 'Listopad', 'Prosinec'
    ],
    WEEKDAYS: ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'],

    /** Kolik ikon sportů se vejde do buňky (zbytek se schová do „+N“). */
    MAX_ICONS: 3,

    /**
     * Stavy buňky -> CSS třídy. Vlastní `is-*` třídy nesou sémantiku (a testují se),
     * bootstrap utility drží konvenci zadání (bg-*-subtle / border-*).
     */
    STATE_CLASSES: {
        done: ['is-done', 'bg-success-subtle', 'border-success'],
        pending: ['is-pending', 'bg-warning-subtle', 'border-warning'],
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

    /** Číselník sportů (ikona -> název) pro tooltipy; načítá se jednou. */
    sports: [],
    sportsLoaded: false,
    sportNames: {},
    sportSort: {},

    /** Aktivní bootstrap tooltipy – před překreslením se musí uklidit. */
    tooltips: [],
    selectedDate: null,

    els: {},
    initialized: false,

    /** Počítadlo renderů – pomalejší (starší) odpověď nesmí přepsat novější. */
    renderSeq: 0,

    /** Jednorázová inicializace – postaví layout kalendáře a agendy. */
    init() {
        if (this.initialized) {
            return;
        }

        const root = document.getElementById('view-calendar');

        if (!root) {
            return;
        }

        root.innerHTML = [
            '<div class="row g-3">',
            '  <div class="col-9">',
            '    <div id="calendarMonths" class="calendar-months"></div>',
            '  </div>',
            '  <div class="col-3">',
            '    <div class="card calendar-agenda">',
            '      <div class="card-header py-2">',
            '        <span class="small fw-semibold">Agenda</span>',
            '      </div>',
            '      <div class="card-body">',
            '        <p class="small text-muted mb-0" id="agendaPlaceholder">',
            '          Vyber den v kalendáři – agenda dne přijde v další fázi.',
            '        </p>',
            '      </div>',
            '    </div>',
            '  </div>',
            '</div>'
        ].join('');

        this.els = {
            months: document.getElementById('calendarMonths'),
            agenda: document.getElementById('agendaPlaceholder')
        };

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

        const grid = document.createElement('div');
        grid.className = 'calendar-grid';

        this.WEEKDAYS.forEach((label) => {
            const cell = document.createElement('div');
            cell.className = 'calendar-weekday';
            cell.textContent = label;
            grid.appendChild(cell);
        });

        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const lead = this.weekdayIndex(new Date(year, month, 1)); // 0 = pondělí
        const trail = (7 - ((lead + daysInMonth) % 7)) % 7;

        // dny z předchozího měsíce (mimo rozsah -> disabled)
        for (let i = lead; i > 0; i--) {
            grid.appendChild(this.buildDayCell(new Date(year, month, 1 - i), from, to, true, todayIso));
        }

        for (let day = 1; day <= daysInMonth; day++) {
            grid.appendChild(this.buildDayCell(new Date(year, month, day), from, to, false, todayIso));
        }

        // dny z následujícího měsíce do konce týdne (mimo rozsah -> disabled)
        for (let i = 1; i <= trail; i++) {
            grid.appendChild(this.buildDayCell(new Date(year, month, daysInMonth + i), from, to, true, todayIso));
        }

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

        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'calendar-day';
        cell.setAttribute('data-date', value);
        cell.setAttribute('data-state', state);
        cell.title = Ui.fmtDate(value);

        if (inRange) {
            cell.classList.add('is-in-range');
        } else {
            cell.classList.add('is-out-of-range');
            cell.disabled = true;
            cell.setAttribute('aria-disabled', 'true');
        }

        if (otherMonth) {
            cell.classList.add('is-other-month');
        } else if (value === todayIso) {
            cell.classList.add('is-today');
        }

        // barva buňky podle stavu (zelená / žlutá / červená, jinak neutrální)
        (this.STATE_CLASSES[state] || []).forEach((cls) => cell.classList.add(cls));

        const number = document.createElement('span');
        number.className = 'calendar-day-num';
        number.textContent = String(date.getDate());

        // prostor pro ikony tréninků
        const content = document.createElement('span');
        content.className = 'calendar-day-body';
        content.setAttribute('data-role', 'day-body');

        if (inRange && bucket) {
            this.buildDayIcons(this.sportIcons(bucket), content);
        }

        cell.append(number, content);

        if (inRange) {
            // i prázdný den má plan_day_id (plan_days), takže do něj jde vložit trénink
            cell.addEventListener('click', () => this.openDay(planDayId, value));
        }

        return cell;
    },

    /**
     * Stav buňky podle tréninků dne.
     *
     * - `none`    žádný trénink -> neutrální bílá
     * - `done`    všechny is_completed -> zelená
     * - `pending` něco nesplněno a den ještě není pryč -> žlutá
     * - `missed`  něco nesplněno a den už je v minulosti -> červená
     *
     * @param {{trainings: Array}|null} bucket
     * @param {string} value    datum buňky (YYYY-MM-DD)
     * @param {string} todayIso dnešní datum (YYYY-MM-DD)
     * @returns {string} none|done|pending|missed
     */
    dayState(bucket, value, todayIso) {
        const trainings = (bucket && Array.isArray(bucket.trainings)) ? bucket.trainings : [];

        if (!trainings.length) {
            return 'none';
        }

        if (trainings.every((t) => this.isCompleted(t))) {
            return 'done';
        }

        // ISO data jdou porovnávat jako řetězce (stejná délka i tvar)
        return String(value) >= String(todayIso) ? 'pending' : 'missed';
    },

    /** is_completed z API (boolean) – tolerantně i 1 / "1". */
    isCompleted(training) {
        const flag = training ? training.is_completed : null;

        return flag === true || flag === 1 || flag === '1';
    },

    /**
     * DISTINCT ikony sportů všech tréninků dne, seřazené podle číselníku (sort).
     * @param {{trainings: Array}} bucket
     * @returns {string[]}
     */
    sportIcons(bucket) {
        const icons = [];
        const seen = new Set();

        ((bucket && bucket.trainings) || []).forEach((training) => {
            const list = Array.isArray(training.sport_icons) ? training.sport_icons : [];

            list.forEach((icon) => {
                const key = String(icon || '');

                if (!key || seen.has(key)) {
                    return;
                }

                seen.add(key);
                icons.push(key);
            });
        });

        const rank = (icon) => {
            const sort = this.sportSort ? this.sportSort[icon] : undefined;

            return typeof sort === 'number' ? sort : 999;
        };

        return icons.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    },

    /**
     * Vykreslí do buňky ikony sportů: max. MAX_ICONS badge + „+N“ pro zbytek.
     * Každý badge má tooltip s názvem sportu z číselníku.
     *
     * @param {string[]} icons např. ["bi-person-walking", "bi-water"]
     * @param {HTMLElement} content element [data-role="day-body"]
     */
    buildDayIcons(icons, content) {
        if (!icons.length || !content) {
            return;
        }

        const wrap = document.createElement('span');
        wrap.className = 'calendar-day-icons';

        icons.slice(0, this.MAX_ICONS).forEach((icon) => {
            const name = this.sportNames[icon] || 'Sport';

            const badge = document.createElement('span');
            badge.className = 'calendar-day-icon';
            badge.setAttribute('data-icon', icon);
            badge.setAttribute('data-bs-toggle', 'tooltip');
            badge.setAttribute('role', 'img');
            badge.setAttribute('aria-label', name);
            badge.setAttribute('title', name);

            const glyph = document.createElement('i');
            glyph.className = 'bi ' + icon;

            badge.appendChild(glyph);
            wrap.appendChild(badge);
        });

        if (icons.length > this.MAX_ICONS) {
            const rest = icons.length - this.MAX_ICONS;

            const more = document.createElement('span');
            more.className = 'calendar-day-more';
            more.textContent = '+' + rest;
            more.setAttribute('title', this.moreTitle(rest));

            wrap.appendChild(more);
        }

        content.appendChild(wrap);
    },

    /** „+1“ -> „1 další sport“, „+3“ -> „3 další sporty“, „+5“ -> „5 dalších sportů“. */
    moreTitle(count) {
        if (count === 1) {
            return '1 další sport';
        }

        return count < 5 ? count + ' další sporty' : count + ' dalších sportů';
    },

    /** Zapne bootstrap tooltipy na ikonách sportů (volá se po každém renderu). */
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
     * @returns {object} payload (pro testy)
     */
    openDay(planDayId, date) {
        const value = String(date || '');
        const bucket = this.trainingsByDate.get(value) || null;

        // prázdný den nemá trénink, ale plan_day_id z plan_days má
        const dayId = (planDayId === null || planDayId === undefined || planDayId === '')
            ? (this.dayIdsByDate.get(value) || null)
            : Number(planDayId);

        const payload = {
            plan_id: this.plan ? this.plan.id : null,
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

    /** 0 = pondělí, 6 = neděle (getDay má 0 = neděle). */
    weekdayIndex(date) {
        return (date.getDay() + 6) % 7;
    },

    /** Date -> "YYYY-MM-DD" (lokálně, bez posunu časového pásma). */
    iso(date) {
        return date.getFullYear() + '-' + this.pad(date.getMonth() + 1) + '-' + this.pad(date.getDate());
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
