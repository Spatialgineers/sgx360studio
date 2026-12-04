import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

/* =====================================================================
   SGX Content Studio
   Sube un GLB, ponlo en un entorno, pruébalo caminando y graba contenido.
   Todo el movimiento depende de un reloj propio (stepWorld), así el mismo
   código sirve para la vista en vivo y para el render cuadro a cuadro.
   ===================================================================== */

const MUXERS = {
  mp4: 'https://cdn.jsdelivr.net/npm/mp4-muxer@5.2.2/build/mp4-muxer.mjs',
  webm: 'https://cdn.jsdelivr.net/npm/webm-muxer@5.1.4/build/webm-muxer.mjs',
};

// Modelos incluidos. En un hosting normal salen de la carpeta assets/; al publicar como artifact,
// build.py pone aquí la dirección que le dio la plataforma a cada archivo.
const ASSET_URLS = /*__ASSETS__*/{};
const assetUrl = (name) => ASSET_URLS[name] || `assets/${name}`;

const PILLARS = [
  ['SGX.Story', '#32527B'], ['SGX.Showcase', '#00DDFF'], ['SGX.Spark', '#B87000'],
  ['SGX.Stage', '#FDCC0D'], ['SGX.System', '#888888'], ['SGX.Synthesize', '#FFFFFF'],
];
const NAVY = '#05080F';

const FORMATS = {
  '9:16': { w: 1080, h: 1920, label: '9:16' },
  '4:5': { w: 1080, h: 1350, label: '4:5' },
  '1:1': { w: 1080, h: 1080, label: '1:1' },
  '16:9': { w: 1920, h: 1080, label: '16:9' },
};

// Los mismos looks del Character Sheet Studio (sgxsystem), con sus colores por defecto.
const LOOKS = [
  ['orig', 'Final'], ['cine', 'Cine'], ['toon', 'Toon'], ['clay', 'Clay'], ['chrome', 'Cromo'],
  ['holo', 'Holo'], ['blue', 'Blueprint'], ['line', 'Línea'], ['wirep', 'Wireframe'],
];
const LOOK_COLORS = {
  clay: '#CFC8BF', chrome: '#FFFFFF', holo: '#00DDFF', blue: '#32527B', blueLine: '#FFFFFF',
  lineFill: '#FBFAF7', lineStroke: '#1A1A1A', wire: '#32527B', toonLine: '#050505',
};
const NOTONE = ['toon', 'holo', 'blue', 'line', 'wirep'];

const ROLES = [
  ['idle', 'Reposo', /idle|breath|stand|rest|espera|reposo/i],
  ['walk', 'Caminar', /walk|camin|andar/i],
  ['run', 'Correr', /run|sprint|jog|corr/i],
  ['wave', 'Saludo', /wave|hello|salud|greet|hola/i],
  ['dance', 'Baile', /danc|bail/i],
  ['jump', 'Salto', /jump|salt|hop/i],
];

/* ---------- Estado (todo lo que se guarda en un preset) ---------- */
const S = {
  format: '9:16',
  mode: 'orbit',
  lite: false,
  char: { height: 0, yaw: 0, look: 'orig', clip: '', rate: 1, roles: {}, clones: 0, formation: 'arco', life: true, ref: false },
  env: { id: 'estudio', accent: '#FDCC0D', bg: '#D9D9D9', flat: false, rig: 'estudio', lightAz: 35, lightInt: 1, bloom: 0.25, fog: 0.5 },
  props: [],
  recipe: 'presentacion',
  seq: [],
  bpm: 117, punch: true, loop: false,
  audio: { offset: 0, vol: 0.85 },
  text: {
    on: true, show: 'title', color: 'accent', corners: false, safe: false,
    kicker: 'SGX CONTENT STUDIO', title: 'HIGHBOT',
    lowerK: 'PERSONAJE', lower: 'Listo para producción',
    end1: 'SPATIALGINEERS', end2: '', end3: 'Ingeniando imaginación, construyendo realidades.', sub: '', cta: '@spatialgineers',
  },
  exp: { res: 1080, fps: 30, mode: 'fast', alpha: false },
};

/* ---------- Utilidades ---------- */
const $ = (id) => document.getElementById(id);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const lerp = (a, b, k) => a + (b - a) * k;
const lerp3 = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const even = (n) => Math.round(n / 2) * 2;
const fmtInt = (n) => Math.round(n).toLocaleString('es-PR');
const rad = THREE.MathUtils.degToRad;
const asMats = (m) => (Array.isArray(m) ? m : [m]);

/** Crea un elemento. Los textos entran como nodos de texto, nunca como HTML. */
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

let toastTimer = 0;
function toast(msg, ms = 4600) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

function softwareGl() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch { return true; }
}
// Sin GPU real, el modo ligero arranca activo: sin sombras, sin bloom y a menor resolución de vista.
const SOFT = softwareGl();

// SGX Studio: la escena vive en el proyecto abierto (Firestore + Storage). localStorage queda como copia local por proyecto.
const HUBP = (window.__SGX_HUB__ && window.__SGX_HUB__.project) || null;
const CLOUD = { doc: null, files: null, data: null, timer: 0, warned: false };
async function cloudInit() {
  try {
    const c = window.claude; if (!HUBP || !c) return;
    const [db, files] = await Promise.all([c.use('db'), c.use('assets')]); if (!db || !files) return;
    CLOUD.doc = db.doc('data/scene'); CLOUD.files = files;
    const snap = await CLOUD.doc.get(); if (snap.exists) CLOUD.data = snap.data();
  } catch (e) { console.warn('proyecto', e); }
}
const store = {
  key: (k) => 'sgx-cs:' + (HUBP && k === 'state' ? HUBP.id + ':' : '') + k,          // los presets son de la persona, no del proyecto
  get(k) { try { return JSON.parse(localStorage.getItem(store.key(k)) || 'null'); } catch { return null; } },
  set(k, v) {
    if (k === 'state') v = { ...v, _at: Date.now() };
    try { localStorage.setItem(store.key(k), JSON.stringify(v)); } catch { /* sin almacenamiento: la app sigue igual */ }
    if (k !== 'state' || !CLOUD.doc) return;
    clearTimeout(CLOUD.timer);
    CLOUD.timer = setTimeout(() => CLOUD.doc.set({ v: 1, updatedAt: v._at, state: v }).then(() => { CLOUD.warned = false; }).catch((e) => {
      console.warn('guardar en el proyecto', e); if (!CLOUD.warned) { CLOUD.warned = true; toast('No se pudo guardar en el proyecto. Tu escena sigue en este navegador.'); }
    }), 2000);
  },
  /** La copia más nueva entre este navegador y el proyecto. */
  latest() { const local = store.get('state'); const remote = CLOUD.data?.state; return remote && (!local || (CLOUD.data.updatedAt || 0) > (local._at || 0)) ? remote : local; },
};
