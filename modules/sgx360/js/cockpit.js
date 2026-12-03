// Cabinas 360: equirectangular RGBA images (2:1) that wrap the viewer. Opaque = the hull, transparent = windows
// (the 360 video shows through). Drawn here procedurally in SGX colours; any 2:1 PNG with transparency works the same way.
// Equirect convention as everywhere in the app: centre column = straight ahead (lon 0), top row = up.
export const COCKPITS = { nave: 'Nave SGX', casco: 'Casco / visor', carro: 'Carro', escotillas: 'Escotillas', marco: 'Marco HUD' };

const SGX = { y: '#fdcc0d', b: '#32527b', c: '#00ddff', hull: '#0e141c', panel: '#17212d', dark: '#07090c' };
export function drawCockpit(kind = 'nave', o = {}) {
  const W = o.width || 4096, H = W / 2; const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  const X = (lon) => ((lon + 180) / 360) * W, Y = (lat) => ((90 - lat) / 180) * H;
  const trim = o.trim || SGX.y, hud = o.hud || SGX.c;
  const rr = (l0, l1, b0, b1, r) => { const x0 = X(l0), x1 = X(l1), y0 = Y(b1), y1 = Y(b0); const rad = Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2); g.beginPath(); g.roundRect ? g.roundRect(x0, y0, x1 - x0, y1 - y0, rad) : g.rect(x0, y0, x1 - x0, y1 - y0); };
  const poly = (pts) => { g.beginPath(); pts.forEach(([l, b], i) => (i ? g.lineTo(X(l), Y(b)) : g.moveTo(X(l), Y(b)))); g.closePath(); };
  const ell = (lon, lat, rl, rb) => { g.beginPath(); g.ellipse(X(lon), Y(lat), (rl / 360) * W, (rb / 180) * H, 0, 0, Math.PI * 2); };
  const cut = (shape, feather = 0) => {                        // punch a window (optionally with a soft edge)
    g.save(); g.globalCompositeOperation = 'destination-out';
    if (feather) { const n = 10; for (let i = 0; i < n; i++) { g.globalAlpha = 1 / n + 0.02; shape(-feather + (feather * 2 * i) / n); g.fill(); } }
    else { shape(0); g.fill(); }
    g.restore();
  };
  const hull = (c0 = SGX.hull, c1 = SGX.panel) => {
    const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, c1); gr.addColorStop(0.5, c0); gr.addColorStop(1, SGX.dark); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = Math.max(1, W / 2048);
    for (let b = -80; b <= 80; b += 10) { g.beginPath(); g.moveTo(0, Y(b)); g.lineTo(W, Y(b)); g.stroke(); }
    for (let l = -180; l < 180; l += 15) { g.beginPath(); g.moveTo(X(l), 0); g.lineTo(X(l), H); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,0.10)'; for (let b = -75; b <= 75; b += 10) for (let l = -180; l < 180; l += 7.5) { g.beginPath(); g.arc(X(l) + 6, Y(b) + 6, W / 1400, 0, 7); g.fill(); }
  };
  const lights = (lat, l0, l1, step, col) => { for (let l = l0; l <= l1; l += step) { const x = X(l), y = Y(lat); const rg = g.createRadialGradient(x, y, 0, x, y, W / 160); rg.addColorStop(0, col); rg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = rg; g.fillRect(x - W / 160, y - W / 160, W / 80, W / 80); } };
  const frame = (shape, col, w) => { g.save(); g.strokeStyle = col; g.lineWidth = w; g.shadowColor = col; g.shadowBlur = w * 2; shape(0); g.stroke(); g.restore(); };
  const console_ = (b0, b1, l0, l1) => {                       // dashboard: dark slab with buttons and readouts
    g.fillStyle = '#0a0d12'; rr(l0, l1, b0, b1, W / 120); g.fill();
    g.strokeStyle = SGX.b; g.lineWidth = W / 1000; rr(l0, l1, b0, b1, W / 120); g.stroke();
    for (let i = 0; i < 18; i++) { const l = l0 + 6 + i * ((l1 - l0 - 12) / 17); g.fillStyle = i % 5 === 0 ? trim : i % 3 === 0 ? hud : '#24425f'; g.fillRect(X(l) - W / 700, Y(b1 - 3) , W / 350, H / 260); }
    for (const l of [l0 + (l1 - l0) * 0.25, l0 + (l1 - l0) * 0.75]) { g.strokeStyle = hud; g.lineWidth = W / 900; g.beginPath(); g.arc(X(l), Y((b0 + b1) / 2 - 2), H / 40, 0, 7); g.stroke(); g.beginPath(); g.arc(X(l), Y((b0 + b1) / 2 - 2), H / 70, -1.2, 1.9); g.stroke(); }
  };
  const glassHud = () => {                                     // holographic lines on the glass (semi-transparent)
    g.save(); g.strokeStyle = hud; g.globalAlpha = 0.55; g.lineWidth = W / 1600;
    g.beginPath(); g.arc(X(0), Y(4), H / 26, 0, 7); g.stroke();
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(X(s * 3), Y(4)); g.lineTo(X(s * 9), Y(4)); g.stroke(); g.beginPath(); g.moveTo(X(s * 22), Y(14)); g.lineTo(X(s * 26), Y(14)); g.lineTo(X(s * 26), Y(-6)); g.lineTo(X(s * 22), Y(-6)); g.stroke(); }
    g.font = `${Math.round(H / 70)}px "Orbitron", system-ui, sans-serif`; g.fillStyle = hud; g.textAlign = 'center'; g.fillText('SGX · NAV', X(0), Y(-9)); g.restore();
  };
  if (kind === 'nave') {
    hull();
    const front = (d) => rr(-62 - d, 62 + d, -16 - d, 34 + d, W / 50);
    const sideR = (d) => rr(92 - d, 138 + d, -4 - d, 26 + d, W / 80), sideL = (d) => rr(-138 - d, -92 + d, -4 - d, 26 + d, W / 80);
    const sky = (d) => rr(-40 - d, 40 + d, 56 - d, 72 + d, W / 80);
    for (const s of [front, sideR, sideL, sky]) cut(s);
    g.fillStyle = SGX.hull; g.fillRect(X(-1.2), Y(34), X(1.2) - X(-1.2), Y(-16) - Y(34));            // centre strut
    for (const s of [front, sideR, sideL, sky]) frame(s, trim, W / 500);
    console_(-48, -19, -70, 70); lights(-62, -60, 60, 20, 'rgba(0,221,255,0.8)'); lights(80, -170, 170, 30, 'rgba(253,204,13,0.6)');
    glassHud();
  } else if (kind === 'casco') {
    g.fillStyle = '#05070a'; g.fillRect(0, 0, W, H);
    cut((d) => ell(0, 2, 82 - d * 2, 46 - d), 6);
    frame((d) => ell(0, 2, 83, 47), 'rgba(50,82,123,0.9)', W / 300);
    g.save(); g.globalAlpha = 0.6; g.strokeStyle = hud; g.lineWidth = W / 1800; for (const s of [-1, 1]) { g.beginPath(); g.arc(X(s * 58), Y(-20), H / 30, 0, 7); g.stroke(); } g.font = `${Math.round(H / 80)}px "Orbitron", system-ui`; g.fillStyle = hud; g.textAlign = 'center'; g.fillText('O₂ 98%  ·  SGX', X(-58), Y(-30)); g.fillText('ALT 0412', X(58), Y(-30)); g.restore();
    glassHud();
  } else if (kind === 'carro') {
    hull('#121212', '#1d1d1d');
    const wind = (d) => poly([[-50 - d, 26 + d], [50 + d, 26 + d], [62 + d, -10 - d], [-62 - d, -10 - d]]);
    const sideR = (d) => poly([[68 - d, 20 + d], [150 + d, 18 + d], [150 + d, -6 - d], [72 - d, -8 - d]]), sideL = (d) => poly([[-68 + d, 20 + d], [-150 - d, 18 + d], [-150 - d, -6 - d], [-72 + d, -8 - d]]);
    const rear = (d) => rr(160 - d, 180, 0 - d, 18 + d, W / 120), rear2 = (d) => rr(-180, -160 + d, 0 - d, 18 + d, W / 120);
    for (const s of [wind, sideR, sideL, rear, rear2]) cut(s);
    for (const s of [wind, sideR, sideL]) frame(s, '#2b2b2b', W / 260);
    g.fillStyle = '#151515'; g.fillRect(X(-5), Y(27), X(5) - X(-5), Y(21) - Y(27));                  // rear-view mirror
    g.fillStyle = '#0b0b0b'; rr(-75, 75, -50, -12, W / 60); g.fill();                                      // dashboard
    for (const l of [-16, 16]) { g.strokeStyle = trim; g.lineWidth = W / 700; g.beginPath(); g.arc(X(l - 6), Y(-24), H / 36, Math.PI * 0.8, Math.PI * 2.2); g.stroke(); }
    g.strokeStyle = '#2a2a2a'; g.lineWidth = W / 200; g.beginPath(); g.ellipse(X(-16), Y(-34), W / 34, H / 26, 0, Math.PI * 1.05, Math.PI * 1.95); g.stroke();   // steering wheel
  } else if (kind === 'escotillas') {
    hull();
    const ports = [[0, 6], [90, 6], [-90, 6], [180, 6], [45, 30], [-45, 30], [135, 30], [-135, 30]];
    for (const [l, b] of ports) { const r = b > 20 ? 11 : 20; cut((d) => ell(l, b, r * 1.25 + d, r + d)); frame((d) => ell(l, b, r * 1.25 + 1.2, r + 1.2), trim, W / 400); }
    lights(-35, -170, 170, 20, 'rgba(0,221,255,0.7)');
  } else {                                                      // marco: only a HUD frame and corner brackets, almost all glass
    g.clearRect(0, 0, W, H); g.fillStyle = 'rgba(5,7,10,0.85)'; g.fillRect(0, 0, W, Y(68)); g.fillRect(0, Y(-62), W, H - Y(-62));
    g.strokeStyle = hud; g.lineWidth = W / 900; g.shadowColor = hud; g.shadowBlur = 12; g.beginPath(); g.moveTo(0, Y(68)); g.lineTo(W, Y(68)); g.moveTo(0, Y(-62)); g.lineTo(W, Y(-62)); g.stroke();
    glassHud();
  }
  return cv;
}
