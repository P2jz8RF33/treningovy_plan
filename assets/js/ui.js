/**
 * Ui – UI helpery (toasty, potvrzovací modal, loading overlay, formátování)
 * a sdílený generátor měsíční mřížky (`renderMonthGrid`).
 * Všechny texty se vkládají přes textContent, takže se nemusí escapovat.
 *
 * Mřížka měsíce (fáze 1 „GPX data“): `Ui.renderMonthGrid(year, month, options)`
 * vznikla extrakcí z `Calendar.buildMonth`, takže kalendář plánů i GPX kalendář
 * staví stejnou hlavičku Po–Ne, stejný padding sousedních měsíců i stejné
 * dopočítání `lead/trail`. Buňky dodává volitelný `options.buildCell`, default
 * je neklikatelná buňka s číslem dne (`.calendar-day.is-static`).
 */
const Ui = {
    /**
     * Zobrazí notifikaci vpravo dole.
     * @param {string} msg
     * @param {string} type success|danger|warning|info
     * @param {number} timeout ms, 0 = nezavírat samo
     */
    toast(msg, type = 'success', timeout = 3500) {
        const container = document.getElementById('toastContainer');
        if (!container) {
            return null;
        }

        const icons = {
            success: 'bi-check-circle',
            danger: 'bi-exclamation-octagon',
            warning: 'bi-exclamation-triangle',
            info: 'bi-info-circle'
        };

        const el = document.createElement('div');
        el.className = 'app-toast alert alert-' + type + ' d-flex align-items-center gap-2 mb-0';
        el.setAttribute('role', 'alert');

        const icon = document.createElement('i');
        icon.className = 'bi ' + (icons[type] || icons.info);

        const text = document.createElement('div');
        text.className = 'flex-grow-1';
        text.textContent = msg;

        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'btn-close flex-shrink-0';
        close.setAttribute('aria-label', 'Zavřít');
        close.addEventListener('click', () => el.remove());

        el.append(icon, text, close);
        container.appendChild(el);

        if (timeout > 0) {
            setTimeout(() => el.remove(), timeout);
        }

        return el;
    },

    /**
     * Potvrzovací dialog (Bootstrap modal).
     * @returns {Promise<boolean>} true = OK, false = Zrušit / zavřeno
     */
    confirm(msg, okText = 'OK', cancelText = 'Zrušit') {
        return new Promise((resolve) => {
            const wrap = document.createElement('div');
            wrap.className = 'modal fade';
            wrap.tabIndex = -1;
            wrap.innerHTML =
                '<div class="modal-dialog modal-dialog-centered modal-sm">' +
                    '<div class="modal-content">' +
                        '<div class="modal-body"></div>' +
                        '<div class="modal-footer">' +
                            '<button type="button" class="btn btn-light" data-bs-dismiss="modal"></button>' +
                            '<button type="button" class="btn btn-primary" data-action="ok"></button>' +
                        '</div>' +
                    '</div>' +
                '</div>';

            wrap.querySelector('.modal-body').textContent = msg;

            const buttons = wrap.querySelectorAll('.modal-footer button');
            const cancelBtn = buttons[0];
            const okBtn = buttons[1];

            cancelBtn.textContent = cancelText;
            okBtn.textContent = okText;

            document.body.appendChild(wrap);

            const modal = new bootstrap.Modal(wrap, { backdrop: 'static', keyboard: true });
            let confirmed = false;
            let isShown = false;
            let pendingHide = false;

            // Bootstrap ignoruje hide() během zobrazovací animace, takže klik
            // hned po otevření by se ztratil. Počkáme na shown.bs.modal.
            const closeModal = () => {
                if (isShown) {
                    modal.hide();
                } else {
                    pendingHide = true;
                }
            };

            wrap.addEventListener('shown.bs.modal', () => {
                isShown = true;
                if (pendingHide) {
                    modal.hide();
                }
            });

            okBtn.addEventListener('click', () => {
                confirmed = true;
                closeModal();
            });

            cancelBtn.addEventListener('click', () => {
                confirmed = false;
                closeModal();
            });

            wrap.addEventListener('hidden.bs.modal', () => {
                wrap.remove();
                resolve(confirmed);
            });

            modal.show();
        });
    },

    /**
     * Zapne/vypne spinner overlay nad daným elementem.
     * @param {string|HTMLElement} el selektor nebo element
     * @param {boolean} on
     */
    loading(el, on = true) {
        const node = (typeof el === 'string') ? document.querySelector(el) : el;
        if (!node) {
            return;
        }

        const existing = node.querySelector(':scope > .app-loading-overlay');

        if (on) {
            if (existing) {
                return;
            }
            node.classList.add('app-loading');
            const overlay = document.createElement('div');
            overlay.className = 'app-loading-overlay';
            overlay.innerHTML =
                '<div class="spinner-border text-primary" role="status">' +
                    '<span class="visually-hidden">Načítám…</span>' +
                '</div>';
            node.appendChild(overlay);
        } else if (existing) {
            existing.remove();
            node.classList.remove('app-loading');
        }
    },

    /**
     * Datum -> "12. 2. 2026". Bere Date, "2026-02-12" i ISO string.
     */
    fmtDate(d) {
        if (!d) {
            return '';
        }

        let date;

        if (d instanceof Date) {
            date = d;
        } else {
            const match = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);
            date = match
                ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
                : new Date(d);
        }

        if (isNaN(date.getTime())) {
            return '';
        }

        return date.getDate() + '. ' + (date.getMonth() + 1) + '. ' + date.getFullYear();
    },

    /**
     * Sekundy -> "5:30" nebo "1:05:30". Prázdné/neplatné -> "".
     */
    fmtTime(seconds) {
        const total = Number(seconds);

        if (!isFinite(total) || total <= 0) {
            return '';
        }

        const pad = (n) => String(n).padStart(2, '0');
        const h = Math.floor(total / 3600);
        const m = Math.floor((total % 3600) / 60);
        const s = Math.floor(total % 60);

        return h > 0 ? h + ':' + pad(m) + ':' + pad(s) : m + ':' + pad(s);
    },

    /** Krok zadávání času ve formulářích: 5 minut (v sekundách). */
    TIME_STEP: 300,

    /**
     * Krok pro <input type="time"> podle uloženého času.
     * Nové časy se zadávají po 5 minutách, starší uložené hodnoty
     * (např. 13:00 nebo 12:30) zůstanou přesné, jen s jemnějším krokem.
     */
    timeInputStep(seconds) {
        const total = Math.max(0, Math.floor(Number(seconds) || 0));

        if (total % 300 === 0) {
            return 300;
        }

        return (total % 60 === 0) ? 60 : 1;
    },

    /**
     * Sekundy -> hodnota pro <input type="time">.
     * "hh:mm", při kroku 1 i "hh:mm:ss" (aby se uložené sekundy neztratily).
     * Víc než 23:59:59 input neumí, takže se hodnota ořízne.
     */
    timeInputValue(seconds, step) {
        const total = Math.min(23 * 3600 + 59 * 60 + 59, Math.max(0, Math.floor(Number(seconds) || 0)));
        const pad = (n) => String(n).padStart(2, '0');
        const hhmm = pad(Math.floor(total / 3600)) + ':' + pad(Math.floor((total % 3600) / 60));

        return Number(step) === 1 ? hhmm + ':' + pad(total % 60) : hhmm;
    },

    /**
     * Hodnota z <input type="time"> ("hh:mm" / "hh:mm:ss") -> sekundy.
     * @returns {{ok: boolean, value: (number|null)}}
     */
    parseTimeInput(text) {
        const raw = String(text === null || text === undefined ? '' : text).trim();

        if (raw === '') {
            return { ok: true, value: null };
        }

        const match = raw.match(/^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/);

        if (!match) {
            return { ok: false, value: null };
        }

        return {
            ok: true,
            value: Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] || 0)
        };
    },

    /**
     * Metry -> "850 m" nebo "5,2 km". Prázdné/neplatné -> "".
     */
    fmtDistance(meters) {
        const met = Number(meters);

        if (!isFinite(met) || met <= 0) {
            return '';
        }

        if (met < 1000) {
            return Math.round(met) + ' m';
        }

        const km = met / 1000;
        const text = km.toLocaleString('cs-CZ', {
            minimumFractionDigits: (km % 1 === 0) ? 0 : 1,
            maximumFractionDigits: 1
        });

        return text + ' km';
    },

    /* ---------------- měsíční mřížka (kalendář) ---------------- */

    /**
     * Názvy měsíců (index = getMonth()). Zdroj pro kalendář plánů i GPX data –
     * `Calendar` i `GpxCalendar` je berou odsud, aby se popisky nerozešly.
     */
    MONTH_NAMES: [
        'Leden', 'Únor', 'Březen', 'Duben', 'Květen', 'Červen',
        'Červenec', 'Srpen', 'Září', 'Říjen', 'Listopad', 'Prosinec'
    ],

    /** Hlavička mřížky – týden začíná pondělkem (česká konvence). */
    WEEKDAYS: ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'],

    /** 0 = pondělí, 6 = neděle (getDay má 0 = neděle). */
    weekdayIndex(date) {
        return (date.getDay() + 6) % 7;
    },

    /** Date -> "YYYY-MM-DD" (lokálně, bez posunu časového pásma). */
    isoDate(date) {
        const pad = (n) => String(n).padStart(2, '0');

        return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
    },

    /**
     * Buňky jednoho měsíce jako čistá data (žádný DOM): dny měsíce + padding
     * ze sousedních měsíců do plných týdnů (týden začíná pondělím).
     *
     * @param {number} year
     * @param {number} month 0 = leden
     * @param {{from?: Date, to?: Date}} [options] rozsah, mimo který je buňka „mimo“
     * @returns {Array<{date: Date, iso: string, otherMonth: boolean, inRange: boolean}>}
     */
    monthCells(year, month, options) {
        const opts = options || {};
        const from = (opts.from instanceof Date) ? opts.from : null;
        const to = (opts.to instanceof Date) ? opts.to : null;

        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const lead = this.weekdayIndex(new Date(year, month, 1));
        const trail = (7 - ((lead + daysInMonth) % 7)) % 7;
        const cells = [];

        const push = (date, otherMonth) => {
            cells.push({
                date: date,
                iso: this.isoDate(date),
                otherMonth: !!otherMonth,
                inRange: !otherMonth && (!from || date >= from) && (!to || date <= to)
            });
        };

        // dny z předchozího měsíce (doplnění do plného týdne)
        for (let i = lead; i > 0; i--) {
            push(new Date(year, month, 1 - i), true);
        }

        for (let day = 1; day <= daysInMonth; day++) {
            push(new Date(year, month, day), false);
        }

        // dny z následujícího měsíce do konce týdne
        for (let i = 1; i <= trail; i++) {
            push(new Date(year, month, daysInMonth + i), true);
        }

        return cells;
    },

    /**
     * Mřížka měsíce: hlavička Po–Ne + buňky v týdnech.
     *
     * Sdílený generátor (fáze 1 „GPX data“): kalendář plánů si dodává vlastní
     * buňky přes `options.buildCell` (stav dne, ikony tréninků, klik), GPX
     * kalendář nechá výchozí neklikatelnou buňku s číslem dne. Výpočet
     * `lead/trail` i padding sousedních měsíců je tak na jednom místě.
     *
     * @param {number} year
     * @param {number} month 0 = leden
     * @param {{
     *   from?: Date, to?: Date, today?: string, gridClass?: string,
     *   weekdays?: string[],
     *   buildCell?: function({date: Date, iso: string, otherMonth: boolean, inRange: boolean}): (HTMLElement|null)
     * }} [options] `today` = dnešní datum YYYY-MM-DD (zvýrazní se v defaultní buňce)
     * @returns {HTMLElement} `div.calendar-grid`
     */
    renderMonthGrid(year, month, options) {
        const opts = options || {};
        const grid = document.createElement('div');
        grid.className = opts.gridClass || 'calendar-grid';

        (Array.isArray(opts.weekdays) ? opts.weekdays : this.WEEKDAYS).forEach((label) => {
            const cell = document.createElement('div');
            cell.className = 'calendar-weekday';
            cell.textContent = label;
            grid.appendChild(cell);
        });

        const buildCell = (typeof opts.buildCell === 'function')
            ? opts.buildCell
            : (info) => this.buildStaticDayCell(info, opts.today);

        this.monthCells(year, month, opts).forEach((info) => {
            const cell = buildCell(info);

            if (cell) {
                grid.appendChild(cell);
            }
        });

        return grid;
    },

    /**
     * Výchozí buňka dne bez dat (GPX kalendář): jen číslo dne.
     * Dnešek dostane `is-today` + aria-current="date" jako v kalendáři plánů.
     *
     * @param {{date: Date, iso: string, otherMonth: boolean}} info
     * @param {string} [todayIso] dnešní datum YYYY-MM-DD
     */
    buildStaticDayCell(info, todayIso) {
        const cell = document.createElement('div');
        cell.className = 'calendar-day is-static';
        cell.setAttribute('data-date', info.iso);
        cell.title = this.fmtDate(info.iso);

        if (info.otherMonth) {
            cell.classList.add('is-other-month');
        }

        if (todayIso && info.iso === String(todayIso)) {
            cell.classList.add('is-today');
            cell.setAttribute('aria-current', 'date');
            cell.title = 'Dnes – ' + cell.title;
        }

        const number = document.createElement('span');
        number.className = 'calendar-day-num';
        number.textContent = String(info.date.getDate());

        cell.appendChild(number);

        return cell;
    },

    /* ---------------- HR zóny (sdílený 100% bar) ---------------- */

    /**
     * Barvy HR zón Z1–Z5. Jediné místo, kde se barvy zón definují – kreslí
     * z nich měsíční statistiky GPX i detail aktivity, takže se nemůžou rozejít.
     * Pořadí odpovídá sloupcům hr1_s…hr5_s (a config.php → HR_ZONES).
     */
    ZONE_COLORS: ['#6c757d', '#198754', '#ffc107', '#dc3545', '#212529'],

    /** Klíče zón tak, jak je používá parser (hr1_s…hr5_s / hr_zones.z1…z5). */
    ZONE_KEYS: ['z1', 'z2', 'z3', 'z4', 'z5'],

    /**
     * Meze zón z config.php. index.php je vkládá jako window.APP_HR_BANDS
     * (ActivityParser::hr_zone_bands()), takže popisky v UI ukazují stejná
     * pásma, se kterými počítá parser. Prázdné pole = popisky jen „Z1“…„Z5“.
     */
    hrBands() {
        const bands = (typeof window !== 'undefined' && Array.isArray(window.APP_HR_BANDS))
            ? window.APP_HR_BANDS
            : [];

        return bands.slice(0, 5);
    },

    /** Popisek zóny: „Z1 – zahřátí“. */
    zoneLabel(index) {
        const band = this.hrBands()[index] || null;
        const label = 'Z' + (index + 1);

        return (band && band.name) ? label + ' – ' + band.name : label;
    },

    /** Rozsah zóny v bpm: „do 101 bpm“ / „102–118 bpm“ / „153 bpm a výš“. */
    zoneRange(index) {
        const band = this.hrBands()[index] || null;

        if (!band) {
            return '';
        }

        if (band.from === null && band.to !== null) {
            return 'do ' + (band.to - 1) + ' bpm';
        }

        if (band.from !== null && band.to === null) {
            return band.from + ' bpm a výš';
        }

        if (band.from !== null && band.to !== null) {
            return band.from + '–' + (band.to - 1) + ' bpm';
        }

        return '';
    },

    /**
     * Horizontální 100% bar HR zón.
     *
     * Šířka segmentu = podíl času zóny na součtu všech zón; poslednímu
     * nenulovému segmentu se doplní zbytek do 100 %, takže součet dá vždy
     * přesně 100 % (žádné 99 % / 101 % ze zaokrouhlení).
     *
     * @param {Array<number|null>} zones sekundy v Z1…Z5 (null = nezadáno)
     * @param {{showLegend?: boolean}} [options]
     * @returns {HTMLElement|null} null = žádná data (všechny zóny 0 / null)
     */
    buildZoneBar(zones, options) {
        const opts = options || {};
        const values = this.ZONE_KEYS.map((key, index) => Math.max(0, Math.floor(Number((zones || [])[index]) || 0)));
        const total = values.reduce((sum, value) => sum + value, 0);

        if (total <= 0) {
            return null;
        }

        const wrap = document.createElement('div');
        wrap.className = 'zone-bar-wrap';
        wrap.setAttribute('data-zone-total', String(total));

        const bar = document.createElement('div');
        bar.className = 'zone-bar';
        bar.setAttribute('role', 'img');
        bar.setAttribute('aria-label', 'Rozložení času v HR zónách');

        const lastIndex = values.reduce((last, value, index) => (value > 0 ? index : last), -1);
        const percents = [];
        let used = 0;

        values.forEach((value, index) => {
            if (value <= 0) {
                percents.push(0);
                return;
            }

            const percent = (index === lastIndex)
                ? Math.max(0, Math.round((100 - used) * 100) / 100)
                : Math.round((value / total) * 10000) / 100;

            used += percent;
            percents.push(percent);

            const segment = document.createElement('div');
            segment.className = 'zone-segment';
            segment.style.width = percent + '%';
            segment.style.backgroundColor = this.ZONE_COLORS[index] || '#6c757d';
            segment.setAttribute('data-zone', this.ZONE_KEYS[index]);
            segment.setAttribute('data-percent', String(percent));
            segment.setAttribute('title', this.zoneLabel(index) + ': ' + this.fmtTime(value) + ' (' + Math.round(percent) + ' %)');

            // žlutá zóna je světlá – bílý text by nebyl čitelný
            if (index === 2) {
                segment.classList.add('is-light');
            }

            if (percent >= 8) {
                segment.textContent = Math.round(percent) + ' %';
            }

            bar.appendChild(segment);
        });

        wrap.appendChild(bar);

        if (opts.showLegend !== false) {
            wrap.appendChild(this.buildZoneLegend(values, total));
        }

        wrap.zonePercents = percents;
        wrap.zoneTotal = total;

        return wrap;
    },

    /** Legenda pod barem: barevná tečka + zóna + čas + procenta. */
    buildZoneLegend(values, total) {
        const legend = document.createElement('div');
        legend.className = 'zone-legend';

        values.forEach((value, index) => {
            const item = document.createElement('span');
            item.className = 'zone-legend-item';
            item.setAttribute('data-zone', this.ZONE_KEYS[index]);

            const dot = document.createElement('span');
            dot.className = 'zone-legend-dot';
            dot.style.backgroundColor = this.ZONE_COLORS[index] || '#6c757d';

            const label = document.createElement('span');
            label.textContent = this.zoneLabel(index) + ': ' + (value > 0 ? this.fmtTime(value) : '–')
                + ' (' + (total > 0 ? Math.round((value / total) * 100) : 0) + ' %)';

            const range = this.zoneRange(index);
            if (range) {
                item.title = range;
            }

            item.append(dot, label);
            legend.appendChild(item);
        });

        return legend;
    },

    /**
     * KPI karta (vzor statistik): barevný proužek + ikona + titulek + hodnota.
     * Třídy .stats-kpi* už v app.css jsou, takže se hodí pro měsíční
     * statistiky GPX i pro stránku celkových statistik.
     *
     * @param {{key?: string, icon?: string, title: string, value: (string|number|null), sub?: string, variant?: string}} spec
     */
    buildStatCard(spec) {
        const card = document.createElement('div');
        card.className = 'card stats-kpi stats-kpi-' + (spec.variant || 'primary') + ' h-100';

        if (spec.key) {
            card.setAttribute('data-stat', spec.key);
        }

        const body = document.createElement('div');
        body.className = 'card-body py-2 px-3';

        const head = document.createElement('div');
        head.className = 'd-flex align-items-center gap-2';

        if (spec.icon) {
            const icon = document.createElement('i');
            icon.className = 'bi ' + spec.icon + ' stats-kpi-icon';
            head.appendChild(icon);
        }

        const title = document.createElement('span');
        title.className = 'stats-kpi-title';
        title.textContent = spec.title || '';
        head.appendChild(title);

        const main = document.createElement('div');
        main.className = 'stats-kpi-main';
        main.textContent = (spec.value === null || spec.value === undefined || spec.value === '')
            ? '–'
            : String(spec.value);

        body.append(head, main);

        if (spec.sub) {
            const sub = document.createElement('div');
            sub.className = 'stats-kpi-sub';
            sub.textContent = spec.sub;
            body.appendChild(sub);
        }

        card.appendChild(body);

        return card;
    },

    /** true = Highcharts už dostal globální setOptions. */
    highchartsReady: false,

    /**
     * Jednorázové nastavení Highcharts (čeština v popiscích, oddělovač tisíců).
     * Volá ho Stats.initChartOptions() i grafy GPX statistik, takže se
     * lokalizace nastavuje na jednom místě. Bez knihovny nic nedělá
     * (volající si sám zobrazí text místo grafu).
     *
     * @returns {boolean} true = nastaveno teď, false = už bylo / chybí Highcharts
     */
    initHighcharts() {
        if (this.highchartsReady || typeof Highcharts === 'undefined') {
            return false;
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

        this.highchartsReady = true;

        return true;
    }
};
