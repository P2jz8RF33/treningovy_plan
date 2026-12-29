/**
 * ActivityModal – modal „Nová aktivita“ (GPX data, fáze 2 + 4).
 *
 * Markup drží index.php (#addActivityModal), tenhle modul ho jen ovládá:
 *   - open()  – reset formuláře, načtení sportů (GET /api/sport_types.php),
 *               otevření modalu
 *   - close() – zavření modalu (formulář se čistí při hidden.bs.modal)
 *   - reset() – vyprázdní všechna pole, schová banner, hlášky i overlay
 *   - save()  – POST /api/gpx_activities.php (tabulka gpx_activities)
 *               + obnova pohledu (GpxCalendar.refresh), aby nová aktivita
 *               hned naskočila do kalendáře „GPX data“
 *
 * Nahrání souboru (drop / „Vybrat soubor“) jde na POST /api/activity_parse.php:
 * server soubor jen zparsuje (ActivityParser) a vrátí summary – nikam ho
 * neukládá. Z odpovědi se vyplní formulář, nad ním se objeví banner se
 * souhrnem (soubor, čas, km, bpm) a případné hlášky parseru (víc sportů,
 * chybějící HR…). Když soubor přečíst nejde, ukáže se alert-danger a formulář
 * zůstane prázdný (uživatel může vyplnit ručně).
 *
 * Vyplněná pole se podbarví (třída `is-filled`), aby bylo vidět, co přišlo
 * ze souboru. Uživatel je může dál upravovat – parser se znovu nespouští.
 *
 * Rozložení (fáze 23): modal je široký (modal-xl) a dvousloupcový – vlevo
 * formulář, vpravo nahoře dropzone a pod ním mapa trasy. Dropzone i první
 * sada údajů jsou tak vidět bez scrollování. Jakmile soubor obsahuje GPS
 * body (`track_points` z parseru), mapa hned vykreslí trasu; body se při
 * uložení posílají v `track_points` do gpx_activity_points.
 *
 * *
 * Uložení je záměrně mimo plánovač: aktivita z hodinek se zapíše jen do
 * GPX tabulky, do tréninků (day_trainings) se nepropisuje nic. Kadence se
 * posílá jako `avg_cadence` – jedno obecné číslo bez jednotky; jestli jde
 * o kroky/min nebo záběry/min, pozná uživatel podle sportu.
 *
 * Jediná výjimka je splnění cíle dne (POST /api/day_goal.php): po nahrání
 * souboru (a znovu při změně sportu / data / délky / času – GPX může mít
 * špatně zařazený sport) se ověří, jestli aktivita nepřekročila plánovaný
 * cíl dne (stejný sport, gpx délka > cíl délka a/nebo gpx čas > cíl čas).
 * Když ano, server trénink označí jako splněný a pod mapou se vypíše
 * „Cíl „…“ splněn.“ (i když už splněný byl – stav se mění jen jednou).
 *
 * Drag & drop: přetažení souboru přes modal zobrazí poloprůhledný overlay
 * („Přetáhni sem GPX/TCX“), drop ho schová a soubor zpracuje. Aby prohlížeč
 * soubor mimo modal neotevřel v nové kartě, visí na window preventDefault
 * pro dragover/drop – uvnitř modalu si drop zpracuje modal sám (handler na
 * .modal-content), takže globální pojistka nic neblokuje.
 */
const ActivityModal = {
    el: null,
    modal: null,
    initialized: false,
    /** Strážce globálního dragover/drop (aby nešel navěsit dvakrát). */
    guardBound: false,
    /** Naposledy načtený číselník sportů. */
    sports: [],
    /** Poslední nahraný soubor (po úspěšném parsování ho drží i banner). */
    file: null,
    /** Summary z parseru (POST /api/activity_parse.php) – raw JSON pro uložení. */
    parsed: null,
    /** Probíhá parsování souboru? (druhý drop se ignoruje) */
    parsing: false,
    /** Probíhá ukládání? (druhý klik na „Uložit“ se ignoruje) */
    saving: false,
    /** Pořadové číslo kontroly cíle dne (starší odpověď nesmí přepsat novější). */
    goalSeq: 0,
    /** Instance mapy trasy (GpxMap, fáze 23) – null = mapa není / Leaflet chybí. */
    map: null,
    /**
     * Pole formuláře -> klíče API (POST /api/gpx_activities.php).
     * Rychlosti jsou ve formuláři v km/h, do API jdou v m/s.
     */
    formFields: {
        activity_date: 'actDate',
        sport_type_id: 'actSport',
        duration_s: 'actDuration',
        moving_time_s: 'actMovingTime',
        distance_m: 'actDistance',
        avg_hr: 'actAvgHr',
        max_hr: 'actMaxHr',
        hr1_s: 'actHr1',
        hr2_s: 'actHr2',
        hr3_s: 'actHr3',
        hr4_s: 'actHr4',
        hr5_s: 'actHr5',
        avg_cadence: 'actCadence',
        calories: 'actCalories',
        elevation_gain_m: 'actElevGain',
        elevation_loss_m: 'actElevLoss',
        avg_speed_mps: 'actAvgSpeed',
        max_speed_mps: 'actMaxSpeed',
        avg_power_w: 'actAvgPower',
        max_power_w: 'actMaxPower'
    },
    /**
     * Pole zadaná jako čas „hh:mm:ss“ (do API jdou v sekundách).
     * Časy HR zón (hr1_s…hr5_s) jsou taky časy, jen se nepočítají do
     * pohybu – proto jsou v seznamu stejně jako duration/moving.
     */
    timeFields: ['duration_s', 'moving_time_s', 'hr1_s', 'hr2_s', 'hr3_s', 'hr4_s', 'hr5_s'],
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
            error: document.getElementById('activityParseError'),
            warnings: document.getElementById('activityParseWarnings'),
            sport: document.getElementById('actSport'),
            saveBtn: document.getElementById('activitySaveBtn'),
            pickBtn: document.getElementById('activityPickFileBtn'),
            fileInput: document.getElementById('activityFileInput'),
            fileName: document.getElementById('activityFileName'),
            dropzone: document.getElementById('activityDropzone'),
            map: document.getElementById('activityMap'),
            mapEmpty: document.getElementById('activityMapEmpty'),
            goal: document.getElementById('activityGoal')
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

            // po opravě hodnoty zmizí červené zvýraznění pole (is-invalid)
            this.els.form.addEventListener('input', (e) => {
                if (e.target && e.target.classList) {
                    e.target.classList.remove('is-invalid');
                }
            });
        }

        if (this.els.pickBtn) {
            this.els.pickBtn.addEventListener('click', () => this.pickFile());
        }

        // celý box dropzone je klikací (tlačítko „Vybrat soubor“ je uvnitř,
        // takže klik na něj nesmí otevřít picker dvakrát)
        if (this.els.dropzone) {
            this.els.dropzone.addEventListener('click', (e) => {
                if (e.target === this.els.pickBtn || (this.els.pickBtn && this.els.pickBtn.contains(e.target))) {
                    return;
                }

                this.pickFile();
            });

            this.els.dropzone.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    this.pickFile();
                }
            });
        }

        if (this.els.fileInput) {
            this.els.fileInput.addEventListener('change', async () => {
                const files = this.els.fileInput.files;

                await this.acceptFiles(files);

                // stejný soubor musí jít vybrat znovu (jinak change neproběhne)
                this.els.fileInput.value = '';
            });
        }

        this.bindDragEvents();

        // změna sportu / data / délky / času -> znovu ověřit splnění cíle dne
        // (GPX může mít špatně zařazený sport a uživatel ho v selectu opraví)
        ['actDate', 'actSport', 'actDistance', 'actDuration'].forEach((id) => {
            const field = document.getElementById(id);

            if (field) {
                field.addEventListener('change', () => this.checkGoal());
            }
        });

        // po otevření vzniká mapa – Leaflet potřebuje viditelný kontejner
        el.addEventListener('shown.bs.modal', () => {
            const map = this.initMap();

            if (map) {
                map.invalidate();
            }
        });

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
     * Vyprázdní formulář, schová banner, hlášky i overlay.
     * Volá se při každém otevření a po zavření modalu.
     */
    reset() {
        const form = this.els.form;

        this.file = null;
        this.parsed = null;
        this.parsing = false;
        this.saving = false;
        this.goalSeq++;

        if (form) {
            // reset() sám vrátí hodnoty na výchozí, ale u number inputů
            // s placeholderem zůstává prázdný string jen díky němu – proto
            // pole projdeme ještě jednou a vyčistíme je explicitně
            form.reset();

            Array.from(form.elements).forEach((field) => {
                field.classList.remove('is-invalid');
                field.classList.remove('is-filled');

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

        // případný spinner z nedokončeného ukládání / parsování nesmí zůstat viset
        Ui.loading(this.els.content, false);

        if (this.els.fileInput) {
            this.els.fileInput.value = '';
        }

        this.setFileName('');
        this.showOverlay(false);
        this.showBanner('');
        this.showError('');
        this.showWarnings(null);
        this.resetMap();
        this.showGoal([]);
    },

    /* ---------------- mapa trasy (Leaflet, fáze 23) ---------------- */

    /**
     * Vytvoří mapu nad #activityMap (jednou za otevření modalu).
     * Když Leaflet chybí, vrátí null a mapa se prostě nekreslí.
     *
     * @returns {Object|null} instance GpxMap
     */
    initMap() {
        if (this.map) {
            return this.map;
        }

        if (!this.els.map || typeof GpxMap === 'undefined') {
            return null;
        }

        this.map = GpxMap.create(this.els.map);

        return this.map;
    },

    /**
     * Vykreslí trasu z parseru (`track_points`) a přiblíží mapu.
     * Bez bodů mapu vyčistí a nechá u ní vysvětlující text.
     *
     * @param {Array<Array<number>>|null} points
     * @returns {number} počet nakreslených bodů (0 = žádná trasa)
     */
    drawMap(points) {
        const map = this.initMap();
        const cleaned = typeof GpxMap === 'undefined' ? [] : GpxMap.cleanPoints(points);

        if (!map) {
            return 0;
        }

        const count = map.setTracks(cleaned.length
            ? [{ id: 'activity', points: cleaned, color: GpxMap.color(0), weight: 4 }]
            : []);

        map.fit();

        if (this.els.map) {
            this.els.map.classList.toggle('is-empty', count === 0);
        }

        this.setMapText(count
            ? this.mapSummary(cleaned)
            : 'Soubor neobsahuje GPS body – trasu nejde zobrazit.');

        return count;
    },

    /** Text pod mapou: počet bodů a rozsah výšek ('' = výchozí popisek). */
    mapSummary(points) {
        const total = points.length;
        let min = null;
        let max = null;

        points.forEach((point) => {
            const ele = Number(point[2]);

            if (!isFinite(ele)) {
                return;
            }

            min = min === null ? ele : Math.min(min, ele);
            max = max === null ? ele : Math.max(max, ele);
        });

        const parts = ['Trasa: ' + total + ' bodů'];

        if (min !== null && max !== null) {
            parts.push('výška ' + Math.round(min) + '–' + Math.round(max) + ' m');
        }

        return parts.join(' · ');
    },

    /** Popisek pod mapou ('' = výchozí text). */
    setMapText(text) {
        if (!this.els.mapEmpty) {
            return;
        }

        this.els.mapEmpty.textContent = text || 'Trasa se zobrazí po nahrání souboru s GPS body.';
    },

    /** Zruší mapu a vrátí placeholder – při zavření modalu / novém souboru. */
    resetMap(message) {
        if (this.map) {
            this.map.destroy();
            this.map = null;
        }

        if (this.els.map) {
            this.els.map.classList.add('is-empty');
        }

        this.setMapText(message || '');
    },

    /* ---------------- splnění cíle dne (POST /api/day_goal.php) ---------------- */

    /**
     * Ověří, jestli nahraná aktivita nesplnila plánovaný cíl dne, a výsledek
     * vypíše pod mapu.
     *
     * Posílá datum, sport, délku a čas z formuláře; server najde trénink se
     * stejným sportem a překročeným cílem (gpx > cíl), označí ho jako splněný
     * a vrátí seznam splněných cílů. Když se něco nově označilo, obnoví se
     * pohled (kalendář / dashboard), aby byl splněný trénink hned vidět.
     *
     * Volá se po nahrání souboru a při změně sportu / data / délky / času.
     *
     * @returns {Promise<Object|null>} odpověď API (null = neúplné zadání / chyba)
     */
    async checkGoal() {
        const box = this.els.goal;

        if (!box) {
            return null;
        }

        const date = this.fieldValue('actDate');
        const sport = Number(this.fieldValue('actSport')) || 0;
        const rawDistance = this.fieldValue('actDistance');
        const distance = rawDistance === '' ? null : Number(rawDistance);
        const duration = Ui.parseTimeInput(this.fieldValue('actDuration')).value;
        const seq = ++this.goalSeq;

        // bez data a sportu není co ověřovat (cíl se nemá kam zapsat)
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || sport <= 0) {
            this.showGoal([]);

            return null;
        }

        let result;

        try {
            result = await Api.post('/api/day_goal.php', {
                date: date,
                sport_type_id: sport,
                distance_m: distance !== null && isFinite(distance) ? Math.round(distance) : null,
                duration_s: duration
            });
        } catch (e) {
            if (seq === this.goalSeq) {
                this.showGoal([]);
            }

            return null;
        }

        // mezitím proběhla novější kontrola (změna sportu / jiný soubor)
        if (seq !== this.goalSeq) {
            return null;
        }

        this.showGoal(result && Array.isArray(result.goals) ? result.goals : []);

        // nově označený splněný trénink -> překreslit kalendář / dashboard.
        // Při ukládání (save) se pohled obnoví až po POSTu aktivity – jeden
        // reload stačí a zbytečná obnova nezdrží samotné uložení.
        if (result && Array.isArray(result.marked) && result.marked.length > 0
            && this.saving !== true) {
            this.refreshView();
        }

        return result;
    },

    /**
     * Vypíše pod mapu splněné cíle (každý na vlastní řádek).
     * Prázdné pole / null pole schová.
     *
     * @param {Array<Object>|null} goals
     */
    showGoal(goals) {
        const box = this.els.goal;

        if (!box) {
            return;
        }

        const list = Array.isArray(goals) ? goals : [];

        box.textContent = '';
        this.toggleAlert(box, list.length > 0);

        list.forEach((goal) => {
            const line = document.createElement('div');
            line.textContent = this.goalText(goal);
            box.appendChild(line);
        });
    },

    /**
     * Text splněného cíle: „Cíl „Procházka“ (3 km) splněn.“
     * Popis cíle = co bylo potřeba splnit (délka a/nebo čas), jak to má
     * položka plánovaného tréninku.
     */
    goalText(goal) {
        const g = goal || {};
        const name = String(g.training_name || g.item_name || '').trim() || 'Trénink';
        const parts = [];

        if (Number(g.distance_m) > 0) {
            parts.push(Ui.fmtDistance(g.distance_m));
        }

        if (Number(g.time_s) > 0) {
            parts.push(Ui.fmtTime(g.time_s));
        }

        return 'Cíl „' + name + '“' + (parts.length ? ' (' + parts.join(', ') + ')' : '') + ' splněn.';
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

    /* ---------------- soubor -> parser -> formulář ---------------- */

    /** Tlačítko „Vybrat soubor“ – otevře systémový file picker. */
    pickFile() {
        if (this.els.fileInput) {
            this.els.fileInput.click();
        }
    },

    /**
     * Přijme soubor z dropzone / file pickeru.
     *
     * Když už je formulář z něčeho vyplněný, nejdřív se zeptá, jestli se má
     * obsah nahradit (data z předchozího souboru by se ztratila).
     *
     * @returns {Promise<File|null>} zpracovaný soubor (null = nic se nestalo)
     */
    async acceptFiles(list) {
        const file = list && list.length ? list[0] : null;

        if (!file || this.parsing) {
            return null;
        }

        if (this.hasData()) {
            const replace = await Ui.confirm('Nahradit data z předchozího souboru?', 'Nahradit');

            if (!replace) {
                return null;
            }
        }

        await this.parseFile(file);

        return file;
    },

    /**
     * Pošle soubor na server (POST /api/activity_parse.php) a podle odpovědi
     * vyplní formulář, banner a hlášky. Při chybě ukáže alert-danger a
     * formulář nechá prázdný.
     */
    async parseFile(file) {
        this.parsing = true;
        this.file = file;
        this.setFileName(file.name);
        this.showError('');
        Ui.loading(this.els.content, true);

        try {
            const result = await this.postFile(file);
            const data = (result && result.data) || {};
            const filename = (result && result.filename) || file.name;

            this.fillForm(data);
            this.showBanner(this.bannerText(filename, data));
            this.showWarnings(data.warnings);

            // mapa hned po parsování (body trasy z ActivityParseru)
            this.drawMap(data.track_points);

            // kontrola splnění cíle dne (stejný sport + překročená délka/čas)
            this.checkGoal();

            Ui.toast('Soubor „' + filename + '“ načten.', 'success');
        } catch (e) {
            const reason = String(e && e.message ? e.message : e).replace(/\.\s*$/, '');

            this.clearFields();
            this.parsed = null;
            this.file = null;
            this.setFileName('');
            this.showBanner('');
            this.showWarnings(null);
            this.showError('Soubor se nepodařilo přečíst: ' + reason + '. Vyplň data ručně.');
            this.resetMap('Soubor se nepodařilo přečíst – trasa není k dispozici.');
        } finally {
            Ui.loading(this.els.content, false);
            this.parsing = false;
        }
    },

    /**
     * Multipart POST s CSRF hlavičkou. Api.request() umí jen JSON, takže
     * nahrání souboru jde přes fetch přímo (chyby se chovají stejně jako u Api).
     *
     * @returns {Promise<{data: object, filename: string}>}
     */
    async postFile(file) {
        if (!Api.csrf) {
            await Api.init();
        }

        const body = new FormData();
        body.append('file', file);

        let res;

        try {
            res = await fetch(Api.base + '/api/activity_parse.php', {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    'Accept': 'application/json',
                    'X-CSRF-Token': Api.csrf
                },
                body: body
            });
        } catch (e) {
            throw new Error('server neodpovídá, zkontroluj připojení');
        }

        const raw = await res.text();
        let json = null;

        if (raw) {
            try {
                json = JSON.parse(raw);
            } catch (e) {
                json = null;
            }
        }

        if (!json) {
            throw new Error('neočekávaná odpověď serveru (HTTP ' + res.status + ')');
        }

        if (json.ok !== true) {
            const err = new Error(json.error || ('chyba ' + res.status));
            err.status = res.status;

            if (res.status === 401) {
                Api.redirectToLogin(json.redirect);
            }

            // neplatný / vypršelý CSRF token → při dalším pokusu se načte znovu
            if (res.status === 403 && /csrf/i.test(err.message)) {
                Api.csrf = null;
            }

            throw err;
        }

        return json.data || {};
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
        this.toggleAlert(this.els.banner, !!message);

        if (this.els.banner) {
            this.els.banner.textContent = message || '';
        }
    },

    /** Zobrazí / schová chybu parseru (alert-danger nahoře v modalu). */
    showError(message) {
        this.toggleAlert(this.els.error, !!message);

        if (this.els.error) {
            this.els.error.textContent = message || '';
        }
    },

    /**
     * Zobrazí hlášky parseru (alert-warning) – každá na vlastní řádek.
     * Prázdné pole / null alert schová.
     *
     * @param {string[]|null} list
     */
    showWarnings(list) {
        const el = this.els.warnings;
        const items = Array.isArray(list)
            ? list.filter((w) => w !== null && w !== undefined && String(w) !== '')
            : [];

        if (!el) {
            return;
        }

        el.textContent = '';
        this.toggleAlert(el, items.length > 0);

        if (!items.length) {
            return;
        }

        const head = document.createElement('div');
        head.className = 'fw-semibold mb-1';
        head.textContent = '⚠️ Soubor neobsahuje všechna data';
        el.appendChild(head);

        const body = document.createElement('div');
        body.className = 'small';
        items.forEach((w) => {
            const line = document.createElement('div');
            line.textContent = String(w);
            body.appendChild(line);
        });
        el.appendChild(body);
    },

    /** Alert show/hide – Bootstrap třída i inline styl (markup má display:none). */
    toggleAlert(el, on) {
        if (!el) {
            return;
        }

        el.classList.toggle('d-none', !on);
        el.style.display = on ? '' : 'none';
    },

    /* ---------------- vyplnění formuláře z parseru ---------------- */

    /**
     * Text banneru nad formulářem: „📎 soubor.tcx — 14:26, 5,2 km, 110 bpm“.
     * Null hodnoty se vynechají (u souboru bez HR tam bpm nebude).
     */
    bannerText(filename, data) {
        const d = data || {};
        const parts = [];

        const duration = Ui.fmtTime(d.duration_s);
        const distance = Ui.fmtDistance(d.distance_m);

        if (duration) {
            parts.push(duration);
        }

        if (distance) {
            parts.push(distance);
        }

        if (d.avg_hr !== null && d.avg_hr !== undefined && isFinite(Number(d.avg_hr)) && Number(d.avg_hr) > 0) {
            parts.push(Math.round(Number(d.avg_hr)) + ' bpm');
        }

        return '📎 ' + filename + (parts.length ? ' — ' + parts.join(', ') : '');
    },

    /**
     * Vyplní formulář summary z parseru. Null / chybějící hodnoty nechají
     * pole prázdné, vyplněná pole dostanou třídu `is-filled` (podbarvení),
     * aby uživatel viděl, co přišlo ze souboru.
     */
    fillForm(data) {
        const d = data || {};

        this.clearFields();

        this.setField('actDate', d.activity_date);
        this.setSport(d.activity_type_code);
        this.setField('actDuration', this.formatDuration(d.duration_s));
        this.setField('actStartedAt', this.toDateTimeLocal(d.started_at));
        this.setField('actMovingTime', this.formatDuration(d.moving_time_s));
        this.setField('actDistance', d.distance_m);
        this.setField('actAvgHr', d.avg_hr);
        this.setField('actMaxHr', d.max_hr);
        this.setField('actCalories', d.calories);
        this.setField('actCadence', d.avg_cadence);
        this.setField('actElevGain', d.elevation_gain_m);
        this.setField('actElevLoss', d.elevation_loss_m);
        this.setField('actAvgSpeed', this.mpsToKmh(d.avg_speed_mps));
        this.setField('actMaxSpeed', this.mpsToKmh(d.max_speed_mps));
        this.setField('actAvgPower', d.avg_power_w);
        this.setField('actMaxPower', d.max_power_w);

        // Časy v HR zónách – parser posílá ploché hr1_s…hr5_s v sekundách.
        // 0 s = v zóně nebyl čas (ukáže se 00:00:00), null = aktivita bez HR.
        Object.keys(this.formFields)
            .filter((key) => key.indexOf('hr') === 0)
            .forEach((key) => {
                const raw = d[key];
                const seconds = Number(raw);
                const empty = raw === null || raw === undefined || !isFinite(seconds);

                this.setField(
                    this.formFields[key],
                    empty ? null : (this.formatDuration(seconds) || '00:00:00')
                );
            });

        this.parsed = d;
    },

    /** Vyplní jedno pole (null/NaN/'' = nechá prázdné a bez podbarvení). */
    setField(id, value) {
        const el = document.getElementById(id);

        if (!el) {
            return null;
        }

        const empty = value === null || value === undefined || value === ''
            || (typeof value === 'number' && !isFinite(value));

        el.value = empty ? '' : String(value);
        el.classList.remove('is-invalid');
        el.classList.toggle('is-filled', !empty);

        return empty ? null : el.value;
    },

    /**
     * Vybere sport podle kódu z parseru (`activity_type_code`, např. „beh“).
     * Když kód v číselníku není, select zůstane na placeholderu.
     */
    setSport(code) {
        const select = this.els.sport;

        if (!select) {
            return null;
        }

        select.value = '';
        select.selectedIndex = 0;
        select.classList.remove('is-filled');

        if (!code) {
            return null;
        }

        const option = Array.from(select.options).find((o) => (o.dataset.code || '') === String(code));

        if (!option) {
            return null;
        }

        select.value = option.value;
        select.classList.add('is-filled');

        return option.value;
    },

    /** Vyprázdní pole formuláře (bez banneru a hlášek) – před novým vyplněním. */
    clearFields() {
        Object.keys(this.formFields).forEach((key) => {
            this.setField(this.formFields[key], null);
        });

        this.setField('actStartedAt', null);

        if (this.els.sport) {
            this.els.sport.value = '';
            this.els.sport.selectedIndex = 0;
            this.els.sport.classList.remove('is-filled');
        }
    },

    /** Má formulář už nějaká data? (rozhoduje o confirmu před nahrazením) */
    hasData() {
        const ids = Object.keys(this.formFields)
            .map((key) => this.formFields[key])
            .concat(['actStartedAt']);

        return ids.some((id) => this.fieldValue(id) !== '');
    },

    /** Sekundy -> „hh:mm:ss“ (prázdné/neplatné -> ''). */
    formatDuration(seconds) {
        const total = Number(seconds);

        if (!isFinite(total) || total <= 0) {
            return '';
        }

        const pad = (n) => String(n).padStart(2, '0');
        const h = Math.floor(total / 3600);
        const m = Math.floor((total % 3600) / 60);
        const s = Math.floor(total % 60);

        return pad(h) + ':' + pad(m) + ':' + pad(s);
    },

    /** m/s -> km/h pro formulář (1 desetinné místo, null = prázdno). */
    mpsToKmh(value) {
        const mps = Number(value);

        if (value === null || value === undefined || !isFinite(mps) || mps <= 0) {
            return null;
        }

        return Math.round(mps * 3.6 * 10) / 10;
    },

    /** „2026-05-17 08:12:33“ (nebo ISO) -> hodnota pro datetime-local. */
    toDateTimeLocal(value) {
        if (!value) {
            return null;
        }

        const text = String(value).replace(' ', 'T');

        return text.length >= 16 ? text.slice(0, 16) : null;
    },

    /* ---------------- ukládání (POST /api/gpx_activities.php) ---------------- */

    /** Hodnota pole jako trimnutý string ('' = pole v DOM není / prázdné). */
    fieldValue(id) {
        const el = document.getElementById(id);

        return el ? String(el.value).trim() : '';
    },

    /**
     * Posbírá formulář do těla requestu.
     *
     * Časy se parsují na sekundy (Ui.parseTimeInput), rychlosti přepočítají
     * z km/h na m/s (tak je ukládá API). Prázdné pole = null, ne 0.
     *
     * @returns {object}
     */
    collect() {
        const data = {};

        Object.keys(this.formFields).forEach((key) => {
            const raw = this.fieldValue(this.formFields[key]);

            if (raw === '') {
                data[key] = null;
                return;
            }

            if (key === 'activity_date') {
                data[key] = raw;
                return;
            }

            if (this.timeFields.indexOf(key) !== -1) {
                data[key] = Ui.parseTimeInput(raw).value;
                return;
            }

            if (key === 'avg_speed_mps' || key === 'max_speed_mps') {
                const kmh = Number(raw);
                data[key] = isFinite(kmh) ? Math.round((kmh / 3.6) * 1000) / 1000 : null;
                return;
            }

            const num = Number(raw);
            data[key] = isFinite(num) ? num : null;
        });

        // datetime-local ("2026-02-12T18:30") -> "2026-02-12 18:30"
        const startedAt = this.fieldValue('actStartedAt');
        data.started_at = startedAt === '' ? null : startedAt.replace('T', ' ');

        // RAW analýza z parseru (zóny, splity, kola) – ukládá se jen když
        // formulář vznikl z nahraného souboru; ručně zadaná aktivita ji nemá.
        //
        // Posílá se jako JSON string (ne objekt): produkční WAF rozpadá JSON
        // na argumenty a u delších tras (spousta splitů/kol) by request zase
        // spadl na 400. API string přijímá a dekóduje (opt_raw_json).
        if (this.parsed && this.parsed.raw_analysis_json) {
            data.raw_analysis_json = JSON.stringify(this.parsed.raw_analysis_json);
            data.analysis_version = this.parsed.raw_analysis_json.version || null;
        }

        // GPS body trasy (fáze 23) – kompaktní řetězec „lat,lon,ele;…“, ne
        // pole polí: WAF počítá každé číslo v JSONu jako argument a u 1080
        // bodů (3240 argumentů) vrátí 400 ještě před PHP. Viz GpxMap.packPoints.
        data.track_points = (this.parsed && typeof GpxMap !== 'undefined')
            ? GpxMap.packPoints(this.parsed.track_points)
            : null;

        return data;
    },

    /**
     * Kontrola povinných polí a základních vztahů (API validuje stejně,
     * ale chybu chceme ukázat hned u pole).
     *
     * @returns {{message: string, field: string}|null}
     */
    validate(data) {
        if (!data.activity_date) {
            return { message: 'Vyplň datum aktivity.', field: 'actDate' };
        }

        if (!data.sport_type_id) {
            return { message: 'Vyber sport.', field: 'actSport' };
        }

        const duration = Ui.parseTimeInput(this.fieldValue('actDuration'));

        if (!duration.ok) {
            return { message: 'Čas musí být ve formátu hh:mm nebo hh:mm:ss.', field: 'actDuration' };
        }

        if (!duration.value) {
            return { message: 'Čas musí být větší než nula.', field: 'actDuration' };
        }

        if (!Ui.parseTimeInput(this.fieldValue('actMovingTime')).ok) {
            return {
                message: 'Aktivní čas musí být ve formátu hh:mm nebo hh:mm:ss.',
                field: 'actMovingTime'
            };
        }

        if (data.avg_hr !== null && data.max_hr !== null && data.max_hr < data.avg_hr) {
            return { message: 'Max HR nemůže být menší než průměrné HR.', field: 'actMaxHr' };
        }

        // HR zóny: kontroluje se jen formát času. Součet proti celkovému času
        // se záměrně nehlídá – do formuláře i do DB jde přesně to, co dal
        // parser (součet se může o pár sekund rozejít a blokoval by uložení).
        for (const key of this.timeFields.filter((k) => k.indexOf('hr') === 0)) {
            const zone = Ui.parseTimeInput(this.fieldValue(this.formFields[key]));

            if (!zone.ok) {
                return {
                    message: 'Časy v HR zónách musí být ve formátu hh:mm nebo hh:mm:ss.',
                    field: this.formFields[key]
                };
            }
        }

        if (data.avg_power_w !== null && data.max_power_w !== null && data.max_power_w < data.avg_power_w) {
            return { message: 'Max výkon nemůže být menší než průměrný výkon.', field: 'actMaxPower' };
        }

        return null;
    },

    /** Zvýrazní pole s chybou a dá mu fokus. */
    markInvalid(field) {
        const el = document.getElementById(field);

        if (!el) {
            return;
        }

        el.classList.add('is-invalid');
        el.focus();
    },

    /**
     * Odešle aktivitu do gpx_activities (vlastní GPX data, plánovače se nic
     * netýká). Kadence jde jako `avg_cadence` – obecné číslo bez jednotky:
     * u běhu kroky/min, u plavání záběry/min, uživatel to pozná podle sportu.
     *
     * Po úspěchu: toast, zavření modalu a obnova pohledu (refreshView).
     */
    async save() {
        if (this.saving) {
            return;
        }

        const data = this.collect();
        const problem = this.validate(data);

        if (problem) {
            Ui.toast(problem.message, 'warning');
            this.markInvalid(problem.field);

            return;
        }

        this.saving = true;
        Ui.loading(this.els.content, true);

        try {
            // poslední kontrola cíle dne (kdyby uživatel hodnoty jen napsal a hned uložil)
            await this.checkGoal();

            const activity = await Api.post('/api/gpx_activities.php', data);

            Ui.toast('Aktivita uložena (' + Ui.fmtDate(activity.activity_date) + ').', 'success');
            this.close();
            this.refreshView();
        } catch (e) {
            Ui.toast('Aktivitu se nepodařilo uložit: ' + e.message, 'danger');
        } finally {
            Ui.loading(this.els.content, false);
            this.saving = false;
        }
    },

    /**
     * Obnoví pohled, který aktivitu zobrazuje (kalendář „GPX data“).
     *
     * Volá se po úspěšném uložení, aby se nová aktivita hned ukázala.
     * GpxCalendar.refresh() si sám zkontroluje, jestli je view v DOM
     * (když uživatel uložení spustil z jiné routy, je to jen no-op).
     */
    refreshView() {
        if (typeof GpxCalendar !== 'undefined' && typeof GpxCalendar.refresh === 'function') {
            GpxCalendar.refresh();
        }
    }
};

/*
 * Pojistka proti „přetáhni soubor kamkoli na stránku“: prohlížeč by soubor
 * otevřel v nové kartě. Váže se hned při načtení skriptu (ne až při otevření
 * modalu), jinak by první přetažení na stránku skončilo otevřením souboru.
 */
ActivityModal.bindGlobalDropGuard();
