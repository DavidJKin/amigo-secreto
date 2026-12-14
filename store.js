/**
 * Amigo Secreto — Motor de Sorteo y Sincronización en Tiempo Real
 *
 * - Con Firebase Firestore configurado: sincroniza en tiempo real entre todos los celulares
 *   usando transacciones atómicas (`runTransaction`) y documentos separados (`sobres/{idx}`)
 *   para que nadie pueda pisar el turno de otro ni espiar resultados ajenos en DevTools.
 * - Sin Firebase aún configurado: funciona al instante en Modo Prueba Local en Vivo
 *   (`BroadcastChannel` + `localStorage`), donde cada pestaña nueva simula un celular distinto.
 */
(function (global) {
    'use strict';

    const SAVED_FIREBASE_CFG_KEY = 'amigo_secreto_firebase_config_v1';
    const LOCAL_DB_PREFIX = 'amigo_secreto_live_draw_';
    const LOCAL_UID_SESSION_KEY = 'amigo_secreto_tab_uid_v1';
    const CLOUD_CLAIM_PREFIX = 'amigo_secreto_my_claim_';

    // =========================================================================
    // 1. UTILIDADES ALEATORIAS Y ALGORITMO DE CICLO ÚNICO CON EXCLUSIONES
    // =========================================================================
    function randomInt(maxExclusive) {
        if (maxExclusive <= 1) return 0;
        const arr = new Uint32Array(1);
        const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
        do {
            if (global.crypto && global.crypto.getRandomValues) {
                global.crypto.getRandomValues(arr);
            } else {
                arr[0] = Math.floor(Math.random() * 0x100000000);
            }
        } while (arr[0] >= limit);
        return arr[0] % maxExclusive;
    }

    function generateShortId(len = 8) {
        const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
        let out = '';
        for (let i = 0; i < len; i++) {
            out += chars[randomInt(chars.length)];
        }
        return out;
    }

    function shuffleCopy(arr) {
        const a = [...arr];
        for (let i = a.length - 1; i > 0; i--) {
            const j = randomInt(i + 1);
            [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
    }

    /**
     * Genera el sorteo garantizando que nadie se toque a sí mismo,
     * priorizando un único ciclo completo (sin sub-parejas A <-> B) y respetando exclusiones.
     */
    function computeSecretSanta(participants, exclusions = []) {
        const n = participants.length;
        if (n < 3) {
            throw new Error('Agrega al menos 3 participantes.');
        }

        const forbidden = new Set();
        const nameToIdx = new Map();
        participants.forEach((p, idx) => nameToIdx.set(p.name.toLowerCase(), idx));

        exclusions.forEach(ex => {
            const a = nameToIdx.get(String(ex.from || '').toLowerCase());
            const b = nameToIdx.get(String(ex.to || '').toLowerCase());
            if (a !== undefined && b !== undefined && a !== b) {
                forbidden.add(`${a}->${b}`);
                if (ex.mutual !== false) forbidden.add(`${b}->${a}`);
            }
        });

        const canGift = (i, j) => i !== j && !forbidden.has(`${i}->${j}`);
        const maxSteps = 25000;
        let steps = 0;

        // Intento 1: Ciclo Hamiltoniano único aleatorio
        const perm = shuffleCopy(Array.from({ length: n }, (_, i) => i));
        const canGiftPerm = (pi, pj) => canGift(perm[pi], perm[pj]);
        const pPath = [0];
        const pVisited = new Array(n).fill(false);
        pVisited[0] = true;

        function solveCyclePerm() {
            if (++steps > maxSteps) return false;
            const last = pPath[pPath.length - 1];
            if (pPath.length === n) return canGiftPerm(last, pPath[0]);

            const candidates = [];
            for (let next = 0; next < n; next++) {
                if (!pVisited[next] && canGiftPerm(last, next)) candidates.push(next);
            }
            for (const next of shuffleCopy(candidates)) {
                pVisited[next] = true;
                pPath.push(next);
                if (solveCyclePerm()) return true;
                pPath.pop();
                pVisited[next] = false;
            }
            return false;
        }

        if (solveCyclePerm()) {
            const assignedIdx = new Array(n);
            for (let k = 0; k < n; k++) {
                assignedIdx[perm[pPath[k]]] = perm[pPath[(k + 1) % n]];
            }
            return participants.map((giver, idx) => ({
                giver,
                receiver: participants[assignedIdx[idx]]
            }));
        }

        // Intento 2: Derangement general si las restricciones impiden un ciclo único
        const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => {
            let ca = 0, cb = 0;
            for (let j = 0; j < n; j++) {
                if (canGift(a, j)) ca++;
                if (canGift(b, j)) cb++;
            }
            return ca - cb;
        });

        const taken = new Array(n).fill(false);
        const resultIdx = new Array(n).fill(-1);
        steps = 0;

        function solveDerangement(depth) {
            if (++steps > maxSteps) return false;
            if (depth === n) return true;
            const giver = order[depth];
            const candidates = [];
            for (let r = 0; r < n; r++) {
                if (!taken[r] && canGift(giver, r)) candidates.push(r);
            }
            for (const r of shuffleCopy(candidates)) {
                taken[r] = true;
                resultIdx[giver] = r;
                if (solveDerangement(depth + 1)) return true;
                taken[r] = false;
                resultIdx[giver] = -1;
            }
            return false;
        }

        if (solveDerangement(0)) {
            return participants.map((giver, idx) => ({
                giver,
                receiver: participants[resultIdx[idx]]
            }));
        }

        throw new Error('Las restricciones elegidas hacen imposible el sorteo. Quita alguna restricción e intenta de nuevo.');
    }

    // =========================================================================
    // 2. RESOLUCIÓN DE CONFIGURACIÓN DE FIREBASE
    // =========================================================================
    function getEffectiveFirebaseConfig() {
        // 1) Soporte si existe __firebase_config inyectado en entorno sandbox
        if (typeof __firebase_config !== 'undefined' && __firebase_config) {
            try {
                return { config: JSON.parse(__firebase_config), sandboxAppId: typeof __app_id !== 'undefined' ? __app_id : 'default-app-id' };
            } catch (_) {}
        }
        // 2) Configuración definida en firebase-config.js
        if (global.FIREBASE_CONFIG && global.FIREBASE_CONFIG.apiKey && global.FIREBASE_CONFIG.projectId) {
            return { config: global.FIREBASE_CONFIG, sandboxAppId: null };
        }
        // 3) Configuración guardada desde el asistente visual de la app
        try {
            const raw = localStorage.getItem(SAVED_FIREBASE_CFG_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && parsed.apiKey && parsed.projectId) {
                    return { config: parsed, sandboxAppId: null };
                }
            }
        } catch (_) {}

        return null;
    }

    function saveCustomFirebaseConfig(cfgObj) {
        localStorage.setItem(SAVED_FIREBASE_CFG_KEY, JSON.stringify(cfgObj));
    }

    function clearCustomFirebaseConfig() {
        localStorage.removeItem(SAVED_FIREBASE_CFG_KEY);
    }

    // Caché local del resultado propio reclamado en este dispositivo
    function getCachedMySecret(drawId, uid) {
        try {
            const raw = localStorage.getItem(`${CLOUD_CLAIM_PREFIX}${drawId}_${uid}`);
            return raw ? JSON.parse(raw) : null;
        } catch (_) {
            return null;
        }
    }

    function setCachedMySecret(drawId, uid, secretObj) {
        try {
            localStorage.setItem(`${CLOUD_CLAIM_PREFIX}${drawId}_${uid}`, JSON.stringify(secretObj));
        } catch (_) {}
    }

    // =========================================================================
    // 3. ADAPTADOR EN LA NUBE (FIREBASE FIRESTORE + TRANSACCIONES ATÓMICAS)
    // =========================================================================
    async function createCloudAdapter(resolved) {
        const [appMod, authMod, fsMod] = await Promise.all([
            import('https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js'),
            import('https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js'),
            import('https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js')
        ]);

        const app = appMod.initializeApp(resolved.config);
        const auth = authMod.getAuth(app);
        const db = fsMod.getFirestore(app);

        let user = auth.currentUser;
        if (!user) {
            if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
                const cred = await authMod.signInWithCustomToken(auth, __initial_auth_token);
                user = cred.user;
            } else {
                const cred = await authMod.signInAnonymously(auth);
                user = cred.user;
            }
        }

        const getDrawRef = (drawId) => resolved.sandboxAppId
            ? fsMod.doc(db, 'artifacts', resolved.sandboxAppId, 'public', 'data', 'sorteos', drawId)
            : fsMod.doc(db, 'sorteos', drawId);

        const getSecretRef = (drawId, index) => resolved.sandboxAppId
            ? fsMod.doc(db, 'artifacts', resolved.sandboxAppId, 'public', 'data', 'sorteos', drawId, 'sobres', String(index))
            : fsMod.doc(db, 'sorteos', drawId, 'sobres', String(index));

        return {
            mode: 'cloud',
            uid: user.uid,

            async createDraw(eventInfo, pairs) {
                const drawId = generateShortId(8);
                const adminKey = generateShortId(12);

                // Mapa de turnos indexado por "0", "1", ... (permite Map.diff() nativo en Firestore Rules)
                const slots = {};
                pairs.forEach((pair, index) => {
                    slots[String(index)] = {
                        index,
                        name: pair.giver.name,
                        opened: false,
                        openedAt: null,
                        claimedByUid: null
                    };
                });

                // 1. Crear primero el sorteo padre (sin spoilers)
                await fsMod.setDoc(getDrawRef(drawId), {
                    adminUid: user.uid,
                    adminKey,
                    createdAt: new Date().toISOString(),
                    event: eventInfo,
                    participantCount: pairs.length,
                    slots,
                    lastModifiedKey: null
                });

                // 2. Crear los sobres individuales en paralelo
                await Promise.all(
                    pairs.map((pair, index) =>
                        fsMod.setDoc(getSecretRef(drawId, index), {
                            giverName: pair.giver.name,
                            receiverName: pair.receiver.name,
                            receiverWish: pair.receiver.wish || ''
                        })
                    )
                );

                return { drawId, adminKey };
            },

            subscribeDraw(drawId, onData, onError) {
                return fsMod.onSnapshot(
                    getDrawRef(drawId),
                    (snap) => {
                        if (!snap.exists()) {
                            onData(null);
                            return;
                        }
                        const raw = snap.data();
                        const participants = raw.slots
                            ? Array.from({ length: raw.participantCount || Object.keys(raw.slots).length }, (_, i) => raw.slots[String(i)]).filter(Boolean)
                            : (raw.participants || []);
                        onData({ ...raw, participants });
                    },
                    (err) => {
                        console.error('Error Firestore:', err);
                        if (onError) onError(err);
                    }
                );
            },

            /**
             * Reclama atómicamente un nombre verificando:
             * 1) Que este usuario/dispositivo NO haya abierto ya otro nombre.
             * 2) Que el nombre elegido NO haya sido abierto ya por otra persona.
             */
            async claimParticipant(drawId, index) {
                const drawRef = getDrawRef(drawId);
                const key = String(index);

                await fsMod.runTransaction(db, async (tx) => {
                    const snap = await tx.get(drawRef);
                    if (!snap.exists()) {
                        throw new Error('Sorteo no encontrado.');
                    }
                    const data = snap.data();
                    const slots = data.slots || {};
                    const target = slots[key];
                    if (!target) {
                        throw new Error('Participante no válido.');
                    }

                    // Regla 1: Si este dispositivo ya reclamó OTRO nombre, prohibir abrir otro
                    const allSlots = Object.values(slots);
                    const existingMine = allSlots.find(p => p && p.opened && p.claimedByUid === user.uid);
                    if (existingMine && existingMine.index !== index) {
                        const err = new Error(`Ya abriste tu regalo como ${existingMine.name}. No puedes abrir otro nombre.`);
                        err.code = 'ALREADY_CLAIMED_OTHER';
                        throw err;
                    }

                    // Regla 2: Si el nombre ya fue abierto por OTRA persona, prohibir abrirlo
                    if (target.opened && target.claimedByUid !== user.uid) {
                        const err = new Error(`${target.name} acaba de ser abierto por otra persona.`);
                        err.code = 'TAKEN_BY_OTHER';
                        throw err;
                    }

                    // Si aún no estaba marcado, bloquear únicamente esa clave en el mapa slots
                    if (!target.opened) {
                        tx.update(drawRef, {
                            [`slots.${key}`]: {
                                ...target,
                                opened: true,
                                openedAt: new Date().toISOString(),
                                claimedByUid: user.uid
                            },
                            lastModifiedKey: key
                        });
                    }
                });

                // Leer únicamente el sobre de este participante
                const secretSnap = await fsMod.getDoc(getSecretRef(drawId, index));
                if (!secretSnap.exists()) {
                    throw new Error('No se encontró el sobre de este participante.');
                }
                const secret = secretSnap.data();
                setCachedMySecret(drawId, user.uid, { index, ...secret });
                return secret;
            },

            async getMySecret(drawId, index) {
                const cached = getCachedMySecret(drawId, user.uid);
                if (cached && cached.index === index) return cached;

                const secretSnap = await fsMod.getDoc(getSecretRef(drawId, index));
                if (!secretSnap.exists()) throw new Error('Sobre no disponible.');
                const secret = secretSnap.data();
                setCachedMySecret(drawId, user.uid, { index, ...secret });
                return secret;
            },

            async unlockParticipant(drawId, index) {
                const drawRef = getDrawRef(drawId);
                const key = String(index);
                await fsMod.runTransaction(db, async (tx) => {
                    const snap = await tx.get(drawRef);
                    if (!snap.exists()) return;
                    const data = snap.data();
                    const target = data.slots && data.slots[key];
                    if (!target) return;
                    tx.update(drawRef, {
                        [`slots.${key}`]: {
                            ...target,
                            opened: false,
                            openedAt: null,
                            claimedByUid: null
                        },
                        lastModifiedKey: key
                    });
                });
            }
        };
    }

    // =========================================================================
    // 4. ADAPTADOR DE PRUEBA LOCAL EN VIVO (ENTRE PESTAÑAS DEL MISMO NAVEGADOR)
    // =========================================================================
    function createLocalDemoAdapter() {
        // En modo prueba local usamos sessionStorage para el UID de cada pestaña,
        // así cada pestaña nueva simula un celular distinto para probar el bloqueo en vivo.
        let tabUid = sessionStorage.getItem(LOCAL_UID_SESSION_KEY);
        if (!tabUid) {
            tabUid = 'tab_' + generateShortId(10);
            sessionStorage.setItem(LOCAL_UID_SESSION_KEY, tabUid);
        }

        const channel = typeof BroadcastChannel !== 'undefined'
            ? new BroadcastChannel('amigo_secreto_live_sync')
            : null;

        function readRecord(drawId) {
            try {
                const raw = localStorage.getItem(LOCAL_DB_PREFIX + drawId);
                return raw ? JSON.parse(raw) : null;
            } catch (_) {
                return null;
            }
        }

        function writeRecord(drawId, record) {
            localStorage.setItem(LOCAL_DB_PREFIX + drawId, JSON.stringify(record));
            if (channel) {
                channel.postMessage({ drawId });
            }
        }

        return {
            mode: 'local',
            uid: tabUid,

            async createDraw(eventInfo, pairs) {
                const drawId = generateShortId(8);
                const adminKey = generateShortId(12);

                const publicData = {
                    adminUid: tabUid,
                    adminKey,
                    createdAt: new Date().toISOString(),
                    event: eventInfo,
                    participants: pairs.map((pair, index) => ({
                        index,
                        name: pair.giver.name,
                        opened: false,
                        openedAt: null,
                        claimedByUid: null
                    }))
                };

                const secrets = pairs.map((pair) => ({
                    giverName: pair.giver.name,
                    receiverName: pair.receiver.name,
                    receiverWish: pair.receiver.wish || ''
                }));

                writeRecord(drawId, { publicData, secrets });
                return { drawId, adminKey };
            },

            subscribeDraw(drawId, onData) {
                const emit = () => {
                    const rec = readRecord(drawId);
                    onData(rec ? rec.publicData : null);
                };
                emit();

                const onMsg = (ev) => {
                    if (ev.data && ev.data.drawId === drawId) emit();
                };
                const onStorage = (ev) => {
                    if (ev.key === LOCAL_DB_PREFIX + drawId) emit();
                };

                if (channel) channel.addEventListener('message', onMsg);
                global.addEventListener('storage', onStorage);

                return () => {
                    if (channel) channel.removeEventListener('message', onMsg);
                    global.removeEventListener('storage', onStorage);
                };
            },

            async claimParticipant(drawId, index) {
                const rec = readRecord(drawId);
                if (!rec) throw new Error('Sorteo no encontrado en este navegador.');

                const list = rec.publicData.participants;
                const target = list[index];
                if (!target) throw new Error('Participante no válido.');

                const existingMine = list.find(p => p.opened && p.claimedByUid === tabUid);
                if (existingMine && existingMine.index !== index) {
                    const err = new Error(`Ya abriste tu regalo como ${existingMine.name}. No puedes abrir otro nombre.`);
                    err.code = 'ALREADY_CLAIMED_OTHER';
                    throw err;
                }

                if (target.opened && target.claimedByUid !== tabUid) {
                    const err = new Error(`${target.name} ya abrió su regalo.`);
                    err.code = 'TAKEN_BY_OTHER';
                    throw err;
                }

                if (!target.opened) {
                    list[index] = {
                        ...target,
                        opened: true,
                        openedAt: new Date().toISOString(),
                        claimedByUid: tabUid
                    };
                    writeRecord(drawId, rec);
                }

                return rec.secrets[index];
            },

            async getMySecret(drawId, index) {
                const rec = readRecord(drawId);
                if (!rec || !rec.secrets[index]) throw new Error('Sobre no disponible.');
                return rec.secrets[index];
            },

            async unlockParticipant(drawId, index) {
                const rec = readRecord(drawId);
                if (!rec) return;
                rec.publicData.participants[index] = {
                    ...rec.publicData.participants[index],
                    opened: false,
                    openedAt: null,
                    claimedByUid: null
                };
                writeRecord(drawId, rec);
            }
        };
    }

    async function initStore() {
        const resolved = getEffectiveFirebaseConfig();
        if (resolved) {
            return await createCloudAdapter(resolved);
        }
        return createLocalDemoAdapter();
    }

    global.SecretSantaStore = {
        initStore,
        computeSecretSanta,
        getEffectiveFirebaseConfig,
        saveCustomFirebaseConfig,
        clearCustomFirebaseConfig
    };
})(window);
