// JS port of sgx360/plan.py + geom.py  (stabilization + horizon leveling math).
// Conventions: docs/SPEC.md. Quaternions are [x, y, z, w]; vectors in the SPEC convention (x right, y up, z forward).
// NOTE: three.js is right-handed with the camera looking down -z, so at the three.js boundary use toThree()/fromThree().

// ---------- quaternion helpers
export const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qconj = (q) => [-q[0], -q[1], -q[2], q[3]];
export const qnorm = (q) => { const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / n, q[1] / n, q[2] / n, q[3] / n]; };
export function qapply(q, v) {           // rotate vector v by q
  const [x, y, z, w] = q, [vx, vy, vz] = v;
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
}
export function qfromRotvec(r) {
  const a = Math.hypot(r[0], r[1], r[2]);
  if (a < 1e-12) return [r[0] / 2, r[1] / 2, r[2] / 2, 1];
  const s = Math.sin(a / 2) / a;
  return [r[0] * s, r[1] * s, r[2] * s, Math.cos(a / 2)];
}
export function qtoMatrix(q) {           // row-major 3x3 (same as scipy Rotation.as_matrix)
  const [x, y, z, w] = q;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
  ];
}
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const vnorm = (v) => { const n = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / n, v[1] / n, v[2] / n]; };

// ---------- sphere <-> lon/lat (degrees at the API boundary)
export const D2R = Math.PI / 180, R2D = 180 / Math.PI;
export const lonlatToDir = (lonDeg, latDeg) => {
  const lo = lonDeg * D2R, la = latDeg * D2R;
  return [Math.cos(la) * Math.sin(lo), Math.sin(la), Math.cos(la) * Math.cos(lo)];
};
export const dirToLonlat = (d) => [Math.atan2(d[0], d[2]) * R2D, Math.asin(Math.max(-1, Math.min(1, d[1]))) * R2D];

// three.js boundary: our z is forward (+z), three's camera looks along -z  => reflect z.
export const toThree = (d) => [d[0], d[1], -d[2]];
export const fromThree = (d) => [d[0], d[1], -d[2]];
export const quatToThree = (q) => [-q[0], -q[1], q[2], q[3]];      // P R P with P = diag(1,1,-1)

// ---------- smoothing (scipy.ndimage.gaussian_filter1d, mode='nearest', truncate=4) on continuous quaternions
function gaussianKernel(sigma) {
  const r = Math.floor(4 * sigma + 0.5);
  const k = new Float64Array(2 * r + 1);
  let s = 0;
  for (let i = -r; i <= r; i++) { k[i + r] = Math.exp(-0.5 * i * i / (sigma * sigma)); s += k[i + r]; }
  for (let i = 0; i < k.length; i++) k[i] /= s;
  return k;
}
export function smoothQuats(q, sigma) {
  const n = q.length;
  const c = q.map((x) => x.slice());
  for (let i = 1; i < n; i++) if (dot4(c[i], c[i - 1]) < 0) c[i] = c[i].map((v) => -v);
  const k = gaussianKernel(Math.max(sigma, 1e-3)); const r = (k.length - 1) / 2;
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = [0, 0, 0, 0];
    for (let j = -r; j <= r; j++) {
      const idx = Math.min(n - 1, Math.max(0, i + j)); const w = k[j + r]; const v = c[idx];
      a[0] += w * v[0]; a[1] += w * v[1]; a[2] += w * v[2]; a[3] += w * v[3];
    }
    out[i] = qnorm(a);
  }
  return out;
}
const dot4 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];

function levelQuat(S, up, strength) {      // rotation taking S*up to +y (fraction `strength`)
  const u = qapply(S, up); const y = [0, 1, 0];
  const ax = cross(u, y); const n = Math.hypot(ax[0], ax[1], ax[2]);
  const ang = Math.atan2(n, dot(u, y));
  const axis = n > 1e-9 ? [ax[0] / n, ax[1] / n, ax[2] / n] : [0, 0, 1];
  return qfromRotvec([axis[0] * ang * strength, axis[1] * ang * strength, axis[2] * ang * strength]);
}

// ---------- the plan
// Animated aim (SGX360 add-on 'sphere rotation keys'): keys {f: source frame, yaw, pitch, roll} in degrees.
// A = Rz(roll) * Rx(pitch) * Ry(yaw) applied on top of the stabilized orientation (world -> output). Between keys each
// angle eases with smoothstep (= Blender's default Bezier between two keys); before the first / after the last it holds.
export function normAimKeys(keys) { return (keys || []).filter((k) => k && Number.isFinite(+k.f)).map((k) => ({ f: +k.f, yaw: +k.yaw || 0, pitch: +k.pitch || 0, roll: +k.roll || 0 })).sort((a, b) => a.f - b.f); }
// One continuous curve through ALL the keys (monotone cubic Hermite): the aim glides past each key instead of stopping
// on it (per-segment smoothstep made every key a stop-and-go — «sudden»). It never overshoots a key; before the first
// and after the last key it holds. cfg.aim.ease = 'stop' keeps the old behaviour.
function aimCurve(keys) {
  if (keys._c) return keys._c;
  const n = keys.length; const yaw = [keys[0].yaw];
  for (let i = 1; i < n; i++) yaw.push(yaw[i - 1] + (((keys[i].yaw - keys[i - 1].yaw + 540) % 360) - 180));   // unwrap: shortest way round
  const ch = [yaw, keys.map((k) => k.pitch), keys.map((k) => k.roll)];
  const h = []; for (let i = 0; i < n - 1; i++) h.push(Math.max(1e-6, keys[i + 1].f - keys[i].f));
  const tan = ch.map((v) => { const d = h.map((hh, i) => (v[i + 1] - v[i]) / hh); const m = new Array(n).fill(0);
    for (let i = 1; i < n - 1; i++) if (d[i - 1] * d[i] > 0) { const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1]; m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]); }
    return m; });                                                        // ends: 0 = eases out of / into the hold
  return (keys._c = { ch, h, tan });
}
export function aimAngles(keys, f, ease) {
  if (!keys.length) return [0, 0, 0];
  if (f <= keys[0].f) return [keys[0].yaw, keys[0].pitch, keys[0].roll];
  const last = keys[keys.length - 1]; if (f >= last.f) return [last.yaw, last.pitch, last.roll];
  let i = 0; while (keys[i + 1].f <= f) i++;
  const a = keys[i], b = keys[i + 1]; const t = (f - a.f) / (b.f - a.f);
  if (ease === 'stop') { const e = t * t * (3 - 2 * t); const ang = (x, y) => { let d = ((y - x + 540) % 360) - 180; return x + d * e; };
    return [ang(a.yaw, b.yaw), a.pitch + (b.pitch - a.pitch) * e, a.roll + (b.roll - a.roll) * e]; }
  const C = aimCurve(keys), hh = C.h[i], t2 = t * t, t3 = t2 * t;
  return C.ch.map((v, c) => (2 * t3 - 3 * t2 + 1) * v[i] + (t3 - 2 * t2 + t) * hh * C.tan[c][i] + (-2 * t3 + 3 * t2) * v[i + 1] + (t3 - t2) * hh * C.tan[c][i + 1]);
}
export function aimQuatFromAngles(yaw, pitch, roll) {
  return qnorm(qmul(qfromRotvec([0, 0, roll * D2R]), qmul(qfromRotvec([pitch * D2R, 0, 0]), qfromRotvec([0, yaw * D2R, 0]))));
}
export function aimQuat(keys, f, ease) { const [y, p, r] = aimAngles(keys, f, ease); return aimQuatFromAngles(y, p, r); }

export class ClipPlan {
  constructor(analysis, cfg) {
    this.analysis = analysis; this.cfg = cfg;
    const st = cfg.stabilize || {};
    const enabled = st.enabled !== false, sigma = st.sigma ?? 20, horizon = st.horizon ?? 0, heading = st.heading_deg ?? 0;
    const n = analysis.quat.length;
    this.n = n;
    this.fin = cfg.in ?? 0; this.fout = cfg.out ?? n;
    this.Q = analysis.quat.map((q) => q.slice());
    this.Sp = new Array(n); this.Mq = new Array(n);
    const aimKeys = normAimKeys(cfg.aim?.keys);
    this.identity = !enabled && horizon <= 0 && !heading && !aimKeys.length;
    analysis.shots.forEach((shot, si) => {
      const s = shot.start, e = shot.end;
      const Q = this.Q.slice(s, e);
      let S = enabled && sigma > 0 ? smoothQuats(Q, sigma) : Q.map((q) => q.slice());
      const ov = st.up_override && st.up_override[String(si)];
      const up = vnorm(ov ?? shot.up ?? [0, 1, 0]);
      if (horizon > 0) S = S.map((q) => qnorm(qmul(levelQuat(q, up, horizon), q)));
      if (!enabled && horizon <= 0) S = Q.map((q) => q.slice());
      if (heading) { const hq = qfromRotvec([0, heading * D2R, 0]); S = S.map((q) => qnorm(qmul(hq, q))); }
      if (aimKeys.length) S = S.map((q, j) => qnorm(qmul(aimQuat(aimKeys, s + j, cfg.aim?.ease), q)));
      for (let i = s; i < e; i++) { this.Sp[i] = S[i - s]; this.Mq[i] = qnorm(qmul(this.Q[i], qconj(S[i - s]))); }
    });
  }
  // frames may be fractional (60 fps output drawn from a 30 fps timeline): blend the two neighbouring orientations
  _at(A, f) {
    const n = A.length - 1; if (Number.isInteger(f) || n < 1) return A[Math.max(0, Math.min(n, Math.round(f)))];
    const i = Math.max(0, Math.min(n, Math.floor(f))), j = Math.min(n, i + 1), t = f - Math.floor(f); const a = A[i], b = A[j];
    if (!a || !b) return a || b;
    const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
    return qnorm([a[0] + (s * b[0] - a[0]) * t, a[1] + (s * b[1] - a[1]) * t, a[2] + (s * b[2] - a[2]) * t, a[3] + (s * b[3] - a[3]) * t]);
  }
  M(frame) { return qtoMatrix(this._at(this.Mq, frame)); }                      // output dir -> source dir (row-major)
  shotOf(frame) { const i = this.analysis.shots.findIndex((s) => frame >= s.start && frame < s.end); return i < 0 ? 0 : i; }
  // direction mapping helpers (SPEC convention vectors)
  worldToOutput(frame, w) { return qapply(this._at(this.Sp, frame), w); }
  outputToWorld(frame, d) { return qapply(qconj(this._at(this.Sp, frame)), d); }
  camToOutput(frame, d) { return qapply(this._at(this.Sp, frame), qapply(qconj(this._at(this.Q, frame)), d)); }   // S' Q^T d
  outputToCam(frame, d) { return qapply(this._at(this.Q, frame), qapply(qconj(this._at(this.Sp, frame)), d)); }   // Q S'^T d
}
