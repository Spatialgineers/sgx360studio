// SGX Render Node: the final render on the editor's own PC (NVIDIA GPU, NVENC) from the camera masters at full
// resolution, one encode. The Studio sends the timeline as JSON (schema sgx-render/1); the node finds the masters on
// disk by file name and never uses proxies. Talks to http://127.0.0.1:47360 (pairing code -> token, progress over
// WebSocket). If the browser can't reach it (sandboxed page), the Studio downloads the job (.sgxjob.json) and the
// node picks it up from Downloads.

export const NODE_URL = 'http://127.0.0.1:47360';
const TOKEN_KEY = 'sgx360.node.token';
const getTok = () => { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } };
const setTok = (t) => { try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch (e) { /* storage blocked */ } };
// SGX360 Desktop: the app opens this page from the node with its token in the #hash (never sent to a server); keep it, clean the URL
export const DESKTOP = /[?&]desktop=1/.test(location.search);
try { const m = /sgxtoken=([0-9a-f]+)/.exec(location.hash); if (m) { setTok(m[1]); history.replaceState(null, '', location.pathname + location.search); } } catch (e) { /* no history */ }
if (DESKTOP) { try { document.documentElement.classList.add('desktop'); document.title = 'SGX360 Studio'; } catch (e) { /* no DOM */ } }
// the desktop app's node lives while this window talks to it: a heartbeat every 20 s
if (DESKTOP) setInterval(() => { fetch(NODE_URL + '/health?refresh=0').catch(() => {}); }, 20000);

async function call(path, o = {}) {
  const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), o.timeout ?? 4000);
  try {
    const r = await fetch(NODE_URL + path, { method: o.method || 'GET', headers: { 'Content-Type': 'application/json', 'X-SGX-Token': getTok() }, body: o.body ? JSON.stringify(o.body) : undefined, signal: ctrl.signal });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const er = j.error; const e = new Error((typeof er === 'string' ? er : er?.message ? `${er.type || 'error'}: ${er.message}` : '') || `el nodo respondió ${r.status}`); e.status = r.status; e.type = er?.type; throw e; }
    return j;
  } finally { clearTimeout(tm); }
}
export const node = {
  health: () => call('/health?refresh=0', { timeout: 2500 }),
  async pair(code) { const j = await call('/pair', { method: 'POST', body: { code: String(code).trim(), name: 'SGX360 Studio' } }); setTok(j.token); return j; },
  askCode: () => call('/pair'),
  forget: () => setTok(''),
  paired: () => !!getTok(),
  check: (job) => call('/jobs?check=1', { method: 'POST', body: job, timeout: 30000 }),
  submit: (job) => call('/jobs', { method: 'POST', body: job, timeout: 15000 }),
  task: (id) => call('/jobs/' + id),
  cancel: (id) => call('/jobs/' + id, { method: 'DELETE' }),
  open: (id) => call('/open/' + id, { method: 'POST' }),
  config: (body) => call('/config', body ? { method: 'POST', body } : {}),
  proxies: (media, width = 2048) => call('/proxies', { method: 'POST', body: { media, width }, timeout: 15000 }),
  async studio(blob) {                                           // a .sgxrender.zip package: the node renders it with this same Studio
    const r = await fetch(NODE_URL + '/studio/jobs', { method: 'POST', headers: { 'X-SGX-Token': getTok() }, body: blob });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || `el nodo respondió ${r.status}`); return j;
  },
  // Claude through the node: the API key stays on this PC (never in the page); the node meters a monthly cap
  ai: (body) => call('/ai/messages', { method: 'POST', body, timeout: 300000 }),
  aiUsage: () => call('/ai/usage'),
  prepare60: (media) => call('/prepare60', { method: 'POST', body: { media }, timeout: 60000 }),
  jobs: () => call('/jobs'),
  fileUrl: (id) => `${NODE_URL}/files/${id}?token=${encodeURIComponent(getTok())}`,
  watch(onTask) {                                                // WebSocket progress; returns close()
    let ws = null, closed = false, retry = null;
    const open = () => {
      if (closed) return;
      try { ws = new WebSocket(NODE_URL.replace('http', 'ws') + '/ws?token=' + encodeURIComponent(getTok())); } catch (e) { retry = setTimeout(open, 3000); return; }
      ws.onmessage = (e) => { try { const m = JSON.parse(e.data); if (m.type === 'task') onTask(m.task); else if (m.type === 'hello') (m.tasks || []).forEach(onTask); } catch (x) { /* ignore */ } };
      ws.onclose = () => { if (!closed) retry = setTimeout(open, 3000); };
    };
    open();
    return () => { closed = true; clearTimeout(retry); try { ws?.close(); } catch (e) { /* ignore */ } };
  },
};

// Studio transition -> what phase 1 of the node renders (ffmpeg xfade); the others are approximated
export const NODE_EXACT = new Set(['crossfade', 'fade_black', 'fade_white', 'dissolve', 'swipe_left', 'swipe_right', 'swipe_up', 'swipe_down', 'wipe', 'wipe_up']);

const base = (p) => String(p || '').split(/[\\/]/).pop();

// the project -> render job (sgx-render/1). tl = buildTimeline(project); mediaOf(cfg) -> {name, an, title}
export function buildRenderJob(project, tl, mediaOf, o = {}) {
  const F = tl.fps; const warnings = []; const clips = []; const transitions = [];
  const layers = project.layers || [];
  tl.clips.forEach((c, i) => {
    const cfg = c.cfg; const m = mediaOf(cfg) || {}; const L = c.L / F; const name = cfg.name || m.name || c.id;
    let clip;
    if (cfg.kind === 'title') {
      if (cfg.photo && cfg.background?.image) clip = { id: c.id, name, media: base(cfg.background.image), kind: 'image', duration: +L.toFixed(4) };
      else { clip = { id: c.id, name, kind: 'color', color_hex: '#000000', duration: +L.toFixed(4) }; warnings.push(`${name}: las tarjetas de título (intro, outro, espacios) salen en negro en el render local hasta la fase 2`); }
    } else {
      const sf = m.an?.source?.fps || F; const n = m.an?.quat?.length || Math.round(L * sf);
      clip = { id: c.id, name, media: m.name || base(cfg.source), in: +((cfg.in ?? 0) / sf).toFixed(4), out: +((cfg.out ?? n) / sf).toFixed(4) };
      if (m.interp) clip.interp = 'rife60';
      const st = cfg.stabilize || {};
      if (st.heading_deg) clip.rotation = { yaw: +st.heading_deg || 0, pitch: 0, roll: 0 };
      if (st.enabled !== false && !c.plan?.identity) warnings.push(`${name}: la estabilización cuadro a cuadro aún no va en el render local (llega en P2); el clip sale como el master`);
      if (cfg.aim?.keys?.length) warnings.push(`${name}: la orientación animada aún no va en el render local`);
      const A = cfg.audio || {}; if (A.mute) clip.audio = false; if (A.volume != null && A.volume !== 1) clip.volume = A.volume;
      if (m.missing) warnings.push(`${name}: el video no está vinculado en este navegador (no importa para el nodo: lo busca por nombre en tu disco)`);
    }
    // color effect that covers exactly this clip -> the clip's own grade
    const own = layers.find((l) => l.type === 'effect' && l.enabled !== false && l.props?.kind === 'color' && Math.abs((l.start ?? 0) - c.off) <= 2 && Math.abs((l.end ?? tl.total) - (c.off + c.L)) <= 2);
    if (own && !(own.start <= 0 && (own.end ?? tl.total) >= tl.total)) clip.color = { exposure: own.props.exposure ?? 0, contrast: own.props.contrast ?? 1, saturation: own.props.saturation ?? 1 };
    clips.push(clip);
    const tr = tl.trans[i];
    if (tr && i < tl.clips.length - 1 && tr.frames > 0) { transitions.push({ after: c.id, type: tr.type, duration: +(tr.frames / F).toFixed(4) }); if (!NODE_EXACT.has(tr.type)) warnings.push(`transición ${tr.type} después de ${name}: en fase 1 sale como una transición parecida de ffmpeg (la del Studio llega con el compositor GPU)`); }
  });
  const job = { schema: 'sgx-render/1', name: o.name || project.name || 'SGX360', created: new Date().toISOString(), app: 'SGX360 Studio', clips, transitions, audio_tracks: [], output: { preset: o.preset || '360_5.7k' } };
  if (o.mediaRoots?.length) job.media_roots = o.mediaRoots;
  // whole-film grade, LUT, fade to black
  for (const l of layers) {
    if (l.type !== 'effect' || l.enabled === false) continue; const p = l.props || {}; const whole = (l.start ?? 0) <= 0 && (l.end ?? tl.total) >= tl.total - 1;
    if (p.kind === 'color' && whole) job.color = { ...(job.color || {}), exposure: p.exposure ?? 0, contrast: p.contrast ?? 1, saturation: p.saturation ?? 1 };
    else if (p.kind === 'lut' && p.path && whole) job.color = { ...(job.color || { exposure: 0, contrast: 1, saturation: 1 }), lut: base(p.path) };
    else if (p.kind === 'black' && (l.end ?? tl.total) >= tl.total - 2) job.fade_out = +(((l.end ?? tl.total) - (l.start ?? 0)) / F).toFixed(3);
    else if (p.kind === 'black' && (l.start ?? 0) <= 1) job.fade_in = +(((l.end ?? 0) - (l.start ?? 0)) / F).toFixed(3);
    else if (p.kind === 'color' && !whole && !tl.clips.some((c) => Math.abs((l.start ?? 0) - c.off) <= 2 && Math.abs((l.end ?? tl.total) - (c.off + c.L)) <= 2)) warnings.push('un ajuste de color que cubre solo parte de un clip aún no va en el render local (sí los que cubren un clip entero o toda la película)');
    else if (p.kind !== 'color') warnings.push(`efecto ${p.kind}: aún no va en el render local`);
  }
  for (const l of layers) {
    if (l.type !== 'audio' || l.enabled === false || !l.props?.path) continue; const p = l.props;
    job.audio_tracks.push({ media: base(p.path), start: +((l.start ?? 0) / F).toFixed(4), in: +(p.offset_s ?? 0), length: +(((l.end ?? tl.total) - (l.start ?? 0)) / F).toFixed(4), volume: p.volume ?? 1, fade_in: +((l.fade_in ?? 0) / F).toFixed(3), fade_out: +((l.fade_out ?? 0) / F).toFixed(3) });
  }
  const gfx = layers.filter((l) => !['effect', 'audio'].includes(l.type) && l.enabled !== false && !l.owner);
  if (gfx.length) warnings.push(`${gfx.length} capa(s) gráficas (textos, pines, 3D, partículas) aún no van en el render local: llegan en P2 como overlays pre-renderizados`);
  if (project.nadir?.on) warnings.push('el parche de nadir aún no va en el render local');
  return { job, warnings: [...new Set(warnings)] };
}
