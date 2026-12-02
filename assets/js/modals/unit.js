/**
 * UnitModal – modal pro vytvoření a úpravu tréninkové jednotky.
 *
 * Modal se vytváří až při prvním použití (markup v JS, ať zůstává index.php čitelný).
 * Ukládání: POST /api/training_units.php (nová) nebo PUT ?id=N (existující).
 * Čas se zadává jako "mm:ss" nebo "hh:mm:ss", na server jde v sekundách.
 */
const UnitModal = {
    el: null,
    form: null,
    modal: null,
    editId: null,
    initialized: false,
    saving: false,

    /** Vytvoří markup modalu a napojí submit. */
    init() {
        if (this.initialized) {
            return;
        }

        const wrap = document.createElement('div');
        wrap.className = 'modal fade';
        wrap.id = 'unitModal';
        wrap.tabIndex = -1;
        wrap.setAttribute('aria-hidden', 'true');
        wrap.innerHTML = UnitModal.markup();
        document.body.appendChild(wrap);

        this.el = wrap;
        this.form = wrap.querySelector('form');
        this.modal = new bootstrap.Modal(wrap);

        this.form.addEventListener('submit', (e) => {
            e.preventDefault();
            this.save();
        });

        const addBtn = wrap.querySelector('[data-action="add-to-training"]');
        if (addBtn) {
            addBtn.addEventListener('click', () => this.addToTraining());
        }

        this.initialized = true;
    },

    /** HTML modalu. */
    markup() {
        return [
            '<div class="modal-dialog modal-dialog-centered">',
            '  <div class="modal-content">',
            '    <form class="needs-validation" novalidate>',
            '      <div class="modal-header">',
            '        <h5 class="modal-title">Nová jednotka</h5>',
            '        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavřít"></button>',
            '      </div>',
            '      <div class="modal-body">',
            '        <div class="mb-3">',
            '          <label class="form-label" for="unitSport">Sport</label>',
            '          <select class="form-select" id="unitSport" name="sport_type_id" required></select>',
            '          <div class="invalid-feedback">Vyber sport.</div>',
            '        </div>',
            '        <div class="mb-3">',
            '          <label class="form-label" for="unitName">Název</label>',
            '          <input type="text" class="form-control" id="unitName" name="name" maxlength="100" required>',
            '          <div class="invalid-feedback">Zadej název jednotky (max. 100 znaků).</div>',
            '        </div>',
            '        <div class="row g-2 mb-3">',
            '          <div class="col-6">',
            '            <label class="form-label" for="unitDistance">Vzdálenost (m)</label>',
            '            <input type="number" class="form-control" id="unitDistance" name="distance_m"',
            '                   min="0" step="1" placeholder="např. 5000">',
            '          </div>',
            '          <div class="col-6">',
            '            <label class="form-label" for="unitTime">Čas</label>',
            '            <input type="text" class="form-control" id="unitTime" name="time_s"',
            '                   placeholder="mm:ss nebo hh:mm:ss" autocomplete="off">',
            '            <div class="invalid-feedback">Zadej čas jako mm:ss nebo hh:mm:ss.</div>',
            '          </div>',
            '        </div>',
            '        <div class="mb-0">',
            '          <label class="form-label" for="unitNote">Poznámka</label>',
            '          <textarea class="form-control" id="unitNote" name="note" rows="2" maxlength="255"></textarea>',
            '        </div>',
            '        <div class="alert alert-danger d-none mt-3 mb-0" data-role="error" role="alert"></div>',
            '      </div>',
            '      <div class="modal-footer">',
            '        <button type="button" class="btn btn-outline-primary d-none me-auto" data-action="add-to-training">',
            '          <i class="bi bi-box-arrow-in-left"></i> Přidat do šablony',
            '        </button>',
            '        <button type="button" class="btn btn-light" data-bs-dismiss="modal">Zrušit</button>',
            '        <button type="submit" class="btn btn-primary">Uložit</button>',
            '      </div>',
            '    </form>',
            '  </div>',
            '</div>'
        ].join('');
    },

    /** Cache polí formuláře. */
    fields() {
        return {
            sport: this.el.querySelector('[name="sport_type_id"]'),
            name: this.el.querySelector('[name="name"]'),
            distance: this.el.querySelector('[name="distance_m"]'),
            time: this.el.querySelector('[name="time_s"]'),
            note: this.el.querySelector('[name="note"]'),
            error: this.el.querySelector('[data-role="error"]'),
            submit: this.el.querySelector('[type="submit"]'),
            title: this.el.querySelector('.modal-title')
        };
    },

    /**
     * Otevře modal.
     * @param {object|null} unit  null = nová jednotka, jinak existující (edit)
     */
    async open(unit) {
        this.init();

        if (typeof Library !== 'undefined') {
            await Library.loadSports();
            Library.fillSportSelect(this.el.querySelector('[name="sport_type_id"]'), false);
        }

        const f = this.fields();
        const sports = (typeof Library !== 'undefined') ? Library.sports : [];

        this.editId = unit ? unit.id : null;
        this.unit = unit || null;
        f.title.textContent = unit ? 'Upravit jednotku' : 'Nová jednotka';

        // „Přidat do šablony“ dává smysl jen u existující jednotky a vybrané šablony
        const addBtn = this.el.querySelector('[data-action="add-to-training"]');
        if (addBtn) {
            const hasTraining = typeof Library !== 'undefined'
                && Library.state
                && Library.state.selectedTrainingId !== null;
            addBtn.classList.toggle('d-none', !unit || !hasTraining);
        }

        f.sport.value = unit
            ? String(unit.sport_type_id)
            : (sports[0] ? String(sports[0].id) : '');
        f.name.value = unit ? unit.name : '';
        f.distance.value = (unit && unit.distance_m !== null && unit.distance_m !== undefined)
            ? String(unit.distance_m)
            : '';
        f.time.value = (unit && unit.time_s) ? this.formatTime(unit.time_s) : '';
        f.note.value = (unit && unit.note) ? unit.note : '';

        this.form.classList.remove('was-validated');
        f.time.classList.remove('is-invalid');
        f.error.classList.add('d-none');
        f.error.textContent = '';

        this.modal.show();
    },

    /** 3900 -> "1:05:00", 330 -> "05:30". */
    formatTime(seconds) {
        const total = Math.max(0, Math.floor(Number(seconds) || 0));
        const pad = (n) => String(n).padStart(2, '0');
        const h = Math.floor(total / 3600);
        const m = Math.floor((total % 3600) / 60);
        const s = total % 60;

        return h > 0 ? h + ':' + pad(m) + ':' + pad(s) : pad(m) + ':' + pad(s);
    },

    /**
     * "mm:ss" / "hh:mm:ss" -> sekundy.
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
    },

    /** Odešle formulář (POST nebo PUT) a při úspěchu obnoví seznam. */
    async save() {
        if (this.saving) {
            return;
        }

        const f = this.fields();
        const parsed = this.parseTime(f.time.value);

        f.time.classList.toggle('is-invalid', !parsed.ok);
        this.form.classList.add('was-validated');

        if (!parsed.ok || !this.form.checkValidity()) {
            return;
        }

        const note = f.note.value.trim();
        const payload = {
            sport_type_id: Number(f.sport.value),
            name: f.name.value.trim(),
            distance_m: f.distance.value === '' ? null : Number(f.distance.value),
            time_s: parsed.value,
            note: note === '' ? null : note
        };

        this.saving = true;
        f.submit.disabled = true;
        f.error.classList.add('d-none');

        try {
            if (this.editId) {
                await Api.put('/api/training_units.php?id=' + this.editId, payload);
                Ui.toast('Jednotka upravena.');
            } else {
                await Api.post('/api/training_units.php', payload);
                Ui.toast('Jednotka přidána.');
            }

            this.modal.hide();

            if (typeof Library !== 'undefined') {
                await Library.reloadAfterUnitChange();
            }
        } catch (e) {
            f.error.textContent = e.message;
            f.error.classList.remove('d-none');
        } finally {
            this.saving = false;
            f.submit.disabled = false;
        }
    },

    /** Přidá upravovanou jednotku do vybrané šablony (a zavře modal). */
    async addToTraining() {
        if (!this.unit || typeof Library === 'undefined') {
            return;
        }

        this.modal.hide();
        await Library.addItemToTraining(this.unit);
    }
};
