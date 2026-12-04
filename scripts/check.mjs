// Revisa que el repo esté completo después de jalarlo (AI Studio, una máquina nueva).
//   npm run check   → sale con error si falta algo
// El build también lo corre y avisa, sin detenerse.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const has = (p) => fs.existsSync(path.join(ROOT, p));

export function missingFiles() {
  const need = ['vendor/three/three.module.js', 'vendor/three/jsm/loaders/GLTFLoader.js', 'vendor/draco/draco_decoder.wasm', 'vendor/mediabunny.mjs',
    'vendor/mp4-muxer.mjs', 'vendor/webm-muxer.mjs', 'vendor/fflate.js', 'vendor/tf.min.js', 'app/sgx-tokens.css', 'firebase-applet-config.json',
    'server/manual/sgx360.md', 'server/manual/fooh.md', 'server/manual/content.md', 'packs/sgx/Main_SGX_Icon.glb', 'packs/ml/depth/depth.json'];
  const miss = need.filter((p) => !has(p));
  if (has('packs/ml/depth/depth.json')) {
    const { parts } = JSON.parse(fs.readFileSync(path.join(ROOT, 'packs/ml/depth/depth.json'), 'utf8'));
    for (let i = 0; i < parts; i++) if (!has(`packs/ml/depth/depth.${i}.txt`)) miss.push(`packs/ml/depth/depth.${i}.txt`);
  }
  return miss;
}

export function report(miss) {
  if (!miss.length) return 'Repo completo: no falta ningún archivo.';
  return `FALTAN ${miss.length} ARCHIVOS que sí están en GitHub main:\n${miss.map((m) => '  - ' + m).join('\n')}\n`
    + 'No los recrees ni cambies el código para que funcione sin ellos: vuelve a jalar main de GitHub. Lee AI_STUDIO.md.';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) { const m = missingFiles(); console.log(report(m)); process.exit(m.length ? 1 : 0); }
