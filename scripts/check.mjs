// Verifica que el repo esté completo (app/, modules/, visor/, vendor/, packs/ y servidor).
// Se usa como módulo desde scripts/build.mjs y directamente con `npm run check`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const REQUIRED = [
  'app/index.html',
  'app/sgx.css',
  'app/sgx-tokens.css',
  'app/runtime.js',
  'app/js/shell.js',
  'app/js/fb.js',
  'app/js/caps.js',
  'app/js/delivery.js',
  'visor/index.html',
  'modules/sgx360/editor.html',
  'modules/sgx360/js/editor.js',
  'modules/fooh/index.html',
  'modules/content/src/index.tpl.html',
  'vendor/three/three.module.js',
  'vendor/mediabunny.mjs',
  'vendor/draco/draco_decoder.wasm',
  'vendor/mp4-muxer.mjs',
  'vendor/webm-muxer.mjs',
  'vendor/fflate.js',
  'vendor/tf.min.js',
  'packs/ml/depth/depth.json',
  'packs/sgx/Main_SGX_Icon.glb',
  'server.js',
  'server/firebase.js',
  'server/bunny.js',
  'server/claude.js',
  'firebase-applet-config.json',
  'firestore.rules',
];

export function missingFiles() {
  return REQUIRED.filter((rel) => !fs.existsSync(path.join(ROOT, rel)));
}

export function report(miss) {
  return `Faltan ${miss.length} archivo(s) requerido(s):\n  - ${miss.join('\n  - ')}`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const miss = missingFiles();
  if (miss.length) {
    console.error(report(miss));
    process.exit(1);
  }
  console.log(`check OK · ${REQUIRED.length} archivos verificados`);
}
