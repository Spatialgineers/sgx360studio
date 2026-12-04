// Revisa que el repo esté completo después de jalarlo (AI Studio, una máquina nueva).
//   npm run check   → sale con error si falta algo
// El build también lo corre y avisa, sin detenerse.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const has = (p) => fs.existsSync(path.join(ROOT, p));

export function missingFiles() {
  const need = ['app/index.html', 'app/sgx.css', 'app/sgx-tokens.css', 'app/runtime.js', 'app/js/shell.js', 'app/js/fb.js', 'app/js/caps.js', 'app/js/delivery.js',
    'visor/index.html', 'modules/sgx360/editor.html', 'modules/sgx360/js/editor.js', 'modules/fooh/index.html', 'modules/content/src/index.tpl.html',
    'vendor/three/three.module.js', 'vendor/three/jsm/loaders/GLTFLoader.js', 'vendor/draco/draco_decoder.wasm', 'vendor/mediabunny.mjs',
    'vendor/mp4-muxer.mjs', 'vendor/webm-muxer.mjs', 'vendor/fflate.js', 'vendor/tf.min.js',
    'server.js', 'server/firebase.js', 'server/bunny.js', 'server/claude.js', 'server/manual/sgx360.md', 'server/manual/fooh.md', 'server/manual/content.md',
    'firebase-applet-config.json', 'firestore.rules', 'AI_STUDIO.md', 'packs/sgx/Main_SGX_Icon.glb', 'packs/ml/depth/depth.json'];
  const miss = need.filter((p) => !has(p));
  if (has('packs/ml/depth/depth.json')) {
    // El modelo de profundidad de FOOH viene en partes; sin todas, «Calle en 3D y luz» no funciona.
    const { parts, ext = 'txt' } = JSON.parse(fs.readFileSync(path.join(ROOT, 'packs/ml/depth/depth.json'), 'utf8'));
    for (let i = 0; i < parts; i++) if (!has(`packs/ml/depth/depth.${i}.${ext}`)) miss.push(`packs/ml/depth/depth.${i}.${ext}`);
  }
  return miss;
}

export function report(miss) {
  if (!miss.length) return 'Repo completo: no falta ningún archivo.';
  return `FALTAN ${miss.length} ARCHIVOS que sí están en GitHub main:\n${miss.map((m) => '  - ' + m).join('\n')}\n`
    + 'No los recrees ni cambies el código para que funcione sin ellos: vuelve a jalar main de GitHub. Lee AI_STUDIO.md.';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) { const m = missingFiles(); console.log(report(m)); process.exit(m.length ? 1 : 0); }
