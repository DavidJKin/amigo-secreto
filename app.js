/**
 * Amigo Secreto — Lógica Principal (Un Solo Link General + Doble Bloqueo en Vivo)
 *
 * Reglas estrictas:
 *  1. Un único link general (?sorteo=ID) para compartir en el grupo.
 *  2. Cuando alguien abre su nombre, ese nombre queda bloqueado ("Ya abierto") para todos los demás.
 *  3. La persona que ya abrió su nombre NO puede abrir el nombre de ninguna otra persona.
 */
(function () {
    'use strict';

    const {
        initStore,
        computeSecretSanta,
        getEffectiveFirebaseConfig,
        saveCustomFirebaseConfig,
        clearCustomFirebaseConfig
    } = window.SecretSantaStore;

    const {
        formatDateSpanish,
        formatTime12h,
        playCelebrationChime,
        launchConfetti,
        renderLuxuryCard
    } = window.SecretSantaCard;

    const STORAGE_SOUND_KEY = 'amigo_secreto_sound_v1';

    // Estado de la aplicación
    let store = null;
    let unsubscribeDraw = null;

    let setupParticipants = []; // [{ name, wish }]
    let setupExclusions = [];   // [{ from, to, mutual: true }]

    let activeDrawId = null;
    let activeAdminKey = null;
    let activeDrawData = null;
    let forceParticipantView = false;

    let pendingClaimIndex = null;
    let currentMySecret = null; // { giverName, receiverName, receiverWish }
    let participantSubView = 'list'; // 'list' | 'giftbox' | 'reveal'
    let isOpeningAnimation = false;
    let generatedCard = { dataUrl: null, blob: null };
    let soundEnabled = localStorage.getItem(STORAGE_SOUND_KEY) !== '0';

    const $ = (id) => document.getElementById(id);
    const dom = {
        brandHomeBtn: $('brandHomeBtn'),
        headerSubtitle: $('headerSubtitle'),
        liveStatusBtn: $('liveStatusBtn'),
        liveDot: $('liveDot'),
        liveText: $('liveText'),
        soundToggleBtn: $('soundToggleBtn'),
        soundIcon: $('soundIcon'),

        loadingScreen: $('loadingScreen'),
        adminSetupScreen: $('adminSetupScreen'),
        adminDashboardScreen: $('adminDashboardScreen'),
        participantScreen: $('participantScreen'),
        errorScreen: $('errorScreen'),

        localModeNotice: $('localModeNotice'),
        openCloudSetupBtn: $('openCloudSetupBtn'),

        // Setup
        loadExampleBtn: $('loadExampleBtn'),
        eventTitle: $('eventTitle'),
        eventDate: $('eventDate'),
        formattedDatePreview: $('formattedDatePreview'),
        eventTime: $('eventTime'),
        eventLocation: $('eventLocation'),
        eventBudget: $('eventBudget'),
        eventNotes: $('eventNotes'),

        participantInput: $('participantInput'),
        participantWishInput: $('participantWishInput'),
        addParticipantBtn: $('addParticipantBtn'),
        participantsList: $('participantsList'),
        participantCountBadge: $('participantCountBadge'),
        minParticipantsHint: $('minParticipantsHint'),

        enableExclusionsToggle: $('enableExclusionsToggle'),
        exclusionsPanel: $('exclusionsPanel'),
        exclFromSelect: $('exclFromSelect'),
        exclToSelect: $('exclToSelect'),
        addExclusionBtn: $('addExclusionBtn'),
        exclusionsList: $('exclusionsList'),
        createDrawBtn: $('createDrawBtn'),

        // Panel Admin
        adminTitle: $('adminTitle'),
        adminDetails: $('adminDetails'),
        createNewDrawBtn: $('createNewDrawBtn'),
        generalLinkInput: $('generalLinkInput'),
        copyGeneralLinkBtn: $('copyGeneralLinkBtn'),
        shareWhatsAppBtn: $('shareWhatsAppBtn'),
        enterAsParticipantBtn: $('enterAsParticipantBtn'),
        copyAdminLinkBtn: $('copyAdminLinkBtn'),
        adminProgressBadge: $('adminProgressBadge'),
        adminProgressList: $('adminProgressList'),

        // Participante
        backToAdminBar: $('backToAdminBar'),
        backToAdminBtn: $('backToAdminBtn'),
        partEventTitle: $('partEventTitle'),
        partEventDetails: $('partEventDetails'),
        partEventNotes: $('partEventNotes'),

        alreadyClaimedBanner: $('alreadyClaimedBanner'),
        claimedBannerName: $('claimedBannerName'),
        reopenMyResultBtn: $('reopenMyResultBtn'),

        partListView: $('partListView'),
        partRemainingBadge: $('partRemainingBadge'),
        partGrid: $('partGrid'),

        partGiftBoxView: $('partGiftBoxView'),
        giftBoxUserName: $('giftBoxUserName'),
        openGiftBoxBtn: $('openGiftBoxBtn'),

        partRevealView: $('partRevealView'),
        revealGiverName: $('revealGiverName'),
        revealReceiverName: $('revealReceiverName'),
        revealReceiverWishBox: $('revealReceiverWishBox'),
        revealReceiverWish: $('revealReceiverWish'),
        downloadPngBtn: $('downloadPngBtn'),
        sharePngBtn: $('sharePngBtn'),
        sharePngText: $('sharePngText'),
        hideScreenBtn: $('hideScreenBtn'),
        backToListBtn: $('backToListBtn'),

        // Error
        errorTitle: $('errorTitle'),
        errorDesc: $('errorDesc'),
        goHomeFromErrorBtn: $('goHomeFromErrorBtn'),

        // Modales
        confirmIdentityModal: $('confirmIdentityModal'),
        confirmModalName: $('confirmModalName'),
        cancelIdentityBtn: $('cancelIdentityBtn'),
        confirmIdentityBtn: $('confirmIdentityBtn'),

        privacyCoverModal: $('privacyCoverModal'),
        unhideScreenBtn: $('unhideScreenBtn'),

        imagePreviewModal: $('imagePreviewModal'),
        previewCardImg: $('previewCardImg'),
        closePreviewModalBtn: $('closePreviewModalBtn'),

        cloudSetupModal: $('cloudSetupModal'),
        closeCloudModalBtn: $('closeCloudModalBtn'),
        firebaseConfigInput: $('firebaseConfigInput'),
        disconnectCloudBtn: $('disconnectCloudBtn'),
        saveCloudConfigBtn: $('saveCloudConfigBtn'),

        toastContainer: $('toastContainer')
    };

    // =========================================================================
    // UTILIDADES
    // =========================================================================
    function escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str || '';
        return div.innerHTML;
    }

    function getBaseUrl() {
        return window.location.href.split('?')[0].split('#')[0];
    }

    function safeUpdateUrl(url) {
        try {
            window.history.replaceState({}, '', url);
        } catch (_) {}
    }

    function buildGeneralLink(drawId) {
        return `${getBaseUrl()}?sorteo=${encodeURIComponent(drawId)}`;
    }

    function buildAdminLink(drawId, adminKey) {
        return `${getBaseUrl()}?sorteo=${encodeURIComponent(drawId)}&admin=${encodeURIComponent(adminKey)}`;
    }

    async function copyText(text) {
        if (navigator.clipboard && window.isSecureContext) {
            try {
                await navigator.clipboard.writeText(text);
                return;
            } catch (_) {}
        }
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        try { document.execCommand('copy'); } catch (_) {}
        document.body.removeChild(ta);
    }

    function showToast(message, type = 'info') {
        const toast = document.createElement('div');
        const icon = type === 'error'
            ? 'fa-circle-exclamation'
            : type === 'success'
            ? 'fa-circle-check'
            : 'fa-sparkles';

        toast.className = `toast-item ${type}`;
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(10px)';
        toast.innerHTML = `<i class="fa-solid ${icon}"></i><span>${escapeHtml(message)}</span>`;
        dom.toastContainer.appendChild(toast);

        requestAnimationFrame(() => {
            toast.style.opacity = '1';
            toast.style.transform = 'translateY(0)';
        });

        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateY(8px)';
            setTimeout(() => toast.remove(), 260);
        }, 2900);
    }

    function updateSoundIcon() {
        dom.soundIcon.className = soundEnabled
            ? 'fa-solid fa-volume-high'
            : 'fa-solid fa-volume-xmark';
        dom.soundIcon.style.color = soundEnabled ? 'var(--graphite)' : 'var(--muted)';
    }

    function updateLiveBadge() {
        if (!store) return;
        if (store.mode === 'cloud') {
            dom.liveDot.style.background = 'var(--sage)';
            dom.liveDot.style.boxShadow = '0 0 0 3px rgba(21, 128, 61, 0.16)';
            dom.liveText.textContent = 'En vivo';
            dom.localModeNotice.classList.add('hidden');
        } else {
            dom.liveDot.style.background = 'var(--champagne-gold)';
            dom.liveDot.style.boxShadow = '0 0 0 3px rgba(197, 155, 67, 0.2)';
            dom.liveText.textContent = 'Modo local';
            dom.localModeNotice.classList.remove('hidden');
        }
    }

    function buildEventPillsHtml(ev = {}) {
        const pills = [];
        if (ev.date) {
            pills.push(`<span class="event-pill"><i class="fa-regular fa-calendar"></i>${escapeHtml(formatDateSpanish(ev.date))}</span>`);
        }
        if (ev.time) {
            pills.push(`<span class="event-pill"><i class="fa-regular fa-clock"></i>${escapeHtml(formatTime12h(ev.time))}</span>`);
        }
        if (ev.location) {
            pills.push(`<span class="event-pill"><i class="fa-solid fa-location-dot"></i>${escapeHtml(ev.location)}</span>`);
        }
        if (ev.budget) {
            pills.push(`<span class="event-pill"><i class="fa-solid fa-tag"></i>${escapeHtml(ev.budget)}</span>`);
        }
        return pills.join('');
    }

    function isCurrentUserAdmin() {
        if (!activeDrawData || !store) return false;
        const byKey = Boolean(activeAdminKey && activeDrawData.adminKey === activeAdminKey);
        const byUid = Boolean(activeDrawData.adminUid && activeDrawData.adminUid === store.uid);
        return byKey || byUid;
    }

    function getMyClaimedParticipant() {
        if (!activeDrawData || !store) return null;
        return activeDrawData.participants.find(p => p.opened && p.claimedByUid === store.uid) || null;
    }

    // Extrae firebaseConfig tanto desde JSON puro como desde el snippet JS de Firebase Console
    function parseFirebaseConfigInput(rawText) {
        const text = String(rawText || '').trim();
        if (!text) throw new Error('Pega el bloque firebaseConfig.');

        try {
            const parsed = JSON.parse(text);
            if (parsed.apiKey && parsed.projectId) return parsed;
        } catch (_) {}

        const keys = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'];
        const out = {};
        for (const k of keys) {
            const rx = new RegExp(`${k}\\s*:\\s*["'\`]([^"'\`]+)["'\`]`);
            const m = text.match(rx);
            if (m) out[k] = m[1].trim();
        }
        if (!out.apiKey || !out.projectId) {
            throw new Error('No se encontraron apiKey y projectId en el texto pegado.');
        }
        return out;
    }

    // =========================================================================
    // PANTALLAS PRINCIPALES
    // =========================================================================
    function hideAllScreens() {
        dom.loadingScreen.classList.add('hidden');
        dom.adminSetupScreen.classList.add('hidden');
        dom.adminDashboardScreen.classList.add('hidden');
        dom.participantScreen.classList.add('hidden');
        dom.errorScreen.classList.add('hidden');
    }

    function showSetupScreen() {
        hideAllScreens();
        dom.headerSubtitle.textContent = 'Organizador';
        updateLiveBadge();
        dom.adminSetupScreen.classList.remove('hidden');
    }

    function showErrorScreen(title, desc) {
        hideAllScreens();
        dom.headerSubtitle.textContent = 'Aviso';
        dom.errorTitle.textContent = title;
        dom.errorDesc.textContent = desc;
        dom.errorScreen.classList.remove('hidden');
    }

    // =========================================================================
    // RENDER: FORMULARIO DE PARTICIPANTES Y EXCLUSIONES
    // =========================================================================
    function renderSetupParticipants() {
        const count = setupParticipants.length;
        dom.participantCountBadge.textContent = `${count} ${count === 1 ? 'persona' : 'personas'}`;
        dom.minParticipantsHint.classList.toggle('hidden', count >= 3);

        dom.participantsList.innerHTML = '';
        if (count === 0) {
            dom.participantsList.innerHTML = '<p style="font-size:0.8rem; color:var(--muted); font-style:italic; padding:0.25rem 0;">Aún no has agregado participantes.</p>';
        } else {
            setupParticipants.forEach((p, idx) => {
                const row = document.createElement('div');
                row.className = 'setup-person-item';
                const wishHtml = p.wish
                    ? `<p class="setup-person-wish"><i class="fa-regular fa-star" style="color:var(--champagne-gold); margin-right:0.25rem;"></i>${escapeHtml(p.wish)}</p>`
                    : '';

                row.innerHTML = `
                    <div class="setup-person-info">
                        <div class="setup-person-name"><span>${escapeHtml(p.name)}</span></div>
                        ${wishHtml}
                    </div>
                    <button type="button" class="remove-chip-btn" aria-label="Eliminar ${escapeHtml(p.name)}">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                `;
                row.querySelector('button').addEventListener('click', () => {
                    const removed = setupParticipants[idx].name;
                    setupParticipants.splice(idx, 1);
                    setupExclusions = setupExclusions.filter(
                        ex => ex.from.toLowerCase() !== removed.toLowerCase() &&
                              ex.to.toLowerCase() !== removed.toLowerCase()
                    );
                    renderSetupParticipants();
                });
                dom.participantsList.appendChild(row);
            });
        }

        renderExclusionControls();
    }

    function renderExclusionControls() {
        const showExcl = dom.enableExclusionsToggle.checked;
        dom.exclusionsPanel.classList.toggle('hidden', !showExcl);
        if (!showExcl) return;

        const optionsHtml = setupParticipants.length < 2
            ? '<option value="">Agrega al menos 2 personas</option>'
            : setupParticipants.map(p => `<option value="${escapeHtml(p.name)}">${escapeHtml(p.name)}</option>`).join('');

        dom.exclFromSelect.innerHTML = optionsHtml;
        dom.exclToSelect.innerHTML = optionsHtml;
        if (setupParticipants.length >= 2) {
            dom.exclToSelect.selectedIndex = 1;
        }

        dom.exclusionsList.innerHTML = '';
        setupExclusions.forEach((ex, idx) => {
            const chip = document.createElement('span');
            chip.className = 'exclusion-chip';
            chip.innerHTML = `
                <span>${escapeHtml(ex.from)} ↔ ${escapeHtml(ex.to)}</span>
                <button type="button" aria-label="Quitar restricción" style="color:var(--crimson); display:inline-flex;">
                    <i class="fa-solid fa-xmark"></i>
                </button>
            `;
            chip.querySelector('button').addEventListener('click', () => {
                setupExclusions.splice(idx, 1);
                renderExclusionControls();
            });
            dom.exclusionsList.appendChild(chip);
        });
    }

    function addParticipantFromInputs() {
        const name = dom.participantInput.value.trim();
        if (!name) return;

        if (setupParticipants.some(p => p.name.toLowerCase() === name.toLowerCase())) {
            showToast(`"${name}" ya está en la lista.`, 'error');
            dom.participantInput.select();
            return;
        }

        const wish = dom.participantWishInput.value.trim();
        setupParticipants.push({ name, wish });
        dom.participantInput.value = '';
        dom.participantWishInput.value = '';
        dom.participantInput.focus();
        renderSetupParticipants();
    }

    // =========================================================================
    // CREACIÓN Y SUSCRIPCIÓN AL SORTEO EN TIEMPO REAL
    // =========================================================================
    async function handleCreateDraw() {
        if (!store) {
            showToast('Conectando con el servicio, intenta en un segundo...', 'error');
            return;
        }
        if (setupParticipants.length < 3) {
            showToast('Agrega al menos 3 participantes.', 'error');
            dom.participantInput.focus();
            return;
        }

        const activeExclusions = dom.enableExclusionsToggle.checked ? setupExclusions : [];
        let pairs;
        try {
            pairs = computeSecretSanta(setupParticipants, activeExclusions);
        } catch (err) {
            showToast(err.message || 'No se pudo realizar el sorteo.', 'error');
            return;
        }

        dom.createDrawBtn.disabled = true;
        dom.createDrawBtn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i><span>Creando sorteo...</span>';

        try {
            const eventInfo = {
                title: dom.eventTitle.value.trim() || 'Amigo Secreto',
                date: dom.eventDate.value || '',
                time: dom.eventTime.value || '',
                location: dom.eventLocation.value.trim(),
                budget: dom.eventBudget.value.trim(),
                notes: dom.eventNotes.value.trim()
            };

            const { drawId, adminKey } = await store.createDraw(eventInfo, pairs);
            activeDrawId = drawId;
            activeAdminKey = adminKey;
            forceParticipantView = false;
            participantSubView = 'list';
            currentMySecret = null;

            safeUpdateUrl(buildAdminLink(drawId, adminKey));
            playCelebrationChime(soundEnabled);
            launchConfetti();
            showToast('¡Sorteo creado! Comparte el link general.', 'success');

            subscribeToActiveDraw(drawId);
        } catch (err) {
            console.error(err);
            showToast('Error al guardar el sorteo. Revisa tu conexión o reglas de Firestore.', 'error');
        } finally {
            dom.createDrawBtn.disabled = false;
            dom.createDrawBtn.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i><span>Crear Sorteo y Generar Link General</span>';
        }
    }

    function subscribeToActiveDraw(drawId) {
        if (unsubscribeDraw) {
            unsubscribeDraw();
            unsubscribeDraw = null;
        }

        unsubscribeDraw = store.subscribeDraw(
            drawId,
            (data) => {
                if (!data) {
                    const extraMsg = store.mode === 'local'
                        ? 'Este sorteo se creó en modo prueba local en otro navegador o dispositivo. Conecta Firebase para usarlo entre distintos celulares.'
                        : 'Este enlace no corresponde a ningún sorteo activo. Verifica el link con el organizador.';
                    showErrorScreen('Sorteo no encontrado', extraMsg);
                    return;
                }

                activeDrawData = data;
                if (isCurrentUserAdmin() && !forceParticipantView) {
                    renderAdminDashboard();
                } else {
                    renderParticipantScreen();
                }
            },
            () => {
                showErrorScreen(
                    'Error de conexión',
                    'No pudimos sincronizar el sorteo en tiempo real. Revisa tu conexión a internet o las reglas de Firestore.'
                );
            }
        );
    }

    // =========================================================================
    // RENDER: PANEL DEL ADMINISTRADOR (SIN SPOILERS)
    // =========================================================================
    function renderAdminDashboard() {
        hideAllScreens();
        dom.headerSubtitle.textContent = 'Panel de Administrador';
        dom.adminDashboardScreen.classList.remove('hidden');

        const ev = activeDrawData.event || {};
        dom.adminTitle.textContent = ev.title || 'Amigo Secreto';
        dom.adminDetails.innerHTML = buildEventPillsHtml(ev);
        dom.generalLinkInput.value = buildGeneralLink(activeDrawId);

        const total = activeDrawData.participants.length;
        const openedCount = activeDrawData.participants.filter(p => p.opened).length;
        dom.adminProgressBadge.textContent = `${openedCount} / ${total} abiertos`;

        dom.adminProgressList.innerHTML = '';
        activeDrawData.participants.forEach((p, idx) => {
            const row = document.createElement('div');
            row.className = 'envelope-row';
            row.innerHTML = `
                <div class="envelope-person">
                    <div class="envelope-avatar ${p.opened ? 'sent' : ''}">
                        <i class="fa-solid ${p.opened ? 'fa-lock' : 'fa-clock'}"></i>
                    </div>
                    <div>
                        <p style="font-weight:700; font-size:0.92rem; color:var(--graphite);">${escapeHtml(p.name)}</p>
                        <p style="font-size:0.76rem; color:${p.opened ? 'var(--sage)' : 'var(--muted)'}; font-weight:${p.opened ? '600' : '400'};">
                            ${p.opened ? 'Ya abrió su regalo (bloqueado)' : 'Pendiente por abrir'}
                        </p>
                    </div>
                </div>
                ${p.opened
                    ? `<button type="button" class="mini-btn badge-crimson-btn unlock-btn">Desbloquear</button>`
                    : `<span class="badge badge-ivory">En espera</span>`
                }
            `;
            const unlockBtn = row.querySelector('.unlock-btn');
            if (unlockBtn) {
                unlockBtn.addEventListener('click', async () => {
                    try {
                        await store.unlockParticipant(activeDrawId, idx);
                        showToast(`Se desbloqueó a ${p.name}`, 'success');
                    } catch (err) {
                        console.error(err);
                        showToast('No se pudo desbloquear.', 'error');
                    }
                });
            }
            dom.adminProgressList.appendChild(row);
        });
    }

    // =========================================================================
    // RENDER: PANTALLA DE PARTICIPANTE (UN SOLO LINK GENERAL)
    // =========================================================================
    function setParticipantSubView(view) {
        participantSubView = view;
        dom.partListView.classList.toggle('hidden', view !== 'list');
        dom.partGiftBoxView.classList.toggle('hidden', view !== 'giftbox');
        dom.partRevealView.classList.toggle('hidden', view !== 'reveal');
    }

    function renderParticipantScreen() {
        hideAllScreens();
        dom.headerSubtitle.textContent = 'Sorteo en Vivo';
        dom.participantScreen.classList.remove('hidden');

        dom.backToAdminBar.classList.toggle('hidden', !isCurrentUserAdmin());

        const ev = activeDrawData.event || {};
        dom.partEventTitle.textContent = ev.title || 'Amigo Secreto';
        dom.partEventDetails.innerHTML = buildEventPillsHtml(ev);

        if (ev.notes && ev.notes.trim()) {
            dom.partEventNotes.textContent = ev.notes.trim();
            dom.partEventNotes.classList.remove('hidden');
        } else {
            dom.partEventNotes.classList.add('hidden');
        }

        const myClaimed = getMyClaimedParticipant();
        if (myClaimed) {
            dom.claimedBannerName.textContent = myClaimed.name;
            dom.alreadyClaimedBanner.classList.remove('hidden');
        } else {
            dom.alreadyClaimedBanner.classList.add('hidden');
            // Si el admin desbloqueó a este usuario mientras veía su resultado, volver a la lista
            if (participantSubView !== 'list' && !isOpeningAnimation) {
                currentMySecret = null;
                setParticipantSubView('list');
            }
        }

        const pendingCount = activeDrawData.participants.filter(p => !p.opened).length;
        dom.partRemainingBadge.textContent = `${pendingCount} disponibles`;

        dom.partGrid.innerHTML = '';
        activeDrawData.participants.forEach((p, idx) => {
            const isMine = Boolean(p.opened && p.claimedByUid === store.uid);
            const isLockedByOther = Boolean(p.opened && !isMine);
            const iAlreadyOpenedSomeoneElse = Boolean(myClaimed && !isMine);

            const btn = document.createElement('button');
            btn.type = 'button';

            if (isMine) {
                // Este es el propio nombre que esta persona ya abrió
                btn.className = 'person-card-btn is-mine';
                btn.innerHTML = `
                    <div style="min-width:0;">
                        <p style="font-weight:700; font-size:0.98rem; color:var(--graphite);">${escapeHtml(p.name)}</p>
                        <p style="font-size:0.76rem; font-weight:700; color:var(--sage); margin-top:0.15rem;">Tu regalo • Toca para ver</p>
                    </div>
                    <div class="person-card-icon" style="background:var(--sage); color:var(--white);">
                        <i class="fa-solid fa-gift"></i>
                    </div>
                `;
                btn.addEventListener('click', () => reopenOwnSecret(idx));
            } else if (isLockedByOther) {
                // Nombre ya abierto por otra persona: bloqueado para todos
                btn.className = 'person-card-btn is-locked';
                btn.innerHTML = `
                    <div style="min-width:0;">
                        <p style="font-weight:600; font-size:0.98rem; color:var(--muted); text-decoration:line-through;">${escapeHtml(p.name)}</p>
                        <p style="font-size:0.75rem; color:var(--muted); margin-top:0.15rem;">Ya abierto</p>
                    </div>
                    <div class="person-card-icon" style="background:rgba(24,24,27,0.06); color:var(--muted);">
                        <i class="fa-solid fa-lock"></i>
                    </div>
                `;
                btn.addEventListener('click', () => {
                    showToast(`${p.name} ya abrió su regalo y está bloqueado.`, 'error');
                });
            } else {
                // Nombre aún disponible (pero bloqueado para mí si yo ya abrí el mío)
                btn.className = `person-card-btn ${iAlreadyOpenedSomeoneElse ? 'is-locked' : ''}`;
                btn.innerHTML = `
                    <div style="min-width:0;">
                        <p style="font-weight:700; font-size:0.98rem; color:var(--graphite);">${escapeHtml(p.name)}</p>
                        <p style="font-size:0.75rem; color:var(--muted); margin-top:0.15rem;">
                            ${iAlreadyOpenedSomeoneElse ? 'Bloqueado para ti' : 'Disponible'}
                        </p>
                    </div>
                    <div class="person-card-icon" style="background:var(--ivory); color:${iAlreadyOpenedSomeoneElse ? 'var(--muted)' : 'var(--crimson)'};">
                        <i class="fa-solid ${iAlreadyOpenedSomeoneElse ? 'fa-ban' : 'fa-chevron-right'}" style="font-size:0.78rem;"></i>
                    </div>
                `;
                btn.addEventListener('click', () => {
                    if (iAlreadyOpenedSomeoneElse) {
                        showToast(`Ya abriste tu regalo como ${myClaimed.name}. No puedes abrir a otra persona.`, 'error');
                        return;
                    }
                    pendingClaimIndex = idx;
                    dom.confirmModalName.textContent = p.name;
                    dom.confirmIdentityModal.classList.remove('hidden');
                });
            }

            dom.partGrid.appendChild(btn);
        });

        setParticipantSubView(participantSubView);
    }

    async function handleConfirmClaim() {
        if (pendingClaimIndex === null || !activeDrawId || !store) return;
        const idx = pendingClaimIndex;

        dom.confirmIdentityBtn.disabled = true;
        dom.confirmIdentityBtn.textContent = 'Bloqueando...';

        try {
            const secret = await store.claimParticipant(activeDrawId, idx);
            currentMySecret = secret;
            dom.confirmIdentityModal.classList.add('hidden');
            pendingClaimIndex = null;

            dom.giftBoxUserName.textContent = secret.giverName;
            dom.openGiftBoxBtn.classList.remove('opening');
            setParticipantSubView('giftbox');
            window.scrollTo({ top: 0, behavior: 'smooth' });
        } catch (err) {
            dom.confirmIdentityModal.classList.add('hidden');
            pendingClaimIndex = null;
            showToast(err.message || 'No se pudo abrir este nombre.', 'error');
        } finally {
            dom.confirmIdentityBtn.disabled = false;
            dom.confirmIdentityBtn.textContent = 'Sí, abrir';
        }
    }

    async function reopenOwnSecret(idx) {
        try {
            const secret = currentMySecret || await store.getMySecret(activeDrawId, idx);
            currentMySecret = secret;
            await showRevealedView(secret, false);
        } catch (err) {
            showToast('No se pudo cargar tu resultado.', 'error');
        }
    }

    function handleOpenGiftBox() {
        if (isOpeningAnimation || !currentMySecret) return;
        isOpeningAnimation = true;
        dom.openGiftBoxBtn.classList.add('opening');

        setTimeout(() => {
            isOpeningAnimation = false;
            showRevealedView(currentMySecret, true);
        }, 520);
    }

    async function showRevealedView(secret, withCelebration = true) {
        if (withCelebration) {
            playCelebrationChime(soundEnabled);
            launchConfetti();
        }

        dom.revealGiverName.textContent = secret.giverName;
        dom.revealReceiverName.textContent = secret.receiverName;

        if (secret.receiverWish && secret.receiverWish.trim()) {
            dom.revealReceiverWish.textContent = secret.receiverWish.trim();
            dom.revealReceiverWishBox.classList.remove('hidden');
        } else {
            dom.revealReceiverWishBox.classList.add('hidden');
        }

        dom.sharePngText.textContent = navigator.share ? 'Compartir / Ver Tarjeta' : 'Ver Tarjeta';
        setParticipantSubView('reveal');
        window.scrollTo({ top: 0, behavior: 'smooth' });

        generatedCard = await renderLuxuryCard(secret, activeDrawData?.event || {});
    }

    // =========================================================================
    // EVENTOS DE INTERFAZ
    // =========================================================================
    function bindEvents() {
        updateSoundIcon();

        dom.soundToggleBtn.addEventListener('click', () => {
            soundEnabled = !soundEnabled;
            localStorage.setItem(STORAGE_SOUND_KEY, soundEnabled ? '1' : '0');
            updateSoundIcon();
            showToast(soundEnabled ? 'Sonido activado' : 'Sonido silenciado');
        });

        dom.brandHomeBtn.addEventListener('click', () => {
            // Si es un participante (no admin), no sacarlo del sorteo por accidente
            if (activeDrawId && !isCurrentUserAdmin()) return;
            if (unsubscribeDraw) {
                unsubscribeDraw();
                unsubscribeDraw = null;
            }
            activeDrawId = null;
            activeAdminKey = null;
            activeDrawData = null;
            forceParticipantView = false;
            participantSubView = 'list';
            safeUpdateUrl(getBaseUrl());
            showSetupScreen();
        });

        // Configurar Firebase desde el asistente visual
        const openCloudModal = () => {
            const current = getEffectiveFirebaseConfig();
            dom.disconnectCloudBtn.classList.toggle('hidden', !localStorage.getItem('amigo_secreto_firebase_config_v1'));
            if (current && current.config) {
                dom.firebaseConfigInput.value = JSON.stringify(current.config, null, 2);
            }
            dom.cloudSetupModal.classList.remove('hidden');
        };

        dom.liveStatusBtn.addEventListener('click', openCloudModal);
        dom.openCloudSetupBtn.addEventListener('click', openCloudModal);
        dom.closeCloudModalBtn.addEventListener('click', () => dom.cloudSetupModal.classList.add('hidden'));

        dom.saveCloudConfigBtn.addEventListener('click', () => {
            try {
                const cfg = parseFirebaseConfigInput(dom.firebaseConfigInput.value);
                saveCustomFirebaseConfig(cfg);
                showToast('Configuración guardada. Conectando...', 'success');
                setTimeout(() => window.location.reload(), 450);
            } catch (err) {
                showToast(err.message, 'error');
            }
        });

        dom.disconnectCloudBtn.addEventListener('click', () => {
            clearCustomFirebaseConfig();
            window.location.reload();
        });

        // Formulario de creación
        dom.eventDate.addEventListener('change', () => {
            dom.formattedDatePreview.textContent = dom.eventDate.value
                ? formatDateSpanish(dom.eventDate.value)
                : '';
        });

        dom.loadExampleBtn.addEventListener('click', () => {
            dom.eventTitle.value = 'Amigo Secreto Navidad 2026';
            dom.eventDate.value = '2026-12-24';
            dom.formattedDatePreview.textContent = formatDateSpanish('2026-12-24');
            dom.eventTime.value = '21:00';
            dom.eventLocation.value = 'Casa de la Familia';
            dom.eventBudget.value = '$20 USD';
            dom.eventNotes.value = 'Traer el regalo envuelto con una pista escrita.';
            setupParticipants = [
                { name: 'Sofía', wish: 'Libros de misterio, café o velas' },
                { name: 'Mateo', wish: 'Chocolates amargos o accesorios tech' },
                { name: 'Valentina', wish: 'Plantas pequeñas o tazas bonitas' },
                { name: 'Diego', wish: 'Juegos de mesa o calcetines divertidos' },
                { name: 'Camila', wish: 'Agendas, té o cuidado facial' }
            ];
            setupExclusions = [];
            renderSetupParticipants();
            showToast('Ejemplo cargado', 'success');
        });

        dom.addParticipantBtn.addEventListener('click', addParticipantFromInputs);
        [dom.participantInput, dom.participantWishInput].forEach(inp => {
            inp.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    addParticipantFromInputs();
                }
            });
        });

        dom.enableExclusionsToggle.addEventListener('change', renderExclusionControls);

        dom.addExclusionBtn.addEventListener('click', () => {
            const from = dom.exclFromSelect.value;
            const to = dom.exclToSelect.value;
            if (!from || !to) return;
            if (from === to) {
                showToast('Elige dos personas diferentes.', 'error');
                return;
            }
            const exists = setupExclusions.some(
                ex => (ex.from === from && ex.to === to) || (ex.from === to && ex.to === from)
            );
            if (exists) {
                showToast('Esa restricción ya existe.');
                return;
            }
            setupExclusions.push({ from, to, mutual: true });
            renderExclusionControls();
        });

        dom.createDrawBtn.addEventListener('click', handleCreateDraw);

        // Panel Admin
        dom.copyGeneralLinkBtn.addEventListener('click', async () => {
            await copyText(buildGeneralLink(activeDrawId));
            showToast('Link general copiado', 'success');
        });

        dom.shareWhatsAppBtn.addEventListener('click', () => {
            const ev = activeDrawData.event || {};
            const link = buildGeneralLink(activeDrawId);
            const dateLine = ev.date ? `\n📅 Fecha: ${formatDateSpanish(ev.date)}` : '';
            const msg = `¡Hola a todos! 🎁\n\nYa está listo nuestro sorteo de *${ev.title || 'Amigo Secreto'}*.${dateLine}\n\nEntra a este único enlace, selecciona tu nombre y abre tu regalo (en cuanto lo abras, tu nombre quedará bloqueado para los demás):\n${link}`;
            window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
        });

        dom.copyAdminLinkBtn.addEventListener('click', async () => {
            await copyText(buildAdminLink(activeDrawId, activeDrawData.adminKey));
            showToast('Link de administrador copiado', 'success');
        });

        dom.enterAsParticipantBtn.addEventListener('click', () => {
            forceParticipantView = true;
            participantSubView = 'list';
            renderParticipantScreen();
            window.scrollTo({ top: 0, behavior: 'smooth' });
        });

        dom.backToAdminBtn.addEventListener('click', () => {
            forceParticipantView = false;
            renderAdminDashboard();
        });

        dom.createNewDrawBtn.addEventListener('click', () => dom.brandHomeBtn.click());

        // Acciones Participante
        dom.cancelIdentityBtn.addEventListener('click', () => {
            pendingClaimIndex = null;
            dom.confirmIdentityModal.classList.add('hidden');
        });

        dom.confirmIdentityBtn.addEventListener('click', handleConfirmClaim);
        dom.openGiftBoxBtn.addEventListener('click', handleOpenGiftBox);

        dom.reopenMyResultBtn.addEventListener('click', () => {
            const mine = getMyClaimedParticipant();
            if (mine) reopenOwnSecret(mine.index);
        });

        dom.backToListBtn.addEventListener('click', () => {
            setParticipantSubView('list');
        });

        dom.downloadPngBtn.addEventListener('click', () => {
            if (!generatedCard.dataUrl || !currentMySecret) return;
            const safeName = currentMySecret.giverName
                .toLowerCase()
                .replace(/[^a-z0-9áéíóúñ]+/gi, '-')
                .replace(/^-|-$/g, '') || 'participante';
            const a = document.createElement('a');
            a.download = `amigo-secreto-${safeName}.png`;
            a.href = generatedCard.dataUrl;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            showToast('Tarjeta guardada en tu dispositivo', 'success');
        });

        dom.sharePngBtn.addEventListener('click', async () => {
            if (!generatedCard.dataUrl || !currentMySecret) return;
            if (navigator.share && generatedCard.blob) {
                const safeName = currentMySecret.giverName.toLowerCase().replace(/[^a-z0-9áéíóúñ]+/gi, '-');
                const file = new File([generatedCard.blob], `amigo-secreto-${safeName}.png`, { type: 'image/png' });
                if (navigator.canShare && navigator.canShare({ files: [file] })) {
                    try {
                        await navigator.share({
                            title: activeDrawData?.event?.title || 'Amigo Secreto',
                            files: [file]
                        });
                        return;
                    } catch (e) {
                        if (e.name === 'AbortError') return;
                    }
                }
            }
            dom.previewCardImg.src = generatedCard.dataUrl;
            dom.imagePreviewModal.classList.remove('hidden');
        });

        dom.closePreviewModalBtn.addEventListener('click', () => {
            dom.imagePreviewModal.classList.add('hidden');
        });

        dom.hideScreenBtn.addEventListener('click', () => {
            dom.privacyCoverModal.classList.remove('hidden');
        });

        dom.unhideScreenBtn.addEventListener('click', () => {
            dom.privacyCoverModal.classList.add('hidden');
        });

        dom.goHomeFromErrorBtn.addEventListener('click', () => {
            if (unsubscribeDraw) {
                unsubscribeDraw();
                unsubscribeDraw = null;
            }
            activeDrawId = null;
            activeAdminKey = null;
            activeDrawData = null;
            safeUpdateUrl(getBaseUrl());
            showSetupScreen();
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                dom.imagePreviewModal.classList.add('hidden');
                dom.cloudSetupModal.classList.add('hidden');
                if (!dom.confirmIdentityModal.classList.contains('hidden')) {
                    pendingClaimIndex = null;
                    dom.confirmIdentityModal.classList.add('hidden');
                }
            }
        });
    }

    // =========================================================================
    // ARRANQUE
    // =========================================================================
    async function startApp() {
        bindEvents();
        renderSetupParticipants();

        try {
            store = await initStore();
            updateLiveBadge();

            const params = new URLSearchParams(window.location.search);
            const drawId = params.get('sorteo');
            const adminKey = params.get('admin');

            if (drawId) {
                activeDrawId = drawId;
                activeAdminKey = adminKey;
                subscribeToActiveDraw(drawId);
            } else {
                showSetupScreen();
            }
        } catch (err) {
            console.error('Error iniciando app:', err);
            showErrorScreen(
                'No se pudo conectar con Firebase',
                'Verifica que hayas activado "Anonymous" en Firebase Authentication y creado tu base de datos Firestore.'
            );
        }
    }

    startApp();
})();
