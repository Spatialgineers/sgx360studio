// Arma dist/: el shell del SGX Studio, los tres estudios y el visor del cliente. Todo sale de este repo.
//   npm run build
// - app/              → dist/            (shell del equipo)
// - visor/            → dist/ver/        (visor del cliente: /ver/?s=ID)
// - modules/sgx360/   → dist/modules/sgx360/   (una página con todo adentro)
// - modules/content/  → dist/modules/content/
// - modules/fooh/     → dist/modules/fooh/
// Los modelos (packs/) NO se copian a dist/: el servidor los entrega directo desde packs/ en /packs. AI Studio no
// publica apps de más de 250 MB, y copiarlos era lo que la hacía pesar tanto.
// El motor (vendor/: three.js, Draco, los muxers) tampoco se copia: el servidor lo entrega en /vendor y el 360 lo
// lleva empaquetado. Ningún formato baja su motor de un CDN.
// A cada estudio se le pone /runtime.js como primer script: le da window.claude.use(...) servido por este servidor.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { missingFiles, report } from './check.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIST = path.join(ROOT, 'dist');
const MOD = path.join(DIST, 'modules');
const VENDOR = path.join(ROOT, 'vendor');     // un solo three.js y sus ayudantes para los tres formatos
const read = (p) => fs.readFileSync(p, 'utf8');
const b64 = (p) => fs.readFileSync(p).toString('base64');
const cp = (a, b, filter) => fs.cpSync(a, b, { recursive: true, filter });
const write = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
// Un solo diseño: cada formato recibe las mismas variables (app/sgx-tokens.css) y las mismas tipografías antes de su propio CSS.
const FONTS = 'https://fonts.googleapis.com/css2?family=Orbitron:wght@400;500;600;700;800;900&family=Chakra+Petch:wght@400;500;600;700&family=Exo+2:wght@400;500;600;700&family=Share+Tech+Mono&display=swap';
const TOKENS = read(path.join(ROOT, 'app', 'sgx-tokens.css'));
const DESIGN = `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="${FONTS}"><style id="sgx-tokens">${TOKENS}</style>`;
const withRuntime = (html, mod) => html.replace(/<head[^>]*>/i, (m) => `${m}<script src="/runtime.js" data-module="${mod}"></script>${DESIGN}`);

async function build360() {
  const W = path.join(ROOT, 'modules', 'sgx360');
  const out = path.join(MOD, 'sgx360');
  const r = await build({
    entryPoints: [path.join(W, 'js', 'editor.js')], bundle: true, minify: true, format: 'iife', target: 'es2020', write: false, legalComments: 'none',
    alias: { three: path.join(VENDOR, 'three', 'three.module.js'), 'three/addons': path.join(VENDOR, 'three', 'jsm'), mediabunny: path.join(VENDOR, 'mediabunny.mjs') },
  });
  const js = r.outputFiles[0].text.replace(/<\/script/g, '<\\/script');
  const html = read(path.join(W, 'editor.html'));
  const style = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  let body = html.match(/<body>([\s\S]*?)<script type="module"/)[1];
  let css = read(path.join(W, 'brand', 'brand.css'));
  for (const f of ['Orbitron-Regular.woff', 'Orbitron-Bold.woff', 'SpaceGrotesk-Regular.woff', 'SpaceGrotesk-Medium.woff', 'SpaceGrotesk-Bold.woff']) {   // para el texto que se pinta en el video; la interfaz usa las de DESIGN
    css = css.replace(`url("${f}")`, `url(data:font/woff;base64,${b64(path.join(W, 'brand', f))})`);
  }
  const brand = {};
  for (const n of ['sgx-icon-y.png', 'sgx-icon-w.png']) { brand[n] = 'data:image/png;base64,' + b64(path.join(W, 'brand', n)); body = body.split('/web/brand/' + n).join(brand[n]); }
  for (const n of ['Teko-Bold.woff', 'Orbitron-Bold.woff', 'SpaceGrotesk-Bold.woff']) brand[n] = 'data:font/woff;base64,' + b64(path.join(W, 'brand', n));
  const demo = {
    project: JSON.parse(read(path.join(W, 'demo', 'demo.project.json'))), analysis: JSON.parse(read(path.join(W, 'demo', 'demo.analysis.json'))),
    video: 'data:video/webm;base64,' + b64(path.join(W, 'demo', 'demo.webm')),
  };
  const page = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#050505"><link rel="icon" href="${brand['sgx-icon-y.png']}"><title>SGX360 Studio</title>
<style>
${css}
${style}
</style></head><body style="margin:0;background:#050505">
${body}
<script>window.__SGX_STANDALONE__=true;window.__SGX_BRAND__=${JSON.stringify(brand)};window.__SGX_DEMO__=${JSON.stringify(demo)};</script>
<script>${js}</script>
</body></html>`;
  write(path.join(out, 'index.html'), withRuntime(page, 'sgx360'));
}

function buildContent() {
  const C = path.join(ROOT, 'modules', 'content');
  const out = path.join(MOD, 'content');
  const css = read(path.join(C, 'src', 'app.css'));
  let js = fs.readdirSync(path.join(C, 'src', 'js')).filter((f) => f.endsWith('.js')).sort().map((f) => read(path.join(C, 'src', 'js', f))).join('\n');
  if (/<\/script/i.test(js) || /<\/style/i.test(css)) throw new Error('content: </script> o </style> dentro del código');
  const map = path.join(C, 'assets.json');
  if (fs.existsSync(map)) js = js.replace('/*__ASSETS__*/{}', read(map).trim());
  const html = read(path.join(C, 'src', 'index.tpl.html')).replace('/*__CSS__*/', () => css).replace('/*__JS__*/', () => js);
  write(path.join(out, 'index.html'), withRuntime(html, 'content'));
  cp(path.join(C, 'assets'), path.join(out, 'assets'));
}

function buildFooh() {
  const F = path.join(ROOT, 'modules', 'fooh');
  write(path.join(MOD, 'fooh', 'index.html'), withRuntime(read(path.join(F, 'index.html')), 'fooh'));
}

fs.rmSync(DIST, { recursive: true, force: true });
cp(path.join(ROOT, 'app'), DIST);
cp(path.join(ROOT, 'visor'), path.join(DIST, 'ver'));
fs.copyFileSync(path.join(ROOT, 'app', 'brand', 'sgx-icon-y.png'), path.join(DIST, 'ver', 'sgx-icon-y.png'));
await build360();
buildContent();
buildFooh();
let size = 0; for (const f of fs.readdirSync(DIST, { recursive: true, withFileTypes: true })) if (f.isFile()) size += fs.statSync(path.join(f.parentPath ?? f.path, f.name)).size;
{ const miss = missingFiles(); if (miss.length) console.warn('\n⚠ ' + report(miss) + '\n'); }
console.log(`dist/ listo · ${(size / 1e6).toFixed(1)} MB`);
if (size > 20e6) { console.error('dist/ pasa de 20 MB: algo pesado se está copiando (los modelos van en packs/, no en dist/).'); process.exit(1); }
