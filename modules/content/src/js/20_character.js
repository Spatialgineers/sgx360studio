/* =====================================================================
   Personaje: carga de GLB, animaciones, looks, emotes, clones y revisión
   ===================================================================== */
const draco = new DRACOLoader().setDecoderPath('/vendor/draco/');
const gltfLoader = new GLTFLoader().setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);

const ORIG = new WeakMap(); // malla -> material original
const toonGrad = (() => {
  const t = new THREE.DataTexture(new Uint8Array([70, 70, 70, 255, 150, 150, 150, 255, 215, 215, 215, 255, 255, 255, 255, 255]), 4, 1, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
  return t;
})();

/* ---------- Emotes de cuerpo completo (los del Summit, al tempo del proyecto) ---------- */
const EMOTES = [['hop', 'Salto'], ['bounce', 'Rebote'], ['spin', 'Giro'], ['dance', 'Baile']];
const arc = (u, hgt) => (u > 0 && u < 1 ? 4 * hgt * u * (1 - u) : 0);
function emoteLength(kind, B) { return { hop: 0.62, bounce: B * 4, spin: B * 2, dance: B * 8 }[kind]; }
/** Pose de un emote `t` segundos después de empezar; null cuando terminó. Alturas para un personaje de 1,95 m. */
function emotePose(kind, t, B) {
  const len = emoteLength(kind, B);
  if (t < 0 || t >= len) return null;
  if (kind === 'hop') {
    const u = t / len;
    const sy = u < 0.12 ? 1 - u * 0.9 : u > 0.9 ? 1 - (1 - u) * 0.9 : 1 + arc(u, 0.06);
    return { y: arc((u - 0.08) / 0.84, 0.55), ry: 0, sy };
  }
  if (kind === 'bounce') { const u = (t % B) / B; return { y: arc(u / 0.8, 0.12), ry: 0, sy: u > 0.85 ? 0.95 : 1 }; }
  if (kind === 'spin') { const u = t / len; return { y: arc(u, 0.18), ry: ease(u) * Math.PI * 2, sy: 1 }; }
  const beat = Math.floor(t / B), u = (t % B) / B;
  const spin = beat >= 4 && beat < 6 ? ease((t - 4 * B) / (2 * B)) * Math.PI * 2 : 0;
  const sway = beat >= 6 ? Math.sin(u * Math.PI) * 0.35 * (beat % 2 ? -1 : 1) : 0;
  return { y: arc(u / 0.8, beat >= 4 && beat < 6 ? 0.2 : 0.12), ry: spin + sway, sy: u > 0.85 ? 0.95 : 1 };
}

class Actor {
  constructor() {
    this.root = new THREE.Group();  // posición y rumbo en el mundo
    this.rig = new THREE.Group();   // emotes y vida procedural
    this.fit = new THREE.Group();   // escala y centrado del modelo
    this.root.add(this.rig); this.rig.add(this.fit);
    this.model = null; this.mixer = null; this.actions = {}; this.clips = [];
    this.cur = null; this.once = null; this.extras = [];
    this.h = 1.75; this.r = 0.4; this.time = Math.random() * 20; this.phase = Math.random() * 6;
    this.loco = 0; this.em = null; this.queue = [];
  }
  setModel(model, clips) {
    this.clearExtras();
    this.fit.clear();
    this.model = model; this.clips = clips || [];
    this.fit.add(model);
    this.mixer = new THREE.AnimationMixer(model);
    this.actions = {};
    for (const c of this.clips) this.actions[c.name] = this.mixer.clipAction(c);
    this.cur = null; this.once = null;
    this.mixer.addEventListener('finished', (e) => {
      if (this.once && e.action === this.once) { const a = this.once; this.once = null; a.fadeOut(0.25); this.syncLoop(true); }
    });
    model.traverse((o) => {
      if (!o.isMesh) return;
      // Un GLB con materiales sin luz puede venir sin normales; los looks con luz las necesitan.
      if (!o.geometry.getAttribute('normal')) o.geometry.computeVertexNormals();
      ORIG.set(o, o.material); o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
    });
  }
  clearExtras() { for (const e of this.extras) { e.parent?.remove(e); e.material?.dispose?.(); } this.extras = []; }
  /** Clip en bucle que toca según el movimiento y los roles asignados. */
  wantedLoop() {
    const r = S.char.roles;
    if (this.loco > 0.8 && this.actions[r.run]) return r.run;
    if (this.loco > 0.05) return this.actions[r.walk] ? r.walk : this.actions[r.run] ? r.run : this.restClip();
    return this.restClip();
  }
  restClip() { return this.actions[S.char.clip] ? S.char.clip : this.actions[S.char.roles.idle] ? S.char.roles.idle : ''; }
  syncLoop(force) {
    const name = this.wantedLoop(), next = name ? this.actions[name] : null;
    if (next === this.cur && !force) return;
    if (this.cur && this.cur !== next) this.cur.fadeOut(0.25);
    if (next && !this.once) { next.reset().setLoop(THREE.LoopRepeat, Infinity).fadeIn(0.25).play(); }
    this.cur = next;
  }
  playOnce(name) {
    const a = this.actions[name];
    if (!a) return false;
    if (this.cur) this.cur.fadeOut(0.2);
    a.reset().setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.fadeIn(0.2).play();
    this.once = a;
    return true;
  }
  emote(kind, delay = 0) { this.queue.push({ at: this.time + delay, kind }); }
  update(dt) {
    this.time += dt;
    if (this.mixer) { this.syncLoop(false); this.mixer.update(dt * S.char.rate); }
    for (let i = this.queue.length - 1; i >= 0; i--) if (this.time >= this.queue[i].at) { this.em = this.queue[i]; this.queue.splice(i, 1); }
    let y = 0, ry = 0, sy = 1;
    if (this.em) {
      const e = emotePose(this.em.kind, this.time - this.em.at, 60 / S.bpm);
      if (e) ({ y, ry, sy } = e); else this.em = null;
    }
    // Vida procedural: solo donde el GLB no trae un clip para ese estado.
    let bob = 0, sway = 0, lean = 0;
    const r = S.char.roles, moving = this.loco > 0.05;
    if (moving && !this.actions[r.walk] && !this.actions[r.run]) {
      const ph = this.time * (7 + 4 * this.loco);
      bob = Math.abs(Math.sin(ph)) * 0.035 * this.h; sway = Math.sin(ph) * 0.045; lean = 0.07 * this.loco;
    } else if (!moving && S.char.life && !this.restClip() && !this.once) {
      bob = (Math.sin(this.time * 1.7 + this.phase) * 0.5 + 0.5) * 0.012 * this.h;
      sway = Math.sin(this.time * 0.9 + this.phase) * 0.008;
    }
    this.rig.position.y = y * (this.h / 1.95) + bob;
    this.rig.rotation.set(lean, ry, sway);
    this.rig.scale.set(1, sy, 1);
  }
}

const hero = new Actor();
scene.add(hero.root);
let clones = [];
const actors = () => [hero, ...clones];
const charInfo = { name: 'Highbot', bytes: 0, metrics: null, rawH: 1, box: null };

/* ---------- Revisión técnica ---------- */
function measureModel(model, clips, bytes) {
  let tris = 0, verts = 0, meshes = 0, skinned = 0, morphs = 0, maxTex = 0;
  const mats = new Set(), texs = new Set(), bones = new Set();
  model.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    const g = o.geometry, pos = g.getAttribute('position');
    if (pos) { verts += pos.count; tris += (g.index ? g.index.count : pos.count) / 3; }
    if (o.isSkinnedMesh) { skinned++; o.skeleton?.bones.forEach((b) => bones.add(b)); }
    if (o.morphTargetInfluences?.length) morphs += o.morphTargetInfluences.length;
    for (const m of asMats(o.material)) {
      mats.add(m);
      for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap']) {
        const t = m[k];
        if (t && !texs.has(t)) { texs.add(t); maxTex = Math.max(maxTex, t.image?.width || 0, t.image?.height || 0); }
      }
    }
  });
  return { tris: Math.round(tris), verts, meshes, skinned, morphs, mats: mats.size, texs: texs.size, maxTex, bones: bones.size, clips: clips.length, bytes };
}

/** Lista de comprobaciones: nivel ok / warn / alert, valor y qué hacer si falla. */
function reviewModel() {
  const m = charInfo.metrics;
  if (!m) return [];
  const out = [], add = (level, k, v, note) => out.push({ level, k, v, note });
  const hgt = charInfo.rawH;
  add(hgt < 0.3 || hgt > 3.5 ? 'warn' : 'ok', 'Altura real', `${hgt.toFixed(2)} m`, hgt < 0.3 || hgt > 3.5 ? 'glTF usa metros. Revisa la escala de exportación; aquí se ajustó para la escena.' : '');
  add(charInfo.offFloor ? 'warn' : 'ok', 'Origen en los pies', charInfo.offFloor ? 'Desplazado' : 'Correcto', charInfo.offFloor ? 'El origen no está en el suelo del modelo. Aquí se corrigió, pero un motor de juego lo pondrá flotando o enterrado.' : '');
  add(m.tris > 300000 ? 'alert' : m.tris > 100000 ? 'warn' : 'ok', 'Triángulos', fmtInt(m.tris), m.tris > 100000 ? 'Pesado para web y móvil. Meta: menos de 100,000.' : '');
  add(m.meshes > 80 ? 'alert' : m.meshes > 30 ? 'warn' : 'ok', 'Mallas (draw calls)', String(m.meshes), m.meshes > 30 ? 'Une mallas que comparten material para bajar los draw calls.' : '');
  add(m.mats > 12 ? 'warn' : 'ok', 'Materiales', String(m.mats), m.mats > 12 ? 'Muchos materiales. Considera un atlas.' : '');
  add(m.maxTex > 4096 ? 'alert' : m.maxTex > 2048 ? 'warn' : 'ok', 'Texturas', m.texs ? `${m.texs} · máx ${m.maxTex}px` : 'Sin texturas', m.maxTex > 2048 ? 'Para web, 2048 px suele bastar.' : '');
  add(m.bones > 120 ? 'warn' : 'ok', 'Huesos', m.bones ? String(m.bones) : 'Sin rig', m.bones > 120 ? 'Más de 120 huesos puede fallar en móviles.' : '');
  add(m.clips ? 'ok' : 'warn', 'Animaciones', m.clips ? `${m.clips} clips` : 'Ninguna', m.clips ? '' : 'El GLB no trae clips. El estudio usa movimiento procedural y emotes.');
  if (m.bytes) add(m.bytes > 25e6 ? 'alert' : m.bytes > 10e6 ? 'warn' : 'ok', 'Peso del archivo', `${(m.bytes / 1048576).toFixed(1)} MB`, m.bytes > 10e6 ? 'Comprime con Draco o Meshopt y texturas WebP/KTX2.' : '');
  return out;
}

/* ---------- Carga ---------- */
function stripHelpers(model) {
  const rm = [];
  model.traverse((o) => { if (o.isLight || o.isCamera) rm.push(o); });
  rm.forEach((o) => o.parent?.remove(o));
}

/** Caja del modelo en su propio espacio (sin padres), en la pose de reposo. */
function measureBox(model) {
  const parent = model.parent;
  if (parent) parent.remove(model);
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  if (parent) parent.add(model);
  return box;
}

function fitActor(actor, targetH) {
  const box = actor.box, size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const k = targetH / Math.max(size.y, 1e-4);
  actor.fit.scale.setScalar(k);
  actor.fit.position.set(-c.x * k, -box.min.y * k, -c.z * k);
  actor.h = targetH;
  actor.r = Math.max(0.15, (Math.max(size.x, size.z) * k) / 2);
}

function disposeModel(model) {
  model?.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry?.dispose();
    for (const m of asMats(ORIG.get(o) || o.material)) {
      for (const v of Object.values(m)) if (v && v.isTexture) v.dispose();
      m.dispose();
    }
  });
}

/** Adopta un modelo ya cargado como personaje principal. */
function adoptModel(model, clips, name, bytes) {
  stripHelpers(model);
  // Cada clip necesita un nombre propio: los vacíos o repetidos se renombran.
  const seen = new Set();
  clips.forEach((c, i) => { let n = c.name || `Clip ${i + 1}`; while (seen.has(n)) n += ' (2)'; seen.add(n); c.name = n; });
  setClones(0, true);
  const old = hero.model;
  const m0 = measureBox(model);
  hero.setModel(model, clips);
  hero.box = m0;
  if (old && old !== model) disposeModel(old);
  const rawH = Math.max(m0.max.y - m0.min.y, 1e-4);
  charInfo.name = name; charInfo.bytes = bytes;
  charInfo.rawH = rawH;
  charInfo.offFloor = Math.abs(m0.min.y) > rawH * 0.03;
  // Dentro de un rango creíble se respeta el tamaño real; fuera de él se normaliza a 1,75 m.
  S.char.height = rawH >= 0.4 && rawH <= 3 ? +rawH.toFixed(2) : 1.75;
  fitActor(hero, S.char.height);
  charInfo.metrics = measureModel(model, clips, bytes);
  // Roles por nombre de clip
  S.char.roles = {}; S.char.clip = '';
  for (const [id, , rx] of ROLES) S.char.roles[id] = (clips.find((c) => rx.test(c.name)) || {}).name || '';
  if (!S.char.roles.idle && clips.length === 1) S.char.roles.idle = clips[0].name;
  applyLook();
  setClones(S.char.clones, true);
  $('ro-tris').textContent = fmtInt(charInfo.metrics.tris);
  return charInfo.metrics;
}

async function loadCharacter(buf, name, bytes) {
  const gltf = await gltfLoader.parseAsync(buf, '');
  return adoptModel(gltf.scene || gltf.scenes[0], gltf.animations || [], name, bytes);
}

/** Robot de respaldo hecho con primitivas, por si no se puede leer ningún archivo. */
function fallbackBot() {
  const g = new THREE.Group();
  const body = M.std('#fdcc0d', 0.35, 0.45), dark = M.std('#1a1a1a', 0.3, 0.75), visor = new THREE.MeshStandardMaterial({ color: 0x00ddff, emissive: 0x00ddff, emissiveIntensity: 1.1, roughness: 0.15 });
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
  add(new THREE.CapsuleGeometry(0.28, 0.48, 8, 24), body, 0, 1.0, 0);
  add(new THREE.SphereGeometry(0.3, 28, 20), dark, 0, 1.66, 0);
  add(new THREE.BoxGeometry(0.42, 0.12, 0.08), visor, 0, 1.68, 0.27);
  for (const s of [-1, 1]) { add(new THREE.CapsuleGeometry(0.065, 0.44, 6, 14), body, s * 0.44, 0.96, 0); add(new THREE.CapsuleGeometry(0.085, 0.38, 6, 14), dark, s * 0.15, 0.36, 0); }
  return g;
}

async function loadCharacterUrl(url, name, dress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`No se pudo leer ${url}`);
  const buf = await res.arrayBuffer();
  const gltf = await gltfLoader.parseAsync(buf, '');
  const model = gltf.scene || gltf.scenes[0];
  if (dress) dress(model);
  return adoptModel(model, gltf.animations || [], name, buf.byteLength);
}

/* El GLB del Highbot llega sin colores y con todas las variantes de párpados y bocas a la vez:
   la app del Summit lo viste según el pase de cada Creador. Aquí se viste con el esquema clásico. */
const HB_GROUP = {
  body: 'shell', 'body up': 'shell', head: 'shell', 'head decor': 'shell', 'ears and whiskers': 'shell', arm: 'shell', leg: 'shell',
  'head decor accent': 'trim', 'body decor': 'trim', 'shoe decor': 'trim', 'gear front': 'trim', 'gear back': 'trim',
  neck: 'joints', 'shoulder left': 'joints', 'shoulder right': 'joints', 'hip joint left': 'joints', 'hip joint right': 'joints', pelvis: 'joints', hand: 'joints',
  mask: 'mask', nose: 'mask', iris: 'iris', pupil: 'pupil', shoe: 'shoes',
};
function dressHighbot(model) {
  const base = (n) => n.toLowerCase().replace(/_\d+$/, '').replace(/[_\s]+/g, ' ').trim().replace(/ \d+$/, '');
  const chain = (o) => { const out = []; for (let p = o; p; p = p.parent) out.push(base(p.name || '')); return out; };
  const metal = (color) => new THREE.MeshPhysicalMaterial({ color, metalness: 0.5, roughness: 0.26, clearcoat: 0.7, clearcoatRoughness: 0.18 });
  const mats = {
    shell: metal('#FDCC0D'), trim: metal('#1A1A1A'), joints: metal('#1A1A1A'), mask: metal('#050505'), shoes: metal('#FDCC0D'),
    iris: new THREE.MeshStandardMaterial({ color: '#00DDFF', emissive: '#00DDFF', emissiveIntensity: 1.4, roughness: 0.3 }),
    pupil: new THREE.MeshBasicMaterial({ color: '#050505' }),
  };
  const lids = [];
  model.traverse((m) => {
    if (!m.isMesh) return;
    const names = chain(m), lidAt = names.indexOf('eyelid variants');
    if (lidAt > 0) { m.material = mats.shell; lids.push([names[lidAt - 1], m]); return; }
    if (names.indexOf('mouth variants') > 0 || names.includes('plane for logo or pillars')) { m.visible = false; return; }
    const g = names.slice(0, 2).map((n) => HB_GROUP[n]).find(Boolean);
    m.material = mats[g || 'joints'];
  });
  const want = lids.some(([v]) => v === 'high') ? 'high' : lids[0]?.[0];
  for (const [v, m] of lids) m.visible = v === want;
  // Las piezas ocultas se quitan para que no cuenten en la revisión ni en la caja del modelo.
  const gone = [];
  model.traverse((m) => { if (m.isMesh && !m.visible) gone.push(m); });
  gone.forEach((m) => { m.parent?.remove(m); m.geometry?.dispose(); });
}

function setCharHeight(hgt) {
  S.char.height = hgt;
  for (const a of actors()) if (a.model) fitActor(a, hgt);
  layoutClones();
}

/* ---------- Looks ---------- */
function outlineMat(thick, color) {
  const mat = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vec3 sgxNormal = normal;
      #ifdef USE_SKINNING
        mat4 sgxSkin = skinWeight.x * boneMatX + skinWeight.y * boneMatY + skinWeight.z * boneMatZ + skinWeight.w * boneMatW;
        sgxNormal = (bindMatrixInverse * sgxSkin * bindMatrix * vec4(sgxNormal, 0.0)).xyz;
      #endif
      vec4 sgxClip = projectionMatrix * modelViewMatrix * vec4(sgxNormal, 0.0);
      float sgxLen = length(sgxClip.xy);
      if (sgxLen > 1e-6) {
        vec2 sgxDir = sgxClip.xy / sgxLen;
        sgxDir.x *= projectionMatrix[0][0] / projectionMatrix[1][1];
        gl_Position.xy += sgxDir * ${(thick * 2).toFixed(5)} * gl_Position.w;
      }`);
  };
  return mat;
}

/** Copia de un material con más reflejo del estudio de luz (look Cine). */
function cineMat(m) {
  const c = m.clone();
  if (c.isMeshStandardMaterial) { c.envMap = ENVMAP; c.envMapIntensity = 1.6; }
  return c;
}

function lookMaterial(look, mesh) {
  const orig = ORIG.get(mesh), m0 = asMats(orig)[0];
  const base = m0?.color ? m0.color.clone() : new THREE.Color(0x888888);
  const flat = !!m0?.flatShading;
  switch (look) {
    case 'cine': return asMats(orig).length > 1
      ? asMats(orig).map(cineMat) : cineMat(orig);
    case 'toon': return new THREE.MeshToonMaterial({ color: base, map: m0?.map || null, vertexColors: !!(m0?.vertexColors && mesh.geometry.getAttribute('color')), gradientMap: toonGrad });
    case 'clay': return new THREE.MeshStandardMaterial({ color: LOOK_COLORS.clay, roughness: 0.94, metalness: 0, envMap: ENVMAP, envMapIntensity: 0.3, flatShading: flat });
    case 'chrome': return new THREE.MeshStandardMaterial({ color: LOOK_COLORS.chrome, roughness: 0.09, metalness: 0.98, envMap: ENVMAP, envMapIntensity: 1.7, flatShading: flat });
    case 'holo': return new THREE.MeshBasicMaterial({ color: LOOK_COLORS.holo, transparent: true, opacity: 0.16, depthWrite: false });
    case 'blue': return new THREE.MeshBasicMaterial({ color: LOOK_COLORS.blue });
    case 'line': case 'wirep': return new THREE.MeshBasicMaterial({ color: LOOK_COLORS.lineFill, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    default: return orig;
  }
}

function twinMesh(actor, mesh, mat) {
  const t = mesh.isSkinnedMesh ? new THREE.SkinnedMesh(mesh.geometry, mat) : new THREE.Mesh(mesh.geometry, mat);
  if (mesh.isSkinnedMesh) t.bind(mesh.skeleton, mesh.bindMatrix);
  if (mesh.morphTargetInfluences) { t.morphTargetInfluences = mesh.morphTargetInfluences; t.morphTargetDictionary = mesh.morphTargetDictionary; }
  t.frustumCulled = false;
  mesh.add(t);
  actor.extras.push(t);
}

function applyLookTo(actor, look) {
  actor.clearExtras();
  if (!actor.model) return;
  const meshes = [];
  actor.model.traverse((o) => { if (o.isMesh && ORIG.has(o)) meshes.push(o); });
  const tris = charInfo.metrics?.tris || 9000;
  const fade = Math.max(0.22, Math.min(1, Math.sqrt(9000 / Math.max(1, tris))));
  const wire = (color, opacity) => new THREE.MeshBasicMaterial({ color, wireframe: true, transparent: true, opacity });
  for (const m of meshes) {
    m.material = lookMaterial(look, m);
    if (look === 'toon') twinMesh(actor, m, outlineMat(0.0045, LOOK_COLORS.toonLine));
    if (look === 'holo') { const w = wire(LOOK_COLORS.holo, 0.6 * fade); w.color.multiplyScalar(2.2); twinMesh(actor, m, w); }
    if (look === 'blue') twinMesh(actor, m, wire(LOOK_COLORS.blueLine, 0.55 * Math.max(fade, 0.4)));
    if (look === 'wirep') twinMesh(actor, m, wire(LOOK_COLORS.wire, 0.72 * Math.max(fade, 0.4)));
    if (look === 'line') twinMesh(actor, m, outlineMat(0.0035, LOOK_COLORS.lineStroke));
    m.castShadow = look !== 'holo';
  }
}

function applyLook(look = S.char.look) {
  S.char.look = look;
  for (const a of actors()) applyLookTo(a, look);
  lookExposure = look === 'cine' ? 1.16 : 1;
  syncTone();
}
/** Los looks planos (toon, blueprint, línea) van sin tone mapping, pero solo sobre el ciclorama: en un entorno con luces lo quemarían. */
function syncTone() {
  renderer.toneMapping = NOTONE.includes(S.char.look) && S.env.id === 'ciclorama' ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  applyRig();
}

/* ---------- Clones (para probar al personaje en grupo) ---------- */
function setClones(n, quiet) {
  for (const c of clones) { c.clearExtras(); scene.remove(c.root); }
  clones = [];
  if (!quiet) S.char.clones = n;
  if (!hero.model || n <= 0) return;
  applyLookTo(hero, 'orig'); // se clona con los materiales originales
  for (let i = 0; i < n; i++) {
    const a = new Actor();
    const copy = SkeletonUtils.clone(hero.model);
    a.setModel(copy, hero.clips);
    a.box = hero.box;
    fitActor(a, hero.h);
    a.mixer.setTime(Math.random() * 3);
    scene.add(a.root);
    clones.push(a);
  }
  applyLook();
  layoutClones();
}

function layoutClones() {
  const n = clones.length;
  if (!n) return;
  const P = hero.root.position, psi = hero.root.rotation.y, hh = hero.h, f = S.char.formation;
  const place = (a, lx, lz, yaw) => {
    const x = P.x + lx * Math.cos(psi) + lz * Math.sin(psi), z = P.z - lx * Math.sin(psi) + lz * Math.cos(psi);
    const p = clampToWalk(x, z, a.r);
    a.root.position.set(p[0], P.y, p[1]);
    a.root.rotation.y = yaw;
  };
  if (f === 'fila') {
    const sp = Math.max(hero.r * 2.3, hh * 0.62);
    clones.forEach((a, i) => { const side = i % 2 ? -1 : 1, k = Math.floor(i / 2) + 1; place(a, side * k * sp, 0, psi); });
  } else if (f === 'circulo') {
    const N = n + 1, R = Math.max(hh * 1.15, (N * hero.r * 2.4) / (2 * Math.PI) + hh * 0.5);
    clones.forEach((a, i) => {
      const ang = ((i + 1) / N) * Math.PI * 2;
      const lx = Math.sin(ang) * R, lz = R - Math.cos(ang) * R;
      place(a, lx, lz, psi - ang);
    });
  } else {
    const R = Math.max(hh * 1.25, n * hero.r * 1.5), spread = Math.min(1.25, 0.42 * n);
    clones.forEach((a, i) => {
      const ang = n === 1 ? 0.5 : lerp(-spread, spread, i / (n - 1));
      place(a, Math.sin(ang) * R, -Math.cos(ang) * R * 0.85 - hh * 0.25, psi);
    });
  }
}
