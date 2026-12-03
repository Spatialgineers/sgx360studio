// Bunny Stream: crear el video, firmar la subida TUS del navegador, leer su estado y firmar URLs de la CDN.
// Docs: https://bunny.net/docs/stream/tus-resumable-uploads · https://docs.bunny.net/cdn/security/token-authentication/advanced
import { createHash } from 'node:crypto';

const API = 'https://video.bunnycdn.com';

export function tusSignature(libraryId, apiKey, expire, videoId) {
  return createHash('sha256').update(String(libraryId) + apiKey + String(expire) + videoId).digest('hex');
}

async function call(method, path, key, body) {
  const r = await fetch(API + path, {
    method,
    headers: { AccessKey: key, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  if (!r.ok) throw Object.assign(new Error(`Bunny ${method} ${path}: ${r.status} ${text.slice(0, 200)}`), { status: r.status });
  return json;
}

export const createVideo = (lib, key, title, collectionId) =>
  call('POST', `/library/${lib}/videos`, key, { title, ...(collectionId ? { collectionId } : {}) });
export const getVideo = (lib, key, guid) => call('GET', `/library/${lib}/videos/${guid}`, key);
export const deleteVideo = (lib, key, guid) => call('DELETE', `/library/${lib}/videos/${guid}`, key);

// Estado de un video de Bunny Stream → estado de la entrega en SGX Studio.
// 0 creado · 1 subido · 2 procesando · 3 codificando · 4 listo · 5 error · 6 falló la subida
export function mapVideo(v, cdnHost) {
  const s = Number(v?.status ?? 0);
  const res = String(v?.availableResolutions || '').split(',').filter(Boolean);
  const status = s === 4 ? 'ready' : s === 5 || s === 6 ? 'error' : s === 0 ? 'uploading' : 'processing';
  const base = cdnHost ? `https://${cdnHost}/${v.guid}` : null;
  return {
    status,
    playable: status === 'ready' || res.length > 0,
    bunny: {
      videoId: v.guid, status: s, encodeProgress: Number(v?.encodeProgress || 0),
      width: v?.width || 0, height: v?.height || 0, length: v?.length || 0, framerate: v?.framerate || 0,
      resolutions: res, storageSize: v?.storageSize || 0,
      hls: base ? `${base}/playlist.m3u8` : null,
      thumb: base && v?.thumbnailFileName ? `${base}/${v.thumbnailFileName}` : null,
      preview: base ? `${base}/preview.webp` : null,
    },
  };
}

// Token de CDN por ruta (para HLS: cubre el playlist y todos sus segmentos). Igual que la librería oficial de Bunny.
export function signDirectoryUrl(url, securityKey, ttlSeconds = 6 * 3600) {
  const u = new URL(url);
  const dir = u.pathname.slice(0, u.pathname.lastIndexOf('/') + 1);
  const expires = Math.floor(Date.now() / 1000) + ttlSeconds;
  const params = `token_path=${dir}`;
  const token = createHash('sha256').update(securityKey + dir + expires + params).digest('base64')
    .replace(/\n/g, '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  return `${u.protocol}//${u.host}/bcdn_token=${token}&token_path=${encodeURIComponent(dir)}&expires=${expires}${u.pathname}`;
}
