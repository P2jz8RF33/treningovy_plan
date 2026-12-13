/**
 * GpxMap – sdílený obal nad Leafletem pro trasy z GPX aktivit (fáze 23).
 *
 * Trasy se kreslí z bodů, které vrací API v poli `points`: každý bod je
 * `[lat, lon, ele]` (výška může chybět, formát `[lat, lon]`). Přesně v tomhle
 * tvaru je Leaflet bere – `L.latLng([lat, lng, alt])` – takže se pole jen
 * předá dál a nic se nepřevádí.
 *
 * Modul drží jen „mechaniku“ mapy: podkladové dlaždice, vrstvy tras, zoom,
 * zvýraznění a pin (jeden zvýrazněný bod trasy – používá ho výškový profil
 * v detailu aktivity pro hover nad grafem). Odkud data jsou a co se má
 * zvýraznit, řeší views (`gpx_calendar.js`, `gpx_stats.js`,
 * `modals/activity.js`) – zvýraznění je jen změna stylu hotové vrstvy,
 * takže se nic nepřekresluje.
 *
 * Proč vlastní modul: stejná mapa se používá na čtyřech místech (modal nové
 * aktivity, modal dne, mapa měsíce v kalendáři GPX dat a mapa ve statistikách
 * GPX). Paleta barev, dlaždice i zacházení s prázdnými daty tak jsou na
 * jednom místě.
 *
 * Když Leaflet chybí (např. test bez vendor knihoven) nebo inicializace
 * selže, `create()` vrátí `null` a views se chovají, jako by mapa nebyla –
 * zbytek stránky funguje dál.
 *
 * Bez internetu se dlaždice nenačtou (mapa zůstane šedá), ale trasy se
 * kreslí dál – geometrie je v datech, ne v podkladu.
 */
const GpxMap = {
    /** Podkladové dlaždice (OpenStreetMap). */
    TILE_URL: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    TILE_ATTRIBUTION: '© OpenStreetMap',
    TILE_MAX_ZOOM: 19,

    /**
     * Barvy tras. Aktivita, která barvu nedostane, si vezme barvu podle
     * pořadí (stejná paleta jako koláč sportů ve statistikách).
     */
    PALETTE: ['#0d6efd', '#198754', '#fd7e14', '#6f42c1', '#20c997', '#dc3545', '#ffc107', '#0dcaf0'],

    /** Střed mapy, když nejsou žádné body (Praha – app je česká). */
    DEFAULT_CENTER: [50.08, 14.44],
    DEFAULT_ZOOM: 11,

    /** Je Leaflet k dispozici? */
    available() {
        return typeof L !== 'undefined' && L !== null && typeof L.map === 'function';
    },

    /** Barva pro pořadí trasy (`index` = pořadí v seznamu). */
    color(index) {
        const i = Number(index);

        return this.PALETTE[(isFinite(i) && i > 0 ? Math.floor(i) : 0) % this.PALETTE.length];
    },

    /**
     * Vytvoří (nebo vrátí už vytvořenou) mapu nad elementem.
     *
     * @param {HTMLElement|null} el  kontejner s pevnou výškou (CSS .gpx-map)
     * @param {{scrollWheelZoom?: boolean, zoomControl?: boolean}} [options]
     * @returns {Object|null} instance mapy (null = Leaflet chybí / chyba)
     */
    create(el, options) {
        if (!el || !this.available()) {
            return null;
        }

        // mapu nad stejným elementem držíme – opakované otevření modalu tak
        // nesbírá instance (a neztrácí naposledy nakreslené trasy)
        if (el.__gpxMapInstance) {
            return el.__gpxMapInstance;
        }

        const opts = options || {};
        let map = null;

        try {
            map = L.map(el, {
                zoomControl: opts.zoomControl !== false,
                attributionControl: true,
                // zoom kolečkem je výchozí chování Leafletu – kolečko nad mapou
                // zoomuje (stejně jako v mapových službách). Vypnout se dá jen
                // explicitně přes `scrollWheelZoom: false`.
                scrollWheelZoom: opts.scrollWheelZoom !== false
            }).setView(this.DEFAULT_CENTER, this.DEFAULT_ZOOM);
        } catch (e) {
            return null;
        }

        try {
            L.tileLayer(this.TILE_URL, {
                maxZoom: this.TILE_MAX_ZOOM,
                attribution: this.TILE_ATTRIBUTION
            }).addTo(map);
        } catch (e) {
            // bez podkladu se dá kreslit dál – trasy jsou důležitější
        }

        const instance = this.instance(el, map);

        el.__gpxMapInstance = instance;

        return instance;
    },

    /**
     * Stav mapy + metody, které views používají. Drží se na elementu
     * (`el.__gpxMapInstance`), takže se k němu dá vrátit i po překreslení
     * okolního DOM.
     *
     * @param {HTMLElement} el
     * @param {Object} map instance L.Map
     */
    instance(el, map) {
        const group = L.layerGroup().addTo(map);
        // pin (zvýrazněný bod trasy) má vlastní vrstvu – setTracks() ho
        // nevyčistí omylem při překreslení tras
        const pinGroup = L.layerGroup().addTo(map);
        const state = {
            el: el,
            map: map,
            group: group,
            pinGroup: pinGroup,
            /** zvýrazněný bod trasy (L.CircleMarker) – null = žádný pin */
            pinLayer: null,
            /** id aktivity (string) -> { layer, base, track } */
            layers: {},
            /** kolik tras je v mapě */
            count: 0,
            colorIndex: 0,
            /** hranice, které se ještě nepřiblížily (mapa neměla rozměry) */
            pendingBounds: null
        };

        /**
         * Vyčistí vrstvy a překreslí trasy.
         *
         * @param {Array<Object>} tracks položky {id, points, color, weight, onEnter, onLeave}
         * @returns {number} počet nakreslených tras
         */
        state.setTracks = (tracks) => {
            try {
                group.clearLayers();
            } catch (e) {
                // rozbitá vrstva (renderer bez SVG/Canvas) – ať to neshodí celý modal
            }

            // nová data = starý pin už nic neznamená
            state.hidePin();

            state.layers = {};
            state.count = 0;
            state.colorIndex = 0;

            (Array.isArray(tracks) ? tracks : []).forEach((track) => {
                if (!track || track.id === null || track.id === undefined) {
                    return;
                }

                const points = GpxMap.cleanPoints(track.points);

                if (!points.length) {
                    return;
                }

                const color = track.color || GpxMap.color(state.colorIndex);
                state.colorIndex += 1;

                const base = {
                    color: color,
                    weight: Number(track.weight) > 0 ? Number(track.weight) : 3,
                    opacity: track.opacity === undefined || track.opacity === null
                        ? 0.9
                        : Number(track.opacity)
                };

                let layer;

                try {
                    layer = points.length === 1
                        // jediný bod (aktivita bez záznamu trasy) = tečka
                        ? L.circleMarker(points[0], {
                            radius: 5,
                            color: color,
                            weight: 2,
                            fillColor: color,
                            fillOpacity: 0.6
                        })
                        : L.polyline(points, base);
                } catch (e) {
                    return;
                }

                if (typeof track.onEnter === 'function') {
                    layer.on('mouseover', () => track.onEnter(track.id));
                }

                if (typeof track.onLeave === 'function') {
                    layer.on('mouseout', () => track.onLeave(track.id));
                }

                try {
                    layer.addTo(group);
                } catch (e) {
                    // prohlížeč bez SVG/Canvas (nebo rozbitý renderer) – trasu
                    // přeskočíme, zbytek mapy i stránky funguje dál
                    return;
                }

                state.layers[String(track.id)] = { layer: layer, base: base, track: track, points: points };
                state.count += 1;
            });

            return state.count;
        };

        /**
         * Zvýrazní jeden bod trasy (pin). Používá se při hoveru nad grafem
         * výškového profilu: uživatel vidí, ve kterém místě cesty se graf
         * nachází. Pin se opakovaným voláním jen posouvá, nevzniká nový.
         *
         * @param {number} lat
         * @param {number} lon
         * @returns {boolean} true = pin je v mapě
         */
        state.showPin = (lat, lon) => {
            const latitude = Number(lat);
            const longitude = Number(lon);

            if (!isFinite(latitude) || !isFinite(longitude)) {
                return false;
            }

            try {
                if (!state.pinLayer) {
                    state.pinLayer = L.circleMarker([latitude, longitude], {
                        radius: 7,
                        color: '#dc3545',
                        weight: 3,
                        opacity: 1,
                        fillColor: '#ffffff',
                        fillOpacity: 1
                    }).addTo(pinGroup);
                } else {
                    state.pinLayer.setLatLng([latitude, longitude]);
                }

                if (typeof state.pinLayer.bringToFront === 'function') {
                    state.pinLayer.bringToFront();
                }
            } catch (e) {
                return false;
            }

            return true;
        };

        /** Sundá pin z mapy (konec hoveru nad grafem / zavření detailu). */
        state.hidePin = () => {
            if (!state.pinLayer) {
                return false;
            }

            try {
                pinGroup.removeLayer(state.pinLayer);
            } catch (e) {
                // vrstva už je pryč (mapa se bourá)
            }

            state.pinLayer = null;

            return true;
        };



        /** Zvýrazní / zruší zvýraznění trasy (tlustší a plná barva). */
        state.highlight = (id, on) => {
            const entry = state.layers[String(id)];

            if (!entry) {
                return false;
            }

            if (on) {
                entry.layer.setStyle({ weight: entry.base.weight + 3, opacity: 1 });

                if (typeof entry.layer.bringToFront === 'function') {
                    entry.layer.bringToFront();
                }
            } else {
                entry.layer.setStyle(entry.base);
            }

            return true;
        };

        /** Je trasa s tímhle id v mapě? (views podle toho rozhodují o hoveru) */
        state.has = (id) => !!state.layers[String(id)];

        /** Zruší zvýraznění všech tras (před novým zvýrazněním). */
        state.clearHighlight = () => {
            Object.keys(state.layers).forEach((id) => state.highlight(id, false));
        };

        /**
         * Přiblíží mapu na všechny trasy. Hranice se počítají z uložených
         * bodů (ne z projekce vrstev), takže funguje i když mapa ještě
         * nemá rozměry (modal se otevírá, skrytá karta).
         *
         * @returns {boolean} true = něco se přiblížilo
         */
        state.fit = () => {
            let bounds = null;

            try {
                bounds = L.latLngBounds([]);

                Object.keys(state.layers).forEach((id) => {
                    (state.layers[id].points || []).forEach((point) => bounds.extend(point));
                });
            } catch (e) {
                bounds = null;
            }

            if (!bounds || !bounds.isValid()) {
                state.map.setView(GpxMap.DEFAULT_CENTER, GpxMap.DEFAULT_ZOOM);

                return false;
            }

            // Kontejner bez rozměrů (modal se ještě otevírá, skrytá karta):
            // fitBounds by počítal zoom z nulové velikosti a rozbil pohled.
            // Hranice si pamatujeme a přiblížíme při invalidate().
            const size = state.map.getSize();

            if (!size || !size.x || !size.y) {
                state.pendingBounds = bounds;

                return false;
            }

            try {
                state.map.fitBounds(bounds, { padding: [16, 16], maxZoom: 16 });
            } catch (e) {
                return false;
            }

            state.pendingBounds = null;

            return true;
        };

        /** Přepočítá rozměry – volat po zobrazení kontejneru (modal, karta). */
        state.invalidate = () => {
            try {
                state.map.invalidateSize();
            } catch (e) {
                // mapa bez rozměrů (skrytá karta) – zkusí se to při dalším zobrazení
            }

            // hranice, které se kvůli nulovým rozměrům nepřiblížily
            if (state.pendingBounds) {
                try {
                    state.map.fitBounds(state.pendingBounds, { padding: [16, 16], maxZoom: 16 });
                    state.pendingBounds = null;
                } catch (e) {
                    // zkusí se při dalším invalidate()
                }
            }

            return state;
        };

        /** Má mapa aspoň jednu trasu? */
        state.empty = () => state.count === 0;

        /** Zruší mapu i s vrstvami (při odchodu z pohledu / zavření modalu). */
        state.destroy = () => {
            state.hidePin();

            try {
                map.remove();
            } catch (e) {
                // už je pryč
            }

            delete el.__gpxMapInstance;

            return null;
        };

        return state;
    },

    /** Už vytvořená instance nad elementem (null = ještě není). */
    get(el) {
        return el && el.__gpxMapInstance ? el.__gpxMapInstance : null;
    },


    /**
     * Pročistí body trasy: jen konečná čísla v rozsahu souřadnic.
     * Body `[lat, lon]` i `[lat, lon, ele]` projdou, `[0, 0]` je GPS glitch.
     *
     * @param {Array} points
     * @returns {Array<Array<number>>}
     */
    cleanPoints(points) {
        if (!Array.isArray(points)) {
            return [];
        }

        const out = [];

        points.forEach((point) => {
            if (!Array.isArray(point) || point.length < 2) {
                return;
            }

            const lat = Number(point[0]);
            const lon = Number(point[1]);

            if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
                return;
            }

            if (lat === 0 && lon === 0) {
                return;
            }

            const ele = Number(point[2]);
            const hasEle = point[2] !== null && point[2] !== undefined && isFinite(ele);

            out.push(hasEle ? [lat, lon, ele] : [lat, lon]);
        });

        return out;
    },

    /**
     * Zabalí body trasy do kompaktního řetězce „lat,lon[,ele];lat,lon[,ele]…“.
     *
     * Proč ne pole polí: produkční Apache/WAF (mod_security) rozpadá JSON tělo
     * na jednotlivé argumenty a požadavek s víc než ~1000 z nich odmítne ještě
     * před PHP (HTML „400 Bad Request“). 1080 bodů × 3 čísla = 3240 argumentů
     * = 400, i když má tělo jen 29 kB. Jeden řetězec = jeden argument.
     *
     * Formát čte `validate_track_points()` v api/gpx_activities.php.
     *
     * @param {Array} points body jako [lat, lon] / [lat, lon, ele]
     * @returns {string|null} null = žádné použitelné body
     */
    packPoints(points) {
        const clean = this.cleanPoints(points);

        if (!clean.length) {
            return null;
        }

        return clean
            .map((point) => (point.length > 2
                ? point[0] + ',' + point[1] + ',' + Math.round(point[2])
                : point[0] + ',' + point[1]))
            .join(';');
    },

    /**
     * Trasy pro seznam aktivit (každá aktivita = jedna trasa).
     *
     * @param {Array<Object>} activities aktivity s polem `points` a `id`
     * @param {{onEnter?: Function, onLeave?: Function, weight?: number}} [hooks]
     * @returns {Array<Object>} tracks pro `setTracks()`
     */
    tracksFromActivities(activities, hooks) {
        const opts = hooks || {};

        return (Array.isArray(activities) ? activities : []).map((activity, index) => ({
            id: activity.id,
            points: activity.points,
            color: activity.color || this.color(index),
            weight: opts.weight,
            onEnter: opts.onEnter,
            onLeave: opts.onLeave
        }));
    }
};
