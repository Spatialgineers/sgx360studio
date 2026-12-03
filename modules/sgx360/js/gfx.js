// Gráficos 360: animated broadcast graphics drawn on a canvas (lower thirds, location pins, callouts, tags, countdowns).
// drawGraphic(canvas, props, st) redraws for the animation state st = {tin, tout (0..1 eased in/out), rem (s left), t (s)}.
// Pure 2D canvas, same in preview and export; the layer is a billboard like an image (anchors, keyframes, size).
export const GFX_KINDS = { lowerthird: 'Rótulo (nombre)', pin: 'Pin de lugar', callout: 'Llamado con flecha', tag: 'Etiqueta', countdown: 'Cuenta regresiva', badge: 'Sello SGX' };
export const GFX_SIZE = { hotspot: [512, 512], lowerthird: [1024, 256], pin: [512, 640], callout: [1024, 560], tag: [1024, 160], countdown: [512, 512], badge: [512, 512] };
export const GFX_DEFAULTS = {
  lowerthird: { title: 'NOMBRE APELLIDO', subtitle: 'Cargo · Empresa', size_deg: 40 },
  pin: { title: 'LUGAR', subtitle: 'Puerto Rico', size_deg: 16 },
  callout: { title: 'MIRA AQUÍ', subtitle: '', size_deg: 26 },
  tag: { title: '3 HAB · 2 BAÑOS · 1,200 PIES²', subtitle: '', size_deg: 36 },
  countdown: { title: '', subtitle: 'EMPIEZA EN', size_deg: 18 },
  badge: { title: 'SGX', subtitle: 'SPATIALGINEERS', size_deg: 20 },
};
const ease = (x) => { x = Math.min(1, Math.max(0, x)); return 1 - Math.pow(1 - x, 3); };
const back = (x) => { x = Math.min(1, Math.max(0, x)); const c = 1.70158; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
function fit(g, text, font, maxW, px) { let s = px; g.font = `${font.replace('{px}', s)}`; while (s > 10 && g.measureText(text).width > maxW) { s -= 2; g.font = `${font.replace('{px}', s)}`; } return s; }
function cutRect(g, x, y, w, h, c) { g.beginPath(); g.moveTo(x + c, y); g.lineTo(x + w, y); g.lineTo(x + w, y + h - c); g.lineTo(x + w - c, y + h); g.lineTo(x, y + h); g.lineTo(x, y + c); g.closePath(); }

export function graphicCanvas(kind) { const [w, h] = GFX_SIZE[kind] || [1024, 256]; const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
export function needsRedrawKey(kind, st) {        // only redraw when something visible changes
  const q = (v) => Math.round(v * 40);
  if (kind === 'countdown') return `${q(st.tin)}|${q(st.tout)}|${Math.round(st.rem * 30)}`;
  if (kind === 'hotspot') return `${q(st.tin)}|${q(st.tout)}|${Math.round(st.t * 24)}|${st.hover ? 1 : 0}`;
  if (kind === 'callout' || kind === 'badge') return `${q(st.tin)}|${q(st.tout)}|${Math.round(st.t * 20)}`;
  return `${q(st.tin)}|${q(st.tout)}`;
}

export function drawGraphic(cv, p, st) {
  const g = cv.getContext('2d'); const W = cv.width, H = cv.height; g.clearRect(0, 0, W, H);
  const kind = p.kind || 'lowerthird'; const a = ease(st.tin) * ease(st.tout); if (a <= 0.001) return;
  const C1 = p.color || '#fdcc0d', C2 = p.color2 || '#32527b', TX = p.text_color || '#ffffff', DK = 'rgba(5,7,10,0.86)';
  const disp = p.font || '"Orbitron", system-ui, sans-serif', body = p.font_body || '"Space Grotesk", system-ui, sans-serif';
  const title = String(p.title ?? ''), sub = String(p.subtitle ?? '');
  g.save(); g.globalAlpha = Math.min(1, a * 1.2);
  if (kind === 'lowerthird') {
    const k = ease(st.tin) * ease(st.tout); const bw = 22, x0 = 24;
    g.fillStyle = C1; cutRect(g, x0, 40, bw, 176, 8); g.fill();                                     // accent bar
    const w = (W - x0 - bw - 30) * k; g.save(); g.beginPath(); g.rect(x0 + bw + 6, 0, w, H); g.clip();
    g.fillStyle = DK; cutRect(g, x0 + bw + 6, 40, W - x0 - bw - 40, 112, 14); g.fill();
    g.fillStyle = C2; cutRect(g, x0 + bw + 6, 156, Math.min(W - x0 - bw - 40, 640), 60, 10); g.fill();
    g.fillStyle = TX; g.textBaseline = 'middle'; fit(g, title, `700 {px}px ${disp}`, W - x0 - bw - 90, 64); g.fillText(title, x0 + bw + 34, 98);
    g.fillStyle = '#ffffff'; fit(g, sub, `500 {px}px ${body}`, 600, 36); g.fillText(sub, x0 + bw + 34, 187); g.restore();
  } else if (kind === 'pin') {
    const drop = back(st.tin); const cx = W / 2; const py = 400 + (1 - drop) * -120;
    g.save(); g.translate(cx, py); const s = 0.55 + 0.25 * drop; g.scale(s, s);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.ellipse(0, 270, 70, 18, 0, 0, 7); g.fill();                    // shadow
    g.fillStyle = C1; g.beginPath(); g.moveTo(0, 260); g.bezierCurveTo(-40, 170, -120, 120, -120, 40); g.arc(0, 40, 120, Math.PI, 0); g.bezierCurveTo(120, 120, 40, 170, 0, 260); g.fill();
    g.fillStyle = DK; g.beginPath(); g.arc(0, 40, 62, 0, 7); g.fill(); g.fillStyle = C2; g.beginPath(); g.arc(0, 40, 30, 0, 7); g.fill();
    g.restore();
    const la = ease((st.tin - 0.35) / 0.65) * ease(st.tout); if (la > 0 && title) {
      g.globalAlpha = la; g.textAlign = 'center'; g.textBaseline = 'middle'; const ts = fit(g, title, `700 {px}px ${disp}`, W - 70, 84); const tw = Math.min(W - 8, g.measureText(title).width + 70); const bh = sub ? 190 : 124;
      g.fillStyle = DK; cutRect(g, cx - tw / 2, 10, tw, bh, 14); g.fill(); g.fillStyle = C1; g.fillRect(cx - tw / 2, 10 + bh - 8, tw, 8);
      g.fillStyle = TX; g.font = `700 ${ts}px ${disp}`; g.fillText(title, cx, sub ? 70 : 72); if (sub) { g.fillStyle = '#cfd8e3'; fit(g, sub, `500 {px}px ${body}`, tw - 40, 46); g.fillText(sub, cx, 145); }
      g.fillStyle = DK; g.beginPath(); g.moveTo(cx - 18, 10 + bh); g.lineTo(cx + 18, 10 + bh); g.lineTo(cx, 10 + bh + 22); g.closePath(); g.fill();
    }
  } else if (kind === 'callout') {
    const k = ease(st.tin); const bob = Math.sin(st.t * 5) * 14; g.textAlign = 'center'; g.textBaseline = 'middle';
    const bx = 60, bw = W - 120, bh = sub ? 200 : 150;
    g.fillStyle = DK; cutRect(g, bx, 20, bw, bh, 18); g.fill(); g.strokeStyle = C1; g.lineWidth = 6; cutRect(g, bx, 20, bw, bh, 18); g.stroke();
    g.fillStyle = TX; fit(g, title, `700 {px}px ${disp}`, bw - 60, 76); g.fillText(title, W / 2, 20 + (sub ? 72 : bh / 2));
    if (sub) { g.fillStyle = '#cfd8e3'; fit(g, sub, `500 {px}px ${body}`, bw - 60, 40); g.fillText(sub, W / 2, 20 + 150); }
    g.save(); g.translate(W / 2, 20 + bh + 40 + bob * k); g.fillStyle = C1; g.beginPath(); g.moveTo(-70, 0); g.lineTo(70, 0); g.lineTo(0, 120 * k + 40); g.closePath(); g.fill(); g.restore();
  } else if (kind === 'tag') {
    const k = ease(st.tin) * ease(st.tout); g.textBaseline = 'middle';
    const ts = fit(g, title, `700 {px}px ${disp}`, W - 220, 54); const tw = Math.min(W - 20, g.measureText(title).width + 170);
    const x0 = (W - tw) / 2; g.save(); g.beginPath(); g.rect(x0, 0, tw * k, H); g.clip();
    g.fillStyle = DK; cutRect(g, x0, 20, tw, 120, 16); g.fill(); g.fillStyle = C1; cutRect(g, x0, 20, 110, 120, 16); g.fill();
    g.fillStyle = '#050505'; g.beginPath(); g.moveTo(x0 + 40, 50); g.lineTo(x0 + 78, 50); g.lineTo(x0 + 60, 80); g.lineTo(x0 + 74, 80); g.lineTo(x0 + 44, 112); g.lineTo(x0 + 54, 86); g.lineTo(x0 + 40, 86); g.closePath(); g.fill();   // bolt
    g.fillStyle = TX; g.font = `700 ${ts}px ${disp}`; g.fillText(title, x0 + 140, 82); g.restore();
  } else if (kind === 'countdown') {
    const n = Math.max(0, Math.ceil(st.rem - 1e-6)); const fr = st.rem - Math.floor(st.rem); const cx = W / 2, cy = H / 2 + 10;
    g.strokeStyle = 'rgba(255,255,255,0.15)'; g.lineWidth = 18; g.beginPath(); g.arc(cx, cy, 190, 0, 7); g.stroke();
    g.strokeStyle = C1; g.lineCap = 'butt'; g.beginPath(); g.arc(cx, cy, 190, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (fr || 1)); g.stroke();
    g.fillStyle = DK; g.beginPath(); g.arc(cx, cy, 168, 0, 7); g.fill();
    g.fillStyle = TX; g.textAlign = 'center'; g.textBaseline = 'middle'; const pop = 1 + 0.25 * Math.max(0, (fr - 0.82) / 0.18); g.font = `700 ${Math.round(190 * pop)}px ${disp}`; g.fillText(String(n), cx, cy + 6);
    if (sub) { g.fillStyle = C1; fit(g, sub, `700 {px}px ${body}`, 300, 34); g.fillText(sub, cx, cy - 120); }
  } else if (kind === 'hotspot') {                                                // interactive point (Modo Experiencia): pulsing ring + icon + label
    const cx = W / 2, cy = 190, k = back(st.tin); const ph = (st.t * 0.8) % 1; const icon = { go: '➜', info: 'i', link: '↗', next: '»' }[p.action || 'go'] || '•';
    g.save(); g.translate(cx, cy); g.scale(k, k);
    for (const o of [ph, (ph + 0.5) % 1]) { g.strokeStyle = C1; g.globalAlpha = Math.min(1, a * 1.2) * (1 - o) * 0.8; g.lineWidth = 10; g.beginPath(); g.arc(0, 0, 92 + o * 70, 0, 7); g.stroke(); }
    g.globalAlpha = Math.min(1, a * 1.2); g.fillStyle = DK; g.beginPath(); g.arc(0, 0, 92, 0, 7); g.fill(); g.strokeStyle = C1; g.lineWidth = 12; g.beginPath(); g.arc(0, 0, 92, 0, 7); g.stroke();
    g.fillStyle = st.hover ? '#ffffff' : C1; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 ${icon === 'i' ? 110 : 104}px ${icon === 'i' ? 'Georgia, serif' : disp}`; g.fillText(icon, icon === '➜' ? 6 : 0, icon === 'i' ? 4 : 8);
    g.restore();
    if (title) { g.globalAlpha = ease((st.tin - 0.3) / 0.7) * ease(st.tout); g.textAlign = 'center'; g.textBaseline = 'middle'; const ts = fit(g, title, `700 {px}px ${disp}`, W - 60, 56); const tw = Math.min(W - 10, g.measureText(title).width + 50);
      g.fillStyle = DK; cutRect(g, cx - tw / 2, 330, tw, 90, 12); g.fill(); g.fillStyle = C1; g.fillRect(cx - tw / 2, 414, tw, 6); g.fillStyle = TX; g.font = `700 ${ts}px ${disp}`; g.fillText(title, cx, 376); }
  } else if (kind === 'badge') {
    const cx = W / 2, cy = H / 2; const k = back(st.tin); g.translate(cx, cy); g.scale(k, k); g.rotate((1 - ease(st.tin)) * -1.2 + Math.sin(st.t * 1.5) * 0.04);
    for (let i = 0; i < 12; i++) { g.save(); g.rotate((i / 12) * Math.PI * 2 + st.t * 0.3); g.fillStyle = C2; g.fillRect(-26, -232, 52, 56); g.restore(); }   // gear teeth
    g.fillStyle = C2; g.beginPath(); g.arc(0, 0, 196, 0, 7); g.fill(); g.fillStyle = DK; g.beginPath(); g.arc(0, 0, 160, 0, 7); g.fill();
    g.strokeStyle = C1; g.lineWidth = 8; g.beginPath(); g.arc(0, 0, 140, 0, 7); g.stroke();
    g.fillStyle = C1; g.textAlign = 'center'; g.textBaseline = 'middle'; fit(g, title, `700 {px}px ${disp}`, 230, 110); g.fillText(title, 0, -6);
    if (sub) { g.fillStyle = TX; fit(g, sub, `600 {px}px ${body}`, 220, 26); g.fillText(sub, 0, 74); }
  }
  g.restore();
}
