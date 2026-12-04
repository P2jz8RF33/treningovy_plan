/**
 * Login – odeslání formuláře na api/auth.php?action=login.
 *
 * Záměrně bez jQuery a bez Api wrapperu: stránka je samostatná a Api.init()
 * by stejně skončil 401/403 – tady jde jen o jeden POST s FormData.
 */
(function () {
    'use strict';

    const form = document.getElementById('loginForm');

    if (!form) {
        return;
    }

    const errorBox = document.getElementById('loginError');
    const usernameInput = document.getElementById('username');
    const passwordInput = document.getElementById('password');
    const submitBtn = document.getElementById('loginSubmit');
    const base = window.APP_BASE || '';

    let sending = false;

    /** Vypíše chybu pod formulář (textContent = žádné HTML z odpovědi). */
    function showError(message) {
        errorBox.textContent = message || '';
    }

    form.addEventListener('submit', async function (event) {
        event.preventDefault();

        if (sending) {
            return;
        }

        sending = true;
        submitBtn.disabled = true;
        showError('');

        try {
            const res = await fetch(base + '/api/auth.php?action=login', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Accept': 'application/json' },
                body: new FormData(form)
            });

            let json = null;

            try {
                json = await res.json();
            } catch (e) {
                json = null;
            }

            if (res.ok && json && json.ok === true) {
                window.location = (json.data && json.data.redirect) || 'index.php';
                return;
            }

            showError((json && json.error) || ('Přihlášení se nepovedlo (HTTP ' + res.status + ').'));

            // Heslo smaž, jméno nech vyplněné – ať se dá rychle opravit překlep.
            passwordInput.value = '';
            passwordInput.focus();
        } catch (e) {
            showError('Server neodpovídá, zkontroluj připojení.');
        } finally {
            sending = false;
            submitBtn.disabled = false;
        }
    });
})();
