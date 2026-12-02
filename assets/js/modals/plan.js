/**
 * PlanModal – modal pro založení nového plánu (název + období od–do).
 *
 * Markup se vytváří až při prvním použití (stejně jako UnitModal / TrainingModal),
 * aby zůstalo index.php čitelné. Ukládá se přes POST /api/plans.php; server
 * vygeneruje plan_days a první plán označí jako výchozí. Po uložení se obnoví
 * dropdown v navbaru (App.loadPlans) a nový plán se hned vybere.
 */
const PlanModal = {
    el: null,
    form: null,
    modal: null,
    initialized: false,
    saving: false,

    /** Vytvoří markup modalu a napojí submit. */
    init() {
        if (this.initialized) {
            return;
        }

        const wrap = document.createElement('div');
        wrap.className = 'modal fade';
        wrap.id = 'planModal';
        wrap.tabIndex = -1;
        wrap.setAttribute('aria-hidden', 'true');
        wrap.innerHTML = PlanModal.markup();
        document.body.appendChild(wrap);

        this.el = wrap;
        this.form = wrap.querySelector('form');
        this.modal = new bootstrap.Modal(wrap);

        this.form.addEventListener('submit', (e) => {
            e.preventDefault();
            this.save();
        });

        this.initialized = true;
    },

    /** HTML modalu. */
    markup() {
        return [
            '<div class="modal-dialog modal-dialog-centered">',
            '  <div class="modal-content">',
            '    <form class="needs-validation" novalidate>',
            '      <div class="modal-header">',
            '        <h5 class="modal-title">Nový plán</h5>',
            '        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavřít"></button>',
            '      </div>',
            '      <div class="modal-body">',
            '        <div class="mb-3">',
            '          <label class="form-label" for="planName">Název</label>',
            '          <input type="text" class="form-control" id="planName" name="name" maxlength="100" required>',
            '          <div class="invalid-feedback">Zadej název plánu (max. 100 znaků).</div>',
            '        </div>',
            '        <div class="row g-3">',
            '          <div class="col-6">',
            '            <label class="form-label" for="planDateFrom">Datum od</label>',
            '            <input type="date" class="form-control" id="planDateFrom" name="date_from" required>',
            '            <div class="invalid-feedback">Zadej datum od.</div>',
            '          </div>',
            '          <div class="col-6">',
            '            <label class="form-label" for="planDateTo">Datum do</label>',
            '            <input type="date" class="form-control" id="planDateTo" name="date_to" required>',
            '            <div class="invalid-feedback">Zadej datum do.</div>',
            '          </div>',
            '        </div>',
            '        <div class="form-text mt-2">Pro každý den období se vygeneruje den plánu.</div>',
            '        <div class="alert alert-danger d-none mt-3 mb-0" data-role="error" role="alert"></div>',
            '      </div>',
            '      <div class="modal-footer">',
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
            name: this.el.querySelector('[name="name"]'),
            from: this.el.querySelector('[name="date_from"]'),
            to: this.el.querySelector('[name="date_to"]'),
            error: this.el.querySelector('[data-role="error"]'),
            submit: this.el.querySelector('[type="submit"]')
        };
    },

    /** Date -> "YYYY-MM-DD" (lokálně, bez posunu časového pásma). */
    isoDate(date) {
        const pad = (n) => String(n).padStart(2, '0');

        return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
    },

    /** Otevře modal s předvyplněným obdobím (dnes + 30 dní). */
    open() {
        this.init();

        const f = this.fields();
        const today = new Date();
        const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 30);

        f.name.value = '';
        f.from.value = this.isoDate(today);
        f.to.value = this.isoDate(end);

        this.form.classList.remove('was-validated');
        f.error.classList.add('d-none');
        f.error.textContent = '';

        this.modal.show();
    },

    /** Odešle formulář (POST) a při úspěchu obnoví dropdown a vybere nový plán. */
    async save() {
        if (this.saving) {
            return;
        }

        const f = this.fields();
        this.form.classList.add('was-validated');

        if (!this.form.checkValidity()) {
            return;
        }

        const payload = {
            name: f.name.value.trim(),
            date_from: f.from.value,
            date_to: f.to.value
        };

        f.error.classList.add('d-none');

        // ISO datumy jdou porovnat jako řetězce
        if (payload.date_from > payload.date_to) {
            f.error.textContent = 'Datum od musí být stejné nebo dřívější než datum do.';
            f.error.classList.remove('d-none');
            return;
        }

        this.saving = true;
        f.submit.disabled = true;

        try {
            const created = await Api.post('/api/plans.php', payload);

            Ui.toast('Plán vytvořen.');
            this.modal.hide();

            await App.loadPlans();

            if (created && created.id) {
                App.selectPlan(created.id);
            }
        } catch (e) {
            f.error.textContent = e.message;
            f.error.classList.remove('d-none');
        } finally {
            this.saving = false;
            f.submit.disabled = false;
        }
    }
};
