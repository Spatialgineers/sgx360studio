import { srcF } from './timeline.js';
// Recortes de gente y objetos (mattes) ya guardados en un proyecto: se dibujan delante de las capas pegadas a la escena.
// La detección con modelos de IA se quitó (pesaba 56 MB); aquí queda solo lo que lee y pinta recortes existentes.
// Mattes live in the SOURCE equirect of each video (so they stay right whatever you do to the stabilization or framing):
// sparse patches per sampled source frame, blitted into one RG texture per active clip (R = coverage, G = distance code).
// Every overlay material samples it through the clip's own output -> source matrix, exactly like the compositor samples
// the video, so the preview, the reframed views and the export agree.
import * as THREE from 'three';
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
