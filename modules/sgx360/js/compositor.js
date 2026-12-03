// Shared 360 compositor: ONE piece of GLSL used by the editor preview and by the in-browser export, so every transition
// and every post effect looks the same in both. Directions follow docs/SPEC.md (x right, y up, z forward).
import * as THREE from 'three';
import { lonlatToDir, D2R } from './plan.js';
import { withKeys } from './keys.js';

// ---------------------------------------------------------------- catalog (id -> how it looks in the library)
// group: fade | swipe | wipe | immersive. code: the shader branch. params: defaults copied into the transition.
export const TRANSITIONS = {
  crossfade:   { label: 'Fundido', group: 'fade', code: 1, frames: 20 },
  fade_black:  { label: 'A negro', group: 'fade', code: 6, frames: 30, params: { color: '#000000' } },
  fade_white:  { label: 'A blanco', group: 'fade', code: 6, frames: 24, params: { color: '#ffffff' } },
  fade_color:  { label: 'A color', group: 'fade', code: 6, frames: 24, params: { color: '#fdcc0d' } },
  luma:        { label: 'Luma', group: 'fade', code: 13, frames: 30, params: { soft: 0.12 } },
  dissolve:    { label: 'Disolver', group: 'fade', code: 16, frames: 30, params: { cells: 48, edge: '#fdcc0d' } },
  swipe_left:  { label: 'Swipe ←', group: 'swipe', code: 8, frames: 14, params: { axis: 0, direction: 1, degrees: 90 } },
  swipe_right: { label: 'Swipe →', group: 'swipe', code: 8, frames: 14, params: { axis: 0, direction: -1, degrees: 90 } },
  swipe_up:    { label: 'Swipe ↑', group: 'swipe', code: 8, frames: 14, params: { axis: 1, direction: 1, degrees: 90 } },
  swipe_down:  { label: 'Swipe ↓', group: 'swipe', code: 8, frames: 14, params: { axis: 1, direction: -1, degrees: 90 } },
  whip_pan:    { label: 'Whip pan', group: 'swipe', code: 2, frames: 20, params: { degrees: 120, direction: 1 } },
  wipe:        { label: 'Barrido', group: 'wipe', code: 9, frames: 24, params: { lon_deg: 90, lat_deg: 0, soft: 4, edge: '#fdcc0d', edge_deg: 2 } },
  wipe_up:     { label: 'Cortina', group: 'wipe', code: 9, frames: 24, params: { lon_deg: 0, lat_deg: -90, soft: 4, edge: '#00ddff', edge_deg: 2 } },
  clock:       { label: 'Reloj', group: 'wipe', code: 10, frames: 30, params: { lon_deg: 0, lat_deg: 0, edge: '#fdcc0d', edge_deg: 2 } },
  portal:      { label: 'Portal ○', group: 'immersive', code: 3, frames: 30 },
  zoom_through:{ label: 'Zoom', group: 'immersive', code: 4, frames: 24, params: { strength: 2.5 } },
  warp:        { label: 'Hiperespacio', group: 'immersive', code: 14, frames: 36, params: { strength: 1, color: '#cfe8ff' } },
  flip:        { label: 'Giro esfera', group: 'immersive', code: 15, frames: 24, params: { direction: 1 } },
  vortex:      { label: 'Vórtice', group: 'immersive', code: 11, frames: 36, params: { turns: 1.5 } },
  glitch:      { label: 'Glitch', group: 'immersive', code: 12, frames: 14, params: { strength: 1 } },
  portal_mesh: { label: 'Portal SGX', group: 'immersive', code: 5, frames: 60, params: { shape: 'sgx_gear' } },
};
export const TRANSITION_GROUPS = [['fade', 'Fundidos'], ['swipe', 'Swipes'], ['wipe', 'Barridos'], ['immersive', 'Inmersivas']];
export const TRANS_LABEL = Object.fromEntries(Object.entries(TRANSITIONS).map(([k, v]) => [k, v.label]));
export const transitionDefaults = (type) => ({ type, frames: TRANSITIONS[type]?.frames ?? 20, params: JSON.parse(JSON.stringify(TRANSITIONS[type]?.params || {})) });

// post effects (effect layers): one of each kind at a time; opacity comes from the layer (fades included)
export const EFFECTS = {
  color: { label: 'Color' }, vignette: { label: 'Viñeta' }, black: { label: 'A negro' }, flash: { label: 'Flash' },
  grain: { label: 'Grano' }, chroma: { label: 'Aberración' }, glitch: { label: 'Glitch' }, scanlines: { label: 'Scanlines' },
  leak: { label: 'Light leak' }, flare: { label: 'Destello' }, fog: { label: 'Niebla' }, duotone: { label: 'Duotono' },
  mirror: { label: 'Espejo' }, glow: { label: 'Glow' }, lut: { label: 'LUT (.cube)' },
};

// ---------------------------------------------------------------- GLSL
export const COMP_UNIFORMS = `
uniform sampler2D tA, tB; uniform mat3 mA, mB; uniform vec3 uSzA, uSzB; uniform vec2 uEqA, uEqB; uniform samplerCube tMask;   // uSz: texture w, h, 1 = bicubic (Final)
uniform int uType; uniform float uP, uTime; uniform vec4 uPar, uPar2;
uniform vec4 uCol, uVig; uniform vec2 uHueTemp; uniform vec3 uVigC; uniform float uColOp, uVigOp, uBlack;
uniform vec4 uFlash, uGrain, uChroma, uGlitch, uScan, uLeak, uLeakC, uFlare, uFlareC, uFog, uFogC, uDuo1, uDuo2, uMirror, uGlow;
uniform sampler2D uLut; uniform vec2 uLutP;
uniform sampler2D uNadir; uniform vec4 uNadirP;
`;
export const COMP_GLSL = `
const float PI = 3.14159265, TAU = 6.2831853;
vec3 dirOf(float lon, float lat){ return vec3(cos(lat)*sin(lon), sin(lat), cos(lat)*cos(lon)); }
// Catmull-Rom bicubic in 9 bilinear taps: keeps the masters' fine detail when the frame is rotated/resampled
vec3 bicubic(sampler2D t, vec2 uv, vec2 sz){ vec2 p = uv*sz - 0.5, f = fract(p), c = floor(p) + 0.5;
  vec2 w0 = f*(-0.5 + f*(1.0 - 0.5*f)), w1 = 1.0 + f*f*(-2.5 + 1.5*f), w2 = f*(0.5 + f*(2.0 - 1.5*f)), w3 = f*f*(-0.5 + 0.5*f);
  vec2 w12 = w1 + w2, o12 = w2 / w12; vec2 t0 = (c - 1.0)/sz, t3 = (c + 2.0)/sz, t12 = (c + o12)/sz;
  vec3 r = (texture2D(t, vec2(t0.x, t0.y)).rgb*w0.x + texture2D(t, vec2(t12.x, t0.y)).rgb*w12.x + texture2D(t, vec2(t3.x, t0.y)).rgb*w3.x)*w0.y
         + (texture2D(t, vec2(t0.x, t12.y)).rgb*w0.x + texture2D(t, vec2(t12.x, t12.y)).rgb*w12.x + texture2D(t, vec2(t3.x, t12.y)).rgb*w3.x)*w12.y
         + (texture2D(t, vec2(t0.x, t3.y)).rgb*w0.x + texture2D(t, vec2(t12.x, t3.y)).rgb*w12.x + texture2D(t, vec2(t3.x, t3.y)).rgb*w3.x)*w3.y;
  return clamp(r, 0.0, 1.0); }
vec3 look3(sampler2D t, mat3 M, vec3 d, vec3 sz){ vec3 s = M * d; float lon = atan(s.x, s.z); float lat = asin(clamp(s.y,-1.0,1.0));
  vec2 uv = vec2(lon/TAU+0.5, lat/PI+0.5);
  return sz.z > 0.5 ? bicubic(t, uv, sz.xy) : texture2D(t, uv).rgb; }
// RIFE's in-between frames are 8–10 % softer than the real ones (measured on the Mayagüez copies): shown alternately at
// 60 fps that is a 30 Hz shimmer on fine far detail (bleachers, water). eq.x restores the detail of the in-between frame
// (0.14 = measured match), eq.y = 1 / texture width. Only the video is touched, never titles or graphics.
vec3 lookEq(sampler2D t, mat3 M, vec3 d, vec3 sz, vec2 eq){ vec3 c = look3(t, M, d, sz); if (eq.x <= 0.0) return c;
  vec3 s = M * d; vec2 uv = vec2(atan(s.x, s.z)/TAU+0.5, asin(clamp(s.y,-1.0,1.0))/PI+0.5); vec2 px = vec2(eq.y, eq.y*2.0);
  vec3 n = texture2D(t, uv + vec2(px.x, 0.0)).rgb + texture2D(t, uv - vec2(px.x, 0.0)).rgb + texture2D(t, uv + vec2(0.0, px.y)).rgb + texture2D(t, uv - vec2(0.0, px.y)).rgb;
  return clamp(c + eq.x * (c - n * 0.25), 0.0, 1.0); }
vec3 look(sampler2D t, mat3 M, vec3 d){ return look3(t, M, d, vec3(0.0)); }
float ease(float p){ p = clamp(p,0.0,1.0); return p*p*(3.0-2.0*p); }
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 rotY(vec3 d, float a){ float c = cos(a), s = sin(a); return vec3(c*d.x + s*d.z, d.y, -s*d.x + c*d.z); }
vec3 rotX(vec3 d, float a){ float c = cos(a), s = sin(a); return vec3(d.x, c*d.y - s*d.z, s*d.y + c*d.z); }
vec3 rotK(vec3 v, vec3 k, float a){ float c = cos(a), s = sin(a); return v*c + cross(k, v)*s + k*dot(k, v)*(1.0-c); }
vec3 zoomDir(vec3 d, vec3 c, float f){ float ct = clamp(dot(d,c),-1.0,1.0); float th = acos(ct); vec3 t = d - ct*c; float tn = length(t);
  t = tn > 1e-6 ? t/tn : vec3(0.0); float ts = th/f; return cos(ts)*c + sin(ts)*t; }
float luma(vec3 c){ return dot(c, vec3(0.299,0.587,0.114)); }
vec3 A_(vec3 d){ return lookEq(tA, mA, d, uSzA, uEqA); }
vec3 B_(vec3 d){ return lookEq(tB, mB, d, uSzB, uEqB); }

// the transition (or just clip A) seen in direction d
vec3 sgxScene(vec3 d){
  float e = ease(uP);
#if TT == 1
  return mix(A_(d), B_(d), e);                                                                        // crossfade
#elif TT == 2
  float speed = 4.0*uP*(1.0-uP), m = ease((uP-0.38)/0.24), dn = uPar.w;                               // whip pan
  float sa = -dn*e*uPar.z*PI/180.0, sb = dn*(1.0-e)*uPar.z*PI/180.0, blur = 20.0*PI/180.0*speed; vec3 acc = vec3(0.0);
  for (int i = 0; i < 9; i++) { float o = (float(i)/8.0-0.5)*blur; acc += A_(rotY(d, -(sa + o)))*(1.0-m) + B_(rotY(d, -(sb + o)))*m; }
  return acc/9.0;
#elif TT == 3
  vec3 cen = dirOf(uPar.x, uPar.y); float th = acos(clamp(dot(d,cen),-1.0,1.0));                     // round portal
  float soft = 10.0*PI/180.0, r = e*(PI*1.05+soft); return mix(A_(d), B_(d), smoothstep(0.0,1.0,(r-th)/soft));
#elif TT == 4
  vec3 cen = dirOf(uPar.x, uPar.y); float st = uPar.z > 0.0 ? uPar.z : 2.5;                           // zoom through
  return mix(A_(zoomDir(d, cen, 1.0+(st-1.0)*e)), B_(zoomDir(d, cen, 1.0+(st-1.0)*(1.0-e))), ease((uP-0.3)/0.4));
#elif TT == 5
  float k = textureCube(tMask, vec3(d.x, d.y, -d.z)).r;                                              // SGX portal (mask)
  // pass-through (as in the official Lajas video): the opening grows from the portal outward and sweeps past the viewer from
  // front to back, so the new scene surrounds you before the switch — no crossfade of the whole sphere, no 1-frame jump.
  vec3 cen = dirOf(uPar.x, uPar.y); float th = acos(clamp(dot(d, cen), -1.0, 1.0)); float sft = 14.0*PI/180.0;
  float W = uPar.z * (PI + sft); float g = uPar.z >= 0.999 ? 1.0 : 1.0 - smoothstep(W - sft, W, th);
  vec3 c = mix(A_(d), B_(d), max(k, g));
  return mix(c, uPar2.rgb, clamp(uPar2.a, 0.0, 1.0));                         // uPar2.a: flash, spread over several frames
#elif TT == 6
  float a = ease(uP*2.0), b = ease(uP*2.0-1.0);                                                       // dip to colour
  return uP < 0.5 ? mix(A_(d), uPar2.rgb, a) : mix(uPar2.rgb, B_(d), b);
#elif TT == 8
  float ang = uPar.z*PI/180.0, sg = uPar.w, speed = 4.0*uP*(1.0-uP), blur = 8.0*PI/180.0*speed, m = smoothstep(0.46, 0.54, uP);   // swipe
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 5; i++) { float o = (float(i)/4.0-0.5)*blur;
    float a1 = -sg*e*ang + o, b1 = sg*(1.0-e)*ang + o;
    vec3 da = uPar.x < 0.5 ? rotY(d, a1) : rotX(d, a1), db = uPar.x < 0.5 ? rotY(d, b1) : rotX(d, b1);
    acc += mix(A_(da), B_(db), m); }
  return acc/5.0;
#elif TT == 9
  vec3 n = dirOf(uPar.x, uPar.y); float x = dot(d, n), th = 1.15 - 2.3*e, s = max(uPar.z, 0.5)*PI/180.0;   // linear wipe
  vec3 c = mix(A_(d), B_(d), smoothstep(th - s, th + s, x));
  if (uPar2.w > 0.0) c += uPar2.rgb * exp(-pow((x - th)/(uPar2.w*PI/180.0), 2.0)) * (1.0 - abs(2.0*uP-1.0));
  return c;
#elif TT == 10
  vec3 cen = dirOf(uPar.x, uPar.y); vec3 up = abs(cen.y) > 0.99 ? vec3(0.0,0.0,1.0) : vec3(0.0,1.0,0.0);   // clock wipe
  vec3 u = normalize(cross(up, cen)), v = cross(cen, u);
  float f = fract(atan(dot(d,u), dot(d,v))/TAU + 1.0), ed = e*1.02;
  vec3 c = mix(B_(d), A_(d), smoothstep(ed - 0.004, ed + 0.004, f));
  if (uPar2.w > 0.0) c += uPar2.rgb * exp(-pow((f - ed)*TAU/(uPar2.w*PI/180.0*3.0), 2.0)) * (1.0 - abs(2.0*uP-1.0));
  return c;
#elif TT == 11
  vec3 cen = dirOf(uPar.x, uPar.y); float w = 0.5 + 0.5*dot(d, cen); float tw = sin(PI*e)*uPar.z*TAU*w*w;   // vortex
  return mix(A_(rotK(d, cen, tw)), B_(rotK(d, cen, -tw)), ease((uP-0.35)/0.3));
#elif TT == 12
  float g = uPar.z * sin(PI*uP); float lat = asin(clamp(d.y,-1.0,1.0)), lon = atan(d.x, d.z);        // glitch
  float band = floor(lat*18.0/PI*4.0 + floor(uP*14.0)*3.1); float r = h12(vec2(band, floor(uP*20.0)));
  float off = r > 0.55 ? (r-0.55)*g*0.9 : 0.0; vec3 dd = rotY(d, off);
  float blk = h12(vec2(floor(lon*6.0), floor(lat*10.0)) + floor(uP*16.0)); float m = step(blk, uP*1.2 - 0.1);
  float sp = 0.012*g; vec3 c;
  c.r = mix(A_(rotY(dd, sp)), B_(rotY(dd, sp)), m).r; c.g = mix(A_(dd), B_(dd), m).g; c.b = mix(A_(rotY(dd, -sp)), B_(rotY(dd, -sp)), m).b;
  return c;
#elif TT == 13
  vec3 a = A_(d); float s = max(uPar.z, 0.02); float th = e*(1.0+2.0*s) - s;                          // luma
  return mix(a, B_(d), smoothstep(luma(a) - s, luma(a) + s, th));
#elif TT == 14
  vec3 cen = dirOf(uPar.x, uPar.y); float k = max(uPar.z, 0.2); float m = ease((uP-0.42)/0.16); vec3 acc = vec3(0.0);   // warp
  float zA = 1.0 + 6.0*k*e*e, zB = 1.0 + 6.0*k*(1.0-e)*(1.0-e);
  for (int i = 0; i < 8; i++) { float t = float(i)/7.0; float s = 1.0 + t*0.35*k*sin(PI*uP);
    acc += mix(A_(zoomDir(d, cen, zA*s)), B_(zoomDir(d, cen, zB*s)), m); }
  float flash = exp(-pow((uP-0.5)/0.07, 2.0)); return mix(acc/8.0, uPar2.rgb, flash*0.9);
#elif TT == 15
  float sg = uPar.w == 0.0 ? 1.0 : uPar.w; float speed = 4.0*uP*(1.0-uP), m = smoothstep(0.47, 0.53, uP); vec3 acc = vec3(0.0);   // flip
  for (int i = 0; i < 5; i++) { float o = (float(i)/4.0-0.5)*speed*0.35; acc += mix(A_(rotX(d, sg*(PI*e + o))), B_(rotX(d, sg*(PI*(e-1.0) + o))), m); }
  return acc/5.0;
#elif TT == 16
  float lat = asin(clamp(d.y,-1.0,1.0)), lon = atan(d.x, d.z); float n = max(uPar.z, 4.0);           // cell dissolve
  float h = h12(floor(vec2(lon/PI*n, lat/PI*n*0.5))); float t = e*1.1 - 0.05;
  vec3 c = mix(A_(d), B_(d), step(h, t));
  if (uPar2.w > 0.0) c += uPar2.rgb * (1.0 - smoothstep(0.0, 0.05, abs(h - t))) * 0.8;
  return c;
#else
  return A_(d);
#endif
}
vec3 sgxComposite(vec3 d, vec2 uv){
#ifdef FX_MIRROR
  if (uMirror.x > 0.5) { d.x = abs(d.x); if (uMirror.x > 1.5) d.z = abs(d.z); }
#endif
  vec3 c;
#ifdef FX_CHROMA
  float s = uChroma.x*PI/180.0; c = vec3(sgxScene(rotY(d, s)).r, sgxScene(d).g, sgxScene(rotY(d, -s)).b);
#else
  c = sgxScene(d);
#endif
#ifdef FX_GLITCH
  if (uGlitch.x > 0.0) {                                                                              // glitch effect (time based)
    float lat = asin(clamp(d.y,-1.0,1.0)); float fr = floor(uTime*12.0); float band = floor(lat*30.0 + fr*7.0);
    float r = h12(vec2(band, fr)); if (r > 1.0 - 0.35*uGlitch.x) { vec3 dd = rotY(d, (r-0.5)*0.4*uGlitch.x); c = mix(c, vec3(sgxScene(rotY(dd, 0.01)).r, sgxScene(dd).g, sgxScene(rotY(dd, -0.01)).b), uGlitch.x); }
  }
#endif
  if (uColOp > 0.0) {
    vec3 o = c; float g = exp2(uCol.x);
    c = clamp((clamp(c*g,0.0,1.2)-0.5)*uCol.y+0.5,0.0,1.0);
    float l = luma(c); c = mix(vec3(l), c, uCol.z);
    float h = uHueTemp.x, cs = cos(h), sn = sin(h);
    vec3 yiq = vec3(dot(c,vec3(.299,.587,.114)), dot(c,vec3(.596,-.274,-.322)), dot(c,vec3(.211,-.523,.312)));
    yiq.yz = vec2(yiq.y*cs - yiq.z*sn, yiq.y*sn + yiq.z*cs);
    c = vec3(yiq.x + .956*yiq.y + .621*yiq.z, yiq.x - .272*yiq.y - .647*yiq.z, yiq.x - 1.106*yiq.y + 1.703*yiq.z);
    c += vec3(.04,0.0,-.04) * uHueTemp.y; c = mix(o, clamp(c,0.0,1.0), uColOp);
  }
#ifdef FX_LUT
  { float N = uLutP.x; vec3 q = clamp(c, 0.0, 1.0) * (N - 1.0); float b0 = floor(q.b), b1 = min(b0 + 1.0, N - 1.0), f = q.b - b0;          // 3D LUT stored as N slices side by side
    float y = (q.g + 0.5) / N; vec3 l0 = texture2D(uLut, vec2((q.r + 0.5 + b0 * N) / (N * N), y)).rgb, l1 = texture2D(uLut, vec2((q.r + 0.5 + b1 * N) / (N * N), y)).rgb;
    c = mix(c, mix(l0, l1, f), uLutP.y); }
#endif
  if (uGlow.x > 0.0) { vec3 h = max(c - uGlow.y, 0.0); c += h*h*uGlow.x*5.0 + h*uGlow.x*0.6; }
  if (uDuo1.w > 0.0) c = mix(c, mix(uDuo1.rgb, uDuo2.rgb, smoothstep(0.05, 0.95, luma(c))), uDuo1.w);
  if (uFog.x > 0.0) c = mix(c, uFogC.rgb, uFog.x * (1.0 - smoothstep(0.0, max(uFog.y, 0.02), abs(d.y - uFog.z))));
  if (uLeak.x > 0.0) {                                                                                // light leak: soft colour drifting around
    vec3 cen = dirOf(uTime*uLeak.y + uLeak.z, 0.25*sin(uTime*0.37*uLeak.y + 1.3)); float a = 0.5 + 0.5*dot(d, cen);
    c = 1.0 - (1.0 - c)*(1.0 - uLeakC.rgb*uLeak.x*pow(a, 3.0));
  }
  if (uFlare.x > 0.0) {                                                                               // flare: core + halo + anamorphic streak
    vec3 cen = dirOf(uFlare.y, uFlare.z); float ct = clamp(dot(d, cen), -1.0, 1.0); float th = acos(ct);
    float latd = asin(clamp(d.y,-1.0,1.0)) - asin(clamp(cen.y,-1.0,1.0));
    float core = exp(-th*th*400.0), halo = exp(-th*th*12.0)*0.35, streak = exp(-abs(latd)*60.0)*exp(-th*1.2)*0.6*step(0.0, ct);
    c += uFlareC.rgb * uFlare.x * (core + halo + streak);
  }
  if (uScan.x > 0.0) { float lat = asin(clamp(d.y,-1.0,1.0)); float s = 0.5 + 0.5*sin(lat*max(uScan.y, 50.0) + uTime*6.0);
    c *= 1.0 - uScan.x*0.45*s; c += vec3(0.0, 0.05, 0.07)*uScan.x; }
  if (uGrain.x > 0.0) { float n = h12(uv*vec2(2048.0, 1024.0) + fract(uTime*7.13)*331.0) - 0.5; c += n*uGrain.x*0.22; }
  if (uVigOp > 0.0) { float ang = degrees(acos(clamp(dot(d, uVigC), -1.0, 1.0))); c *= 1.0 - uVigOp * uVig.w * smoothstep(uVig.y, uVig.z, ang); }
#ifdef FX_NADIR
  if (d.y < -0.05) {                                                                                  // nadir patch: a flat disc under the viewer
    vec2 q = (d.xz / -d.y) / uNadirP.x;
    if (dot(q, q) < 1.0) { float cs = cos(uNadirP.z), sn = sin(uNadirP.z); vec2 qr = vec2(cs*q.x - sn*q.y, sn*q.x + cs*q.y);
      vec4 t = texture2D(uNadir, qr*0.5 + 0.5); c = mix(c, t.rgb, t.a * uNadirP.y); }
  }
#endif
  if (uFlash.w > 0.0) c = mix(c, uFlash.rgb, uFlash.w);
  c *= 1.0 - uBlack;
  return clamp(c, 0.0, 1.0);
}
`;

// compile-time variant for the current transition + heavy effects (uniform branches are slow on software / mobile GPUs)
export function compDefines(U) {
  const d = { TT: U.uType.value | 0 };
  if (U.uChroma.value.x > 0) d.FX_CHROMA = ''; if (U.uGlitch.value.x > 0) d.FX_GLITCH = ''; if (U.uMirror.value.x > 0) d.FX_MIRROR = ''; if (U.uLutP.value.y > 0) d.FX_LUT = ''; if (U.uNadirP && U.uNadirP.value.y > 0) d.FX_NADIR = '';
  return d;
}
export function syncDefines(mat, U, extra) {
  const d = extra ? { ...compDefines(U), ...extra } : compDefines(U); const key = JSON.stringify(d);
  if (mat.userData.defKey !== key) { mat.defines = d; mat.userData.defKey = key; mat.needsUpdate = true; }
}
export function compUniforms(blank) {
  const v4 = () => ({ value: new THREE.Vector4() });
  return {
    tA: { value: blank }, tB: { value: blank }, mA: { value: new THREE.Matrix3() }, mB: { value: new THREE.Matrix3() }, uSzA: { value: new THREE.Vector3() }, uSzB: { value: new THREE.Vector3() }, uEqA: { value: new THREE.Vector2() }, uEqB: { value: new THREE.Vector2() }, tMask: { value: null },
    uType: { value: 0 }, uP: { value: 0 }, uTime: { value: 0 }, uPar: v4(), uPar2: v4(),
    uCol: { value: new THREE.Vector4(0, 1, 1, 0) }, uHueTemp: { value: new THREE.Vector2() }, uColOp: { value: 0 },
    uVig: { value: new THREE.Vector4(0, 70, 150, 0.7) }, uVigC: { value: new THREE.Vector3(0, 0, 1) }, uVigOp: { value: 0 }, uBlack: { value: 0 },
    uFlash: v4(), uGrain: v4(), uChroma: v4(), uGlitch: v4(), uScan: v4(), uLeak: v4(), uLeakC: v4(), uFlare: v4(), uFlareC: v4(), uFog: v4(), uFogC: v4(), uDuo1: v4(), uDuo2: v4(), uMirror: v4(), uGlow: v4(), uLut: { value: blank }, uLutP: { value: new THREE.Vector2(2, 0) }, uNadir: { value: blank }, uNadirP: { value: new THREE.Vector4(1, 0, 0, 0) },
  };
}
const col = (h, d = '#ffffff') => new THREE.Color(h || d);

// ---------------------------------------------------------------- LUTs (.cube, Adobe/Resolve 3D LUT): parsed once, shared by preview and export
export const LUTS = new Map();                                     // asset path -> {tex, n, title}
export function parseCube(text) {
  let n = 0, title = ''; const v = []; let dmin = [0, 0, 0], dmax = [1, 1, 1];
  for (const raw of text.split(/\r?\n/)) {
    const ln = raw.trim(); if (!ln || ln[0] === '#') continue;
    if (/^TITLE/i.test(ln)) { title = ln.replace(/^TITLE\s*/i, '').replace(/"/g, ''); continue; }
    if (/^LUT_3D_SIZE/i.test(ln)) { n = parseInt(ln.split(/\s+/)[1], 10); continue; }
    if (/^DOMAIN_MIN/i.test(ln)) { dmin = ln.split(/\s+/).slice(1).map(Number); continue; }
    if (/^DOMAIN_MAX/i.test(ln)) { dmax = ln.split(/\s+/).slice(1).map(Number); continue; }
    if (/^(LUT_1D_SIZE)/i.test(ln)) throw new Error('LUT 1D no soportado: usa un LUT 3D (.cube)');
    if (/^[A-Z_]/i.test(ln)) continue;
    const p = ln.split(/\s+/).map(Number); if (p.length >= 3 && p.every(Number.isFinite)) v.push(p[0], p[1], p[2]);
  }
  if (!n || n < 2 || n > 128 || v.length < n * n * n * 3) throw new Error('archivo .cube inválido');
  // .cube order: red fastest, then green, then blue -> texture x = r + b*N, y = g
  const W = n * n, data = new Uint8Array(W * n * 4);
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    const i = (r + g * n + b * n * n) * 3, o = ((g * W) + (r + b * n)) * 4;
    for (let c = 0; c < 3; c++) data[o + c] = Math.round(Math.min(1, Math.max(0, (v[i + c] - dmin[c]) / ((dmax[c] - dmin[c]) || 1))) * 255);
    data[o + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, W, n, THREE.RGBAFormat); tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.flipY = false; tex.needsUpdate = true;
  return { tex, n, title };
}
export async function loadLut(path, url) { if (LUTS.has(path)) return LUTS.get(path); const L = parseCube(await (await fetch(url)).text()); LUTS.set(path, L); return L; }

// tr: transitionAt() result (or null). Returns 'portal' when the SGX portal mesh must drive the mask / stencil.
export function setTransition(U, tr) {
  U.uType.value = 0; U.uP.value = 0;
  if (!tr) return null;
  const def = TRANSITIONS[tr.type] || TRANSITIONS.crossfade; const P = { ...(def.params || {}), ...(tr.params || {}) };
  U.uType.value = def.code; U.uP.value = tr.p;
  const lon = (P.lon_deg ?? 0) * D2R, lat = (P.lat_deg ?? 0) * D2R;
  U.uPar.value.set(lon, lat, 0, 0); U.uPar2.value.set(0, 0, 0, 0);
  switch (def.code) {
    case 2: U.uPar.value.set(lon, lat, P.degrees ?? 120, P.direction ?? 1); break;
    case 4: U.uPar.value.z = P.strength ?? 2.5; break;
    case 6: { const c = col(P.color, '#000000'); U.uPar2.value.set(c.r, c.g, c.b, 1); break; }
    case 8: U.uPar.value.set(P.axis ?? 0, 0, P.degrees ?? 90, P.direction ?? 1); break;
    case 9: case 10: { U.uPar.value.z = P.soft ?? 4; const c = col(P.edge, '#fdcc0d'); U.uPar2.value.set(c.r, c.g, c.b, P.edge ? (P.edge_deg ?? 2) : 0); break; }
    case 11: U.uPar.value.z = P.turns ?? 1.5; break;
    case 12: U.uPar.value.z = P.strength ?? 1; break;
    case 13: U.uPar.value.z = P.soft ?? 0.12; break;
    case 14: { U.uPar.value.z = P.strength ?? 1; const c = col(P.color, '#cfe8ff'); U.uPar2.value.set(c.r, c.g, c.b, 1); break; }
    case 15: U.uPar.value.w = P.direction ?? 1; break;
    case 5: {   // same easing as portalState: the switch to B happens at e >= full_from, so everything must be done by then
      const p = Math.min(1, Math.max(0, tr.p)); const e = p * p * (3 - 2 * p); const ff = P.full_from ?? 0.965; 
      const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
      const wrap = ss(P.wrap_from ?? 0.3, ff - 0.01, e);   // always on: the pass-through must be complete before the switch
      // flash measured in TIME (p), not in eased e: e is flat near the end, so a flash in e lasted 3-4 frames and jumped.
      // Peak where e = ff - 0.02 (just before the switch), Gaussian width 0.1 of the transition (≈ 12 frames at 60 fps for 1 s).
      let pc = 0.5; for (let lo = 0, hi = 1, i = 0; i < 30; i++) { pc = (lo + hi) / 2; if (pc * pc * (3 - 2 * pc) < ff - 0.02) lo = pc; else hi = pc; }
      // peaks at 78 %, rises over 0.28 of the transition, falls to exactly 0 by p = 0.96 (the last frame of a ≥ 1 s transition): no jump out of it
      pc = Math.min(pc, 0.78); const a0 = pc - 0.28, pe = 0.96;
      const fl = (P.flash_force ? (P.flash ?? 0) : 0) * (p < pc ? ss(a0, pc, p) : 1 - ss(pc, pe, p));
      U.uPar.value.z = wrap; const c = col(P.flash_color, '#ffffff'); U.uPar2.value.set(c.r, c.g, c.b, fl); break; }
    case 16: { U.uPar.value.z = P.cells ?? 48; const c = col(P.edge, '#fdcc0d'); U.uPar2.value.set(c.r, c.g, c.b, P.edge ? 1 : 0); break; }
    default: break;
  }
  return def.code === 5 ? 'portal' : null;
}

// effect layers active at frame k (opacity * fades) -> uniforms
export function setEffects(U, layers, k, fps) {
  U.uTime.value = k / fps;
  U.uColOp.value = 0; U.uVigOp.value = 0; U.uBlack.value = 0;
  for (const n of ['uFlash', 'uGrain', 'uChroma', 'uGlitch', 'uScan', 'uLeak', 'uFlare', 'uFog', 'uDuo1', 'uMirror', 'uGlow']) U[n].value.set(0, 0, 0, 0);
  if (U.uLutP) U.uLutP.value.y = 0;
  for (const l0 of layers || []) {
    if (l0.type !== 'effect' || l0.enabled === false || k < (l0.start ?? 0) || k >= (l0.end ?? 1e9)) continue;
    const l = withKeys(l0, k);
    const p = l.props || {}; let op = l.opacity ?? 1; const fi = l.fade_in ?? 0, fo = l.fade_out ?? 0;
    if (fi > 0) op *= Math.min(1, (k - (l.start ?? 0) + 1) / fi);
    if (fo > 0 && (l.end ?? 1e9) < 1e8) op *= Math.min(1, ((l.end) - k) / fo);
    const kind = p.kind || 'color';
    if (kind === 'color') { U.uCol.value.set(p.exposure ?? 0, p.contrast ?? 1, p.saturation ?? 1, 0); U.uHueTemp.value.set((p.hue_deg ?? 0) * D2R, p.temperature ?? 0); U.uColOp.value = op; }
    else if (kind === 'vignette') { U.uVig.value.set(0, p.inner_deg ?? 70, p.outer_deg ?? 150, p.strength ?? 0.7); const d = lonlatToDir(p.lon_deg ?? 0, p.lat_deg ?? 0); U.uVigC.value.set(d[0], d[1], d[2]); U.uVigOp.value = op; }
    else if (kind === 'black') U.uBlack.value = Math.max(U.uBlack.value, op);
    else if (kind === 'flash') { const c = col(p.color); U.uFlash.value.set(c.r, c.g, c.b, Math.max(U.uFlash.value.w, op * (p.strength ?? 1))); }
    else if (kind === 'grain') U.uGrain.value.x = (p.amount ?? 0.35) * op;
    else if (kind === 'chroma') U.uChroma.value.x = (p.strength_deg ?? 0.35) * op;
    else if (kind === 'glitch') U.uGlitch.value.x = (p.amount ?? 0.6) * op;
    else if (kind === 'scanlines') U.uScan.value.set((p.strength ?? 0.4) * op, p.density ?? 400, 0, 0);
    else if (kind === 'leak') { const c = col(p.color, '#ff9a3c'); U.uLeak.value.set((p.intensity ?? 0.55) * op, p.speed ?? 0.25, (p.lon_deg ?? 40) * D2R, 0); U.uLeakC.value.set(c.r, c.g, c.b, 1); }
    else if (kind === 'flare') { const c = col(p.color, '#ffe2a8'); U.uFlare.value.set((p.intensity ?? 1) * op, (p.lon_deg ?? 35) * D2R, (p.lat_deg ?? 20) * D2R, 0); U.uFlareC.value.set(c.r, c.g, c.b, 1); }
    else if (kind === 'fog') { const c = col(p.color, '#9fb7cc'); U.uFog.value.set((p.density ?? 0.5) * op, p.height ?? 0.35, Math.sin((p.horizon_deg ?? 0) * D2R), 0); U.uFogC.value.set(c.r, c.g, c.b, 1); }
    else if (kind === 'duotone') { const a = col(p.dark, '#050505'), b = col(p.light, '#fdcc0d'); U.uDuo1.value.set(a.r, a.g, a.b, op * (p.strength ?? 1)); U.uDuo2.value.set(b.r, b.g, b.b, 1); }
    else if (kind === 'glow') U.uGlow.value.set((p.intensity ?? 0.6) * op, p.threshold ?? 0.78, 0, 0);
    else if (kind === 'mirror') U.uMirror.value.x = op > 0.5 ? (p.mode === 'quad' ? 2 : 1) : 0;
    else if (kind === 'lut' && U.uLutP) { const L = LUTS.get(p.path); if (L) { U.uLut.value = L.tex; U.uLutP.value.set(L.n, (p.strength ?? 1) * op); } }
  }
}
