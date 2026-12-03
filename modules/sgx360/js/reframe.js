// Reencuadre: a flat (non-360) video cut out of the 360 film — 16:9, 9:16 or 1:1 — with a camera that can be keyed or
// recorded (where it looks, its field of view), plus the "tiny planet" and "rabbit hole" stereographic looks.
// project.reframe = {mode, lon, lat, fov, roll, planet_fov, keys: {lon, lat, fov: [{f, v, e}]}}; key frames are absolute
// output frames. The same GLSL (REFRAME_GLSL) drives the export and the editor's preview, so both frame the same.
import { evalTrack } from './keys.js';

export const FLAT_FORMATS = {
  '16:9': { w: 1920, h: 1080, label: '16:9 · 1920×1080', short: '16:9' },
  '9:16': { w: 1080, h: 1920, label: '9:16 · 1080×1920', short: '9:16' },
  '1:1': { w: 1080, h: 1080, label: '1:1 · 1080×1080', short: '1:1' },
};
export const REFRAME_MODES = { normal: 'Normal', tiny: 'Tiny planet', rabbit: 'Rabbit hole' };
export const REFRAME_DEFAULTS = { mode: 'normal', lon: 0, lat: 0, fov: 85, roll: 0, planet_fov: 240 };
export const reframeOf = (project) => ({ ...REFRAME_DEFAULTS, ...(project?.reframe || {}) });
export const hasReframeKeys = (R) => !!(R?.keys && Object.values(R.keys).some((a) => a?.length));

// camera at output frame k
export function reframeAt(R0, k) {
  const R = { ...REFRAME_DEFAULTS, ...(R0 || {}) }; const K = R.keys || {};
  const lon = K.lon?.length ? evalTrack(K.lon, k, true) : R.lon;
  const lat = K.lat?.length ? evalTrack(K.lat, k) : R.lat;
  const fk = R.mode === 'normal' ? K.fov : K.pfov;                        // zoom keys belong to their mode (a planet is ~240°)
  const fov = fk?.length ? evalTrack(fk, k) : (R.mode === 'normal' ? R.fov : R.planet_fov);
  return { mode: R.mode, lon, lat: Math.max(-89.9, Math.min(89.9, lat)), fov, roll: R.roll || 0 };
}

// row-major 3x3 whose COLUMNS are the camera's right, up and forward (directions as in docs/SPEC: x right, y up, z forward)
export function viewBasis(lonDeg, latDeg, rollDeg = 0) {
  const lo = lonDeg * Math.PI / 180, la = latDeg * Math.PI / 180, ro = rollDeg * Math.PI / 180;
  const f = [Math.cos(la) * Math.sin(lo), Math.sin(la), Math.cos(la) * Math.cos(lo)];
  let r = [f[2], 0, -f[0]]; const n = Math.hypot(r[0], r[2]) || 1; r = [r[0] / n, 0, r[2] / n];     // cross(up, f)
  let u = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];          // cross(f, r)
  if (ro) { const c = Math.cos(ro), s = Math.sin(ro); const r2 = r.map((v, i) => v * c + u[i] * s), u2 = u.map((v, i) => u[i] * c - r[i] * s); r = r2; u = u2; }
  return [r[0], u[0], f[0], r[1], u[1], f[1], r[2], u[2], f[2]];
}

// uniforms for REFRAME_GLSL: {view: row-major 3x3, proj: [x, y, z, w]} for an output of aspect = width / height
export function reframeUniforms(cam, aspect) {
  if (cam.mode === 'normal') {
    const ty = Math.tan(Math.max(10, Math.min(150, cam.fov)) * Math.PI / 360);
    return { view: viewBasis(cam.lon, cam.lat, cam.roll), proj: [ty * aspect, ty, 0, 1] };
  }
  const k = Math.tan(Math.max(60, Math.min(340, cam.fov)) * Math.PI / 720);      // short side spans `fov` degrees
  const ax = aspect >= 1 ? aspect : 1, ay = aspect >= 1 ? 1 : 1 / aspect;
  const yaw = cam.lon + (cam.mode === 'rabbit' ? 180 : 0);
  return { view: viewBasis(yaw, cam.mode === 'tiny' ? cam.lat : -cam.lat, cam.roll), proj: [ax, ay, k, cam.mode === 'tiny' ? 2 : 3] };
}

export const REFRAME_UNIFORMS = 'uniform mat3 uView; uniform vec4 uProj;\n';
export const REFRAME_GLSL = `
vec3 reframeDir(vec2 uv){
  vec2 p = uv*2.0 - 1.0;
  if (uProj.w < 1.5) return normalize(uView * vec3(p.x*uProj.x, p.y*uProj.y, 1.0));      // rectilinear camera
  vec2 q = vec2(p.x*uProj.x, p.y*uProj.y); float r = length(q); float a = 2.0*atan(r*uProj.z);   // stereographic
  vec2 n = r > 1e-6 ? q/r : vec2(0.0);
  vec3 c = uProj.w < 2.5 ? vec3(0.0,-1.0,0.0) : vec3(0.0,1.0,0.0);
  vec3 v = uProj.w < 2.5 ? vec3(0.0,0.0,1.0) : vec3(0.0,0.0,-1.0);
  return normalize(uView * (cos(a)*c + sin(a)*(n.x*vec3(1.0,0.0,0.0) + n.y*v)));
}
`;
// three.js Matrix3.set takes row-major arguments, same as viewBasis()
export function applyReframe(U, cam, aspect) { const r = reframeUniforms(cam, aspect); U.uView.value.set(...r.view); U.uProj.value.set(...r.proj); return r; }
