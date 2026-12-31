/**
 * Modaly diety – zadávání (příjem / výdej / váha) a číselníky potravin
 * a aktivit. Markup se vytváří až při prvním otevření (stejně jako
 * PlanModal / UnitModal / SportModal), takže index.php zůstává čitelný.
 *
 *   DietEntryModal    #dietEntryModal    – formuláře příjmu, výdeje a váhy
 *                                          (tlačítko „Přidat příjem/výdej“
 *                                          v navbaru, v liště Dieta i v dashboardu)
 *   DietFoodModal     #dietFoodModal     – číselník potravin (dropdown Nastavení → Jídlo)
 *   DietActivityModal #dietActivityModal – číselník aktivit (Nastavení → Výdej)
 *
 * Data jdou přes /api/diet.php, po uložení se obnoví pohledy přes
 * Diet.notifyChanged() (stránka Dieta + dashboard).
 */
const DietEntryModal = {
    el: null,
    modal: null,
    initialized: false,
    saving: false,

    /** Vytvoří markup modalu a napojí formuláře. */
    init() {
        if (this.initialized) {
            return;
        }

        const wrap = document.createElement('div');

        wrap.className = 'modal fade';
        wrap.id = 'dietEntryModal';
        wrap.tabIndex = -1;
        wrap.setAttribute('aria-hidden', 'true');
        wrap.innerHTML = this.markup();
        document.body.appendChild(wrap);

        this.el = wrap;
        this.modal = new bootstrap.Modal(wrap);

        wrap.querySelector('#dietIncomeFilter').addEventListener('input', () => this.fillFoods());
        wrap.querySelector('#dietExpenseFilter').addEventListener('input', () => this.fillActivities());

        wrap.querySelector('#dietIncomeForm').addEventListener('submit', (e) => {
            e.preventDefault();
            this.saveIncome();
        });

        wrap.querySelector('#dietExpenseForm').addEventListener('submit', (e) => {
            e.preventDefault();
            this.saveExpense();
        });

        wrap.querySelector('#dietWeightForm').addEventListener('submit', (e) => {
            e.preventDefault();
            this.saveWeight();
        });

        this.initialized = true;
    },

    /** Možnosti selectu zařazení (jídlo / pohyb). */
    mealOptions(kind, selected) {
        return Diet.URCENI[kind].map((item) => '<option value="' + item.value + '"'
            + (item.value === selected ? ' selected' : '') + '>' + item.label + '</option>').join('');
    },

    /** HTML modalu se třemi formuláři (příjem | výdej | váha). */
    markup() {
        return [
            '<div class="modal-dialog modal-dialog-centered modal-xl modal-dialog-scrollable">',
            '  <div class="modal-content">',
            '    <div class="modal-header">',
            '      <h5 class="modal-title">Přidat příjem / výdej</h5>',
            '      <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavřít"></button>',
            '    </div>',
            '    <div class="modal-body">',
            '      <div class="row g-3">',
            '        <div class="col-12 col-lg-5">',
            '          <div class="card h-100">',
            '            <div class="card-header py-2"><i class="bi bi-egg-fried"></i> Příjem</div>',
            '            <div class="card-body">',
            '              <form id="dietIncomeForm" autocomplete="off">',
            '                <div class="mb-2">',
            '                  <label class="form-label small text-body-secondary" for="dietIncomeFilter">Hledat potravinu</label>',
            '                  <input class="form-control form-control-sm" id="dietIncomeFilter" placeholder="název…">',
            '                </div>',
            '                <div class="mb-2">',
            '                  <label class="form-label small text-body-secondary" for="dietIncomeFood">Potravina</label>',
            '                  <select class="form-select" id="dietIncomeFood" size="8"></select>',
            '                </div>',
            '                <div class="row g-2">',
            '                  <div class="col-5">',
            '                    <label class="form-label small text-body-secondary" for="dietIncomeMulti">Počet</label>',
            '                    <input type="number" class="form-control" id="dietIncomeMulti" value="1" min="1" max="50" step="1">',
            '                  </div>',
            '                  <div class="col-7">',
            '                    <label class="form-label small text-body-secondary" for="dietIncomeMeal">Zařazení</label>',
            '                    <select class="form-select" id="dietIncomeMeal">' + this.mealOptions('meal', 1) + '</select>',
            '                  </div>',
            '                </div>',
            '                <div class="form-check mt-2">',
            '                  <input class="form-check-input" type="checkbox" id="dietIncomeYesterday">',
            '                  <label class="form-check-label" for="dietIncomeYesterday">Včera</label>',
            '                </div>',
            '                <button class="btn btn-primary w-100 mt-2" type="submit">',
            '                  <i class="bi bi-plus-lg"></i> Přidat do příjmu',
            '                </button>',
            '              </form>',
            '            </div>',
            '          </div>',
            '        </div>',
            '        <div class="col-12 col-lg-4">',
            '          <div class="card h-100">',
            '            <div class="card-header py-2"><i class="bi bi-person-walking"></i> Výdej</div>',
            '            <div class="card-body">',
            '              <form id="dietExpenseForm" autocomplete="off">',
            '                <div class="mb-2">',
            '                  <label class="form-label small text-body-secondary" for="dietExpenseFilter">Hledat aktivitu</label>',
            '                  <input class="form-control form-control-sm" id="dietExpenseFilter" placeholder="název…">',
            '                </div>',
            '                <div class="mb-2">',
            '                  <label class="form-label small text-body-secondary" for="dietExpenseActivity">Aktivita</label>',
            '                  <select class="form-select" id="dietExpenseActivity" size="8"></select>',
            '                </div>',
            '                <div class="row g-2">',
            '                  <div class="col-5">',
            '                    <label class="form-label small text-body-secondary" for="dietExpenseHours">Čas (h)</label>',
            '                    <input type="number" class="form-control" id="dietExpenseHours" value="0.5" min="0.25" max="24" step="0.25">',
            '                  </div>',
            '                  <div class="col-7">',
            '                    <label class="form-label small text-body-secondary" for="dietExpenseMeal">Zařazení</label>',
            '                    <select class="form-select" id="dietExpenseMeal">' + this.mealOptions('activity', 10) + '</select>',
            '                  </div>',
            '                </div>',
            '                <div class="form-check mt-2">',
            '                  <input class="form-check-input" type="checkbox" id="dietExpenseYesterday">',
            '                  <label class="form-check-label" for="dietExpenseYesterday">Včera</label>',
            '                </div>',
            '                <button class="btn btn-success w-100 mt-2" type="submit">',
            '                  <i class="bi bi-plus-lg"></i> Přidat do výdeje',
            '                </button>',
            '              </form>',
            '            </div>',
            '          </div>',
            '        </div>',
            '        <div class="col-12 col-lg-3">',
            '          <div class="card h-100">',
            '            <div class="card-header py-2"><i class="bi bi-speedometer2"></i> Váha</div>',
            '            <div class="card-body">',
            '              <form id="dietWeightForm" autocomplete="off">',
            '                <label class="form-label small text-body-secondary" for="dietWeightValue">Dnešní váha (kg)</label>',
            '                <div class="input-group">',
            '                  <input type="text" inputmode="decimal" class="form-control" id="dietWeightValue" placeholder="např. 92,5">',
            '                  <span class="input-group-text">kg</span>',
            '                  <button class="btn btn-outline-primary" type="submit" title="Uložit váhu"><i class="bi bi-check-lg"></i></button>',
            '                </div>',
            '              </form>',
            '            </div>',
            '          </div>',
            '        </div>',
            '      </div>',
            '    </div>',
            '    <div class="modal-footer">',
            '      <button type="button" class="btn btn-light" data-bs-dismiss="modal">Zavřít</button>',
            '    </div>',
            '  </div>',
            '</div>'
        ].join('');
    },

    /** Otevře modal – načte číselníky, vyplní selecty a ukáže modal. */
    async open() {
        this.init();

        const wrap = this.el;

        wrap.querySelector('#dietIncomeFilter').value = '';
        wrap.querySelector('#dietExpenseFilter').value = '';
        wrap.querySelector('#dietIncomeMulti').value = '1';
        wrap.querySelector('#dietExpenseHours').value = '0.5';
        wrap.querySelector('#dietIncomeYesterday').checked = false;
        wrap.querySelector('#dietExpenseYesterday').checked = false;
        wrap.querySelector('#dietWeightValue').value = '';

        try {
            await Promise.all([Diet.loadFoods(true), Diet.loadActivities(true)]);
        } catch (e) {
            Ui.toast('Číselník se nepodařilo načíst: ' + e.message, 'danger');
        }

        this.fillFoods();
        this.fillActivities();
        this.modal.show();
    },

    /** Naplní select potravin (podle filtru). */
    fillFoods() {
        const select = this.el.querySelector('#dietIncomeFood');
        const needle = this.el.querySelector('#dietIncomeFilter').value.trim().toLowerCase();

        select.textContent = '';

        (Diet.state.foods || []).forEach((food) => {
            if (needle && String(food.name).toLowerCase().indexOf(needle) === -1) {
                return;
            }

            const opt = document.createElement('option');
            opt.value = String(food.id);
            opt.textContent = food.name + ' – ' + Diet.fmtNum(food.kcal) + ' kcal' + (food.fav ? ' ★' : '');
            select.appendChild(opt);
        });
    },

    /** Naplní select aktivit (podle filtru). */
    fillActivities() {
        const select = this.el.querySelector('#dietExpenseActivity');
        const needle = this.el.querySelector('#dietExpenseFilter').value.trim().toLowerCase();

        select.textContent = '';

        (Diet.state.activities || []).forEach((activity) => {
            if (needle && String(activity.name).toLowerCase().indexOf(needle) === -1) {
                return;
            }

            const opt = document.createElement('option');
            opt.value = String(activity.id);
            opt.textContent = activity.name + ' – ' + Diet.fmtNum(activity.kcal) + ' kcal/h';
            select.appendChild(opt);
        });
    },

    /** Uloží příjem (potravina × počet) a obnoví pohledy. */
    async saveIncome() {
        if (this.saving) {
            return;
        }

        const wrap = this.el;
        const foodId = Number(wrap.querySelector('#dietIncomeFood').value) || 0;

        if (!foodId) {
            Ui.toast('Nejdřív vyber potravinu.', 'warning');

            return;
        }

        this.saving = true;

        try {
            const data = await Api.post('/api/diet.php?action=entry_income', {
                food_id: foodId,
                multi: Number(wrap.querySelector('#dietIncomeMulti').value) || 1,
                meal: Number(wrap.querySelector('#dietIncomeMeal').value) || 1,
                yesterday: wrap.querySelector('#dietIncomeYesterday').checked
            });

            Ui.toast('Příjem ' + Diet.fmtKcal(data && data.kcal) + ' uložen.');
            wrap.querySelector('#dietIncomeYesterday').checked = false;
            Diet.notifyChanged();
        } catch (e) {
            Ui.toast('Příjem se nepodařilo uložit: ' + e.message, 'danger');
        } finally {
            this.saving = false;
        }
    },

    /** Uloží výdej (aktivita × hodiny) a obnoví pohledy. */
    async saveExpense() {
        if (this.saving) {
            return;
        }

        const wrap = this.el;
        const activityId = Number(wrap.querySelector('#dietExpenseActivity').value) || 0;

        if (!activityId) {
            Ui.toast('Nejdřív vyber aktivitu.', 'warning');

            return;
        }

        const hours = dietParseNumber(wrap.querySelector('#dietExpenseHours').value);

        if (hours <= 0) {
            Ui.toast('Zadej čas v hodinách.', 'warning');

            return;
        }

        this.saving = true;

        try {
            const data = await Api.post('/api/diet.php?action=entry_expense', {
                activity_id: activityId,
                hours: hours,
                meal: Number(wrap.querySelector('#dietExpenseMeal').value) || 10,
                yesterday: wrap.querySelector('#dietExpenseYesterday').checked
            });

            Ui.toast('Výdej ' + Diet.fmtKcal(data && data.kcal) + ' uložen.');
            wrap.querySelector('#dietExpenseYesterday').checked = false;
            Diet.notifyChanged();
        } catch (e) {
            Ui.toast('Výdej se nepodařilo uložit: ' + e.message, 'danger');
        } finally {
            this.saving = false;
        }
    },

    /** Uloží dnešní váhu (jeden záznam na den) a obnoví pohledy. */
    async saveWeight() {
        if (this.saving) {
            return;
        }

        const input = this.el.querySelector('#dietWeightValue');
        const weight = dietParseNumber(input.value);

        if (weight < 20 || weight > 300) {
            Ui.toast('Zadej váhu v rozsahu 20–300 kg.', 'warning');

            return;
        }

        this.saving = true;

        try {
            const data = await Api.post('/api/diet.php?action=entry_weight', { weight: weight });

            Ui.toast('Váha ' + Diet.fmtNum(data && data.weight, 1) + ' kg uložena.');
            input.value = '';
            Diet.notifyChanged();
        } catch (e) {
            Ui.toast('Váhu se nepodařilo uložit: ' + e.message, 'danger');
        } finally {
            this.saving = false;
        }
    }
};

/** „92,5“ -> 92.5 (nečíselné / prázdné = 0). */
function dietParseNumber(value) {
    return Number(String(value === undefined || value === null ? '' : value).replace(',', '.').replace(/\s/g, '')) || 0;
}

/**
 * Společný modal pro číselníky diety (potraviny / aktivity): vlevo formulář
 * (nový / úprava), vpravo tabulka s vyhledáváním. Rozdíly dodává `spec`.
 */
function dietCatalogModal(spec) {
    return {
        spec: spec,
        el: null,
        modal: null,
        initialized: false,
        saving: false,
        items: [],
        editingId: 0,

        init() {
            if (this.initialized) {
                return;
            }

            const wrap = document.createElement('div');

            wrap.className = 'modal fade';
            wrap.id = spec.id;
            wrap.tabIndex = -1;
            wrap.setAttribute('aria-hidden', 'true');
            wrap.innerHTML = this.markup();
            document.body.appendChild(wrap);

            this.el = wrap;
            this.modal = new bootstrap.Modal(wrap);

            wrap.querySelector('#' + spec.formId).addEventListener('submit', (e) => {
                e.preventDefault();
                this.save();
            });

            wrap.querySelector('#' + spec.cancelId).addEventListener('click', () => this.resetForm());

            wrap.querySelector('#' + spec.searchId).addEventListener('input', () => this.renderList());

            wrap.querySelector('#' + spec.listId).addEventListener('click', (e) => {
                const editBtn = e.target.closest('[data-diet-catalog-edit]');
                const delBtn = e.target.closest('[data-diet-catalog-delete]');

                if (editBtn) {
                    this.edit(Number(editBtn.getAttribute('data-diet-catalog-edit')) || 0);
                } else if (delBtn) {
                    this.remove(Number(delBtn.getAttribute('data-diet-catalog-delete')) || 0);
                }
            });

            this.initialized = true;
        },

        markup() {
            return [
                '<div class="modal-dialog modal-dialog-centered modal-xl modal-dialog-scrollable">',
                '  <div class="modal-content">',
                '    <div class="modal-header">',
                '      <h5 class="modal-title">' + spec.title + '</h5>',
                '      <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavřít"></button>',
                '    </div>',
                '    <div class="modal-body">',
                '      <div class="row g-3">',
                '        <div class="col-12 col-lg-4">',
                '          <form id="' + spec.formId + '" autocomplete="off">',
                '            <input type="hidden" id="' + spec.hiddenId + '" value="">',
                '            <div class="small fw-semibold mb-2" id="' + spec.formTitleId + '"></div>',
                spec.formHtml(),
                '            <div class="d-flex gap-2 mt-3">',
                '              <button class="btn btn-primary" type="submit"><i class="bi bi-check-lg"></i> Uložit</button>',
                '              <button class="btn btn-outline-secondary d-none" type="button" id="' + spec.cancelId + '">Zrušit úpravu</button>',
                '            </div>',
                '          </form>',
                '        </div>',
                '        <div class="col-12 col-lg-8">',
                '          <div class="d-flex align-items-center justify-content-between gap-2 mb-2">',
                '            <span class="small text-body-secondary"><span id="' + spec.countId + '">0</span> položek</span>',
                '            <input class="form-control form-control-sm w-auto" id="' + spec.searchId + '" placeholder="Hledat…">',
                '          </div>',
                '          <div class="table-responsive" style="max-height:60vh">',
                '            <table class="table table-sm table-hover align-middle mb-0">',
                '              <thead class="table-light"><tr>' + spec.columns.map((c) => '<th>' + c + '</th>').join('')
                    + '<th class="text-end">Akce</th></tr></thead>',
                '              <tbody id="' + spec.listId + '"></tbody>',
                '            </table>',
                '          </div>',
                '        </div>',
                '      </div>',
                '    </div>',
                '    <div class="modal-footer">',
                '      <button type="button" class="btn btn-light" data-bs-dismiss="modal">Zavřít</button>',
                '    </div>',
                '  </div>',
                '</div>'
            ].join('');
        },

        /** Otevře modal – načte seznam, připraví prázdný formulář. */
        async open() {
            this.init();
            this.resetForm();
            this.el.querySelector('#' + spec.searchId).value = '';
            this.modal.show();
            await this.reload();
        },

        /** Načte seznam z API a překreslí tabulku. */
        async reload() {
            try {
                const rows = await Api.get('/api/diet.php', { action: spec.listAction });

                this.items = Array.isArray(rows) ? rows : [];
                this.renderList();

                // číselníky drží i Diet.state (select v modalu zápisu)
                if (spec.listAction === 'foods') {
                    Diet.state.foods = this.items;
                    Diet.state.foodsLoaded = true;
                } else {
                    Diet.state.activities = this.items;
                    Diet.state.activitiesLoaded = true;
                }
            } catch (e) {
                Ui.toast(spec.title + ' se nepodařilo načíst: ' + e.message, 'danger');
            }
        },

        renderList() {
            const tbody = this.el.querySelector('#' + spec.listId);
            const needle = this.el.querySelector('#' + spec.searchId).value.trim().toLowerCase();
            let shown = 0;

            tbody.textContent = '';

            this.items.forEach((item) => {
                if (needle && String(item.name).toLowerCase().indexOf(needle) === -1) {
                    return;
                }

                shown++;

                const tr = document.createElement('tr');

                spec.cells(item).forEach((cell, index) => {
                    const td = document.createElement('td');

                    td.className = index > 0 ? 'text-end' : 'fw-semibold';
                    td.textContent = String(cell);
                    tr.appendChild(td);
                });

                const actions = document.createElement('td');
                actions.className = 'text-end text-nowrap';

                const edit = document.createElement('button');
                edit.type = 'button';
                edit.className = 'btn btn-sm btn-outline-secondary';
                edit.title = 'Upravit';
                edit.setAttribute('data-diet-catalog-edit', String(item.id));
                edit.innerHTML = '<i class="bi bi-pencil"></i>';

                const del = document.createElement('button');
                del.type = 'button';
                del.className = 'btn btn-sm btn-outline-danger ms-1';
                del.title = 'Smazat';
                del.setAttribute('data-diet-catalog-delete', String(item.id));
                del.innerHTML = '<i class="bi bi-trash"></i>';

                actions.append(edit, del);
                tr.appendChild(actions);
                tbody.appendChild(tr);
            });

            this.el.querySelector('#' + spec.countId).textContent = String(shown);

            if (shown === 0) {
                const tr = document.createElement('tr');
                const td = document.createElement('td');

                td.colSpan = spec.columns.length + 1;
                td.className = 'text-center text-body-secondary py-4';
                td.textContent = spec.emptyText;
                tr.appendChild(td);
                tbody.appendChild(tr);
            }
        },

        resetForm() {
            this.editingId = 0;
            this.el.querySelector('#' + spec.formId).reset();
            this.el.querySelector('#' + spec.hiddenId).value = '';
            this.el.querySelector('#' + spec.formTitleId).textContent = spec.newTitle;
            this.el.querySelector('#' + spec.cancelId).classList.add('d-none');
        },

        edit(id) {
            const item = this.items.find((row) => Number(row.id) === Number(id));

            if (!item) {
                return;
            }

            this.editingId = item.id;
            this.el.querySelector('#' + spec.hiddenId).value = String(item.id);
            spec.fillForm(item, this.el);
            this.el.querySelector('#' + spec.formTitleId).textContent = spec.editTitle;
            this.el.querySelector('#' + spec.cancelId).classList.remove('d-none');
        },

        async save() {
            if (this.saving) {
                return;
            }

            const payload = spec.collect(this.el);

            payload.id = Number(this.el.querySelector('#' + spec.hiddenId).value) || 0;
            this.saving = true;

            try {
                await Api.post('/api/diet.php?action=' + spec.saveAction, payload);
                Ui.toast(spec.savedText);
                this.resetForm();
                await this.reload();
                Diet.notifyChanged();
            } catch (e) {
                Ui.toast(e.message, 'danger');
            } finally {
                this.saving = false;
            }
        },

        async remove(id) {
            const item = this.items.find((row) => Number(row.id) === Number(id));

            if (!item) {
                return;
            }

            const ok = await Ui.confirm(spec.deleteConfirm(item), 'Smazat');

            if (!ok) {
                return;
            }

            try {
                await Api.post('/api/diet.php?action=' + spec.deleteAction, { id: id });
                Ui.toast(spec.deletedText);

                if (this.editingId === Number(id)) {
                    this.resetForm();
                }

                await this.reload();
                Diet.notifyChanged();
            } catch (e) {
                Ui.toast(e.message, 'danger');
            }
        }
    };
}

/** Vstupní pole formuláře číselníku (label + number input). */
function dietFieldHtml(label, id) {
    return '<div class="col-6"><label class="form-label small" for="' + id + '">' + label + '</label>'
        + '<input type="number" class="form-control form-control-sm" id="' + id + '" min="0" step="1"></div>';
}

/** Modal číselníku potravin (Nastavení → Jídlo). */
const DietFoodModal = dietCatalogModal({
    id: 'dietFoodModal',
    title: 'Potraviny',
    formId: 'dietFoodForm',
    hiddenId: 'dietFoodId',
    formTitleId: 'dietFoodFormTitle',
    cancelId: 'dietFoodCancel',
    searchId: 'dietFoodSearch',
    listId: 'dietFoodList',
    countId: 'dietFoodCount',
    listAction: 'foods',
    saveAction: 'food_save',
    deleteAction: 'food_delete',
    columns: ['Název', 'kcal', 'B', 'S', 'C', 'T', 'MK'],
    emptyText: 'Žádná potravina neodpovídá filtru.',
    newTitle: 'Nová potravina',
    editTitle: 'Úprava potraviny',
    savedText: 'Potravina uložena.',
    deletedText: 'Potravina smazána.',
    deleteConfirm: (item) => 'Smazat potravinu „' + item.name + '“?',
    formHtml() {
        return [
            '<div class="mb-2">',
            '  <label class="form-label small" for="dietFoodName">Název</label>',
            '  <input class="form-control form-control-sm" id="dietFoodName" maxlength="120">',
            '</div>',
            '<div class="row g-2">',
            dietFieldHtml('kcal', 'dietFoodKcal'),
            dietFieldHtml('Bílkoviny (g)', 'dietFoodProtein'),
            dietFieldHtml('Sacharidy (g)', 'dietFoodCarbs'),
            dietFieldHtml('Cukry (g)', 'dietFoodSugar'),
            dietFieldHtml('Tuky (g)', 'dietFoodFat'),
            dietFieldHtml('M. kyseliny (g)', 'dietFoodFatty'),
            '</div>',
            '<div class="form-check mt-2">',
            '  <input class="form-check-input" type="checkbox" id="dietFoodFav">',
            '  <label class="form-check-label" for="dietFoodFav">Oblíbené (nahoře v nabídce)</label>',
            '</div>'
        ].join('');
    },
    fillForm(item, wrap) {
        wrap.querySelector('#dietFoodName').value = item.name;
        wrap.querySelector('#dietFoodKcal').value = item.kcal;
        wrap.querySelector('#dietFoodProtein').value = item.protein;
        wrap.querySelector('#dietFoodCarbs').value = item.carbs;
        wrap.querySelector('#dietFoodSugar').value = item.sugar;
        wrap.querySelector('#dietFoodFat').value = item.fat;
        wrap.querySelector('#dietFoodFatty').value = item.fatty;
        wrap.querySelector('#dietFoodFav').checked = !!item.fav;
    },
    collect(wrap) {
        return {
            name: wrap.querySelector('#dietFoodName').value,
            kcal: dietParseNumber(wrap.querySelector('#dietFoodKcal').value),
            protein: dietParseNumber(wrap.querySelector('#dietFoodProtein').value),
            carbs: dietParseNumber(wrap.querySelector('#dietFoodCarbs').value),
            sugar: dietParseNumber(wrap.querySelector('#dietFoodSugar').value),
            fat: dietParseNumber(wrap.querySelector('#dietFoodFat').value),
            fatty: dietParseNumber(wrap.querySelector('#dietFoodFatty').value),
            fav: wrap.querySelector('#dietFoodFav').checked
        };
    },
    cells(item) {
        return [item.name, Diet.fmtNum(item.kcal), Diet.fmtNum(item.protein), Diet.fmtNum(item.carbs),
            Diet.fmtNum(item.sugar), Diet.fmtNum(item.fat), Diet.fmtNum(item.fatty)];
    }
});

/** Modal číselníku aktivit (Nastavení → Výdej). */
const DietActivityModal = dietCatalogModal({
    id: 'dietActivityModal',
    title: 'Aktivity',
    formId: 'dietActivityForm',
    hiddenId: 'dietActivityId',
    formTitleId: 'dietActivityFormTitle',
    cancelId: 'dietActivityCancel',
    searchId: 'dietActivitySearch',
    listId: 'dietActivityList',
    countId: 'dietActivityCount',
    listAction: 'activities',
    saveAction: 'activity_save',
    deleteAction: 'activity_delete',
    columns: ['Název', 'kcal / h'],
    emptyText: 'Žádná aktivita neodpovídá filtru.',
    newTitle: 'Nová aktivita',
    editTitle: 'Úprava aktivity',
    savedText: 'Aktivita uložena.',
    deletedText: 'Aktivita smazána.',
    deleteConfirm: (item) => 'Smazat aktivitu „' + item.name + '“?',
    formHtml() {
        return [
            '<div class="mb-2">',
            '  <label class="form-label small" for="dietActivityName">Název</label>',
            '  <input class="form-control form-control-sm" id="dietActivityName" maxlength="120">',
            '</div>',
            '<div class="row g-2">',
            dietFieldHtml('kcal za hodinu', 'dietActivityKcal'),
            '</div>'
        ].join('');
    },
    fillForm(item, wrap) {
        wrap.querySelector('#dietActivityName').value = item.name;
        wrap.querySelector('#dietActivityKcal').value = item.kcal;
    },
    collect(wrap) {
        return {
            name: wrap.querySelector('#dietActivityName').value,
            kcal: dietParseNumber(wrap.querySelector('#dietActivityKcal').value)
        };
    },
    cells(item) {
        return [item.name, Diet.fmtNum(item.kcal)];
    }
});

