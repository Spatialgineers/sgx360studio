/* =====================================================================
   Director: tomas de cámara, recetas, línea de tiempo y música
   Las tomas se describen en el espacio del personaje y en unidades de su
   altura, así sirven igual para un robot de 40 cm que para uno de 3 m.
   ===================================================================== */
const SHOTS = {
  dolly: { label: 'Dolly in', fn: (u) => { const k = ease(u); return { p: lerp3([0.2, 1.2, 4.2], [0.28, 0.7, 2.0], k), t: [0, lerp(0.6, 0.56, k), 0], fov: lerp(54, 42, k) }; } },
  orbita: { label: 'Órbita', fn: (u) => { const a = -0.6 + u; return { p: [Math.sin(a) * 2.5, 0.66, Math.cos(a) * 2.5], t: [0, 0.52, 0], fov: 42 }; } },
  hero: { label: 'Héroe bajo', fn: (u) => ({ p: lerp3([-0.7, 0.16, 1.85], [-0.52, 0.2, 1.55], ease(u)), t: [0, 0.66, 0], fov: 50 }) },
  giro: { label: 'Turntable', fn: (u) => { const a = u * Math.PI * 2; return { p: [Math.sin(a) * 2.7, 0.62, Math.cos(a) * 2.7], t: [0, 0.5, 0], fov: 42 }; } },
  rostro: { label: 'Primer plano', fn: (u) => ({ p: lerp3([0.28, 0.86, 1.2], [0.2, 0.86, 0.98], ease(u)), t: [0, 0.8, 0], fov: 36 }) },
  cenital: { label: 'Cenital', fn: (u) => ({ p: lerp3([0.02, 4.0, 0.9], [0, 2.5, 1.9], ease(u)), t: [0, 0.4, 0], fov: 50 }) },
  paneo: { label: 'Paneo', fn: (u) => { const x = lerp(-1.5, 1.5, ease(u)); return { p: [x, 0.62, 2.5], t: [x * 0.35, 0.54, 0], fov: 44 }; } },
  grua: { label: 'Grúa', fn: (u) => ({ p: lerp3([0.6, 0.22, 2.3], [0.3, 1.55, 2.9], ease(u)), t: [0, 0.55, 0], fov: 46 }) },
  perfil: { label: 'Perfil', fn: (u) => ({ p: lerp3([2.5, 0.56, 0.5], [2.3, 0.56, -0.1], u), t: [0, 0.52, 0], fov: 40 }) },
  espalda: { label: 'Sobre el hombro', fn: (u) => ({ p: lerp3([0.55, 0.98, -2.3], [0.45, 0.95, -1.9], ease(u)), t: [0, 0.62, 1.5], fov: 52 }) },
  grupo: {
    label: 'Plano de grupo',
    fn: (u, c) => {
      const hf = Math.atan(Math.tan(rad(26)) * c.aspect);
      const d = clamp((c.groupR + 0.55) / Math.tan(hf), 3.2, 14), k = ease(u);
      return { p: [lerp(0.25, 0.1, k), lerp(0.95, 0.8, k), d * lerp(1.08, 0.94, k)], t: [0, 0.5, -c.groupR * 0.3], fov: 52 };
    },
  },
  recorrido: { label: 'Recorrido', world: true, fn: (u) => tourPoint(ease(u)) },
};

let tourCache = null;
function tourPoint(u) {
  if (!tourCache || tourCache.env !== ENV) {
    const pts = ENV.tour;
    tourCache = {
      env: ENV,
      p: new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(q[0], q[1], q[2])), false, 'centripetal'),
      t: new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(q[3], q[4], q[5])), false, 'centripetal'),
    };
  }
  const a = tourCache.p.getPoint(u), b = tourCache.t.getPoint(u);
  return { p: [a.x, a.y, a.z], t: [b.x, b.y, b.z], fov: 55 };
}

const looksEvery2 = [];
for (let b = 2; b < 12; b += 2) looksEvery2.push([b, 'look:next'], [b, 'emote:hop']);
const RECIPES = {
  presentacion: { label: 'Presentación', segs: [
    { shot: 'dolly', beats: 8, text: 'title' },
    { shot: 'orbita', beats: 8, text: 'lower', ev: [[0, 'clip:wave']] },
    { shot: 'hero', beats: 8, text: 'end', ev: [[0, 'emote:hop']] }] },
  turntable: { label: 'Turntable', segs: [{ shot: 'giro', beats: 16, text: 'lower' }] },
  beat: { label: 'Al beat', segs: [
    { shot: 'hero', beats: 4, punch: 1, text: 'title', ev: [[0, 'emote:hop'], [1.2, 'emote:bounce']] },
    { shot: 'orbita', beats: 4, punch: 1, text: 'title', ev: [[0, 'emote:spin']] },
    { shot: 'rostro', beats: 4, punch: 1, ev: [[0, 'emote:bounce']] },
    { shot: 'paneo', beats: 4, punch: 1, text: 'lower', ev: [[0, 'emote:dance']] },
    { shot: 'grua', beats: 4, punch: 1, text: 'lower' },
    { shot: 'perfil', beats: 4, punch: 1, ev: [[0, 'emote:spin']] },
    { shot: 'dolly', beats: 8, text: 'end', ev: [[0, 'emote:hop'], [4, 'clip:wave']] }] },
  looks: { label: 'Cambio de look', segs: [
    { shot: 'orbita', beats: 12, punch: 1, text: 'title', ev: looksEvery2 },
    { shot: 'hero', beats: 8, text: 'end', ev: [[0, 'look:orig'], [0, 'emote:spin']] }] },
  encuentro: { label: 'Encuentro', clones: 5, formation: 'arco', segs: [
    { shot: 'cenital', beats: 8, text: 'title' },
    { shot: 'grupo', beats: 8, text: 'lower', ev: [[0, 'ola'], [4, 'ola']] },
    { shot: 'hero', beats: 8, text: 'end', ev: [[0, 'emote:hop'], [2, 'clip:wave']] }] },
  espacio: { label: 'Recorrido del espacio', segs: [
    { shot: 'recorrido', beats: 24, text: 'title' },
    { shot: 'dolly', beats: 8, text: 'end' }] },
};

function setRecipe(id) {
  const r = RECIPES[id] || RECIPES.presentacion;
  S.recipe = RECIPES[id] ? id : 'presentacion';
  S.seq = JSON.parse(JSON.stringify(r.segs));
  if (r.clones && S.char.clones < r.clones) { S.char.formation = r.formation; setClones(r.clones); }
  buildTimeline();
}

/* ---------- Línea de tiempo ---------- */
const TL = { on: false, paused: false, t: 0, dur: 0, segs: [], texts: [], fired: new Set(), look0: null, onEnd: null };

function buildTimeline() {
  const B = 60 / S.bpm;
  let t = 0;
  TL.segs = S.seq.filter((s) => SHOTS[s.shot]).map((s, i) => { const d = s.beats * B, o = { ...s, i, t0: t, t1: t + d, d }; t += d; return o; });
  TL.dur = t;
  // Ventanas de texto: los segmentos seguidos con el mismo texto forman una sola ventana.
  TL.texts = [];
  for (const s of TL.segs) {
    if (!s.text) continue;
    const last = TL.texts[TL.texts.length - 1];
    if (last && last.kind === s.text && Math.abs(last.b - s.t0) < 1e-6) last.b = s.t1; else TL.texts.push({ kind: s.text, a: s.t0, b: s.t1 });
  }
  $('tl-dur').textContent = TL.dur.toFixed(1);
}

function doEvent(ev) {
  const [kind, arg] = ev.split(':');
  if (kind === 'emote') hero.emote(arg);
  else if (kind === 'ola') { if (clones.length) clones.forEach((c, i) => c.emote('hop', i * 0.14)); else hero.emote('hop'); }
  else if (kind === 'look') {
    const ids = LOOKS.map((l) => l[0]);
    applyLook(arg === 'next' ? ids[(ids.indexOf(S.char.look) + 1) % ids.length] : arg);
  } else if (kind === 'clip') {
    const name = S.char.roles[arg];
    if (name && hero.actions[name]) actors().forEach((a) => a.playOnce(name));
    else hero.emote({ wave: 'bounce', dance: 'dance', jump: 'hop' }[arg] || 'hop'); // sin clip: emote equivalente
  }
}

function groupRadius() {
  let r = 0.8;
  for (const c of clones) r = Math.max(r, Math.hypot(c.root.position.x - hero.root.position.x, c.root.position.z - hero.root.position.z) / hero.h);
  return r;
}

function shotCamera(seg, u) {
  const sh = SHOTS[seg.shot];
  const c = sh.fn(u, { aspect: camera.aspect, groupR: groupRadius() });
  if (sh.world) return { p: clampCam(c.p), t: c.t, fov: c.fov };
  const P = hero.root.position, psi = hero.root.rotation.y, hh = hero.h, cs = Math.cos(psi), sn = Math.sin(psi);
  const w = (v) => [P.x + (v[0] * cs + v[2] * sn) * hh, v[1] * hh, P.z + (-v[0] * sn + v[2] * cs) * hh];
  const t = w(c.t);
  return { p: clampCamToward(w(c.p), t), t, fov: c.fov };
}

/** Lleva la cámara y dispara los eventos que tocan en el instante TL.t. */
function tlApply() {
  const t = clamp(TL.t, 0, Math.max(0, TL.dur - 1e-4));
  const seg = TL.segs.find((s) => t < s.t1) || TL.segs[TL.segs.length - 1];
  if (!seg) return;
  const B = 60 / S.bpm;
  for (const s of TL.segs) {
    if (s.t0 > TL.t) break;
    (s.ev || []).forEach(([at, ev], j) => {
      const key = `${s.i}:${j}`;
      if (!TL.fired.has(key) && TL.t >= s.t0 + at * B) { TL.fired.add(key); doEvent(ev); }
    });
  }
  const cam = shotCamera(seg, (t - seg.t0) / seg.d);
  let fov = cam.fov;
  if (S.punch && seg.punch) fov -= 6 * Math.exp(-(((t - seg.t0) % B) / B) * 6);
  camera.position.set(cam.p[0], cam.p[1], cam.p[2]);
  camera.lookAt(cam.t[0], cam.t[1], cam.t[2]);
  if (Math.abs(camera.fov - fov) > 1e-3) { camera.fov = fov; camera.updateProjectionMatrix(); }
}

function tlReset() {
  TL.t = 0; TL.fired.clear();
  for (const a of actors()) { a.em = null; a.queue = []; a.loco = 0; }
}
function tlStart(withAudio = true) {
  buildTimeline();
  if (!TL.segs.length) { toast('La secuencia está vacía. Añade una toma o elige una receta.'); return false; }
  tlReset();
  TL.look0 = S.char.look;
  TL.on = true; TL.paused = false;
  controls.enabled = false;
  if (withAudio) audioStart(0);
  syncTransport();
  return true;
}
function tlStop() {
  if (!TL.on) return;
  TL.on = false; TL.paused = false; TL.onEnd = null;
  audioStop();
  if (TL.look0 && TL.look0 !== S.char.look) applyLook(TL.look0);
  setMode(S.mode);
  if (S.mode === 'orbit') { const P = hero.root.position; controls.target.set(P.x, hero.h * 0.52, P.z); controls.update(); }
  syncTransport();
}
/** Salta a un punto de la toma y la deja en pausa. Los eventos anteriores a ese punto se dan por hechos. */
function tlSeek(frac) {
  if (EX.busy) return;
  if (!TL.on && !tlStart(false)) return;
  audioStop();
  TL.paused = true;
  if (TL.look0 !== S.char.look) applyLook(TL.look0);
  TL.t = clamp(frac, 0, 0.999) * TL.dur;
  TL.fired.clear();
  const B = 60 / S.bpm;
  for (const s of TL.segs) (s.ev || []).forEach(([at], j) => { if (TL.t > s.t0 + at * B) TL.fired.add(`${s.i}:${j}`); });
  for (const a of actors()) { a.em = null; a.queue = []; }
  syncTransport();
}
function syncTransport() {
  $('btn-play').textContent = TL.on ? (TL.paused ? '▶ Seguir' : '■ Detener') : '▶ Ver toma';
  $('btn-play').setAttribute('aria-pressed', TL.on ? 'true' : 'false');
}

/* ---------- Música ---------- */
const AU = { ctx: null, buf: null, src: null, gain: null, dest: null, t0: 0, name: '', live: false };

function audioCtx() {
  if (!AU.ctx) { AU.ctx = new (window.AudioContext || window.webkitAudioContext)(); AU.gain = AU.ctx.createGain(); AU.gain.connect(AU.ctx.destination); }
  return AU.ctx;
}
async function loadAudioFile(file) {
  const ctx = audioCtx();
  AU.buf = await ctx.decodeAudioData(await file.arrayBuffer());
  AU.name = file.name;
  const r = detectBpm(AU.buf);
  if (r) { S.bpm = r.bpm; S.audio.offset = +r.first.toFixed(2); }
  buildTimeline();
  return r;
}
function clearAudio() { audioStop(); AU.buf = null; AU.name = ''; S.audio.offset = 0; }
function audioStart(tlT) {
  audioStop();
  if (!AU.buf) return;
  const ctx = audioCtx();
  ctx.resume?.();
  AU.gain.gain.value = S.audio.vol;
  AU.src = ctx.createBufferSource();
  AU.src.buffer = AU.buf;
  AU.src.connect(AU.gain);
  const off = clamp(S.audio.offset + tlT, 0, Math.max(0, AU.buf.duration - 0.05));
  AU.src.start(0, off);
  AU.t0 = ctx.currentTime - tlT;
  AU.live = true;
}
function audioStop() {
  AU.live = false;
  if (AU.src) { try { AU.src.stop(); } catch { /* ya estaba detenida */ } AU.src.disconnect(); AU.src = null; }
}

/** Tempo por autocorrelación de los ataques. Devuelve BPM y el segundo del primer golpe, o null si el audio es muy corto. */
function detectBpm(buf) {
  const sr = buf.sampleRate, ch = buf.getChannelData(0), hop = 512;
  if (buf.duration < 6) return null;
  const from = Math.floor(Math.min(buf.duration * 0.2, 20) * sr), len = Math.floor(Math.min(40, buf.duration - from / sr) * sr);
  const n = Math.floor(len / hop), env = new Float32Array(n), on = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; const o = from + i * hop; for (let j = 0; j < hop; j++) { const v = ch[o + j]; s += v * v; } env[i] = Math.sqrt(s / hop); }
  for (let i = 1; i < n; i++) on[i] = Math.max(0, env[i] - env[i - 1]);
  const lagOf = (bpm) => (60 / bpm) * sr / hop, lo = Math.floor(lagOf(180)), hi = Math.ceil(lagOf(72));
  const score = (lag) => { let s = 0; for (let i = 0; i + 2 * lag < n; i++) s += on[i] * (on[i + lag] + 0.5 * on[i + 2 * lag]); return s / (n - 2 * lag); };
  let best = lo, bs = -1;
  const sc = [];
  for (let lag = lo; lag <= hi; lag++) { const v = score(lag); sc[lag] = v; if (v > bs) { bs = v; best = lag; } }
  if (bs <= 0) return null;
  let lag = best;
  if (best > lo && best < hi) { const a = sc[best - 1], b = sc[best], c = sc[best + 1], den = a - 2 * b + c; if (den) lag = best + (0.5 * (a - c)) / den; }
  const bpm = Math.round(((60 * sr) / (hop * lag)) * 2) / 2;
  let ph = 0, ps = -1;
  const L = Math.round(lag);
  for (let p = 0; p < L; p++) { let s = 0; for (let i = p; i < n; i += L) s += on[i]; if (s > ps) { ps = s; ph = p; } }
  const beat = 60 / bpm;
  let first = (from + ph * hop) / sr;
  first -= Math.floor(first / beat) * beat;
  return { bpm, first };
}

/** Tramo de la canción que cubre la toma, a 48 kHz y con salida suave, para el render cuadro a cuadro. */
async function renderAudioSlice(dur) {
  if (!AU.buf) return null;
  const sr = 48000, off = new OfflineAudioContext(2, Math.ceil(dur * sr), sr);
  const src = off.createBufferSource(), g = off.createGain();
  src.buffer = AU.buf;
  g.gain.setValueAtTime(S.audio.vol, 0);
  g.gain.setValueAtTime(S.audio.vol, Math.max(0, dur - 0.8));
  g.gain.linearRampToValueAtTime(0, dur);
  src.connect(g); g.connect(off.destination);
  src.start(0, clamp(S.audio.offset, 0, Math.max(0, AU.buf.duration - 0.05)));
  return off.startRendering();
}
