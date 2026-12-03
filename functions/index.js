// SGX Studio · Cloud Functions (us-central1)
// claude          POST /api/claude          Claude para los módulos (capacidad `sample`)
// bunnyCreateVideo callable                 crea el video en Bunny Stream y firma la subida TUS
// bunnyRefresh     callable                 vuelve a leer el estado de una entrega
// bunnyDelete      callable                 borra el video de Bunny y la entrega
// bunnyWebhook     POST /api/bunny-webhook  Bunny avisa cambios de codificación
// publishShare     callable                 crea el link del cliente para VisGen
// setShareActive   callable                 activa o apaga un link
// share            GET  /api/share?id=      público: lo que VisGen necesita para reproducir
// blob             GET  /_blob/<id>         archivos de los módulos (claude.use('assets'))
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { getStorage } from 'firebase-admin/storage';
import { onRequest, onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret, defineString } from 'firebase-functions/params';
import { logger } from 'firebase-functions';
import { randomBytes, randomUUID } from 'node:crypto';
import * as bunny from './bunny.js';
import { buildRequest, callClaude } from './claude.js';

initializeApp();
const db = getFirestore();
db.settings({ ignoreUndefinedProperties: true });

const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY');
const BUNNY_STREAM_KEY = defineSecret('BUNNY_STREAM_KEY');
const BUNNY_TOKEN_KEY = defineSecret('BUNNY_TOKEN_KEY');            // opcional: firma de CDN si la librería la exige
const BUNNY_LIBRARY_ID = defineString('BUNNY_LIBRARY_ID', { default: '' });
const BUNNY_CDN_HOST = defineString('BUNNY_CDN_HOST', { default: '' });
const BUNNY_COLLECTION_ID = defineString('BUNNY_COLLECTION_ID', { default: '' });
const CLAUDE_MODEL = defineString('CLAUDE_MODEL', { default: '' });
const VISGEN_URL = defineString('VISGEN_URL', { default: 'https://sgx-visgen.web.app' });
const TEAM_DOMAIN = defineString('TEAM_DOMAIN', { default: 'spatialgineers.com' });

const REGION = 'us-central1';
const id = (n = 10) => randomBytes(n).toString('base64url').replace(/[-_]/g, '').slice(0, n);
const now = () => Date.now();

// ------------------------------------------------------------------------------------------ quién es del equipo
async function isTeamEmail(email, verified) {
  if (!email || !verified) return false;
  if (email.toLowerCase().endsWith('@' + TEAM_DOMAIN.value().toLowerCase())) return true;
  return (await db.doc(`team/${email}`).get()).exists;
}
async function teamFromCall(req) {
  const t = req.auth?.token;
  if (!t || !(await isTeamEmail(t.email, t.email_verified))) throw new HttpsError('permission-denied', 'Solo el equipo de Spatialgineers.');
  return { uid: req.auth.uid, email: t.email, name: t.name || t.email };
}
async function teamFromHttp(req) {
  const h = req.get('authorization') || '';
  const m = h.match(/^Bearer (.+)$/); if (!m) return null;
  try { const t = await getAuth().verifyIdToken(m[1]); return (await isTeamEmail(t.email, t.email_verified)) ? { uid: t.uid, email: t.email, name: t.name || t.email } : null; }
  catch { return null; }
}
function bunnyConf() {
  const lib = BUNNY_LIBRARY_ID.value(), key = BUNNY_STREAM_KEY.value();
  if (!lib || !key) throw new HttpsError('failed-precondition', 'Bunny no está configurado todavía (falta la librería o la llave).');
  return { lib, key, cdn: BUNNY_CDN_HOST.value() };
}

// ------------------------------------------------------------------------------------------ Claude
export const claude = onRequest({ region: REGION, secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 300, memory: '512MiB', cors: false }, async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST' });
  const who = await teamFromHttp(req);
  if (!who) return res.status(401).json({ error: 'Inicia sesión con tu cuenta del equipo.', code: 'not_granted' });
  const key = ANTHROPIC_API_KEY.value(), model = CLAUDE_MODEL.value();
  if (!key || !model) return res.status(503).json({ error: 'Claude no está configurado en el servidor.', code: 'no_key' });
  try {
    const ctl = new AbortController(); req.on('close', () => { if (!res.writableEnded) ctl.abort(); });
    const body = req.body || {};
    const out = await callClaude(buildRequest(body, model), key, ctl.signal);
    await db.collection('ai_usage').add({
      uid: who.uid, email: who.email, module: String(body.module || ''), at: now(),
      input: out.usage.input_tokens || 0, output: out.usage.output_tokens || 0,
      cacheRead: out.usage.cache_read_input_tokens || 0, cacheWrite: out.usage.cache_creation_input_tokens || 0,
    }).catch(() => {});
    res.json({ text: out.text, stop: out.stop, usage: out.usage });
  } catch (e) {
    logger.warn('claude', e.message);
    res.status(e.code === 400 ? 400 : e.code === 429 ? 429 : 502).json({ error: e.message, code: e.code === 429 ? 'rate_limited' : 'claude' });
  }
});

// ------------------------------------------------------------------------------------------ Bunny
const assetRef = (aid) => db.doc(`assets/${aid}`);
async function refreshAsset(aid, conf) {
  const snap = await assetRef(aid).get(); if (!snap.exists) throw new HttpsError('not-found', 'Esa entrega no existe.');
  const a = snap.data(); if (!a.bunny?.videoId) return a;
  const v = await bunny.getVideo(conf.lib, conf.key, a.bunny.videoId);
  const m = bunny.mapVideo(v, conf.cdn);
  const patch = { status: m.status, playable: m.playable, bunny: { ...a.bunny, ...m.bunny, libraryId: conf.lib }, updatedAt: now() };
  await assetRef(aid).update(patch);
  return { ...a, ...patch };
}

export const bunnyCreateVideo = onCall({ region: REGION, secrets: [BUNNY_STREAM_KEY] }, async (req) => {
  const who = await teamFromCall(req); const conf = bunnyConf();
  const d = req.data || {};
  const projectId = String(d.projectId || ''); if (!projectId) throw new HttpsError('invalid-argument', 'Elige un proyecto.');
  const proj = await db.doc(`projects/${projectId}`).get(); if (!proj.exists) throw new HttpsError('not-found', 'Ese proyecto no existe.');
  const title = String(d.title || d.fileName || 'Entrega').slice(0, 200);
  const projection = ['360', '360tb', '360sbs', 'flat'].includes(d.projection) ? d.projection : 'flat';
  const v = await bunny.createVideo(conf.lib, conf.key, `${proj.data().name} · ${title}`, BUNNY_COLLECTION_ID.value() || undefined);
  const aid = id(16);
  await assetRef(aid).set({
    projectId, title, projection, module: String(d.module || 'upload'), fileName: String(d.fileName || ''), size: Number(d.size) || 0,
    status: 'uploading', playable: false, createdBy: who, createdAt: now(), updatedAt: now(),
    bunny: { libraryId: conf.lib, videoId: v.guid, status: 0, encodeProgress: 0 },
  });
  const expire = Math.floor(now() / 1000) + 24 * 3600;
  return { assetId: aid, videoId: v.guid, libraryId: conf.lib, expire, signature: bunny.tusSignature(conf.lib, conf.key, expire, v.guid) };
});

export const bunnyRefresh = onCall({ region: REGION, secrets: [BUNNY_STREAM_KEY] }, async (req) => {
  await teamFromCall(req); const conf = bunnyConf();
  const a = await refreshAsset(String(req.data?.assetId || ''), conf);
  return { status: a.status, playable: a.playable, bunny: a.bunny };
});

export const bunnyDelete = onCall({ region: REGION, secrets: [BUNNY_STREAM_KEY] }, async (req) => {
  await teamFromCall(req); const conf = bunnyConf();
  const aid = String(req.data?.assetId || ''); const snap = await assetRef(aid).get();
  if (!snap.exists) return { ok: true };
  const vid = snap.data().bunny?.videoId;
  if (vid) await bunny.deleteVideo(conf.lib, conf.key, vid).catch((e) => { if (e.status !== 404) throw e; });
  await assetRef(aid).delete();
  return { ok: true };
});

export const bunnyWebhook = onRequest({ region: REGION, secrets: [BUNNY_STREAM_KEY] }, async (req, res) => {
  // No se confía en el cuerpo: solo dice qué video mirar; el estado se vuelve a leer de la API de Bunny.
  const guid = String(req.body?.VideoGuid || '');
  if (!guid) return res.status(200).send('ok');
  try {
    const conf = bunnyConf();
    const q = await db.collection('assets').where('bunny.videoId', '==', guid).limit(1).get();
    if (!q.empty) await refreshAsset(q.docs[0].id, conf);
  } catch (e) { logger.warn('bunnyWebhook', e.message); }
  res.status(200).send('ok');
});

// ------------------------------------------------------------------------------------------ links para el cliente
export const publishShare = onCall({ region: REGION }, async (req) => {
  const who = await teamFromCall(req);
  const d = req.data || {};
  const projectId = String(d.projectId || ''); const proj = await db.doc(`projects/${projectId}`).get();
  if (!proj.exists) throw new HttpsError('not-found', 'Ese proyecto no existe.');
  const assetIds = (Array.isArray(d.assetIds) ? d.assetIds : []).map(String).slice(0, 50);
  if (!assetIds.length) throw new HttpsError('invalid-argument', 'Elige al menos una entrega.');
  const snaps = await db.getAll(...assetIds.map((a) => assetRef(a)));
  if (snaps.some((s) => !s.exists || s.data().projectId !== projectId)) throw new HttpsError('invalid-argument', 'Hay entregas que no son de este proyecto.');
  const sid = id(10);
  await db.doc(`shares/${sid}`).set({
    projectId, assetIds, title: String(d.title || proj.data().name).slice(0, 200), client: proj.data().client || '',
    note: String(d.note || '').slice(0, 2000), active: true, views: 0, createdBy: who, createdAt: now(),
  });
  return { id: sid, url: `${VISGEN_URL.value()}/?s=${sid}` };
});

export const setShareActive = onCall({ region: REGION }, async (req) => {
  await teamFromCall(req);
  const sid = String(req.data?.id || ''); const ref = db.doc(`shares/${sid}`);
  if (!(await ref.get()).exists) throw new HttpsError('not-found', 'Ese link no existe.');
  await ref.update({ active: !!req.data?.active, updatedAt: now() });
  return { ok: true };
});

export const share = onRequest({ region: REGION, secrets: [BUNNY_TOKEN_KEY], cors: true }, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const sid = String(req.query.id || '').replace(/[^A-Za-z0-9]/g, '');
  if (!sid) return res.status(400).json({ error: 'Falta el id del link.' });
  const snap = await db.doc(`shares/${sid}`).get();
  if (!snap.exists || !snap.data().active) return res.status(404).json({ error: 'Este link no existe o ya no está activo.' });
  const s = snap.data();
  const assets = (await db.getAll(...s.assetIds.map((a) => assetRef(a)))).filter((x) => x.exists).map((x) => ({ id: x.id, ...x.data() }));
  let tokenKey = ''; try { tokenKey = BUNNY_TOKEN_KEY.value(); } catch { tokenKey = ''; }
  if (!tokenKey || tokenKey === 'off') tokenKey = '';                 // 'off' = la CDN no exige token
  const sign = (u) => (u && tokenKey ? bunny.signDirectoryUrl(u, tokenKey) : u);
  const items = assets.filter((a) => a.playable && a.bunny?.hls).map((a) => ({
    id: a.id, title: a.title, projection: a.projection, hls: sign(a.bunny.hls), poster: sign(a.bunny.thumb),
    width: a.bunny.width, height: a.bunny.height, duration: a.bunny.length,
  }));
  const pending = assets.length - items.length;
  snap.ref.update({ views: FieldValue.increment(1), lastViewAt: now() }).catch(() => {});
  res.json({ id: sid, title: s.title, client: s.client, note: s.note, items, pending });
});

// ------------------------------------------------------------------------------------------ archivos de los módulos
export const blob = onRequest({ region: REGION }, async (req, res) => {
  const bid = String(req.path.split('/').pop() || '').replace(/[^A-Za-z0-9_-]/g, '');
  if (!bid) return res.status(404).send('no encontrado');
  const file = getStorage().bucket().file(`blobs/${bid}`);
  try {
    const [meta] = await file.getMetadata();
    let token = String(meta.metadata?.firebaseStorageDownloadTokens || '').split(',')[0];
    if (!token) { token = randomUUID(); await file.setMetadata({ metadata: { firebaseStorageDownloadTokens: token } }); }
    const url = `https://firebasestorage.googleapis.com/v0/b/${file.bucket.name}/o/${encodeURIComponent(file.name)}?alt=media&token=${token}`;
    res.set('Cache-Control', 'public, max-age=3600');
    res.redirect(302, url);
  } catch (e) {
    res.status(e.code === 404 ? 404 : 500).send(e.code === 404 ? 'no encontrado' : 'error');
  }
});
