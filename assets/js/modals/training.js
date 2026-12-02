/**
 * TrainingModal – modal pro vytvoření a úpravu šablony tréninku.
 *
 * Markup se vytváří až při prvním použití (stejně jako UnitModal), aby zůstalo
 * index.php čitelné. Ukládání: POST /api/trainings.php (nová šablona)
 * nebo PUT ?id=N (existující). Po uložení se obnoví levý sloupec šablon.
 */
const TrainingModal = {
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
        wrap.id = 'trainingModal';
        wrap.tabIndex = -1;
        wrap.setAttribute('aria-hidden', 'true');
        wrap.innerHTML = TrainingModal.markup();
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
            '        <h5 class="modal-title">Nová šablona</h5>',
            '        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavřít"></button>',
            '      </div>',
            '      <div class="modal-body">',
            '        <div class="mb-3">',
            '          <label class="form-label" for="trainingName">Název</label>',
            '          <input type="text" class="form-control" id="trainingName" name="name" maxlength="100" required>',
            '          <div class="invalid-feedback">Zadej název šablony (max. 100 znaků).</div>',
            '        </div>',
            '        <div class="mb-0">',
            '          <label class="form-label" for="trainingDescription">Popis</label>',
            '          <textarea class="form-control" id="trainingDescription" name="description"',
            '                    rows="3" maxlength="2000"></textarea>',
            '          <div class="form-text">Nepovinné, max. 2000 znaků.</div>',
            '        </div>',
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
            description: this.el.querySelector('[name="description"]'),
            error: this.el.querySelector('[data-role="error"]'),
            submit: this.el.querySelector('[type="submit"]'),
            title: this.el.querySelector('.modal-title')
        };
    },

    /**
     * Otevře modal.
     * @param {object|null} training  null = nová šablona, jinak existující (edit)
     */
    open(training) {
        this.init();

        const f = this.fields();

        this.editId = training ? training.id : null;
        f.title.textContent = training ? 'Upravit šablonu' : 'Nová šablona';

        f.name.value = training ? training.name : '';
        f.description.value = (training && training.description) ? training.description : '';

        this.form.classList.remove('was-validated');
        f.error.classList.add('d-none');
        f.error.textContent = '';

        this.modal.show();
    },

    /** Odešle formulář (POST nebo PUT) a při úspěchu obnoví seznam šablon. */
    async save() {
        if (this.saving) {
            return;
        }

        const f = this.fields();
        this.form.classList.add('was-validated');

        if (!this.form.checkValidity()) {
            return;
        }

        const description = f.description.value.trim();
        const payload = {
            name: f.name.value.trim(),
            description: description === '' ? null : description
        };

        let created = null;

        this.saving = true;
        f.submit.disabled = true;
        f.error.classList.add('d-none');

        try {
            if (this.editId) {
                await Api.put('/api/trainings.php?id=' + this.editId, payload);
                Ui.toast('Šablona upravena.');
            } else {
                created = await Api.post('/api/trainings.php', payload);
                Ui.toast('Šablona vytvořena.');
            }

            this.modal.hide();

            if (typeof Library !== 'undefined') {
                await Library.loadTrainings();

                // novou šablonu hned vybereme, ať se dá skládat
                if (created && created.id) {
                    await Library.selectTraining(created.id);
                }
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
