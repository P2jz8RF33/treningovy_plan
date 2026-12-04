/**
 * Ui – UI helpery (toasty, potvrzovací modal, loading overlay, formátování).
 * Všechny texty se vkládají přes textContent, takže se nemusí escapovat.
 */
const Ui = {
    /**
     * Zobrazí notifikaci vpravo dole.
     * @param {string} msg
     * @param {string} type success|danger|warning|info
     * @param {number} timeout ms, 0 = nezavírat samo
     */
    toast(msg, type = 'success', timeout = 3500) {
        const container = document.getElementById('toastContainer');
        if (!container) {
            return null;
        }

        const icons = {
            success: 'bi-check-circle',
            danger: 'bi-exclamation-octagon',
            warning: 'bi-exclamation-triangle',
            info: 'bi-info-circle'
        };

        const el = document.createElement('div');
        el.className = 'app-toast alert alert-' + type + ' d-flex align-items-center gap-2 mb-0';
        el.setAttribute('role', 'alert');

        const icon = document.createElement('i');
        icon.className = 'bi ' + (icons[type] || icons.info);

        const text = document.createElement('div');
        text.className = 'flex-grow-1';
        text.textContent = msg;

        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'btn-close flex-shrink-0';
        close.setAttribute('aria-label', 'Zavřít');
        close.addEventListener('click', () => el.remove());

        el.append(icon, text, close);
        container.appendChild(el);

        if (timeout > 0) {
            setTimeout(() => el.remove(), timeout);
        }

        return el;
    },

    /**
     * Potvrzovací dialog (Bootstrap modal).
     * @returns {Promise<boolean>} true = OK, false = Zrušit / zavřeno
     */
    confirm(msg, okText = 'OK', cancelText = 'Zrušit') {
        return new Promise((resolve) => {
            const wrap = document.createElement('div');
            wrap.className = 'modal fade';
            wrap.tabIndex = -1;
            wrap.innerHTML =
                '<div class="modal-dialog modal-dialog-centered modal-sm">' +
                    '<div class="modal-content">' +
                        '<div class="modal-body"></div>' +
                        '<div class="modal-footer">' +
                            '<button type="button" class="btn btn-light" data-bs-dismiss="modal"></button>' +
                            '<button type="button" class="btn btn-primary" data-action="ok"></button>' +
                        '</div>' +
                    '</div>' +
                '</div>';

            wrap.querySelector('.modal-body').textContent = msg;

            const buttons = wrap.querySelectorAll('.modal-footer button');
            const cancelBtn = buttons[0];
            const okBtn = buttons[1];

            cancelBtn.textContent = cancelText;
            okBtn.textContent = okText;

            document.body.appendChild(wrap);

            const modal = new bootstrap.Modal(wrap, { backdrop: 'static', keyboard: true });
            let confirmed = false;
            let isShown = false;
            let pendingHide = false;

            // Bootstrap ignoruje hide() během zobrazovací animace, takže klik
            // hned po otevření by se ztratil. Počkáme na shown.bs.modal.
            const closeModal = () => {
                if (isShown) {
                    modal.hide();
                } else {
                    pendingHide = true;
                }
            };

            wrap.addEventListener('shown.bs.modal', () => {
                isShown = true;
                if (pendingHide) {
                    modal.hide();
                }
            });

            okBtn.addEventListener('click', () => {
                confirmed = true;
                closeModal();
            });

            cancelBtn.addEventListener('click', () => {
                confirmed = false;
                closeModal();
            });

            wrap.addEventListener('hidden.bs.modal', () => {
                wrap.remove();
                resolve(confirmed);
            });

            modal.show();
        });
    },

    /**
     * Zapne/vypne spinner overlay nad daným elementem.
     * @param {string|HTMLElement} el selektor nebo element
     * @param {boolean} on
     */
    loading(el, on = true) {
        const node = (typeof el === 'string') ? document.querySelector(el) : el;
        if (!node) {
            return;
        }

        const existing = node.querySelector(':scope > .app-loading-overlay');

        if (on) {
            if (existing) {
                return;
            }
            node.classList.add('app-loading');
            const overlay = document.createElement('div');
            overlay.className = 'app-loading-overlay';
            overlay.innerHTML =
                '<div class="spinner-border text-primary" role="status">' +
                    '<span class="visually-hidden">Načítám…</span>' +
                '</div>';
            node.appendChild(overlay);
        } else if (existing) {
            existing.remove();
            node.classList.remove('app-loading');
        }
    },

    /**
     * Datum -> "12. 2. 2026". Bere Date, "2026-02-12" i ISO string.
     */
    fmtDate(d) {
        if (!d) {
            return '';
        }

        let date;

        if (d instanceof Date) {
            date = d;
        } else {
            const match = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);
            date = match
                ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
                : new Date(d);
        }

        if (isNaN(date.getTime())) {
            return '';
        }

        return date.getDate() + '. ' + (date.getMonth() + 1) + '. ' + date.getFullYear();
    },

    /**
     * Sekundy -> "5:30" nebo "1:05:30". Prázdné/neplatné -> "".
     */
    fmtTime(seconds) {
        const total = Number(seconds);

        if (!isFinite(total) || total <= 0) {
            return '';
        }

        const pad = (n) => String(n).padStart(2, '0');
        const h = Math.floor(total / 3600);
        const m = Math.floor((total % 3600) / 60);
        const s = Math.floor(total % 60);

        return h > 0 ? h + ':' + pad(m) + ':' + pad(s) : m + ':' + pad(s);
    },

    /** Krok zadávání času ve formulářích: 5 minut (v sekundách). */
    TIME_STEP: 300,

    /**
     * Krok pro <input type="time"> podle uloženého času.
     * Nové časy se zadávají po 5 minutách, starší uložené hodnoty
     * (např. 13:00 nebo 12:30) zůstanou přesné, jen s jemnějším krokem.
     */
    timeInputStep(seconds) {
        const total = Math.max(0, Math.floor(Number(seconds) || 0));

        if (total % 300 === 0) {
            return 300;
        }

        return (total % 60 === 0) ? 60 : 1;
    },

    /**
     * Sekundy -> hodnota pro <input type="time">.
     * "hh:mm", při kroku 1 i "hh:mm:ss" (aby se uložené sekundy neztratily).
     * Víc než 23:59:59 input neumí, takže se hodnota ořízne.
     */
    timeInputValue(seconds, step) {
        const total = Math.min(23 * 3600 + 59 * 60 + 59, Math.max(0, Math.floor(Number(seconds) || 0)));
        const pad = (n) => String(n).padStart(2, '0');
        const hhmm = pad(Math.floor(total / 3600)) + ':' + pad(Math.floor((total % 3600) / 60));

        return Number(step) === 1 ? hhmm + ':' + pad(total % 60) : hhmm;
    },

    /**
     * Hodnota z <input type="time"> ("hh:mm" / "hh:mm:ss") -> sekundy.
     * @returns {{ok: boolean, value: (number|null)}}
     */
    parseTimeInput(text) {
        const raw = String(text === null || text === undefined ? '' : text).trim();

        if (raw === '') {
            return { ok: true, value: null };
        }

        const match = raw.match(/^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/);

        if (!match) {
            return { ok: false, value: null };
        }

        return {
            ok: true,
            value: Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] || 0)
        };
    },

    /**
     * Metry -> "850 m" nebo "5,2 km". Prázdné/neplatné -> "".
     */
    fmtDistance(meters) {
        const met = Number(meters);

        if (!isFinite(met) || met <= 0) {
            return '';
        }

        if (met < 1000) {
            return Math.round(met) + ' m';
        }

        const km = met / 1000;
        const text = km.toLocaleString('cs-CZ', {
            minimumFractionDigits: (km % 1 === 0) ? 0 : 1,
            maximumFractionDigits: 1
        });

        return text + ' km';
    }
};
