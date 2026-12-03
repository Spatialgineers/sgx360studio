// Subidas a Bunny Stream: el servidor crea el video y firma; el navegador sube directo por TUS (reanudable).
import * as tus from 'https://cdn.jsdelivr.net/npm/tus-js-client@4.3.1/+esm';
import { api, fs, doc, updateDoc } from './fb.js';

const createVideo = (d) => api('POST', '/api/bunny/videos', d);
const refresh = ({ assetId }) => api('POST', `/api/bunny/videos/${assetId}/refresh`);
export const uploads = new Map();            // assetId -> { title, sent, total, state, error, abort }
const listeners = new Set();
export const onUploads = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => listeners.forEach((fn) => fn(uploads));

export async function uploadToBunny({ file, projectId, title, projection, module }) {
  const blob = new Blob([file], { type: file.type || 'video/mp4' });      // a este "realm" (puede venir de un iframe)
  const name = file.name || title || 'entrega.mp4';
  const c = await createVideo({ projectId, title, projection, module, fileName: name, size: blob.size });
  const u = { title, sent: 0, total: blob.size, state: 'subiendo', error: null, abort: null };
  uploads.set(c.assetId, u); emit();
  await new Promise((resolve, reject) => {
    const up = new tus.Upload(blob, {
      endpoint: 'https://video.bunnycdn.com/tusupload',
      retryDelays: [0, 3000, 5000, 10000, 20000, 60000],
      chunkSize: 64 * 1024 * 1024,
      headers: { AuthorizationSignature: c.signature, AuthorizationExpire: String(c.expire), VideoId: c.videoId, LibraryId: String(c.libraryId) },
      metadata: { filetype: blob.type, title },
      onProgress: (sent, total) => { u.sent = sent; u.total = total; emit(); },
      onError: (e) => { u.state = 'error'; u.error = String(e?.message || e); emit(); reject(e); },
      onSuccess: () => { u.state = 'listo'; u.sent = u.total; emit(); resolve(); },
    });
    u.abort = () => up.abort(true).then(() => { u.state = 'cancelado'; emit(); });
    up.findPreviousUploads().then((prev) => { if (prev.length) up.resumeFromPreviousUpload(prev[0]); up.start(); });
  });
  await refresh({ assetId: c.assetId }).catch(() => null);
  setTimeout(() => { uploads.delete(c.assetId); emit(); }, 4000);
  return c.assetId;
}

export const refreshAsset = (assetId) => refresh({ assetId });
export const deleteAsset = ({ assetId }) => api('DELETE', `/api/bunny/videos/${assetId}`);
export const publishShare = (d) => api('POST', '/api/shares', d);
export const setShareActive = ({ id, active }) => updateDoc(doc(fs, 'shares', id), { active: !!active, updatedAt: Date.now() });
