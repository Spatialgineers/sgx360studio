// In-browser analysis of a 360 video (the cloud replacement for `sgx360 analyze`): decode at tracking resolution with
// WebCodecs (Mediabunny), detect cuts, solve the camera rotation for every frame pair in a pool of Web Workers,
// estimate 'up' per shot from the sky. Produces the same analysis.json structure as sgx360/analyze.py.
import { Input, ALL_FORMATS, BlobSource, UrlSource, VideoSampleSink } from 'mediabunny';
import { sampleToGray, sampleToRgba } from './frames.js';
import { kernel } from './analyze_kernel.js';
import { qmul, qconj, qapply, vnorm } from './plan.js';

export const TW = 1024, TH = 512;

let POOL = null;
function pool() {
  if (POOL) return POOL;
  const src = `const K=(${kernel.toString()})();onmessage=(e)=>{const d=e.data;try{const r=K.solvePair(new Uint8Array(d.a),new Uint8Array(d.b),d.w,d.h,d.seed);postMessage({id:d.id,R:r.R,ni:r.ni,n:r.n});}catch(err){postMessage({id:d.id,error:String(err)});}};`;
  const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
  const hc = navigator.hardwareConcurrency || 4; const n = Math.max(1, Math.min(8, hc <= 4 ? hc : hc - 1));
  const workers = Array.from({ length: n }, () => new Worker(url));
  const waiting = new Map(); let next = 0;
  workers.forEach((w) => { w.onmessage = (e) => { const cb = waiting.get(e.data.id); waiting.delete(e.data.id); if (cb) cb(e.data); }; });
  POOL = { n, run(job) { return new Promise((res) => { const id = ++next; waiting.set(id, res); workers[id % n].postMessage({ id, ...job }, [job.a, job.b]); }); } };
  return POOL;
}
export const sourceFor = (m) => (m.file ? new BlobSource(m.file) : m.blob ? new BlobSource(m.blob) : new UrlSource(m.url));

export async function probeTrack(m) {
  const input = new Input({ formats: ALL_FORMATS, source: sourceFor(m) });
  const track = await input.getPrimaryVideoTrack(); if (!track) throw new Error('el archivo no tiene pista de video');
  const st = await track.computePacketStats(120); const dur = await track.computeDuration();
  const fps = st.averagePacketRate || 30;
  return { input, track, fps, frames: Math.max(1, Math.round(dur * fps)), width: track.displayWidth, height: track.displayHeight, duration: dur };
}

// m: media entry ({file|blob|url, name}); onProgress(fraction, text); signal: AbortSignal
// fine: also solve every frame against the one 2 frames back and refine the whole path (pose graph, `iters` sweeps):
// each rotation is checked by 4 measurements instead of 1, so the measurement noise (the residual jitter) drops.
export async function analyzeVideo(m, { onProgress = () => {}, signal, fine = false, iters = 60 } = {}) {
  const { track, fps, frames: nEst, width, height } = await probeTrack(m);
  const sink = new VideoSampleSink(track);
  const P = pool(); const inflight = new Set(); const pairs = [];
  const pairs2 = []; let prev2 = null, last1 = null;                           // fine: frame i-2 -> i
  const diffs = []; const samples = [];                         // samples: [frame, rgba 256x128]
  let prevGray = null, prevSmall = null, i = 0; const t0 = performance.now(); let tWait = 0, tPrep = 0, tw = 0;
  for await (const sample of sink.samples()) {
    if (signal?.aborted) { sample.close(); throw new DOMException('cancelado', 'AbortError'); }
    const tp = performance.now(); let gray;
    try { gray = await grayOf(sample); if (i % 12 === 0) samples.push([i, await rgbaOf(sample, 256, 128)]); } finally { sample.close(); }
    const small = new Float32Array(256 * 128);                  // 4x4 box average, for cut detection
    for (let y = 0; y < 128; y++) for (let x = 0; x < 256; x++) { let s = 0; for (let yy = 0; yy < 4; yy++) { const r = (y * 4 + yy) * TW + x * 4; s += gray[r] + gray[r + 1] + gray[r + 2] + gray[r + 3]; } small[y * 256 + x] = s / 16; }
    if (prevSmall) { let d = 0; for (let k = 0; k < small.length; k++) d += Math.abs(small[k] - prevSmall[k]); diffs.push(d / small.length); }
    tPrep += performance.now() - tp;
    if (prevGray) {
      const idx = i - 1;
      const tracked = P.run({ a: prevGray.buffer, b: gray.slice().buffer, w: TW, h: TH, seed: i }).then((r) => { pairs[idx] = r; inflight.delete(tracked); });
      inflight.add(tracked);
      if (fine && prev2) {
        const j2 = i - 2; const tr2 = P.run({ a: prev2.buffer, b: gray.slice().buffer, w: TW, h: TH, seed: i + 7 }).then((r) => { pairs2[j2] = r; inflight.delete(tr2); });
        inflight.add(tr2);
      }
      if (inflight.size >= P.n * 2) { tw = performance.now(); await Promise.race(inflight); tWait += performance.now() - tw; }
    }
    if (fine) { prev2 = last1; last1 = Uint8Array.from(gray); }   // frame i-1 for the next round (the buffers sent to workers are gone)
    prevGray = gray; prevSmall = small; i++;
    if (i % 5 === 0) { const el = (performance.now() - t0) / 1000; onProgress(Math.min(0.97, i / nEst), `frame ${i}/${nEst} · ${(i / el).toFixed(1)} fps`); }
  }
  tw = performance.now(); await Promise.all(inflight); tWait += performance.now() - tw;
  const n = i; if (n < 2) throw new Error('video demasiado corto');
  // cuts: big jump in the mean image difference (same rule as analyze.py)
  const sorted = diffs.slice().sort((a, b) => a - b); const med = (sorted[sorted.length >> 1] || 0) + 1e-3;
  const cuts = []; diffs.forEach((d, k) => { if (d > 28 && d > 4 * med) cuts.push(k + 1); });
  const starts = [0, ...cuts], ends = [...cuts, n];
  const shots = starts.map((s, k) => ({ start: s, end: ends[k] }));
  const quat = new Array(n); const inliers = new Array(n).fill(0);
  for (const s of shots) {
    let Q = [0, 0, 0, 1];
    for (let f = s.start; f < s.end; f++) {
      if (f > s.start) { const r = pairs[f - 1]; if (r && r.R && !r.error) { Q = qnorm4(qmul(matToQuat(r.R), Q)); inliers[f] = r.ni; } }
      quat[f] = Q.map((x) => +x.toFixed(7));
    }
    inliers[s.start] = inliers[Math.min(s.start + 1, n - 1)];
  }
  let consistency = null;
  if (fine) consistency = refinePath(quat, shots, pairs, pairs2, iters);
  // 'up' per shot from sky pixels, averaged in world coordinates
  const K = kernel();
  for (const s of shots) {
    let acc = [0, 0, 0], ws = 0;
    for (const [f, px] of samples) {
      if (f < s.start || f >= s.end) continue;
      const { d, w } = K.skyDir(px, 256, 128); const dw = qapply(qconj(quat[f]), d); acc = acc.map((v, k) => v + dw[k]); ws += w;
    }
    const len = Math.hypot(...acc);
    if (len < 1e-6) Object.assign(s, { up: [0, 1, 0], up_source: 'none', up_confidence: 0 });
    else Object.assign(s, { up: vnorm(acc).map((x) => +x.toFixed(6)), up_source: 'auto', up_confidence: +Math.min(1, (len / Math.max(ws, 1e-6)) * 1.5).toFixed(3) });
  }
  onProgress(1, 'listo');
  return { version: 1, analyzer: 'browser', source: { path: m.name, width, height, fps: +fps.toFixed(3), frames: n }, proxy: { path: m.name, width, height }, shots, quat, inliers, tracks: [], fine: fine ? { iters, ...consistency } : undefined, timing: { total_s: +((performance.now() - t0) / 1000).toFixed(1), prep_s: +(tPrep / 1000).toFixed(1), wait_s: +(tWait / 1000).toFixed(1), workers: P.n } };
}
// frame -> tracking images; canvas only as a fallback for pixel formats we don't read directly
let fbCtx = null;
function canvasRgba(sample, w, h) { if (!fbCtx || fbCtx.canvas.width !== w || fbCtx.canvas.height !== h) fbCtx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true }); sample.draw(fbCtx, 0, 0, w, h); return fbCtx.getImageData(0, 0, w, h).data; }
async function grayOf(sample) {
  const g = await sampleToGray(sample, TW, TH); if (g) return g;
  const rgba = canvasRgba(sample, TW, TH); const out = new Uint8Array(TW * TH);
  for (let p = 0, q = 0; p < out.length; p++, q += 4) out[p] = (rgba[q] * 77 + rgba[q + 1] * 150 + rgba[q + 2] * 29) >> 8; return out;
}
async function rgbaOf(sample, w, h) { return (await sampleToRgba(sample, w, h)) || canvasRgba(sample, w, h).slice(); }
const qnorm4 = (q) => { const l = Math.hypot(...q) || 1; return q.map((x) => x / l); };
const matToQuat = kernel().matToQuat;

// ---------------------------------------------------------------- follow a point in the browser (replaces /api/track)
let TRACKER = null;
function tracker() {
  if (TRACKER) return TRACKER;
  const src = `const K=(${kernel.toString()})();onmessage=(e)=>{const d=e.data;try{const fr=d.frames.map((b)=>new Uint8Array(b));postMessage({ok:true,tr:K.trackPoint(fr,d.w,d.h,d.quat,d.lo,d.frame,d.d0,d.rng)});}catch(err){postMessage({ok:false,error:String(err)});}};`;
  TRACKER = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  return TRACKER;
}
// m: media; an: its analysis; frame: source frame; d0: camera-frame direction. Tracks up to `span` frames each way within the shot.
export async function trackPointInVideo(m, an, frame, d0, { onProgress = () => {}, span = 240 } = {}) {
  const shot = an.shots.find((s) => s.start <= frame && frame < s.end) || { start: 0, end: an.quat.length };
  const lo = Math.max(shot.start, frame - span), hi = Math.min(shot.end, frame + span + 1);
  const { track } = await probeTrack(m); const t00 = await track.getFirstTimestamp().catch(() => 0); const fps = an.source?.fps || 30;
  const sink = new VideoSampleSink(track);
  const ts = []; for (let f = lo; f < hi; f++) ts.push(t00 + (f + 0.25) / fps);
  const frames = []; let i = 0, last = new Uint8Array(TW * TH);
  for await (const sample of sink.samplesAtTimestamps(ts)) {
    let g = last; if (sample) { try { g = await grayOf(sample); } finally { sample.close(); } }
    last = g; frames.push(g.slice().buffer); i++; if (i % 10 === 0) onProgress(0.8 * i / ts.length, `leyendo frames ${i}/${ts.length}`);
  }
  onProgress(0.85, 'siguiendo el punto…');
  const w = tracker();
  const res = await new Promise((resolve) => { w.onmessage = (e) => resolve(e.data); w.postMessage({ frames, w: TW, h: TH, quat: an.quat, lo, frame, d0, rng: [lo, hi] }, frames); });
  if (!res.ok) throw new Error(res.error);
  onProgress(1, 'listo');
  return { shot: an.shots.indexOf(shot), ...res.tr };
}

// pose graph on rotations: Q_f should agree with R1(f-1→f)·Q_{f-1}, R2(f-2→f)·Q_{f-2} and the same seen from f+1, f+2.
// Gauss-Seidel sweeps of a weighted quaternion mean (weights = RANSAC inliers); the first frame of each shot stays fixed.
// Returns the RMS disagreement (degrees) of the measurements with the path, before and after.
export function refinePath(quat, shots, pairs, pairs2, iters = 60) {
  const R = (p) => (p && p.R && !p.error && p.ni >= 30 ? matToQuat(p.R) : null);
  const n = quat.length; const r1 = new Array(n), r2 = new Array(n), w1 = new Float64Array(n), w2 = new Float64Array(n);
  for (let f = 0; f < n; f++) { r1[f] = R(pairs[f]); w1[f] = r1[f] ? pairs[f].ni : 0; r2[f] = R(pairs2[f]); w2[f] = r2[f] ? pairs2[f].ni : 0; }
  const Q = quat.map((q) => q.slice());
  const ang = (a, b) => { const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]); return 2 * Math.acos(Math.min(1, d)) * 180 / Math.PI; };
  const rms = () => { let s = 0, c = 0; for (const sh of shots) for (let f = sh.start; f < sh.end; f++) {
    if (f - 1 >= sh.start && r1[f - 1]) { s += ang(Q[f], qmul(r1[f - 1], Q[f - 1])) ** 2; c++; }
    if (f - 2 >= sh.start && r2[f - 2]) { s += ang(Q[f], qmul(r2[f - 2], Q[f - 2])) ** 2; c++; } } return c ? Math.sqrt(s / c) : 0; };
  const before = rms();
  for (let it = 0; it < iters; it++) {
    for (const sh of shots) for (let f = sh.start + 1; f < sh.end; f++) {
      const acc = [0, 0, 0, 0]; const ref = Q[f];
      const add = (q, w) => { if (!w) return; const s = q[0] * ref[0] + q[1] * ref[1] + q[2] * ref[2] + q[3] * ref[3] < 0 ? -w : w; for (let k = 0; k < 4; k++) acc[k] += s * q[k]; };
      if (r1[f - 1]) add(qmul(r1[f - 1], Q[f - 1]), w1[f - 1]);
      if (f - 2 >= sh.start && r2[f - 2]) add(qmul(r2[f - 2], Q[f - 2]), w2[f - 2]);
      if (f + 1 < sh.end && r1[f]) add(qmul(qconj(r1[f]), Q[f + 1]), w1[f]);
      if (f + 2 < sh.end && r2[f]) add(qmul(qconj(r2[f]), Q[f + 2]), w2[f]);
      if (acc[0] || acc[1] || acc[2] || acc[3]) Q[f] = qnorm4(acc);
    }
  }
  const after = rms();
  for (let f = 0; f < n; f++) quat[f] = Q[f].map((x) => +x.toFixed(7));
  return { rms_before_deg: +before.toFixed(4), rms_after_deg: +after.toFixed(4) };
}
