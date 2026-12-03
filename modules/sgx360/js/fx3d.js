// 3D visual effects beyond particles (shared by preview and export): HUD rings, holographic floor grid, light beams and
// hyperspace streaks. Each returns {obj, update(t, opacity, pxScale), billboard?, aim?}; everything is additive light.
import * as THREE from 'three';

export const FX3D_KINDS = { rings: 'Anillos HUD', grid: 'Rejilla holo', beams: 'Haces de luz', streaks: 'Hiperespacio' };
// additive light that leaves the overlay alpha untouched (so the export composite stays premultiplied-correct)
const add = (o = {}) => ({ transparent: true, depthWrite: false, depthTest: false, toneMapped: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, ...o });
function rnd(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function makeFx3d(layer) {
  const p = layer.props || {}; const kind = p.kind || 'rings'; const color = new THREE.Color(p.color || (kind === 'grid' ? '#00ddff' : kind === 'beams' ? '#fdcc0d' : '#00ddff'));
  const speed = p.speed ?? 1; const r = rnd((p.seed ?? 7) * 2654435761);
  if (kind === 'rings') {                                   // concentric HUD rings with ticks, counter-rotating (billboard at the anchor)
    const g = new THREE.Group(); const mats = [];
    const ring = (r0, r1, seg, op) => { const m = new THREE.MeshBasicMaterial(add({ color, opacity: op, side: THREE.DoubleSide })); mats.push([m, op]); const mesh = new THREE.Mesh(new THREE.RingGeometry(r0, r1, seg), m); return mesh; };
    const a = ring(0.46, 0.5, 96, 0.9), b = ring(0.36, 0.375, 96, 0.6), c = ring(0.25, 0.27, 6, 0.5);
    const ticks = new THREE.Group();
    for (let i = 0; i < 48; i++) { const m = new THREE.MeshBasicMaterial(add({ color, opacity: i % 4 ? 0.35 : 0.9 })); mats.push([m, i % 4 ? 0.35 : 0.9]); const t = new THREE.Mesh(new THREE.PlaneGeometry(0.006, i % 4 ? 0.025 : 0.05), m); const an = (i / 48) * Math.PI * 2; t.position.set(Math.cos(an) * 0.42, Math.sin(an) * 0.42, 0); t.rotation.z = an + Math.PI / 2; ticks.add(t); }
    const arcM = new THREE.MeshBasicMaterial(add({ color, opacity: 1, side: THREE.DoubleSide })); mats.push([arcM, 1]);
    const arc = new THREE.Mesh(new THREE.RingGeometry(0.52, 0.56, 48, 1, 0, Math.PI * 0.6), arcM);
    g.add(a, b, c, ticks, arc);
    return { obj: g, billboard: true, update(t, op) { ticks.rotation.z = t * 0.35 * speed; arc.rotation.z = -t * 0.8 * speed; c.rotation.z = t * 0.5 * speed; b.scale.setScalar(1 + 0.03 * Math.sin(t * 2.4 * speed)); for (const [m, o] of mats) m.opacity = o * op; } };
  }
  if (kind === 'grid') {                                    // floor grid under the viewer, fading with distance, scrolling forward
    const h = p.height ?? 1.6, size = 120;
    const mat = new THREE.ShaderMaterial({ ...add(), side: THREE.DoubleSide, uniforms: { uC: { value: color }, uT: { value: 0 }, uOp: { value: 1 }, uCell: { value: p.cell ?? 2 } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uC; uniform float uT, uOp, uCell; varying vec3 vP;
        void main(){ vec2 q = vec2(vP.x, vP.y + uT) / uCell; vec2 g = abs(fract(q - 0.5) - 0.5) / fwidth(q); float l = 1.0 - min(min(g.x, g.y), 1.0);
          float fade = exp(-length(vP.xy) * 0.045) * smoothstep(0.3, 3.0, length(vP.xy)); gl_FragColor = vec4(uC * l * fade * uOp * 0.9, 0.0); }`, extensions: { derivatives: true } });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(size, size, 1, 1), mat); plane.rotation.x = -Math.PI / 2; plane.position.y = -h;
    const g = new THREE.Group(); g.add(plane);
    if (p.ceiling) { const top = plane.clone(); top.position.y = h * 2.2; g.add(top); }
    return { obj: g, update(t, op) { mat.uniforms.uT.value = t * speed * 1.5; mat.uniforms.uOp.value = op; } };
  }
  if (kind === 'beams') {                                   // vertical light pillars around the viewer, flickering
    const n = Math.max(1, Math.min(p.count ?? 10, 64)); const g = new THREE.Group(); const items = [];
    const mat0 = new THREE.ShaderMaterial({ ...add(), side: THREE.DoubleSide, uniforms: { uC: { value: color }, uOp: { value: 1 } },
      vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 uC; uniform float uOp; varying vec2 vU; void main(){ float x = 1.0 - abs(vU.x*2.0-1.0); float y = smoothstep(0.0, 0.25, vU.y) * smoothstep(1.0, 0.55, vU.y); gl_FragColor = vec4(uC * pow(x, 2.5) * y * uOp, 0.0); }' });
    for (let i = 0; i < n; i++) {
      const m = mat0.clone(); m.uniforms.uC.value = color; const az = r() * Math.PI * 2, d = 7 + r() * 9, w = 0.25 + r() * 0.5, hh = 14 + r() * 8;
      const b = new THREE.Mesh(new THREE.PlaneGeometry(w, hh), m); b.position.set(Math.sin(az) * d, hh / 2 - 3, -Math.cos(az) * d); b.lookAt(0, b.position.y, 0);
      g.add(b); items.push([m, r() * 10, 0.6 + r() * 1.4]);
    }
    return { obj: g, update(t, op) { for (const [m, ph, f] of items) m.uniforms.uOp.value = op * (0.55 + 0.45 * Math.sin(t * f * speed * 2 + ph)); } };
  }
  // streaks: hyperspace lines flying past, around the anchor direction (aim)
  const n = Math.max(10, Math.min(p.count ?? 400, 4000)); const pos = new Float32Array(n * 6); const seeds = new Float32Array(n * 2 * 2);
  for (let i = 0; i < n; i++) { const an = r() * Math.PI * 2, rad = 0.6 + r() * 6, z = r(); for (const j of [0, 1]) { pos.set([Math.cos(an) * rad, Math.sin(an) * rad, 0], (i * 2 + j) * 3); seeds.set([z, j], (i * 2 + j) * 2); } }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('aS', new THREE.BufferAttribute(seeds, 2));
  const mat = new THREE.ShaderMaterial({ ...add(), uniforms: { uC: { value: color }, uT: { value: 0 }, uOp: { value: 1 }, uLen: { value: p.length ?? 6 } },
    vertexShader: `attribute vec2 aS; uniform float uT, uLen; varying float vA;
      void main(){ float z = fract(aS.x + uT); float zh = -40.0 + z * 46.0; float zz = aS.y > 0.5 ? zh - uLen * (0.3 + z) : zh;
        vA = smoothstep(0.0, 0.2, z) * (1.0 - smoothstep(0.85, 1.0, z)) * (aS.y > 0.5 ? 0.1 : 1.0);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, zz, 1.0); }`,
    fragmentShader: 'uniform vec3 uC; uniform float uOp; varying float vA; void main(){ gl_FragColor = vec4(uC * vA * uOp, 0.0); }' });
  const lines = new THREE.LineSegments(geo, mat); lines.frustumCulled = false;
  return { obj: lines, aim: true, update(t, op) { mat.uniforms.uT.value = t * 0.35 * speed; mat.uniforms.uOp.value = op; } };
}
