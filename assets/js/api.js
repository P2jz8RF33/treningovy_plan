/**
 * Api – jediné místo, kudy jde komunikace se serverem.
 * Obalené fetch(), automaticky řeší CSRF token a JSON chybové stavy.
 */
const Api = {
    csrf: null,
    base: window.APP_BASE || '',
    redirecting: false,

    /**
     * Načte CSRF token ze serveru a uloží ho do Api.csrf.
     * Volá se při startu aplikace (app.js).
     */
    async init() {
        const data = await this.get('/api/bootstrap.php', { action: 'csrf' });
        this.csrf = data.csrf;
        return this.csrf;
    },

    /** Sestaví URL s query stringem. */
    buildUrl(path, data) {
        let url = this.base + path;

        if (data && typeof data === 'object') {
            const params = new URLSearchParams();
            Object.keys(data).forEach((key) => {
                const value = data[key];
                if (value === null || value === undefined) {
                    return;
                }
                params.append(key, value);
            });
            const qs = params.toString();
            if (qs) {
                url += (url.indexOf('?') === -1 ? '?' : '&') + qs;
            }
        }

        return url;
    },

    /**
     * Obecný request.
     * @param {string} method GET|POST|PUT|DELETE
     * @param {string} path   cesta začínající "/" (např. "/api/plans.php")
     * @param {object} data   u GET query string, u ostatních JSON body
     * @param {boolean} retried true = obnova CSRF tokenu už jednou proběhla
     * @returns {Promise<*>}  vrací data z {"ok":true,"data":...}
     */
    async request(method, path, data, retried) {
        const opts = {
            method: method,
            credentials: 'same-origin',
            headers: { 'Accept': 'application/json' }
        };
        let url;

        if (method === 'GET') {
            url = this.buildUrl(path, data);
        } else {
            url = this.base + path;

            if (!this.csrf) {
                await this.init();
            }

            opts.headers['Content-Type'] = 'application/json';
            opts.headers['X-CSRF-Token'] = this.csrf;
            opts.body = JSON.stringify(data || {});
        }

        let res;
        try {
            res = await fetch(url, opts);
        } catch (e) {
            throw new Error('Server neodpovídá, zkontroluj připojení.');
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
            throw new Error('Neočekávaná odpověď serveru (HTTP ' + res.status + ').');
        }

        if (json.ok !== true) {
            const message = json.error || ('Chyba ' + res.status);
            const err = new Error(message);
            err.status = res.status;

            // Nepřihlášený / vypršelá relace: server vrací 401 + kam přesměrovat.
            if (res.status === 401) {
                this.redirectToLogin(json.redirect);
                throw err;
            }

            // Vypršelá relace / neplatný CSRF token: načíst token znovu a zkusit
            // to ještě jednou (jinak by po delší pauze selhalo každé ukládání).
            if (res.status === 403 && /csrf/i.test(message) && !retried) {
                this.csrf = null;

                try {
                    await this.init();
                } catch (e) {
                    throw err;
                }

                return this.request(method, path, data, true);
            }

            throw err;
        }

        return json.data;
    },

    /**
     * Přesměruje na login – volá se při 401 (nepřihlášený / vypršelá relace).
     * Opakovaně už jen vrátí, aby víc paralelních requestů nezacyklilo přesměrování.
     * @param {string} [target] cíl z API (výchozí "login.php")
     */
    redirectToLogin(target) {
        if (this.redirecting) {
            return;
        }
        this.redirecting = true;

        const path = String(target || 'login.php').replace(/^\/+/, '');
        window.location.href = this.base + '/' + path;
    },

    get(path, data) {
        return this.request('GET', path, data);
    },

    post(path, data) {
        return this.request('POST', path, data);
    },

    put(path, data) {
        return this.request('PUT', path, data);
    },

    delete(path, data) {
        return this.request('DELETE', path, data);
    }
};
