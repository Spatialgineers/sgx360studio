/* =====================================================================
   Entornos, pantallas, props y referencias de escala
   ===================================================================== */
const envGroup = new THREE.Group(), propGroup = new THREE.Group(), refGroup = new THREE.Group();
scene.add(envGroup, propGroup, refGroup);
let ENV = null; // datos del entorno activo: zona caminable, límites de cámara, pantallas, recorrido

const M = {
  // Las piezas del entorno reflejan poco el estudio de luz, para que el fondo no compita con el personaje.
  std: (color, roughness = 0.8, metalness = 0, refl = 0.3) => new THREE.MeshStandardMaterial({ color, roughness, metalness, envMap: ENVMAP, envMapIntensity: refl }),
  glow: (color, k = 1.5) => { const m = new THREE.MeshBasicMaterial({ color }); m.color.multiplyScalar(k); return m; },
};
function addBox(g, w, hgt, d, mat, x, y, z, shadow = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, d), mat);
  m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true;
  g.add(m);
  return m;
}
function addFloor(g, w, d, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
  m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.receiveShadow = true;
  g.add(m);
  return m;
}

function gridTexture(bg, line, major) {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, 512, 512);
  x.strokeStyle = line; x.lineWidth = 2; x.globalAlpha = 0.55;
  for (let i = 0; i <= 4; i++) { const p = i * 128; x.beginPath(); x.moveTo(p, 0); x.lineTo(p, 512); x.moveTo(0, p); x.lineTo(512, p); x.stroke(); }
  x.strokeStyle = major; x.lineWidth = 3; x.globalAlpha = 0.5; x.strokeRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/* ---------- Pantallas: arte SGX por defecto, o la imagen/video que suba el usuario ---------- */
const media = { kind: 'sgx', img: null, video: null, name: '' };

function sgxScreenArt(ar) {
  const W = ar >= 1 ? 1024 : 576, H = Math.round(W / ar);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), u = Math.min(W, H) / 576;
  x.fillStyle = NAVY; x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(50,82,123,0.55)'; x.lineWidth = 1;
  for (let p = 0; p < W; p += 40 * u) { x.beginPath(); x.moveTo(p, 0); x.lineTo(p, H); x.stroke(); }
  for (let p = 0; p < H; p += 40 * u) { x.beginPath(); x.moveTo(0, p); x.lineTo(W, p); x.stroke(); }
  x.fillStyle = S.env.accent; x.fillRect(40 * u, H - 64 * u, 150 * u, 10 * u);
  x.textBaseline = 'alphabetic';
  x.font = `600 ${26 * u}px "Chakra Petch", monospace`; x.fillStyle = '#00DDFF';
  x.fillText('TU PANTALLA', 40 * u, 70 * u);
  x.font = `900 ${150 * u}px "Orbitron", monospace`; x.fillStyle = S.env.accent;
  x.fillText('SGX', 36 * u, H / 2 + 54 * u);
  x.font = `400 ${22 * u}px "Share Tech Mono", monospace`; x.fillStyle = 'rgba(255,255,255,0.6)';
  x.fillText('IMAGEN O VIDEO // ESCENA', 40 * u, H - 86 * u);
  return c;
}

const eq = { c: document.createElement('canvas'), tex: null };
eq.c.width = 384; eq.c.height = 176;
function drawEq(t) {
  const x = eq.c.getContext('2d'), W = 384, H = 176, n = 24, B = 60 / S.bpm;
  x.fillStyle = '#04060b'; x.fillRect(0, 0, W, H);
  const beat = Math.exp(-((t % B) / B) * 4);
  for (let i = 0; i < n; i++) {
    const v = 0.18 + 0.5 * Math.abs(Math.sin(t * 2.1 + i * 0.9) * Math.sin(t * 1.3 + i * 0.37)) + 0.3 * beat * Math.abs(Math.sin(i * 1.7));
    const bh = Math.min(1, v) * (H - 24);
    x.fillStyle = i % 2 ? S.env.accent : accent2();
    x.fillRect(8 + i * ((W - 16) / n), H - 12 - bh, (W - 16) / n - 4, bh);
  }
  if (eq.tex) eq.tex.needsUpdate = true;
}

function screenTexture(scr) {
  const ar = scr.w / scr.h;
  let tex, mar = ar;
  if (media.kind === 'video' && media.video) { tex = new THREE.VideoTexture(media.video); mar = media.video.videoWidth / Math.max(1, media.video.videoHeight); }
  else if (media.kind === 'image' && media.img) { tex = new THREE.Texture(media.img); tex.needsUpdate = true; mar = media.img.width / Math.max(1, media.img.height); }
  else if (scr.led) { tex = eq.tex = new THREE.CanvasTexture(eq.c); mar = 384 / 176; }
  else tex = new THREE.CanvasTexture(sgxScreenArt(ar));
  tex.colorSpace = THREE.SRGBColorSpace;
  // Encaje tipo "cover": llena la pantalla y recorta lo que sobra.
  if (mar > ar) { tex.repeat.set(ar / mar, 1); tex.offset.set((1 - ar / mar) / 2, 0); }
  else { tex.repeat.set(1, mar / ar); tex.offset.set(0, (1 - mar / ar) / 2); }
  return tex;
}

function addScreen(g, list, w, hgt, x, y, z, ry = 0, opts = {}) {
  const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.12, hgt + 0.12, 0.06), M.std(opts.frame || '#0a0d13', 0.5, 0.4));
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, hgt), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  m.position.z = 0.035;
  const holder = new THREE.Group();
  holder.add(frame, m); holder.position.set(x, y, z); holder.rotation.y = ry;
  m.userData.scr = { w, h: hgt, led: !!opts.led };
  g.add(holder); list.push(m);
  return m;
}

function applyScreens() {
  if (!ENV) return;
  eq.tex = null;
  for (const m of ENV.screens) {
    m.material.map?.dispose();
    m.material.map = screenTexture(m.userData.scr);
    m.material.needsUpdate = true;
  }
}

async function setScreenFile(file) {
  if (media.video) { media.video.pause(); URL.revokeObjectURL(media.video.src); media.video = null; }
  if (!file) { media.kind = 'sgx'; media.name = ''; applyScreens(); return; }
  const url = URL.createObjectURL(file);
  if (file.type.startsWith('video/')) {
    const v = document.createElement('video');
    v.src = url; v.muted = true; v.loop = true; v.playsInline = true;
    await v.play();
    media.kind = 'video'; media.video = v;
  } else {
    const img = new Image();
    img.src = url;
    await img.decode();
    media.kind = 'image'; media.img = img;
  }
  media.name = file.name;
  applyScreens();
}

/* ---------- Entornos ---------- */
function buildEstudio(g) {
  const A = S.env.accent, W = 14, D = 12, H = 5, scr = [];
  const ft = gridTexture('#080b12', '#32527B', A); ft.repeat.set(W / 2, 11);
  addFloor(g, W, 22, new THREE.MeshStandardMaterial({ map: ft, roughness: 0.45, metalness: 0.2, envMap: ENVMAP, envMapIntensity: 0.22 }), 0, 0, 5);
  const wall = M.std('#0b111c', 0.85, 0.1);
  addBox(g, W + 0.4, H, 0.2, wall, 0, H / 2, -D / 2 - 0.1);
  addBox(g, 0.2, H, D, wall, -W / 2 - 0.1, H / 2, 0);
  addBox(g, 0.2, H, D, wall, W / 2 + 0.1, H / 2, 0);
  const trim = M.glow(A, 6), trim2 = M.glow(accent2(), 6);
  for (const y of [0.06, H - 0.3]) {
    addBox(g, W, 0.05, 0.05, trim, 0, y, -D / 2 + 0.03, false);
    addBox(g, 0.05, 0.05, D, trim, -W / 2 + 0.03, y, 0, false);
    addBox(g, 0.05, 0.05, D, trim, W / 2 - 0.03, y, 0, false);
  }
  for (const x of [-W / 2 + 0.03, W / 2 - 0.03]) addBox(g, 0.05, H, 0.05, trim2, x, H / 2, -D / 2 + 0.03, false);
  const beam = M.std('#11161f', 0.7, 0.3), bar = M.glow('#dfe9ff', 5);
  for (const z of [-3.5, 0, 3.5]) { addBox(g, W, 0.18, 0.3, beam, 0, H - 0.09, z, false); addBox(g, 5.5, 0.04, 0.16, bar, 0, H - 0.2, z, false); }
  const hex = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.6, 0.06, 6), M.std('#101722', 0.5, 0.4));
  hex.position.set(0, 0.03, 0.6); hex.receiveShadow = true; g.add(hex);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.52, 0.02, 8, 6), trim);
  ring.rotation.set(Math.PI / 2, 0, Math.PI / 6); ring.position.set(0, 0.07, 0.6); g.add(ring);
  for (const x of [-3.4, 0, 3.4]) addScreen(g, scr, 2.7, 1.52, x, 2.55, -D / 2 + 0.04);
  addScreen(g, scr, 1.5, 2.67, -W / 2 + 0.04, 2.2, -1.2, Math.PI / 2);
  addScreen(g, scr, 2.7, 1.52, W / 2 - 0.04, 2.4, -1.2, -Math.PI / 2);
  for (const x of [-5.6, 5.6]) {
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 0.5, 6), M.std('#101722', 0.5, 0.4));
    ped.position.set(x, 0.25, -4.6); ped.castShadow = ped.receiveShadow = true; g.add(ped);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.42, 2.4, 6, 1, true), new THREE.MeshBasicMaterial({ color: accent2(), transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    cone.rotation.x = Math.PI; cone.position.set(x, 1.7, -4.6); g.add(cone);
  }
  const p1 = new THREE.PointLight(A, 16, 14, 1.8); p1.position.set(0, 3.6, -4.4); g.add(p1);
  const p2 = new THREE.PointLight(accent2(), 9, 12, 1.8); p2.position.set(-5.5, 2.6, 2); g.add(p2);
  return {
    bg: NAVY, fog: 0.018, screens: scr, spawn: [0, 0.6],
    walk: { x0: -6.4, x1: 6.4, z0: -5.4, z1: 5.6 }, cam: { x0: -6.6, x1: 6.6, y0: 0.12, y1: 4.55, z0: -5.6, z1: 14 },
    tour: [[-5.5, 2.6, 9, 0, 1.3, 0], [5.2, 1.6, 4.5, -1, 1.5, -3], [3, 1.3, -2.5, -4, 1.6, -4], [-4.5, 1.5, -1, 3, 1.6, -5], [0, 1.4, 5.5, 0, 1.1, 0]],
  };
}

function buildCiclorama(g) {
  const col = new THREE.Color(S.env.bg), flat = S.env.flat;
  const mat = flat ? new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, toneMapped: false }) : new THREE.MeshStandardMaterial({ color: col, roughness: 0.96, metalness: 0, side: THREE.DoubleSide });
  // Perfil del ciclorama: piso, curva de 3 m de radio y pared.
  const prof = [[0, 16], [0, -5]];
  for (let i = 1; i <= 14; i++) { const a = -Math.PI / 2 - (i / 14) * (Math.PI / 2); prof.push([3 + 3 * Math.sin(a), -5 + 3 * Math.cos(a)]); }
  prof.push([16, -8]);
  const pos = [], idx = [], X = 26;
  prof.forEach(([y, z], i) => { pos.push(-X, y, z, X, y, z); if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  const cyc = new THREE.Mesh(geo, mat); cyc.receiveShadow = !flat; g.add(cyc);
  return {
    bg: S.env.bg, fog: 0, screens: [], spawn: [0, 0], bloomT: 6,
    walk: { x0: -8, x1: 8, z0: -3.5, z1: 8 }, cam: { x0: -20, x1: 20, y0: 0.1, y1: 12, z0: -6.5, z1: 22 },
    tour: [[-4, 1.4, 6, 0, 1, 0], [4, 1.2, 5, 0, 1, 0], [0, 2.6, 7, 0, 0.9, 0]],
  };
}

function buildEscenario(g) {
  const A = S.env.accent, scr = [], cones = [];
  addFloor(g, 80, 80, M.std('#06080c', 0.9), 0, -0.6, 10);
  addBox(g, 11, 0.6, 7, M.std('#0d1118', 0.45, 0.35), 0, -0.3, 0);
  addBox(g, 11, 0.06, 0.04, M.glow(A, 6), 0, -0.05, 3.52, false);
  addBox(g, 10, 4.8, 0.25, M.std('#0a0d13', 0.6, 0.3), 0, 2.5, -3.5);
  addScreen(g, scr, 9.6, 4.4, 0, 2.5, -3.34, 0, { led: true });
  const tm = M.std('#1a1f29', 0.5, 0.7);
  for (const z of [1.8, -2.4]) addBox(g, 12.3, 0.16, 0.16, tm, 0, 5.7, z, false);
  for (const x of [-6.1, 6.1]) { addBox(g, 0.16, 6.3, 0.16, tm, x, 2.55, 1.8, false); addBox(g, 0.16, 0.16, 4.2, tm, x, 5.7, -0.3, false); }
  for (let i = 0; i < 6; i++) {
    const x = -5 + i * 2, col = i % 2 ? A : accent2();
    addBox(g, 0.3, 0.34, 0.3, tm, x, 5.45, 1.8, false);
    const geo = new THREE.ConeGeometry(0.95, 5.8, 20, 1, true); geo.translate(0, -2.9, 0);
    const cone = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.045, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    cone.position.set(x, 5.35, 1.8); g.add(cone); cones.push(cone);
  }
  const s1 = new THREE.SpotLight(A, 32, 16, 0.5, 0.6, 1.2); s1.position.set(-4, 5.4, 2); s1.target.position.set(0, 0.8, 0);
  const s2 = new THREE.SpotLight(accent2(), 24, 16, 0.5, 0.6, 1.2); s2.position.set(4, 5.4, 2); s2.target.position.set(0, 0.8, 0);
  g.add(s1, s1.target, s2, s2.target);
  for (const x of [-6.6, 6.6]) addBox(g, 1.1, 2.6, 1.0, M.std('#0b0d11', 0.7, 0.2), x, 0.7, 2.6);
  return {
    bg: '#030407', fog: 0.03, fogColor: '#070a12', screens: scr, spawn: [0, 0.4],
    walk: { x0: -5, x1: 5, z0: -2.8, z1: 3.1 }, cam: { x0: -10, x1: 10, y0: -0.3, y1: 6.4, z0: -3, z1: 17 },
    tour: [[-7, 1.2, 9, 0, 1.6, 0], [0, 3.5, 10, 0, 1.5, -1], [6, 0.6, 6, -1, 1.8, -1], [2.5, 1.4, 3.2, -2, 1.4, -3]],
    update(t) {
      cones.forEach((c, i) => { c.rotation.z = Math.sin(t * 0.8 + i) * 0.22; c.rotation.x = Math.cos(t * 0.6 + i * 1.7) * 0.15 + 0.1; });
      if (eq.tex) drawEq(t);
    },
  };
}

function buildReticula(g) {
  const uni = { uA: { value: new THREE.Color(S.env.accent) }, uB: { value: new THREE.Color('#32527B') }, uT: { value: 0 } };
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(700, 700), new THREE.ShaderMaterial({
    uniforms: uni,
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 uA; uniform vec3 uB; uniform float uT; varying vec3 vW;
      float grid(vec2 p, float s){ vec2 q = p / s; vec2 g = abs(fract(q - 0.5) - 0.5) / fwidth(q); return 1.0 - min(min(g.x, g.y), 1.0); }
      void main(){
        float d = length(vW.xz), fade = exp(-d * 0.045);
        float pulse = 0.5 + 0.5 * sin(d * 0.9 - uT * 1.6);
        vec3 col = vec3(0.004, 0.006, 0.012) + uB * grid(vW.xz, 1.0) * 0.5 * fade + uA * grid(vW.xz, 5.0) * (0.35 + 0.65 * pulse) * fade;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  floor.rotation.x = -Math.PI / 2; g.add(floor);
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.5 }));
  sh.rotation.x = -Math.PI / 2; sh.position.y = 0.004; sh.receiveShadow = true; g.add(sh);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), new THREE.ShaderMaterial({
    uniforms: uni, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uA; uniform vec3 uB; varying vec3 vP;
      void main(){
        float y = normalize(vP).y;
        vec3 col = mix(uB * 0.5 + uA * 0.1, vec3(0.002, 0.004, 0.01), smoothstep(-0.02, 0.5, y));
        col += uA * 0.22 * exp(-abs(y) * 26.0);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  g.add(dome);
  PILLARS.forEach(([, col], i) => {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    addBox(g, 0.14, 9, 0.14, M.glow(col, 5), Math.sin(a) * 11, 4.5, Math.cos(a) * 11, false);
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(10.92, 11, 96), M.glow(S.env.accent, 6));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.012; g.add(ring);
  return {
    bg: '#020308', fog: 0, screens: [], spawn: [0, 0], walk: { r: 10 },
    cam: { x0: -70, x1: 70, y0: 0.12, y1: 40, z0: -70, z1: 70 },
    tour: [[0, 1.2, 9, 0, 1.2, 0], [8, 3, 6, 0, 1, 0], [9, 1, -4, 0, 1.4, 0], [-6, 5, -8, 0, 1, 0], [-8, 1.4, 5, 0, 1.1, 0]],
    update(t) { uni.uT.value = t; },
  };
}

function buildGaleria(g) {
  const A = S.env.accent, W = 12, D = 10, H = 4.6, scr = [];
  addFloor(g, W + 0.4, 19, M.std('#cfc9bf', 0.55, 0), 0, 0, 4.5);
  const wall = M.std('#f2efe9', 0.95), base = M.std('#2a2a2a', 0.7);
  addBox(g, W + 0.4, H, 0.2, wall, 0, H / 2, -D / 2 - 0.1);
  addBox(g, 0.2, H, D, wall, -W / 2 - 0.1, H / 2, 0);
  addBox(g, 0.2, H, D, wall, W / 2 + 0.1, H / 2, 0);
  addBox(g, W, 0.12, 0.03, base, 0, 0.06, -D / 2 + 0.02, false);
  addBox(g, 0.03, 0.12, D, base, -W / 2 + 0.02, 0.06, 0, false);
  addBox(g, 0.03, 0.12, D, base, W / 2 - 0.02, 0.06, 0, false);
  addBox(g, W + 0.4, 0.2, D, M.std('#f7f5f0', 1), 0, H + 0.1, 0, false);
  addBox(g, 6, 0.04, 3, M.glow('#ffffff', 1.25), 0, H - 0.03, 0, false);
  addBox(g, W, 0.03, 0.02, M.glow(A, 1.0), 0, 3.7, -D / 2 + 0.02, false);
  addScreen(g, scr, 2.4, 1.35, -2.5, 2.1, -D / 2 + 0.04, 0, { frame: '#111111' });
  addScreen(g, scr, 2.4, 1.35, 2.5, 2.1, -D / 2 + 0.04, 0, { frame: '#111111' });
  addScreen(g, scr, 1.35, 2.4, -W / 2 + 0.04, 2.0, 0, Math.PI / 2, { frame: '#111111' });
  addBox(g, 2.2, 0.42, 0.6, M.std('#3b3b3b', 0.6), 3.7, 0.21, 2.4);
  const p = new THREE.PointLight('#fff4e0', 22, 16, 1.6); p.position.set(0, H - 0.5, 0); g.add(p);
  return {
    bg: '#ebe8e1', fog: 0, screens: scr, spawn: [0, 0.3], bloomT: 6,
    walk: { x0: -5.4, x1: 5.4, z0: -4.4, z1: 4.6 }, cam: { x0: -5.7, x1: 5.7, y0: 0.12, y1: 4.2, z0: -4.7, z1: 13 },
    tour: [[-4, 1.6, 8, 0, 1.3, 0], [4.5, 1.5, 3.5, -2.4, 1.9, -5], [2, 1.4, -1, -5.9, 2, 0], [0, 1.5, 5, 0, 1.2, 0]],
  };
}

const ENVS = {
  estudio: { label: 'Tu Estudio', build: buildEstudio },
  ciclorama: { label: 'Ciclorama', build: buildCiclorama },
  escenario: { label: 'Escenario', build: buildEscenario },
  reticula: { label: 'Retícula', build: buildReticula },
  galeria: { label: 'Galería', build: buildGaleria },
};

function disposeTree(root) {
  root.traverse((o) => {
    o.geometry?.dispose();
    for (const m of asMats(o.material || [])) { m.map?.dispose(); m.dispose(); }
  });
  root.clear();
}

function clampToWalk(x, z, r = 0) {
  const w = ENV?.walk;
  if (!w) return [x, z];
  if (w.r) { const d = Math.hypot(x, z), m = w.r - r; return d > m ? [(x / d) * m, (z / d) * m] : [x, z]; }
  return [clamp(x, w.x0 + r, w.x1 - r), clamp(z, w.z0 + r, w.z1 - r)];
}
function clampCam(p) {
  const c = ENV?.cam;
  if (c) { p[0] = clamp(p[0], c.x0, c.x1); p[1] = clamp(p[1], c.y0, c.y1); p[2] = clamp(p[2], c.z0, c.z1); }
  return p;
}
/** Si la cámara cae fuera del entorno, se acerca al sujeto por la misma línea de visión en vez de pegarse a la pared. */
function clampCamToward(p, t) {
  const c = ENV?.cam;
  if (!c) return p;
  const lim = [[c.x0, c.x1], [c.y0, c.y1], [c.z0, c.z1]];
  let s = 1;
  for (let i = 0; i < 3; i++) {
    const d = p[i] - t[i];
    if (p[i] > lim[i][1] && d > 1e-6) s = Math.min(s, (lim[i][1] - t[i]) / d);
    if (p[i] < lim[i][0] && d < -1e-6) s = Math.min(s, (lim[i][0] - t[i]) / d);
  }
  s = clamp(s, 0.3, 1);
  return clampCam([t[0] + (p[0] - t[0]) * s, t[1] + (p[1] - t[1]) * s, t[2] + (p[2] - t[2]) * s]);
}

/** Construye el entorno activo. Con `respawn`, lleva al personaje al punto de inicio. */
function setEnv(id = S.env.id, respawn = false) {
  S.env.id = ENVS[id] ? id : 'estudio';
  eq.tex = null;
  disposeTree(envGroup);
  const g = new THREE.Group();
  ENV = ENVS[S.env.id].build(g);
  envGroup.add(g);
  scene.background = new THREE.Color(ENV.bg);
  scene.fog = ENV.fog ? new THREE.FogExp2(ENV.fogColor || ENV.bg, ENV.fog * S.env.fog * 2) : null;
  bloomThreshold = ENV.bloomT ?? 3;
  applyScreens();
  syncTone();
  if (respawn) { hero.root.position.set(ENV.spawn[0], 0, ENV.spawn[1]); hero.root.rotation.y = rad(S.char.yaw); }
  else { const p = clampToWalk(hero.root.position.x, hero.root.position.z, hero.r); hero.root.position.set(p[0], 0, p[1]); }
  layoutClones();
  rebuildProps();
}

/* ---------- Props ---------- */
const PROP_LIB = [
  { key: 'sgx-icon', label: 'Ícono SGX', file: '/packs/sgx/Main_SGX_Icon.glb', size: 1.1, y: 0.9, spin: 0.5 },
  { key: 'bola', label: 'High Vibes Ball', file: 'bola.glb', size: 0.48 },
  { key: 'dron', label: 'Apex Drone', file: 'dron.glb', size: 0.7, y: 1.7, hover: 0.08 },
  { key: 'wrench', label: 'High Wrench', file: 'wrench.glb', size: 0.8, y: 0.02 },
  { key: 'pilar-story', label: 'Pilar Story', file: '/packs/sgx/Story_opt.glb', size: 1.5, spin: 0.25 },
  { key: 'pilar-showcase', label: 'Pilar Showcase', file: '/packs/sgx/Showcase_opt.glb', size: 1.5, spin: 0.25 },
  { key: 'pilar-spark', label: 'Pilar Spark', file: '/packs/sgx/Spark_Opt.glb', size: 1.5, spin: 0.25 },
  { key: 'pilar-stage', label: 'Pilar Stage', file: '/packs/sgx/Stage_opt.glb', size: 1.5, spin: 0.25 },
  { key: 'pilar-system', label: 'Pilar System', file: '/packs/sgx/System_opt.glb', size: 1.5, spin: 0.25 },
  { key: 'pilar-synthesize', label: 'Pilar Synthesize', file: '/packs/sgx/Synthesize_opt.glb', size: 1.5, spin: 0.25 },
  { key: 'gremio', label: 'SGX Guild', file: 'gremio.glb', size: 1.1, y: 0.9, spin: 0.4 },
  { key: 'pedestal', label: 'Pedestal', prim: 'cyl' },
  { key: 'cubo', label: 'Cubo', prim: 'box' },
  { key: 'esfera', label: 'Esfera cromo', prim: 'sphere' },
];
const propTpl = new Map(); // key -> Promise<Object3D> ya normalizado (base en y=0)
const userProps = new Map(); // key -> { label }

function normalizeProp(obj, size) {
  stripHelpers(obj);
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj), sz = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const maxd = Math.max(sz.x, sz.y, sz.z, 1e-4);
  const k = size ? size / maxd : maxd > 6 || maxd < 0.05 ? 1 / maxd : 1;
  const holder = new THREE.Group();
  obj.scale.multiplyScalar(k);
  obj.position.sub(new THREE.Vector3(c.x, box.min.y, c.z).multiplyScalar(k));
  holder.add(obj);
  holder.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return holder;
}

function propTemplate(key) {
  if (propTpl.has(key)) return propTpl.get(key);
  const lib = PROP_LIB.find((p) => p.key === key);
  if (!lib) return Promise.resolve(null);
  let pr;
  if (lib.prim) {
    const geo = lib.prim === 'box' ? new THREE.BoxGeometry(0.6, 0.6, 0.6) : lib.prim === 'cyl' ? new THREE.CylinderGeometry(0.5, 0.56, 0.45, 6) : new THREE.SphereGeometry(0.35, 32, 20);
    const mat = lib.prim === 'sphere' ? M.std('#ffffff', 0.08, 1, 1.4) : M.std('#141b27', 0.5, 0.4, 0.6);
    pr = Promise.resolve(normalizeProp(new THREE.Mesh(geo, mat), 0));
  } else {
    pr = fetch(assetUrl(lib.file)).then((r) => { if (!r.ok) throw new Error(lib.file); return r.arrayBuffer(); })
      .then((b) => gltfLoader.parseAsync(b, '')).then((gltf) => normalizeProp(gltf.scene, lib.size));
  }
  propTpl.set(key, pr);
  return pr;
}

let propBuild = 0;
async function rebuildProps() {
  const run = ++propBuild;
  const made = [];
  for (const p of S.props) {
    let tpl = null;
    try { tpl = await propTemplate(p.key); } catch { toast(`No se pudo cargar el prop ${p.name}.`); }
    if (!tpl) continue;
    const o = tpl.clone(true);
    const lib = PROP_LIB.find((l) => l.key === p.key) || {};
    o.userData = { p, lib, baseY: (lib.y || 0) + (p.y || 0) };
    made.push(o);
  }
  if (run !== propBuild) return;
  propGroup.clear();
  for (const o of made) { propGroup.add(o); placeProp(o); }
}
function placeProp(o) {
  const { p, baseY } = o.userData;
  o.position.set(p.x, baseY, p.z); o.rotation.y = rad(p.ry); o.scale.setScalar(p.s);
}
function addProp(key, label) {
  const n = S.props.length, psi = hero.root.rotation.y, P = hero.root.position;
  const lx = (n % 2 ? -1 : 1) * (hero.r + 1.3 + Math.floor(n / 2) * 1.1), lz = -0.3;
  const [x, z] = clampToWalk(P.x + lx * Math.cos(psi) + lz * Math.sin(psi), P.z - lx * Math.sin(psi) + lz * Math.cos(psi), 0.3);
  S.props.push({ uid: Date.now().toString(36) + n, key, name: label, x: +x.toFixed(2), z: +z.toFixed(2), y: 0, ry: 0, s: 1 });
  return rebuildProps();
}
async function addUserProp(file) {
  const buf = await file.arrayBuffer();
  const gltf = await gltfLoader.parseAsync(buf, '');
  const key = 'user:' + Date.now().toString(36);
  propTpl.set(key, Promise.resolve(normalizeProp(gltf.scene, 0)));
  const label = file.name.replace(/\.glb$/i, '').slice(0, 28);
  userProps.set(key, { label });
  // El GLB se guarda en el proyecto para que el prop vuelva al abrirlo en otro equipo.
  if (CLOUD.files) CLOUD.files.upload(file, { type: 'model/gltf-binary' }).then((up) => { userProps.get(key).id = up.id; dirty(); }).catch(() => toast(`El prop ${label} no se pudo guardar en el proyecto: vuelve a subirlo la próxima vez.`));
  return addProp(key, label);
}
/** Props subidos que ya viven en el proyecto: se bajan cuando la escena los pide. */
function restoreUserProps(list) {
  for (const u of Array.isArray(list) ? list : []) {
    if (!u || typeof u.key !== 'string' || !u.key.startsWith('user:') || !/^[\w-]{6,80}$/.test(u.id || '') || userProps.has(u.key)) continue;
    userProps.set(u.key, { label: String(u.label || 'Prop').slice(0, 28), id: u.id });
    let pr = null;
    propTpl.set(u.key, { then: (ok, no) => (pr ||= fetch('/_blob/' + u.id).then((r) => { if (!r.ok) throw new Error(u.label); return r.arrayBuffer(); }).then((b) => gltfLoader.parseAsync(b, '')).then((g) => normalizeProp(g.scene, 0))).then(ok, no) });
  }
}
function updateProps(t) {
  for (const o of propGroup.children) {
    const { lib, baseY, p } = o.userData;
    if (lib.spin) o.rotation.y = rad(p.ry) + t * lib.spin;
    if (lib.hover) o.position.y = baseY + Math.sin(t * 1.8) * lib.hover;
  }
}

/* ---------- Referencias de escala ---------- */
function labelSprite(text, color = '#00DDFF') {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const x = c.getContext('2d');
  x.font = '400 40px "Share Tech Mono", monospace'; x.fillStyle = color; x.textBaseline = 'middle';
  x.fillText(text, 6, 34);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  s.scale.set(0.64, 0.16, 1);
  return s;
}
function buildRefs() {
  disposeTree(refGroup);
  if (!S.char.ref) return;
  const cy = new THREE.MeshBasicMaterial({ color: 0x00ddff, wireframe: true, transparent: true, opacity: 0.45 });
  const man = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.21, 1.1, 4, 12), cy); body.position.y = 0.76;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), cy); head.position.y = 1.66;
  const tag = labelSprite('1.80 m'); tag.position.set(0.1, 1.98, 0);
  man.add(body, head, tag); man.position.x = hero.r + 0.6;
  const top = Math.ceil(Math.max(2, hero.h + 0.3) * 2) / 2;
  const line = new THREE.LineBasicMaterial({ color: 0x00ddff }), pts = [0, 0, 0, 0, top, 0];
  for (let y = 0; y <= top + 1e-6; y += 0.25) { const w = y % 1 < 1e-6 ? 0.22 : y % 0.5 < 1e-6 ? 0.14 : 0.07; pts.push(0, y, 0, w, y, 0); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const ruler = new THREE.Group();
  ruler.add(new THREE.LineSegments(geo, line));
  for (let y = 0.5; y <= top + 1e-6; y += 0.5) { const s = labelSprite(`${y.toFixed(1)} m`); s.position.set(0.58, y, 0); ruler.add(s); }
  const mark = new THREE.Mesh(new THREE.BoxGeometry(hero.r * 2 + 0.5, 0.012, 0.012), new THREE.MeshBasicMaterial({ color: 0xfdcc0d }));
  mark.position.set(hero.r + 0.25, hero.h, 0);
  const mtag = labelSprite(`${hero.h.toFixed(2)} m`, '#FDCC0D'); mtag.position.set(hero.r * 2 + 0.9, hero.h + 0.1, 0);
  ruler.add(mark, mtag); ruler.position.x = -hero.r - 0.3;
  refGroup.add(man, ruler);
}
