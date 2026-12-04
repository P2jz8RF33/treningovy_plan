/**
 * SportModal – správa číselníku sportů (nový, upravit, smazat).
 *
 * Markup se vytváří až při prvním použití (stejně jako UnitModal / PlanModal),
 * aby zůstalo index.php čitelné. Na jednom místě je seznam sportů
 * (GET /api/sport_types.php) a inline formulář:
 *   - „Nový sport“   -> POST /api/sport_types.php
 *   - ✏️ na řádku    -> PUT ?id=N
 *   - 🗑️ na řádku    -> DELETE ?id=N (Ui.confirm; sport, který používá některá
 *                        jednotka, server odmítne 409 a modal to vypíše)
 *
 * Po každé změně se seznam načte znovu a obnoví se i místa, která číselník
 * zobrazují: filtr v knihovně (Library.reloadAfterSportChange), cache ikon
 * v kalendáři (Calendar.resetSports) a překreslení kalendáře/agendy.
 */
const SportModal = {
    el: null,
    form: null,
    modal: null,
    initialized: false,
    saving: false,

    /** Id upravovaného sportu (null = formulář zakládá nový). */
    editId: null,

    /** Naposledy načtený číselník. */
    sports: [],

    /** Cache prvků modalu (plní init). */
    els: {},

    /** Vytvoří markup modalu a napojí eventy. */
    init() {
        if (this.initialized) {
            return;
        }

        const wrap = document.createElement('div');
        wrap.className = 'modal fade';
        wrap.id = 'sportModal';
        wrap.tabIndex = -1;
        wrap.setAttribute('aria-hidden', 'true');
        wrap.innerHTML = SportModal.markup();
        document.body.appendChild(wrap);

        this.el = wrap;
        this.form = wrap.querySelector('form');
        this.modal = new bootstrap.Modal(wrap);

        this.els = {
            list: wrap.querySelector('[data-role="list"]'),
            count: wrap.querySelector('[data-role="count"]'),
            formWrap: wrap.querySelector('[data-role="form-wrap"]'),
            formTitle: wrap.querySelector('[data-role="form-title"]'),
            error: wrap.querySelector('[data-role="error"]'),
            iconPreview: wrap.querySelector('[data-role="icon-preview"] i'),
            submit: wrap.querySelector('[type="submit"]')
        };

        this.form.addEventListener('submit', (e) => {
            e.preventDefault();
            this.save();
        });

        const newBtn = wrap.querySelector('[data-action="new"]');
        if (newBtn) {
            newBtn.addEventListener('click', () => this.startCreate());
        }

        const cancelBtn = wrap.querySelector('[data-action="cancel-form"]');
        if (cancelBtn) {
            cancelBtn.addEventListener('click', () => this.cancelForm());
        }

        if (this.els.list) {
            this.els.list.addEventListener('click', (e) => this.onListClick(e));
        }

        const iconInput = wrap.querySelector('[name="icon"]');
        if (iconInput) {
            iconInput.addEventListener('input', () => this.previewIcon());
        }

        // po zavření necháme formulář skrytý (příště se otevře rovnou seznam)
        wrap.addEventListener('hidden.bs.modal', () => {
            this.editId = null;
            this.saving = false;
            this.showForm(false);
            this.showError('');
        });

        this.initialized = true;
    },

    /** HTML modalu. */
    markup() {
        return [
            '<div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">',
            '  <div class="modal-content">',
            '    <div class="modal-header">',
            '      <h5 class="modal-title">Správa sportů</h5>',
            '      <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavřít"></button>',
            '    </div>',
            '    <div class="modal-body">',
            '      <div class="alert alert-danger d-none" data-role="error" role="alert"></div>',
            '',
            '      <div class="sport-form d-none" data-role="form-wrap">',
            '        <form class="needs-validation" novalidate>',
            '          <div class="small fw-semibold mb-2" data-role="form-title">Nový sport</div>',
            '          <div class="row g-2">',
            '            <div class="col-6">',
            '              <label class="form-label" for="sportCode">Kód</label>',
            '              <input type="text" class="form-control" id="sportCode" name="code"',
            '                     maxlength="30" pattern="[a-z0-9_-]+" required>',
            '              <div class="invalid-feedback">Malá písmena, číslice, pomlčka, podtržítko (max. 30).</div>',
            '            </div>',
            '            <div class="col-6">',
            '              <label class="form-label" for="sportName">Název</label>',
            '              <input type="text" class="form-control" id="sportName" name="name"',
            '                     maxlength="50" required>',
            '              <div class="invalid-feedback">Zadej název sportu (max. 50 znaků).</div>',
            '            </div>',
            '            <div class="col-7">',
            '              <label class="form-label" for="sportIcon">Ikona (Bootstrap Icons)</label>',
            '              <div class="input-group has-validation">',
            '                <span class="input-group-text" data-role="icon-preview"><i class="bi bi-dot"></i></span>',
            '                <input type="text" class="form-control" id="sportIcon" name="icon"',
            '                       maxlength="50" pattern="bi-[a-z0-9-]+" placeholder="bi-bicycle">',
            '                <div class="invalid-feedback">Např. bi-bicycle.</div>',
            '              </div>',
            '            </div>',
            '            <div class="col-5">',
            '              <label class="form-label" for="sportSort">Pořadí</label>',
            '              <input type="number" class="form-control" id="sportSort" name="sort"',
            '                     min="0" step="1" value="0">',
            '            </div>',
            '          </div>',
            '          <div class="d-flex gap-2 mt-3">',
            '            <button type="submit" class="btn btn-sm btn-primary">Uložit</button>',
            '            <button type="button" class="btn btn-sm btn-light" data-action="cancel-form">Zrušit</button>',
            '          </div>',
            '        </form>',
            '      </div>',
            '',
            '      <div class="d-flex align-items-center justify-content-between gap-2 mt-3 mb-2">',
            '        <span class="small fw-semibold">Sporty</span>',
            '        <span class="badge rounded-pill text-bg-light" data-role="count">0</span>',
            '      </div>',
            '      <div data-role="list"></div>',
            '    </div>',
            '    <div class="modal-footer">',
            '      <button type="button" class="btn btn-primary me-auto" data-action="new">',
            '        <i class="bi bi-plus-lg"></i> Nový sport',
            '      </button>',
            '      <button type="button" class="btn btn-light" data-bs-dismiss="modal">Zavřít</button>',
            '    </div>',
            '  </div>',
            '</div>'
        ].join('');
    },

    /** Cache polí formuláře. */
    fields() {
        return {
            code: this.el.querySelector('[name="code"]'),
            name: this.el.querySelector('[name="name"]'),
            icon: this.el.querySelector('[name="icon"]'),
            sort: this.el.querySelector('[name="sort"]'),
            error: this.els.error,
            submit: this.els.submit,
            formTitle: this.els.formTitle
        };
    },

    /** Otevře modal a načte aktuální číselník. */
    async open() {
        this.init();

        this.editId = null;
        this.showForm(false);
        this.showError('');

        this.modal.show();

        await this.load();
    },

    /** GET /api/sport_types.php -> seznam a jeho vykreslení. */
    async load() {
        if (!this.els.list) {
            return;
        }

        Ui.loading(this.els.list, true);

        try {
            const data = await Api.get('/api/sport_types.php');
            this.sports = Array.isArray(data) ? data : [];
        } catch (e) {
            this.sports = [];
            this.showError('Sporty se nepodařilo načíst: ' + e.message);
        } finally {
            Ui.loading(this.els.list, false);
        }

        this.render();
    },

    /** Vykreslí seznam sportů (nebo prázdný stav). */
    render() {
        if (!this.els.list) {
            return;
        }

        this.els.list.textContent = '';

        if (this.els.count) {
            this.els.count.textContent = String(this.sports.length);
        }

        if (!this.sports.length) {
            const hint = document.createElement('p');
            hint.className = 'text-muted small text-center py-3 mb-0';
            hint.textContent = 'Zatím žádné sporty. Přidej první tlačítkem „Nový sport“.';
            this.els.list.appendChild(hint);
            return;
        }

        const frag = document.createDocumentFragment();
        this.sports.forEach((sport) => frag.appendChild(this.buildRow(sport)));
        this.els.list.appendChild(frag);
    },

    /** Řádek se sportem – stejná karta jako v knihovně jednotek. */
    buildRow(sport) {
        const card = document.createElement('div');
        card.className = 'unit-card';
        card.dataset.id = String(sport.id);

        const icon = document.createElement('div');
        icon.className = 'unit-icon';
        if (sport.icon) {
            icon.title = sport.icon;
        }
        const iconEl = document.createElement('i');
        iconEl.className = 'bi ' + (sport.icon || 'bi-dot');
        icon.appendChild(iconEl);

        const body = document.createElement('div');
        body.className = 'unit-body';

        const name = document.createElement('div');
        name.className = 'unit-name';
        name.textContent = sport.name;

        const meta = document.createElement('div');
        meta.className = 'unit-meta';
        const parts = ['kód: ' + sport.code, 'pořadí: ' + sport.sort];
        const units = this.unitsLabel(sport.units_count);
        if (units) {
            parts.push(units);
        }
        meta.textContent = parts.join(' · ');

        body.append(name, meta);

        const actions = document.createElement('div');
        actions.className = 'unit-actions';
        actions.append(
            this.actionButton('edit', 'bi-pencil', 'Upravit sport', 'btn-light'),
            this.actionButton('delete', 'bi-trash', 'Smazat sport', 'btn-light text-danger')
        );

        card.append(icon, body, actions);

        return card;
    },

    /** Pomocná tvorba tlačítka akce na řádku. */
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

    /** Delegovaný click na seznamu sportů – edit / delete. */
    onListClick(e) {
        const btn = e.target.closest('button[data-action]');
        if (!btn || btn.disabled) {
            return;
        }

        const card = btn.closest('.unit-card');
        if (!card) {
            return;
        }

        const id = Number(card.dataset.id);
        const sport = this.sports.find((item) => item.id === id);
        if (!sport) {
            return;
        }

        if (btn.dataset.action === 'edit') {
            this.startEdit(sport);
        } else if (btn.dataset.action === 'delete') {
            this.remove(sport);
        }
    },

    /** Formulář pro nový sport. */
    startCreate() {
        this.editId = null;
        this.fillForm(null);
        this.showForm(true);
    },

    /** Formulář s předvyplněným sportem. */
    startEdit(sport) {
        this.editId = sport.id;
        this.fillForm(sport);
        this.showForm(true);
    },

    /** Naplní formulář sportem (null = prázdný). */
    fillForm(sport) {
        const f = this.fields();

        f.code.value = sport ? sport.code : '';
        f.name.value = sport ? sport.name : '';
        f.icon.value = (sport && sport.icon) ? sport.icon : '';
        f.sort.value = sport ? String(sport.sort) : '0';
        f.formTitle.textContent = sport ? 'Upravit sport' : 'Nový sport';

        this.form.classList.remove('was-validated');
        f.code.classList.remove('is-invalid');
        this.previewIcon();
    },

    /** Živý náhled ikony vedle pole (neplatná hodnota = tečka). */
    previewIcon() {
        if (!this.els.iconPreview) {
            return;
        }

        const value = this.fields().icon.value.trim();
        this.els.iconPreview.className = 'bi ' + (/^bi-[a-z0-9-]+$/.test(value) ? value : 'bi-dot');
    },

    /** Zobrazí/schová formulář; při zobrazení schová chybu a fokusuje kód. */
    showForm(on) {
        if (!this.els.formWrap) {
            return;
        }

        this.els.formWrap.classList.toggle('d-none', !on);

        if (on) {
            this.showError('');
            this.form.classList.remove('was-validated');
            this.fields().code.focus();
        }
    },

    /** Zruší rozpracovanou editaci a vrátí modal na seznam. */
    cancelForm() {
        this.editId = null;
        this.showForm(false);
        this.previewIcon();
    },

    /** Odešle formulář (POST nový / PUT existující) a obnoví seznam. */
    async save() {
        if (this.saving) {
            return;
        }

        const f = this.fields();

        // kód se ukládá malými písmeny – srovnáme ho ještě před validací,
        // aby uživatele nezastavil pattern u velkých písmen
        f.code.value = f.code.value.trim().toLowerCase();

        this.form.classList.add('was-validated');

        if (!this.form.checkValidity()) {
            return;
        }

        const icon = f.icon.value.trim();
        const payload = {
            code: f.code.value,
            name: f.name.value.trim(),
            icon: icon === '' ? null : icon,
            sort: f.sort.value === '' ? 0 : Number(f.sort.value)
        };

        this.saving = true;
        f.submit.disabled = true;
        this.showError('');

        try {
            if (this.editId) {
                await Api.put('/api/sport_types.php?id=' + this.editId, payload);
                Ui.toast('Sport upraven.');
            } else {
                await Api.post('/api/sport_types.php', payload);
                Ui.toast('Sport přidán.');
            }

            this.editId = null;
            this.showForm(false);

            await this.load();
            await this.syncViews();
        } catch (e) {
            this.showError(e.message);
        } finally {
            this.saving = false;
            f.submit.disabled = false;
        }
    },

    /** Smazání sportu s potvrzením (server hlídá vazbu na jednotky). */
    async remove(sport) {
        if (this.saving) {
            return;
        }

        const ok = await Ui.confirm('Smazat sport „' + sport.name + '“?');

        if (!ok) {
            return;
        }

        this.saving = true;
        this.showError('');

        try {
            await Api.delete('/api/sport_types.php?id=' + sport.id);
            Ui.toast('Sport smazán.');
        } catch (e) {
            // typicky 409: sport používá některá jednotka
            this.showError(e.message);
            this.saving = false;
            return;
        }

        this.saving = false;

        if (this.editId === sport.id) {
            this.editId = null;
            this.showForm(false);
        }

        await this.load();
        await this.syncViews();
    },

    /**
     * Obnoví místa, která číselník zobrazují: knihovnu (filtr + jednotky),
     * cache ikon v kalendáři a samotný kalendář s agendou.
     */
    async syncViews() {
        if (typeof Library !== 'undefined' && typeof Library.reloadAfterSportChange === 'function') {
            await Library.reloadAfterSportChange();
        }

        if (typeof Calendar !== 'undefined' && typeof Calendar.resetSports === 'function') {
            Calendar.resetSports();
        }

        if (typeof App !== 'undefined' && typeof App.refreshCalendar === 'function') {
            App.refreshCalendar();
        }
    },

    /** 0 -> "", 1 -> "1 jednotka", 2 -> "2 jednotky", 5 -> "5 jednotek". */
    unitsLabel(count) {
        const n = Number(count) || 0;

        if (n <= 0) {
            return '';
        }

        if (n === 1) {
            return '1 jednotka';
        }

        if (n >= 2 && n <= 4) {
            return n + ' jednotky';
        }

        return n + ' jednotek';
    },

    /** Zobrazí/schová chybovou hlášku v modalu (prázdný text = schovat). */
    showError(message) {
        const el = this.els ? this.els.error : null;

        if (!el) {
            return;
        }

        el.textContent = message || '';
        el.classList.toggle('d-none', !message);
    }
};



