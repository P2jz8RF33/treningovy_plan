/**
 * App – start aplikace, hash router a navbar s plány.
 * Routy: #/dashboard (výchozí – Přehled: plán + GPX), #/dieta (jídelníček),
 * #/kalendar, #/treninky, #/stats, #/gpx_data, #/gpx_stats
 *
 * Navbar (přepracováno) má vlevo značku (klik = dashboard), za ní odkaz
 * „Dashboard“, „Příjem/výdej“ (dieta) a dva dropdowny – plánování (Tréninkové
 * plány / Knihovna / Statistiky) a GPX (GPX data / Statistiky GPX) – a vpravo
 * „Přidat GPX“ + „Přidat příjem/výdej“ (dieta) a menu uživatele.
 * Výběr aktuálního plánu a Akce plánu jsou ve vlastní liště
 * kalendáře (#calendarToolbar v index.php); dashboard má svou lištu
 * (#dashToolbar, obsluhuje assets/js/dashboard.js). Všechny handlery visí na
 * ID, takže přeskládání navbaru JS nijak nemění:
 *   #btnNewPlan, #btnSetDefaultPlan, #btnCopyPlan, #btnDeletePlan,
 *   #btnEditSports, #btnLogout, #plansDropdownMenu.
 *
 * Dashboard (#/dashboard) je výchozí pohled: markup drží index.php
 * (#view-dashboard), logiku assets/js/dashboard.js (modul Dashboard).
 * App.route() na tuhle routu volá Dashboard.activate(); po každé změně dat
 * (plán, trénink, aktivita) se dashboard překreslí díky obalení
 * App.refreshCalendar / App.renderPlans / GpxCalendar.refresh v dashboard.js.
 *
 * Plány: App.loadPlans() načte GET /api/plans.php, naplní dropdown a vybere
 * výchozí plán (is_default) nebo první v seznamu. App.selectPlan(id) přepne
 * aktuální plán; tlačítka v navbaru volají setDefaultPlan() / deletePlan() /
 * otevření CopyPlanModal (kopie plánu, fáze 17).
 *
 * Sporty: tlačítko „Editovat sporty“ (dropdown Akce plánu) otevírá SportModal –
 * správu číselníku sportů (nový / upravit / smazat, assets/js/modals/sport.js).
 *
 * Uživatel: dropdown na konci navbaru nese jméno ze session a odhlášení
 * (POST /api/auth.php?action=logout, CSRF jako u ostatních POSTů).
 *
 * Kalendář: App.refreshCalendar() překreslí views/calendar.js pro currentPlanId
 * a k tomu agendu dne (fáze 16). Volá se po výběru plánu, po smazání, při
 * každém vstupu na #/kalendar a po každé změně z modalu dne (níže).
 *
 * Nová aktivita („GPX data“, fáze 2/4): tlačítko „+ Přidat“ v navbaru
 * (#btnAddActivity) otevírá modal #addActivityModal – formulář + dropzone
 * (assets/js/modals/activity.js). Nahraný GPX/TCX jde na
 * POST /api/activity_parse.php, který vrátí summary a modal jím vyplní
 * formulář. Uložení jde do tabulky gpx_activities (vlastní GPX data mimo
 * plánovač – do tréninků se nic nepropisuje).
 */
const App = {
    routes: {
        '#/dashboard': 'view-dashboard',
        '#/dieta': 'view-diet',
        '#/kalendar': 'view-calendar',
        '#/treninky': 'view-library',
        '#/stats': 'view-stats',
        '#/gpx_data': 'view-gpx-data',
        '#/gpx_stats': 'view-gpx-stats'
    },

    defaultRoute: '#/dashboard',

    /**
     * Popisek a ikona položek menu pro jednotlivé routy + skupina dropdownu
     * (plánování / GPX). Aktivní položku zvýrazní setActiveMenu(); popisek
     * tlačítka dropdownu ukazuje aktivní routu skupiny, jinak její výchozí
     * název (viz navGroups). Dashboard je samostatný odkaz v menu (nemá
     * skupinu), takže popisky dropdownů nemění.
     */
    viewMeta: {
        '#/dashboard': { label: 'Dashboard', icon: 'bi-speedometer2', group: null },
        '#/dieta': { label: 'Příjem/výdej', icon: 'bi-egg-fried', group: null },
        '#/kalendar': { label: 'Tréninkové plány', icon: 'bi-calendar3', group: 'plans' },
        '#/treninky': { label: 'Knihovna', icon: 'bi-collection', group: 'plans' },
        '#/stats': { label: 'Statistiky', icon: 'bi-bar-chart-line', group: 'plans' },
        '#/gpx_data': { label: 'GPX data', icon: 'bi-activity', group: 'gpx' },
        '#/gpx_stats': { label: 'Statistiky GPX', icon: 'bi-graph-up', group: 'gpx' }
    },

    /**
     * Dva dropdowny hlavního navbaru (dřív jeden „Zobrazení“):
     *   plans = Tréninkové plány | Knihovna | Statistiky
     *   gpx   = GPX data | Statistiky GPX
     * `label`/`icon` jsou výchozí popisky, když aktivní routa do skupiny nepatří.
     */
    navGroups: {
        plans: {
            labelId: 'viewDropdownLabel',
            iconId: 'viewDropdownIcon',
            label: 'Tréninkové plány',
            icon: 'bi-calendar3'
        },
        gpx: {
            labelId: 'gpxViewDropdownLabel',
            iconId: 'gpxViewDropdownIcon',
            label: 'GPX',
            icon: 'bi-activity'
        }
    },

    /** Plány do navbaru – tak, jak je vrací API (od nejnovějšího). */
    plans: [],
    currentPlanId: null,

    /** Cache elementů navbaru (plní initNavbar). */
    els: {},
    navbarReady: false,

    /**
     * Rozdělí hash na routu a parametry:
     *   '#/stats?plan=1&sport=2' -> { route: '#/stats', params: { plan: '1', sport: '2' } }
     * Parametry čte stránka statistik (Stats.filtersFromHash), router je jinak
     * ignoruje – routa se porovnává bez query stringu.
     */
    parseHash(hash) {
        const raw = String(hash === undefined ? location.hash : hash);
        const q = raw.indexOf('?');
        const route = q === -1 ? raw : raw.slice(0, q);
        const params = {};

        if (q !== -1) {
            new URLSearchParams(raw.slice(q + 1)).forEach((value, key) => {
                params[key] = value;
            });
        }

        return { route: route, params: params };
    },

    /** Vrátí platnou routu (neznámou nahradí defaultem). */
    current() {
        const route = this.parseHash().route;

        return this.routes[route] ? route : this.defaultRoute;
    },

    /** Parametry aktuální hash routy (např. { plan: '1' } pro #/stats). */
    currentParams() {
        return this.parseHash().params;
    },

    /** Přepne views podle aktuálního hashe. */
    route() {
        const hash = this.current();
        const parsed = this.parseHash();

        // neznámou routu srovnáme v adresním řádku (bez dalšího hashchange),
        // platnou routu s parametry (#/stats?plan=1) necháváme být
        if (!this.routes[parsed.route]) {
            history.replaceState(null, '', hash);
        }

        Object.keys(this.routes).forEach((route) => {
            const el = document.getElementById(this.routes[route]);
            if (el) {
                el.style.display = (route === hash) ? '' : 'none';
            }
        });

        this.setActiveMenu(hash);

        // dashboard (výchozí pohled): inicializace + načtení dat měsíce a vybraného
        // dne; activate() běží na pozadí, případný rejection se nesmí ztratit
        if (hash === '#/dashboard' && typeof Dashboard !== 'undefined') {
            Promise.resolve(Dashboard.activate()).catch(() => {});
        }

        // dieta (jídelníček): načtení Přehledu, Detailu dne a Zápisů
        if (hash === '#/dieta' && typeof Diet !== 'undefined') {
            Diet.activate();
        }

        // kalendář se kreslí při každém vstupu na #/kalendar (start i návrat z knihovny)
        if (hash === '#/kalendar') {
            this.refreshCalendar();
        }

        // knihovna jednotek se načítá až při vstupu na #/treninky
        if (hash === '#/treninky' && typeof Library !== 'undefined') {
            Library.activate();
        }

        // statistiky: filtry jsou v parametrech hashe (#/stats?plan=1&sport=2),
        // takže se načítají při každém vstupu i při změně filtru
        if (hash === '#/stats' && typeof Stats !== 'undefined') {
            Stats.activate();
        }

        // GPX data (fáze 1): prázdná měsíční mřížka, vždy od aktuálního měsíce
        if (hash === '#/gpx_data' && typeof GpxCalendar !== 'undefined') {
            GpxCalendar.init();
        }

        // celkové statistiky GPX (fáze 8): agregace všech aktivit ze serveru
        if (hash === '#/gpx_stats' && typeof GpxStats !== 'undefined') {
            GpxStats.activate();
        }

        return hash;
    },

    /* ---------------- navbar: plány ---------------- */

    /** Jednorázová inicializace navbaru – cache elementů a napojení eventů. */
    initNavbar() {
        if (this.navbarReady) {
            return;
        }

        this.els = {
            addActivityBtn: document.getElementById('btnAddActivity'),
            addDietEntryBtn: document.getElementById('btnAddDietEntry'),
            newPlanBtn: document.getElementById('btnNewPlan'),
            planToggle: document.getElementById('planDropdownBtn'),
            planLabel: document.getElementById('planDropdownLabel'),
            planMenu: document.getElementById('plansDropdownMenu'),
            setDefaultBtn: document.getElementById('btnSetDefaultPlan'),
            copyPlanBtn: document.getElementById('btnCopyPlan'),
            deletePlanBtn: document.getElementById('btnDeletePlan'),
            sportsBtn: document.getElementById('btnEditSports'),
            logoutBtn: document.getElementById('btnLogout')
        };

        // „Přidat GPX“ v navbaru otevírá modal nové aktivity (GPX data, fáze 2)
        if (this.els.addActivityBtn) {
            this.els.addActivityBtn.addEventListener('click', () => {
                // activity.js je samostatný soubor – když se nenačte (404,
                // blokovaný skript, stará cache), tlačítko by jen tiše nic
                // nedělalo; uživatel musí vidět, co se pokazilo
                if (typeof ActivityModal === 'undefined') {
                    Ui.toast('Modul „Nová aktivita“ se nenačetl (chybí assets/js/modals/activity.js).', 'danger');

                    return;
                }

                ActivityModal.open();
            });
        }

        // „Přidat příjem/výdej“ v navbaru otevírá dietní modal zápisu
        if (this.els.addDietEntryBtn) {
            this.els.addDietEntryBtn.addEventListener('click', () => {
                if (typeof DietEntryModal === 'undefined') {
                    Ui.toast('Modul „Dieta“ se nenačetl (chybí assets/js/modals/diet.js).', 'danger');

                    return;
                }

                DietEntryModal.open();
            });
        }

        // položka „Akce → Nový plán“ otevírá modal nového plánu
        if (this.els.newPlanBtn) {
            this.els.newPlanBtn.addEventListener('click', () => this.openPlanModal());
        }

        if (this.els.planMenu) {
            this.els.planMenu.addEventListener('click', (e) => {
                const item = e.target.closest('[data-plan-id]');
                if (item) {
                    this.selectPlan(Number(item.getAttribute('data-plan-id')));
                }
            });
        }

        if (this.els.setDefaultBtn) {
            this.els.setDefaultBtn.addEventListener('click', () => this.setDefaultPlan());
        }

        if (this.els.copyPlanBtn) {
            this.els.copyPlanBtn.addEventListener('click', () => {
                if (typeof CopyPlanModal !== 'undefined') {
                    CopyPlanModal.open(this.currentPlan());
                }
            });
        }

        if (this.els.deletePlanBtn) {
            this.els.deletePlanBtn.addEventListener('click', () => this.deletePlan());
        }

        if (this.els.sportsBtn) {
            this.els.sportsBtn.addEventListener('click', () => {
                if (typeof SportModal !== 'undefined') {
                    SportModal.open();
                }
            });
        }

        if (this.els.logoutBtn) {
            this.els.logoutBtn.addEventListener('click', () => this.logout());
        }

        this.navbarReady = true;
    },

    /** Otevře modal nového plánu (tlačítko „+“ i položka „Akce → Nový plán“). */
    openPlanModal() {
        if (typeof PlanModal !== 'undefined') {
            PlanModal.open();
        }
    },

    /** Najde plán v App.plans podle id (nebo null). */
    planById(id) {
        const num = Number(id);

        return this.plans.find((p) => Number(p.id) === num) || null;
    },

    /** Aktuálně zobrazený plán (nebo null). */
    currentPlan() {
        return this.planById(this.currentPlanId);
    },

    /**
     * GET /api/plans.php -> naplní dropdown a udrží platný výběr.
     * Když aktuální plán zmizel (smazán), vybere default, jinak první v seznamu.
     */
    async loadPlans() {
        this.initNavbar();

        try {
            const data = await Api.get('/api/plans.php');
            this.plans = Array.isArray(data) ? data : [];
        } catch (e) {
            this.plans = [];
            Ui.toast('Plány se nepodařilo načíst: ' + e.message, 'danger');
        }

        if (!this.planById(this.currentPlanId)) {
            const def = this.plans.find((p) => p.is_default);
            this.currentPlanId = def ? def.id : (this.plans.length ? this.plans[0].id : null);
        }

        this.renderPlans();

        return this.plans;
    },

    /** Vybere plán (dropdown + tlačítka + refresh kalendáře, až bude). */
    selectPlan(id) {
        const plan = this.planById(id);

        if (!plan) {
            return null;
        }

        this.currentPlanId = plan.id;
        this.renderPlans();
        this.refreshCalendar();

        return plan;
    },

    /**
     * Překreslí kalendář pro aktuální plán a k tomu agendu dne (fáze 16).
     * Volá se při startu SPA, po výběru / smazání plánu a po každé změně
     * z modalu dne (DayModal.refreshCalendar), takže agenda je vždy aktuální.
     */
    refreshCalendar() {
        // oba rendery jsou async (načítají data) – chyby API si řeší kalendář sám,
        // tady jen bráníme neodchycené rejection (např. když se stránka mezitím zavře)
        if (typeof Calendar !== 'undefined' && typeof Calendar.render === 'function') {
            Promise.resolve(Calendar.render(this.currentPlanId)).catch(() => {});
        }

        if (typeof Calendar !== 'undefined' && typeof Calendar.renderAgenda === 'function') {
            Promise.resolve(Calendar.renderAgenda()).catch(() => {});
        }
    },

    /** Překreslí dropdown a stav tlačítek podle currentPlanId. */
    renderPlans() {
        const current = this.currentPlan();
        const hasPlan = current !== null;
        const isDefault = hasPlan && current.is_default === true;

        if (this.els.planLabel) {
            this.els.planLabel.textContent = hasPlan ? current.name : 'žádný';
        }

        if (this.els.planToggle) {
            this.els.planToggle.title = hasPlan
                ? Ui.fmtDate(current.date_from) + ' – ' + Ui.fmtDate(current.date_to)
                : 'Zatím žádný plán';
        }

        if (this.els.planMenu) {
            this.els.planMenu.textContent = '';

            if (!this.plans.length) {
                const li = document.createElement('li');
                const span = document.createElement('span');
                span.className = 'dropdown-item-text small text-muted';
                span.textContent = 'Zatím žádné plány';
                li.appendChild(span);
                this.els.planMenu.appendChild(li);
            } else {
                this.plans.forEach((plan) => this.els.planMenu.appendChild(this.buildPlanItem(plan)));
            }
        }

        if (this.els.setDefaultBtn) {
            this.els.setDefaultBtn.disabled = !hasPlan || isDefault;
            this.els.setDefaultBtn.title = isDefault
                ? 'Tento plán je výchozí'
                : 'Nastavit tento plán jako výchozí';

            const icon = this.els.setDefaultBtn.querySelector('i');
            if (icon) {
                icon.className = 'bi ' + (isDefault ? 'bi-star-fill' : 'bi-star');
            }
        }

        if (this.els.copyPlanBtn) {
            this.els.copyPlanBtn.disabled = !hasPlan;
            this.els.copyPlanBtn.title = hasPlan
                ? 'Zkopírovat plán „' + current.name + '“'
                : 'Zkopírovat plán';
        }

        if (this.els.deletePlanBtn) {
            this.els.deletePlanBtn.disabled = !hasPlan;
        }
    },

    /** Jedna položka dropdownu (tlačítko s data-plan-id). */
    buildPlanItem(plan) {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'dropdown-item plan-menu-item d-flex align-items-center gap-2';
        btn.setAttribute('data-plan-id', String(plan.id));

        const name = document.createElement('span');
        name.className = 'text-truncate plan-menu-name';
        name.textContent = plan.name;
        btn.appendChild(name);

        if (plan.is_default) {
            const star = document.createElement('i');
            star.className = 'bi bi-star-fill text-warning ms-auto flex-shrink-0';
            star.setAttribute('title', 'Výchozí plán');
            btn.appendChild(star);
        }

        if (plan.id === this.currentPlanId) {
            btn.classList.add('active');
            btn.setAttribute('aria-current', 'true');
        }

        btn.title = Ui.fmtDate(plan.date_from) + ' – ' + Ui.fmtDate(plan.date_to);

        li.appendChild(btn);

        return li;
    },

    /** POST ?action=set_default&id=N -> obnoví seznam a zůstane na stejném plánu. */
    async setDefaultPlan() {
        const plan = this.currentPlan();

        if (!plan) {
            return;
        }

        if (plan.is_default) {
            Ui.toast('Plán „' + plan.name + '“ už je výchozí.', 'info');
            return;
        }

        try {
            await Api.post('/api/plans.php?action=set_default&id=' + plan.id, {});
            await this.loadPlans();
            Ui.toast('Výchozí plán: „' + plan.name + '“.');
        } catch (e) {
            Ui.toast('Nastavení výchozího plánu selhalo: ' + e.message, 'danger');
        }
    },

    /** DELETE ?id=N (soft) -> obnoví seznam; smazaný plán se nahradí defaultem / prvním. */
    async deletePlan() {
        const plan = this.currentPlan();

        if (!plan) {
            return;
        }

        const ok = await Ui.confirm('Smazat plán „' + plan.name + '“?', 'Smazat');

        if (!ok) {
            return;
        }

        try {
            await Api.delete('/api/plans.php?id=' + plan.id);
            Ui.toast('Plán smazán.');

            // výběr zrušíme, loadPlans vybere default (nebo první zbylý)
            this.currentPlanId = null;
            await this.loadPlans();
            this.refreshCalendar();
        } catch (e) {
            Ui.toast('Smazání plánu selhalo: ' + e.message, 'danger');
        }
    },

    /**
     * Odhlášení (dropdown uživatele na konci navbaru).
     * Server zruší session a vrátí { redirect: 'login.php' } – cíl přesměrování
     * tedy určuje server, stejně jako u 401 v Api.redirectToLogin().
     */
    async logout() {
        try {
            const data = await Api.post('/api/auth.php?action=logout', {});
            const target = String((data && data.redirect) || 'login.php').replace(/^\/+/, '');

            window.location.href = (Api.base || '') + '/' + target;
        } catch (e) {
            Ui.toast('Odhlášení se nepodařilo: ' + e.message, 'danger');
        }
    },

    /**
     * Zvýrazní položku menu podle data-route a popisky obou dropdownů
     * (plánování / GPX).
     *
     * Prvky hledáme vždy znovu přes getElementById (ne z cache), protože
     * se jedná o statický markup, který se za běhu nemění – a testy (spa) si
     * #mainMenu klidně přepíšou, takže na existenci nesmíme spoléhat.
     */
    setActiveMenu(hash) {
        document.querySelectorAll('#mainMenu [data-route]').forEach((item) => {
            const isActive = item.getAttribute('data-route') === hash;
            item.classList.toggle('active', isActive);

            if (isActive) {
                item.setAttribute('aria-current', 'page');
            } else {
                item.removeAttribute('aria-current');
            }
        });

        // popisek + ikona dropdownu: aktivní routa skupiny, jinak výchozí název
        const meta = this.viewMeta[hash] || null;

        Object.keys(this.navGroups).forEach((key) => {
            const group = this.navGroups[key];
            const active = (meta && meta.group === key) ? meta : group;

            const label = document.getElementById(group.labelId);
            const icon = document.getElementById(group.iconId);

            if (label) {
                label.textContent = active.label;
            }

            if (icon) {
                icon.className = 'bi ' + active.icon;
            }
        });
    }
};

$(async () => {
    try {
        await Api.init();
    } catch (e) {
        Ui.toast('Nepodařilo se načíst CSRF token: ' + e.message, 'danger', 0);
    }

    App.initNavbar();
    await App.loadPlans();

    App.route();

    // Po startu na dashboardu se skrytý kalendář plánů předkreslí (mřížky
    // i agenda), aby byl po přepnutí na #/kalendar hned hotový. Volá se
    // stejně jako App.refreshCalendar(), jen bez obalu dashboardu. Jde jen
    // o předkreslení na pozadí – když selže (nebo se stránka mezitím zavře),
    // kalendář se vykreslí znovu při vstupu na #/kalendar.
    if (App.current() === '#/dashboard' && typeof Calendar !== 'undefined') {
        try {
            if (typeof Calendar.render === 'function') {
                Promise.resolve(Calendar.render(App.currentPlanId)).catch(() => {});
            }

            if (typeof Calendar.renderAgenda === 'function') {
                Promise.resolve(Calendar.renderAgenda()).catch(() => {});
            }
        } catch (e) {
            // synchronní chyba při předkreslení – vyřeší až vstup na #/kalendar
        }
    }

    $(window).on('hashchange', () => App.route());
});
