/**
 * Calendar – kalendářní mřížka aktuálního plánu (routa #/kalendar).
 *
 * Calendar.render(planId) načte detail plánu (GET /api/plans.php?id=N) a vykreslí
 * mřížku měsíců od date_from do date_to. Dny mimo rozsah plánu jsou šedé
 * a neklikatelné, dnešní den má zvýrazněný rámeček. Každá buňka má připravený
 * prostor `[data-role="day-body"]` pro ikony tréninků (fáze 13).
 *
 * Data o dnech a trénincích (GET plan_days / day_trainings) se načítají
 * tolerantně – endpointy vznikají ve fázi 11, do té doby se pracuje s prázdným
 * polem a kalendář kreslí jen z rozsahu date_from..date_to.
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

    /** Detail aktuálního plánu a data pro buňky (plní render). */
    plan: null,
    days: [],
    dayTrainings: [],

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

        // mezitím se mohl vybrat jiný plán -> tento (pomalejší) výsledek zahodíme
        if (seq !== this.renderSeq) {
            return null;
        }

        this.plan = plan;
        this.days = days;
        this.dayTrainings = dayTrainings;

        this.renderPlan(plan);

        return plan;
    },

    /** Detaily dnů plánu (plan_days) – endpoint vzniká ve fázi 11. */
    async loadDays(planId) {
        try {
            const data = await Api.get('/api/plan_days.php', { plan_id: planId });

            return Array.isArray(data) ? data : [];
        } catch (e) {
            return [];
        }
    },

    /** Tréninky ve dnech plánu (day_trainings) – endpoint vzniká ve fázi 11. */
    async loadDayTrainings(planId) {
        try {
            const data = await Api.get('/api/day_trainings.php', { plan_id: planId });

            return Array.isArray(data) ? data : [];
        } catch (e) {
            return [];
        }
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

    /** Vykreslí karty měsíců pro celý rozsah plánu. */
    renderPlan(plan) {
        if (!this.els.months) {
            return;
        }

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
     * Buňky sousedního měsíce jsou jen výplň mřížky (padding) – vždy šedé
     * a neklikatelné, takže každý den plánu je klikatelný právě jednou.
     * Dnešek se zvýrazňuje jen ve svém vlastním měsíci.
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

        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'calendar-day';
        cell.setAttribute('data-date', value);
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

        const number = document.createElement('span');
        number.className = 'calendar-day-num';
        number.textContent = String(date.getDate());

        // prostor pro ikony tréninků (fáze 13)
        const content = document.createElement('span');
        content.className = 'calendar-day-body';
        content.setAttribute('data-role', 'day-body');

        cell.append(number, content);

        return cell;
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
