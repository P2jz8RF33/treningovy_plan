/**
 * DayModal – modal dne (fáze 13).
 *
 * Otevírá ho klik na den v kalendáři (Calendar.openDay) a spravuje tréninky
 * jednoho dne plánu:
 *   - karty tréninků dne (GET /api/day_trainings.php?plan_day_id=N) s položkami
 *   - „+ Přidat trénink“ = vnořený výběr šablony (GET /api/trainings.php +
 *     náhled položek z GET /api/training_items.php) -> POST /api/day_trainings.php
 *   - ✏️ editace názvu a HODNOT položek (PUT ?action=items + PUT název);
 *     položky se nepřidávají ani neodebírají, mění se jen jejich hodnoty
 *   - člen řady (series_id) nabízí „Změnit jen tento“ i „Změnit v celé řadě“
 *     (PUT /api/day_training_series.php?action=series, fáze 14)
 *   - 🔁 „Opakovat“ = rozkopírování na další dny (SeriesModal -> POST
 *     /api/day_training_series.php); členovi řady se tlačítko nenabízí
 *   - 🗑 smazání (DELETE = soft delete); u člena řady volba „jen tento“ /
 *     „celou řadu“ (DELETE /api/day_training_series.php?series_id=UUID)
 *   - „Splněno“ = PUT ?action=completed
 *   - 📎 GPX (fáze 15): v editaci je sekce GPX – Dropzone nahraje soubor
 *     (POST /api/upload_gpx.php), u nahraného souboru jde stáhnout
 *     (GET /api/upload_gpx.php?file_id=N) nebo smazat (DELETE téhož endpointu);
 *     v patičce karty tlačítko GPX soubor stáhne
 *
 * Po každé změně se obnoví karty dne a překreslí kalendář (barvy + ikony).
 *
 * Markup hlavního modalu drží index.php (#dayModal), vnořené modaly
 * (#pickTrainingModal, #editDayTrainingModal, #deleteSeriesChoiceModal)
 * si staví DayModal sám; #repeatModal patří SeriesModal (taky z index.php).
 * Data se do DOM vkládají přes textContent, nikdy přes innerHTML.
 */
const DayModal = {
    /** České názvy dnů podle Date.getDay() (0 = neděle). */
    WEEKDAYS: ['Neděle', 'Pondělí', 'Úterý', 'Středa', 'Čtvrtek', 'Pátek', 'Sobota'],

    /** Kolik položek šablony se ukáže v náhledu (zbytek = „…“). */
    MAX_PREVIEW_ITEMS: 5,

    /**
     * Max. velikost GPX v MB (shoduje se s MAX_UPLOAD_SIZE v config/config.php).
     * Server může mít nižší limit v php.ini – API pak vrátí hlášku s efektivním maximem.
     */
    GPX_MAX_MB: 10,

    el: null,
    modal: null,
    els: {},

    pickEl: null,
    pickModal: null,
    pickList: null,

    editEl: null,
    editModal: null,
    editForm: null,

    deleteEl: null,
    deleteModal: null,

    initialized: false,

    /** Den, který je právě otevřený (null = neznámý, např. bez plánu). */
    planDayId: null,
    date: '',
    trainings: [],
    templates: [],

    /** Šablona v editaci (null = edit modal není otevřený). */
    editTraining: null,

    /** Aktivní Dropzone pro GPX v editaci (null = žádný). */
    dropzone: null,

    /** Promise s CSRF tokenem, na kterou čeká Dropzone před odesláním souboru. */
    csrfReady: null,

    /** CSRF token ověřený před odesláním souboru (posílá ho Dropzone). */
    gpxToken: null,

    /** Už proběhl jeden pokus o nahrání GPX s obnoveným CSRF tokenem. */
    gpxRetried: false,

    /** Rozsah ukládání editace: 'one' (jen tento den) / 'series' (celá řada). */
    editScope: 'one',

    /** Trénink, u kterého se rozhoduje „jen tento“ / „celou řadu“. */
    deleteTraining: null,

    busyList: false,
    busyPick: false,
    busyInsert: false,
    busyEdit: false,
    busyDelete: false,

    /** Probíhá mazání GPX souboru. */
    busyGpx: false,

    /** Jednorázová inicializace – napojí markup z index.php a vnořené modaly. */
    init() {
        if (this.initialized) {
            return;
        }

        const wrap = this.ensureMainModal();

        if (!wrap) {
            return;
        }

        this.el = wrap;
        this.modal = new bootstrap.Modal(wrap);

        this.els = {
            title: wrap.querySelector('.modal-title'),
            list: wrap.querySelector('#dayTrainingsList'),
            empty: wrap.querySelector('#dayTrainingsEmpty'),
            error: wrap.querySelector('[data-role="error"]'),
            addBtn: wrap.querySelector('#btnAddDayTraining')
        };

        if (this.els.addBtn) {
            this.els.addBtn.addEventListener('click', () => this.openPicker());
        }

        if (this.els.list) {
            this.els.list.addEventListener('click', (e) => this.onListClick(e));
            this.els.list.addEventListener('change', (e) => this.onListChange(e));
        }

        this.initPicker();
        this.initEdit();
        this.initDeleteChoice();

        this.initialized = true;
    },

    /**
     * Vrátí #dayModal z index.php; kdyby markup chyběl, postaví stejnou kostru.
     */
    ensureMainModal() {
        const existing = document.getElementById('dayModal');

        if (existing) {
            return existing;
        }

        const wrap = document.createElement('div');
        wrap.className = 'modal fade';
        wrap.id = 'dayModal';
        wrap.tabIndex = -1;
        wrap.setAttribute('aria-hidden', 'true');
        wrap.innerHTML = DayModal.markup();
        document.body.appendChild(wrap);

        return wrap;
    },

    /** Fallback kostra modalu (stejná jako #dayModal v index.php). */
    markup() {
        return [
            '<div class="modal-dialog modal-dialog-centered modal-lg modal-dialog-scrollable">',
            '  <div class="modal-content">',
            '    <div class="modal-header">',
            '      <h5 class="modal-title">Den</h5>',
            '      <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavřít"></button>',
            '    </div>',
            '    <div class="modal-body">',
            '      <div class="alert alert-danger d-none" data-role="error" role="alert"></div>',
            '      <div id="dayTrainingsList"></div>',
            '      <p class="text-muted small text-center py-3 mb-0 d-none" id="dayTrainingsEmpty">',
            '        Zatím žádný trénink – přidej ho tlačítkem níže.',
            '      </p>',
            '      <button type="button" class="btn btn-primary" id="btnAddDayTraining">',
            '        <i class="bi bi-plus-lg"></i> Přidat trénink',
            '      </button>',
            '    </div>',
            '    <div class="modal-footer">',
            '      <button type="button" class="btn btn-light" data-bs-dismiss="modal">Zavřít</button>',
            '    </div>',
            '  </div>',
            '</div>'
        ].join('');
    },

    /**
     * Otevře modal pro konkrétní den a načte jeho tréninky.
     *
     * @param {number|null} planDayId id dne plánu (null = den neznámý)
     * @param {string} date           YYYY-MM-DD
     * @returns {Promise<Array>} načtené tréninky dne
     */
    async open(planDayId, date) {
        this.init();

        if (!this.el) {
            Ui.toast('Modal dne se nepodařilo otevřít.', 'danger');
            return [];
        }

        this.planDayId = (planDayId === null || planDayId === undefined || planDayId === '')
            ? null
            : Number(planDayId);
        this.date = String(date || '');
        this.trainings = [];

        this.setTitle(this.date);
        this.hideError();
        this.renderTrainings();
        this.modal.show();

        await this.loadTrainings();

        return this.trainings;
    },

    /** Hlavička modalu: „Pondělí 5. 10. 2026“. */
    setTitle(date) {
        if (this.els.title) {
            this.els.title.textContent = this.titleText(date);
        }
    },

    /** „2026-10-05“ -> „Pondělí 5. 10. 2026“; neplatné datum -> „Den“. */
    titleText(date) {
        const parsed = this.parseDate(date);

        if (!parsed) {
            return 'Den';
        }

        return this.WEEKDAYS[parsed.getDay()] + ' ' + Ui.fmtDate(date);
    },

    /** „YYYY-MM-DD“ -> Date (lokálně, bez posunu časového pásma); jinak null. */
    parseDate(value) {
        const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);

        return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
    },

    /** Načte tréninky otevřeného dne (včetně položek a souborů). */
    async loadTrainings() {
        const dayId = this.planDayId;

        if (dayId === null) {
            this.trainings = [];
            this.renderTrainings();

            return this.trainings;
        }

        this.busyList = true;
        Ui.loading(this.els.list, true);

        try {
            const data = await Api.get('/api/day_trainings.php', { plan_day_id: dayId });

            // odpověď mohla dorazit až po přepnutí na jiný den
            if (this.planDayId === dayId) {
                this.trainings = Array.isArray(data) ? data : [];
            }
        } catch (e) {
            if (this.planDayId === dayId) {
                this.trainings = [];
                this.showError('Tréninky se nepodařilo načíst: ' + e.message);
            }
        } finally {
            Ui.loading(this.els.list, false);
            this.busyList = false;
        }

        this.renderTrainings();

        return this.trainings;
    },

    /** Vykreslí karty tréninků (nebo prázdný stav). */
    renderTrainings() {
        const list = this.els.list;

        if (!list) {
            return;
        }

        list.textContent = '';

        if (this.els.empty) {
            this.els.empty.classList.toggle('d-none', this.trainings.length > 0);
        }

        if (!this.trainings.length) {
            return;
        }

        const frag = document.createDocumentFragment();
        this.trainings.forEach((training) => frag.appendChild(this.buildTrainingCard(training)));
        list.appendChild(frag);
    },

    /**
     * Karta jednoho denního tréninku: název + ✏️/🗑, checkbox „Splněno“,
     * položky (ikona sportu, název, vzdálenost/čas) a placeholder na GPX.
     */
    buildTrainingCard(training) {
        const card = document.createElement('div');
        card.className = 'day-training-card';
        card.dataset.id = String(training.id);
        card.classList.toggle('is-completed', this.isCompleted(training));

        // --- hlavička: název + akce ---
        const header = document.createElement('div');
        header.className = 'day-training-header';

        const name = document.createElement('div');
        name.className = 'day-training-name';
        name.textContent = training.name;

        const actions = document.createElement('div');
        actions.className = 'unit-actions';
        actions.append(
            this.actionButton('edit', 'bi-pencil', 'Upravit trénink', 'btn-light'),
            this.actionButton('delete', 'bi-trash', 'Smazat trénink', 'btn-light text-danger')
        );

        header.append(name, actions);

        // --- splněno (PUT ?action=completed) ---
        const done = document.createElement('div');
        done.className = 'form-check day-training-done';

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'form-check-input';
        checkbox.id = 'dayTrainingDone' + training.id;
        checkbox.checked = this.isCompleted(training);
        checkbox.setAttribute('data-action', 'toggle');

        const label = document.createElement('label');
        label.className = 'form-check-label small';
        label.setAttribute('for', checkbox.id);
        label.textContent = 'Splněno';

        done.append(checkbox, label);
        card.append(header, done);

        // --- série (fáze 14): badge s pozicí v řadě ---
        if (training.series_id) {
            const series = document.createElement('div');
            series.className = 'day-training-series';

            const badge = document.createElement('span');
            badge.className = 'badge day-training-series-badge';
            badge.textContent = 'V řadě (pozice ' + (training.series_position || 1) + '/'
                + (training.series_length || '?') + ')';

            series.appendChild(badge);
            card.appendChild(series);
        }

        card.appendChild(this.buildItems(training));

        // --- patička: GPX (stáhnout) + „Opakovat“ ---
        const footer = document.createElement('div');
        footer.className = 'day-training-footer';

        // GPX (fáze 15): existuje-li soubor, tlačítko ho stáhne, jinak je neaktivní
        footer.appendChild(this.gpxButton(training));

        // člen řady by založil druhou řadu – tlačítko se mu nenabízí
        if (!training.series_id) {
            footer.appendChild(this.repeatButton());
        }

        card.appendChild(footer);

        return card;
    },

    /** Tlačítko „Opakovat“ (otevře SeriesModal s volbou intervalu). */
    repeatButton() {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-sm btn-light day-training-repeat';
        btn.dataset.action = 'repeat';
        btn.title = 'Opakovat každých N dní do konce plánu';

        const icon = document.createElement('i');
        icon.className = 'bi bi-arrow-repeat';

        btn.append(icon, document.createTextNode(' Opakovat'));

        return btn;
    },

    /* ---------------- GPX soubory (fáze 15) ---------------- */

    /** Ikona Bootstrap Icons jako element `<i class="bi …">`. */
    icon(iconClass) {
        const icon = document.createElement('i');
        icon.className = 'bi ' + iconClass;
        icon.setAttribute('aria-hidden', 'true');

        return icon;
    },

    /**
     * Tlačítko GPX v patičce karty.
     * Soubor existuje -> klik ho stáhne. Bez souboru je tlačítko neaktivní,
     * protože se GPX nahrává v editaci tréninku.
     */
    gpxButton(training) {
        const files = Array.isArray(training.files) ? training.files : [];
        const file = files.length ? files[files.length - 1] : null;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-sm btn-light day-training-gpx';

        if (file) {
            btn.dataset.action = 'gpx';
            btn.dataset.fileId = String(file.id);
            btn.title = 'Stáhnout GPX: ' + file.filename;
            btn.append(this.icon('bi-paperclip'), document.createTextNode(' ' + file.filename));

            return btn;
        }

        btn.disabled = true;
        btn.title = 'GPX nahraješ v editaci tréninku';
        btn.append(this.icon('bi-paperclip'), document.createTextNode(' GPX'));

        return btn;
    },

    /** Stáhne GPX (přímý odkaz – odpověď je soubor, ne JSON). */
    downloadGpx(fileId) {
        const id = Number(fileId);

        if (!id) {
            return;
        }

        const link = document.createElement('a');
        link.href = (Api.base || '') + '/api/upload_gpx.php?file_id=' + id;
        link.setAttribute('download', '');
        link.rel = 'noopener';

        document.body.appendChild(link);
        link.click();
        link.remove();
    },

    /** Seznam položek tréninku (ikona, název, vzdálenost · čas, poznámka). */
    buildItems(training) {
        const items = Array.isArray(training.items) ? training.items : [];

        const list = document.createElement('ul');
        list.className = 'day-training-items';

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
            li.dataset.itemId = String(item.id);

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

            if (item.note) {
                const note = document.createElement('span');
                note.className = 'day-training-item-note';
                note.textContent = item.note;
                li.appendChild(note);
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

    /** Malé ikonové tlačítko karty (stejný vzhled jako v knihovně). */
    actionButton(action, iconClass, title, btnClass) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-sm ' + btnClass;
        btn.dataset.action = action;
        btn.title = title;
        btn.setAttribute('aria-label', title);

        const icon = document.createElement('i');
        icon.className = 'bi ' + iconClass;
        btn.appendChild(icon);

        return btn;
    },

    /** is_completed z API (boolean) – tolerantně i 1 / "1". */
    isCompleted(training) {
        const flag = training ? training.is_completed : null;

        return flag === true || flag === 1 || flag === '1';
    },

    /** Najde trénink v aktuálním seznamu podle id (nebo null). */
    trainingById(id) {
        const num = Number(id);

        return this.trainings.find((t) => Number(t.id) === num) || null;
    },

    /** Delegovaný click na kartě – ✏️ edit / 🗑 delete. */
    onListClick(e) {
        const btn = e.target.closest('button[data-action]');

        if (!btn || btn.disabled) {
            return;
        }

        const card = btn.closest('.day-training-card');
        const training = card ? this.trainingById(card.dataset.id) : null;

        if (!training) {
            return;
        }

        if (btn.dataset.action === 'edit') {
            this.openEdit(training);
        } else if (btn.dataset.action === 'delete') {
            this.removeTraining(training);
        } else if (btn.dataset.action === 'repeat') {
            this.openRepeat(training);
        } else if (btn.dataset.action === 'gpx') {
            this.downloadGpx(btn.dataset.fileId);
        }
    },

    /** Otevře opakování tréninku (modal drží a obsluhuje SeriesModal). */
    openRepeat(training) {
        if (typeof SeriesModal === 'undefined' || typeof SeriesModal.open !== 'function') {
            this.showError('Opakování není dostupné – obnov prosím stránku.');
            return;
        }

        SeriesModal.open(training);
    },

    /** Přepnutí checkboxu „Splněno“ (PUT ?action=completed). */
    onListChange(e) {
        const input = e.target.closest('input[data-action="toggle"]');

        if (!input) {
            return;
        }

        const card = input.closest('.day-training-card');
        const training = card ? this.trainingById(card.dataset.id) : null;

        if (training) {
            this.setCompleted(training, input.checked, input);
        }
    },

    /** Označí trénink jako splněný / nesplněný a překreslí den i kalendář. */
    async setCompleted(training, checked, input) {
        if (input) {
            input.disabled = true;
        }

        try {
            const updated = await Api.put(
                '/api/day_trainings.php?id=' + training.id + '&action=completed',
                { is_completed: checked ? 1 : 0 }
            );

            const index = this.trainings.findIndex((t) => t.id === training.id);

            if (updated && updated.id && index !== -1) {
                this.trainings[index] = updated;
            } else if (index !== -1) {
                this.trainings[index].is_completed = !!checked;
            }

            Ui.toast(checked ? 'Trénink splněn.' : 'Trénink je zpět nesplněný.');
            this.renderTrainings();
            this.refreshCalendar();
        } catch (e) {
            // vrátíme checkbox do původního stavu, ať UI nelže o datech
            if (input && input.isConnected) {
                input.checked = !checked;
                input.disabled = false;
            }

            this.showError(e.message);
        }
    },

    /**
     * Smazání tréninku: bez řady potvrzení (Ui.confirm), u člena řady nabídka
     * „Smazat jen tento“ / „Smazat celou řadu“ (#deleteSeriesChoiceModal).
     */
    async removeTraining(training) {
        if (training.series_id) {
            this.openDeleteChoice(training);
            return;
        }

        const ok = await Ui.confirm('Smazat trénink „' + training.name + '“?', 'Smazat');

        if (!ok) {
            return;
        }

        await this.deleteOne(training);
    },

    /** Soft delete jednoho tréninku + obnovení karet a kalendáře. */
    async deleteOne(training) {
        if (this.busyDelete) {
            return;
        }

        this.busyDelete = true;

        try {
            await Api.delete('/api/day_trainings.php?id=' + training.id);
            Ui.toast('Trénink smazán.');
            this.closeDeleteChoice();
        } catch (e) {
            this.busyDelete = false;
            this.showDeleteError('Smazání selhalo: ' + e.message);
            return;
        }

        this.busyDelete = false;
        await this.loadTrainings();
        this.refreshCalendar();
    },

    /** Soft delete všech aktivních členů řady. */
    async deleteWholeSeries(training) {
        if (this.busyDelete) {
            return;
        }

        if (typeof SeriesModal === 'undefined' || typeof SeriesModal.remove !== 'function') {
            this.showDeleteError('Mazání řady není dostupné – obnov prosím stránku.');
            return;
        }

        this.busyDelete = true;

        try {
            const data = await SeriesModal.remove(training.series_id);
            const deleted = data && data.deleted ? data.deleted : null;

            Ui.toast('Smazána celá řada' + (deleted ? ' (' + deleted + ' tréninků).' : '.'));
            this.closeDeleteChoice();
        } catch (e) {
            this.busyDelete = false;
            this.showDeleteError('Smazání řady selhalo: ' + e.message);
            return;
        }

        this.busyDelete = false;
        await this.loadTrainings();
        this.refreshCalendar();
    },

    /* ---------------- mazání člena řady (vnořený modal) ---------------- */

    /** Postaví #deleteSeriesChoiceModal a napojí volby mazání. */
    initDeleteChoice() {
        const wrap = document.createElement('div');
        wrap.className = 'modal fade';
        wrap.id = 'deleteSeriesChoiceModal';
        wrap.tabIndex = -1;
        wrap.setAttribute('aria-hidden', 'true');
        wrap.innerHTML = DayModal.markupDeleteChoice();
        document.body.appendChild(wrap);

        this.deleteEl = wrap;
        this.deleteModal = new bootstrap.Modal(wrap);
        wrap.addEventListener('click', (e) => this.onDeleteChoiceClick(e));
    },

    /** HTML volby „jen tento“ / „celou řadu“ (u člena řady). */
    markupDeleteChoice() {
        return [
            '<div class="modal-dialog modal-dialog-centered modal-sm">',
            '  <div class="modal-content">',
            '    <div class="modal-header">',
            '      <h5 class="modal-title">Smazat trénink</h5>',
            '      <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavřít"></button>',
            '    </div>',
            '    <div class="modal-body">',
            '      <div class="alert alert-danger d-none" data-role="error" role="alert"></div>',
            '      <p class="mb-2"><strong data-role="training-name"></strong></p>',
            '      <p class="text-muted small mb-0" data-role="series-info"></p>',
            '    </div>',
            '    <div class="modal-footer d-grid gap-2">',
            '      <button type="button" class="btn btn-outline-danger" data-action="delete-one">Smazat jen tento</button>',
            '      <button type="button" class="btn btn-danger" data-action="delete-series">Smazat celou řadu</button>',
            '      <button type="button" class="btn btn-light" data-bs-dismiss="modal">Zrušit</button>',
            '    </div>',
            '  </div>',
            '</div>'
        ].join('');
    },

    /** Otevře volbu mazání pro člena řady. */
    openDeleteChoice(training) {
        this.init();

        if (!this.deleteEl) {
            return;
        }

        const name = this.deleteEl.querySelector('[data-role="training-name"]');
        const info = this.deleteEl.querySelector('[data-role="series-info"]');
        const error = this.deleteEl.querySelector('[data-role="error"]');

        this.deleteTraining = training;

        if (name) {
            name.textContent = training.name;
        }

        if (info) {
            info.textContent = 'Trénink je součástí řady (pozice '
                + (training.series_position || 1) + '/' + (training.series_length || '?')
                + '). Volba „celou řadu“ smaže všechny tréninky řady.';
        }

        if (error) {
            error.textContent = '';
            error.classList.add('d-none');
        }

        this.deleteModal.show();
    },

    /** Zavře volbu mazání (po úspěšném smazání). */
    closeDeleteChoice() {
        if (this.deleteModal && this.deleteEl && this.deleteEl.classList.contains('show')) {
            this.deleteModal.hide();
        }

        this.deleteTraining = null;
    },

    /** Klik na „Smazat jen tento“ / „Smazat celou řadu“. */
    onDeleteChoiceClick(e) {
        const btn = e.target.closest('button[data-action]');

        if (!btn || btn.disabled || !this.deleteTraining) {
            return;
        }

        if (btn.dataset.action === 'delete-one') {
            this.deleteOne(this.deleteTraining);
        } else if (btn.dataset.action === 'delete-series') {
            this.deleteWholeSeries(this.deleteTraining);
        }
    },

    /** Chyba uvnitř volby mazání (hlavní modal je pod ní). */
    showDeleteError(message) {
        const error = this.deleteEl ? this.deleteEl.querySelector('[data-role="error"]') : null;

        if (!error) {
            this.showError(message);
            return;
        }

        error.textContent = String(message || '');
        error.classList.remove('d-none');
    },

    /** Překreslí kalendář, aby barvy a ikony dnů odpovídaly datům. */
    refreshCalendar() {
        if (typeof App !== 'undefined' && typeof App.refreshCalendar === 'function') {
            App.refreshCalendar();
            return;
        }

        if (typeof Calendar !== 'undefined' && typeof Calendar.render === 'function') {
            Calendar.render(Calendar.plan ? Calendar.plan.id : null);
        }
    },

    /* ---------------- chybové hlášky v modalu ---------------- */

    showError(message) {
        if (!this.els.error) {
            return;
        }

        this.els.error.textContent = String(message || '');
        this.els.error.classList.remove('d-none');
    },

    hideError() {
        if (!this.els.error) {
            return;
        }

        this.els.error.textContent = '';
        this.els.error.classList.add('d-none');
    },

    /* ---------------- výběr šablony (vnořený modal) ---------------- */

    /** Postaví vnořený modal #pickTrainingModal a napojí klik na šablonu. */
    initPicker() {
        const wrap = document.createElement('div');
        wrap.className = 'modal fade';
        wrap.id = 'pickTrainingModal';
        wrap.tabIndex = -1;
        wrap.setAttribute('aria-hidden', 'true');
        wrap.innerHTML = DayModal.markupPicker();
        document.body.appendChild(wrap);

        this.pickEl = wrap;
        this.pickModal = new bootstrap.Modal(wrap);
        this.pickList = wrap.querySelector('#pickTrainingList');

        if (this.pickList) {
            this.pickList.addEventListener('click', (e) => this.onPickClick(e));
        }
    },

    /** HTML vnořeného výběru šablony. */
    markupPicker() {
        return [
            '<div class="modal-dialog modal-dialog-centered modal-lg modal-dialog-scrollable">',
            '  <div class="modal-content">',
            '    <div class="modal-header">',
            '      <h5 class="modal-title">Přidat trénink</h5>',
            '      <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavřít"></button>',
            '    </div>',
            '    <div class="modal-body">',
            '      <div class="alert alert-danger d-none" data-role="error" role="alert"></div>',
            '      <div id="pickTrainingList" class="pick-training-list"></div>',
            '    </div>',
            '    <div class="modal-footer">',
            '      <button type="button" class="btn btn-light" data-bs-dismiss="modal">Zavřít</button>',
            '    </div>',
            '  </div>',
            '</div>'
        ].join('');
    },

    /**
     * Otevře výběr šablony – načte šablony i s náhledem položek.
     * Klik na šablonu vloží kopii do otevřeného dne (insertTraining).
     */
    async openPicker() {
        this.init();

        if (!this.pickEl) {
            return;
        }

        if (this.planDayId === null) {
            this.showError('Den se nepodařilo načíst – obnov prosím stránku.');
            return;
        }

        this.hidePickError();
        this.templates = [];
        this.renderPickList([]);
        this.pickModal.show();

        if (this.busyPick) {
            return;
        }

        this.busyPick = true;
        Ui.loading(this.pickList, true);

        try {
            const data = await Api.get('/api/trainings.php');
            this.templates = await this.withTemplateItems(Array.isArray(data) ? data : []);
        } catch (e) {
            this.showPickError('Šablony se nepodařilo načíst: ' + e.message);
        } finally {
            Ui.loading(this.pickList, false);
            this.busyPick = false;
        }

        this.renderPickList(this.templates);
    },

    /**
     * Ke každé šabloně dotáhne položky (pro náhled složení).
     * Selhání jednoho requestu náhled jen vynechá, zbytek se zobrazí.
     */
    async withTemplateItems(templates) {
        return Promise.all(templates.map(async (training) => {
            try {
                const items = await Api.get('/api/training_items.php', { training_id: training.id });

                return Object.assign({}, training, { items: Array.isArray(items) ? items : [] });
            } catch (e) {
                return Object.assign({}, training, { items: [] });
            }
        }));
    },

    /** Vykreslí karty šablon (nebo prázdný stav). */
    renderPickList(templates) {
        if (!this.pickList) {
            return;
        }

        const list = this.pickList;
        list.textContent = '';

        if (!templates.length) {
            const empty = document.createElement('p');
            empty.className = 'text-muted small text-center py-3 mb-0';
            empty.textContent = 'Zatím žádné šablony – vytvoř je v knihovně.';
            list.appendChild(empty);

            return;
        }

        const frag = document.createDocumentFragment();
        templates.forEach((training) => frag.appendChild(this.buildPickCard(training)));
        list.appendChild(frag);
    },

    /** Karta šablony ve výběru: název, popis a náhled položek (max 5 + „…“). */
    buildPickCard(training) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'pick-training-card';
        card.dataset.action = 'pick';
        card.dataset.id = String(training.id);
        card.title = 'Vložit šablonu do tohoto dne';

        const name = document.createElement('span');
        name.className = 'pick-training-name';
        name.textContent = training.name;
        card.appendChild(name);

        if (training.description) {
            const desc = document.createElement('span');
            desc.className = 'pick-training-desc';
            desc.textContent = training.description;
            card.appendChild(desc);
        }

        const items = Array.isArray(training.items) ? training.items : [];

        if (items.length) {
            const preview = document.createElement('span');
            preview.className = 'pick-training-items';

            items.slice(0, this.MAX_PREVIEW_ITEMS).forEach((item) => {
                preview.appendChild(this.buildPreviewItem(item));
            });

            if (items.length > this.MAX_PREVIEW_ITEMS) {
                const more = document.createElement('span');
                more.className = 'pick-training-more';
                more.textContent = '…';
                preview.appendChild(more);
            }

            card.appendChild(preview);
        }

        const count = document.createElement('span');
        count.className = 'pick-training-count';
        count.textContent = this.itemsCountText(items.length);
        card.appendChild(count);

        return card;
    },

    /** Jeden řádek náhledu: ikona sportu, název, vzdálenost · čas. */
    buildPreviewItem(item) {
        const row = document.createElement('span');
        row.className = 'pick-training-item';

        const icon = document.createElement('i');
        icon.className = 'bi ' + (item.sport_icon || 'bi-dot');
        icon.setAttribute('aria-hidden', 'true');

        const name = document.createElement('span');
        name.textContent = item.name || item.sport_name || 'Položka';

        row.append(icon, name);

        const meta = this.itemMeta(item);

        if (meta) {
            const metaEl = document.createElement('span');
            metaEl.className = 'pick-training-item-meta';
            metaEl.textContent = meta;
            row.appendChild(metaEl);
        }

        return row;
    },

    /** 0 -> „0 položek“, 1 -> „1 položka“, 3 -> „3 položky“, 7 -> „7 položek“. */
    itemsCountText(count) {
        const n = Number(count) || 0;

        if (n === 1) {
            return '1 položka';
        }

        return (n >= 2 && n <= 4) ? n + ' položky' : n + ' položek';
    },

    /** Klik na šablonu ve výběru = vložení kopie do dne. */
    onPickClick(e) {
        const card = e.target.closest('[data-action="pick"]');

        if (!card || card.disabled) {
            return;
        }

        const id = Number(card.dataset.id);
        const training = this.templates.find((t) => Number(t.id) === id);

        if (training) {
            this.insertTraining(training);
        }
    },

    /** POST /api/day_trainings.php – vloží kopii šablony do otevřeného dne. */
    async insertTraining(training) {
        if (this.busyInsert || this.planDayId === null) {
            return;
        }

        const dayId = this.planDayId;
        const buttons = this.pickList
            ? Array.from(this.pickList.querySelectorAll('[data-action="pick"]'))
            : [];

        this.busyInsert = true;
        this.hidePickError();
        buttons.forEach((btn) => { btn.disabled = true; });

        try {
            await Api.post('/api/day_trainings.php', {
                plan_day_id: dayId,
                training_id: training.id
            });

            Ui.toast('Trénink „' + training.name + '“ vložen.');
            this.pickModal.hide();
            await this.loadTrainings();
            this.refreshCalendar();
        } catch (e) {
            this.showPickError(e.message);
        } finally {
            this.busyInsert = false;
            buttons.forEach((btn) => {
                if (btn.isConnected) {
                    btn.disabled = false;
                }
            });
        }
    },

    showPickError(message) {
        const error = this.pickEl ? this.pickEl.querySelector('[data-role="error"]') : null;

        if (!error) {
            return;
        }

        error.textContent = String(message || '');
        error.classList.remove('d-none');
    },

    hidePickError() {
        const error = this.pickEl ? this.pickEl.querySelector('[data-role="error"]') : null;

        if (!error) {
            return;
        }

        error.textContent = '';
        error.classList.add('d-none');
    },

    /* ---------------- editace tréninku (vnořený modal) ---------------- */

    /** Postaví vnořený modal #editDayTrainingModal a napojí submit. */
    initEdit() {
        const wrap = document.createElement('div');
        wrap.className = 'modal fade';
        wrap.id = 'editDayTrainingModal';
        wrap.tabIndex = -1;
        wrap.setAttribute('aria-hidden', 'true');
        wrap.innerHTML = DayModal.markupEdit();
        document.body.appendChild(wrap);

        this.editEl = wrap;
        this.editModal = new bootstrap.Modal(wrap);
        this.editForm = wrap.querySelector('form');

        this.editForm.addEventListener('submit', (e) => {
            e.preventDefault();
            this.saveEdit(this.editScope);
        });

        // klik na tlačítko určuje rozsah („jen tento“ / „celá řada“);
        // click na type=submit proběhne dřív než submit, takže scope je připravený
        this.editForm.addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-action]');

            if (!btn) {
                return;
            }

            if (btn.dataset.action === 'gpx-delete') {
                e.preventDefault();
                this.deleteGpx(btn.dataset.fileId, btn);
                return;
            }

            if (btn.dataset.action === 'save-series') {
                this.editScope = 'series';
            } else if (btn.dataset.action === 'save-one') {
                this.editScope = 'one';
            }
        });
    },

    /** HTML modalu pro úpravu tréninku (hodnoty položek, ne skladba). */
    markupEdit() {
        return [
            '<div class="modal-dialog modal-dialog-centered modal-lg modal-dialog-scrollable">',
            '  <div class="modal-content">',
            '    <form class="needs-validation" novalidate>',
            '      <div class="modal-header">',
            '        <h5 class="modal-title">Upravit trénink</h5>',
            '        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavřít"></button>',
            '      </div>',
            '      <div class="modal-body">',
            '        <div class="mb-3">',
            '          <label class="form-label" for="dayTrainingName">Název</label>',
            '          <input type="text" class="form-control" id="dayTrainingName" name="name" maxlength="100" required>',
            '          <div class="invalid-feedback">Zadej název tréninku (max. 100 znaků).</div>',
            '        </div>',
            '        <p class="form-text">Položky se nedají přidávat ani odebírat – uprav jen jejich hodnoty.</p>',
            '        <div id="dayTrainingEditItems"></div>',
            '        <div class="day-gpx" data-role="gpx"></div>',
            '        <div class="alert alert-danger d-none mt-2 mb-0 py-2" data-role="gpx-error" role="alert"></div>',
            '        <p class="form-text mb-0 d-none" data-role="series-note"></p>',
            '        <div class="alert alert-danger d-none mt-3 mb-0" data-role="error" role="alert"></div>',
            '      </div>',
            '      <div class="modal-footer">',
            '        <button type="button" class="btn btn-light me-auto" data-bs-dismiss="modal">Zrušit</button>',
            '        <button type="submit" class="btn btn-primary" data-action="save-one">Uložit</button>',
            '        <button type="submit" class="btn btn-outline-primary d-none" data-action="save-series">',
            '          <i class="bi bi-collection"></i> Změnit v celé řadě',
            '        </button>',
            '      </div>',
            '    </form>',
            '  </div>',
            '</div>'
        ].join('');
    },

    /** Cache polí editačního formuláře. */
    editFields() {
        return {
            name: this.editEl.querySelector('[name="name"]'),
            items: this.editEl.querySelector('#dayTrainingEditItems'),
            error: this.editEl.querySelector('[data-role="error"]'),
            submit: this.editEl.querySelector('[data-action="save-one"]'),
            saveOne: this.editEl.querySelector('[data-action="save-one"]'),
            saveSeries: this.editEl.querySelector('[data-action="save-series"]'),
            seriesNote: this.editEl.querySelector('[data-role="series-note"]'),
            gpx: this.editEl.querySelector('[data-role="gpx"]'),
            gpxError: this.editEl.querySelector('[data-role="gpx-error"]'),
            title: this.editEl.querySelector('.modal-title')
        };
    },

    /** Otevře editaci konkrétního tréninku (položky se jen předvyplní). */
    openEdit(training) {
        this.init();

        if (!this.editEl) {
            return;
        }

        const f = this.editFields();
        const inSeries = Boolean(training.series_id);

        this.editTraining = training;
        this.editScope = 'one';
        f.title.textContent = 'Upravit trénink';
        f.name.value = training.name;
        f.error.classList.add('d-none');
        f.error.textContent = '';

        // mimo řadu jediné „Uložit“, v řadě volba „jen tento“ / „celá řada“
        f.saveOne.textContent = inSeries ? 'Změnit jen tento' : 'Uložit';

        if (f.saveSeries) {
            f.saveSeries.classList.toggle('d-none', !inSeries);
        }

        if (f.seriesNote) {
            f.seriesNote.classList.toggle('d-none', !inSeries);
            f.seriesNote.textContent = inSeries
                ? 'Trénink je součástí řady (pozice ' + (training.series_position || 1)
                    + '/' + (training.series_length || '?') + '). „Změnit v celé řadě“ přepíše'
                    + ' název i hodnoty položek všem členům řady, i ručně upraveným.'
                : '';
        }

        this.renderEditItems(training);
        this.renderGpx(training);
        this.hideGpxError();
        this.editForm.classList.remove('was-validated');
        this.editModal.show();
    },

    /** Vykreslí editační řádky položek (bez možnosti přidat/odebrat). */
    renderEditItems(training) {
        const f = this.editFields();

        if (!f.items) {
            return;
        }

        f.items.textContent = '';

        const items = Array.isArray(training.items) ? training.items : [];

        if (!items.length) {
            const empty = document.createElement('p');
            empty.className = 'text-muted small mb-0';
            empty.textContent = 'Trénink nemá žádné položky.';
            f.items.appendChild(empty);

            return;
        }

        items.forEach((item) => f.items.appendChild(this.buildEditItem(item)));
    },

    /** Jeden editační blok položky: název, vzdálenost, čas, poznámka. */
    buildEditItem(item) {
        const box = document.createElement('div');
        box.className = 'day-edit-item';
        box.dataset.itemId = String(item.id);

        const head = document.createElement('div');
        head.className = 'day-edit-item-head small text-muted';

        const icon = document.createElement('i');
        icon.className = 'bi ' + (item.sport_icon || 'bi-dot');

        head.append(icon, document.createTextNode(' ' + (item.sport_name || 'Položka')));

        const grid = document.createElement('div');
        grid.className = 'row g-2';

        grid.append(
            this.editField('name', 'Název', 'text', item.name || '', '', 'col-12'),
            this.editField('distance_m', 'Vzdálenost (m)', 'number', item.distance_m, '0', 'col-12 col-sm-4'),
            this.editField('time_s', 'Čas', 'text', item.time_s ? this.formatTime(item.time_s) : '', 'mm:ss', 'col-6 col-sm-4'),
            this.editField('note', 'Poznámka', 'text', item.note || '', '', 'col-6 col-sm-4')
        );

        box.append(head, grid);

        return box;
    },

    /** Popisek + input pro jedno pole editačního řádku. */
    editField(field, label, type, value, placeholder, colClass) {
        const col = document.createElement('div');
        col.className = colClass;

        const labelEl = document.createElement('label');
        labelEl.className = 'form-label';
        labelEl.textContent = label;

        const input = document.createElement('input');
        input.type = type;
        input.className = 'form-control form-control-sm';
        input.setAttribute('data-field', field);
        input.value = (value === null || value === undefined) ? '' : String(value);

        if (placeholder) {
            input.placeholder = placeholder;
        }

        if (field === 'name' || field === 'note') {
            input.maxLength = field === 'name' ? 100 : 255;
        }

        if (field === 'distance_m') {
            input.min = '0';
            input.step = '1';
        }

        col.append(labelEl, input);

        return col;
    },
    /* ---------------- GPX v editaci tréninku (fáze 15) ---------------- */

    /**
     * Sekce GPX v editaci: seznam nahraných souborů (Stáhnout / Smazat),
     * nebo dropzone pro nahrání nového.
     */
    renderGpx(training) {
        const f = this.editFields();

        if (!f.gpx) {
            return;
        }

        this.destroyDropzone();
        f.gpx.textContent = '';

        const title = document.createElement('h6');
        title.className = 'day-gpx-title';
        title.textContent = 'GPX';
        f.gpx.appendChild(title);

        const files = Array.isArray(training.files) ? training.files : [];

        if (files.length) {
            files.forEach((file) => f.gpx.appendChild(this.gpxFileRow(file)));

            const hint = document.createElement('p');
            hint.className = 'form-text mb-0 mt-2';
            hint.textContent = 'Nahraný soubor můžeš stáhnout nebo smazat.';
            f.gpx.appendChild(hint);

            return;
        }

        const dropzone = this.gpxDropzone();
        f.gpx.appendChild(dropzone);
        this.initDropzone(dropzone);
    },

    /** Řádek nahraného GPX: ikona, název, velikost, Stáhnout, Smazat. */
    gpxFileRow(file) {
        const row = document.createElement('div');
        row.className = 'day-gpx-file';
        row.dataset.fileId = String(file.id);

        const name = document.createElement('span');
        name.className = 'day-gpx-name';
        name.textContent = file.filename;
        name.title = file.filename;

        const size = document.createElement('span');
        size.className = 'day-gpx-size text-muted small';
        size.textContent = this.formatSize(file.size);

        const download = document.createElement('a');
        download.className = 'btn btn-sm btn-light day-gpx-download';
        download.href = (Api.base || '') + '/api/upload_gpx.php?file_id=' + file.id;
        download.dataset.action = 'gpx-download';
        download.setAttribute('download', '');
        download.title = 'Stáhnout GPX';
        download.append(this.icon('bi-download'), document.createTextNode(' Stáhnout'));

        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'btn btn-sm btn-light text-danger day-gpx-delete';
        remove.dataset.action = 'gpx-delete';
        remove.dataset.fileId = String(file.id);
        remove.title = 'Smazat GPX';
        remove.append(this.icon('bi-trash'), document.createTextNode(' Smazat'));

        row.append(this.icon('bi-paperclip'), name, size, download, remove);

        return row;
    },

    /** Plocha dropzone (Dropzone si ji v initDropzone převezme). */
    gpxDropzone() {
        const el = document.createElement('div');
        el.className = 'day-gpx-dropzone';
        el.id = 'dayTrainingGpxDropzone';
        el.dataset.role = 'gpx-dropzone';
        el.textContent = 'Přetáhni GPX sem';

        return el;
    },

    /**
     * Zapne Dropzone (max 1 soubor, jen .gpx). Když knihovna načtená není,
     * použije se skrytý file input se stejnou funkcí.
     */
    initDropzone(el) {
        this.gpxRetried = false;
        // Nahrát soubor jde až ve chvíli, kdy je k dispozici CSRF token –
        // jinak server request odmítne (403 „Neplatný CSRF token“).
        this.csrfReady = this.ensureCsrf();

        if (typeof Dropzone === 'undefined' || typeof Dropzone !== 'function') {
            this.initFallbackInput(el);
            return;
        }

        // Dropzone jinak sám „adoptuje“ každý element s class="dropzone"
        Dropzone.autoDiscover = false;

        try {
            this.dropzone = new Dropzone(el, {
                url: (Api.base || '') + '/api/upload_gpx.php',
                maxFiles: 1,
                maxFilesize: this.GPX_MAX_MB,
                acceptedFiles: '.gpx',
                autoProcessQueue: false,
                addRemoveLinks: false,
                dictDefaultMessage: 'Přetáhni GPX sem',
                dictInvalidFileType: 'Nahrát lze jen GPX soubor (.gpx).',
                dictFileTooBig: 'Soubor je příliš velký (max ' + this.GPX_MAX_MB + ' MB).',
                dictMaxFilesExceeded: 'Nahrát lze jen jeden GPX soubor najednou.',
                headers: { 'X-CSRF-Token': Api.csrf || '' }
            });
        } catch (e) {
            this.initFallbackInput(el);
            return;
        }

        // Odeslání se spustí až s CSRF tokenem (tomu se v prohlížeči řídí fronta)
        this.dropzone.on('addedfile', () => {
            this.hideGpxError();
            this.gpxRetried = false;

            (this.csrfReady || this.ensureCsrf())
                .then((token) => (token ? token : this.ensureCsrf(true)))
                .then((token) => {
                    if (!this.dropzone) {
                        return;
                    }

                    if (!token) {
                        // bez tokenu nemá cenu request posílat, server by ho odmítl
                        this.showGpxError('Nepodařilo se ověřit relaci. Obnov stránku a zkus to znovu.');
                        this.dropzone.removeAllFiles(true);
                        return;
                    }

                    this.gpxToken = token;

                    if (this.dropzone.getQueuedFiles().length > 0) {
                        this.dropzone.processQueue();
                    }
                });
        });

        this.dropzone.on('sending', (file, xhr, formData) => {
            const token = this.gpxToken || Api.csrf || '';

            xhr.setRequestHeader('X-CSRF-Token', token);
            formData.append('csrf_token', token);
            formData.append('day_training_id', String(this.editTraining ? this.editTraining.id : ''));
        });

        this.dropzone.on('success', (file, response) => this.onGpxUploaded(response));

        this.dropzone.on('error', (file, message, xhr) => {
            const status = xhr && typeof xhr.status === 'number' ? xhr.status : 0;
            // 403 = server odmítl token; chybějící token u serverové odpovědi taky
            const csrfProblem = status === 403 || (status >= 400 && !Api.csrf);

            // Neplatný CSRF token (vypršelá relace, request bez tokenu): nahrát
            // znovu vlastním requestem s čerstvým tokenem – mimo frontu Dropzone,
            // která drží jen 1 soubor a po chybě by hlásila „jen jeden soubor“.
            if (csrfProblem && file && !this.gpxRetried) {
                this.gpxRetried = true;
                this.hideGpxError();
                this.removeDropzoneFile(file);

                this.postGpx(file)
                    .then((result) => {
                        if (!result.ok) {
                            this.showGpxError(result.error);
                            return null;
                        }

                        return this.onGpxUploaded({ ok: true, data: { file: result.file } });
                    })
                    .catch((e) => this.showGpxError(e.message));

                return;
            }

            this.showGpxError(this.gpxErrorMessage(message, status));

            // ať jde nahrát jiný soubor (maxFiles: 1 by jinak držel ten chybný)
            this.removeDropzoneFile(file);
        });
    },

    /** Odebere soubor z fronty Dropzone (když tam ještě je). */
    removeDropzoneFile(file) {
        try {
            if (this.dropzone && file) {
                this.dropzone.removeFile(file);
            }
        } catch (e) {
            // soubor už ve frontě není
        }
    },

    /** Náhrada Dropzone: skrytý file input + klik na plochu. */
    initFallbackInput(el) {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.gpx';
        input.className = 'd-none';
        input.dataset.role = 'gpx-input';

        input.addEventListener('change', () => {
            const file = input.files && input.files[0];

            if (file) {
                this.uploadGpx(file);
            }

            input.value = '';
        });

        el.appendChild(input);
        el.addEventListener('click', () => input.click());
    },

    /**
     * CSRF token pro nahrání souboru.
     * @param {boolean} force true = token se má načíst znovu (např. po 403)
     * @returns {Promise<string|null>}
     */
    ensureCsrf(force) {
        if (force) {
            Api.csrf = null;
        }

        if (Api.csrf) {
            return Promise.resolve(Api.csrf);
        }

        return Api.init().catch(() => null);
    },

    /** Zruší předchozí Dropzone, aby nezůstaly navěšené handlery. */
    destroyDropzone() {
        if (this.dropzone && typeof this.dropzone.destroy === 'function') {
            try {
                this.dropzone.destroy();
            } catch (e) {
                // element už je pryč – není co řešit
            }
        }

        this.dropzone = null;
    },

    /**
     * Chybová hláška z Dropzone – buď text (chyba klienta), nebo odpověď serveru.
     * @param {*} message string / objekt s xhr / xhr
     * @param {number} status HTTP status (0 = síťová chyba nebo chyba klienta)
     */
    gpxErrorMessage(message, status) {
        if (typeof message === 'string' && message !== '') {
            return message;
        }

        const code = typeof status === 'number' && status > 0 ? status : 0;
        const xhr = message && message.xhr ? message.xhr : message;
        const raw = xhr && typeof xhr.responseText === 'string' ? xhr.responseText : '';

        if (raw) {
            try {
                const json = JSON.parse(raw);

                if (json && json.error) {
                    return String(json.error);
                }
            } catch (e) {
                // nečitelná odpověď -> hláška podle statusu
            }
        }

        if (code === 413) {
            return 'Soubor je pro server příliš velký.';
        }

        if (code === 0) {
            return 'Server neodpovídá, zkontroluj připojení.';
        }

        return 'Nahrání GPX selhalo.';
    },

    /** Zpracuje odpověď API po nahrání (Dropzone vrací JSON jako string). */
    async onGpxUploaded(response) {
        let data = null;

        try {
            const json = typeof response === 'string' ? JSON.parse(response) : response;

            data = json && json.ok === true ? json.data : null;
        } catch (e) {
            data = null;
        }

        const file = data && data.file ? data.file : null;

        if (!file) {
            this.showGpxError('Nahrání GPX selhalo.');
            return;
        }

        Ui.toast('GPX „' + file.filename + '“ nahráno.');
        await this.reloadAfterGpx();
    },

    /**
     * Nahrání přes FormData (bez Dropzone, nebo jako náhradní cesta).
     * Když server odmítne CSRF token (403), jedenkrát se obnoví a pošle znovu.
     */
    async uploadGpx(file) {
        if (!file) {
            return;
        }

        if (!/\.gpx$/i.test(String(file.name || ''))) {
            this.showGpxError('Nahrát lze jen GPX soubor (.gpx).');
            return;
        }

        try {
            const result = await this.postGpx(file);

            if (!result.ok) {
                throw new Error(result.error);
            }

            const saved = result.file;
            Ui.toast('GPX „' + (saved ? saved.filename : file.name) + '“ nahráno.');
            await this.reloadAfterGpx();
        } catch (e) {
            this.showGpxError(e.message);
        }
    },

    /**
     * Odešle soubor na /api/upload_gpx.php a vrátí výsledek.
     * @returns {Promise<{ok: boolean, error: string, file: object|null}>}
     */
    async postGpx(file) {
        let error = 'Nahrání GPX selhalo.';

        for (let attempt = 0; attempt < 2; attempt += 1) {
            const token = await this.ensureCsrf(attempt > 0);

            if (!token) {
                return {
                    ok: false,
                    error: 'Nepodařilo se ověřit relaci. Obnov stránku a zkus to znovu.',
                    file: null
                };
            }

            const form = new FormData();

            form.append('file', file);
            form.append('day_training_id', String(this.editTraining ? this.editTraining.id : ''));
            form.append('csrf_token', token);

            let res;

            try {
                res = await fetch((Api.base || '') + '/api/upload_gpx.php', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: { 'X-CSRF-Token': token },
                    body: form
                });
            } catch (e) {
                return { ok: false, error: 'Server neodpovídá, zkontroluj připojení.', file: null };
            }

            const raw = await res.text();
            let json = null;

            try {
                json = JSON.parse(raw);
            } catch (e) {
                json = null;
            }

            if (json && json.ok === true) {
                return {
                    ok: true,
                    error: '',
                    file: json.data && json.data.file ? json.data.file : null
                };
            }

            error = json && json.error ? String(json.error) : 'Nahrání GPX selhalo.';

            // 403 = neplatný CSRF token -> obnovit token a zkusit to znovu
            if (res.status !== 403) {
                return { ok: false, error, file: null };
            }
        }

        return { ok: false, error, file: null };
    },

    /** Po změně souborů obnoví karty dne i sekci GPX v otevřené editaci. */
    async reloadAfterGpx() {
        const id = this.editTraining ? Number(this.editTraining.id) : null;

        await this.loadTrainings();

        const training = id ? this.trainingById(id) : null;

        if (training) {
            this.editTraining = training;
            this.renderGpx(training);
        }

        this.refreshCalendar();
    },

    /** Smazání GPX (soubor z disku i z DB) s potvrzením. */
    async deleteGpx(fileId, button) {
        const id = Number(fileId);

        if (!id || this.busyGpx) {
            return;
        }

        const ok = await Ui.confirm('Smazat GPX soubor?', 'Smazat');

        if (!ok) {
            return;
        }

        this.busyGpx = true;

        if (button) {
            button.disabled = true;
        }

        try {
            try {
                await Api.delete('/api/upload_gpx.php?file_id=' + id);
            } catch (e) {
                // Neplatný CSRF token (např. po delší pauze) -> obnovit a zkusit znovu
                if (e.status !== 403 || !/csrf/i.test(String(e.message || ''))) {
                    throw e;
                }

                await this.ensureCsrf(true);
                await Api.delete('/api/upload_gpx.php?file_id=' + id);
            }

            Ui.toast('GPX smazáno.');
            this.hideGpxError();
        } catch (e) {
            this.busyGpx = false;
            this.showGpxError('Smazání GPX selhalo: ' + e.message);

            if (button && button.isConnected) {
                button.disabled = false;
            }

            return;
        }

        this.busyGpx = false;
        await this.reloadAfterGpx();
    },

    /** Chyba sekce GPX v editaci (hlavní hláška modalu zůstává pro jiné chyby). */
    showGpxError(message) {
        const error = this.editFields().gpxError;

        if (!error) {
            this.showError(message);
            return;
        }

        error.textContent = String(message || '');
        error.classList.remove('d-none');
    },

    hideGpxError() {
        const error = this.editFields().gpxError;

        if (!error) {
            return;
        }

        error.textContent = '';
        error.classList.add('d-none');
    },

    /** Bajty -> „512 B“ / „1,2 kB“ / „3,4 MB“. */
    formatSize(bytes) {
        const num = Number(bytes);

        if (!isFinite(num) || num <= 0) {
            return '';
        }

        if (num < 1024) {
            return Math.round(num) + ' B';
        }

        const kb = num / 1024;

        if (kb < 1024) {
            return (Math.round(kb * 10) / 10).toLocaleString('cs-CZ') + ' kB';
        }

        return (Math.round((kb / 1024) * 10) / 10).toLocaleString('cs-CZ') + ' MB';
    },


    /**
     * Přečte editační řádky do pole items pro PUT ?action=items.
     * @returns {Array|null} null = neplatný čas (řádek se označí jako invalid)
     */
    collectEditItems() {
        const rows = Array.from(this.editEl.querySelectorAll('.day-edit-item'));
        const items = [];
        let timeOk = true;

        rows.forEach((row) => {
            const name = row.querySelector('[data-field="name"]');
            const distance = row.querySelector('[data-field="distance_m"]');
            const time = row.querySelector('[data-field="time_s"]');
            const note = row.querySelector('[data-field="note"]');

            const parsed = this.parseTime(time.value);
            time.classList.toggle('is-invalid', !parsed.ok);

            if (!parsed.ok) {
                timeOk = false;
            }

            const nameValue = name.value.trim();
            const noteValue = note.value.trim();

            items.push({
                id: Number(row.dataset.itemId),
                name: nameValue === '' ? null : nameValue,
                distance_m: distance.value === '' ? null : Number(distance.value),
                time_s: parsed.value,
                note: noteValue === '' ? null : noteValue
            });
        });

        return timeOk ? items : null;
    },

    /**
     * Uloží hodnoty položek (PUT ?action=items) a název (PUT ?id=N).
     * Skladba položek se nemění – API ani neumožňuje přidání/odebrání.
     *
     * @param {string} scope 'one' = jen tento den, 'series' = celá řada
     */
    async saveEdit(scope = 'one') {
        if (this.busyEdit || !this.editTraining) {
            return;
        }

        const f = this.editFields();
        this.editForm.classList.add('was-validated');

        if (!this.editForm.checkValidity()) {
            return;
        }

        const items = this.collectEditItems();

        if (items === null) {
            return;
        }

        const name = f.name.value.trim();

        if (name === '') {
            return;
        }

        // hromadná editace má vlastní endpoint a vlastní potvrzení
        if (scope === 'series' && this.editTraining.series_id) {
            await this.saveEditSeries(name, items);
            return;
        }

        this.busyEdit = true;
        f.submit.disabled = true;
        f.error.classList.add('d-none');

        try {
            // prázdné pole items API odmítá (400), proto se posílá jen když něco je
            if (items.length) {
                await Api.put(
                    '/api/day_trainings.php?id=' + this.editTraining.id + '&action=items',
                    { items: items }
                );
            }

            const updated = await Api.put('/api/day_trainings.php?id=' + this.editTraining.id, { name: name });

            if (updated && updated.id) {
                const index = this.trainings.findIndex((t) => t.id === updated.id);

                if (index !== -1) {
                    this.trainings[index] = updated;
                }
            }

            Ui.toast('Trénink upraven.');
            this.editModal.hide();
            this.renderTrainings();
            this.refreshCalendar();
        } catch (e) {
            f.error.textContent = e.message;
            f.error.classList.remove('d-none');
        } finally {
            this.busyEdit = false;
            f.submit.disabled = false;

            if (f.saveSeries) {
                f.saveSeries.disabled = false;
            }
        }
    },

    /**
     * Hromadná editace řady (PUT /api/day_training_series.php?action=series).
     * Přepíše název i hodnoty položek všem aktivním členům řady – i těm ručně
     * upraveným – proto se před odesláním ptáme (Ui.confirm).
     *
     * @param {string} name název z formuláře
     * @param {Array} items hodnoty položek z formuláře
     */
    async saveEditSeries(name, items) {
        const training = this.editTraining;
        const f = this.editFields();

        if (typeof SeriesModal === 'undefined' || typeof SeriesModal.update !== 'function') {
            f.error.textContent = 'Hromadná editace není dostupná – obnov prosím stránku.';
            f.error.classList.remove('d-none');

            return;
        }

        const ok = await Ui.confirm(
            'Přepíše i ručně upravené. Pokračovat?',
            'Změnit v celé řadě'
        );

        if (!ok) {
            return;
        }

        const payload = { name: name };

        // prázdné pole items API odmítá (400), posílá se jen když něco je
        if (items.length) {
            payload.items = items;
        }

        this.busyEdit = true;
        f.submit.disabled = true;

        if (f.saveSeries) {
            f.saveSeries.disabled = true;
        }

        f.error.classList.add('d-none');

        try {
            const data = await SeriesModal.update(training.series_id, payload);
            const affected = data && data.affected ? data.affected : null;

            Ui.toast('Řada upravena' + (affected ? ' (' + affected + ' tréninků).' : '.'));
            this.editModal.hide();
            await this.loadTrainings();
            this.refreshCalendar();
        } catch (e) {
            f.error.textContent = e.message;
            f.error.classList.remove('d-none');
        } finally {
            this.busyEdit = false;

            if (f.submit.isConnected) {
                f.submit.disabled = false;

                if (f.saveSeries) {
                    f.saveSeries.disabled = false;
                }
            }
        }
    },

    /** 3900 -> "1:05:00", 330 -> "05:30" (stejné jako UnitModal). */
    formatTime(seconds) {
        const total = Math.max(0, Math.floor(Number(seconds) || 0));
        const pad = (n) => String(n).padStart(2, '0');
        const h = Math.floor(total / 3600);
        const m = Math.floor((total % 3600) / 60);
        const s = total % 60;

        return h > 0 ? h + ':' + pad(m) + ':' + pad(s) : pad(m) + ':' + pad(s);
    },

    /**
     * "mm:ss" / "hh:mm:ss" -> sekundy (prázdné = null).
     * @returns {{ok: boolean, value: (number|null)}}
     */
    parseTime(text) {
        const raw = String(text === null || text === undefined ? '' : text).trim();

        if (raw === '') {
            return { ok: true, value: null };
        }

        const parts = raw.split(':');

        if (parts.length < 2 || parts.length > 3) {
            return { ok: false, value: null };
        }

        const trimmed = parts.map((part) => part.trim());

        if (!trimmed.every((part) => /^\d{1,3}$/.test(part))) {
            return { ok: false, value: null };
        }

        const nums = trimmed.map((part) => Number(part));

        if (nums.length === 2) {
            if (nums[1] > 59) {
                return { ok: false, value: null };
            }

            return { ok: true, value: nums[0] * 60 + nums[1] };
        }

        if (nums[1] > 59 || nums[2] > 59) {
            return { ok: false, value: null };
        }

        return { ok: true, value: nums[0] * 3600 + nums[1] * 60 + nums[2] };
    }
};


