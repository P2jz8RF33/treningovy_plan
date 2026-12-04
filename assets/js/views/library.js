/**
 * Library – knihovna (routa #/treninky).
 *
 * Levá část  = šablony tréninků (trainings) – výběr, editace, mazání.
 * Střední    = složení vybrané šablony (training_items) – pořadí ▲▼, odebírání.
 * Pravá část = dostupné jednotky (training_units) – filtr, hledání, přidávání ⬅️.
 *
 * Veškerý stav drží Library.state; po každé CRUD akci se dotčená část načte
 * znovu ze serveru, takže UI je vždy v souladu s databází.
 */
const Library = {
    sports: [],
    state: {
        trainings: [],
        selectedTrainingId: null,
        units: [],
        trainingItems: []
    },
    els: {},
    initialized: false,
    busy: { units: false, trainings: false, items: false, reorder: false },

    /** Jednorázová inicializace – cache elementů a napojení eventů. */
    init() {
        if (this.initialized) {
            return;
        }

        this.els = {
            trainingsList: document.getElementById('trainingsList'),
            newTrainingBtn: document.getElementById('btnNewTraining'),
            compositionTitle: document.getElementById('compositionTitle'),
            compositionCount: document.getElementById('compositionCount'),
            compositionDesc: document.getElementById('compositionDescription'),
            compositionEmpty: document.getElementById('compositionEmpty'),
            itemsList: document.getElementById('trainingItemsList'),
            list: document.getElementById('unitsList'),
            sport: document.getElementById('librarySportFilter'),
            search: document.getElementById('librarySearch'),
            newBtn: document.getElementById('btnNewUnit')
        };

        if (this.els.sport) {
            this.els.sport.addEventListener('change', () => this.renderUnits());
        }

        if (this.els.search) {
            this.els.search.addEventListener('input', () => this.renderUnits());
        }

        if (this.els.newBtn) {
            this.els.newBtn.addEventListener('click', () => UnitModal.open(null));
        }

        if (this.els.newTrainingBtn) {
            this.els.newTrainingBtn.addEventListener('click', () => TrainingModal.open(null));
        }

        if (this.els.list) {
            this.els.list.addEventListener('click', (e) => this.onUnitsClick(e));
        }

        if (this.els.trainingsList) {
            this.els.trainingsList.addEventListener('click', (e) => this.onTrainingsClick(e));
            this.els.trainingsList.addEventListener('keydown', (e) => this.onTrainingsKeydown(e));
        }

        if (this.els.itemsList) {
            this.els.itemsList.addEventListener('click', (e) => this.onItemsClick(e));
        }

        this.initialized = true;
    },

    /** Volá se při každém vstupu na #/treninky. */
    async activate() {
        this.init();

        await this.loadSports();
        await this.loadTrainings();

        this.renderComposition();

        await this.loadUnits();
        await this.loadTrainingItems();
    },

    /** Načte sporty (jednou) a naplní filtr. */
    async loadSports() {
        if (this.sports.length) {
            return this.sports;
        }

        try {
            const data = await Api.get('/api/sport_types.php');
            this.sports = Array.isArray(data) ? data : [];
        } catch (e) {
            this.sports = [];
            Ui.toast('Sporty se nepodařilo načíst: ' + e.message, 'danger');
            return this.sports;
        }

        this.fillSportSelect(this.els.sport, true);

        return this.sports;
    },

    /**
     * Naplní <select> sporty.
     * @param {HTMLSelectElement|null} select
     * @param {boolean} withAll  přidat první option "Všechny sporty"
     */
    fillSportSelect(select, withAll) {
        if (!select) {
            return;
        }

        const current = select.value;
        select.textContent = '';

        if (withAll) {
            const all = document.createElement('option');
            all.value = '';
            all.textContent = 'Všechny sporty';
            select.appendChild(all);
        }

        this.sports.forEach((sport) => {
            const opt = document.createElement('option');
            opt.value = String(sport.id);
            opt.textContent = sport.name;
            select.appendChild(opt);
        });

        select.value = current;
    },

    /** Načte jednotky ze serveru a překreslí seznam. */
    async loadUnits() {
        this.init();

        if (!this.els.list || this.busy.units) {
            return;
        }

        this.busy.units = true;
        Ui.loading(this.els.list, true);

        try {
            const data = await Api.get('/api/training_units.php');
            this.state.units = Array.isArray(data) ? data : [];
        } catch (e) {
            this.state.units = [];
            Ui.toast('Jednotky se nepodařilo načíst: ' + e.message, 'danger');
        } finally {
            Ui.loading(this.els.list, false);
            this.busy.units = false;
        }

        this.renderUnits();
    },

    /** Vykreslí seznam dostupných jednotek podle filtru a hledání. */
    renderUnits() {
        if (!this.els.list) {
            return;
        }

        const sportId = this.els.sport ? this.els.sport.value : '';
        const query = this.normalize(this.els.search ? this.els.search.value : '');

        const visible = this.state.units.filter((unit) => {
            if (sportId && String(unit.sport_type_id) !== sportId) {
                return false;
            }
            if (query && this.normalize(unit.name).indexOf(query) === -1) {
                return false;
            }
            return true;
        });

        this.els.list.textContent = '';

        if (!visible.length) {
            this.els.list.appendChild(this.emptyHint(this.state.units.length
                ? 'Nic nenalezeno.'
                : 'Zatím žádné jednotky. Přidej první tlačítkem „Nová jednotka“.'));
            return;
        }

        const frag = document.createDocumentFragment();
        visible.forEach((unit) => frag.appendChild(this.buildCard(unit)));
        this.els.list.appendChild(frag);
    },

    /** Odstavec s hláškou pro prázdný seznam. */
    emptyHint(text) {
        const p = document.createElement('p');
        p.className = 'text-muted small text-center py-3 mb-0';
        p.textContent = text;

        return p;
    },

    /** Postaví kartu jedné jednotky (data jdou přes textContent, ne innerHTML). */
    buildCard(unit) {
        const card = document.createElement('div');
        card.className = 'unit-card';
        card.dataset.id = String(unit.id);

        if (unit.note) {
            card.title = unit.note;
        }

        const icon = document.createElement('div');
        icon.className = 'unit-icon';
        const iconEl = document.createElement('i');
        iconEl.className = 'bi ' + (unit.sport_icon || 'bi-dot');
        icon.appendChild(iconEl);

        const body = document.createElement('div');
        body.className = 'unit-body';

        const name = document.createElement('div');
        name.className = 'unit-name';
        name.textContent = unit.name;

        const meta = document.createElement('div');
        meta.className = 'unit-meta';
        meta.textContent = this.metaText(unit);

        body.append(name, meta);

        // ⬅️ Přidat do šablony – aktivní jen když je vybraná šablona
        const training = this.selectedTraining();
        const canAdd = training !== null;

        const actions = document.createElement('div');
        actions.className = 'unit-actions';
        actions.append(
            this.actionButton(
                'add',
                'bi-box-arrow-in-left',
                canAdd ? 'Přidat do šablony „' + training.name + '“' : 'Nejdřív vyber šablonu vlevo',
                canAdd ? 'btn-primary' : 'btn-light',
                !canAdd
            ),
            this.actionButton('edit', 'bi-pencil', 'Upravit', 'btn-light', false),
            this.actionButton('delete', 'bi-trash', 'Smazat', 'btn-light text-danger', false)
        );

        card.append(icon, body, actions);

        return card;
    },

    /** Text vedle názvu – vzdálenost · čas, jinak sport. */
    metaText(unit) {
        const parts = [];
        if (unit.distance_m) {
            parts.push(Ui.fmtDistance(unit.distance_m));
        }
        if (unit.time_s) {
            parts.push(Ui.fmtTime(unit.time_s));
        }

        return parts.length ? parts.join(' · ') : (unit.sport_name || '');
    },

    /** Pomocná tvorba tlačítka akce na kartě. */
    actionButton(action, iconClass, title, btnClass, disabled) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-sm ' + btnClass;
        btn.dataset.action = action;
        btn.title = title;
        btn.setAttribute('aria-label', title);
        btn.disabled = !!disabled;

        const icon = document.createElement('i');
        icon.className = 'bi ' + iconClass;
        btn.appendChild(icon);

        return btn;
    },

    /** Delegovaný click na kartách dostupných jednotek – add / edit / delete. */
    onUnitsClick(e) {
        const btn = e.target.closest('button[data-action]');
        if (!btn || btn.disabled) {
            return;
        }

        const card = btn.closest('.unit-card');
        if (!card) {
            return;
        }

        const id = Number(card.dataset.id);
        const unit = this.state.units.find((item) => item.id === id);
        if (!unit) {
            return;
        }

        if (btn.dataset.action === 'add') {
            this.addItemToTraining(unit);
        } else if (btn.dataset.action === 'edit') {
            UnitModal.open(unit);
        } else if (btn.dataset.action === 'delete') {
            this.removeUnit(unit);
        }
    },

    /** Smazání jednotky s potvrzením (a obnovení složení vybrané šablony). */
    async removeUnit(unit) {
        const ok = await Ui.confirm('Smazat jednotku „' + unit.name + '“?');
        if (!ok) {
            return;
        }

        try {
            await Api.delete('/api/training_units.php?id=' + unit.id);
            Ui.toast('Jednotka smazána.');
        } catch (e) {
            Ui.toast(e.message, 'danger');
            return;
        }

        await this.loadUnits();

        // jednotka mohla být ve složení – položky se serverem filtrují
        if (this.state.selectedTrainingId !== null) {
            await this.loadTrainingItems();
        }
    },

    // =============================================================
    // Šablony tréninků (levý sloupec)
    // =============================================================

    /** Načte šablony ze serveru, vykreslí je a pohlídá platnost výběru. */
    async loadTrainings() {
        this.init();

        if (!this.els.trainingsList || this.busy.trainings) {
            return;
        }

        this.busy.trainings = true;
        Ui.loading(this.els.trainingsList, true);

        try {
            const data = await Api.get('/api/trainings.php');
            this.state.trainings = Array.isArray(data) ? data : [];
        } catch (e) {
            this.state.trainings = [];
            Ui.toast('Šablony se nepodařilo načíst: ' + e.message, 'danger');
        } finally {
            Ui.loading(this.els.trainingsList, false);
            this.busy.trainings = false;
        }

        // vybraná šablona musí po obnovení seznamu stále existovat
        if (this.state.selectedTrainingId !== null
            && !this.state.trainings.some((t) => t.id === this.state.selectedTrainingId)) {
            this.state.selectedTrainingId = null;
            this.state.trainingItems = [];
        }

        this.renderTrainings();
        this.renderComposition();
    },

    /** Vrátí vybranou šablonu (nebo null). */
    selectedTraining() {
        const id = this.state.selectedTrainingId;

        return id === null ? null : (this.state.trainings.find((t) => t.id === id) || null);
    },

    /** Vykreslí seznam šablon vlevo. */
    renderTrainings() {
        if (!this.els.trainingsList) {
            return;
        }

        this.els.trainingsList.textContent = '';

        if (!this.state.trainings.length) {
            this.els.trainingsList.appendChild(
                this.emptyHint('Zatím žádné šablony. Vytvoř první tlačítkem „Nový trénink“.')
            );
            return;
        }

        const frag = document.createDocumentFragment();
        this.state.trainings.forEach((training) => frag.appendChild(this.buildTrainingCard(training)));
        this.els.trainingsList.appendChild(frag);
    },

    /** Karta šablony – klikatelná, vybraná je zvýrazněná. */
    buildTrainingCard(training) {
        const isSelected = training.id === this.state.selectedTrainingId;

        const card = document.createElement('div');
        card.className = 'training-card';
        card.dataset.id = String(training.id);
        card.tabIndex = 0;
        card.setAttribute('role', 'button');
        card.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
        card.classList.toggle('is-selected', isSelected);

        if (training.description) {
            card.title = training.description;
        }

        const body = document.createElement('div');
        body.className = 'training-body';

        const name = document.createElement('div');
        name.className = 'training-name';
        name.textContent = training.name;
        body.appendChild(name);

        if (training.description) {
            const desc = document.createElement('div');
            desc.className = 'training-desc';
            desc.textContent = training.description;
            body.appendChild(desc);
        }

        const actions = document.createElement('div');
        actions.className = 'unit-actions';
        actions.append(
            this.actionButton('edit-training', 'bi-pencil', 'Upravit šablonu', 'btn-light', false),
            this.actionButton('delete-training', 'bi-trash', 'Smazat šablonu', 'btn-light text-danger', false)
        );

        card.append(body, actions);

        return card;
    },

    /** Click na kartu šablony = výběr, na tlačítka = edit / delete. */
    onTrainingsClick(e) {
        const card = e.target.closest('.training-card');
        if (!card) {
            return;
        }

        const id = Number(card.dataset.id);
        const training = this.state.trainings.find((t) => t.id === id);
        if (!training) {
            return;
        }

        const btn = e.target.closest('button[data-action]');
        if (!btn) {
            this.selectTraining(training.id === this.state.selectedTrainingId ? null : training.id);
            return;
        }

        if (btn.disabled) {
            return;
        }

        if (btn.dataset.action === 'edit-training') {
            TrainingModal.open(training);
        } else if (btn.dataset.action === 'delete-training') {
            this.removeTraining(training);
        }
    },

    /** Enter / mezerník na kartě šablony = výběr (klávesová dostupnost). */
    onTrainingsKeydown(e) {
        if (e.key !== 'Enter' && e.key !== ' ') {
            return;
        }

        const card = e.target.closest('.training-card');
        if (!card || e.target.closest('button')) {
            return;
        }

        e.preventDefault();

        const id = Number(card.dataset.id);
        this.selectTraining(id === this.state.selectedTrainingId ? null : id);
    },

    /**
     * Vybere šablonu (null = odznačit) a načte její složení.
     */
    async selectTraining(id) {
        const next = (id === null || id === undefined) ? null : Number(id);

        this.state.selectedTrainingId = (next !== null && this.state.trainings.some((t) => t.id === next))
            ? next
            : null;
        this.state.trainingItems = [];

        this.renderTrainings();
        this.renderComposition();
        this.renderUnits();

        await this.loadTrainingItems();
    },

    // =============================================================
    // Složení šablony (střední sloupec)
    // =============================================================

    /** Hlavička + popis + seznam položek vybrané šablony. */
    renderComposition() {
        const training = this.selectedTraining();

        if (this.els.compositionTitle) {
            this.els.compositionTitle.textContent = training ? training.name : 'Složení';
        }

        if (this.els.compositionDesc) {
            const desc = (training && training.description) ? training.description : '';
            this.els.compositionDesc.textContent = desc;
            this.els.compositionDesc.classList.toggle('d-none', desc === '');
        }

        this.renderItems();
    },

    /** Vykreslí položky složení (nebo prázdný stav). */
    renderItems() {
        if (!this.els.itemsList) {
            return;
        }

        const training = this.selectedTraining();
        const items = this.state.trainingItems;

        this.els.itemsList.textContent = '';

        if (this.els.compositionCount) {
            this.els.compositionCount.textContent = String(items.length);
        }

        let emptyText = '';
        if (!training) {
            emptyText = 'Vyber trénink vlevo a přidej jednotky zprava';
        } else if (!items.length) {
            emptyText = 'Šablona je prázdná – přidej jednotky tlačítkem ⬅️ vpravo';
        }

        if (this.els.compositionEmpty) {
            this.els.compositionEmpty.textContent = emptyText;
            this.els.compositionEmpty.classList.toggle('d-none', emptyText === '');
        }

        if (!items.length) {
            return;
        }

        const frag = document.createDocumentFragment();
        items.forEach((item, index) => frag.appendChild(this.buildItemCard(item, index, items.length)));
        this.els.itemsList.appendChild(frag);
    },

    /** Karta položky ve složení – stejný vzhled jako vpravo, navíc ▲▼ a ➡️. */
    buildItemCard(item, index, total) {
        const card = document.createElement('div');
        card.className = 'unit-card';
        card.dataset.id = String(item.id);

        if (item.note) {
            card.title = item.note;
        }

        const icon = document.createElement('div');
        icon.className = 'unit-icon';
        const iconEl = document.createElement('i');
        iconEl.className = 'bi ' + (item.sport_icon || 'bi-dot');
        icon.appendChild(iconEl);

        const body = document.createElement('div');
        body.className = 'unit-body';

        const name = document.createElement('div');
        name.className = 'unit-name';
        name.textContent = item.name;

        const meta = document.createElement('div');
        meta.className = 'unit-meta';
        meta.textContent = this.metaText(item);

        body.append(name, meta);

        const actions = document.createElement('div');
        actions.className = 'unit-actions';
        actions.append(
            this.actionButton('up', 'bi-arrow-up', 'Posunout nahoru', 'btn-light', index === 0),
            this.actionButton('down', 'bi-arrow-down', 'Posunout dolů', 'btn-light', index === total - 1),
            this.actionButton('remove', 'bi-box-arrow-right', 'Odebrat ze šablony', 'btn-light text-danger', false)
        );

        card.append(icon, body, actions);

        return card;
    },

    /** Načte položky vybrané šablony ze serveru. */
    async loadTrainingItems() {
        this.init();

        const id = this.state.selectedTrainingId;

        if (id === null) {
            this.state.trainingItems = [];
            this.renderItems();
            return;
        }

        if (this.busy.items) {
            return;
        }

        this.busy.items = true;

        if (this.els.itemsList) {
            Ui.loading(this.els.itemsList, true);
        }

        try {
            const data = await Api.get('/api/training_items.php', { training_id: id });

            // odpověď může dorazit až po přepnutí na jinou šablonu
            if (this.state.selectedTrainingId === id) {
                this.state.trainingItems = Array.isArray(data) ? data : [];
            }
        } catch (e) {
            if (this.state.selectedTrainingId === id) {
                this.state.trainingItems = [];
            }
            Ui.toast('Složení šablony se nepodařilo načíst: ' + e.message, 'danger');
        } finally {
            if (this.els.itemsList) {
                Ui.loading(this.els.itemsList, false);
            }
            this.busy.items = false;
        }

        this.renderItems();
    },

    /** Click ve složení – ▲ ▼ posun, ➡️ odebrání. */
    onItemsClick(e) {
        const btn = e.target.closest('button[data-action]');
        if (!btn || btn.disabled) {
            return;
        }

        const card = btn.closest('.unit-card');
        if (!card) {
            return;
        }

        const id = Number(card.dataset.id);
        const index = this.state.trainingItems.findIndex((item) => item.id === id);
        if (index === -1) {
            return;
        }

        const action = btn.dataset.action;
        const last = this.state.trainingItems.length - 1;

        if (action === 'remove') {
            this.removeItem(this.state.trainingItems[index]);
        } else if (action === 'up' && index > 0) {
            this.reorderItem(index, index - 1);
        } else if (action === 'down' && index < last) {
            this.reorderItem(index, index + 1);
        }
    },

    /**
     * Posune položku a hned pošle nové pořadí na server.
     * @param {number} from  aktuální index
     * @param {number} to    nový index
     */
    async reorderItem(from, to) {
        const trainingId = this.state.selectedTrainingId;

        if (trainingId === null || this.busy.reorder) {
            return;
        }

        const ids = this.state.trainingItems.map((item) => item.id);
        const moved = ids.splice(from, 1)[0];
        ids.splice(to, 0, moved);

        this.busy.reorder = true;

        try {
            const data = await Api.post('/api/training_items.php?action=reorder', {
                training_id: trainingId,
                ordered_ids: ids
            });

            if (this.state.selectedTrainingId === trainingId) {
                this.state.trainingItems = Array.isArray(data) ? data : this.state.trainingItems;
            }

            this.renderItems();
        } catch (e) {
            Ui.toast(e.message, 'danger');
            await this.loadTrainingItems();
        } finally {
            this.busy.reorder = false;
        }
    },

    /** Odebere položku ze šablony (jednotka v knihovně zůstává). */
    async removeItem(item) {
        try {
            await Api.delete('/api/training_items.php?id=' + item.id);
            Ui.toast('„' + item.name + '“ odebráno ze šablony.');
        } catch (e) {
            Ui.toast(e.message, 'danger');
        }

        await this.loadTrainingItems();
    },

    /** Přidá jednotku na konec vybrané šablony (⬅️ na kartě vpravo). */
    async addItemToTraining(unit) {
        const trainingId = this.state.selectedTrainingId;

        if (trainingId === null) {
            Ui.toast('Nejdřív vyber šablonu vlevo.', 'warning');
            return;
        }

        try {
            await Api.post('/api/training_items.php', {
                training_id: trainingId,
                training_unit_id: unit.id
            });
            Ui.toast('„' + unit.name + '“ přidáno do šablony.');
        } catch (e) {
            Ui.toast(e.message, 'danger');
            return;
        }

        await this.loadTrainingItems();
    },

    /** Smazání šablony s potvrzením (soft delete na serveru). */
    async removeTraining(training) {
        const ok = await Ui.confirm('Smazat šablonu „' + training.name + '“?');
        if (!ok) {
            return;
        }

        try {
            await Api.delete('/api/trainings.php?id=' + training.id);
            Ui.toast('Šablona smazána.');
        } catch (e) {
            Ui.toast(e.message, 'danger');
            return;
        }

        if (this.state.selectedTrainingId === training.id) {
            this.state.selectedTrainingId = null;
            this.state.trainingItems = [];
        }

        await this.loadTrainings();
        this.renderUnits();
    },

    /**
     * Volá UnitModal po uložení jednotky – obnoví knihovnu i složení
     * (upravený název/čas se musí projevit i ve středním sloupci).
     */
    async reloadAfterUnitChange() {
        await this.loadUnits();

        if (this.state.selectedTrainingId !== null) {
            await this.loadTrainingItems();
        }
    },

    /**
     * Volá SportModal po změně číselníku sportů – zahodí cache sportů,
     * načte je znovu (kvůli názvům/ikonám u jednotek) a překreslí filtr
     * i seznamy, které sport zobrazují. Volá se jen když je knihovna
     * inicializovaná (jinak si sporty načte sama při prvním vstupu).
     */
    async reloadAfterSportChange() {
        this.sports = [];

        if (!this.initialized) {
            return;
        }

        await this.loadSports();
        this.fillSportSelect(this.els.sport, true);

        await this.loadUnits();

        if (this.state.selectedTrainingId !== null) {
            await this.loadTrainingItems();
        }
    },


    /** Text pro hledání – bez diakritiky a malými písmeny. */
    normalize(text) {
        return String(text === null || text === undefined ? '' : text)
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim();
    }
};
