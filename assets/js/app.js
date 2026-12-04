/**
 * App – start aplikace, hash router a navbar s plány.
 * Routy: #/kalendar (default), #/treninky
 *
 * Plány: App.loadPlans() načte GET /api/plans.php, naplní dropdown a vybere
 * výchozí plán (is_default) nebo první v seznamu. App.selectPlan(id) přepne
 * aktuální plán; tlačítka v navbaru volají setDefaultPlan() / deletePlan() /
 * otevření CopyPlanModal (kopie plánu, fáze 17).
 *
 * Sporty: tlačítko „Editovat sporty“ v navbaru otevírá SportModal – správu
 * číselníku sportů (nový / upravit / smazat, assets/js/modals/sport.js).
 *
 * Kalendář: App.refreshCalendar() překreslí views/calendar.js pro currentPlanId
 * a k tomu agendu dne (fáze 16). Volá se po výběru plánu, po smazání, při
 * každém vstupu na #/kalendar a po každé změně z modalu dne (níže).
 */
const App = {
    routes: {
        '#/kalendar': 'view-calendar',
        '#/treninky': 'view-library'
    },

    defaultRoute: '#/kalendar',

    /** Plány do navbaru – tak, jak je vrací API (od nejnovějšího). */
    plans: [],
    currentPlanId: null,

    /** Cache elementů navbaru (plní initNavbar). */
    els: {},
    navbarReady: false,

    /** Vrátí platnou routu (neznámou nahradí defaultem). */
    current() {
        return this.routes[location.hash] ? location.hash : this.defaultRoute;
    },

    /** Přepne views podle aktuálního hashe. */
    route() {
        const hash = this.current();

        // neznámý / prázdný hash srovnáme v adresním řádku (bez dalšího hashchange)
        if (location.hash !== hash) {
            history.replaceState(null, '', hash);
        }

        Object.keys(this.routes).forEach((route) => {
            const el = document.getElementById(this.routes[route]);
            if (el) {
                el.style.display = (route === hash) ? '' : 'none';
            }
        });

        this.setActiveMenu(hash);

        // kalendář se kreslí při každém vstupu na #/kalendar (start i návrat z knihovny)
        if (hash === '#/kalendar') {
            this.refreshCalendar();
        }

        // knihovna jednotek se načítá až při vstupu na #/treninky
        if (hash === '#/treninky' && typeof Library !== 'undefined') {
            Library.activate();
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
            newPlanBtn: document.getElementById('btnNewPlan'),
            planToggle: document.getElementById('planDropdownBtn'),
            planLabel: document.getElementById('planDropdownLabel'),
            planMenu: document.getElementById('plansDropdownMenu'),
            setDefaultBtn: document.getElementById('btnSetDefaultPlan'),
            copyPlanBtn: document.getElementById('btnCopyPlan'),
            deletePlanBtn: document.getElementById('btnDeletePlan'),
            sportsBtn: document.getElementById('btnEditSports')
        };

        if (this.els.newPlanBtn) {
            this.els.newPlanBtn.addEventListener('click', () => PlanModal.open());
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

        this.navbarReady = true;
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
        if (typeof Calendar !== 'undefined' && typeof Calendar.render === 'function') {
            Calendar.render(this.currentPlanId);
        }

        if (typeof Calendar !== 'undefined' && typeof Calendar.renderAgenda === 'function') {
            Calendar.renderAgenda();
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

    /** Zvýrazní položku menu podle data-route. */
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
    $(window).on('hashchange', () => App.route());
});
