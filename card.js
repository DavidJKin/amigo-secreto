/**
 * Amigo Secreto — Generador de Tarjetas PNG (1080×1600), Audio y Confeti
 */
(function (global) {
    'use strict';

    let sharedAudioCtx = null;

    // =========================================================================
    // 1. FORMATO DE FECHA Y HORA EN ESPAÑOL
    // =========================================================================
    function formatDateSpanish(dateStr) {
        if (!dateStr) return '';
        const parts = String(dateStr).split('-');
        if (parts.length !== 3) return '';
        const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
        if (isNaN(date.getTime())) return '';
        const formatted = new Intl.DateTimeFormat('es-ES', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric'
        }).format(date);
        return formatted.charAt(0).toUpperCase() + formatted.slice(1);
    }

    function formatTime12h(timeStr) {
        if (!timeStr) return '';
        const [h, m] = String(timeStr).split(':');
        let hour = parseInt(h, 10);
        if (isNaN(hour)) return timeStr;
        const ampm = hour >= 12 ? 'p. m.' : 'a. m.';
        hour = hour % 12 || 12;
        return `${hour}:${m} ${ampm}`;
    }

    // =========================================================================
    // 2. AUDIO SUTIL (Reutiliza un único AudioContext para evitar fugas)
    // =========================================================================
    function playCelebrationChime(enabled = true) {
        if (!enabled) return;
        try {
            const AudioCtx = global.AudioContext || global.webkitAudioContext;
            if (!AudioCtx) return;
            if (!sharedAudioCtx) {
                sharedAudioCtx = new AudioCtx();
            }
            if (sharedAudioCtx.state === 'suspended') {
                sharedAudioCtx.resume();
            }
            const ctx = sharedAudioCtx;
            const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
            notes.forEach((freq, i) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = i === notes.length - 1 ? 'triangle' : 'sine';
                const t0 = ctx.currentTime + i * 0.075;
                osc.frequency.setValueAtTime(freq, t0);
                gain.gain.setValueAtTime(0.0008, t0);
                gain.gain.exponentialRampToValueAtTime(0.08, t0 + 0.025);
                gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.52);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(t0);
                osc.stop(t0 + 0.54);
            });
        } catch (_) {
            // Ignorar si el navegador bloquea autoplay de audio
        }
    }

    // =========================================================================
    // 3. CONFETI EDITORIAL EN CANVAS
    // =========================================================================
    let confettiAnimId = null;

    function launchConfetti() {
        const canvas = document.getElementById('confettiCanvas');
        if (!canvas) return;
        if (confettiAnimId) cancelAnimationFrame(confettiAnimId);

        const ctx = canvas.getContext('2d');
        const dpr = Math.min(global.devicePixelRatio || 1, 2);
        const width = global.innerWidth;
        const height = global.innerHeight;
        canvas.width = width * dpr;
        canvas.height = height * dpr;
        ctx.scale(dpr, dpr);

        const colors = ['#BE2B43', '#C59B43', '#E5C170', '#15803D', '#18181B', '#F2D794'];
        const pieces = Array.from({ length: 95 }, () => ({
            x: width * (0.15 + Math.random() * 0.7),
            y: -20 - Math.random() * height * 0.3,
            w: 6 + Math.random() * 6,
            h: 10 + Math.random() * 8,
            vx: (Math.random() - 0.5) * 5.2,
            vy: 2.8 + Math.random() * 4.6,
            rot: Math.random() * Math.PI * 2,
            vRot: (Math.random() - 0.5) * 0.18,
            color: colors[Math.floor(Math.random() * colors.length)],
            alpha: 1
        }));

        let frame = 0;
        function step() {
            ctx.clearRect(0, 0, width, height);
            let alive = false;
            for (const p of pieces) {
                p.x += p.vx;
                p.y += p.vy;
                p.vx *= 0.992;
                p.vy += 0.055;
                p.rot += p.vRot;
                if (frame > 90) p.alpha = Math.max(0, p.alpha - 0.02);

                if (p.alpha > 0 && p.y < height + 40) {
                    alive = true;
                    ctx.save();
                    ctx.globalAlpha = p.alpha;
                    ctx.translate(p.x, p.y);
                    ctx.rotate(p.rot);
                    ctx.fillStyle = p.color;
                    ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
                    ctx.restore();
                }
            }
            frame++;
            if (alive && frame < 175) {
                confettiAnimId = requestAnimationFrame(step);
            } else {
                ctx.clearRect(0, 0, width, height);
                confettiAnimId = null;
            }
        }
        confettiAnimId = requestAnimationFrame(step);
    }

    // =========================================================================
    // 4. GENERADOR DE TARJETA EDITORIAL PNG (1080 × 1600)
    // =========================================================================
    function roundRect(ctx, x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + r);
        ctx.lineTo(x + w, y + h - r);
        ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        ctx.lineTo(x + r, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.closePath();
    }

    function splitLines(ctx, text, maxWidth, maxLines = 3) {
        const words = String(text || '').trim().split(/\s+/).filter(Boolean);
        if (!words.length) return [];
        const lines = [];
        let current = words[0];

        for (let i = 1; i < words.length; i++) {
            const candidate = `${current} ${words[i]}`;
            if (ctx.measureText(candidate).width <= maxWidth) {
                current = candidate;
            } else {
                lines.push(current);
                current = words[i];
                if (lines.length === maxLines - 1) {
                    // Última línea permitida: juntar resto y truncar si excede
                    const rest = [current, ...words.slice(i + 1)].join(' ');
                    let trimmed = rest;
                    while (trimmed.length > 3 && ctx.measureText(trimmed + '…').width > maxWidth) {
                        trimmed = trimmed.slice(0, -1);
                    }
                    current = trimmed === rest ? rest : `${trimmed.trim()}…`;
                    break;
                }
            }
        }
        lines.push(current);
        return lines.slice(0, maxLines);
    }

    async function waitForFonts() {
        if (document.fonts && document.fonts.ready) {
            try {
                await Promise.race([
                    document.fonts.ready,
                    new Promise(res => setTimeout(res, 900))
                ]);
            } catch (_) {}
        }
    }

    /**
     * Genera la tarjeta de lujo en PNG (DataURL y Blob) esperando las fuentes editoriales.
     * @param {{ giverName: string, receiverName: string, receiverWish?: string }} assignment
     * @param {{ title?: string, date?: string, time?: string, location?: string, budget?: string, notes?: string }} ev
     */
    async function renderLuxuryCard(assignment, ev = {}) {
        await waitForFonts();

        const W = 1080;
        const H = 1600;
        const canvas = document.createElement('canvas');
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext('2d');

        // 1. Fondo Marfil con iluminación radial cálida
        ctx.fillStyle = '#FAF8F5';
        ctx.fillRect(0, 0, W, H);

        const topGlow = ctx.createRadialGradient(W / 2, H * 0.34, 40, W / 2, H * 0.34, 620);
        topGlow.addColorStop(0, 'rgba(197, 155, 67, 0.15)');
        topGlow.addColorStop(1, 'rgba(197, 155, 67, 0)');
        ctx.fillStyle = topGlow;
        ctx.fillRect(0, 0, W, H);

        // 2. Doble Marco Editorial Champagne
        ctx.strokeStyle = '#C59B43';
        ctx.lineWidth = 4;
        roundRect(ctx, 52, 52, W - 104, H - 104, 38);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(197, 155, 67, 0.38)';
        ctx.lineWidth = 2;
        roundRect(ctx, 72, 72, W - 144, H - 144, 28);
        ctx.stroke();

        // Ornamento diamante superior
        ctx.save();
        ctx.translate(W / 2, 128);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = '#C59B43';
        ctx.fillRect(-9, -9, 18, 18);
        ctx.restore();

        // 3. Encabezado del Evento
        ctx.textAlign = 'center';
        ctx.fillStyle = '#B88A2D';
        ctx.font = '700 26px "Plus Jakarta Sans", sans-serif';
        ctx.fillText('INTERCAMBIO DE REGALOS', W / 2, 188);

        ctx.fillStyle = '#18181B';
        ctx.font = '700 60px "Playfair Display", Georgia, serif';
        const titleLines = splitLines(ctx, ev.title || 'Amigo Secreto', W - 220, 2);
        let cursorY = 268;
        titleLines.forEach(line => {
            ctx.fillText(line, W / 2, cursorY);
            cursorY += 70;
        });

        const dividerY = Math.max(352, cursorY - 22);
        ctx.strokeStyle = 'rgba(197, 155, 67, 0.55)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(W / 2 - 110, dividerY);
        ctx.lineTo(W / 2 + 110, dividerY);
        ctx.stroke();

        // 4. Saludo al Participante
        const greetY = dividerY + 76;
        ctx.fillStyle = '#6B7280';
        ctx.font = '600 36px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(`Hola ${assignment.giverName},`, W / 2, greetY);

        ctx.fillStyle = '#B88A2D';
        ctx.font = '700 28px "Plus Jakarta Sans", sans-serif';
        ctx.fillText('TU AMIGO SECRETO ES:', W / 2, greetY + 58);

        // 5. Placa Principal con el Nombre y Pista Opcional
        const hasWish = Boolean(assignment.receiverWish && assignment.receiverWish.trim());
        const plaqueY = greetY + 96;
        const plaqueH = hasWish ? 300 : 235;

        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#E5D3AD';
        ctx.lineWidth = 3;
        roundRect(ctx, 110, plaqueY, W - 220, plaqueH, 32);
        ctx.fill();
        ctx.stroke();

        // Ajuste dinámico del tamaño del nombre
        const maxNameWidth = W - 290;
        let fontSize = 90;
        ctx.font = `700 ${fontSize}px "Playfair Display", Georgia, serif`;
        while (fontSize > 52 && ctx.measureText(assignment.receiverName).width > maxNameWidth) {
            fontSize -= 4;
            ctx.font = `700 ${fontSize}px "Playfair Display", Georgia, serif`;
        }

        ctx.fillStyle = '#BE2B43';
        const nameLines = splitLines(ctx, assignment.receiverName, maxNameWidth, 2);
        const nameCenterY = hasWish ? plaqueY + 112 : plaqueY + 142;
        if (nameLines.length === 1) {
            ctx.fillText(nameLines[0], W / 2, nameCenterY);
        } else {
            ctx.fillText(nameLines[0], W / 2, nameCenterY - 34);
            ctx.fillText(nameLines[1], W / 2, nameCenterY + 38);
        }

        if (hasWish) {
            ctx.strokeStyle = 'rgba(229, 211, 173, 0.8)';
            ctx.setLineDash([8, 8]);
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(180, plaqueY + 188);
            ctx.lineTo(W - 180, plaqueY + 188);
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.fillStyle = '#B88A2D';
            ctx.font = '700 24px "Plus Jakarta Sans", sans-serif';
            ctx.fillText('PISTA O DESEO DE REGALO', W / 2, plaqueY + 228);

            ctx.fillStyle = '#27272A';
            ctx.font = '500 28px "Plus Jakarta Sans", sans-serif';
            const wishLine = splitLines(ctx, assignment.receiverWish.trim(), W - 300, 1)[0];
            ctx.fillText(`“${wishLine}”`, W / 2, plaqueY + 268);
        }

        // 6. Tarjeta Inferior de Detalles del Evento
        const detailsY = plaqueY + plaqueH + 46;
        const detailsH = 1410 - detailsY;

        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = 'rgba(24, 24, 27, 0.08)';
        ctx.lineWidth = 2;
        roundRect(ctx, 110, detailsY, W - 220, detailsH, 32);
        ctx.fill();
        ctx.stroke();

        const rows = [];
        if (ev.date) rows.push({ label: 'Fecha:', value: formatDateSpanish(ev.date) });
        if (ev.time) rows.push({ label: 'Hora:', value: formatTime12h(ev.time) });
        if (ev.location) rows.push({ label: 'Lugar:', value: ev.location });
        if (ev.budget) rows.push({ label: 'Presupuesto:', value: ev.budget });

        if (rows.length === 0 && !(ev.notes && ev.notes.trim())) {
            ctx.textAlign = 'center';
            ctx.fillStyle = '#6B7280';
            ctx.font = '500 33px "Plus Jakarta Sans", sans-serif';
            ctx.fillText('¡Prepara un detalle muy especial!', W / 2, detailsY + detailsH / 2 + 10);
        } else {
            let rowY = detailsY + 78;
            const leftX = 165;
            const maxRightWidth = W - 330;
            ctx.textAlign = 'left';

            rows.forEach(r => {
                ctx.fillStyle = '#B88A2D';
                ctx.font = '700 29px "Plus Jakarta Sans", sans-serif';
                ctx.fillText(r.label, leftX, rowY);
                const labelW = ctx.measureText(r.label).width + 16;

                ctx.fillStyle = '#18181B';
                ctx.font = '500 29px "Plus Jakarta Sans", sans-serif';
                const valLines = splitLines(ctx, r.value, maxRightWidth - labelW, 2);
                valLines.forEach((vl, idx) => {
                    ctx.fillText(vl, leftX + (idx === 0 ? labelW : 0), rowY + idx * 38);
                });
                rowY += 66 + (valLines.length > 1 ? 32 : 0);
            });

            if (ev.notes && ev.notes.trim() && rowY < detailsY + detailsH - 45) {
                ctx.fillStyle = '#6B7280';
                ctx.font = 'italic 26px "Plus Jakarta Sans", sans-serif';
                const noteLines = splitLines(ctx, `Nota: ${ev.notes.trim()}`, maxRightWidth, 2);
                noteLines.forEach(nl => {
                    if (rowY + 14 < detailsY + detailsH - 24) {
                        ctx.fillText(nl, leftX, rowY + 10);
                        rowY += 36;
                    }
                });
            }
        }

        // 7. Pie de Página
        ctx.textAlign = 'center';
        ctx.fillStyle = '#6B7280';
        ctx.font = '600 26px "Plus Jakarta Sans", sans-serif';
        ctx.fillText('Guarda esta tarjeta y mantén el secreto hasta el intercambio.', W / 2, 1488);

        const dataUrl = canvas.toDataURL('image/png');
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        return { dataUrl, blob };
    }

    global.SecretSantaCard = {
        formatDateSpanish,
        formatTime12h,
        playCelebrationChime,
        launchConfetti,
        renderLuxuryCard
    };
})(window);
