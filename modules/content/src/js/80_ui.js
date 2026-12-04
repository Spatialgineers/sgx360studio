/* =====================================================================
   Bucle principal, interfaz y arranque
   ===================================================================== */
const World = { t: 0 };
const TABS = [['char', 'Personaje'], ['scene', 'Escena'], ['shots', 'Tomas'], ['text', 'Texto'], ['export', 'Exportar']];
let tab = 'char';

/** Avanza todo un paso de tiempo. Con `manual`, el reloj de la toma lo pone quien llama (render cuadro a cuadro). */
function stepWorld(dt, manual = false) {
  World.t += dt;
  if (TL.on) {
    if (!manual && !TL.paused) TL.t = AU.live ? AU.ctx.currentTime - AU.t0 : TL.t + dt;
    tlApply();
  } else if (S.mode === 'walk') walkUpdate(dt);
  else controls.update();
  for (const a of actors()) a.update(dt);
  ENV?.update?.(World.t);
  updateProps(World.t);
  refGroup.position.copy(hero.root.position);
  aimLights(hero.root.position, hero.h);
  cullClones();
}

/** Durante una toma, oculta la copia que quede pegada a la cámara o que tape al personaje principal. */
function cullClones() {
  if (!clones.length) return;
  const c = camera.position, P = hero.root.position, vx = P.x - c.x, vz = P.z - c.z, L2 = vx * vx + vz * vz || 1;
  for (const a of clones) {
    if (!TL.on) { a.root.visible = true; continue; }
    const q = a.root.position, near = Math.hypot(q.x - c.x, q.z - c.z) < Math.max(a.r * 1.8, a.h * 0.5);
    const u = ((q.x - c.x) * vx + (q.z - c.z) * vz) / L2;
    const off = Math.hypot(c.x + vx * u - q.x, c.z + vz * u - q.z);
    a.root.visible = !(near || (u > 0.05 && u < 0.85 && off < a.r * 1.1));
  }
}

let lastNow = performance.now(), fpsN = 0, fpsT = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - lastNow) / 1000);
  lastNow = now;
  if (EX.fine) return;
  stepWorld(dt);
  if (TL.on && TL.t >= TL.dur) {
    if (TL.onEnd) { EX.live = false; const done = TL.onEnd; tlStop(); done(); }
    else if (S.loop) { tlReset(); audioStart(0); }
    else tlStop();
  }
  renderFrame();
  drawHud();
  if (EX.live) {
    compositeFrame();
    if (EX.free) {
      const el = (performance.now() - EX.free.t0) / 1000;
      $('rec-text').textContent = `EN VIVO ${el.toFixed(0)} s`;
      if (el >= FREE_MAX) stopFree(false);
    } else progress(TL.t / Math.max(TL.dur, 0.01), 'Grabando en tiempo real');
  }
  const p = TL.on ? clamp(TL.t / Math.max(TL.dur, 0.01), 0, 1) : 0;
  $('tl-fill').style.width = `${p * 100}%`;
  $('tl-bar').setAttribute('aria-valuenow', String(Math.round(p * 100)));
  $('tl-time').textContent = (TL.on ? Math.min(TL.t, TL.dur) : 0).toFixed(1);
  fpsN++; fpsT += dt;
  if (fpsT >= 0.5) { $('ro-fps').textContent = String(Math.round(fpsN / fpsT)); fpsN = 0; fpsT = 0; }
}

/* ---------- Guardado del estado ---------- */
let saveTimer = 0;
function snapshot() {
  return {
    format: S.format, lite: S.lite, env: { ...S.env }, look: S.char.look, clones: S.char.clones, formation: S.char.formation, ref: S.char.ref,
    recipe: S.recipe, seq: S.seq, bpm: S.bpm, punch: S.punch, loop: S.loop, text: { ...S.text }, exp: { ...S.exp },
    props: S.props.filter((p) => !p.key.startsWith('user:') || userProps.get(p.key)?.id),     // los subidos entran cuando ya están en el proyecto
    userProps: [...userProps].filter(([k, u]) => u.id && S.props.some((p) => p.key === k)).map(([key, u]) => ({ key, label: u.label, id: u.id })),
    char: S.char.src || null,                      // de dónde salió el personaje: una muestra o un GLB guardado en el proyecto
  };
}
function dirty() { clearTimeout(saveTimer); saveTimer = setTimeout(() => store.set('state', snapshot()), 400); }
function applySnapshot(d, { keepExport = false } = {}) {
  if (!d || typeof d !== 'object') return;
  if (FORMATS[d.format]) S.format = d.format;
  if (typeof d.lite === 'boolean' && !SOFT) S.lite = d.lite;
  if (d.env) Object.assign(S.env, d.env);
  if (!ENVS[S.env.id]) S.env.id = 'estudio';
  if (!RIGS[S.env.rig]) S.env.rig = 'estudio';
  if (LOOKS.some((l) => l[0] === d.look)) S.char.look = d.look;
  if (Number.isFinite(d.clones)) S.char.clones = clamp(d.clones | 0, 0, 8);
  if (d.formation) S.char.formation = d.formation;
  if (typeof d.ref === 'boolean') S.char.ref = d.ref;
  if (Array.isArray(d.seq) && d.seq.length) { S.seq = d.seq.filter((s) => SHOTS[s.shot]); S.recipe = d.recipe || S.recipe; }
  if (Number.isFinite(d.bpm)) S.bpm = clamp(d.bpm, 40, 220);
  if (typeof d.punch === 'boolean') S.punch = d.punch;
  if (typeof d.loop === 'boolean') S.loop = d.loop;
  if (d.text) Object.assign(S.text, d.text);
  if (d.exp && !keepExport) Object.assign(S.exp, d.exp);
  if (d.char && (d.char.sample || d.char.id)) S.char.src = d.char;
  restoreUserProps(d.userProps);
  if (Array.isArray(d.props)) S.props = d.props.filter((p) => PROP_LIB.some((l) => l.key === p.key) || userProps.has(p.key));
}
/** Vuelve a montar la escena completa a partir del estado. */
function rebuildAll() {
  layoutFrame();
  setEnv(S.env.id, false);
  applyLook(S.char.look);
  setClones(S.char.clones);
  buildRefs();
  buildTimeline();
  buildStageSegs();
  renderTab();
}

/* ---------- Piezas de interfaz ---------- */
// Ids estables por pestaña y etiqueta, para que cada control conserve el suyo entre redibujados.
let idSeen = new Map();
function nid(label) {
  const base = `f-${tab}-${String(label).toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'c'}`;
  const n = idSeen.get(base) || 0;
  idSeen.set(base, n + 1);
  return n ? `${base}-${n + 1}` : base;
}
function btn(label, onclick, o = {}) {
  const b = h('button', { type: 'button', class: `sgx-btn${o.sm ? ' sgx-btn--sm' : ''}${o.ground ? ' sgx-btn--ground' : ''}`, 'aria-pressed': o.pressed == null ? null : String(!!o.pressed), disabled: o.disabled || null, onclick }, label);
  return o.glow ? h('span', { class: 'sgx-glow' }, b) : b;
}
function grp(title, open, ...kids) {
  return h('details', { class: 'sgx-panel', open: open || null }, h('summary', {}, h('h2', { class: 'sgx-panel__title' }, title)), h('div', { class: 'stack' }, kids));
}
function fRange(label, min, max, step, get, set, fmt = (v) => String(v)) {
  const id = nid(label), val = h('span', { class: 'sgx-field__value' }, fmt(get()));
  const inp = h('input', { id, class: 'sgx-range', type: 'range', min, max, step, value: get(), oninput: (e) => { const v = parseFloat(e.target.value); set(v); val.textContent = fmt(v); dirty(); } });
  return h('div', { class: 'sgx-field' }, h('label', { class: 'sgx-field__label', for: id }, label), val, inp);
}
function fSeg(legend, options, get, set, legendClass = 'lbl') {
  const name = nid(legend);
  return h('fieldset', { class: 'sgx-seg' }, h('legend', { class: legendClass }, legend), options.map(([v, l]) => {
    const id = `${name}-${v}`;
    return h('label', { for: id }, h('input', { type: 'radio', name, id, value: v, checked: get() === v || null, onchange: () => { set(v); dirty(); } }), h('span', { class: 'sgx-btn sgx-btn--sm' }, l));
  }));
}
function fToggle(label, get, set) {
  const b = h('button', { type: 'button', class: 'sgx-btn sgx-btn--sm', onclick: () => { set(!get()); paint(); dirty(); } });
  const paint = () => { b.setAttribute('aria-pressed', String(!!get())); b.textContent = `${label}: ${get() ? 'sí' : 'no'}`; };
  paint();
  return b;
}
function fText(label, get, set, max = 64) {
  const id = nid(label);
  return h('div', { class: 'fld' }, h('label', { class: 'lbl', for: id }, label), h('input', { id, class: 'inp', type: 'text', maxlength: max, value: get(), autocomplete: 'off', oninput: (e) => { set(e.target.value); dirty(); } }));
}
function fSelect(label, options, get, set) {
  const id = nid(label);
  const sel = h('select', { id, class: 'inp', onchange: (e) => { set(e.target.value); dirty(); } }, options.map(([v, l]) => h('option', { value: v, selected: get() === v || null }, l)));
  return h('div', { class: 'fld' }, h('label', { class: 'lbl', for: id }, label), sel);
}
function fColor(label, list, get, set) {
  const row = h('div', { class: 'swatches' });
  const paint = () => row.querySelectorAll('.swatch').forEach((s) => s.setAttribute('aria-pressed', String(s.dataset.c.toUpperCase() === get().toUpperCase())));
  const inp = h('input', { type: 'color', class: 'inp', value: get().toLowerCase(), 'aria-label': `${label}: color libre`, oninput: (e) => { set(e.target.value.toUpperCase()); paint(); dirty(); } });
  for (const [name, c] of list) row.append(h('button', { type: 'button', class: 'swatch', title: name, 'aria-label': name, 'data-c': c, style: `background:${c}`, onclick: () => { set(c); inp.value = c.toLowerCase(); paint(); dirty(); } }));
  row.append(inp);
  paint();
  return h('div', { class: 'fld' }, h('span', { class: 'lbl' }, label), row);
}
function pickFile(accept, cb) {
  const inp = $('file-any');
  inp.accept = accept; inp.value = '';
  inp.onchange = () => { const f = inp.files?.[0]; if (f) cb(f); };
  inp.click();
}
const hint = (...kids) => h('p', { class: 'hint' }, kids);
function busy(msg) { $('loading-log').textContent = msg; $('loading').hidden = false; }
function idle() { $('loading').hidden = true; }

/* ---------- Acciones ---------- */
async function onCharFile(file) {
  if (!/\.glb$/i.test(file.name)) { toast('Usa un archivo .glb (glTF binario). Un .gltf con archivos sueltos no se puede leer aquí.'); return; }
  busy(`Leyendo ${file.name}`);
  try {
    const prevName = charInfo.name;
    await loadCharacter(await file.arrayBuffer(), file.name.replace(/\.glb$/i, ''), file.size);
    S.char.src = null;
    if (CLOUD.files) CLOUD.files.upload(file, { type: 'model/gltf-binary' }).then((up) => { S.char.src = { id: up.id, name: charInfo.name }; dirty(); }).catch(() => toast('El personaje no se pudo guardar en el proyecto: vuelve a subirlo la próxima vez.'));
    if (!S.text.title || S.text.title.toUpperCase() === prevName.toUpperCase()) S.text.title = charInfo.name.toUpperCase().slice(0, 40);
    afterCharLoad();
  } catch (e) {
    toast(`No se pudo leer el GLB. ${/KTX|basis/i.test(String(e?.message)) ? 'Usa texturas PNG, JPG o WebP en lugar de KTX2.' : 'Revisa que sea un glTF 2.0 binario válido.'}`);
  }
  idle();
}
async function loadSample(id) {
  busy('Cargando personaje');
  try {
    const prevName = charInfo.name;
    if (id === 'robot') await loadCharacterUrl(assetUrl('robot-demo.glb'), 'Robot demo');
    else { await loadCharacterUrl(assetUrl('highbot.glb'), 'Highbot', dressHighbot); setCharHeight(1.95); }
    S.char.src = { sample: id === 'robot' ? 'robot' : 'highbot' }; dirty();
    if (!S.text.title || S.text.title.toUpperCase() === prevName.toUpperCase()) S.text.title = charInfo.name.toUpperCase();
    afterCharLoad();
  } catch { toast('No se pudo cargar el personaje de muestra.'); }
  idle();
}
function afterCharLoad() {
  hero.root.rotation.y = rad(S.char.yaw);
  layoutClones();
  buildRefs();
  if (TL.on) tlStop();
  frameHero();
  setMode(S.mode);
  renderTab();
  dirty();
}

let envTimer = 0;
function envSoon() { clearTimeout(envTimer); envTimer = setTimeout(() => setEnv(S.env.id, false), 90); }

const SCENE_PRESETS = [
  ['SGX Estudio', { env: { id: 'estudio', accent: '#FDCC0D', rig: 'estudio', bloom: 0.25 }, look: 'orig' }],
  ['Neón', { env: { id: 'estudio', accent: '#00DDFF', rig: 'neon', bloom: 0.5 }, look: 'orig' }],
  ['Stage', { env: { id: 'escenario', accent: '#FDCC0D', rig: 'dramatico', bloom: 0.45 }, look: 'cine' }],
  ['Retícula', { env: { id: 'reticula', accent: '#00DDFF', rig: 'contraluz', bloom: 0.45 }, look: 'orig' }],
  ['Holo', { env: { id: 'reticula', accent: '#00DDFF', rig: 'neon', bloom: 0.6 }, look: 'holo' }],
  ['Clay', { env: { id: 'ciclorama', bg: '#8E8E8E', flat: false, rig: 'suave', bloom: 0 }, look: 'clay' }],
  ['Blueprint', { env: { id: 'ciclorama', bg: '#32527B', flat: true, rig: 'suave', bloom: 0 }, look: 'blue' }],
  ['Galería', { env: { id: 'galeria', accent: '#FDCC0D', rig: 'suave', bloom: 0 }, look: 'orig' }],
  ['Chroma', { env: { id: 'ciclorama', bg: '#00B140', flat: true, rig: 'estudio', bloom: 0 }, look: 'orig' }],
];
function applyScenePreset(p) {
  const prev = S.env.id;
  Object.assign(S.env, p.env);
  setEnv(S.env.id, prev !== S.env.id);
  applyLook(p.look);
  if (prev !== S.env.id) { layoutClones(); frameHero(); setMode(S.mode); }
  renderTab(); dirty();
}

const TEXT_PRESETS = {
  estudio: { kicker: 'SGX CONTENT STUDIO', lowerK: 'PERSONAJE', lower: 'Listo para producción', end1: 'SPATIALGINEERS', end2: '', end3: 'Ingeniando imaginación, construyendo realidades.', sub: '', cta: '@spatialgineers' },
  summit: { kicker: 'SPATIALGINEERS SUMMIT 2026', lowerK: 'TU ESTUDIO', lower: 'Forja tu SGX Pass', end1: 'SPATIALGINEERS', end2: 'SUMMIT', end3: '11 – 13 DIC 2026', sub: 'Días 1 y 2 gratis por YouTube Live', cta: 'summit.spatialgineers.com' },
};

async function runExport(kind) {
  if (EX.busy) return;
  if (TL.on) tlStop();
  EX.busy = true; EX.cancel = false;
  tab = 'export'; renderTabs(); renderTab();
  try {
    const ok = kind === 'png' ? await exportPng() : S.exp.mode === 'fine' ? await recordFine() : await recordRealtime();
    if (ok) toast(kind === 'png' ? 'Foto lista. Revísala y guárdala.' : 'Video listo. Revísalo y guárdalo.');
  } catch (e) {
    if (EX.busy) endExport();
    toast(e?.message || 'La exportación falló.');
  }
  EX.busy = false;
  renderTab();
}
function cancelExport() {
  if (EX.free) { stopFree(true); return; }
  if (!EX.busy) return;
  EX.cancel = true;
  if (EX.live) { EX.live = false; const done = TL.onEnd; tlStop(); done?.(); }
}

/* ---------- Pestañas ---------- */

function tabChar() {
  const m = charInfo.metrics, clips = hero.clips;
  const review = reviewModel();
  const worst = review.some((r) => r.level === 'alert') ? 'alert' : review.some((r) => r.level === 'warn') ? 'warn' : 'ok';
  return [
    grp('Modelo', true,
      hint(h('strong', {}, charInfo.name), m ? ` · ${fmtInt(m.tris)} triángulos · ${m.clips} ${m.clips === 1 ? 'clip' : 'clips'}` : ''),
      h('div', { class: 'row' }, btn('Subir GLB', () => pickFile('.glb,model/gltf-binary', onCharFile), { glow: true }), btn('Highbot', () => loadSample('highbot'), { sm: true, ground: true }), btn('Robot demo', () => loadSample('robot'), { sm: true, ground: true })),
      hint('También puedes soltar el archivo sobre la escena. El modelo se queda en tu navegador: no se sube a ningún servidor. Robot demo es un modelo libre (CC0) con 14 animaciones para probar.'),
      fRange('Altura en escena', 0.2, 4, 0.01, () => S.char.height, (v) => { setCharHeight(v); buildRefs(); }, (v) => `${v.toFixed(2)} m`),
      h('div', { class: 'row' },
        btn('Tamaño real', () => { setCharHeight(clamp(+charInfo.rawH.toFixed(2), 0.2, 4)); buildRefs(); frameHero(); setMode(S.mode); renderTab(); dirty(); }, { sm: true }),
        fToggle('Referencia de escala', () => S.char.ref, (v) => { S.char.ref = v; buildRefs(); })),
      fRange('Girar', -180, 180, 1, () => S.char.yaw, (v) => { S.char.yaw = v; hero.root.rotation.y = rad(v); layoutClones(); }, (v) => `${v}°`)),
    grp('Look', true, fSeg('Material', LOOKS, () => S.char.look, (v) => applyLook(v), 'sr')),
    grp('Animación', true,
      clips.length ? [
        hint('Toca un clip para dejarlo en bucle. Los roles deciden qué clip suena al caminar, correr o saludar.'),
        h('div', { class: 'row' }, clips.map((c) => btn(c.name || 'sin nombre', () => { S.char.clip = S.char.clip === c.name ? '' : c.name; renderTab(); dirty(); }, { sm: true, pressed: S.char.clip === c.name }))),
        fRange('Velocidad', 0.1, 2, 0.05, () => S.char.rate, (v) => { S.char.rate = v; }, (v) => `${v.toFixed(2)}×`),
        h('details', {}, h('summary', { class: 'lbl', style: 'cursor:pointer;min-height:32px' }, 'Roles de movimiento'),
          h('div', { class: 'stack', style: 'margin-top:10px' }, ROLES.map(([id, label]) => fSelect(label, [['', 'Sin clip'], ...clips.map((c) => [c.name, c.name])], () => S.char.roles[id] || '', (v) => { S.char.roles[id] = v; })))),
      ] : hint('Este GLB no trae clips. El personaje usa vida procedural al estar quieto y al caminar, más los emotes.'),
      h('div', { class: 'row' }, EMOTES.map(([id, l]) => btn(l, () => hero.emote(id), { sm: true, ground: true })), fToggle('Vida procedural', () => S.char.life, (v) => { S.char.life = v; }))),
    grp('Grupo', false,
      hint('Copias del personaje para probarlo en grupo y para la receta Encuentro.'),
      fRange('Copias', 0, 8, 1, () => S.char.clones, (v) => setClones(v), (v) => String(v)),
      fSeg('Formación', [['arco', 'Arco'], ['fila', 'Fila'], ['circulo', 'Círculo']], () => S.char.formation, (v) => { S.char.formation = v; layoutClones(); })),
    grp(`Revisión técnica · ${worst === 'ok' ? 'sin alertas' : worst === 'warn' ? 'con avisos' : 'con alertas'}`, worst !== 'ok',
      h('ul', { class: 'checks' }, review.map((r) => h('li', { class: 'check' },
        h('span', { class: `sgx-led${r.level === 'ok' ? '' : r.level === 'warn' ? ' sgx-led--action' : ' sgx-led--alert'}`, 'aria-hidden': 'true' }),
        h('span', { class: 'check__k' }, `${r.k}${r.level === 'ok' ? '' : r.level === 'warn' ? ' (aviso)' : ' (alerta)'}`), h('span', { class: 'check__v' }, r.v),
        r.note ? h('span', { class: 'check__note' }, r.note) : null)))),
  ];
}

function tabScene() {
  const isCyc = S.env.id === 'ciclorama', w = ENV?.walk || {}, lim = w.r ? [-w.r, w.r, -w.r, w.r] : [w.x0 ?? -8, w.x1 ?? 8, w.z0 ?? -8, w.z1 ?? 8];
  const saved = store.get('presets') || [];
  const nameId = nid('nombre-preset');
  return [
    grp('Presets de escena', true, h('div', { class: 'row' }, SCENE_PRESETS.map(([l, p]) => btn(l, () => applyScenePreset(p), { sm: true })))),
    grp('Entorno', true,
      fSeg('Espacio', Object.entries(ENVS).map(([id, e]) => [id, e.label]), () => S.env.id, (v) => { setEnv(v, true); layoutClones(); frameHero(); setMode(S.mode); renderTab(); }, 'sr'),
      isCyc ? fColor('Color del fondo', [['Blanco', '#F4F4F4'], ['Gris', '#8E8E8E'], ['Negro', '#101010'], ['Navy', '#05080F'], ['Azul SGX', '#32527B'], ['Chroma verde', '#00B140'], ['Chroma azul', '#0047BB']], () => S.env.bg, (v) => { S.env.bg = v; envSoon(); }) : null,
      isCyc ? fToggle('Color plano para chroma', () => S.env.flat, (v) => { S.env.flat = v; setEnv(S.env.id, false); }) : null,
      isCyc ? null : fColor('Color de acento', PILLARS, () => S.env.accent, (v) => { S.env.accent = v; envSoon(); })),
    grp('Luz y ambiente', true,
      fSeg('Esquema de luz', Object.entries(RIGS).map(([id, r]) => [id, r.label]), () => S.env.rig, (v) => { S.env.rig = v; applyRig(); }),
      fRange('Dirección', -180, 180, 1, () => S.env.lightAz, (v) => { S.env.lightAz = v; }, (v) => `${v}°`),
      fRange('Intensidad', 0.2, 2.5, 0.05, () => S.env.lightInt, (v) => { S.env.lightInt = v; applyRig(); }, (v) => `${v.toFixed(2)}×`),
      fRange('Bloom', 0, 1.5, 0.05, () => S.env.bloom, (v) => { S.env.bloom = v; }, (v) => v.toFixed(2)),
      ENV?.fog ? fRange('Neblina', 0, 2, 0.05, () => S.env.fog, (v) => { S.env.fog = v; if (scene.fog) scene.fog.density = ENV.fog * v * 2; }, (v) => v.toFixed(2)) : null,
      fToggle('Modo ligero', () => S.lite, (v) => { S.lite = v; applyRig(); layoutFrame(); }),
      hint('El modo ligero apaga sombras y bloom. Úsalo si la vista va lenta.')),
    ENV?.screens.length ? grp('Pantallas', false,
      hint(media.name ? h('strong', {}, media.name) : 'Las pantallas del entorno muestran arte SGX. Sube una imagen o un video para cambiarlo.'),
      h('div', { class: 'row' }, btn('Subir imagen o video', () => pickFile('image/*,video/*', async (f) => { try { await setScreenFile(f); } catch { toast('No se pudo leer ese archivo.'); } renderTab(); }), { sm: true }),
        media.name ? btn('Quitar', () => { setScreenFile(null); renderTab(); }, { sm: true, ground: true }) : null)) : null,
    grp(`Props · ${S.props.length}`, false,
      (() => {
        const sel = h('select', { id: nid('prop-nuevo'), class: 'inp', 'aria-label': 'Prop para añadir' }, PROP_LIB.map((p) => h('option', { value: p.key }, p.label)));
        return h('div', { class: 'row' }, sel, btn('Añadir', async () => { const lib = PROP_LIB.find((p) => p.key === sel.value); await addProp(lib.key, lib.label); renderTab(); dirty(); }, { sm: true }),
          btn('Subir GLB', () => pickFile('.glb,model/gltf-binary', async (f) => { try { await addUserProp(f); } catch { toast('No se pudo leer ese GLB.'); } renderTab(); }), { sm: true, ground: true }));
      })(),
      S.props.map((p, i) => h('details', { class: 'sgx-cut', style: 'padding:8px 12px' },
        h('summary', { class: 'lbl', style: 'cursor:pointer;min-height:32px;color:#fff' }, `${i + 1} · ${p.name}`),
        h('div', { class: 'stack', style: 'margin-top:10px' },
          fRange('Posición X', lim[0], lim[1], 0.05, () => p.x, (v) => { p.x = v; propGroup.children.forEach((o) => o.userData.p === p && placeProp(o)); }, (v) => `${v.toFixed(2)} m`),
          fRange('Posición Z', lim[2], lim[3], 0.05, () => p.z, (v) => { p.z = v; propGroup.children.forEach((o) => o.userData.p === p && placeProp(o)); }, (v) => `${v.toFixed(2)} m`),
          fRange('Girar', -180, 180, 1, () => p.ry, (v) => { p.ry = v; propGroup.children.forEach((o) => o.userData.p === p && placeProp(o)); }, (v) => `${v}°`),
          fRange('Tamaño', 0.2, 4, 0.05, () => p.s, (v) => { p.s = v; propGroup.children.forEach((o) => o.userData.p === p && placeProp(o)); }, (v) => `${v.toFixed(2)}×`),
          btn('Quitar prop', () => { S.props.splice(S.props.indexOf(p), 1); rebuildProps(); renderTab(); dirty(); }, { sm: true, ground: true }))))),
    grp(`Mis presets · ${saved.length}`, false,
      hint('Guarda la escena, la receta y los textos actuales en este navegador.'),
      h('div', { class: 'row' }, h('input', { id: nameId, class: 'inp', type: 'text', maxlength: 28, placeholder: 'Nombre del preset', 'aria-label': 'Nombre del preset', style: 'flex:1 1 140px;width:auto' }),
        btn('Guardar', () => {
          const name = $(nameId).value.trim();
          if (!name) { toast('Ponle un nombre al preset.'); return; }
          const list = (store.get('presets') || []).filter((x) => x.name !== name);
          list.push({ name, data: snapshot() });
          store.set('presets', list.slice(-24)); renderTab();
        }, { sm: true })),
      saved.map((x) => h('div', { class: 'row' }, btn(x.name, () => { applySnapshot(x.data, { keepExport: true }); rebuildAll(); frameHero(); setMode(S.mode); dirty(); }, { sm: true }),
        h('button', { type: 'button', class: 'iconbtn', 'aria-label': `Borrar el preset ${x.name}`, onclick: () => { store.set('presets', (store.get('presets') || []).filter((y) => y.name !== x.name)); renderTab(); } }, '×')))),
  ];
}

function tabShots() {
  const B = 60 / S.bpm;
  return [
    aiPanel(),
    grp('Receta', true,
      hint('Una receta es una secuencia de tomas lista para grabar. Elige una y ajústala abajo.'),
      fSeg('Receta', Object.entries(RECIPES).map(([id, r]) => [id, r.label]), () => S.recipe, (v) => { setRecipe(v); renderTab(); }, 'sr')),
    grp(`Secuencia · ${TL.dur.toFixed(1)} s`, true,
      h('ol', { class: 'seqlist' }, S.seq.map((s, i) => h('li', { class: 'seqitem' },
        h('span', { class: 'seqitem__n' }, String(i + 1).padStart(2, '0')),
        h('span', { class: 'seqitem__name' }, SHOTS[s.shot]?.label || s.shot),
        h('select', { 'aria-label': `Duración de la toma ${i + 1}`, onchange: (e) => { s.beats = +e.target.value; buildTimeline(); renderTab(); dirty(); } }, [2, 4, 6, 8, 12, 16, 24, 32].map((b) => h('option', { value: b, selected: s.beats === b || null }, `${b} beats · ${(b * B).toFixed(1)} s`))),
        h('button', { type: 'button', class: 'iconbtn', 'aria-label': `Quitar la toma ${i + 1}`, onclick: () => { S.seq.splice(i, 1); buildTimeline(); renderTab(); dirty(); } }, '×')))),
      (() => {
        const sel = h('select', { id: nid('toma-nueva'), class: 'inp', 'aria-label': 'Toma para añadir', style: 'flex:1 1 140px;width:auto' }, Object.entries(SHOTS).map(([id, sh]) => h('option', { value: id }, sh.label)));
        return h('div', { class: 'row' }, sel, btn('Añadir toma', () => { S.seq.push({ shot: sel.value, beats: 8 }); buildTimeline(); renderTab(); dirty(); }, { sm: true }));
      })(),
      h('div', { class: 'row' }, fToggle('Golpe de zoom al beat', () => S.punch, (v) => { S.punch = v; }), fToggle('Repetir vista', () => S.loop, (v) => { S.loop = v; })),
      h('div', { class: 'row' }, btn('Centrar personaje', () => { if (TL.on) tlStop(); hero.root.position.set(ENV.spawn[0], 0, ENV.spawn[1]); hero.root.rotation.y = rad(S.char.yaw); layoutClones(); frameHero(); setMode(S.mode); }, { sm: true, ground: true })),
      hint('Las tomas se arman alrededor del personaje, donde esté. Si lo dejaste pegado a una pared, céntralo para que la cámara tenga espacio.')),
    grp('Ritmo y música', true,
      fRange('Tempo', 60, 180, 0.5, () => S.bpm, (v) => { S.bpm = v; buildTimeline(); }, (v) => `${v} BPM`),
      hint(AU.buf ? [h('strong', {}, AU.name), ` · ${AU.buf.duration.toFixed(0)} s. El tempo y el primer golpe se detectaron solos; corrígelos si los cortes no caen en el beat.`] : 'Los cortes, los emotes y los textos siguen el tempo. Sube una canción para detectarlo y grabarla con el video.'),
      h('div', { class: 'row' }, btn(AU.buf ? 'Cambiar canción' : 'Subir canción', () => pickFile('audio/*', async (f) => {
        busy('Analizando la canción');
        try { const r = await loadAudioFile(f); if (!r) toast('No se pudo detectar el tempo. Ajústalo a mano.'); } catch { toast('No se pudo leer ese audio.'); }
        idle(); renderTab(); dirty();
      }), { sm: true }), AU.buf ? btn('Quitar', () => { clearAudio(); renderTab(); }, { sm: true, ground: true }) : null),
      AU.buf ? fRange('Empieza en', 0, Math.max(1, Math.floor(AU.buf.duration - 2)), 0.01, () => S.audio.offset, (v) => { S.audio.offset = v; }, (v) => `${v.toFixed(2)} s`) : null,
      AU.buf ? fRange('Volumen', 0, 1, 0.05, () => S.audio.vol, (v) => { S.audio.vol = v; if (AU.gain) AU.gain.gain.value = v; }, (v) => `${Math.round(v * 100)}%`) : null),
  ];
}

function tabText() {
  const T = S.text, f = (label, key, max) => fText(label, () => T[key], (v) => { T[key] = v; }, max);
  return [
    grp('Textos en pantalla', true,
      h('div', { class: 'row' }, fToggle('Textos', () => T.on, (v) => { T.on = v; }), fToggle('Esquinas de visor', () => T.corners, (v) => { T.corners = v; }), fToggle('Guía de zonas seguras', () => T.safe, (v) => { T.safe = v; })),
      fSeg('Ver ahora', [['title', 'Título'], ['lower', 'Inferior'], ['end', 'Cierre'], ['none', 'Nada']], () => T.show, (v) => { T.show = v; }),
      hint('Al grabar, cada texto entra en las tomas que marca la receta. Ver ahora solo cambia lo que aparece con la escena quieta y en la foto.'),
      fSeg('Color del título', [['accent', 'Acento'], ['white', 'Blanco']], () => T.color, (v) => { T.color = v; }),
      h('div', { class: 'row' }, h('span', { class: 'lbl' }, 'Rellenar con'), btn('Estudio', () => { Object.assign(T, TEXT_PRESETS.estudio); renderTab(); dirty(); }, { sm: true, ground: true }), btn('Summit 2026', () => { Object.assign(T, TEXT_PRESETS.summit); renderTab(); dirty(); }, { sm: true, ground: true }))),
    grp('Título', true, f('Línea de arriba', 'kicker', 44), f('Título', 'title', 40)),
    grp('Tercio inferior', false, f('Etiqueta', 'lowerK', 28), f('Texto', 'lower', 44)),
    grp('Cierre', false, f('Línea 1', 'end1', 28), f('Línea 2', 'end2', 28), f('Línea 3', 'end3', 60), f('Aviso', 'sub', 48), f('Enlace o usuario', 'cta', 44)),
  ];
}

function tabExport() {
  const [W, H] = exportDims(), canRt = !!recorderMime() && !!EX.comp.captureStream, canFine = !!window.VideoEncoder;
  buildTimeline();
  const prog = h('div', { class: 'stack', hidden: !EX.busy || null },
    h('div', { class: 'progress' }, h('span', { id: 'exp-fill' })), h('span', { class: 'sgx-readout', id: 'exp-label' }, 'Preparando'),
    btn('Cancelar', cancelExport, { sm: true, ground: true }));
  EX.onProgress = (p, label) => { const f = $('exp-fill'), l = $('exp-label'); if (f) f.style.width = `${clamp(p, 0, 1) * 100}%`; if (l) l.textContent = label; };
  const isVideo = EX.blob && !EX.name.endsWith('.png');
  return [
    grp('Formato', true,
      fSeg('Resolución', [[1080, '1080 nativo'], [720, '720']], () => S.exp.res, (v) => { S.exp.res = v; renderTab(); }),
      fSeg('Cuadros por segundo', [[30, '30'], [60, '60']], () => S.exp.fps, (v) => { S.exp.fps = v; }),
      h('p', { class: 'sgx-readout' }, h('span', { class: 'sgx-readout__k' }, 'SALIDA'), `${W}×${H}`, h('span', { class: 'sgx-readout__k' }, 'DURACIÓN'), `${TL.dur.toFixed(1)} s`),
      hint('El lienzo se cambia arriba de la escena: 9:16 para Reels, TikTok y Stories; 4:5 y 1:1 para el feed; 16:9 para YouTube y decks.')),
    grp('Video', true,
      fSeg('Modo', [['fast', 'Rápido'], ['fine', 'Fino']], () => S.exp.mode, (v) => { S.exp.mode = v; }),
      hint(h('strong', {}, 'Rápido'), ' graba la toma mientras corre: tarda lo que dura el video y depende de que tu equipo sostenga los cuadros. ', h('strong', {}, 'Fino'), ' renderiza cuadro a cuadro con reloj propio: ningún cuadro se pierde aunque el equipo sea lento.'),
      !canRt && !canFine ? hint('Este navegador no puede grabar video. Abre el estudio en Chrome, Edge o Safari recientes.') : !canFine ? hint('Este navegador no tiene el modo Fino. Usa Rápido.') : !canRt ? hint('Este navegador no tiene el modo Rápido. Usa Fino.') : null,
      h('div', { class: 'row' }, btn('● Grabar video', () => runExport('video'), { glow: true, disabled: EX.busy || (!canRt && !canFine) })),
      prog),
    grp('En vivo', true,
      hint('Graba lo que haces en la escena, sin receta: camina, lanza emotes y mueve la cámara. Sale sin música y dura hasta ', String(FREE_MAX), ' s.'),
      h('div', { class: 'row' }, EX.free ? btn('■ Terminar', () => stopFree(false), { glow: true }) : btn('● Grabar en vivo', startFree, { sm: true, disabled: EX.busy || !canRt }),
        EX.free ? btn('Descartar', () => stopFree(true), { sm: true, ground: true }) : null)),
    grp('Foto', true,
      h('div', { class: 'row' }, btn('Foto PNG', () => runExport('png'), { sm: true, disabled: EX.busy }), fToggle('Sin fondo', () => S.exp.alpha, (v) => { S.exp.alpha = v; })),
      hint('Sin fondo deja solo al personaje y los props sobre transparencia, listo para un sticker o una lámina.')),
    EX.blob ? grp('Resultado', true,
      h('div', { class: 'result' }, isVideo ? h('video', { src: EX.url, controls: true, playsinline: true, loop: true }) : h('img', { src: EX.url, alt: 'Foto exportada', style: 'max-width:100%;max-height:46vh;display:block;border:1px solid var(--panel-line);background:repeating-conic-gradient(#222 0 25%, #333 0 50%) 0 0/20px 20px' })),
      h('p', { class: 'sgx-readout' }, EX.info, h('span', { class: 'sgx-readout__k' }, '·'), `${(EX.blob.size / 1048576).toFixed(1)} MB`),
      h('div', { class: 'row' }, btn('Guardar archivo', saveResult, { glow: true })),
      hint(EX.name)) : null,
  ];
}

/* ---------- Claude dirige la escena ----------
   Claude no toca la escena: devuelve un plan con valores de estas listas y la página lo aplica con las mismas
   funciones de los controles. El manual de producción vive en el servidor (server/manual/content.md). */
const AI = { ask: null, busy: false, text: '', said: '' };
const AI_FORMATIONS = ['arco', 'fila', 'circulo'];
async function aiInit() {
  try { AI.ask = window.claude?.use ? await window.claude.use('sample') : null; } catch { AI.ask = null; }
  if (AI.ask && tab === 'shots') renderTab();
}
function aiPrompt(req) {
  const opt = (o) => Object.entries(o).map(([k, v]) => `${k} (${v.label})`).join(', ');
  const now = { format: S.format, env: S.env.id, light: S.env.rig, accent: S.env.accent, look: S.char.look, clones: S.char.clones, formation: S.char.formation, recipe: S.recipe, bpm: S.bpm,
    text: { kicker: S.text.kicker, title: S.text.title, lowerK: S.text.lowerK, lower: S.text.lower, end1: S.text.end1, end2: S.text.end2, end3: S.text.end3, cta: S.text.cta }, props: S.props.map((p) => p.key) };
  return `You direct SGX Content Studio: one 3D character on a virtual set, recorded as a short vertical or horizontal video. The page applies the JSON you return. Return ONE JSON object.

SHAPE: {"say": "1-2 short sentences in the user's language (usually Spanish) about what you set up", "set": { …only the fields you change… }}
FIELDS of "set":
- "format": ${Object.keys(FORMATS).join(' | ')}
- "env": ${opt(ENVS)}
- "light": ${opt(RIGS)}
- "accent": "#hex" accent colour of the set and titles
- "look": ${LOOKS.map(([k, l]) => `${k} (${l})`).join(', ')}
- "clones": 0-8 copies of the character, "formation": ${AI_FORMATIONS.join(' | ')}
- "recipe": ${opt(RECIPES)} — the sequence of camera shots
- "bpm": 40-220 rhythm of the cuts
- "text": {"kicker","title","lowerK","lower","end1","end2","end3","cta"} — on-screen copy; title max 18 characters, the others max 48
- "props_add": [ids] from: ${PROP_LIB.map((x) => `${x.key} (${x.label})`).join(', ')} — at most 4, only when they help the idea
- "props_clear": true to remove the props already on the set

CURRENT STATE: ${JSON.stringify(now)}
You cannot import files, change the character model or export. If the request needs that, say so in "say" and set what you can.

REQUEST: ${req}`;
}
async function aiApply(plan) {
  const d = plan?.set && typeof plan.set === 'object' ? plan.set : {};
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : null);
  if (FORMATS[d.format]) S.format = d.format;
  if (ENVS[d.env]) S.env.id = d.env;
  if (RIGS[d.light]) S.env.rig = d.light;
  if (/^#[0-9a-f]{6}$/i.test(d.accent || '')) S.env.accent = d.accent.toUpperCase();
  if (LOOKS.some((l) => l[0] === d.look)) S.char.look = d.look;
  if (AI_FORMATIONS.includes(d.formation)) S.char.formation = d.formation;
  if (Number.isFinite(d.clones)) S.char.clones = clamp(d.clones | 0, 0, 8);
  if (Number.isFinite(d.bpm)) S.bpm = clamp(d.bpm, 40, 220);
  if (d.text && typeof d.text === 'object') for (const k of ['kicker', 'title', 'lowerK', 'lower', 'end1', 'end2', 'end3', 'cta']) { const v = str(d.text[k], k === 'title' ? 18 : 48); if (v != null) S.text[k] = v; }
  if (d.props_clear === true) S.props = [];
  if (RECIPES[d.recipe]) setRecipe(d.recipe);
  rebuildAll();
  for (const key of (Array.isArray(d.props_add) ? d.props_add : []).slice(0, 4)) { const lib = PROP_LIB.find((x) => x.key === key); if (lib) await addProp(lib.key, lib.label); }
  dirty();
}
async function aiSend() {
  const req = AI.text.trim();
  if (!req || AI.busy || !AI.ask) return;
  AI.busy = true; AI.said = ''; renderTab();
  try { const plan = await AI.ask.json(aiPrompt(req), { maxTokens: 1200 }); await aiApply(plan); AI.said = typeof plan?.say === 'string' ? plan.say.slice(0, 400) : 'Listo.'; AI.text = ''; }
  catch (e) { AI.said = e?.code === 'not_granted' ? 'Inicia sesión en el Studio para usar a Claude.' : `Claude no pudo armarlo${e?.message ? ': ' + String(e.message).slice(0, 160) : '.'} Tu escena quedó como estaba.`; }
  AI.busy = false; renderTab();
}
function aiPanel() {
  if (!AI.ask) return null;
  const id = nid('claude-pedido');
  return grp('Claude dirige', true,
    hint('Cuéntale la pieza y Claude elige entorno, luz, tomas y textos. Después ajustas lo que quieras abajo.'),
    h('div', { class: 'fld' }, h('label', { class: 'lbl', for: id }, 'Qué quieres grabar'),
      h('textarea', { id, class: 'inp', rows: 3, maxlength: 600, style: 'padding:var(--space-sm);min-height:84px;resize:vertical', placeholder: 'Ej.: presentación del personaje para Reels, look neón, con los pilares SGX detrás', oninput: (e) => { AI.text = e.target.value; } }, AI.text)),
    h('div', { class: 'row' }, btn(AI.busy ? 'Armando…' : 'Armar con Claude', aiSend, { disabled: AI.busy })),
    AI.said ? h('p', { class: 'hint', role: 'status' }, AI.said) : null);
}

const TAB_BUILD = { char: tabChar, scene: tabScene, shots: tabShots, text: tabText, export: tabExport };
function renderTabs() {
  const work = $('work'), folded = work.classList.contains('is-collapsed');
  $('tabs').replaceChildren(
    ...TABS.map(([id, label]) => h('button', { type: 'button', class: 'tab', role: 'tab', id: `tab-${id}`, 'aria-selected': String(tab === id), 'aria-controls': 'tabbody', onclick: () => { tab = id; work.classList.remove('is-collapsed'); renderTabs(); renderTab(); } }, label)),
    // Solo en teléfono: pliega el panel para ver la escena más grande.
    h('button', { type: 'button', class: 'tab tab--fold', 'aria-label': folded ? 'Mostrar el panel' : 'Plegar el panel', 'aria-expanded': String(!folded), onclick: () => { work.classList.toggle('is-collapsed'); renderTabs(); } }, folded ? '[+]' : '[-]'));
}
function renderTab() {
  const body = $('tabbody'), top = body.scrollTop;
  const open = [...body.querySelectorAll('details.sgx-panel')].map((d) => d.open);
  idSeen = new Map();
  body.setAttribute('role', 'tabpanel'); body.setAttribute('aria-labelledby', `tab-${tab}`);
  body.replaceChildren(...TAB_BUILD[tab]().filter(Boolean));
  if (body.dataset.tab === tab) { body.querySelectorAll('details.sgx-panel').forEach((d, i) => { if (open[i] != null) d.open = open[i]; }); body.scrollTop = top; }
  body.dataset.tab = tab;
}

function buildStageSegs() {
  $('seg-mode').replaceChildren(...fSeg('Control', [['orbit', 'Órbita'], ['walk', 'Caminar']], () => S.mode, (v) => { if (TL.on) tlStop(); setMode(v); }, 'sr').childNodes);
  $('seg-format').replaceChildren(...fSeg('Formato', Object.keys(FORMATS).map((k) => [k, k]), () => S.format, (v) => { S.format = v; layoutFrame(); if (tab === 'export') renderTab(); }, 'sr').childNodes);
}

/* ---------- Eventos globales ---------- */
$('btn-play').addEventListener('click', () => {
  if (EX.busy) return;
  if (TL.on && TL.paused) { TL.paused = false; audioStart(TL.t); syncTransport(); }
  else if (TL.on) tlStop(); else tlStart(true);
});
$('btn-rec').addEventListener('click', () => { if (EX.free) stopFree(false); else runExport('video'); });
// Barra de tiempo: tocar o arrastrar deja la toma en pausa en ese punto.
(() => {
  const bar = $('tl-bar');
  let drag = false;
  const at = (e) => { const r = bar.getBoundingClientRect(); tlSeek((e.clientX - r.left) / Math.max(1, r.width)); };
  bar.addEventListener('pointerdown', (e) => { drag = true; bar.setPointerCapture(e.pointerId); at(e); });
  bar.addEventListener('pointermove', (e) => { if (drag) at(e); });
  bar.addEventListener('pointerup', () => { drag = false; });
  bar.addEventListener('pointercancel', () => { drag = false; });
  bar.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowRight' ? 0.04 : e.key === 'ArrowLeft' ? -0.04 : 0;
    if (d) { e.preventDefault(); tlSeek((TL.on ? TL.t / Math.max(TL.dur, 0.01) : 0) + d); }
  });
})();
$('emotes').replaceChildren(...EMOTES.map(([id, l]) => btn(l, () => hero.emote(id), { sm: true })));

let dragDepth = 0;
frameEl.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; $('drop').hidden = false; });
frameEl.addEventListener('dragover', (e) => e.preventDefault());
frameEl.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('drop').hidden = true; } });
frameEl.addEventListener('drop', (e) => { e.preventDefault(); dragDepth = 0; $('drop').hidden = true; takeFile(e.dataTransfer?.files?.[0]); });
async function takeFile(f) {
  if (!f) return;
  if (/\.glb$/i.test(f.name)) onCharFile(f);
  else if (/^(image|video)\//.test(f.type)) { try { await setScreenFile(f); } catch { toast('No se pudo leer ese archivo.'); } renderTab(); }
  else if (/^audio\//.test(f.type)) { try { await loadAudioFile(f); } catch { toast('No se pudo leer ese audio.'); } renderTab(); }
  else toast('Suelta un .glb para el personaje, una imagen o video para las pantallas, o un audio para la música.');
}
window.__sgxIntake = (files) => takeFile([...files][0]);   // SGX Studio: recibe archivos de la biblioteca del proyecto

/* ---------- Arranque ---------- */
async function init() {
  await cloudInit();
  aiInit();
  applySnapshot(store.latest());
  if (!S.seq.length) S.seq = JSON.parse(JSON.stringify(RECIPES[S.recipe].segs));
  layoutFrame();
  setEnv(S.env.id, true);
  try {
    const src = S.char.src;
    if (src?.id) { try { await loadCharacterUrl('/_blob/' + src.id, src.name || 'Personaje'); } catch { S.char.src = null; } }
    else if (src?.sample === 'robot') await loadCharacterUrl(assetUrl('robot-demo.glb'), 'Robot demo');
    if (!S.char.src || S.char.src.sample === 'highbot') { await loadCharacterUrl(assetUrl('highbot.glb'), 'Highbot', dressHighbot); setCharHeight(1.95); }
  } catch {
    adoptModel(fallbackBot(), [], 'Robot SGX', 0);
    toast('No se pudo cargar el Highbot de muestra. Sube tu propio GLB para empezar.');
  }
  setEnv(S.env.id, true);
  setClones(S.char.clones);
  buildRefs();
  buildTimeline();
  frameHero();
  setMode('orbit');
  buildStageSegs();
  renderTabs();
  renderTab();
  syncTransport();
  idle();
  requestAnimationFrame(loop);
  loadFonts().then(() => { applyScreens(); if (S.char.ref) buildRefs(); });
}
init().catch((e) => { $('loading-log').textContent = `No se pudo iniciar el motor 3D: ${e?.message || e}`; });

// API para manejar el estudio desde la consola o un script (por ejemplo, para grabar en lote).
window.sgxStudio = {
  state: S, hero, actors, timeline: TL, result: () => EX, info: charInfo,
  setEnv, applyLook, setRecipe, setClones, setMode, loadCharacter, loadSample, addProp, loadAudio: loadAudioFile, setScreen: setScreenFile, audio: AU,
  play: tlStart, stop: tlStop, exportVideo: () => runExport('video'), exportPng: () => runExport('png'),
  refresh: rebuildAll, step: stepWorld, render: renderFrame, frame: frameHero,
  seek: tlSeek, startLive: startFree, stopLive: stopFree,
};
