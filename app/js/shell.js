// SGX Studio · shell: sesión del equipo, pestañas, módulos en iframes, proyectos, entregas a Bunny y links de VisGen.
import {
  auth, fs, signIn, signOut, onAuthStateChanged, collection, doc, getDoc, addDoc, updateDoc, query, where, orderBy, onSnapshot,
} from './fb.js';
import { createCaps } from './caps.js';
import { uploadToBunny, onUploads, uploads, refreshAsset, deleteAsset, publishShare, setShareActive } from './delivery.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : String(k));
  return e;
};
const TEAM_DOMAIN = 'spatialgineers.com';
const MODULES = { sgx360: { src: '/modules/sgx360/index.html', name: 'SGX360 Studio' }, fooh: { src: '/modules/fooh/index.html', name: 'FOOH Lab' }, content: { src: '/modules/content/index.html', name: 'Content Studio' } };
const FORMAT = { 360: '360', '360tb': '360 3D', '360sbs': '360 3D', flat: 'Plano' };
const fmtBytes = (n) => (n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB' : (n / 1e6).toFixed(1) + ' MB');
const fmtDur = (s) => { s = Math.round(s || 0); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const fmtDate = (t) => (t ? new Date(t).toLocaleDateString('es-PR', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

export function toast(msg, bad) {
  const t = h('div', { class: 't' + (bad ? ' bad' : '') }, msg); $('#toast').append(t);
  setTimeout(() => t.remove(), bad ? 7000 : 4000);
}
const errMsg = (e) => String(e?.message || e || 'Error').replace(/^FirebaseError: /, '');

// ------------------------------------------------------------------------------------------ estado
const S = { user: null, projects: [], projectId: null, assets: [], shares: [], selected: new Set(), view: 'inicio', unsub: [] };
let readyResolve; const ready = new Promise((r) => { readyResolve = r; });

// Lo que los módulos ven como window.parent.SGX (ver runtime.js)
const use = createCaps({ ready, offerDelivery });
window.SGX = { version: '1.0.0', use: (mod, cap) => use(mod, cap) };

// ------------------------------------------------------------------------------------------ sesión
async function isTeam(user) {
  if (!user?.emailVerified) return false;
  if (user.email.toLowerCase().endsWith('@' + TEAM_DOMAIN)) return true;
  try { return (await getDoc(doc(fs, 'team', user.email))).exists(); } catch { return false; }
}
$('#b-login').onclick = async () => {
  $('#login-err').hidden = true;
  try { await signIn(); } catch (e) { if (e?.code !== 'auth/popup-closed-by-user') { $('#login-err').textContent = 'No se pudo entrar: ' + errMsg(e); $('#login-err').hidden = false; } }
};
$('#b-user').onclick = async () => { if (confirm('¿Salir de SGX Studio?')) { await signOut(auth); location.reload(); } };

onAuthStateChanged(auth, async (user) => {
  $('#boot').hidden = true;
  if (!user) { $('#app').hidden = true; $('#login').hidden = false; return; }
  if (!(await isTeam(user))) {
    $('#login').hidden = false; $('#app').hidden = true;
    $('#login-err').textContent = `La cuenta ${user.email} no tiene acceso. Entra con tu cuenta @${TEAM_DOMAIN} o pide que te añadan al equipo.`;
    $('#login-err').hidden = false; await signOut(auth); return;
  }
  S.user = user; $('#login').hidden = true; $('#app').hidden = false;
  $('#u-img').src = user.photoURL || '/brand/sgx-icon-w.png'; $('#u-name').textContent = (user.displayName || user.email).split(' ')[0];
  $('#hello').textContent = `Hola, ${(user.displayName || '').split(' ')[0] || 'equipo'}`;
  readyResolve();
  watchProjects();
  const m = new URLSearchParams(location.search).get('m');
  show(MODULES[m] ? m : (location.hash.slice(1) || 'inicio'));
});

// ------------------------------------------------------------------------------------------ pestañas y módulos
function show(view) {
  if (!['inicio', 'entregas', ...Object.keys(MODULES)].includes(view)) view = 'inicio';
  S.view = view;
  for (const t of $$('.tab')) t.setAttribute('aria-selected', String(t.dataset.view === view));
  for (const v of $$('.view')) v.hidden = v.id !== 'v-' + view;
  if (MODULES[view]) mountModule(view);
  history.replaceState(null, '', view === 'inicio' ? location.pathname : '#' + view);
}
function mountModule(id) {
  const box = $('#v-' + id); if (box.querySelector('iframe')) return;   // se quedan vivos al cambiar de pestaña
  const load = h('div', { class: 'loading' }, h('div', { class: 'sgx-bar', style: 'width:200px' }, h('i', { style: 'width:35%;animation:scan 1.4s ease-in-out infinite' })), `Abriendo ${MODULES[id].name}…`);
  const fr = h('iframe', { src: MODULES[id].src, title: MODULES[id].name, allow: 'xr-spatial-tracking; fullscreen; camera; microphone; clipboard-write; autoplay; gyroscope; accelerometer' });
  fr.addEventListener('load', () => load.remove());
  box.append(load, fr);
}
for (const t of $$('.tab')) t.onclick = () => show(t.dataset.view);
for (const b of $$('[data-open]')) b.onclick = () => show(b.dataset.open);
$('#b-home').onclick = () => show('inicio');
window.addEventListener('hashchange', () => { const v = location.hash.slice(1); if (v && v !== S.view) show(v); });

// ------------------------------------------------------------------------------------------ proyectos
function watchProjects() {
  onSnapshot(query(collection(fs, 'projects'), orderBy('updatedAt', 'desc')), (snap) => {
    S.projects = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (!S.projectId || !S.projects.some((p) => p.id === S.projectId)) {
      let saved = null; try { saved = localStorage.getItem('sgx.project'); } catch { /* sin almacenamiento */ }
      setProject(S.projects.find((p) => p.id === saved)?.id || S.projects[0]?.id || null);
    }
    renderProjects();
  }, (e) => toast('No se pudieron leer los proyectos: ' + errMsg(e), true));
}
function renderProjects() {
  const box = $('#projects'); box.replaceChildren();
  if (!S.projects.length) box.append(h('div', { class: 'empty' }, 'Crea el primer proyecto para empezar a entregar.'));
  for (const p of S.projects) {
    box.append(h('button', { class: 'sgx-panel pcard', 'aria-current': String(p.id === S.projectId), onclick: () => { setProject(p.id); show('entregas'); } },
      h('h3', {}, p.name),
      h('span', { class: 'muted' }, p.client || 'Sin cliente'),
      h('div', { class: 'row' }, h('span', { class: 'sgx-readout' }, h('span', { class: 'sgx-readout__k' }, 'Act.'), fmtDate(p.updatedAt)))));
  }
  const pick = $('#proj-pick'); pick.replaceChildren(h('option', { value: '' }, S.projects.length ? 'Proyecto…' : 'Sin proyectos'));
  for (const p of S.projects) pick.append(h('option', { value: p.id, selected: p.id === S.projectId }, p.name));
}
$('#proj-pick').onchange = (e) => setProject(e.target.value || null);
function setProject(id) {
  if (S.projectId === id && S.unsub.length) return;
  S.projectId = id; S.selected.clear(); try { if (id) localStorage.setItem('sgx.project', id); } catch { /* */ }
  S.unsub.forEach((u) => u()); S.unsub = [];
  $('#proj-pick').value = id || '';
  const p = S.projects.find((x) => x.id === id);
  $('#e-title').textContent = p ? p.name : 'Elige un proyecto';
  $('#e-sub').textContent = p ? `${p.client || 'Sin cliente'} · sube el video final, espera a que Bunny lo codifique y publícalo para el cliente.` : 'Crea o elige un proyecto en Inicio.';
  $('#e-body').hidden = !p;
  renderProjects();
  if (!p) return;
  S.unsub.push(onSnapshot(query(collection(fs, 'assets'), where('projectId', '==', id), orderBy('createdAt', 'desc')), (s) => {
    S.assets = s.docs.map((d) => ({ id: d.id, ...d.data() })); renderAssets();
  }, (e) => toast('Entregas: ' + errMsg(e), true)));
  S.unsub.push(onSnapshot(query(collection(fs, 'shares'), where('projectId', '==', id), orderBy('createdAt', 'desc')), (s) => {
    S.shares = s.docs.map((d) => ({ id: d.id, ...d.data() })); renderShares();
  }, (e) => toast('Links: ' + errMsg(e), true)));
}
$('#b-newproj').onclick = () => { const d = $('#dlg-proj'); d.querySelector('form').reset(); d.showModal(); };
$('#dlg-proj').addEventListener('close', async () => {
  const d = $('#dlg-proj'); if (d.returnValue !== 'ok') return;
  const f = new FormData(d.querySelector('form')); const name = String(f.get('name') || '').trim(); if (!name) return;
  try {
    const r = await addDoc(collection(fs, 'projects'), { name, client: String(f.get('client') || '').trim(), createdBy: { uid: S.user.uid, email: S.user.email, name: S.user.displayName || '' }, createdAt: Date.now(), updatedAt: Date.now() });
    setProject(r.id); toast(`Proyecto «${name}» creado.`);
  } catch (e) { toast('No se pudo crear: ' + errMsg(e), true); }
});
const touchProject = (id) => updateDoc(doc(fs, 'projects', id), { updatedAt: Date.now() }).catch(() => {});

// ------------------------------------------------------------------------------------------ entregas
function seg(box, value) { for (const b of $$('button', box)) b.setAttribute('aria-pressed', String(b.dataset.v === value)); }
const segVal = (box) => $$('button', box).find((b) => b.getAttribute('aria-pressed') === 'true')?.dataset.v || 'flat';
for (const box of [$('#f-proj'), $('#d-proj')]) box.onclick = (e) => { const b = e.target.closest('button[data-v]'); if (b) seg(box, b.dataset.v); };

let pickedFile = null;
function pick(file) {
  if (!file) return; if (!/^video\//.test(file.type) && !/\.(mp4|mov|m4v|webm|mkv)$/i.test(file.name)) { toast('Ese archivo no es un video.', true); return; }
  pickedFile = file; $('#f-title').value ||= file.name.replace(/\.[^.]+$/, '');
  seg($('#f-proj'), guessFormat(file.name, 'upload'));
  $('#drop b').textContent = `${file.name} · ${fmtBytes(file.size)}`; $('#b-upload').disabled = false;
}
$('#f-file').onchange = (e) => pick(e.target.files[0]);
const drop = $('#drop');
drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('is-over'); };
drop.ondragleave = () => drop.classList.remove('is-over');
drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('is-over'); pick(e.dataTransfer.files[0]); };
$('#b-upload').onclick = () => {
  if (!pickedFile || !S.projectId) return;
  startUpload(pickedFile, S.projectId, $('#f-title').value.trim() || pickedFile.name, segVal($('#f-proj')), 'upload');
  pickedFile = null; $('#f-file').value = ''; $('#f-title').value = ''; $('#drop b').textContent = 'Arrastra el MP4 aquí'; $('#b-upload').disabled = true;
};
async function startUpload(file, projectId, title, projection, module) {
  toast(`Subiendo «${title}» a Bunny…`);
  try { await uploadToBunny({ file, projectId, title, projection, module }); touchProject(projectId); toast(`«${title}» subido. Bunny lo está codificando.`); }
  catch (e) { toast(`No se pudo subir «${title}»: ${errMsg(e)}`, true); }
}
function guessFormat(name, module) {
  const n = String(name).toLowerCase();
  if (/9x16|9-16|vertical|reel|tiktok|16x9|wide|1x1|square|plano/.test(n)) return 'flat';
  if (/(^|[^a-z])(tb|3d|stereo|estereo)([^a-z]|$)/.test(n)) return '360tb';
  if (/360|vr|quest|equirect/.test(n) || module === 'sgx360') return '360';
  return 'flat';
}

onUploads(() => { renderUploads(); renderAssets(); });
function renderUploads() {
  const live = [...uploads.values()].filter((u) => u.state === 'subiendo');
  $('#upind').hidden = !live.length;
  if (live.length) { const sent = live.reduce((a, u) => a + u.sent, 0), tot = live.reduce((a, u) => a + u.total, 0); $('#upind-t').textContent = `BUNNY ${Math.floor((100 * sent) / (tot || 1))}%`; }
  const box = $('#up-list'); box.replaceChildren();
  for (const [aid, u] of uploads) {
    const pct = Math.floor((100 * u.sent) / (u.total || 1));
    box.append(h('div', { class: 'share' },
      h('div', { style: 'display:grid;gap:6px;min-width:0' }, h('b', {}, u.title),
        h('div', { class: 'sgx-bar' }, h('i', { style: `width:${pct}%` })),
        h('span', { class: 'sgx-readout' }, `${u.state.toUpperCase()} · ${pct}% · ${fmtBytes(u.sent)} / ${fmtBytes(u.total)}`)),
      u.state === 'subiendo' ? h('button', { class: 'sgx-btn sgx-btn--ghost sgx-btn--sm', onclick: () => u.abort?.() }, 'Cancelar') : null));
  }
}
function statusOf(a) {
  const up = uploads.get(a.id);
  if (up && up.state === 'subiendo') return { led: 'sgx-led--action', text: `Subiendo ${Math.floor((100 * up.sent) / (up.total || 1))}%` };
  if (a.status === 'ready') return { led: '', text: 'Listo' };
  if (a.status === 'error') return { led: 'sgx-led--alert', text: 'Error en Bunny' };
  if (a.status === 'uploading') return { led: 'sgx-led--off', text: 'Sin subir' };
  return { led: 'sgx-led--action', text: `Codificando ${a.bunny?.encodeProgress || 0}%${a.playable ? ' · ya se ve' : ''}` };
}
function renderAssets() {
  const box = $('#assets'); box.replaceChildren();
  $('#a-count').textContent = S.assets.length ? `${S.assets.length} ENTREGA${S.assets.length > 1 ? 'S' : ''}` : '';
  if (!S.assets.length) box.append(h('div', { class: 'empty' }, 'Sin entregas todavía. Sube un video o exporta desde un estudio.'));
  for (const a of S.assets) {
    const st = statusOf(a); const sel = S.selected.has(a.id);
    const b = a.bunny || {};
    box.append(h('div', { class: 'asset', 'data-sel': sel ? '1' : '0' },
      h('input', { type: 'checkbox', class: 'chk', checked: sel, disabled: !a.playable, 'aria-label': `Elegir ${a.title} para el link`, onchange: (e) => { e.target.checked ? S.selected.add(a.id) : S.selected.delete(a.id); renderAssets(); } }),
      b.thumb ? h('img', { class: 'thumb', src: b.thumb, alt: '', loading: 'lazy' }) : h('div', { class: 'thumb' }),
      h('div', { class: 'tt' },
        h('b', { title: a.title }, a.title),
        h('div', { class: 'row' }, h('span', { class: 'fmt' }, FORMAT[a.projection] || a.projection), h('span', { class: 'status' }, h('span', { class: 'sgx-led ' + st.led }), st.text)),
        h('div', { class: 'row' },
          b.width ? h('span', { class: 'sgx-readout' }, `${b.width}×${b.height}`) : null,
          b.length ? h('span', { class: 'sgx-readout' }, fmtDur(b.length)) : null,
          b.framerate ? h('span', { class: 'sgx-readout' }, `${Math.round(b.framerate)} FPS`) : null,
          a.size ? h('span', { class: 'sgx-readout' }, fmtBytes(a.size)) : null)),
      h('div', { class: 'acts' },
        b.hls ? h('button', { class: 'sgx-btn sgx-btn--ghost sgx-btn--sm', onclick: () => copy(b.hls, 'Enlace HLS copiado.') }, 'HLS') : null,
        a.status !== 'ready' ? h('button', { class: 'sgx-btn sgx-btn--ghost sgx-btn--sm', onclick: () => refreshAsset(a.id).catch((e) => toast(errMsg(e), true)) }, 'Revisar') : null,
        h('button', { class: 'sgx-btn sgx-btn--ghost sgx-btn--sm', 'aria-label': `Borrar ${a.title}`, onclick: () => removeAsset(a) }, 'Borrar'))));
  }
  const n = [...S.selected].filter((id) => S.assets.some((a) => a.id === id && a.playable)).length;
  $('#b-publish').disabled = !n; $('#b-publish').textContent = n ? `Publicar para cliente (${n})` : 'Elige entregas para publicar';
}
async function removeAsset(a) {
  if (!confirm(`¿Borrar «${a.title}» de Bunny? Los links que lo usan dejarán de mostrarlo.`)) return;
  try { await deleteAsset({ assetId: a.id }); S.selected.delete(a.id); toast('Entrega borrada.'); } catch (e) { toast('No se pudo borrar: ' + errMsg(e), true); }
}
// Bunny avisa por webhook; mientras algo codifica, se revisa cada 20 s por si el webhook no está configurado.
setInterval(() => { for (const a of S.assets) if (a.status === 'processing' && !uploads.has(a.id)) refreshAsset(a.id).catch(() => {}); }, 20000);

// ------------------------------------------------------------------------------------------ links del cliente
$('#b-publish').onclick = () => {
  const p = S.projects.find((x) => x.id === S.projectId); const d = $('#dlg-share'); const f = d.querySelector('form'); f.reset();
  f.title.value = p?.name || ''; $('#s-info').textContent = `${S.selected.size} entrega(s) · ${p?.client || 'sin cliente'}. El cliente las verá en VisGen, en este orden.`;
  d.showModal();
};
$('#dlg-share').addEventListener('close', async () => {
  const d = $('#dlg-share'); if (d.returnValue !== 'ok') return;
  const f = new FormData(d.querySelector('form'));
  const order = S.assets.filter((a) => S.selected.has(a.id)).map((a) => a.id).reverse();
  try {
    const r = await publishShare({ projectId: S.projectId, assetIds: order, title: String(f.get('title') || ''), note: String(f.get('note') || '') });
    S.selected.clear(); renderAssets(); touchProject(S.projectId);
    $('#l-url').textContent = r.url; $('#l-open').href = r.url; $('#dlg-link').showModal();
  } catch (e) { toast('No se pudo publicar: ' + errMsg(e), true); }
});
$('#l-copy').onclick = () => copy($('#l-url').textContent, 'Link copiado.');
function renderShares() {
  const box = $('#shares'); box.replaceChildren();
  if (!S.shares.length) box.append(h('div', { class: 'empty' }, 'Todavía no hay links.'));
  const base = 'https://sgx-visgen.web.app/?s=';
  for (const s of S.shares) {
    box.append(h('div', { class: 'share', 'data-off': s.active ? '0' : '1' },
      h('div', { style: 'display:grid;gap:4px;min-width:0' }, h('b', {}, s.title), h('span', { class: 'url' }, base + s.id),
        h('div', { class: 'row' }, h('span', { class: 'sgx-readout' }, h('span', { class: 'sgx-readout__k' }, 'Vistas'), String(s.views || 0)),
          h('span', { class: 'sgx-readout' }, `${s.assetIds?.length || 0} VIDEO(S)`), h('span', { class: 'status' }, h('span', { class: 'sgx-led ' + (s.active ? '' : 'sgx-led--off') }), s.active ? 'Activo' : 'Apagado'))),
      h('div', { class: 'acts', style: 'display:flex;gap:6px;flex-wrap:wrap' },
        h('button', { class: 'sgx-btn sgx-btn--sm', onclick: () => copy(base + s.id, 'Link copiado.') }, 'Copiar'),
        h('button', { class: 'sgx-btn sgx-btn--ghost sgx-btn--sm', onclick: () => setShareActive({ id: s.id, active: !s.active }).catch((e) => toast(errMsg(e), true)) }, s.active ? 'Apagar' : 'Activar'))));
  }
}
async function copy(text, ok) { try { await navigator.clipboard.writeText(text); toast(ok); } catch { prompt('Copia el enlace:', text); } }

// ------------------------------------------------------------------------------------------ exportaciones de los módulos
let pending = null;
function offerDelivery(blob, filename, module) {
  if (!S.projects.length) { toast('Video guardado. Crea un proyecto en Inicio para subirlo a Bunny.'); return; }
  pending = { blob, filename, module };
  const d = $('#dlg-deliver'); const f = d.querySelector('form'); f.reset();
  const sel = f.project; sel.replaceChildren(...S.projects.map((p) => h('option', { value: p.id, selected: p.id === S.projectId }, p.name)));
  f.title.value = String(filename || 'Entrega').replace(/\.[^.]+$/, '');
  seg($('#d-proj'), guessFormat(filename, module));
  $('#d-info').textContent = `Exportaste ${filename} (${fmtBytes(blob.size)}) desde ${MODULES[module]?.name || module}. Ya se guardó en tu computadora.`;
  d.showModal();
}
$('#dlg-deliver').addEventListener('close', () => {
  const d = $('#dlg-deliver'); const p = pending; pending = null; if (d.returnValue !== 'ok' || !p) return;
  const f = new FormData(d.querySelector('form'));
  const file = new File([p.blob], p.filename || 'entrega.mp4', { type: p.blob.type || 'video/mp4' });
  startUpload(file, String(f.get('project')), String(f.get('title') || p.filename), segVal($('#d-proj')), p.module);
});

window.addEventListener('beforeunload', (e) => { if ([...uploads.values()].some((u) => u.state === 'subiendo')) { e.preventDefault(); e.returnValue = ''; } });
