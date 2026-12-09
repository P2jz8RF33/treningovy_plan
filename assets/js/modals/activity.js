/**
 * ActivityModal – modal „Nová aktivita“ (fáze 2).
 *
 * Markup drží index.php (#addActivityModal), tenhle modul ho jen ovládá:
 *   - open()  – reset formuláře, načtení sportů (GET /api/sport_types.php),
 *               otevření modalu
 *   - close() – zavření modalu (formulář se čistí při hidden.bs.modal)
 *   - reset() – vyprázdní všechna pole, schová banner i dropzone overlay
 *
 * Drag & drop (fáze 2 = jen vizuál): přetažení souboru přes modal zobrazí
 * poloprůhledný overlay („Přetáhni sem GPX/TCX“), drop / odjezd myší ho zase
 * schová. Aby prohlížeč soubor mimo modal neotevřel v nové kartě, visí na
 * window preventDefault pro dragover/drop – uvnitř modalu si drop zpracuje
 * modal sám (handler na .modal-content), takže globální pojistka nic neblokuje.
 *
 * Fáze 2 záměrně NEparsuje a NEukládá: „Uložit“ jen zavře modal s hláškou.
 */
const ActivityModal = {
    el: null,
    modal: null,
    initialized: false,
    /** Strážce globálního dragover/drop (aby nešel navěsit dvakrát). */
    guardBound: false,
    /** Naposledy načtený číselník sportů. */
    sports: [],
    /** Přetažený / vybraný soubor – zpracuje se až ve fázi 4. */
    file: null,
    /** Cache prvků modalu (plní init). */
    els: {},

    /** Cache elementů modalu a napojení eventů (jednou). */
    init() {
        if (this.initialized) {
            return;
        }

        const el = document.getElementById('addActivityModal');

        // markup nemusí být v DOM (testy si staví jen část stránky)
        if (!el) {
            return;
        }

        this.el = el;
        this.els = {
            body: document.getElementById('addActivityBody'),
            content: el.querySelector('.modal-content'),
            form: document.getElementById('addActivityForm'),
            banner: document.getElementById('activitySourceBanner'),
            more: document.getElementById('activityMoreFields'),
            moreBtn: document.getElementById('activityMoreBtn'),
            sport: document.getElementById('actSport'),
            saveBtn: document.getElementById('activitySaveBtn'),
            pickBtn: document.getElementById('activityPickFileBtn'),
            fileInput: document.getElementById('activityFileInput'),
            fileName: document.getElementById('activityFileName')
        };

        this.modal = new bootstrap.Modal(el);

        if (this.els.saveBtn) {
            this.els.saveBtn.addEventListener('click', () => this.save());
        }

        // Enter ve formuláři nesmí stránku odeslat (modal nemá method/action)
        if (this.els.form) {
            this.els.form.addEventListener('submit', (e) => {
                e.preventDefault();
                this.save();
            });
        }

        if (this.els.pickBtn) {
            this.els.pickBtn.addEventListener('click', () => this.pickFile());
        }

        if (this.els.fileInput) {
            this.els.fileInput.addEventListener('change', () => {
                this.acceptFiles(this.els.fileInput.files);
            });
        }

        this.bindDragEvents();

        // po zavření (×, Zrušit, Uložit, Esc) nesmí v modalu zůstat rezidua
        el.addEventListener('hidden.bs.modal', () => this.reset());

        this.initialized = true;
    },

    /** Drag & drop nad obsahem modalu – jen overlay, žádné nahrávání. */
    bindDragEvents() {
        const content = this.els.content;

        if (!content) {
            return;
        }

        ['dragenter', 'dragover'].forEach((type) => {
            content.addEventListener(type, (e) => {
                e.preventDefault();
                this.showOverlay(true);
            });
        });

        // dragleave chodí i při přechodu mezi potomky – schováme, až když
        // kurzor opravdu opustí obsah modalu (relatedTarget mimo obsah)
        content.addEventListener('dragleave', (e) => {
            const next = e.relatedTarget;

            if (next && content.contains(next)) {
                return;
            }

            this.showOverlay(false);
        });

        content.addEventListener('drop', (e) => {
            e.preventDefault();
            this.showOverlay(false);
            this.acceptFiles(e.dataTransfer ? e.dataTransfer.files : null);
        });

        content.addEventListener('dragend', () => this.showOverlay(false));
    },

    /**
     * Globální pojistka: mimo modal prohlížeč soubor neotevře (jinak by
     * přetažení na stránku otevřelo obrázek/PDF v nové kartě).
     */
    bindGlobalDropGuard() {
        if (this.guardBound || typeof window === 'undefined') {
            return;
        }

        this.guardBound = true;

        window.addEventListener('dragover', (e) => e.preventDefault());
        window.addEventListener('drop', (e) => e.preventDefault());
    },

    /* ---------------- otevírání / zavírání ---------------- */

    /** Otevře modal s prázdným formulářem a načte sporty do selectu. */
    async open() {
        this.init();

        if (!this.modal) {
            return;
        }

        this.reset();
        this.modal.show();

        await this.loadSports();
    },

    /** Zavře modal (formulář vyčistí až hidden.bs.modal -> reset()). */
    close() {
        if (this.modal) {
            this.modal.hide();
        }
    },

    /**
     * Vyprázdní formulář, schová banner i overlay a zruší „Více údajů“.
     * Volá se při každém otevření a po zavření modalu.
     */
    reset() {
        const form = this.els.form;

        this.file = null;

        if (form) {
            // reset() sám vrátí hodnoty na výchozí, ale u number inputů
            // s placeholderem zůstává prázdný string jen díky němu – proto
            // pole projdeme ještě jednou a vyčistíme je explicitně
            form.reset();

            Array.from(form.elements).forEach((field) => {
                if (field.tagName === 'SELECT') {
                    field.selectedIndex = 0;
                } else if (field.type === 'checkbox' || field.type === 'radio') {
                    field.checked = field.defaultChecked;
                } else {
                    field.value = '';
                }
            });

            form.classList.remove('was-validated');
        }

        if (this.els.fileInput) {
            this.els.fileInput.value = '';
        }

        this.setFileName('');
        this.showOverlay(false);
        this.showBanner('');
        this.hideMore();
    },

    /* ---------------- sporty ---------------- */

    /** GET /api/sport_types.php -> naplní select sportů. */
    async loadSports() {
        const select = this.els.sport;

        if (!select) {
            return [];
        }

        this.fillSports([], 'Načítám sporty…');

        try {
            const data = await Api.get('/api/sport_types.php');
            this.sports = Array.isArray(data) ? data : [];
        } catch (e) {
            this.sports = [];
            this.fillSports([], 'Sporty se nepodařilo načíst');
            Ui.toast('Sporty se nepodařilo načíst: ' + e.message, 'danger');
            return this.sports;
        }

        this.fillSports(this.sports, '— vyber sport —');

        return this.sports;
    },

    /** Naplní select sporty (první položka = placeholder s prázdnou hodnotou). */
    fillSports(sports, placeholder) {
        const select = this.els.sport;

        if (!select) {
            return;
        }

        select.textContent = '';

        const empty = document.createElement('option');
        empty.value = '';
        empty.textContent = placeholder;
        select.appendChild(empty);

        (sports || []).forEach((sport) => {
            const option = document.createElement('option');
            option.value = String(sport.id);
            option.textContent = sport.name;

            if (sport.code) {
                option.dataset.code = sport.code;
            }

            select.appendChild(option);
        });

        select.value = '';
    },

    /* ---------------- soubor (zatím bez parsování) ---------------- */

    /** Tlačítko „Vybrat soubor“ – otevře systémový file picker. */
    pickFile() {
        if (this.els.fileInput) {
            this.els.fileInput.click();
        }
    },

    /**
     * Přijme soubor z dropzone / file pickeru. Zatím ho jen zapamatuje
     * a zobrazí název – parsování i nahrání přijdou ve fázi 4.
     */
    acceptFiles(list) {
        const file = list && list.length ? list[0] : null;

        if (!file) {
            return null;
        }

        this.file = file;
        this.setFileName(file.name);
        Ui.toast('Soubor „' + file.name + '“ přijat – zpracování přijde v další fázi.', 'info');

        return file;
    },

    /** Popisek vybraného souboru vedle tlačítka ('' = „žádný soubor“). */
    setFileName(name) {
        if (this.els.fileName) {
            this.els.fileName.textContent = name || 'žádný soubor';
        }
    },

    /* ---------------- stav UI ---------------- */

    /** Zobrazí / schová dropzone overlay (třída na .modal-body). */
    showOverlay(on) {
        if (this.els.body) {
            this.els.body.classList.toggle('dragging-over', !!on);
        }
    },

    /** Zobrazí / schová banner zdroje dat ('' = schovat). */
    showBanner(message) {
        const el = this.els.banner;

        if (!el) {
            return;
        }

        el.textContent = message || '';
        el.classList.toggle('d-none', !message);
        el.style.display = message ? '' : 'none';
    },

    /** Zabalí sekci „Více údajů“ (i s aria-expanded na tlačítku). */
    hideMore() {
        const el = this.els.more;

        if (!el) {
            return;
        }

        if (typeof bootstrap !== 'undefined' && bootstrap.Collapse
            && typeof bootstrap.Collapse.getOrCreateInstance === 'function') {
            bootstrap.Collapse.getOrCreateInstance(el, { toggle: false }).hide();
        } else {
            el.classList.remove('show');
        }

        if (this.els.moreBtn) {
            this.els.moreBtn.setAttribute('aria-expanded', 'false');
        }
    },

    /* ---------------- ukládání (zatím jen hláška) ---------------- */

    /**
     * Fáze 2: parsování ani ukládání ještě není, tlačítko jen zavře modal.
     * Reálná validace přijde ve fázi 5.
     */
    save() {
        Ui.toast('Zatím neimplementováno.', 'info');
        this.close();
    }
};

/*
 * Pojistka proti „přetáhni soubor kamkoli na stránku“: prohlížeč by soubor
 * otevřel v nové kartě. Váže se hned při načtení skriptu (ne až při otevření
 * modalu), jinak by první přetažení na stránku skončilo otevřením souboru.
 */
ActivityModal.bindGlobalDropGuard();
