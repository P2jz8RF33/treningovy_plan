/**
 * SeriesModal – opakování tréninku každých N dní (fáze 14).
 *
 * Markup #repeatModal drží index.php; když chybí (např. starší stránka),
 * postaví se stejný skeleton z markup() – stejný princip jako DayModal.
 *
 * Otevírá ho tlačítko „Opakovat“ na kartě tréninku v modalu dne:
 *   POST /api/day_training_series.php {day_training_id, every_n_days}
 *
 * Hromadné operace se zbytkem řady (volá DayModal při editaci/mazání
 * „celé řady“, proto jsou tady a ne v day.js):
 *   SeriesModal.update(seriesId, {name, items}) -> PUT ?action=series
 *   SeriesModal.remove(seriesId)                -> DELETE ?series_id=UUID
 */
const SeriesModal = {
    DEFAULT_EVERY_N_DAYS: 7,
    MIN_EVERY_N_DAYS: 1,
    MAX_EVERY_N_DAYS: 365,

    el: null,
    modal: null,
    form: null,
    training: null,
    busy: false,

    /** Jednorázová inicializace modalu a submit handleru. */
    init() {
        if (this.el) {
            return;
        }

        const wrap = document.getElementById('repeatModal') || this.build();

        if (!wrap) {
            return;
        }

        this.el = wrap;
        this.modal = new bootstrap.Modal(wrap);
        this.form = wrap.querySelector('form');

        this.form.addEventListener('submit', (e) => {
            e.preventDefault();
            this.save();
        });
    },

    /** Postaví #repeatModal, když ho stránka neobsahuje. */
    build() {
        const wrap = document.createElement('div');
        wrap.className = 'modal fade';
        wrap.id = 'repeatModal';
        wrap.tabIndex = -1;
        wrap.setAttribute('aria-hidden', 'true');
        wrap.innerHTML = SeriesModal.markup();
        document.body.appendChild(wrap);

        return wrap;
    },

    /** HTML modalu (stejné jako skeleton v index.php). */
    markup() {
        return [
            '<div class="modal-dialog modal-dialog-centered">',
            '  <div class="modal-content">',
            '    <form class="needs-validation" novalidate>',
            '      <div class="modal-header">',
            '        <h5 class="modal-title">Opakovat trénink</h5>',
            '        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavřít"></button>',
            '      </div>',
            '      <div class="modal-body">',
            '        <div class="alert alert-danger d-none" data-role="error" role="alert"></div>',
            '        <p class="mb-3">',
            '          <span class="text-muted small d-block">Trénink</span>',
            '          <strong data-role="training-name"></strong>',
            '        </p>',
            '        <label class="form-label" for="repeatEveryN">Opakovat každých</label>',
            '        <div class="input-group has-validation">',
            '          <input type="number" class="form-control" id="repeatEveryN" name="every_n_days"',
            '                 min="1" max="365" step="1" value="7" required>',
            '          <span class="input-group-text">dní</span>',
            '          <div class="invalid-feedback">Zadej počet dní (1–365).</div>',
            '        </div>',
            '        <p class="form-text mb-0" data-role="info"></p>',
            '      </div>',
            '      <div class="modal-footer">',
            '        <button type="button" class="btn btn-light" data-bs-dismiss="modal">Zrušit</button>',
            '        <button type="submit" class="btn btn-primary" data-action="repeat-save">Vytvořit řadu</button>',
            '      </div>',
            '    </form>',
            '  </div>',
            '</div>'
        ].join('');
    },

    /** Cache polí formuláře. */
    els() {
        return {
            name: this.el.querySelector('[data-role="training-name"]'),
            info: this.el.querySelector('[data-role="info"]'),
            input: this.el.querySelector('[name="every_n_days"]'),
            error: this.el.querySelector('[data-role="error"]'),
            submit: this.el.querySelector('[data-action="repeat-save"]')
        };
    },

    /**
     * Otevře opakování pro konkrétní denní trénink.
     *
     * @param {object} training denní trénink z DayModal (id, name, series_id)
     */
    open(training) {
        this.init();

        if (!this.el || !training) {
            Ui.toast('Opakování se nepodařilo otevřít.', 'danger');
            return;
        }

        // člen řady by založil druhou řadu – karta tlačítko vůbec nenabízí
        if (training.series_id) {
            Ui.toast('Trénink už je součástí řady.', 'info');
            return;
        }

        const f = this.els();

        this.training = training;
        this.busy = false;
        this.form.classList.remove('was-validated');
        f.input.value = String(this.DEFAULT_EVERY_N_DAYS);
        f.input.classList.remove('is-invalid');
        f.name.textContent = training.name || 'Trénink';
        f.submit.disabled = false;
        this.hideError();
        this.renderInfo();

        this.modal.show();
    },

    /** „Trénink se zkopíruje do konce plánu (do 31. 12. 2026).“ */
    renderInfo() {
        const f = this.els();

        if (!f.info) {
            return;
        }

        const dateTo = this.planDateTo();

        f.info.textContent = dateTo
            ? 'Trénink se zkopíruje do konce plánu (do ' + Ui.fmtDate(dateTo) + ').'
            : 'Trénink se zkopíruje do konce plánu.';
    },

    /** date_to otevřeného plánu (kalendář), jinak null. */
    planDateTo() {
        if (typeof Calendar !== 'undefined' && Calendar.plan && Calendar.plan.date_to) {
            return String(Calendar.plan.date_to);
        }

        if (typeof App !== 'undefined' && typeof App.currentPlan === 'function') {
            const plan = App.currentPlan();

            if (plan && plan.date_to) {
                return String(plan.date_to);
            }
        }

        return null;
    },

    /** Odešle POST a překreslí den i kalendář. */
    async save() {
        if (this.busy || !this.training) {
            return;
        }

        const f = this.els();
        const everyN = Number(f.input.value);

        this.form.classList.add('was-validated');

        if (!this.form.checkValidity()
            || !Number.isInteger(everyN)
            || everyN < this.MIN_EVERY_N_DAYS
            || everyN > this.MAX_EVERY_N_DAYS) {
            f.input.classList.add('is-invalid');

            return;
        }

        f.input.classList.remove('is-invalid');

        const training = this.training;

        this.busy = true;
        f.submit.disabled = true;
        this.hideError();

        try {
            const data = await Api.post('/api/day_training_series.php', {
                day_training_id: training.id,
                every_n_days: everyN
            });

            const length = data && data.series_length ? data.series_length : null;

            Ui.toast('Opakování vytvořeno'
                + (length ? ' – ' + length + ' tréninků v řadě.' : '.'));
            this.modal.hide();
            await this.refreshDay();
        } catch (e) {
            this.showError(e.message);
        } finally {
            this.busy = false;

            if (f.submit.isConnected) {
                f.submit.disabled = false;
            }
        }
    },

    /** Překreslí otevřený den (nové karty) i kalendář (barvy, ikony). */
    async refreshDay() {
        if (typeof DayModal === 'undefined' || typeof DayModal.loadTrainings !== 'function') {
            return;
        }

        await DayModal.loadTrainings();

        if (typeof DayModal.refreshCalendar === 'function') {
            DayModal.refreshCalendar();
        }
    },

    /**
     * Hromadná změna všech aktivních členů řady (název a/nebo hodnoty položek).
     *
     * @param {string} seriesId UUID řady
     * @param {object} payload  {name?, items?}
     * @returns {Promise<object>} {series_id, affected, items, name}
     */
    update(seriesId, payload) {
        return Api.put('/api/day_training_series.php?action=series', Object.assign(
            { series_id: seriesId },
            payload || {}
        ));
    },

    /**
     * Soft delete celé řady.
     *
     * @param {string} seriesId UUID řady
     * @returns {Promise<object>} {series_id, deleted}
     */
    remove(seriesId) {
        return Api.delete('/api/day_training_series.php?series_id=' + encodeURIComponent(seriesId));
    },

    showError(message) {
        const f = this.els();

        if (!f.error) {
            return;
        }

        f.error.textContent = String(message || '');
        f.error.classList.remove('d-none');
    },

    hideError() {
        const f = this.els();

        if (!f.error) {
            return;
        }

        f.error.textContent = '';
        f.error.classList.add('d-none');
    }
};
