// Las capacidades que los módulos piden con window.claude.use(cap), servidas sobre Firebase.
// Misma forma que en claude.ai para que el 360, el FOOH y el Content Studio corran sin cambios.
import {
  auth, fs, storage, collection, doc, getDoc, getDocs, setDoc, deleteDoc, addDoc, ref, uploadBytesResumable,
} from './fb.js';

const ENC = '__sgx';                                  // el cuerpo va como JSON: Firestore no acepta arreglos dentro de arreglos

function pack(body) {
  const out = { [ENC]: JSON.stringify(body ?? null), _at: Date.now() };
  if (body && typeof body === 'object' && !Array.isArray(body)) {      // copia de los campos simples para leerlos en la consola
    for (const [k, v] of Object.entries(body)) if (['string', 'number', 'boolean'].includes(typeof v) && k.length < 60) out['f_' + k] = typeof v === 'string' ? v.slice(0, 300) : v;
  }
  return out;
}
const unpack = (d) => (d && ENC in d ? JSON.parse(d[ENC]) : d);
const snapDoc = (s) => ({ id: s.id, exists: s.exists(), data: () => (s.exists() ? unpack(s.data()) : undefined) });

// El trabajo de cada formato vive dentro del proyecto activo: projects/{id}/work/{formato}/...
// Lo que es del equipo y no de un proyecto (los kits de cliente) queda en apps/{formato}/...
const GLOBAL = new Set(['kits', 'presets']);
function makeDb(mod, hooks, pid) {
  const clean = (p) => String(p || '').replace(/^\/+|\/+$/g, '');
  const rootOf = (p) => (GLOBAL.has(clean(p).split('/')[0]) ? `apps/${mod}` : `projects/${pid}/work/${mod}`);
  const touched = (p) => { if (!GLOBAL.has(clean(p).split('/')[0])) hooks.touchWork?.(pid, mod); };
  const docApi = (path) => {
    const r = doc(fs, `${rootOf(path)}/${clean(path)}`);
    return {
      id: r.id, path,
      async get() { return snapDoc(await getDoc(r)); },
      async set(body) { await setDoc(r, pack(body)); touched(path); },
      async update(patch) { const cur = unpack((await getDoc(r)).data()) || {}; await setDoc(r, pack({ ...cur, ...patch })); touched(path); },
      async delete() { await deleteDoc(r); },
    };
  };
  const colApi = (path) => {
    const c = collection(fs, `${rootOf(path)}/${clean(path)}`);
    return {
      path,
      async get() { const s = await getDocs(c); const docs = s.docs.map(snapDoc); return { docs, empty: !docs.length, size: docs.length }; },
      doc: (id) => docApi(`${clean(path)}/${id}`),
      async add(body) { const r = await addDoc(c, pack(body)); touched(path); return docApi(`${clean(path)}/${r.id}`); },
    };
  };
  return { collection: colApi, doc: docApi };
}

function makeUser() {
  const u = () => auth.currentUser;
  return {
    id: async () => u()?.uid || null,
    name: async () => u()?.displayName || u()?.email || null,
    email: async () => u()?.email || null,
    profile: async () => ({ id: u()?.uid, name: u()?.displayName, email: u()?.email, avatar: u()?.photoURL }),
  };
}

const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(15)), (b) => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[b % 62]).join('');
// Un Blob que viene del iframe es de otro "realm": se copia a uno de aquí antes de dárselo al SDK.
async function localBlob(data, type) {
  if (typeof data === 'string') return new Blob([data], { type: type || 'text/plain' });
  if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) return new Blob([data], { type: type || 'application/octet-stream' });
  return new Blob([data], { type: type || data.type || 'application/octet-stream' });   // sin copiar los bytes
}

function makeAssets(mod, hooks, pid) {
  return {
    async upload(data, opts) {
      const type = (typeof opts === 'string' ? opts : opts?.type) || data?.type || 'application/octet-stream';
      const id = rid(); const blob = await localBlob(data, type);
      const task = uploadBytesResumable(ref(storage, `blobs/${id}`), blob, { contentType: type, customMetadata: { module: mod, project: pid || '', by: auth.currentUser?.email || '' } });
      await new Promise((res, rej) => task.on('state_changed', null, rej, res));
      return { id, url: '/_blob/' + id, size: blob.size, type };
    },
    url: async (id) => '/_blob/' + id,
  };
}

// ------------------------------------------------------------------------------ Claude (capacidad `sample`)
async function toImage(b) {
  let blob = await localBlob(b, b?.type || 'image/jpeg');
  if (blob.size > 3.5 * 1024 * 1024 || !/^image\/(jpeg|png|webp|gif)$/.test(blob.type)) {   // límite de Claude: 5 MB por imagen
    const bmp = await createImageBitmap(blob); const s = Math.min(1, 1568 / Math.max(bmp.width, bmp.height));
    const c = new OffscreenCanvas(Math.round(bmp.width * s), Math.round(bmp.height * s)); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.86 });
  }
  const bytes = new Uint8Array(await blob.arrayBuffer()); let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return { type: blob.type, data: btoa(bin) };
}
const asTurns = (t) => (typeof t === 'string' ? [{ role: 'user', content: t }] : (t || []).map((x) => ({ role: x.role, content: typeof x.content === 'string' ? x.content : JSON.stringify(x.content) })));
function parseJson(text) {
  const s = text.indexOf('{'), a = text.indexOf('['); const start = s < 0 ? a : a < 0 ? s : Math.min(s, a);
  const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
  if (start < 0 || end < start) throw { code: 'invalid_json', message: 'Claude no devolvió JSON.' };
  try { return JSON.parse(text.slice(start, end + 1)); } catch (e) { throw { code: 'invalid_json', message: 'Claude no devolvió JSON válido.' }; }
}

function makeSample(mod, hooks) {
  async function ask(turns, o = {}, json) {
    if (o.signal?.aborted) throw { code: 'cancelled' };
    const images = o.images?.length ? await Promise.all(o.images.slice(0, 8).map(toImage)) : [];
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw { code: 'not_granted', message: 'Inicia sesión.' };
    let r;
    try {
      r = await fetch('/api/claude', {
        method: 'POST', signal: o.signal,
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
        body: JSON.stringify({ module: mod, project: hooks.projectInfo?.() || null, messages: asTurns(turns), images, system: o.system, maxTokens: o.maxTokens, json }),
      });
    } catch (e) { if (o.signal?.aborted || e?.name === 'AbortError') throw { code: 'cancelled' }; throw { code: 'network', message: 'Sin conexión con el servidor.' }; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw { code: j.code || (r.status === 429 ? 'rate_limited' : 'error'), message: j.error || `Claude ${r.status}` };
    o.onText?.({ text: j.text, delta: j.text });
    return j.text;
  }
  return {
    json: async (turns, o) => parseJson(await ask(turns, o, true)),
    text: (turns, o) => ask(turns, o, false),
    complete: (turns, o) => ask(turns, o, false),
    limits: async () => ({ images: { maxCount: 8, maxBytes: 5 * 1024 * 1024 } }),
  };
}

// ------------------------------------------------------------------------------ descargas (+ entregar a Bunny)
function makeDownloads(mod, hooks) {
  return {
    async save({ filename, data, mimeType } = {}) {
      if (!data) throw { code: 'invalid', message: 'nada que guardar' };
      const blob = typeof data === 'string' || data instanceof ArrayBuffer || ArrayBuffer.isView(data) ? await localBlob(data, mimeType) : data;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = filename || 'sgx-export'; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      hooks.exported?.(blob, filename || 'sgx-export', mod);
      return { ok: true };
    },
  };
}

export function createCaps(hooks) {
  const cache = new Map();
  return async function use(mod, cap) {
    await hooks.ready;                                           // espera la sesión del equipo
    if (!auth.currentUser) return null;
    const pid = hooks.projectId?.() || '';
    if ((cap === 'db' || cap === 'assets') && !pid) return null;   // sin proyecto abierto no hay dónde guardar
    const key = [mod, cap, pid].join(':'); if (cache.has(key)) return cache.get(key);
    const make = { db: makeDb, user: makeUser, assets: makeAssets, sample: makeSample, downloads: (m) => makeDownloads(m, hooks) }[cap];
    const v = make ? make(mod, hooks, pid) : null; cache.set(key, v); return v;
  };
}
