/**
 * CopyPlanModal – kopírování plánu (fáze 17).
 *
 * Markup #copyPlanModal drží index.php; když chybí (např. starší stránka),
 * postaví se stejný skeleton z markup() – stejný princip jako SeriesModal.
 *
 * Dvě akce:
 *   POST /api/plan_copy.php?action=next_month  {source_plan_id, name}
 *     – nový plán posunutý o měsíc (1. 10.–31. 10. -> 1. 11.–30. 11.)
 *   POST /api/plan_copy.php?action=from_date   {source_plan_id, target_date, new_name}
 *     – nový plán od zvoleného data, struktura se posune o offset
 *
 * Po uložení se obnoví dropdown (App.loadPlans) a přepne se na nový plán.
 * Náhled rozsahu se počítá tady (stejné zalomení měsíců jako v API), aby
 * uživatel viděl výsledné období ještě před uložením.
 *
 * Řady opakovaných tréninků se v kopii zakládají znovu pod novým UUID
 * (pozice 1..N), takže „Změnit v celé řadě“ funguje i v novém plánu, ale
 * zdrojový plán se nemění.
 */
const CopyPlanModal = {
    /** Výchozí přípona názvu kopie (stejná jako v API). */
    DEFAULT_SUFFIX: ' - kopie',

    /** Maximální délka názvu plánu (VARCHAR(100)). */
    NAME_MAX: 100,

    el: null,
    modal: null,
    form: null,
    source: null,
    busy: false,

    /** Jednorázová inicializace modalu a submit handleru. */
    init() {
        if (this.el) {
            return;
        }

        const wrap = document.getElementById('copyPlanModal') || this.build();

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

        wrap.querySelectorAll('[name="copy_mode"]').forEach((radio) => {
            radio.addEventListener('change', () => this.renderMode());
        });

        const f = this.els();

        if (f.targetDate) {
            f.targetDate.addEventListener('input', () => this.renderPreview());
        }
    },

    /** Postaví #copyPlanModal, když ho stránka neobsahuje. */
    build() {
        const wrap = document.createElement('div');
        wrap.className = 'modal fade';
        wrap.id = 'copyPlanModal';
        wrap.tabIndex = -1;
        wrap.setAttribute('aria-hidden', 'true');
        wrap.innerHTML = CopyPlanModal.markup();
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
            '        <h5 class="modal-title">Zkopírovat plán</h5>',
            '        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavřít"></button>',
            '      </div>',
            '      <div class="modal-body">',
            '        <div class="alert alert-danger d-none" data-role="error" role="alert"></div>',
            '        <p class="mb-3">',
            '          <span class="text-muted small d-block">Zdrojový plán</span>',
            '          <strong data-role="source-name"></strong>',
            '          <span class="text-muted small d-block" data-role="source-range"></span>',
            '        </p>',
            '        <div class="mb-3">',
            '          <span class="form-label d-block">Kam zkopírovat</span>',
            '          <div class="form-check">',
            '            <input class="form-check-input" type="radio" name="copy_mode"',
            '                   id="copyModeNextMonth" value="next_month" checked>',
            '            <label class="form-check-label" for="copyModeNextMonth">Do příštího měsíce</label>',
            '          </div>',
            '          <div class="form-check">',
            '            <input class="form-check-input" type="radio" name="copy_mode"',
            '                   id="copyModeFromDate" value="from_date">',
            '            <label class="form-check-label" for="copyModeFromDate">Od data…</label>',
            '          </div>',
            '        </div>',
            '        <div class="mb-3 d-none" data-role="target-wrap">',
            '          <label class="form-label" for="copyTargetDate">Datum od</label>',
            '          <input type="date" class="form-control" id="copyTargetDate" name="target_date">',
            '          <div class="invalid-feedback">Zadej datum, od kterého má kopie začínat.</div>',
            '        </div>',
            '        <div class="mb-3">',
            '          <label class="form-label" for="copyPlanName">Název nového plánu</label>',
            '          <input type="text" class="form-control" id="copyPlanName" name="name"',
            '                 maxlength="100" required>',
            '          <div class="invalid-feedback">Zadej název plánu (max. 100 znaků).</div>',
            '        </div>',
            '        <p class="form-text mb-0" data-role="preview"></p>',
            '      </div>',
            '      <div class="modal-footer">',
            '        <button type="button" class="btn btn-light" data-bs-dismiss="modal">Zrušit</button>',
            '        <button type="submit" class="btn btn-primary" data-action="copy-save">Zkopírovat</button>',
            '      </div>',
            '    </form>',
            '  </div>',
            '</div>'
        ].join('');
    },

    /** Cache polí formuláře. */
    els() {
        return {
            sourceName: this.el.querySelector('[data-role="source-name"]'),
            sourceRange: this.el.querySelector('[data-role="source-range"]'),
            targetWrap: this.el.querySelector('[data-role="target-wrap"]'),
            targetDate: this.el.querySelector('[name="target_date"]'),
            name: this.el.querySelector('[name="name"]'),
            preview: this.el.querySelector('[data-role="preview"]'),
            error: this.el.querySelector('[data-role="error"]'),
            submit: this.el.querySelector('[data-action="copy-save"]')
        };
    },

    /** Zvolený režim kopie (next_month | from_date). */
    mode() {
        const checked = this.el.querySelector('[name="copy_mode"]:checked');

        return checked ? checked.value : 'next_month';
    },

    /** Nastaví radio bez vyvolání change události. */
    setMode(mode) {
        this.el.querySelectorAll('[name="copy_mode"]').forEach((radio) => {
            radio.checked = radio.value === mode;
        });
    },

    /**
     * Otevře modal pro daný plán (nebo pro aktuální plán z navbaru).
     *
     * @param {object} [plan] plán z App.plans (id, name, date_from, date_to)
     */
    open(plan) {
        this.init();

        const source = plan
            || (typeof App !== 'undefined' && typeof App.currentPlan === 'function' ? App.currentPlan() : null);

        if (!this.el || !source) {
            Ui.toast('Nejdřív vyber plán, který chceš zkopírovat.', 'info');
            return;
        }

        const f = this.els();

        this.source = source;
        this.busy = false;
        this.form.classList.remove('was-validated');
        this.hideError();

        f.sourceName.textContent = source.name;
        f.sourceRange.textContent = 'období ' + Ui.fmtDate(source.date_from)
            + ' – ' + Ui.fmtDate(source.date_to);

        this.setMode('next_month');
        // "Od data…" začíná prázdné – datum zadává uživatel (náhled ho vyžaduje)
        f.targetDate.value = '';
        f.name.value = this.defaultName(source.name);
        f.submit.disabled = false;

        this.renderMode();
        this.modal.show();
    },

    /** Výchozí název kopie „{name} - kopie“ (max. 100 znaků). */
    defaultName(name) {
        const base = String(name || '').trim() || 'Plán';
        const room = this.NAME_MAX - this.DEFAULT_SUFFIX.length;

        return base.substring(0, room) + this.DEFAULT_SUFFIX;
    },

    /** Skloňování počtu řad do toastu („1 řada“, „3 řady“, „7 řad“). */
    seriesLabel(n) {
        const count = Number(n) || 0;

        if (count === 1) {
            return '1 řada';
        }

        return count + (count >= 2 && count <= 4 ? ' řady' : ' řad');
    },

    /** Zobrazí/skryje datum a přepočítá náhled podle zvoleného režimu. */
    renderMode() {
        const f = this.els();
        const fromDate = this.mode() === 'from_date';

        f.targetWrap.classList.toggle('d-none', !fromDate);
        f.targetDate.required = fromDate;

        this.renderPreview();
    },

    /**
     * Rozsah nového plánu podle zvoleného režimu (null = neplatné datum).
     * @returns {{from:string,to:string}|null}
     */
    range() {
        if (!this.source) {
            return null;
        }

        const span = this.daysBetween(this.source.date_from, this.source.date_to);

        if (this.mode() === 'from_date') {
            const target = this.els().targetDate.value;

            if (!/^\d{4}-\d{2}-\d{2}$/.test(target)) {
                return null;
            }

            return { from: target, to: this.addDays(target, span) };
        }

        return {
            from: this.addMonths(this.source.date_from, 1),
            to: this.addMonths(this.source.date_to, 1)
        };
    },

    /** „Nový plán: 1. 11. 2026 – 30. 11. 2026 (30 dní)“ */
    renderPreview() {
        const f = this.els();
        const range = this.range();

        if (!f.preview) {
            return;
        }

        if (!range) {
            f.preview.textContent = 'Zadej datum, od kterého má kopie začínat.';
            return;
        }

        const days = this.daysBetween(range.from, range.to) + 1;

        f.preview.textContent = 'Nový plán: ' + Ui.fmtDate(range.from) + ' – ' + Ui.fmtDate(range.to)
            + ' (' + days + ' dní)';
    },

    /* ---------------- datumové pomocníky ---------------- */

    /** "YYYY-MM-DD" -> Date (lokálně, bez posunu časového pásma). */
    parseDate(value) {
        const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);

        return match
            ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
            : null;
    },

    /** Date -> "YYYY-MM-DD". */
    isoDate(date) {
        const pad = (n) => String(n).padStart(2, '0');

        return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
    },

    /** +N měsíců se zalomením na poslední den měsíce (stejně jako API). */
    addMonths(value, months) {
        const date = this.parseDate(value);

        if (!date) {
            return '';
        }

        const day = date.getDate();
        const target = new Date(date.getFullYear(), date.getMonth() + months, 1);
        const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();

        target.setDate(Math.min(day, lastDay));

        return this.isoDate(target);
    },

    /** Posun data o N dní. */
    addDays(value, days) {
        const date = this.parseDate(value);

        if (!date) {
            return '';
        }

        date.setDate(date.getDate() + days);

        return this.isoDate(date);
    },

    /** Počet dní mezi dvěma datumy (date_to - date_from). */
    daysBetween(from, to) {
        const a = this.parseDate(from);
        const b = this.parseDate(to);

        if (!a || !b) {
            return 0;
        }

        return Math.round((b.getTime() - a.getTime()) / 86400000);
    },

    /* ---------------- ukládání ---------------- */

    /** Odešle POST podle zvoleného režimu a přepne na nový plán. */
    async save() {
        if (this.busy || !this.source) {
            return;
        }

        const f = this.els();
        const mode = this.mode();

        this.form.classList.add('was-validated');

        if (!this.form.checkValidity()) {
            return;
        }

        const name = f.name.value.trim();
        const payload = { source_plan_id: Number(this.source.id) };

        if (mode === 'from_date') {
            payload.target_date = f.targetDate.value;
            payload.new_name = name;
        } else {
            payload.name = name;
        }

        this.busy = true;
        f.submit.disabled = true;
        this.hideError();

        try {
            const created = await Api.post('/api/plan_copy.php?action=' + mode, payload);
            const count = created && typeof created.copied_trainings === 'number'
                ? created.copied_trainings
                : 0;
            const series = created && created.copied_series ? created.copied_series : 0;

            Ui.toast('Plán zkopírován – ' + count + ' tréninků'
                + (series > 0 ? ' (' + this.seriesLabel(series) + ')' : '')
                + ', období ' + Ui.fmtDate(created.date_from) + ' – '
                + Ui.fmtDate(created.date_to) + '.');
            this.modal.hide();

            await App.loadPlans();

            if (created && created.id) {
                App.selectPlan(created.id);
            }
        } catch (e) {
            this.showError(e.message);
        } finally {
            this.busy = false;

            if (f.submit.isConnected) {
                f.submit.disabled = false;
            }
        }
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
