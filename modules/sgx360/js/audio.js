// Audio: music / sound layers (type 'audio') + each clip's own sound. One scheduler drives both the live preview
// (AudioContext) and the export mix (OfflineAudioContext), so what you hear is what is exported.
// Layer props: {path, volume (0..2), offset_s (where in the file to start), loop}; the layer's fade_in / fade_out (frames)
// are the fades. Clip cfg.audio = {volume, mute}. Clip sound crossfades over the transition between two clips.
import { Input, ALL_FORMATS, BlobSource, UrlSource, AudioBufferSink } from 'mediabunny';

export const AUDIO_EXT = /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|weba)$/i;
export const AUDIO_MIME = { mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', weba: 'audio/webm' };
let CTX = null;
export function audioCtx() { if (!CTX) { const C = window.AudioContext || window.webkitAudioContext; CTX = C ? new C({ latencyHint: 'interactive' }) : null; } return CTX; }

const cache = new Map();                        // url/key -> Promise<AudioBuffer|null>
// a music file: the browser's own decoder
export function decodeFile(key, url) {
  if (!cache.has(key)) cache.set(key, (async () => { const ctx = audioCtx(); if (!ctx) return null; const ab = await (await fetch(url)).arrayBuffer(); return await ctx.decodeAudioData(ab); })().catch((e) => { console.warn('audio decode', key, e); cache.delete(key); throw e; }));
  return cache.get(key);
}
// the sound track of a (possibly huge) 360 video: only the audio is decoded (WebCodecs via Mediabunny), streamed from disk
export function decodeVideoAudio(key, m) {
  if (!cache.has(key)) cache.set(key, (async () => {
    const ctx = audioCtx(); if (!ctx) return null;
    const src = m.file ? new BlobSource(m.file) : m.blob ? new BlobSource(m.blob) : m.url ? new UrlSource(m.url) : null; if (!src) return null;
    const input = new Input({ formats: ALL_FORMATS, source: src }); const track = await input.getPrimaryAudioTrack(); if (!track) return null;
    if (!(await track.canDecode())) {                             // no WebCodecs audio decoder: let the browser try the whole file (small files only)
      const size = m.file?.size ?? m.blob?.size ?? 0; if (!size || size > 400 * 1048576) return null;
      return await ctx.decodeAudioData(await (m.file || m.blob).arrayBuffer());
    }
    const t0 = await track.getFirstTimestamp().catch(() => 0);
    const parts = []; let ch = 1, sr = 48000;
    for await (const w of new AudioBufferSink(track).buffers()) { parts.push(w); ch = Math.max(ch, w.buffer.numberOfChannels); sr = w.buffer.sampleRate; }
    if (!parts.length) return null;
    const last = parts[parts.length - 1]; const len = Math.ceil((last.timestamp - t0 + last.buffer.duration) * sr) + 1;
    const out = ctx.createBuffer(Math.min(ch, 2), Math.max(1, len), sr);
    for (const w of parts) { const at = Math.max(0, Math.round((w.timestamp - t0) * sr)); for (let c = 0; c < out.numberOfChannels; c++) { const d = w.buffer.getChannelData(Math.min(c, w.buffer.numberOfChannels - 1)); out.getChannelData(c).set(d.subarray(0, Math.max(0, Math.min(d.length, len - at))), at); } }
    return out;
  })().catch((e) => { console.warn('video audio', key, e); return null; }));
  return cache.get(key);
}

// everything that sounds, with buffers resolved: [{buf, s, e, off, vol, fi, fo, loop}] in OUTPUT frames
// (s..e = when it plays on the film, off = seconds into the buffer at frame s, fi/fo = fade frames)
export async function audioPlan(project, tl, o) {
  const items = []; const jobs = [];
  for (const L of project.layers || []) {
    if (L.type !== 'audio' || L.enabled === false || !L.props?.path) continue;
    const url = o.urlFor(L.props.path); if (!url) continue;
    jobs.push(decodeFile(L.props.path + '|' + url, url).then((buf) => buf && items.push({ buf, s: L.start ?? 0, e: L.end ?? tl.total, off: L.props.offset_s ?? 0, vol: L.props.volume ?? 1, fi: L.fade_in ?? 0, fo: L.fade_out ?? 0, loop: !!L.props.loop })).catch(() => {}));
  }
  tl.clips.forEach((c, i) => {
    const A = c.cfg.audio || {}; if (c.cfg.kind === 'title' || A.mute || project.output?.clip_audio === false) return;
    const m = o.mediaOf(c.cfg); if (!m || m.missing || m.title) return;
    const tin = i > 0 ? (tl.trans[i - 1]?.frames | 0) : 0, tout = i < tl.clips.length - 1 ? (tl.trans[i]?.frames | 0) : 0;
    const sfps = c.an.source?.fps || tl.fps;
    jobs.push(decodeVideoAudio('v|' + (m.key || m.name), m).then((buf) => buf && items.push({ buf, s: c.off, e: c.off + c.L, off: c.plan.fin / sfps, vol: A.volume ?? 1, fi: tin, fo: tout, loop: false, clip: c.id })));
  });
  await Promise.all(jobs);
  return items;
}

// schedule `items` into ctx starting at output frame k (at ctx time `when`); returns the started nodes
export function schedule(ctx, dest, items, k, fps, when) {
  const nodes = [];
  for (const it of items) {
    if (k >= it.e) continue;
    const from = Math.max(k, it.s);                                  // first frame that sounds
    const startAt = when + (from - k) / fps; let bufOff = it.off + (from - it.s) / fps; const dur = (it.e - from) / fps;
    if (!it.loop && bufOff >= it.buf.duration) continue;
    if (it.loop) bufOff = ((bufOff % it.buf.duration) + it.buf.duration) % it.buf.duration;
    const src = ctx.createBufferSource(); src.buffer = it.buf; src.loop = it.loop;
    const g = ctx.createGain(); src.connect(g); g.connect(dest);
    const lvl = (f) => { let a = it.vol; if (it.fi > 0) a *= Math.min(1, Math.max(0, (f - it.s) / it.fi)); if (it.fo > 0) a *= Math.min(1, Math.max(0, (it.e - f) / it.fo)); return a; };
    const tOf = (f) => when + (f - k) / fps;
    g.gain.setValueAtTime(lvl(from), startAt);
    if (it.fi > 0 && from < it.s + it.fi) g.gain.linearRampToValueAtTime(lvl(it.s + it.fi), tOf(it.s + it.fi));
    if (it.fo > 0) { const f0 = Math.max(from, it.e - it.fo); g.gain.setValueAtTime(lvl(f0), tOf(f0)); g.gain.linearRampToValueAtTime(0, tOf(it.e)); }
    src.start(startAt, bufOff, it.loop ? undefined : Math.max(0.001, Math.min(dur, it.buf.duration - bufOff)));
    if (it.loop) src.stop(startAt + dur);
    nodes.push(src);
  }
  return nodes;
}

// live preview: start at frame k, stop on pause / seek
export class AudioPlayer {
  constructor() { this.nodes = []; this.tok = 0; }
  async start(project, tl, k, o) {
    const ctx = audioCtx(); if (!ctx) return; this.stop(); const tok = ++this.tok;
    try { if (ctx.state !== 'running') await ctx.resume(); } catch (e) { /* needs a tap */ }
    const t0 = performance.now(); const items = await audioPlan(project, tl, o); if (tok !== this.tok) return;
    const kk = k + ((performance.now() - t0) / 1000) * tl.fps;         // decoding took a moment: join where the picture is now
    if (!this.master) { this.master = ctx.createGain(); this.master.connect(ctx.destination); }
    this.nodes = schedule(ctx, this.master, items, kk, tl.fps, ctx.currentTime + 0.03);
  }
  stop() { this.tok++; for (const n of this.nodes) { try { n.stop(); } catch (e) { /* not started */ } } this.nodes = []; }
}
// iOS: an AudioContext only starts from a tap; call this from the Play button handler
export function unlockAudio() { const ctx = audioCtx(); if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); }

// export: the whole mix for frames k0..k1, rendered offline
export async function renderMix(project, tl, k0, k1, o, sampleRate = 48000) {
  const items = await audioPlan(project, tl, o); if (!items.length) return null;
  const len = Math.max(1, Math.ceil(((k1 - k0) / tl.fps) * sampleRate));
  const OC = window.OfflineAudioContext || window.webkitOfflineAudioContext; const ctx = new OC(2, len, sampleRate);
  schedule(ctx, ctx.destination, items, k0, tl.fps, 0);
  return await ctx.startRendering();
}
export function sliceBuffer(buf, a, b) {             // samples a..b as a new AudioBuffer
  const n = Math.max(1, Math.min(b, buf.length) - a); const out = new AudioBuffer({ length: n, numberOfChannels: buf.numberOfChannels, sampleRate: buf.sampleRate });
  for (let c = 0; c < buf.numberOfChannels; c++) out.copyToChannel(buf.getChannelData(c).subarray(a, a + n), c);
  return out;
}
// duration of a music file in seconds (for sizing the new layer)
export async function audioDuration(url) { const v = new Audio(); v.preload = 'metadata'; v.src = url; return new Promise((res, rej) => { v.onloadedmetadata = () => res(v.duration); v.onerror = () => rej(new Error('el navegador no puede leer este audio')); }); }
