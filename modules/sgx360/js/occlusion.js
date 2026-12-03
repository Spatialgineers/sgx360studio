import { srcF } from './timeline.js';
// People & object occlusion (the FOOH Lab feature, adapted to the sphere): real people and objects of the 360 video pass in
// FRONT of the layers that live in the scene (pins, 3D models, screens, text pinned to a place).
//  · People: YOLOX finds them in six gravity-aligned perspective views around the camera; EfficientSAM cuts each silhouette
//    (both Apache-2.0, run on TF.js/WebGL with onnx-lite). Each person also gets a distance from where its feet touch the
//    floor (camera height ÷ tan of the angle below the horizon), so a layer placed close to you stays in front of people
//    walking behind it.
//  · Objects: drag a box around a column, a tree, a car… EfficientSAM cuts it; "fixed" for a tripod shot, or followed
//    through the clip with the camera's own rotation (the stabilization analysis) as the prediction.
// Mattes live in the SOURCE equirect of each video (so they stay right whatever you do to the stabilization or framing):
// sparse patches per sampled source frame, blitted into one RG texture per active clip (R = coverage, G = distance code).
// Every overlay material samples it through the clip's own output -> source matrix, exactly like the compositor samples
// the video, so the preview, the reframed views and the export agree.
import * as THREE from 'three';
import { Input, ALL_FORMATS, CanvasSink } from 'mediabunny';
import { onnxLoad } from './onnxlite.js';
import { sourceFor } from './analyze.js';
import { qapply, qconj, vnorm, cross, dot, D2R, R2D } from './plan.js';

export const MW = 2048, MH = 1024, MAXD = 50;            // matte grid (source equirect) · distance code 0..253 -> 0..50 m
const UNKNOWN = 255;

// ---------------------------------------------------------------- shader side
export function occUniforms() {
  const blank = new THREE.DataTexture(new Uint8Array([0, UNKNOWN]), 1, 1, THREE.RGFormat); blank.needsUpdate = true;
  return { tOccA: { value: blank }, tOccB: { value: blank }, mOccA: { value: new THREE.Matrix3() }, mOccB: { value: new THREE.Matrix3() }, uOccS: { value: new THREE.Vector4(0, 0, 0, 0) }, blank };
}
const OCC_FRAG = `
uniform sampler2D tOccA, tOccB; uniform mat3 mOccA, mOccB; uniform vec4 uOccS; uniform vec2 uOccL; varying vec3 vOccW;
float sgxOcc1(sampler2D t, mat3 M, vec3 d){ vec3 s = M * d; float lon = atan(s.x, s.z), lat = asin(clamp(s.y, -1.0, 1.0));
  vec2 m = texture2D(t, vec2(lon / 6.2831853 + 0.5, lat / 3.14159265 + 0.5)).rg;
  if (m.r < 0.004) return 0.0;
  if (uOccL.y <= 0.0 || m.g > 0.99) return m.r;
  return m.r * smoothstep(-0.35, 0.35, uOccL.y - m.g * (255.0 / 253.0) * ${MAXD.toFixed(1)}); }
float sgxOcc(){ if (uOccS.w < 0.5 || uOccL.x < 0.5) return 0.0; vec3 w = normalize(vOccW); vec3 d = vec3(w.x, w.y, -w.z);
  float a = uOccS.x > 0.5 ? sgxOcc1(tOccA, mOccA, d) : 0.0; float b = uOccS.y > 0.5 ? sgxOcc1(tOccB, mOccB, d) : 0.0;
  return clamp(mix(a, b, uOccS.z), 0.0, 1.0); }
`;
const OCC_VERT_HEAD = 'varying vec3 vOccW;\n';
const OCC_VERT_TAIL = '\n  vOccW = (inverse(viewMatrix) * (inverse(projectionMatrix) * gl_Position)).xyz - cameraPosition;\n';
const insertBeforeLastBrace = (src, code) => { const i = src.lastIndexOf('}'); return src.slice(0, i) + code + src.slice(i); };
// make one material fade where a person / object of the video is in front of it
export function patchMaterial(m, ou, layerU) {
  if (!m || m.userData.sgxOcc) return; m.userData.sgxOcc = true;
  const premul = m.premultipliedAlpha || (m.blending === THREE.CustomBlending && m.blendSrc === THREE.OneFactor);
  if (!m.transparent) m.transparent = true;
  const prev = m.onBeforeCompile, own = m.hasOwnProperty('customProgramCacheKey') ? m.customProgramCacheKey : null;
  const prevKey = own ? own.call(m) : (prev ? String(prev) : '');            // keep programs with different hooks apart
  m.onBeforeCompile = function (sh, r) {
    if (prev) prev.call(this, sh, r);
    Object.assign(sh.uniforms, { tOccA: ou.tOccA, tOccB: ou.tOccB, mOccA: ou.mOccA, mOccB: ou.mOccB, uOccS: ou.uOccS, uOccL: layerU });
    sh.vertexShader = OCC_VERT_HEAD + insertBeforeLastBrace(sh.vertexShader, OCC_VERT_TAIL);
    sh.fragmentShader = OCC_FRAG + insertBeforeLastBrace(sh.fragmentShader, premul ? '\n  gl_FragColor *= 1.0 - sgxOcc();\n' : '\n  gl_FragColor.a *= 1.0 - sgxOcc();\n');
  };
  m.customProgramCacheKey = () => prevKey + '|occ' + (premul ? 'p' : 'a');
  m.needsUpdate = true;
}
export function patchObject(root, ou, layerU) { root.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) patchMaterial(m, ou, layerU); }); }
// auto: layers pinned to the scene (world / tracked point) go behind real people; titles fixed to the output stay on top
export function layerOccluded(L) { const v = L.props?.occlude; if (v === true || v === 'on') return true; if (v === false || v === 'off') return false; const md = L.anchor?.mode; return md === 'world' || md === 'track'; }

// "show mask": cyan where the video covers the layers (drawn behind every layer)
export function maskViewMesh(ou) {
  const L = { value: new THREE.Vector2(1, 0) };
  const mat = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, side: THREE.BackSide,
    uniforms: { tOccA: ou.tOccA, tOccB: ou.tOccB, mOccA: ou.mOccA, mOccB: ou.mOccB, uOccS: ou.uOccS, uOccL: L },
    vertexShader: OCC_VERT_HEAD + 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);' + OCC_VERT_TAIL + '}',
    fragmentShader: OCC_FRAG + 'void main(){ float o = sgxOcc(); gl_FragColor = vec4(0.0, 0.87, 1.0, 0.5 * o); }' });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(60, 64, 32), mat); mesh.renderOrder = -1000; mesh.frustumCulled = false; mesh.userData.maskView = true;
  return mesh;
}

// ---------------------------------------------------------------- matte data (per video)
// store: {rev, people: Map<srcFrame, Patch[]>, peopleKeys: sorted frames, step, objects: {id: {fixed: Patch[] | null, frames: Map, keys}}}
// Patch: {x, y, w, h, d (distance code, 255 = unknown), a: Uint8Array(w*h)}
export function newStore() { return { rev: 1, people: new Map(), peopleKeys: [], step: 5, objects: {}, count: 0 }; }
export const storeHas = (st) => !!st && (st.people.size > 0 || Object.keys(st.objects).length > 0);
function keysOf(map) { return [...map.keys()].sort((a, b) => a - b); }
function bracket(keys, f, maxGap) {                                         // the sampled frames around f (+ blend weight)
  if (!keys.length) return null;
  let lo = 0, hi = keys.length - 1;
  if (f <= keys[0]) return f >= keys[0] - maxGap ? [keys[0], keys[0], 0] : null;
  if (f >= keys[hi]) return f <= keys[hi] + maxGap ? [keys[hi], keys[hi], 0] : null;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (keys[mid] <= f) lo = mid; else hi = mid; }
  const a = keys[lo], b = keys[hi]; if (b - a > maxGap * 2.5) { if (f - a <= maxGap) return [a, a, 0]; if (b - f <= maxGap) return [b, b, 0]; return null; }
  return [a, b, (f - a) / Math.max(1, b - a)];
}
function blit(buf, P, wt, add) {
  const s = Math.round(wt * 256);
  for (let j = 0; j < P.h; j++) {
    const y = P.y + j; if (y < 0 || y >= MH) continue;
    for (let i = 0; i < P.w; i++) {
      const x = (((P.x + i) % MW) + MW) % MW, q = (y * MW + x) * 2, a = P.a[j * P.w + i];
      if (P.d < buf[q + 1]) buf[q + 1] = P.d;                              // distance over the whole patch rect (clean bilinear edges)
      if (!a) continue;
      const v = (a * s) >> 8;
      if (add) buf[q] = Math.min(255, buf[q] + v); else if (v > buf[q]) buf[q] = v;
    }
  }
}
// one texture per active clip slot; rebuilt only when the frame (or the data) changes
export class MatteTex {
  constructor() { this.buf = new Uint8Array(MW * MH * 2); this.clear(); this.tex = new THREE.DataTexture(this.buf, MW, MH, THREE.RGFormat, THREE.UnsignedByteType); this.tex.wrapS = THREE.RepeatWrapping; this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter; this.tex.generateMipmaps = false; this.tex.needsUpdate = true; this.key = ''; this.dirty = []; }
  clear() { for (let i = 1; i < this.buf.length; i += 2) this.buf[i] = UNKNOWN; for (let i = 0; i < this.buf.length; i += 2) this.buf[i] = 0; }
  wipe() { for (const P of this.dirty) for (let j = 0; j < P.h; j++) { const y = P.y + j; if (y < 0 || y >= MH) continue; for (let i = 0; i < P.w; i++) { const q = (y * MW + ((((P.x + i) % MW) + MW) % MW)) * 2; this.buf[q] = 0; this.buf[q + 1] = UNKNOWN; } } this.dirty = []; }
  // settings: {people: bool, objects: [{id, on, dist_m}]}; returns false when nothing covers this frame
  update(st, f, settings) {
    const objs = (settings?.objects || []).filter((o) => o.on !== false && st.objects[o.id]);
    const key = `${st.rev}:${f}:${settings?.people !== false ? 1 : 0}:${objs.map((o) => o.id + '@' + (o.dist_m || 0)).join(',')}`;
    if (key === this.key) return this.any;
    this.key = key; this.wipe(); let any = false;
    const put = (P, wt, add) => { blit(this.buf, P, wt, add); this.dirty.push(P); any = true; };
    if (settings?.people !== false && st.people.size) {
      const br = bracket(st.peopleKeys, f, st.step);
      if (br) { const [a, b, w] = br; for (const P of st.people.get(a)) put(P, a === b ? 1 : 1 - w, false); if (a !== b && w > 0) for (const P of st.people.get(b)) put(P, w, true); }
    }
    for (const o of objs) {
      const D = st.objects[o.id]; const d = o.dist_m > 0 ? distCode(o.dist_m) : UNKNOWN; let list = null;
      if (D.fixed) list = D.fixed;
      else { const br = bracket(D.keys, f, D.step || 5); if (br) list = D.frames.get(br[2] < 0.5 ? br[0] : br[1]); }
      if (list) for (const P of list) put({ ...P, d }, 1, false);
    }
    this.any = any; this.tex.needsUpdate = true; return any;
  }
}
const distCode = (m) => Math.max(0, Math.min(253, Math.round(m / MAXD * 253)));

// set the overlay uniforms for output frame k. act/tr as in the compositor; storeOf(mediaKey) -> store; cfgOf(mediaKey) -> settings
export function setOcclusion(ou, act, tr, k, storeOf, settingsOf, slots, on = true) {
  ou.uOccS.value.set(0, 0, 0, 0);
  if (!on || !act.length) return false;
  const one = (c, slot, T, M) => {
    if (!c || c.cfg.kind === 'title') return 0;
    const st = storeOf(c.cfg.analysis); if (!storeHas(st)) return 0;
    const f = Math.max(0, Math.min(c.plan.n - 1, Math.round(srcF(c, k))));
    if (!slot.update(st, f, settingsOf(c.cfg.analysis))) return 0;
    ou[T].value = slot.tex; ou[M].value.set(...c.plan.M(f)); return 1;
  };
  let A = act[0], B = null, w = 0;
  if (act[1] && tr) { B = act[1]; const p = Math.min(1, Math.max(0, tr.p)); w = p * p * (3 - 2 * p); } else if (act[1]) A = act[1];
  const a = one(A, slots[0], 'tOccA', 'mOccA'), b = B ? one(B, slots[1], 'tOccB', 'mOccB') : 0;
  ou.uOccS.value.set(a, b, B ? w : 0, a || b ? 1 : 0);                      // mix(A, B, w): a clip without mattes fades the other's out
  return !!(a || b);
}

// ---------------------------------------------------------------- (de)serialization: JSON head + alpha bytes, gzip, base64 text
export async function packStore(st) {
  const head = { v: 1, mw: MW, mh: MH, step: st.step, count: st.count, people: [], objects: {} }; const parts = []; let off = 0;
  const enc = (list) => list.map((P) => { parts.push(P.a); const r = [P.x, P.y, P.w, P.h, P.d, off]; off += P.a.length; return r; });
  for (const f of st.peopleKeys) head.people.push([f, enc(st.people.get(f))]);
  for (const [id, D] of Object.entries(st.objects)) head.objects[id] = D.fixed ? { fixed: enc(D.fixed) } : { step: D.step, frames: D.keys.map((f) => [f, enc(D.frames.get(f))]) };
  const hj = new TextEncoder().encode(JSON.stringify(head)); const len = new Uint8Array(4); new DataView(len.buffer).setUint32(0, hj.length, true);
  const raw = new Blob([len, hj, ...parts]);
  const gz = await new Response(raw.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  let s = ''; const u8 = new Uint8Array(gz); for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return new Blob([btoa(s)], { type: 'text/plain' });
}
export async function unpackStore(text) {
  const bin = atob(String(text).trim()); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const raw = new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const hl = new DataView(raw.buffer).getUint32(0, true); const head = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + hl))); const base = 4 + hl;
  const dec = (list) => list.map(([x, y, w, h, d, o]) => ({ x, y, w, h, d, a: raw.slice(base + o, base + o + w * h) }));
  const st = newStore(); st.step = head.step || 5; st.count = head.count || 0;
  for (const [f, list] of head.people) st.people.set(f, dec(list)); st.peopleKeys = keysOf(st.people);
  for (const [id, D] of Object.entries(head.objects || {})) { if (D.fixed) st.objects[id] = { fixed: dec(D.fixed) }; else { const m = new Map(D.frames.map(([f, l]) => [f, dec(l)])); st.objects[id] = { frames: m, keys: keysOf(m), step: D.step }; } }
  return st;
}

// ---------------------------------------------------------------- models
const PEOPLE = { det: null, enc: null, dec: null, loading: null, samOk: true };
function loadScript(src) { return new Promise((res, rej) => { if ([...document.scripts].some((s) => s.src === src)) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('No se pudo cargar ' + src)); document.head.append(s); }); }
const TFJS_URL = () => window.TFJS_LOCAL || 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js';
export async function loadModels(base, onStep, { sam = true } = {}) {
  if (PEOPLE.det && (!sam || PEOPLE.enc || !PEOPLE.samOk)) return PEOPLE;
  if (PEOPLE.loading) { await PEOPLE.loading; if (!sam || PEOPLE.enc || !PEOPLE.samOk) return PEOPLE; }
  PEOPLE.loading = (async () => {
    onStep && onStep('Cargando el detector de personas…');
    if (!window.tf) await loadScript(TFJS_URL());
    const tf = window.tf, want = window.SGX_TF_BACKEND || 'webgl'; if (tf.getBackend() !== want) { try { await tf.setBackend(want); } catch (e) { /* cpu fallback */ } } await tf.ready();
    if (!PEOPLE.det) PEOPLE.det = await onnxLoad(base, 'yolox', (p) => onStep && onStep(`Cargando el detector… ${Math.round(p * 100)}%`));
    if (sam && !PEOPLE.enc) {
      try {
        PEOPLE.enc = await onnxLoad(base, 'sam_enc', (p) => onStep && onStep(`Cargando el recorte de siluetas… ${Math.round(p * 50)}%`));
        PEOPLE.dec = await onnxLoad(base, 'sam_dec', (p) => onStep && onStep(`Cargando el recorte de siluetas… ${50 + Math.round(p * 50)}%`));
      } catch (e) { console.warn('sam', e); PEOPLE.samOk = false; PEOPLE.enc = PEOPLE.dec = null; }
    }
    return PEOPLE;
  })();
  try { return await PEOPLE.loading; } catch (e) { PEOPLE.loading = null; throw e; } finally { PEOPLE.loading = null; }
}

// ---------------------------------------------------------------- geometry: gnomonic views of an equirect frame
// view: {c, r, u, t (tan half fov), N} in SOURCE (camera) space, SPEC convention (x right, y up, z ahead)
function makeView(c, upC, fovDeg, N) { c = vnorm(c); let r = cross(upC, c); if (Math.hypot(...r) < 1e-4) r = cross([0, 0, 1], c); r = vnorm(r); const u = cross(c, r); return { c, r, u, t: Math.tan(fovDeg * D2R / 2), N }; }
const viewDirAt = (V, px, py) => { const x = (2 * (px + 0.5) / V.N - 1) * V.t, y = (1 - 2 * (py + 0.5) / V.N) * V.t; return vnorm([V.c[0] + x * V.r[0] + y * V.u[0], V.c[1] + x * V.r[1] + y * V.u[1], V.c[2] + x * V.r[2] + y * V.u[2]]); };
const viewPx = (V, d) => { const z = dot(d, V.c); if (z <= 1e-4) return null; const x = dot(d, V.r) / z, y = dot(d, V.u) / z; return [(x / V.t + 1) / 2 * V.N - 0.5, (1 - y / V.t) / 2 * V.N - 0.5]; };
function renderView(src, V) {                                               // src: {data, w, h} RGBA equirect (top row = up)
  const N = V.N, out = new Uint8ClampedArray(N * N * 4), { data, w, h } = src;
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const d = viewDirAt(V, px, py); const lon = Math.atan2(d[0], d[2]), lat = Math.asin(Math.max(-1, Math.min(1, d[1])));
    const sx = (lon / (2 * Math.PI) + 0.5) * w - 0.5, sy = (0.5 - lat / Math.PI) * h - 0.5;
    const x0 = Math.floor(sx), y0 = Math.max(0, Math.min(h - 2, Math.floor(sy))), fx = sx - x0, fy = Math.max(0, Math.min(1, sy - y0));
    const xa = ((x0 % w) + w) % w, xb = (xa + 1) % w, o = (py * N + px) * 4;
    const i00 = (y0 * w + xa) * 4, i01 = (y0 * w + xb) * 4, i10 = ((y0 + 1) * w + xa) * 4, i11 = ((y0 + 1) * w + xb) * 4;
    for (let k = 0; k < 3; k++) out[o + k] = (data[i00 + k] * (1 - fx) + data[i01 + k] * fx) * (1 - fy) + (data[i10 + k] * (1 - fx) + data[i11 + k] * fx) * fy;
    out[o + 3] = 255;
  }
  return new ImageData(out, N, N);
}

export const _geo = { makeView, viewDirAt, viewPx, renderView, ringViews };   // for tests
// ---------------------------------------------------------------- detection + cut-out
const YX = (() => { const g = [], s = []; for (const st of [8, 16, 32]) { const n = 640 / st; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { g.push(x, y); s.push(st); } } return { g, s }; })();
async function yolox(img, minScore) {                                       // person boxes in img px [x0,y0,x1,y1]
  const tf = window.tf, N = img.width, sc = 640 / N;
  const x = tf.tidy(() => tf.transpose(tf.reverse(tf.image.resizeBilinear(tf.browser.fromPixels(img), [640, 640], false, true), -1), [2, 0, 1]).expandDims(0));   // BGR, NCHW, 0..255
  const [y] = PEOPLE.det.run({ images: x }); x.dispose(); const D = await y.data(); y.dispose();
  const out = [];
  for (let i = 0; i < 8400; i++) {
    const o = i * 85, s = D[o + 4] * D[o + 5]; if (s < minScore) continue;
    const st = YX.s[i], cx = (D[o] + YX.g[i * 2]) * st, cy = (D[o + 1] + YX.g[i * 2 + 1]) * st, w = Math.exp(D[o + 2]) * st, h = Math.exp(D[o + 3]) * st;
    out.push({ b: [(cx - w / 2) / sc, (cy - h / 2) / sc, (cx + w / 2) / sc, (cy + h / 2) / sc], s });
  }
  return nms(out);
}
function nms(list, thr = 0.5) {
  list.sort((a, b) => b.s - a.s); const area = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]), keep = [];
  for (const c of list) {
    if (keep.every((k) => { const x1 = Math.max(c.b[0], k.b[0]), y1 = Math.max(c.b[1], k.b[1]), x2 = Math.min(c.b[2], k.b[2]), y2 = Math.min(c.b[3], k.b[3]); const I = Math.max(0, x2 - x1) * Math.max(0, y2 - y1); return I / (area(c.b) + area(k.b) - I + 1e-6) < thr && I / (Math.min(area(c.b), area(k.b)) + 1e-6) < 0.85; })) keep.push(c);
    if (keep.length >= 60) break;
  }
  return keep;
}
async function samEmbed(img) {
  const tf = window.tf; if (!PEOPLE.samOk || !PEOPLE.enc) return null;
  try { const x = tf.tidy(() => tf.transpose(tf.image.resizeBilinear(tf.browser.fromPixels(img).toFloat(), [1024, 1024], false, true).div(255), [2, 0, 1]).expandDims(0)); const [e] = PEOPLE.enc.run({ batched_images: x }); x.dispose(); return e; }
  catch (e) { console.warn('sam enc', e); PEOPLE.samOk = false; return null; }
}
async function samMask(emb, b, N) {                                         // box in view px -> 256x256 logits (or null)
  const tf = window.tf, k = 1024 / N;
  try {
    const pts = tf.tensor([b[0] * k, b[1] * k, b[2] * k, b[3] * k, 0, 0, 0, 0, 0, 0, 0, 0], [1, 1, 6, 2]);
    const [mk, iou] = PEOPLE.dec.run({ [PEOPLE.dec.j.inputs[0]]: emb, batched_point_coords: pts }); pts.dispose();
    const io = await iou.data(); let best = 0; for (let q = 1; q < 3; q++) if (io[q] > io[best]) best = q;
    const sl = tf.tidy(() => mk.slice([0, best, 0, 0], [1, 1, 256, 256])); const m = new Float32Array(await sl.data()); sl.dispose(); mk.dispose(); iou.dispose();
    return Number.isFinite(m[0]) ? { m, score: io[best] } : null;
  } catch (e) { console.warn('sam dec', e); return null; }
}
function silhouette(u, v) { const hx = (u - 0.5) / 0.2, hy = (v - 0.1) / 0.1; if (hx * hx + hy * hy < 1) return 1; if (v < 0.17 || v > 1) return 0; const half = v < 0.55 ? 0.42 : 0.3; return Math.abs(u - 0.5) < half ? 1 : 0; }
// a cut-out in view V (box b in view px, mask from SAM or a soft silhouette) -> patch in the source-equirect matte grid
function patchFrom(V, b, mask, d, pad = 0.06, shape = 'person') {
  const bw = b[2] - b[0], bh = b[3] - b[1], B = [b[0] - bw * pad, b[1] - bh * pad, b[2] + bw * pad, b[3] + bh * (shape === 'person' ? 0.02 : pad)];
  const pts = []; for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push([B[0] + (B[2] - B[0]) * t, B[1]], [B[0] + (B[2] - B[0]) * t, B[3]], [B[0], B[1] + (B[3] - B[1]) * t], [B[2], B[1] + (B[3] - B[1]) * t]); }
  const c = viewDirAt(V, (B[0] + B[2]) / 2, (B[1] + B[3]) / 2); const lonC = Math.atan2(c[0], c[2]) * R2D;
  let lo0 = 1e9, lo1 = -1e9, la0 = 1e9, la1 = -1e9;
  for (const [px, py] of pts) { const q = viewDirAt(V, px, py); let lon = Math.atan2(q[0], q[2]) * R2D; while (lon - lonC > 180) lon -= 360; while (lon - lonC < -180) lon += 360; const lat = Math.asin(Math.max(-1, Math.min(1, q[1]))) * R2D; lo0 = Math.min(lo0, lon); lo1 = Math.max(lo1, lon); la0 = Math.min(la0, lat); la1 = Math.max(la1, lat); }
  if (V.c && dot([0, 1, 0], c) > 0.98) { lo0 = -180; lo1 = 180; }                                        // over a pole: the whole ring
  const x0 = Math.floor((lo0 / 360 + 0.5) * MW) - 1, x1 = Math.ceil((lo1 / 360 + 0.5) * MW) + 1;
  const y0 = Math.max(0, Math.floor((la0 / 180 + 0.5) * MH) - 1), y1 = Math.min(MH - 1, Math.ceil((la1 / 180 + 0.5) * MH) + 1);
  const w = Math.min(MW, x1 - x0 + 1), h = y1 - y0 + 1; if (w < 1 || h < 1) return null;
  const a = new Uint8Array(w * h); let n = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const lon = ((x0 + i + 0.5) / MW - 0.5) * 2 * Math.PI, lat = ((y0 + j + 0.5) / MH - 0.5) * Math.PI;
    const p = viewPx(V, [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)]); if (!p) continue;
    const [px, py] = p; if (px < B[0] || px > B[2] || py < B[1] || py > B[3]) continue;
    let al;
    if (mask) {
      const mx = (px + 0.5) / V.N * 256 - 0.5, my = (py + 0.5) / V.N * 256 - 0.5, ix = Math.max(0, Math.min(254, Math.floor(mx))), iy = Math.max(0, Math.min(254, Math.floor(my))), ax = Math.min(1, Math.max(0, mx - ix)), ay = Math.min(1, Math.max(0, my - iy)), m = mask;
      const v = (m[iy * 256 + ix] * (1 - ax) + m[iy * 256 + ix + 1] * ax) * (1 - ay) + (m[(iy + 1) * 256 + ix] * (1 - ax) + m[(iy + 1) * 256 + ix + 1] * ax) * ay;
      al = Math.min(1, Math.max(0, (v + 1.5) / 3));
    } else al = shape === 'person' ? silhouette((px - b[0]) / bw, (py - b[1]) / bh) * 0.9 : 1;
    if (al <= 0.02) continue; a[j * w + i] = Math.round(al * 255); n++;
  }
  return n ? { x: ((x0 % MW) + MW) % MW, y: y0, w, h, d, a } : null;
}

// frames of a video: decoded at the timestamps asked for, in order (Mediabunny), as RGBA ImageData-like {data, w, h}
export async function frameReader(media, sfps, maxW = 3840) {
  const input = new Input({ formats: ALL_FORMATS, source: sourceFor(media) }); const track = await input.getPrimaryVideoTrack(); if (!track) throw new Error('el video no tiene imagen');
  const t00 = await track.getFirstTimestamp().catch(() => 0); const W = Math.min(track.displayWidth, maxW), H = Math.round(W / 2);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d', { willReadFrequently: true });
  return {
    W, H,
    async *frames(list) {
      const sink = new CanvasSink(track, { width: W, height: H, fit: 'fill', poolSize: 2 });
      const it = sink.canvasesAtTimestamps(list.map((f) => t00 + f / sfps + 0.25 / sfps));
      let i = 0; for await (const r of it) { const f = list[i++]; if (!r) continue; g.drawImage(r.canvas, 0, 0, W, H); const id = g.getImageData(0, 0, W, H); yield { f, src: { data: id.data, w: W, h: H } }; }
    },
  };
}

// world-aligned views around the camera at source frame f: six at the horizon (people) looking 15° down
function ringViews(an, f, fov = 100, N = 1024) {
  const Q = an.quat[f], shot = (an.shots || []).find((s) => f >= s.start && f < s.end) || {}; const up = vnorm(shot.up || [0, 1, 0]);
  const upC = qapply(Q, up); let f0 = vnorm(cross(cross(up, [0, 0, 1]), up)); if (!Number.isFinite(f0[0]) || Math.hypot(...f0) < 0.5) f0 = vnorm(cross(cross(up, [1, 0, 0]), up));
  const views = [];
  for (let i = 0; i < 6; i++) {
    const yaw = i * 60 * D2R, ca = Math.cos(yaw), sa = Math.sin(yaw), side = cross(up, f0);
    const h = vnorm([f0[0] * ca + side[0] * sa, f0[1] * ca + side[1] * sa, f0[2] * ca + side[2] * sa]); const p = -15 * D2R;
    const w = vnorm([h[0] * Math.cos(p) + up[0] * Math.sin(p), h[1] * Math.cos(p) + up[1] * Math.sin(p), h[2] * Math.cos(p) + up[2] * Math.sin(p)]);
    views.push(makeView(qapply(Q, w), upC, fov, N));
  }
  return { views, upC, up, Q };
}
function feetDistance(an, f, upW, V, b, camH) {
  const d = viewDirAt(V, (b[0] + b[2]) / 2, Math.min(b[3], V.N - 1)); const w = qapply(qconj(an.quat[f]), d);
  const el = Math.asin(Math.max(-1, Math.min(1, dot(w, upW)))); if (el > -3 * D2R) return UNKNOWN;
  return distCode(Math.min(MAXD, Math.max(0.3, camH / Math.tan(-el))));
}
const touches = (b, N, m = 0.015) => b[0] < N * m || b[2] > N * (1 - m) || b[1] < N * m || b[3] > N * (1 - m);

// people in one source frame -> patches
async function peopleInFrame(src, an, f, camH, { minScore = 0.35 } = {}) {
  const { views, up } = ringViews(an, f); const out = [];
  const sector = 30 * D2R; let extra = 0;
  for (const V of views) {
    const img = renderView(src, V); const boxes = (await yolox(img, minScore)).filter((x) => x.b[3] - x.b[1] > V.N * 0.012);
    const mine = boxes.filter((x) => { const c = viewDirAt(V, (x.b[0] + x.b[2]) / 2, (x.b[1] + x.b[3]) / 2); return Math.abs(Math.atan2(dot(c, V.r), dot(c, V.c))) <= sector; });
    if (!mine.length) continue;
    const inside = mine.filter((x) => !touches(x.b, V.N)), edge = mine.filter((x) => touches(x.b, V.N));
    const cut = async (VV, im, list) => {
      const emb = list.some((x) => x.b[3] - x.b[1] >= VV.N * 0.028) ? await samEmbed(im) : null;
      for (const x of list) {
        const d = feetDistance(an, f, up, VV, x.b, camH);
        const M = emb && x.b[3] - x.b[1] >= VV.N * 0.028 ? await samMask(emb, x.b, VV.N) : null;
        const P = patchFrom(VV, x.b, M?.m || null, d); if (P) out.push(P);
      }
      if (emb) emb.dispose();
    };
    await cut(V, img, inside);
    for (const x of edge) {                                                  // close to the camera: a view centred on that person
      if (extra >= 4) { await cut(V, img, [x]); continue; } extra++;
      const c = viewDirAt(V, (x.b[0] + x.b[2]) / 2, (x.b[1] + x.b[3]) / 2); const VV = makeView(c, V.u, 120, V.N); const im2 = renderView(src, VV);
      const b2 = (await yolox(im2, minScore - 0.05)).map((y) => ({ ...y, dc: Math.hypot((y.b[0] + y.b[2]) / 2 - VV.N / 2, (y.b[1] + y.b[3]) / 2 - VV.N / 2) })).sort((p, q) => p.dc - q.dc)[0];
      await cut(VV, im2, [b2 && b2.dc < VV.N * 0.2 ? b2 : { b: (() => { const p0 = viewPx(VV, viewDirAt(V, x.b[0], x.b[1])), p1 = viewPx(VV, viewDirAt(V, x.b[2], x.b[3])); return p0 && p1 ? [p0[0], p0[1], p1[0], p1[1]] : [VV.N * 0.3, VV.N * 0.2, VV.N * 0.7, VV.N * 0.95]; })() }]);
    }
  }
  return out;
}

export const _ml = { yolox: (...a) => yolox(...a), samEmbed: (...a) => samEmbed(...a), samMask: (...a) => samMask(...a), peopleInFrame: (...a) => peopleInFrame(...a), patchFrom: (...a) => patchFrom(...a) };   // for tests
// detect people over source frames [f0, f1) every `step` frames; merges into `st` (replacing that range). onProgress(x, msg)
export async function detectPeople({ media, an, f0, f1, rate = 6, camH = 1.6, base, st = newStore(), onProgress = () => {}, signal }) {
  await loadModels(base, (m) => onProgress(0, m));
  const sfps = an.source?.fps || 30, step = Math.max(1, Math.round(sfps / rate)); const list = []; for (let f = f0; f < f1; f += step) list.push(Math.min(an.quat.length - 1, f));
  if (list[list.length - 1] !== f1 - 1 && f1 - 1 > list[list.length - 1] + step / 2) list.push(f1 - 1);
  const rd = await frameReader(media, sfps); const t0 = performance.now(); let i = 0, most = 0;
  for (const k of [...st.people.keys()]) if (k >= f0 - step && k < f1 + step) st.people.delete(k);
  for await (const { f, src } of rd.frames(list)) {
    if (signal?.aborted) throw new DOMException('cancelado', 'AbortError');
    const P = await peopleInFrame(src, an, f, camH); st.people.set(f, P); most = Math.max(most, P.length); i++;
    const el = (performance.now() - t0) / 1000, left = Math.round((list.length - i) * el / i);
    onProgress(i / list.length, `cuadro ${i} de ${list.length} · ${P.length} persona${P.length === 1 ? '' : 's'} · quedan ~${left >= 60 ? Math.round(left / 60) + ' min' : left + ' s'}`);
    await new Promise((r) => setTimeout(r, 0));
  }
  st.peopleKeys = keysOf(st.people); st.step = step; st.count = Math.max(st.count || 0, most); st.rev++;
  return st;
}

// cut ONE object: corners = 4+ source-space directions around it (from the box you dragged) at source frame f
export async function cutObject({ media, an, f, corners, id, base, st = newStore(), track = false, f0 = 0, f1 = an.quat.length, rate = 6, onProgress = () => {}, signal }) {
  await loadModels(base, (m) => onProgress(0, m), { sam: true }); if (!PEOPLE.enc) throw new Error('el recorte no está disponible en este navegador');
  const sfps = an.source?.fps || 30, rd = await frameReader(media, sfps);
  const shot = (an.shots || []).find((s) => f >= s.start && f < s.end) || {}; const up = vnorm(shot.up || [0, 1, 0]);
  const viewFor = (fr, c, ang) => makeView(c, qapply(an.quat[fr], up), Math.min(130, Math.max(24, ang * 1.7)), 1024);
  const angOf = (cs, c) => 2 * Math.max(...cs.map((d) => Math.acos(Math.max(-1, Math.min(1, dot(d, c)))))) * R2D;
  let c = vnorm(corners.reduce((s, d) => [s[0] + d[0], s[1] + d[1], s[2] + d[2]], [0, 0, 0])); let ang = angOf(corners, c);
  const one = async (fr, src, cDir, angDeg, boxDirs) => {
    const V = viewFor(fr, cDir, angDeg); const img = renderView(src, V);
    const px = boxDirs.map((d) => viewPx(V, d)).filter(Boolean); if (px.length < 2) return null;
    const b = [Math.min(...px.map((p) => p[0])), Math.min(...px.map((p) => p[1])), Math.max(...px.map((p) => p[0])), Math.max(...px.map((p) => p[1]))].map((v) => Math.max(0, Math.min(V.N - 1, v)));
    const emb = await samEmbed(img); if (!emb) return null; const M = await samMask(emb, b, V.N); emb.dispose(); if (!M) return null;
    const P = patchFrom(V, b, M.m, UNKNOWN, 0.04, 'object'); if (!P) return null;
    // follow-up prediction: the cut's bounding directions in this view
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, n = 0; for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) if (M.m[j * 256 + i] > 0) { n++; x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j); }
    if (!n) return null; const s = V.N / 256;
    const bd = [[x0 * s, y0 * s], [x1 * s, y0 * s], [x0 * s, y1 * s], [x1 * s, y1 * s]].map(([a, bb]) => viewDirAt(V, a, bb));
    return { P, area: n, dirs: bd, c: viewDirAt(V, (x0 + x1) / 2 * s, (y0 + y1) / 2 * s) };
  };
  const first = await (async () => { for await (const { f: fr, src } of rd.frames([f])) return one(fr, src, c, ang, corners); return null; })();
  if (!first) throw new Error('no se pudo recortar: prueba un recuadro más ajustado al objeto');
  if (!track) { st.objects[id] = { fixed: [first.P] }; st.rev++; return { st, n: 1 }; }
  // follow it: forward then backward from the frame you cut, predicting with the camera's rotation
  const step = Math.max(1, Math.round(sfps / rate)); const frames = new Map([[f, [first.P]]]);
  const run = async (list) => {
    let prev = first, pf = f, i = 0;
    for await (const { f: fr, src } of rd.frames(list)) {
      if (signal?.aborted) throw new DOMException('cancelado', 'AbortError');
      const rot = (d) => qapply(an.quat[fr], qapply(qconj(an.quat[pf]), d));
      const dirs = prev.dirs.map(rot), cc = rot(prev.c); const r = await one(fr, src, cc, angOf(dirs, cc), dirs);
      i++; onProgress(i / list.length, `siguiendo el objeto · cuadro ${i} de ${list.length}`);
      if (!r || r.area < prev.area * 0.3 || r.area > prev.area * 3) break;            // lost it: stop here
      frames.set(fr, [r.P]); prev = r; pf = fr; await new Promise((res) => setTimeout(res, 0));
    }
  };
  const fwd = []; for (let x = f + step; x < f1; x += step) fwd.push(x); const back = []; for (let x = f - step; x >= f0; x -= step) back.push(x);
  if (fwd.length) await run(fwd); onProgress(0.5, 'siguiendo el objeto hacia atrás…');
  if (back.length) { const rd2 = await frameReader(media, sfps); const it = rd2.frames.bind(rd2); let prev = first, pf = f, i = 0;
    for (const fr of back) {                                                           // backwards: one decode per frame (seek)
      if (signal?.aborted) throw new DOMException('cancelado', 'AbortError');
      let src = null; for await (const x of it([fr])) src = x.src; if (!src) break;
      const rot = (d) => qapply(an.quat[fr], qapply(qconj(an.quat[pf]), d)); const dirs = prev.dirs.map(rot), cc = rot(prev.c); const r = await one(fr, src, cc, angOf(dirs, cc), dirs);
      i++; onProgress(0.5 + 0.5 * i / back.length, `siguiendo el objeto hacia atrás · ${i} de ${back.length}`);
      if (!r || r.area < prev.area * 0.3 || r.area > prev.area * 3) break; frames.set(fr, [r.P]); prev = r; pf = fr;
    } }
  st.objects[id] = { frames, keys: keysOf(frames), step }; st.rev++;
  return { st, n: frames.size };
}
