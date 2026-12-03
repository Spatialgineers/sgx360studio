// Revisión del cliente: ONE self-contained .html (the review cut is inside it) that the client opens with a double click,
// watches in 360 and comments on at the exact moment and direction. Their notes go back to the editor as a small
// .sgxreview.json file (or copied text / e-mail / an optional webhook) and show up on the timeline.
// No accounts, no server: works offline, on any computer or phone.

export const REVIEW_TYPE = 'sgx360-review';

function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
const blobToBase64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });

// meta: {review_id, title, cut, client, company, email, endpoint, fps, k0, clips:[{id, name, off, L}], brand:{primary, secondary}, made}
export async function reviewHtml(meta, video) {
  const M = JSON.stringify(meta).replace(/</g, '\\u003c');
  const c1 = meta.brand?.primary || '#fdcc0d', c2 = meta.brand?.secondary || '#32527b';
  const head = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Revisión · ${esc(meta.title)}</title><meta name="theme-color" content="#050505">
<style>
:root{--c1:${c1};--c2:${c2};--ln:rgba(255,255,255,.16)}*{box-sizing:border-box}html,body{margin:0;height:100%;background:#050505;color:#fff;font:15px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;overflow:hidden}
#cv{position:fixed;left:0;top:0;width:100%;height:calc(100% - 96px);display:block;cursor:grab;touch-action:none}#cv:active{cursor:grabbing}
header{position:fixed;left:0;right:0;top:0;display:flex;gap:10px;align-items:center;padding:10px 14px;background:linear-gradient(rgba(0,0,0,.75),transparent);pointer-events:none}header>*{pointer-events:auto}
header b{font-size:14px;letter-spacing:.06em;text-transform:uppercase}header span{font-size:12px;opacity:.75}header .sp{flex:1}
button{background:rgba(5,7,10,.85);color:#fff;border:1px solid var(--ln);padding:9px 13px;font:600 13px system-ui;letter-spacing:.03em;cursor:pointer;min-height:40px}button:hover{border-color:var(--c1)}
button.pri{background:var(--c1);color:#050505;border-color:var(--c1)}
#dock{position:fixed;left:0;right:0;bottom:0;height:96px;background:#0a0d12;border-top:2px solid var(--c1);padding:8px 12px calc(8px + env(safe-area-inset-bottom));display:grid;grid-template-rows:auto 1fr;gap:6px}
#scrub{position:relative;height:22px;cursor:pointer;touch-action:none}#scrub .tr{position:absolute;left:0;right:0;top:9px;height:4px;background:rgba(255,255,255,.18)}#scrub .pg{position:absolute;left:0;top:9px;height:4px;background:var(--c1)}
#scrub .mk{position:absolute;top:2px;width:4px;height:18px;margin-left:-2px;background:#ff5a3c;border-radius:1px}#scrub .ph{position:absolute;top:0;width:2px;height:22px;background:#fff;margin-left:-1px}
#ctl{display:flex;gap:8px;align-items:center}#tc{font:12px ui-monospace,monospace;opacity:.85;min-width:92px}#ctl .sp{flex:1}
#hint{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);pointer-events:none;text-align:center;opacity:.9;text-shadow:0 1px 4px #000}
.pin{position:fixed;transform:translate(-50%,-100%);pointer-events:auto;cursor:pointer;background:#ff5a3c;color:#fff;font:700 12px system-ui;padding:4px 8px;border-radius:12px 12px 12px 0;max-width:200px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 2px 8px rgba(0,0,0,.5)}
.panel{position:fixed;right:12px;top:58px;bottom:108px;width:min(360px,calc(100% - 24px));background:rgba(5,7,10,.96);border:1px solid var(--ln);border-top:3px solid var(--c1);display:flex;flex-direction:column}
.panel h3{margin:0;padding:12px 14px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;border-bottom:1px solid var(--ln);display:flex;justify-content:space-between;align-items:center}
.panel .bd{overflow:auto;padding:4px 14px 14px;flex:1}.note{padding:10px 0;border-bottom:1px solid var(--ln);cursor:pointer}.note .t{font:12px ui-monospace,monospace;color:var(--c1)}.note p{margin:4px 0 0;white-space:pre-wrap}.note .w{font-size:11px;opacity:.6}.note .x{float:right;min-height:0;padding:2px 8px;font-size:12px}
#compose textarea,#compose input,#send textarea{width:100%;background:#000;color:#fff;border:1px solid var(--ln);padding:10px;font:14px system-ui;margin:6px 0}#compose textarea{min-height:110px;resize:vertical}
.row{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}.mut{font-size:12px;opacity:.7}[hidden]{display:none!important}
#start{position:fixed;inset:0;display:grid;place-items:center;background:rgba(5,7,10,.88);text-align:center;padding:24px;z-index:9}#start h1{font-size:clamp(20px,4.5vw,34px);letter-spacing:.06em;text-transform:uppercase;margin:0 0 6px}#start p{opacity:.8;margin:6px auto;max-width:520px}#start ol{text-align:left;max-width:440px;margin:14px auto;opacity:.9}
@media (max-width:600px){header span{display:none}#ctl button{padding:8px 10px}}
</style></head><body>
<canvas id="cv"></canvas><div id="pins"></div><div id="hint" hidden></div>
<header><b>${esc(meta.title)}</b><span>${esc(meta.cut || '')}${meta.client ? ' · ' + esc(meta.client) : ''}</span><span class="sp"></span><button id="bList">Comentarios (<i id="nN">0</i>)</button><button id="bSend" class="pri">Enviar comentarios</button></header>
<div id="dock"><div id="scrub"><div class="tr"></div><div class="pg"></div><div class="ph"></div></div>
<div id="ctl"><button id="bp" aria-label="Reproducir">▶</button><span id="tc">0:00 / 0:00</span><button id="bNote" class="pri">＋ Comentar aquí</button><span class="sp"></span><button id="bG" hidden>Giroscopio</button><button id="bF">⛶</button></div></div>
<div id="list" class="panel" hidden><h3>Comentarios <button id="bLx">✕</button></h3><div class="bd" id="lb"></div></div>
<div id="compose" class="panel" hidden><h3><span id="cT">Comentario</span><button id="bCx">✕</button></h3><div class="bd"><div class="mut" id="cW"></div><input id="cName" placeholder="Tu nombre"><textarea id="cTxt" placeholder="¿Qué cambiarías aquí? (lo que ves en el centro queda marcado)"></textarea><div class="row"><button id="bSave" class="pri">Guardar comentario</button><button id="bCx2">Cancelar</button></div></div></div>
<div id="send" class="panel" hidden><h3>Enviar comentarios <button id="bSx">✕</button></h3><div class="bd"><p class="mut" id="sInfo"></p>
<div class="row"><button id="bDl" class="pri">↓ Descargar archivo de comentarios</button></div><p class="mut">Mándale ese archivo a ${esc(meta.company || 'quien te envió esta revisión')} (correo, WhatsApp, Drive…).</p>
<div class="row"><button id="bCp">Copiar como texto</button>${meta.email ? '<button id="bMail">Enviar por correo</button>' : ''}${meta.endpoint ? '<button id="bPost">Enviar directo</button>' : ''}</div><textarea id="sTxt" rows="8" readonly></textarea></div></div>
<div id="start"><div><h1>${esc(meta.title)}</h1><p>${esc(meta.cut || 'Revisión')} · ${esc(meta.company || 'Spatialgineers')}</p><ol><li>Arrastra (o mueve el teléfono) para mirar alrededor.</li><li>Pausa donde quieras un cambio, mira hacia eso y toca <b>＋ Comentar aquí</b>.</li><li>Al final toca <b>Enviar comentarios</b>.</li></ol><button id="go" class="pri">▶ Empezar la revisión</button><p class="mut" id="ld">Cargando el video…</p></div></div>
<video id="v" playsinline webkit-playsinline preload="auto" hidden></video>
<script type="application/octet-stream" id="vdata">`;
  const tail = `</script>
<script>
const M=${M};const $=s=>document.querySelector(s);const v=$('#v'),cv=$('#cv');const KEY='sgxrv_'+M.review_id;
(function(){const b=atob($('#vdata').textContent.trim());const u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);v.src=URL.createObjectURL(new Blob([u],{type:'video/mp4'}));$('#vdata').textContent='';})();
v.addEventListener('loadedmetadata',()=>{$('#ld').textContent=fmt(v.duration)+' de video';});v.addEventListener('error',()=>{$('#ld').textContent='Este navegador no puede reproducir el video. Prueba con Chrome, Edge o Safari actualizados.'});
const gl=cv.getContext('webgl',{antialias:false});
const sh=(t,s)=>{const o=gl.createShader(t);gl.shaderSource(o,s);gl.compileShader(o);return o};const pr=gl.createProgram();
gl.attachShader(pr,sh(gl.VERTEX_SHADER,'attribute vec2 p;varying vec2 q;void main(){q=p;gl_Position=vec4(p,0.,1.);}'));
gl.attachShader(pr,sh(gl.FRAGMENT_SHADER,'precision highp float;varying vec2 q;uniform sampler2D t;uniform vec3 R,U,F;uniform vec2 S;void main(){vec3 d=normalize(F+R*q.x*S.x+U*q.y*S.y);float lon=atan(d.x,d.z),lat=asin(clamp(d.y,-1.,1.));gl_FragColor=texture2D(t,vec2(lon/6.2831853+.5,.5-lat/3.14159265));}'));
gl.linkProgram(pr);gl.useProgram(pr);const bf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,bf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
const pl=gl.getAttribLocation(pr,'p');gl.enableVertexAttribArray(pl);gl.vertexAttribPointer(pl,2,gl.FLOAT,false,0,0);
const tx=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tx);for(const [k,w] of [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,k,w);
gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([10,10,14,255]));const u=n=>gl.getUniformLocation(pr,n);const uR=u('R'),uU=u('U'),uF=u('F'),uS=u('S');
let yaw=0,pitch=0,fov=95,gyro=null;const D=Math.PI/180;
const basis=()=>{const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);return{F:[cp*sy,sp,cp*cy],R:[cy,0,-sy],U:[-sp*sy,cp,-sp*cy]}};
function resize(){const d=Math.min(devicePixelRatio,2);cv.width=cv.clientWidth*d;cv.height=cv.clientHeight*d;gl.viewport(0,0,cv.width,cv.height)}addEventListener('resize',resize);resize();
let drag=null;cv.addEventListener('pointerdown',e=>{drag={x:e.clientX,y:e.clientY,yaw,pitch};cv.setPointerCapture(e.pointerId)});cv.addEventListener('pointermove',e=>{if(!drag)return;const k=fov*D/cv.clientHeight;yaw=drag.yaw-(e.clientX-drag.x)*k;pitch=Math.max(-1.5,Math.min(1.5,drag.pitch+(e.clientY-drag.y)*k))});cv.addEventListener('pointerup',()=>drag=null);
cv.addEventListener('wheel',e=>{e.preventDefault();fov=Math.max(40,Math.min(120,fov*(e.deltaY>0?1.06:.94)))},{passive:false});
if(window.DeviceOrientationEvent&&('ontouchstart' in window))$('#bG').hidden=false;
$('#bG').onclick=async()=>{if(gyro){gyro=null;$('#bG').textContent='Giroscopio';return}try{if(DeviceOrientationEvent.requestPermission&&await DeviceOrientationEvent.requestPermission()!=='granted')return}catch(e){return}gyro={a0:null,y0:yaw};$('#bG').textContent='Giroscopio ✓'};
addEventListener('deviceorientation',e=>{if(!gyro||e.alpha==null)return;const o=(screen.orientation?.angle||window.orientation||0);if(gyro.a0==null)gyro.a0=e.alpha;yaw=gyro.y0-((e.alpha-gyro.a0)*D);const be=o===90||o===-90||o===270?Math.abs(e.gamma):e.beta;pitch=Math.max(-1.5,Math.min(1.5,(be-90)*D))});
$('#bF').onclick=()=>{const d=document.documentElement;(document.fullscreenElement?document.exitFullscreen():(d.requestFullscreen||d.webkitRequestFullscreen||(()=>{})).call(d))?.catch?.(()=>{})};
const fmt=s=>{s=Math.max(0,s||0);const m=Math.floor(s/60),x=s-m*60;return m+':'+(x<10?'0':'')+x.toFixed(1)};
const lonOf=()=>{let l=yaw/D;l=((l+180)%360+360)%360-180;return +l.toFixed(1)};
let notes=[];try{notes=JSON.parse(localStorage.getItem(KEY)||'[]')}catch(e){notes=[]}
let who='';try{who=localStorage.getItem('sgxrv_name')||''}catch(e){}
const store=()=>{try{localStorage.setItem(KEY,JSON.stringify(notes))}catch(e){}};
const sceneAt=t=>{const k=M.k0+t*M.fps;const c=M.clips.find(c=>k>=c.off&&k<c.off+c.L);return c};
function render(){const lb=$('#lb');lb.innerHTML='';$('#nN').textContent=notes.length;const sc=$('#scrub');sc.querySelectorAll('.mk').forEach(x=>x.remove());
 const dur=v.duration||1;notes.slice().sort((a,b)=>a.t-b.t).forEach(n=>{const d=document.createElement('div');d.className='note';d.innerHTML='<button class="x" title="Borrar">×</button><span class="t"></span><p></p><span class="w"></span>';d.querySelector('.t').textContent=fmt(n.t)+(n.scene?' · '+n.scene:'');d.querySelector('p').textContent=n.text;d.querySelector('.w').textContent=n.author||'';
  d.onclick=e=>{if(e.target.classList.contains('x')){notes=notes.filter(x=>x!==n);store();render();return}go(n)};lb.append(d);
  const m=document.createElement('div');m.className='mk';m.style.left=(100*n.t/dur)+'%';m.title=fmt(n.t)+' · '+n.text;m.onpointerdown=e=>{e.stopPropagation();go(n)};sc.append(m)});
 if(!notes.length)lb.innerHTML='<p class="mut">Todavía no hay comentarios. Pausa, mira hacia lo que quieres cambiar y toca “＋ Comentar aquí”.</p>'}
function go(n){v.pause();v.currentTime=Math.min(n.t,(v.duration||n.t)-.05);yaw=(n.lon||0)*D;pitch=(n.lat||0)*D;$('#bp').textContent='▶'}
render();
$('#bp').onclick=()=>{if(v.paused){v.play();$('#bp').textContent='❚❚'}else{v.pause();$('#bp').textContent='▶'}};v.addEventListener('ended',()=>{$('#bp').textContent='↺'});
const sc=$('#scrub');const seekX=x=>{const r=sc.getBoundingClientRect();v.currentTime=Math.max(0,Math.min(1,(x-r.left)/r.width))*(v.duration||0)};sc.addEventListener('pointerdown',e=>{sc.setPointerCapture(e.pointerId);seekX(e.clientX);const mv=ev=>seekX(ev.clientX);sc.addEventListener('pointermove',mv);sc.addEventListener('pointerup',()=>sc.removeEventListener('pointermove',mv),{once:true})});
let draft=null;
$('#bNote').onclick=()=>{v.pause();$('#bp').textContent='▶';draft={t:+v.currentTime.toFixed(2),lon:lonOf(),lat:+(pitch/D).toFixed(1)};const s=sceneAt(draft.t);$('#cT').textContent='Comentario en '+fmt(draft.t);$('#cW').textContent='Queda marcado donde estás mirando'+(s?' · '+s.name:'')+'.';$('#cName').value=who;$('#cName').hidden=!!who;$('#cTxt').value='';$('#list').hidden=true;$('#send').hidden=true;$('#compose').hidden=false;setTimeout(()=>$('#cTxt').focus(),30)};
const closeC=()=>{$('#compose').hidden=true;draft=null};$('#bCx').onclick=closeC;$('#bCx2').onclick=closeC;
$('#bSave').onclick=()=>{const t=$('#cTxt').value.trim();if(!t){$('#cTxt').focus();return}const nm=$('#cName').value.trim();if(nm){who=nm;try{localStorage.setItem('sgxrv_name',nm)}catch(e){}}const s=sceneAt(draft.t);notes.push({id:'n'+Date.now().toString(36)+Math.random().toString(36).slice(2,5),...draft,text:t,author:who,scene:s?s.name:'',clip:s?s.id:'',at:new Date().toISOString()});store();render();closeC();flash('Comentario guardado ('+notes.length+')')};
$('#bList').onclick=()=>{$('#compose').hidden=true;$('#send').hidden=true;$('#list').hidden=!$('#list').hidden};$('#bLx').onclick=()=>$('#list').hidden=true;
const payload=()=>({type:'${REVIEW_TYPE}',version:1,review_id:M.review_id,title:M.title,cut:M.cut,project:M.project,fps:M.fps,k0:M.k0,clips:M.clips,author:who,sent_at:new Date().toISOString(),notes});
const asText=()=>M.title+' · '+(M.cut||'')+'\\n'+notes.slice().sort((a,b)=>a.t-b.t).map(n=>fmt(n.t)+(n.scene?' ['+n.scene+']':'')+' (mirando '+Math.round(n.lon)+'°, '+Math.round(n.lat)+'°): '+n.text+(n.author?' — '+n.author:'')).join('\\n');
$('#bSend').onclick=()=>{$('#compose').hidden=true;$('#list').hidden=true;$('#sInfo').textContent=notes.length?notes.length+' comentario(s) listos para enviar.':'Aún no has dejado comentarios.';$('#sTxt').value=asText();$('#send').hidden=false};$('#bSx').onclick=()=>$('#send').hidden=true;
$('#bDl').onclick=()=>{const b=new Blob([JSON.stringify(payload(),null,1)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=('comentarios_'+(M.title||'revision')).replace(/[^\\w\\-]+/g,'_')+'.sgxreview.json';document.body.append(a);a.click();a.remove();flash('Archivo descargado')};
$('#bCp').onclick=async()=>{try{await navigator.clipboard.writeText(asText());flash('Copiado')}catch(e){$('#sTxt').select();flash('Selecciona y copia')}};
if($('#bMail'))$('#bMail').onclick=()=>{location.href='mailto:'+encodeURIComponent(M.email)+'?subject='+encodeURIComponent('Comentarios · '+M.title+' · '+(M.cut||''))+'&body='+encodeURIComponent(asText().slice(0,1800)+'\\n\\n(Archivo completo: usa “Descargar archivo de comentarios”)')};
if($('#bPost'))$('#bPost').onclick=async()=>{try{await fetch(M.endpoint,{method:'POST',mode:'no-cors',headers:{'Content-Type':'text/plain'},body:JSON.stringify(payload())});flash('Enviado ✓')}catch(e){flash('No se pudo enviar: descarga el archivo')}};
let ft=null;function flash(t){const h=$('#hint');h.textContent=t;h.hidden=false;clearTimeout(ft);ft=setTimeout(()=>h.hidden=true,1600)}
$('#go').onclick=()=>{$('#start').hidden=true;v.play().catch(()=>{v.muted=true;v.play()});$('#bp').textContent='❚❚'};
const pins=$('#pins');
function frame(){requestAnimationFrame(frame);if(v.readyState>=2){gl.bindTexture(gl.TEXTURE_2D,tx);try{gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,v)}catch(e){}}
 const {F,R,U}=basis();const a=cv.width/cv.height,th=Math.tan(fov*D/2);gl.uniform3fv(uF,F);gl.uniform3fv(uR,R);gl.uniform3fv(uU,U);gl.uniform2f(uS,th*a,th);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
 const t=v.currentTime||0,dur=v.duration||1;$('.pg').style.width=(100*t/dur)+'%';$('.ph').style.left=(100*t/dur)+'%';$('#tc').textContent=fmt(t)+' / '+fmt(dur);
 pins.innerHTML='';for(const n of notes){if(Math.abs(n.t-t)>1.5)continue;const lo=(n.lon||0)*D,la=(n.lat||0)*D;const d=[Math.cos(la)*Math.sin(lo),Math.sin(la),Math.cos(la)*Math.cos(lo)];const z=d[0]*F[0]+d[1]*F[1]+d[2]*F[2];if(z<.1)continue;
  const x=(d[0]*R[0]+d[1]*R[1]+d[2]*R[2])/z/(th*a),y=(d[0]*U[0]+d[1]*U[1]+d[2]*U[2])/z/th;if(Math.abs(x)>1||Math.abs(y)>1)continue;const p=document.createElement('div');p.className='pin';p.textContent=n.text;p.style.left=((x*.5+.5)*cv.clientWidth)+'px';p.style.top=((.5-y*.5)*cv.clientHeight)+'px';p.onclick=()=>go(n);pins.append(p)}}
frame();
</script></body></html>`;
  const b64 = await blobToBase64(video);
  return new Blob([head, b64, tail], { type: 'text/html' });
}

// a returned review (.sgxreview.json text) -> normalized {review_id, notes:[...]} or throws
export function parseReview(text) {
  let d; try { d = JSON.parse(text); } catch (e) { throw new Error('no es un archivo de comentarios de SGX360 Studio'); }
  if (d?.type !== REVIEW_TYPE || !Array.isArray(d.notes)) throw new Error('no es un archivo de comentarios de SGX360 Studio');
  const notes = d.notes.filter((n) => n && typeof n.text === 'string' && Number.isFinite(+n.t)).map((n) => ({ id: String(n.id || ('n' + Math.random().toString(36).slice(2, 8))).slice(0, 40), t: +n.t, lon: +n.lon || 0, lat: +n.lat || 0, text: String(n.text).slice(0, 4000), author: String(n.author || d.author || '').slice(0, 80), scene: String(n.scene || '').slice(0, 80), clip: String(n.clip || '').slice(0, 40), at: String(n.at || '').slice(0, 40) }));
  return { review_id: String(d.review_id || '').slice(0, 40), title: String(d.title || '').slice(0, 120), cut: String(d.cut || '').slice(0, 80), fps: +d.fps || 30, k0: +d.k0 || 0, clips: Array.isArray(d.clips) ? d.clips.map((c) => ({ id: String(c.id), off: +c.off || 0, L: +c.L || 0, name: String(c.name || '') })) : [], author: String(d.author || '').slice(0, 80), sent_at: String(d.sent_at || ''), notes };
}
