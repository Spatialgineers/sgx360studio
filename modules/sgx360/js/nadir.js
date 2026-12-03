// Parche de nadir: a round logo patch at the bottom of the sphere that hides the tripod / selfie stick, like every
// professional 360 tour. project.nadir = {on, logo, size_deg, bg, ring, ring_w, opacity, rot_deg, logo_scale, videos_only,
// text}. The patch is drawn into a square canvas (disc + logo + ring) and laid flat under the viewer by the compositor
// (FX_NADIR), so the preview and the export show exactly the same patch.
import * as THREE from 'three';

export const NADIR_DEFAULTS = { on: false, logo: 'brand/sgx-icon-y.png', size_deg: 24, bg: '#050505', ring: '#fdcc0d', ring_w: 0.035, opacity: 1, rot_deg: 0, logo_scale: 0.6, videos_only: true, text: '' };
export const nadirOf = (project) => ({ ...NADIR_DEFAULTS, ...(project?.nadir || {}) });

const imgCache = new Map();
function loadImg(url) {
  if (!url) return Promise.resolve(null);
  if (!imgCache.has(url)) imgCache.set(url, new Promise((res) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => res(im); im.onerror = () => res(null); im.src = url; }));
  return imgCache.get(url);
}

export async function drawNadir(cfg, urlFor, size = 1024) {
  const N = { ...NADIR_DEFAULTS, ...cfg }; const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d');
  const R = size / 2; g.clearRect(0, 0, size, size);
  // disc with a soft outer edge (1.5 % feather) so it melts into the floor
  const disc = g.createRadialGradient(R, R, R * 0.97, R, R, R); disc.addColorStop(0, N.bg); disc.addColorStop(1, N.bg + '00');
  g.fillStyle = N.bg; g.beginPath(); g.arc(R, R, R * 0.97, 0, Math.PI * 2); g.fill();
  g.fillStyle = disc; g.beginPath(); g.arc(R, R, R, 0, Math.PI * 2); g.fill();
  if (N.ring && N.ring_w > 0) { g.strokeStyle = N.ring; g.lineWidth = size * N.ring_w; g.beginPath(); g.arc(R, R, R * 0.97 - g.lineWidth / 2 - size * 0.01, 0, Math.PI * 2); g.stroke(); }
  const im = await loadImg(N.logo ? urlFor(N.logo) : null);
  const hasText = !!String(N.text || '').trim();
  if (im) {
    const box = size * N.logo_scale * (hasText ? 0.8 : 1); const s = Math.min(box / im.width, box / im.height);
    const w = im.width * s, h = im.height * s; g.drawImage(im, R - w / 2, R - h / 2 - (hasText ? size * 0.06 : 0), w, h);
  }
  if (hasText) {
    g.fillStyle = N.ring || '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    let px = size * 0.07; g.font = `700 ${px}px "Orbitron", system-ui, sans-serif`;
    while (g.measureText(N.text).width > size * 0.62 && px > 10) { px *= 0.92; g.font = `700 ${px}px "Orbitron", system-ui, sans-serif`; }
    g.fillText(String(N.text).toUpperCase(), R, R + size * (im ? 0.26 : 0));
  }
  return c;
}

// texture for the compositor; cached on the settings so scrubbing does not redraw it
let cache = { key: '', tex: null };
export async function nadirTexture(project, urlFor) {
  const N = nadirOf(project); if (!N.on) return null;
  const key = JSON.stringify([N.logo, N.bg, N.ring, N.ring_w, N.logo_scale, N.text, N.logo ? urlFor(N.logo) : '']);
  if (cache.key === key && cache.tex) return cache.tex;
  const cv = await drawNadir(N, urlFor); const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.NoColorSpace; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = true; tex.anisotropy = 16;
  cache = { key, tex }; return tex;
}

// opacity of the patch at frame k: title cards (intro / outro / spaces) have no tripod, so it fades with the transitions
export function nadirWeight(N, act, tr, isTitle) {
  if (!N.on || !act.length) return 0;
  if (!N.videos_only) return N.opacity;
  const vA = isTitle(act[0].cfg) ? 0 : 1; if (!act[1] || !tr) return vA * N.opacity;
  const vB = isTitle(act[1].cfg) ? 0 : 1; const p = Math.min(1, Math.max(0, tr.p)); return (vA + (vB - vA) * p) * N.opacity;
}
export function setNadir(U, N, w, tex) {
  if (!tex || w <= 0) { U.uNadirP.value.set(1, 0, 0, 0); return; }
  U.uNadir.value = tex; U.uNadirP.value.set(Math.tan(Math.max(4, Math.min(60, N.size_deg)) * Math.PI / 180), w, (N.rot_deg || 0) * Math.PI / 180, 0);
}
