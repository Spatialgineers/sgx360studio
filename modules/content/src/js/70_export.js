/* =====================================================================
   Exportar: video en tiempo real, video cuadro a cuadro y foto PNG
   ===================================================================== */
const EX = { busy: false, cancel: false, live: false, fine: false, blob: null, url: '', name: '', info: '', comp: document.createElement('canvas'), cctx: null, onProgress: null };
EX.cctx = EX.comp.getContext('2d');
// Algunos navegadores solo capturan un canvas que está en el documento.
EX.comp.style.cssText = 'position:fixed;right:0;bottom:0;width:2px;height:2px;opacity:0.01;pointer-events:none';
document.body.appendChild(EX.comp);

function exportDims() {
  const f = FORMATS[S.format], k = S.exp.res / 1080;
  return [even(f.w * k), even(f.h * k)];
}
function compositeFrame() {
  const c = EX.comp, x = EX.cctx;
  x.clearRect(0, 0, c.width, c.height);
  x.drawImage(glCanvas, 0, 0, c.width, c.height);
  drawOverlay(x, c.width, c.height, true);
}
function beginExport() {
  const [W, H] = exportDims();
  view.exporting = true;
  setRenderSize(W, H);
  EX.comp.width = W; EX.comp.height = H;
  return [W, H];
}
function endExport() {
  view.exporting = false; view.alpha = false;
  EX.live = false; EX.fine = false; EX.busy = false; EX.cancel = false;
  $('rec-badge').hidden = true;
  layoutFrame();
}
function setResult(blob, ext, info) {
  if (EX.url) URL.revokeObjectURL(EX.url);
  EX.blob = blob; EX.url = URL.createObjectURL(blob); EX.info = info;
  const slug = (charInfo.name || 'sgx').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'sgx';
  EX.name = `${slug}-${S.format.replace(':', 'x')}-${S.recipe}.${ext}`;
}
function progress(p, label) { EX.onProgress?.(p, label); }

function recorderMime() {
  if (!window.MediaRecorder) return null;
  // MP4 solo si es H.264: el 'video/mp4' genérico de Chrome guarda VP9, que no abre en iPhone ni en muchos editores.
  const list = [['video/mp4;codecs=avc1.640028,mp4a.40.2', 'mp4'], ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'mp4'], ['video/mp4;codecs=avc1.42E01E', 'mp4'], ['video/webm;codecs=vp9,opus', 'webm'], ['video/webm;codecs=vp8,opus', 'webm'], ['video/webm', 'webm'], ['video/mp4', 'mp4']];
  for (const [mime, ext] of list) if (MediaRecorder.isTypeSupported(mime)) return { mime, ext };
  return null;
}

/** Graba la toma mientras corre en vivo. La calidad depende de que el equipo sostenga los cuadros. */
async function recordRealtime() {
  const pick = recorderMime();
  if (!pick || !EX.comp.captureStream) throw new Error('Este navegador no puede grabar el lienzo. Prueba el modo Fino o usa Chrome.');
  await loadFonts();
  const [W, H] = beginExport();
  const stream = EX.comp.captureStream(S.exp.fps);
  if (AU.buf) {
    const ctx = audioCtx();
    AU.dest = ctx.createMediaStreamDestination();
    AU.gain.connect(AU.dest);
    AU.dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
  }
  const chunks = [];
  const rec = new MediaRecorder(stream, { mimeType: pick.mime, videoBitsPerSecond: Math.round(W * H * S.exp.fps * 0.16) });
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise((res) => { rec.onstop = res; });
  $('rec-badge').hidden = false; $('rec-text').textContent = 'GRABANDO';
  if (!tlStart(true)) { endExport(); return false; }
  renderFrame(); compositeFrame();
  rec.start(250);
  EX.live = true;
  await new Promise((res) => { TL.onEnd = res; });
  // Deja salir el último cuadro antes de cerrar el archivo.
  await sleep(160);
  rec.stop();
  await stopped;
  stream.getTracks().forEach((t) => t.stop());
  if (AU.dest) { try { AU.gain.disconnect(AU.dest); } catch { /* ya desconectado */ } AU.dest = null; }
  const cancelled = EX.cancel;
  endExport();
  if (cancelled) return false;
  const blob = new Blob(chunks, { type: pick.mime.split(';')[0] });
  setResult(blob, pick.ext, `${W}×${H} · ${S.exp.fps} fps · tiempo real`);
  return true;
}

/* ---------- Grabación en vivo: lo que el usuario hace en la escena, sin receta ---------- */
const FREE_MAX = 120;
async function startFree() {
  const pick = recorderMime();
  if (EX.busy || !pick || !EX.comp.captureStream) return;
  if (TL.on) tlStop();
  EX.busy = true;
  await loadFonts();
  const [W, H] = beginExport();
  const stream = EX.comp.captureStream(S.exp.fps), chunks = [];
  const rec = new MediaRecorder(stream, { mimeType: pick.mime, videoBitsPerSecond: Math.round(W * H * S.exp.fps * 0.16) });
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  EX.free = { rec, chunks, stream, pick, W, H, t0: performance.now() };
  $('rec-badge').hidden = false;
  $('btn-rec').textContent = '■ Terminar';
  renderFrame(); compositeFrame();
  rec.start(250);
  EX.live = true;
  if (tab === 'export') renderTab();
  toast('Grabando en vivo. Toca Terminar cuando acabes.');
}
async function stopFree(discard) {
  const f = EX.free;
  if (!f) return;
  EX.free = null; EX.live = false;
  const stopped = new Promise((res) => { f.rec.onstop = res; });
  f.rec.stop();
  await stopped;
  f.stream.getTracks().forEach((t) => t.stop());
  endExport();
  $('btn-rec').textContent = '● Grabar';
  if (!discard && f.chunks.length) {
    setResult(new Blob(f.chunks, { type: f.pick.mime.split(';')[0] }), f.pick.ext, `${f.W}×${f.H} · ${S.exp.fps} fps · en vivo`);
    EX.name = EX.name.replace(/-[a-z]+\.(\w+)$/, '-en-vivo.$1');
    tab = 'export'; renderTabs();
    toast('Video listo. Revísalo y guárdalo.');
  }
  renderTab();
}

async function pickEncoder(W, H, fps) {
  if (!window.VideoEncoder || !window.VideoFrame) return null;
  const bitrate = Math.round(W * H * fps * 0.2);
  const tries = [
    { box: 'mp4', mux: 'avc', codec: 'avc1.64002A', avc: { format: 'avc' } },
    { box: 'mp4', mux: 'avc', codec: 'avc1.4D402A', avc: { format: 'avc' } },
    { box: 'webm', mux: 'V_VP9', codec: 'vp09.00.41.08' },
    { box: 'webm', mux: 'V_VP8', codec: 'vp8' },
  ];
  for (const t of tries) {
    const config = { codec: t.codec, width: W, height: H, bitrate, framerate: fps, ...(t.avc ? { avc: t.avc } : {}) };
    try { if ((await VideoEncoder.isConfigSupported(config)).supported) return { ...t, config }; } catch { /* siguiente */ }
  }
  return null;
}
async function pickAudio(box) {
  if (!AU.buf || !window.AudioEncoder) return null;
  const tries = box === 'mp4' ? [['aac', 'mp4a.40.2'], ['opus', 'opus']] : [['A_OPUS', 'opus']];
  for (const [mux, codec] of tries) {
    const config = { codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 };
    try { if ((await AudioEncoder.isConfigSupported(config)).supported) return { mux, config }; } catch { /* siguiente */ }
  }
  return null;
}

/** Render cuadro a cuadro con reloj propio: cada cuadro sale completo aunque el equipo sea lento. */
async function recordFine() {
  const [W0, H0] = exportDims(), fps = S.exp.fps;
  const enc = await pickEncoder(W0, H0, fps);
  if (!enc) throw new Error('Este navegador no tiene codificador de video (WebCodecs). Usa el modo Rápido.');
  const aud = await pickAudio(enc.box);
  const { Muxer, ArrayBufferTarget } = await import(MUXERS[enc.box]);
  await loadFonts();
  const [W, H] = beginExport();
  buildTimeline();
  if (!TL.segs.length) { endExport(); throw new Error('La secuencia está vacía.'); }
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: enc.mux, width: W, height: H, frameRate: fps },
    ...(aud ? { audio: { codec: aud.mux, numberOfChannels: 2, sampleRate: 48000 } } : {}),
    ...(enc.box === 'mp4' ? { fastStart: 'in-memory' } : {}),
    firstTimestampBehavior: 'offset',
  });
  let err = null;
  const venc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { err = e; } });
  venc.configure(enc.config);

  EX.fine = true; // el bucle en vivo se detiene; aquí se avanza el mundo a mano
  tlReset();
  TL.look0 = S.char.look; TL.on = true; controls.enabled = false;
  $('rec-badge').hidden = false; $('rec-text').textContent = 'RENDER';
  const total = Math.max(1, Math.round(TL.dur * fps)), dt = 1 / fps;
  try {
    for (let i = 0; i < total && !EX.cancel && !err; i++) {
      TL.t = i * dt;
      stepWorld(i === 0 ? 0 : dt, true);
      renderFrame();
      compositeFrame();
      const frame = new VideoFrame(EX.comp, { timestamp: Math.round(i * 1e6 * dt), duration: Math.round(1e6 * dt) });
      venc.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();
      while (venc.encodeQueueSize > 4) await sleep(2);
      if (i % 3 === 0) { progress(i / total * (aud ? 0.9 : 0.97), `Cuadro ${i + 1} de ${total}`); await sleep(0); }
    }
    await venc.flush();
    if (aud && !EX.cancel && !err) {
      progress(0.92, 'Mezclando audio');
      const pcm = await renderAudioSlice(total * dt);
      const aenc = new AudioEncoder({ output: (chunk, meta) => muxer.addAudioChunk(chunk, meta), error: (e) => { err = e; } });
      aenc.configure(aud.config);
      const L = pcm.getChannelData(0), R = pcm.numberOfChannels > 1 ? pcm.getChannelData(1) : L, step = 4800;
      for (let o = 0; o < pcm.length; o += step) {
        const n = Math.min(step, pcm.length - o), data = new Float32Array(n * 2);
        data.set(L.subarray(o, o + n), 0); data.set(R.subarray(o, o + n), n);
        const ad = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((o / 48000) * 1e6), data });
        aenc.encode(ad); ad.close();
      }
      await aenc.flush(); aenc.close();
    }
  } finally {
    try { venc.close(); } catch { /* ya cerrado */ }
    TL.on = false;
    if (TL.look0 && TL.look0 !== S.char.look) applyLook(TL.look0);
    setMode(S.mode);
  }
  const cancelled = EX.cancel;
  endExport();
  syncTransport();
  if (err) throw err;
  if (cancelled) return false;
  muxer.finalize();
  const blob = new Blob([target.buffer], { type: enc.box === 'mp4' ? 'video/mp4' : 'video/webm' });
  const note = AU.buf && !aud ? ' · sin audio' : aud && enc.box === 'mp4' && aud.mux === 'opus' ? ' · audio Opus' : '';
  setResult(blob, enc.box, `${W}×${H} · ${fps} fps · cuadro a cuadro${note}`);
  return true;
}

/** Foto del cuadro actual. Con fondo transparente se oculta el entorno y queda solo el personaje. */
async function exportPng() {
  await loadFonts();
  const [W, H] = beginExport();
  const bg = scene.background, fog = scene.fog;
  if (S.exp.alpha) { view.alpha = true; scene.background = null; scene.fog = null; envGroup.visible = false; refGroup.visible = false; renderer.setClearColor(0x000000, 0); }
  renderFrame();
  if (S.exp.alpha) { EX.cctx.clearRect(0, 0, W, H); EX.cctx.drawImage(glCanvas, 0, 0, W, H); } // sin fondo: tampoco lleva textos
  else compositeFrame();
  const blob = await new Promise((res) => EX.comp.toBlob(res, 'image/png'));
  scene.background = bg; scene.fog = fog; envGroup.visible = true; refGroup.visible = true;
  endExport();
  if (!blob) throw new Error('No se pudo crear la imagen.');
  setResult(blob, 'png', `${W}×${H} · PNG${S.exp.alpha ? ' con transparencia' : ''}`);
  return true;
}

/** Entrega el archivo: por la capacidad de descargas donde exista, o con un enlace de descarga normal. */
async function saveResult() {
  if (!EX.blob) return;
  let dl = null;
  try { dl = window.claude?.use ? await window.claude.use('downloads') : null; } catch { dl = null; }
  if (dl) {
    try { await dl.save({ filename: EX.name, data: EX.blob }); toast('Archivo guardado.'); }
    catch (e) {
      const msg = { declined: 'Guardado cancelado.', rate_limited: 'Hay otro guardado abierto. Espera un momento y repite.', too_large: 'El archivo es demasiado grande para esta vista. Baja la resolución o la duración.', host_unavailable: 'Esta app no puede guardar archivos. Abre el estudio en un navegador o en una computadora.' }[e?.code];
      toast(msg || 'No se pudo guardar aquí. Abre el estudio en un navegador para descargar.');
    }
    return;
  }
  const a = h('a', { href: EX.url, download: EX.name });
  document.body.appendChild(a); a.click(); a.remove();
}
