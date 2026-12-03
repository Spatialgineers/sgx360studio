// SGX360 Studio editor: 360 viewer (stabilized proxy video + shared OverlayScene), media bin, library, timeline, inspector, export.
import * as THREE from 'three';
import { gltfLoader } from './scene.js';
import { SGX_PACK, PACK_CATS } from './packs.js';
import { COCKPITS, drawCockpit } from './cockpit.js';
import { GFX_KINDS, GFX_DEFAULTS, drawGraphic, graphicCanvas } from './gfx.js';
import { OverlayScene, PARTICLE_PRESETS, PARTICLE_MOTIONS, BUILTIN_SHAPES, ANIMS, Portal, portalState, PORTAL_SHAPES, FONTS3D, TEXT3D_LOOKS } from './scene.js';
import { FX3D_KINDS } from './fx3d.js';
import { analyzeVideo, trackPointInVideo } from './analyze.js';
import { Input as MBInput, ALL_FORMATS as MB_FORMATS, UrlSource as MBUrl, BlobSource as MBBlob, EncodedPacketSink as MBPackets } from 'mediabunny';
import { loadLut, LUTS } from './compositor.js';
import { TRANSITIONS, TRANSITION_GROUPS, TRANS_LABEL, EFFECTS, transitionDefaults, compUniforms, COMP_UNIFORMS, COMP_GLSL, setTransition, setEffects, syncDefines } from './compositor.js';
import { exportMp4 as exportMp4Base, chooseCodec } from './export.js';
import { node as renderNode, buildRenderJob, NODE_URL, DESKTOP } from './rendernode.js';
import { MatteTex, setOcclusion, newStore, storeHas, detectPeople, cutObject, packStore, unpackStore, maskViewMesh, layerOccluded } from './occlusion.js';
import { makeProxy, PROXY_MIN_WIDTH } from './proxy.js';
import { playerHtml } from './xp_player.js';
import { reviewHtml, parseReview } from './review.js';
import { producerPackage } from './producer.js';
import { AI_MODES, aiGuide, variantsAsk, briefAsk, gridImage, fileJPEG } from './ai.js';
import { cameraTrack, blenderScript, cameraGlb } from './camexport.js';
import { AudioPlayer, unlockAudio, AUDIO_EXT, AUDIO_MIME, audioDuration, audioPlan, renderMix } from './audio.js';
import { initCloud, initLocal, blobIds, newProjectId, newKitId } from './cloud.js';
import { zipPack, zipRead } from './package.js';
import { buildTimeline, activeAt, transitionAt, titleAnalysis, isTitleClip, srcF } from './timeline.js';
import { lonlatToDir, dirToLonlat, toThree, fromThree, D2R, R2D, aimAngles, normAimKeys, aimQuatFromAngles, qapply, qconj, vnorm } from './plan.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KEY_PROPS, EASES, hasKeys, evalTrack, withKeys, setKey, removeKey, keyAt, allKeyFrames, shiftKeys, simplify } from './keys.js';
import { FLAT_FORMATS, REFRAME_MODES, REFRAME_DEFAULTS, REFRAME_UNIFORMS, REFRAME_GLSL, reframeOf, reframeAt, hasReframeKeys, applyReframe } from './reframe.js';
import { NADIR_DEFAULTS, nadirOf, nadirTexture, nadirWeight, setNadir, drawNadir } from './nadir.js';

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style') e.style.cssText = v; else if (v === false || v == null) continue; else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
};
const qs = new URLSearchParams(location.search);
const VP_OVERRIDE = qs.get('vp');                      // testing: use another proxy file for every clip
THREE.ColorManagement.enabled = false;
const STANDALONE = !!window.__SGX_STANDALONE__;          // hosted page: no local engine, files come from the user's disk
let DEMO_MEDIA = null;
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const IPAD = IOS && !/iPhone|iPod/.test(navigator.userAgent);
const TOUCH = (window.matchMedia?.('(pointer: coarse)').matches) || IOS;
const tapWord = (t) => (TOUCH ? String(t).replace(/Haz clic/g, 'Toca').replace(/haz clic/g, 'toca').replace(/Clic en/g, 'Toca').replace(/clic/g, 'toque') : t);
const FILES = {};                                          // standalone: basename -> blob URL (imported assets)
const baseName = (p) => String(p || '').split(/[\\/]/).pop();
const brandUrl = (n) => (STANDALONE ? (window.__SGX_BRAND__ || {})[n] || '' : '/web/brand/' + n);
const PACK_BASE = STANDALONE ? 'packs/' : '/web/packs/';
const assetUrl = (path) => (String(path).startsWith('brand/') ? brandUrl(baseName(path)) : String(path).startsWith('pack/') ? PACK_BASE + String(path).slice(5) + '.txt' : String(path).startsWith('kit/') ? (KITURL[String(path).slice(4)] || (S.cloudApi?.kind === 'cloud' ? '/_blob/' + String(path).slice(4) : '')) : STANDALONE ? (FILES[baseName(path)] || '') : '/project/' + path);
const TYPE_COLOR = { text: '#5d8fd0', text3d: '#ff8a3d', image: '#00ddff', model: '#fdcc0d', particles: '#ffbb00', effect: '#aaaaaa', fx3d: '#14d9ff', screen: '#7ee7ff', audio: '#b07cff', cockpit: '#8fd16a', graphic: '#ffd84d', hotspot: '#3dff9a' };
const FONTS = { 'Orbitron': '"Orbitron", system-ui, sans-serif', 'Space Grotesk': '"Space Grotesk", system-ui, sans-serif', 'Sistema (Inter/Arial)': 'Inter, "Helvetica Neue", Arial, sans-serif' };

// ---------------------------------------------------------------------------------------------- state
const S = {
  project: null, media: {}, analyses: {}, assets: [], tl: null, os: null, videos: {}, textures: {},
  k: 0, playing: false, t0: 0, k0: 0, sel: null, selClip: null, place: false, flat: false, mini: true,
  yaw: 0, pitch: 0, fov: 85, undo: [], lastUndo: 0, dirty: false, saveT: null, zmul: 1, fit: 4, secOpen: {}, tab: 'media',
  units: 's', selTrans: null, pulse: null, dragSpec: null,
  rf: { on: false, free: false, fov: 85, pfov: 240 }, nadirTex: null,
};
const status = (t) => { $('#status').textContent = t; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fps = () => S.tl?.fps || 30;
const total = () => S.tl?.total || 0;
const clipCfg = (id) => S.project.clips.find((x) => x.id === id);
const mediaOf = (cfg) => (isTitleClip(cfg) ? { key: cfg.id, name: cfg.name || (cfg.id === 'outro' ? 'Outro' : 'Intro'), an: titleAnalysis(cfg), title: true, synthetic: false } : S.media[cfg.analysis]);
const hex = (n) => new THREE.Color(n);

// ---------------------------------------------------------------------------------------------- viewer
const cv = $('#cv');
const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, preserveDrawingBuffer: true });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.autoClear = false;
const cam = new THREE.PerspectiveCamera(S.fov, 1, 0.05, 200); cam.rotation.order = 'YXZ';
const flatCam = new THREE.OrthographicCamera(-1, 1, 0.5, -0.5, 0, 10);
const miniCam = new THREE.OrthographicCamera(-1, 1, 0.5, -0.5, 0, 10);
const bgScene = new THREE.Scene(), flatScene = new THREE.Scene(), miniScene = new THREE.Scene();
const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); blank.needsUpdate = true;
let VW = 1, VH = 1;

const U = { ...compUniforms(blank), uFlat: { value: 0 } };
const mat = new THREE.ShaderMaterial({
  defines: { TT: 0 }, uniforms: U, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
  vertexShader: `varying vec3 vDir; varying vec2 vUv; void main(){ vDir = position; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: COMP_UNIFORMS + `uniform float uFlat; varying vec3 vDir; varying vec2 vUv;` + COMP_GLSL + `
  void main(){
    vec3 d;
    if (uFlat > 0.5) { float lon=(vUv.x-0.5)*6.2831853, lat=(vUv.y-0.5)*3.14159265; d = vec3(cos(lat)*sin(lon), sin(lat), cos(lat)*cos(lon)); }
    else { d = normalize(vec3(vDir.x, vDir.y, -vDir.z)); }
    gl_FragColor = vec4(sgxComposite(d, vUv), 1.0);
  }`,
});
const sphere = new THREE.Mesh(new THREE.SphereGeometry(50, 96, 48), mat); bgScene.add(sphere);
// portal transition preview: the portal mesh writes the stencil, then the NEXT clip's sphere is drawn only there
const portalScene = new THREE.Scene();
const portalMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
  stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp });
const UB = { ...U, tA: U.tB, mA: U.mB, uType: { value: 0 }, uP: { value: 0 } };
const matB = new THREE.ShaderMaterial({ defines: { TT: 0 }, uniforms: UB, vertexShader: mat.vertexShader, fragmentShader: mat.fragmentShader, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
  stencilWrite: true, stencilRef: 1, stencilFunc: THREE.EqualStencilFunc, stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp });
const sphereB = new THREE.Mesh(sphere.geometry, matB); sphereB.renderOrder = 2; portalScene.add(sphereB);
const PORTALS = {};
function portalFor(params) {
  const P = new Portal(params, assetUrl); const have = PORTALS[P.key];
  if (have) return have.ready ? have : null;
  PORTALS[P.key] = P;
  P.load().then(() => { P.setMaterial(portalMat); P.root.traverse((o) => { if (o.isMesh) o.renderOrder = 1; }); portalScene.add(P.root); P.ready = true; });   // meshes only: a Group's renderOrder would become its groupOrder
  return null;
}
// title clips (intro / outro): generated equirect background, same formula as the renderer (sgx360/render.py)
function titleCanvas(bg = {}, o = {}) {
  const hi = bg.mode !== 'gradient' && bg.mode !== 'color'; const W = bg.mode === 'image' && bg.image ? (o.max || 4096) : hi ? 2048 : 1024, H = W / 2;   // a 360 photo keeps its detail
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  const hx = (h, d) => { const m = /^#?([0-9a-f]{6})$/i.exec(h || d) || /^#?([0-9a-f]{6})$/i.exec(d); const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const top = hx(bg.top, '#1a3050'), bot = hx(bg.bottom, '#00000d'), flat = hx(bg.color || bg.top, '#1a3050'); const k = bg.strength ?? 1;
  for (let y = 0; y < H; y++) {
    const lat = (0.5 - (y + 0.5) / H) * Math.PI; let t = clamp((Math.sin(lat) + 0.35) / 0.95, 0, 1); t = t * t * (3 - 2 * t);
    const col = (bg.mode === 'color' ? flat : bot.map((b, i) => b + (top[i] - b) * t)).map((v) => Math.round(clamp(v * k, 0, 255)));
    g.fillStyle = `rgb(${col.join(',')})`; g.fillRect(0, y, W, 1);
  }
  let a = ((bg.seed ?? 1) * 2654435761) >>> 0; const rnd = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const px = (lon, lat) => [(lon / (2 * Math.PI) + 0.5) * W, (0.5 - lat / Math.PI) * H];
  if (bg.mode === 'space' && (bg.nebula ?? 0.7) > 0) {                // soft nebula clouds (drawn twice across the seam)
    const pal = ['#1d3b8f', '#5a2a8a', '#0e6d7a', '#2a4fd1', '#7a1f5c']; g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 7; i++) {
      const [x, y] = px((rnd() * 2 - 1) * Math.PI, (rnd() * 2 - 1) * 0.9); const r = H * (0.12 + rnd() * 0.25); const col = pal[i % pal.length]; const al = (0.10 + rnd() * 0.18) * (bg.nebula ?? 0.7);
      for (const dx of [-W, 0, W]) { const gr = g.createRadialGradient(x + dx, y, 0, x + dx, y, r); gr.addColorStop(0, col + Math.round(al * 255).toString(16).padStart(2, '0')); gr.addColorStop(1, col + '00'); g.fillStyle = gr; g.beginPath(); g.ellipse(x + dx, y, r * 1.6, r, 0, 0, Math.PI * 2); g.fill(); }
    }
    g.globalCompositeOperation = 'source-over';
  }
  if (bg.mode === 'grid') {                                          // holographic floor: meridians + distance rings, horizon glow
    const gc = hx(bg.grid, '#00ddff'); const rgba = (al) => `rgba(${gc.join(',')},${al.toFixed(3)})`;
    const hg = g.createLinearGradient(0, H / 2 - H * 0.04, 0, H / 2 + H * 0.04); hg.addColorStop(0, rgba(0)); hg.addColorStop(0.5, rgba(0.55)); hg.addColorStop(1, rgba(0)); g.fillStyle = hg; g.fillRect(0, H / 2 - H * 0.04, W, H * 0.08);
    g.lineWidth = Math.max(1, W / 1400);
    for (let lonD = -180; lonD < 180; lonD += 10) { const x = px(lonD * D2R, 0)[0]; const gr = g.createLinearGradient(0, H / 2, 0, H); gr.addColorStop(0, rgba(0)); gr.addColorStop(0.35, rgba(0.35)); gr.addColorStop(1, rgba(0.6)); g.strokeStyle = gr; g.beginPath(); g.moveTo(x, H / 2); g.lineTo(x, H); g.stroke(); }
    for (let r = 1; r < 40; r *= 1.35) { const y = px(0, -Math.atan(1 / r))[1]; g.strokeStyle = rgba(Math.min(0.6, 0.9 / r + 0.04)); g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  }
  const wrap = (fn) => { for (const dx of [-W, 0, W]) fn(dx); };                    // draw across the seam
  if (bg.mode === 'sky' || bg.mode === 'ocean') {                                   // sky: sun + soft clouds; ocean: sea under the horizon
    const [sx, sy] = px((bg.sun_lon ?? 35) * D2R, (bg.sun_lat ?? 28) * D2R);
    wrap((dx) => { const gr = g.createRadialGradient(sx + dx, sy, 0, sx + dx, sy, H * 0.45); gr.addColorStop(0, 'rgba(255,250,225,0.95)'); gr.addColorStop(0.04, 'rgba(255,244,200,0.9)'); gr.addColorStop(0.2, 'rgba(255,230,170,0.25)'); gr.addColorStop(1, 'rgba(255,230,170,0)'); g.fillStyle = gr; g.fillRect(sx + dx - H * 0.45, sy - H * 0.45, H * 0.9, H * 0.9); });
    const nC = Math.round(45 * (bg.clouds ?? 1));
    for (let i = 0; i < nC; i++) { const lon = (rnd() * 2 - 1) * Math.PI, lat = (4 + rnd() * 46) * D2R; const [x, y] = px(lon, lat); const r = H * (0.03 + rnd() * 0.07); const st = 1 / Math.max(Math.cos(lat), 0.2);
      wrap((dx) => { for (let j = 0; j < 5; j++) { const ox = (rnd() - 0.5) * r * 3 * st, oy = (rnd() - 0.5) * r * 0.8; const gr = g.createRadialGradient(x + dx + ox, y + oy, 0, x + dx + ox, y + oy, r); gr.addColorStop(0, 'rgba(255,255,255,0.38)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.ellipse(x + dx + ox, y + oy, r * 1.8 * st, r, 0, 0, Math.PI * 2); g.fill(); } }); }
    if (bg.mode === 'ocean') {
      const sea = hx(bg.sea, '#0b3a5c'); const gr = g.createLinearGradient(0, H / 2, 0, H); gr.addColorStop(0, `rgb(${sea.map((v) => Math.min(255, v + 60)).join(',')})`); gr.addColorStop(1, `rgb(${sea.map((v) => Math.round(v * 0.35)).join(',')})`); g.fillStyle = gr; g.fillRect(0, H / 2, W, H / 2);
      for (let i = 0; i < 2600; i++) { const lat = -Math.pow(rnd(), 1.6) * 1.3; const lon = (rnd() * 2 - 1) * Math.PI; const [x, y] = px(lon, lat); const len = (W / 300) * (0.4 + Math.cos(lat) * 2) * (0.5 + rnd()); const near = Math.abs(lon - (bg.sun_lon ?? 35) * D2R) < 0.35 && lat > -0.5;
        g.fillStyle = near ? `rgba(255,236,190,${(0.25 + rnd() * 0.5).toFixed(2)})` : `rgba(210,235,255,${(0.04 + rnd() * 0.12).toFixed(2)})`; g.fillRect(x - len / 2, y, len, Math.max(1, W / 2048)); }
      const hz = g.createLinearGradient(0, H / 2 - H * 0.015, 0, H / 2 + H * 0.015); hz.addColorStop(0, 'rgba(255,255,255,0)'); hz.addColorStop(0.5, 'rgba(235,245,255,0.45)'); hz.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = hz; g.fillRect(0, H / 2 - H * 0.015, W, H * 0.03);
    }
  }
  if (bg.mode === 'aurora') {                                                       // northern lights: soft vertical curtains swaying round the sky
    g.globalCompositeOperation = 'lighter'; const c1 = hx(bg.c1, '#2bff9a'), c2 = hx(bg.c2, '#8a4dff');
    for (let b = 0; b < 3; b++) { const ph = rnd() * 6, base = (18 + b * 9 + rnd() * 6) * D2R, amp = 0.12 + rnd() * 0.1, top = (14 + rnd() * 16) * D2R;
      for (let x = 0; x < W; x += 2) { const lon = (x / W - 0.5) * 2 * Math.PI; const lat0 = base + amp * Math.sin(lon * 2 + ph) + 0.05 * Math.sin(lon * 7 + ph * 2); const a = Math.pow(0.5 + 0.5 * Math.sin(lon * 5 + ph * 3), 2) * (0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(lon * 13 + ph), 2));
        const y0 = px(0, lat0)[1], y1 = px(0, lat0 + top)[1]; const gr = g.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, `rgba(${c1.join(',')},${(0.32 * a).toFixed(3)})`); gr.addColorStop(0.5, `rgba(${c1.map((v, i) => Math.round((v + c2[i]) / 2)).join(',')},${(0.16 * a).toFixed(3)})`); gr.addColorStop(1, `rgba(${c2.join(',')},0)`); g.fillStyle = gr; g.fillRect(x, y1, 2, y0 - y1); } }
    g.globalCompositeOperation = 'source-over';
    const gnd = g.createLinearGradient(0, H / 2 + H * 0.02, 0, H); gnd.addColorStop(0, '#05080a'); gnd.addColorStop(1, '#000'); g.fillStyle = gnd; g.fillRect(0, H / 2 + H * 0.02, W, H / 2);
    g.fillStyle = '#05080a'; for (let x = 0; x < W; x += 6) { const h2 = H * (0.01 + 0.025 * Math.abs(Math.sin(x * 0.013) * Math.sin(x * 0.0041 + 1))); g.fillRect(x, H / 2 + H * 0.02 - h2, 6, h2 + 1); }     // treeline
  }
  if (bg.mode === 'neon') {                                                         // synthwave: striped sun on the horizon + magenta grid
    const sc = hx(bg.sun, '#ff6ad5'), gc = hx(bg.grid, '#ff2bd6'); const [cx, cy] = px(0, 0); const R = H * 0.16;
    for (const dx of [0]) { const gr = g.createLinearGradient(0, cy - R, 0, cy); gr.addColorStop(0, '#ffd36a'); gr.addColorStop(1, `rgb(${sc.join(',')})`); g.save(); g.beginPath(); g.arc(cx + dx, cy, R, Math.PI, 0); g.closePath(); g.clip(); g.fillStyle = gr; g.fillRect(cx - R, cy - R, R * 2, R); g.fillStyle = 'rgba(10,0,25,1)'; for (let i = 0; i < 7; i++) { const yy = cy - R * 0.5 + i * R * 0.08; g.fillRect(cx - R, yy, R * 2, R * 0.012 * (i + 1)); } g.restore(); }
    const glow = g.createRadialGradient(cx, cy, R * 0.8, cx, cy, R * 3); glow.addColorStop(0, `rgba(${sc.join(',')},0.35)`); glow.addColorStop(1, `rgba(${sc.join(',')},0)`); g.fillStyle = glow; g.fillRect(cx - R * 3, cy - R * 3, R * 6, R * 3);
    g.fillStyle = '#0a0014'; g.fillRect(0, H / 2, W, H / 2); const rgba = (al) => `rgba(${gc.join(',')},${al.toFixed(3)})`; g.lineWidth = Math.max(1, W / 1200);
    for (let lonD = -180; lonD < 180; lonD += 7.5) { const x = px(lonD * D2R, 0)[0]; const gr = g.createLinearGradient(0, H / 2, 0, H); gr.addColorStop(0, rgba(0.1)); gr.addColorStop(1, rgba(0.9)); g.strokeStyle = gr; g.beginPath(); g.moveTo(x, H / 2); g.lineTo(x, H); g.stroke(); }
    for (let r = 1; r < 60; r *= 1.28) { const y = px(0, -Math.atan(1 / r))[1]; g.strokeStyle = rgba(Math.min(0.9, 1.2 / r + 0.05)); g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    const hz = g.createLinearGradient(0, H / 2 - 6, 0, H / 2 + 6); hz.addColorStop(0, rgba(0)); hz.addColorStop(0.5, rgba(1)); hz.addColorStop(1, rgba(0)); g.fillStyle = hz; g.fillRect(0, H / 2 - 6, W, 12);
  }
  if ((bg.mode === 'space' || bg.mode === 'grid' || bg.mode === 'aurora' || bg.mode === 'neon') && (bg.stars ?? 0.8) > 0) {   // stars, uniform on the sphere and round on it
    const n = Math.round(4000 * (bg.stars ?? 0.8)); const tints = ['255,255,255', '200,220,255', '255,236,200', '170,200,255'];
    for (let i = 0; i < n; i++) {
      const lat = Math.asin(rnd() * 2 - 1), lon = (rnd() * 2 - 1) * Math.PI; if (bg.mode !== 'space' && lat < 0.02) continue;
      const [x, y] = px(lon, lat); const r = (0.35 + Math.pow(rnd(), 7) * 2.4) * (W / 2048); const b = 0.35 + rnd() * 0.65;
      g.fillStyle = `rgba(${tints[i % 4]},${b.toFixed(2)})`; g.beginPath(); g.ellipse(x, y, r / Math.max(Math.cos(lat), 0.06), r, 0, 0, Math.PI * 2); g.fill();
    }
  }
  if (bg.mode === 'image' && bg.image) {                             // your own 360 photo (equirectangular) as the room
    c.ready = new Promise((res) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => { g.drawImage(im, 0, 0, W, H); res(c); }; im.onerror = () => res(c); im.src = assetUrl(bg.image); });
  }
  return c;
}
const plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 1), mat); plane.position.set(0, 0, -1); flatScene.add(plane);
const miniPlane = new THREE.Mesh(new THREE.PlaneGeometry(2, 1), mat); miniPlane.position.set(0, 0, -1); miniScene.add(miniPlane);

function resize() {
  const r = $('#view').getBoundingClientRect(); VW = Math.max(1, r.width); VH = Math.max(1, r.height);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(VW, VH, false);
  cam.aspect = VW / VH; cam.updateProjectionMatrix();
  const a = VW / VH; const h = a > 2 ? 0.5 : 1 / a; const w = a > 2 ? a / 2 : 1;
  flatCam.left = -w; flatCam.right = w; flatCam.top = h; flatCam.bottom = -h; flatCam.updateProjectionMatrix();
  const fit = Math.min(w / 1, h / 0.5); plane.scale.setScalar(fit);
  renderTimeline();
}
new ResizeObserver(resize).observe($('#view'));

function videoFor(clipId) {
  if (S.videos[clipId]) return S.videos[clipId];
  const cfg = clipCfg(clipId);
  if (isTitleClip(cfg)) {                                     // no video: a still generated background
    const v = { fake: true, readyState: 4, paused: true, currentTime: 0, bgKey: JSON.stringify(cfg.background || {}), pause() {}, play() { return Promise.resolve(); }, addEventListener() {}, removeEventListener() {}, removeAttribute() {}, load() {} };
    const tc = titleCanvas(cfg.background); const t = new THREE.CanvasTexture(tc); t.colorSpace = THREE.NoColorSpace; t.wrapS = THREE.RepeatWrapping; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
    tc.ready?.then(() => { t.needsUpdate = true; draw(); });
    S.videos[clipId] = v; S.textures[clipId] = t; return v;
  }
  const m = mediaOf(cfg);
  const v = document.createElement('video');
  if (m.proxyUrl || m.url) v.src = m.proxyUrl || m.url; v.muted = true; v.playsInline = true; v.preload = 'auto'; v.loop = false; v.crossOrigin = 'anonymous';
  v.addEventListener('error', () => {
    if (m.fallback && v.src !== m.fallback) { v.src = m.fallback; return; }       // blob: blocked? use the inline data: URI
    status('No se pudo leer el video en este navegador');
  });
  if (v.requestVideoFrameCallback) { const cb = (now, md) => { v._mt = md.mediaTime; v.requestVideoFrameCallback(cb); }; v.requestVideoFrameCallback(cb); }   // the frame really on screen
  const t = new THREE.VideoTexture(v); t.colorSpace = THREE.NoColorSpace; t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = false;
  t.wrapS = THREE.RepeatWrapping;
  S.videos[clipId] = v; S.textures[clipId] = t;
  return v;
}
const srcFps = (c) => c.an.source?.fps || 30;
const clipTime = (c, k) => (srcF(c, k) + 0.5) / srcFps(c);

function setUniforms(k) {
  const act = activeAt(S.tl, k); occPreview(k);
  S.portalActive = null; setEffects(U, S.project.layers, k, fps());
  { const N = nadirOf(S.project); setNadir(U, N, S.nadirTex ? nadirWeight(N, act, transitionAt(S.tl, k), isTitleClip) : 0, S.nadirTex); }
  if (!act.length) { U.tA.value = blank; setTransition(U, null); return; }
  const set = (slot, c) => {
    let f = srcF(c, k);
    const v = S.videos[c.id];                                   // playing: stabilize the frame the video is SHOWING (it can lag the clock by a frame or two)
    if (S.playing && v && !v.paused && v._mt != null) { const fv = Math.round(v._mt * srcFps(c)); if (Math.abs(fv - f) < srcFps(c)) f = fv; }
    U['m' + slot].value.set(...c.plan.M(clamp(f, 0, c.plan.n - 1)));
    U['t' + slot].value = S.textures[c.id] || blank;
  };
  const A = act[0], B = act[1];
  set('A', A);
  const tr = transitionAt(S.tl, k);
  if (B && tr) {
    set('B', B);
    if (setTransition(U, tr) === 'portal') {                  // portal: A everywhere, B through the portal (stencil pass in draw)
      const st = portalState(tr.params, tr.p); U.uType.value = 0;
      if (st.full) set('A', B); else S.portalActive = { st, params: tr.params || {} };
    }
  } else { setTransition(U, null); if (B) set('A', B); }
}

const rd = { lon: $('#rLon'), lat: $('#rLat'), fov: $('#rFov') };
function draw() {
  if (!S.tl) return;
  const k = clamp(Math.round(S.k), 0, Math.max(0, total() - 1));
  for (const c of activeAt(S.tl, k)) { const t = S.textures[c.id], v = S.videos[c.id]; if (t && v && !v.fake && v.readyState >= 2) t.needsUpdate = true; }
  setUniforms(k); syncDefines(mat, U); syncDefines(matB, UB);
  if (renderer.xr.isPresenting) {                            // VR: the headset drives the camera; no minimap, no viewport
    U.uFlat.value = 0; renderer.clear(); renderer.render(bgScene, cam);
    if (S.portalActive) { const P = portalFor(S.portalActive.params); if (P) { Object.values(PORTALS).forEach((x) => { x.root.visible = false; }); P.apply(S.portalActive.st); renderer.clearStencil(); renderer.render(portalScene, cam); } }
    if (S.os) { S.os.update(k); S.os.setPxScale(900); renderer.clearDepth(); renderer.render(S.os.scene, cam); }
    return;
  }
  renderer.setScissorTest(false); renderer.setViewport(0, 0, VW, VH); renderer.clear();
  U.uFlat.value = S.flat ? 1 : 0;
  const rfOn = S.rf.on && !S.flat && !S.xp; let rfCamNow = null;
  if (rfOn) {                                                // reencuadre: the view follows the framing camera (unless you are aiming it)
    const R = reframeOf(S.project);
    if (S.rec?.kind === 'reframe' || S.rf.free) rfCamNow = rfCurrent();
    else { rfCamNow = reframeAt(R, k); S.yaw = -rfCamNow.lon * D2R; S.pitch = rfCamNow.lat * D2R; if (R.mode === 'normal') S.rf.fov = rfCamNow.fov; else S.rf.pfov = rfCamNow.fov; }
  }
  if (S.flat) { renderer.render(flatScene, flatCam); }
  else if (rfOn && rfCamNow.mode !== 'normal') { drawPlanet(k, rfCamNow); }
  else {
    const fovV = rfOn ? rfCamFov() : S.fov;
    cam.rotation.set(S.pitch, S.yaw, 0); cam.fov = fovV; cam.updateProjectionMatrix();
    renderer.render(bgScene, cam);
    if (S.portalActive) {
      const P = portalFor(S.portalActive.params);
      if (P) { Object.values(PORTALS).forEach((x) => { x.root.visible = false; }); P.apply(S.portalActive.st); renderer.clearStencil(); renderer.render(portalScene, cam); }
    }
    if (S.os) {
      S.os.update(k);
      const h = renderer.domElement.height; S.os.setPxScale((h / 2) / Math.tan(cam.fov * D2R / 2));
      selectionBox(k);
      renderer.clearDepth(); renderer.render(S.os.scene, cam);
    }
  }
  drawRfMask(rfOn ? rfCamNow : null);
  if (S.mini) {                                              // equirect mini-map: same shader, scissored into the corner
    const r = $('#mini').getBoundingClientRect(), vr = $('#view').getBoundingClientRect();
    const x = r.left - vr.left, y = vr.bottom - r.bottom;
    renderer.setScissorTest(true); renderer.setViewport(x, y, r.width, r.height); renderer.setScissor(x, y, r.width, r.height);
    U.uFlat.value = 1; renderer.render(miniScene, miniCam);
    renderer.setScissorTest(false); renderer.setViewport(0, 0, VW, VH);
    drawMini2D(k);
  }
  const [lo, la] = dirToLonlat(viewDir());
  const a = lo.toFixed(0) + '°', b = la.toFixed(0) + '°', c = S.fov.toFixed(0) + '°';
  if (rd.lon.textContent !== a) rd.lon.textContent = a; if (rd.lat.textContent !== b) rd.lat.textContent = b; if (rd.fov.textContent !== c) rd.fov.textContent = c;
}

// mini-map overlay (2D): viewport rectangle + layer pins
const miniCv = $('#miniCv'); const mctx = miniCv.getContext('2d');
let miniPins = [];
function drawMini2D(k) {
  const w = miniCv.clientWidth, h = miniCv.clientHeight, dpr = Math.min(devicePixelRatio, 2);
  if (miniCv.width !== Math.round(w * dpr)) { miniCv.width = Math.round(w * dpr); miniCv.height = Math.round(h * dpr); }
  mctx.setTransform(dpr, 0, 0, dpr, 0, 0); mctx.clearRect(0, 0, w, h);
  mctx.strokeStyle = 'rgba(255,255,255,.14)'; mctx.lineWidth = 1; mctx.beginPath();
  for (const lon of [-90, 0, 90]) { const x = (lon / 360 + 0.5) * w; mctx.moveTo(x, 0); mctx.lineTo(x, h); }
  mctx.moveTo(0, h / 2); mctx.lineTo(w, h / 2); mctx.stroke();
  const [lo, la] = dirToLonlat(viewDir());
  const hx = Math.atan(Math.tan(S.fov * D2R / 2) * (VW / VH)) * R2D, hy = S.fov / 2;
  mctx.strokeStyle = '#fdcc0d'; mctx.lineWidth = 1.5; mctx.shadowColor = 'rgba(253,204,13,.8)'; mctx.shadowBlur = 5;
  const y0 = (0.5 - clamp(la + hy, -90, 90) / 180) * h, y1 = (0.5 - clamp(la - hy, -90, 90) / 180) * h;
  for (const off of [-360, 0, 360]) {
    const x0 = ((lo - hx + off) / 360 + 0.5) * w, x1 = ((lo + hx + off) / 360 + 0.5) * w;
    if (x1 < 0 || x0 > w) continue; mctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
  }
  mctx.shadowBlur = 0; miniPins = [];
  if (S.os) for (const L of S.project.layers) {
    if (L.enabled === false || k < (L.start ?? 0) || k >= (L.end ?? 1e9)) continue;
    let d = null; try { d = L.type === 'effect' || L.type === 'audio' ? null : S.os.anchorDir(L, k); } catch (e) { d = null; }
    if (!d) continue;
    const [pl, pb] = dirToLonlat(d); const x = (pl / 360 + 0.5) * w, y = (0.5 - pb / 180) * h;
    miniPins.push({ id: L.id, x, y });
    mctx.fillStyle = TYPE_COLOR[L.type] || '#fff'; mctx.strokeStyle = '#050505'; mctx.lineWidth = 1;
    mctx.beginPath(); mctx.arc(x, y, L.id === S.sel ? 4.5 : 3, 0, 7); mctx.fill(); mctx.stroke();
    if (L.id === S.sel) { mctx.strokeStyle = '#fff'; mctx.beginPath(); mctx.arc(x, y, 7, 0, 7); mctx.stroke(); }
  }
}
(() => {
  const m = $('#mini'); let on = false;
  const look = (e) => {
    const r = m.getBoundingClientRect(); const u = clamp((e.clientX - r.left) / r.width, 0, 1), v = clamp((e.clientY - r.top) / r.height, 0, 1);
    S.yaw = -((u - 0.5) * 360) * D2R; S.pitch = clamp((0.5 - v) * 180 * D2R, -1.5, 1.5); if (S.flat) { S.flat = false; $('#bFlat').classList.remove('is-active'); }
  };
  m.addEventListener('pointerdown', (e) => {
    e.stopPropagation(); m.setPointerCapture(e.pointerId);
    const r = m.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    const hit = miniPins.find((p) => Math.hypot(p.x - px, p.y - py) < 8);
    if (hit) { select(hit.id); return; }
    on = true; look(e);
  });
  m.addEventListener('pointermove', (e) => { if (on) look(e); });
  m.addEventListener('pointerup', () => { on = false; });
})();

// selection outline: small ring around the selected layer
let ring = null;
function selectionBox(k) {
  if (!ring) {
    ring = new THREE.Mesh(new THREE.RingGeometry(0.47, 0.5, 48), new THREE.MeshBasicMaterial({ color: 0xfdcc0d, depthTest: false, transparent: true, opacity: 0.95, side: THREE.DoubleSide }));
    ring.renderOrder = 999;
  }
  S.os.scene.remove(ring);
  const L = S.project.layers.find((l) => l.id === S.sel);
  if (!L || L.type === 'effect' || L.type === 'audio' || S.xp) return;
  const it = S.os.items.find((x) => x.layer === L);
  if (!it || !it.root.visible) return;
  const d = S.os.anchorDir(L, k); if (!d) return;
  const dv = new THREE.Vector3(...toThree(d)).normalize();
  const size = 2 * 10 * Math.tan(Math.min(withKeys(L, k).size_deg ?? 20, 170) * D2R / 2);
  ring.position.copy(dv.clone().multiplyScalar(9.9)); ring.up.set(0, 1, 0); ring.lookAt(0, 0, 0); ring.scale.setScalar(Math.max(size * 0.9, 0.4));
  const pu = S.pulse && S.pulse.id === L.id ? (performance.now() - S.pulse.t0) / 1600 : 2;      // "here it is" flash after adding / going to it
  if (pu < 1) { ring.scale.multiplyScalar(1 + 0.45 * Math.abs(Math.sin(pu * Math.PI * 3)) * (1 - pu)); ring.material.color.set(0x00ddff); } else ring.material.color.set(0xfdcc0d);
  S.os.scene.add(ring);
}

// ---------------------------------------------------------------------------------------------- reencuadre preview (flat cut-outs)
// ▭ Encuadre: the viewer shows the frame of a flat 16:9 / 9:16 / 1:1 video cut out of the 360. Drag to aim it, zoom to
// frame it, ◆ to key it or ⏺ to record it while the film plays. Tiny planet / rabbit hole are drawn with the export's GLSL.
const UR = { uView: { value: new THREE.Matrix3() }, uProj: { value: new THREE.Vector4(1, 1, 0, 1) }, tOver: { value: null }, uHasOver: { value: 0 } };
const rfMat = new THREE.ShaderMaterial({ defines: { TT: 0 }, uniforms: { ...U, ...UR }, depthTest: false, depthWrite: false,
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: COMP_UNIFORMS + REFRAME_UNIFORMS + 'uniform samplerCube tOver; uniform float uHasOver; varying vec2 vUv;' + COMP_GLSL + REFRAME_GLSL + `
  void main(){ vec3 d = reframeDir(vUv); vec3 c = sgxComposite(d, vUv);
    if (uHasOver > 0.5) { vec4 ov = textureCube(tOver, vec3(d.x, d.y, -d.z)); c = ov.rgb + c * (1.0 - ov.a); }
    gl_FragColor = vec4(c, 1.0); }` });
const rfScene = new THREE.Scene(); rfScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), rfMat)); const rfOrtho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
let rfCube = null;
const rfFmt = () => FLAT_FORMATS[reframeOf(S.project).format] || FLAT_FORMATS['16:9'];
function rfRect() {                                              // the output frame inside the viewer (CSS px), clear of the HUD and the bar
  const F = rfFmt(); const a = F.w / F.h; const bar = $('#rfbar'); const bh = bar && !bar.hidden ? bar.offsetHeight + 18 : 12; const top = VH > 360 ? 44 : 10;
  const aw = VW * 0.94, ah = Math.max(80, VH - top - bh); let w = aw, h = w / a; if (h > ah) { h = ah; w = h * a; }
  return { x: (VW - w) / 2, y: top + (ah - h) / 2, w, h, a };
}
const rfCamFov = () => { const r = rfRect(); return 2 * Math.atan(Math.tan(clamp(S.rf.fov, 10, 150) * D2R / 2) * VH / r.h) * R2D; };
function rfCurrent() { const R = reframeOf(S.project); const lon = ((((-S.yaw * R2D) + 180) % 360) + 360) % 360 - 180, lat = S.pitch * R2D; return { mode: R.mode, lon, lat, fov: R.mode === 'normal' ? S.rf.fov : S.rf.pfov, roll: R.roll || 0 }; }
function rfZoom(f, base) { const R = reframeOf(S.project); S.rf.free = S.rec?.kind !== 'reframe' ? true : S.rf.free; if (R.mode === 'normal') S.rf.fov = clamp((base ?? S.rf.fov) * f, 15, 130); else S.rf.pfov = clamp((base ?? S.rf.pfov) * f, 90, 330); renderRfBar(true); }
function drawPlanet(k, camNow) {                                 // tiny planet / rabbit hole: the export shader on a quad, inside the frame
  const r = rfRect(); const px = renderer.getPixelRatio();
  applyReframe(UR, camNow, r.a); syncDefines(rfMat, U);
  let any = false;
  if (S.os) {
    S.os.update(k); any = S.os.items.some((it) => it.root.visible);
    if (any) {
      if (!rfCube) rfCube = { rt: new THREE.WebGLCubeRenderTarget(512, { generateMipmaps: false, minFilter: THREE.LinearFilter }), cam: null };
      if (!rfCube.cam) rfCube.cam = new THREE.CubeCamera(0.1, 200, rfCube.rt);
      S.os.setPxScale(256); renderer.setClearColor(0x000000, 0); rfCube.cam.update(renderer, S.os.scene); renderer.setClearColor(0x000000, 1); UR.tOver.value = rfCube.rt.texture;
    }
  }
  UR.uHasOver.value = any ? 1 : 0;
  renderer.setViewport(r.x, VH - r.y - r.h, r.w, r.h); renderer.setScissor(r.x, VH - r.y - r.h, r.w, r.h); renderer.setScissorTest(true);
  renderer.render(rfScene, rfOrtho); renderer.setScissorTest(false); renderer.setViewport(0, 0, VW, VH); void px;
}
function drawRfMask(camNow) {
  const c = $('#rfMask'); if (!c) return; if (!camNow) { if (!c.hidden) c.hidden = true; return; }
  c.hidden = false; const dpr = Math.min(devicePixelRatio, 2); if (c.width !== Math.round(VW * dpr) || c.height !== Math.round(VH * dpr)) { c.width = Math.round(VW * dpr); c.height = Math.round(VH * dpr); }
  const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, VW, VH);
  const r = rfRect(); g.fillStyle = camNow.mode === 'normal' ? 'rgba(0,0,0,.62)' : '#050505';
  g.fillRect(0, 0, VW, r.y); g.fillRect(0, r.y + r.h, VW, VH - r.y - r.h); g.fillRect(0, r.y, r.x, r.h); g.fillRect(r.x + r.w, r.y, VW - r.x - r.w, r.h);
  g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 1; g.beginPath(); for (const t of [1 / 3, 2 / 3]) { g.moveTo(r.x + r.w * t, r.y); g.lineTo(r.x + r.w * t, r.y + r.h); g.moveTo(r.x, r.y + r.h * t); g.lineTo(r.x + r.w, r.y + r.h * t); } g.stroke();
  g.strokeStyle = S.rec?.kind === 'reframe' ? '#ff4d4d' : '#fdcc0d'; g.lineWidth = 2; g.strokeRect(r.x, r.y, r.w, r.h);
  const R = reframeOf(S.project); const nk = Object.values(R.keys || {}).reduce((n, a) => Math.max(n, a?.length || 0), 0);
  const lab = `${rfFmt().short} · ${REFRAME_MODES[R.mode]} · ${Math.round(camNow.fov)}°${nk ? ` · ◆ ${nk}` : ''}${S.rf.free ? ' · apuntando' : ''}`;
  g.font = '600 11px "Space Grotesk", system-ui, sans-serif'; g.textBaseline = 'middle'; const tw = g.measureText(lab).width;
  g.fillStyle = 'rgba(5,5,5,.72)'; g.fillRect(r.x + r.w - tw - 14, r.y + 2, tw + 12, 18); g.fillStyle = '#fdcc0d'; g.fillText(lab, r.x + r.w - tw - 8, r.y + 11);
}
function toggleReframe(on = !S.rf.on) {
  if (on && !total()) return; if (S.xp) return;
  if (on) { if (S.flat) toggleFlat(); S.rf.back = { yaw: S.yaw, pitch: S.pitch, fov: S.fov }; const R = reframeOf(S.project); S.rf.fov = R.fov; S.rf.pfov = R.planet_fov; S.rf.free = false; }
  else if (S.rf.back) { if (S.rec?.kind === 'reframe') stopRec(); S.yaw = S.rf.back.yaw; S.pitch = S.rf.back.pitch; S.fov = S.rf.back.fov; }
  S.rf.on = on; $('#bReframe')?.classList.toggle('is-active', on); document.documentElement.classList.toggle('reframing', on); renderRfBar(); draw();
}
function rfSet(mut, o = {}) { pushUndo(true); const R = (S.project.reframe = { ...REFRAME_DEFAULTS, ...(S.project.reframe || {}) }); mut(R); markDirty(); if (!o.keep) S.rf.free = false; renderRfBar(); draw(); }
function rfKeyHere() {
  const c = rfCurrent(); const k = Math.round(S.k);
  rfSet((R) => { R.keys = R.keys || {}; for (const [p, v] of [['lon', c.lon], ['lat', c.lat], [R.mode === 'normal' ? 'fov' : 'pfov', c.fov]]) { const a = (R.keys[p] || []).filter((x) => Math.abs(x.f - k) > 0.5); a.push({ f: k, v: +v.toFixed(2), e: 'smooth' }); a.sort((x, y) => x.f - y.f); R.keys[p] = a; } });
  toast(`◆ Clave de encuadre en ${fmtT(k)}`, { kind: 'ok', ms: 1800 });
}
function rfFix() {
  const c = rfCurrent();
  rfSet((R) => { R.lon = +c.lon.toFixed(2); R.lat = +c.lat.toFixed(2); if (R.mode === 'normal') R.fov = +c.fov.toFixed(1); else R.planet_fov = +c.fov.toFixed(1); });
  toast('Encuadre fijo para todo el video', { kind: 'ok', ms: 1800 });
}
function renderRfBar(soft) {
  const bar = $('#rfbar'); if (!bar) return; bar.hidden = !S.rf.on; if (!S.rf.on) return;
  const R = reframeOf(S.project); const keyed = hasReframeKeys(R);
  if (soft && bar.querySelector('.rfz')) { const z = bar.querySelector('.rfz'); z.value = R.mode === 'normal' ? S.rf.fov : S.rf.pfov; return; }
  bar.innerHTML = '';
  const segF = el('div', { class: 'segm' }, Object.entries(FLAT_FORMATS).map(([v, F]) => el('button', { class: (R.format || '16:9') === v ? 'on' : '', onclick: () => rfSet((x) => { x.format = v; }, { keep: true }) }, F.short)));
  const segM = el('div', { class: 'segm' }, Object.entries(REFRAME_MODES).map(([v, t]) => el('button', { class: R.mode === v ? 'on' : '', onclick: () => rfSet((x) => { x.mode = v; }) }, t)));
  const z = el('input', { type: 'range', class: 'sgx-range rfz', min: R.mode === 'normal' ? 15 : 90, max: R.mode === 'normal' ? 130 : 330, step: 1, 'aria-label': 'Zoom del encuadre', title: 'Zoom (campo de visión)' });
  z.value = R.mode === 'normal' ? S.rf.fov : S.rf.pfov; z.oninput = () => { S.rf.free = true; if (R.mode === 'normal') S.rf.fov = +z.value; else S.rf.pfov = +z.value; draw(); };
  const recOn = S.rec?.kind === 'reframe';
  bar.append(...[segF, segM, el('label', { class: 'rfzl' }, el('span', {}, 'Zoom'), z),
    btn(keyed ? '◆ Clave' : '◆ Clave', rfKeyHere, 'sgx-btn--ground', 'Guarda el encuadre de este momento (anima el encuadre)'),
    keyed ? null : btn('Fijar vista', rfFix, '', 'Este encuadre para todo el video'),
    btn(recOn ? '■ Parar' : '⏺ Grabar', () => (recOn ? stopRec() : startRec('reframe')), 'rec', 'Reproduce y apunta con el dedo o el mouse: se graba el encuadre'),
    keyed ? btn('Quitar claves', () => rfSet((x) => { delete x.keys; }), 'dng') : null,
    btn('Exportar…', () => { exportDialog({ format: R.format || '16:9' }); }, '', 'Exportar este encuadre como video plano'),
    btn('✕', () => toggleReframe(false), '', 'Salir del encuadre')].filter(Boolean));
}
// nadir patch texture for the preview (rebuilt when its settings change)
let nadirTok = 0;
async function refreshNadir() {
  const tok = ++nadirTok; const N = nadirOf(S.project);
  const tex = N.on ? await nadirTexture(S.project, assetUrl).catch(() => null) : null; if (tok !== nadirTok) return;
  S.nadirTex = tex; draw();
}

// camera interaction ----------------------------------------------------------------------------
let drag = null; const ptrs = new Map(); let pinch0 = 0, fov0 = 85;
cv.addEventListener('pointerdown', (e) => {
  cv.setPointerCapture(e.pointerId);
  if (S.occCut) { const r = cv.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top; S.occCut.r = [x, y, x, y]; S.occCut.down = e.pointerId; drawOccCut(); return; }   // ✂ box around an object
  ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); fov0 = S.rf.on ? (reframeOf(S.project).mode === 'normal' ? S.rf.fov : S.rf.pfov) : S.fov; drag = null; return; }
  if (S.rec?.kind === 'layer') { const r = cv.getBoundingClientRect(); S.rec.ptr = [((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1)]; drag = null; return; }
  drag = { x: e.clientX, y: e.clientY, yaw: S.yaw, pitch: S.pitch, moved: 0 }; cv.style.cursor = 'grabbing'; if (S.rf.on && S.rec?.kind !== 'reframe') S.rf.free = true;
});
cv.addEventListener('pointermove', (e) => {
  if (S.occCut) { if (S.occCut.down === e.pointerId && S.occCut.r) { const r = cv.getBoundingClientRect(); S.occCut.r[2] = clamp(e.clientX - r.left, 0, r.width); S.occCut.r[3] = clamp(e.clientY - r.top, 0, r.height); drawOccCut(); } return; }
  if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  if (S.rec?.kind === 'layer' && S.rec.ptr) { const r = cv.getBoundingClientRect(); S.rec.ptr = [((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1)]; return; }
  if (ptrs.size === 2 && pinch0) { const [a, b] = [...ptrs.values()]; const f = pinch0 / Math.max(10, Math.hypot(a[0] - b[0], a[1] - b[1])); if (S.rf.on) rfZoom(f, fov0); else S.fov = clamp(fov0 * f, 20, 130); return; }
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
  const k = (S.fov * D2R) / cv.clientHeight;
  S.yaw = drag.yaw + dx * k; S.pitch = clamp(drag.pitch + dy * k, -1.55, 1.55);
});
const endPtr = (e) => {
  if (S.occCut) { if (S.occCut.down === e.pointerId) { S.occCut.down = null; if (e.type === 'pointercancel') { S.occCut.r = null; drawOccCut(); } else occCutFinish(); } return; }
  ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch0 = 0; cv.style.cursor = 'grab';
  if (S.rec?.kind === 'layer') { S.rec.ptr = null; return; }
  const d = drag; drag = null; if (!d || d.moved > 4 || e.type === 'pointercancel') return;
  const r = cv.getBoundingClientRect(); const nx = ((e.clientX - r.left) / r.width) * 2 - 1, ny = -(((e.clientY - r.top) / r.height) * 2 - 1);
  if (S.xp) { xpPick(nx, ny); return; }
  if (S.place) placeAt(pickDir(nx, ny)); else pickLayer(nx, ny);
};
cv.addEventListener('pointerup', endPtr); cv.addEventListener('pointercancel', endPtr);
cv.addEventListener('wheel', (e) => { e.preventDefault(); const f = e.deltaY > 0 ? 1.07 : 0.93; if (S.rf.on) rfZoom(f); else S.fov = clamp(S.fov * f, 20, 130); }, { passive: false });

function pickDir(nx, ny) {
  if (S.flat) {                                         // click on the equirect plane
    const v = new THREE.Vector3(nx, ny, 0).unproject(flatCam);
    const u = v.x / (2 * plane.scale.x) + 0.5, w = v.y / (plane.scale.x) + 0.5;
    return lonlatToDir((u - 0.5) * 360, (w - 0.5) * 180);
  }
  const ray = new THREE.Vector3(nx, ny, 0.5).unproject(cam).sub(cam.position).normalize();
  return fromThree([ray.x, ray.y, ray.z]);
}
function xpPick(nx, ny) {
  if (S.flat || !S.os) return; const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(nx, ny), cam);
  for (const h of rc.intersectObjects(S.os.pickables(), true)) { let o = h.object; while (o && !o.userData.layerId) o = o.parent; const L = o && S.project.layers.find((l) => l.id === o.userData.layerId); if (L?.type === 'hotspot') { xpAct(L); return; } }
}
function pickLayer(nx, ny) {
  if (S.flat || !S.os) return;
  const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(nx, ny), cam);
  const hits = rc.intersectObjects(S.os.pickables(), true);
  for (const h of hits) { let o = h.object; while (o && !o.userData.layerId) o = o.parent; if (o) { select(o.userData.layerId); return; } }
  select(null);
}

// ---------------------------------------------------------------------------------------------- project ops
function pushUndo(force) {
  if (S.aiBatch) return;                                  // Claude's plan is ONE undo step (taken before it starts)
  const now = performance.now();
  if (!force && now - S.lastUndo < 700) return;
  S.lastUndo = now; S.undo.push(JSON.stringify(S.project)); if (S.undo.length > 80) S.undo.shift(); S.redo = []; undoUI();
}
function undoUI() { for (const id of ['bUndo', 'bUndo2']) { const b = $('#' + id); if (b) b.disabled = !S.undo.length; } for (const id of ['bRedo', 'bRedo2']) { const b = $('#' + id); if (b) b.disabled = !(S.redo || []).length; } }
async function redo() {
  const s = (S.redo || []).pop(); if (!s) return;
  S.undo.push(JSON.stringify(S.project)); S.project = JSON.parse(s); S.selTrans = null; if (!S.project.layers.find((l) => l.id === S.sel)) S.sel = null;
  if (!S.project.clips.find((c) => c.id === S.selClip)) S.selClip = null;
  undoUI(); await rebuildAll(); markDirty();
}
function markDirty() { S.dirty = true; status('cambios sin guardar…'); clearTimeout(S.saveT); S.saveT = setTimeout(save, 1200); renderPipe(); cloudDirty(); }
const cleanProject = () => { const c = JSON.parse(JSON.stringify(S.project)); delete c._base; return c; };
async function save() {
  clearTimeout(S.saveT);
  if (STANDALONE) {                                        // no disk access: keep a draft in this browser, export via copy
    try { localStorage.setItem('sgx360.draft', JSON.stringify(cleanProject())); } catch (e) { /* storage unavailable */ }
    S.dirty = false; status(S.cloudApi?.kind === 'cloud' ? 'guardado en tu nube' : S.cloudApi ? 'guardado en este navegador' : 'borrador guardado'); if (S.cloudApi && S.cloud) { clearTimeout(cloudT); cloudSave(); } return;
  }
  await occServerSave().catch((e) => console.warn('mattes', e));
  const r = await fetch('/api/project', { method: 'PUT', body: JSON.stringify(cleanProject()) });
  S.dirty = false; status(r.ok ? 'guardado ✓' : 'error al guardar');
}
async function undo() {
  const s = S.undo.pop(); if (!s) return;
  (S.redo = S.redo || []).push(JSON.stringify(S.project)); undoUI();
  S.project = JSON.parse(s); S.selTrans = null; if (!S.project.layers.find((l) => l.id === S.sel)) S.sel = null;
  if (!S.project.clips.find((c) => c.id === S.selClip)) S.selClip = null;
  await rebuildAll(); markDirty();
}
function rebuildTimeline() {
  for (const c of S.project.clips) S.analyses[c.id] = mediaOf(c).an;
  S.tl = buildTimeline(S.project, S.analyses);
  if (S.os) S.os.tl = S.tl;
  for (const c of S.tl.clips) { const v = S.videos[c.id]; if (v?.fake && v.bgKey !== JSON.stringify(c.cfg.background || {})) { S.textures[c.id]?.dispose(); delete S.videos[c.id]; delete S.textures[c.id]; } }
  const live = new Set(S.tl.clips.map((c) => c.id));
  for (const id of Object.keys(S.videos)) if (!live.has(id)) { const v = S.videos[id]; v.pause(); v.removeAttribute('src'); v.load(); S.textures[id]?.dispose(); delete S.videos[id]; delete S.textures[id]; }
  for (const c of S.tl.clips) videoFor(c.id);
}
let rebuildTok = 0;
const SCREENS = {};                                           // layer id -> {v, tex}: flat videos shown on 'Pantalla 2D' layers
function screenVideoFor(layer) {
  const P = layer.props || {}; const url = assetUrl(P.video); let e = SCREENS[layer.id];
  if (!e || e.url !== url) {
    if (e) { e.v.pause(); e.v.removeAttribute('src'); e.v.load(); }
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous'; v.src = url;
    const tex = new THREE.VideoTexture(v); tex.colorSpace = THREE.NoColorSpace;
    e = SCREENS[layer.id] = { url, v, tex, meta: new Promise((res, rej) => { v.onloadedmetadata = () => res(); v.onerror = () => rej(new Error('video no legible')); }) };
  }
  return e.meta.then(() => ({ tex: e.tex, aspect: (e.v.videoWidth || 16) / (e.v.videoHeight || 9), sync: (k) => {
    const L = S.project.layers.find((l) => l.id === layer.id) || layer; const p = L.props || {}; const d = e.v.duration || 1;
    let t = (k - (L.start ?? 0)) / fps() + (p.offset_s ?? 0); t = p.loop === false ? clamp(t, 0, d - 0.05) : ((t % d) + d) % d;
    if (S.playing) { if (e.v.paused) e.v.play().catch(() => {}); if (Math.abs(e.v.currentTime - t) > 0.3) e.v.currentTime = t; }
    else { if (!e.v.paused) e.v.pause(); if (Math.abs(e.v.currentTime - t) > 0.5 / fps()) e.v.currentTime = t; }
  } }));
}
async function rebuildScene() {
  await preloadLuts(S.project);
  const tok = ++rebuildTok;
  for (const id of Object.keys(SCREENS)) if (!S.project.layers.some((l) => l.id === id && l.props?.video)) { SCREENS[id].v.pause(); delete SCREENS[id]; }
  const os = new OverlayScene({ project: S.project, analyses: S.analyses, timeline: S.tl, urlFor: assetUrl, videoFor: screenVideoFor, renderer });
  await os.load(); if (tok !== rebuildTok) { os.dispose(); return; }
  if (S.os) S.os.dispose(); S.os = os;
}
async function rebuildAll() { rebuildTimeline(); refreshNadir(); await rebuildScene(); renderRfBar(); renderTimeline(); renderSide(); renderMedia(); renderSys(); renderPipe(); renderQuick(); seek(S.k); }

function newId(prefix) { let i = 1; const ids = new Set((S.project.layers || []).map((l) => l.id)); while (ids.has(prefix + i)) i++; return prefix + i; }
function viewDir() {                                   // output direction the user is looking at
  const v = new THREE.Vector3(0, 0, -1).applyEuler(cam.rotation); return fromThree([v.x, v.y, v.z]);
}
function activeClipAt(k) { const a = activeAt(S.tl, k); return a[a.length - 1]; }

// ----- feedback: toasts, fly-to, pulse (so you always see where a new thing landed and whether it loaded)
function toast(msg, o = {}) {
  if (S.aiQuiet && o.kind !== 'err') return { set() {}, close() {} };   // Claude reports what it did in its own message
  const box = $('#toasts'); const close = () => { t.classList.add('out'); setTimeout(() => t.remove(), 250); };
  const t = el('div', { class: 'toast ' + (o.kind || ''), role: 'status' }, el('span', { class: 'sgx-led ' + (o.kind === 'err' ? 'sgx-led--alert' : o.kind === 'busy' ? 'sgx-led--off' : '') }), el('span', { class: 'tmsg' }, msg),
    o.action ? el('button', { class: 'sgx-btn sgx-btn--sm', onclick: () => { o.action.fn(); close(); } }, o.action.label) : null,
    el('button', { class: 'tx', 'aria-label': 'Cerrar', onclick: close }, '×'));
  box.append(t); while (box.children.length > 5) box.firstChild.remove();
  let timer = o.sticky ? null : setTimeout(close, o.ms || 6000);
  return {
    set(m, kind, keep) { t.querySelector('.tmsg').textContent = m; if (kind !== 'busy') t.querySelector('.sgx-btn')?.remove(); t.className = 'toast ' + (kind || ''); t.firstChild.className = 'sgx-led ' + (kind === 'err' ? 'sgx-led--alert' : ''); clearTimeout(timer); if (!keep) timer = setTimeout(close, kind === 'err' ? 12000 : 5000); },
    close,
  };
}
const fmtT = (f) => (S.units === 'fr' ? `${Math.round(f)} fr` : `${(f / fps()).toFixed(1)} s`);
const LAYER_WORD = { text: 'Texto', text3d: 'Texto 3D', image: 'Imagen', model: 'Objeto 3D', particles: 'Partículas', effect: 'Efecto', fx3d: 'Efecto 3D', screen: 'Pantalla 2D', audio: 'Audio', cockpit: 'Cabina', graphic: 'Gráfico', hotspot: 'Punto interactivo' };
function layerName(L) {
  const P = L.props || {};
  if (L.type === 'model' && P.pack) return (SGX_PACK.find((x) => x.id === P.pack)?.name || 'Modelo') + (P.vehicle ? ' · vehículo' : '');
  if (L.type === 'text' || L.type === 'text3d') return `${L.type === 'text3d' ? 'Texto 3D' : 'Texto'} “${String(P.text || '').split('\n')[0].slice(0, 24)}”`;
  if (L.type === 'image') return 'Imagen ' + baseName(P.path);
  if (L.type === 'model' && P.vehicle) return 'Vehículo ' + baseName(P.path);
  if (L.type === 'model') return P.builtin ? (SHAPE_LABEL[P.builtin] || P.builtin) : 'Modelo ' + baseName(P.path);
  if (L.type === 'particles') return 'Partículas ' + (P.sprite ? baseName(P.sprite) : (PARTICLE_LABEL[P.preset] || P.preset));
  if (L.type === 'fx3d') return FX3D_KINDS[P.kind] || 'Efecto 3D';
  if (L.type === 'screen') return 'Pantalla ' + baseName(P.video || P.path);
  if (L.type === 'audio') return 'Audio ' + baseName(P.path);
  if (L.type === 'hotspot') return `Punto ${XP_ACTIONS[P.action || 'go']?.split(' ')[0] || ''} “${String(P.title || '').slice(0, 18)}”`;
  if (L.type === 'graphic') return (GFX_KINDS[P.kind] || 'Gráfico').split(' (')[0] + (P.title ? ` “${String(P.title).slice(0, 20)}”` : '');
  if (L.type === 'cockpit') return 'Cabina ' + (P.path ? baseName(P.path) : COCKPITS[P.preset || 'nave']);
  return 'Efecto ' + (EFFECT_LABEL[P.kind] || P.kind);
}
function flyTo(lon, lat, ms = 550) {
  if (S.flat) { S.flat = false; $('#bFlat').classList.remove('is-active'); }
  const y0 = S.yaw, p0 = S.pitch; let y1 = -lon * D2R; while (y1 - y0 > Math.PI) y1 -= 2 * Math.PI; while (y1 - y0 < -Math.PI) y1 += 2 * Math.PI;
  const p1 = clamp(lat * D2R, -1.45, 1.45), t0 = performance.now();
  const step = () => { const u = Math.min(1, (performance.now() - t0) / ms), e = u * u * (3 - 2 * u); S.yaw = y0 + (y1 - y0) * e; S.pitch = p0 + (p1 - p0) * e; if (u < 1) requestAnimationFrame(step); };
  step();
}
async function focusLayer(L) {                       // "Ir a": jump to a frame where it is fully visible, turn the view to it, flash it
  let k = Math.round(S.k); const s = L.start ?? 0, e = L.end ?? total();
  if (k < s || k >= e) { const P = L.props || {}; k = Math.min(e - 1, s + Math.max(L.fade_in || 0, P.anim_in && P.anim_in !== 'none' ? (P.anim_frames ?? 14) : 0)); if (S.playing) pause(); await seek(k); }
  const d = L.type === 'effect' || L.type === 'audio' ? null : S.os?.anchorDir(L, k);
  if (d) { const [lo, la] = dirToLonlat(d); flyTo(lo, la); }
  S.pulse = { id: L.id, t0: performance.now() };
}
function announce(L, o = {}) {
  const why = S.os?.failed?.[L.id];
  if (why) { toast(`${layerName(L)}: ${why}. Cambia el archivo en Editar.`, { kind: 'err', sticky: true }); return; }
  S.pulse = { id: L.id, t0: performance.now() };
  if (o.fly) focusLayer(L);
  toast(`${layerName(L)} · ${fmtT(L.start)}–${fmtT(L.end)}`, { kind: 'ok', action: { label: 'Ver', fn: () => { select(L.id); focusLayer(L); } } });
}

// add a layer. `at.dir`: output direction (drop point / click); `at.frame`: start frame (drop on the timeline)
async function addLayer(type, extra = {}, at = {}) {
  pushUndo(true);
  const base = makeLayer(type, extra, at); const k = base.start;
  S.project.layers = S.project.layers || []; S.project.layers.push(base);
  await rebuildScene(); S.sel = base.id; S.selClip = null; S.selTrans = null; renderTimeline(); renderSide(); markDirty();
  await seek(at.frame != null ? clamp(Math.round(at.frame), 0, Math.max(0, total() - 1)) : k);
  announce(base, { fly: !!S.flat || !!at.fly });
  return base;
}
// the layer object addLayer would add (not added): used by addLayer and by Claude's plans (many layers, one rebuild)
function makeLayer(type, extra = {}, at = {}) {
  const k = at.frame != null ? clamp(Math.round(at.frame), 0, Math.max(0, total() - 1)) : Math.round(S.k);
  const c = (at.clip && S.tl.clips.find((x) => x.id === at.clip && k >= x.off && k < x.off + x.L)) || activeClipAt(k);      // a named clip wins inside a transition
  const dOut = at.dir || viewDir();
  const [lon, lat] = dirToLonlat(dOut);
  const base = { id: newId({ text: 't', text3d: 'x', image: 'i', model: 'm', particles: 'p', effect: 'e', fx3d: 'f', screen: 's', audio: 'a', cockpit: 'k', graphic: 'g', hotspot: 'q' }[type] || 'l'), type, start: k, end: Math.max(k + 1, Math.min(total(), k + Math.round(fps() * 4))), opacity: 1, fade_in: 6, fade_out: 6, props: {} };
  if (type === 'effect') { base.props = { kind: 'color', exposure: 0, contrast: 1, saturation: 1 }; base.fade_in = 15; base.fade_out = 15; }
  else if (type === 'audio') { base.props = { volume: 1 }; base.fade_in = 0; base.fade_out = Math.round(fps() * 1.5); delete base.opacity; }
  else {
    base.size_deg = type === 'particles' ? 180 : 28; base.roll_deg = 0;
    if (type === 'particles') { base.anchor = { mode: 'screen', lon_deg: 0, lat_deg: 0 }; base.props = { preset: 'sparkles', count: 600, size: 0.1, coverage: 'sphere' }; }
    else if (type === 'fx3d' && extra.props?.kind !== 'rings') { base.size_deg = 180; base.anchor = { mode: 'screen', lon_deg: lon, lat_deg: lat }; }
    else if (type === 'cockpit' || extra.props?.vehicle) { base.anchor = { mode: 'screen', lon_deg: 0, lat_deg: 0 }; base.start = 0; base.end = total(); base.fade_in = 12; base.fade_out = 12; }
    else if (c && !c.plan.identity) {
      const f = srcF(c, k), w = c.plan.outputToWorld(f, dOut); const [wl, wb] = dirToLonlat(w);
      base.anchor = { mode: 'world', clip: c.id, shot: c.plan.shotOf(f), lon_deg: wl, lat_deg: wb };
    } else base.anchor = { mode: 'screen', lon_deg: lon, lat_deg: lat };
    if (type === 'text') base.props = { text: 'Texto', color: '#ffffff', stroke: '#000000', stroke_width: 10 };
    if (type === 'screen') { base.size_deg = 46; base.fade_in = 12; base.fade_out = 12; base.props = { frame: 'glow', frame_color: '#00ddff', curve: 0.15 }; }
    if (type === 'fx3d' && extra.props?.kind === 'rings') base.size_deg = 34;
    if (type === 'text3d') { base.size_deg = 30; base.props = { text: 'TEXTO 3D', font3d: 'teko', color: '#fdcc0d', extrude: 0.08, bevel: 0.012, anim_in: 'pop', anim_frames: 14 }; }
  }
  const { len, ...ex } = extra; Object.assign(base, ex); if (len) base.end = Math.max(k + 1, Math.min(total(), k + len));
  return base;
}
function verifyAsset(kind, url) {                    // prove the file decodes before it becomes a layer
  if (kind === 'video') return new Promise((res, rej) => { const v = document.createElement('video'); v.muted = true; v.preload = 'metadata'; v.onloadedmetadata = () => res({ w: v.videoWidth, h: v.videoHeight, dur: v.duration }); v.onerror = () => rej(new Error('el navegador no puede leer este video')); v.src = url; });
  if (kind === 'audio') return audioDuration(url).then((dur) => ({ dur }));
  if (kind === 'lut') { return fetch(url).then((r) => r.text()).then((t) => { if (!/LUT_3D_SIZE/i.test(t)) throw new Error('no es un LUT 3D .cube'); return {}; }); }
  if (kind === 'image') return new Promise((res, rej) => { const i = new Image(); i.onload = () => res({ w: i.naturalWidth, h: i.naturalHeight }); i.onerror = () => rej(new Error('el navegador no pudo leer esta imagen')); i.src = url; });
  return gltfLoader().loadAsync(url).then(() => ({})).catch(() => { throw new Error('no es un .glb válido (exporta como glTF binario .glb)'); });
}
async function upload(file) {
  const kind = /\.(glb|gltf)$/i.test(file.name) ? 'model' : /\.(mp4|webm|mov|m4v)$/i.test(file.name) ? 'video' : AUDIO_EXT.test(file.name) ? 'audio' : /\.cube$/i.test(file.name) ? 'lut' : 'image';
  let path, url;
  if (STANDALONE) {
    const n = file.name.replace(/[^\w.\-]/g, '_'); url = URL.createObjectURL(file); FILES[n] = url; FILES[file.name] = url; path = 'assets/' + n;
  } else {
    const name = Date.now().toString(36) + '_' + file.name.replace(/[^\w.\-]/g, '_');
    const r = await fetch('/api/upload?name=' + encodeURIComponent(name), { method: 'POST', body: file });
    if (!r.ok) throw new Error('el servidor no aceptó el archivo'); path = (await r.json()).path; url = assetUrl(path);
  }
  let a = S.assets.find((x) => x.path === path);
  if (!a) { a = { path, name: file.name, kind, url, state: 'loading', size: file.size, file }; S.assets.push(a); } else Object.assign(a, { url, state: 'loading', error: null, file });
  if (S.cloud?.files?.[path]) delete S.cloud.files[path];
  renderMedia();
  try { const info = await verifyAsset(kind, url); Object.assign(a, { state: 'ok', ...info }); } catch (e) { Object.assign(a, { state: 'error', error: e.message }); renderMedia(); throw e; }
  renderMedia(); return path;
}
// upload + verify + place each file as a layer, with a toast per file
async function pickLut(L) {
  const [f] = await pickFile('.cube'); if (!f) return; const t = toast(`Cargando ${f.name}…`, { kind: 'busy', sticky: true });
  try { const path = await upload(f); await loadLut(path, assetUrl(path)); t.close();
    if (L) { pushUndo(true); L.props.path = path; after({}); renderSide(); } else await addLayer('effect', { start: 0, end: total(), fade_in: 0, fade_out: 0, props: { kind: 'lut', path, strength: 1 } }, { frame: 0 });
    draw(); } catch (e) { t.set(`${f.name}: ${e.message}`, 'err'); }
}
async function preloadLuts(project) { for (const l of project.layers || []) if (l.type === 'effect' && l.props?.kind === 'lut' && l.props.path && !LUTS.has(l.props.path)) { const u = assetUrl(l.props.path); if (u) await loadLut(l.props.path, u).catch((e) => console.warn('lut', e)); } }
async function addAudioFiles(files, at = {}) {
  for (const f of files) {
    const t = toast(`Cargando ${f.name}…`, { kind: 'busy', sticky: true });
    try {
      const path = await upload(f); t.close(); const a = S.assets.find((x) => x.path === path);
      const k = at.frame != null ? Math.round(at.frame) : 0; const len = Math.max(1, Math.min(total() - k, Math.round((a?.dur || 30) * fps())));
      await addLayer('audio', { props: { path, volume: 1 }, len }, { frame: k });
      toast(`${short(f.name, 22)}: música en la línea de tiempo`, { kind: 'ok', ms: 3500 });
    } catch (e) { t.set(`${f.name}: ${e.message}`, 'err'); }
  }
}
async function addAssetFiles(files, at = {}) {
  const au = files.filter((f) => AUDIO_EXT.test(f.name)); if (au.length) { await addAudioFiles(au, at); files = files.filter((f) => !AUDIO_EXT.test(f.name)); }
  let n = 0;
  for (const f of files) {
    const t = toast(`Cargando ${f.name}…`, { kind: 'busy', sticky: true });
    try {
      const path = await upload(f); t.close();
      const kind = /\.(glb|gltf)$/i.test(f.name) ? 'model' : 'image';
      let dir = at.dir;
      if (!dir || n) { const [lo, la] = dirToLonlat(at.dir || viewDir()); dir = lonlatToDir(lo + n * 24, la); }       // several files: fan out to the right
      await addLayer(kind, { size_deg: kind === 'image' ? 22 : 20, props: kind === 'model' ? { path, spin_deg_s: 20 } : { path } }, { dir, frame: at.frame });
      n++;
    } catch (e) { t.set(`${f.name}: ${e.message}`, 'err'); }
  }
  return n;
}
function pickFile(accept, multiple = false) {
  return new Promise((res) => { const i = $('#fileIn'); i.accept = accept; i.multiple = multiple; i.value = ''; i.onchange = () => res([...i.files]); i.click(); });
}
async function addWithFile(type, accept) {
  const fs = await pickFile(accept, true); if (!fs.length) return;
  await addAssetFiles(fs);
}

async function placeAt(dirOut) {
  S.place = false; $('#bPlace').classList.remove('is-active'); $('#hint').innerHTML = '';
  const L = S.project.layers.find((l) => l.id === S.sel); if (!L || L.type === 'effect' || L.type === 'audio' || L.locked) return;
  pushUndo(true);
  const k = Math.round(S.k), c = L.anchor?.clip ? (S.tl.clips.find((x) => x.id === L.anchor.clip) || activeClipAt(k)) : activeClipAt(k);
  const a = L.anchor || (L.anchor = { mode: 'screen' });
  if (a.mode === 'screen' || !c) { const [lo, la] = dirToLonlat(dirOut); a.lon_deg = lo; a.lat_deg = la; }
  else {
    const f = srcF(c, k);
    if (a.mode === 'world') { const [lo, la] = dirToLonlat(c.plan.outputToWorld(f, dirOut)); Object.assign(a, { lon_deg: lo, lat_deg: la, clip: c.id, shot: c.plan.shotOf(f) }); }
    else if (a.mode === 'track') {
      const cd = c.plan.outputToCam(f, dirOut); const [lo, la] = dirToLonlat(cd);
      const near = nearestTrack(c, f, cd);
      if (near && !a.forceNew) { Object.assign(a, { clip: c.id, track: near.id }); toast(`Pegada al punto ${near.id} que ya estaba seguido`, { kind: 'ok' }); markDirty(); renderSide(); seek(S.k); return; }
      const m = mediaOf(c.cfg);
      if (m.synthetic) { toast('Primero estabiliza este video.', { kind: 'err', action: { label: 'Analizar ahora', fn: () => runAnalysis(m.key) } }); return; }
      const t = toast('Siguiendo el punto…', { kind: 'busy', sticky: true });
      let tr;
      try { tr = await trackPointInVideo(m, c.an, f, cd, { onProgress: (x, msg) => t.set(`Siguiendo el punto · ${Math.round(x * 100)}% · ${msg}`, 'busy', true) }); }
      catch (e) { t.set('No se pudo seguir el punto: ' + e.message, 'err'); return; }
      const an = c.an; const ids = new Set((an.tracks || []).map((x) => x.id)); let ti = 1; while (ids.has('t' + ti)) ti++;
      tr.id = a.track && a.forceNew ? a.track : 't' + ti; delete a.forceNew;
      an.tracks = (an.tracks || []).filter((x) => x.id !== tr.id).concat([tr]); m.anRev = (m.anRev || 0) + 1;
      Object.assign(a, { clip: c.id, track: tr.id });
      const okN = tr.conf.filter((x) => x > 0.5).length; t.set(`Punto seguido ${fmtT(tr.dirs.length)} · ${Math.round(100 * okN / tr.dirs.length)}% fiable`, 'ok');
      await rebuildScene();
    }
  }
  markDirty(); renderSide(); seek(S.k);
}
function nearestTrack(c, f, camDir) {
  let best = null, bd = 0.14;                              // ~8 degrees
  for (const t of S.analyses[c.id].tracks || []) {
    const i = f - t.start; if (i < 0 || i >= t.dirs.length) continue;
    const d = t.dirs[i]; const ang = Math.acos(Math.max(-1, Math.min(1, d[0] * camDir[0] + d[1] * camDir[1] + d[2] * camDir[2])));
    if (ang < bd) { bd = ang; best = t; }
  }
  return best;
}
function setPlace(on, msg) {
  S.place = on; $('#bPlace').classList.toggle('is-active', on);
  $('#hint').innerHTML = on ? '' : ''; if (on) $('#hint').append(el('span', {}, tapWord(msg || 'Haz clic en el visor para colocar la capa')));
}
function setAnchorMode(L, mode) {
  pushUndo(true);
  const k = Math.round(S.k), d = S.os.anchorDir(L, k) || viewDir(); const c = (L.anchor?.clip && S.tl.clips.find((x) => x.id === L.anchor.clip)) || activeClipAt(k);
  const a = { mode };
  if (mode === 'screen') { const [lo, la] = dirToLonlat(d); Object.assign(a, { lon_deg: lo, lat_deg: la }); }
  else if (mode === 'world') {
    if (!c) { Object.assign(a, { mode: 'screen' }); } else { const f = srcF(c, k); const [lo, la] = dirToLonlat(c.plan.outputToWorld(f, d)); Object.assign(a, { clip: c.id, shot: c.plan.shotOf(f), lon_deg: lo, lat_deg: la }); }
  } else if (mode === 'track') { Object.assign(a, { clip: c?.id }); setPlace(true, 'Haz clic en el punto del video que quieres seguir (mejor un detalle con textura)'); }
  L.anchor = a; markDirty(); renderSide(); seek(S.k);
}
function select(id) { S.sel = id; if (id) { S.selClip = null; S.selTrans = null; } renderTimeline(); renderSide(); }
function selectClip(id) { S.selClip = id; S.sel = null; S.selTrans = null; renderTimeline(); renderSide(); }
async function removeLayer(id) {
  const L = S.project.layers.find((x) => x.id === id); if (!L) return;
  pushUndo(true); S.project.layers = S.project.layers.filter((x) => x.id !== id); if (S.sel === id) S.sel = null;
  await rebuildScene(); renderTimeline(); renderSide(); markDirty(); seek(S.k);
  toast(`${layerName(L)} eliminada`, { action: { label: 'Deshacer', fn: undo } });
}
async function duplicateLayer(L, o = {}) {
  pushUndo(true); const c = JSON.parse(JSON.stringify(L)); c.id = newId(L.id.replace(/\d+$/, '')); delete c.owner; S.project.layers.push(c);
  if (o.lon && c.anchor) { c.anchor.lon_deg = (((c.anchor.lon_deg ?? 0) + o.lon + 540) % 360) - 180; }
  await rebuildScene(); S.sel = c.id; renderTimeline(); renderSide(); markDirty(); await seek(S.k); announce(c, { fly: !!o.lon });
}

// ----- clips: split / trim / remove / append
const newClipId = () => { let i = 1; const ids = new Set(S.project.clips.map((c) => c.id)); while (ids.has('c' + i)) i++; return 'c' + i; };
async function splitAtPlayhead() {
  const k = Math.round(S.k); const act = activeAt(S.tl, k); const c = act[act.length - 1];
  if (!c) { toast('No hay clip en el cursor', { kind: 'err' }); return; }
  if (isTitleClip(c.cfg)) { toast('Los títulos no se dividen: cambia su duración.', { kind: 'err' }); return; }
  const f = Math.round(srcF(c, k)), inF = c.cfg.in ?? 0, outF = c.cfg.out ?? c.an.quat.length;
  if (f <= inF || f >= outF) { status('Pon el cursor dentro del clip'); return; }
  pushUndo(true);
  const cfg = c.cfg, nc = JSON.parse(JSON.stringify(cfg)); nc.id = newClipId(); nc.in = f; nc.out = cfg.out ?? c.an.quat.length; cfg.out = f;
  const idx = S.project.timeline.findIndex((x) => x.clip === cfg.id);
  S.project.timeline.splice(idx + 1, 0, { clip: nc.id }); S.project.clips.push(nc); S.selClip = nc.id; S.sel = null;
  await rebuildAll(); markDirty(); status(`clip dividido en el frame ${k}`);
}
async function removeClip(id) {
  pushUndo(true);
  const tl = S.project.timeline, i = tl.findIndex((x) => x.clip === id); if (i < 0) return;
  const snap = snapTiming(); const name = mediaOf(clipCfg(id)).name;
  if (tl[i - 1]?.transition) tl.splice(i - 1, 2); else if (tl[i + 1]?.transition) tl.splice(i, 2); else tl.splice(i, 1);
  S.project.clips = S.project.clips.filter((c) => c.id !== id); S.selClip = null; S.selTrans = null;
  if (/^(space|qs)\d+$/.test(id)) S.project.layers = S.project.layers.filter((l) => l.owner !== id);
  quickReapply();
  applyRetime(snap); await rebuildAll(); markDirty(); toast(`${name} quitado de la película (sigue en Medios)`, { action: { label: 'Deshacer', fn: undo } });
}
async function addClipFromMedia(key) {
  const m = S.media[key]; if (!m) return;
  pushUndo(true);
  const id = newClipId(), n = m.an.quat.length;
  const first = !S.project.clips.length;
  const cfg = { id, source: m.synthetic ? '' : (m.an.source?.path || ''), analysis: key, in: 0, out: n, stabilize: { enabled: false, sigma: 20, horizon: 0 } };
  const tl = S.project.timeline; const outroAt = tl.findIndex((x) => x.clip === 'outro');
  const insertAt = outroAt >= 0 ? (tl[outroAt - 1]?.transition ? outroAt - 1 : outroAt) : tl.length;     // new clips go before the outro
  const prevItem = [...tl.slice(0, insertAt)].reverse().find((x) => x.clip); const prevCfg = prevItem && clipCfg(prevItem.clip);
  if (fillSlot(cfg, m)) {
    S.selClip = id; S.sel = null; S.selTrans = null; await rebuildAll(); markDirty(); status(`clip ${id} en su toma`);
    const q = S.project.quick; if (q?.fromTemplate && !q.applied) { await applyStyle({ quiet: true, noUndo: true }); } else quickReapply();
    return;
  }
  S.project.clips.push(cfg);
  const items = [];
  if (prevCfg) { const prevL = isTitleClip(prevCfg) ? prevCfg.frames : (prevCfg.out ?? 1e9) - (prevCfg.in ?? 0); items.push({ transition: { type: 'crossfade', frames: Math.max(0, Math.min(20, n - 1, prevL - 1)), params: {} } }); }
  else if (!S.project.clips.some((c) => c !== cfg && !isTitleClip(c))) { const o = S.project.output; Object.assign(o, { width: m.an.source.width, height: m.an.source.height, fps: m.an.source.fps }); }
  items.push({ clip: id });
  tl.splice(insertAt, 0, ...items); S.selClip = id; S.sel = null; S.selTrans = null;
  await rebuildAll(); markDirty(); status(`clip ${id} añadido`); quickReapply();
}
async function setTransitionType(type, atFrame) {
  const items = S.project.timeline.filter((x) => x.transition);
  if (!items.length) { toast('Hacen falta 2 clips: importa otro o divide con ✂.', { kind: 'err' }); return; }
  pushUndo(true); const k = atFrame ?? S.k;
  let best = items[0], bd = 1e9;
  items.forEach((it) => { const i = S.project.timeline.indexOf(it); const B = S.tl.clips.find((c) => c.id === S.project.timeline[i + 1]?.clip); if (B && Math.abs(B.off - k) < bd) { bd = Math.abs(B.off - k); best = it; } });
  const snap = snapTiming();
  applyTransitionPreset(best.transition, type); if (!best.transition.frames || best.transition.frames < 4) best.transition.frames = transitionDefaults(type).frames;
  applyRetime(snap); S.selTrans = S.tl.trans.indexOf(best.transition); S.sel = S.selClip = null;
  renderTimeline(); renderSide(); markDirty(); renderPipe();
  const B = S.tl.clips[S.selTrans + 1]; if (B) { await seek(B.off + Math.round((best.transition.frames | 0) * 0.55)); flyTo(best.transition.params?.lon_deg ?? 0, best.transition.params?.lat_deg ?? 0); }
  toast(`${TRANS_LABEL[type] || type} · clips ${S.selTrans + 1} → ${S.selTrans + 2}`, { kind: 'ok', action: { label: '▶ Ver', fn: () => { seek(Math.max(0, B.off - 20)); play(); } } });
}

// ---------------------------------------------------------------------------------------------- transport
async function seek(k) {
  if (!S.tl) return;
  S.k = clamp(k, 0, Math.max(0, total() - 1));
  const kk = Math.round(S.k), act = activeAt(S.tl, kk);
  const waits = [];
  for (const c of S.tl.clips) {
    const v = videoFor(c.id); if (v.fake) continue;
    if (act.includes(c)) {
      const t = clipTime(c, kk);
      if (Math.abs(v.currentTime - t) > 0.25 / fps() || v.readyState < 2) {
        v.currentTime = t;
        waits.push(new Promise((r) => { const done = () => { v.removeEventListener('seeked', done); r(); }; v.addEventListener('seeked', done); setTimeout(done, 1500); }));
      }
    } else if (!v.paused) v.pause();
  }
  await Promise.all(waits);
  updateClock(); draw();
}
function updateClock() {
  const k = Math.round(S.k), sec = S.k / fps(), m = Math.floor(sec / 60);
  $('#tc').innerHTML = S.units === 'fr' ? `<span class="sgx-readout__k">FR</span>${k}<span class="sgx-readout__k">/${total()}</span>`
    : `${m}:${(sec - m * 60).toFixed(2).padStart(5, '0')}<span class="sgx-readout__k"> / ${(total() / fps()).toFixed(1)}s${document.documentElement.classList.contains('phone') || document.documentElement.classList.contains('land') ? '' : ' · fr ' + k}</span>`;
  const x = LW + S.k * ppf(); $('#ph').style.left = x + 'px'; if (KW.length) refreshKeyWidgets();
  const tl = $('#tl'); if (S.playing && (x < tl.scrollLeft + 140 || x > tl.scrollLeft + tl.clientWidth - 20)) tl.scrollLeft = Math.max(0, x - 200);
}
const AUDIO = new AudioPlayer();
function play() {
  if (S.playing || !total()) return;
  unlockAudio();
  if (S.k >= total() - 2) S.k = 0;
  S.playing = true; S.t0 = performance.now(); S.k0 = S.k; $('#bPlay').textContent = '⏸'; if (S.rec?.kind !== 'reframe') S.rf.free = false;
  AUDIO.start(S.project, S.tl, S.k, { urlFor: assetUrl, mediaOf }).catch((e) => console.warn('audio', e));
  for (const v of Object.values(S.videos)) v.pause();
}
function pause() { if (S.rec) { stopRec(); return; } AUDIO.stop(); S.playing = false; $('#bPlay').textContent = '▶'; for (const v of Object.values(S.videos)) v.pause(); seek(S.k); }
function tick() {
  if (S.playing) {
    S.k = S.k0 + (performance.now() - S.t0) * fps() / 1000;
    if (S.k >= total() - 1) { S.k = total() - 1; pause(); }
    else {
      const kk = Math.round(S.k), act = activeAt(S.tl, kk);
      for (const c of S.tl.clips) {
        const v = videoFor(c.id); if (v.fake) continue;
        if (act.includes(c)) {                                // let heavy (8K) videos play freely: re-seeking every tick froze them on one frame
          const t = clipTime(c, kk);
          if (v.paused) { if (!v.seeking) { if (Math.abs(v.currentTime - t) > 2 / fps()) v.currentTime = t; v.play().catch(() => {}); } }
          else if (!v.seeking && Math.abs(v.currentTime - t) > 0.6) v.currentTime = t;             // only a real drift resyncs
        } else {
          if (!v.paused) v.pause();
          if (c.off > kk && c.off - kk < fps() * 1.5 && !v.seeking) { const t0 = clipTime(c, c.off); if (Math.abs(v.currentTime - t0) > 2 / fps()) v.currentTime = t0; }   // next scene: ready before it starts
        }
      }
      xpTick(); recSample(); updateClock();
    }
  }
  draw();
}

// ---------------------------------------------------------------------------------------------- timeline UI
const ppf = () => S.fit * S.zmul;
let LW = 150;                                                   // row label width (px); narrower on phones
const labelOf = (L) => L.type === 'audio' ? baseName(L.props?.path) : L.type === 'hotspot' ? '⊙ ' + (L.props?.title || '') : L.type === 'graphic' ? (L.props?.title || L.props?.subtitle || GFX_KINDS[L.props?.kind] || '') : L.type === 'cockpit' || (L.type === 'model' && (L.props?.pack || L.props?.vehicle)) ? layerName(L) : L.type === 'fx3d' ? (FX3D_KINDS[L.props?.kind] || '') : L.type === 'screen' ? baseName(L.props?.video || L.props?.path) : L.type === 'text' || L.type === 'text3d' ? (L.props?.text || '').split('\n')[0] : L.type === 'particles' ? (PARTICLE_LABEL[L.props?.preset] || L.props?.preset || '') : L.type === 'effect' ? (EFFECT_LABEL[L.props?.kind] || L.props?.kind || 'color') : (L.props?.builtin ? SHAPE_LABEL[L.props.builtin] || L.props.builtin : (L.props?.path || '').split('/').pop());
const TYPE_ICON = { text: 'T', text3d: 'Ŧ', image: '▣', model: '◆', particles: '✦', effect: '◐', fx3d: '◎', screen: '▭', audio: '♪', cockpit: '◫', graphic: '◩', hotspot: '⊙' };
const frameAtX = (clientX) => { const r = $('#tlin').getBoundingClientRect(); return clamp(Math.round((clientX - r.left - LW) / ppf()), 0, Math.max(0, total() - 1)); };
function snapFrame(f, self) {                                 // snap to playhead, clip edges and other layers' edges (8 px)
  const cand = [Math.round(S.k), 0, total()];
  for (const c of S.tl.clips) cand.push(c.off, c.off + c.L);
  for (const L of S.project.layers) if (L !== self) cand.push(L.start ?? 0, L.end ?? total());
  let best = f, bd = 8 / ppf();
  for (const x of cand) if (Math.abs(x - f) < bd) { bd = Math.abs(x - f); best = x; }
  return best;
}
function dragTip(text, x, y) { const t = $('#dragtip'); if (text == null) { t.hidden = true; return; } t.hidden = false; t.textContent = text; t.style.left = x + 14 + 'px'; t.style.top = y - 30 + 'px'; }
function moveClip(id, to) {                                    // reorder; each clip keeps its outgoing transition (add-on identity rule)
  const tl = S.project.timeline; const order = []; const outT = {};
  let last = null; for (const it of tl) { if (it.clip) { order.push(it.clip); last = it.clip; } else if (it.transition && last) outT[last] = it.transition; }
  const from = order.indexOf(id); if (from < 0 || from === to) return false;
  pushUndo(true); order.splice(from, 1); order.splice(clamp(to, 0, order.length), 0, id);
  S.lostT = S.lostT || {};
  const out = []; order.forEach((c, i) => { if (i) { const prev = order[i - 1]; const t = outT[prev] || S.lostT[prev] || { type: 'crossfade', frames: 20, params: {} }; out.push({ transition: t }); } out.push({ clip: c }); });
  const lastId = order[order.length - 1]; if (outT[lastId]) S.lostT[lastId] = outT[lastId];      // kept in case it stops being last
  S.project.timeline = out; return true;
}
function renderTimeline() {
  const rows = $('#rows'); rows.innerHTML = '';
  if (!S.tl) return;
  const tot = total(); S.fit = clamp(($('#tl').clientWidth - LW - 50) / Math.max(tot, 1), 0.6, 14);
  $('#tlin').style.width = LW + Math.max(tot, 1) * ppf() + 60 + 'px';
  const ruler = $('#ruler'); ruler.innerHTML = '';
  const stepS = ppf() > 9 ? 1 : ppf() > 4 ? 2 : ppf() > 2 ? 5 : 10; const step = Math.max(1, Math.round(fps() * stepS));
  for (let f = 0; f <= tot; f += step) ruler.append(el('span', { style: `left:${f * ppf()}px` }, S.units === 'fr' ? String(f) : (f / fps()).toFixed(0) + 's'));
  for (const { R, n, k } of allNotes()) { const m = el('i', { class: 'rvm' + (n.done ? ' done' : ''), style: `left:${k * ppf()}px`, title: `${n.author || 'Cliente'} · ${fmtT(k)}: ${n.text}` }); m.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); goNote(R, n); }); ruler.append(m); }
  ruler.onpointerdown = (e) => { if (S.playing) pause(); const mv = (ev) => seek(frameAtX(ev.clientX)); mv(e); const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); }; addEventListener('pointermove', mv); addEventListener('pointerup', up); };

  const row = (label, cls, ...tools) => { const r = el('div', { class: 'row ' + (cls || '') }, el('div', { class: 'rowlabel' }, ...tools, el('span', { title: label }, label))); rows.append(r); return r; };
  const bar = (r, cls, s, e, text, opts = {}) => {
    const b = el('div', { class: 'bar ' + cls + (opts.sel ? ' sel' : '') + (opts.off ? ' off' : '') + (opts.lock ? ' lock' : '') + (opts.bad ? ' bad' : ''), title: opts.title || text, style: `left:${LW + s * ppf()}px;width:${Math.max(8, (e - s) * ppf())}px` }, text);
    r.append(b); return b;
  };
  const markSel = (b) => { rows.querySelectorAll('.bar.sel').forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); };
  // ---- clips row: click = select, drag the body = reorder, drag the edges = trim
  const cr = row('VIDEO 360', 'cliprow', el('span', { class: 'ico' }, '▶'));
  S.tl.clips.forEach((c, i) => {
    const tr = S.tl.trans[i - 1]; const n = tr ? tr.frames | 0 : 0; const m = mediaOf(c.cfg);
    const b = bar(cr, 't-clip' + (m.title ? ' t-title' : ''), c.off, c.off + c.L, `${m.title ? '✦ ' : ''}${c.cfg.name && !m.title ? c.cfg.name : m.name}${c.plan.identity || m.title ? '' : ' · estab.'}`, { sel: c.id === S.selClip, title: `${c.id} · ${c.cfg.name ? c.cfg.name + ' · ' : ''}${m.name} · ${fmtT(c.L)} — arrastra para reordenar, bordes para recortar` });
    if (!m.title) b.append(el('i', { class: 'hd l' }), el('i', { class: 'hd r' }));
    for (const key of normAimKeys(c.cfg.aim?.keys)) { const x = key.f - c.plan.fin; if (x < 0 || x > c.L) continue; const kd = el('i', { class: 'kd cam', style: `left:${x * ppf()}px`, title: `Cámara ${fmtT(c.off + x)}` }); kd.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); if (S.playing) pause(); selectClip(c.id); seek(c.off + x); }); b.append(kd); }
    b.addEventListener('dblclick', () => seek(c.off));
    b.addEventListener('pointerdown', (ev) => {
      if (ev.button) return; ev.stopPropagation(); ev.preventDefault();
      const side = ev.target.classList.contains('l') ? 'l' : ev.target.classList.contains('r') ? 'r' : null;
      const wasSel = b.classList.contains('sel');
      S.selClip = c.id; S.sel = null; S.selTrans = null; markSel(b); renderSide();
      if (ev.pointerType === 'touch' && !wasSel) return;
      const x0 = ev.clientX; let moved = false;
      if (side) {                                                // trim
        pushUndo(true); const snap = snapTiming();
        const in0 = c.cfg.in ?? 0, out0 = c.cfg.out ?? c.an.quat.length, nQ = c.an.quat.length;
        const mv = (mm) => {
          const df = Math.round((mm.clientX - x0) / ppf());
          if (side === 'l') c.cfg.in = clamp(in0 + df, 0, out0 - 2); else c.cfg.out = clamp(out0 + df, in0 + 2, nQ);
          const len = (c.cfg.out ?? nQ) - (c.cfg.in ?? 0);
          b.style.width = Math.max(8, len * ppf()) + 'px'; dragTip(`${side === 'l' ? 'entrada' : 'salida'} · ${fmtT(len)} de clip`, mm.clientX, mm.clientY);
        };
        const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); dragTip(null); const n = applyRetime(snap); renderTimeline(); renderSide(); markDirty(); seek(S.k); if (n) toast(`${n} capa(s) se movieron con su clip`, { ms: 2500 }); };
        addEventListener('pointermove', mv); addEventListener('pointerup', up); return;
      }
      const mv = (mm) => {                                       // reorder
        if (!moved && Math.abs(mm.clientX - x0) < 6) return; moved = true;
        b.classList.add('dragging'); b.style.transform = `translateX(${mm.clientX - x0}px)`;
        const f = frameAtX(mm.clientX); const to = S.tl.clips.filter((x) => x !== c && x.off + x.L / 2 < f).length;
        dragTip(`mover a la posición ${to + 1} de ${S.tl.clips.length}`, mm.clientX, mm.clientY);
      };
      const up = async (mm) => {
        removeEventListener('pointermove', mv); removeEventListener('pointerup', up); dragTip(null);
        if (!moved) return;
        const f = frameAtX(mm.clientX); const to = S.tl.clips.filter((x) => x !== c && x.off + x.L / 2 < f).length;
        const snap = snapTiming();
        if (moveClip(c.id, to)) { applyRetime(snap); await rebuildAll(); markDirty(); toast(`${m.name} movido a la posición ${to + 1}`, { kind: 'ok', action: { label: 'Deshacer', fn: undo } }); } else renderTimeline();
      };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
    if (i > 0 && n > 0) {
      const tb = bar(cr, 't-trans' + (S.selTrans === i - 1 ? ' sel' : ''), c.off, c.off + n, TRANS_LABEL[tr.type] || tr.type, { title: `Transición ${TRANS_LABEL[tr.type] || tr.type} · ${fmtT(n)} — clic para editar` });
      tb.style.zIndex = 2;
      tb.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); S.selTrans = i - 1; S.sel = null; S.selClip = null; markSel(tb); renderSide(); });
    }
  });
  // ---- one row per layer: drag = move in time, edges = start/end; double-click = go to it
  const layerRow = (L) => {
    const bad = S.os?.failed?.[L.id];
    const eye = el('button', { class: L.enabled === false ? '' : 'on', title: L.enabled === false ? 'Mostrar capa' : 'Ocultar capa', onclick: () => { pushUndo(true); L.enabled = L.enabled === false; markDirty(); renderTimeline(); renderSide(); seek(S.k); } }, L.enabled === false ? '○' : '◉');
    const lock = el('button', { class: L.locked ? 'on' : '', title: L.locked ? 'Desbloquear' : 'Bloquear (no se mueve por accidente)', onclick: () => { pushUndo(true); L.locked = !L.locked; markDirty(); renderTimeline(); renderSide(); } }, L.locked ? '▣' : '▢');
    const r = row(labelOf(L) || L.id, 'lrow' + (L.id === S.sel ? ' on' : ''), eye, lock, el('span', { class: 'ico', style: `color:${TYPE_COLOR[L.type]}` }, bad ? '⚠' : TYPE_ICON[L.type]));
    r.querySelector('.rowlabel span:last-child').addEventListener('click', () => { select(L.id); focusLayer(L); });
    const s = L.start ?? 0, e = L.end ?? total();
    const b = bar(r, 't-' + L.type, s, e, (L.owner ? '✦ ' : '') + labelOf(L), { sel: L.id === S.sel, off: L.enabled === false, lock: !!L.locked, bad: !!bad, title: bad ? `${layerName(L)} — ${bad}` : `${layerName(L)} · ${fmtT(s)}–${fmtT(e)} — arrastra para moverla en el tiempo` });
    b.append(el('i', { class: 'hd l' }), el('i', { class: 'hd r' }));
    for (const f of allKeyFrames(L)) { if (f < 0 || f > e - s) continue; const kd = el('i', { class: 'kd', style: `left:${f * ppf()}px`, title: `Clave ${fmtT(s + f)}` }); kd.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); if (S.playing) pause(); select(L.id); seek(s + f); }); b.append(kd); }
    b.addEventListener('dblclick', () => focusLayer(L));
    b.addEventListener('pointerdown', (ev) => {
      if (ev.button) return; ev.stopPropagation(); ev.preventDefault();
      const wasSel = b.classList.contains('sel');
      S.sel = L.id; S.selClip = null; S.selTrans = null; markSel(b); rows.querySelectorAll('.row.on').forEach((x) => x.classList.remove('on')); r.classList.add('on'); renderSide();
      if (ev.pointerType === 'touch' && !wasSel) return;
      if (L.locked) { toast('Capa bloqueada: desbloquéala con ▣ para moverla', { ms: 3000 }); return; }
      const mode = ev.target.classList.contains('l') ? 'l' : ev.target.classList.contains('r') ? 'r' : 'm';
      const x0 = ev.clientX, s0 = L.start ?? 0, e0 = L.end ?? total(); let moved = false;
      const mv = (m) => {
        if (!moved && Math.abs(m.clientX - x0) < 3) return; if (!moved) { pushUndo(true); moved = true; b.classList.add('dragging'); }
        const df = (m.clientX - x0) / ppf();
        if (mode === 'm') { const len = e0 - s0; let ns = snapFrame(Math.round(s0 + df), L); if (ns === Math.round(s0 + df)) { const ne = snapFrame(Math.round(e0 + df), L); ns = ne - len; } L.start = clamp(ns, 0, Math.max(0, total() - len)); L.end = L.start + len; }
        else if (mode === 'l') L.start = clamp(snapFrame(Math.round(s0 + df), L), 0, e0 - 1); else L.end = clamp(snapFrame(Math.round(e0 + df), L), s0 + 1, total());
        b.style.left = LW + L.start * ppf() + 'px'; b.style.width = Math.max(8, (L.end - L.start) * ppf()) + 'px';
        dragTip(`${fmtT(L.start)} → ${fmtT(L.end)}  (${fmtT(L.end - L.start)})`, m.clientX, m.clientY); draw();
      };
      const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); dragTip(null); b.classList.remove('dragging'); if (moved) { if (mode === 'l') shiftKeys(L, (L.start ?? 0) - s0); markDirty(); renderSide(); renderTimeline(); } };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
    };
  // intro / outro parts are grouped in one row (expand with ▸) so they don't bury your own layers
  const done = new Set(); S.expand = S.expand || {};
  for (const L of S.project.layers || []) {
    if (!L.owner) { layerRow(L); continue; }
    if (done.has(L.owner)) continue; done.add(L.owner);
    const grp = S.project.layers.filter((x) => x.owner === L.owner); const open = !!S.expand[L.owner];
    const tog = el('button', { class: 'on', title: open ? 'Contraer' : 'Ver cada elemento', onclick: () => { S.expand[L.owner] = !open; renderTimeline(); } }, open ? '▾' : '▸');
    const r = row(`${L.owner === 'intro' ? 'Intro' : L.owner === 'outro' ? 'Outro' : L.owner === 'style' ? 'Estilo' : (clipCfg(L.owner)?.name || L.owner)} · ${grp.length}`, 'grow', tog, el('span', { class: 'ico', style: 'color:var(--SGX_Yellow)' }, '✦'));
    r.querySelector('.rowlabel span:last-child').addEventListener('click', () => (L.owner === 'intro' || L.owner === 'outro' ? titlesDialog(L.owner) : L.owner === 'style' ? setMode('quick') : selectClip(L.owner)));
    grp.forEach((G, gi) => {
      const mb = bar(r, 't-' + G.type + ' mini' + (G.id === S.sel ? ' sel' : ''), G.start ?? 0, G.end ?? total(), '', { title: `${layerName(G)} · ${fmtT(G.start ?? 0)}–${fmtT(G.end ?? total())}` });
      mb.style.top = 3 + (gi % 4) * 5 + 'px';
      mb.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); select(G.id); });
      mb.addEventListener('dblclick', () => focusLayer(G));
    });
    if (open) grp.forEach(layerRow);
  }
  if (!(S.project.layers || []).length) rows.append(el('div', { class: 'tlempty' }, 'Arrastra aquí un bloque de “Añadir” o un asset para crear una capa en ese momento.'));
  updateClock();
}

// ---------------------------------------------------------------------------------------------- retiming (layers travel with their clip)
// When clips move, get trimmed or a transition changes length, later clips start at another frame. Layers are stored in
// output frames, so each one is shifted by its own clip's offset change (SGX360 add-on rule: a clip's texts belong to it).
function clipOffsets() { const o = {}; for (const c of S.tl.clips) o[c.id] = c.off; return o; }
function layerOwners() {
  const own = {}, tot = total();
  for (const L of S.project.layers || []) {
    if (L.owner) continue;                                     // intro / outro parts are rebuilt by the titles builder
    if ((L.start ?? 0) <= 0 && (L.end ?? tot) >= tot) { own[L.id] = '*'; continue; }      // spans the whole film
    const a = L.anchor || {}; if (a.clip && (a.mode === 'world' || a.mode === 'track')) { own[L.id] = a.clip; continue; }
    const act = activeAt(S.tl, L.start ?? 0); if (act.length) own[L.id] = act[act.length - 1].id;
  }
  return own;
}
function snapTiming() { return { off: clipOffsets(), own: layerOwners(), total: total() }; }
function applyRetime(snap) {
  rebuildTimeline(); const off = clipOffsets(), tot = total(); let moved = 0;
  for (const L of S.project.layers || []) {
    const cid = snap.own[L.id] || (L.owner && L.owner !== 'style' && off[L.owner] != null ? L.owner : null); if (!cid) continue;   // intro / outro / space parts ride with their clip
    if (cid === '*') { if ((L.end ?? 0) === snap.total || (L.end ?? 0) > tot) L.end = tot; continue; }
    if (off[cid] == null || snap.off[cid] == null) continue;
    const d = off[cid] - snap.off[cid]; if (d) { L.start = Math.max(0, (L.start ?? 0) + d); L.end = Math.max(L.start + 1, (L.end ?? tot) + d); moved++; }
  }
  return moved;
}
function retime(mutate) { const snap = snapTiming(); mutate(); return applyRetime(snap); }

// ---------------------------------------------------------------------------------------------- inspector helpers
function field(label, input, hint) {
  if (hint && String(hint).length > 10) {                       // long hints become a placeholder + tooltip, never a squeezed column
    const i = input.matches?.('input,textarea') ? input : input.querySelector?.('input,textarea');
    if (i && !i.placeholder) i.placeholder = hint; (i || input).title = hint; hint = null;
  }
  return el('div', { class: 'f' }, el('label', { title: label }, label), hint ? el('div', { class: 'fv' }, input, el('span', { class: 'hint' }, hint)) : input);
}
function num(obj, key, o = {}) {
  const i = el('input', { type: 'number', step: o.step ?? 1, value: obj[key] ?? o.def ?? 0, min: o.min, max: o.max });
  i.onchange = i.oninput = () => { let v = parseFloat(i.value); if (Number.isNaN(v)) return; if (o.min != null) v = Math.max(o.min, v); if (o.max != null) v = Math.min(o.max, v); commit(obj, key, v, o); }; return i;
}
// a time field: stored in frames, shown in the units chosen in the transport bar (s or fr)
function tnum(obj, key, o = {}) {
  const secs = S.units !== 'fr'; const f = obj[key] ?? o.def ?? 0;
  const i = el('input', { type: 'number', step: secs ? 0.1 : 1, value: secs ? +(f / fps()).toFixed(2) : f, min: 0 });
  i.onchange = () => { const v = parseFloat(i.value); if (Number.isNaN(v)) return; let fr = Math.round(secs ? v * fps() : v); if (o.min != null) fr = Math.max(o.min, fr); if (o.max != null) fr = Math.min(o.max, fr); commit(obj, key, fr, o); };
  return el('span', { class: 'tnum' }, i, el('span', { class: 'unit' }, secs ? 's' : 'fr'));
}
function commit(obj, key, v, o) {
  if (o.retime) { pushUndo(true); const n = retime(() => { obj[key] = v; }); renderTimeline(); renderSide(); markDirty(); seek(S.k); if (n) toast(`${n} capa(s) se movieron con su clip`, { ms: 2500 }); return; }
  pushUndo(); obj[key] = v; after(o);
}
function rng(label, obj, key, min, max, step, o = {}) {
  const v = obj[key] ?? o.def ?? min, out = el('span', { class: 'sgx-field__value' }, (+v).toFixed(o.dp ?? 2) + (o.unit || ''));
  const i = el('input', { class: 'sgx-range', type: 'range', min, max, step, value: v, 'aria-label': label });
  i.oninput = () => { pushUndo(); obj[key] = parseFloat(i.value); out.textContent = (+i.value).toFixed(o.dp ?? 2) + (o.unit || ''); after(o); if (o.onchange) o.onchange(); };
  return el('div', { class: 'sgx-field' }, el('span', { class: 'sgx-field__label' }, label), out, i);
}
function sel(obj, key, opts, o = {}) {
  const pairs = opts.map((x) => (Array.isArray(x) ? x : [x, x]));
  const s = el('select', {}, pairs.map(([v, t]) => el('option', { value: v }, t))); s.value = obj[key] ?? o.def ?? pairs[0][0];
  s.onchange = () => { if (o.retime) { commit(obj, key, s.value, o); return; } pushUndo(true); obj[key] = s.value; after(o); if (o.rerender) renderSide(); }; return s;
}
function txt(obj, key, o = {}) {
  const i = o.area ? el('textarea', { rows: o.rows || 2 }) : el('input', { type: o.type || 'text' }); i.value = obj[key] ?? o.def ?? '';
  i.oninput = () => { pushUndo(); obj[key] = i.value; after(o); }; return i;
}
function chk(obj, key, o = {}) {
  const i = el('input', { type: 'checkbox' }); i.checked = obj[key] ?? o.def ?? false;
  i.onchange = () => { pushUndo(true); obj[key] = i.checked; after(o); if (o.rerender) renderSide(); }; return i;
}
function seg(obj, key, opts, o = {}) {                         // segmented buttons (few choices, all visible)
  const cur = obj[key] ?? o.def ?? opts[0][0];
  return el('div', { class: 'segm' }, opts.map(([v, t]) => el('button', { class: v === cur ? 'on' : '', onclick: () => { if (o.retime) { commit(obj, key, v, o); return; } pushUndo(true); obj[key] = v; after(o); renderSide(); } }, t)));
}
let afterT = null;
function after(o = {}) {
  markDirty();
  if (o.rebuild) { clearTimeout(afterT); afterT = setTimeout(() => rebuildScene().then(() => { seek(S.k); renderTimeline(); }), 250); }
  else if (o.tlui) { renderTimeline(); draw(); }
  else if (o.timeline) { clearTimeout(afterT); afterT = setTimeout(() => { rebuildTimeline(); renderTimeline(); seek(S.k); }, 40); }
  else draw();
}
function sec(title, kids, open = true) {
  const d = el('details', { class: 'sgx-sec' }, el('summary', {}, title), ...kids.flat());
  d.open = S.secOpen[title] ?? open; d.addEventListener('toggle', () => { S.secOpen[title] = d.open; }); return d;
}
const chips = (...b) => el('div', { class: 'chips' }, ...b);
const btn = (label, fn, cls = '', title) => el('button', { class: 'sgx-btn sgx-btn--sm ' + cls, onclick: fn, title: title || (typeof label === 'string' && label.length > 12 ? label : null) }, typeof label === 'string' ? el('span', { class: 'bl' }, label) : label);
const actbar = (...b) => el('div', { class: 'actbar' }, ...b.filter(Boolean));
const short = (n, max = 16) => { const t = String(n || '').replace(/\.(mp4|webm|mov|m4v)$/i, ''); return t.length > max ? t.slice(0, max - 1) + '…' : t; };
const alertBox = (tag, msg, ...extra) => el('div', { class: 'sgx-alert', style: 'margin:8px 0' }, el('span', { class: 'sgx-alert__tag' }, tag), el('span', { class: 'sgx-alert__msg' }, msg), ...extra);
const hintBox = (msg) => el('div', { class: 'hintbox' }, msg);

// ---------------------------------------------------------------------------------------------- labels
const SHAPE_LABEL = { logo_sgx: 'Logo SGX', hexagon: 'Hexágono', triangle: 'Triángulo', diamond: 'Rombo', square: 'Cuadrado', sgx_bolt: 'Rayo SGX', sgx_gear: 'Engranaje SGX', cube: 'Cubo', sphere: 'Esfera', torus: 'Toroide', pyramid: 'Pirámide', star: 'Estrella', arrow: 'Flecha', circle: 'Círculo', ring: 'Aro' };
const PARTICLE_LABEL = { sparkles: 'Destellos', fireflies: 'Luciérnagas', snow: 'Nieve', embers: 'Brasas', orbit: 'Órbita', specks: 'Plancton' };
const EFFECT_LABEL = Object.fromEntries(Object.entries(EFFECTS).map(([k, v]) => [k, v.label]));
const ANIM_LABEL = { none: 'Ninguna', pop: 'Pop', rise: 'Subir', drop: 'Caer', zoom: 'Zoom', spin: 'Giro', flash: 'Parpadeo', typewriter: 'Máquina de escribir' };
const ANCHOR_HELP = {
  world: 'Se queda pegada a un lugar de la escena: si giras la vista, la capa se queda donde la pusiste.',
  track: 'Sigue un punto del video que se mueve (por ejemplo una torre mientras la cámara avanza).',
  screen: 'Fija respecto a la salida: siempre en la misma dirección del 360 (ideal para títulos y créditos).',
};

// ---------------------------------------------------------------------------------------------- inspector
function stabSection(cfg) {
  const m = mediaOf(cfg); const st = cfg.stabilize || (cfg.stabilize = { enabled: true, sigma: 20, horizon: 0 });
  const k = [];
  const A = ANALYZING[m.key];
  if (A) k.push(alertBox('analizando', A.queued ? 'En cola…' : `Calculando el movimiento de la cámara · ${Math.round(A.progress * 100)}%`, btn('Cancelar', () => A.ctrl.abort(), 'dng')));
  else if (m.missing) k.push(alertBox('falta video', `Arrastra ${short(m.name, 24)} para vincularlo.`));
  else if (m.synthetic) k.push(alertBox('sin estabilizar', 'Se analiza aquí mismo.', btn('◎ Estabilizar', () => runAnalysis(m.key), 'sgx-btn--ground')));
  k.push(field('Estabilizar', chk(st, 'enabled', { def: true, timeline: true })));
  k.push(rng('Suavizado', st, 'sigma', 0, 120, 1, { def: 20, dp: 0, timeline: true }));
  k.push(rng('Horizonte', st, 'horizon', 0, 1, 0.01, { def: 0, timeline: true }));
  k.push(rng('Rumbo', st, 'heading_deg', -180, 180, 1, { def: 0, dp: 0, unit: '°', timeline: true }));
  if (!m.synthetic && !m.missing && !A) k.push(chips(btn('Volver a analizar', () => runAnalysis(m.key), 'sgx-btn--quiet')));
  const nShots = m.an.shots.length; if (nShots > 1) k.push(el('div', { class: 'mut' }, `${nShots} planos (cortes detectados)`));
  return k;
}
function titleClipSection(C) {
  const bg = C.background || (C.background = { mode: 'gradient', top: '#1a3050', bottom: '#00000d', strength: 1 });
  const mode = bg.mode || 'gradient'; const tl = { timeline: true, rerender: true };
  const k = [field('Nombre', txt(C, 'name', { def: '', timeline: true })), field('Duración', tnum(C, 'frames', { min: 1, retime: true })),
    field('Fondo', sel(bg, 'mode', [['gradient', 'Degradado'], ['color', 'Color'], ['space', 'Espacio'], ['grid', 'Rejilla holo'], ['sky', 'Cielo'], ['ocean', 'Mar'], ['aurora', 'Aurora'], ['neon', 'Neón retro'], ['image', 'Foto 360']], { def: 'gradient', ...tl }))];
  if (mode === 'color') k.push(field('Color', txt(bg, 'color', { type: 'color', def: '#1a3050', timeline: true })));
  else if (mode !== 'image') k.push(field('Arriba', txt(bg, 'top', { type: 'color', def: '#1a3050', timeline: true })), field('Abajo', txt(bg, 'bottom', { type: 'color', def: '#00000d', timeline: true })));
  if (mode === 'space' || mode === 'grid' || mode === 'aurora' || mode === 'neon') k.push(rng('Estrellas', bg, 'stars', 0, 2, 0.05, { def: 0.8, timeline: true }));
  if (mode === 'sky' || mode === 'ocean') k.push(rng('Nubes', bg, 'clouds', 0, 2, 0.05, { def: 1, timeline: true }), rng('Sol ↔', bg, 'sun_lon', -180, 180, 1, { def: 35, dp: 0, unit: '°', timeline: true }), rng('Sol ↕', bg, 'sun_lat', -5, 85, 1, { def: 28, dp: 0, unit: '°', timeline: true }));
  if (mode === 'ocean') k.push(field('Mar', txt(bg, 'sea', { type: 'color', def: '#0b3a5c', timeline: true })));
  if (mode === 'aurora') k.push(field('Color 1', txt(bg, 'c1', { type: 'color', def: '#2bff9a', timeline: true })), field('Color 2', txt(bg, 'c2', { type: 'color', def: '#8a4dff', timeline: true })));
  if (mode === 'neon') k.push(field('Sol', txt(bg, 'sun', { type: 'color', def: '#ff6ad5', timeline: true })), field('Rejilla', txt(bg, 'grid', { type: 'color', def: '#ff2bd6', timeline: true })));
  if (mode === 'space') k.push(rng('Nebulosa', bg, 'nebula', 0, 2, 0.05, { def: 0.7, timeline: true }));
  if (mode === 'grid') k.push(field('Rejilla', txt(bg, 'grid', { type: 'color', def: '#00ddff', timeline: true })));
  if (mode !== 'gradient' && mode !== 'color' && mode !== 'image') k.push(field('Variante', num(bg, 'seed', { def: 1, timeline: true })));
  if (mode === 'image') k.push(field('Foto 360', el('span', { class: 'mut', title: bg.image || '' }, bg.image ? short(baseName(bg.image), 22) : '—')), chips(btn('Elegir foto 360…', async () => { const [f] = await pickFile('image/*'); if (!f) return; const t = toast(`Cargando ${f.name}…`, { kind: 'busy', sticky: true }); try { const path = await upload(f); pushUndo(true); bg.image = path; t.close(); after({ timeline: true }); renderSide(); } catch (e) { t.set(e.message, 'err'); } })));
  k.push(rng('Brillo', bg, 'strength', 0, 3, 0.05, { def: 1, timeline: true }));
  if (C.id === 'intro' || C.id === 'outro') k.push(chips(btn('Abrir creador de ' + C.id, () => titlesDialog(C.id), 'sgx-btn--ground')));
  else k.push(chips(btn('＋ Pantalla 2D', () => addScreen('image'), 'sgx-btn--ground', 'Imagen en un panel dentro de este espacio'), btn('＋ Texto 3D', () => dropSpec({ kind: 'layer', type: 'text3d', extra: { props: { ...TEXT3D_STYLES[0][1] } } }, {}))));
  return k;
}
function transitionReadout(i) {
  const A = S.tl.clips[i], B = S.tl.clips[i + 1], tr = S.tl.trans[i]; const n = tr ? tr.frames | 0 : 0;
  if (!A || !B) return '';
  if (!n) return 'Corte directo, sin solaparse.';
  return `Los dos clips se solapan ${fmtT(n)}: la película dura eso menos que la suma.`;
}
function spriteField(P) {                                     // particles: built-in dot, an SGX logo, or your own image
  const imgs = S.assets.filter((a) => a.kind === 'image' && a.state !== 'error');
  const sp = el('select', { 'aria-label': 'Imagen de la partícula' }, [el('option', { value: '' }, 'Punto de luz'), el('option', { value: 'brand/sgx-icon-y.png' }, 'Logo SGX'), el('option', { value: 'brand/sgx-icon-w.png' }, 'Logo blanco'),
    ...imgs.map((a) => el('option', { value: a.path }, short(a.name, 22))), el('option', { value: '__img' }, 'Subir imagen…')]);
  sp.value = P.sprite || '';
  sp.onchange = async () => {
    if (sp.value === '__img') { const [f] = await pickFile('image/*'); if (!f) { renderSide(); return; } const t = toast(`Cargando ${f.name}…`, { kind: 'busy', sticky: true }); try { const path = await upload(f); pushUndo(true); P.sprite = path; if (!P.blend) P.blend = 'normal'; if ((P.size ?? 0.1) < 0.25) P.size = 0.35; t.set('Partículas con tu imagen', 'ok'); } catch (e) { t.set(e.message, 'err'); } }
    else { pushUndo(true); if (sp.value) { P.sprite = sp.value; if ((P.size ?? 0.1) < 0.25) P.size = 0.35; } else delete P.sprite; }
    after({ rebuild: true }); renderSide();
  };
  return field('Imagen', sp);
}
async function pickScreenMedia(L, kind) {
  const [f] = await pickFile(kind === 'video' ? 'video/mp4,video/webm,video/quicktime' : 'image/*'); if (!f) return;
  const t = toast(`Cargando ${f.name}…`, { kind: 'busy', sticky: true });
  try { const path = await upload(f); pushUndo(true); const P = L.props || (L.props = {}); if (kind === 'video') { P.video = path; delete P.path; } else { P.path = path; delete P.video; } markDirty(); await rebuildScene(); renderSide(); renderTimeline(); await seek(S.k); t.set(`Pantalla con ${short(f.name, 20)}`, 'ok'); }
  catch (e) { t.set(`${f.name}: ${e.message}`, 'err'); }
}
async function addScreen(kind) {                             // 2D content (image or flat video) on a glowing panel in the 3D space
  const [f] = await pickFile(kind === 'video' ? 'video/mp4,video/webm,video/quicktime' : 'image/*'); if (!f) return;
  const t = toast(`Cargando ${f.name}…`, { kind: 'busy', sticky: true });
  try { const path = await upload(f); t.close(); await addLayer('screen', { props: { frame: 'glow', frame_color: '#00ddff', curve: 0.15, ...(kind === 'video' ? { video: path, loop: true } : { path }) } }); }
  catch (e) { t.set(`${f.name}: ${e.message}`, 'err'); }
}
// deep spaces: an empty 360 room (like the intro/outro cards) inserted anywhere, for transitions or to show 2D content in 3D
const SPACE_PRESETS = {
  space: ['Espacio profundo', { mode: 'space', top: '#0b1530', bottom: '#000004', stars: 0.8, nebula: 0.7 }],
  void: ['Vacío', { mode: 'space', top: '#05070d', bottom: '#000000', stars: 0.25, nebula: 0 }],
  grid: ['Rejilla holo', { mode: 'grid', top: '#071a2c', bottom: '#000004', grid: '#00ddff', stars: 0.3 }],
  sunset: ['Atardecer', { mode: 'gradient', top: '#2a1846', bottom: '#ff8a3d', strength: 1 }],
  studio: ['Estudio blanco', { mode: 'gradient', top: '#f4f4f4', bottom: '#9a9a9a', strength: 1 }],
  nebula: ['Nebulosa', { mode: 'space', top: '#1a0b30', bottom: '#020008', stars: 1.1, nebula: 1.8, seed: 41 }],
  sky: ['Cielo', { mode: 'sky', top: '#2f6fb5', bottom: '#d8ecff', clouds: 1, sun_lon: 35, sun_lat: 30 }],
  ocean: ['Mar abierto', { mode: 'ocean', top: '#3a7cc0', bottom: '#e9f4ff', sea: '#0b3a5c', clouds: 0.7, sun_lon: 20, sun_lat: 14 }],
  aurora: ['Aurora', { mode: 'aurora', top: '#081a2a', bottom: '#000000', stars: 0.9, c1: '#2bff9a', c2: '#8a4dff', seed: 7 }],
  neon: ['Neón retro', { mode: 'neon', top: '#2a0845', bottom: '#ff6ad5', stars: 0.5, sun: '#ff6ad5', grid: '#ff2bd6' }],
};
// a 360 PHOTO as a scene of the film (equirect 2:1): a still clip that plays like any other (layers, transitions, tour)
const imgSize = (file) => new Promise((res) => { const u = URL.createObjectURL(file); const im = new Image(); im.onload = () => { res([im.naturalWidth, im.naturalHeight]); URL.revokeObjectURL(u); }; im.onerror = () => { res([0, 0]); URL.revokeObjectURL(u); }; im.src = u; });
const isPanoSize = ([w, h]) => w >= 1800 && h > 0 && Math.abs(w / h - 2) < 0.04;
async function addPhotoScene(path, name, o = {}) {
  const P = S.project; const F = fps(); pushUndo(true); const snap = snapTiming();
  let n = 1; const ids = new Set(P.clips.map((c) => c.id)); while (ids.has('foto' + n)) n++; const id = 'foto' + n;
  const clip = { id, kind: 'title', photo: true, name: o.name || String(name || 'Foto 360').replace(/\.[a-z0-9]+$/i, ''), frames: Math.round((o.seconds ?? 8) * F), background: { mode: 'image', image: path, strength: 1, top: '#000000', bottom: '#000000' } };
  const tl = P.timeline; const outroAt = tl.findIndex((x) => x.clip === 'outro');
  const insertAt = outroAt >= 0 ? (tl[outroAt - 1]?.transition ? outroAt - 1 : outroAt) : tl.length;
  const prev = [...tl.slice(0, insertAt)].reverse().find((x) => x.clip);
  P.clips.push(clip); tl.splice(insertAt, 0, ...(prev ? [{ transition: transitionDefaults('crossfade') }] : []), { clip: id });
  applyRetime(snap); S.sel = null; S.selClip = id; S.selTrans = null;
  await rebuildAll(); markDirty(); const C = S.tl.clips.find((c) => c.id === id); if (C && !o.quiet) await seek(C.off + Math.min(C.L - 1, Math.round(F)));
  return id;
}
async function addPhotoFiles(files) {
  for (const f of files) {
    const t = toast(`Cargando ${f.name}…`, { kind: 'busy', sticky: true });
    try { const path = await upload(f); await addPhotoScene(path, f.name, { quiet: files.length > 1 }); t.set(`${short(f.name, 24)}: escena 360 de 8 s (cámbiala en Clip › Duración)`, 'ok'); }
    catch (e) { t.set('No se pudo cargar la foto: ' + (e.message || e), 'err'); }
  }
}
async function insertSpace(preset = 'space', o = {}) {
  const P = S.project; const [label, bg] = SPACE_PRESETS[preset] || SPACE_PRESETS.space;
  let n = 1; const ids = new Set(P.clips.map((c) => c.id)); while (ids.has('space' + n)) n++; const id = 'space' + n;
  const k = Math.round(S.k); const act = activeClipAt(k); const F = fps();
  pushUndo(true); const snap = snapTiming();
  const clip = { id, kind: 'title', name: `${label} ${n}`, frames: Math.round((o.seconds ?? 5) * F), background: { ...bg, seed: n * 977 } };
  P.clips.push(clip);
  const tIn = transitionDefaults(o.tin || 'warp'), tOut = transitionDefaults(o.tout || 'crossfade');
  let at = act ? P.timeline.findIndex((x) => x.clip === act.id) : -1;
  if (at < 0) P.timeline.push(...(P.timeline.length ? [{ transition: tIn }] : []), { clip: id });
  else if (act.id === 'intro' && at === 0 && P.timeline.length > 1) P.timeline.splice(at + 2, 0, { clip: id }, { transition: tOut });  // after the intro's own portal
  else P.timeline.splice(at + 1, 0, { transition: tIn }, { clip: id }, ...(P.timeline[at + 1]?.transition ? [] : P.timeline[at + 1] ? [{ transition: tOut }] : []));
  // the clip that followed keeps its own (old) transition; make sure the space has an exit when something follows
  applyRetime(snap);
  const C = S.tl.clips.find((c) => c.id === id);
  if (bg.mode !== 'gradient') P.layers.push({ id: newId('sp'), owner: id, type: 'particles', start: C.off, end: C.off + C.L, opacity: 1, fade_in: 15, fade_out: 15, size_deg: 180, roll_deg: 0, anchor: { mode: 'screen', lon_deg: 0, lat_deg: 0 }, props: { preset: 'specks', count: 450, size: 0.14, coverage: 'sphere' } });
  S.sel = null; S.selClip = id; S.selTrans = null;
  await rebuildAll(); markDirty(); await seek(C.off + Math.min(C.L - 1, Math.round(F * 1.5))); flyTo(0, 0);
  toast(`${clip.name} · ${fmtT(C.L)} · añade texto, imágenes o pantallas`, { kind: 'ok', ms: 7000, action: { label: 'Deshacer', fn: undo } });
  return clip;
}
function transitionTypeSelect(tr) {                       // grouped: Fundidos / Swipes / Barridos / Inmersivas
  const s0 = el('select', { 'aria-label': 'Tipo de transición' }, TRANSITION_GROUPS.map(([g, gl]) => el('optgroup', { label: gl }, Object.entries(TRANSITIONS).filter(([, v]) => v.group === g).map(([id, v]) => el('option', { value: id }, v.label)))));
  s0.value = tr.type || 'crossfade';
  s0.onchange = () => { pushUndo(true); applyTransitionPreset(tr, s0.value); after({ timeline: true }); renderSide(); renderTimeline(); };
  return s0;
}
function applyTransitionPreset(tr, type) {                    // new defaults, but keep the portal's logo and where you aimed it
  const old = tr.params || {}; const d = transitionDefaults(type); tr.type = type; tr.params = d.params;
  if (['portal', 'zoom_through', 'portal_mesh', 'warp', 'vortex'].includes(type)) for (const k of ['lon_deg', 'lat_deg']) if (old[k] !== undefined) tr.params[k] = old[k];
  if (type === 'portal_mesh') for (const k of ['shape', 'path', 'image']) if (old[k] !== undefined) tr.params[k] = old[k];
  if (!tr.frames) tr.frames = d.frames;
}
function portalShapeField(P) {
  const sh = el('select', { 'aria-label': 'Forma del portal' }, [...PORTAL_SHAPES.map((x) => el('option', { value: x }, SHAPE_LABEL[x] || x)), ...(S.project.kit?.logo ? [el('option', { value: '__kitlogo' }, 'Logo de ' + S.project.kit.name)] : []), ...SGX_PACK.filter((x) => x.cat !== 'personaje').map((x) => el('option', { value: 'pack:' + x.id }, 'SGX 3D · ' + x.name)), el('option', { value: '__img' }, 'Mi logo (PNG/SVG)…'), el('option', { value: '__glb' }, 'Mi modelo .glb…')]);
  const pk = SGX_PACK.find((x) => x.file === P.path); sh.value = P.image && P.image === S.project.kit?.logo?.path ? '__kitlogo' : P.image ? '__img' : pk ? 'pack:' + pk.id : P.path ? '__glb' : (P.shape || 'sgx_gear');
  sh.onchange = async () => {
    if (sh.value === '__img' || sh.value === '__glb') {
      const img = sh.value === '__img'; const [f] = await pickFile(img ? 'image/png,image/svg+xml,image/webp' : '.glb,.gltf'); if (!f) { renderSide(); return; }
      const t = toast(`Cargando ${f.name}…`, { kind: 'busy', sticky: true });
      try { const path = await upload(f); pushUndo(true); if (img) { P.image = path; delete P.path; } else { P.path = path; delete P.image; } t.set(`Portal con ${short(f.name, 20)}`, 'ok'); } catch (e) { t.set(`${f.name}: ${e.message}`, 'err'); }
    } else if (sh.value === '__kitlogo') { pushUndo(true); P.image = S.project.kit.logo.path; delete P.path; }
    else if (sh.value.startsWith('pack:')) { pushUndo(true); P.path = SGX_PACK.find((x) => 'pack:' + x.id === sh.value).file; delete P.image; }
    else { pushUndo(true); P.shape = sh.value; delete P.path; delete P.image; }
    markDirty(); renderSide(); draw();
  };
  return field('Forma', sh, P.image ? baseName(P.image) : P.path ? baseName(P.path) : null);
}
function transitionInspector(side, i) {
  const tr = S.tl.trans[i]; const A = S.tl.clips[i], B = S.tl.clips[i + 1];
  if (!tr || !A || !B) { S.selTrans = null; return false; }
  const P = tr.params || (tr.params = {}); const def = TRANSITIONS[tr.type] || TRANSITIONS.crossfade; const D = def.params || {};
  side.append(el('div', { class: 'sel-title' }, el('b', {}, 'Transición'), el('span', { class: 'tag', style: 'background:var(--c-trans);color:#050505', title: `${mediaOf(A.cfg).name} → ${mediaOf(B.cfg).name}` }, `${short(mediaOf(A.cfg).name, 12)} → ${short(mediaOf(B.cfg).name, 12)}`)));
  const maxN = Math.max(0, Math.min(A.L, B.L) - 1);
  const k = [field('Tipo', transitionTypeSelect(tr)), field('Duración', tnum(tr, 'frames', { min: 0, max: maxN, retime: true }), `≤ ${fmtT(maxN)}`)];
  const dirH = () => rng('Dirección H', P, 'lon_deg', -180, 180, 1, { def: D.lon_deg ?? 0, dp: 0, unit: '°' });
  const dirV = () => rng('Dirección V', P, 'lat_deg', -90, 90, 1, { def: D.lat_deg ?? 0, dp: 0, unit: '°' });
  const colorF = (label, key, d0) => field(label, txt(P, key, { type: 'color', def: D[key] ?? d0 }));
  switch (def.code) {
    case 5:
      k.push(hintBox('Una forma vuela hacia ti y te lleva al siguiente clip.'), portalShapeField(P));
      k.push(dirH(), rng('Dirección V', P, 'lat_deg', -60, 60, 1, { def: 0, dp: 0, unit: '°' }),
        rng('Giro', P, 'spin_deg', -360, 360, 5, { def: 90, dp: 0, unit: '°' }), rng('Distancia', P, 'start_dist', 4, 40, 0.5, { def: 15, dp: 1, unit: ' m' }), rng('Tamaño final', P, 'end_scale', 4, 30, 0.5, { def: 12, dp: 1 }));
      break;
    case 3: k.push(dirH(), dirV()); break;
    case 4: k.push(dirH(), dirV(), rng('Intensidad', P, 'strength', 1.2, 6, 0.1, { def: 2.5, dp: 1 })); break;
    case 2: k.push(rng('Barrido', P, 'degrees', 30, 300, 5, { def: 120, dp: 0, unit: '°' }), field('Sentido', seg(P, 'direction', [[1, 'Derecha'], [-1, 'Izquierda']], { def: 1 }))); break;
    case 6: k.push(colorF('Color', 'color', '#000000')); break;
    case 8: {
      const cur = `${P.axis ?? 0}${(P.direction ?? 1) > 0 ? '+' : '-'}`;
      k.push(field('Dirección', el('div', { class: 'segm' }, [['0+', '←'], ['0-', '→'], ['1+', '↑'], ['1-', '↓']].map(([v, t]) => el('button', { class: v === cur ? 'on' : '', 'aria-label': 'Swipe ' + t, onclick: () => { pushUndo(true); P.axis = +v[0]; P.direction = v[1] === '+' ? 1 : -1; after({}); renderSide(); } }, t)))),
        rng('Recorrido', P, 'degrees', 30, 180, 5, { def: 90, dp: 0, unit: '°' }));
      break;
    }
    case 9: k.push(dirH(), dirV(), rng('Suavidad', P, 'soft', 0.5, 30, 0.5, { def: 4, dp: 1, unit: '°' }), colorF('Borde', 'edge', '#fdcc0d'), rng('Grosor borde', P, 'edge_deg', 0, 8, 0.25, { def: 2, dp: 2, unit: '°' })); break;
    case 10: k.push(dirH(), dirV(), colorF('Borde', 'edge', '#fdcc0d'), rng('Grosor borde', P, 'edge_deg', 0, 8, 0.25, { def: 2, dp: 2, unit: '°' })); break;
    case 11: k.push(dirH(), dirV(), rng('Vueltas', P, 'turns', 0.25, 4, 0.05, { def: 1.5, dp: 2 })); break;
    case 12: k.push(rng('Intensidad', P, 'strength', 0.2, 2, 0.05, { def: 1, dp: 2 })); break;
    case 13: k.push(rng('Suavidad', P, 'soft', 0.02, 0.5, 0.01, { def: 0.12, dp: 2 })); break;
    case 14: k.push(dirH(), dirV(), rng('Velocidad', P, 'strength', 0.3, 2.5, 0.05, { def: 1, dp: 2 }), colorF('Destello', 'color', '#cfe8ff')); break;
    case 15: k.push(field('Sentido', seg(P, 'direction', [[1, 'Hacia arriba'], [-1, 'Hacia abajo']], { def: 1 }))); break;
    case 16: k.push(rng('Celdas', P, 'cells', 8, 160, 1, { def: 48, dp: 0 }), colorF('Borde', 'edge', '#fdcc0d')); break;
    default: break;
  }
  k.push(el('div', { class: 'readout-box' }, transitionReadout(i)));
  k.push(chips(btn('▶ Ver transición', async () => { if (S.playing) pause(); await seek(Math.max(0, B.off - Math.round(fps() * 0.7))); flyTo(P.lon_deg ?? 0, P.lat_deg ?? 0); play(); }),
    btn('Aplicar a todas', () => { pushUndo(true); for (const x of S.project.timeline) if (x.transition && x.transition !== tr) { x.transition.type = tr.type; x.transition.frames = tr.frames; x.transition.params = JSON.parse(JSON.stringify(P)); } after({ timeline: true }); renderTimeline(); toast('Transición aplicada a todos los cortes', { kind: 'ok', action: { label: 'Deshacer', fn: undo } }); }, '', 'Usar esta transición en todos los cortes')));
  side.append(sec('Transición', k));
  return true;
}
function renderSide() {
  KW.length = 0;
  selectionChanged();
  { const L0 = S.project.layers.find((l) => l.id === S.sel); const pb = $('#bPlace'); if (pb) pb.disabled = !L0 || L0.type === 'effect' || L0.type === 'audio' || !!L0.locked; }
  const side = $('#side'); const keepScroll = side.scrollTop; side.innerHTML = '';
  const L = S.project.layers.find((l) => l.id === S.sel);
  const C = S.project.clips.find((c) => c.id === S.selClip);
  if (L) layerInspector(side, L);
  else if (S.selTrans != null && transitionInspector(side, S.selTrans)) { /* shown */ }
  else if (C) {
    const m = mediaOf(C), n = m.an.quat.length, idx = S.tl.clips.findIndex((x) => x.id === C.id);
    side.append(el('div', { class: 'sel-title' }, el('b', {}, m.title ? m.name : 'Clip ' + (idx + 1)), el('span', { class: 'tag', title: m.name }, m.title ? 'título' : short(m.name, 22))));
    const mv = (d) => async () => { const to = clamp(idx + d, 0, S.tl.clips.length - 1); const snap = snapTiming(); if (moveClip(C.id, to)) { applyRetime(snap); await rebuildAll(); markDirty(); } };
    side.append(actbar(btn('◀', mv(-1), '', 'Mover antes'), btn('▶', mv(1), '', 'Mover después'), m.title ? null : btn('✂ Dividir', splitAtPlayhead, '', 'Dividir en el cursor (S)'), btn('Borrar', () => removeClip(C.id), 'dng', 'Eliminar clip')));
    if (m.title) { side.append(sec('Tarjeta de título', titleClipSection(C))); side.append(sec('Experiencia', xpSection(C), !!C.hold)); }
    else {
      side.append(sec('Recorte', [field('Entrada', tnum(C, 'in', { min: 0, max: (C.out ?? n) - 2, retime: true })), field('Salida', tnum(C, 'out', { def: n, min: (C.in ?? 0) + 2, max: n, retime: true })), el('div', { class: 'mut' }, `${fmtT(n)} disponibles · o arrastra sus bordes`)]));
      side.append(sec('Estabilización', stabSection(C)));
      side.append(sec('Orientación animada', aimSection(C), !!(C.aim?.keys?.length)));
      side.append(sec('Gente y objetos delante', occClipSection(C), !!OCCV.busy || storeHas(MATTES[C.analysis])));
      const A = C.audio || (C.audio = {});
      side.append(sec('Experiencia', xpSection(C), !!C.hold));
      side.append(sec('Audio del clip', [rng('Volumen', A, 'volume', 0, 2, 0.01, { def: 1 }), field('Silenciar', chk(A, 'mute')), el('div', { class: 'mut' }, 'El sonido original del video. Se funde solo en las transiciones.')], false));
    }
  } else {
    side.append(el('div', { class: 'sel-title' }, el('b', {}, 'Proyecto'), el('span', { class: 'sgx-readout' }, `${S.project.clips.length} clips · ${(S.project.layers || []).length} capas`)));
    if (!S.project.clips.length) side.append(el('div', { class: 'empty' }, 'Importa un video 360 desde el panel Medios (o arrástralo a la ventana).'));
    side.append(hintBox(tapWord('Haz clic en una capa o un clip para editarlo.')));
    if (S.tl.clips.length) side.append(sec('Clips', S.tl.clips.map((c, i) => { const m = mediaOf(c.cfg); return el('button', { class: 'rowbtn', title: m.name, onclick: () => { selectClip(c.id); seek(c.off); } }, el('span', {}, `${i + 1}  ${short(c.cfg.name || m.name, 30)}`), el('b', {}, m.title ? 'título' : ANALYZING[m.key] ? 'analizando…' : m.missing ? 'falta video' : m.synthetic ? 'sin estabilizar' : fmtT(c.L))); })));
    side.append(lightingSection());
  }
  // transitions overview (when no single transition is selected)
  if (S.selTrans == null && !L && S.tl.trans.length) {
    const kids = S.tl.trans.map((tr, i) => el('button', { class: 'rowbtn', title: `${mediaOf(S.tl.clips[i].cfg).name} → ${mediaOf(S.tl.clips[i + 1].cfg).name}`, onclick: () => { S.selTrans = i; S.sel = S.selClip = null; renderTimeline(); renderSide(); } },
      el('span', {}, `${i + 1} → ${i + 2}  ${TRANS_LABEL[tr?.type] || 'Corte'}`), el('b', {}, fmtT(tr ? tr.frames | 0 : 0))));
    side.append(sec('Transiciones', kids, !C));
  }
  const sum = S.tl.clips.reduce((t, c) => t + c.L, 0);
  side.append(sec('Salida', [el('div', { class: 'sgx-readout', style: 'display:flex;flex-wrap:wrap;gap:4px 12px' }, el('span', {}, `${S.project.output.width}×${S.project.output.height}`), el('span', {}, `${fps()} fps`), el('span', {}, `película ${fmtT(total())}`), el('span', {}, `clips sumados ${fmtT(sum)}`)),
    el('div', { class: 'mut', style: 'margin-top:6px' }, '360 equirectangular 2:1 con metadatos.'), chips(btn('Resumen del render', summaryDialog))], false));
  side.scrollTop = keepScroll;
}
function layerInspector(side, L) {
  const P = L.props || (L.props = {}); let matKids = null;
  side.append(el('div', { class: 'sel-title' }, el('b', {}, layerName(L)), el('span', { class: 'tag', style: `background:${TYPE_COLOR[L.type]};color:#050505` }, LAYER_WORD[L.type]), L.locked ? el('span', { class: 'badge warn' }, 'bloqueada') : null, L.owner ? el('span', { class: 'badge' }, L.owner) : null));
  const bad = S.os?.failed?.[L.id];
  if (bad) side.append(alertBox('no cargó', `${bad}. Usa “Cambiar archivo” abajo o elimínala.`));
  if (L.owner === 'intro' || L.owner === 'outro') side.append(hintBox(`Parte de la ${L.owner}: se rehace al regenerarla.`));
  side.append(actbar(L.type === 'audio' ? null : btn('Ver', () => focusLayer(L), '', 'Ir a la capa'), btn('Duplicar', () => duplicateLayer(L)), btn(L.enabled === false ? 'Mostrar' : 'Ocultar', () => { pushUndo(true); L.enabled = L.enabled === false; markDirty(); renderTimeline(); renderSide(); seek(S.k); }), btn('Borrar', () => removeLayer(L.id), 'dng', 'Eliminar capa')));
  side.append(sec('Cuándo aparece', [field('Empieza', tnum(L, 'start', { tlui: true })), field('Termina', tnum(L, 'end', { tlui: true })),
    chips(btn('Empieza aquí', () => { pushUndo(true); const len = (L.end ?? total()) - (L.start ?? 0); L.start = Math.round(S.k); L.end = Math.min(total(), L.start + len); markDirty(); renderTimeline(); renderSide(); draw(); }), btn('Termina aquí', () => { pushUndo(true); L.end = Math.max(Math.round(S.k), (L.start ?? 0) + 1); markDirty(); renderTimeline(); renderSide(); draw(); })),
    L.type === 'audio' ? null : krng(L, 'opacity', 0, 1, 0.01), field('Fade in', tnum(L, 'fade_in')), field('Fade out', tnum(L, 'fade_out'))]));
  if (L.type !== 'effect' && L.type !== 'audio') {
    const a = L.anchor || (L.anchor = { mode: 'screen', lon_deg: 0, lat_deg: 0 });
    const k = [];
    if (L.type !== 'particles') {
      const segA = seg(a, 'mode', [['world', 'Escena'], ['track', 'Un punto'], ['screen', 'La salida']], { def: 'screen' });
      segA.querySelectorAll('button').forEach((b, i) => { const mode = ['world', 'track', 'screen'][i]; b.onclick = () => setAnchorMode(L, mode); });
      k.push(field('Se mueve con', segA));
      k.push(el('div', { class: 'mut' }, ANCHOR_HELP[a.mode || 'screen']));
    }
    k.push(chips(el('button', { class: 'sgx-btn sgx-btn--sm' + (S.place ? ' is-active' : ''), onclick: () => setPlace(true, 'Haz clic en el visor donde la quieres') }, TOUCH ? '＋ Colocar tocando' : '＋ Colocar con clic')));
    if (a.mode === 'track') {
      const cid = a.clip || S.tl.clips[0]?.id; const trs = (S.analyses[cid]?.tracks) || [];
      k.push(el('div', { class: 'mut' }, a.track ? `Siguiendo el punto ${a.track}` : tapWord('Sin punto: haz clic en el detalle a seguir.')));
      k.push(chips(btn('◎ Punto nuevo', () => { a.forceNew = true; setPlace(true, 'Haz clic en el detalle del video que quieres seguir (se calcula aquí, en tu navegador)'); })));
      if (trs.length) {
        const ts = el('select', {}, [el('option', { value: '' }, '— elegir punto analizado —'), ...trs.map((t) => el('option', { value: t.id }, `${t.id} · ${fmtT(t.start)}–${fmtT(t.start + t.dirs.length - 1)}`))]);
        ts.value = a.track || ''; ts.onchange = () => { pushUndo(true); a.track = ts.value; a.clip = cid; markDirty(); renderSide(); seek(S.k); };
        k.push(field('Punto', ts));
      }
    } else if (L.type !== 'particles' || P.coverage === 'local') {
      k.push(krng(L, 'lon', -180, 180, 0.5, { dp: 1, unit: '°' }), krng(L, 'lat', -85, 85, 0.5, { dp: 1, unit: '°' }));
      if (a.mode !== 'world' && (Math.abs(a.lat_deg ?? 0) > 25 || Math.abs(a.lon_deg ?? 0) > 60) && L.owner) k.push(alertBox('lectura', 'Lejos del frente: cuesta leerla.'));
      if (L.type === 'text' || L.type === 'text3d' || L.type === 'image' || L.type === 'screen') k.push(chips(btn('Repetir detrás', () => { duplicateLayer(L, { lon: 180 }); })));
    }
    if (L.type !== 'particles') k.push(L.type === 'cockpit' || P.vehicle ? null : krng(L, 'size', 2, 120, 0.5, { dp: 1, unit: '°' }), krng(L, 'roll', -180, 180, 1, { dp: 0, unit: '°' }));
    side.append(sec('Dónde está', k));
    if (L.type !== 'cockpit' && !P.vehicle) side.append(sec('Gente delante', occLayerSection(L), occAny() || L.props?.occlude != null));
  }
  if (L.type !== 'audio') side.append(keysSection(L));
  const k = [];
  if (L.type === 'text') {
    const fam = Object.entries(FONTS).find(([, v]) => v === P.family)?.[0] || (/Disket|Orbitron/.test(P.family || '') ? 'Orbitron' : /Arian|Grotesk/.test(P.family || '') ? 'Space Grotesk' : 'Sistema (Inter/Arial)');
    const fs = el('select', {}, Object.keys(FONTS).map((x) => el('option', { value: x }, x))); fs.value = fam; fs.onchange = () => { pushUndo(true); P.family = FONTS[fs.value]; after({ rebuild: true }); };
    const bgOn = el('input', { type: 'checkbox' }); bgOn.checked = !!P.bg; bgOn.onchange = () => { pushUndo(true); P.bg = bgOn.checked ? (P.bg || '#050505') : ''; after({ rebuild: true }); renderSide(); };
    k.push(field('Texto', txt(P, 'text', { area: true, rebuild: true })), field('Fuente', fs), field('Color', txt(P, 'color', { type: 'color', rebuild: true })), field('Contorno', txt(P, 'stroke', { type: 'color', rebuild: true })),
      field('Grosor', num(P, 'stroke_width', { rebuild: true, min: 0 })), field('Tamaño px', num(P, 'font_px', { def: 140, rebuild: true, min: 10 })), field('Alineación', seg(P, 'align', [['left', 'Izq.'], ['center', 'Centro'], ['right', 'Der.']], { def: 'center', rebuild: true })), field('Fondo', bgOn));
    if (P.bg) k.push(field('Color fondo', txt(P, 'bg', { type: 'color', rebuild: true })));
  } else if (L.type === 'seq360') {
    k.push(field('Secuencia / video', txt(P, 'media', { rebuild: true }), 'Ej. lajas_titulos_%04d.png (PNG 360 con transparencia de Blender) o un .mov ProRes 4444, en la carpeta de masters'),
      field('Cuadros/s', txt(P, 'fps', { rebuild: true }), 'Vacío = los de la película'),
      el('div', { class: 'mut' }, 'Se ve solo en el render final del Nodo (va encima de todo, en la misma codificación). Para hacerla: Blender → «Plantilla Blender 360» en Exportar.'));
  } else if (L.type === 'text3d') {
    k.push(field('Texto', txt(P, 'text', { rebuild: true })), field('Fuente', sel(P, 'font3d', Object.entries(FONTS3D).map(([v, f]) => [v, f.label || v]), { def: 'teko', rebuild: true })),
      field('Acabado', sel(P, 'look', Object.entries(TEXT3D_LOOKS), { def: 'metal', rebuild: true })),
      field('Color', txt(P, 'color', { type: 'color', def: '#fdcc0d', rebuild: true })), ...(P.look === 'gradient' ? [field('Color abajo', txt(P, 'color2', { type: 'color', def: '#ff5e00', rebuild: true }))] : []),
      rng('Contorno', P, 'outline', 0, 3, 0.1, { def: 0, dp: 1, rebuild: true }), ...(P.outline ? [field('Color contorno', txt(P, 'outline_color', { type: 'color', def: '#000000', rebuild: true }))] : []),
      field('Vuelo hacia la cámara', sel(P, 'fly', [['', 'No'], ['1', 'Sí: viene de lejos, sube y pasa por encima']], { def: '', rebuild: true })),
      rng('Profundidad', P, 'extrude', 0, 0.4, 0.005, { def: 0.08, dp: 3, rebuild: true }), rng('Bisel', P, 'bevel', 0, 0.05, 0.001, { def: 0.012, dp: 3, rebuild: true }),
      rng('Metal', P, 'metalness', 0, 1, 0.01, { def: 0.2, rebuild: true }), rng('Rugosidad', P, 'roughness', 0, 1, 0.01, { def: 0.45, rebuild: true }), rng('Emisión', P, 'emissive', 0, 1.5, 0.01, { def: 0.08, rebuild: true }),
      el('div', { class: 'mut' }, 'Iluminado por la Luz 3D del proyecto.'));
  } else if (L.type === 'model' && !P.builtin) {
    matKids = modelSection(L, P, k);
    const leaders = (S.project.layers || []).filter((x) => x.id !== L.id && (x.type === 'text3d' || x.type === 'text' || x.type === 'image' || x.type === 'model'));
    k.push(field('Montar encima de', sel(P, 'follow', [['', '— nada —'], ...leaders.map((x) => [x.id, layerName(x)])], { def: '', rebuild: true })), ...(P.follow ? [rng('Altura encima', P, 'follow_up', 0, 2, 0.01, { def: 0.55, rebuild: true })] : []));
  } else if (L.type === 'cockpit') {
    cockpitSection(L, P, k);
  } else if (L.type === 'graphic') {
    graphicSection(L, P, k);
  } else if (L.type === 'hotspot') {
    hotspotSection(L, P, k);
  } else if (L.type === 'image') {
    const asset = S.assets.find((x) => x.path === P.path);
    k.push(field('Archivo', el('span', { class: 'mut', title: P.path || '' }, baseName(P.path) || '—'), asset?.w ? `${asset.w}×${asset.h}px` : null), btn('Cambiar archivo…', async () => {
      const [f] = await pickFile(L.type === 'image' ? 'image/*' : '.glb,.gltf'); if (!f) return;
      const t = toast(`Cargando ${f.name}…`, { kind: 'busy', sticky: true });
      try { const path = await upload(f); pushUndo(true); P.path = path; markDirty(); await rebuildScene(); renderSide(); renderTimeline(); await seek(S.k); t.close(); announce(L); } catch (e) { t.set(`${f.name}: ${e.message}`, 'err'); }
    }));
    if (L.type === 'image') k.push(field('Aditiva', chk(P, 'additive', { rebuild: true })));
    else k.push(el('div', { class: 'mut' }, 'Usa .glb (texturas incluidas).'), rng('Rotación', P, 'spin_deg_s', -360, 360, 1, { def: 0, dp: 0, unit: '°/s' }));
  } else if (L.type === 'model') {
    k.push(field('Forma', sel(P, 'builtin', BUILTIN_SHAPES.map((s) => [s, SHAPE_LABEL[s] || s]), { rebuild: true })), field('Color', txt(P, 'color', { type: 'color', def: P.builtin === 'sgx_gear' ? '#32527b' : '#fdcc0d', rebuild: true })),
      rng('Metal', P, 'metalness', 0, 1, 0.01, { def: 0.55, rebuild: true }), rng('Rugosidad', P, 'roughness', 0, 1, 0.01, { def: 0.35, rebuild: true }), rng('Emisión', P, 'emissive', 0, 1.5, 0.01, { def: 0.22, rebuild: true }), field('Alambre', chk(P, 'wireframe', { rebuild: true })),
      rng('Rotación', P, 'spin_deg_s', -360, 360, 1, { def: 0, dp: 0, unit: '°/s' }));
  } else if (L.type === 'particles') {
    k.push(field('Estilo', sel(P, 'preset', PARTICLE_PRESETS.map((x) => [x, PARTICLE_LABEL[x] || x]), { rebuild: true })), spriteField(P),
      field('Movimiento', sel(P, 'motion', Object.entries(PARTICLE_MOTIONS), { def: 'preset', rebuild: true, rerender: true })),
      field('Cantidad', num(P, 'count', { def: 600, rebuild: true, min: 1, max: 20000 })), rng('Tamaño', P, 'size', 0.02, 1.5, 0.01, { def: 0.1, rebuild: true }), rng('Variación', P, 'size_var', 0, 1, 0.01, { def: 0, rebuild: true }),
      rng('Velocidad', P, 'speed', 0, 4, 0.05, { def: 1, rebuild: true }), rng('Giro', P, 'spin_deg_s', -360, 360, 5, { def: 0, dp: 0, unit: '°/s', rebuild: true }), rng('Parpadeo', P, 'twinkle', 0, 1, 0.01, { def: 0, rebuild: true }),
      field('Mezcla', seg(P, 'blend', [['add', 'Brillo'], ['normal', 'Normal']], { def: 'add', rebuild: true })));
    if (!P.sprite || P.tint) k.push(field('Color', txt(P, 'color', { type: 'color', def: '#ffffff', rebuild: true })), field('Color 2', txt(P, 'color2', { type: 'color', def: '#ffe9a8', rebuild: true })));
    if (P.sprite) k.push(field('Teñir', chk(P, 'tint', { rebuild: true, rerender: true })));
    if (P.motion === 'wind') k.push(rng('Viento', P, 'wind', 0.1, 4, 0.05, { def: 1, dp: 2, rebuild: true }), rng('Dirección', P, 'wind_lon_deg', -180, 180, 1, { def: 90, dp: 0, unit: '°', rebuild: true }));
    if (P.motion === 'rise' || P.motion === 'fall' || P.motion === 'wind') k.push(rng('Recorrido', P, 'height', 2, 20, 0.5, { def: 8, dp: 1, rebuild: true }));
    k.push(field('Cobertura', seg(P, 'coverage', [['sphere', 'Todo'], ['local', 'Una zona']], { def: 'sphere', rebuild: true })));
    if ((P.coverage ?? 'sphere') === 'local') k.push(rng('Radio', P, 'spread_deg', 5, 180, 1, { def: 35, dp: 0, unit: '°', rebuild: true }));
  } else if (L.type === 'fx3d') {
    k.push(field('Efecto', sel(P, 'kind', Object.entries(FX3D_KINDS), { rebuild: true, rerender: true })), field('Color', txt(P, 'color', { type: 'color', def: '#00ddff', rebuild: true })), rng('Velocidad', P, 'speed', 0, 4, 0.05, { def: 1, rebuild: true }));
    if (P.kind === 'grid') k.push(rng('Altura suelo', P, 'height', 0.5, 6, 0.1, { def: 1.6, dp: 1, rebuild: true }), rng('Celda', P, 'cell', 0.5, 8, 0.1, { def: 2, dp: 1, rebuild: true }), field('Techo', chk(P, 'ceiling', { rebuild: true })));
    if (P.kind === 'beams') k.push(field('Cantidad', num(P, 'count', { def: 10, min: 1, max: 64, rebuild: true })), field('Variante', num(P, 'seed', { def: 7, rebuild: true })));
    if (P.kind === 'streaks') k.push(field('Cantidad', num(P, 'count', { def: 400, min: 10, max: 4000, rebuild: true })), rng('Largo', P, 'length', 1, 20, 0.5, { def: 6, dp: 1, rebuild: true }));
  } else if (L.type === 'screen') {
    k.push(field('Contenido', el('span', { class: 'mut', title: P.video || P.path || '' }, baseName(P.video || P.path) || '—')), chips(btn('Imagen…', () => pickScreenMedia(L, 'image')), btn('Video…', () => pickScreenMedia(L, 'video'))),
      field('Marco', seg(P, 'frame', [['glow', 'Brillo'], ['line', 'Línea'], ['none', 'Ninguno']], { def: 'glow', rebuild: true })), field('Color marco', txt(P, 'frame_color', { type: 'color', def: '#00ddff', rebuild: true })),
      rng('Curvatura', P, 'curve', 0, 1, 0.01, { def: 0.15, rebuild: true }));
    if (P.video) k.push(field('Bucle', chk(P, 'loop', { def: true })), field('Inicio (s)', num(P, 'offset_s', { def: 0, step: 0.1, min: 0 })));
  } else if (L.type === 'audio') {
    const asset = S.assets.find((x) => x.path === P.path);
    k.push(field('Archivo', el('span', { class: 'mut', title: P.path || '' }, baseName(P.path) || '—'), asset?.dur ? `${asset.dur.toFixed(1)} s` : null),
      rng('Volumen', P, 'volume', 0, 2, 0.01, { def: 1 }), field('Empieza en (s)', num(P, 'offset_s', { def: 0, step: 0.1, min: 0 }), 'Segundo del archivo donde arranca'), field('Bucle', chk(P, 'loop')),
      chips(btn('Hasta el final', () => { pushUndo(true); L.end = total(); markDirty(); renderTimeline(); renderSide(); }, '', 'Que dure hasta el final del film'), btn('Cambiar archivo…', async () => {
        const [f] = await pickFile('audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac'); if (!f) return;
        try { const path = await upload(f); pushUndo(true); P.path = path; markDirty(); renderSide(); renderTimeline(); } catch (e) { toast(`${f.name}: ${e.message}`, { kind: 'err' }); }
      })), el('div', { class: 'mut' }, 'Fade in / Fade out (arriba) son las entradas y salidas del audio. Se oye al reproducir y va en el MP4.'));
  } else if (L.type === 'effect') {
    P.kind = P.kind || 'color';
    k.push(field('Efecto', sel(P, 'kind', Object.entries(EFFECT_LABEL), { rerender: true })));
    if (P.kind === 'color') k.push(rng('Exposición', P, 'exposure', -2, 2, 0.05, { def: 0 }), rng('Contraste', P, 'contrast', 0.5, 2, 0.01, { def: 1 }), rng('Saturación', P, 'saturation', 0, 2, 0.01, { def: 1 }), rng('Tono', P, 'hue_deg', -180, 180, 1, { def: 0, dp: 0, unit: '°' }), rng('Temperatura', P, 'temperature', -1, 1, 0.02, { def: 0 }));
    if (P.kind === 'vignette') k.push(rng('Intensidad', P, 'strength', 0, 1, 0.01, { def: 0.7 }), rng('Interior', P, 'inner_deg', 10, 170, 1, { def: 70, dp: 0, unit: '°' }), rng('Exterior', P, 'outer_deg', 20, 180, 1, { def: 150, dp: 0, unit: '°' }), field('Centro lon/lat', el('div', { class: 'pair' }, num(P, 'lon_deg'), num(P, 'lat_deg'))));
    if (P.kind === 'glow') k.push(rng('Umbral', P, 'threshold', 0.3, 1, 0.01, { def: 0.78 }), rng('Intensidad', P, 'intensity', 0, 2, 0.01, { def: 0.6 }));
    const fxc = (label, key, d0) => field(label, txt(P, key, { type: 'color', def: d0 }));
    if (P.kind === 'flash') k.push(fxc('Color', 'color', '#ffffff'), rng('Intensidad', P, 'strength', 0, 1, 0.01, { def: 1 }));
    if (P.kind === 'grain') k.push(rng('Cantidad', P, 'amount', 0, 1, 0.01, { def: 0.35 }));
    if (P.kind === 'chroma') k.push(rng('Separación', P, 'strength_deg', 0, 2, 0.01, { def: 0.35, unit: '°' }));
    if (P.kind === 'glitch') k.push(rng('Cantidad', P, 'amount', 0, 1, 0.01, { def: 0.6 }));
    if (P.kind === 'scanlines') k.push(rng('Intensidad', P, 'strength', 0, 1, 0.01, { def: 0.4 }), rng('Densidad', P, 'density', 100, 1200, 10, { def: 400, dp: 0 }));
    if (P.kind === 'leak') k.push(fxc('Color', 'color', '#ff9a3c'), rng('Intensidad', P, 'intensity', 0, 1, 0.01, { def: 0.55 }), rng('Velocidad', P, 'speed', 0, 2, 0.01, { def: 0.25 }), rng('Inicio', P, 'lon_deg', -180, 180, 1, { def: 40, dp: 0, unit: '°' }));
    if (P.kind === 'flare') k.push(fxc('Color', 'color', '#ffe2a8'), rng('Intensidad', P, 'intensity', 0, 3, 0.01, { def: 1 }), rng('Horizontal', P, 'lon_deg', -180, 180, 1, { def: 35, dp: 0, unit: '°' }), rng('Vertical', P, 'lat_deg', -80, 80, 1, { def: 20, dp: 0, unit: '°' }));
    if (P.kind === 'fog') k.push(fxc('Color', 'color', '#9fb7cc'), rng('Densidad', P, 'density', 0, 1, 0.01, { def: 0.5 }), rng('Altura', P, 'height', 0.02, 1, 0.01, { def: 0.35 }), rng('Horizonte', P, 'horizon_deg', -40, 40, 1, { def: 0, dp: 0, unit: '°' }));
    if (P.kind === 'duotone') k.push(fxc('Sombras', 'dark', '#050505'), fxc('Luces', 'light', '#fdcc0d'), rng('Intensidad', P, 'strength', 0, 1, 0.01, { def: 1 }));
    if (P.kind === 'mirror') k.push(field('Modo', seg(P, 'mode', [['half', 'Mitades'], ['quad', 'Cuartos']], { def: 'half' })));
    if (P.kind === 'black') k.push(el('div', { class: 'mut' }, 'Usa Fade in / Fade out para graduarlo.'));
    if (P.kind === 'lut') { const L0 = LUTS.get(P.path); k.push(field('Archivo', el('span', { class: 'mut', title: P.path || '' }, P.path ? baseName(P.path) : '—'), L0 ? `${L0.n}³` : null), chips(btn(P.path ? 'Cambiar .cube…' : 'Elegir .cube…', () => pickLut(L), 'sgx-btn--ground')), rng('Intensidad', P, 'strength', 0, 1, 0.01, { def: 1 }), el('div', { class: 'mut' }, 'LUT 3D (.cube) de Resolve, Premiere o Photoshop. Se aplica después del color.')); }
  }
  side.append(sec('Propiedades', k));
  if (matKids) side.append(sec('Colores y materiales', matKids));
  if (L.type === 'text' || L.type === 'text3d' || L.type === 'image' || L.type === 'model' || L.type === 'screen' || (L.type === 'fx3d' && L.props?.kind === 'rings')) {
    const animOpts = ANIMS.filter((a) => a !== 'typewriter' || L.type === 'text' || L.type === 'text3d').map((a) => [a, ANIM_LABEL[a] || a]);
    side.append(sec('Animación', [field('Entrada', sel(P, 'anim_in', animOpts, { def: 'none' })), field('Salida', sel(P, 'anim_out', animOpts, { def: 'none' })), field('Duración', tnum(P, 'anim_frames', { def: 14, min: 1 })),
      el('div', { class: 'mut' }, 'Lo que ves es lo que se exporta.')], false));
  }
}

// ---------------------------------------------------------------------------------------------- left panels
// drag & drop: every tile can be dragged onto the viewer (placed where you drop it) or onto the timeline (starts there)
function dragSource(node, spec) {
  if (TOUCH) return node;
  node.draggable = true; node.classList.add('dnd');
  node.addEventListener('dragstart', (e) => { S.dragSpec = spec; e.dataTransfer.effectAllowed = 'copy'; try { e.dataTransfer.setData('text/plain', spec.label || 'sgx'); } catch (x) { /* ignore */ } document.body.classList.add('dragging-sgx'); });
  node.addEventListener('dragend', () => { S.dragSpec = null; document.body.classList.remove('dragging-sgx'); dropMarks(null); });
  return node;
}
function dropSpec(spec, at) {                                 // run what a dropped tile stands for
  const lo = layout(); if (lo.phone && lo.m === 'add' && (spec.kind === 'layer' || spec.kind === 'look' || spec.kind === 'gfx' || spec.kind === 'hotspot')) { const r = dropSpec0(spec, at); Promise.resolve(r).then(() => setSheet('edit')); return r; }
  return dropSpec0(spec, at);
}
function dropSpec0(spec, at) {
  if (spec.kind === 'layer') return addLayer(spec.type, JSON.parse(JSON.stringify(spec.extra || {})), at);
  if (spec.kind === 'gfx') return addGraphic(spec.gkind, at);
  if (spec.kind === 'hotspot') return addHotspot(spec.action, at);
  if (spec.kind === 'clip') return addClipFromMedia(spec.key);
  if (spec.kind === 'transition') return setTransitionType(spec.ttype, at.frame);
  if (spec.kind === 'look') return addLayer('effect', { start: 0, end: total(), fade_in: 15, fade_out: 15, props: JSON.parse(JSON.stringify(spec.props)) }, { frame: 0 });
}
const thumbCache = {};
const thumbsReset = (ms) => ms.forEach((m) => { delete thumbCache[m.key]; });
function makeThumb(m) {
  if (thumbCache[m.key] !== undefined) return;
  if (!m.url) return; thumbCache[m.key] = null;
  const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.crossOrigin = 'anonymous'; v.src = m.url;
  const grab = () => {
    try { const c = document.createElement('canvas'); c.width = 168; c.height = 84; c.getContext('2d').drawImage(v, 0, 0, 168, 84); thumbCache[m.key] = c.toDataURL('image/jpeg', 0.7); renderMedia(); } catch (e) { /* tainted or undecodable */ }
    v.removeAttribute('src'); v.load();
  };
  v.addEventListener('loadeddata', () => { v.currentTime = Math.min(1, (v.duration || 2) / 2); }); v.addEventListener('seeked', grab, { once: true });
  v.addEventListener('error', () => { thumbCache[m.key] = ''; });
}
function assetTile(a) {
  const kind = a.kind === 'model' ? 'model' : a.kind === 'video' ? 'video' : a.kind === 'audio' ? 'audio' : 'image';
  const stateBadge = a.state === 'loading' ? el('span', { class: 'astate busy' }, 'cargando…') : a.state === 'error' ? el('span', { class: 'astate err', title: a.error }, '✗ no cargó') : a.state === 'ok' ? el('span', { class: 'astate ok' }, a.w ? `✓ ${a.w}×${a.h}` : '✓ listo') : null;
  const uses = (S.project.layers || []).filter((l) => l.props?.path === a.path || l.props?.video === a.path || l.props?.sprite === a.path).length;
  const spec = kind === 'video' ? { type: 'screen', extra: { props: { video: a.path, loop: true, frame: 'glow', frame_color: '#00ddff', curve: 0.15 } } } : kind === 'audio' ? { type: 'audio', extra: { props: { path: a.path, volume: 1 }, len: Math.round((a.dur || 30) * fps()) } } : { type: kind, extra: { size_deg: kind === 'image' ? 22 : 20, props: { path: a.path } } };
  const t = el('button', { class: 'tile' + (a.state === 'error' ? ' bad' : ''), title: a.error ? `${a.name}: ${a.error}` : `${a.name} — ${TOUCH ? 'toca' : 'clic'} para colocarlo al frente`, onclick: () => { if (a.state === 'error') { toast(`${a.name}: ${a.error}`, { kind: 'err' }); return; } addLayer(spec.type, JSON.parse(JSON.stringify(spec.extra)), kind === 'audio' ? { frame: 0 } : {}); } },
    kind === 'image' ? el('img', { src: a.url, alt: '' }) : el('span', { class: 'glyph' }, kind === 'video' ? '▶' : kind === 'audio' ? '♪' : '◆'), el('span', { class: 'tname' }, a.name), stateBadge, uses ? el('span', { class: 'uses' }, `${uses}×`) : null);
  if (a.state !== 'error') dragSource(t, { kind: 'layer', type: spec.type, label: a.name, extra: spec.extra });
  return t;
}
function toggleInterp(key) {            // drone shot: the node makes a 60 fps copy (RIFE) of this master before the final render
  const m = S.media[key]; if (!m) return; m.interp = !m.interp; markDirty(); renderMedia();
  toast(m.interp ? `${m.name}: marcada como toma de drone (60 fps con RIFE). El Nodo hace la copia al renderizar; en el Studio completo solo cuenta si la película está a 60 fps.` : `${m.name}: sin interpolación.`, { kind: 'ok' });
}
function renderMedia() {
  const p = $('#p-media'); const keep = p.scrollTop; p.innerHTML = '';
  p.append(el('div', { class: 'drophint' }, el('b', {}, 'Sube tus archivos'), TOUCH ? 'Video 360, imágenes, .glb y música' : 'Video 360, imágenes, .glb y música · o arrástralos',
    el('div', { style: 'margin-top:8px' }, btn('＋ Importar', () => $('#importIn').click(), 'sgx-btn--ground'))));
  p.append(el('div', { class: 'h' }, 'Video 360'));
  const keys = Object.keys(S.media);
  if (!keys.length) p.append(el('div', { class: 'empty' }, 'Aún no hay videos.'));
  for (const key of keys) {
    const m = S.media[key]; makeThumb(m);
    const uses = S.project.clips.filter((c) => c.analysis === key).length;
    const th = thumbCache[key] ? el('img', { src: thumbCache[key], alt: '', style: 'width:84px;height:42px;object-fit:cover;border:1px solid var(--line)' }) : el('div', { class: 'ph' });
    const stat = m.missing ? el('span', { class: 'badge warn' }, 'falta video') : ANALYZING[key] ? el('span', { class: 'badge' }, ANALYZING[key].queued ? 'en cola' : `analizando ${Math.round(ANALYZING[key].progress * 100)}%`) : m.synthetic ? el('span', { class: 'badge warn' }, 'sin estabilizar') : el('span', { class: 'badge ok', title: `${m.an.shots.length} planos · ${(m.an.tracks || []).length} puntos seguidos` }, '✓ estable');
    const card = el('div', { class: 'media', title: TOUCH ? m.name : 'Arrástralo a la línea de tiempo' }, th, el('div', { style: 'min-width:0' }, el('div', { class: 'nm', title: m.name }, m.name),
      el('div', { class: 'spec' }, `${m.an.source.width}×${m.an.source.height} · ${(m.an.quat.length / (m.an.source.fps || 30)).toFixed(1)} s`),
      el('div', { class: 'meta' }, stat, m.proxyUrl ? el('span', { class: 'badge ok', title: 'La vista previa usa una copia ligera; el export usa el original' }, 'proxy') : PROXYING[key] ? el('span', { class: 'badge' }, `proxy ${Math.round(PROXYING[key].progress * 100)}%`) : null, uses ? el('span', { class: 'badge', title: `${uses} vez/veces en la película` }, `${uses}× usado`) : null)),
      el('div', { class: 'act' }, btn('＋ Al final', () => addClipFromMedia(key), '', 'Añadir al final de la película'), btn(m.interp ? '60 fps ✓' : '60 fps', () => toggleInterp(key), m.interp ? 'sgx-btn--ground' : '', m.interp ? 'Toma de drone: el Nodo hace una copia a 60 fps con RIFE antes del render final (quitar)' : 'Toma de drone: que el Nodo la lleve a 60 fps con RIFE antes del render final (quita el efecto de imagen triple en el visor)'), !m.proxyUrl && !PROXYING[key] && (m.file || m.blob) && (m.an.source?.width || 0) > 2560 ? btn('⚡ Proxy', () => runProxy(key, { force: true }), '', 'Copia ligera para editar más fluido (el export usa el original)') : null, m.synthetic && !m.missing && !ANALYZING[key] ? btn('◎ Estabilizar', () => runAnalysis(key), 'sgx-btn--ground') : null));
    dragSource(card, { kind: 'clip', key, label: m.name });
    p.append(card);
  }
  p.append(el('div', { class: 'h' }, 'Assets'));
  const grid = el('div', { class: 'grid2' });
  const brand = [['brand/sgx-icon-y.png', 'Logo SGX', 'sgx-icon-y.png'], ['brand/sgx-icon-w.png', 'Logo blanco', 'sgx-icon-w.png']];
  for (const [path, label, f] of brand) grid.append(assetTile({ path, name: label, kind: 'image', url: brandUrl(f), state: 'ok' }));
  const seen = new Set();
  for (const a of S.assets) { seen.add(a.path); grid.append(assetTile(a)); }
  for (const l of S.project.layers) { const path = l.props?.path; if (path && !path.startsWith('brand/') && !seen.has(path)) { seen.add(path); grid.append(assetTile({ path, name: baseName(path), kind: l.type === 'model' ? 'model' : l.type === 'audio' ? 'audio' : 'image', url: assetUrl(path), state: S.os?.failed?.[l.id] ? 'error' : 'ok', error: S.os?.failed?.[l.id] })); } }
  grid.append(el('button', { class: 'tile add', onclick: () => pickFile('image/*,.glb,.gltf', true).then((fs) => fs.length && addAssetFiles(fs)) }, el('span', { class: 'glyph' }, '＋'), el('span', { class: 'tname' }, 'Subir'), el('span', { class: 'astate' }, 'imagen · .glb')));
  grid.append(el('button', { class: 'tile add', onclick: () => addScreen('video') }, el('span', { class: 'glyph' }, '▶'), el('span', { class: 'tname' }, 'Video 2D'), el('span', { class: 'astate' }, 'en una pantalla')));
  grid.append(el('button', { class: 'tile add', onclick: () => pickFile('audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac', true).then((fs) => fs.length && addAudioFiles(fs)) }, el('span', { class: 'glyph' }, '♪'), el('span', { class: 'tname' }, 'Música'), el('span', { class: 'astate' }, 'mp3 · wav · m4a')));
  p.append(grid);
  p.scrollTop = keep;
}

const TEXT_STYLES = [
  ['Título', { text: 'TÍTULO', family: FONTS['Orbitron'], weight: 700, color: '#fdcc0d', stroke: '#050505', stroke_width: 12, font_px: 150 }, 34],
  ['Subtítulo', { text: 'Subtítulo', family: FONTS['Space Grotesk'], weight: 400, color: '#ffffff', stroke: '#000000', stroke_width: 8, font_px: 100 }, 28],
  ['HUD', { text: 'LAT 18.01° N\nLON 66.61° W', family: FONTS['Orbitron'], weight: 400, color: '#00ddff', bg: '#050505', align: 'left', font_px: 64, stroke_width: 0, shadow: false, radius: 6 }, 26],
  ['Alerta', { text: 'ALERTA', family: FONTS['Orbitron'], weight: 700, color: '#050505', bg: '#ffbb00', font_px: 90, stroke_width: 0, shadow: false, radius: 0 }, 26],
  ['Etiqueta', { text: 'Etiqueta', family: FONTS['Sistema (Inter/Arial)'], weight: 700, color: '#ffffff', bg: '#32527b', font_px: 80, stroke_width: 0, shadow: false }, 24],
  ['Escribir', { text: 'escribiendo…', family: FONTS['Orbitron'], weight: 400, color: '#ffffff', stroke: '#000000', stroke_width: 6, font_px: 110, anim_in: 'typewriter', anim_frames: 30 }, 30],
];
const TEXT3D_STYLES = [
  ['Título 3D', { text: 'SGX360', font3d: 'teko', color: '#fdcc0d', extrude: 0.1, bevel: 0.014, metalness: 0.35, roughness: 0.35, anim_in: 'pop', anim_frames: 14 }, 34],
  ['Cromo', { text: 'TÍTULO', font3d: 'teko', color: '#d8dde6', extrude: 0.12, bevel: 0.016, metalness: 0.9, roughness: 0.18, anim_in: 'zoom', anim_frames: 18 }, 32],
  ['Neón', { text: 'NEON', font3d: 'disket', color: '#00ddff', extrude: 0.05, bevel: 0.006, emissive: 1.1, metalness: 0, roughness: 0.6, anim_in: 'flash', anim_frames: 16 }, 28],
  ['Escribir 3D', { text: 'escribiendo…', font3d: 'arian', color: '#ffffff', extrude: 0.06, bevel: 0.008, anim_in: 'typewriter', anim_frames: 30 }, 32],
  ['Color de marca', { text: 'MARCA', font3d: 'teko', look: 'brand', color: '#FF1A1A', extrude: 0.1, bevel: 0.014, outline: 1, outline_color: '#ffffff', anim_in: 'pop', anim_frames: 14 }, 32],
  ['Degradado', { text: 'LAJAS', font3d: 'teko', look: 'gradient', color: '#ffd23f', color2: '#ff5e00', extrude: 0.12, bevel: 0.016, outline: 1, outline_color: '#3a1400', anim_in: 'pop', anim_frames: 14 }, 34],
  ['Vuelo a cámara', { text: 'LAJAS', font3d: 'teko', look: 'gradient', color: '#ffe14d', color2: '#ff7a00', outline: 1, outline_color: '#3a1400', extrude: 0.14, bevel: 0.018, fly: '1' }, 14],
  ['Brillo azul', { text: 'MAYAGÜEZ', font3d: 'teko', look: 'glow', color: '#2fb4ff', extrude: 0.06, bevel: 0.01, anim_in: 'flash', anim_frames: 16 }, 32],
];
const LOOKS = [
  ['Cine', { kind: 'color', exposure: -0.1, contrast: 1.15, saturation: 0.85, temperature: 0.15 }], ['Vívido', { kind: 'color', contrast: 1.2, saturation: 1.35 }],
  ['Frío', { kind: 'color', temperature: -0.5, saturation: 0.95, hue_deg: -6 }], ['Cálido', { kind: 'color', temperature: 0.5, saturation: 1.05 }],
  ['Atardecer', { kind: 'color', temperature: 0.7, saturation: 1.2, exposure: 0.05, hue_deg: 8 }], ['B/N', { kind: 'color', saturation: 0, contrast: 1.15 }],
  ['Viñeta', { kind: 'vignette', strength: 0.7, inner_deg: 70, outer_deg: 150, lon_deg: 0, lat_deg: 0 }], ['Glow', { kind: 'glow', threshold: 0.78, intensity: 0.6 }],
];
// visual effects beyond particles: [label, props, whole film?]
const FX = [
  ['Grano', { kind: 'grain', amount: 0.35 }, true], ['Aberración', { kind: 'chroma', strength_deg: 0.35 }, true], ['Scanlines', { kind: 'scanlines', strength: 0.4, density: 400 }, true],
  ['Light leak', { kind: 'leak', color: '#ff9a3c', intensity: 0.55, speed: 0.25 }, true], ['Destello', { kind: 'flare', intensity: 1, lon_deg: 35, lat_deg: 20 }, true],
  ['Niebla', { kind: 'fog', density: 0.5, height: 0.35 }, true], ['Duotono SGX', { kind: 'duotone', dark: '#050505', light: '#fdcc0d', strength: 0.85 }, true],
  ['Espejo', { kind: 'mirror', mode: 'half' }, true], ['Glitch', { kind: 'glitch', amount: 0.7 }, false], ['Flash', { kind: 'flash', color: '#ffffff', strength: 1 }, false],
];
// ---------------------------------------------------------------------------------------------- animated previews in the library
// Hover (or long-press on touch) a transition, effect or graphic tile: a small looping demo shows what it does.
const PV_TRANS = { crossfade: 'fade', dissolve: 'dissolve', luma: 'fade', fade_black: 'dip', fade_white: 'dipw', fade_color: 'dip', swipe_left: 'swl', swipe_right: 'swr', swipe_up: 'swu', swipe_down: 'swd', whip_pan: 'whip',
  wipe: 'wipe', wipe_up: 'wipeu', clock: 'clock', portal: 'portal', portal_mesh: 'portal', zoom_through: 'zoom', warp: 'warp', flip: 'flip', vortex: 'vortex', glitch: 'glitch' };
let pvEl = null, pvT = null, pvRaf = 0;
function pvScene(cls, label) { return el('div', { class: 'pvs ' + cls }, el('span', {}, label)); }
function pvBuild(spec) {
  const box = el('div', { class: 'pvbox' });
  const thumb = Object.values(thumbCache).find((x) => x) || null;
  if (spec.kind === 'transition') {
    const a = TRANSITIONS[spec.ttype]; const anim = PV_TRANS[spec.ttype] || 'fade';
    const A = pvScene('pa', 'A'), B = pvScene('pb', 'B'); if (thumb) A.style.backgroundImage = `url(${thumb})`;
    if (spec.ttype === 'portal_mesh') B.classList.add('logo');
    box.classList.add('pv-' + anim); box.append(A, B, el('i', { class: 'pvdip' })); box.append(el('b', { class: 'pvl' }, a?.label || spec.ttype));
  } else if (spec.kind === 'gfx') {
    const B = brand(); const cv = graphicCanvas(spec.gkind); cv.className = 'pvcv'; box.classList.add('pv-gfx'); if (thumb) box.style.backgroundImage = `url(${thumb})`; box.append(cv);
    const t0 = performance.now(); const d = GFX_DEFAULTS[spec.gkind];
    const loop = () => { const t = ((performance.now() - t0) / 1000) % 3.2; const st = { tin: Math.min(1, t / 0.6), tout: t > 2.6 ? Math.max(0, (3.2 - t) / 0.6) : 1, rem: 3.2 - t + 1, t };
      drawGraphic(cv, { kind: spec.gkind, title: d.title, subtitle: d.subtitle, color: B.colors.primary, color2: B.colors.secondary, font: FONTS[B.font], font_body: FONTS[B.font_body] }, st); pvRaf = requestAnimationFrame(loop); };
    loop();
  } else {                                                                                       // effects / looks
    const k = spec.props?.kind || spec.extra?.props?.kind || 'color'; const A = pvScene('pa fx-' + k, ''); if (thumb) A.style.backgroundImage = `url(${thumb})`;
    box.classList.add('pv-fx'); box.append(A, el('i', { class: 'pvo fx-' + k })); box.append(el('b', { class: 'pvl' }, EFFECTS[k]?.label || k));
  }
  return box;
}
function pvShow(node, spec) {
  pvHide(); pvEl = el('div', { id: 'pv', role: 'tooltip' }, pvBuild(spec)); document.body.append(pvEl);
  const r = node.getBoundingClientRect(); const w = 200, h = 112; let x = r.left + r.width / 2 - w / 2, y = r.top - h - 10;
  if (y < 8) y = r.bottom + 10; x = Math.max(8, Math.min(innerWidth - w - 8, x)); pvEl.style.left = x + 'px'; pvEl.style.top = y + 'px';
}
function pvHide() { clearTimeout(pvT); cancelAnimationFrame(pvRaf); pvEl?.remove(); pvEl = null; }
function withPreview(node, spec) {
  if (!TOUCH) { node.addEventListener('pointerenter', () => { clearTimeout(pvT); pvT = setTimeout(() => pvShow(node, spec), 220); }); node.addEventListener('pointerleave', pvHide); node.addEventListener('pointerdown', pvHide); }
  else {
    node.addEventListener('pointerdown', () => { clearTimeout(pvT); node.dataset.lp = ''; pvT = setTimeout(() => { node.dataset.lp = '1'; pvShow(node, spec); }, 420); });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) node.addEventListener(ev, () => { clearTimeout(pvT); setTimeout(pvHide, ev === 'pointerup' && node.dataset.lp ? 900 : 0); });
    node.addEventListener('click', (e) => { if (node.dataset.lp) { e.stopImmediatePropagation(); e.preventDefault(); node.dataset.lp = ''; } }, true);   // a long-press only previews
    node.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  return node;
}
function libTile(label, spec, cls = '') {
  const b = btn(label, () => dropSpec(spec, {}), cls); b.title = TOUCH ? label : `${label} · clic: al frente · arrastra: donde sueltes`;
  if (spec.kind === 'transition' || spec.kind === 'gfx' || spec.kind === 'look' || (spec.kind === 'layer' && spec.type === 'effect')) { b.removeAttribute('title'); withPreview(b, spec); }
  return dragSource(b, { ...spec, label });
}
function renderAdd() {
  const p = $('#p-add'); const keep = p.scrollTop; p.innerHTML = '';
  p.append(hintBox(TOUCH ? 'Toca un bloque: aparece al frente.' : 'Clic: al frente · Arrastra: donde lo sueltes.'));
  p.append(el('div', { class: 'h' }, 'Intro y outro'));
  p.append(el('div', { class: 'grid2' }, btn('✦ Intro', () => titlesDialog('intro'), 'sgx-btn--ground', 'Crear intro con cuenta regresiva y portal'), btn('✦ Outro', () => titlesDialog('outro'), 'sgx-btn--ground', 'Crear outro con créditos')));
  p.append(el('div', { class: 'h' }, 'Espacios'));
  const gs = el('div', { class: 'grid2' });
  for (const [id, [name]] of Object.entries(SPACE_PRESETS)) gs.append(btn(name, () => insertSpace(id), id === 'space' ? 'sgx-btn--ground' : '', `${name}: una escena 360 vacía después del clip en el cursor`));
  gs.append(btn('◉ Foto 360', async () => { const fs = await pickFile('image/*', true); if (fs?.length) addPhotoFiles([...fs]); }, 'sgx-btn--ground', 'Una foto 360 (equirectangular 2:1) como escena de la película'));
  p.append(gs, el('div', { class: 'h' }, 'Pantallas 2D'));
  p.append(el('div', { class: 'grid2' }, btn('▭ Imagen', () => addScreen('image'), '', 'Una imagen en un panel dentro del 360'), btn('▭ Video', () => addScreen('video'), '', 'Un video plano en un panel dentro del 360')));
  p.append(el('div', { class: 'h' }, 'Plantillas SGX'));
  const gt = el('div', { class: 'grid2' }); for (const [id, T] of Object.entries(PIECES)) gt.append(btn(T.name, () => runTemplate(id), 'sgx-btn--ground', T.desc));
  p.append(gt);
  p.append(el('div', { class: 'h' }, 'Texto'));
  const g1 = el('div', { class: 'grid2' });
  for (const [name, props, size] of TEXT_STYLES) g1.append(libTile(name, { kind: 'layer', type: 'text', extra: { size_deg: size, props } }));
  p.append(g1, el('div', { class: 'h' }, 'Texto 3D'));
  const g1b = el('div', { class: 'grid2' });
  for (const [name, props, size] of TEXT3D_STYLES) g1b.append(libTile(name, { kind: 'layer', type: 'text3d', extra: { size_deg: size, props } }, 'sgx-btn--ground'));
  g1b.append(libTile('Capa Blender 360', { kind: 'layer', type: 'seq360', extra: { size_deg: 360, props: { media: '' } } }, 'sgx-btn--quiet'));
  p.append(g1b, el('div', { class: 'h' }, 'Formas 3D'));
  const g2 = el('div', { class: 'grid2' });
  for (const s of BUILTIN_SHAPES) g2.append(libTile({ sgx_gear: 'Engranaje', sgx_bolt: 'Rayo SGX' }[s] || SHAPE_LABEL[s], { kind: 'layer', type: 'model', extra: { size_deg: 22, props: { builtin: s, spin_deg_s: 40, anim_in: 'pop', anim_frames: 14 } } }, s.startsWith('sgx') ? 'sgx-btn--ground' : ''));
  p.append(g2, el('div', { class: 'h' }, 'Gráficos 360'));
  const gg = el('div', { class: 'grid2' }); for (const [kind, name] of Object.entries(GFX_KINDS)) gg.append(libTile(name, { kind: 'gfx', gkind: kind }, kind === 'pin' || kind === 'lowerthird' ? 'sgx-btn--ground' : ''));
  p.append(gg, el('div', { class: 'h' }, 'Experiencia interactiva'));
  const gx = el('div', { class: 'grid2' }); for (const [a, name] of Object.entries(XP_ACTIONS)) gx.append(libTile(name, { kind: 'hotspot', action: a }, a === 'go' ? 'sgx-btn--ground' : ''));
  gx.append(btn('▶ Probar experiencia', () => enterXP(0), 'sgx-btn--ground', 'Míralo como lo verá tu público: toca los puntos'));
  p.append(gx); addLibrary3D(p); p.append(el('div', { class: 'h' }, 'Partículas'));
  const g3 = el('div', { class: 'grid2' });
  for (const s of PARTICLE_PRESETS) g3.append(libTile(PARTICLE_LABEL[s] || s, { kind: 'layer', type: 'particles', extra: { props: { preset: s, count: s === 'specks' ? 450 : 600, size: s === 'specks' ? 0.14 : 0.1, coverage: 'sphere' } } }));
  g3.append(btn('＋ Con mi imagen', async () => { const [f] = await pickFile('image/*'); if (!f) return; const t = toast(`Cargando ${f.name}…`, { kind: 'busy', sticky: true }); try { const path = await upload(f); t.close(); await addLayer('particles', { props: { preset: 'sparkles', sprite: path, blend: 'normal', size: 0.35, size_var: 0.5, motion: 'float', spin_deg_s: 30, count: 250, coverage: 'sphere' } }); } catch (e) { t.set(e.message, 'err'); } }, 'sgx-btn--ground', 'Partículas con tu propia imagen (logo, icono, foto)'));
  p.append(g3, el('div', { class: 'h' }, 'Efectos 3D'));
  const g3b = el('div', { class: 'grid2' });
  for (const [kind, name] of Object.entries(FX3D_KINDS)) g3b.append(libTile(name, { kind: 'layer', type: 'fx3d', extra: { props: { kind, color: kind === 'beams' ? '#fdcc0d' : '#00ddff', speed: 1 } } }));
  p.append(g3b, el('div', { class: 'h' }, 'Looks (toda la película)'));
  const g4 = el('div', { class: 'grid2' });
  for (const [name, props] of LOOKS) g4.append(libTile(name, { kind: 'look', props }));
  g4.append(libTile('A negro', { kind: 'layer', type: 'effect', extra: { fade_in: 20, fade_out: 0, props: { kind: 'black' } } }));
  g4.append(btn('◑ LUT (.cube)…', () => pickLut(null), 'sgx-btn--ground', 'Tu LUT de color para toda la película'));
  p.append(g4, el('div', { class: 'h' }, 'Efectos visuales'));
  const g4b = el('div', { class: 'grid2' });
  for (const [name, props, whole] of FX) g4b.append(whole ? libTile(name, { kind: 'look', props }) : libTile(name, { kind: 'layer', type: 'effect', extra: { fade_in: props.kind === 'flash' ? 0 : 2, fade_out: props.kind === 'flash' ? 9 : 2, len: props.kind === 'flash' ? 10 : 18, props } }));
  p.append(g4b);
  for (const [g, gl] of TRANSITION_GROUPS) {
    p.append(el('div', { class: 'h' }, 'Transiciones · ' + gl.toLowerCase()));
    const g5 = el('div', { class: 'grid2' });
    for (const [t, v] of Object.entries(TRANSITIONS).filter(([, x]) => x.group === g)) g5.append(libTile(v.label, { kind: 'transition', ttype: t }, g === 'immersive' ? 'sgx-btn--ground' : ''));
    p.append(g5);
  }
  p.append( el('div', { class: 'mut', style: 'margin-top:6px' }, tapWord('Haz clic: va al corte más cercano.')));
  p.scrollTop = keep;
}

function copyBtn(text, label = 'Copiar') {
  const b = el('button', { class: 'sgx-btn sgx-btn--sm' }, label);
  b.onclick = async () => { try { await navigator.clipboard.writeText(typeof text === 'function' ? text() : text); b.textContent = 'Copiado ✓'; } catch (e) { b.textContent = 'Selecciona y copia'; } setTimeout(() => (b.textContent = label), 1800); };
  return b;
}
// ---------------------------------------------------------------------------------------------- warnings (non-blocking, like the add-on)
function warnings() {
  const W = []; const tot = total();
  const o = S.project.output; if (o.width !== o.height * 2) W.push({ lvl: 'err', msg: `La salida es ${o.width}×${o.height}: un 360 equirectangular tiene que ser 2:1.` });
  for (const [id, why] of Object.entries(S.os?.failed || {})) { const L = S.project.layers.find((l) => l.id === id); if (L) W.push({ lvl: 'err', msg: `${layerName(L)}: ${why}.`, fix: ['Ver', () => { select(L.id); focusLayer(L); }] }); }
  for (const m of Object.values(S.media)) {
    if (m.missing) W.push({ lvl: 'warn', msg: `${m.name}: falta el video (no cabía en la nube). Arrástralo a la ventana para vincularlo; si no, ese clip sale en negro.`, fix: ['Buscar', () => $('#importIn').click()] });
    else if (m.synthetic && !ANALYZING[m.key]) W.push({ lvl: 'info', msg: `${m.name}: sin estabilizar (opcional; si viene con FlowState no hace falta).`, fix: ['Estabilizar', () => runAnalysis(m.key)] });
  }
  const ids = new Set(S.tl.clips.map((c) => c.id));
  for (const L of S.project.layers || []) {
    if ((L.start ?? 0) >= tot) W.push({ lvl: 'warn', msg: `${layerName(L)} empieza después del final de la película.`, fix: ['Traer', () => { pushUndo(true); const len = (L.end ?? tot) - (L.start ?? 0); L.end = tot; L.start = Math.max(0, tot - len); markDirty(); renderTimeline(); renderSys(); }] });
    const a = L.anchor || {}; if (a.clip && (a.mode === 'world' || a.mode === 'track') && !ids.has(a.clip)) W.push({ lvl: 'warn', msg: `${layerName(L)} estaba pegada a un clip que ya no está: no se verá.`, fix: ['Fijar a la salida', () => { pushUndo(true); L.anchor = { mode: 'screen', lon_deg: 0, lat_deg: 0 }; markDirty(); rebuildScene().then(() => { renderSys(); seek(S.k); }); }] });
    if (L.owner && a.mode === 'screen' && (Math.abs(a.lat_deg ?? 0) > 25 || Math.abs(a.lon_deg ?? 0) > 60) && !L.mirror) W.push({ lvl: 'info', msg: `${layerName(L)} (${L.owner}) está fuera de la zona cómoda de lectura.`, fix: ['Ver', () => { select(L.id); focusLayer(L); }] });
  }
  S.tl.trans.forEach((tr, i) => { const A = S.tl.clips[i], B = S.tl.clips[i + 1]; const n = tr ? tr.frames | 0 : 0; if (n >= Math.min(A.L, B.L)) W.push({ lvl: 'err', msg: `La transición ${mediaOf(A.cfg).name} → ${mediaOf(B.cfg).name} dura más que uno de sus clips.`, fix: ['Editar', () => { S.selTrans = i; S.sel = S.selClip = null; renderSide(); renderTimeline(); }] }); });
  return W;
}
function stages() {
  const clips = S.project.clips.filter((c) => !isTitleClip(c)), media = Object.values(S.media); const syn = media.filter((m) => m.synthetic);
  const nL = (t) => (S.project.layers || []).filter((l) => l.type === t).length; const nTr = S.tl.trans.filter(Boolean).length;
  const stabOn = clips.filter((c) => c.stabilize?.enabled !== false && !mediaOf(c).synthetic).length;
  const hasIntro = S.project.clips.some((c) => c.id === 'intro'), hasOutro = S.project.clips.some((c) => c.id === 'outro');
  return [
    { id: 'import', name: 'Importar', where: 'navegador', led: clips.length ? '' : 'sgx-led--off', desc: `${clips.length} clips · ${media.length} videos · ${S.assets.length} assets`, val: clips.length },
    { id: 'analyze', name: 'Analizar', where: 'navegador', led: Object.keys(ANALYZING).length ? 'sgx-led--off' : syn.length ? 'sgx-led--alert' : (media.length ? '' : 'sgx-led--off'), desc: Object.keys(ANALYZING).length ? `Analizando ${Object.keys(ANALYZING).length} video(s)…` : syn.length ? `${syn.length} video(s) sin estabilizar.` : 'Cámara, cortes y horizonte listos.', val: Object.keys(ANALYZING).length ? '…' : syn.length ? '!' : '✓' },
    { id: 'stab', name: 'Estabilizar', where: 'navegador = export', led: stabOn ? '' : 'sgx-led--off', desc: `${stabOn} clip(s) estabilizados.`, val: stabOn },
    { id: 'layers', name: 'Capas', where: 'navegador = export', led: (S.project.layers || []).length ? '' : 'sgx-led--off', desc: `${nL('text') + nL('text3d')} texto · ${nL('image')} imagen · ${nL('model')} 3D · ${nL('particles')} partículas · ${nL('effect')} efectos`, val: (S.project.layers || []).length },
    { id: 'trans', name: 'Transiciones', where: 'portal SGX = export', led: nTr ? '' : 'sgx-led--off', desc: `${nTr} transición(es)${hasIntro ? ' · intro' : ''}${hasOutro ? ' · outro' : ''}`, val: nTr },
    { id: 'export', name: 'Exportar 360', where: 'navegador', led: clips.length ? '' : 'sgx-led--off', desc: 'Desde el navegador y las copias de vista previa (revisiones rápidas). El archivo para el Quest sale del Render local (Nodo).', val: '→' },
  ];
}
// ---------------------------------------------------------------------------------------------- parche de nadir (tapar el trípode)
let nadirT = null;
const nadirCfg = () => (S.project.nadir = { ...NADIR_DEFAULTS, ...(S.project.nadir || {}) });
function nadirChanged(o = {}) { markDirty(); clearTimeout(nadirT); nadirT = setTimeout(refreshNadir, o.now ? 0 : 120); if (o.ui) { renderSys(); renderQuick(); } }
function lookDown() { if (S.rf.on) toggleReframe(false); if (S.flat) toggleFlat(); flyTo(dirToLonlat(viewDir())[0], -88); }
function nadirLogoOptions() {
  const B = brand(); const o = [['brand/sgx-icon-y.png', 'Logo SGX (amarillo)'], ['brand/sgx-icon-w.png', 'Logo SGX (blanco)']];
  if (S.project.kit?.logo) o.push([B.logo, `Logo de ${S.project.kit.name}`]); if (S.project.kit?.logo2) o.push([B.logo2, `Logo claro de ${S.project.kit.name}`]);
  for (const a of S.assets.filter((x) => x.kind === 'image')) o.push([a.path, baseName(a.path)]);
  o.push(['', 'Sin logo']); return o;
}
function nadirSection(open = false) {
  const N = nadirCfg();
  const on = el('input', { type: 'checkbox' }); on.checked = !!N.on;
  on.onchange = () => { pushUndo(true); const B = brand(); N.on = on.checked; if (N.on && !S.project.nadir?._set) { N.bg = B.colors.dark || '#050505'; N.ring = B.colors.primary; if (S.project.kit?.logo) N.logo = B.logo; N._set = 1; } nadirChanged({ ui: true, now: true }); if (N.on) { lookDown(); toast('Parche de nadir: mira abajo para verlo', { ms: 2500 }); } };
  const kids = [field('Tapar el trípode', on, 'Un disco con logo en el piso del 360')];
  if (N.on) {
    const logo = el('select', { 'aria-label': 'Logo del parche' }, nadirLogoOptions().map(([v, t]) => el('option', { value: v }, t))); logo.value = N.logo || '';
    logo.onchange = () => { pushUndo(true); N.logo = logo.value; nadirChanged(); };
    const up = btn('Subir logo…', async () => { const [f] = await pickFile('image/png,image/webp,image/svg+xml,image/jpeg'); if (!f) return; try { const path = await upload(f); pushUndo(true); N.logo = path; nadirChanged({ ui: true }); } catch (e) { toast(e.message, { kind: 'err' }); } });
    const txtI = el('input', { type: 'text', placeholder: 'Opcional: @tumarca · web', maxlength: 40 }); txtI.value = N.text || ''; txtI.oninput = () => { pushUndo(); N.text = txtI.value; nadirChanged(); };
    const solo = el('input', { type: 'checkbox' }); solo.checked = N.videos_only !== false; solo.onchange = () => { pushUndo(true); N.videos_only = solo.checked; nadirChanged(); };
    kids.push(field('Logo', el('div', { class: 'chips' }, logo, up)),
      rng('Tamaño', N, 'size_deg', 8, 45, 0.5, { def: 24, dp: 1, unit: '°', onchange: () => nadirChanged() }),
      field('Fondo', colorPick(N.bg, (c) => { pushUndo(true); N.bg = c || '#050505'; nadirChanged({ ui: true }); })),
      field('Aro', colorPick(N.ring, (c) => { pushUndo(true); N.ring = c; nadirChanged({ ui: true }); }, { clear: true })),
      rng('Logo', N, 'logo_scale', 0.2, 0.9, 0.01, { def: 0.6, dp: 2, onchange: () => nadirChanged() }),
      rng('Girar', N, 'rot_deg', -180, 180, 1, { def: 0, dp: 0, unit: '°', onchange: () => nadirChanged() }),
      rng('Opacidad', N, 'opacity', 0, 1, 0.01, { def: 1, onchange: () => nadirChanged() }),
      field('Texto', txtI), field('Solo en videos', solo, 'No aparece en intro, outro ni espacios'),
      chips(btn('↓ Mirar abajo', lookDown, 'sgx-btn--ground')));
  }
  return sec('Parche de nadir', kids, open || !!N.on);
}

function renderSys() {
  const p = $('#p-sys'); const keep = p.scrollTop; p.innerHTML = '';
  const W = warnings();
  p.append(el('div', { class: 'h' }, `Avisos (${W.length})`));
  if (!W.length) p.append(el('div', { class: 'mut' }, 'Todo en orden.'));
  for (const w of W) p.append(el('div', { class: 'warn ' + w.lvl }, el('span', { class: 'sgx-led ' + (w.lvl === 'err' ? 'sgx-led--alert' : w.lvl === 'warn' ? 'sgx-led--alert' : '') }), el('span', {}, w.msg), w.fix ? btn(w.fix[0], w.fix[1]) : null));
  p.append(el('div', { class: 'h' }, 'Acabado'), nadirSection());
  p.append(el('div', { class: 'h' }, 'Nube'));
  p.append(el('div', { class: 'kv' }, el('span', { class: 'badge ok' }, 'NAVEGADOR'), el('span', {}, 'análisis, preview, VR y export'), el('span', { class: 'badge' + (S.cloudApi ? ' ok' : '') }, S.cloudApi?.kind === 'local' ? 'LOCAL' : 'NUBE'), el('span', {}, S.cloudApi?.kind === 'cloud' ? 'proyectos en tu cuenta' : S.cloudApi ? 'proyectos y videos en este navegador' : 'sin guardado')));
  p.append(chips(btn('Mis proyectos', projectsDialog, 'sgx-btn--ground')));
  p.append(el('div', { class: 'h' }, 'Pipeline'));
  for (const s of stages()) {
    const body = el('div', { style: 'min-width:0' }, el('h5', {}, s.name), el('p', {}, s.desc));
    if (s.cmd) body.append(el('pre', { class: 'cmd' }, s.cmd), copyBtn(s.cmd));
    if (s.id === 'export') body.append(chips(btn('Exportar', exportDialog, 'sgx-btn--ground'), btn('Resumen', summaryDialog)));
    p.append(el('div', { class: 'stage', title: s.desc }, el('span', { class: 'sgx-led ' + s.led }), body));
  }
  const badge = $('#bWarn'); if (badge) { const n = W.filter((w) => w.lvl !== 'info').length; badge.hidden = !n; badge.textContent = `⚠ ${n}`; const d = $('#mtabs .mdot'); if (d) d.hidden = !n; }
  p.scrollTop = keep;
}
function renderPipe() {
  const nav = $('#pipe'); nav.innerHTML = '';
  const act = { import: () => $('#importIn').click(), analyze: () => { const m = Object.values(S.media).find((x) => x.synthetic && !x.missing); if (m) runAnalysis(m.key); else setTab('sys'); }, stab: () => { S.secOpen['Estabilización'] = true; const c = S.project.clips.find((x) => !isTitleClip(x)); if (c) selectClip(c.id); }, layers: () => setTab('add'), trans: () => { setTab('add'); }, export: exportDialog };
  stages().forEach((s, i) => {
    if (i) nav.append(el('span', { class: 'arr' }, '›'));
    nav.append(el('button', { onclick: act[s.id], title: s.where }, el('span', { class: 'sgx-led ' + s.led }), s.name, el('b', {}, String(s.val))));
  });
  renderSys();
}
function setTab(t) {
  S.tab = t;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  ['media', 'add', 'sys'].forEach((x) => $('#p-' + x).classList.toggle('on', x === t));
}

// ---------------------------------------------------------------------------------------------- intro & outro builder (SGX360 Titles add-on)
// Intro: a title card before the first clip (countdown, title, logos, glowing specks) that opens into clip 1 through a portal.
// Outro: a portal out of the last clip into a title card with credits. Everything it makes is tagged `owner`, so rebuilding
// replaces only its own parts; your layers are never touched.
const TITLE_DEFAULTS = {
  intro: { title: 'MI VIDEO 360', title_start: 1.0, title_dur: 5, title_width: 40, title_el: 4, title_fx: 'pop', subtitle: '', countdown: true, cd_from: 5, cd_step: 1, cd_final: '', cd_start: 0.6,
    logos: true, logo_az: 42, specks: true, mode: 'gradient', top: '#1a3050', bottom: '#00000d', strength: 1, transition: 'portal_mesh', trans_s: 2, shape: 'sgx_gear', fade_in: 1, mirror: false },
  outro: { credits: 'Una producción de Spatialgineers\n\nDirección: Nombre Apellido\nProducción: Nombre Apellido, Nombre Apellido\n\nCámara 360: Nombre Apellido\nEdición: SGX360 Studio', layout: 'FRONT', cr_start: 2.5, cr_line: 1.1, cr_min: 3.5, cr_gap: 0.3, cr_size: 4, cr_el: 0,
    final: 'GRACIAS', logos: true, specks: true, mode: 'gradient', top: '#1a3050', bottom: '#00000d', strength: 1, transition: 'portal_mesh', trans_s: 2, shape: 'sgx_gear', fade_out: 2 },
};
function parseCredits(txtIn) {                                 // add-on format: '#' comments, blank line = new card, "Role: a, b" = role + names
  const cards = []; let cur = [];
  const lines = String(txtIn || '').replace(/\r/g, '').split('\n');
  const isCsv = lines.some((l) => l.includes(',') && !l.includes(':')) && lines.every((l) => !l.trim() || l.includes(',') || !l.includes(' '));
  for (const raw of lines) {
    const l = raw.trim();
    if (l.startsWith('#')) continue;
    if (!l) { if (cur.length) cards.push(cur); cur = []; continue; }
    if (isCsv) { const [role, ...names] = l.split(',').map((x) => x.trim()).filter(Boolean); cur.push(role, ...names); continue; }
    const m = /^([^:]{1,40}):\s*(.+)$/.exec(l);
    if (m) { cur.push(m[1].trim().toUpperCase()); m[2].split(',').map((x) => x.trim()).filter(Boolean).forEach((n) => cur.push(n)); } else cur.push(l);
  }
  if (cur.length) cards.push(cur);
  return cards;
}
function textWidthDeg(props, degPerEm) {                       // same layout maths as the text canvas in scene.js
  const c = document.createElement('canvas').getContext('2d'); const fp = props.font_px ?? 140;
  c.font = `${props.weight ?? 700} ${fp}px ${props.family || 'Inter, Arial, sans-serif'}`;
  const w = Math.max(...String(props.text).split('\n').map((l) => c.measureText(l).width)) + fp * 0.7;
  return clamp((w / fp) * degPerEm, 3, 150);
}
function removeTitlePart(kind) {
  const P = S.project; const id = kind;
  P.layers = (P.layers || []).filter((l) => l.owner !== kind);
  const i = P.timeline.findIndex((x) => x.clip === id);
  if (i >= 0) { if (kind === 'intro') P.timeline.splice(i, P.timeline[i + 1]?.transition ? 2 : 1); else P.timeline.splice(P.timeline[i - 1]?.transition ? i - 1 : i, P.timeline[i - 1]?.transition ? 2 : 1); }
  P.clips = P.clips.filter((c) => c.id !== id);
}
async function buildTitles(kind, cfg, opt = {}) {
  const P = S.project; const F = fps(); const fr = (s) => Math.max(0, Math.round(s * F));
  const real = P.clips.filter((c) => !isTitleClip(c));
  if (!real.length) { if (!opt.quiet) toast('Primero añade un video 360.', { kind: 'err' }); return; }
  if (!opt.quiet) pushUndo(true);
  const snap = snapTiming();
  removeTitlePart(kind);
  const B = brand(); const font = FONTS[B.font], body = FONTS[B.font_body]; const C1 = B.colors.primary;
  const L = [];                                                 // [startSec, durSec, layer]
  const txtLayer = (text, o) => ({ type: 'text', anchor: { mode: 'screen', lon_deg: o.az ?? 0, lat_deg: o.el ?? 0 }, roll_deg: 0, opacity: 1,
    props: { text, family: o.family || font, weight: o.weight ?? 700, color: o.color || '#ffffff', stroke: '#050505', stroke_width: o.stroke ?? 8, font_px: o.font_px || 140, anim_in: o.anim || 'none', anim_out: o.anim_out || 'none', anim_frames: o.anim_frames ?? 14, align: o.align || 'center' } });
  let contentEnd = 0;
  const push = (startS, durS, layer, fadeS = 0.6) => { L.push([startS, durS, layer, fadeS]); contentEnd = Math.max(contentEnd, startS + durS); };
  if (kind === 'intro') {
    if (cfg.countdown) {
      const n = clamp(cfg.cd_from | 0, 1, 99), st = Math.max(0.2, +cfg.cd_step || 1);
      for (let i = 0; i < n + (cfg.cd_final ? 1 : 0); i++) {
        const label = i < n ? String(n - i) : cfg.cd_final;
        const ly = txtLayer(label, { el: 0, font_px: 200, color: i < n ? C1 : '#ffffff', anim: 'pop', anim_frames: Math.min(fr(0.3), fr(st / 2)) || 1 });
        ly.size_deg = textWidthDeg(ly.props, 11); push(cfg.cd_start + i * st, st, ly, Math.min(0.15, st / 3));
      }
    }
    const tStart = cfg.countdown ? Math.max(cfg.title_start, cfg.cd_start + (cfg.cd_from + (cfg.cd_final ? 1 : 0)) * cfg.cd_step) : cfg.title_start;
    if (cfg.title) {
      let ly = txtLayer(String(cfg.title).replace(/\|/g, '\n'), { el: cfg.title_el, color: C1, anim: cfg.title_fx === 'typewriter' ? 'typewriter' : cfg.title_fx, anim_frames: cfg.title_fx === 'typewriter' ? fr(1.2) : 14 });
      if (cfg.title_3d) ly = { type: 'text3d', anchor: ly.anchor, roll_deg: 0, opacity: 1, props: { text: ly.props.text, font3d: 'teko', color: '#fdcc0d', extrude: 0.1, bevel: 0.014, metalness: 0.35, roughness: 0.35, anim_in: ly.props.anim_in, anim_out: 'none', anim_frames: ly.props.anim_frames } };
      ly.size_deg = +cfg.title_width || 40; push(tStart, cfg.title_dur, ly, 0.8);
      if (cfg.mirror) { const m = JSON.parse(JSON.stringify(ly)); m.anchor.lon_deg += 180; m.mirror = true; push(tStart, cfg.title_dur, m, 0.8); }
      if (cfg.subtitle) { const s2 = txtLayer(cfg.subtitle, { el: (cfg.title_el || 0) - 7, family: body, weight: 400, font_px: 100, anim: 'rise' }); s2.size_deg = textWidthDeg(s2.props, 2.2); push(tStart + 0.5, cfg.title_dur - 0.5, s2, 0.8); }
    }
    if (cfg.logos) for (const az of [-cfg.logo_az, +cfg.logo_az]) push(cfg.countdown ? cfg.cd_start + 1.4 : 0.5, Math.max(3, contentEnd - (cfg.countdown ? cfg.cd_start + 1.4 : 0.5)), { type: 'image', anchor: { mode: 'screen', lon_deg: az, lat_deg: 0 }, size_deg: 12, roll_deg: 0, opacity: 1, props: { path: B.logo, anim_in: 'zoom', anim_frames: 16 } }, 0.8);
  } else {
    const cards = parseCredits(cfg.credits); let t = +cfg.cr_start || 0;
    cards.forEach((lines, ci) => {
      const dur = Math.max(+cfg.cr_min || 3.5, lines.length * (+cfg.cr_line || 1.1));
      const az = cfg.layout === 'WRAP' ? ((72 * ci + 180) % 360) - 180 : 0;
      const ly = txtLayer(lines.join('\n'), { az, el: +cfg.cr_el || 0, family: body, weight: 400, font_px: 100, stroke: 6 });
      ly.size_deg = textWidthDeg(ly.props, +cfg.cr_size || 2.6); push(t, dur, ly, 0.6);
      if (cfg.layout === 'DUAL') { const m = JSON.parse(JSON.stringify(ly)); m.anchor.lon_deg = az + 180; m.mirror = true; push(t, dur, m, 0.6); }
      t += dur + (+cfg.cr_gap || 0);
    });
    const after = cards.length ? t + 0.5 - (+cfg.cr_gap || 0) : (+cfg.cr_start || 0);
    if (cfg.final) { const ly = txtLayer(cfg.final, { el: 3, color: C1, anim: 'pop' }); ly.size_deg = textWidthDeg(ly.props, 5); push(after, 4, ly, 0.8); }
    if (cfg.logos) push(after + 0.6, 3.4, { type: 'image', anchor: { mode: 'screen', lon_deg: 0, lat_deg: -14 }, size_deg: 10, roll_deg: 0, opacity: 1, props: { path: B.logo, anim_in: 'zoom', anim_frames: 16 } }, 0.8);
  }
  const transS = cfg.transition === 'cut' ? 0 : +cfg.trans_s || 2;
  const lengthS = Math.max(1.5, contentEnd + 0.5 + (kind === 'intro' ? transS : 0) + (kind === 'outro' ? (+cfg.fade_out || 0) + 0.5 : 0));
  const clip = { id: kind, kind: 'title', name: kind === 'intro' ? 'Intro' : 'Outro', frames: fr(lengthS), background: { mode: cfg.mode, top: cfg.top, bottom: cfg.bottom, color: cfg.top, strength: +cfg.strength || 1 } };
  const trans = { type: cfg.transition === 'cut' ? 'crossfade' : cfg.transition, frames: fr(transS), params: cfg.transition === 'portal_mesh' ? (cfg.shape === '__kit' ? { image: B.logo } : { shape: cfg.shape || 'sgx_gear' }) : {} };
  if (kind === 'intro') { P.clips.unshift(clip); P.timeline.unshift({ clip: 'intro' }, { transition: trans }); }
  else { P.clips.push(clip); P.timeline.push({ transition: trans }, { clip: 'outro' }); }
  applyRetime(snap);                                           // your layers keep their place relative to their clips
  const C = S.tl.clips.find((c) => c.id === kind); const base = C.off;
  for (const [s0, d0, ly, fadeS] of L) {
    const start = base + fr(s0), end = Math.min(C.off + C.L, start + Math.max(1, fr(d0)));
    P.layers.push({ id: newId(kind === 'intro' ? 'in' : 'out'), owner: kind, start, end, fade_in: fr(fadeS), fade_out: fr(fadeS), ...ly });
  }
  if (cfg.specks) P.layers.push({ id: newId(kind === 'intro' ? 'in' : 'out'), owner: kind, type: 'particles', start: C.off, end: C.off + C.L, opacity: 1, fade_in: 15, fade_out: 15, size_deg: 180, roll_deg: 0, anchor: { mode: 'screen', lon_deg: 0, lat_deg: 0 }, props: { preset: 'specks', count: 450, size: 0.14, coverage: 'sphere' } });
  if (kind === 'intro' && +cfg.fade_in > 0) P.layers.push({ id: newId('in'), owner: 'intro', type: 'effect', start: 0, end: fr(cfg.fade_in), opacity: 1, fade_in: 0, fade_out: fr(cfg.fade_in), props: { kind: 'black' } });
  if (kind === 'outro' && +cfg.fade_out > 0) P.layers.push({ id: newId('out'), owner: 'outro', type: 'effect', start: C.off + C.L - fr(cfg.fade_out), end: C.off + C.L, opacity: 1, fade_in: fr(cfg.fade_out), fade_out: 0, props: { kind: 'black' } });
  P.titles = P.titles || {}; P.titles[kind] = { ...cfg, _off: C.off };
  S.sel = null; S.selClip = kind; S.selTrans = null;
  if (opt.quiet) return;
  await rebuildAll(); markDirty(); closeModal();
  await seek(kind === 'intro' ? Math.min(C.L - 1, fr(cfg.countdown ? cfg.cd_start + 0.3 : 1)) : C.off + fr(1)); flyTo(0, 0);
  toast(`${clip.name} lista · ${fmtT(C.L)}`, { kind: 'ok', ms: 8000, action: { label: 'Reproducir', fn: () => { seek(C.off); play(); } } });
}
function titlesDialog(kind = 'intro') {
  const cfg = { ...TITLE_DEFAULTS[kind], ...(S.project.titles?.[kind] || {}) };
  const exists = S.project.clips.some((c) => c.id === kind);
  const f = (label, input, hint) => field(label, input, hint);
  const ntxt = (key, o = {}) => { const i = o.area ? el('textarea', { rows: o.rows || 6 }) : el('input', { type: o.type || 'text' }); i.value = cfg[key] ?? ''; i.oninput = () => { cfg[key] = o.type === 'number' ? parseFloat(i.value) : i.value; }; if (o.type === 'number') { i.step = o.step ?? 0.1; } return i; };
  const nchk = (key) => { const i = el('input', { type: 'checkbox' }); i.checked = !!cfg[key]; i.onchange = () => { cfg[key] = i.checked; }; return i; };
  const nsel = (key, opts) => { const s = el('select', {}, opts.map(([v, t]) => el('option', { value: v }, t))); s.value = cfg[key]; s.onchange = () => { cfg[key] = s.value; }; return s; };
  const tabs = el('div', { class: 'segm' }, ['intro', 'outro'].map((k) => el('button', { class: k === kind ? 'on' : '', onclick: () => titlesDialog(k) }, k === 'intro' ? 'Intro' : 'Outro')));
  const common = [el('div', { class: 'h' }, 'Fondo y transición'), f('Fondo', nsel('mode', [['gradient', 'Degradado'], ['color', 'Color']])), f('Color arriba', ntxt('top', { type: 'color' })), f('Color abajo', ntxt('bottom', { type: 'color' })),
    f('Plancton', nchk('specks')), f('Transición', nsel('transition', [['portal_mesh', 'Portal SGX'], ['crossfade', 'Fundido'], ['zoom_through', 'Zoom'], ['cut', 'Corte']])),
    f('Forma', nsel('shape', PORTAL_SHAPES.map((x) => [x, SHAPE_LABEL[x] || x]))), f('Duración (s)', ntxt('trans_s', { type: 'number' }))];
  let body;
  if (kind === 'intro') body = [el('div', { class: 'mut' }, 'Tarjeta de título que se abre al primer clip.'),
    el('div', { class: 'h' }, 'Cuenta regresiva'), f('Mostrar', nchk('countdown')), f('Desde', ntxt('cd_from', { type: 'number', step: 1 })), f('Paso (s)', ntxt('cd_step', { type: 'number' })), f('Palabra final', ntxt('cd_final'), 'p. ej. ¡VAMOS!'), f('Empieza (s)', ntxt('cd_start', { type: 'number' })),
    el('div', { class: 'h' }, 'Título'), f('Texto', ntxt('title'), 'Usa | para otra línea'), f('Subtítulo', ntxt('subtitle')), f('Duración (s)', ntxt('title_dur', { type: 'number' })), f('Ancho (°)', ntxt('title_width', { type: 'number', step: 1 })), f('Altura (°)', ntxt('title_el', { type: 'number', step: 1 })),
    f('Animación', nsel('title_fx', [['pop', 'Pop'], ['rise', 'Subir'], ['zoom', 'Zoom'], ['typewriter', 'Escribir'], ['none', 'Fundido']])), f('Título 3D', nchk('title_3d')), f('Detrás también', nchk('mirror')),
    el('div', { class: 'h' }, 'Logos'), f('Logos SGX', nchk('logos')), f('Separación (°)', ntxt('logo_az', { type: 'number', step: 1 })), f('Fade in (s)', ntxt('fade_in', { type: 'number' })), ...common];
  else {
    const cr = ntxt('credits', { area: true, rows: 8 });
    const imp = btn('Importar .txt/.csv', async () => { const [file] = await pickFile('.txt,.csv,text/plain,text/csv'); if (!file) return; cr.value = await file.text(); cfg.credits = cr.value; preview(); });
    const pv = el('div', { class: 'mut' }); const preview = () => { const c = parseCredits(cr.value); pv.textContent = `${c.length} tarjeta(s): ` + c.map((x) => x[0]).join(' · '); };
    cr.addEventListener('input', preview); preview();
    body = [el('div', { class: 'mut' }, 'Línea en blanco = otra tarjeta · Rol: Nombre, Nombre'),
      el('div', { class: 'h' }, 'Créditos'), cr, chips(imp), pv, f('Distribución', nsel('layout', [['FRONT', 'Al frente'], ['WRAP', 'Alrededor'], ['DUAL', 'Frente y detrás']])), f('Empiezan (s)', ntxt('cr_start', { type: 'number' })),
      f('Por línea (s)', ntxt('cr_line', { type: 'number' })), f('Mínimo (s)', ntxt('cr_min', { type: 'number' })), f('Pausa (s)', ntxt('cr_gap', { type: 'number' })), f('Letra (°)', ntxt('cr_size', { type: 'number' })),
      el('div', { class: 'h' }, 'Cierre'), f('Palabra final', ntxt('final')), f('Logo SGX', nchk('logos')), f('Fade out (s)', ntxt('fade_out', { type: 'number' })), ...common];
  }
  const go = el('button', { class: 'sgx-btn' }, exists ? `Actualizar ${kind}` : `Crear ${kind}`); go.onclick = () => buildTitles(kind, cfg);
  const rm = exists ? btn(`Quitar ${kind}`, async () => { pushUndo(true); const snap = snapTiming(); removeTitlePart(kind); applyRetime(snap); S.selClip = null; await rebuildAll(); markDirty(); closeModal(); toast(`${kind} quitada`, { action: { label: 'Deshacer', fn: undo } }); }, 'dng') : null;
  openModal(kind === 'intro' ? 'Intro 360' : 'Outro y créditos', tabs, ...body, el('div', { class: 'chips', style: 'margin-top:14px' }, el('span', { class: 'sgx-glow' }, go), rm));
}

// ---------------------------------------------------------------------------------------------- render summary (for the creative director)
function summaryDialog() {
  const t = (f) => { const s = f / fps(); const m = Math.floor(s / 60); return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`; };
  const cell = (x, small) => el('td', {}, x, small != null ? el('small', {}, ` fr ${small}`) : null);
  const tbl = (head, rows) => el('div', { class: 'tblwrap' }, el('table', { class: 'sum' }, el('thead', {}, el('tr', {}, head.map((h) => el('th', {}, h)))), el('tbody', {}, rows)));
  const clipsRows = S.tl.clips.map((c, i) => { const m = mediaOf(c.cfg); const inT = i ? c.off + ((S.tl.trans[i - 1]?.frames | 0)) : 0; const outT = i < S.tl.clips.length - 1 ? S.tl.clips[i + 1].off + (S.tl.trans[i]?.frames | 0) : c.off + c.L;
    return el('tr', {}, el('td', {}, String(i + 1)), el('td', {}, m.name), cell(t(c.off), c.off), cell(t(c.off + c.L), c.off + c.L - 1), el('td', {}, (c.L / fps()).toFixed(2) + ' s'), cell(t(inT), inT), cell(t(outT), outT - 1)); });
  const trRows = S.tl.trans.map((tr, i) => { const B = S.tl.clips[i + 1]; const n = tr ? tr.frames | 0 : 0; return el('tr', {}, el('td', {}, `${mediaOf(S.tl.clips[i].cfg).name} → ${mediaOf(B.cfg).name}`), el('td', {}, TRANS_LABEL[tr?.type] || 'Corte'), cell(t(B.off), B.off), cell(t(B.off + n), B.off + n), el('td', {}, (n / fps()).toFixed(2) + ' s')); });
  const lyRows = (S.project.layers || []).filter((l) => l.type !== 'effect' && l.type !== 'audio' && l.enabled !== false).map((L) => el('tr', {}, el('td', {}, layerName(L)), el('td', {}, LAYER_WORD[L.type]), cell(t(L.start ?? 0), L.start ?? 0), cell(t(L.end ?? total()), (L.end ?? total()) - 1), el('td', {}, { world: 'escena', track: 'punto', screen: 'salida' }[L.anchor?.mode || 'screen'])));
  const sum = S.tl.clips.reduce((x, c) => x + c.L, 0); const o = S.project.output;
  const head = el('div', { class: 'sgx-readout', style: 'display:flex;flex-wrap:wrap;gap:4px 14px;margin-bottom:8px' }, el('span', {}, '360° equirect mono 2:1'), el('span', {}, `${o.width}×${o.height}`), el('span', {}, `${fps()} fps`), el('span', {}, `película ${t(total())}`), el('span', {}, `${S.tl.clips.length} clips sumados ${t(sum)}`), el('span', {}, `${S.tl.trans.length} transiciones`));
  const para = el('p', { class: 'mut' }, S.tl.trans.length ? S.tl.trans.map((_, i) => transitionReadout(i)).filter(Boolean)[0] : 'Un solo clip, sin transiciones.');
  const asText = () => [`SGX360 · ${o.width}x${o.height} · ${fps()} fps · ${t(total())}`, '', 'CLIPS', ...S.tl.clips.map((c, i) => `${i + 1}\t${mediaOf(c.cfg).name}\t${t(c.off)}\t${t(c.off + c.L)}`), '', 'TRANSICIONES', ...S.tl.trans.map((tr, i) => `${mediaOf(S.tl.clips[i].cfg).name} -> ${mediaOf(S.tl.clips[i + 1].cfg).name}\t${TRANS_LABEL[tr?.type] || 'Corte'}\t${t(S.tl.clips[i + 1].off)}\t${((tr?.frames | 0) / fps()).toFixed(2)} s`), '', 'CAPAS', ...(S.project.layers || []).map((L) => `${layerName(L)}\t${t(L.start ?? 0)}\t${t(L.end ?? total())}`)].join('\n');
  openModal('Resumen del render', head, para, el('div', { class: 'h' }, 'Clips'), tbl(['#', 'Clip', 'Video empieza', 'Termina', 'Duración', 'Llegas', 'Te vas'], clipsRows),
    el('div', { class: 'h' }, 'Transiciones'), S.tl.trans.length ? tbl(['Corte', 'Tipo', 'Empieza', 'Cruzas', 'Dura'], trRows) : el('div', { class: 'mut' }, '—'),
    el('div', { class: 'h' }, 'Capas'), lyRows.length ? tbl(['Capa', 'Tipo', 'Aparece', 'Hasta', 'Pegada a'], lyRows) : el('div', { class: 'mut' }, '—'), chips(copyBtn(asText, 'Copiar como texto')));
}

// ---------------------------------------------------------------------------------------------- modal + export
function openModal(title, ...kids) { $('#modalTitle').textContent = title; const b = $('#modalBody'); b.innerHTML = ''; b.append(...kids.flat().filter(Boolean)); $('#modalWrap').hidden = false; b.scrollTop = 0; }
function closeModal() { $('#modalWrap').hidden = true; }
$('#modalClose').onclick = closeModal; $('#modalWrap').addEventListener('pointerdown', (e) => { if (e.target.id === 'modalWrap') closeModal(); });
const fmtDur = (s) => (s < 90 ? Math.round(s) + ' s' : s < 5400 ? Math.round(s / 60) + ' min' : (s / 3600).toFixed(1) + ' h');
function estimate(w, h, frames, nOverlay) {
  const mp = (w * h) / 1e6; const lo = frames * mp * 0.02 + (nOverlay ? frames * mp * 0.012 : 0), hi = frames * mp * 0.06 + (nOverlay ? frames * mp * 0.04 : 0);
  return `≈ ${fmtDur(lo)} – ${fmtDur(hi)}`;
}
function helpDialog() {
  if (TOUCH) {
    const rows = [['1 dedo en el visor', 'Mirar alrededor'], ['Pellizcar', 'Zoom (campo de visión)'], ['Tocar una capa', 'Seleccionarla (se edita en Editar)'], ['＋ Colocar', 'Luego toca el visor donde la quieres'], ['Línea · tocar barra', 'Seleccionar; tócala otra vez y arrastra para moverla, o sus bordes para recortar'], ['Línea · deslizar', 'Desplazar la línea de tiempo'], ['Regla de tiempo', 'Arrastrar para buscar un momento'], ['Mapa', 'Tocar para saltar a otra dirección']];
    openModal('Cómo se usa en pantalla táctil', el('div', { class: 'kbd', style: 'display:grid' }, rows.flatMap(([k, d]) => [el('kbd', {}, k), el('span', {}, d)])), el('div', { class: 'mut', style: 'margin-top:12px' }, 'Con teclado (iPad con Magic Keyboard) también funcionan los atajos: espacio = reproducir, S = dividir, Cmd+Z = deshacer.'));
    return;
  }
  const rows = [['Arrastrar', 'Un bloque de Añadir o un asset al visor = aparece ahí; a la línea de tiempo = empieza ahí'], ['Doble clic', 'En una barra de la línea de tiempo: ir a esa capa'], ['Espacio', 'Reproducir / pausar'], ['← →', 'Frame anterior / siguiente (Shift: ×10)'], ['Inicio / Fin', 'Ir al principio / al final'], ['S', 'Dividir clip en el cursor'], ['Supr', 'Eliminar capa o clip seleccionado'], ['Ctrl+Z', 'Deshacer'], ['Ctrl+D', 'Duplicar capa'], ['F', 'Vista equirectangular completa'], ['C', 'Centrar vista'], ['M', 'Mostrar / ocultar mini-mapa'], ['I', 'Importar archivos'], ['U', 'Cambiar entre segundos y frames'], ['Esc', 'Cancelar colocación / cerrar'], ['?', 'Esta ayuda']];
  openModal('Atajos', el('div', { class: 'kbd' }, rows.flatMap(([k, d]) => [el('kbd', {}, k), el('span', {}, d)])), el('div', { class: 'mut', style: 'margin-top:12px' }, 'Arrastra en el visor para mirar, rueda o pellizco para zoom. Clic en el mini-mapa para saltar a otra dirección; clic en un punto del mapa para seleccionar esa capa.'));
}
function exportDialog(o = {}) {
  if (S.exportJob && !S.exportJob.closed) { openModal('Exportar', ...S.exportJob.nodes); return; }     // a running / finished export: show it again
  if (!S.project.clips.length) { toast('Importa o añade un clip antes de exportar', { kind: 'err' }); return; }
  exportDialogBrowser(o);
}
// header chip while an export runs in the background (you can keep editing: it renders a snapshot of the project)
function renderXChip() {
  const b = $('#xchip'); if (!b) return; const J = S.exportJob;
  if (!J || J.closed) { b.hidden = true; return; } b.hidden = false;
  b.classList.toggle('done', !!J.done); b.innerHTML = '';
  b.append(el('i', { style: `width:${Math.round((J.pct || 0) * 100)}%` }), el('span', {}, J.done ? '↓ MP4 listo' : J.err ? '⚠ export' : `▶ ${Math.round((J.pct || 0) * 100)}%`));
  b.title = J.done ? 'Exportación lista: descargar' : 'Exportando en segundo plano: toca para ver';
}

// ---------------------------------------------------------------------------------------------- analysis in the browser
const ANALYZING = {};                                          // media key -> {ctrl, progress}
let analysisChain = Promise.resolve();                         // one video at a time: they share the worker pool
// preview proxies (videos wider than 4K): queued after the stabilization so they don't fight for the CPU
const PROXYING = {};
function runProxy(key, o = {}) {
  const m = S.media[key]; if (!m || m.proxyUrl || PROXYING[key] || !(m.file || m.blob)) return;
  if (!o.force && (m.an.source?.width || 0) <= PROXY_MIN_WIDTH) return;
  const ctrl = new AbortController(); PROXYING[key] = { ctrl, progress: 0 }; renderMedia();
  analysisChain = analysisChain.then(async () => {
    const t = toast(`${short(m.name, 20)}: creando proxy para editar fluido…`, { kind: 'busy', sticky: true, action: { label: 'Cancelar', fn: () => ctrl.abort() } });
    try {
      const blob = await makeProxy(m.file || m.blob, { width: 2048, signal: ctrl.signal, onProgress: (p) => { PROXYING[key].progress = p; t.set(`${short(m.name, 20)}: proxy ${Math.round(p * 100)}%`, 'busy'); } });
      m.proxyUrl = URL.createObjectURL(blob); m.proxySize = blob.size;
      for (const c of S.project.clips) if (c.analysis === key && S.videos[c.id]) { const v = S.videos[c.id]; const tt = v.currentTime; v.src = m.proxyUrl; v.currentTime = tt; }
      t.set(`${short(m.name, 20)}: proxy listo (${(blob.size / 1048576).toFixed(0)} MB) · la vista previa va más fluida; el export usa el original`, 'ok'); seek(S.k);
    } catch (e) { t.set(ctrl.signal.aborted ? 'Proxy cancelado' : `Proxy: ${e.message}`, ctrl.signal.aborted ? '' : 'err'); }
    finally { delete PROXYING[key]; renderMedia(); }
  });
}
function runAnalysis(key, opt = {}) {
  const m = S.media[key]; if (!m || ANALYZING[key]) return analysisChain;
  if (m.missing || (!m.file && !m.blob && !m.url)) { toast(`Falta ${short(m.name, 20)}: arrástralo para vincularlo.`, { kind: 'err' }); return analysisChain; }
  const ctrl = new AbortController(); ANALYZING[key] = { ctrl, progress: 0, queued: true };
  const t = toast(`${m.name}: en cola para estabilizar…`, { kind: 'busy', sticky: true, action: { label: 'Cancelar', fn: () => ctrl.abort() } });
  renderMedia();
  analysisChain = analysisChain.then(() => analyzeOne(key, m, ctrl, t, opt));
  return analysisChain;
}
async function analyzeOne(key, m, ctrl, t, opt = {}) {
  keepAwake(true);
  ANALYZING[key].queued = false; t.set(`Estabilizando ${m.name}: analizando el movimiento de la cámara…`, 'busy', true); renderMedia();
  try {
    if (ctrl.signal.aborted) throw new DOMException('cancelado', 'AbortError');
    const an = await analyzeVideo(m, { signal: ctrl.signal, fine: !!opt.fine, iters: opt.iters || 60, onProgress: (x, msg) => { ANALYZING[key].progress = x; t.set(`Estabilizando ${m.name} · ${Math.round(x * 100)}% · ${msg}`, 'busy', true); if (Math.random() < 0.15) { renderMedia(); renderQuick(); } } });
    an.tracks = m.an?.tracks?.length && !m.synthetic ? m.an.tracks : [];
    const n = an.quat.length; const wasSyn = m.synthetic; m.an = an; m.synthetic = false; m.anRev = (m.anRev || 0) + 1;
    for (const c of S.project.clips) if (c.analysis === key) { c.out = Math.min(c.out ?? n, n); c.in = Math.min(c.in ?? 0, c.out - 1); c.stabilize = { sigma: 20, ...(c.stabilize || {}), enabled: true }; if (wasSyn && !c.stabilize.horizon) c.stabilize.horizon = 0.85; c.source_info = { width: an.source.width, height: an.source.height, fps: an.source.fps, frames: n }; }
    await rebuildAll(); markDirty();
    t.set(`${short(m.name, 20)} estabilizado · ${an.shots.length} plano(s)${an.fine ? ` · fino: error ${an.fine.rms_before_deg}° → ${an.fine.rms_after_deg}°` : ''}`, 'ok');
  } catch (e) {
    t.set(e.name === 'AbortError' ? `Análisis de ${m.name} cancelado` : `No se pudo analizar ${m.name}: ${e.message}`, e.name === 'AbortError' ? '' : 'err');
  } finally { delete ANALYZING[key]; if (!Object.keys(ANALYZING).length) keepAwake(false); renderMedia(); renderSide(); renderPipe(); }
}

// ---------------------------------------------------------------------------------------------- export in the browser
async function saveBlob(blob, filename) {
  const dl = window.claude?.use ? await window.claude.use('downloads').catch(() => null) : null;
  if (dl) { try { await dl.save({ filename, data: blob }); return 'saved'; } catch (e) { if (e?.code === 'declined') return 'declined'; if (e?.code !== 'unavailable' && e?.code !== 'not_granted') throw e; } }
  const a = el('a', { href: URL.createObjectURL(blob), download: filename }); document.body.append(a); a.click(); a.remove(); return 'link';
}
// Paquete de entrega: one click renders every format a client needs, one after the other, from a snapshot of the project.
const DELIVERY = [
  { id: 'yt360', label: 'YouTube VR', sub: '360 · 5.7K o 4K · calidad máxima', kind: '360', widths: [5760, 3840], quality: 'max' },
  { id: 'quest', label: 'Meta Quest', sub: '360 · 4K', kind: '360', widths: [3840], quality: 'high' },
  { id: 'web', label: 'Web / tour', sub: '360 · 2.5K ligero (8 Mb/s)', kind: '360', widths: [2560], bitrate: 8e6 },
  { id: 'reels4k', label: 'Vertical 4K', sub: 'plano 9:16 · 2160×3840 · 45 Mb/s', kind: '9:16', short: 2160, bitrate: 45e6 },
  { id: 'wide4k', label: 'Horizontal 4K', sub: 'plano 16:9 · 3840×2160 · 45 Mb/s', kind: '16:9', short: 2160, bitrate: 45e6 },
  { id: 'reels', label: 'Reels / TikTok', sub: 'plano 9:16 · 1080×1920', kind: '9:16' },
  { id: 'wide', label: 'YouTube / redes', sub: 'plano 16:9 · 1920×1080', kind: '16:9' },
  { id: 'square', label: 'Feed', sub: 'plano 1:1 · 1080×1080', kind: '1:1' },
];
const exportName = () => (S.cloud?.name || S.project.name || 'sgx360').replace(/[^\w\-]+/g, '_');
const flatSize = (fmt, short = 1080) => { const F = FLAT_FORMATS[fmt]; const s = short / Math.min(F.w, F.h); return { w: Math.round(F.w * s / 2) * 2, h: Math.round(F.h * s / 2) * 2 }; };
function exportRange(rngValue) {
  let start = 0, end = total();
  if (rngValue === 'here') { start = Math.round(S.k); end = Math.min(total(), start + Math.round(fps() * 5)); }
  if (rngValue === 'sel') { const L = S.project.layers.find((l) => l.id === S.sel), C = S.tl.clips.find((c) => c.id === S.selClip); if (L) { start = L.start ?? 0; end = L.end ?? total(); } else if (C) { start = C.off; end = C.off + C.L; } }
  return [start, end];
}
async function deliveryPlan(ids, srcW, cap) {
  const out = [];
  for (const id of ids) {
    const P = DELIVERY.find((d) => d.id === id); if (!P) continue;
    if (P.kind === '360') {
      let w = null; for (const c of P.widths) { if (c > Math.max(1920, srcW * 1.01) || c > cap) continue; if (await chooseCodec(c, c / 2)) { w = c; break; } }
      if (!w) w = (await chooseCodec(3840, 1920)) && cap >= 3840 && srcW >= 3800 ? 3840 : 1920;
      out.push({ ...P, width: w, file: `${exportName()}_${P.id}_${w}x${w / 2}_360.mp4` });
    } else { const sz = flatSize(P.kind, P.short || 1080); out.push({ ...P, flat: sz, file: `${exportName()}_${P.id}_${sz.w}x${sz.h}.mp4` }); }
  }
  return out;
}
// ---------------------------------------------------------------------------------------------- SGX Render Node (local GPU)
// Final quality: the node on this PC renders from the camera masters at full resolution with NVENC (one encode).
let nodeWatch = null; const NODE_TASKS = {};
function nodeJob(preset) { let roots = []; try { roots = JSON.parse(localStorage.getItem('sgx360.node.roots') || '[]'); } catch (e) { /* ignore */ } return buildRenderJob(cleanProject(), S.tl, mediaOf, { preset, name: S.project.name || S.cloud?.name || 'SGX360', mediaRoots: roots }); }
function downloadJob(preset) {
  const { job } = nodeJob(preset); const name = (job.name || 'SGX360').replace(/[^\w\-]+/g, '_') + '.sgxjob.json';
  saveBlob(new Blob([JSON.stringify(job, null, 1)], { type: 'application/json' }), name);
  toast(`${name} guardado. Para renderizarlo, ponlo en la carpeta «inbox» del Nodo.`, { kind: 'ok', ms: 8000 });
}
function nodeSection() {
  const box = el('div', {}); const st = el('div', { class: 'sgx-readout' }, 'Buscando SGX Render Node en esta PC…');
  const presetSel = el('select', {}, [['360_4k', '4K · 3840×1920 · 45 Mbps'], ['360_5k', '5K · 5120×2560 · 65 Mbps'], ['360_5.7k', '5.7K · 5760×2880 · 85 Mbps (Quest 3)'], ['360_6k', '6K · 6144×3072 · 90 Mbps'], ['360_7k', '7K · 7168×3584 · 90 Mbps (experimental)'], ['360_8k', '8K · 7680×3840 · 90 Mbps (experimental)'], ['360_4k60', '4K 60 fps · 70 Mbps'], ['360_5.7k60', '5.7K 60 fps · 250 Mbps · receta máxima (todo con RIFE)']].map(([v, t]) => el('option', { value: v }, t)));
  presetSel.value = '360_5.7k';
  const engSel = el('select', {}, [['studio', 'Studio completo · lo que ves (transiciones, títulos, 3D, estabilización)'], ['fast', 'Rápido · solo cortes y transiciones simples']].map(([v, t]) => el('option', { value: v }, t)));
  engSel.value = localStorage.getItem('sgx360.node.engine') || 'studio';
  const qSel = el('select', {}, [['', 'Estándar SGX'], ['final', 'Final · máxima calidad de capas y video (lento: horas)'], ['max', 'Máxima (más lento; nunca a 5.7K60)'], ['draft', 'Borrador · motor rápido, proxies, franjas rojas']].map(([v, t]) => el('option', { value: v }, t)));
  const studioEng = () => engSel.value === 'studio';
  // one click = one render, and only after saying what it will cost (P0-4)
  const confirmRender = () => {
    const dur = S.tl.total / fps(); const p = presetSel.value; const is60 = /60$/.test(p); const outF = Math.round(dur * (is60 ? 59.94 : fps()));
    const rate = studioEng() ? (is60 ? 8 : 14) : (is60 ? 25 : 40);                       // measured on the RTX 4060 (frames/s)
    const min = Math.ceil(outF / rate / 60); const end = new Date(Date.now() + outF / rate * 1000);
    return confirm(`Mandar a renderizar «${S.project.name || 'SGX360'}»\n\n${presetSel.selectedOptions[0]?.textContent || p}\nMotor: ${studioEng() ? 'Studio completo' : 'Rápido'}\nDuración: ${fmtT(dur)} · ${outF} cuadros\nTiempo estimado: ~${min} min (termina ~${end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})${is60 ? '\n(más RIFE de los clips que aún no tengan copia a 60 fps)' : ''}\n\n¿Renderizar?`);
  };
  const sendStudio = async (download) => {
    if (qSel.value === 'draft') { toast('El borrador va con el motor Rápido: cámbialo arriba.', { kind: 'err' }); return; }
    if (!download && !confirmRender()) return;
    const t0 = toast('Preparando el proyecto para el nodo…', { kind: 'busy', sticky: true });
    try {
      const { zip, name } = await renderPackage(presetSel.value, qSel.value);
      if (download) { await saveBlob(zip, name); t0.set(`${name} guardado. Para renderizarlo, ponlo en la carpeta «inbox» del Nodo.`, 'ok'); return; }
      const t = await renderNode.studio(zip); S.nodeTask = t.id; onTask(t); if (t.duplicate) { t0.set(`Ese mismo proyecto ya está ${t.state === 'running' ? 'renderizándose' : 'en cola'} (${t.id}): no lo repetí.`, 'ok'); if (!nodeWatch) nodeWatch = renderNode.watch(onTask); return; } if (!nodeWatch) nodeWatch = renderNode.watch(onTask); t0.set('El nodo abrió el Studio en una ventana: déjala abierta hasta que termine', 'ok');
    } catch (e) { t0.set('No se pudo enviar al nodo: ' + e.message, 'err'); }
  };
  const warnBox = el('div', { class: 'mut', style: 'white-space:pre-line' });
  const prog = el('div', { class: 'prog' }, el('i')); prog.hidden = true; const pmsg = el('div', { class: 'mut' });
  const show = () => { localStorage.setItem('sgx360.node.engine', engSel.value); if (studioEng()) { warnBox.textContent = 'Se renderiza con el mismo motor de esta vista previa, desde los masters a resolución completa: todo lo que ves sale en el video.'; return; } const { warnings } = nodeJob(presetSel.value); warnBox.textContent = warnings.length ? '⚠ ' + warnings.slice(0, 8).join('\n⚠ ') + (warnings.length > 8 ? `\n… y ${warnings.length - 8} más` : '') : 'Todo el proyecto va en el render local.'; };
  presetSel.onchange = show; engSel.onchange = show;
  // Blender route for the hero titles: every text3d layer with «vuelo hacia la cámara» becomes a name in a spec.json that
  // «17 - Blender 360.bat» renders (Cycles, panoramic, transparent). The result goes back as a «Capa Blender 360».
  const toBlender = btn('↗ Exportar a Blender', () => {
    const is60 = /60$/.test(presetSel.value); const F = fps(); const name = (S.project.name || 'SGX360').replace(/[^\w\-]+/g, '_');
    const names = (S.project.layers || []).filter((L) => L.type === 'text3d' && L.props?.fly && L.enabled !== false).map((L) => ({ text: L.props.text, start_s: +((L.start ?? 0) / F).toFixed(3), dur_s: +(((L.end ?? (L.start ?? 0) + 120) - (L.start ?? 0)) / F).toFixed(3),
      lon: L.anchor?.lon_deg ?? 0, lat: L.anchor?.lat_deg ?? 0, color: L.props.color, color2: L.props.color2 || L.props.color, outline: L.props.outline_color || '#000000', font3d: L.props.font3d || 'teko',
      glb: (S.project.layers || []).find((x) => x.props?.follow === L.id)?.props?.path || '' }));
    if (!names.length) { toast('No hay textos 3D con «Vuelo hacia la cámara». Agrégale esa opción a los nombres que quieras en Blender.', { kind: 'err' }); return; }
    const spec = { fps: is60 ? 59.94 : F, duration_s: +(S.tl.total / F).toFixed(3), width: 5760, out: `${name}_blender/${name}_%04d.png`, samples: 96, motion_blur: 0.5, glare: 0.6, names };
    saveBlob(new Blob([JSON.stringify(spec, null, 1)], { type: 'application/json' }), name + '.blender360.json');
    toast(`${names.length} nombre(s) para Blender. Pon el .json en tu carpeta de masters y arrástralo a «17 - Blender 360.bat». Luego agrega «Capa Blender 360» con ${name}_blender/${name}_%04d.png`, { kind: 'ok', ms: 15000 });
  }, 'sgx-btn--quiet', 'Los nombres 3D que vuelan se renderizan en Blender (materiales, bloom y desenfoque de cine) y vuelven como una capa 360');
  const dl = btn('↓ Guardar trabajo', () => (studioEng() ? sendStudio(true) : downloadJob(presetSel.value)), 'sgx-btn--quiet', 'Guarda el paquete del render sin mandarlo. Para renderizarlo después, ponlo en la carpeta «inbox» del Nodo.');
  const onTask = (t) => {
    NODE_TASKS[t.id] = t; if ((t.kind !== 'render' && t.kind !== 'studio') || t.id !== S.nodeTask) return;
    prog.hidden = false; prog.firstChild.style.width = `${Math.round(100 * (t.frames ? t.frame / t.frames : 0))}%`;
    const eta = t.eta_s > 0 ? ` · faltan ${Math.floor(t.eta_s / 60)}:${String(Math.round(t.eta_s % 60)).padStart(2, '0')}` : '';
    if (t.state === 'running' || t.state === 'queued') pmsg.textContent = t.state === 'queued' ? 'En cola en el nodo…' : (t.phase ? `${t.phase}: ${t.frame}/${t.frames} cuadros · ${t.fps.toFixed(1)}/s${eta}` : `${t.frame}/${t.frames} cuadros · ${t.fps.toFixed(1)} fps · ${t.mbps.toFixed(1)} Mbps (objetivo ${t.target_mbps || '?'}) · ${(t.bytes / 1048576).toFixed(0)} MB${eta}`);
    else if (t.state === 'done') { pmsg.replaceChildren(el('b', {}, `Listo: ${base(t.out)}`), ` · ${(t.bytes / 1048576).toFixed(0)} MB · ${t.mbps.toFixed(1)} Mbps · ${t.size} · ${Math.round(t.elapsed_s)} s `, btn('Abrir carpeta', () => renderNode.open(t.id).catch((e) => toast(e.message, { kind: 'err' }))), btn('Ver', () => window.open(renderNode.fileUrl(t.id), '_blank'))); toast(`Render local listo: ${base(t.out)}`, { kind: 'ok', ms: 9000 }); }
    else if (t.state === 'error' || t.state === 'cancelled') pmsg.textContent = t.state === 'cancelled' ? 'Render cancelado' : 'El nodo no pudo renderizar: ' + t.error;
  };
  const base = (p) => String(p || '').split(/[\\/]/).pop();
  const render = async () => {
    let h = null; try { h = await renderNode.health(); } catch (e) { h = null; }
    if (!h) {
      st.textContent = 'No encuentro SGX Render Node en esta PC (o esta página no lo puede abrir).';
      box.replaceChildren(el('div', { class: 'mut' }, 'Abre SGX Render Node en tu PC (doble clic en «SGX Render Node.bat»). Si el Studio está abierto dentro de claude.ai y no lo ve, usa «Guardar trabajo» y pon el archivo en la carpeta «inbox» del Nodo.'), field('Motor', engSel), field('Resolución', presetSel), field('Calidad', qSel), chips(dl, btn('↻ Buscar otra vez', render)), warnBox);
      show(); return;
    }
    st.textContent = `${h.gpu || 'sin GPU NVIDIA'} · driver ${h.driver || '—'} · ffmpeg ${h.ffmpeg || '—'} · ${h.nvenc ? 'NVENC ✓' : 'sin NVENC: renderiza por CPU (lento)'}`;
    if (!h.paired) {
      const code = el('input', { type: 'text', inputmode: 'numeric', maxlength: 6, placeholder: '000000', style: 'width:8em;font-family:var(--font-mono)' });
      const go = btn('Emparejar', async () => { try { await renderNode.pair(code.value); toast('Nodo emparejado', { kind: 'ok' }); render(); } catch (e) { toast(e.message, { kind: 'err' }); } }, 'sgx-btn--ground');
      renderNode.askCode().catch(() => {});
      box.replaceChildren(el('div', { class: 'mut' }, 'Escribe el código de 6 cifras que muestra la ventana del nodo (una sola vez por navegador).'), chips(code, go), chips(dl)); return;
    }
    let cfg = {}; try { cfg = await renderNode.config(); } catch (e) { if (e.status === 401) { renderNode.forget(); render(); return; } }
    const roots = el('input', { type: 'text', placeholder: 'C:\\Users\\…\\final clips', value: (cfg.media_roots || []).join('; ') });
    roots.onchange = async () => { const list = roots.value.split(';').map((x) => x.trim()).filter(Boolean); try { await renderNode.config({ media_roots: list }); localStorage.setItem('sgx360.node.roots', JSON.stringify(list)); toast('Carpeta de masters guardada en el nodo', { kind: 'ok' }); } catch (e) { toast(e.message, { kind: 'err' }); } };
    const check = btn('Revisar', async () => { try { const r = await renderNode.check(nodeJob(presetSel.value).job); pmsg.textContent = `OK: ${r.frames} cuadros · ${r.seconds.toFixed(1)} s · ${r.encoder}${r.warnings?.length ? ' · ' + r.warnings.length + ' aviso(s)' : ''}`; warnBox.textContent = [...(r.clips || []), ...(r.warnings || []).map((w) => '⚠ ' + w)].join('\n'); } catch (e) { pmsg.textContent = '⚠ ' + e.message; } }, '', 'El nodo busca los masters en tu disco y arma el render sin correrlo');
    const go = btn('▶ Mandar a renderizar', async () => { if (studioEng()) return sendStudio(false); if (!confirmRender()) return; try { const job = nodeJob(presetSel.value).job; if (qSel.value === 'draft') { job.output = { ...(job.output || {}), draft: true, quality: '' }; job.name = (job.name || 'SGX360'); } const t = await renderNode.submit(job); S.nodeTask = t.id; onTask(t); if (t.duplicate) toast(`Ese mismo trabajo ya está en el nodo (${t.id}): no lo repetí.`, { kind: 'ok' }); if (!nodeWatch) nodeWatch = renderNode.watch(onTask); } catch (e) { toast('El nodo no aceptó el trabajo: ' + e.message, { kind: 'err' }); } }, 'sgx-btn--ground');
    const stop = btn('Cancelar', () => S.nodeTask && renderNode.cancel(S.nodeTask), 'dng');
    const prox = btn('Proxies para editar', async () => { const names = [...new Set(S.tl.clips.filter((c) => !isTitleClip(c.cfg)).map((c) => mediaOf(c.cfg)?.name).filter(Boolean))]; try { const r = await renderNode.proxies(names); toast(`${r.tasks?.length || 0} proxy(s) en cola en el nodo (NVENC, 2K)${r.errors?.length ? ' · ' + r.errors.length + ' sin encontrar' : ''}`, { kind: r.errors?.length ? '' : 'ok' }); } catch (e) { toast(e.message, { kind: 'err' }); } }, '', 'El nodo crea copias livianas (2K) de tus masters en _sgx360_proxies para editar fluido');
    const queue = el('div', { class: 'mut' });
    const drawQueue = async () => { let j = null; try { j = await renderNode.jobs(); } catch (e) { return; } const ts = (Array.isArray(j) ? j : j?.tasks || []).filter((t) => t.state === 'queued' || t.state === 'running');
      queue.replaceChildren(...(ts.length ? [el('b', {}, `Cola del nodo (${ts.length})`)] : []), ...ts.map((t) => el('div', { class: 'row' }, `${t.state === 'running' ? '▶' : '…'} ${t.name || t.kind} · ${t.kind}${t.frames ? ` · ${Math.round(100 * t.frame / t.frames)}%` : ''}${t.phase ? ' · ' + t.phase : ''} `, btn('Cancelar', async () => { try { await renderNode.cancel(t.id); drawQueue(); } catch (e) { toast(e.message, { kind: 'err' }); } }, 'dng')))); };
    drawQueue(); clearInterval(S.queueTimer); S.queueTimer = setInterval(() => { if (!box.isConnected) clearInterval(S.queueTimer); else drawQueue(); }, 5000);
    box.replaceChildren(field('Motor', engSel), field('Resolución', presetSel), field('Calidad', qSel), field('Masters', roots, 'Carpeta(s) en tu PC donde están los videos originales'), chips(go, check, stop, prox, dl, toBlender), prog, pmsg, warnBox, queue);
    show(); if (!nodeWatch) nodeWatch = renderNode.watch(onTask); if (S.nodeTask && NODE_TASKS[S.nodeTask]) onTask(NODE_TASKS[S.nodeTask]);
  };
  render();
  return sec('Render local · GPU (calidad final)', [el('div', { class: 'mut' }, 'SGX Render Node renderiza en tu PC con la tarjeta NVIDIA, desde los masters a resolución completa y con una sola codificación (H.265, estándar SGX para Quest). Nunca usa proxies.'), st, box], true);
}
function exportDialogBrowser(o0 = {}) {
  const srcW = Math.max(...S.tl.clips.filter((c) => !isTitleClip(c.cfg)).map((c) => c.an.source?.width || 1920), 1920);
  const cap = IOS ? (IPAD ? 5760 : 3840) : 1e9;                   // Safari on iPhone/iPad limits canvas size
  const sizes = [[1920, '2K · 1920×960'], [3840, '4K · 3840×1920'], [5760, '5.7K · 5760×2880'], [7680, '8K · 7680×3840']].filter(([w]) => w <= Math.max(1920, srcW * 1.01) && w <= cap);
  const fmt = el('select', { id: 'xFmt' }, [['360', '360 · equirectangular'], ...Object.entries(FLAT_FORMATS).map(([v, F]) => [v, `Plano ${F.short} (reencuadre)`])].map(([v, t]) => el('option', { value: v }, t)));
  fmt.value = o0.format && FLAT_FORMATS[o0.format] ? o0.format : '360';
  const res = el('select', { id: 'xRes' }, sizes.map(([w, t]) => el('option', { value: w }, t))); res.value = String(sizes.find(([w]) => w === 3840)?.[0] || sizes[sizes.length - 1][0]);
  const fres = el('select', { id: 'xFres' }, [[720, '720p'], [1080, 'HD · 1080p'], [2160, '4K · 2160p']].map(([v, t]) => el('option', { value: v }, t))); fres.value = '1080';
  const rng = el('select', { id: 'xRange' }, [['all', `Todo · ${fmtT(total())}`], ['here', 'Prueba · 5 s'], ['sel', 'Selección']].map(([v, t]) => el('option', { value: v }, t)));
  const qual = el('select', { id: 'xQual' }, [['high', 'Alta'], ['max', 'Máxima']].map(([v, t]) => el('option', { value: v }, t)));
  const nAudio = (S.project.layers || []).filter((l) => l.type === 'audio' && l.enabled !== false).length;
  const aud = el('input', { type: 'checkbox', id: 'xAudio' }); aud.checked = true;
  const info = el('div', { class: 'sgx-readout' }); const codecInfo = el('div', { class: 'mut' });
  const isFlat = () => fmt.value !== '360';
  const dims = () => (isFlat() ? flatSize(fmt.value, +fres.value) : { w: +res.value, h: +res.value / 2 });
  const rfInfo = el('div', { class: 'mut' });
  const rfField = field('Encuadre', el('div', { class: 'chips' }, rfInfo, btn('▭ Ajustar encuadre', () => { closeModal(); const R = (S.project.reframe = { ...REFRAME_DEFAULTS, ...(S.project.reframe || {}) }); R.format = fmt.value; toggleReframe(true); toast('Apunta y haz zoom; ◆ para animar el encuadre. Luego Exportar…', { ms: 5000 }); }, 'sgx-btn--ground')));
  const resF = field('Resolución', res), fresF = field('Resolución', fres);
  const upd = async () => {
    const flat = isFlat(); resF.hidden = flat; fresF.hidden = !flat; rfField.hidden = !flat; goXP.hidden = flat || !(S.project.layers || []).some((l) => l.type === 'hotspot');
    const R = reframeOf(S.project); rfInfo.textContent = `${REFRAME_MODES[R.mode]} · ${hasReframeKeys(R) ? `animado (${Math.max(...Object.values(R.keys).map((a) => a?.length || 0))} claves)` : `fijo en ${Math.round(R.lon)}° / ${Math.round(R.lat)}°`}`;
    const { w, h } = dims(); const c = await chooseCodec(w, h);
    codecInfo.textContent = c ? `${{ avc: 'H.264', hevc: 'HEVC', vp9: 'VP9', av1: 'AV1' }[c]} · ${flat ? `MP4 plano ${w}×${h}` : 'MP4 360 con metadatos'}` : `No se puede codificar ${w}×${h} aquí. Elige menos.`; go.disabled = !c;
    go.textContent = flat ? `Exportar ${FLAT_FORMATS[fmt.value].short}` : 'Exportar MP4';
  };
  res.onchange = upd; fres.onchange = upd; fmt.onchange = upd; const prev = el('canvas', { width: 480, height: 240, class: 'xprev', hidden: true }); const pctx = prev.getContext('2d');
  const bar = el('i'), msg = el('div', { class: 'mut' }, IOS ? 'Se renderiza en este dispositivo. Deja la app al frente.' : 'Se renderiza en este navegador. Deja la pestaña abierta.');
  const go = el('button', { class: 'sgx-btn' }, 'Exportar MP4'), stop = btn('Cancelar', null, 'dng'); stop.hidden = true;
  const W = warnings().filter((w) => w.lvl === 'err');
  const missing = S.tl.clips.filter((c) => !isTitleClip(c.cfg) && (mediaOf(c.cfg)?.missing));
  let ctrl = null; const bg = btn('Seguir editando', () => { closeModal(); renderXChip(); toast('Exporta en segundo plano: el progreso está arriba, junto a Exportar', { ms: 4000 }); }, '', 'Cierra esta ventana; el export sigue con una copia del proyecto'); bg.hidden = true;
  const nodes = []; let xpPack = false;
  const goXP = btn('⊙ Exportar experiencia', () => { xpPack = true; go.onclick(); }, '', 'MP4 + reproductor interactivo (index.html) en un .zip: súbelo a tu dominio o ábrelo sin internet'); goXP.hidden = !(S.project.layers || []).some((l) => l.type === 'hotspot');
  const lockAll = (on) => { for (const x of [res, fres, fmt, rng, qual, aud, goDel]) x.disabled = on; for (const c of delBoxes) c.disabled = on; };
  const fail = (e) => {
    keepAwake(false); msg.textContent = e.name === 'AbortError' ? 'Exportación cancelada.' : 'Error: ' + e.message; go.disabled = false; goXP.disabled = false; xpPack = false; stop.hidden = true; bg.hidden = true; lockAll(false);
    if (S.exportJob) S.exportJob.closed = true; renderXChip(); if (e.name !== 'AbortError' && $('#modalWrap').hidden) toast('Export: ' + e.message, { kind: 'err', sticky: true });
  };
  const progress = (base, span) => (x, m, canvas) => { prev.hidden = false; const p = base + x * span; bar.style.width = (p * 100).toFixed(1) + '%'; msg.textContent = m; if (S.exportJob) { S.exportJob.pct = p; renderXChip(); } if (!$('#modalWrap').hidden && prev.isConnected) { try { pctx.drawImage(canvas, 0, 0, 480, 240); } catch (e) { /* ignore */ } } };
  go.onclick = async () => {
    const flat = isFlat() ? dims() : null; const w = +res.value; const [start, end] = exportRange(rng.value);
    ctrl = new AbortController(); go.disabled = true; goXP.disabled = true; stop.hidden = false; bg.hidden = false; keepAwake(true); S.exportJob = { nodes, pct: 0 }; renderXChip(); lockAll(true); msg.textContent = 'Preparando decodificadores…';
    stop.onclick = () => ctrl.abort();
    if (flat) prev.height = Math.round(480 * flat.h / flat.w);
    try {
      const out = await exportMp4({ project: cleanProject(), analyses: S.analyses, mediaOf, urlFor: assetUrl, titleCanvas, width: w, flat, start, end, quality: qual.value, audio: aud.checked, signal: ctrl.signal, onProgress: progress(0, 1) });
      bar.style.width = '100%'; keepAwake(false);
      const name = exportName() + (flat ? `_${fmt.value.replace(':', 'x')}_${out.width}x${out.height}.mp4` : `_${out.width}x${out.height}_360.mp4`);
      msg.textContent = `Listo · ${out.frames} frames · ${(out.blob.size / 1048576).toFixed(1)} MB${out.audio ? ' · audio ' + String(out.audio).toUpperCase() : ' · sin audio'}${out.missing ? ' · clips sin video en negro' : ''}`;
      const save = el('span', { class: 'sgx-glow' }, el('button', { class: 'sgx-btn', onclick: async () => { const r = await saveBlob(out.blob, name).catch((e) => { toast('No se pudo guardar: ' + (e.message || e.code), { kind: 'err' }); return 'err'; }); if (r === 'saved' || r === 'link') toast(`${name} guardado`, { kind: 'ok' }); } }, 'Descargar MP4', null, ''));
      if (xpPack) {                                                        // experience folder: player + film (+ the tour inside the page)
        const tour = buildTour(start, end); const html = playerHtml(tour);
        const zip = await zipPack([{ name: 'index.html', blob: new Blob([html], { type: 'text/html' }) }, { name: 'film.mp4', blob: out.blob }, { name: 'tour.json', blob: new Blob([JSON.stringify(tour, null, 1)], { type: 'application/json' }) }]);
        const zname = name.replace(/_360\.mp4$/, '_experiencia.zip'); msg.textContent += ` · experiencia con ${tour.scenes.length} escenas y ${tour.hotspots.length} puntos`;
        nodes.push(chips(el('span', { class: 'sgx-glow' }, btn('Descargar experiencia .zip', () => saveBlob(zip, zname), 'sgx-btn--ground')), btn('Ver reproductor', () => { const w2 = window.open(); if (w2) { const u = URL.createObjectURL(out.blob); w2.document.write(html.replace('src="film.mp4"', `src="${u}"`)); w2.document.close(); } })));
        try { const b = $('#modalBody'); if (b && !$('#modalWrap').hidden) b.append(nodes[nodes.length - 1]); } catch (e) { /* closed */ }
        toast(`Experiencia lista (${(zip.size / 1048576).toFixed(1)} MB): descomprime y abre index.html, o súbela a tu dominio`, { kind: 'ok', sticky: true, action: { label: 'Descargar', fn: () => saveBlob(zip, zname) } });
      }
      const vid = el('video', { src: URL.createObjectURL(out.blob), controls: true, playsinline: true, class: 'xprev' });
      prev.replaceWith(vid); go.replaceWith(save); stop.hidden = true; bg.hidden = true;
      if (S.exportJob) { S.exportJob.done = true; S.exportJob.pct = 1; S.exportJob.save = () => saveBlob(out.blob, name); } renderXChip();
      nodes.push(chips(btn('Nuevo export', () => { S.exportJob.closed = true; renderXChip(); exportDialogBrowser(); })));
      toast(`Export listo (${(out.blob.size / 1048576).toFixed(1)} MB)`, { kind: 'ok', sticky: true, action: { label: 'Descargar', fn: () => saveBlob(out.blob, name) } });
    } catch (e) { fail(e); }
  };
  // ---- paquete de entrega (several formats in one go)
  let picks = ['yt360', 'reels']; try { const v = JSON.parse(localStorage.getItem('sgx360.delivery') || 'null'); if (Array.isArray(v) && v.length) picks = v; } catch (e) { /* default */ }
  const delBoxes = []; const delList = el('div', { class: 'dlist' });
  for (const P of DELIVERY) {
    const c = el('input', { type: 'checkbox', value: P.id }); c.checked = picks.includes(P.id); delBoxes.push(c);
    c.onchange = () => { const v = delBoxes.filter((x) => x.checked).map((x) => x.value); try { localStorage.setItem('sgx360.delivery', JSON.stringify(v)); } catch (e) { /* ignore */ } goDel.disabled = !v.length; };
    delList.append(el('label', { class: 'drow' }, c, el('b', {}, P.label), el('span', { class: 'mut' }, P.sub)));
  }
  const delOut = el('div', { class: 'dout' });
  const goDel = btn('▶ Exportar paquete', null, 'sgx-btn--ground', 'Renderiza los formatos marcados uno tras otro');
  goDel.onclick = async () => {
    const ids = delBoxes.filter((x) => x.checked).map((x) => x.value); if (!ids.length) return;
    const [start, end] = exportRange(rng.value); const plan = await deliveryPlan(ids, srcW, cap); const proj = cleanProject();
    ctrl = new AbortController(); stop.onclick = () => ctrl.abort(); go.disabled = true; goXP.disabled = true; stop.hidden = false; bg.hidden = false; keepAwake(true); lockAll(true);
    S.exportJob = { nodes, pct: 0 }; renderXChip(); delOut.innerHTML = ''; const done = [];
    const rows = plan.map((P) => { const r = el('div', { class: 'drow2' }, el('b', {}, P.label), el('span', { class: 'mut' }, P.file), el('span', { class: 'st' }, 'en cola')); delOut.append(r); return r; });
    try {
      for (let i = 0; i < plan.length; i++) {
        const P = plan[i]; rows[i].querySelector('.st').textContent = 'renderizando…'; if (P.flat) prev.height = Math.round(480 * P.flat.h / P.flat.w); else prev.height = 240;
        const out = await exportMp4({ project: proj, analyses: S.analyses, mediaOf, urlFor: assetUrl, titleCanvas, width: P.width || 1920, flat: P.flat || null, start, end, quality: P.quality || 'high', bitrate: P.bitrate, audio: aud.checked, signal: ctrl.signal,
          onProgress: (x, m, cv2) => progress(i / plan.length, 1 / plan.length)(x, `${P.label} (${i + 1}/${plan.length}) · ${m}`, cv2) });
        done.push({ name: P.file, blob: out.blob }); const st = rows[i].querySelector('.st'); st.textContent = `${(out.blob.size / 1048576).toFixed(1)} MB`;
        rows[i].append(btn('↓', () => saveBlob(out.blob, P.file), '', 'Descargar ' + P.file));
      }
      keepAwake(false); bar.style.width = '100%'; stop.hidden = true; bg.hidden = true; lockAll(false); go.disabled = false; goXP.disabled = false;
      msg.textContent = `Paquete listo · ${done.length} archivo(s) · ${(done.reduce((n, f) => n + f.blob.size, 0) / 1048576).toFixed(0)} MB`;
      const all = async () => { const t = toast('Armando el .zip…', { kind: 'busy', sticky: true }); try { const z = await zipPack(done); t.close(); await saveBlob(z, `${exportName()}_entrega.zip`); } catch (e) { t.set('No se pudo: ' + e.message, 'err'); } };
      delOut.append(chips(el('span', { class: 'sgx-glow' }, btn('↓ Descargar todo (.zip)', all, 'sgx-btn--ground'))));
      if (S.exportJob) { S.exportJob.done = true; S.exportJob.pct = 1; S.exportJob.save = all; } renderXChip();
      toast(`Paquete de entrega listo: ${done.length} formato(s)`, { kind: 'ok', sticky: true, action: { label: 'Descargar .zip', fn: all } });
    } catch (e) { for (const r of rows) { const st = r.querySelector('.st'); if (st.textContent === 'renderizando…' || st.textContent === 'en cola') st.textContent = e.name === 'AbortError' ? 'cancelado' : 'error'; } fail(e); }
  };
  upd();
  nodes.push(W.length ? alertBox('revisar', W.map((w) => w.msg).join(' ')) : null,
    missing.length ? alertBox('falta video', `${missing.length} clip(s) saldrán en negro. Arrastra sus videos para vincularlos.`) : null,
    field('Formato', fmt), resF, fresF, rfField, field('Rango', rng), field('Calidad', qual), field('Audio', aud, nAudio ? `${nAudio} pista(s) + sonido de clips` : 'sonido de los clips'), codecInfo, info, prev, el('div', { class: 'prog' }, bar), msg,
    el('div', { class: 'chips' }, el('span', { class: 'sgx-glow' }, go), goXP, stop, bg),
    (S.project.layers || []).some((l) => l.type === 'hotspot') ? sec('Experiencia interactiva', [el('div', { class: 'mut' }, 'El reproductor exportado funciona en el navegador y en visores VR (Quest, Pico: gatillo sobre los puntos). Cuenta visitas, miradas y toques de forma anónima en cada pantalla: ábrelo con #stats al final de la dirección para bajar los datos.'),
      field('Webhook', (() => { const i = el('input', { type: 'url', placeholder: 'https://… (opcional)' }); i.value = S.project.xp?.stats_endpoint || ''; i.onchange = () => { pushUndo(true); S.project.xp = { ...(S.project.xp || {}), stats_endpoint: i.value.trim() }; markDirty(); }; return i; })(), 'Opcional: cada visita se envía también a esa URL'), chips(btn('◔ Ver estadísticas', statsDialog))], false) : null,
    nodeSection(),
    sec('Paquete de entrega', [el('div', { class: 'mut' }, 'Todos los formatos que necesita el cliente, en una sola tanda. Los planos usan tu encuadre (▭ Encuadre).'), delList, chips(goDel), delOut], !!o0.delivery),
    sec('Revisión del cliente', [el('div', { class: 'mut' }, 'Un archivo .html con el video adentro: el cliente lo abre, mira en 360 y deja comentarios en el momento exacto. Te devuelve sus notas y aparecen en tu línea de tiempo.'), chips(btn('✎ Crear revisión…', () => reviewExportDialog(), 'sgx-btn--ground'), btn('Importar comentarios…', importReviewFile))], false),
    camExportSection(() => { const [start, end] = exportRange(rng.value); return [start, end, +res.value]; }),
    sec('Avanzado', [el('div', { class: 'mut' }, 'Audio estéreo (AAC u Opus según el navegador).'), chips(btn('Resumen', summaryDialog), btn('project.json', () => saveBlob(new Blob([JSON.stringify(cleanProject(), null, 2)], { type: 'application/json' }), 'project.json')), btn('◆ Paquete para Producer (Blender)', producerExport, '', 'Clips, timing, textos y cámara para que el agente SGX 360 Studio Producer arme la escena en Blender'))], false));
  openModal(isFlat() ? 'Exportar plano' : 'Exportar 360', ...nodes.filter(Boolean));
}

// ---------------------------------------------------------------------------------------------- revisión del cliente
// Export: a single .html with a light 360 cut inside; the client comments at a moment + direction and sends back a
// .sgxreview.json. Import: notes land in project.reviews and show as red marks on the time ruler (green when done).
const newReviewId = () => 'rv_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
function noteFrame(R, n) {                                        // where a note falls on the CURRENT timeline (clips may have moved)
  const kOld = (R.k0 || 0) + n.t * (R.fps || fps());
  const c = n.clip && S.tl.clips.find((x) => x.id === n.clip); const old = n.clip && (R.clips || []).find((x) => x.id === n.clip);
  const k = c && old ? c.off + (kOld - old.off) : kOld; return clamp(Math.round(k), 0, Math.max(0, total() - 1));
}
const allNotes = () => (S.project.reviews || []).flatMap((R) => (R.notes || []).map((n) => ({ R, n, k: noteFrame(R, n) })));
function goNote(R, n) { if (S.playing) pause(); if (S.rf.on) toggleReframe(false); flyTo(n.lon || 0, n.lat || 0); seek(noteFrame(R, n)); }
function reviewExportDialog() {
  closeModal(); const B = brand(); const prevN = (S.project.reviews || []).length;
  const f = { title: S.project.name || S.cloud?.name || 'Película 360', cut: `Corte ${prevN + 1}`, client: S.project.kit?.name || '', email: '', endpoint: '', width: '2560' };
  try { const v = JSON.parse(localStorage.getItem('sgx360.reviewcfg') || '{}'); if (v.email) f.email = v.email; if (v.endpoint) f.endpoint = v.endpoint; } catch (e) { /* ignore */ }
  const inp = (k, ph, type = 'text') => { const i = el('input', { type, placeholder: ph }); i.value = f[k] || ''; i.oninput = () => { f[k] = i.value; }; return i; };
  const wsel = el('select', {}, [['1920', '1920 × 960 · más liviano'], ['2560', '2560 × 1280 · recomendado'], ['3840', '3840 × 1920 · detalle']].map(([v, t]) => el('option', { value: v }, t))); wsel.value = f.width; wsel.onchange = () => { f.width = wsel.value; est(); };
  const rng = el('select', {}, [['all', `Todo · ${fmtT(total())}`], ['sel', 'Solo la selección']].map(([v, t]) => el('option', { value: v }, t)));
  const info = el('div', { class: 'mut' }); const rate = () => ({ 1920: 3.5e6, 2560: 5e6, 3840: 9e6 }[f.width] || 5e6);
  const est = () => { const [a, b] = exportRange(rng.value); const s = (b - a) / fps(); const mb = s * rate() / 8 / 1048576 * 1.34 + 0.2; info.textContent = `≈ ${mb.toFixed(0)} MB · ${fmtDur(s)} de video${mb > 150 ? ' · grande: considera solo una parte o menos resolución' : ''}`; };
  rng.onchange = est; est();
  const bar = el('i'), msg = el('div', { class: 'mut' }); const go = el('button', { class: 'sgx-btn' }, 'Crear archivo de revisión'); const stop = btn('Cancelar', null, 'dng'); stop.hidden = true;
  go.onclick = async () => {
    const [start, end] = exportRange(rng.value); if (end - start < 2) { toast('El rango está vacío', { kind: 'err' }); return; }
    try { localStorage.setItem('sgx360.reviewcfg', JSON.stringify({ email: f.email, endpoint: f.endpoint })); } catch (e) { /* ignore */ }
    const ctrl = new AbortController(); stop.onclick = () => ctrl.abort(); stop.hidden = false; go.disabled = true; keepAwake(true);
    try {
      const out = await exportMp4({ project: cleanProject(), analyses: S.analyses, mediaOf, urlFor: assetUrl, titleCanvas, width: +f.width, start, end, bitrate: rate(), audio: true, signal: ctrl.signal,
        onProgress: (x, m) => { bar.style.width = (x * 96).toFixed(1) + '%'; msg.textContent = m; } });
      msg.textContent = 'Empaquetando la revisión…';
      const id = newReviewId(); const clips = S.tl.clips.map((c) => ({ id: c.id, name: sceneName(c), off: c.off, L: c.L }));
      const meta = { review_id: id, title: f.title, cut: f.cut, client: f.client, company: B.company || 'Spatialgineers', email: f.email.trim(), endpoint: f.endpoint.trim(), project: S.project.name || '', fps: fps(), k0: start, k1: end, clips, brand: { primary: B.colors.primary, secondary: B.colors.secondary }, made: new Date().toISOString() };
      const html = await reviewHtml(meta, out.blob);
      pushUndo(true); (S.project.reviews = S.project.reviews || []).push({ review_id: id, cut: f.cut, title: f.title, created: meta.made, fps: meta.fps, k0: start, k1: end, clips, notes: [] }); markDirty(); renderTimeline();
      const name = `revision_${exportName()}_${f.cut.replace(/[^\w\-]+/g, '_')}.html`;
      bar.style.width = '100%'; stop.hidden = true; keepAwake(false);
      msg.textContent = `Listo · ${(html.size / 1048576).toFixed(1)} MB · mándale este archivo al cliente (WeTransfer, Drive, correo) o súbelo a tu dominio. Lo abre con doble clic.`;
      const dl = el('span', { class: 'sgx-glow' }, btn('↓ Descargar revisión (.html)', () => saveBlob(html, name), 'sgx-btn--ground')); go.replaceWith(dl);
      $('#modalBody')?.append(chips(btn('Probar como el cliente', () => { const w = window.open(URL.createObjectURL(html), '_blank'); if (!w) toast('Permite ventanas emergentes para probarla', { kind: 'err' }); }), btn('Revisiones', reviewsDialog)));
      toast(`Revisión ${f.cut} lista (${(html.size / 1048576).toFixed(0)} MB)`, { kind: 'ok', sticky: true, action: { label: 'Descargar', fn: () => saveBlob(html, name) } });
    } catch (e) { keepAwake(false); stop.hidden = true; go.disabled = false; msg.textContent = e.name === 'AbortError' ? 'Cancelado.' : 'Error: ' + e.message; }
  };
  openModal('Revisión del cliente', el('div', { class: 'mut' }, 'Crea un archivo .html con el corte adentro. El cliente lo abre (sin cuenta ni internet), mira en 360, pausa y comenta lo que ve. Al terminar te devuelve un archivo de comentarios: arrástralo aquí y sus notas salen en tu línea de tiempo.'),
    field('Título', inp('title', 'Nombre del proyecto')), field('Versión', inp('cut', 'Corte 1')), field('Cliente', inp('client', 'Nombre del cliente')),
    field('Rango', rng), field('Calidad', wsel), info,
    sec('Para recibir los comentarios', [field('Tu correo', inp('email', 'nombre@empresa.com', 'email'), 'Opcional: botón “Enviar por correo”'), field('Webhook', inp('endpoint', 'https://… (opcional)', 'url'), 'Opcional: los comentarios llegan solos a esa URL (Zapier, Make, Apps Script)')], false),
    el('div', { class: 'prog' }, bar), msg, el('div', { class: 'chips' }, el('span', { class: 'sgx-glow' }, go), stop, btn('Revisiones', reviewsDialog)));
}
function mergeReview(D) {
  const L = (S.project.reviews = S.project.reviews || []); let R = L.find((x) => x.review_id && x.review_id === D.review_id);
  if (!R) { R = { review_id: D.review_id || newReviewId(), cut: D.cut || 'Revisión', title: D.title, created: D.sent_at || new Date().toISOString(), fps: D.fps, k0: D.k0, clips: D.clips, notes: [] }; L.push(R); }
  const have = new Set((R.notes || []).map((n) => n.id)); let n = 0;
  for (const x of D.notes) if (!have.has(x.id)) { (R.notes = R.notes || []).push({ ...x, done: false }); n++; }
  return { R, n };
}
async function importReviewText(text, name = 'comentarios') {
  let D; try { D = parseReview(text); } catch (e) { toast(`${name}: ${e.message}`, { kind: 'err' }); return 0; }
  pushUndo(true); const { R, n } = mergeReview(D); markDirty(); renderTimeline();
  toast(n ? `${n} comentario(s) nuevos de ${D.author || 'el cliente'} · ${R.cut}` : `${name}: sin comentarios nuevos`, { kind: n ? 'ok' : '', ms: 5000, action: { label: 'Ver', fn: reviewsDialog } });
  return n;
}
async function importReviewFile() { const fs = await pickFile('.json,application/json', true); for (const f of fs) await importReviewText(await f.text(), f.name); if (fs.length) reviewsDialog(); }
function reviewsDialog() {
  const Rs = S.project.reviews || []; const box = el('div', {});
  const draw = () => {
    box.innerHTML = '';
    if (!Rs.length) { box.append(el('div', { class: 'empty' }, 'Aún no hay revisiones. Crea una y mándasela al cliente.')); return; }
    for (const R of Rs.slice().reverse()) {
      const open = (R.notes || []).filter((n) => !n.done).length;
      const del = btn('Borrar', null, 'dng'); del.onclick = () => { if (!del.dataset.armed) { del.dataset.armed = 1; del.querySelector('.bl').textContent = '¿Borrar?'; setTimeout(() => { del.dataset.armed = ''; const b = del.querySelector('.bl'); if (b) b.textContent = 'Borrar'; }, 3000); return; } pushUndo(true); S.project.reviews = Rs.filter((x) => x !== R); Rs.splice(Rs.indexOf(R), 1); markDirty(); renderTimeline(); draw(); };
      box.append(el('div', { class: 'h' }, `${R.cut || 'Revisión'} · ${(R.notes || []).length} nota(s)${open ? ` · ${open} pendiente(s)` : ''}`), el('div', { class: 'mut' }, `${R.title || ''} · ${String(R.created || '').slice(0, 10)}`));
      const notes = (R.notes || []).slice().sort((a, b) => noteFrame(R, a) - noteFrame(R, b));
      if (!notes.length) box.append(el('div', { class: 'mut' }, 'Sin comentarios todavía: cuando el cliente te mande su archivo, impórtalo.'));
      for (const n of notes) {
        const c = el('input', { type: 'checkbox', title: 'Hecho', 'aria-label': 'Hecho' }); c.checked = !!n.done;
        const row = el('div', { class: 'rvnote' + (n.done ? ' done' : '') }, c, el('div', { style: 'min-width:0' }, el('span', { class: 't' }, `${fmtT(noteFrame(R, n))}${n.scene ? ' · ' + n.scene : ''}`), el('p', {}, n.text), el('span', { class: 'who' }, `${n.author || 'Cliente'} · mirando ${Math.round(n.lon)}°, ${Math.round(n.lat)}°`)), btn('Ir', () => { closeModal(); goNote(R, n); }, 'sgx-btn--ground'));
        c.onchange = () => { pushUndo(true); n.done = c.checked; row.classList.toggle('done', n.done); markDirty(); renderTimeline(); };
        box.append(row);
      }
      box.append(chips(del));
    }
  };
  draw();
  openModal('Revisiones', el('div', { class: 'mut' }, 'Los comentarios del cliente, en el momento y la dirección exactos. Marca ✓ lo que ya resolviste. También puedes arrastrar el archivo de comentarios a la ventana.'),
    chips(btn('✎ Nueva revisión…', reviewExportDialog, 'sgx-btn--ground'), btn('Importar comentarios…', importReviewFile)), box);
}

// ---------------------------------------------------------------------------------------------- estadísticas del tour
// The exported player counts each visit anonymously (time per scene, a 10°×10° grid of where people look, hotspot taps,
// VR or not). Bring the data back (the #stats download, or what your webhook received) and see it here.
function statsAgg() { return (S.project.tourstats = S.project.tourstats || { n: 0, vr: 0, seconds: 0, completed: 0, devices: {}, scenes: {}, gaze: {}, hotspots: {}, seen: [] }); }
function sessionsOf(x) {                                          // accepts the player's file, one webhook body, or an array of them
  if (Array.isArray(x)) return x.flatMap(sessionsOf);
  if (!x || typeof x !== 'object') return [];
  if (Array.isArray(x.sessions)) return x.sessions; if (x.session) return [x.session]; if (x.id && x.scenes) return [x]; return [];
}
async function importStatsData(list, name = 'datos') {
  const ss = sessionsOf(list).filter((s) => s && s.id); if (!ss.length) { toast(`${name}: no trae visitas`, { kind: 'err' }); return 0; }
  pushUndo(true); const A = statsAgg(); const seen = new Set(A.seen); let n = 0;
  for (const s of ss) {
    if (seen.has(s.id)) continue; seen.add(s.id); n++;
    A.n++; if (s.vr) A.vr++; if (s.completed) A.completed++; A.seconds += +s.seconds || 0; A.devices[s.vr ? 'vr' : (s.device || 'desktop')] = (A.devices[s.vr ? 'vr' : (s.device || 'desktop')] || 0) + 1;
    for (const [k, v] of Object.entries(s.scenes || {})) A.scenes[k] = +((A.scenes[k] || 0) + (+v || 0)).toFixed(1);
    for (const [k, v] of Object.entries(s.hotspots || {})) A.hotspots[k] = (A.hotspots[k] || 0) + (+v || 0);
    for (const [sc, g] of Object.entries(s.gaze || {})) { const G = A.gaze[sc] = A.gaze[sc] || {}; for (const [b, c] of Object.entries(g || {})) G[b] = (G[b] || 0) + (+c || 0); }
  }
  A.seen = [...seen].slice(-3000); A.updated = new Date().toISOString(); markDirty();
  toast(n ? `${n} visita(s) nuevas en las estadísticas` : `${name}: esas visitas ya estaban`, { kind: n ? 'ok' : '', ms: 4000 });
  return n;
}
const equiCache = {};
async function captureEquirect(k, w = 720) {                      // the film as it is exported (stabilized, graded), as a 2:1 still
  const keep = S.k; await seek(k); const h = w / 2; const rt = new THREE.WebGLRenderTarget(w, h); const sc = plane.scale.x; const oc = new THREE.OrthographicCamera(-sc, sc, sc / 2, -sc / 2, 0, 10);
  setUniforms(Math.round(k)); syncDefines(mat, U); U.uFlat.value = 1; renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.render(flatScene, oc);
  const px = new Uint8Array(w * h * 4); renderer.readRenderTargetPixels(rt, 0, 0, w, h, px); renderer.setRenderTarget(null); rt.dispose();
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); const id = g.createImageData(w, h);
  for (let y = 0; y < h; y++) id.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
  g.putImageData(id, 0, 0); await seek(keep); return c;
}
function heatCanvas(clipId, w = 640) {
  const A = statsAgg(); const G = A.gaze[clipId] || {}; const h = w / 2; const c = el('canvas', { width: w, height: h, class: 'heat' }); const g = c.getContext('2d');
  const C = S.tl.clips.find((x) => x.id === clipId);
  const paint = (bg) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h); if (bg) { g.globalAlpha = 0.75; g.drawImage(bg, 0, 0, w, h); g.globalAlpha = 1; }
    const max = Math.max(1, ...Object.values(G)); const hc = el('canvas', { width: 36, height: 18 }); const hg = hc.getContext('2d');
    for (const [b, n] of Object.entries(G)) { const [x, y] = b.split(',').map(Number); const t = Math.sqrt(n / max); hg.fillStyle = `rgba(${Math.round(255)},${Math.round(220 * (1 - t) + 40 * t)},${Math.round(40 * (1 - t))},${(0.15 + 0.75 * t).toFixed(3)})`; hg.fillRect(x, y, 1, 1); }
    g.save(); g.filter = 'blur(10px)'; g.imageSmoothingEnabled = true; g.globalCompositeOperation = 'lighter'; g.drawImage(hc, 0, 0, w, h); g.restore();
    g.strokeStyle = 'rgba(255,255,255,.25)'; g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
    g.fillStyle = '#fff'; g.font = '11px system-ui'; g.fillText('frente', w / 2 + 4, 14);
  };
  paint(equiCache[clipId] || null);
  if (C && !equiCache[clipId]) captureEquirect(C.off + Math.floor(C.L / 2)).then((im) => { equiCache[clipId] = im; paint(im); }).catch(() => {});
  return c;
}
function statsDialog() {
  const A = statsAgg(); const box = el('div', {});
  const draw = () => {
    box.innerHTML = '';
    if (!A.n) { box.append(el('div', { class: 'empty' }, 'Todavía no hay datos. Exporta la experiencia, ábrela en sus pantallas o visores y, después, baja los datos con #stats al final de la dirección (o recógelos en tu webhook) y tráelos aquí.')); return; }
    const avg = A.seconds / A.n;
    box.append(el('div', { class: 'statrow' }, el('span', {}, 'Visitas'), el('b', {}, String(A.n))), el('div', { class: 'statrow' }, el('span', {}, 'En visor VR'), el('b', {}, `${A.vr} (${Math.round(100 * A.vr / A.n)}%)`)),
      el('div', { class: 'statrow' }, el('span', {}, 'Tiempo promedio'), el('b', {}, fmtDur(avg))), el('div', { class: 'statrow' }, el('span', {}, 'Llegaron al final'), el('b', {}, `${Math.round(100 * A.completed / A.n)}%`)),
      el('div', { class: 'statrow' }, el('span', {}, 'Dispositivos'), el('b', {}, Object.entries(A.devices).map(([k, v]) => `${{ vr: 'VR', mobile: 'móvil', desktop: 'compu' }[k] || k} ${v}`).join(' · '))));
    const hs = (S.project.layers || []).filter((l) => l.type === 'hotspot'); const maxH = Math.max(1, ...hs.map((h) => A.hotspots[h.id] || 0));
    box.append(el('div', { class: 'h' }, 'Puntos más usados'), el('div', { class: 'bars' }, hs.sort((a, b) => (A.hotspots[b.id] || 0) - (A.hotspots[a.id] || 0)).map((h) => el('div', {}, el('span', { title: h.props?.title }, short(h.props?.title || h.id, 18)), el('i', { style: `width:${Math.max(2, 100 * (A.hotspots[h.id] || 0) / maxH)}%` }), el('b', {}, String(A.hotspots[h.id] || 0))))));
    const maxS = Math.max(1, ...S.tl.clips.map((c) => A.scenes[c.id] || 0));
    box.append(el('div', { class: 'h' }, 'Tiempo por escena'), el('div', { class: 'bars' }, S.tl.clips.map((c) => el('div', {}, el('span', {}, short(sceneName(c), 18)), el('i', { style: `width:${Math.max(2, 100 * (A.scenes[c.id] || 0) / maxS)}%` }), el('b', {}, fmtDur((A.scenes[c.id] || 0) / A.n) + '/visita')))));
    const pickS = el('select', { 'aria-label': 'Escena' }, S.tl.clips.map((c, i) => el('option', { value: c.id }, `${i + 1} · ${sceneName(c)}`))); const best = S.tl.clips.slice().sort((a, b) => (A.scenes[b.id] || 0) - (A.scenes[a.id] || 0))[0]; if (best) pickS.value = best.id;
    const hb = el('div', {}, heatCanvas(pickS.value)); pickS.onchange = () => { hb.innerHTML = ''; hb.append(heatCanvas(pickS.value)); };
    box.append(el('div', { class: 'h' }, 'Hacia dónde miran'), field('Escena', pickS), hb, el('div', { class: 'mut' }, 'Más amarillo = más miradas. El centro es el frente del 360; los bordes, la espalda.'));
    const clr = btn('Borrar datos', null, 'dng'); clr.onclick = () => { if (!clr.dataset.armed) { clr.dataset.armed = 1; clr.querySelector('.bl').textContent = '¿Borrar?'; return; } pushUndo(true); delete S.project.tourstats; markDirty(); closeModal(); toast('Estadísticas borradas'); };
    box.append(chips(clr));
  };
  draw();
  const imp = btn('Importar datos…', async () => { const fs = await pickFile('.json,application/json', true); let n = 0; for (const f of fs) { try { n += await importStatsData(JSON.parse(await f.text()), f.name); } catch (e) { toast(`${f.name}: ${e.message}`, { kind: 'err' }); } } if (fs.length) { closeModal(); statsDialog(); } }, 'sgx-btn--ground');
  openModal('Estadísticas del tour', el('div', { class: 'mut' }, 'Visitas anónimas del reproductor exportado: tiempo, miradas y toques. Junta los archivos de cada pantalla o visor (o lo que llegó a tu webhook).'), chips(imp), box);
}

// ---------------------------------------------------------------------------------------------- paquete para el agente Producer (Blender)
async function producerExport() {
  if (!S.tl?.clips.length) { toast('No hay clips', { kind: 'err' }); return; }
  const t = toast('Armando el paquete para Blender…', { kind: 'busy', sticky: true });
  try {
    const tr = cameraTrack(S.tl, 'sphere', 'blender', 0, total());
    const quats = tr.quats.map((q) => [q[3], q[0], q[1], q[2]].map((v) => +v.toFixed(6)));
    const notes = allNotes().filter((x) => !x.n.done).map(({ n, k }) => ({ k, text: n.text, author: n.author, lon: n.lon, lat: n.lat }));
    const pk = producerPackage({ project: cleanProject(), tl: S.tl, mediaOf, sceneName, brand: brand(), cameraQuats: quats, notes });
    const film = cameraTrack(S.tl, 'film', 'blender', 0, total());
    const txt = (s, type = 'text/plain') => new Blob([s], { type });
    const files = [
      { name: 'PRODUCER_BRIEF.md', blob: txt(pk.brief, 'text/markdown') },
      { name: 'sgx360_producer.json', blob: txt(JSON.stringify(pk.json, null, 1), 'application/json') },
      { name: 'build_sgx360_scene.py', blob: txt(pk.script, 'text/x-python') },
      { name: 'camera_sphere.json', blob: txt(JSON.stringify({ basis: 'blender', order: 'wxyz', fps: tr.fps, quats }), 'application/json') },
      { name: 'camera_film.py', blob: txt(blenderScript(film, { name: 'SGX360_Cam', label: 'Film camera (stabilized + recorded camera)', width: S.project.output?.width || 3840 }), 'text/x-python') },
      { name: 'videos/LEEME.txt', blob: txt('Pon aquí los videos originales del proyecto (los mismos nombres que en PRODUCER_BRIEF.md).\n') },
    ];
    const zip = await zipPack(files); t.close();
    await saveBlob(zip, `${exportName()}_producer.zip`);
    toast(`Paquete Producer listo: ${pk.json.clips.filter((c) => c.kind === 'video').length} clips · ${pk.json.texts.all.length} textos${notes.length ? ` · ${notes.length} pendientes del cliente` : ''}`, { kind: 'ok', ms: 6000 });
    return pk;
  } catch (e) { t.set('No se pudo: ' + e.message, 'err'); throw e; }
}

// ---------------------------------------------------------------------------------------------- Claude (modo IA)
// The viewer's own Claude (artifact "sample" capability). It sees one stabilized frame per clip with a lon/lat grid, the
// project as compact JSON and what you attach, and returns a plan of ops (ai.js). The plan runs with the editor's own
// functions as ONE undo step; everything it makes is ordinary, editable layers. Only inside claude.ai.
const CL = { fn: null, caps: null, busy: null, turns: [], atts: [], refs: new Map(), nref: 0, mode: 'one', shots: new Map() };
// Claude through the SGX Render Node (desktop app, or any page paired with the node): the API key stays on the PC, the node
// adds the SGX360 manual (docs/MANUAL_IA.md) as the cached system prompt and meters the monthly cap. Same shape as `sample`.
const NODE_MODEL = 'claude-sonnet-5-5';
const b64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });
function nodeSampler() {
  const json = async (turns, o = {}) => {
    const msgs = turns.map((t) => ({ role: t.role, content: [{ type: 'text', text: String(t.content) }] }));
    if (o.images?.length) { const last = msgs[msgs.length - 1]; for (const im of o.images) last.content.unshift({ type: 'image', source: { type: 'base64', media_type: im.type || 'image/jpeg', data: await b64(im) } }); }
    if (o.signal?.aborted) throw { code: 'cancelled' };
    let r; try { r = await renderNode.ai({ model: NODE_MODEL, max_tokens: 8192, sgx_manual: true, messages: msgs }); }
    catch (e) { const m = String(e.message || e); throw { code: /tope mensual/.test(m) ? 'cap' : /llave/.test(m) ? 'no_key' : 'node', message: m }; }
    if (o.signal?.aborted) throw { code: 'cancelled' };
    if (r.type === 'error' || r.error) throw { code: 'node', message: r.error?.message || r.error };
    const text = (r.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
    o.onText?.({ text, delta: text });
    const s = text.indexOf('{'), e = text.lastIndexOf('}'); if (s < 0 || e < s) throw { code: 'invalid_json' };
    try { return JSON.parse(text.slice(s, e + 1)); } catch (x) { throw { code: 'invalid_json' }; }
  };
  return { json, limits: async () => ({ images: true }), viaNode: true };
}
async function initClaude() {
  try {
    if (!window.claude?.use) {                                   // desktop app / page outside claude.ai: Claude through the node
      if (!renderNode.paired()) return; const u = await renderNode.aiUsage().catch(() => null); if (!u?.key_set) return;
      CL.fn = nodeSampler(); CL.caps = { images: { maxCount: 8 } }; $('#modeSeg [data-mode=ia]').hidden = false; renderClaudeBtn(); return;
    }
    const s = await window.claude.use('sample'); if (!s) return;
    CL.fn = s; CL.caps = await s.limits().catch(() => null);
    $('#modeSeg [data-mode=ia]').hidden = false; renderClaudeBtn();
    let want = null; try { want = localStorage.getItem('sgx360.mode'); } catch (e) { /* ignore */ }
    if (want === 'ia' && S.mode !== 'ia') setMode('ia', true);
  } catch (e) { console.warn('claude', e); }
}
function hideClaude(msg) {
  CL.fn = null; $('#modeSeg [data-mode=ia]').hidden = true; if (S.mode === 'ia') setMode('studio', true); closeClaude(true); renderClaudeBtn();
  if (msg) toast(msg, { kind: 'err' });
}
function renderClaudeBtn() { const b = $('#bClaude'); if (!b) return; b.hidden = !CL.fn || S.mode === 'ia'; b.classList.toggle('is-active', document.documentElement.classList.contains('cl-open')); }
function openClaude() {
  if (!CL.fn) return; document.documentElement.classList.add('cl-open'); $('#claude').hidden = false; renderClaudeBtn(); clModeBar();
  if (!$('#clChat').children.length) clWelcome(); setTimeout(() => { if (!TOUCH) $('#clIn').focus(); }, 40);
}
function closeClaude(force) { if (S.mode === 'ia' && !force) return; document.documentElement.classList.remove('cl-open'); if (S.mode !== 'ia') $('#claude').hidden = true; renderClaudeBtn(); }
const realClips = () => (S.tl?.clips || []).filter((c) => !isTitleClip(c.cfg));
function clSuggestions() {
  const out = []; const n = realClips().length; const notes = allNotes().filter((x) => !x.n.done).length;
  if (!n) return ['Quiero un tour 360 con un pin en cada lugar y créditos al final'];
  if (notes) out.push(`Aplica las ${notes} notas del cliente`);
  out.push(n > 1 ? 'Ponle nombre a cada escena y un título que la presente' : 'Ponle un título que presente la escena');
  out.push('Marca con un pin cada lugar importante que veas');
  if (n > 1) out.push('Hazlo un tour: puntos para ir de una escena a otra');
  out.push('Encuadre vertical para Reels siguiendo lo interesante', 'Intro y créditos para ' + (S.project.kit?.name || 'Spatialgineers'), '¿Qué le mejorarías a este corte?');
  return out.slice(0, 6);
}
function clMsg(role, content, atts) {
  const m = el('div', { class: 'clmsg ' + role }); if (content != null) m.append(typeof content === 'string' ? content : content);
  if (atts?.length) m.append(el('div', { class: 'clatts' }, atts.map((a) => el('span', { class: 'clatt' }, a.thumb ? el('img', { src: a.thumb, alt: '' }) : null, el('span', {}, `${a.ref} · ${a.name}`)))));
  $('#clChat').append(m); m.scrollIntoView({ block: 'end', behavior: 'smooth' }); return m;
}
const clThinking = (t) => el('span', { class: 'clthink' }, el('i'), t);
function clWelcome() {
  const n = realClips().length;
  const m = clMsg('a', n ? `Veo ${n} clip(s) · ${fmtDur(total() / fps())}. Dime qué quieres y lo armo: lo que haga queda en capas normales que puedes editar, y un Deshacer lo quita todo.` : 'Sube tus videos 360 con ＋ y dime qué quieres. Ej: «un tour de Lajas con un pin en cada lugar y créditos para el municipio».');
  if (!n) m.append(el('div', { class: 'clacts' }, btn('＋ Subir videos 360', clAttach, 'sgx-btn--ground')));
  const sg = el('div', { class: 'clsugs' }, clSuggestions().map((t) => el('button', { class: 'clsug', onclick: () => { sg.remove(); clSend(t); } }, t))); m.append(sg);
}
function clModeBar() {
  const bar = $('#clModes'); if (!bar) return; bar.innerHTML = '';
  for (const [k, l] of Object.entries(AI_MODES)) bar.append(el('button', { class: CL.mode === k ? 'on' : '', onclick: () => { CL.mode = k; clModeBar(); $('#clIn').placeholder = k === 'brief' ? 'Pega el brief del cliente: qué es, para quién, mensaje, tono, dónde se publica…' : k === 'three' ? 'Describe la idea y te propongo 3 versiones' : 'Dile qué quieres…'; } }, l));
}
async function clAttach() {
  const fs = await pickFile('video/*,image/png,image/jpeg,image/webp,.mp4,.mov,.m4v,.webm', true); if (!fs.length) return;
  const vids = fs.filter((f) => /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm)$/i.test(f.name)), imgs = fs.filter((f) => !vids.includes(f));
  for (const f of imgs) { const ref = 'img' + (++CL.nref); const thumb = URL.createObjectURL(f); CL.refs.set(ref, { file: f, name: f.name }); CL.atts.push({ ref, name: f.name, thumb }); }
  renderClAtts();
  if (vids.length) {
    openClaude(); clMsg('a', `Importando ${vids.length} video(s): se estabilizan solos. Mientras, dime qué quieres hacer.`);
    await safeImport(vids);
  }
}
function renderClAtts() { const b = $('#clAtts'); b.innerHTML = ''; for (const a of CL.atts) b.append(el('span', { class: 'clatt' }, el('img', { src: a.thumb, alt: '' }), el('span', {}, `${a.ref} · ${short(a.name, 14)}`), el('button', { 'aria-label': 'Quitar', onclick: () => { CL.atts = CL.atts.filter((x) => x !== a); renderClAtts(); } }, '×'))); }
// what Claude reads: the project in seconds + output directions
function projBrief() {
  const F = fps(); const s2 = (k) => +(k / F).toFixed(2); const k0 = Math.round(S.k); const ca = activeClipAt(k0); const [vl, vb] = dirToLonlat(viewDir());
  const dirOf = (L) => { const d = S.os?.anchorDir(L, clamp(Math.round((L.start ?? 0) + 2), 0, total() - 1)); if (d) { const [lo, la] = dirToLonlat(d); return [Math.round(lo), Math.round(la)]; } return [Math.round(L.anchor?.lon_deg ?? 0), Math.round(L.anchor?.lat_deg ?? 0)]; };
  return {
    name: S.project.name || S.cloud?.name || '', seconds: s2(total()), fps: F, kit: S.project.kit?.name || 'SGX', style: S.project.quick?.applied ? S.project.quick.style : null,
    playhead: { t: s2(k0), clip: ca?.id, at: ca ? s2(k0 - ca.off) : 0, view_lon: Math.round(vl), view_lat: Math.round(vb) },
    clips: S.tl.clips.map((c, i) => { const tin = i ? (S.tl.trans[i - 1]?.frames | 0) : 0, tout = S.tl.trans[i]?.frames | 0;
      const ms = !isTitleClip(c.cfg) ? MATTES[c.cfg.analysis] : null;
      return { people_detected: ms ? (ms.people.size ? ms.count : 0) : (isTitleClip(c.cfg) ? undefined : null), cutouts: ms ? (S.project.occlusion?.media?.[c.cfg.analysis]?.objects || []).map((x) => x.name) : undefined, id: c.id, name: sceneName(c), kind: c.cfg.slot ? 'slot' : c.cfg.photo ? 'photo360' : isTitleClip(c.cfg) ? (c.id === 'intro' || c.id === 'outro' ? c.id : 'space') : 'video', start: s2(c.off), length: s2(c.L), free: [s2(tin), s2(Math.max(tin + 1, c.L - tout))], hold: c.cfg.hold || 'continue', trans_out: S.tl.trans[i] ? { type: S.tl.trans[i].type, seconds: s2(tout) } : null }; }),
    layers: (S.project.layers || []).slice(0, 140).map((L) => {
      const P = L.props || {}; const c = activeClipAt(L.start ?? 0); const o = { id: L.id, type: L.type, start: s2(L.start ?? 0), end: s2(L.end ?? total()), clip: c?.id };
      if (L.owner) o.owner = L.owner; if (P.text) o.text = String(P.text).slice(0, 80); if (P.title) o.title = String(P.title).slice(0, 60); if (P.subtitle) o.subtitle = String(P.subtitle).slice(0, 60);
      if (P.kind) o.kind = P.kind; if (P.preset) o.preset = P.preset; if (P.action) o.action = P.action; if (P.target) o.target = P.target; if (P.pack) o.asset = P.pack;
      if (!['effect', 'audio', 'particles', 'cockpit'].includes(L.type)) { [o.lon, o.lat] = dirOf(L); o.stick = L.anchor?.mode === 'screen' ? 'view' : 'scene'; if (L.size_deg) o.size = Math.round(L.size_deg); if (L.type !== 'cockpit' && !P.vehicle) { o.people_in_front = layerOccluded(L); if (+P.occ_dist_m > 0) o.occ_dist_m = +P.occ_dist_m; } }
      return o;
    }),
    nadir: !!S.project.nadir?.on, reframe: S.project.reframe ? { format: S.project.reframe.format || '16:9', mode: S.project.reframe.mode || 'normal', keyed: hasReframeKeys(S.project.reframe) } : null,
    client_notes: allNotes().filter((x) => !x.n.done).slice(0, 40).map(({ R, n, k }) => { const c = activeClipAt(k); return { review: R.review_id, id: n.id, clip: c?.id, at: c ? s2(k - c.off) : s2(k), lon: Math.round(n.lon), lat: Math.round(n.lat), text: n.text.slice(0, 300), author: n.author || '' }; }),
    selected: S.sel || S.selClip || null,
  };
}
async function clShot(c, k) {                                       // one stabilized frame of a clip, gridded (cached)
  const m = mediaOf(c.cfg); const key = `${c.id}|${k}|${m?.anRev || 0}|${JSON.stringify(c.cfg.aim || {})}|${JSON.stringify(c.cfg.stabilize || {})}`;
  if (CL.shots.has(key)) return CL.shots.get(key);
  const cv2 = await captureEquirect(k, 1024); const b = await gridImage(cv2, `${c.id} · ${sceneName(c)} · ${((k - c.off) / fps()).toFixed(1)} s`);
  CL.shots.set(key, b); return b;
}
async function clImages(refs, status) {
  const max = CL.caps?.images?.maxCount || 0; const imgs = [], list = []; if (!max) return { imgs, list: ['(this view cannot send images: work from the JSON only)'] };
  for (const a of refs.slice(0, Math.max(0, Math.min(3, max - 1)))) { imgs.push(await fileJPEG(CL.refs.get(a.ref).file)); list.push(`image ${imgs.length} = reference "${a.ref}" (${a.name}) attached by the user`); }
  const keep = S.k; const cl = realClips(); const room = max - imgs.length - 1;
  const pick = cl.length <= room ? cl : Array.from({ length: room }, (_, i) => cl[Math.round(i * (cl.length - 1) / Math.max(1, room - 1))]);
  try {
    const k0 = Math.round(S.k), ca = activeClipAt(k0);
    if (ca && !isTitleClip(ca.cfg)) { status?.('Mirando el cuadro actual…'); imgs.push(await gridImage(await captureEquirect(k0, 1024), `AHORA · ${ca.id} · ${((k0 - ca.off) / fps()).toFixed(1)} s`)); list.push(`image ${imgs.length} = the frame under the playhead (clip ${ca.id}, at ${((k0 - ca.off) / fps()).toFixed(1)} s) — "here/aquí" means this`); }
    for (const [i, c] of [...new Set(pick)].entries()) {
      status?.(`Mirando el clip ${i + 1} de ${pick.length}…`);
      const nin = Math.round((S.tl.trans[S.tl.clips.indexOf(c) - 1]?.frames | 0) / 2) + 2; const k = clamp(c.off + Math.round(c.L * 0.45), c.off + nin, c.off + c.L - 1);
      imgs.push(await clShot(c, k)); list.push(`image ${imgs.length} = clip ${c.id} "${sceneName(c)}" at ${((k - c.off) / fps()).toFixed(1)} s`);
    }
  } finally { await seek(keep); }
  return { imgs, list };
}
function clCatalog() { return { styles: Object.fromEntries(Object.entries(STYLES).map(([k, v]) => [k, `${v.name} (${v.desc})`])), transitions: Object.keys(TRANSITIONS), pack: SGX_PACK.map((x) => x.id) }; }
async function clPrompt(text, list, refs) {
  const kits = (await listKits()).map((k) => k.name);
  return `${aiGuide(clCatalog())}\n\nKITS: ${JSON.stringify(['SGX', ...kits])}\nSGX 3D ASSETS: ${JSON.stringify(SGX_PACK.map((x) => [x.id, x.name]))}\nPROJECT: ${JSON.stringify(projBrief())}\nAPP: ${JSON.stringify(await aiAppContext())}\nIMAGES:\n${list.join('\n')}${refs.length ? `\nATTACHED: ${refs.map((a) => `${a.ref} = ${a.name}`).join(', ')}` : ''}\n\nUSER REQUEST: ${text || '(see the attachments)'}`;
}
function clError(e, pend) {
  const code = e?.code;
  if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].includes(code)) { hideClaude('Claude no está disponible en esta vista.'); return; }
  const msg = { cancelled: 'Detenido.', rate_limited: 'Muchas solicitudes seguidas: espera un momento y vuelve a intentarlo.', prompt_too_large: 'El proyecto es muy grande para una sola petición: pide algo más concreto (una escena).', images_unavailable: 'Esta vista no puede enviar imágenes a Claude.', image_rejected: 'Una imagen adjunta no se pudo enviar: prueba con un JPG o PNG.', invalid_json: 'Claude respondió algo que no pude leer. Inténtalo otra vez con otras palabras.', refused: 'Claude no quiso hacer eso.', bad_plan: 'No salió un plan que pueda ejecutar. Pídelo de otra forma.', session_expired: 'Tu sesión expiró: recarga la página.', cap: 'Se llegó al tope mensual de la API de Claude (lo cambias en la configuración del Nodo).', no_key: 'Falta la llave de la API en esta PC (variable ANTHROPIC_API_KEY) y reiniciar el Nodo.', node: 'El Nodo no pudo hablar con Claude: ' + (e?.message || ''), api_rate: 'La API de Claude pidió esperar (límite por minuto de tu cuenta). Espera un minuto y dime «sigue». Detalle: ' + (e?.message || '') }[code] || ('No se pudo: ' + (e?.message || code || 'error'));
  pend.classList.add('err'); pend.replaceChildren(msg); clScroll();
}
async function clSend(textIn) {
  if (CL.fn?.viaNode && CL.mode === 'one') return agentSend(textIn);
  if (!CL.fn || CL.busy) return; const inp = $('#clIn'); const text = String(textIn ?? inp.value).trim(); const refs = [...CL.atts];
  if (!text && !refs.length) { inp.focus(); return; }
  openClaude(); $('#clChat').querySelectorAll('.clsugs').forEach((x) => x.remove());
  if (!realClips().length) { clMsg('a', 'Primero sube al menos un video 360 con ＋: necesito verlo para editarlo.'); return; }
  inp.value = ''; CL.atts = []; renderClAtts(); const kind = CL.mode;
  clMsg('u', (kind === 'brief' ? 'Brief: ' : kind === 'three' ? '3 opciones: ' : '') + text, refs);
  const pend = clMsg('a', null); const say = (t) => pend.replaceChildren(clThinking(t)); say('Pensando…');
  const ctl = new AbortController(); CL.busy = ctl; clBusyUI(true);
  try {
    if (Object.keys(ANALYZING).length) { say('Esperando a que terminen de estabilizarse los videos…'); await analysisChain; }
    const { imgs, list } = await clImages(refs, say); if (ctl.signal.aborted) throw { code: 'cancelled' };
    say('Claude está mirando tus escenas…');
    const content = (await clPrompt(text, list, refs)) + (kind === 'three' ? variantsAsk() : kind === 'brief' ? briefAsk() : '');
    const turns = [...CL.turns.slice(-6), { role: 'user', content }];
    const plan = await CL.fn.json(turns, { images: imgs.length ? imgs : undefined, signal: ctl.signal, cache: false, modelTier: 'default', onText: () => { if (!pend._w) { pend._w = 1; say(kind === 'three' ? 'Armando las opciones…' : 'Armando el plan…'); } } });
    if (kind === 'three') { await clVariants(plan, pend, ctl); CL.turns.push({ role: 'user', content: '3 opciones: ' + text }, { role: 'assistant', content: JSON.stringify(plan).slice(0, 6000) }); return; }
    if (!plan || !Array.isArray(plan.ops)) throw { code: 'bad_plan' };
    say('Construyendo…'); const res = await applyAIPlan(plan);
    CL.turns.push({ role: 'user', content: (kind === 'brief' ? 'Brief: ' : '') + (text || '(adjuntos)') }, { role: 'assistant', content: JSON.stringify(plan).slice(0, 6000) });
    clResult(pend, plan.say, res);
  } catch (e) { clError(e, pend); }
  finally { CL.busy = null; clBusyUI(false); }
}
function clResult(pend, say, res) {
  pend.replaceChildren(String(say || (res.done.length ? 'Listo.' : 'No hice cambios.')),
    res.done.length ? el('div', { class: 'clops' }, res.done.map((d) => el('span', {}, d))) : null,
    res.errs.length ? el('div', { class: 'clops bad' }, el('span', { title: res.errs.join('\n') }, `${res.errs.length} paso(s) no se pudieron hacer`)) : null,
    el('div', { class: 'clacts' }, res.changed ? btn('Deshacer', () => { undo(); toast('Cambios de Claude deshechos'); }) : null,
      res.changed ? btn('▶ Ver', () => { if (res.focus) { seek(Math.max(0, res.focus.k - Math.round(fps()))).then(play); } else { seek(0).then(play); } }, 'sgx-btn--ground') : null,
      res.changed ? btn('Exportar', () => exportDialog()) : null));
  clScroll();
}
function clScroll() { const c = $('#clChat'); requestAnimationFrame(() => { c.scrollTop = c.scrollHeight; }); }
function clBusyUI(on) { $('#clGo').hidden = on; $('#clStop').hidden = !on; $('#clIn').disabled = on; document.documentElement.classList.toggle('cl-busy', on); }
// 3 opciones: each variant is built on a copy, photographed, and put back; you pick one
async function clVariants(plan, pend, ctl) {
  const items = Array.isArray(plan?.variants) ? plan.variants.slice(0, 3) : []; if (!items.length) throw { code: 'bad_plan' };
  const base = JSON.stringify(S.project); const cards = []; const keepK = S.k, keepY = S.yaw, keepP = S.pitch;
  try {
    for (const [i, it] of items.entries()) {
      if (ctl.signal.aborted) throw { code: 'cancelled' };
      pend.replaceChildren(clThinking(`Construyendo opción ${i + 1} de ${items.length}…`));
      const res = await applyAIPlan({ ops: it.ops }, { noUndo: true, noFocus: true });
      const f = res.focus || { k: Math.round(total() * 0.4) }; await seek(f.k); if (f.lon != null) { S.yaw = -f.lon * D2R; S.pitch = clamp((f.lat || 0) * D2R, -1.4, 1.4); }
      draw(); const thumb = cv.toDataURL('image/jpeg', 0.7);
      cards.push({ title: String(it.title || 'Opción ' + (i + 1)).slice(0, 40), say: String(it.say || '').slice(0, 180), state: JSON.stringify(S.project), thumb, n: res.done.length });
      S.project = JSON.parse(base); await rebuildAll();
    }
  } finally { if (JSON.stringify(S.project) !== base) { S.project = JSON.parse(base); await rebuildAll(); } S.yaw = keepY; S.pitch = keepP; await seek(keepK); }
  const grid = el('div', { class: 'clvars' });
  for (const c of cards) {
    const card = el('button', { class: 'clvar', onclick: async () => { pushUndo(true); S.project = JSON.parse(c.state); await rebuildAll(); markDirty(); grid.querySelectorAll('.clvar').forEach((x) => x.classList.toggle('on', x === card)); toast(`Opción «${c.title}» aplicada`, { kind: 'ok', action: { label: 'Deshacer', fn: undo } }); } },
      el('img', { src: c.thumb, alt: '' }), el('b', {}, c.title), el('small', {}, c.say));
    grid.append(card);
  }
  pend.replaceChildren(String(plan.say || 'Tres direcciones: toca la que te guste.'), grid); clScroll();
}
// ---- Claude as an agent (through the node): it works in steps with tools — looks at frames, measures the shake, changes
// stabilization / aim / layers, runs analyses and node processes, checks the result and keeps going until it is done.
// One undo step for the whole session. Budget: AGENT_MAX steps per request; the node's monthly cap still applies.
const AGENT_MAX = 24;
const AGENT_SYS = `You are Claude working INSIDE SGX360 Studio as an agent with tools. Work like a careful editor: look before you change, change, then look/measure again to verify, and iterate until the request is truly done or you can show it cannot be improved further. Never claim a result you did not verify with a tool. When finished call finish with a short Spanish summary of what you did and the measured result (numbers when you measured). Coordinates: lon 0 = front of the OUTPUT, +90 right, lat +90 up. Times are seconds from the start of a clip ("clip" + "at"). Edits use the ops of apply_ops (same vocabulary as the plan format in the manual). Keep the user's work; do not remove layers unless asked.`;
const AGENT_TOOLS = [
  { name: 'get_project', description: 'Project (clips with ids, seconds, layers, stabilization settings, aim keys) and APP state (node, tasks, which videos are stabilized, API spend).', input_schema: { type: 'object', properties: {} } },
  { name: 'look', description: 'See the film as it is exported (stabilized, graded, with layers) at a moment: an equirect image with a lon/lat grid. Use several looks a few frames apart to judge motion.', input_schema: { type: 'object', properties: { clip: { type: 'string' }, at: { type: 'number' } }, required: ['clip', 'at'] } },
  { name: 'measure_shake', description: 'Measure the residual rotation of a clip as the viewer sees it (after stabilization + aim): per-second angular speed, high-frequency jitter RMS in degrees (≈ jitter; 0.06° ≈ 1 pixel at 5.7K), the worst moments, horizon tilt, and analysis quality (inliers, fine mode).', input_schema: { type: 'object', properties: { clip: { type: 'string' } }, required: ['clip'] } },
  { name: 'set_stabilization', description: 'Change a clip stabilization: enabled, sigma (smoothing in frames; bigger = steadier, 0..200; 300+ = locked orientation), horizon (0..1 leveling strength), heading_deg (turn the whole clip).', input_schema: { type: 'object', properties: { clip: { type: 'string' }, enabled: { type: 'boolean' }, sigma: { type: 'number' }, horizon: { type: 'number' }, heading_deg: { type: 'number' } }, required: ['clip'] } },
  { name: 'set_aim', description: 'Aim keys of a clip: what is in FRONT of the viewer at each moment (the camera turns smoothly between keys). keys: [{at (s), lon, lat}] = the point of the CURRENT output at that moment that must become the front. mode "replace" (default) or "add".', input_schema: { type: 'object', properties: { clip: { type: 'string' }, keys: { type: 'array', items: { type: 'object', properties: { at: { type: 'number' }, lon: { type: 'number' }, lat: { type: 'number' } } } }, mode: { type: 'string' } }, required: ['clip', 'keys'] } },
  { name: 'run_analysis', description: 'ONLY if the user explicitly asked to stabilize/analyze this clip (Insta360 FlowState footage is already stable). Analyze the camera motion of a clip video (minutes). fine=true: 2-frame baseline + pose graph (slower, ~20% less measurement noise). Waits until done.', input_schema: { type: 'object', properties: { clip: { type: 'string' }, fine: { type: 'boolean' } }, required: ['clip'] } },
  { name: 'apply_ops', description: 'Apply edit ops (text, text3d, graphic, model, transition, intro, outro, look, effect, particles, hotspot, reframe, edit, remove, people, occlude, kit, style, clip, order, app…) exactly as in the manual plan format.', input_schema: { type: 'object', properties: { ops: { type: 'array', items: { type: 'object' } } }, required: ['ops'] } },
  { name: 'node', description: 'SGX Render Node: action "status" (GPU, tasks with phase/progress/errors), "prepare60" (RIFE 60 fps of all masters or clips[]), "render" (preset, engine studio|fast, quality) — prepare60/render only if the user asked.', input_schema: { type: 'object', properties: { action: { type: 'string' }, clips: { type: 'array', items: { type: 'string' } }, preset: { type: 'string' }, engine: { type: 'string' }, quality: { type: 'string' } }, required: ['action'] } },
  { name: 'finish', description: 'End: summary for the user (Spanish, 1-4 sentences, with measured numbers).', input_schema: { type: 'object', properties: { say: { type: 'string' } }, required: ['say'] } },
];
function agentShake(id) {
  const c = aiClip(id); const P = c.plan; const F = fps(); const n = P.fout - P.fin; if (n < 3) throw new Error('clip muy corto');
  const ang = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) * R2D;
  const sp = []; for (let f = P.fin + 1; f < P.fout; f++) sp.push(ang(P._at(P.Sp, f), P._at(P.Sp, f - 1)));    // what the viewer sees turn per frame
  const med = sp.map((_, i) => { const w = sp.slice(Math.max(0, i - 4), i + 5).sort((a, b) => a - b); return w[w.length >> 1]; });
  const hf = sp.map((v, i) => v - med[i]); const rms = Math.sqrt(hf.reduce((s, v) => s + v * v, 0) / hf.length);
  const worst = hf.map((v, i) => [Math.abs(v), i]).sort((a, b) => b[0] - a[0]).slice(0, 5).map(([v, i]) => ({ at: +((i + 1) / F).toFixed(2), deg: +v.toFixed(4) }));
  const perSec = []; for (let i = 0; i < sp.length; i += Math.round(F)) perSec.push(+sp.slice(i, i + Math.round(F)).reduce((s, v) => s + v, 0).toFixed(3));
  const up = qapply(P._at(P.Sp, Math.round((P.fin + P.fout) / 2)), vnorm(P.analysis.shots[0]?.up || [0, 1, 0]));
  const inl = (P.analysis.inliers || []).slice(P.fin, P.fout); const low = inl.filter((x) => x > 0 && x < 60).length;
  return { clip: id, seconds: +(n / F).toFixed(2), jitter_rms_deg: +rms.toFixed(5), jitter_px_at_5_7k: +(rms / 0.0625).toFixed(2), worst, turn_deg_per_second: perSec.slice(0, 40), horizon_tilt_deg: +(Math.acos(clamp(up[1], -1, 1)) * R2D).toFixed(2), frames_with_few_features: low, stabilize: c.cfg.stabilize, aim_keys: (c.cfg.aim?.keys || []).length, analysis: { synthetic: !!mediaOf(c.cfg)?.synthetic, fine: P.analysis.fine || null } };
}
async function agentTool(name, a, say) {
  switch (name) {
    case 'get_project': return { PROJECT: projBrief(), APP: await aiAppContext(), clips_detail: realClips().map((c) => ({ id: c.id, stabilize: c.cfg.stabilize, aim: c.cfg.aim?.keys || [] })) };
    case 'look': { const c = aiClip(a.clip); const k = clamp(Math.round(c.off + (+a.at || 0) * fps()), c.off, c.off + c.L - 1); say(`Mirando ${sceneName(c)} a ${(+a.at || 0).toFixed(1)} s…`);
      return { image: await gridImage(await captureEquirect(k, 1024), `${c.id} · ${((k - c.off) / fps()).toFixed(2)} s`), text: `clip ${c.id} at ${((k - c.off) / fps()).toFixed(2)} s` }; }
    case 'measure_shake': say('Midiendo el temblor…'); return agentShake(a.clip);
    case 'set_stabilization': { const c = aiClip(a.clip); const st = (c.cfg.stabilize = { ...(c.cfg.stabilize || {}) });
      if (a.enabled != null) st.enabled = !!a.enabled; if (a.sigma != null) st.sigma = clamp(+a.sigma, 0, 2000); if (a.horizon != null) st.horizon = clamp(+a.horizon, 0, 1); if (a.heading_deg != null) st.heading_deg = +a.heading_deg;
      await rebuildAll(); markDirty(); return { ok: true, stabilize: st }; }
    case 'set_aim': { const c = aiClip(a.clip); const F = fps(); const keys = a.mode === 'add' ? normAimKeys(c.cfg.aim?.keys) : [];
      for (const k of a.keys || []) { const kk = clamp(Math.round(c.off + (+k.at || 0) * F), c.off, c.off + c.L - 1); const f = Math.round(srcF(c, kk));
        const [y0, p0, r0] = aimAngles(normAimKeys(c.cfg.aim?.keys), f); const A0 = aimQuatFromAngles(y0, p0, r0);
        const lon = (+k.lon || 0) * D2R, lat = (+k.lat || 0) * D2R; const d = [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
        const w = qapply(qconj(A0), d); keys.push({ f, yaw: +(-Math.atan2(w[0], w[2]) * R2D).toFixed(2), pitch: +(Math.asin(clamp(w[1], -1, 1)) * R2D).toFixed(2), roll: +r0.toFixed(2) }); }
      c.cfg.aim = { keys: keys.sort((x, y) => x.f - y.f) }; await rebuildAll(); markDirty(); return { ok: true, keys: c.cfg.aim.keys.length }; }
    case 'run_analysis': { const c = aiClip(a.clip); say(`Analizando ${sceneName(c)}${a.fine ? ' (fino)' : ''}… puede tardar minutos`); await runAnalysis(c.cfg.analysis, { fine: !!a.fine }); const m = mediaOf(c.cfg); return { ok: !m.synthetic, fine: m.an?.fine || null, frames: m.an?.quat?.length }; }
    case 'apply_ops': { const r = await applyAIPlan({ ops: a.ops || [] }, { noUndo: true, noFocus: true }); return { done: r.done, errors: r.errs }; }
    case 'node': {
      if (a.action === 'status') return await aiAppContext();
      await aiRunApp({ action: a.action, clips: a.clips, preset: a.preset, engine: a.engine, quality: a.quality }); return { ok: true, note: 'started on the node; check with status' };
    }
    default: throw new Error('herramienta desconocida ' + name);
  }
}
async function agentSend(textIn) {
  if (CL.busy) return; const inp = $('#clIn'); const text = String(textIn ?? inp.value).trim(); if (!text) { inp.focus(); return; }
  openClaude(); $('#clChat').querySelectorAll('.clsugs').forEach((x) => x.remove()); inp.value = '';
  clMsg('u', text); const pend = clMsg('a', null); const say = (t) => pend.replaceChildren(clThinking(t)); say('Pensando…');
  const ctl = new AbortController(); CL.busy = ctl; clBusyUI(true); pushUndo(true); const log = [];
  const msgs = [...CL.turns.slice(-4).map((t) => ({ role: t.role, content: [{ type: 'text', text: String(t.content).slice(0, 4000) }] })),
    { role: 'user', content: [{ type: 'text', text: `${text}\n\n(Context: ${JSON.stringify({ PROJECT: projBrief(), APP: await aiAppContext() }).slice(0, 12000)})` }] }];
  let final = null, spent0 = null;
  try { spent0 = (await renderNode.aiUsage())?.usd; } catch (e) { /* ignore */ }
  try {
    for (let step = 0; step < AGENT_MAX && !final; step++) {
      if (ctl.signal.aborted) throw { code: 'cancelled' };
      let r; try { r = await renderNode.ai({ model: NODE_MODEL, max_tokens: 4096, sgx_manual: true, system: AGENT_SYS, tools: AGENT_TOOLS, messages: msgs }); }
      catch (e) { const m = String(e.message || e); throw { code: /tope mensual/.test(m) ? 'cap' : /llave/.test(m) ? 'no_key' : /rate_limit/.test(m) ? 'api_rate' : 'node', message: m }; }
      if (r.type === 'error' || r.error) throw { code: 'node', message: r.error?.message || JSON.stringify(r.error) };
      msgs.push({ role: 'assistant', content: r.content });
      const uses = (r.content || []).filter((c) => c.type === 'tool_use');
      const thought = (r.content || []).filter((c) => c.type === 'text').map((c) => c.text).join(' ').trim(); if (thought) say(thought.slice(0, 160));
      if (!uses.length) { final = thought || 'Listo.'; break; }
      const results = [];
      for (const u of uses) {
        if (u.name === 'finish') { final = String(u.input?.say || 'Listo.'); results.push({ type: 'tool_result', tool_use_id: u.id, content: 'ok' }); continue; }
        let out; try { out = await agentTool(u.name, u.input || {}, say); } catch (e) { out = { error: String(e.message || e) }; }
        log.push(u.name + (u.input?.clip ? ' ' + u.input.clip : ''));
        if (out?.image) results.push({ type: 'tool_result', tool_use_id: u.id, content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await b64(out.image) } }, { type: 'text', text: out.text }] });
        else results.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out).slice(0, 20000), is_error: !!out?.error });
      }
      msgs.push({ role: 'user', content: results });
      // never edit earlier messages: Claude's thinking blocks are signed against everything before them
    }
    if (!final) final = `Llegué al límite de ${AGENT_MAX} pasos; esto es lo que alcancé. Pídeme que siga si quieres.`;
    let cost = ''; try { const u = await renderNode.aiUsage(); if (spent0 != null) cost = ` · US$${(u.usd - spent0).toFixed(2)}`; } catch (e) { /* ignore */ }
    CL.turns.push({ role: 'user', content: text }, { role: 'assistant', content: final });
    pend.replaceChildren(final, el('div', { class: 'clops' }, el('span', {}, `${log.length} paso(s)${cost}`), ...log.slice(-8).map((x) => el('span', {}, x))),
      el('div', { class: 'clacts' }, btn('Deshacer todo', () => { undo(); toast('Cambios de Claude deshechos'); }), btn('▶ Ver', () => play(), 'sgx-btn--ground')));
    clScroll();
  } catch (e) { clError(e, pend); }
  finally { CL.busy = null; clBusyUI(false); }
}
// ---- the plan → the editor's own functions
const TL_RANK = { kit: 0, style: 1, order: 2, clip: 3, transition: 4, intro: 5, outro: 6 };
async function applyAIPlan(plan, o = {}) {
  const ops = (Array.isArray(plan?.ops) ? plan.ops : []).filter((x) => x && typeof x === 'object' && typeof x.op === 'string').slice(0, 60);
  const done = [], errs = []; let focus = null; if (!ops.length) return { done, errs, changed: false };
  if (!o.noUndo) pushUndo(true);
  S.aiBatch = true; S.aiQuiet = true; S.aiCoords = plan.coords === 'source' ? 'source' : null;
  const sorted = ops.map((op, i) => ({ op, i })).sort((a, b) => (TL_RANK[a.op.op] ?? 9) - (TL_RANK[b.op.op] ?? 9) || a.i - b.i).map((x) => x.op);
  try {
    for (const op of sorted) {
      try { const r = await aiOp(op); if (r) { if (r.label) done.push(r.label); if (r.focus && (!focus || op.op === 'go')) focus = r.focus; } }
      catch (e) { errs.push(`${op.op}: ${e.message || e}`); console.warn('IA op', op, e); }
    }
  } finally { S.aiBatch = false; S.aiQuiet = false; S.aiCoords = null; }
  await rebuildAll(); refreshNadir(); renderRfBar(); markDirty();
  if (focus) { const tr = transitionAt(S.tl, focus.k); if (tr) { const i = S.tl.clips.indexOf(tr.B); focus.k = clamp(tr.B.off + (S.tl.trans[i - 1]?.frames | 0) + 2, 0, total() - 1); } }
  if (focus && !o.noFocus) { await seek(focus.k); if (focus.lon != null) flyTo(focus.lon, focus.lat || 0); }
  const ppl = [...(S.aiPeople || [])]; S.aiPeople = null;
  if (ppl.length && !o.noUndo) (async () => { for (const id of ppl) await occDetect(id, { quiet: true }); })();      // minutes: not part of the undo step
  const app = [...(S.aiApp || [])]; S.aiApp = null;
  if (app.length && !o.noUndo) (async () => { for (const a of app) { try { await aiRunApp(a); } catch (e) { toast(`${a.action}: ${e.message || e}`, { kind: 'err' }); } } })();
  return { done, errs, changed: done.length > 0, focus };
}
// the app processes Claude can start (docs/MANUAL_IA.md §5): the same functions as the buttons
async function aiRunApp(a) {
  const keyOf = (id) => aiClip(id).cfg.analysis;
  const vids = () => [...new Set(realClips().map((c) => c.cfg.analysis))].map((k) => S.media[k]).filter((m) => m && !m.title);
  if (a.action === 'analyze') { if (!a.clip) throw new Error('estabilizar solo un clip pedido por el usuario (falta clip)'); runAnalysis(keyOf(a.clip)); return; }
  if (a.action === 'proxy') { for (const k of a.clip ? [keyOf(a.clip)] : vids().map((m) => m.key)) runProxy(k, { force: true }); return; }
  if (a.action === 'save') { await cloudSave(); return; }
  if (!renderNode.paired()) throw new Error('el Nodo no está emparejado: abre SGX360.exe');
  if (a.action === 'prepare60') {
    const names = (Array.isArray(a.clips) && a.clips.length ? a.clips.map((id) => S.media[keyOf(id)]) : vids()).map((m) => m?.name).filter(Boolean);
    const r = await renderNode.prepare60([...new Set(names)]);
    toast(r.task ? `El Nodo está llevando ${r.task.name} con RIFE (≈1 h por minuto de video)` : `Nada que preparar${r.already_60?.length ? ': ya están a 60 fps' : ''}`, { kind: r.errors?.length ? 'err' : 'ok', ms: 9000 });
    if (r.errors?.length) console.warn('prepare60', r.errors); return;
  }
  if (a.action === 'render') {
    const preset = a.preset || '360_5.7k';
    if (a.engine === 'fast') { const { job } = nodeJob(preset); const t = await renderNode.submit(job); toast(`Render rápido en cola en el Nodo (${t.id})`, { kind: 'ok' }); return; }
    const { zip } = await renderPackage(preset, a.quality || ''); const t = await renderNode.studio(zip); S.nodeTask = t.id;
    toast('Render final enviado al Nodo: se abre una ventana del Studio, déjala abierta', { kind: 'ok', ms: 9000, action: { label: 'Ver', fn: () => exportDialog() } });
  }
}
// what Claude knows about the app right now (node, GPU, tasks, API spend, which videos are stabilized)
async function aiAppContext() {
  const media = [...new Set(realClips().map((c) => c.cfg.analysis))].map((k) => S.media[k]).filter((m) => m && !m.title).map((m) => ({ name: m.name, stabilized: !m.synthetic, fps: m.an?.source?.fps, w: m.an?.source?.width, analyzing: !!ANALYZING[m.key] }));
  let node = null;
  if (renderNode.paired()) {
    try {
      const h = await renderNode.health(); const u = await renderNode.aiUsage().catch(() => null); const j = await renderNode.jobs().catch(() => null);
      const tasks = (Array.isArray(j) ? j : j?.tasks || []).filter((t) => t.state === 'running' || t.state === 'queued').map((t) => ({ kind: t.kind, name: t.name, state: t.state, phase: t.phase, pct: t.frames ? Math.round(100 * t.frame / t.frames) : 0 }));
      node = { gpu: h.gpu, nvenc: h.nvenc, version: h.version, tasks, ai_month_usd: u?.usd, ai_cap_usd: u?.cap };
    } catch (e) { node = null; }
  }
  return { media, node, desktop: DESKTOP };
}
const aiClip = (id) => { const c = S.tl.clips.find((x) => x.id === id); if (!c) throw new Error(`no existe el clip ${id}`); return c; };
function aiFrame(op, def) {
  if (op.clip) { const c = aiClip(op.clip); return clamp(Math.round(c.off + (+op.at || 0) * fps()), c.off, c.off + c.L - 1); }
  if (op.t != null && Number.isFinite(+op.t)) return clamp(Math.round(+op.t * fps()), 0, Math.max(0, total() - 1));
  return def ?? Math.round(S.k);
}
function aiEnd(op, k, defDur) {
  const c = op.clip ? aiClip(op.clip) : activeClipAt(k); const d = op.dur != null && Number.isFinite(+op.dur) ? +op.dur : defDur;
  const e = d == null ? (c ? c.off + c.L : total()) : k + Math.round(Math.max(0.3, d) * fps());
  return clamp(e, k + 1, total());
}
const aiLL0 = (op) => [clamp(Number.isFinite(+op.lon) ? +op.lon : 0, -180, 180), clamp(Number.isFinite(+op.lat) ? +op.lat : 0, -89, 89)];
// plans written outside the app (the sgx360-studio skill) may give directions read off the ORIGINAL camera frames: "coords":"source"
function aiLL(op) {
  const ll = aiLL0(op); if (S.aiCoords !== 'source' || !op.clip || (op.lon == null && op.lat == null)) return ll;
  const c = S.tl.clips.find((x) => x.id === op.clip); if (!c || isTitleClip(c.cfg) || !c.plan?.camToOutput) return ll;
  const f = clamp(Math.round(c.plan.fin + (+op.at || 0) * fps()), 0, c.plan.n - 1);
  const [lo, la] = dirToLonlat(c.plan.camToOutput(f, lonlatToDir(ll[0], ll[1]))); return [clamp(lo, -180, 180), clamp(la, -89, 89)];
}
const hexOk = (c) => (/^#[0-9a-f]{6}$/i.test(String(c || '')) ? c : null);
function aiPlace(type, extra, op, { dur = 4, stick = 'view' } = {}) {
  const k = aiFrame(op); const [lon, lat] = aiLL(op);
  const L = makeLayer(type, extra, { frame: k, dir: lonlatToDir(lon, lat), clip: op.clip }); L.end = aiEnd(op, k, dur);
  if ((op.stick || stick) === 'view' && L.anchor) L.anchor = { mode: 'screen', lon_deg: lon, lat_deg: lat };
  if (op.size != null && Number.isFinite(+op.size)) L.size_deg = clamp(+op.size, 4, 120);
  L.fade_in = L.fade_in ?? 6; L.fade_out = L.fade_out ?? 6;
  S.project.layers = S.project.layers || []; S.project.layers.push(L);
  return { L, focus: { k: Math.min(L.end - 1, k + Math.round(fps() * 0.8)), lon, lat } };
}
function aiSetDir(L, lon, lat) {
  const k = clamp(Math.round((L.start ?? 0) + 1), 0, total() - 1); const c = activeClipAt(k); const a = L.anchor || (L.anchor = { mode: 'screen' }); const d = lonlatToDir(lon, lat);
  if (L.keys) { delete L.keys.lon; delete L.keys.lat; }
  if (a.mode === 'screen' || !c || c.plan.identity) { a.mode = 'screen'; a.lon_deg = lon; a.lat_deg = lat; return; }
  const f = srcF(c, k); const [wl, wb] = dirToLonlat(c.plan.outputToWorld(f, d)); Object.assign(a, { mode: 'world', clip: c.id, shot: c.plan.shotOf(f), lon_deg: wl, lat_deg: wb }); delete a.track;
}
const qt = (s) => `«${short(String(s || '').replace(/\n/g, ' '), 22)}»`;
async function aiRefPath(ref) { const r = CL.refs.get(ref); if (!r) throw new Error(`no hay adjunto ${ref}`); if (!r.path) r.path = await upload(r.file); return r.path; }
async function aiOp(op) {
  const P = S.project; const B = brand(); const F = fps();
  switch (op.op) {
    case 'template': { const add = await runTemplate(op.id, { clip: op.clip ? aiClip(op.clip).id : undefined, text: op.text, sub: op.sub, glb: op.glb || '', quiet: true, noUndo: true }); return { label: `Plantilla ${PIECES[op.id]?.name || op.id}` }; }
    case 'kit': {
      if (!op.name || /^sgx|spatialgineers$/i.test(op.name)) { await applyKit(null, { quiet: true }); return { label: 'Marca SGX' }; }
      const k = (await listKits()).find((x) => x.name.toLowerCase() === String(op.name).toLowerCase()) || (await listKits()).find((x) => x.name.toLowerCase().includes(String(op.name).toLowerCase()));
      if (!k) throw new Error(`no encuentro el cliente ${op.name}`); await applyKit(k, { quiet: true }); return { label: `Cliente ${k.name}` };
    }
    case 'style': {
      if (!STYLES[op.id]) throw new Error(`estilo ${op.id} no existe`);
      const q = quickState(); q.style = op.id; q.sec = null; q.amb = null; q.intro = null; q.outro = null; await applyStyle({ quiet: true, noUndo: true }); rebuildTimeline();
      return { label: `Estilo ${STYLES[op.id].name}` };
    }
    case 'order': {
      const ids = (op.ids || []).filter((id) => P.clips.some((c) => c.id === id)); if (ids.length < 2) throw new Error('orden vacío');
      const snap = snapTiming(); ids.forEach((id, i) => moveClip(id, i)); applyRetime(snap); rebuildTimeline(); return { label: 'Nuevo orden' };
    }
    case 'clip': {
      const cfg = clipCfg(op.id); if (!cfg) throw new Error(`no existe el clip ${op.id}`); const out = [];
      if (op.name) { cfg.name = String(op.name).slice(0, 60); out.push(`Escena ${qt(cfg.name)}`); }
      if (op.hold === 'loop' || op.hold === 'continue') { cfg.hold = op.hold; out.push(op.hold === 'loop' ? 'Escena espera' : 'Escena sigue'); }
      if (op.seconds != null && Number.isFinite(+op.seconds)) {
        const frames = Math.max(Math.round(F * 0.5), Math.round(+op.seconds * F));
        retime(() => { if (isTitleClip(cfg)) cfg.frames = frames; else { const c = aiClip(op.id); const sf = c.an.source?.fps || F; const n = c.an.quat?.length || 1e9; cfg.out = Math.min(n, (cfg.in ?? 0) + Math.round(frames * sf / F)); } });
        rebuildTimeline(); out.push(`${cfg.name || op.id} ${(+op.seconds).toFixed(1)} s`);
      }
      return out.length ? { label: out.join(' · ') } : null;
    }
    case 'transition': {
      const tl = P.timeline; const i = tl.findIndex((x) => x.clip === op.after); if (i < 0) throw new Error(`no existe el clip ${op.after}`);
      const it = tl[i + 1]; if (!it?.transition) throw new Error('es el último clip'); if (!TRANSITIONS[op.type]) throw new Error(`transición ${op.type} no existe`);
      const snap = snapTiming(); applyTransitionPreset(it.transition, op.type);
      if (op.seconds != null && Number.isFinite(+op.seconds)) it.transition.frames = clamp(Math.round(+op.seconds * F), 2, Math.round(F * 4));
      if (op.lon != null) it.transition.params = { ...(it.transition.params || {}), lon_deg: aiLL(op)[0], lat_deg: aiLL(op)[1] };
      applyRetime(snap); rebuildTimeline(); return { label: `Transición ${TRANS_LABEL[op.type]}` };
    }
    case 'intro': {
      const cfg = { ...TITLE_DEFAULTS.intro, ...(P.titles?.intro || {}) }; if (op.title) cfg.title = String(op.title).slice(0, 80); if (op.subtitle != null) cfg.subtitle = String(op.subtitle).slice(0, 80); if (op.countdown != null) cfg.countdown = !!op.countdown;
      if (P.quick) P.quick.title = cfg.title; await buildTitles('intro', cfg, { quiet: true }); rebuildTimeline(); return { label: `Intro ${qt(cfg.title)}`, focus: { k: Math.round(F * (cfg.title_start + 1)), lon: 0, lat: cfg.title_el || 0 } };
    }
    case 'outro': {
      const cfg = { ...TITLE_DEFAULTS.outro, ...(P.titles?.outro || {}) }; if (op.credits) cfg.credits = String(op.credits).slice(0, 2000); if (op.final != null) cfg.final = String(op.final).slice(0, 40);
      if (P.quick) P.quick.credits = cfg.credits; await buildTitles('outro', cfg, { quiet: true }); rebuildTimeline(); const c = S.tl.clips.find((x) => x.id === 'outro'); return { label: 'Créditos', focus: c ? { k: c.off + Math.round(c.L * 0.5), lon: 0, lat: 0 } : null };
    }
    case 'text': {
      const map = { title: 0, subtitle: 1, hud: 2, alert: 3, label: 4, typewriter: 5 }; const st = TEXT_STYLES[map[op.style] ?? 0];
      const props = { ...JSON.parse(JSON.stringify(st[1])), text: String(op.text || '').slice(0, 200) || 'Texto' };
      if ((op.style || 'title') === 'title') { props.color = B.colors.primary; props.family = FONTS[B.font]; } else if (op.style === 'subtitle') props.family = FONTS[B.font_body];
      if (hexOk(op.color)) props.color = op.color;
      const { L, focus } = aiPlace('text', { size_deg: st[2], props }, op, { dur: 4, stick: 'view' }); if (op.size == null) L.size_deg = clamp(textWidthDeg(props, (op.style || 'title') === 'title' ? 3 : 2.2), 8, 60);
      return { label: `Texto ${qt(props.text)}`, focus };
    }
    case 'text3d': {
      const st = TEXT3D_STYLES[op.style === 'chrome' ? 1 : 0]; const props = { ...JSON.parse(JSON.stringify(st[1])), text: String(op.text || '').slice(0, 60) || 'SGX' };
      if (hexOk(op.color)) props.color = op.color; else if (op.style !== 'chrome') props.color = B.colors.primary;
      const { focus } = aiPlace('text3d', { size_deg: st[2], props }, op, { dur: 4, stick: 'view' }); return { label: `Texto 3D ${qt(props.text)}`, focus };
    }
    case 'graphic': {
      const kind = GFX_DEFAULTS[op.kind] ? op.kind : 'tag'; const d = GFX_DEFAULTS[kind];
      const props = { kind, title: String(op.title ?? d.title).slice(0, 60), subtitle: String(op.subtitle ?? (kind === 'pin' ? '' : d.subtitle)).slice(0, 60), color: hexOk(op.color) || B.colors.primary, color2: B.colors.secondary, font: FONTS[B.font], font_body: FONTS[B.font_body], anim_frames: 18 };
      const { focus } = aiPlace('graphic', { size_deg: d.size_deg, fade_in: 0, fade_out: 0, props }, op, { dur: kind === 'countdown' ? 5 : 4, stick: kind === 'pin' || kind === 'callout' ? 'scene' : 'view' });
      return { label: `${GFX_KINDS[kind].split(' ')[0]} ${qt(props.title)}`, focus };
    }
    case 'hotspot': {
      const action = XP_ACTIONS[op.action] ? op.action : 'info'; if (action === 'go' && !P.clips.some((c) => c.id === op.target)) throw new Error(`destino ${op.target} no existe`);
      const props = { action, title: String(op.title || { go: 'IR', info: 'INFO', link: 'VISITAR', next: 'SIGUIENTE' }[action]).slice(0, 40), text: String(op.text || '').slice(0, 1200), url: action === 'link' ? String(op.url || 'https://') : '', target: action === 'go' ? op.target : undefined, color: hexOk(op.color) || B.colors.primary, color2: B.colors.secondary, font: FONTS[B.font], anim_frames: 12 };
      const { focus } = aiPlace('hotspot', { size_deg: 12, fade_in: 0, fade_out: 0, props }, op, { dur: null, stick: 'scene' }); return { label: `Punto ${qt(props.title)}`, focus };
    }
    case 'look': {
      const props = { kind: 'color', exposure: clamp(+op.exposure || 0, -1, 1), contrast: clamp(+op.contrast || 1, 0.5, 1.6), saturation: clamp(op.saturation != null ? +op.saturation : 1, 0, 1.6), temperature: clamp(+op.temperature || 0, -1, 1), hue_deg: clamp(+op.hue_deg || 0, -30, 30) };
      if (!op.clip && op.t == null) {
        const L0 = (P.layers || []).find((l) => l.type === 'effect' && l.props?.kind === 'color' && !l.owner && (l.start ?? 0) <= 1 && (l.end ?? 1e9) >= total() - 1);
        if (L0) { L0.props = { ...L0.props, ...props }; return { label: 'Color de toda la película' }; }
        const L = makeLayer('effect', { props, fade_in: 0, fade_out: 0 }, { frame: 0 }); L.start = 0; L.end = total(); P.layers.push(L); return { label: 'Color de toda la película' };
      }
      aiPlace('effect', { props }, op, { dur: null }); return { label: 'Color' };
    }
    case 'effect': {
      if (!EFFECTS[op.kind] || op.kind === 'lut' || op.kind === 'color') throw new Error(`efecto ${op.kind} no existe`);
      const props = { kind: op.kind }; for (const [k2, v] of Object.entries(op)) if (!['op', 'kind', 'clip', 'at', 't', 'dur'].includes(k2) && (Number.isFinite(+v) || hexOk(v) || ['half', 'quad'].includes(v))) props[k2] = hexOk(v) || (['half', 'quad'].includes(v) ? v : +v);
      if (!op.clip && op.t == null) { const L = makeLayer('effect', { props, fade_in: 0, fade_out: 0 }, { frame: 0 }); L.start = 0; L.end = total(); P.layers.push(L); }
      else aiPlace('effect', { props }, op, { dur: op.kind === 'flash' ? 0.4 : null });
      return { label: `Efecto ${EFFECTS[op.kind].label}` };
    }
    case 'particles': {
      const preset = PARTICLE_PRESETS.includes(op.preset) ? op.preset : 'sparkles';
      const props = { preset, count: clamp(+op.count || 600, 50, 3000), size: 0.1, coverage: 'sphere' };
      if (!op.clip && op.t == null) { const L = makeLayer('particles', { props }, { frame: 0 }); L.start = 0; L.end = total(); P.layers.push(L); } else aiPlace('particles', { props }, op, { dur: null });
      return { label: `Partículas ${PARTICLE_LABEL[preset] || preset}` };
    }
    case 'model': {
      const it = SGX_PACK.find((x) => x.id === op.asset); if (!it) throw new Error(`asset ${op.asset} no existe`);
      const props = { path: it.file, pack: it.id, anim_in: 'pop', anim_frames: 14, ...(it.props ? JSON.parse(JSON.stringify(it.props)) : {}) }; if (hexOk(op.color)) props.tint = op.color;
      const { focus } = aiPlace('model', { size_deg: it.size_deg || 22, props }, op, { dur: 4, stick: 'scene' }); return { label: `3D ${it.name}`, focus };
    }
    case 'image': {
      const path = await aiRefPath(op.ref); const { focus } = aiPlace('image', { size_deg: 22, props: { path } }, op, { dur: 4, stick: 'scene' }); return { label: `Imagen ${op.ref}`, focus };
    }
    case 'nadir': {
      const N = nadirCfg(); N.on = op.on !== false;
      if (N.on && !N._set) { N.bg = B.colors.dark || '#050505'; N.ring = B.colors.primary; N._set = 1; }
      if (op.logo === 'kit' && S.project.kit?.logo) N.logo = B.logo; else if (op.logo === 'sgx') N.logo = 'brand/sgx-icon-y.png'; else if (/^img\d+$/.test(op.logo || '')) N.logo = await aiRefPath(op.logo); else if (N.on && S.project.kit?.logo && !op.logo) N.logo = B.logo;
      if (op.text != null) N.text = String(op.text).slice(0, 40);
      return { label: N.on ? 'Parche de nadir' : 'Sin parche de nadir', focus: N.on ? { k: Math.round(S.k), lon: 0, lat: -85 } : null };
    }
    case 'reframe': {
      const R = (P.reframe = { ...REFRAME_DEFAULTS, ...(P.reframe || {}) }); if (FLAT_FORMATS[op.format]) R.format = op.format; if (REFRAME_MODES[op.mode]) R.mode = op.mode;
      const keys = (Array.isArray(op.keys) ? op.keys : []).slice(0, 80).map((x) => ({ k: aiFrame(x, 0), lon: aiLL(x)[0], lat: aiLL(x)[1], fov: Number.isFinite(+x.fov) ? +x.fov : null })).sort((a, b) => a.k - b.k);
      const fp = R.mode === 'normal' ? 'fov' : 'pfov'; const lim = R.mode === 'normal' ? [15, 130] : [90, 330];
      if (keys.length === 1) { delete R.keys; R.lon = keys[0].lon; R.lat = keys[0].lat; if (keys[0].fov != null) R[R.mode === 'normal' ? 'fov' : 'planet_fov'] = clamp(keys[0].fov, ...lim); }
      else if (keys.length > 1) { R.keys = { lon: keys.map((x) => ({ f: x.k, v: x.lon, e: 'smooth' })), lat: keys.map((x) => ({ f: x.k, v: x.lat, e: 'smooth' })) }; const fk = keys.filter((x) => x.fov != null); if (fk.length) R.keys[fp] = fk.map((x) => ({ f: x.k, v: clamp(x.fov, ...lim), e: 'smooth' })); }
      return { label: `Encuadre ${FLAT_FORMATS[R.format]?.short || '16:9'}${R.mode !== 'normal' ? ' · ' + REFRAME_MODES[R.mode] : ''}${keys.length > 1 ? ` · ${keys.length} claves` : ''}` };
    }
    case 'edit': {
      const L = (P.layers || []).find((l) => l.id === op.id); if (!L) throw new Error(`no existe la capa ${op.id}`); const Pp = L.props || (L.props = {});
      if (op.text != null) Pp.text = String(op.text).slice(0, 200); if (op.title != null) Pp.title = String(op.title).slice(0, 60); if (op.subtitle != null) Pp.subtitle = String(op.subtitle).slice(0, 60);
      if (hexOk(op.color)) Pp.color = op.color; if (op.size != null && Number.isFinite(+op.size)) L.size_deg = clamp(+op.size, 4, 120);
      if (op.clip || op.t != null) { const len = (L.end ?? total()) - (L.start ?? 0); const k = aiFrame(op); L.start = k; L.end = op.dur != null ? aiEnd(op, k, 4) : clamp(k + len, k + 1, total()); }
      else if (op.dur != null && Number.isFinite(+op.dur)) L.end = clamp((L.start ?? 0) + Math.round(+op.dur * F), (L.start ?? 0) + 1, total());
      if (op.lon != null || op.lat != null) { const [lo0, la0] = (() => { const d = S.os?.anchorDir(L, L.start ?? 0); return d ? dirToLonlat(d) : [L.anchor?.lon_deg ?? 0, L.anchor?.lat_deg ?? 0]; })(); aiSetDir(L, op.lon != null ? aiLL(op)[0] : lo0, op.lat != null ? aiLL(op)[1] : la0); }
      return { label: `Editado ${qt(Pp.text || Pp.title || layerName(L))}`, focus: { k: Math.min((L.end ?? total()) - 1, (L.start ?? 0) + Math.round(F * 0.8)), lon: op.lon != null ? aiLL(op)[0] : undefined, lat: op.lat != null ? aiLL(op)[1] : undefined } };
    }
    case 'remove': {
      const L = (P.layers || []).find((l) => l.id === op.id); if (!L) throw new Error(`no existe la capa ${op.id}`); P.layers = P.layers.filter((l) => l !== L); return { label: `Quitado ${qt(L.props?.text || L.props?.title || layerName(L))}` };
    }
    case 'note_done': {
      const R = (P.reviews || []).find((x) => x.review_id === op.review); const n = R?.notes?.find((x) => x.id === op.note); if (!n) throw new Error('nota no encontrada'); n.done = true; return { label: 'Nota resuelta ✓' };
    }
    case 'occlude': {                                     // real people / objects of the video in front of (or behind) a layer
      const L = (P.layers || []).find((l) => l.id === op.id); if (!L) throw new Error(`no existe la capa ${op.id}`); const Pp = L.props || (L.props = {});
      if (op.mode === 'on' || op.mode === true) Pp.occlude = true; else if (op.mode === 'off' || op.mode === false) Pp.occlude = false; else if (op.mode === 'auto') delete Pp.occlude;
      if (op.dist != null && Number.isFinite(+op.dist)) Pp.occ_dist_m = clamp(+op.dist, 0, 30);
      return { label: `${layerOccluded(L) ? 'Gente delante de' : 'Siempre encima:'} ${qt(Pp.text || Pp.title || layerName(L))}` };
    }
    case 'people': {                                      // detect the people of a clip (runs after the plan, in the background)
      const c = aiClip(op.clip); if (isTitleClip(c.cfg)) throw new Error('ese clip no es un video');
      (S.aiPeople = S.aiPeople || new Set()).add(c.id); return { label: `Detectar gente en ${qt(sceneName(c))}` };
    }
    case 'app': {                                         // app processes (analysis, proxies, RIFE, render, save): run after the plan
      const A = String(op.action || ''); if (!['analyze', 'proxy', 'prepare60', 'render', 'save'].includes(A)) throw new Error(`acción ${A} desconocida`);
      if (op.clip) aiClip(op.clip); (S.aiApp = S.aiApp || []).push(op);
      return { label: { analyze: 'Estabilizar', proxy: 'Proxy', prepare60: 'Preparar a 60 fps (RIFE)', render: 'Render final en el nodo', save: 'Guardar' }[A] + (op.clip ? ` ${qt(sceneName(aiClip(op.clip)))}` : '') + (op.preset ? ` · ${op.preset}` : '') };
    }
    case 'go': { const k = aiFrame(op); return { label: null, focus: { k, lon: op.lon != null ? aiLL(op)[0] : undefined, lat: op.lat != null ? aiLL(op)[1] : undefined } }; }
    default: throw new Error('operación desconocida');
  }
}

// ---------------------------------------------------------------------------------------------- people & objects in front (occlusion.js)
// Like FOOH Lab: the real people (and objects you cut out) of the video pass in front of the layers pinned to the scene.
// Pixels live in MATTES (one store per video); the settings (on/off, objects, distances) live in the project, so they undo.
const MATTES = {};
const OCCV = { slots: [new MatteTex(), new MatteTex()], busy: null, mask: null };
const ML_BASE = PACK_BASE + 'ml/people/';
if (!STANDALONE && !window.TFJS_LOCAL) window.TFJS_LOCAL = '/web/vendor/tf.min.js';
const occCfgW = () => S.project.occlusion || (S.project.occlusion = { on: true, cam_h: 1.6, rate: 6, media: {} });
const occMediaW = (key) => { const O = occCfgW(); O.media = O.media || {}; return O.media[key] || (O.media[key] = { people: true, objects: [] }); };
const occSettingsOf = (key) => S.project.occlusion?.media?.[key] || { people: true, objects: [] };
const occStoreOf = (key) => MATTES[key];
const occAny = () => Object.keys(MATTES).some((k) => storeHas(MATTES[k]) && S.project.clips.some((c) => c.analysis === k));
const occOn = () => S.project.occlusion?.on !== false && occAny();
const exportMp4 = (o) => exportMp4Base({ occlusion: { storeOf: occStoreOf, settingsOf: occSettingsOf, on: occOn() }, ...o, titleCanvas: (bg) => titleCanvas(bg, { max: 8192 }) });
function occPreview(k) {
  if (!S.os) return;
  setOcclusion(S.os.occ, activeAt(S.tl, k), transitionAt(S.tl, k), k, occStoreOf, occSettingsOf, OCCV.slots, occOn());
  const want = !!S.occView && occAny();                                     // "Ver máscara": cyan where the video covers the layers
  if (want && S.os._mask?.parent !== S.os.scene) { S.os._mask = S.os._mask || maskViewMesh(S.os.occ); S.os.scene.add(S.os._mask); }
  else if (!want && S.os._mask?.parent) S.os.scene.remove(S.os._mask);
}
function occSaved(key) { const st = MATTES[key]; if (st) st.saveRev = null; markDirty(); }
const camMoves = (an, f0, f1) => { let mx = 0; const q0 = an.quat[f0]; for (let f = f0; f < f1; f += 5) { const q = an.quat[f]; const d = Math.abs(q0[0] * q[0] + q0[1] * q[1] + q0[2] * q[2] + q0[3] * q[3]); mx = Math.max(mx, 2 * Math.acos(Math.min(1, d)) * R2D); } return mx > 4; };
function occBusyStart(key, kind, label) {
  const ctrl = new AbortController(); const t = toast(label, { kind: 'busy', sticky: true, action: { label: 'Cancelar', fn: () => ctrl.abort() } });
  OCCV.busy = { key, kind, ctrl, msg: '', t }; renderSide(); return OCCV.busy;
}
function occBusyMsg(label, x, msg) { const B = OCCV.busy; if (!B) return; B.msg = `${Math.round(x * 100)}% · ${msg}`; B.t.set(`${label} · ${B.msg}`, 'busy', true); const a = document.querySelector('#side .occ-busy .sgx-alert__msg'); if (a) a.textContent = B.msg; }
async function occDetect(clipId, o = {}) {
  const C = clipCfg(clipId); if (!C || isTitleClip(C)) { toast('Elige un clip de video', { kind: 'err' }); return; }
  const m = mediaOf(C);
  if (OCCV.busy) { toast('Ya hay una detección en marcha: espera o cancélala.', { kind: 'err' }); return; }
  if (m.missing || (!m.file && !m.blob && !m.url)) { toast(`Falta ${short(m.name, 20)}: vincúlalo para detectar la gente.`, { kind: 'err' }); return; }
  if (ANALYZING[m.key]) { toast('Esperando a que termine de estabilizarse…', { ms: 3000 }); await analysisChain; }
  if (S.playing) pause();
  const O = occCfgW(); O.on = true; const B = occBusyStart(m.key, 'people', `Detectando gente en ${short(m.name, 18)}`);
  try {
    const n = m.an.quat.length; const st = MATTES[m.key] || newStore();
    await detectPeople({ media: m, an: m.an, f0: C.in ?? 0, f1: C.out ?? n, rate: O.rate || 6, camH: O.cam_h || 1.6, base: ML_BASE, st, signal: B.ctrl.signal, onProgress: (x, msg) => occBusyMsg('Detectando gente', x, msg) });
    MATTES[m.key] = st; occMediaW(m.key).people = true; occSaved(m.key);
    const tagged = S.project.layers.filter((L) => layerOccluded(L)).length;
    B.t.set(st.count ? `Listo: hasta ${st.count} persona${st.count === 1 ? '' : 's'} por cuadro. ${tagged ? `Pasan por delante de ${tagged} capa(s) pegadas a la escena.` : 'Pasan por delante de las capas pegadas a la escena (pines, modelos 3D…).'}` : 'No encontré gente en este clip.', st.count ? 'ok' : '');
    if (st.count && !o.quiet) { S.occView = true; setTimeout(() => { S.occView = false; draw(); }, 2500); }
  } catch (e) { B.t.set(e.name === 'AbortError' ? 'Detección cancelada' : 'No se pudo detectar la gente: ' + (e.message || e), e.name === 'AbortError' ? '' : 'err'); console.warn('people', e); }
  finally { OCCV.busy = null; renderSide(); draw(); }
}
// ✂ cut an object out: drag a box around it in the viewer
function occCutStart(clipId) {
  const c = S.tl.clips.find((x) => x.id === clipId); if (!c || isTitleClip(c.cfg)) return;
  if (OCCV.busy) { toast('Ya hay una detección en marcha.', { kind: 'err' }); return; }
  if (S.playing) pause(); if (S.flat) { S.flat = false; $('#bFlat')?.classList.remove('is-active'); } if (S.rf.on) toggleReframe(false);
  const k = Math.round(S.k); if (k < c.off || k >= c.off + c.L) seek(c.off + Math.round(c.L / 2));
  S.occCut = { clip: clipId, r: null }; document.documentElement.classList.add('occcut');
  S.occCut.t = toast(TOUCH ? 'Arrastra el dedo para encerrar el objeto (una columna, un árbol, un carro…)' : 'Arrastra un recuadro alrededor del objeto (una columna, un árbol, un carro…)', { sticky: true, action: { label: 'Salir', fn: () => occCutEnd(true) } });
  drawOccCut();
}
function occCutEnd(closeToast) { if (!S.occCut) return; if (closeToast !== false) S.occCut.t?.close(); S.occCut = null; document.documentElement.classList.remove('occcut'); drawOccCut(); }
function drawOccCut() {
  const c = $('#occCv'); if (!c) return; const r = S.occCut?.r; c.hidden = !S.occCut; if (!S.occCut) return;
  const dpr = Math.min(devicePixelRatio, 2); if (c.width !== Math.round(VW * dpr) || c.height !== Math.round(VH * dpr)) { c.width = Math.round(VW * dpr); c.height = Math.round(VH * dpr); }
  const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, VW, VH);
  if (!r) return; const x = Math.min(r[0], r[2]), y = Math.min(r[1], r[3]), w = Math.abs(r[2] - r[0]), h = Math.abs(r[3] - r[1]);
  g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(0, 0, VW, y); g.fillRect(0, y + h, VW, VH - y - h); g.fillRect(0, y, x, h); g.fillRect(x + w, y, VW - x - w, h);
  g.strokeStyle = '#00ddff'; g.lineWidth = 2; g.setLineDash([6, 4]); g.strokeRect(x, y, w, h); g.setLineDash([]);
}
async function occCutFinish() {
  const cut = S.occCut; const r = cut.r; occCutEnd(); if (!r || Math.abs(r[2] - r[0]) < 8 || Math.abs(r[3] - r[1]) < 8) { toast('El recuadro es muy pequeño', { kind: 'err' }); return; }
  const c = S.tl.clips.find((x) => x.id === cut.clip); const k = clamp(Math.round(S.k), c.off, c.off + c.L - 1); const f = clamp(Math.round(srcF(c, k)), 0, c.plan.n - 1);
  const R0 = cv.getBoundingClientRect(); const nd = (x, y) => [x / R0.width * 2 - 1, -(y / R0.height * 2 - 1)]; const x0 = Math.min(r[0], r[2]), x1 = Math.max(r[0], r[2]), y0 = Math.min(r[1], r[3]), y1 = Math.max(r[1], r[3]);
  const pts = [[x0, y0], [x1, y0], [x0, y1], [x1, y1], [(x0 + x1) / 2, y0], [(x0 + x1) / 2, y1], [x0, (y0 + y1) / 2], [x1, (y0 + y1) / 2]];
  const corners = pts.map(([x, y]) => c.plan.outputToCam(f, pickDir(...nd(x, y))));
  const m = mediaOf(c.cfg); const M = occMediaW(m.key); const id = (() => { let i = 1; const ids = new Set(Object.values(S.project.occlusion?.media || {}).flatMap((x) => (x.objects || []).map((o) => o.id))); while (ids.has('ob' + i)) i++; return 'ob' + i; })();
  const track = camMoves(m.an, c.cfg.in ?? 0, c.cfg.out ?? m.an.quat.length);
  await occRunCut(c.cfg, { id, name: 'Objeto ' + id.slice(2), on: true, dist_m: 0, track, f, corners: corners.map((d) => d.map((v) => +v.toFixed(5))) }, true);
}
async function occRunCut(cfg, ob, isNew) {
  const m = mediaOf(cfg); if (m.missing || (!m.file && !m.blob && !m.url)) { toast(`Falta ${short(m.name, 20)}: vincúlalo primero.`, { kind: 'err' }); return; }
  const B = occBusyStart(m.key, 'obj', ob.track ? 'Recortando y siguiendo el objeto' : 'Recortando el objeto');
  try {
    const st = MATTES[m.key] || newStore(); const n = m.an.quat.length;
    const r = await cutObject({ media: m, an: m.an, f: ob.f, corners: ob.corners, id: ob.id, base: ML_BASE, st, track: !!ob.track, f0: cfg.in ?? 0, f1: cfg.out ?? n, rate: occCfgW().rate || 6, signal: B.ctrl.signal, onProgress: (x, msg) => occBusyMsg('Objeto', x, msg) });
    MATTES[m.key] = st; pushUndo(true); occCfgW().on = true; const M = occMediaW(m.key);
    if (isNew) M.objects.push(ob); else { const o0 = M.objects.find((x) => x.id === ob.id); if (o0) Object.assign(o0, ob); }
    occSaved(m.key); S.occView = true; setTimeout(() => { S.occView = false; draw(); }, 2500);
    B.t.set(`${ob.name}: ${ob.track ? `seguido en ${r.n} cuadros` : 'fijo (cámara quieta)'}. Pasa por delante de tus capas en la escena.`, 'ok');
  } catch (e) { B.t.set(e.name === 'AbortError' ? 'Recorte cancelado' : 'No se pudo recortar: ' + (e.message || e), e.name === 'AbortError' ? '' : 'err'); console.warn('cut', e); }
  finally { OCCV.busy = null; renderSide(); draw(); }
}
function occClipSection(C) {
  const m = mediaOf(C); const st = MATTES[m.key]; const O = S.project.occlusion || {}; const M = O.media?.[m.key] || { people: true, objects: [] }; const k = [];
  k.push(hintBox('Como en FOOH Lab: la gente y los objetos reales del video pasan por delante de tus pines, modelos 3D y textos pegados a la escena.'));
  const B = OCCV.busy;
  if (B && B.key === m.key) k.push(el('div', { class: 'occ-busy' }, alertBox(B.kind === 'obj' ? 'recortando' : 'detectando', B.msg || 'cargando…', btn('Cancelar', () => B.ctrl.abort(), 'dng'))));
  const np = st ? st.people.size : 0;
  k.push(el('div', { class: 'sgx-readout' }, np ? `Gente: hasta ${st.count} por cuadro · ${np} cuadros` : 'Gente: sin detectar'));
  if (np) k.push(field('Gente delante', chk(occMediaW(m.key), 'people', { def: true })));
  k.push(field('Detalle', seg(occCfgW(), 'rate', [[3, 'Rápido'], [6, 'Normal'], [12, 'Fino']], { def: 6 })));
  k.push(rng('Altura cámara', occCfgW(), 'cam_h', 0.5, 4, 0.05, { def: 1.6, dp: 2, unit: ' m' }));
  k.push(chips(btn(np ? '↻ Volver a detectar' : '👤 Detectar gente', () => occDetect(C.id), 'sgx-btn--ground', 'Busca y recorta a la gente de este clip (se calcula aquí, en tu navegador)'),
    np ? btn('Quitar', () => { st.people.clear(); st.peopleKeys = []; st.count = 0; st.rev++; occSaved(m.key); renderSide(); draw(); }, 'sgx-btn--quiet', 'Olvidar la gente detectada') : null));
  for (const ob of M.objects || []) {
    k.push(el('div', { class: 'occ-ob' }, el('b', {}, ob.name), el('span', { class: 'badge' }, ob.track ? 'sigue' : 'fijo'), st?.objects[ob.id] ? null : el('span', { class: 'badge warn' }, 'sin datos'),
      el('label', { class: 'occ-on', title: 'Activo' }, chk(ob, 'on', { def: true })),
      btn('✕', () => { pushUndo(true); M.objects = M.objects.filter((x) => x !== ob); if (st) { delete st.objects[ob.id]; st.rev++; } occSaved(m.key); renderSide(); draw(); }, 'dng', 'Quitar este objeto')));
    k.push(rng('Distancia', ob, 'dist_m', 0, 30, 0.5, { def: 0, dp: 1, unit: ' m' }));
    k.push(chips(btn(ob.track ? 'Hacerlo fijo' : 'Seguirlo en el clip', () => occRunCut(C, { ...ob, track: !ob.track }, false), 'sgx-btn--quiet', ob.track ? 'Un solo recorte para todo el clip (cámara en trípode)' : 'Recalcular el recorte cuadro a cuadro (cámara en movimiento)')));
  }
  k.push(chips(btn('✂ Recortar objeto…', () => occCutStart(C.id), '', 'Arrastra un recuadro alrededor de una columna, un árbol, un carro… y pasará por delante de tus capas')));
  if (occAny()) k.push(field('Ver máscara', (() => { const i = el('input', { type: 'checkbox' }); i.checked = !!S.occView; i.onchange = () => { S.occView = i.checked; draw(); }; return i; })()), field('Activado', chk(occCfgW(), 'on', { def: true })));
  return k;
}
function occLayerSection(L) {
  const P = L.props || (L.props = {}); const cur = P.occlude === true ? 'on' : P.occlude === false ? 'off' : 'auto';
  const k = [field('Gente y objetos', el('div', { class: 'segm' }, [['auto', 'Auto'], ['on', 'Delante'], ['off', 'Detrás']].map(([v, t]) => el('button', { class: v === cur ? 'on' : '', title: v === 'on' ? 'La gente del video pasa por delante de esta capa' : v === 'off' ? 'Esta capa queda siempre encima del video' : 'Según cómo se mueve la capa', onclick: () => { pushUndo(true); if (v === 'auto') delete P.occlude; else P.occlude = v === 'on'; markDirty(); renderSide(); draw(); } }, t))))];
  const on = layerOccluded(L);
  k.push(el('div', { class: 'mut' }, cur === 'auto' ? (on ? 'Auto: está pegada a la escena, así que la gente real pasa por delante.' : 'Auto: está fija a la salida (como un título), así que queda encima.') : on ? 'La gente y los objetos recortados del video pasan por delante.' : 'Siempre encima del video.'));
  if (on) k.push(rng('Distancia', P, 'occ_dist_m', 0, 30, 0.5, { def: 0, dp: 1, unit: ' m' }), el('div', { class: 'mut' }, (+P.occ_dist_m || 0) > 0 ? `Solo lo que está a menos de ${(+P.occ_dist_m).toFixed(1)} m de la cámara pasa por delante.` : '0 = lejos: toda la gente pasa por delante.'));
  if (!occAny()) k.push(chips(btn('👤 Detectar gente', () => { const c = activeClipAt(Math.round(S.k)); if (c && !isTitleClip(c.cfg)) occDetect(c.id); else toast('Pon el cursor sobre un clip de video', { kind: 'err' }); }, 'sgx-btn--ground', 'Busca la gente del clip bajo el cursor')));
  return k;
}
// persistence: cloud / this browser (packed text blobs), or the local server (uploaded file)
async function occCloudSave(api, C) {
  C.mattes = C.mattes || {};
  for (const [key, st] of Object.entries(MATTES)) {
    if (!S.project.clips.some((c) => c.analysis === key)) continue;
    if (!storeHas(st)) { delete C.mattes[key]; continue; }
    if (C.mattes[key]?.rev === st.rev) continue;
    const r = await api.upload(await packStore(st), 'text/plain'); C.mattes[key] = { id: r.id, rev: st.rev };
  }
  return C.mattes;
}
async function occCloudLoad(api, doc) {
  for (const k of Object.keys(MATTES)) delete MATTES[k];
  for (const [key, ref] of Object.entries(doc.mattes || {})) { try { const st = await unpackStore(await (await fetch(await api.url(ref.id))).text()); st.rev = ref.rev || 1; MATTES[key] = st; } catch (e) { console.warn('mattes', key, e); } }
}
async function occServerSave() {
  const O = S.project.occlusion; if (!O) return;
  O.files = O.files || {};
  for (const [key, st] of Object.entries(MATTES)) {
    if (!storeHas(st) || O.files[key]?.rev === st.rev) continue;
    const name = 'mattes_' + baseName(key).replace(/[^\w.\-]/g, '_') + '.txt';
    const r = await fetch('/api/upload?name=' + encodeURIComponent(name), { method: 'POST', body: await packStore(st) }); if (!r.ok) continue;
    O.files[key] = { path: (await r.json()).path, rev: st.rev };
  }
}
async function occServerLoad() {
  for (const [key, ref] of Object.entries(S.project.occlusion?.files || {})) { try { const st = await unpackStore(await (await fetch('/project/' + ref.path)).text()); st.rev = ref.rev || 1; MATTES[key] = st; } catch (e) { console.warn('mattes', key, e); } }
}

// camera motion out to Blender / 3D apps (rotation per frame; see camexport.js)
function camExportSection(rangeOf) {
  const o = { which: 'film' };
  const name = () => (S.cloud?.name || 'sgx360').replace(/[^\w\-]+/g, '_');
  const go = (fmt) => {
    const [a, b, w] = rangeOf(); const tr = cameraTrack(S.tl, o.which, fmt === 'glb' ? 'gltf' : 'blender', a, b);
    const label = o.which === 'film' ? 'Film camera (stabilized + recorded camera)' : 'Original camera (as filmed)';
    const nm = `${name()}_${o.which === 'film' ? 'camara' : 'camara_original'}`;
    if (fmt === 'py') saveBlob(new Blob([blenderScript(tr, { name: 'SGX360_' + (o.which === 'film' ? 'Cam' : 'CamOriginal'), label, width: w })], { type: 'text/x-python' }), nm + '.py');
    else saveBlob(cameraGlb(tr, { name: 'SGX360_' + (o.which === 'film' ? 'Cam' : 'CamOriginal') }), nm + '.glb');
    toast(`Cámara exportada · ${tr.frames} frames`, { kind: 'ok' });
  };
  return sec('Cámara → Blender / 3D', [
    field('Cámara', (() => { const g = el('div', { class: 'segm' }); for (const [v, t] of [['film', 'Del film'], ['original', 'Original']]) g.append(el('button', { class: v === o.which ? 'on' : '', onclick: (e) => { o.which = v; g.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === e.currentTarget)); } }, t)); return g; })()),
    el('div', { class: 'mut' }, 'Del film: estabilización + lo que grabaste con ⏺ Cámara. Original: el movimiento real de la cámara 360. Solo rotación, cuadro a cuadro, del rango elegido.'),
    chips(btn('Blender (.py)', () => go('py'), 'sgx-btn--ground', 'Script: Blender › Scripting › Abrir › Ejecutar'), btn('glTF (.glb)', () => go('glb'), '', 'Cámara animada: Blender, Unity, Unreal, three.js'))], false);
}

// ---------------------------------------------------------------------------------------------- projects in the cloud
async function cloudInit() {
  S.cloudApi = (await initCloud().catch(() => null)) || (await initLocal().catch(() => null));   // claude.ai cloud, else this browser
  renderCloudBtn();
  if (!S.cloudApi) return;
  try { const list = await S.cloudApi.list(); S.cloudList = list; } catch (e) { S.cloudList = []; }
  renderCloudBtn();
}
function renderCloudBtn() {
  const b = $('#bCloud'); if (!b) return;
  const c = S.cloud; const st = S.cloudState || '';
  const nm = c?.name || (S.cloudApi ? 'Sin guardar' : 'Proyectos'); const stT = { saving: 'guardando…', saved: 'guardado', pending: 'cambios', error: 'error' }[st] || '';
  b.innerHTML = ''; b.title = `${nm}${stT ? ' · ' + stT : ''} — mis proyectos`;
  b.append(el('span', { class: 'sgx-led ' + (st === 'error' ? 'sgx-led--alert' : st === 'saving' || st === 'pending' ? 'sgx-led--off' : '') }), el('span', { class: 'ci' }, '☁'), el('span', { class: 'cn' }, nm), ...(st === 'saved' ? [el('span', { class: 'cs' }, '✓')] : st === 'saving' ? [el('span', { class: 'cs' }, '…')] : []));
}
let cloudT = null;
function cloudDirty() {
  if (!S.cloudApi) return;
  if (!S.cloud) S.cloud = { id: newProjectId(), name: S.project.name || (Object.values(S.media).some((m) => m.demo) ? 'Demo SGX360' : 'Proyecto sin título'), files: {}, analyses: {}, videos: {} };
  S.cloudState = 'pending'; renderCloudBtn(); clearTimeout(cloudT); cloudT = setTimeout(cloudSave, 2500);
}
let cloudBusy = null;
async function cloudSave() {
  const api = S.cloudApi; if (!api || !S.cloud) return;
  if (cloudBusy) { await cloudBusy; }
  cloudBusy = (async () => {
    const C = S.cloud; S.cloudState = 'saving'; renderCloudBtn();
    try {
      // images and .glb models the project uses (models travel as base64 text: the store takes images, video and text)
      const used = new Set([...(S.project.layers || []).flatMap((l) => [l.props?.path, l.props?.video, l.props?.sprite]), ...S.project.timeline.flatMap((x) => [x.transition?.params?.path, x.transition?.params?.image]), ...S.project.clips.map((c) => c.background?.image)].filter(Boolean));
      for (const a of S.assets) if (a.file && !C.files[a.path] && used.has(a.path)) {
        const ext = (a.name.split('.').pop() || '').toLowerCase();
        if (/^(mp4|webm|mov|m4v)$/.test(ext)) {
          if (a.file.size > api.maxVideo) continue;                     // too big for the store: re-linked by name on open
          C.files[a.path] = { id: (await api.upload(a.file, ext === 'webm' ? 'video/webm' : ext === 'mov' ? 'video/quicktime' : 'video/mp4')).id, name: a.name, kind: 'video' };
        } else if (ext === 'cube') {
          C.files[a.path] = { id: (await api.upload(a.file, 'text/plain')).id, name: a.name, kind: 'lut' };
        } else if (ext === 'glb' || ext === 'gltf' || AUDIO_MIME[ext]) {
          const b64 = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.onerror = () => rej(fr.error); fr.readAsDataURL(a.file); });
          if (b64.length > 20 * 1048576) continue;               // too big for the store: re-linked by name on open
          C.files[a.path] = { id: (await api.upload(new Blob([b64], { type: 'text/plain' }), 'text/plain')).id, enc: 'b64', mime: AUDIO_MIME[ext] || (ext === 'glb' ? 'model/gltf-binary' : 'model/gltf+json'), kind: AUDIO_MIME[ext] ? 'audio' : undefined, name: a.name };
        } else {
          const mime = a.file.type && /^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(a.file.type) ? a.file.type : ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml' }[ext] || 'image/png');
          C.files[a.path] = { id: (await api.upload(a.file, mime)).id, name: a.name };
        }
      }
      // analyses (camera paths + tracked points) and small videos
      for (const m of Object.values(S.media)) {
        if (!m.synthetic && m.an && (C.analyses[m.key]?.rev !== (m.anRev || 0))) {
          const r = await api.upload(new Blob([JSON.stringify(m.an)], { type: 'application/json' }), 'application/json'); C.analyses[m.key] = { id: r.id, rev: m.anRev || 0 };
        }
        if (C.videos[m.key]) { if (m.interp) C.videos[m.key].interp = 'rife60'; else delete C.videos[m.key].interp; }
        if (!C.videos[m.key] || (C.videos[m.key].synthetic && !m.synthetic) || (!C.videos[m.key].id && !C.videos[m.key].demo && (m.file || m.blob))) {
          const blob = m.file || m.blob; let id = C.videos[m.key]?.id || null;
          if (!m.demo && !id && blob && blob.size <= api.maxVideo && (api.kind === 'local' || /mp4|webm/i.test(blob.type || m.name))) { try { id = (await api.upload(blob, /webm/i.test(blob.type || m.name) ? 'video/webm' : 'video/mp4')).id; } catch (e) { id = null; } }
          C.videos[m.key] = { id, demo: !!m.demo, name: m.name, size: blob?.size || 0, synthetic: !!m.synthetic, an: m.an.source, ...(m.interp ? { interp: 'rife60' } : {}) };
        }
      }
      const body = { name: C.name, updatedAt: Date.now(), frames: total(), clips: S.project.clips.length, layers: (S.project.layers || []).length, project: JSON.stringify(cleanProject()), files: C.files, analyses: C.analyses, videos: C.videos, mattes: await occCloudSave(api, C) };
      if (body.project.length > 180000) { const r = await api.upload(new Blob([body.project], { type: 'application/json' }), 'application/json'); body.project = ''; body.projectAsset = r.id; }
      await api.put(C.id, body); S.cloudState = 'saved';
    } catch (e) { console.warn('cloud save', e); S.cloudState = 'error'; toast('No se pudo guardar en la nube: ' + (e.message || e.code) + '. Tus cambios siguen aquí; se reintentará con el próximo cambio.', { kind: 'err' }); }
    renderCloudBtn(); cloudBusy = null;
  })();
  return cloudBusy;
}
async function openCloudProject(id) {
  const api = S.cloudApi; const doc = await api.get(id); if (!doc) { toast('Ese proyecto ya no existe', { kind: 'err' }); return; }
  const t = toast(`Abriendo ${doc.name}…`, { kind: 'busy', sticky: true });
  try {
    const pj = JSON.parse(doc.project || await (await fetch(await api.url(doc.projectAsset))).text());
    const media = {};
    for (const [key, v] of Object.entries(doc.videos || {})) {
      const anRef = doc.analyses?.[key]; let an = null;
      if (anRef) an = await (await fetch(await api.url(anRef.id))).json().catch(() => null);
      const m = { key, name: v.name, an: an || syntheticAnalysis(v.name, { duration: (v.an?.frames || 30) / (v.an?.fps || 30), w: v.an?.width || 3840, h: v.an?.height || 1920 }), synthetic: !an, anRev: anRef?.rev || 0, interp: v.interp === 'rife60' };
      const live = Object.values(S.media).find((x) => x.name === v.name && (x.file || x.blob));      // already open here: reuse
      if (api.master && v.name) m.url = api.master(v.name);                                          // render node: the master on disk
      else if (v.demo && DEMO_MEDIA) Object.assign(m, { url: DEMO_MEDIA.url, blob: DEMO_MEDIA.blob, fallback: DEMO_MEDIA.fallback, demo: true });
      else if (live) Object.assign(m, { url: live.url, file: live.file, blob: live.blob });
      else if (v.id) { try { m.url = await api.url(v.id); } catch (e) { m.missing = true; } } else m.missing = true;
      media[key] = m;
    }
    for (const c of pj.clips) if (!isTitleClip(c) && !media[c.analysis]) media[c.analysis] = { key: c.analysis, name: baseName(c.source || c.analysis), an: syntheticAnalysis(c.analysis, { duration: 10, w: 3840, h: 1920 }), synthetic: true, missing: true };
    for (const [path, ref] of Object.entries(doc.files || {})) {
      const r = typeof ref === 'string' ? { id: ref } : ref; let url; try { url = await api.url(r.id); } catch (e) { continue; }
      if (r.enc === 'b64') { const b64 = await (await fetch(url)).text(); const bin = atob(b64.trim()); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); url = URL.createObjectURL(new Blob([u8], { type: r.mime || 'model/gltf-binary' })); }
      FILES[baseName(path)] = url;
      if (!S.assets.find((a) => a.path === path)) S.assets.push({ path, name: r.name || baseName(path), kind: r.kind === 'audio' ? 'audio' : r.kind === 'lut' ? 'lut' : r.enc === 'b64' ? 'model' : r.kind === 'video' ? 'video' : 'image', url, state: 'ok' });
    }
    Object.values(S.videos).forEach((v) => { try { v.pause(); } catch (e) { /* ignore */ } }); S.videos = {}; S.textures = {};
    await occCloudLoad(api, doc);
    S.media = media; S.project = pj; await ensureKitUrls(pj.kit); S.undo = []; S.sel = S.selClip = S.selTrans = null; S.k = 0;
    S.cloud = { id, name: doc.name, files: { ...(doc.files || {}) }, analyses: { ...(doc.analyses || {}) }, videos: { ...(doc.videos || {}) }, mattes: { ...(doc.mattes || {}) } }; S.cloudState = 'saved';
    await rebuildAll(); await seek(0); renderCloudBtn(); closeModal(); await runPendingPlan();
    const miss = Object.values(media).filter((m) => m.missing);
    t.set(miss.length ? `${doc.name} abierto. Faltan ${miss.length} video(s) que no caben en la nube: arrastra ${miss.map((m) => m.name).join(', ')} para re-vincularlos.` : `${doc.name} abierto`, miss.length ? '' : 'ok');
  } catch (e) { t.set('No se pudo abrir el proyecto: ' + e.message, 'err'); }
}
// a project prepared by Claude in the chat (sgx360-studio skill) carries its edit as a plan the app applies once, here
async function runPendingPlan() {
  const P = S.project?.pending_ai; if (!P || !Array.isArray(P.ops)) return; delete S.project.pending_ai;
  try {
    const r = await applyAIPlan(P, { noUndo: true }); S.undo = []; undoUI();
    toast(`${P.say ? P.say + ' ' : ''}(${r.done.length} paso${r.done.length === 1 ? '' : 's'}${r.errs.length ? `, ${r.errs.length} no se pudieron` : ''})`, { kind: r.errs.length ? '' : 'ok', ms: 9000 });
    if (r.errs.length) console.warn('plan', r.errs);
  } catch (e) { toast('No se pudo aplicar el plan: ' + (e.message || e), { kind: 'err' }); }
  markDirty();
}
async function projectsDialog() {
  const api = S.cloudApi;
  if (!api) { openModal('Proyectos', el('div', { class: 'mut' }, 'Este navegador no permite guardar proyectos. Descarga el project.json desde Exportar.')); return; }
  const local = api.kind === 'local';
  const listBox = el('div', {}, el('div', { class: 'mut' }, 'Cargando…'));
  const name = el('input', { type: 'text', id: 'cName', value: S.cloud?.name || 'Proyecto sin título' });
  name.onchange = () => { if (!S.cloud) cloudDirty(); S.cloud.name = name.value.trim() || 'Proyecto sin título'; renderCloudBtn(); cloudSave(); };
  const usage = el('div', { class: 'mut' });
  if (local && api.usage) api.usage().then((u) => { if (u?.quota) usage.textContent = `Espacio usado: ${(u.usage / 1073741824).toFixed(2)} de ${(u.quota / 1073741824).toFixed(0)} GB`; });
  openModal(local ? 'Mis proyectos · este navegador' : 'Mis proyectos en la nube', field('Nombre', name),
    el('div', { class: 'chips' }, btn('Guardar ahora', async () => { if (!S.cloud) cloudDirty(); clearTimeout(cloudT); await cloudSave(); render(); }, 'sgx-btn--ground'), btn('Nuevo proyecto…', () => newDialog())),
    el('div', { class: 'mut' }, local ? 'Se guarda solo en este navegador, con sus videos. Para otro equipo, exporta un paquete.' : 'Se guarda solo. Videos de más de 19 MB se vuelven a vincular por nombre.'),
    el('div', { class: 'chips' }, btn('Exportar paquete .zip', () => exportPackage(), '', 'Proyecto + análisis + imágenes + videos en un archivo'), btn('Importar paquete', async () => { const [f] = await pickFile('.zip,application/zip'); if (f) importPackage(f); })),
    usage, el('div', { class: 'h' }, 'Tus proyectos'), listBox);
  async function render() {
    let list = []; try { list = await api.list(); } catch (e) { listBox.textContent = 'No se pudo leer la lista: ' + (e.message || e.code); return; }
    listBox.innerHTML = '';
    if (!list.length) listBox.append(el('div', { class: 'empty' }, 'Aún no hay proyectos. Este se guarda con tu primer cambio.'));
    for (const p of list) {
      const del = btn('Borrar', null, 'dng', 'Eliminar este proyecto');
      del.onclick = async () => { if (del.dataset.armed) { await api.remove(p.id); if (S.cloud?.id === p.id) { S.cloud = null; S.cloudState = ''; renderCloudBtn(); } render(); } else { del.dataset.armed = '1'; del.textContent = '¿Borrar?'; setTimeout(() => { del.dataset.armed = ''; del.textContent = 'Borrar'; }, 3000); } };
      listBox.append(el('div', { class: 'projrow' + (S.cloud?.id === p.id ? ' on' : '') }, el('div', {}, el('b', {}, p.name || 'Sin título'), el('div', { class: 'mut' }, `${new Date(p.updatedAt || 0).toLocaleDateString()} · ${p.clips || 0} clips · ${((p.frames || 0) / 30).toFixed(0)} s`)),
        el('div', { class: 'chips' }, S.cloud?.id === p.id ? el('span', { class: 'badge ok' }, 'abierto') : btn('Abrir', () => openCloudProject(p.id)), del)));
    }
  }
  render();
}
async function blobOf(api, id) { return api.blob ? api.blob(id) : (await fetch(await api.url(id))).blob(); }
async function exportPackage() {                               // project + every file it uses, in one .zip
  const api = S.cloudApi; if (!api) return;
  if (!S.cloud) cloudDirty(); clearTimeout(cloudT); const t = toast('Preparando el paquete…', { kind: 'busy', sticky: true });
  try {
    await cloudSave(); const doc = await api.get(S.cloud.id); const files = [{ name: 'project.json', blob: new Blob([JSON.stringify({ format: 'sgx360-package', version: 1, doc }, null, 1)], { type: 'application/json' }) }];
    for (const id of new Set(blobIds(doc))) { const b = await blobOf(api, id).catch(() => null); if (b) files.push({ name: 'blobs/' + id, blob: b }); }
    const zip = await zipPack(files, (x) => t.set(`Preparando el paquete · ${Math.round(x * 100)}%`, 'busy', true));
    const name = (S.cloud.name || 'proyecto').replace(/[^\w\-]+/g, '_') + '.sgx360.zip';
    await saveBlob(zip, name); t.set(`${name} · ${(zip.size / 1048576).toFixed(1)} MB`, 'ok');
  } catch (e) { t.set('No se pudo exportar el paquete: ' + (e.message || e.code), 'err'); }
}
// the project for SGX Render Node: everything the Studio needs to draw the film (no videos: the node reads the masters)
async function renderPackage(preset, quality) {
  const api = S.cloudApi; if (!api) throw new Error('este navegador no puede guardar el proyecto');
  if (!S.cloud) cloudDirty(); clearTimeout(cloudT); await cloudSave(); const doc = await api.get(S.cloud.id);
  const vids = new Set(Object.values(doc.videos || {}).map((v) => v?.id).filter(Boolean));
  const files = [{ name: 'project.json', blob: new Blob([JSON.stringify({ format: 'sgx360-package', version: 1, doc }, null, 1)], { type: 'application/json' }) }];
  let roots = []; try { roots = JSON.parse(localStorage.getItem('sgx360.node.roots') || '[]'); } catch (e) { /* none */ }
  const name = (S.cloud.name || S.project.name || 'proyecto').replace(/[^\w\-]+/g, '_');
  // Blender (or any outside renderer) 360 layers: an equirect PNG sequence / alpha video the node lays over the Studio frames
  const layers360 = (S.project.layers || []).filter((L) => L.type === 'seq360' && L.enabled !== false && L.props?.media).map((L) => ({ media: L.props.media, start_s: +((L.start ?? 0) / fps()).toFixed(4), fps: +L.props.fps || 0, start_number: +L.props.start_number || 0, opacity: L.opacity ?? 1 }));
  files.push({ name: 'render.json', blob: new Blob([JSON.stringify({ name, preset, quality: quality || '', media_roots: roots, layers360 })], { type: 'application/json' }) });
  for (const id of new Set(blobIds(doc))) { if (vids.has(id)) continue; const b = await blobOf(api, id).catch(() => null); if (b) files.push({ name: 'blobs/' + id, blob: b }); }
  return { zip: await zipPack(files), name: name + '.sgxrender.zip' };
}
// this page opened BY the node (…/studio/?render=ID&key=K): open the package, render every frame here, send them to the node
const NODE_RENDER = qs.get('render'), NODE_KEY = qs.get('key');
function nodeStudioApi(id, key) {
  const base = `/studio-task/${encodeURIComponent(id)}/`, q = '?key=' + encodeURIComponent(key); let info = null;
  const api = {
    kind: 'node', maxVideo: Infinity,
    info: async () => info || (info = await (await fetch(base + 'info' + q)).json()),
    get: async () => (await api.info()).doc, url: async (bid) => base + 'blob/' + encodeURIComponent(bid) + q,
    master: (name) => base + 'media/' + encodeURIComponent(name) + q, hasMaster: async (name) => (await (await fetch(base + 'master/' + encodeURIComponent(name) + q)).json()).ok,
    list: async () => [], put: async () => {}, blob: async () => null, upload: async () => { throw new Error('solo lectura'); },
    post: async (op, body) => { const r = await fetch(base + op + q, { method: 'POST', body }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || `nodo ${r.status}`); return j; },
  };
  return api;
}
async function nodeRender() {
  const api = nodeStudioApi(NODE_RENDER, NODE_KEY); S.cloudApi = api; document.title = 'SGX Render Node · Studio';
  const box = el('div', { style: 'position:fixed;inset:auto 16px 16px 16px;z-index:99999;background:#0b1220ee;color:#e8f6ff;font:14px/1.5 system-ui;padding:14px 16px;border-radius:12px;border:1px solid #14d9ff55' });
  const msg = el('div', {}, 'Abriendo el proyecto…'), bar = el('div', { style: 'height:6px;background:#ffffff22;border-radius:3px;margin-top:8px;overflow:hidden' }, el('i', { style: 'display:block;height:100%;width:0;background:#14d9ff' }));
  box.append(el('b', {}, 'SGX Render Node · render con el motor del Studio'), msg, bar, el('div', { style: 'opacity:.7;font-size:12px;margin-top:6px' }, 'Deja esta ventana abierta. El nodo codifica con la GPU y la cierra al terminar.')); document.body.append(box);
  try {
    const info = await api.info(); await openCloudProject('node');
    for (const m of Object.values(S.media)) { if (m.title || !m.name) continue; if (await api.hasMaster(m.name).catch(() => false)) { m.url = api.master(m.name); m.missing = false; m.file = m.blob = null; } else { m.url = null; m.file = m.blob = null; m.missing = true; } }
    // which GPU draws and whether each master decodes on it: the node stops here if it is not the NVIDIA
    msg.textContent = 'Verificando la GPU…';
    const g = { renderer: '', vendor: '', decode: [] };
    try { const gl = document.createElement('canvas').getContext('webgl2'); const ext = gl.getExtension('WEBGL_debug_renderer_info'); g.renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); g.vendor = ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : ''; } catch (e) { g.renderer = 'sin WebGL2: ' + e.message; }
    for (const m of Object.values(S.media)) {
      if (!m.url || m.title) continue;
      try { const tr = await new MBInput({ formats: MB_FORMATS, source: new MBUrl(m.url) }).getPrimaryVideoTrack(); const codec = await tr.getCodecParameterString(); const w = tr.codedWidth, h = tr.codedHeight;
        let hw = false; try { hw = (await VideoDecoder.isConfigSupported({ codec, codedWidth: w, codedHeight: h, hardwareAcceleration: 'prefer-hardware' })).supported; } catch (e) { /* no */ }
        g.decode.push({ name: m.name, codec, w, h, hw }); } catch (e) { g.decode.push({ name: m.name, codec: 'error: ' + e.message, w: 0, h: 0, hw: false }); }
    }
    const gr = await api.post('gpu', JSON.stringify(g)); if (!gr.ok) throw new Error(gr.error);
    box.firstChild.textContent = `SGX Render Node · ${String(g.renderer).replace(/^ANGLE \(|\)$/g, '').split(',').slice(0, 2).join(' ·')} · encode ${gr.encoder === 'hevc_nvenc' ? 'NVENC' : gr.encoder}`;
    if (S.playing) pause();
    for (const v of Object.values(S.videos)) { try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) { /* ignore */ } }   // the preview player must not compete with the render
    const sink = {
      start: async (o) => { if (o.wav) await api.post('audio', o.wav); await api.post('start', JSON.stringify({ width: o.width, height: o.height, fps: o.fps, frames: o.frames, audio: !!o.wav, missing: o.missing, total: o.total || S.tl?.total || 0 })); },
      frame: (buf) => api.post('frame', buf), finish: () => api.post('finish', '{}'), fail: (e) => api.post('fail', JSON.stringify({ error: String(e?.message || e) })),
    };
    const out = await exportMp4({ project: cleanProject(), analyses: S.analyses, mediaOf, urlFor: assetUrl, titleCanvas, width: info.width, start: info.start || undefined, end: info.end || undefined, mult: info.mult || 1, final: info.quality === 'final', audio: true, sink,
      onProgress: (x, m) => { msg.textContent = m; bar.firstChild.style.width = (x * 100).toFixed(1) + '%'; } });
    const r = out.node || {}; msg.textContent = r.state === 'done' ? `Listo: ${String(r.out || '').split(/[\\/]/).pop()} · ${(r.mbps || 0).toFixed(1)} Mbps` : 'El nodo no terminó: ' + (r.error || r.state);
    if (r.state === 'segment') msg.textContent = `Segmento listo (${info.start}–${info.end}). El nodo abre el siguiente.`;
    if (r.state === 'done' || r.state === 'segment') setTimeout(() => window.close(), 1500);
  } catch (e) { console.error(e); msg.textContent = 'Error: ' + (e.message || e); try { await api.post('fail', JSON.stringify({ error: String(e.message || e) })); } catch (x) { /* node gone */ } }
}
async function importPackage(file) {
  const api = S.cloudApi; if (!api) { toast('Este navegador no permite guardar proyectos.', { kind: 'err' }); return; }
  const t = toast(`Abriendo ${short(file.name, 24)}…`, { kind: 'busy', sticky: true });
  try {
    const ent = await zipRead(file); const head = JSON.parse(await ent['project.json'].text()); if (head.format !== 'sgx360-package') throw new Error('no es un paquete de SGX360 Studio');
    const doc = head.doc; const map = {}; let i = 0; const ids = Object.keys(ent).filter((n) => n.startsWith('blobs/'));
    const T = {}; if (doc.projectAsset) T[doc.projectAsset] = 'application/json'; for (const a of Object.values(doc.analyses || {})) if (a?.id) T[a.id] = 'application/json';
    for (const m of Object.values(doc.mattes || {})) if (m?.id) T[m.id] = 'text/plain'; for (const v of Object.values(doc.videos || {})) if (v?.id) T[v.id] = /\.webm$/i.test(v.name || '') ? 'video/webm' : /\.mov$/i.test(v.name || '') ? 'video/quicktime' : 'video/mp4';
    for (const f of Object.values(doc.files || {})) if (f && typeof f === 'object' && f.id) T[f.id] = f.enc === 'b64' || f.kind === 'lut' ? 'text/plain' : f.mime || (/\.png$/i.test(f.name || '') ? 'image/png' : /\.webp$/i.test(f.name || '') ? 'image/webp' : /\.svg$/i.test(f.name || '') ? 'image/svg+xml' : /\.(mp4|webm|mov)$/i.test(f.name || '') ? 'video/mp4' : 'image/jpeg');
    for (const n of ids) { const old = n.slice(6); const b = ent[n]; if (b.size > api.maxVideo) continue; map[old] = (await api.upload(b, b.type || T[old] || undefined)).id; t.set(`Importando archivos · ${++i}/${ids.length}`, 'busy', true); }
    const re = (x) => (x && map[x]) || null;
    if (doc.projectAsset) doc.projectAsset = re(doc.projectAsset);
    for (const a of Object.values(doc.analyses || {})) if (a) a.id = re(a.id);
    for (const v of Object.values(doc.videos || {})) if (v && v.id) v.id = re(v.id);
    for (const [k, f] of Object.entries(doc.files || {})) { if (typeof f === 'string') doc.files[k] = re(f); else if (f) f.id = re(f.id); }
    for (const m of Object.values(doc.mattes || {})) if (m) m.id = re(m.id);
    const id = newProjectId(); doc.updatedAt = Date.now(); doc.name = doc.name || 'Proyecto importado';
    await api.put(id, doc); t.close(); closeModal(); await openCloudProject(id);
  } catch (e) { t.set('No se pudo importar: ' + e.message, 'err'); }
}
async function newEmptyProject() {
  for (const k of Object.keys(MATTES)) delete MATTES[k];
  Object.values(S.videos).forEach((v) => { try { v.pause(); } catch (e) { /* ignore */ } }); S.videos = {}; S.textures = {};
  S.media = {}; S.project = { version: 1, name: 'Proyecto sin título', output: { width: 3840, height: 1920, fps: 30 }, clips: [], timeline: [], layers: [] };
  S.undo = []; S.sel = S.selClip = S.selTrans = null; S.k = 0; S.cloud = null; S.cloudState = '';
  await rebuildAll(); renderCloudBtn(); toast('Proyecto nuevo: importa un video 360', { kind: 'ok' });
}

// ---------------------------------------------------------------------------------------------- animated aim (add-on sphere rotation keys)
function aimSection(C) {
  const c = S.tl.clips.find((x) => x.id === C.id); const aim = C.aim || (C.aim = { keys: [] }); const keys = normAimKeys(aim.keys);
  const k = [hintBox('Mira hacia lo que quieres al frente y fija una clave.')];
  k.push(chips(btn('◎ Fijar aquí', () => addAimKeyHere(C), 'sgx-btn--ground', 'Lo que miras queda al frente en este momento'), btn(S.rec?.kind === 'camera' ? '■ Parar' : '⏺ Grabar cámara', () => (S.rec ? stopRec() : startRec('camera')), 'rec', 'Reproduce y mira alrededor: tu mirada se graba como claves'), keys.length ? btn('Quitar todas', () => { pushUndo(true); aim.keys = []; after({ timeline: true }); renderSide(); }, 'dng') : null));
  for (const key of keys) {
    const kf = c ? c.off + (key.f - (C.in ?? 0)) : key.f;
    const row = el('div', { class: 'aimrow' }, el('button', { class: 'rowbtn', style: 'width:auto;flex:1', onclick: () => { if (S.playing) pause(); seek(kf); } }, el('span', {}, `◆ ${fmtT(kf)}`), el('b', {}, `${key.yaw.toFixed(0)}° · ${key.pitch.toFixed(0)}° · ${key.roll.toFixed(0)}°`)),
      btn('×', () => { pushUndo(true); aim.keys = keys.filter((x) => x !== key); after({ timeline: true }); renderSide(); renderTimeline(); }, 'dng'));
    k.push(row);
    const ed = el('div', { class: 'pair', style: 'grid-template-columns:1fr 1fr 1fr;margin-bottom:6px' });
    for (const [nm, lab] of [['yaw', 'Rumbo'], ['pitch', 'Inclinación'], ['roll', 'Giro']]) { const i = el('input', { type: 'number', step: 1, value: key[nm].toFixed(1), title: lab, 'aria-label': lab }); i.onchange = () => { pushUndo(true); const src = aim.keys.find((x) => +x.f === key.f); if (src) src[nm] = parseFloat(i.value) || 0; after({ timeline: true }); }; ed.append(i); }
    k.push(ed);
  }
  return k;
}
function addAimKeyHere(C) {
  const c = S.tl.clips.find((x) => x.id === C.id); if (!c) return;
  const k = clamp(Math.round(S.k), c.off, c.off + c.L - 1); const f = Math.round(srcF(c, k));
  const keys = normAimKeys(C.aim?.keys); const [y0, p0, r0] = aimAngles(keys, f);
  const A0 = aimQuatFromAngles(y0, p0, r0);
  // the world direction under the view centre must become the output 'forward' (lon 0, lat 0) with the new key
  const v = viewDir(); const w = qapply(qconj(A0), v);              // remove the current aim -> direction before aim
  const yaw = -Math.atan2(w[0], w[2]) * R2D, pitch = Math.asin(clamp(w[1], -1, 1)) * R2D;
  pushUndo(true); C.aim = C.aim || { keys: [] };
  C.aim.keys = keys.filter((x) => Math.abs(x.f - f) > 0.5).concat([{ f, yaw: +yaw.toFixed(2), pitch: +pitch.toFixed(2), roll: +r0.toFixed(2) }]);
  rebuildTimeline(); S.yaw = 0; S.pitch = 0; renderTimeline(); renderSide(); markDirty(); seek(S.k);
  toast(`Clave en ${fmtT(k)}: queda al frente`, { kind: 'ok', action: { label: 'Deshacer', fn: undo } });
}

// ---------------------------------------------------------------------------------------------- SGX templates (Fase 3)
// Finished pieces that take the client's kit (colours, logo, font) and the scene they go in: the same look on every job.
// Each returns the layers it added (one undo step). Used by the library, Claude's op {"op":"template"} and the agent.
const brandFront = () => lonlatToDir(0, 0);
const PIECES = {
  intro: { name: 'Título de apertura', desc: 'Título 3D con degradado de marca + subtítulo, al inicio de la película', ask: ['Título', 'Subtítulo'],
    make: ({ text, sub }) => { const B = brand(); const k = Math.round(fps() * 0.5); const len = Math.round(fps() * 5);
      return [makeLayer('text3d', { size_deg: 42, len, fade_out: 12, anchor: { mode: 'screen', lon_deg: 0, lat_deg: 6 }, props: { text: text || B.intro_title || 'TÍTULO', font3d: 'teko', look: 'gradient', color: B.colors.primary, color2: B.colors.accent, outline: 1.2, outline_color: B.colors.dark, extrude: 0.12, bevel: 0.016, anim_in: 'pop', anim_frames: 16 } }, { frame: k, dir: brandFront() }),
        ...(sub ? [makeLayer('text', { size_deg: 34, len: len - 10, fade_in: 12, fade_out: 12, anchor: { mode: 'screen', lon_deg: 0, lat_deg: -9 }, props: { text: sub, color: B.colors.light, stroke: B.colors.dark, stroke_width: 6, weight: 600 } }, { frame: k + 10, dir: brandFront() })] : [])]; } },
  name_fly: { name: 'Nombre que vuela', desc: 'Nombre 3D que viene hacia la cámara y pasa por encima (con un .glb montado encima si lo eliges)', ask: ['Nombre del lugar'], clip: true,
    make: ({ text, clip, glb }) => { const B = brand(); const c = clip; const k = c.off + Math.round(fps() * 0.4); const len = Math.min(c.L - 4, Math.round(fps() * 4.5));
      const L = makeLayer('text3d', { size_deg: 14, len, anchor: { mode: 'screen', lon_deg: 0, lat_deg: 0 }, props: { text: text || sceneName(c).toUpperCase(), font3d: 'teko', look: 'gradient', color: B.colors.primary, color2: B.colors.accent, outline: 1, outline_color: B.colors.dark, extrude: 0.14, bevel: 0.018, fly: '1' } }, { frame: k, clip: c.id, dir: brandFront() });
      const out = [L]; if (glb) out.push(makeLayer('model', { size_deg: 8, len, anchor: { mode: 'screen', lon_deg: 0, lat_deg: 0 }, props: { path: glb, follow: L.id, follow_up: 0.6, spin: 0.3 } }, { frame: k, clip: c.id, dir: brandFront() }));
      return out; } },
  lower: { name: 'Rótulo de lugar', desc: 'Rótulo con los colores del cliente, al inicio de la escena', ask: ['Lugar', 'Detalle'], clip: true,
    make: ({ text, sub, clip }) => { const B = brand(); return [makeLayer('graphic', { size_deg: 40, len: Math.round(fps() * 5), fade_in: 0, fade_out: 0, props: { kind: 'lowerthird', title: text || sceneName(clip), subtitle: sub || B.company || '', color: B.colors.primary, color2: B.colors.secondary, anim_frames: 18 } }, { frame: clip.off + Math.round(fps()), clip: clip.id, dir: lonlatToDir(-12, -14) })]; } },
  pin: { name: 'Pin de lugar', desc: 'Pin pegado al sitio (mira hacia donde está y ponlo)', ask: ['Lugar', 'Detalle'], clip: true, here: true,
    make: ({ text, sub, clip }) => { const B = brand(); return [makeLayer('graphic', { size_deg: 16, len: Math.min(clip.L, Math.round(fps() * 6)), props: { kind: 'pin', title: text || 'LUGAR', subtitle: sub || '', color: B.colors.primary, color2: B.colors.secondary, anim_frames: 18 } }, { frame: Math.max(clip.off, Math.round(S.k)), clip: clip.id })]; } },
  portal_logo: { name: 'Portal con logo', desc: 'La transición después de esta escena atraviesa el logo del cliente, con destello', clip: true,
    make: ({ clip }) => { const B = brand(); const tl = S.project.timeline; const i = tl.findIndex((x) => x.clip === clip.id); const tr = tl[i + 1]?.transition; if (!tr) throw new Error('es la última escena');
      applyTransitionPreset(tr, 'portal_mesh'); tr.frames = Math.round(fps() * 2); tr.params = { ...(tr.params || {}), image: B.logo, lon_deg: 0, lat_deg: 0, wrap_from: 0.3, flash: 0 }; return []; } },
  end_card: { name: 'Cierre con logo', desc: 'Logo y créditos del cliente al final', ask: ['Créditos'],
    make: ({ text }) => { const B = brand(); const len = Math.round(fps() * 5); const k = Math.max(0, total() - len);
      return [makeLayer('image', { size_deg: 38, len, fade_in: 15, fade_out: 15, anchor: { mode: 'screen', lon_deg: 0, lat_deg: 6 }, props: { path: B.logo, anim_in: 'zoom', anim_frames: 20 } }, { frame: k, dir: brandFront() }),
        makeLayer('text', { size_deg: 44, len: len - 12, fade_in: 15, fade_out: 15, anchor: { mode: 'screen', lon_deg: 0, lat_deg: -12 }, props: { text: text || B.credits || '', color: B.colors.light, stroke: B.colors.dark, stroke_width: 6, weight: 600 } }, { frame: k + 12, dir: brandFront() })]; } },
};
async function runTemplate(id, o = {}) {
  const T = PIECES[id]; if (!T) throw new Error(`plantilla ${id} no existe`);
  let clip = o.clip ? S.tl.clips.find((c) => c.id === o.clip) : null;
  if (T.clip && !clip) clip = activeClipAt(Math.round(S.k)); if (T.clip && !clip) { toast('Ponte sobre una escena primero', { kind: 'err' }); return []; }
  let text = o.text, sub = o.sub, glb = o.glb;
  if (!o.quiet && T.ask) { text = text ?? prompt(T.ask[0] + ':', id === 'name_fly' && clip ? sceneName(clip).toUpperCase() : ''); if (text === null) return []; if (T.ask[1]) sub = sub ?? (prompt(T.ask[1] + ' (opcional):', '') || ''); }
  if (!o.quiet && id === 'name_fly' && glb === undefined) { const models = [...new Set((S.project.layers || []).filter((l) => l.type === 'model' && l.props?.path).map((l) => l.props.path))]; if (models.length) glb = prompt('Modelo .glb encima (vacío = ninguno). Disponibles:\n' + models.join('\n'), '') || ''; }
  if (!o.noUndo) pushUndo(true);
  const add = T.make({ text, sub, clip, glb }); S.project.layers = S.project.layers || []; S.project.layers.push(...add);
  await rebuildAll(); markDirty(); if (!o.quiet) toast(`${T.name} añadido`, { kind: 'ok', action: { label: 'Deshacer', fn: undo } });
  return add;
}

// ---------------------------------------------------------------------------------------------- clients (brand kits)
// A kit = one client's look: logos, palette, fonts, house style, intro title and credits. Kits are shared with the team
// (artifact database 'kits', or this browser's library elsewhere). A project keeps a snapshot in project.kit, so it renders
// the same even if the kit changes later; "Aplicar de nuevo" refreshes it.
const SGX_BRAND = { name: 'Spatialgineers', colors: { primary: '#fdcc0d', secondary: '#32527b', accent: '#00ddff', light: '#f4ecd8', dark: '#050505' }, logo: 'brand/sgx-icon-y.png', logo2: 'brand/sgx-icon-w.png',
  font: 'Orbitron', font_body: 'Space Grotesk', style: 'portal', intro_title: '', credits: 'Una producción de Spatialgineers', company: 'Spatialgineers', contact: '' };
const KIT_COLOR_LABEL = { primary: 'Principal', secondary: 'Secundario', accent: 'Acento', light: 'Claro', dark: 'Oscuro' };
const KITURL = {};                                                // blob id -> url (local library)
function brand() {
  const k = S.project.kit; if (!k) return SGX_BRAND;
  return { ...SGX_BRAND, ...k, colors: { ...SGX_BRAND.colors, ...(k.colors || {}) }, logo: k.logo?.path || SGX_BRAND.logo, logo2: k.logo2?.path || k.logo?.path || SGX_BRAND.logo2, font: FONTS[k.font] ? k.font : SGX_BRAND.font, font_body: FONTS[k.font_body] ? k.font_body : SGX_BRAND.font_body };
}
const kitPath = (id) => 'kit/' + id;
async function ensureKitUrls(k) {
  const api = S.cloudApi; if (!k || !api) return;
  for (const l of [k.logo, k.logo2]) if (l?.id && !KITURL[l.id]) { try { KITURL[l.id] = await api.url(l.id); } catch (e) { /* missing */ } }
}
async function listKits() { try { return (await S.cloudApi?.kits?.list()) || []; } catch (e) { return []; } }
async function applyKit(kit, o = {}) {
  pushUndo(true);
  if (!kit) delete S.project.kit;
  else { await ensureKitUrls(kit); const { id, name, colors, logo, logo2, font, font_body, style, intro_title, credits, company, contact } = kit; S.project.kit = JSON.parse(JSON.stringify({ id, name, colors, logo, logo2, font, font_body, style, intro_title, credits, company, contact })); }
  const q = quickState(); const B = brand();
  if (kit) { if (B.style && STYLES[B.style]) q.style = B.style; if (B.intro_title) q.title = B.intro_title; if (B.credits) q.credits = B.credits; q.logo = kit.logo ? '__kit' : q.logo; }
  else if (q.logo === '__kit') q.logo = 'logo_sgx';
  markDirty();
  if (q.applied && !o.noStyle) await applyStyle({ quiet: true, noUndo: true }); else { await rebuildAll(); }
  if (!o.quiet) toast(kit ? `Cliente ${kit.name}: colores, logos y estilo aplicados` : 'Sin cliente: marca SGX', { kind: 'ok', action: { label: 'Deshacer', fn: undo } });
}
function kitSwatch(k) { const c = { ...SGX_BRAND.colors, ...(k?.colors || {}) }; return el('span', { class: 'kitsw' }, Object.values(c).map((v) => el('i', { style: `background:${v}` }))); }
async function kitsDialog() {
  const api = S.cloudApi; const box = el('div', {}, el('div', { class: 'mut' }, 'Cargando…'));
  if (!api?.kits) { openModal('Clientes', el('div', { class: 'mut' }, 'Este navegador no permite guardar clientes.')); return; }
  const cur = S.project.kit?.id;
  openModal('Clientes', el('div', { class: 'mut' }, api.kind === 'cloud' ? 'Cada cliente guarda sus logos, colores, fuentes y estilo. Lo ve todo tu equipo.' : 'Cada cliente guarda sus logos, colores, fuentes y estilo, en este navegador.'),
    el('div', { class: 'chips' }, btn('＋ Nuevo cliente', () => kitEditor(null), 'sgx-btn--ground'), S.project.kit ? btn('Quitar cliente del proyecto', () => { closeModal(); applyKit(null); }) : null), el('div', { class: 'h' }, 'Clientes'), box);
  const list = await listKits(); box.innerHTML = '';
  box.append(el('div', { class: 'projrow' + (!cur ? ' on' : '') }, el('div', { class: 'kitrow' }, el('img', { src: brandUrl('sgx-icon-y.png'), alt: '' }), el('div', {}, el('b', {}, 'Spatialgineers (SGX)'), kitSwatch(null))), el('div', { class: 'chips' }, !cur ? el('span', { class: 'badge ok' }, 'en uso') : btn('Usar', () => { closeModal(); applyKit(null); }))));
  for (const k of list) {
    await ensureKitUrls(k);
    const del = btn('Borrar', null, 'dng'); del.onclick = async () => { if (del.dataset.armed) { await api.kits.remove(k.id); kitsDialog(); } else { del.dataset.armed = '1'; del.textContent = '¿Borrar?'; setTimeout(() => { del.dataset.armed = ''; del.textContent = 'Borrar'; }, 3000); } };
    box.append(el('div', { class: 'projrow' + (cur === k.id ? ' on' : '') }, el('div', { class: 'kitrow' }, k.logo ? el('img', { src: assetUrl(kitPath(k.logo.id)), alt: '' }) : el('span', { class: 'ph' }), el('div', { style: 'min-width:0' }, el('b', {}, k.name), kitSwatch(k), el('div', { class: 'mut' }, `${STYLES[k.style]?.name || 'Estilo libre'} · ${k.font || 'Orbitron'}`))),
      el('div', { class: 'chips' }, cur === k.id ? btn('Aplicar de nuevo', () => { closeModal(); applyKit(k); }) : btn('Usar', () => { closeModal(); applyKit(k); }, 'sgx-btn--ground'), btn('Editar', () => kitEditor(k)), del)));
  }
  if (!list.length) box.append(el('div', { class: 'empty' }, 'Crea el primero: sube su logo y elige sus colores.'));
}
function kitEditor(k0) {
  const k = k0 ? JSON.parse(JSON.stringify(k0)) : { id: newKitId(), name: '', colors: { ...SGX_BRAND.colors }, font: 'Orbitron', font_body: 'Space Grotesk', style: 'portal', intro_title: '', credits: '', company: '', contact: '' };
  const api = S.cloudApi; const name = el('input', { type: 'text', value: k.name, placeholder: 'Nombre del cliente' }); name.oninput = () => { k.name = name.value; };
  const logoBox = (key, label) => {
    const show = el('div', { class: 'kitlogo' }); const draw = () => { show.innerHTML = ''; show.append(k[key] ? el('img', { src: KITURL[k[key].id] || assetUrl(kitPath(k[key].id)), alt: '' }) : el('span', { class: 'mut' }, 'sin logo')); };
    const up = btn(k[key] ? 'Cambiar…' : 'Subir…', async () => {
      const [f] = await pickFile('image/png,image/svg+xml,image/webp,image/jpeg'); if (!f) return; const t = toast(`Subiendo ${f.name}…`, { kind: 'busy', sticky: true });
      try { const mime = f.type || 'image/png'; const r = await api.upload(f, mime); k[key] = { id: r.id, name: f.name, path: kitPath(r.id) }; KITURL[r.id] = URL.createObjectURL(f); draw(); up.querySelector('.bl').textContent = 'Cambiar…'; t.close(); } catch (e) { t.set(`${f.name}: ${e.message || e.code}`, 'err'); }
    });
    draw(); return field(label, el('div', { class: 'kitlogof' }, show, up, k[key] ? btn('×', () => { delete k[key]; draw(); }, 'dng', 'Quitar') : null));
  };
  const colors = Object.entries(KIT_COLOR_LABEL).map(([key, label]) => { const i = el('input', { type: 'color', value: k.colors[key] || SGX_BRAND.colors[key] }); i.oninput = () => { k.colors[key] = i.value; }; return field(label, i); });
  const fsel = (key) => { const s = el('select', {}, Object.keys(FONTS).map((x) => el('option', { value: x }, x))); s.value = k[key] || 'Orbitron'; s.onchange = () => { k[key] = s.value; }; return s; };
  const ssel = el('select', {}, Object.entries(STYLES).map(([v, s]) => el('option', { value: v }, s.name))); ssel.value = k.style || 'portal'; ssel.onchange = () => { k.style = ssel.value; };
  const tx = (key, ph, area) => { const i = area ? el('textarea', { rows: 3, placeholder: ph }) : el('input', { type: 'text', placeholder: ph }); i.value = k[key] || ''; i.oninput = () => { k[key] = i.value; }; return i; };
  const save = el('button', { class: 'sgx-btn' }, 'Guardar cliente');
  save.onclick = async () => {
    if (!k.name.trim()) { name.focus(); toast('Ponle nombre al cliente', { kind: 'err' }); return; }
    k.updatedAt = Date.now(); try { await api.kits.put(k.id, k); } catch (e) { toast('No se pudo guardar: ' + (e.message || e.code), { kind: 'err' }); return; }
    toast(`Cliente ${k.name} guardado`, { kind: 'ok' }); if (S.project.kit?.id === k.id) applyKit(k, { quiet: true }); kitsDialog();
  };
  openModal(k0 ? `Cliente · ${k0.name}` : 'Nuevo cliente', field('Nombre', name), logoBox('logo', 'Logo'), logoBox('logo2', 'Logo claro'), el('div', { class: 'h' }, 'Colores'), ...colors,
    el('div', { class: 'h' }, 'Textos y estilo'), field('Fuente títulos', fsel('font')), field('Fuente texto', fsel('font_body')), field('Estilo', ssel), field('Título intro', tx('intro_title', 'Ej. DESCUBRE AGUADILLA')),
    field('Empresa', tx('company', 'Nombre comercial')), field('Contacto', tx('contact', 'Web · teléfono · redes')), field('Créditos', tx('credits', 'Una producción de…', true)),
    el('div', { class: 'chips' }, el('span', { class: 'sgx-glow' }, save), btn('Volver', kitsDialog)));
}

// ---------------------------------------------------------------------------------------------- project templates
// A template lays out the whole film before you have footage: intro/outro, house style, and one "slot" per shot (a
// placeholder scene with its graphics). Each video you import fills the next slot, keeps the slot's graphics and timing.
const TEMPLATES = {
  tour: { name: 'Tour turístico', desc: 'Intro · 5 lugares con pin · outro', style: 'portal', title: 'DESCUBRE PUERTO RICO', slots: [['Llegada', 6, { pin: ['LUGAR 1', 'Pueblo'] }], ['Atractivo', 6, { pin: ['LUGAR 2', 'Qué ver'] }], ['Gastronomía', 5, { lower: ['SABORES LOCALES', 'Restaurante · Pueblo'] }], ['Cultura', 5, { tag: 'CULTURA · HISTORIA · GENTE' }], ['Vista final', 6, { callout: ['¡MIRA ESTO!', ''] }]] },
  evento: { name: 'Evento', desc: 'Cuenta regresiva · invitados · sello', style: 'energia', title: 'NOMBRE DEL EVENTO', slots: [['Ambiente', 5, { tag: 'FECHA · LUGAR' }], ['Escenario', 6, {}], ['Invitados', 6, { lower: ['NOMBRE INVITADO', 'Cargo · Empresa'] }], ['Público', 5, {}], ['Cierre', 5, { badge: true }]] },
  inmobiliaria: { name: 'Inmobiliaria', desc: 'Fachada · espacios · contacto', style: 'limpio', title: 'PROPIEDAD EN VENTA', slots: [['Fachada', 6, { pin: ['DIRECCIÓN', 'Pueblo, PR'], tag: '3 HAB · 2 BAÑOS · 1,200 PIES²' }], ['Sala', 5, { callout: ['SALA', 'Amplia y ventilada'] }], ['Cocina', 5, { callout: ['COCINA', 'Equipada'] }], ['Habitación', 5, {}], ['Baño', 4, {}], ['Exterior', 6, { lower: ['CONTACTO', 'Agente · (787) 000-0000'] }]] },
  documental: { name: 'Documental', desc: 'Apertura · entrevista · cierre', style: 'docu', title: 'TÍTULO DEL DOCUMENTAL', slots: [['Apertura', 6, {}], ['Entrevista', 8, { lower: ['NOMBRE', 'Rol · Lugar'] }], ['Contexto', 6, {}], ['Contexto 2', 6, {}], ['Cierre', 6, {}]] },
  promo: { name: 'Promo de marca', desc: 'Logo 3D · 3 tomas · sello', style: 'portal', title: 'TU MARCA', slots: [['Toma 1', 5, { logo3d: true }], ['Toma 2', 5, { tag: 'TU MENSAJE AQUÍ' }], ['Toma 3', 5, { badge: true }]] },
  nave: { name: 'Viaje en nave', desc: 'Cabina SGX · espacio · 3 destinos', style: 'espacio', title: 'MISIÓN SGX', cockpit: 'nave', slots: [['Despegue', 6, { tag: 'DESTINO 1' }], ['Destino', 6, { tag: 'DESTINO 2' }], ['Regreso', 6, { tag: 'DESTINO 3' }]] },
};
const isSlot = (c) => !!c?.slot;
function gfxLayer(kind, start, end, extra = {}) {
  const B = brand(); const d = GFX_DEFAULTS[kind];
  return { type: 'graphic', start, end, opacity: 1, fade_in: 0, fade_out: 0, size_deg: d.size_deg, roll_deg: 0, anchor: { mode: 'screen', lon_deg: extra.lon ?? 0, lat_deg: extra.lat ?? -14 },
    props: { kind, title: extra.title ?? d.title, subtitle: extra.subtitle ?? d.subtitle, color: B.colors.primary, color2: B.colors.secondary, font: FONTS[B.font], font_body: FONTS[B.font_body], anim_frames: 18 } };
}
async function newFromTemplate(tid, kit) {
  const T = TEMPLATES[tid]; if (!T) return; for (const x of Object.keys(MATTES)) delete MATTES[x];
  Object.values(S.videos).forEach((v) => { try { v.pause(); } catch (e) { /* ignore */ } }); S.videos = {}; S.textures = {};
  const F = 30; const P = { version: 1, name: T.name, output: { width: 3840, height: 1920, fps: F }, clips: [], timeline: [], layers: [], template: tid };
  S.project = P; S.undo = []; S.sel = S.selClip = S.selTrans = null; S.k = 0; S.cloud = null; S.cloudState = '';
  if (kit) { await ensureKitUrls(kit); const { id, name, colors, logo, logo2, font, font_body, style, intro_title, credits, company, contact } = kit; P.kit = JSON.parse(JSON.stringify({ id, name, colors, logo, logo2, font, font_body, style, intro_title, credits, company, contact })); }
  const B = brand(); let off = 0; let n = 0;
  T.slots.forEach(([nm, sec, g], i) => {
    const id = 'slot' + (i + 1), frames = Math.round(sec * F);
    P.clips.push({ id, kind: 'title', slot: true, name: nm, frames, background: { mode: 'grid', top: '#081525', bottom: '#000004', grid: B.colors.accent, stars: 0.2, seed: i * 71 + 3 } });
    if (i) P.timeline.push({ transition: { type: 'crossfade', frames: 20, params: {} } });
    P.timeline.push({ clip: id });
    const s = off, e = off + frames; const L = P.layers; const nid = (p) => p + (++n);
    L.push({ id: nid('h'), slotHint: id, type: 'text', start: s, end: e, opacity: 0.9, fade_in: 6, fade_out: 6, size_deg: 30, roll_deg: 0, anchor: { mode: 'screen', lon_deg: 0, lat_deg: 6 },
      props: { text: `＋ TU CLIP ${i + 1}\n${nm.toUpperCase()}`, family: FONTS[B.font], weight: 700, color: B.colors.light, stroke: '#050505', stroke_width: 8, font_px: 120, align: 'center' } });
    const g0 = s + Math.round(F * 0.6);
    if (g.pin) L.push({ id: nid('g'), ...gfxLayer('pin', g0, e - 6, { title: g.pin[0], subtitle: g.pin[1], lon: 28, lat: -4 }) });
    if (g.lower) L.push({ id: nid('g'), ...gfxLayer('lowerthird', g0, e - 6, { title: g.lower[0], subtitle: g.lower[1], lon: 0, lat: -22 }) });
    if (g.tag) L.push({ id: nid('g'), ...gfxLayer('tag', g0, e - 6, { title: g.tag, lon: 0, lat: -18 }) });
    if (g.callout) L.push({ id: nid('g'), ...gfxLayer('callout', g0, e - 6, { title: g.callout[0], subtitle: g.callout[1], lon: -24, lat: 4 }) });
    if (g.badge) L.push({ id: nid('g'), ...gfxLayer('badge', g0, e - 6, { title: (B.company || 'SGX').split(' ')[0].slice(0, 8).toUpperCase(), subtitle: (B.company || 'SPATIALGINEERS').toUpperCase(), lon: 0, lat: -16 }) });
    if (g.logo3d) L.push({ id: nid('m'), type: 'model', start: g0, end: e - 6, opacity: 1, fade_in: 8, fade_out: 8, size_deg: 24, roll_deg: 0, anchor: { mode: 'screen', lon_deg: 0, lat_deg: -6 }, props: { path: 'pack/sgx/Main_SGX_SGX_Logo.glb', pack: 'main_sgx_sgx_logo', spin_deg_s: 25, anim_in: 'pop', anim_frames: 14 } });
    off = e - (i < T.slots.length - 1 ? 20 : 0);
  });
  if (T.cockpit) P.layers.push({ id: 'ck1', type: 'cockpit', start: 0, end: off, opacity: 1, fade_in: 12, fade_out: 12, roll_deg: 0, anchor: { mode: 'screen', lon_deg: 0, lat_deg: 0 }, props: { preset: T.cockpit, trim: B.colors.primary, hud: B.colors.accent } });
  P.quick = { style: (kit && STYLES[kit.style]) ? kit.style : T.style, title: B.intro_title || T.title, credits: B.credits || SGX_BRAND.credits, logo: kit?.logo ? '__kit' : 'logo_sgx', intro: true, outro: true, fromTemplate: true };
  await rebuildAll(); renderCloudBtn(); setMode('quick', true);
  toast(`Plantilla ${T.name}: importa tus videos y van llenando los espacios en orden`, { kind: 'ok', ms: 7000, action: { label: 'Importar', fn: () => $('#importIn').click() } });
}
function newDialog() {
  const sel = { tid: 'tour', kit: S.project.kit?.id || '' }; const kitSel = el('select', { 'aria-label': 'Cliente' }, el('option', { value: '' }, 'Spatialgineers (SGX)')); let kits = [];
  listKits().then((l) => { kits = l; for (const k of l) kitSel.append(el('option', { value: k.id }, k.name)); kitSel.value = sel.kit; });
  kitSel.onchange = () => { sel.kit = kitSel.value; };
  const grid = el('div', { class: 'tgrid' });
  const draw = () => { grid.innerHTML = ''; for (const [id, T] of Object.entries(TEMPLATES)) grid.append(el('button', { class: 'ttile' + (sel.tid === id ? ' on' : ''), onclick: () => { sel.tid = id; draw(); } }, el('b', {}, T.name), el('span', {}, T.desc), el('span', { class: 'tn' }, `${T.slots.length} tomas · ${STYLES[T.style]?.name}`))); };
  draw();
  const go = el('button', { class: 'sgx-btn' }, 'Crear proyecto'); go.onclick = async () => { closeModal(); await newFromTemplate(sel.tid, kits.find((k) => k.id === sel.kit)); };
  openModal('Nuevo proyecto', el('div', { class: 'mut' }, 'Elige una plantilla y el cliente. Luego importa tus videos: llenan las tomas en orden.'), field('Cliente', kitSel), el('div', { class: 'h' }, 'Plantilla'), grid,
    el('div', { class: 'chips' }, el('span', { class: 'sgx-glow' }, go), btn('Proyecto vacío', async () => { closeModal(); await newEmptyProject(); }), btn('Clientes…', kitsDialog)));
}
// the next imported video takes the first free slot: same place in the film, same graphics; the slot's hint goes away
function fillSlot(cfg, m) {
  const P = S.project; const slot = P.clips.find(isSlot); if (!slot) return false;
  const snap = snapTiming(); const n = m.an.quat.length;
  cfg.out = Math.min(n, (cfg.in ?? 0) + Math.max(slot.frames, Math.min(n, Math.round(fps() * 2))));
  P.clips[P.clips.indexOf(slot)] = cfg; for (const it of P.timeline) if (it.clip === slot.id) it.clip = cfg.id;
  P.layers = P.layers.filter((l) => l.slotHint !== slot.id);
  for (const [lid, own] of Object.entries(snap.own)) if (own === slot.id) snap.own[lid] = cfg.id;
  snap.off[cfg.id] = snap.off[slot.id];
  const o = P.output; if (!P.clips.some((c) => c !== cfg && !isTitleClip(c))) Object.assign(o, { width: m.an.source.width, height: m.an.source.height, fps: m.an.source.fps });
  applyRetime(snap); return true;
}
// ---------------------------------------------------------------------------------------------- graphics library + inspector
function addGraphic(kind, at = {}) {
  const B = brand(); const d = GFX_DEFAULTS[kind]; const F = fps();
  return addLayer('graphic', { size_deg: d.size_deg, fade_in: 0, fade_out: 0, len: Math.round(F * (kind === 'countdown' ? 5 : 4)), props: { kind, title: kind === 'badge' ? (B.company || 'SGX').split(' ')[0].slice(0, 8).toUpperCase() : d.title, subtitle: kind === 'badge' ? (B.company || 'SPATIALGINEERS').toUpperCase() : d.subtitle, color: B.colors.primary, color2: B.colors.secondary, font: FONTS[B.font], font_body: FONTS[B.font_body], anim_frames: 18 } }, at);
}
function graphicSection(L, P, k) {
  const ks = el('select', { 'aria-label': 'Tipo' }, Object.entries(GFX_KINDS).map(([v, t]) => el('option', { value: v }, t))); ks.value = P.kind || 'lowerthird';
  ks.onchange = () => { pushUndo(true); P.kind = ks.value; L.size_deg = GFX_DEFAULTS[P.kind].size_deg; after({ rebuild: true }); renderSide(); };
  const fam = (key, def) => { const s = el('select', {}, Object.keys(FONTS).map((x) => el('option', { value: x }, x))); s.value = Object.entries(FONTS).find(([, v]) => v === P[key])?.[0] || def; s.onchange = () => { pushUndo(true); P[key] = FONTS[s.value]; after({ rebuild: true }); }; return s; };
  k.push(field('Tipo', ks), field(P.kind === 'countdown' ? 'Arriba' : 'Título', txt(P, P.kind === 'countdown' ? 'subtitle' : 'title', { rebuild: true })));
  if (P.kind !== 'countdown' && P.kind !== 'tag') k.push(field('Subtítulo', txt(P, 'subtitle', { rebuild: true })));
  k.push(field('Color', colorPick(P.color, (c) => { pushUndo(true); P.color = c; after({ rebuild: true }); renderSide(); })), field('Color 2', colorPick(P.color2, (c) => { pushUndo(true); P.color2 = c; after({ rebuild: true }); renderSide(); })),
    field('Texto', colorPick(P.text_color || '#ffffff', (c) => { pushUndo(true); P.text_color = c; after({ rebuild: true }); renderSide(); })), field('Fuente', fam('font', 'Orbitron')), field('Duración entrada', tnum(P, 'anim_frames', { def: 18, min: 1, rebuild: true })));
  if (P.kind === 'countdown') k.push(el('div', { class: 'mut' }, 'Cuenta los segundos que faltan para que termine la capa: estírala para contar desde más.'));
  if (P.kind === 'pin') k.push(el('div', { class: 'mut' }, 'La punta del pin marca el lugar. Usa “Se mueve con: Escena” para clavarlo en el sitio.'));
}

// ---------------------------------------------------------------------------------------------- Modo Experiencia (interactive 360)
// Hotspots ('hotspot' layers) turn the film into a tour: go to a scene, show an info card, open a link, or skip ahead.
// Each clip is a scene; a scene can wait (loop) at its end until the viewer picks a hotspot. Try it here with ▶ Experiencia,
// or export a folder (index.html + film.mp4) that plays anywhere: your own domain, GitHub Pages, a USB stick.
const XP_ACTIONS = { go: '➜ Ir a escena', info: 'i Info', link: '↗ Enlace', next: '» Siguiente' };
const sceneName = (c) => { const m = mediaOf(c.cfg); return c.cfg.name || (m?.title ? m.name : short(m?.name || c.id, 28)); };
function addHotspot(action, at = {}) {
  const B = brand(); const k = at.frame != null ? Math.round(at.frame) : Math.round(S.k); const c = activeClipAt(k);
  const next = c ? S.tl.clips[S.tl.clips.indexOf(c) + 1] : null; const end = c ? c.off + c.L : total();
  return addLayer('hotspot', { size_deg: 12, fade_in: 0, fade_out: 0, len: Math.max(fps(), end - k), props: { action, title: { go: next ? sceneName(next).toUpperCase() : 'IR', info: 'INFO', link: 'VISITAR', next: 'SIGUIENTE' }[action], text: action === 'info' ? 'Escribe aquí la información de este punto.' : '', url: action === 'link' ? 'https://' : '', target: action === 'go' ? next?.id : undefined, color: B.colors.primary, color2: B.colors.secondary, font: FONTS[B.font], anim_frames: 12 } }, at);
}
function hotspotSection(L, P, k) {
  const segA = el('div', { class: 'segm' }, Object.entries(XP_ACTIONS).map(([v, t]) => el('button', { class: (P.action || 'go') === v ? 'on' : '', onclick: () => { pushUndo(true); P.action = v; after({ rebuild: true }); renderSide(); } }, t.split(' ').slice(1).join(' '))));
  k.push(field('Acción', segA), field('Etiqueta', txt(P, 'title', { rebuild: true })));
  if ((P.action || 'go') === 'go') { const ts = el('select', {}, S.tl.clips.map((c, i) => el('option', { value: c.id }, `${i + 1} · ${sceneName(c)}`))); ts.value = P.target || ''; ts.onchange = () => { pushUndo(true); P.target = ts.value; markDirty(); }; k.push(field('Escena destino', ts)); }
  if (P.action === 'info') k.push(field('Texto', txt(P, 'text', { area: true, rows: 4 })));
  if (P.action === 'link') k.push(field('Enlace', txt(P, 'url', { type: 'url' })));
  k.push(field('Color', colorPick(P.color, (c) => { pushUndo(true); P.color = c; after({ rebuild: true }); renderSide(); })), field('Se ve en el MP4', chk(P, 'burn', { rebuild: true }), 'Normalmente solo en la experiencia'),
    el('div', { class: 'mut' }, 'Funciona en ▶ Experiencia y en la experiencia exportada. En el MP4 normal no aparece (salvo que lo marques).'), chips(btn('▶ Probar experiencia', () => enterXP(L.start ?? 0), 'sgx-btn--ground')));
}
function xpSection(C) {
  const g = el('div', { class: 'segm' }, [['continue', 'Seguir'], ['loop', 'Esperar elección']].map(([v, t]) => el('button', { class: (C.hold || 'continue') === v ? 'on' : '', onclick: () => { pushUndo(true); C.hold = v; markDirty(); renderSide(); } }, t)));
  const n = (S.project.layers || []).filter((l) => l.type === 'hotspot').length;
  return [field('Al terminar', g), el('div', { class: 'mut' }, 'Esperar: en la experiencia la escena se repite hasta que tocan un punto. ' + (n ? `${n} punto(s) en el proyecto.` : 'Añade puntos en Añadir → Experiencia.')),
    chips(btn('⊙ Punto aquí', () => addHotspot('go'), 'sgx-btn--ground'), btn('▶ Probar', () => enterXP(S.tl.clips.find((c) => c.id === C.id)?.off ?? 0)))];
}
// ---- in-app player
function enterXP(k = 0) {
  if (!total()) return; if (S.rec) stopRec(); if (S.flat) toggleFlat(); closeModal();
  S.xp = { back: { sel: S.sel, selClip: S.selClip, mode: S.mode, yaw: S.yaw, pitch: S.pitch } }; S.yaw = 0; S.pitch = 0; S.sel = null; S.selClip = null; S.selTrans = null;
  document.documentElement.classList.add('xp'); renderXPBar(); setTimeout(() => { resize(); seek(k).then(() => play()); }, 60);
}
function exitXP() { if (!S.xp) return; pause(); $('#xpcard').hidden = true; const b = S.xp.back; S.xp = null; document.documentElement.classList.remove('xp'); S.sel = b.sel; S.selClip = b.selClip; S.yaw = b.yaw; S.pitch = b.pitch; setTimeout(() => { resize(); renderTimeline(); renderSide(); draw(); }, 60); }
function renderXPBar() {
  const bar = $('#xpbar'); bar.innerHTML = ''; const list = el('div', { class: 'xpscenes', hidden: true }, S.tl.clips.map((c, i) => el('button', { onclick: () => { list.hidden = true; xpGo(c.id); } }, `${i + 1} · ${sceneName(c)}`)));
  bar.append(el('button', { class: 'sgx-btn sgx-btn--sm', onclick: () => (S.playing ? pause() : play()) }, '▶ ❚❚'), el('span', { class: 'xpt' }, S.project.name || 'Experiencia'),
    el('button', { class: 'sgx-btn sgx-btn--sm', onclick: () => { list.hidden = !list.hidden; } }, 'Escenas'), el('button', { class: 'sgx-btn sgx-btn--sm sgx-btn--ground', onclick: exitXP }, '✕ Salir'), list);
}
function xpGo(cid) { const i = S.tl.clips.findIndex((c) => c.id === cid); if (i < 0) return; const c = S.tl.clips[i]; const nIn = i > 0 ? (S.tl.trans[i - 1]?.frames | 0) : 0; const k = c.off + Math.floor(nIn / 2); seek(k).then(() => { if (S.playing) { S.k0 = S.k; S.t0 = performance.now(); } else play(); }); }
function xpAct(L) {
  const P = L.props || {}; const a = P.action || 'go';
  if (a === 'go' && P.target) xpGo(P.target);
  else if (a === 'next') { const c = activeClipAt(Math.round(S.k)); const n = c && S.tl.clips[S.tl.clips.indexOf(c) + 1]; if (n) xpGo(n.id); }
  else if (a === 'link' && P.url && P.url !== 'https://') window.open(P.url, '_blank', 'noopener');
  else if (a === 'info') { pause(); const c = $('#xpcard'); c.innerHTML = ''; c.append(el('h3', {}, P.title || ''), el('p', {}, P.text || ''), btn('Seguir', () => { c.hidden = true; play(); }, 'sgx-btn--ground')); c.hidden = false; }
}
function xpTick() {                                                // scenes that wait: loop back to the start of the scene until a hotspot is used
  if (!S.xp || !S.playing) { if (S.xp) S.xp.lastK = S.k; return; } const prev = S.xp.lastK ?? S.k; S.xp.lastK = S.k;
  for (let i = 0; i < S.tl.clips.length; i++) {
    const c = S.tl.clips[i]; if (c.cfg.hold !== 'loop') continue;
    const nOut = i < S.tl.clips.length - 1 ? (S.tl.trans[i]?.frames | 0) : 0, nIn = i > 0 ? (S.tl.trans[i - 1]?.frames | 0) : 0;
    const lp = c.off + c.L - Math.ceil(nOut / 2) - 1; const st = c.off + Math.floor(nIn / 2);
    if (prev >= st - 1 && prev < lp && S.k >= lp) { S.k = st; S.k0 = st; S.t0 = performance.now(); S.xp.lastK = st; AUDIO.start(S.project, S.tl, S.k, { urlFor: assetUrl, mediaOf }).catch(() => {}); return; }
  }
}
// ---- export: the tour description for the standalone player
function buildTour(k0, k1) {
  const F = fps(); const B = brand(); const scenes = [];
  S.tl.clips.forEach((c, i) => { const nIn = i > 0 ? (S.tl.trans[i - 1]?.frames | 0) : 0; const s = Math.max(k0, c.off + Math.floor(nIn / 2)); const nOut = i < S.tl.clips.length - 1 ? (S.tl.trans[i]?.frames | 0) : 0; const e = Math.min(k1, c.off + c.L - Math.ceil(nOut / 2)); if (e > s) scenes.push({ id: c.id, name: sceneName(c), start: +((s - k0) / F).toFixed(3), end: +((e - k0) / F).toFixed(3), hold: c.cfg.hold || 'continue' }); });
  const hotspots = [];
  for (const L of S.project.layers || []) {
    if (L.type !== 'hotspot' || L.enabled === false) continue; const s = Math.max(k0, L.start ?? 0), e = Math.min(k1, L.end ?? k1); if (e <= s) continue; const track = [];
    for (let k = s; k < e; k += 3) { const d = S.os?.anchorDir(L, k); if (d) { const [lon, lat] = dirToLonlat(d); track.push([+((k - k0) / F).toFixed(3), +lon.toFixed(2), +lat.toFixed(2)]); } }
    const P = L.props || {}; hotspots.push({ id: L.id, action: P.action || 'go', target: P.target, title: P.title || '', text: P.text || '', url: P.url || '', color: P.color, start: +((s - k0) / F).toFixed(3), end: +((e - k0) / F).toFixed(3), track });
  }
  if (!S.project.tour_id) { S.project.tour_id = 'tour_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); markDirty(); }
  const ep = String(S.project.xp?.stats_endpoint || '').trim();
  return { version: 2, tour_id: S.project.tour_id, title: S.project.name || S.cloud?.name || 'Experiencia 360', fps: F, duration: (k1 - k0) / F, brand: { primary: B.colors.primary, secondary: B.colors.secondary }, video: 'film.mp4', scenes, hotspots, start_view: { lon: 0, lat: 0 }, stats: ep ? { endpoint: ep } : {}, made_with: 'SGX360 Studio' };
}

// ---------------------------------------------------------------------------------------------- SGX 3D pack, vehicles, cockpits
const SWATCH = ['#fdcc0d', '#32527b', '#00ddff', '#f4ecd8', '#ffffff', '#050505', '#ff5a3c', '#8fd16a'];
function colorPick(value, onChange, o = {}) {                    // colour input + SGX swatches (+ optional "none")
  const i = el('input', { type: 'color', value: value || o.def || '#ffffff', 'aria-label': o.label || 'Color' }); i.oninput = () => onChange(i.value);
  const pal = [...new Set([...Object.values(brand().colors), ...SWATCH].map((x) => x.toLowerCase()))];
  const sw = el('div', { class: 'swatches' }, pal.map((c) => el('button', { class: 'sw' + (value === c ? ' on' : ''), style: `background:${c}`, title: c, 'aria-label': c, onclick: () => { i.value = c; onChange(c); } })),
    o.clear ? el('button', { class: 'sw none' + (!value ? ' on' : ''), title: 'Original', 'aria-label': 'Original', onclick: () => onChange(null) }, '∅') : null);
  return el('div', { class: 'cpick' }, i, sw);
}
function packTile(it) {
  const spec = { kind: 'layer', type: 'model', extra: { size_deg: it.size_deg || 22, props: { path: it.file, pack: it.id, anim_in: 'pop', anim_frames: 14, ...(it.props ? JSON.parse(JSON.stringify(it.props)) : {}) } } };
  const t = el('button', { class: 'tile pk', title: `${it.name} — ${TOUCH ? 'toca' : 'clic'}: al frente`, onclick: () => dropSpec(spec, {}) }, el('img', { src: it.thumb, alt: '' }), el('span', { class: 'tname' }, it.name));
  return dragSource(t, { ...spec, label: it.name });
}
const cockpitThumbs = {};
function cockpitThumb(kind) {
  if (!cockpitThumbs[kind]) { const big = drawCockpit(kind, { width: 1024 }); const c = document.createElement('canvas'); c.width = 240; c.height = 120; const g = c.getContext('2d'); g.fillStyle = '#5a88b8'; g.fillRect(0, 0, 240, 60); g.fillStyle = '#3d5a2a'; g.fillRect(0, 60, 240, 60); g.drawImage(big, 0, 0, 240, 120); cockpitThumbs[kind] = c.toDataURL('image/webp', 0.8); }
  return cockpitThumbs[kind];
}
function cockpitTile(kind) {
  const spec = { kind: 'layer', type: 'cockpit', extra: { props: { preset: kind } } };
  const t = el('button', { class: 'tile pk wide', title: `Cabina ${COCKPITS[kind]}: te rodea; las ventanas dejan ver el video`, onclick: () => dropSpec(spec, {}) }, el('img', { src: cockpitThumb(kind), alt: '' }), el('span', { class: 'tname' }, COCKPITS[kind]));
  return dragSource(t, { ...spec, label: COCKPITS[kind] });
}
async function addOwnCockpit() {
  const [f] = await pickFile('image/png,image/webp'); if (!f) return; const t = toast(`Cargando ${f.name}…`, { kind: 'busy', sticky: true });
  try { const path = await upload(f); t.close(); const a = S.assets.find((x) => x.path === path); if (a?.w && Math.abs(a.w / a.h - 2) > 0.05) toast('Consejo: la cabina se ve mejor en una imagen 2:1 (equirectangular) con ventanas transparentes', { ms: 6000 }); await addLayer('cockpit', { props: { path } }); } catch (e) { t.set(`${f.name}: ${e.message}`, 'err'); }
}
async function addVehicle(pack) {
  if (pack) return addLayer('model', { props: { path: pack.file, pack: pack.id, vehicle: true, scale_m: 6, seat: [0, 0, 0], ...(pack.props ? JSON.parse(JSON.stringify(pack.props)) : {}) } });
  const [f] = await pickFile('.glb,.gltf'); if (!f) return; const t = toast(`Cargando ${f.name}…`, { kind: 'busy', sticky: true });
  try { const path = await upload(f); t.close(); const L = await addLayer('model', { props: { path, vehicle: true, scale_m: 6, seat: [0, 0, 0] } }); toast('Estás dentro del vehículo: ajusta Tamaño y Asiento en Editar', { kind: 'ok', ms: 5000 }); return L; } catch (e) { t.set(`${f.name}: ${e.message}`, 'err'); }
}
function addLibrary3D(p) {
  p.append(el('div', { class: 'h' }, 'SGX 3D'));
  for (const [cat, label] of Object.entries(PACK_CATS)) {
    const items = SGX_PACK.filter((x) => x.cat === cat); if (!items.length) continue;
    p.append(el('div', { class: 'sub' }, label), el('div', { class: 'ptiles' }, items.map(packTile)));
  }
  p.append(el('div', { class: 'h' }, 'Inmersión'));
  p.append(el('div', { class: 'sub' }, 'Cabinas 2D: te rodean, ves por las ventanas'), el('div', { class: 'ptiles two' }, Object.keys(COCKPITS).map(cockpitTile)));
  p.append(el('div', { class: 'grid2' }, btn('◫ Mi cabina (PNG 2:1)', addOwnCockpit, '', 'Una imagen 360 con transparencias: lo transparente son las ventanas'), btn('◆ Vehículo 3D (.glb)', () => addVehicle(), 'sgx-btn--ground', 'Sube una nave, carro o trineo: quedas dentro, a escala real')));
}
// inspector for 3D assets (.glb): materials, reflections, animation, and the ride-it (vehicle) mode
function modelSection(L, P, k) {
  const it = S.os?.items.find((x) => x.layer === L); const names = it?.matNames || []; const ml = it?.matList || []; const anims = it?.animNames || [];
  const pack = SGX_PACK.find((x) => x.id === P.pack);
  if (!pack) k.push(field('Archivo', el('span', { class: 'mut', title: P.path || '' }, baseName(P.path) || '—')), btn('Cambiar archivo…', async () => {
    const [f] = await pickFile('.glb,.gltf'); if (!f) return; const t = toast(`Cargando ${f.name}…`, { kind: 'busy', sticky: true });
    try { const path = await upload(f); pushUndo(true); P.path = path; delete P.mats; markDirty(); await rebuildScene(); renderSide(); renderTimeline(); await seek(S.k); t.close(); announce(L); } catch (e) { t.set(`${f.name}: ${e.message}`, 'err'); }
  }));
  const segV = el('div', { class: 'segm' }, [['obj', 'Objeto'], ['veh', 'Vehículo']].map(([v, t]) => el('button', { class: (!!P.vehicle) === (v === 'veh') ? 'on' : '', onclick: () => { if (!!P.vehicle === (v === 'veh')) return; pushUndo(true); P.vehicle = v === 'veh'; if (P.vehicle) { P.scale_m = P.scale_m ?? 6; P.seat = P.seat || [0, 0, 0]; L.anchor = { mode: 'screen', lon_deg: 0, lat_deg: 0 }; } after({ rebuild: true }); renderSide(); } }, t)));
  k.push(field('Modo', segV, P.vehicle ? 'Lo montas: te rodea a escala real' : 'Flota en el 360'));
  if (P.vehicle) {
    const st = P.seat || (P.seat = [0, 0, 0]); const sm = P.scale_m ?? 6; const lim = Math.max(1, sm * 0.6);
    const seatR = (label, i) => { const o = { v: st[i] ?? 0 }; return rng(label, o, 'v', -lim, lim, 0.01, { dp: 2, unit: ' m', rebuild: true, onchange: () => { st[i] = o.v; } }); };
    k.push(rng('Tamaño', P, 'scale_m', 0.5, 80, 0.1, { def: 6, dp: 1, unit: ' m', rebuild: true }), seatR('Asiento ↔', 0), seatR('Asiento ↕', 1), seatR('Asiento adelante', 2),
      rng('Girar modelo', P, 'yaw_deg', -180, 180, 1, { def: 0, dp: 0, unit: '°', rebuild: true }),
      el('div', { class: 'mut' }, 'Horizontal / Vertical / Inclinación (abajo) giran el vehículo y se pueden animar con ◆.'));
  } else k.push(rng('Rotación', P, 'spin_deg_s', -360, 360, 1, { def: 0, dp: 0, unit: '°/s' }));
  if (anims.length) { k.push(field('Animación', sel(P, 'animation', anims.map((n, i) => [String(i), n]), { def: '0', rebuild: true })), rng('Velocidad anim.', P, 'anim_speed', 0, 3, 0.05, { def: 1 })); }
  const mk = [];
  mk.push(field('Tinte', colorPick(P.tint, (c) => { pushUndo(true); if (c) P.tint = c; else delete P.tint; after({ rebuild: true }); renderSide(); }, { clear: true, label: 'Tinte' }), 'Colorea todo el modelo'));
  mk.push(rng('Reflejos', P, 'env', 0, 2, 0.05, { def: 1, rebuild: true }), field('Alambre', chk(P, 'wireframe', { rebuild: true })));
  names.forEach((nm, i) => {
    const ov = (P.mats = P.mats || {})[i] || {}; const set = (key, v) => { pushUndo(true); const o2 = P.mats[i] = { ...(P.mats[i] || {}) }; if (v == null) delete o2[key]; else o2[key] = v; if (!Object.keys(o2).length) delete P.mats[i]; after({ rebuild: true }); };
    const box = el('div', { class: 'matbox' }, el('div', { class: 'matname' }, `${i + 1} · ${nm}`),
      field('Color', colorPick(ov.color, (c) => { set('color', c); renderSide(); }, { clear: true })),
      field('Sin textura', (() => { const c = el('input', { type: 'checkbox' }); c.checked = !!ov.solid; c.onchange = () => set('solid', c.checked || null); return c; })(), 'Color plano, sin la imagen original'),
      rng('Metal', { v: ov.metalness ?? ml[i]?.metalness ?? 0.5 }, 'v', 0, 1, 0.01, {}),
      rng('Rugosidad', { v: ov.roughness ?? ml[i]?.roughness ?? 0.5 }, 'v', 0, 1, 0.01, {}),
      rng('Brillo', { v: ov.glow ?? 0 }, 'v', 0, 3, 0.05, {}));
    // wire the three sliders (rng edits a temp object; copy into the override when moved)
    const rs = box.querySelectorAll('.sgx-range'); [['metalness', rs[0]], ['roughness', rs[1]], ['glow', rs[2]]].forEach(([key, r]) => { r.addEventListener('change', () => set(key, +r.value)); });
    mk.push(box);
  });
  if (!names.length && !it) mk.push(el('div', { class: 'mut' }, 'Cargando materiales…'));
  return mk;
}
function cockpitSection(L, P, k) {
  const ps = el('select', { 'aria-label': 'Cabina' }, [...Object.entries(COCKPITS), ['__own', 'Mi imagen…']].map(([v, t]) => el('option', { value: v }, t)));
  ps.value = P.path ? '__own' : (P.preset || 'nave');
  ps.onchange = async () => { if (ps.value === '__own') { const [f] = await pickFile('image/png,image/webp'); if (!f) { ps.value = P.path ? '__own' : (P.preset || 'nave'); return; } try { const path = await upload(f); pushUndo(true); P.path = path; } catch (e) { toast(e.message, { kind: 'err' }); return; } } else { pushUndo(true); delete P.path; P.preset = ps.value; } after({ rebuild: true }); renderSide(); };
  k.push(field('Cabina', ps), field('Tinte', colorPick(P.tint, (c) => { pushUndo(true); if (c) P.tint = c; else delete P.tint; after({ rebuild: true }); renderSide(); }, { clear: true })));
  if (!P.path) k.push(field('Marcos', colorPick(P.trim || '#fdcc0d', (c) => { pushUndo(true); P.trim = c || undefined; after({ rebuild: true }); renderSide(); })), field('HUD', colorPick(P.hud || '#00ddff', (c) => { pushUndo(true); P.hud = c || undefined; after({ rebuild: true }); renderSide(); })));
  k.push(el('div', { class: 'mut' }, 'Lo transparente son las ventanas. Tu propia cabina: un PNG 2:1 (equirectangular) con transparencias. Horizontal / Vertical giran la cabina.'));
}

// ---------------------------------------------------------------------------------------------- keyframes (any layer property)
// A ◆ next to a property animates it: the first ◆ fixes a key at the playhead; once a property has keys, every change
// writes a key where the playhead is. Keys live in L.keys (frames relative to the layer start, see keys.js).
const KW = [];                                                   // live keyed widgets, refreshed when the playhead moves
const relF = (L) => Math.round(S.k) - (L.start ?? 0);
function refreshKeyWidgets() { for (const f of KW) f(); }
function toggleKey(L, prop) {
  const d = KEY_PROPS[prop]; const f = relF(L); const v = hasKeys(L, prop) ? evalTrack(L.keys[prop], f, d.angle) : d.get(L);
  pushUndo(true);
  if (keyAt(L, prop, f)) { removeKey(L, prop, f); if (!hasKeys(L, prop)) d.set(L, v); }
  else setKey(L, prop, f, v);
  markDirty(); renderTimeline(); refreshKeyWidgets(); renderKeyList(L); draw();
}
function krng(L, prop, min, max, step, o = {}) {
  const d = KEY_PROPS[prop]; const label = o.label || d.label;
  const cur = () => (hasKeys(L, prop) ? evalTrack(L.keys[prop], relF(L), d.angle) : d.get(L));
  const out = el('span', { class: 'sgx-field__value' });
  const i = el('input', { class: 'sgx-range', type: 'range', min, max, step, 'aria-label': label });
  const kb = el('button', { class: 'kbtn', onclick: () => toggleKey(L, prop) }, '◆');
  const show = (v) => { let x = +v; if (d.angle) x = ((((x + 180) % 360) + 360) % 360) - 180; out.textContent = x.toFixed(o.dp ?? 2) + (o.unit || ''); return x; };
  const sync = () => { if (!L.id || !S.project.layers.includes(L)) return; const v = cur(); i.value = show(v); const on = hasKeys(L, prop), at = on && keyAt(L, prop, relF(L));
    kb.className = 'kbtn' + (on ? ' on' : '') + (at ? ' at' : ''); kb.title = at ? 'Quitar la clave de este momento' : on ? 'Añadir una clave en este momento' : 'Animar: fija la primera clave aquí'; kb.setAttribute('aria-label', kb.title); };
  i.oninput = () => { pushUndo(); const v = parseFloat(i.value); show(v); if (hasKeys(L, prop)) { const f = relF(L); setKey(L, prop, f, v, keyAt(L, prop, f)?.e); renderTimelineSoon(); } else d.set(L, v); sync(); after(o); };
  sync(); KW.push(sync);
  return el('div', { class: 'sgx-field kf' }, el('span', { class: 'sgx-field__label' }, label), out, kb, i);
}
let tlSoonT = null;
function renderTimelineSoon() { clearTimeout(tlSoonT); tlSoonT = setTimeout(renderTimeline, 120); }
function seekKey(L, dir) {
  const f = relF(L); const fs = allKeyFrames(L); const t = dir < 0 ? fs.filter((x) => x < f).pop() : fs.find((x) => x > f);
  if (t == null) { toast(dir < 0 ? 'No hay claves antes' : 'No hay claves después', { ms: 1500 }); return; }
  if (S.playing) pause(); seek((L.start ?? 0) + t);
}
let keyListBox = null;
function renderKeyList(L) {
  if (!keyListBox || !keyListBox.isConnected) return; keyListBox.innerHTML = '';
  const fs = allKeyFrames(L);
  if (!fs.length) { keyListBox.append(el('div', { class: 'mut' }, 'Sin claves. Toca ◆ junto a Horizontal, Tamaño, Opacidad… o graba el movimiento.')); return; }
  for (const f of fs) {
    const props = Object.keys(L.keys).filter((p) => keyAt(L, p, f)); const e0 = keyAt(L, props[0], f)?.e || 'smooth';
    const es = el('select', { 'aria-label': 'Curva hasta la siguiente clave', title: 'Curva hasta la siguiente clave' }, Object.entries(EASES).map(([v, t]) => el('option', { value: v }, t))); es.value = e0;
    es.onchange = () => { pushUndo(true); for (const p of props) keyAt(L, p, f).e = es.value; markDirty(); draw(); };
    keyListBox.append(el('div', { class: 'keyrow' + (f === relF(L) ? ' on' : '') },
      el('button', { class: 'rowbtn', onclick: () => { if (S.playing) pause(); seek((L.start ?? 0) + f); }, title: 'Ir a esta clave' }, el('span', {}, `◆ ${fmtT((L.start ?? 0) + f)}`), el('b', {}, props.map((p) => KEY_PROPS[p]?.label || p).join(' · '))),
      es, btn('×', () => { pushUndo(true); for (const p of props) removeKey(L, p, f); markDirty(); renderTimeline(); refreshKeyWidgets(); renderKeyList(L); draw(); }, 'dng', 'Borrar esta clave')));
  }
}
function keysSection(L) {
  keyListBox = el('div', { class: 'keylist' }); setTimeout(() => renderKeyList(L), 0);
  const movable = L.type !== 'effect' && (L.anchor?.mode || 'screen') !== 'track' && !(L.type === 'particles' && (L.props?.coverage ?? 'sphere') === 'sphere');
  return sec('Claves (keyframes)', [
    chips(btn('◀ Clave', () => seekKey(L, -1), '', 'Clave anterior'), btn('Clave ▶', () => seekKey(L, 1), '', 'Clave siguiente'),
      movable ? btn(S.rec?.kind === 'layer' && S.rec.id === L.id ? '■ Parar' : '⏺ Grabar movimiento', () => (S.rec ? stopRec() : startRec('layer', L)), 'rec', 'Reproduce y arrastra en el visor: la capa sigue tu dedo y se graban las claves') : null,
      hasKeys(L) ? btn('Quitar animación', () => { pushUndo(true); for (const p of Object.keys(L.keys)) KEY_PROPS[p]?.set(L, evalTrack(L.keys[p], relF(L), KEY_PROPS[p].angle)); delete L.keys; markDirty(); renderTimeline(); renderSide(); draw(); }, 'dng') : null),
    keyListBox], hasKeys(L));
}

// ---------------------------------------------------------------------------------------------- recording (camera / layer motion)
// Camera: play and look around; where you look becomes the front of the film (aim keys on each clip).
// Layer: play and drag on the viewer; the selected layer follows your finger (lon/lat keys).
function startRec(kind, L) {
  if (!S.tl || !total()) return;
  if (S.flat) toggleFlat();
  if (S.playing) pause();
  pushUndo(true);
  const aimBefore = {}; for (const c of S.project.clips) aimBefore[c.id] = normAimKeys(c.aim?.keys);
  S.rec = { kind, id: L?.id, samples: [], aimBefore, last: -1 };
  if (kind === 'camera') { S.rec.yaw0 = S.yaw; S.rec.pitch0 = S.pitch; }
  else if (kind === 'reframe') { S.rec.oldKeys = JSON.parse(JSON.stringify(S.project.reframe?.keys || {})); S.rf.free = false; }
  else S.rec.oldKeys = L.keys ? JSON.parse(JSON.stringify(L.keys)) : null;
  document.documentElement.classList.add('recording'); renderRecUI(); renderRfBar();
  toast(kind === 'camera' ? 'Grabando cámara: mira alrededor arrastrando el visor. Pausa para terminar.' : kind === 'reframe' ? 'Grabando encuadre: apunta arrastrando el visor (zoom con rueda o pellizco). Pausa para terminar.' : 'Grabando: arrastra en el visor y la capa te sigue. Pausa para terminar.', { kind: 'busy', ms: 3500 });
  play();
}
function recSample() {
  const R = S.rec; if (!R || !S.playing) return; const kk = Math.round(S.k); if (kk === R.last) return; R.last = kk;
  if (R.kind === 'reframe') { const c = rfCurrent(); R.samples.push({ f: kk, lon: c.lon, lat: c.lat, fov: c.fov }); return; }
  if (R.kind === 'camera') {
    const c = activeClipAt(kk); if (!c || isTitleClip(c.cfg)) return;
    const f = Math.round(srcF(c, kk)); const [y0, p0, r0] = aimAngles(R.aimBefore[c.id] || [], f);
    const w = qapply(qconj(aimQuatFromAngles(y0, p0, r0)), viewDir());
    R.samples.push({ clip: c.id, f, yaw: -Math.atan2(w[0], w[2]) * R2D, pitch: Math.asin(clamp(w[1], -1, 1)) * R2D, roll: r0 });
  } else {
    const L = S.project.layers.find((l) => l.id === R.id); if (!L || !R.ptr) return;
    if (kk < (L.start ?? 0) || kk >= (L.end ?? total())) return;
    let d = pickDir(R.ptr[0], R.ptr[1]);
    if ((L.anchor?.mode || 'screen') === 'world') { const c = (L.anchor.clip && S.tl.clips.find((x) => x.id === L.anchor.clip)) || activeClipAt(kk); if (!c) return; d = c.plan.outputToWorld(clamp(srcF(c, kk), 0, c.plan.n - 1), d); }
    const [lon, lat] = dirToLonlat(d); R.samples.push({ f: kk - (L.start ?? 0), lon, lat: clamp(lat, -85, 85) });
    // show it moving right away (the keys are written when you stop)
    L.anchor.lon_deg = lon; L.anchor.lat_deg = lat; if (L.keys) { delete L.keys.lon; delete L.keys.lat; }
  }
}
function stopRec() {
  const R = S.rec; if (!R) return; S.rec = null; document.documentElement.classList.remove('recording');
  if (S.playing) { AUDIO.stop(); S.playing = false; $('#bPlay').textContent = '▶'; for (const v of Object.values(S.videos)) v.pause(); }
  let n = 0;
  if (R.kind === 'reframe') {
    if (R.samples.length > 1) {
      const f0 = R.samples[0].f, f1 = R.samples[R.samples.length - 1].f; const Rf = (S.project.reframe = { ...REFRAME_DEFAULTS, ...(S.project.reframe || {}) }); Rf.keys = Rf.keys || {};
      const fp = Rf.mode === 'normal' ? 'fov' : 'pfov';
      for (const [p, tol, ang] of [['lon', 0.6, true], ['lat', 0.5, false], [fp, 0.8, false]]) {
        const old = (R.oldKeys?.[p] || []).filter((x) => x.f < f0 - 0.5 || x.f > f1 + 0.5);
        const ks = simplify(R.samples.map((x) => ({ f: x.f, v: x[p === 'pfov' ? 'fov' : p] })), tol, ang).map((x) => ({ ...x, e: 'smooth' }));
        Rf.keys[p] = old.concat(ks).sort((a, b) => a.f - b.f); n += ks.length;
      }
    }
    S.rf.free = false; renderRecUI(); renderRfBar(); markDirty(); seek(S.k);
    if (n) toast(`Encuadre grabado: ${Math.round(n / 3)} claves`, { kind: 'ok', action: { label: 'Deshacer', fn: undo } }); else { toast('No se grabó nada: apunta mientras se reproduce', { ms: 3000 }); undo(); }
    return;
  }
  if (R.kind === 'camera') {
    const by = {}; for (const s of R.samples) (by[s.clip] = by[s.clip] || []).push(s);
    for (const [cid, ss] of Object.entries(by)) {
      if (ss.length < 2) continue; const C = clipCfg(cid); const f0 = ss[0].f, f1 = ss[ss.length - 1].f;
      const ky = simplify(ss.map((s) => ({ f: s.f, v: s.yaw })), 0.8, true), kp = simplify(ss.map((s) => ({ f: s.f, v: s.pitch })), 0.6);
      const fs = [...new Set([...ky, ...kp].map((x) => x.f))].sort((a, b) => a - b);
      const keep = (R.aimBefore[cid] || []).filter((x) => x.f < f0 - 0.5 || x.f > f1 + 0.5);
      const roll = ss[0].roll || 0;
      const nk = fs.map((f) => ({ f, yaw: +evalTrack(ky, f, true).toFixed(2), pitch: +evalTrack(kp, f).toFixed(2), roll }));
      C.aim = { ...(C.aim || {}), keys: keep.concat(nk).sort((a, b) => a.f - b.f) }; n += nk.length;
    }
    S.yaw = 0; S.pitch = 0; rebuildTimeline();
  } else {
    const L = S.project.layers.find((l) => l.id === R.id);
    if (L && R.samples.length) {
      const f0 = R.samples[0].f, f1 = R.samples[R.samples.length - 1].f;
      for (const [p, key, tol, ang] of [['lon', 'lon', 0.35, true], ['lat', 'lat', 0.35, false]]) {
        const old = (R.oldKeys?.[p] || []).filter((x) => x.f < f0 - 0.5 || x.f > f1 + 0.5);
        const ks = simplify(R.samples.map((s) => ({ f: s.f, v: s[key] })), tol, ang);
        L.keys = L.keys || {}; L.keys[p] = old.concat(ks).sort((a, b) => a.f - b.f); n += ks.length;
      }
    }
  }
  renderRecUI(); markDirty(); renderTimeline(); renderSide(); seek(S.k);
  if (n) toast(R.kind === 'camera' ? `Cámara grabada: ${n} claves. Lo que miraste queda al frente.` : `Movimiento grabado: ${n} claves`, { kind: 'ok', action: { label: 'Deshacer', fn: undo } });
  else { toast(R.kind === 'camera' ? 'No se grabó nada (reproduce sobre un video 360)' : 'No se grabó nada: arrastra en el visor mientras se reproduce', { ms: 3500 }); undo(); }
}
function renderRecUI() {
  const b = $('#bRec'); if (!b) return; const on = S.rec?.kind === 'camera';
  b.classList.toggle('is-active', !!S.rec); b.innerHTML = on ? '■ <span class="lbl">Parar</span>' : '⏺ <span class="lbl">Cámara</span>';
  b.title = on ? 'Parar la grabación' : 'Grabar cámara: reproduce y mira alrededor; lo que miras queda al frente';
}

// ---------------------------------------------------------------------------------------------- 3D lighting (project-wide)
function lightingSection() {
  const L = S.project.lighting || (S.project.lighting = { mode: 'rig', brightness: 1, fill: 1 });
  return sec('Luz 3D', [field('Modo', seg(L, 'mode', [['rig', 'Estudio'], ['soft', 'Suave']], { def: 'rig', rebuild: true })),
    rng('Brillo', L, 'brightness', 0, 3, 0.05, { def: 1, rebuild: true }), (L.mode || 'rig') === 'rig' ? rng('Relleno', L, 'fill', 0, 2, 0.05, { def: 1, rebuild: true }) : null,
    el('div', { class: 'mut' }, 'Estudio: luz principal y relleno fijas a la cámara.')].filter(Boolean), false);
}

// ---------------------------------------------------------------------------------------------- VR (WebXR)
async function setupVR() {
  const b = $('#bVR'); if (!b) return;
  let ok = false; try { ok = !!navigator.xr && await navigator.xr.isSessionSupported('immersive-vr'); } catch (e) { ok = false; }
  b.hidden = !ok; S.vrOk = ok; b.title = ok ? 'Ver en tu visor VR (Quest, etc.)' : 'Abre esta página en el navegador de tu visor VR (Quest Browser) para verla en VR';
  b.onclick = async () => {
    if (!ok) { toast('Abre esta página en el navegador de un visor VR.', { ms: 7000 }); return; }
    if (renderer.xr.isPresenting) { renderer.xr.getSession()?.end(); return; }
    try {
      const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
      renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local'); await renderer.xr.setSession(session);
      const ctl = renderer.xr.getController(0); ctl.addEventListener('select', () => (S.playing ? pause() : play()));
      session.addEventListener('end', () => { renderer.xr.enabled = false; resize(); toast('Saliste de VR'); });
      play(); toast('En VR: gatillo = reproducir / pausar', { ms: 4000 });
    } catch (e) { toast('No se pudo entrar en VR: ' + e.message, { kind: 'err' }); }
  };
}

// ---------------------------------------------------------------------------------------------- import (a feature, not a gate)
function dataUriToBlobUrl(uri) {
  const [head, b64] = uri.split(','); const mime = /data:([^;]+)/.exec(head)[1]; const bin = atob(b64); const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const blob = new Blob([u8], { type: mime }); const url = URL.createObjectURL(blob); return Object.assign(new String(url), { blob });
}
function probeVideo(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file); const v = document.createElement('video'); v.preload = 'metadata'; v.muted = true; v.src = url;
    v.onloadedmetadata = () => res({ url, duration: v.duration, w: v.videoWidth, h: v.videoHeight });
    v.onerror = () => rej(new Error(file.name + ': el navegador no puede leer este video (prueba un proxy .mp4 H.264 o .webm).'));
  });
}
// import report (P1-3): low bitrate for the size, sparse keyframes with little bitrate (pulses), already 50/60 fps
function ingestWarn(m) {
  const s = m.stream; if (!s) return; const w = m.an.source.width || 0; const msgs = [];
  const need = w >= 7000 ? 90 : w >= 5000 ? 60 : w >= 3500 ? 30 : 10;
  if (s.mbps && s.mbps < need) msgs.push(`bitrate bajo para ${w} px de ancho: ${s.mbps.toFixed(0)} Mbps (esperado ≥ ${need}). ¿Es un 4K escalado? Re-exporta del original.`);
  if (s.gop_s && s.gop_s <= 1.05 && s.mbps && s.mbps < need * 1.5) msgs.push(`un fotograma clave cada ${s.gop_s.toFixed(1)} s con poco bitrate: va a «pulsar» cada segundo.`);
  if (s.fps >= 45) msgs.push(`ya está a ${s.fps.toFixed(2)} fps: no se interpola con RIFE (se usan sus cuadros reales).`);
  m.ingest = { ...s, warnings: msgs };
  if (msgs.length) toast(`${short(m.name, 24)}: ${msgs[0]}`, { kind: msgs[0].startsWith('ya está') ? 'ok' : 'err', ms: 12000 });
}
// fps, bitrate and keyframe spacing straight from the container (no decoding): with stabilization on demand most videos
// are never analyzed, so the timeline must not assume 30 fps (Vía Libre is 59.94)
async function probeStream(file, dbg) {
  try {
    const input = new MBInput({ formats: MB_FORMATS, source: new MBBlob(file) }); const tr = await input.getPrimaryVideoTrack(); if (!tr) return null;
    const st = await tr.computePacketStats(240); const dur = await tr.computeDuration();
    const gaps = [];
    try { const sink = new MBPackets(tr); let p = await sink.getFirstPacket({ metadataOnly: true }); let last = null;
      for (let i = 0; p && i < 40; i++) { if (last != null) gaps.push(p.timestamp - last); last = p.timestamp; p = await sink.getNextKeyPacket(p, { metadataOnly: true }); } } catch (e) { /* GOP unknown */ }
    gaps.sort((a, b) => a - b);
    return { fps: st.averagePacketRate || 0, mbps: st.averageBitrate ? st.averageBitrate / 1e6 : (file.size * 8 / 1e6) / (dur || 1), gop_s: gaps.length ? gaps[gaps.length >> 1] : null, codec: tr.codec || '', duration: dur };
  } catch (e) { if (dbg) throw e; return null; }
}
function syntheticAnalysis(name, probe) {
  const fpsV = probe.fps > 1 ? probe.fps : 30, n = Math.max(2, Math.round(probe.duration * fpsV));
  return { version: 1, synthetic: true, source: { path: name, width: probe.w, height: probe.h, fps: fpsV, frames: n }, proxy: { path: name, width: probe.w, height: probe.h },
    shots: [{ start: 0, end: n, up: [0, 1, 0], up_source: 'none', up_confidence: 0 }], quat: Array.from({ length: n }, () => [0, 0, 0, 1]), inliers: new Array(n).fill(0), tracks: [] };
}
const stemOf = (x) => baseName(x).toLowerCase().replace(/\.(analysis\.json|proxy\.(mp4|webm)|mp4|webm|mov|m4v|json)$/, '');
// at.dir / at.frame: where the files were dropped (viewer / timeline)
async function importFiles(list, at = {}) {
  const files = [...list]; if (!files.length) return;
  const vids = [], ans = [], assets = []; let proj = null; const bad = [];
  for (const f of files) {
    const n = f.name.toLowerCase();
    if (n.endsWith('.json')) {
      let j; try { j = JSON.parse(await f.text()); } catch (e) { bad.push(`${f.name}: no es un JSON válido`); continue; }
      if (j.type === 'sgx360-review') { await importReviewText(JSON.stringify(j), f.name); continue; }
      if (j.type === 'sgx360-tourstats' || (Array.isArray(j) && j[0]?.type === 'sgx360-tourstats')) { await importStatsData(j, f.name); continue; }
      if (j.quat && j.shots) ans.push({ name: f.name, an: j }); else if (j.clips) proj = j; else bad.push(`${f.name}: JSON que no es ni análisis ni proyecto`);
    } else if (/\.zip$/.test(n)) { await importPackage(f); continue; }
    else if (/\.(mp4|webm|mov|m4v)$/.test(n)) vids.push(f);
    else if (/\.cube$/.test(n)) { await (async () => { const t = toast(`Cargando ${f.name}…`, { kind: 'busy', sticky: true }); try { const path = await upload(f); await loadLut(path, assetUrl(path)); t.close(); await addLayer('effect', { start: 0, end: total(), fade_in: 0, fade_out: 0, props: { kind: 'lut', path, strength: 1 } }, { frame: 0 }); } catch (e) { t.set(`${f.name}: ${e.message}`, 'err'); } })(); }
    else if (/\.(png|jpe?g|webp|gif|svg|glb|gltf)$/.test(n) || AUDIO_EXT.test(n)) assets.push(f);
    else bad.push(`${f.name}: tipo no soportado (usa video 360, imagen, .glb o audio)`);
  }
  for (const b of bad) toast(b, { kind: 'err' });
  const panos = [];                                                                       // equirect 360 photos -> scenes
  for (const f of [...assets]) if (/\.(jpe?g|png|webp)$/i.test(f.name) && !at?.layer && isPanoSize(await imgSize(f))) { panos.push(f); assets.splice(assets.indexOf(f), 1); }
  if (panos.length) await addPhotoFiles(panos);
  if (assets.length) await addAssetFiles(assets, at);
  if (!vids.length && !ans.length && !proj) return;
  pushUndo(true);
  const used = new Set(); const newKeys = [];
  const findVid = (a) => vids.find((v) => !used.has(v) && baseName(a.an.proxy?.path).toLowerCase() === v.name.toLowerCase()) || vids.find((v) => !used.has(v) && stemOf(v.name) === stemOf(a.name)) || (vids.length === 1 && ans.length === 1 ? vids[0] : null);
  const vt = vids.length ? toast(`Leyendo ${vids.length} video(s)…`, { kind: 'busy', sticky: true }) : null;
  for (const a of ans) {
    const v = findVid(a); if (!v) { toast(`${a.name}: falta su video proxy. Arrástralos juntos.`, { kind: 'err' }); continue; } used.add(v);
    const p = await probeVideo(v).catch((e) => { toast(e.message, { kind: 'err', sticky: true }); return null; }); if (!p) continue;
    const ps = await probeStream(v); if (ps) Object.assign(p, { fps: ps.fps, stream: ps });
    if (S.media[a.name]) continue;
    S.media[a.name] = { key: a.name, name: v.name, an: a.an, url: p.url, file: v, synthetic: false }; newKeys.push(a.name);
  }
  const relinked = [];
  for (const v of vids) {                                     // a video the project was waiting for (cloud project, too big to store)
    const m = Object.values(S.media).find((x) => x.missing && x.name.toLowerCase() === v.name.toLowerCase()); if (!m || used.has(v)) continue;
    const p = await probeVideo(v).catch((e) => { toast(e.message, { kind: 'err', sticky: true }); return null; }); if (!p) continue;
    const ps = await probeStream(v); if (ps) Object.assign(p, { fps: ps.fps, stream: ps });
    used.add(v); Object.assign(m, { url: p.url, file: v, missing: false }); if (m.synthetic && p.fps) { m.an = syntheticAnalysis(m.name, p); m.stream = p.stream; ingestWarn(m); }
    for (const c of S.project.clips) if (c.analysis === m.key && S.videos[c.id]) { S.videos[c.id].pause(); S.textures[c.id]?.dispose(); delete S.videos[c.id]; delete S.textures[c.id]; }
    relinked.push(m);
  }
  if (relinked.length) { thumbsReset(relinked); await rebuildAll(); toast(`${relinked.map((m) => m.name).join(', ')} vinculado(s) de nuevo`, { kind: 'ok' }); for (const m of relinked) if (m.synthetic && S.project.auto_stabilize) runAnalysis(m.key); }
  for (const v of vids) {                                     // video without analysis -> editable right away, analysed in the background
    if (used.has(v)) continue; const p = await probeVideo(v).catch((e) => { toast(e.message, { kind: 'err', sticky: true }); return null; }); if (!p) continue;
    const key = stemOf(v.name) + '.analysis.json'; if (S.media[key]) continue;
    const ps = await probeStream(v); if (ps) Object.assign(p, { fps: ps.fps, stream: ps });
    S.media[key] = { key, name: v.name, an: syntheticAnalysis(v.name, p), url: p.url, file: v, synthetic: true, stream: p.stream || null }; newKeys.push(key);
    ingestWarn(S.media[key]);
  }
  vt?.close();
  if (proj) {
    for (const c of proj.clips) {
      if (isTitleClip(c)) continue;
      const key = Object.keys(S.media).find((k) => k.toLowerCase() === baseName(c.analysis).toLowerCase()) || (Object.keys(S.media).length === 1 ? Object.keys(S.media)[0] : null);
      if (!key) { toast(`Falta ${short(baseName(c.analysis), 22)}: arrástralo con el proyecto.`, { kind: 'err', sticky: true }); return; }
      c.analysis = key;
    }
    proj.layers = proj.layers || []; delete proj._base; S.project = proj; S.sel = S.selClip = S.selTrans = null; S.k = 0;
    await rebuildAll(); markDirty(); await seek(0); toast(`Proyecto cargado: ${proj.clips.length} clips, ${proj.layers.length} capas`, { kind: 'ok' });
    return;
  }
  for (const k of newKeys) {
    await addClipFromMedia(k);
    const m = S.media[k]; const c = S.tl.clips.find((x) => x.cfg.analysis === k && x.id === S.selClip);
    if (c) await seek(c.off);
    toast(`${short(m.name, 20)} añadido · ${fmtT(c?.off ?? 0)}`, { kind: 'ok', ms: 8000, action: { label: 'Ver', fn: () => { setTab('media'); if (c) { selectClip(c.id); seek(c.off); } } } });
    if (m.synthetic && S.project.auto_stabilize) runAnalysis(k);           // stabilization only on demand (project setting, off)
    runProxy(k);
  }
}
const safeImport = (list, at) => importFiles(list, at).catch((e) => { console.error(e); toast('Error al importar: ' + e.message, { kind: 'err', sticky: true }); });
$('#bImport').onclick = () => $('#importIn').click();
$('#importIn').onchange = (e) => { safeImport([...e.target.files]); e.target.value = ''; };

// ---- drag & drop (files from the computer, and tiles from the library): viewer = place there, timeline = start there
function dropMarks(e, label) {
  const v = $('#view'), t = $('#tl'), mk = $('#dropmark'), ln = $('#tldrop');
  if (!e) { v.classList.remove('dropping'); t.classList.remove('dropping'); mk.hidden = true; ln.hidden = true; return; }
  const inV = !!e.target.closest?.('#view') && !e.target.closest('#mini'), inT = !!e.target.closest?.('#tl');
  v.classList.toggle('dropping', inV); t.classList.toggle('dropping', inT);
  if (inV) { const r = v.getBoundingClientRect(); mk.hidden = false; mk.style.left = e.clientX - r.left + 'px'; mk.style.top = e.clientY - r.top + 'px'; mk.querySelector('span').textContent = label ? `${label} · aquí` : 'Soltar aquí'; } else mk.hidden = true;
  if (inT) { const f = frameAtX(e.clientX); ln.hidden = false; ln.style.left = LW + f * ppf() + 'px'; ln.querySelector('span').textContent = `${label || 'aquí'} · ${fmtT(f)}`; } else ln.hidden = true;
}
function dropTarget(e) {                                       // -> {dir} | {frame} | {}
  if (e.target.closest?.('#view') && !e.target.closest('#mini')) { const r = cv.getBoundingClientRect(); return { dir: pickDir(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1)) }; }
  if (e.target.closest?.('#tl')) return { frame: frameAtX(e.clientX) };
  return {};
}
(() => {
  let depth = 0; const dz = $('#drop');
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', (e) => { if (!hasFiles(e) && !S.dragSpec) return; e.preventDefault(); depth++; if (hasFiles(e)) dz.hidden = false; });
  addEventListener('dragover', (e) => { if (!hasFiles(e) && !S.dragSpec) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; dropMarks(e, S.dragSpec?.label || (hasFiles(e) ? 'archivo' : '')); });
  addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) { dz.hidden = true; dropMarks(null); } });
  addEventListener('drop', (e) => {
    if (!hasFiles(e) && !S.dragSpec) return; e.preventDefault(); depth = 0; dz.hidden = true;
    const at = dropTarget(e); const spec = S.dragSpec; S.dragSpec = null; dropMarks(null); document.body.classList.remove('dragging-sgx');
    if (spec) { if (at.dir || at.frame != null) dropSpec(spec, at); return; }
    safeImport([...e.dataTransfer.files], at);
  });
})();


// ---------------------------------------------------------------------------------------------- Rápido (streamline) mode
// One column of steps: your clips → a style → a few global settings → export. A style is applied to the whole film the
// same way (every cut, one look, the same effects); everything it makes is tagged owner:'style' so it can be re-applied or
// refined in Studio without touching your own layers.
const STYLES = {
  portal:  { name: 'Portal SGX', desc: 'Portales con logo · intro y outro', sw: ['#fdcc0d', '#0838ff', '#050505'], trans: ['portal_mesh'], sec: 1.6, look: { kind: 'color', exposure: -0.05, contrast: 1.1, saturation: 0.95, temperature: 0.1 }, fx: [{ kind: 'vignette', strength: 0.5, inner_deg: 80, outer_deg: 160 }], amb: 'specks', intro: true, outro: true },
  cine:    { name: 'Cine suave', desc: 'Fundidos largos · grano fino', sw: ['#d8c3a5', '#3b3b3b', '#8e7f6a'], trans: ['crossfade'], sec: 1.2, look: { kind: 'color', exposure: -0.1, contrast: 1.15, saturation: 0.85, temperature: 0.15 }, fx: [{ kind: 'grain', amount: 0.22 }, { kind: 'vignette', strength: 0.6, inner_deg: 70, outer_deg: 150 }] },
  energia: { name: 'Energía', desc: 'Swipes rápidos · aberración', sw: ['#ff3c6e', '#00ddff', '#fdcc0d'], trans: ['swipe_left', 'swipe_right', 'swipe_up', 'whip_pan'], sec: 0.45, look: { kind: 'color', contrast: 1.2, saturation: 1.3 }, fx: [{ kind: 'chroma', strength_deg: 0.25 }] },
  docu:    { name: 'Documental', desc: 'A negro · color natural', sw: ['#9aa7b0', '#050505', '#e8e8e8'], trans: ['fade_black'], sec: 1, look: { kind: 'color', contrast: 1.05, saturation: 1 }, fx: [] },
  espacio: { name: 'Espacio profundo', desc: 'Hiperespacio + escenas de espacio', sw: ['#0b1530', '#14d9ff', '#5a2a8a'], trans: ['warp'], sec: 1.2, look: { kind: 'color', contrast: 1.1, saturation: 1.05, temperature: -0.2 }, fx: [{ kind: 'flare', intensity: 0.5, lon_deg: 40, lat_deg: 25 }], amb: 'specks', spaces: true, intro: true },
  retro:   { name: 'Retro VHS', desc: 'Glitch · scanlines · grano', sw: ['#ff00a8', '#00ffd0', '#222222'], trans: ['glitch'], sec: 0.5, look: { kind: 'color', contrast: 1.1, saturation: 1.15, hue_deg: -6 }, fx: [{ kind: 'scanlines', strength: 0.35 }, { kind: 'grain', amount: 0.35 }, { kind: 'chroma', strength_deg: 0.45 }] },
  sunset:  { name: 'Atardecer', desc: 'Luma · luz cálida', sw: ['#ff8a3d', '#2a1846', '#ffd27a'], trans: ['luma', 'dissolve'], sec: 1.2, look: { kind: 'color', temperature: 0.7, saturation: 1.2, exposure: 0.05, hue_deg: 8 }, fx: [{ kind: 'leak', color: '#ff9a3c', intensity: 0.35, speed: 0.2 }] },
  limpio:  { name: 'Limpio', desc: 'Cortes directos · sin efectos', sw: ['#ffffff', '#9a9a9a', '#050505'], trans: ['cut'], sec: 0, look: null, fx: [] },
};
const AMBIENCE = { none: 'Ninguno', specks: 'Plancton', sparkles: 'Destellos', snow: 'Nieve', embers: 'Brasas', fireflies: 'Luciérnagas' };
function quickState() {
  const q = S.project.quick || (S.project.quick = {});
  return Object.assign(q, { style: q.style ?? 'portal', sec: q.sec ?? null, fx: q.fx ?? 1, stab: q.stab ?? true, sigma: q.sigma ?? 20, horizon: q.horizon ?? true,
    intro: q.intro ?? null, outro: q.outro ?? null, title: q.title ?? (S.project.titles?.intro?.title || 'MI VIDEO 360'), credits: q.credits ?? (S.project.titles?.outro?.credits || 'Una producción de Spatialgineers'), amb: q.amb ?? null, logo: q.logo ?? 'logo_sgx' });
}
let quickT = null, quickBusy = false;
function quickReapply() { if (S.mode !== 'quick' || !S.project.quick?.applied) return; clearTimeout(quickT); quickT = setTimeout(() => applyStyle({ quiet: true }), 350); }
async function applyStyle(o = {}) {
  if (quickBusy) return; quickBusy = true;
  try {
    const q = quickState(); const st = STYLES[q.style] || STYLES.portal; const P = S.project; const F = fps();
    const real = P.clips.filter((c) => !isTitleClip(c));
    if (!real.length) { toast('Primero añade tus videos 360.', { kind: 'err' }); return; }
    if (!o.noUndo) pushUndo(true);
    // 1. remove what the previous style made (spaces between clips + style layers)
    const snap0 = snapTiming();
    for (const c of P.clips.filter((x) => /^qs\d+$/.test(x.id))) { const tl = P.timeline, i = tl.findIndex((x) => x.clip === c.id); if (i >= 0) tl.splice(tl[i - 1]?.transition ? i - 1 : i, tl[i - 1]?.transition ? 2 : 1); }
    P.clips = P.clips.filter((x) => !/^qs\d+$/.test(x.id)); P.layers = P.layers.filter((l) => l.owner !== 'style' && !/^qs\d+$/.test(l.owner || ''));
    applyRetime(snap0);
    // 2. intro / outro
    const wantIntro = q.intro ?? (!!st.intro || P.clips.some((c) => c.id === 'intro')), wantOutro = q.outro ?? (!!st.outro || P.clips.some((c) => c.id === 'outro'));
    const shape = q.logo || 'logo_sgx';
    if (wantIntro) await buildTitles('intro', { ...TITLE_DEFAULTS.intro, ...(P.titles?.intro || {}), title: q.title, shape, transition: st.trans[0] === 'cut' ? 'crossfade' : 'portal_mesh' }, { quiet: true }); else if (P.clips.some((c) => c.id === 'intro')) { const sn = snapTiming(); removeTitlePart('intro'); applyRetime(sn); }
    if (wantOutro) await buildTitles('outro', { ...TITLE_DEFAULTS.outro, ...(P.titles?.outro || {}), credits: q.credits, shape, transition: st.trans[0] === 'cut' ? 'crossfade' : 'portal_mesh' }, { quiet: true }); else if (P.clips.some((c) => c.id === 'outro')) { const sn = snapTiming(); removeTitlePart('outro'); applyRetime(sn); }
    // 3. spaces between clips (style "Espacio profundo")
    if (st.spaces) {
      const snap = snapTiming(); let n = 1; const tl = P.timeline;
      for (let i = 0; i < tl.length; i++) {
        const a = tl[i]?.clip, b = tl[i + 2]?.clip; if (!a || !b || !tl[i + 1]?.transition) continue;
        const A = clipCfg(a), B = clipCfg(b); if (isTitleClip(A) || isTitleClip(B)) continue;
        const id = 'qs' + n++; P.clips.push({ id, kind: 'title', name: 'Espacio ' + (n - 1), frames: Math.round(F * 2.5), background: { ...SPACE_PRESETS.space[1], seed: n * 977 } });
        tl.splice(i + 2, 0, { clip: id }, { transition: transitionDefaults('crossfade') }); i += 2;
      }
      applyRetime(snap);
    }
    // 4. every cut between your clips (and spaces) gets the style's transition
    const sec = q.sec ?? st.sec; let ti = 0;
    for (let i = 0; i < P.timeline.length; i++) {
      const it = P.timeline[i]; if (!it.transition) continue; const a = clipCfg(P.timeline[i - 1]?.clip), b = clipCfg(P.timeline[i + 1]?.clip);
      if (!a || !b || a.id === 'intro' || b.id === 'outro') continue;
      if (/^qs\d+$/.test(b.id) || /^qs\d+$/.test(a.id)) { if (/^qs\d+$/.test(b.id)) { const d = transitionDefaults('warp'); Object.assign(it.transition, d, { frames: Math.round(F * Math.max(0.6, sec || 1)) }); } else Object.assign(it.transition, transitionDefaults('crossfade'), { frames: Math.round(F * 0.8) }); continue; }
      const type = st.trans[ti++ % st.trans.length];
      if (type === 'cut') { Object.assign(it.transition, { type: 'crossfade', frames: 0, params: {} }); continue; }
      const d = transitionDefaults(type); it.transition.type = type; it.transition.params = d.params; if (d.params && 'edge' in d.params) d.params.edge = brand().colors.primary; if (d.params && 'color' in d.params && S.project.kit) d.params.color = brand().colors.dark; if (type === 'portal_mesh') { if (shape === '__kit') it.transition.params.image = brand().logo; else it.transition.params.shape = shape; }
      it.transition.frames = Math.max(1, Math.round(F * (sec || d.frames / F)));
    }
    const snapT = snapTiming(); applyRetime(snapT);
    // keep transitions shorter than their clips
    rebuildTimeline();
    S.tl.trans.forEach((tr, i) => { if (!tr) return; const A = S.tl.clips[i], B = S.tl.clips[i + 1]; const mx = Math.max(0, Math.min(A.L, B.L) - 2); if ((tr.frames | 0) > mx) tr.frames = mx; });
    rebuildTimeline();
    // 5. look + effects + ambience over the whole film
    const tot = total(); const mk = (props) => ({ id: newId('st'), owner: 'style', type: 'effect', start: 0, end: tot, opacity: 1, fade_in: 0, fade_out: 0, props });
    if (st.look) P.layers.push(mk({ ...st.look }));
    for (const f of st.fx) { const p = { ...f }; for (const k of ['amount', 'strength_deg', 'strength', 'intensity']) if (typeof p[k] === 'number' && !(p.kind === 'vignette' && k !== 'strength')) p[k] = +(p[k] * q.fx).toFixed(3); P.layers.push(mk(p)); }
    const amb = q.amb ?? st.amb ?? 'none';
    if (amb !== 'none') P.layers.push({ id: newId('st'), owner: 'style', type: 'particles', start: 0, end: tot, opacity: 1, fade_in: 20, fade_out: 20, size_deg: 180, roll_deg: 0, anchor: { mode: 'screen', lon_deg: 0, lat_deg: 0 }, props: { preset: amb, count: amb === 'specks' ? 400 : 500, size: amb === 'specks' ? 0.14 : 0.1, coverage: 'sphere' } });
    // 6. stabilization for every clip
    for (const c of P.clips.filter((x) => !isTitleClip(x))) { const m = mediaOf(c); c.stabilize = { ...(c.stabilize || {}), enabled: q.stab && !m.synthetic, sigma: q.sigma, horizon: q.horizon ? 0.85 : 0 }; }
    q.applied = true;
    S.sel = S.selTrans = null; await rebuildAll(); markDirty();
    if (!o.quiet) toast(`Estilo ${st.name} aplicado a toda la película`, { kind: 'ok', action: { label: 'Deshacer', fn: undo } });
  } finally { quickBusy = false; renderQuick(); }
}
function renderQuick() {
  const p = $('#quick'); if (!p || S.mode !== 'quick') return; const keep = p.scrollTop; p.innerHTML = ''; const q = quickState();
  const step = (n, t, ...kids) => el('section', { class: 'qstep' }, el('div', { class: 'qh' }, el('b', {}, n), el('span', {}, t)), ...kids);
  // 1 clips
  const list = el('div', { class: 'qclips' });
  const real = S.tl.clips.filter((c) => !isTitleClip(c.cfg) || isSlot(c.cfg));
  real.forEach((c, i) => {
    if (isSlot(c.cfg)) { list.append(el('div', { class: 'qclip slot' }, el('span', { class: 'ph mus' }, '◌'), el('div', { class: 'qi' }, el('div', { class: 'qn' }, `${i + 1}  ${c.cfg.name}`), el('div', { class: 'qm' }, `${fmtT(c.L)} · espacio para tu video`)), el('div', { class: 'qa' }, btn('＋', () => $('#importIn').click(), 'ibtn', 'Importar el video de esta toma')))); return; }
    const m = mediaOf(c.cfg); makeThumb(m); const idx = S.tl.clips.indexOf(c);
    const th = thumbCache[m.key] ? el('img', { src: thumbCache[m.key], alt: '' }) : el('span', { class: 'ph' });
    const stat = m.missing ? 'falta video' : ANALYZING[m.key] ? `estabilizando ${Math.round((ANALYZING[m.key].progress || 0) * 100)}%` : m.synthetic ? 'sin estabilizar' : 'estable';
    const mv = (d) => async () => { const to = clamp(idx + d, 0, S.tl.clips.length - 1); const snap = snapTiming(); if (moveClip(c.id, to)) { applyRetime(snap); await rebuildAll(); markDirty(); quickReapply(); } };
    list.append(el('div', { class: 'qclip' }, th, el('div', { class: 'qi' }, el('div', { class: 'qn', title: m.name }, `${i + 1}  ${m.name}`), el('div', { class: 'qm' }, `${fmtT(c.L)} · ${stat}`)),
      el('div', { class: 'qa' }, btn('◀', mv(-1), 'ibtn', 'Antes'), btn('▶', mv(1), 'ibtn', 'Después'), btn('×', () => removeClip(c.id), 'ibtn dng', 'Quitar'))));
  });
  if (!real.length) list.append(el('div', { class: 'empty' }, 'Añade tus videos 360: se estabilizan solos.'));
  const kitSel = el('select', { 'aria-label': 'Cliente' }, el('option', { value: '' }, 'Spatialgineers (SGX)')); if (S.project.kit) kitSel.append(el('option', { value: S.project.kit.id }, S.project.kit.name)); kitSel.value = S.project.kit?.id || '';
  listKits().then((ks) => { for (const k of ks) if (k.id !== S.project.kit?.id) kitSel.append(el('option', { value: k.id }, k.name)); kitSel.onchange = () => applyKit(ks.find((k) => k.id === kitSel.value) || null); });
  p.append(step('0', 'Cliente y plantilla', field('Cliente', kitSel), chips(btn('▦ Plantillas', newDialog, 'sgx-btn--ground', 'Empieza un proyecto con tomas, gráficos y estilo listos'), btn('◈ Clientes', kitsDialog))));
  p.append(step('1', 'Tus clips', list, chips(btn('＋ Añadir videos', () => $('#importIn').click(), 'sgx-btn--ground'))));
  // 2 style
  const grid = el('div', { class: 'qstyles' });
  for (const [id, st] of Object.entries(STYLES)) grid.append(el('button', { class: 'qstyle' + (q.style === id && q.applied ? ' on' : q.style === id ? ' pick' : ''), title: st.desc, onclick: () => { q.style = id; q.sec = null; q.amb = null; q.intro = null; q.outro = null; applyStyle(); } },
    el('span', { class: 'sw' }, st.sw.map((c) => el('i', { style: `background:${c}` }))), el('b', {}, st.name), el('span', { class: 'qd' }, st.desc)));
  p.append(step('2', 'Estilo para todo', grid));
  // music (one or more audio layers) + the clips' own sound
  const mus = (S.project.layers || []).filter((l) => l.type === 'audio');
  const ml = el('div', { class: 'qclips' }, mus.map((L) => { const P = L.props || {}; const vr = el('input', { class: 'sgx-range', type: 'range', min: 0, max: 1.5, step: 0.01, value: P.volume ?? 1, 'aria-label': 'Volumen' }); vr.oninput = () => { P.volume = +vr.value; markDirty(); };
    return el('div', { class: 'qclip qmus' }, el('span', { class: 'ph mus' }, '♪'), el('div', { class: 'qi' }, el('div', { class: 'qn', title: baseName(P.path) }, baseName(P.path)), vr), el('div', { class: 'qa' }, btn('×', () => removeLayer(L.id).then(renderQuick), 'ibtn dng', 'Quitar'))); }));
  const ca = el('input', { type: 'checkbox' }); ca.checked = S.project.output.clip_audio !== false; ca.onchange = () => { pushUndo(true); S.project.output.clip_audio = ca.checked; markDirty(); };
  p.append(step('3', 'Música', mus.length ? ml : el('div', { class: 'mut' }, 'Opcional: una canción para todo el video.'), chips(btn('♪ Añadir música', () => pickFile('audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac', true).then(async (fs) => { if (fs.length) { await addAudioFiles(fs, { frame: 0 }); renderQuick(); } }), 'sgx-btn--ground')), field('Audio original', ca, 'El sonido grabado en tus clips')));
  // 3 settings
  const st = STYLES[q.style] || STYLES.portal; const set = (k, v) => { q[k] = v; markDirty(); clearTimeout(quickT); quickT = setTimeout(() => applyStyle({ quiet: true, noUndo: true }), 450); };
  const secV = q.sec ?? st.sec; const r = el('input', { class: 'sgx-range', type: 'range', min: 0, max: 3, step: 0.05, value: secV, 'aria-label': 'Duración de transiciones' }); const rv = el('span', { class: 'sgx-field__value' }, secV.toFixed(2) + ' s');
  r.oninput = () => { rv.textContent = (+r.value).toFixed(2) + ' s'; set('sec', +r.value); };
  const fxR = el('input', { class: 'sgx-range', type: 'range', min: 0, max: 2, step: 0.05, value: q.fx, 'aria-label': 'Intensidad de efectos' }); const fxv = el('span', { class: 'sgx-field__value' }, Math.round(q.fx * 100) + '%');
  fxR.oninput = () => { fxv.textContent = Math.round(+fxR.value * 100) + '%'; set('fx', +fxR.value); };
  const tog = (label, key, def) => { const i = el('input', { type: 'checkbox' }); i.checked = q[key] ?? def; i.onchange = () => set(key, i.checked); return field(label, i); };
  const amb = el('select', { 'aria-label': 'Ambiente' }, Object.entries(AMBIENCE).map(([v, t]) => el('option', { value: v }, t))); amb.value = q.amb ?? st.amb ?? 'none'; amb.onchange = () => set('amb', amb.value);
  const logo = el('select', { 'aria-label': 'Logo del portal' }, [...(S.project.kit?.logo ? [el('option', { value: '__kit' }, 'Logo de ' + S.project.kit.name)] : []), ...PORTAL_SHAPES.map((x) => el('option', { value: x }, SHAPE_LABEL[x] || x))]); logo.value = q.logo === '__kit' && !S.project.kit?.logo ? 'logo_sgx' : q.logo; logo.onchange = () => set('logo', logo.value);
  const title = el('input', { type: 'text', value: q.title, 'aria-label': 'Título de la intro' }); title.onchange = () => set('title', title.value);
  const cred = el('textarea', { rows: 3, 'aria-label': 'Créditos' }); cred.value = q.credits; cred.onchange = () => set('credits', cred.value);
  const kids = [el('div', { class: 'sgx-field' }, el('span', { class: 'sgx-field__label' }, 'Transiciones'), rv, r), el('div', { class: 'sgx-field' }, el('span', { class: 'sgx-field__label' }, 'Efectos'), fxv, fxR),
    field('Ambiente', amb), tog('Estabilizar', 'stab', true), tog('Horizonte', 'horizon', true), tog('Intro', 'intro', !!st.intro || S.project.clips.some((c) => c.id === 'intro'))];
  const hasI = S.project.clips.some((c) => c.id === 'intro'), hasO = S.project.clips.some((c) => c.id === 'outro');
  if (q.intro ?? (!!st.intro || hasI)) kids.push(field('Título', title));
  kids.push(tog('Outro', 'outro', !!st.outro || hasO)); if (q.outro ?? (!!st.outro || hasO)) kids.push(field('Créditos', cred));
  if (st.trans.includes('portal_mesh') || (q.intro ?? st.intro) || (q.outro ?? st.outro)) kids.push(field('Logo portal', logo));
  { const N = nadirCfg(); const ni = el('input', { type: 'checkbox' }); ni.checked = !!N.on; ni.onchange = () => { const B = brand(); pushUndo(true); N.on = ni.checked; if (N.on && !N._set) { N.bg = B.colors.dark || '#050505'; N.ring = B.colors.primary; if (S.project.kit?.logo) N.logo = B.logo; N._set = 1; } nadirChanged({ ui: true, now: true }); if (N.on) lookDown(); }; kids.push(field('Tapar trípode', ni, 'Logo en el piso del 360 (ajústalo en Studio › Sistema)')); }
  p.append(step('4', 'Ajustes', ...kids));
  // 4 export
  p.append(step('5', 'Exportar', el('div', { class: 'chips' }, el('span', { class: 'sgx-glow' }, el('button', { class: 'sgx-btn', onclick: () => exportDialog() }, 'Exportar 360')), btn('▦ Paquete de entrega', () => exportDialog({ delivery: true }), 'sgx-btn--ground', 'YouTube VR, Quest, web, Reels… en una sola tanda'), btn('Afinar en Studio', () => setMode('studio'), '', 'Abre el editor completo con todo lo que hizo el estilo'), btn('▶ Experiencia', () => enterXP(0), '', 'Míralo como tu público'))));
  p.scrollTop = keep;
}
function setMode(mode, quiet) {
  S.mode = mode === 'quick' ? 'quick' : mode === 'ia' && CL.fn ? 'ia' : 'studio'; const H = document.documentElement; H.classList.toggle('quick', S.mode === 'quick' || S.mode === 'ia'); H.classList.toggle('ia', S.mode === 'ia');
  if (S.mode === 'ia') { $('#claude').hidden = false; H.classList.add('cl-open'); clModeBar(); if (!$('#clChat').children.length) clWelcome(); } else if (!H.classList.contains('cl-open')) $('#claude').hidden = true;
  renderClaudeBtn();
  try { localStorage.setItem('sgx360.mode', S.mode); } catch (e) { /* ignore */ }
  document.querySelectorAll('#modeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.mode === S.mode));
  if (S.mode === 'ia') { S.sel = null; }
  else if (S.mode === 'quick') { S.sel = null; renderQuick(); if (!quiet && !S.project.quick?.applied && S.project.clips.some((c) => !isTitleClip(c))) toast('Elige un estilo: se aplica a toda la película', { ms: 5000 }); }
  else { renderSide(); renderTimeline(); }
  requestAnimationFrame(() => { applyLayout(); resize(); });
}
document.querySelectorAll('#modeSeg button').forEach((b) => { b.onclick = () => setMode(b.dataset.mode); });

// ---------------------------------------------------------------------------------------------- touch / mobile layout
// compact = iPhone (portrait or landscape) and iPad portrait: one column with a bottom tab bar (Línea · Medios · Añadir ·
// Editar · Sistema). iPad landscape keeps the desktop layout with touch-sized controls.
const layout = () => { const H = document.documentElement; return { compact: H.classList.contains('compact'), phone: H.classList.contains('phone') || H.classList.contains('land'), m: H.dataset.m }; };
function applyLayout() {
  const H = document.documentElement; const w = innerWidth, h = innerHeight;
  const land = h <= 520 && w > h && TOUCH || (h <= 460 && w > h);
  const phone = !land && w <= 640;
  const compact = land || phone || (w <= 1100 && h > w) || w <= 760;
  H.classList.toggle('touch', !!TOUCH); H.classList.toggle('compact', compact); H.classList.toggle('phone', phone); H.classList.toggle('land', land);
  const was = H.dataset.m;
  if (!compact) delete H.dataset.m;
  else if (!was || (was === 'tl' && !(phone || land))) setSheet(phone || land ? 'tl' : (S.sel || S.selClip ? 'edit' : 'media'), true);
  else setSheet(was, true);
  const lw = phone || land ? 96 : 150; if (lw !== LW) { LW = lw; $('#tl').style.setProperty('--lw', LW + 'px'); }
  if (!compact) setTab(S.tab || 'media');
  requestAnimationFrame(() => { resize(); });
}
function setSheet(m, quiet) {
  const H = document.documentElement; if (!H.classList.contains('compact')) { if (m !== 'tl' && m !== 'edit') setTab(m); return; }
  H.dataset.m = m;
  document.querySelectorAll('#mtabs button').forEach((b) => b.classList.toggle('on', b.dataset.m === m));
  if (m === 'edit') $('#mtabs [data-m=edit]').classList.remove('ping');
  if (m === 'media' || m === 'add' || m === 'sys') setTab(m);
  if (!quiet) requestAnimationFrame(() => { resize(); if (m === 'tl') updateClock(); });
}
let lastSelKey = '';
function selectionChanged() {                                  // compact: bring the inspector forward (iPad) or flag it (phone)
  const key = S.sel || S.selClip || (S.selTrans != null ? 't' + S.selTrans : '');
  if (key === lastSelKey) return; lastSelKey = key; if (!key) return;
  const lo = layout(); if (!lo.compact || lo.m === 'edit') return;
  if (!lo.phone) setSheet('edit'); else $('#mtabs [data-m=edit]').classList.add('ping');
}
document.querySelectorAll('#mtabs button').forEach((b) => { b.onclick = () => setSheet(b.dataset.m); });
addEventListener('resize', () => { clearTimeout(applyLayout.t); applyLayout.t = setTimeout(applyLayout, 120); });
addEventListener('orientationchange', () => setTimeout(applyLayout, 250));
function moreDialog() {
  const n = warnings().filter((w) => w.lvl !== 'info').length;
  const row = (label, fn, cls = '') => el('button', { class: 'rowbtn ' + cls, onclick: () => { closeModal(); fn(); } }, el('span', {}, label));
  const nOpen = allNotes().filter((x) => !x.n.done).length;
  openModal('Más', CL.fn ? row('✦ Claude: pídele que lo haga', openClaude) : null, row('👤 Gente delante de tus capas (este clip)', () => { closeModal(); const c = activeClipAt(Math.round(S.k)); if (!c || isTitleClip(c.cfg)) { toast('Pon el cursor sobre un clip de video', { kind: 'err' }); return; } if (S.mode !== 'studio') setMode('studio'); S.selClip = c.id; S.sel = null; S.secOpen = S.secOpen || {}; S.secOpen['Gente y objetos delante'] = true; renderSide(); if (!storeHas(MATTES[c.cfg.analysis])) occDetect(c.id); }), row('▶ Modo Experiencia', () => enterXP(0)), row(`✎ Revisiones del cliente${nOpen ? ` (${nOpen})` : ''}`, reviewsDialog), row('▭ Encuadre (video plano / tiny planet)', () => toggleReframe(true)), row('▦ Paquete de entrega', () => exportDialog({ delivery: true })), row('◔ Estadísticas del tour', statsDialog), row('▦ Nuevo desde plantilla', newDialog), row(`◈ Clientes${S.project.kit ? ' · ' + S.project.kit.name : ''}`, kitsDialog), row(S.mode === 'quick' ? '⚙ Cambiar a Studio' : '⚡ Cambiar a Rápido', () => setMode(S.mode === 'quick' ? 'studio' : 'quick')), row('↶ Deshacer', undo), row('☁ Mis proyectos en la nube', projectsDialog), row('✓ Guardar ahora', () => $('#bSave').click()),
    row(S.vrOk ? '◐ Ver en VR' : '◐ VR (abre en un visor)', () => $('#bVR').click()), row(`⚠ Avisos${n ? ` (${n})` : ''}`, () => setSheet('sys')), row(`⏱ Tiempos en ${S.units === 'fr' ? 'segundos' : 'frames'}`, toggleUnits),
    row('✦ Crear intro', () => titlesDialog('intro')), row('✦ Crear outro / créditos', () => titlesDialog('outro')), row('▤ Resumen del render', summaryDialog), row('? Ayuda', helpDialog));
}
let wakeLock = null;                                           // keep the screen on while analysing / exporting (phones sleep fast)
async function keepAwake(on) {
  try { if (on && !wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener?.('release', () => { wakeLock = null; }); } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; } } catch (e) { wakeLock = null; }
}

// ---------------------------------------------------------------------------------------------- boot
async function boot() {
  let project, ui = null;
  if (STANDALONE) {
    const D = window.__SGX_DEMO__;
    project = JSON.parse(JSON.stringify(D.project)); ui = project.ui; delete project.ui;
    const du = dataUriToBlobUrl(D.video);
    const akey = project.clips.find((c) => !isTitleClip(c)).analysis;
    S.media[akey] = { key: akey, name: 'demo_lajas_360.webm', an: D.analysis, url: String(du), blob: du.blob, fallback: D.video, synthetic: false, demo: true };
    DEMO_MEDIA = S.media[akey];
    window.__SGX_BRAND__ = window.__SGX_BRAND__ || {};
  } else {
    project = await (await fetch('/api/project')).json();
    if (!project.clips) { status('Proyecto vacío: importa un video 360'); project = { version: 1, output: { width: 3840, height: 1920, fps: 30 }, clips: [], timeline: [], layers: [] }; }
    for (const c of project.clips) {
      if (isTitleClip(c) || S.media[c.analysis]) continue;
      const an = await (await fetch('/project/' + c.analysis)).json(); const dir = c.analysis.includes('/') ? c.analysis.slice(0, c.analysis.lastIndexOf('/') + 1) : '';
      S.media[c.analysis] = { key: c.analysis, name: baseName(an.source?.path || c.analysis), an, url: VP_OVERRIDE ? '/project/' + VP_OVERRIDE : '/project/' + dir + an.proxy.path, synthetic: false };
    }
  }
  S.project = project; S.project.layers = S.project.layers || []; S.project.output = S.project.output || { width: 3840, height: 1920, fps: 30 };
  if (!STANDALONE) await occServerLoad();
  { let m = null; try { m = localStorage.getItem('sgx360.mode'); } catch (e) { /* ignore */ } S.mode = m === 'studio' ? 'studio' : 'quick'; document.documentElement.classList.toggle('quick', S.mode === 'quick'); document.querySelectorAll('#modeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.mode === S.mode)); }
  applyLayout(); undoUI(); resize(); rebuildTimeline();
  await rebuildScene();
  setTab('media'); renderMedia(); renderAdd(); renderTimeline(); renderSide(); renderPipe(); renderQuick();
  if (ui) { S.yaw = (ui.yaw_deg ?? 0) * D2R; S.pitch = (ui.pitch_deg ?? 0) * D2R; S.fov = ui.fov ?? 85; }
  await seek(ui?.frame ?? 0); renderer.setAnimationLoop(tick);
  setupVR(); initClaude(); if (NODE_RENDER) nodeRender(); else cloudInit().then(() => { const n = S.cloudList?.length || 0; if (n) toast(`Tienes ${n} proyecto(s) en tu nube`, { ms: 9000, action: { label: 'Abrir', fn: projectsDialog } }); });
  if (!project.clips.length) $('#hint').append(el('span', {}, 'Importa un video 360 para empezar'));
  status(STANDALONE ? 'demo · importa tu video 360' : 'listo');
  showGuide();
  window.sgxEditor = { _analyze: analyzeVideo, _probe: (f) => probeStream(f, true), _exportOcc: (o) => exportMp4({ project: cleanProject(), analyses: S.analyses, mediaOf, urlFor: assetUrl, titleCanvas, ...o }), MATTES, OCCV, occDetect, occCutStart, occCutFinish, occPreview, occClipSection, CL, initClaude, openClaude, closeClaude, clSend, applyAIPlan, projBrief, clImages, clPrompt, toggleReframe, rfKeyHere, rfFix, refreshNadir, nadirSection, deliveryPlan, DELIVERY, reviewExportDialog, reviewsDialog, importReviewText, allNotes, goNote, statsDialog, importStatsData, producerExport, exportRange, enterXP, exitXP, xpAct, buildTour, addHotspot, makeProxy, runProxy, renderXChip, newFromTemplate, applyKit, addGraphic, kitsDialog, newDialog, brand, listKits, TEMPLATES, _audio: { audioPlan, renderMix, AUDIO }, startRec, stopRec, recSample, toggleKey, refreshKeyWidgets, withKeys, setKey, renderSide, renderTimeline, viewDir, exportPackage, importPackage, openCloudProject, newEmptyProject, TRANSITIONS, insertSpace, addScreen, applyStyle, setMode, STYLES, runAnalysis, exportDialogBrowser, exportMp4Raw: (o) => exportMp4(o), mediaOf, assetUrl, titleCanvas, cleanProject, projectsDialog, openCloudProject, cloudSave, addAimKeyHere, newEmptyProject, _portals: PORTALS, _portalScene: portalScene, S, seek, addLayer, select, selectClip, save, draw, play, pause, renderer, cam, rebuildAll, setAnchorMode, placeAt, splitAtPlayhead, addClipFromMedia, removeClip, importFiles, exportDialog, setTab, buildTitles, titlesDialog, summaryDialog, warnings, focusLayer, moveClip, setTransitionType, dropSpec, toast };
}
function showGuide() {                                        // first visit: three steps, dismissible, remembered per browser
  let seen = false; try { seen = localStorage.getItem('sgx360.guide') === '1'; } catch (e) { /* storage blocked */ }
  if (seen) return;
  const g = el('div', { id: 'guide', class: 'sgx-panel' }, el('b', {}, 'Cómo se usa'),
    TOUCH ? el('ol', {}, el('li', {}, 'Arrastra un dedo en el visor para mirar alrededor; pellizca para zoom.'), el('li', {}, 'Toca ', el('em', {}, '＋'), ' arriba para subir tus videos 360 (se estabilizan solos) e imágenes.'),
      el('li', {}, 'En ', el('em', {}, 'Añadir'), ' toca un bloque (texto, 3D, partículas); ajústalo en ', el('em', {}, 'Editar'), ' y en ', el('em', {}, 'Línea'), ' elige cuándo sale: toca una barra para seleccionarla y luego arrástrala.'), el('li', {}, 'Termina con ', el('em', {}, 'Exportar 360'), '.'))
    : el('ol', {}, el('li', {}, 'Arrastra un bloque de ', el('em', {}, 'Añadir'), ' (texto, 3D, partículas) o un asset al visor: aparece donde lo sueltes.'),
      el('li', {}, 'Muévelo en la línea de tiempo para elegir cuándo sale; edítalo a la derecha.'), el('li', {}, 'Sube tus videos e imágenes con ', el('em', {}, '＋ Importar'), ' y expórtalo con ', el('em', {}, 'Exportar 360'), '.')),
    el('div', { class: 'chips' }, btn('Entendido', () => { g.remove(); try { localStorage.setItem('sgx360.guide', '1'); } catch (e) { /* ignore */ } }), btn('Abrir Añadir', () => { setSheet('add'); setTab('add'); g.remove(); try { localStorage.setItem('sgx360.guide', '1'); } catch (e) { /* ignore */ } }, 'sgx-btn--ground')));
  $('#view').append(g);
}
const toggleUnits = () => { S.units = S.units === 'fr' ? 's' : 'fr'; $('#bUnits').textContent = S.units === 'fr' ? 'FR' : 'S'; renderTimeline(); renderSide(); updateClock(); };
$('#bUnits').onclick = toggleUnits;
$('#bWarn').onclick = () => setTab('sys');
$('#bPlay').onclick = () => (S.playing ? pause() : play());
$('#bStart').onclick = () => { if (S.playing) pause(); seek(0); };
$('#bEnd').onclick = () => { if (S.playing) pause(); seek(total() - 1); };
$('#bSplit').onclick = splitAtPlayhead;
$('#bSave').onclick = () => { save(); if (S.cloudApi) { if (!S.cloud) cloudDirty(); clearTimeout(cloudT); cloudSave(); } };
if ($('#bCloud')) $('#bCloud').onclick = projectsDialog; $('#bUndo').onclick = undo; $('#bExport').onclick = () => exportDialog(); $('#bHelp').onclick = helpDialog; $('#bMore').onclick = moreDialog; $('#bUndo2').onclick = undo; $('#bRedo').onclick = redo; $('#bRedo2').onclick = redo;
$('#zIn').onclick = () => { S.zmul = clamp(S.zmul * 1.4, 0.5, 10); renderTimeline(); }; $('#zOut').onclick = () => { S.zmul = clamp(S.zmul / 1.4, 0.5, 10); renderTimeline(); };
const resetView = () => { S.yaw = 0; S.pitch = 0; S.fov = 85; };
$('#bReset').onclick = resetView;
const toggleFlat = () => { S.flat = !S.flat; $('#bFlat').classList.toggle('is-active', S.flat); };
$('#bFlat').onclick = toggleFlat;
$('#bRec').onclick = () => (S.rec ? stopRec() : startRec('camera'));
if ($('#bReframe')) $('#bReframe').onclick = () => toggleReframe();
$('#bClaude').onclick = () => (document.documentElement.classList.contains('cl-open') ? closeClaude() : openClaude());
$('#clX').onclick = () => (S.mode === 'ia' ? setMode('studio') : closeClaude());
$('#clGo').onclick = () => clSend(); $('#clStop').onclick = () => CL.busy?.abort(); $('#clAtt').onclick = clAttach;
$('#clIn').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); clSend(); } });
$('#clIn').addEventListener('input', () => { const t = $('#clIn'); t.style.height = 'auto'; t.style.height = Math.min(140, t.scrollHeight) + 'px'; });
$('#xchip').onclick = () => { const J = S.exportJob; if (J?.done && J.save) J.save(); else exportDialog(); };
const toggleMini = () => { S.mini = !S.mini; $('#mini').style.display = S.mini ? '' : 'none'; $('#bMini').classList.toggle('is-active', S.mini); };
$('#bMini').onclick = toggleMini;
$('#bPlace').onclick = () => { if (!S.sel) { status('Selecciona o crea una capa primero'); return; } setPlace(!S.place); };
document.querySelectorAll('#tabs button').forEach((b) => b.onclick = () => setTab(b.dataset.tab));
document.querySelectorAll('[data-add]').forEach((b) => b.onclick = () => {
  const t = b.dataset.add;
  if (t === 'image') addWithFile('image', 'image/*'); else if (t === 'model') addWithFile('model', '.glb,.gltf'); else addLayer(t);
});
document.querySelectorAll('[data-add]').forEach((b) => { const t = b.dataset.add; if (t !== 'image' && t !== 'model') dragSource(b, { kind: 'layer', type: t, label: LAYER_WORD[t], extra: {} }); });
addEventListener('keydown', (e) => {
  if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  if (e.code === 'Escape' && S.occCut) { occCutEnd(); return; }
  if (e.code === 'Escape' && S.xp) { exitXP(); return; }
  if (e.code === 'Escape' && S.rf.on && $('#modalWrap').hidden) { toggleReframe(false); return; }
  if (e.code === 'Escape') { setPlace(false); closeModal(); if (S.selTrans != null || S.sel || S.selClip) { S.sel = S.selClip = S.selTrans = null; renderTimeline(); renderSide(); } return; }
  if (!S.project || !$('#modalWrap').hidden) return;
  if (e.code === 'Space') { e.preventDefault(); S.playing ? pause() : play(); }
  else if (e.code === 'ArrowRight') { if (S.playing) pause(); seek(S.k + (e.shiftKey ? 10 : 1)); }
  else if (e.code === 'ArrowLeft') { if (S.playing) pause(); seek(S.k - (e.shiftKey ? 10 : 1)); }
  else if (e.code === 'Home') { if (S.playing) pause(); seek(0); } else if (e.code === 'End') { if (S.playing) pause(); seek(total() - 1); }
  else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') { e.preventDefault(); redo(); }
  else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') { e.preventDefault(); $('#bSave').click(); }
  else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyD') { e.preventDefault(); const L = S.project.layers.find((l) => l.id === S.sel); if (L) duplicateLayer(L); }
  else if (e.ctrlKey || e.metaKey || e.altKey) return;
  else if (e.code === 'KeyS') splitAtPlayhead();
  else if (e.code === 'KeyF') toggleFlat(); else if (e.code === 'KeyC') resetView(); else if (e.code === 'KeyM') toggleMini(); else if (e.code === 'KeyI') $('#importIn').click();
  else if (e.key === '?') helpDialog(); else if (e.code === 'KeyU') toggleUnits();
  else if ((e.code === 'Delete' || e.code === 'Backspace') && S.sel) { removeLayer(S.sel); }
  else if ((e.code === 'Delete' || e.code === 'Backspace') && S.selClip) { removeClip(S.selClip); }
});
boot().catch((e) => { console.error(e); status('Error: ' + e.message); });
