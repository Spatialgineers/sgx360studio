// OverlayScene: all graphic layers (text, image, 3D model, particles) as a three.js scene around the origin.
// Shared by the editor (live preview) and the headless renderer (final export) => preview == export.
// Deterministic: every transform/animation is a pure function of the OUTPUT frame index.
import { RQ } from './quality.js';
import * as THREE from 'three';
THREE.ColorManagement.enabled = false;               // all blending happens in the video's own (gamma) space: values pass through unchanged
import { makeFx3d } from './fx3d.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { drawCockpit } from './cockpit.js';
import { drawGraphic, graphicCanvas, needsRedrawKey } from './gfx.js';
import { TTFLoader } from 'three/addons/loaders/TTFLoader.js';
import { Font } from 'three/addons/loaders/FontLoader.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { lonlatToDir, toThree, quatToThree, D2R } from './plan.js';
import { activeAt, srcF } from './timeline.js';
import { withKeys } from './keys.js';
import { occUniforms, patchObject, layerOccluded } from './occlusion.js';

const R_LAYER = 10;                                   // distance of billboards from the origin
const FWD3 = new THREE.Vector3(0, 0, -1);

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

// ---------------------------------------------------------------- particles
const PARTICLE_VS = `
uniform float uTime, uSpeed, uSize, uPxScale, uH, uSpin, uSizeVar, uTwinkle;
uniform vec3 uUp, uWind;
uniform int uPreset, uMotion;
attribute vec3 aDir; attribute vec4 aSeed; attribute float aR;
varying float vAlpha; varying float vMix; varying float vRot;
const float TAU = 6.2831853;
void main() {
  float t = uTime * uSpeed;
  vec3 base = aDir * aR;
  vec3 p = base; float a = 1.0; float sz = 1.0; vMix = aSeed.z;
  if (uPreset == 0) {                      // sparkles
    p += 0.04 * aR * vec3(sin(t * 0.7 + aSeed.x * TAU), cos(t * 0.5 + aSeed.y * TAU), sin(t * 0.6 + aSeed.w * TAU));
    float tw = 0.5 + 0.5 * sin(uTime * (2.0 + aSeed.y * 5.0) + aSeed.z * TAU);
    a = tw * tw * tw; sz = 0.6 + 0.8 * tw;
  } else if (uPreset == 1) {               // fireflies
    p += 0.7 * vec3(sin(t * 0.6 + aSeed.x * TAU), sin(t * 0.45 + aSeed.y * TAU), cos(t * 0.5 + aSeed.w * TAU)) * (0.3 + aSeed.w);
    a = 0.25 + 0.75 * pow(0.5 + 0.5 * sin(uTime * (0.8 + aSeed.y) + aSeed.z * TAU), 2.0);
  } else if (uPreset == 2) {               // snow (falls along -up)
    float y0 = dot(base, uUp);
    float y1 = mod(y0 - t * (0.6 + aSeed.w * 0.8) + uH, 2.0 * uH) - uH;
    p = base + uUp * (y1 - y0) + 0.25 * vec3(sin(t * 0.7 + aSeed.x * TAU), 0.0, cos(t * 0.6 + aSeed.y * TAU));
    a = 0.9; sz = 0.7 + aSeed.w * 0.6;
  } else if (uPreset == 3) {               // embers (rise along +up, fade with life)
    float life = fract(t * 0.12 * (0.6 + aSeed.w) + aSeed.x);
    float y0 = dot(base, uUp);
    p = base + uUp * (life * uH * 1.2 - y0 * 0.0) + 0.5 * vec3(sin(t * 0.9 + aSeed.y * TAU), 0.0, cos(t * 0.8 + aSeed.z * TAU)) * life;
    a = (1.0 - life) * smoothstep(0.0, 0.08, life); vMix = life; sz = 0.6 + (1.0 - life) * 0.8;
  } else if (uPreset == 5) {               // bioluminescent specks (SGX360 add-on): flattened shell, slow drift, twinkle
    p = vec3(base.x, base.y * 0.6 - 1.5, base.z);
    p += 1.2 * vec3(sin(t * 0.12 * TAU * 0.5 + aSeed.x * TAU + base.y * 0.15), sin(t * 0.09 * TAU * 0.5 + aSeed.y * TAU + base.z * 0.15),
                    cos(t * 0.11 * TAU * 0.5 + aSeed.w * TAU + base.x * 0.15));
    float tw = 0.55 + 0.45 * sin(uTime * 1.6 + aSeed.z * TAU);
    a = tw; sz = mix(0.4, 1.0, aSeed.w) * tw;
  } else {                                 // orbit: ring around the anchor axis (-z local)
    float ang = aSeed.x * TAU + t * (0.4 + aSeed.y * 0.8);
    float rr = aR * (0.15 + 0.45 * aSeed.w);
    p = vec3(cos(ang) * rr, sin(ang) * rr, -aR * 0.9) + 0.06 * aR * (aSeed.zxy - 0.5);
    a = 0.4 + 0.6 * aSeed.y;
  }
  // behaviour override (same for any preset or sprite): 1 float · 2 rise · 3 fall · 4 swirl · 5 burst · 6 wind · 7 still
  if (uMotion == 1) { p = base + 0.6 * vec3(sin(t*0.5 + aSeed.x*TAU), sin(t*0.4 + aSeed.y*TAU), cos(t*0.45 + aSeed.w*TAU)) * (0.4 + aSeed.w); a = 1.0; sz = 1.0; }
  else if (uMotion == 2 || uMotion == 3) {
    float sg = uMotion == 2 ? 1.0 : -1.0; float y0 = dot(base, uUp); float y1 = mod(y0 + sg*t*(0.5 + aSeed.w*0.8) + uH, 2.0*uH) - uH;
    p = base + uUp*(y1 - y0) + 0.2*vec3(sin(t*0.6 + aSeed.x*TAU), 0.0, cos(t*0.5 + aSeed.y*TAU)); a = 1.0 - smoothstep(uH*0.7, uH, abs(y1)); sz = 1.0;
  } else if (uMotion == 4) {
    float an = t*(0.25 + aSeed.y*0.5); float c = cos(an), s = sin(an); vec3 k = uUp;
    p = base*c + cross(k, base)*s + k*dot(k, base)*(1.0 - c); p += uUp * 0.5 * sin(t*0.7 + aSeed.x*TAU); a = 1.0; sz = 1.0;
  } else if (uMotion == 5) {
    float life = fract(t*0.22*(0.6 + aSeed.w*0.8) + aSeed.x); p = aDir * aR * (0.05 + life*1.2); a = (1.0 - life) * smoothstep(0.0, 0.05, life); sz = 0.6 + (1.0 - life)*0.8; vMix = life;
  } else if (uMotion == 6) {
    float L = 2.0*uH; vec3 w = length(uWind) > 0.0 ? normalize(uWind) : vec3(1.0,0.0,0.0); float x0 = dot(base, w);
    float x1 = mod(x0 + t*(0.6 + aSeed.w)*max(length(uWind), 0.1) + uH, L) - uH; p = base + w*(x1 - x0) + 0.15*uUp*sin(t + aSeed.x*TAU); a = 1.0 - smoothstep(uH*0.75, uH, abs(x1)); sz = 1.0;
  } else if (uMotion == 7) { p = base; a = 1.0; sz = 1.0; }
  if (uTwinkle > 0.0) a *= mix(1.0, 0.25 + 0.75*(0.5 + 0.5*sin(uTime*(1.5 + aSeed.y*3.0) + aSeed.z*TAU)), uTwinkle);
  sz *= mix(1.0, 0.35 + 1.3*aSeed.w, uSizeVar);
  vRot = aSeed.y*TAU + uTime*uSpin*(aSeed.x*2.0 - 1.0);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(uSize * sz * uPxScale / max(-mv.z, 0.1), 1.0);
  vAlpha = a;
}`;
const PARTICLE_FS = `
float luma3(vec3 c){ return dot(c, vec3(0.299,0.587,0.114)); }
uniform vec3 uColor, uColor2; uniform float uOpacity, uHasSprite, uTint, uNormal; uniform sampler2D uSprite;
varying float vAlpha; varying float vMix; varying float vRot;
void main() {
  vec2 c = gl_PointCoord - 0.5; vec3 col = mix(uColor, uColor2, vMix); float s;
  if (uHasSprite > 0.5) {                     // your image: rotated per particle, own colours (or tinted)
    float cs = cos(vRot), sn = sin(vRot); vec2 r = vec2(cs*c.x - sn*c.y, sn*c.x + cs*c.y) + 0.5;
    if (r.x < 0.0 || r.y < 0.0 || r.x > 1.0 || r.y > 1.0) discard;
    vec4 tx = texture2D(uSprite, vec2(r.x, 1.0 - r.y)); s = tx.a; col = uTint > 0.5 ? col * luma3(tx.rgb) * 1.6 : tx.rgb;
  } else { float d = length(c) * 2.0; s = smoothstep(1.0, 0.15, d); }
  float al = s * vAlpha * uOpacity;
  gl_FragColor = vec4(col * al, uNormal > 0.5 ? al : 0.0);    // premultiplied: additive (alpha untouched) or normal
}`;
const PRESETS = { sparkles: 0, fireflies: 1, snow: 2, embers: 3, orbit: 4, specks: 5 };
export const PARTICLE_PRESETS = Object.keys(PRESETS);
export const PARTICLE_MOTIONS = { preset: 'Del tipo', float: 'Flotar', rise: 'Subir', fall: 'Caer', swirl: 'Remolino', burst: 'Explosión', wind: 'Viento', still: 'Quietas' };
const MOTION_CODE = { preset: 0, float: 1, rise: 2, fall: 3, swirl: 4, burst: 5, wind: 6, still: 7 };

function makeParticles(layer) {
  const p = layer.props || {};
  const preset = PRESETS[p.preset ?? 'sparkles'] ?? 0;
  const n = Math.max(1, Math.min(p.count ?? 400, 20000));
  const rnd = mulberry32((p.seed ?? hash(layer.id)) >>> 0);
  const dir = new Float32Array(n * 3), seed = new Float32Array(n * 4), rr = new Float32Array(n);
  const spread = (p.spread_deg ?? 60) * D2R;
  const coverage = p.coverage ?? (preset === 4 ? 'cone' : (layer.anchor?.mode === 'screen' ? 'sphere' : 'cone'));
  const rmin = p.radius_min ?? (preset === 5 ? 2.5 : 3), rmax = p.radius_max ?? (preset === 5 ? 9.5 : 9);
  for (let i = 0; i < n; i++) {
    let x, y, z;
    if (coverage === 'sphere') {
      const u = rnd() * 2 - 1, ph = rnd() * 6.2831853; const s = Math.sqrt(1 - u * u);
      x = s * Math.cos(ph); y = u; z = s * Math.sin(ph);
    } else {                                           // cone around -z (local), half-angle spread/2
      const ct = 1 - rnd() * (1 - Math.cos(spread / 2)); const st = Math.sqrt(1 - ct * ct), ph = rnd() * 6.2831853;
      x = st * Math.cos(ph); y = st * Math.sin(ph); z = -ct;
    }
    dir.set([x, y, z], i * 3);
    seed.set([rnd(), rnd(), rnd(), rnd()], i * 4);
    rr[i] = rmin + (rmax - rmin) * rnd();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  g.setAttribute('aR', new THREE.BufferAttribute(rr, 1));
  const defaults = { sparkles: ['#ffffff', '#ffe9a8'], fireflies: ['#b6ff6a', '#fff3a0'], snow: ['#ffffff', '#cfe8ff'], embers: ['#ff7a18', '#ffd060'], orbit: ['#7ee7ff', '#c79bff'], specks: ['#0838ff', '#14d9ff'] }[p.preset ?? 'sparkles'] || ['#fff', '#fff'];
  const normal = p.blend === 'normal';
  const wd = lonlatToDir(p.wind_lon_deg ?? 90, p.wind_lat_deg ?? 0), wv = toThree(wd);
  const mat = new THREE.ShaderMaterial({
    vertexShader: PARTICLE_VS, fragmentShader: PARTICLE_FS, transparent: true, depthWrite: false, depthTest: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: normal ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor,
    blendSrcAlpha: normal ? THREE.OneFactor : THREE.ZeroFactor, blendDstAlpha: normal ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor,
    uniforms: {
      uTime: { value: 0 }, uSpeed: { value: p.speed ?? 1 }, uSize: { value: p.size ?? 0.12 }, uPxScale: { value: 500 }, uH: { value: p.height ?? 8 },
      uUp: { value: new THREE.Vector3(0, 1, 0) }, uPreset: { value: preset }, uMotion: { value: MOTION_CODE[p.motion || 'preset'] ?? 0 },
      uSpin: { value: (p.spin_deg_s ?? 0) * D2R }, uSizeVar: { value: p.size_var ?? 0 }, uTwinkle: { value: p.twinkle ?? 0 },
      uWind: { value: new THREE.Vector3(wv[0], wv[1], wv[2]).multiplyScalar(p.wind ?? 1) },
      uColor: { value: new THREE.Color(p.color ?? defaults[0]) }, uColor2: { value: new THREE.Color(p.color2 ?? defaults[1]) }, uOpacity: { value: 1 },
      uSprite: { value: null }, uHasSprite: { value: 0 }, uTint: { value: p.tint ? 1 : 0 }, uNormal: { value: normal ? 1 : 0 },
    },
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  return { pts, mat, coverage };
}

// ---------------------------------------------------------------- text / image
function makeTextCanvas(p, sizeDeg) {
  const text = String(p.text ?? 'Text'); const lines = text.split('\n');
  // texture sized by how big it is on screen: ~16 px per degree at 5.7K, ×1.5 margin, at most 4096 px wide
  const fontPx0 = p.font_px ?? 140; const est = Math.max(...lines.map((l) => l.length)) * fontPx0 * 0.6 + fontPx0 * 0.7;
  const want = Math.min(RQ.final ? 8192 : 4096, (sizeDeg || 28) * 16 * (RQ.final ? 3 : 1.5)); const fontPx = Math.round(fontPx0 * Math.max(1, Math.min(RQ.final ? 12 : 6, want / Math.max(est, 1))));
  const pxK = fontPx / fontPx0;
  const fontPx_ = fontPx, weight = p.weight ?? 700, family = p.family ?? 'Inter, "Helvetica Neue", Arial, sans-serif';
  const font = `${p.italic ? 'italic ' : ''}${weight} ${fontPx}px ${family}`;
  const cv = document.createElement('canvas'); const ctx = cv.getContext('2d');
  ctx.font = font;
  const pad = Math.round(fontPx * 0.35);
  const lh = fontPx * (p.line_height ?? 1.2);
  const w = Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width))) + pad * 2;
  const h = Math.ceil(lh * lines.length) + pad * 2;
  cv.width = Math.max(w, 8); cv.height = Math.max(h, 8);
  const c = cv.getContext('2d');
  if (p.bg) { c.fillStyle = p.bg; const r = p.radius ?? fontPx * 0.25; c.beginPath(); c.roundRect(0, 0, cv.width, cv.height, r); c.fill(); }
  c.font = font; c.textBaseline = 'middle'; c.textAlign = p.align ?? 'center';
  const x = (p.align ?? 'center') === 'left' ? pad : (p.align === 'right' ? cv.width - pad : cv.width / 2);
  lines.forEach((l, i) => {
    const y = pad + lh * (i + 0.5);
    if (p.shadow !== false) { c.shadowColor = p.shadow_color ?? 'rgba(0,0,0,0.55)'; c.shadowBlur = fontPx * 0.12; c.shadowOffsetY = fontPx * 0.04; }
    if (p.stroke_width) { c.lineJoin = 'round'; c.lineWidth = p.stroke_width * pxK; c.strokeStyle = p.stroke ?? '#000'; c.strokeText(l, x, y); }
    c.fillStyle = p.color ?? '#ffffff'; c.fillText(l, x, y);
  });
  return cv;
}

// ---------------------------------------------------------------- built-in 3D shapes (no file needed; SGX motifs included)
export const BUILTIN_SHAPES = ['sgx_bolt', 'sgx_gear', 'cube', 'sphere', 'torus', 'pyramid', 'star', 'arrow'];
function extrude(shape, depth, bevel = 0.012) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: RQ.final ? 6 : 2, curveSegments: RQ.final ? 64 : 24 });
  g.center(); return g;
}
function makeBuiltin(name, p) {
  const color = new THREE.Color(p.color ?? (name === 'sgx_gear' ? '#32527b' : '#fdcc0d'));
  const mat = new THREE.MeshStandardMaterial({ color, metalness: p.metalness ?? 0.55, roughness: p.roughness ?? 0.35, emissive: color, emissiveIntensity: p.emissive ?? 0.22, wireframe: !!p.wireframe });
  let geo;
  if (name === 'sgx_bolt') {                               // the official bolt outline (symbols/SGX Bolt.svg), extruded
    const pts = [[1665, 62], [121, 1265], [763, 1266], [382, 1987], [1925, 784], [1284, 782]].map(([x, y]) => new THREE.Vector2((x - 1023) / 2048, -(y - 1024) / 2048));
    geo = extrude(new THREE.Shape(pts), 0.09);
  } else if (name === 'sgx_gear') {                        // 8-tooth gear with hole
    const sh = new THREE.Shape(), n = 8, ro = 0.5, ri = 0.38;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, w = Math.PI / n;
      const pt = (a, r) => [Math.cos(a) * r, Math.sin(a) * r];
      const seq = [pt(a0 - w * 0.55, ri), pt(a0 - w * 0.28, ro), pt(a0 + w * 0.28, ro), pt(a0 + w * 0.55, ri)];
      seq.forEach(([x, y], j) => { if (i === 0 && j === 0) sh.moveTo(x, y); else sh.lineTo(x, y); });
    }
    sh.closePath(); if (p.hole !== false) { const hole = new THREE.Path(); hole.absarc(0, 0, 0.16, 0, Math.PI * 2, true); sh.holes.push(hole); }
    geo = extrude(sh, 0.12);
  } else if (name === 'star') {
    const sh = new THREE.Shape(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.22 : 0.5, a = Math.PI / 2 + (i / 10) * Math.PI * 2; const x = Math.cos(a) * r, y = Math.sin(a) * r; if (i) sh.lineTo(x, y); else sh.moveTo(x, y); }
    geo = extrude(sh, 0.12);
  } else if (name === 'arrow') {
    const sh = new THREE.Shape([[-0.5, -0.14], [0.1, -0.14], [0.1, -0.35], [0.5, 0], [0.1, 0.35], [0.1, 0.14], [-0.5, 0.14]].map(([x, y]) => new THREE.Vector2(x, y)));
    geo = extrude(sh, 0.12);
  } else if (name === 'sphere') geo = new THREE.SphereGeometry(0.5, 40, 24);
  else if (name === 'torus') geo = new THREE.TorusGeometry(0.34, 0.15, 24, 64);
  else if (name === 'pyramid') geo = new THREE.ConeGeometry(0.6, 1, 4);
  else geo = new THREE.BoxGeometry(0.8, 0.8, 0.8);
  const m = new THREE.Mesh(geo, mat); const g = new THREE.Group(); g.add(m); return g;
}

// entrance / exit animation: pure function of the output frame (shared by preview and export)
export const ANIMS = ['none', 'pop', 'rise', 'drop', 'zoom', 'spin', 'flash', 'typewriter'];
function animState(L, k) {
  const P = L.props || {}; const n = Math.max(1, P.anim_frames ?? 14); const s0 = L.start ?? 0, e1 = L.end ?? 1e9;
  let sc = 1, dy = 0, rl = 0, op = 1, rv = 1;
  const apply = (kind, t) => {                              // t: 0 -> 1 as the effect completes
    const eo = 1 - Math.pow(1 - t, 3), back = 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2);
    if (kind === 'pop') { sc *= Math.max(0.001, back); op *= Math.min(1, t * 3); }
    else if (kind === 'rise') { dy -= (1 - eo) * 0.6; op *= eo; }
    else if (kind === 'drop') { dy += (1 - eo) * 0.6; op *= eo; }
    else if (kind === 'zoom') { sc *= 0.3 + 0.7 * eo; op *= eo; }
    else if (kind === 'spin') { rl += (1 - eo) * 360; sc *= Math.max(0.001, eo); op *= Math.min(1, t * 2); }
    else if (kind === 'flash') { op *= Math.floor(t * 8) % 2 ? 0.15 : 1; }
    else if (kind === 'typewriter') { rv = Math.min(rv, t); }          // reveal left -> right (letters appear in order)
  };
  const tin = Math.min(1, (k - s0 + 1) / n); if (P.anim_in && P.anim_in !== 'none' && tin < 1) apply(P.anim_in, tin);
  const tout = Math.min(1, (e1 - k) / n); if (e1 < 1e8 && P.anim_out && P.anim_out !== 'none' && tout < 1) apply(P.anim_out, tout);
  return { sc, dy, rl, op, rv };
}

// ---------------------------------------------------------------- extruded 3D text (SGX360 add-on texts: Teko Bold, extrude + bevel)
export const FONTS3D = { teko: { label: 'Teko Bold', path: 'brand/Teko-Bold.woff' }, disket: { label: 'Orbitron', path: 'brand/Orbitron-Bold.woff' }, arian: { label: 'Space Grotesk', path: 'brand/SpaceGrotesk-Bold.woff' } };
const _fonts = {};
function b64buf(uri) { const b = atob(uri.split(',')[1]); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; }
export function loadFont3d(key, urlFor) {
  const url = urlFor((FONTS3D[key] || FONTS3D.teko).path);
  if (!_fonts[url]) _fonts[url] = (async () => { const buf = url.startsWith('data:') ? b64buf(url) : await (await fetch(url)).arrayBuffer(); return new Font(new TTFLoader().parse(buf)); })();
  return _fonts[url];
}
// looks (Nov 2026, «nivel profesional»): the old single metal look washed brand colours out (#FF1A1A came out 241,67,68)
//   metal (default, as before) · brand (the exact colour on the face, light only shapes the bevel) · gradient (color → color2,
//   top to bottom) · chrome (mirror metal) · glow (brand + soft halo). outline: a solid rim in outline_color.
export const TEXT3D_LOOKS = { metal: 'Metal', brand: 'Color de marca', gradient: 'Degradado', chrome: 'Cromo', glow: 'Brillo' };
async function makeText3d(p, urlFor) {
  const font = await loadFont3d(p.font3d || 'teko', urlFor);
  const bev = p.bevel ?? 0.012;
  const geo = new TextGeometry(String(p.text ?? 'TEXTO'), { font, size: 1, height: p.extrude ?? 0.08, depth: p.extrude ?? 0.08, curveSegments: RQ.final ? 32 : 24, bevelEnabled: bev > 0, bevelThickness: bev, bevelSize: bev * 0.8, bevelSegments: RQ.final ? 6 : 5 });   // 64/12 measured no sharper, 3× the triangles
  geo.computeBoundingBox(); const bb = geo.boundingBox; const cx = (bb.min.x + bb.max.x) / 2, cy = (bb.min.y + bb.max.y) / 2, cz = (bb.min.z + bb.max.z) / 2;
  const width = Math.max(bb.max.x - bb.min.x, 1e-3); geo.translate(-cx, -cy, -cz); geo.scale(1 / width, 1 / width, 1 / width);
  const hgt = (bb.max.y - bb.min.y) / width;
  const look = p.look || 'metal';
  const color = new THREE.Color(p.color ?? '#ffffff'), color2 = new THREE.Color(p.color2 ?? p.color ?? '#ffffff');
  const P = { metal: { m: p.metalness ?? 0.2, r: p.roughness ?? 0.45, e: p.emissive ?? 0.08, base: 1, env: 1 },
    brand: { m: 0, r: 0.85, e: p.emissive ?? 0.85, base: 0.3, env: 0.12 }, gradient: { m: 0, r: 0.8, e: p.emissive ?? 0.85, base: 0.3, env: 0.12 },
    chrome: { m: 1, r: p.roughness ?? 0.12, e: p.emissive ?? 0.04, base: 1, env: 1.6 }, glow: { m: 0, r: 0.9, e: p.emissive ?? 1.0, base: 0.25, env: 0.05 } }[look] || {};
  const baseCol = look === 'chrome' ? color.clone().lerp(new THREE.Color('#ffffff'), 0.55) : color.clone().multiplyScalar(P.base ?? 1);
  const mat = new THREE.MeshStandardMaterial({ color: baseCol, metalness: P.m, roughness: P.r, emissive: new THREE.Color(p.emissive_color ?? p.color ?? '#ffffff'), emissiveIntensity: P.e, transparent: true });
  mat.userData.envScale = P.env; mat.envMapIntensity = P.env ?? 1;
  const reveal = { value: 1 };
  const grad = look === 'gradient';
  // bottom colour emits with the same intensity as the top one (before, uC2 glowed at full strength while the top used
  // emissiveIntensity: the green line burned, the yellow one was dull). props.split (0..1) = hard cut between lines
  // instead of a blend (Lajas names: yellow first line, green second line).
  const uC2 = { value: color2.clone().multiplyScalar(P.e ?? 1) }, uD2 = { value: color2.clone().multiplyScalar(P.base ?? 1) }, uH = { value: hgt };
  const split = grad && p.split != null ? Math.min(0.95, Math.max(0.05, +p.split)).toFixed(3) : null;
  const tExpr = split ? `step(${split}, vLy)` : 'clamp(vLy, 0.0, 1.0)';
  mat.onBeforeCompile = (sh) => {                       // typewriter in 3D: letters appear left -> right (add-on: per-letter mean x)
    sh.uniforms.uReveal = reveal; sh.uniforms.uC2 = uC2; sh.uniforms.uD2 = uD2; sh.uniforms.uH = uH;
    sh.vertexShader = 'varying float vLx; varying float vLy;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vLx = position.x + 0.5; vLy = position.y / max(uH, 1e-3) + 0.5;').replace('void main() {', 'uniform float uH;\nvoid main() {');
    sh.fragmentShader = 'uniform float uReveal; uniform vec3 uC2; uniform vec3 uD2; varying float vLx; varying float vLy;\n' + sh.fragmentShader.replace('void main() {', 'void main() {\n  if (vLx > uReveal * 1.0002 + 0.0001) discard;');
    if (p.lit && look === 'brand' && !sh.fragmentShader.includes('sgxBrandShade')) sh.fragmentShader = sh.fragmentShader.replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive * mix(0.8, 1.15, smoothstep(0.0, 1.0, vLy)); // sgxBrandShade: light from above, exact colour mid-height');
    if (grad) sh.fragmentShader = sh.fragmentShader.replace('vec3 totalEmissiveRadiance = emissive;', `vec3 totalEmissiveRadiance = mix(uC2, emissive, ${tExpr});`).replace('vec4 diffuseColor = vec4( diffuse, opacity );', `vec4 diffuseColor = vec4( mix(uD2, diffuse, ${tExpr}), opacity );`);
  };
  mat.customProgramCacheKey = () => 'sgx-text3d-' + (grad ? 'g' + (split || '') : look === 'brand' && p.lit ? 'b' : 'n');
  // brand / gradient: the FACE keeps the exact colour; the sides and bevel get a lit, lacquered material of the same hue
  // (key-light highlights + studio reflections) so the letters have volume instead of a flat red cut-out.
  let side = null;
  // OFF by default since 0.5.8: in the Quest the lit sides + shadow looked bad (Danelson, 12 Nov). props.lit = 1 turns it on.
  if (p.lit && (look === 'brand' || look === 'gradient')) {
    side = new THREE.MeshPhysicalMaterial({ color: color.clone().multiplyScalar(0.55), metalness: 0.25, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.12,
      emissive: color.clone(), emissiveIntensity: 0.12, transparent: true });
    side.userData.envScale = 1.1; side.envMapIntensity = 1.1;
    side.onBeforeCompile = mat.onBeforeCompile; side.customProgramCacheKey = () => 'sgx-text3d-side';
  }
  const mesh = new THREE.Mesh(geo, side ? [mat, side] : mat); const g = new THREE.Group(); g.add(mesh);
  const shells = []; let smooth = null;
  // outline/halo inflate along SMOOTH normals (hard-edged text normals split at corners and leave cracks)
  const smoothGeo = () => { if (smooth) return smooth; const gg = geo.clone(); gg.deleteAttribute('normal'); gg.deleteAttribute('uv'); smooth = mergeVertices(gg, 1e-4); smooth.computeVertexNormals(); return smooth; };
  const shell = (px, col, op, additive) => {          // inflated back faces = outline / halo (works at any angle, no post-process)
    const m = new THREE.ShaderMaterial({ uniforms: { uW: { value: px }, uC: { value: new THREE.Color(col) }, uO: { value: op }, uReveal: reveal }, transparent: true, depthWrite: !additive, side: THREE.BackSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 8, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: 'uniform float uW; varying float vLx; void main(){ vLx = position.x + 0.5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position + normal * uW, 1.0); }',
      fragmentShader: 'uniform vec3 uC; uniform float uO; uniform float uReveal; varying float vLx; void main(){ if (vLx > uReveal * 1.0002 + 0.0001) discard; gl_FragColor = vec4(uC, uO); }' });
    const sm = new THREE.Mesh(smoothGeo(), m); sm.renderOrder = -1; g.add(sm); shells.push(m); m.userData.mesh = sm; return m;
  };
  if (p.outline) shell(0.004 + 0.012 * p.outline, p.outline_color ?? '#000000', 1, false);
  if (look === 'glow') { const gc = p.glow_color ?? p.color ?? '#ffffff'; shell(0.012, gc, 0.35, true); shell(0.03, gc, 0.18, true); shell(0.06, gc, 0.08, true); }
  // soft drop shadow behind the letters (two offset layers), on by default for brand/gradient; props.shadow 0 = off
  // a halo-like shadow (inflated, barely offset), not an offset copy: the offset copy read as a grey ghost/double edge
  const shOp = p.shadow ?? 0;
  if (shOp > 0) for (const [w, o, dz] of [[0.006, 0.35, 0.05], [0.016, 0.2, 0.055], [0.032, 0.1, 0.06], [0.05, 0.05, 0.065]]) { const m = shell(w, '#000000', shOp * o, false); m.side = THREE.DoubleSide; m.depthWrite = false; m.userData.mesh.position.set(0.002, -0.005, -dz); m.userData.mesh.renderOrder = -2; }
  const setOpacity = (o) => { mat.opacity = o; if (side) side.opacity = o; for (const m of shells) m.uniforms.uO.value = (m.userData.o ??= m.uniforms.uO.value) * o; };
  return { group: g, mat, reveal, aspect: hgt, setOpacity };
}

// ---------------------------------------------------------------- lighting for 3D layers (add-on 'light rig')
// rig: key + fill riding with the (fixed) 360 camera, aimed at the default text spot 10 m ahead; soft: even light everywhere.
function addLights(scene, L = {}) {
  const b = L.brightness ?? 1, fill = L.fill ?? 1;
  if ((L.mode || 'rig') === 'soft') { scene.add(new THREE.AmbientLight(0xffffff, 1.4 * b)); const d = new THREE.DirectionalLight(0xffffff, 2.2 * b); d.position.set(3, 6, 4); scene.add(d); return; }
  scene.add(new THREE.AmbientLight(0xffffff, 0.45 * b));
  const tgt = new THREE.Object3D(); tgt.position.set(0, 0, -10); scene.add(tgt);
  const key = new THREE.DirectionalLight(0xffffff, 2.6 * b); key.position.set(-3, 2.5, -4); key.target = tgt; scene.add(key);
  const fl = new THREE.DirectionalLight(0xdfe8ff, 2.6 * b * fill * 0.55); fl.position.set(3.5, -1, -4.5); fl.target = tgt; scene.add(fl);
  const rim = new THREE.DirectionalLight(0xffffff, 0.6 * b); rim.position.set(0, 3, 6); scene.add(rim);          // separation from the background
}

// ---------------------------------------------------------------- portal transition (SGX360 Adaptive Portals)
// The portal lives in the OUTPUT frame (like the add-on's camera-parented portal): it starts far and tiny straight ahead
// (lon/lat), grows while it flies at the viewer, and on the last frames it has swallowed the view (full coverage).
export const PORTAL_SHAPES = ['sgx_gear', 'sgx_bolt', 'logo_sgx', 'star', 'circle', 'ring', 'hexagon', 'triangle', 'diamond', 'square', 'arrow'];
const PORTAL_IMAGES = { logo_sgx: 'brand/sgx-icon-y.png' };
// bend a plane into a cylinder arc towards the viewer (curved screens)
function bend(geo, c) {
  if (!c) return geo; const pos = geo.attributes.position; const R = 1 / (c * Math.PI * 0.6);
  for (let i = 0; i < pos.count; i++) { const x = pos.getX(i); pos.setX(i, R * Math.sin(x / R)); pos.setZ(i, R * (1 - Math.cos(x / R))); }
  pos.needsUpdate = true; geo.computeVertexNormals(); return geo;
}
const smooth = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };      // add-on 'BEZIER' easing
export function portalState(params, p) {
  const P = params || {}; const e = smooth(p);
  const lerp = (a, b) => a + (b - a) * e;
  return { e, full: e >= (P.full_from ?? 0.965), dist: lerp(P.start_dist ?? 15, P.end_dist ?? 0.5), scale: lerp(P.start_scale ?? 0.001, P.end_scale ?? 12),
    roll: (P.spin_deg ?? 90) * e, lon: P.lon_deg ?? 0, lat: P.lat_deg ?? 0 };
}
export class Portal {
  constructor(params, urlFor) { this.params = params || {}; this.urlFor = urlFor; this.root = new THREE.Group(); this.root.visible = false; this.key = JSON.stringify([this.params.shape, this.params.path, this.params.image]); }
  async load() {
    const P = this.params; let obj;
    try {
      const img = P.image || PORTAL_IMAGES[P.shape];
      if (img) {                                                          // a logo / icon (PNG with alpha or SVG): its alpha is the portal
        const im = await new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = rej; i.src = this.urlFor(img); });
        const tex = new THREE.Texture(im); tex.needsUpdate = true; this.tex = tex; const a = (im.width || 1) / (im.height || 1);
        obj = new THREE.Mesh(new THREE.PlaneGeometry(a >= 1 ? 1 : a, a >= 1 ? 1 / a : 1));
      }
      else if (P.path) { obj = (await loadGltf(gltfLoader(), this.urlFor(P.path))).scene; }
      else if (P.shape === 'circle') obj = new THREE.Mesh(new THREE.CircleGeometry(0.5, 72));
      else if (P.shape === 'hexagon') obj = new THREE.Mesh(new THREE.CircleGeometry(0.5, 6));
      else if (P.shape === 'triangle') obj = new THREE.Mesh(new THREE.CircleGeometry(0.5, 3, Math.PI / 2));
      else if (P.shape === 'diamond') obj = new THREE.Mesh(new THREE.CircleGeometry(0.5, 4, Math.PI / 2));
      else if (P.shape === 'square') obj = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.8));
      else if (P.shape === 'ring') obj = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.5, 72));
      else obj = makeBuiltin(P.shape || 'sgx_gear', { hole: false });           // a solid gear: no hole popping open at the end
    } catch (e) { console.warn('portal template failed, using the gear', e); obj = makeBuiltin('sgx_gear', {}); this.failed = true; }
    const box = new THREE.Box3().setFromObject(obj); const ctr = box.getCenter(new THREE.Vector3()); const size = box.getSize(new THREE.Vector3());
    obj.position.sub(ctr);                                                  // centre the mesh, not its origin (add-on v2.x fix)
    const holder = new THREE.Group(); holder.add(obj); holder.scale.setScalar(1 / (Math.max(size.x, size.y) || 1));
    // bounding radius at scale 1 (after the normalisation above). A 3D model (.glb) must never wrap around the camera before
    // the switch: its silhouette has holes/concavities, so the moment the camera crossed its surface the mask jumped from
    // "part of the view" to "all of it" in one frame (Lajas intro portal, pina.glb: frame-to-frame 27.9 vs 1-14 around it).
    this.radius = 0.5 * Math.hypot(size.x, size.y, size.z) / (Math.max(size.x, size.y) || 1);
    this.solid = !this.tex && !!P.path && !this.failed;
    this.root.add(holder); return this;
  }
  setMaterial(m) {
    let mm = m;
    if (this.tex) {                                                       // alpha-tested logo: same stencil / mask state, shape from the image alpha
      mm = new THREE.ShaderMaterial({ uniforms: { map: { value: this.tex } }, side: THREE.DoubleSide,
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main(){ if (texture2D(map, vUv).a < 0.5) discard; gl_FragColor = vec4(1.0); }' });
      for (const k of ['colorWrite', 'depthWrite', 'depthTest', 'stencilWrite', 'stencilRef', 'stencilFunc', 'stencilFail', 'stencilZFail', 'stencilZPass', 'stencilWriteMask', 'stencilFuncMask']) mm[k] = m[k];
    }
    this.root.traverse((o) => { if (o.isMesh) o.material = mm; });
  }
  apply(st) {
    const d = new THREE.Vector3(...toThree(lonlatToDir(st.lon, st.lat))).normalize();
    this.root.position.copy(d.multiplyScalar(st.dist)); this.root.up.set(0, 1, 0); this.root.lookAt(0, 0, 0);
    // 3D model: keep its nearest point at least 10 % of the distance in front of the viewer; the front-to-back sweep
    // (wrap_from, compositor) finishes the pass-through smoothly before the switch. Flat shapes/logos are unchanged.
    const cap = this.solid && this.radius > 0 ? 0.9 * st.dist / this.radius : Infinity;
    this.root.rotateZ(-st.roll * D2R); this.root.scale.setScalar(Math.max(Math.min(st.scale, cap), 1e-4)); this.root.visible = true;
  }
}

// ---------------------------------------------------------------- the scene
// soft studio reflections for metallic 3D assets (one PMREM per renderer)
const ENVS = new WeakMap();
export function envFor(renderer) {
  if (!renderer) return null; if (ENVS.has(renderer)) return ENVS.get(renderer);
  const pm = new THREE.PMREMGenerator(renderer); const t = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose(); ENVS.set(renderer, t); return t;
}
export const gltfLoader = () => { const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder); return l; };
// SGX pack assets are served as base64 text (.glb.txt: the host only serves web types); bytes are cached across rebuilds
const PACKBUF = new Map();
export async function loadGltf(loader, url) {
  if (!/\.b64\.txt$|\.glb\.txt$/.test(url)) return loader.loadAsync(url);
  if (!PACKBUF.has(url)) PACKBUF.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error('no se pudo descargar el modelo'); return r.text(); }).then((t) => { const bin = atob(t.trim()); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return u8.buffer; }).catch((e) => { PACKBUF.delete(url); throw e; }));
  return loader.parseAsync((await PACKBUF.get(url)).slice(0), '');
}
// equirect sphere around the viewer: uv follows the app's lon/lat convention (centre = ahead), seam exactly at lon ±180
function equirectSphere(r, nl = 96, nb = 48) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= nb; j++) for (let i = 0; i <= nl; i++) { const lon = -180 + (360 * i) / nl, lat = -90 + (180 * j) / nb; const d = toThree(lonlatToDir(lon, lat)); pos.push(d[0] * r, d[1] * r, d[2] * r); uv.push(i / nl, j / nb); }
  for (let j = 0; j < nb; j++) for (let i = 0; i < nl; i++) { const a = j * (nl + 1) + i, b = a + 1, c = a + nl + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
}
// per-material overrides on a loaded 3D asset: props.mats = {index: {color, solid, metalness, roughness, emissive, glow}}, props.tint
export function modelMaterials(obj) {
  const mats = [], names = [];
  obj.traverse((o) => { if (!o.isMesh || !o.material) return; for (const m of [].concat(o.material)) if (!mats.includes(m)) { mats.push(m); names.push(m.name || o.name || 'Material'); } });
  return { mats, names };
}
function applyMaterials(obj, p, envI) {
  const { mats, names } = modelMaterials(obj);
  mats.forEach((m, i) => {
    const ov = p.mats?.[i] || p.mats?.[String(i)] || {};
    if (m.color && (ov.color || p.tint)) m.color.set(ov.color || p.tint);
    if (ov.solid && m.map) { m.map = null; m.needsUpdate = true; }
    if ('metalness' in m && ov.metalness != null) m.metalness = ov.metalness;
    if ('roughness' in m && ov.roughness != null) m.roughness = ov.roughness;
    if (m.emissive && (ov.emissive || ov.glow != null)) { m.emissive.set(ov.emissive || (m.color ? m.color.getHex() : 0xffffff)); m.emissiveIntensity = ov.glow ?? 0.6; if (ov.solid) m.emissiveMap = null; }
    if ('envMapIntensity' in m) m.envMapIntensity = envI * (p.env ?? 1) * (m.userData?.envScale ?? 1);
    if (p.wireframe != null && 'wireframe' in m) m.wireframe = !!p.wireframe;
  });
  return names;
}

export class OverlayScene {
  constructor({ project, analyses, timeline, urlFor = (p) => '/project/' + p, videoFor = null, renderer = null, noHotspots = false }) {
    this.noHotspots = noHotspots;
    this.project = project; this.analyses = analyses; this.tl = timeline; this.urlFor = urlFor; this.videoFor = videoFor;   // videoFor(layer) -> Promise<{tex, aspect, sync(k)}>
    this.scene = new THREE.Scene();
    this.items = [];                      // {layer, root, kind, update(k, dir, ctx)}
    this.failed = {};                     // layerId -> reason (asset could not be loaded)
    this.pxScale = 500;
    this.loader = gltfLoader();
    addLights(this.scene, project.lighting);
    if ((project.lighting?.env ?? 1) > 0) { try { this.scene.environment = envFor(renderer); } catch (e) { /* no PMREM here */ } }
    this.envI = project.lighting?.env ?? 1;
    this.occ = occUniforms();               // real people / objects of the video in front of scene layers (occlusion.js)
  }

  async load() {
    for (const layer of this.project.layers || []) {
      if (layer.type === 'effect' || layer.type === 'audio' || layer.type === 'seq360' || (layer.type === 'hotspot' && this.noHotspots && !layer.props?.burn)) continue;
      try { this.items.push(await this._make(layer)); delete this.failed[layer.id]; }
      catch (e) { console.warn('layer failed', layer.id, e); this.failed[layer.id] = layer.type === 'model' ? 'no se pudo leer el modelo 3D (.glb)' : layer.type === 'image' || layer.type === 'screen' ? 'no se pudo cargar la imagen o el video' : String(e?.message || e); }
    }
  }

  async _make(layer) {
    const p = layer.props || {};
    const root = new THREE.Group(); root.visible = false; root.userData.layerId = layer.id;
    const item = { layer, root, kind: layer.type };
    if (layer.type === 'text' || layer.type === 'image' || layer.type === 'screen') {
      let tex, aspect;
      if (layer.type === 'screen' && p.video) {
        if (!this.videoFor) throw new Error('video no disponible aquí');
        const v = await this.videoFor(layer); tex = v.tex; aspect = v.aspect; item.vsync = v.sync;
      } else if (layer.type === 'text') {
        if (p.family && document.fonts?.load) { try { await document.fonts.load(`${p.weight ?? 700} 40px ${p.family}`, String(p.text ?? '')); } catch (e) { /* font unavailable: fallback */ } }
        const cv = makeTextCanvas(p, layer.size_deg); tex = new THREE.CanvasTexture(cv); aspect = cv.width / cv.height;
      } else {
        const img = await new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = rej; i.src = this.urlFor(p.path); });
        tex = new THREE.Texture(img); tex.needsUpdate = true; aspect = img.width / img.height;
      }
      if (!item.vsync) { tex.anisotropy = 16; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; } else { tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; }
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
      if (p.additive) { mat.blending = THREE.AdditiveBlending; }
      item.reveal = { value: 1 };
      mat.onBeforeCompile = (sh) => {                     // typewriter: hide everything right of the reveal line
        sh.uniforms.uReveal = item.reveal;
        sh.fragmentShader = 'uniform float uReveal;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n  if (vMapUv.x > uReveal + 0.0001) discard;');
      };
      mat.customProgramCacheKey = () => 'sgx-reveal';
      const curve = layer.type === 'screen' ? (p.curve ?? 0) : 0;
      const mesh = new THREE.Mesh(bend(new THREE.PlaneGeometry(1, 1 / aspect, curve ? 48 : 1, 1), curve), mat);
      mesh.userData.layerId = layer.id; root.add(mesh); item.mesh = mesh; item.mat = mat; item.aspect = aspect;
      // a video screen is a backdrop: draw it before the other layers. Transparent layers are sorted far -> near, so a name
      // flying in from behind the screen was painted over by the (opaque) video until it got closer than the screen
      // (Lajas Bahía: «el nombre aparece y desaparece y luego sale bien», 0.5.16)
      if (layer.type === 'screen') mesh.renderOrder = -2;
      if (layer.type === 'screen' && (p.frame || 'glow') !== 'none') {           // a frame or a soft glow behind the screen (2D content in 3D space)
        const fc = new THREE.Color(p.frame_color || '#00ddff'); const glow = (p.frame || 'glow') === 'glow';
        const fm = glow ? new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, uniforms: { uC: { value: fc }, uOp: { value: 1 }, uIn: { value: new THREE.Vector2(1 / 1.19, (1 / aspect) / (1 / aspect + 0.19)) } },
          vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          fragmentShader: 'uniform vec3 uC; uniform float uOp; uniform vec2 uIn; varying vec2 vU; void main(){ vec2 q = abs(vU - 0.5) * 2.0; vec2 o = max(q - uIn, 0.0) / max(1.0 - uIn, 1e-3); float d = clamp(length(o), 0.0, 1.0); float g = pow(1.0 - d, 2.2); gl_FragColor = vec4(uC * g * 0.85 * uOp, 0.0); }' })
          : new THREE.MeshBasicMaterial({ color: fc, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
        const pad = glow ? 1.19 : 1.02; const fmesh = new THREE.Mesh(bend(new THREE.PlaneGeometry(pad, 1 / aspect + (pad - 1), curve ? 48 : 1, 1), curve), fm);
        fmesh.renderOrder = -3; mesh.add(fmesh); fmesh.position.z = -0.002; item.frameMat = fm;   // still behind its screen
      }
    } else if (layer.type === 'graphic' || layer.type === 'hotspot') {             // animated broadcast graphic on a canvas (gfx.js), redrawn only when it changes
      if (document.fonts?.load) { for (const f of ['700 40px "Orbitron"', '500 40px "Space Grotesk"']) { try { await document.fonts.load(f); } catch (e) { /* fallback */ } } }
      const gk = layer.type === 'hotspot' ? 'hotspot' : (p.kind || 'lowerthird'); const cv = graphicCanvas(gk); const tex = new THREE.CanvasTexture(cv); tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.anisotropy = 16;
      const aspect = cv.width / cv.height; const geo = new THREE.PlaneGeometry(1, 1 / aspect); if (gk === 'pin') geo.translate(0, (1 / aspect) * 0.44, 0);
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, mat); mesh.userData.layerId = layer.id; root.add(mesh); item.mesh = mesh; item.mat = mat; item.aspect = aspect; item.kind = 'graphic';
      item.gfx = { cv, tex, key: '', kind: gk };
    } else if (layer.type === 'cockpit') {             // 360 hull image around the viewer: transparent = windows
      let tex;
      if (p.path) { const img = await new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => rej(new Error('no se pudo cargar la imagen de la cabina')); i.src = this.urlFor(p.path); }); tex = new THREE.Texture(img); }
      else { if (document.fonts?.load) { try { await document.fonts.load('400 40px "Orbitron"'); } catch (e) { /* fallback */ } } tex = new THREE.CanvasTexture(drawCockpit(p.preset || 'nave', { trim: p.trim, hud: p.hud })); }
      tex.needsUpdate = true; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.anisotropy = 16;
      const mat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(p.tint || '#ffffff'), transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
      const mesh = new THREE.Mesh(equirectSphere(6), mat); mesh.renderOrder = 900; mesh.userData.layerId = layer.id; root.add(mesh); item.cmesh = mesh; item.mat = mat; item.kind = 'cockpit';
    } else if (layer.type === 'model') {
      const gltf = p.builtin ? { scene: makeBuiltin(p.builtin, p), animations: [] } : await loadGltf(this.loader, this.urlFor(p.path));
      const obj = gltf.scene;
      const box = new THREE.Box3().setFromObject(obj); const size = box.getSize(new THREE.Vector3()); const ctr = box.getCenter(new THREE.Vector3());
      const maxd = Math.max(size.x, size.y, size.z) || 1;
      obj.position.sub(ctr);
      const holder = new THREE.Group(); holder.add(obj); holder.scale.setScalar(1 / maxd);
      if (p.rotation_deg) holder.rotation.set(...p.rotation_deg.map((v) => v * D2R));
      obj.traverse((o) => { o.userData.layerId = layer.id; if (p.unlit && o.material) { const m = o.material; o.material = new THREE.MeshBasicMaterial({ map: m.map, color: m.color, transparent: m.transparent, opacity: m.opacity, side: m.side }); } });
      item.matNames = applyMaterials(obj, p, this.envI);
      item.matList = modelMaterials(obj).mats;
      const outer = new THREE.Group(); outer.add(holder); root.add(outer);
      item.model = outer; item.maxd = maxd;
      if (p.vehicle) {                                       // you ride it: centred on the viewer at real scale, seat = where your eyes are
        item.vehicle = true; holder.scale.setScalar((p.scale_m ?? 4) / maxd); const st = p.seat || [0, 0, 0];
        outer.position.set(st[0], -(st[1] ?? 0), -(st[2] ?? 0));   // seat x = right, y = up, z = forward (vehicle frame, +Z forward)
        if (p.yaw_deg) holder.rotation.y = p.yaw_deg * D2R;
      }
      item.animNames = (gltf.animations || []).map((a, i) => a.name || 'Animación ' + (i + 1));
      if (gltf.animations?.length) { item.mixer = new THREE.AnimationMixer(obj); const clip = gltf.animations[p.animation ?? 0] || gltf.animations[0]; item.mixer.clipAction(clip).play(); }
    } else if (layer.type === 'text3d') {
      const t3 = await makeText3d(p, this.urlFor);
      root.add(t3.group); item.model = t3.group; item.mat3 = t3.mat; item.setOp3 = t3.setOpacity; item.reveal = t3.reveal; item.kind = 'text3d';
      t3.group.traverse((o) => { o.userData.layerId = layer.id; });
    } else if (layer.type === 'fx3d') {
      const fx = makeFx3d(layer); root.add(fx.obj); item.fx = fx; item.kind = 'fx3d';
      fx.obj.traverse((o) => { o.userData.layerId = layer.id; });
    } else if (layer.type === 'particles') {
      const { pts, mat, coverage } = makeParticles(layer);
      if (p.sprite) {
        const img = await new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => rej(new Error('no se pudo cargar la imagen de la partícula')); i.src = this.urlFor(p.sprite); });
        const tex = new THREE.Texture(img); tex.needsUpdate = true; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
        mat.uniforms.uSprite.value = tex; mat.uniforms.uHasSprite.value = 1;
      }
      root.add(pts); item.pts = pts; item.pmat = mat; item.coverage = coverage;
    }
    if (layer.type !== 'cockpit' && !item.vehicle) { item.occL = { value: new THREE.Vector2(0, 0) }; patchObject(root, this.occ, item.occL); }
    this.scene.add(root);
    return item;
  }

  setPxScale(v) { this.pxScale = v; }

  // anchor direction in the OUTPUT frame (SPEC convention) at output frame k, or null if the layer cannot be placed now
  anchorDir(layer0, k) {
    const layer = withKeys(layer0, k);
    const a = layer.anchor || { mode: 'screen', lon_deg: 0, lat_deg: 0 };
    const base = lonlatToDir(a.lon_deg || 0, a.lat_deg || 0);
    if (a.mode === 'screen' || !a.mode) return base;
    const act = activeAt(this.tl, k);
    let c = a.clip ? act.find((x) => x.id === a.clip) : act[act.length - 1];
    if (!c && a.clip) {                                       // clip was split: pieces share one analysis, so the anchor still holds
      const ref = this.tl.clips.find((x) => x.id === a.clip) || (this.refCfg && this.refCfg[a.clip]);
      if (ref) c = act.find((x) => x.cfg.analysis === ref.cfg.analysis);
    }
    if (!c) return null;
    const ci = this.tl.clips.indexOf(c), tin = ci > 0 ? this.tl.trans[ci - 1] : null;
    if (tin && tin.type === 'portal_mesh' && k < c.off + (tin.frames | 0)) return null;   // add-on rule: a clip's layers appear once you arrive
    const f = Math.round(srcF(c, k));
    if (a.mode === 'world') {
      if (a.shot !== undefined && c.plan.shotOf(f) !== a.shot) return null;
      return c.plan.worldToOutput(f, base);
    }
    if (a.mode === 'track') {
      const an = this.analyses[c.id];
      const tr = (an.tracks || []).find((t) => t.id === a.track);
      if (!tr) return null;
      const i = f - tr.start;
      if (i < 0 || i >= tr.dirs.length) return null;
      return c.plan.camToOutput(f, tr.dirs[i]);
    }
    return base;
  }

  // set every object for output frame k (deterministic). props.follow = id of another layer: ride on top of it
  // (e.g. the pineapple on a flying 3D name), offset follow_up (in sizes of the leader) above it, same distance & facing.
  update(k) { this._update(k); this.followUp(); }
  followUp() {
    const byId = new Map(this.items.map((it) => [it.layer.id, it]));
    for (const it of this.items) {
      const fid = it.layer.props?.follow; if (!fid || !it.root.visible) continue; const lead = byId.get(fid); if (!lead || !lead.root.visible) { it.root.visible = false; continue; }
      const off = it.layer.props.follow_up ?? 0.55; const lw = lead.model ? lead.model.scale.x : 1;
      const yaxis = new THREE.Vector3(0, 1, 0).applyQuaternion(lead.root.quaternion);
      it.root.position.copy(lead.root.position).addScaledVector(yaxis, off * lw); it.root.quaternion.copy(lead.root.quaternion);
    }
  }
  _update(k) {
    const fps = this.tl.fps;
    for (const it of this.items) {
      const L = withKeys(it.layer, k); const root = it.root;
      const s = L.start ?? 0, e = L.end ?? 1e9;
      let vis = k >= s && k < e && L.enabled !== false;
      let dir = null;
      if (vis) { dir = this.anchorDir(L, k); vis = !!dir; }
      root.visible = vis;
      if (!vis) continue;
      if (it.occL) it.occL.value.set(this.project.occlusion?.on !== false && layerOccluded(L) ? 1 : 0, +(L.props?.occ_dist_m) || 0);
      const t = (k - s) / fps;
      let op = L.opacity ?? 1;
      const fi = L.fade_in ?? 0, fo = L.fade_out ?? 0;
      if (fi > 0) op *= Math.min(1, (k - s + 1) / fi);
      if (fo > 0 && e < 1e8) op *= Math.min(1, (e - k) / fo);
      const d3 = toThree(dir); const dv = new THREE.Vector3(...d3).normalize();
      const sizeDeg = L.size_deg ?? 20;
      const an = animState(L, k); op *= an.op;
      const wWorld = 2 * R_LAYER * Math.tan(Math.min(sizeDeg, 170) * D2R / 2) * an.sc;
      if (it.kind === 'cockpit' || it.vehicle) {                 // around the viewer, turned by the anchor (lon/lat/roll + keyframes)
        root.position.set(0, 0, 0); root.up.set(0, 1, 0); root.lookAt(dv); if (it.kind === 'cockpit') root.rotateY(Math.PI); root.rotateZ(-(L.roll_deg ?? 0) * D2R);
        if (it.kind === 'cockpit') it.mat.opacity = op;
        else {
          if (it.mixer) it.mixer.setTime(t * (L.props?.anim_speed ?? 1));
          it.model.traverse((o) => { if (o.material && 'opacity' in o.material) { o.material.transparent = op < 1 || o.material.transparent; o.material.opacity = op; } });
        }
      } else if (it.kind === 'text' || it.kind === 'image' || it.kind === 'model' || it.kind === 'text3d' || it.kind === 'screen' || it.kind === 'graphic') {
        if (it.gfx) {
          const n = Math.max(1, L.props?.anim_frames ?? 18); const st = { tin: (k - s + 1) / n, tout: e < 1e8 ? (e - k) / n : 1, rem: e < 1e8 ? (e - k) / fps : 99, t: (k - s) / fps };
          if (this.hover === L.id) st.hover = true; const key = needsRedrawKey(it.gfx.kind, st); if (key !== it.gfx.key) { it.gfx.key = key; drawGraphic(it.gfx.cv, { ...(L.props || {}), kind: it.gfx.kind }, st); it.gfx.tex.needsUpdate = true; }
        }
        if (it.vsync) it.vsync(k);
        const pos = dv.clone().multiplyScalar(R_LAYER);
        const up = Math.abs(dv.y) > 0.999 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0);
        if (an.dy) { const uo = up.clone().addScaledVector(dv, -up.dot(dv)).normalize(); pos.addScaledVector(uo, an.dy * wWorld); }
        if (L.props?.fly) {                       // «vuelo hacia la cámara»: real 3D path, from far and low, rising, passing over the viewer
          const F = L.props; const u = Math.min(1, Math.max(0, (k - s) / Math.max(1, (e < 1e8 ? e : s + 120) - s)));
          const ez = F.fly_ease === 'linear' ? u : u * u * (3 - 2 * u);
          const dist = (F.fly_from_m ?? 28) + ((F.fly_to_m ?? -3) - (F.fly_from_m ?? 28)) * ez;
          const hgt = (F.fly_h0_m ?? -1.5) + ((F.fly_h1_m ?? 3) - (F.fly_h0_m ?? -1.5)) * ez;
          pos.copy(dv).multiplyScalar(dist).addScaledVector(new THREE.Vector3(0, 1, 0), hgt);
        }
        root.position.copy(pos);
        root.up.copy(up); root.lookAt(0, 0, 0);
        it.lastUp = up;
        root.rotateZ(-((L.roll_deg ?? 0) + an.rl) * D2R);
        if (it.mesh) { it.mesh.scale.set(wWorld, wWorld, 1); it.mat.opacity = op; if (it.reveal) it.reveal.value = an.rv; if (it.frameMat) { if (it.frameMat.uniforms) it.frameMat.uniforms.uOp.value = op; else it.frameMat.opacity = op; } }
        if (it.kind === 'text3d') { it.model.scale.setScalar(wWorld); if (it.setOp3) it.setOp3(op); else it.mat3.opacity = op; it.reveal.value = an.rv; }
        else if (it.model) {
          it.model.scale.setScalar(wWorld);
          if (it.mixer) it.mixer.setTime(t * (L.props?.anim_speed ?? 1));
          const spin = (L.props?.spin_deg_s ?? 0) * t * D2R;
          if (spin) it.model.rotation.y = spin;
          it.model.traverse((o) => { if (o.material && 'opacity' in o.material) { o.material.transparent = op < 1 || o.material.transparent; o.material.opacity = op; } });
        }
      } else if (it.kind === 'fx3d') {
        if (it.fx.billboard) { root.position.copy(dv.clone().multiplyScalar(R_LAYER)); root.up.set(0, 1, 0); root.lookAt(0, 0, 0); root.rotateZ(-(L.roll_deg ?? 0) * D2R); it.fx.obj.scale.setScalar(wWorld); }
        else { root.position.set(0, 0, 0); if (it.fx.aim) root.quaternion.setFromUnitVectors(FWD3, dv); else root.quaternion.identity(); }
        it.fx.update(t, op, this.pxScale);
      } else if (it.kind === 'particles') {
        root.position.set(0, 0, 0);
        if (it.coverage === 'sphere') root.quaternion.identity();
        else root.quaternion.setFromUnitVectors(FWD3, dv);
        const u = it.pmat.uniforms;
        u.uTime.value = t; u.uOpacity.value = op; u.uPxScale.value = this.pxScale;
        const upLocal = new THREE.Vector3(0, 1, 0).applyQuaternion(root.quaternion.clone().invert());
        u.uUp.value.copy(upLocal);
      }
    }
  }

  pickables() { const out = []; for (const it of this.items) if (it.root.visible && it.kind !== 'particles' && it.kind !== 'cockpit' && !it.vehicle) out.push(it.root); return out; }
  dispose() { this.scene.traverse((o) => { o.geometry?.dispose?.(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.map?.dispose?.(); m.dispose?.(); }); }); }
}
