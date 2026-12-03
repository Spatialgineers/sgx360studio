/* =====================================================================
   Controles: órbita libre o caminar en tercera persona
   ===================================================================== */
const controls = new OrbitControls(camera, glCanvas);
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.minDistance = 0.25; controls.maxDistance = 80; controls.maxPolarAngle = Math.PI * 0.53;

const walk = { yaw: 0.3, pitch: 0.16, dist: 2.7, keys: new Set(), joy: [0, 0], pts: new Map(), pinch: 0 };

/** Encuadre inicial: tres cuartos, de frente al personaje. */
function frameHero() {
  const P = hero.root.position, psi = hero.root.rotation.y, hh = hero.h;
  const portrait = view.h > view.w, d = portrait ? 2.55 : 2.2;
  const lx = 0.5 * hh, lz = d * hh;
  const p = clampCam([P.x + lx * Math.cos(psi) + lz * Math.sin(psi), hh * 0.7, P.z - lx * Math.sin(psi) + lz * Math.cos(psi)]);
  camera.position.set(p[0], p[1], p[2]);
  camera.fov = 45; camera.updateProjectionMatrix();
  controls.target.set(P.x, hh * 0.52, P.z);
  controls.update();
}

function setMode(mode) {
  S.mode = mode;
  const P = hero.root.position;
  if (mode === 'walk') {
    controls.enabled = false;
    const dx = camera.position.x - P.x, dz = camera.position.z - P.z, dy = camera.position.y - hero.h * 0.62;
    const d = Math.hypot(dx, dz, dy);
    walk.yaw = Math.atan2(dx, dz);
    walk.pitch = clamp(Math.asin(clamp(dy / Math.max(d, 1e-3), -1, 1)), -0.1, 1.2);
    walk.dist = clamp(d / hero.h, 1.4, 6);
  } else {
    hero.loco = 0;
    controls.enabled = !TL.on;
    controls.target.set(P.x, hero.h * 0.52, P.z);
    controls.update();
  }
  $('stick').hidden = mode !== 'walk';
  $('emotes').hidden = mode !== 'walk';
  // La primera vez, en equipos con teclado, recuerda los controles.
  if (mode === 'walk' && !walk.told && !matchMedia('(pointer: coarse)').matches) { walk.told = true; toast('WASD para moverte, Shift para correr, Espacio para saltar y 1 a 4 para los emotes. Arrastra para girar la cámara.', 7000); }
}

function walkUpdate(dt) {
  const k = walk.keys, has = (...c) => c.some((x) => k.has(x));
  let x = (has('KeyD', 'ArrowRight') ? 1 : 0) - (has('KeyA', 'ArrowLeft') ? 1 : 0) + walk.joy[0];
  let y = (has('KeyW', 'ArrowUp') ? 1 : 0) - (has('KeyS', 'ArrowDown') ? 1 : 0) + walk.joy[1];
  const mag = Math.min(1, Math.hypot(x, y));
  const run = has('ShiftLeft', 'ShiftRight') || Math.hypot(walk.joy[0], walk.joy[1]) > 0.93;
  const P = hero.root.position;
  if (mag > 0.06) {
    const fx = -Math.sin(walk.yaw), fz = -Math.cos(walk.yaw), rx = Math.cos(walk.yaw), rz = -Math.sin(walk.yaw);
    let dx = rx * x + fx * y, dz = rz * x + fz * y;
    const n = Math.hypot(dx, dz) || 1; dx /= n; dz /= n;
    const speed = hero.h * (run ? 2.7 : 1.35) * mag;
    const p = clampToWalk(P.x + dx * speed * dt, P.z + dz * speed * dt, hero.r);
    P.x = p[0]; P.z = p[1];
    let d = Math.atan2(dx, dz) - hero.root.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    hero.root.rotation.y += d * Math.min(1, dt * 10);
    hero.loco = run ? 1 : clamp(mag, 0.2, 0.7);
  } else hero.loco = 0;
  const ty = hero.h * 0.62, d = walk.dist * hero.h, cp = Math.cos(walk.pitch);
  const want = clampCam([P.x + Math.sin(walk.yaw) * cp * d, ty + Math.sin(walk.pitch) * d, P.z + Math.cos(walk.yaw) * cp * d]);
  camera.position.lerp(new THREE.Vector3(want[0], want[1], want[2]), 1 - Math.exp(-dt * 9));
  camera.lookAt(P.x, ty, P.z);
  if (camera.fov !== 50) { camera.fov = 50; camera.updateProjectionMatrix(); }
}

/* ---------- Entradas ---------- */
const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '');
window.addEventListener('keydown', (e) => {
  if (typing(e) || S.mode !== 'walk' || TL.on) return;
  if (/^(Key[WASD]|Arrow|Shift)/.test(e.code)) { walk.keys.add(e.code); if (e.code.startsWith('Arrow')) e.preventDefault(); }
  if (e.code === 'Space') { e.preventDefault(); doEvent('clip:jump'); }
  const em = EMOTES[['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code)];
  if (em) hero.emote(em[0]);
});
window.addEventListener('keyup', (e) => walk.keys.delete(e.code));
window.addEventListener('blur', () => walk.keys.clear());

// Un dedo o el ratón gira la cámara; dos dedos acercan o alejan.
const pinchDist = () => { const [a, b] = [...walk.pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
glCanvas.addEventListener('pointerdown', (e) => {
  if (S.mode !== 'walk' || TL.on) return;
  walk.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  glCanvas.setPointerCapture(e.pointerId);
  if (walk.pts.size === 2) walk.pinch = pinchDist();
});
glCanvas.addEventListener('pointermove', (e) => {
  const d = walk.pts.get(e.pointerId);
  if (!d) return;
  if (walk.pts.size === 1) {
    walk.yaw -= (e.clientX - d.x) * 0.006;
    walk.pitch = clamp(walk.pitch + (e.clientY - d.y) * 0.005, -0.12, 1.25);
  }
  d.x = e.clientX; d.y = e.clientY;
  if (walk.pts.size === 2) {
    const now = pinchDist();
    if (walk.pinch > 0 && now > 0) walk.dist = clamp(walk.dist * (walk.pinch / now), 1.2, 7);
    walk.pinch = now;
  }
});
const endDrag = (e) => { walk.pts.delete(e.pointerId); walk.pinch = 0; };
glCanvas.addEventListener('pointerup', endDrag);
glCanvas.addEventListener('pointercancel', endDrag);
glCanvas.addEventListener('wheel', (e) => {
  if (S.mode !== 'walk' || TL.on) return;
  e.preventDefault();
  walk.dist = clamp(walk.dist * (1 + Math.sign(e.deltaY) * 0.1), 1.2, 7);
}, { passive: false });

// Joystick táctil
(() => {
  const st = $('stick'), knob = $('stick-knob');
  let pid = null;
  const move = (e) => {
    const r = st.getBoundingClientRect(), R = r.width / 2 - 14;
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy);
    if (d > R) { dx = (dx / d) * R; dy = (dy / d) * R; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    walk.joy = [dx / R, -dy / R];
  };
  const end = (e) => { if (e.pointerId !== pid) return; pid = null; walk.joy = [0, 0]; knob.style.transform = ''; };
  st.addEventListener('pointerdown', (e) => { pid = e.pointerId; st.setPointerCapture(pid); move(e); e.preventDefault(); });
  st.addEventListener('pointermove', (e) => { if (e.pointerId === pid) move(e); });
  st.addEventListener('pointerup', end);
  st.addEventListener('pointercancel', end);
})();
