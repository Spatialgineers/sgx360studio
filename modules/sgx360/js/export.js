// Export the film to a 360 MP4 entirely in the browser (the cloud replacement for `sgx360 overlays` + `sgx360 render`).
// Per output frame: decode the exact source frames (WebCodecs via Mediabunny), stabilize/aim them with the same plan maths
// as the preview, apply transitions + effects, composite the same three.js layer scene (cube -> equirect), encode,
// and finally tag the file with Spherical Video V2 metadata.
import * as THREE from 'three';
import { Input, ALL_FORMATS, BlobSource, CanvasSink, Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource, QUALITY_HIGH, QUALITY_VERY_HIGH, canEncodeVideo, canEncodeAudio } from 'mediabunny';
import { renderMix, sliceBuffer } from './audio.js';
import { OverlayScene, Portal, portalState } from './scene.js';
import { buildTimeline, activeAt, transitionAt, isTitleClip, srcF } from './timeline.js';
import { lonlatToDir, D2R } from './plan.js';
import { injectSpherical } from './sphmeta.js';
import { setRenderQuality } from './quality.js';
import { compUniforms, COMP_UNIFORMS, COMP_GLSL, setTransition, setEffects, syncDefines, loadLut } from './compositor.js';
import { sourceFor } from './analyze.js';
import { REFRAME_UNIFORMS, REFRAME_GLSL, reframeAt, applyReframe } from './reframe.js';
import { nadirOf, nadirTexture, nadirWeight, setNadir } from './nadir.js';
import { MatteTex, setOcclusion } from './occlusion.js';

const FRAG = 'precision highp float;\n' + COMP_UNIFORMS + REFRAME_UNIFORMS + `uniform samplerCube tOver; uniform float uHasOver; varying vec2 vUv;` + COMP_GLSL + REFRAME_GLSL + `
void main(){
#ifdef FLAT
  vec3 d = reframeDir(vUv);                                                                           // flat cut-out (reencuadre)
#else
  float lon = (vUv.x-0.5)*TAU, lat = (vUv.y-0.5)*PI; vec3 d = dirOf(lon, lat);
#endif
  vec3 c = sgxComposite(d, vUv);
  if (uHasOver > 0.5) { vec4 ov = textureCube(tOver, vec3(d.x, d.y, -d.z)); c = ov.rgb + c * (1.0 - ov.a); }    // premultiplied over
  gl_FragColor = vec4(c, 1.0);
}`;

export async function chooseCodec(width, height) {
  for (const codec of width <= 4096 ? ['avc', 'hevc', 'vp9', 'av1'] : ['hevc', 'av1', 'vp9', 'avc']) {
    try { if (await canEncodeVideo(codec, { width, height })) return codec; } catch (e) { /* try next */ }
  }
  return null;
}

export async function chooseAudioCodec() {
  for (const codec of ['aac', 'opus']) { try { if (await canEncodeAudio(codec, { numberOfChannels: 2, sampleRate: 48000 })) return codec; } catch (e) { /* next */ } }
  return null;
}

// opts: {project, analyses, mediaOf(cfg) -> media, urlFor, titleCanvas(bg), width, start, end, quality, bitrate, onProgress, signal,
//        flat: {w, h} (reencuadre: a flat video framed by project.reframe instead of the 360 equirect),
//        occlusion: {storeOf(mediaKey), settingsOf(mediaKey), on} (people / objects of the video in front of scene layers)}
export async function exportMp4(opts) {
  const { project, analyses, mediaOf, urlFor, titleCanvas, onProgress = () => {}, signal } = opts;
  const tl = buildTimeline(project, analyses); const fps = tl.fps; const flat = opts.flat || null;
  // mult 2 = 60 fps out of a 30 fps timeline: two output frames per timeline frame, the masters read from their 60 fps
  // (RIFE) copies at the in-between times, camera/stabilization/layers evaluated at the half frame
  const MU = Math.max(1, Math.round(opts.mult || 1)), ofps = fps * MU;
  const W = flat ? Math.round(flat.w / 2) * 2 : Math.round(opts.width / 2) * 2, H = flat ? Math.round(flat.h / 2) * 2 : W / 2;
  const k0 = Math.max(0, opts.start ?? 0), k1 = Math.min(tl.total, opts.end ?? tl.total);
  const SINK = opts.sink || null;                                     // SGX Render Node: raw frames out, the node encodes (NVENC)
  const codec = SINK ? 'node' : await chooseCodec(W, H); if (!codec) throw new Error(`este navegador no puede codificar ${W}×${H}; prueba una resolución menor`);
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, alpha: false });
  renderer.setPixelRatio(1); renderer.setSize(W, H, false); renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.autoClear = true;
  // layers (text, 3D, logos, particles) are drawn into a cube and resampled into the equirect. At W/4 per face that is exactly
// 1:1 at the face centre with no antialias: soft AND jagged edges. Supersample (2× per face = 4× pixels) and let trilinear
// mipmaps do the downsample → real antialias. project.output.layer_ss: 1 (old) | 2 (default) | 3
  // Final (opts.final): 4× layers, finer 3D geometry and text, bicubic video sampling, 9-sample motion blur at a short shutter
  const SS = Math.max(1, Math.min(4, opts.layerSS ?? project.output?.layer_ss ?? (opts.final ? 4 : 2)));
  setRenderQuality(opts.final ? 'final' : '');
  const maxCube = renderer.capabilities.maxCubemapSize || 4096; const FACE = Math.min(maxCube, flat ? Math.max(1024, Math.round(Math.max(W, H) * 0.9 * Math.min(SS, 1.5))) : Math.max(512, Math.round(W / 4 * SS)));
  const maxTex = Math.min(renderer.capabilities.maxTextureSize || 8192, 8192);
  const srcW = flat ? maxTex : W, srcH = flat ? maxTex / 2 : H;                 // a flat cut-out zooms into the 360: decode it sharp
  const mkCube = () => new THREE.WebGLCubeRenderTarget(FACE, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, generateMipmaps: SS > 1, minFilter: SS > 1 ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter, anisotropy: SS > 1 ? 4 : 1 });
  const overRT = mkCube(), maskRT = mkCube();
  const overCam = new THREE.CubeCamera(0.1, 200, overRT), maskCam = new THREE.CubeCamera(0.1, 200, maskRT);
  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); blank.needsUpdate = true;
  const U = { ...compUniforms(blank), tMask: { value: maskRT.texture }, tOver: { value: overRT.texture }, uHasOver: { value: 0 }, uView: { value: new THREE.Matrix3() }, uProj: { value: new THREE.Vector4(1, 1, 0, 1) } };
  const NAD = nadirOf(project); const nadTex = NAD.on ? await nadirTexture(project, urlFor).catch(() => null) : null;
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ defines: { TT: 0 }, uniforms: U, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: FRAG }));
  const post = new THREE.Scene(); post.add(quad); const ocam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  // layers: the same scene as the preview
  // flat videos on 'Pantalla 2D' layers: decoded frame-exactly like the clips
  const screenFeeds = [];
  const videoFor = async (layer) => {
    const P = layer.props || {}; const blob = await (await fetch(urlFor(P.video))).blob();
    const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) }); const track = await input.getPrimaryVideoTrack(); if (!track) throw new Error('sin pista de video');
    const dur = Math.max(0.05, await track.computeDuration()); const t00 = await track.getFirstTimestamp().catch(() => 0);
    const tex = new THREE.Texture(); tex.colorSpace = THREE.NoColorSpace; tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false;
    const s0 = layer.start ?? 0, a = Math.max(k0, s0), b = Math.min(k1, layer.end ?? k1); const ts = [];
    for (let j = a * MU; j < b * MU; j++) { const k = j / MU; let t = (k - s0) / fps + (P.offset_s ?? 0); t = P.loop === false ? Math.min(Math.max(t, 0), dur - 0.05) : ((t % dur) + dur) % dur; ts.push(t00 + t); }
    const w = Math.min(track.displayWidth, 1920), h = Math.round(w * track.displayHeight / track.displayWidth);
    const it = ts.length ? new CanvasSink(track, { width: w, height: h, fit: 'fill', poolSize: 2 }).canvasesAtTimestamps(ts)[Symbol.asyncIterator]() : null;
    screenFeeds.push({ async prepare(k) { if (!it || k < a || k >= b) return; const r = await it.next(); if (!r.done && r.value) { tex.image = r.value.canvas; tex.needsUpdate = true; } } });
    return { tex, aspect: track.displayWidth / track.displayHeight, sync() {} };
  };
  for (const l of project.layers || []) if (l.type === 'effect' && l.props?.kind === 'lut' && l.props.path) await loadLut(l.props.path, urlFor(l.props.path)).catch(() => {});
  const os = new OverlayScene({ project, analyses, timeline: tl, urlFor, videoFor, renderer, noHotspots: true }); await os.load(); os.setPxScale(FACE / 2);
  const OC = opts.occlusion || null; const occSlots = OC ? [new MatteTex(), new MatteTex()] : null;      // people / objects in front
  const maskScene = new THREE.Scene(); const maskMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }); const portals = {};
  const portalFor = async (params) => { const P = new Portal(params, urlFor); if (portals[P.key]) return portals[P.key]; await P.load(); P.setMaterial(maskMat); maskScene.add(P.root); return (portals[P.key] = P); };
  // sources: one frame-exact decoder per clip, fed the exact timestamps it will need, in order
  const feeds = {};
  for (const c of tl.clips) {
    const a = Math.max(k0, c.off), b = Math.min(k1, c.off + c.L); if (b <= a) continue;
    const tex = new THREE.Texture(); tex.colorSpace = THREE.NoColorSpace; tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.wrapS = THREE.RepeatWrapping;
    if (isTitleClip(c.cfg)) { tex.image = titleCanvas(c.cfg.background); if (tex.image.ready) await tex.image.ready; tex.needsUpdate = true; feeds[c.id] = { tex, next: async () => tex }; continue; }
    const m = mediaOf(c.cfg);
    if (!m || (!m.file && !m.blob && !m.url)) { feeds[c.id] = { tex: blank, next: async () => blank, missing: true }; continue; }
    const input = new Input({ formats: ALL_FORMATS, source: sourceFor(m) }); const track = await input.getPrimaryVideoTrack();
    const t00 = await track.getFirstTimestamp().catch(() => 0);
    const sfps = c.an.source?.fps || fps; const ts = [];
    // never ask past the last frame of the file: near the end of a film the RIFE copy can be a frame or two shorter than the
    // plan, and asking beyond the end made the decoder spin (window stopped sending frames, memory 5 → 16 GB, Edge killed it)
    const dur = await track.computeDuration().catch(() => 0); const tMax = dur > 0 ? dur - 0.5 / (sfps * MU) : Infinity;   // computeDuration = end time of the last frame
    for (let j = a * MU; j < b * MU; j++) { const k = j / MU; ts.push(Math.min(tMax, t00 + (srcF(c, k)) / sfps + 0.25 / (sfps * MU))); }
    const sink = new CanvasSink(track, { width: Math.min(track.displayWidth, srcW), height: Math.min(track.displayHeight, srcH), fit: 'fill', poolSize: 3 });
    const it = sink.canvasesAtTimestamps(ts)[Symbol.asyncIterator]();
    // the file really has ~2× the frames the analysis knows (the node's RIFE copy): its in-between frames get the detail match
    let interp = false; if (MU > 1 && sfps < 45) { try { const ps = await track.computePacketStats(60); interp = (ps.averagePacketRate || 0) > sfps * 1.5; } catch (e) { /* unknown: leave as is */ } }
    // 0.5.19 guard: the requests only move forward, so the decoded frame times must too. Edge 158's H.265 hardware decoder
    // (21 nov 2026) returned frames out of order and the render shipped a 360 that "goes back and forth": stop loudly instead.
    let qi = 0, lastT = -Infinity, back = 0;
    feeds[c.id] = { tex, interp, async next() {
      const r = await it.next(); const want = ts[qi++];
      if (!r.done && r.value) {
        const got = r.value.timestamp;
        if (Number.isFinite(got)) {
          const prevWant = ts[qi - 2] ?? -Infinity;
          if (want < prevWant) lastT = got;                                  // the clip itself asks backwards (reverse/loop): new baseline
          else {
            if (got < lastT - 1e-4) { back++; console.warn(`cuadro fuera de orden en ${c.id}: ${got} < ${lastT} (pedido ${want})`); }
            if (back >= 3) throw new Error(`el navegador devolvió cuadros fuera de orden en ${c.cfg?.name || c.id} (${back} veces): no se entrega un video que brinca. Renderiza con Chrome (SGX_BROWSER) y avisa.`);
            lastT = Math.max(lastT, got);
          }
        }
        tex.image = r.value.canvas; tex.needsUpdate = true;
      }
      return tex; } };
  }
  // encoder
  const target = SINK ? null : new BufferTarget();
  const output = SINK ? null : new Output({ format: new Mp4OutputFormat({ fastStart: false }), target });
  // SGX standard for 360 (Quest): capped bitrate by width and a keyframe every 2 s; flat/small exports keep the quality presets
  const sgxRate = !flat && W >= 3840 ? (W >= 7168 ? 90e6 : W >= 5760 ? 85e6 : W >= 5120 ? 65e6 : 45e6) : 0;
  const src = SINK ? null : new CanvasSource(canvas, { codec, bitrate: opts.bitrate || sgxRate || (opts.quality === 'max' ? QUALITY_VERY_HIGH : QUALITY_HIGH), keyFrameInterval: 2 });
  if (src) output.addVideoTrack(src, { frameRate: ofps });
  // raw path: composite -> render target -> YUV 4:2:0 (bt709, TV range) packed 4 bytes per texel -> readPixels -> node
  let rtMain = null, rtYUV = null, yuvScene = null, yuvBuf = null, pending = null;
  if (SINK) {
    if (W % 8) throw new Error('el ancho debe ser múltiplo de 8');
    rtMain = new THREE.WebGLRenderTarget(W, H, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    rtYUV = new THREE.WebGLRenderTarget(W / 4, H * 3 / 2, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    const ym = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { tSrc: { value: rtMain.texture }, uW: { value: W }, uH: { value: H } }, depthTest: false, depthWrite: false,
      vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `precision highp float; precision highp int; uniform sampler2D tSrc; uniform int uW, uH; out vec4 outColor;
        vec3 px(int x, int y){ return texelFetch(tSrc, ivec2(x, uH - 1 - y), 0).rgb; }          // y counted from the top
        float Yof(vec3 c){ return 16.0 + 219.0 * dot(c, vec3(0.2126, 0.7152, 0.0722)); }
        float byteAt(int idx){
          int ys = uW * uH;
          if (idx < ys) return Yof(px(idx % uW, idx / uW));
          int j = idx - ys; int cs = ys / 4; bool isV = j >= cs; if (isV) j -= cs;
          int hw = uW / 2; int cx = (j % hw) * 2, cy = (j / hw) * 2;
          vec3 c = (px(cx, cy) + px(cx + 1, cy) + px(cx, cy + 1) + px(cx + 1, cy + 1)) * 0.25; float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
          return isV ? 128.0 + 224.0 * (c.r - y) / 1.5748 : 128.0 + 224.0 * (c.b - y) / 1.8556;
        }
        void main(){
          int tx = int(gl_FragCoord.x), ty = int(gl_FragCoord.y); int base = ty * uW + tx * 4;
          vec4 v = vec4(byteAt(base), byteAt(base + 1), byteAt(base + 2), byteAt(base + 3));
          outColor = floor(clamp(v, 0.0, 255.0) + 0.5) / 255.0;
        }` });
    yuvScene = new THREE.Scene(); yuvScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), ym));
    yuvBuf = [new Uint8Array(W * H * 3 / 2), new Uint8Array(W * H * 3 / 2)];
  }
  // sound: music layers + the clips' own audio, mixed offline for exactly this range, then fed in 1 s chunks with the frames
  let mix = null, asrc = null, aPos = 0, acodec = null;
  if (opts.audio !== false) {
    onProgress(0, 'Mezclando audio…');
    try { mix = await renderMix(project, tl, k0, k1, { urlFor, mediaOf }); } catch (e) { console.warn('audio mix', e); mix = null; }
    if (mix && SINK) acodec = 'aac (nodo)';
    else if (mix) { acodec = await chooseAudioCodec(); if (acodec) { asrc = new AudioBufferSource({ codec: acodec, bitrate: opts.quality === 'max' ? 256e3 : 192e3 }); output.addAudioTrack(asrc); } }
  }
  if (SINK) await SINK.start({ width: W, height: H, fps: ofps, frames: (k1 - k0) * MU, total: tl.total, wav: mix ? wavOf(mix) : null, missing: tl.clips.filter((c) => feeds[c.id]?.missing).map((c) => c.cfg.name || c.id) });
  const feedAudio = async (tSec) => { if (!asrc) return; const CH = mix.sampleRate; while (aPos < mix.length && aPos / mix.sampleRate <= tSec + 1) { await asrc.add(sliceBuffer(mix, aPos, aPos + CH)); aPos += CH; } };
  if (output) await output.start();
  // layer motion blur: project.output.layer_motion_blur = shutter (0.5 = 180°), samples 5. 0 = off
  const MBS = Math.max(0, Math.min(1, opts.layerMotionBlur ?? project.output?.layer_motion_blur ?? (opts.final ? 0.25 : 0.5))); const MBN = MBS > 0 ? (opts.layerMBSamples ?? 5) : 1;
  let acc = null;
  const mkAcc = () => {
    const o = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false };
    const one = new THREE.WebGLRenderTarget(W, H, { ...o, type: THREE.UnsignedByteType }), sum = new THREE.WebGLRenderTarget(W, H, o);
    const mat = new THREE.ShaderMaterial({ uniforms: { tSrc: { value: one.texture }, uW: { value: 0.2 } }, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'uniform sampler2D tSrc; uniform float uW; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(tSrc, vUv).rgb * uW, uW); }' });
    const copy = new THREE.ShaderMaterial({ uniforms: { tSrc: { value: null } }, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'uniform sampler2D tSrc; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(tSrc, vUv).rgb, 1.0); }' });
    const scene = new THREE.Scene(); scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat)); const copyScene = new THREE.Scene(); copyScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), copy));
    return { one, sum, mat, copy, scene, copyScene, dispose() { one.dispose(); sum.dispose(); } };
  };
  const t0 = performance.now();
  try {
    const j0 = k0 * MU, j1 = k1 * MU;
    for (let j = j0; j < j1; j++) {
      const k = j / MU;
      if (signal?.aborted) throw new DOMException('cancelado', 'AbortError');
      const act = activeAt(tl, k); const tr = transitionAt(tl, k);
      for (const c of tl.clips) if (feeds[c.id] && c.off <= k && k < c.off + c.L) await feeds[c.id].next();
      const set = (slot, c) => { const f = srcF(c, k); U['m' + slot].value.set(...c.plan.M(Math.min(Math.max(f, 0), c.plan.n - 1))); U['t' + slot].value = feeds[c.id]?.tex || blank;
        const im = feeds[c.id]?.tex?.image; const tw = im?.videoWidth || im?.displayWidth || im?.width || 0, th = im?.videoHeight || im?.displayHeight || im?.height || 0;
        U['uSz' + slot].value.set(tw, th, opts.final && tw > 0 ? 1 : 0);
        const mid = feeds[c.id]?.interp && Math.abs(k - Math.round(k)) > 1e-6 && tw > 0;
        U['uEq' + slot].value.set(mid ? (opts.rifeMatch ?? project.output?.rife_match ?? 0.14) : 0, tw > 0 ? 1 / tw : 0); };
      setEffects(U, project.layers, k, fps); setNadir(U, NAD, nadirWeight(NAD, act, tr, isTitleClip), nadTex);
      if (flat) applyReframe(U, reframeAt(project.reframe, k), W / H);
      if (act.length) {
        set('A', act[0]);
        if (act[1] && tr) {
          set('B', act[1]);
          if (setTransition(U, tr) === 'portal') {
            const st = portalState(tr.params, tr.p);
            if (st.full) { set('A', act[1]); U.uType.value = 0; }
            else { const Pm = await portalFor(tr.params || {}); Object.values(portals).forEach((x) => { x.root.visible = false; }); Pm.apply(st); renderer.setClearColor(0x000000, 0); maskCam.update(renderer, maskScene); }
          }
        } else { setTransition(U, null); if (act[1]) set('A', act[1]); }
      } else { U.tA.value = blank; setTransition(U, null); }
      // layers
      for (const f of screenFeeds) await f.prepare(k);
      if (OC) setOcclusion(os.occ, act, tr, k, OC.storeOf, OC.settingsOf, occSlots, OC.on !== false);
      os.update(k);
      const any = os.items.some((it) => it.root.visible);
      syncDefines(quad.material, U, flat ? { FLAT: '' } : null);
      // blur only when something actually moves inside the shutter (static titles cost nothing extra)
      const moving = any && MBN > 1 && (() => {
        const snap = () => os.items.filter((it) => it.root.visible).map((it) => { it.root.updateMatrixWorld(true); const c = it.model || it.root; c.updateMatrixWorld?.(true); return [...c.matrixWorld.elements]; });   // position/scale/rotation only: a FADE is not motion. Blurring a fade drew the
        // whole layer 9× per frame for nothing; with the 6-line credits + particles that overloaded the GPU until Edge died
        os.update(k - 0.5 * MBS / MU); const a0 = snap(); os.update(k + 0.5 * MBS / MU); const a1 = snap(); os.update(k);
        if (a0.length !== a1.length) return true; for (let i = 0; i < a0.length; i++) for (let q = 0; q < a0[i].length; q++) if (Math.abs(a0[i][q] - a1[i][q]) > 1e-3) return true; return false; })();
      if (moving) {
        // motion blur for the layers (camera shutter): the frame is composited MBN times with the layers at sub-frame times
        // across the shutter, and averaged. The video is the same in every sample, so only what moves on top gets the blur.
        if (!acc) acc = mkAcc();
        renderer.setRenderTarget(acc.sum); renderer.setClearColor(0x000000, 0); renderer.clear();
        for (let i = 0; i < MBN; i++) {
          os.update(k + ((i + 0.5) / MBN - 0.5) * MBS / MU);
          renderer.setClearColor(0x000000, 0); overCam.update(renderer, os.scene); U.uHasOver.value = 1;
          renderer.setRenderTarget(acc.one); renderer.setClearColor(0x000000, 1); renderer.render(post, ocam);
          acc.mat.uniforms.uW.value = 1 / MBN; renderer.setRenderTarget(acc.sum); renderer.autoClear = false; renderer.render(acc.scene, ocam); renderer.autoClear = true;
        }
        acc.copy.uniforms.tSrc.value = acc.sum.texture; renderer.setRenderTarget(SINK ? rtMain : null); renderer.render(acc.copyScene, ocam);
      } else {
        if (any) { renderer.setClearColor(0x000000, 0); overCam.update(renderer, os.scene); }
        U.uHasOver.value = any ? 1 : 0;
        renderer.setRenderTarget(SINK ? rtMain : null); renderer.setClearColor(0x000000, 1); renderer.render(post, ocam);
      }
      if (SINK) {
        renderer.setRenderTarget(rtYUV); renderer.render(yuvScene, ocam); renderer.setRenderTarget(null);
        const buf = yuvBuf[(j - j0) % 2]; if (pending) await pending;                    // the other buffer may still be on its way
        renderer.readRenderTargetPixels(rtYUV, 0, 0, W / 4, H * 3 / 2, buf); pending = SINK.frame(buf, j - j0);
        if ((j - j0) % 15 === 0) { renderer.setRenderTarget(null); renderer.render(post, ocam); }   // the little preview
      } else { await src.add((j - j0) / ofps, 1 / ofps); await feedAudio((j - j0 + 1) / ofps); }
      const done = j - j0 + 1, el = (performance.now() - t0) / 1000, N = j1 - j0;
      if (done % 3 === 0 || j === j1 - 1) onProgress(done / N, `${done}/${N} frames${MU > 1 ? ` (${ofps} fps)` : ''} · ${(done / el).toFixed(1)} fps · quedan ${Math.max(0, Math.round((N - done) / Math.max(done / el, 0.01)))} s`, canvas);
    }
    if (SINK) { if (pending) await pending; const r = await SINK.finish(); return { node: r, codec, width: W, height: H, frames: (k1 - k0) * MU, seconds: (performance.now() - t0) / 1000, audio: acodec, missing: Object.values(feeds).some((f) => f.missing) }; }
    await feedAudio(1e9); await output.finalize();
  } catch (e) { if (SINK) { try { await SINK.fail(e); } catch (x) { /* ignore */ } } else { try { await output.cancel(); } catch (x) { /* ignore */ } } throw e; }
  finally { for (const f of [() => acc?.dispose(), () => rtMain?.dispose(), () => rtYUV?.dispose(), () => os.dispose(), () => overRT.dispose(), () => maskRT.dispose(), () => renderer.dispose(), () => renderer.forceContextLoss()]) { try { f(); } catch (e) { /* already gone */ } } }
  const data = flat ? new Uint8Array(target.buffer) : injectSpherical(target.buffer);
  return { blob: new Blob([data], { type: 'video/mp4' }), codec, flat: !!flat, width: W, height: H, frames: k1 - k0, seconds: (performance.now() - t0) / 1000, audio: asrc ? acodec : (mix ? 'sin códec' : null), missing: Object.values(feeds).some((f) => f.missing) };
}

// 16-bit PCM WAV of the offline mix (the node muxes it with the frames, AAC 320k)
export function wavOf(buf) {
  const ch = Math.min(2, buf.numberOfChannels), n = buf.length, sr = buf.sampleRate; const out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true);
  out.setUint32(24, sr, true); out.setUint32(28, sr * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); w(36, 'data'); out.setUint32(40, n * ch * 2, true);
  const d = []; for (let c = 0; c < ch; c++) d.push(buf.getChannelData(c));
  for (let i = 0, o = 44; i < n; i++) for (let c = 0; c < ch; c++, o += 2) { const v = Math.max(-1, Math.min(1, d[c][i])); out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); }
  return new Blob([out.buffer], { type: 'audio/wav' });
}
