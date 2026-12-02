/**
 * Library – knihovna tréninkových jednotek (pravý sloupec routy #/treninky).
 *
 * Stará se o načtení sportů a jednotek, filtr (sport + textové hledání)
 * a vykreslení karet. Data se drží v this.units; po každé CRUD akci se volá
 * loadUnits(), takže seznam je vždy v souladu se serverem.
 */
const Library = {
    units: [],
    sports: [],
    els: {},
    initialized: false,
    loading: false,

    /** Jednorázová inicializace – cache elementů a napojení eventů. */
    init() {
        if (this.initialized) {
            return;
        }

        this.els = {
            list: document.getElementById('unitsList'),
            sport: document.getElementById('librarySportFilter'),
            search: document.getElementById('librarySearch'),
            newBtn: document.getElementById('btnNewUnit')
        };

        if (this.els.sport) {
            this.els.sport.addEventListener('change', () => this.render());
        }

        if (this.els.search) {
            this.els.search.addEventListener('input', () => this.render());
        }

        if (this.els.newBtn) {
            this.els.newBtn.addEventListener('click', () => UnitModal.open(null));
        }

        if (this.els.list) {
            this.els.list.addEventListener('click', (e) => this.onListClick(e));
        }

        this.initialized = true;
    },

    /** Volá se při každém vstupu na #/treninky. */
    async activate() {
        this.init();
        await this.loadSports();
        await this.loadUnits();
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

        if (!this.els.list || this.loading) {
            return;
        }

        this.loading = true;
        Ui.loading(this.els.list, true);

        try {
            const data = await Api.get('/api/training_units.php');
            this.units = Array.isArray(data) ? data : [];
        } catch (e) {
            this.units = [];
            Ui.toast('Jednotky se nepodařilo načíst: ' + e.message, 'danger');
        } finally {
            Ui.loading(this.els.list, false);
            this.loading = false;
        }

        this.render();
    },

    /** Vykreslí seznam podle aktuálního filtru a hledání. */
    render() {
        if (!this.els.list) {
            return;
        }

        const sportId = this.els.sport ? this.els.sport.value : '';
        const query = this.normalize(this.els.search ? this.els.search.value : '');

        const visible = this.units.filter((unit) => {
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
            const empty = document.createElement('p');
            empty.className = 'text-muted small text-center py-3 mb-0';
            empty.textContent = this.units.length
                ? 'Nic nenalezeno.'
                : 'Zatím žádné jednotky. Přidej první tlačítkem „Nová jednotka“.';
            this.els.list.appendChild(empty);
            return;
        }

        const frag = document.createDocumentFragment();
        visible.forEach((unit) => frag.appendChild(this.buildCard(unit)));
        this.els.list.appendChild(frag);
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
        const parts = [];
        if (unit.distance_m) {
            parts.push(Ui.fmtDistance(unit.distance_m));
        }
        if (unit.time_s) {
            parts.push(Ui.fmtTime(unit.time_s));
        }
        meta.textContent = parts.length ? parts.join(' · ') : (unit.sport_name || '');

        body.append(name, meta);

        const actions = document.createElement('div');
        actions.className = 'unit-actions';
        actions.append(
            this.actionButton('add', 'bi-box-arrow-in-left', 'Přidat do šablony (připravujeme)', 'btn-light', true),
            this.actionButton('edit', 'bi-pencil', 'Upravit', 'btn-light', false),
            this.actionButton('delete', 'bi-trash', 'Smazat', 'btn-light text-danger', false)
        );

        card.append(icon, body, actions);

        return card;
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

    /** Delegovaný click na kartách – edit / delete. */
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
        const unit = this.units.find((item) => item.id === id);
        if (!unit) {
            return;
        }

        if (btn.dataset.action === 'edit') {
            UnitModal.open(unit);
        } else if (btn.dataset.action === 'delete') {
            this.removeUnit(unit);
        }
    },

    /** Smazání jednotky s potvrzením. */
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
