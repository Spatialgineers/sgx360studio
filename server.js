// SGX Studio · un solo servidor (Express), con la forma de las apps que publica Google AI Studio en Cloud Run.
//   /                      el Studio del equipo (360 + FOOH + Content + Entregas)
//   /ver/?s=ID             el visor del cliente
//   POST /api/claude       Claude para los estudios (la llave vive solo aquí)
//   /api/bunny/videos      crear (firma TUS), refrescar y borrar entregas en Bunny Stream
//   POST /api/shares       publicar un link para el cliente
//   GET  /api/share?id=    público: lo que el visor necesita para reproducir
//   GET  /_blob/<id>       archivos que guardan los estudios
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import * as bunny from './server/bunny.js';
import { buildRequest, callClaude } from './server/claude.js';
import { fbConfig, STORAGE_ORIGIN, teamFromRequest, getDoc, setDoc, patchDoc, deleteDoc } from './server/firebase.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(ROOT, 'dist');
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
const PROD = process.env.NODE_ENV === 'production';
const env = (k, d = '') => (process.env[k] || d).trim();
const id = (n) => randomBytes(n).toString('base64url').replace(/[-_]/g, '').slice(0, n);
const now = () => Date.now();
const PROJECTIONS = ['360', '360tb', '360sbs', 'flat'];

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '45mb' }));                  // Claude recibe hasta 8 imágenes en base64
app.use((_req, res, next) => {
  // Sin X-Frame-Options: AI Studio previsualiza la app en un marco y el visor se inserta en la web del cliente.
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');     // el popup de Google
  if (PROD) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});
app.get('/healthz', (_req, res) => res.status(200).send('OK'));
app.get('/firebase-applet-config.json', (_req, res) => res.json(fbConfig));     // configuración pública de la app web

const team = (handler) => async (req, res) => {
  const who = await teamFromRequest(req);
  if (!who) return res.status(401).json({ error: 'Inicia sesión con tu cuenta del equipo.', code: 'not_granted' });
  try { await handler(req, res, who); }
  catch (e) {
    console.warn(`[api] ${req.method} ${req.path}: ${e.message}`);
    if (!res.headersSent) res.status(e.http || (e.status === 403 ? 403 : 502)).json({ error: e.public || 'No se pudo completar. Intenta otra vez.', code: e.code || 'error' });
  }
};
const bad = (http, msg, code) => Object.assign(new Error(msg), { http, public: msg, code });

// ------------------------------------------------------------------------------------------ Claude
const claudeHits = new Map();                              // uid -> { day, n, minute, m }
function claudeAllowed(uid) {
  const day = new Date().toISOString().slice(0, 10), minute = Math.floor(now() / 60000);
  const h = claudeHits.get(uid) || { day, n: 0, minute, m: 0 };
  if (h.day !== day) { h.day = day; h.n = 0; }
  if (h.minute !== minute) { h.minute = minute; h.m = 0; }
  h.n++; h.m++; claudeHits.set(uid, h);
  return h.m <= 20 && h.n <= Number(env('CLAUDE_USER_DAILY', '400'));
}
app.get('/api/claude/status', (_req, res) => res.json({ mode: env('ANTHROPIC_API_KEY') && env('CLAUDE_MODEL') ? 'live' : (!PROD && env('CLAUDE_MOCK') ? 'mock' : 'off') }));
app.post('/api/claude', team(async (req, res, who) => {
  const body = req.body || {};
  if (!PROD && env('CLAUDE_MOCK')) return res.json({ text: body.json ? '{"say":"Respuesta de prueba.","ops":[]}' : 'Respuesta de prueba.', stop: 'end_turn', usage: {} });
  const key = env('ANTHROPIC_API_KEY'), model = env('CLAUDE_MODEL');
  if (!key || !model) throw bad(503, 'Claude no está configurado en el servidor.', 'no_key');
  if (!claudeAllowed(who.uid)) throw bad(429, 'Demasiadas preguntas seguidas. Espera un momento.', 'rate_limited');
  const ctl = new AbortController(); res.on('close', () => { if (!res.writableEnded) ctl.abort(); });
  try {
    const out = await callClaude(buildRequest(body, model), key, ctl.signal);
    const u = out.usage || {};
    console.log(`[claude] ${String(body.module || '-')} in=${u.input_tokens || 0} out=${u.output_tokens || 0} cache=${u.cache_read_input_tokens || 0}`);
    res.json({ text: out.text, stop: out.stop, usage: out.usage });
  } catch (e) {
    throw bad(e.code === 400 ? 400 : e.code === 429 ? 429 : 502, e.code === 429 ? 'Claude está ocupado. Intenta en un momento.' : 'Claude no respondió. Intenta otra vez.', e.code === 429 ? 'rate_limited' : 'claude');
  }
}));

// ------------------------------------------------------------------------------------------ Bunny Stream
function bunnyConf() {
  const lib = env('BUNNY_LIBRARY_ID'), key = env('BUNNY_STREAM_KEY');
  if (!lib || !key) throw bad(503, 'Bunny no está configurado todavía (falta la librería o la llave).', 'no_bunny');
  return { lib, key, cdn: env('BUNNY_CDN_HOST') };
}
app.get('/api/bunny/status', (_req, res) => res.json({ ready: !!(env('BUNNY_LIBRARY_ID') && env('BUNNY_STREAM_KEY') && env('BUNNY_CDN_HOST')) }));

app.post('/api/bunny/videos', team(async (req, res, who) => {
  const conf = bunnyConf(); const d = req.body || {};
  const projectId = String(d.projectId || '').replace(/[^A-Za-z0-9_-]/g, ''); if (!projectId) throw bad(400, 'Elige un proyecto.');
  const proj = await getDoc(`projects/${projectId}`, who.token); if (!proj) throw bad(404, 'Ese proyecto no existe.');
  const title = String(d.title || d.fileName || 'Entrega').slice(0, 200);
  const projection = PROJECTIONS.includes(d.projection) ? d.projection : 'flat';
  const v = await bunny.createVideo(conf.lib, conf.key, `${proj.name} · ${title}`, env('BUNNY_COLLECTION_ID') || undefined);
  const aid = id(16);
  await setDoc(`assets/${aid}`, {
    projectId, title, projection, module: String(d.module || 'upload').slice(0, 40), fileName: String(d.fileName || '').slice(0, 300), size: Number(d.size) || 0,
    status: 'uploading', playable: false, createdBy: { uid: who.uid, email: who.email, name: who.name }, createdAt: now(), updatedAt: now(),
    bunny: { libraryId: conf.lib, videoId: v.guid, status: 0, encodeProgress: 0 },
  }, who.token);
  const expire = Math.floor(now() / 1000) + 24 * 3600;
  res.json({ assetId: aid, videoId: v.guid, libraryId: conf.lib, expire, signature: bunny.tusSignature(conf.lib, conf.key, expire, v.guid) });
}));

const assetId = (req) => String(req.params.id || '').replace(/[^A-Za-z0-9]/g, '');
app.post('/api/bunny/videos/:id/refresh', team(async (req, res, who) => {
  const conf = bunnyConf(); const aid = assetId(req);
  const a = await getDoc(`assets/${aid}`, who.token); if (!a) throw bad(404, 'Esa entrega no existe.');
  if (!a.bunny?.videoId) return res.json({ status: a.status, playable: a.playable });
  const m = bunny.mapVideo(await bunny.getVideo(conf.lib, conf.key, a.bunny.videoId), conf.cdn);
  const patch = { status: m.status, playable: m.playable, bunny: { ...a.bunny, ...m.bunny, libraryId: conf.lib }, updatedAt: now() };
  await patchDoc(`assets/${aid}`, patch, who.token);
  res.json({ status: patch.status, playable: patch.playable, bunny: patch.bunny });
}));
app.delete('/api/bunny/videos/:id', team(async (req, res, who) => {
  const conf = bunnyConf(); const aid = assetId(req);
  const a = await getDoc(`assets/${aid}`, who.token);
  if (a?.bunny?.videoId) await bunny.deleteVideo(conf.lib, conf.key, a.bunny.videoId).catch((e) => { if (e.status !== 404) throw e; });
  await deleteDoc(`assets/${aid}`, who.token);
  res.json({ ok: true });
}));

// ------------------------------------------------------------------------------------------ links del cliente
// El link guarda una copia de lo que el visor necesita (título y HLS de cada video): el cliente nunca lee las entregas.
app.post('/api/shares', team(async (req, res, who) => {
  const d = req.body || {};
  const projectId = String(d.projectId || '').replace(/[^A-Za-z0-9_-]/g, '');
  const proj = await getDoc(`projects/${projectId}`, who.token); if (!proj) throw bad(404, 'Ese proyecto no existe.');
  const ids = (Array.isArray(d.assetIds) ? d.assetIds : []).map((x) => String(x).replace(/[^A-Za-z0-9]/g, '')).filter(Boolean).slice(0, 50);
  if (!ids.length) throw bad(400, 'Elige al menos una entrega.');
  const assets = await Promise.all(ids.map((a) => getDoc(`assets/${a}`, who.token)));
  if (assets.some((a) => !a || a.projectId !== projectId)) throw bad(400, 'Hay entregas que no son de este proyecto.');
  if (assets.some((a) => !a.playable || !a.bunny?.hls)) throw bad(400, 'Hay entregas que Bunny todavía no termina de codificar.');
  const items = assets.map((a, i) => ({ id: ids[i], title: a.title, projection: a.projection, hls: a.bunny.hls, poster: a.bunny.thumb || '', width: a.bunny.width || 0, height: a.bunny.height || 0, duration: a.bunny.length || 0 }));
  const sid = id(12);
  await setDoc(`shares/${sid}`, {
    projectId, assetIds: ids, items, title: String(d.title || proj.name).slice(0, 200), client: String(proj.client || ''),
    note: String(d.note || '').slice(0, 2000), active: true, createdBy: { uid: who.uid, email: who.email, name: who.name }, createdAt: now(),
  }, who.token);
  res.json({ id: sid, url: `${req.protocol}://${req.get('host')}/ver/?s=${sid}` });
}));

app.get('/api/share', async (req, res) => {
  res.set('Cache-Control', 'no-store'); res.set('Access-Control-Allow-Origin', '*');
  const sid = String(req.query.id || '').replace(/[^A-Za-z0-9]/g, '');
  if (!sid) return res.status(400).json({ error: 'Falta el id del link.' });
  let s = null;
  try { s = await getDoc(`shares/${sid}`); } catch (e) { if (e.status !== 403) return res.status(502).json({ error: 'No se pudo abrir el link. Intenta otra vez.' }); }
  if (!s || !s.active) return res.status(404).json({ error: 'Este link no existe o ya no está activo.' });
  const tk = env('BUNNY_TOKEN_KEY'); const sign = (u) => (u && tk && tk !== 'off' ? bunny.signDirectoryUrl(u, tk) : u);
  res.json({ id: sid, title: s.title, client: s.client, note: s.note, items: (s.items || []).map((i) => ({ ...i, hls: sign(i.hls), poster: sign(i.poster) })), pending: 0 });
});

// ------------------------------------------------------------------------------------------ archivos de los estudios
// Viven en Firebase Storage (blobs/<id>, id imposible de adivinar). Se sirven por aquí para que queden en el mismo origen.
app.get('/_blob/:id', async (req, res) => {
  const bid = String(req.params.id || '').replace(/[^A-Za-z0-9_-]/g, '');
  if (!bid || !fbConfig.storageBucket) return res.status(404).send('no encontrado');
  try {
    const r = await fetch(`${STORAGE_ORIGIN}/v0/b/${fbConfig.storageBucket}/o/${encodeURIComponent('blobs/' + bid)}?alt=media`, { headers: req.headers.range ? { range: req.headers.range } : {} });
    if (!r.ok && r.status !== 206) return res.status(r.status === 404 || r.status === 403 ? 404 : 502).send('no encontrado');
    res.status(r.status);
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) if (r.headers.get(h)) res.set(h, r.headers.get(h));
    res.set('Cache-Control', 'public, max-age=3600');
    Readable.fromWeb(r.body).on('error', () => res.destroy()).pipe(res);
  } catch { res.status(502).send('error'); }
});

// ------------------------------------------------------------------------------------------ la app
if (!fs.existsSync(path.join(DIST, 'index.html'))) console.warn('[sgx] falta dist/: corre "npm run build"');
// Los modelos (3D de marca y el de profundidad) se entregan directo desde packs/: no se copian a dist/.
// Si a esta copia le falta un archivo de packs/ (AI Studio no publica los más pesados), se trae una vez de la copia en la
// nube (PACKS_CLOUD, la misma carpeta packs/ publicada en Firebase Hosting) y se guarda en el disco temporal.
const PACKS_DIR = path.join(ROOT, 'packs');
const PACKS_CLOUD = env('PACKS_CLOUD', 'https://sgx-studio-packs.web.app').replace(/\/+$/, '');
const PACKS_TMP = path.join(os.tmpdir(), 'sgx-packs');
const packsBusy = new Map();
function packFromCloud(rel) {
  const file = path.join(PACKS_TMP, rel);
  if (fs.existsSync(file)) return Promise.resolve(file);
  if (!packsBusy.has(rel)) {
    packsBusy.set(rel, (async () => {
      const r = await fetch(`${PACKS_CLOUD}/${rel.split('/').map(encodeURIComponent).join('/')}`);
      if (!r.ok) throw new Error('nube ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      await fs.promises.mkdir(path.dirname(file), { recursive: true });
      await fs.promises.writeFile(file + '.part', buf);
      await fs.promises.rename(file + '.part', file);
      return file;
    })().finally(() => packsBusy.delete(rel)));
  }
  return packsBusy.get(rel);
}
app.use('/packs', async (req, res, next) => {
  if ((req.method !== 'GET' && req.method !== 'HEAD') || !PACKS_CLOUD || PACKS_CLOUD === 'off') return next();
  let rel = '';
  try { rel = path.posix.normalize(decodeURIComponent(req.path)).replace(/^\/+/, ''); } catch { return next(); }
  if (!rel || rel.startsWith('..') || !/^[\w .\-/]+\.[a-z0-9]+$/i.test(rel) || fs.existsSync(path.join(PACKS_DIR, rel))) return next();
  try { const file = await packFromCloud(rel); res.set('Cache-Control', 'public, max-age=86400'); res.sendFile(file); } catch { next(); }
});
app.use('/packs', express.static(PACKS_DIR, { fallthrough: false, maxAge: '1d' }));
// El motor común (three.js, Draco, muxers) sale de vendor/: uno solo para los tres formatos, sin CDN.
app.use('/vendor', express.static(path.join(path.dirname(DIST), 'vendor'), { fallthrough: false, maxAge: '1d' }));
app.use(express.static(DIST, {
  setHeaders(res, file) {
    if (/[\\/]packs[\\/]|\.(glb|wasm)$/.test(file)) res.setHeader('Cache-Control', 'public, max-age=86400');
    else res.setHeader('Cache-Control', 'no-cache');
  },
}));
app.use('/api', (_req, res) => res.status(404).json({ error: 'No existe.' }));
app.get('*', (_req, res) => res.sendFile(path.join(DIST, 'index.html')));

app.listen(PORT, '0.0.0.0', () => console.log(`[sgx] SGX Studio en http://localhost:${PORT} · proyecto ${fbConfig.projectId}`));
