/* =====================================================================
   Motor: renderer, cámara, luces, post-proceso y tamaño del lienzo
   ===================================================================== */
S.lite = SOFT;
const glCanvas = $('gl'), hudCanvas = $('hud'), frameEl = $('frame'), stageEl = $('stage');
const hudCtx = hudCanvas.getContext('2d');

const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: !SOFT, alpha: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 9 / 16, 0.05, 400);
camera.position.set(0.8, 1.2, 4.5);

const pmrem = new THREE.PMREMGenerator(renderer);
const ENVMAP = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environment = ENVMAP;

// Luces: siguen al personaje para que la sombra salga nítida en cualquier punto del entorno.
const hemi = new THREE.HemisphereLight(0xffffff, 0x1a2230, 0.55);
const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.bias = -0.0004;
keyLight.shadow.normalBias = 0.03;
const fillLight = new THREE.DirectionalLight(0xb9d4ff, 0.7);
const rimLight = new THREE.DirectionalLight(0xffffff, 1.4);
scene.add(hemi, keyLight, keyLight.target, fillLight, fillLight.target, rimLight, rimLight.target);

const RIGS = {
  estudio: { label: 'Estudio', hemi: 0.55, key: [2.4, '#ffffff'], fill: [0.7, '#b9d4ff'], rim: [1.4, '#ffffff'], exp: 1.1, env: 1.0 },
  neon: { label: 'Neón', hemi: 0.22, key: [1.1, '#ffffff'], fill: [1.8, 'accent'], rim: [2.8, 'accent2'], exp: 1.15, env: 0.45 },
  contraluz: { label: 'Contraluz', hemi: 0.16, key: [0.45, '#ffffff'], fill: [0.2, '#8fb4ff'], rim: [4.6, 'accent'], exp: 1.1, env: 0.3 },
  dramatico: { label: 'Dramático', hemi: 0.1, key: [3.6, '#ffe2bd'], fill: [0.06, '#6f8fff'], rim: [1.3, 'accent'], exp: 1.0, env: 0.25 },
  suave: { label: 'Suave', hemi: 1.0, key: [1.3, '#ffffff'], fill: [1.0, '#ffffff'], rim: [0.5, '#ffffff'], exp: 1.15, env: 1.2 },
};

function accent2() {
  // Segundo acento de marca: cian, o amarillo si el acento ya es cian.
  return S.env.accent.toUpperCase() === '#00DDFF' ? '#FDCC0D' : '#00DDFF';
}
function rigColor(c) { return new THREE.Color(c === 'accent' ? S.env.accent : c === 'accent2' ? accent2() : c); }

let lookExposure = 1;
function applyRig() {
  const r = RIGS[S.env.rig] || RIGS.estudio, k = S.env.lightInt;
  hemi.intensity = r.hemi * k;
  keyLight.intensity = r.key[0] * k; keyLight.color.copy(rigColor(r.key[1]));
  fillLight.intensity = r.fill[0] * k; fillLight.color.copy(rigColor(r.fill[1]));
  rimLight.intensity = r.rim[0] * k; rimLight.color.copy(rigColor(r.rim[1]));
  scene.environmentIntensity = r.env * (0.5 + 0.5 * k);
  renderer.toneMappingExposure = r.exp * lookExposure;
  keyLight.castShadow = !S.lite && !(S.env.id === 'ciclorama' && S.env.flat);
}

/** Coloca las luces alrededor de un punto (el personaje). `hgt` escala el volumen de sombra. */
function aimLights(p, hgt) {
  const az = rad(S.env.lightAz), d = Math.max(6, hgt * 5);
  keyLight.position.set(p.x + Math.sin(az) * d, p.y + d * 1.15, p.z + Math.cos(az) * d);
  keyLight.target.position.set(p.x, p.y + hgt * 0.45, p.z);
  fillLight.position.set(p.x - Math.sin(az + 0.9) * d, p.y + d * 0.5, p.z + Math.cos(az + 0.9) * d);
  fillLight.target.position.copy(keyLight.target.position);
  rimLight.position.set(p.x - Math.sin(az) * d * 0.8, p.y + d * 0.9, p.z - Math.cos(az) * d);
  rimLight.target.position.copy(keyLight.target.position);
  const sc = keyLight.shadow.camera, half = Math.max(5, hgt * 3.4);
  if (sc.right !== half) {
    sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half; sc.near = 0.5; sc.far = d * 4;
    sc.updateProjectionMatrix();
  }
}

/* ---------- Post-proceso ---------- */
let composer = null, bloomPass = null;
function buildComposer(w, hgt) {
  const rt = new THREE.WebGLRenderTarget(w, hgt, { type: THREE.HalfFloatType, samples: SOFT ? 0 : 4 });
  composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  bloomPass = new UnrealBloomPass(new THREE.Vector2(w, hgt), 0.25, 0.15, 3);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());
}

const view = { w: 2, h: 2, exporting: false, alpha: false };
let bloomThreshold = 3;

function renderFrame() {
  // El chroma plano va directo, sin post-proceso, para que el color del fondo salga exacto.
  const chroma = S.env.id === 'ciclorama' && S.env.flat;
  const bloom = S.lite || view.alpha || chroma ? 0 : S.env.bloom;
  if (bloom > 0.01 && composer) {
    bloomPass.strength = bloom;
    bloomPass.threshold = bloomThreshold;
    composer.render();
  } else {
    renderer.render(scene, camera);
  }
}

function setRenderSize(w, hgt) {
  w = Math.max(2, Math.round(w)); hgt = Math.max(2, Math.round(hgt));
  if (w === view.w && hgt === view.h) return;
  view.w = w; view.h = hgt;
  renderer.setPixelRatio(1);
  renderer.setSize(w, hgt, false);
  if (!composer) buildComposer(w, hgt); else composer.setSize(w, hgt);
  camera.aspect = w / hgt;
  camera.updateProjectionMatrix();
  hudCanvas.width = w; hudCanvas.height = hgt;
  $('ro-size').textContent = `${w}×${hgt}`;
}

/** Ajusta el marco al formato elegido dentro del espacio disponible. */
function layoutFrame() {
  const f = FORMATS[S.format], cs = getComputedStyle(stageEl);
  const availW = stageEl.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const availH = stageEl.clientHeight;
  if (availW < 10 || availH < 10) return;
  let w = availW, hgt = (w * f.h) / f.w;
  if (hgt > availH) { hgt = availH; w = (hgt * f.w) / f.h; }
  frameEl.style.width = `${Math.floor(w)}px`;
  frameEl.style.height = `${Math.floor(hgt)}px`;
  if (view.exporting) return;
  const pr = S.lite ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  setRenderSize(w * pr, hgt * pr);
}
new ResizeObserver(layoutFrame).observe(stageEl);
