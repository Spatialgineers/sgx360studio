// Ediciones en la nube: en SGX Studio viven dentro del proyecto abierto (projects/<id>/work/sgx360/edits/<p_*>) y las ve
// todo el equipo; analyses, images, 3D models and small videos (<= 19 MB) are stored as artifact assets.
// Videos larger than that stay on the person's device and are re-linked by file name when the project is opened.
export const VIDEO_CLOUD_MAX = 19.5 * 1024 * 1024;

export async function initCloud() {
  const c = window.claude; if (!c || typeof c.use !== 'function') return null;
  const [db, user, assets] = await Promise.all([c.use('db'), c.use('user'), c.use('assets')]).catch(() => [null, null, null]);
  if (!db || !user) return null;
  let uid = null; try { uid = await user.id(); } catch (e) { uid = null; }
  if (!uid) return null;
  const col = db.collection('edits'); const kcol = db.collection('kits');     // SGX Studio: las ediciones viven en el proyecto abierto; los kits son de todo el equipo
  return {
    kits: {
      async list() { const s = await kcol.get(); return s.docs.filter((d) => d.exists).map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.name).localeCompare(String(b.name))); },
      async put(id, body) { await kcol.doc(id).set(body); }, async remove(id) { await kcol.doc(id).delete(); },
    },
    kind: 'cloud', maxVideo: VIDEO_CLOUD_MAX, url: async (id) => blobUrl(id),
    assets, uid, col,
    async list() { const s = await col.get(); return s.docs.filter((d) => d.exists && d.id.startsWith('p_')).map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)); },
    async get(id) { const s = await col.doc(id).get(); return s.exists ? s.data() : null; },
    async put(id, body) { await col.doc(id).set(body); },
    async remove(id) { await col.doc(id).delete(); },
    async upload(blob, type) { if (!assets) throw Object.assign(new Error('sin permiso para subir archivos'), { code: 'not_granted' }); return assets.upload(blob, type ? { type } : undefined); },
  };
}
export const blobUrl = (id) => '/_blob/' + id;
export const newKitId = () => 'k_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export const newProjectId = () => 'p_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ---------------------------------------------------------------- local library (any other host: GitHub Pages, etc.)
// Same interface as the cloud, kept in this browser's IndexedDB: project documents + blobs (analyses, images, models and the
// videos themselves, so a project reopens without re-linking). Nothing leaves the device; move projects with a .zip package.
const DB = 'sgx360', VER = 1;
function idb() {
  return new Promise((res, rej) => { const r = indexedDB.open(DB, VER); r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('projects')) d.createObjectStore('projects'); if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs'); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
const tx = (d, store, mode, fn) => new Promise((res, rej) => { const t = d.transaction(store, mode); const st = t.objectStore(store); let out; const r = fn(st); if (r) r.onsuccess = () => { out = r.result; }; t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('almacenamiento lleno')); });
const urls = {};
export async function initLocal() {
  if (!window.indexedDB) return null;
  let d; try { d = await idb(); } catch (e) { return null; }
  try { await navigator.storage?.persist?.(); } catch (e) { /* best effort: ask the browser not to evict our data */ }
  return {
    kits: {
      async list() { const all = await tx(d, 'projects', 'readonly', (st) => st.getAll()); const keys = await tx(d, 'projects', 'readonly', (st) => st.getAllKeys()); return (all || []).map((v, i) => ({ id: keys[i], ...v })).filter((p) => String(p.id).startsWith('k_')).sort((a, b) => String(a.name).localeCompare(String(b.name))); },
      async put(id, body) { await tx(d, 'projects', 'readwrite', (st) => st.put(body, id)); }, async remove(id) { await tx(d, 'projects', 'readwrite', (st) => st.delete(id)); },
    },
    kind: 'local', maxVideo: 4 * 1024 * 1024 * 1024,
    async list() { const all = await tx(d, 'projects', 'readonly', (st) => st.getAll()); const keys = await tx(d, 'projects', 'readonly', (st) => st.getAllKeys()); return (all || []).map((v, i) => ({ id: keys[i], ...v })).filter((p) => String(p.id).startsWith('p_')).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)); },
    async get(id) { return (await tx(d, 'projects', 'readonly', (st) => st.get(id))) || null; },
    async put(id, body) { await tx(d, 'projects', 'readwrite', (st) => st.put(body, id)); },
    async remove(id) {
      const doc = await this.get(id); await tx(d, 'projects', 'readwrite', (st) => st.delete(id));
      const ids = blobIds(doc); const rest = [...(await this.list()), ...(await this.kits.list())].flatMap((p) => blobIds(p)); const keep = new Set(rest);
      for (const b of ids) if (!keep.has(b)) await tx(d, 'blobs', 'readwrite', (st) => st.delete(b));
    },
    async upload(blob, type) { const id = 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); const b = type && blob.type !== type ? new Blob([blob], { type }) : blob; await tx(d, 'blobs', 'readwrite', (st) => st.put(b, id)); return { id }; },
    async blob(id) { return (await tx(d, 'blobs', 'readonly', (st) => st.get(id))) || null; },
    async url(id) { if (urls[id]) return urls[id]; const b = await this.blob(id); if (!b) throw new Error('archivo no encontrado en este navegador'); return (urls[id] = URL.createObjectURL(b)); },
    async usage() { try { const e = await navigator.storage.estimate(); return e; } catch (x) { return null; } },
  };
}
export function blobIds(doc) {
  if (!doc) return [];
  const out = [doc.projectAsset, doc.logo?.id, doc.logo2?.id, ...Object.values(doc.analyses || {}).map((a) => a?.id), ...Object.values(doc.videos || {}).map((v) => v?.id), ...Object.values(doc.files || {}).map((f) => (typeof f === 'string' ? f : f?.id)), ...Object.values(doc.mattes || {}).map((m) => m?.id)];
  return out.filter(Boolean);
}
