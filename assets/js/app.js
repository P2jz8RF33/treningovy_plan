/**
 * App – start aplikace a hash router.
 * Routy: #/kalendar (default), #/treninky
 */
const App = {
    routes: {
        '#/kalendar': 'view-calendar',
        '#/treninky': 'view-library'
    },

    defaultRoute: '#/kalendar',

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

        // knihovna jednotek se načítá až při vstupu na #/treninky
        if (hash === '#/treninky' && typeof Library !== 'undefined') {
            Library.activate();
        }

        return hash;
    },

    /** Zvýrazní položku menu (jakmile budou v navbaru tlačítka s data-route). */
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

    App.route();
    $(window).on('hashchange', () => App.route());
});
