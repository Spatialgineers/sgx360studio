// Keyframes for layer properties (shared by preview and export).
// L.keys = { prop: [{f, v, e}] } with f in frames RELATIVE to the layer start (so moving a layer moves its animation),
// v the value, e the easing INTO the next key: 'smooth' (ease in/out, Blender-like), 'linear' or 'hold'.
// Before the first key / after the last the value holds. Angles (lon, roll) interpolate the short way round.

export const KEY_PROPS = {
  lon: { label: 'Horizontal', angle: true, get: (L) => L.anchor?.lon_deg ?? 0, set: (L, v) => { (L.anchor = L.anchor || { mode: 'screen' }).lon_deg = v; } },
  lat: { label: 'Vertical', get: (L) => L.anchor?.lat_deg ?? 0, set: (L, v) => { (L.anchor = L.anchor || { mode: 'screen' }).lat_deg = v; } },
  size: { label: 'Tamaño', get: (L) => L.size_deg ?? 28, set: (L, v) => { L.size_deg = v; } },
  roll: { label: 'Inclinación', angle: true, get: (L) => L.roll_deg ?? 0, set: (L, v) => { L.roll_deg = v; } },
  opacity: { label: 'Opacidad', get: (L) => L.opacity ?? 1, set: (L, v) => { L.opacity = v; } },
};
export const EASES = { continuous: 'Continuo', smooth: 'Suave (frena en cada clave)', linear: 'Lineal', hold: 'Salto' };

export const hasKeys = (L, prop) => !!(L && L.keys && (prop ? L.keys[prop]?.length : Object.values(L.keys).some((a) => a && a.length)));
const sorted = (a) => a.slice().sort((x, y) => x.f - y.f);

export function evalTrack(keys, f, angle) {
  if (!keys || !keys.length) return null;
  const a = keys.length > 1 && keys.some((k, i) => i && k.f < keys[i - 1].f) ? sorted(keys) : keys;
  if (f <= a[0].f) return a[0].v;
  const last = a[a.length - 1]; if (f >= last.f) return last.v;
  let i = 0; while (a[i + 1].f <= f) i++;
  const k0 = a[i], k1 = a[i + 1]; const t = (f - k0.f) / Math.max(1e-6, k1.f - k0.f);
  const un = (v, ref) => angle ? ref + (((((v - ref) % 360) + 540) % 360) - 180) : v;   // angles: nearest turn
  if (k0.e === 'continuous') {           // Catmull-Rom through the neighbours: passes every key without stopping (no 10 pulses for 10 keys)
    const v0 = k0.v, v1 = un(k1.v, v0); const kp = a[i - 1], kn = a[i + 2]; const dt = k1.f - k0.f;
    const m0 = kp ? (v1 - un(kp.v, v0)) / (k1.f - kp.f) * dt : (v1 - v0);
    const m1 = kn ? (un(kn.v, v1) - v0) / (kn.f - k0.f) * dt : (v1 - v0);
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * v0 + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * v1 + (t3 - t2) * m1;
  }
  const e = (k0.e || 'smooth') === 'hold' ? 0 : (k0.e === 'linear' ? t : t * t * (3 - 2 * t));
  if (angle) { const d = ((((k1.v - k0.v) % 360) + 540) % 360) - 180; return k0.v + d * e; }
  return k0.v + (k1.v - k0.v) * e;
}

// the layer as it is at output frame k (a shallow copy with keyed values applied; the original when nothing is keyed)
export function withKeys(L, k) {
  if (!hasKeys(L)) return L;
  const f = k - (L.start ?? 0); const o = { ...L, anchor: L.anchor ? { ...L.anchor } : undefined };
  for (const [p, arr] of Object.entries(L.keys)) { const d = KEY_PROPS[p]; if (!d || !arr?.length) continue; d.set(o, evalTrack(arr, f, d.angle)); }
  return o;
}

// set (or replace) the key of `prop` at relative frame f
export function setKey(L, prop, f, v, e) {
  L.keys = L.keys || {}; const arr = (L.keys[prop] = (L.keys[prop] || []).filter((x) => Math.abs(x.f - f) > 0.5));
  arr.push({ f: Math.round(f), v: +(+v).toFixed(4), e: e || 'continuous' }); arr.sort((a, b) => a.f - b.f);
}
export function removeKey(L, prop, f) {
  if (!L.keys?.[prop]) return; L.keys[prop] = L.keys[prop].filter((x) => Math.abs(x.f - f) > 0.5);
  if (!L.keys[prop].length) delete L.keys[prop];
  if (!Object.keys(L.keys).length) delete L.keys;
}
export function keyAt(L, prop, f) { return (L.keys?.[prop] || []).find((x) => Math.abs(x.f - f) < 0.5) || null; }
export function allKeyFrames(L) { const s = new Set(); for (const arr of Object.values(L.keys || {})) for (const k of arr || []) s.add(k.f); return [...s].sort((a, b) => a - b); }
// shift every key (used when the layer's start is trimmed but the animation should stay put in time)
export function shiftKeys(L, df) { if (!df || !L.keys) return; for (const arr of Object.values(L.keys)) for (const k of arr || []) k.f -= df; }

// recorded samples [{f, v}] -> few keys (Ramer-Douglas-Peucker on each track, tolerance in the value's units)
export function simplify(samples, tol, angle) {
  if (samples.length <= 2) return samples.map((s) => ({ ...s, e: 'linear' }));
  const pts = samples.slice();
  if (angle) for (let i = 1; i < pts.length; i++) { let d = pts[i].v - pts[i - 1].v; while (d > 180) { pts[i] = { ...pts[i], v: pts[i].v - 360 }; d -= 360; } while (d < -180) { pts[i] = { ...pts[i], v: pts[i].v + 360 }; d += 360; } }
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const rdp = (a, b) => {
    let worst = -1, wi = -1;
    for (let i = a + 1; i < b; i++) { const t = (pts[i].f - pts[a].f) / (pts[b].f - pts[a].f); const d = Math.abs(pts[i].v - (pts[a].v + (pts[b].v - pts[a].v) * t)); if (d > worst) { worst = d; wi = i; } }
    if (worst > tol) { keep[wi] = 1; rdp(a, wi); rdp(wi, b); }
  };
  rdp(0, pts.length - 1);
  return pts.filter((_, i) => keep[i]).map((s) => ({ f: s.f, v: +s.v.toFixed(3), e: 'linear' }));
}
