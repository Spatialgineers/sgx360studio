/* =====================================================================
   Textos de marca sobre el video (título, tercio inferior, cierre)
   Se dibujan en un canvas 2D: el mismo código pinta la vista y la grabación.
   ===================================================================== */
const F_DISPLAY = '"Orbitron", ui-monospace, monospace', F_HUD = '"Chakra Petch", ui-monospace, monospace', F_MONO = '"Share Tech Mono", ui-monospace, monospace';
const INK_STROKE = 'rgba(5, 8, 15, 0.9)';

function textColor() { return S.text.color === 'white' ? '#FFFFFF' : S.env.accent; }

function fitFont(x, text, weight, family, maxPx, minPx, maxW) {
  let px = maxPx;
  for (; px > minPx; px -= 2) { x.font = `${weight} ${px}px ${family}`; if (x.measureText(text).width <= maxW) break; }
  x.font = `${weight} ${px}px ${family}`;
  return px;
}
function strokeFill(x, text, cx, y, fill, lw) {
  x.lineJoin = 'round'; x.lineWidth = lw; x.strokeStyle = INK_STROKE;
  x.strokeText(text, cx, y);
  x.fillStyle = fill; x.fillText(text, cx, y);
}
/** Parte un título largo en dos líneas por el espacio más cercano al centro. */
function twoLines(text) {
  const mid = text.length / 2;
  let best = -1;
  for (let i = 0; i < text.length; i++) if (text[i] === ' ' && (best < 0 || Math.abs(i - mid) < Math.abs(best - mid))) best = i;
  return best < 0 ? [text] : [text.slice(0, best), text.slice(best + 1)];
}

function drawTitle(x, W, H, u, a) {
  const T = S.text, portrait = H > W;
  x.save(); x.globalAlpha = a; x.textAlign = 'center'; x.textBaseline = 'alphabetic';
  let y = H * (portrait ? 0.115 : 0.13);
  if (T.kicker) {
    x.font = `600 ${34 * u}px ${F_HUD}`;
    strokeFill(x, T.kicker.toUpperCase(), W / 2, y, '#FFFFFF', 6 * u);
    y += 92 * u;
  } else y += 40 * u;
  const title = T.title.toUpperCase();
  x.font = `900 ${64 * u}px ${F_DISPLAY}`;
  const lines = x.measureText(title).width > W * 0.86 ? twoLines(title) : [title];
  for (const line of lines) {
    const px = fitFont(x, line, 900, F_DISPLAY, 112 * u, 40 * u, W * 0.86);
    strokeFill(x, line, W / 2, y, textColor(), 9 * u);
    y += px * 1.12;
  }
  x.restore();
}

function drawLower(x, W, H, u, a) {
  const T = S.text, portrait = H > W;
  if (!T.lower && !T.lowerK) return;
  x.save(); x.globalAlpha = a; x.textAlign = 'left'; x.textBaseline = 'alphabetic';
  const px = fitFont(x, T.lower, 600, F_HUD, 46 * u, 26 * u, W * 0.74);
  const tw = x.measureText(T.lower).width;
  x.font = `400 ${26 * u}px ${F_MONO}`;
  const kw = x.measureText(T.lowerK.toUpperCase()).width;
  const x0 = W * 0.06, hgt = 148 * u, w = Math.max(tw, kw) + 96 * u, y0 = H * (portrait ? 0.665 : 0.76), c = 22 * u;
  x.beginPath();
  x.moveTo(x0 + c, y0); x.lineTo(x0 + w, y0); x.lineTo(x0 + w, y0 + hgt - c); x.lineTo(x0 + w - c, y0 + hgt); x.lineTo(x0, y0 + hgt); x.lineTo(x0, y0 + c); x.closePath();
  x.fillStyle = 'rgba(5, 8, 15, 0.84)'; x.fill();
  x.lineWidth = 2.5 * u; x.strokeStyle = S.env.accent; x.stroke();
  x.fillStyle = S.env.accent; x.fillRect(x0 + 22 * u, y0 + 28 * u, 7 * u, hgt - 56 * u);
  x.fillStyle = '#00DDFF'; x.fillText(T.lowerK.toUpperCase(), x0 + 48 * u, y0 + 54 * u);
  x.font = `600 ${px}px ${F_HUD}`; x.fillStyle = '#FFFFFF'; x.fillText(T.lower, x0 + 48 * u, y0 + 112 * u);
  x.restore();
}

function drawEnd(x, W, H, u, a) {
  const T = S.text, portrait = H > W;
  x.save(); x.globalAlpha = a;
  x.fillStyle = 'rgba(5, 8, 15, 0.38)'; x.fillRect(0, 0, W, H);
  x.textAlign = 'center'; x.textBaseline = 'alphabetic';
  let y = H * (portrait ? 0.125 : 0.17);
  for (const line of [T.end1, T.end2]) {
    if (!line) continue;
    const px = fitFont(x, line.toUpperCase(), 900, F_DISPLAY, 96 * u, 40 * u, W * 0.88);
    strokeFill(x, line.toUpperCase(), W / 2, y, textColor(), 9 * u);
    y += px * 1.14;
  }
  if (T.end3) { fitFont(x, T.end3, 600, F_HUD, 52 * u, 24 * u, W * 0.86); strokeFill(x, T.end3, W / 2, y + 6 * u, '#FFFFFF', 7 * u); }
  let yb = H * (portrait ? 0.815 : 0.84);
  if (T.sub) { fitFont(x, T.sub, 600, F_HUD, 44 * u, 22 * u, W * 0.86); strokeFill(x, T.sub, W / 2, yb, '#00DDFF', 6 * u); yb += 76 * u; }
  if (T.cta) { fitFont(x, T.cta, 700, F_HUD, 54 * u, 24 * u, W * 0.86); strokeFill(x, T.cta, W / 2, yb, '#FFFFFF', 7 * u); }
  x.restore();
}

function drawCorners(x, W, H, u) {
  const m = W * 0.045, L = W * 0.075;
  x.save(); x.strokeStyle = S.env.accent; x.globalAlpha = 0.9; x.lineWidth = 3 * u; x.beginPath();
  for (const [cx, cy, sx, sy] of [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]]) {
    x.moveTo(cx + sx * L, cy); x.lineTo(cx, cy); x.lineTo(cx, cy + sy * L);
  }
  x.stroke(); x.restore();
}

/** Zonas que la interfaz de Reels y TikTok tapa. Solo guía de vista: nunca se graba. */
function drawSafe(x, W, H, u) {
  if (H <= W) return;
  x.save();
  x.fillStyle = 'rgba(255, 187, 0, 0.13)'; x.strokeStyle = 'rgba(255, 187, 0, 0.8)'; x.lineWidth = 2 * u; x.setLineDash([10 * u, 8 * u]);
  for (const [rx, ry, rw, rh] of [[0, 0, W, H * 0.1], [0, H * 0.8, W, H * 0.2], [W * 0.86, H * 0.45, W * 0.14, H * 0.35]]) { x.fillRect(rx, ry, rw, rh); x.strokeRect(rx, ry, rw, rh); }
  x.setLineDash([]); x.font = `600 ${24 * u}px ${F_HUD}`; x.fillStyle = 'rgba(255, 187, 0, 0.95)'; x.textAlign = 'center';
  x.fillText('ZONA DE INTERFAZ · NO SE GRABA', W / 2, H * 0.985);
  x.restore();
}

function textAlphas() {
  const out = { title: 0, lower: 0, end: 0 };
  if (!S.text.on) return out;
  if (!TL.on) { if (out[S.text.show] !== undefined) out[S.text.show] = 1; return out; }
  for (const w of TL.texts) {
    if (TL.t < w.a || TL.t > w.b) continue;
    // Entra y sale en 0,18 s; no hay salida al final de la toma.
    const fin = Math.min(1, (TL.t - w.a) / 0.18), fout = w.b >= TL.dur - 1e-6 ? 1 : Math.min(1, (w.b - TL.t) / 0.18);
    out[w.kind] = Math.max(out[w.kind], Math.max(0, Math.min(fin, fout)));
  }
  return out;
}

function drawOverlay(x, W, H, forExport) {
  const u = Math.min(W, H) / 1080, a = textAlphas();
  if (S.text.on && S.text.corners) drawCorners(x, W, H, u);
  if (a.title > 0.01) drawTitle(x, W, H, u, a.title);
  if (a.lower > 0.01) drawLower(x, W, H, u, a.lower);
  if (a.end > 0.01) drawEnd(x, W, H, u, a.end);
  if (!forExport && S.text.safe) drawSafe(x, W, H, u);
}

function drawHud() {
  hudCtx.clearRect(0, 0, hudCanvas.width, hudCanvas.height);
  drawOverlay(hudCtx, hudCanvas.width, hudCanvas.height, false);
}

async function loadFonts() {
  if (!document.fonts?.load) return;
  const need = ['900 64px Orbitron', '700 32px Orbitron', '600 32px "Chakra Petch"', '700 32px "Chakra Petch"', '400 32px "Share Tech Mono"'];
  await Promise.race([Promise.allSettled(need.map((f) => document.fonts.load(f))), sleep(3500)]);
}
