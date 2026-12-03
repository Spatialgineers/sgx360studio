// Modo Experiencia → a standalone interactive 360 player (index.html + film.mp4). Tiny raw-WebGL equirect viewer, no
// libraries: drag / gyroscope to look, hotspots from tour.json (go to scene, info card, link, next), scenes that wait
// (loop) until the viewer chooses. v11: VR in the headset (WebXR: Quest Browser, Pico…; point and pull the trigger on a
// hotspot) and anonymous visit statistics (where people look, which hotspots they use, time per scene) kept in this
// browser, downloadable from <url>#stats, and optionally sent to your own webhook. Host the folder anywhere.
export const STATS_TYPE = 'sgx360-tourstats';

export function playerHtml(tour) {
  const T = JSON.stringify(tour).replace(/</g, '\\u003c');
  const c1 = tour.brand?.primary || '#fdcc0d', c2 = tour.brand?.secondary || '#32527b';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(tour.title || 'Experiencia 360')}</title><meta name="theme-color" content="#050505">
<style>
:root{--c1:${c1};--c2:${c2}}*{box-sizing:border-box}html,body{margin:0;height:100%;background:#050505;color:#fff;font:15px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;overflow:hidden;touch-action:none;-webkit-user-select:none;user-select:none}
canvas{position:fixed;inset:0;width:100%;height:100%;display:block;cursor:grab}canvas:active{cursor:grabbing}
.hs{position:fixed;transform:translate(-50%,-50%);width:64px;height:64px;border-radius:50%;border:4px solid var(--c1);background:rgba(5,7,10,.75);color:var(--c1);font-weight:800;font-size:26px;display:grid;place-items:center;cursor:pointer;padding:0}
.hs::after{content:"";position:absolute;inset:-10px;border-radius:50%;border:3px solid var(--c1);opacity:.7;animation:p 1.6s ease-out infinite}@keyframes p{from{transform:scale(.8);opacity:.8}to{transform:scale(1.5);opacity:0}}
.hs b{position:absolute;top:74px;left:50%;transform:translateX(-50%);white-space:nowrap;background:rgba(5,7,10,.85);border-bottom:3px solid var(--c1);color:#fff;font-size:13px;letter-spacing:.06em;text-transform:uppercase;padding:4px 10px}
.hs:hover,.hs:focus-visible{background:var(--c1);color:#050505;outline:none}
#bar{position:fixed;left:0;right:0;bottom:0;display:flex;gap:8px;align-items:center;padding:10px max(12px,env(safe-area-inset-right)) calc(10px + env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));background:linear-gradient(transparent,rgba(0,0,0,.7))}
#bar button,#start button,#card button,#st button{background:rgba(5,7,10,.8);color:#fff;border:1px solid rgba(255,255,255,.25);padding:9px 14px;font:600 13px system-ui;letter-spacing:.04em;cursor:pointer;min-height:40px}
#bar button:hover{border-color:var(--c1)}#tt{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:13px;opacity:.85}
#bvr{background:var(--c1)!important;color:#050505!important;border-color:var(--c1)!important}
#prog{position:fixed;left:0;bottom:0;height:3px;background:var(--c1);width:0}
#hsl{position:fixed;inset:0;pointer-events:none;z-index:1}#hsl .hs{pointer-events:auto}#bar,#prog{z-index:2}#scenes,#card{z-index:3}#start{z-index:5}#st{z-index:6}
#start{position:fixed;inset:0;display:grid;place-items:center;background:rgba(5,7,10,.65);text-align:center;padding:24px}#start h1{font-size:clamp(22px,5vw,40px);letter-spacing:.06em;margin:0 0 8px;text-transform:uppercase}#start p{opacity:.8;margin:0 0 18px}
#start button{background:var(--c1);color:#050505;border:0;font-size:15px;padding:14px 26px;margin:4px}
#card{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(440px,calc(100% - 32px));background:rgba(5,7,10,.94);border:1px solid rgba(255,255,255,.18);border-top:4px solid var(--c1);padding:18px 18px 14px}#card h2{margin:0 0 8px;font-size:18px;text-transform:uppercase;letter-spacing:.05em}#card p{margin:0 0 14px;white-space:pre-wrap;opacity:.9}
#scenes{position:fixed;right:12px;bottom:66px;background:rgba(5,7,10,.94);border:1px solid rgba(255,255,255,.18);max-height:60vh;overflow:auto;min-width:200px}#scenes button{display:block;width:100%;text-align:left;background:none;border:0;border-bottom:1px solid rgba(255,255,255,.08);color:#fff;padding:11px 14px;font:13px system-ui;cursor:pointer}#scenes button:hover{background:rgba(255,255,255,.08)}
#st{position:fixed;inset:24px;max-width:560px;margin:auto;background:rgba(5,7,10,.97);border:1px solid rgba(255,255,255,.18);border-top:4px solid var(--c1);padding:18px;overflow:auto;user-select:text;-webkit-user-select:text}#st h2{margin:0 0 6px;font-size:16px;text-transform:uppercase;letter-spacing:.06em}#st table{width:100%;border-collapse:collapse;font-size:13px;margin:8px 0}#st td{padding:4px 0;border-bottom:1px solid rgba(255,255,255,.08)}#st td:last-child{text-align:right;font-family:ui-monospace,monospace}
[hidden]{display:none!important}
</style></head><body>
<canvas id="cv"></canvas><div id="hsl"></div><div id="prog"></div>
<div id="bar"><button id="bp" aria-label="Reproducir">▶</button><span id="tt"></span><button id="bs">Escenas</button><button id="bg" hidden>Giroscopio</button><button id="bvr" hidden>VR</button><button id="bf">⛶</button></div>
<div id="scenes" hidden></div><div id="card" hidden><h2></h2><p></p><button>Cerrar</button></div>
<div id="start"><div><h1>${esc(tour.title || 'Experiencia 360')}</h1><p>Mira alrededor y toca los puntos para explorar.</p><button id="go">▶ Empezar</button><button id="govr" hidden>◐ Ver en VR</button></div></div>
<div id="st" hidden></div>
<video id="v" src="${esc(tour.video || 'film.mp4')}" playsinline webkit-playsinline preload="auto" hidden></video>
<script>
const T=${T};const $=s=>document.querySelector(s);const v=$('#v'),cv=$('#cv');const D=Math.PI/180;
const gl=cv.getContext('webgl',{antialias:false,xrCompatible:true});
// ---- programs: the sphere (any camera: a ray per pixel from an inverse matrix) and flat sprites (hotspots, cards, pointer)
const sh=(t,s)=>{const o=gl.createShader(t);gl.shaderSource(o,s);gl.compileShader(o);return o};
const prog=(vs,fs)=>{const p=gl.createProgram();gl.attachShader(p,sh(gl.VERTEX_SHADER,vs));gl.attachShader(p,sh(gl.FRAGMENT_SHADER,fs));gl.linkProgram(p);return p};
const pr=prog('attribute vec2 p;varying vec2 q;void main(){q=p;gl_Position=vec4(p,0.999,1.);}',
 'precision highp float;varying vec2 q;uniform sampler2D t;uniform mat4 I;void main(){vec4 h=I*vec4(q,1.,1.);vec3 d=normalize(h.xyz/h.w);d.z=-d.z;float lon=atan(d.x,d.z),lat=asin(clamp(d.y,-1.,1.));gl_FragColor=texture2D(t,vec2(lon/6.2831853+.5,.5-lat/3.14159265));}');
const ps=prog('attribute vec2 p;uniform mat4 M;varying vec2 q;void main(){q=p*.5+.5;gl_Position=M*vec4(p,0.,1.);}',
 'precision mediump float;varying vec2 q;uniform sampler2D t;uniform float a;void main(){vec4 c=texture2D(t,vec2(q.x,1.-q.y));gl_FragColor=vec4(c.rgb,c.a*a);}');
const quad=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,quad);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
const U=(p,n)=>gl.getUniformLocation(p,n);const uI=U(pr,'I'),uM=U(ps,'M'),uA=U(ps,'a');
function texOf(src){const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);for(const [k,w] of [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,k,w);
 if(src)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,src);else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([10,10,14,255]));return t}
const tx=texOf(null);
// ---- small 4x4 maths (column-major, like WebGL)
const mul=(a,b)=>{const o=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++){let s=0;for(let k=0;k<4;k++)s+=a[k*4+r]*b[c*4+k];o[c*4+r]=s}return o};
function inv(m){const o=new Float32Array(16);const [a00,a01,a02,a03,a10,a11,a12,a13,a20,a21,a22,a23,a30,a31,a32,a33]=m;const b00=a00*a11-a01*a10,b01=a00*a12-a02*a10,b02=a00*a13-a03*a10,b03=a01*a12-a02*a11,b04=a01*a13-a03*a11,b05=a02*a13-a03*a12,b06=a20*a31-a21*a30,b07=a20*a32-a22*a30,b08=a20*a33-a23*a30,b09=a21*a32-a22*a31,b10=a21*a33-a23*a31,b11=a22*a33-a23*a32;let det=b00*b11-b01*b10+b02*b09+b03*b08-b04*b07+b05*b06;if(!det)return m;det=1/det;
 o[0]=(a11*b11-a12*b10+a13*b09)*det;o[1]=(a02*b10-a01*b11-a03*b09)*det;o[2]=(a31*b05-a32*b04+a33*b03)*det;o[3]=(a22*b04-a21*b05-a23*b03)*det;o[4]=(a12*b08-a10*b11-a13*b07)*det;o[5]=(a00*b11-a02*b08+a03*b07)*det;o[6]=(a32*b02-a30*b05-a33*b01)*det;o[7]=(a20*b05-a22*b02+a23*b01)*det;o[8]=(a10*b10-a11*b08+a13*b06)*det;o[9]=(a01*b08-a00*b10-a03*b06)*det;o[10]=(a30*b04-a31*b02+a33*b00)*det;o[11]=(a21*b02-a20*b04-a23*b00)*det;o[12]=(a11*b07-a10*b09-a12*b06)*det;o[13]=(a00*b09-a01*b07+a02*b06)*det;o[14]=(a31*b01-a30*b03-a32*b00)*det;o[15]=(a20*b03-a21*b01+a22*b00)*det;return o}
const rotOnly=m=>{const o=new Float32Array(m);o[12]=o[13]=o[14]=0;return o};
const persp=(fy,a)=>{const f=1/Math.tan(fy/2),n=.05,fr=100;return new Float32Array([f/a,0,0,0,0,f,0,0,0,0,(fr+n)/(n-fr),-1,0,0,2*fr*n/(n-fr),0])};
// tour direction (x right, y up, z forward) <-> WebGL/XR world (x right, y up, -z forward)
const dirLL=(lon,lat)=>[Math.cos(lat*D)*Math.sin(lon*D),Math.sin(lat*D),Math.cos(lat*D)*Math.cos(lon*D)];
const llOf=d=>[Math.atan2(d[0],d[2])/D,Math.asin(Math.max(-1,Math.min(1,d[1])))/D];
let yaw=(T.start_view?.lon||0)*D,pitch=(T.start_view?.lat||0)*D,fov=95,gyro=null,choose=null,bad=0;
// screen camera as a world matrix (rotation only): forward = dirLL(yaw, pitch) in tour space
function screenView(){const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);const F=[cp*sy,sp,cp*cy],R=[cy,0,-sy],Up=[-sp*sy,cp,-sp*cy];
 // camera->world in XR coords: columns right, up, back(= -forward) with z flipped
 return new Float32Array([R[0],R[1],-R[2],0,Up[0],Up[1],-Up[2],0,-F[0],-F[1],F[2],0,0,0,0,1])}
function resize(){const d=Math.min(devicePixelRatio,2);cv.width=innerWidth*d;cv.height=innerHeight*d}addEventListener('resize',resize);resize();
let drag=null;cv.addEventListener('pointerdown',e=>{drag={x:e.clientX,y:e.clientY,yaw,pitch};cv.setPointerCapture(e.pointerId)});cv.addEventListener('pointermove',e=>{if(!drag)return;const k=fov*D/innerHeight;yaw=drag.yaw-(e.clientX-drag.x)*k;pitch=Math.max(-1.5,Math.min(1.5,drag.pitch+(e.clientY-drag.y)*k))});cv.addEventListener('pointerup',()=>drag=null);
cv.addEventListener('wheel',e=>{e.preventDefault();fov=Math.max(40,Math.min(120,fov*(e.deltaY>0?1.06:.94)))},{passive:false});
const scene=t=>T.scenes.find(s=>t>=s.start&&t<s.end)||T.scenes[T.scenes.length-1];
// ---- statistics (anonymous): one session per visit, kept in this browser (+ optional webhook)
const SK='sgxstats_'+(T.tour_id||T.title||'tour');const ses={id:'s'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),start:new Date().toISOString(),device:/Mobi|Android|iPhone|iPad/.test(navigator.userAgent)?'mobile':'desktop',scenes:{},gaze:{},hotspots:{},vr:false,completed:false,seconds:0};
let started=false;const bin=(lon,lat)=>{const a=Math.min(35,Math.max(0,Math.floor((lon+180)/10))),b=Math.min(17,Math.max(0,Math.floor((90-lat)/10)));return a+','+b};
function sample(dt,lon,lat){if(!started||v.paused)return;const s=scene(v.currentTime);if(!s)return;ses.seconds+=dt;ses.scenes[s.id]=(ses.scenes[s.id]||0)+dt;const g=ses.gaze[s.id]||(ses.gaze[s.id]={});const k=bin(lon,lat);g[k]=(g[k]||0)+1}
function saveStats(final){if(!started)return;ses.end=new Date().toISOString();let all=[];try{all=JSON.parse(localStorage.getItem(SK)||'[]')}catch(e){}const i=all.findIndex(x=>x.id===ses.id);const c=JSON.parse(JSON.stringify(ses));for(const k in c.scenes)c.scenes[k]=+c.scenes[k].toFixed(1);c.seconds=+c.seconds.toFixed(1);if(i>=0)all[i]=c;else all.push(c);if(all.length>800)all=all.slice(-800);try{localStorage.setItem(SK,JSON.stringify(all))}catch(e){}
 if(final&&T.stats?.endpoint&&navigator.sendBeacon){try{navigator.sendBeacon(T.stats.endpoint,new Blob([JSON.stringify({type:'${STATS_TYPE}',version:1,tour_id:T.tour_id,title:T.title,session:c})],{type:'text/plain'}))}catch(e){}}}
addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')saveStats(true)});addEventListener('pagehide',()=>saveStats(true));setInterval(()=>saveStats(false),15000);
function statsPanel(){const p=$('#st');let all=[];try{all=JSON.parse(localStorage.getItem(SK)||'[]')}catch(e){}const n=all.length,sec=all.reduce((a,s)=>a+(s.seconds||0),0);const hs={};for(const s of all)for(const k in s.hotspots||{})hs[k]=(hs[k]||0)+s.hotspots[k];
 const rows=T.hotspots.map(h=>'<tr><td>'+esc(h.title||h.action)+'</td><td>'+(hs[h.id]||0)+'</td></tr>').join('');
 p.innerHTML='<h2>Estadísticas de esta pantalla</h2><p>'+n+' visita(s) · '+Math.round(sec/60)+' min vistos · '+all.filter(s=>s.vr).length+' en VR</p><table>'+rows+'</table><p style="opacity:.7;font-size:12px">Datos anónimos guardados en este navegador. Descárgalos y arrástralos a SGX360 Studio (Estadísticas del tour) para ver el mapa de calor.</p><button id="sdl">↓ Descargar datos (.json)</button> <button id="sclr">Borrar</button> <button id="scl">Cerrar</button>';p.hidden=false;
 $('#sdl').onclick=()=>{const b=new Blob([JSON.stringify({type:'${STATS_TYPE}',version:1,tour_id:T.tour_id,title:T.title,scenes:T.scenes.map(s=>({id:s.id,name:s.name})),hotspots:T.hotspots.map(h=>({id:h.id,title:h.title,action:h.action})),exported:new Date().toISOString(),sessions:all})],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=('estadisticas_'+(T.title||'tour')).replace(/[^\\w\\-]+/g,'_')+'.json';document.body.append(a);a.click();a.remove()};
 $('#sclr').onclick=()=>{if(confirm('¿Borrar las estadísticas guardadas en este navegador?')){try{localStorage.removeItem(SK)}catch(e){}statsPanel()}};$('#scl').onclick=()=>{p.hidden=true;history.replaceState(null,'',location.pathname+location.search)}}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
if(/stats/.test(location.hash))statsPanel();addEventListener('hashchange',()=>{if(/stats/.test(location.hash))statsPanel()});
// ---- hotspots
const hsEls={};function hsEl(h){if(hsEls[h.id])return hsEls[h.id];const e=document.createElement('button');e.className='hs';e.textContent={go:'➜',info:'i',link:'↗',next:'»'}[h.action]||'•';e.setAttribute('aria-label',h.title||h.action);if(h.color)e.style.setProperty('--c1',h.color);if(h.title){const l=document.createElement('b');l.textContent=h.title;e.append(l)}e.onclick=ev=>{ev.stopPropagation();act(h)};$('#hsl').append(e);return hsEls[h.id]=e}
function at(tr,t){if(!tr.length)return null;let i=0;while(i<tr.length-1&&tr[i+1][0]<=t)i++;const a=tr[i],b=tr[Math.min(i+1,tr.length-1)];if(t<a[0]-.2||t>tr[tr.length-1][0]+.2)return null;const f=b[0]>a[0]?Math.min(1,Math.max(0,(t-a[0])/(b[0]-a[0]))):0;let dl=((b[1]-a[1]+540)%360)-180;return[a[1]+dl*f,a[2]+(b[2]-a[2])*f]}
let card=null;
function act(h){ses.hotspots[h.id]=(ses.hotspots[h.id]||0)+1;saveStats(false);
 if(h.action==='go'){const s=T.scenes.find(x=>x.id===h.target);if(s){choose=s.id;v.currentTime=s.start+.01;v.play()}}else if(h.action==='next'){const s=scene(v.currentTime);const i=T.scenes.indexOf(s);const n=T.scenes[i+1];if(n){choose=n.id;v.currentTime=n.start+.01;v.play()}}
 else if(h.action==='link'&&h.url){if(xr){card={title:h.title||'Enlace',text:'Abre este enlace fuera de VR:\\n'+h.url};v.pause();buildCard();}else window.open(h.url,'_blank','noopener')}
 else{$('#card h2').textContent=h.title||'';$('#card p').textContent=h.text||'';v.pause();$('#bp').textContent='▶';if(xr){card={title:h.title||'',text:h.text||''};buildCard()}else $('#card').hidden=false}}
$('#card button').onclick=()=>{$('#card').hidden=true;v.play();$('#bp').textContent='❚❚'};
const sl=$('#scenes');for(const s of T.scenes){const e=document.createElement('button');e.textContent=s.name;e.onclick=()=>{choose=s.id;v.currentTime=s.start+.01;v.play();sl.hidden=true};sl.append(e)}$('#bs').onclick=()=>sl.hidden=!sl.hidden;
$('#bp').onclick=()=>{if(v.paused){v.play();$('#bp').textContent='❚❚'}else{v.pause();$('#bp').textContent='▶'}};
$('#bf').onclick=()=>{const d=document.documentElement;(document.fullscreenElement?document.exitFullscreen():(d.requestFullscreen||d.webkitRequestFullscreen||(()=>{})).call(d))?.catch?.(()=>{})};
if(window.DeviceOrientationEvent&&('ontouchstart' in window))$('#bg').hidden=false;
$('#bg').onclick=async()=>{if(gyro){gyro=null;$('#bg').textContent='Giroscopio';return}try{if(DeviceOrientationEvent.requestPermission&&await DeviceOrientationEvent.requestPermission()!=='granted')return}catch(e){return}gyro={a0:null,y0:yaw};$('#bg').textContent='Giroscopio ✓'};
addEventListener('deviceorientation',e=>{if(!gyro||e.alpha==null)return;const o=(screen.orientation?.angle||window.orientation||0);if(gyro.a0==null)gyro.a0=e.alpha;yaw=gyro.y0-((e.alpha-gyro.a0)*D);const be=o===90||o===-90||o===270?Math.abs(e.gamma):e.beta;pitch=Math.max(-1.5,Math.min(1.5,(be-90)*D))});
const begin=()=>{$('#start').hidden=true;started=true;v.play().catch(()=>{v.muted=true;v.play()});$('#bp').textContent='❚❚'};$('#go').onclick=begin;
v.addEventListener('error',()=>{$('#start').hidden=false;$('#start p').textContent='No se pudo cargar film.mp4: debe estar junto a index.html.'});
// ---- sprites for VR (canvas textures): one per hotspot + pointer + info card
function canvasTex(w,h,draw){const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);return texOf(c)}
const spr={};function hsTex(h){if(spr[h.id])return spr[h.id];const col=h.color||'${c1}';spr[h.id]=canvasTex(256,320,(g,w)=>{g.lineWidth=14;g.strokeStyle=col;g.fillStyle='rgba(5,7,10,.8)';g.beginPath();g.arc(128,118,100,0,7);g.fill();g.stroke();g.fillStyle=col;g.font='800 110px system-ui';g.textAlign='center';g.textBaseline='middle';g.fillText({go:'➜',info:'i',link:'↗',next:'»'}[h.action]||'•',128,122);
 if(h.title){g.font='700 34px system-ui';const tw=Math.min(w-8,g.measureText(h.title.toUpperCase()).width+28);g.fillStyle='rgba(5,7,10,.88)';g.fillRect(128-tw/2,240,tw,56);g.fillStyle=col;g.fillRect(128-tw/2,292,tw,5);g.fillStyle='#fff';g.fillText(h.title.toUpperCase(),128,269,w-20)}});return spr[h.id]}
const dotTex=canvasTex(64,64,(g)=>{g.strokeStyle='#fff';g.lineWidth=7;g.beginPath();g.arc(32,32,22,0,7);g.stroke();g.fillStyle='${c1}';g.beginPath();g.arc(32,32,9,0,7);g.fill()});
let cardTex=null,cardM=null;
function wrapText(g,t,x,y,maxW,lh,maxL){const words=String(t).split(/\\s+/);let line='',n=0;for(const w of words){const tt=line?line+' '+w:w;if(g.measureText(tt).width>maxW&&line){g.fillText(line,x,y+n*lh);n++;line=w;if(n>=maxL)return}else line=tt}if(line&&n<maxL)g.fillText(line,x,y+n*lh)}
function buildCard(){cardTex=canvasTex(1024,640,(g,w,h)=>{g.fillStyle='rgba(5,7,10,.95)';g.fillRect(0,0,w,h);g.fillStyle='${c1}';g.fillRect(0,0,w,14);g.fillStyle='#fff';g.font='800 56px system-ui';g.fillText(String(card.title).toUpperCase(),48,104,w-96);g.font='36px system-ui';g.fillStyle='rgba(255,255,255,.9)';for(const [i,p] of String(card.text).split('\\n').entries())wrapText(g,p,48,180+i*48,w-96,48,8);g.fillStyle='${c1}';g.font='700 30px system-ui';g.fillText('GATILLO = SEGUIR',48,h-44)});cardM=null}
function drawSprite(VP,tex,pos,size,alpha,aspect=1){const z=[-pos[0],-pos[1],-pos[2]];const n=Math.hypot(...z);const f=[z[0]/n,z[1]/n,z[2]/n];let r=[f[2],0,-f[0]];const rn=Math.hypot(r[0],r[2])||1;r=[r[0]/rn,0,r[2]/rn];const u=[f[1]*r[2]-f[2]*r[1],f[2]*r[0]-f[0]*r[2],f[0]*r[1]-f[1]*r[0]];
 const sx=size*aspect,sy=size;const Mo=new Float32Array([r[0]*sx,r[1]*sx,r[2]*sx,0,u[0]*sy,u[1]*sy,u[2]*sy,0,f[0],f[1],f[2],0,pos[0],pos[1],pos[2],1]);gl.uniformMatrix4fv(uM,false,mul(VP,Mo));gl.uniform1f(uA,alpha);gl.bindTexture(gl.TEXTURE_2D,tex);gl.drawArrays(gl.TRIANGLE_STRIP,0,4)}
// ---- one frame, for one eye (or the screen)
function drawView(P,camWorld,t,hover){gl.useProgram(pr);gl.bindBuffer(gl.ARRAY_BUFFER,quad);const l=gl.getAttribLocation(pr,'p');gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,2,gl.FLOAT,false,0,0);
 gl.uniformMatrix4fv(uI,false,mul(rotOnly(camWorld),inv(P)));gl.bindTexture(gl.TEXTURE_2D,tx);gl.disable(gl.BLEND);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
 if(!xr)return;gl.useProgram(ps);const l2=gl.getAttribLocation(ps,'p');gl.enableVertexAttribArray(l2);gl.vertexAttribPointer(l2,2,gl.FLOAT,false,0,0);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
 const VP=mul(P,inv(rotOnly(camWorld)));
 for(const h of live){const d=h.d;const s=h.id===hover?.62:.5;drawSprite(VP,hsTex(h),[d[0]*4,d[1]*4,-d[2]*4],s,1,256/320)}
 if(ray)drawSprite(VP,dotTex,[ray[0]*3.9,ray[1]*3.9,-ray[2]*3.9],.07,1);
 if(card&&cardTex){if(!cardM)cardM=headFwd.slice();drawSprite(VP,cardTex,[cardM[0]*2.4,cardM[1]*2.4+0.1,-cardM[2]*2.4],.55,1,1024/640)}}
let live=[],ray=null,xr=null,xrRef=null,headFwd=[0,0,1],lastT=0,lastHs=null;
function update(t){live=[];for(const h of T.hotspots){const on=t>=h.start&&t<h.end;const ll=on&&at(h.track,t);if(ll)live.push({...h,d:dirLL(ll[0],ll[1])})}}
function pick(dir){let best=null,bd=Math.cos(7.5*D);for(const h of live){const c=h.d[0]*dir[0]+h.d[1]*dir[1]+h.d[2]*dir[2];if(c>bd){bd=c;best=h}}return best}
function frame(){requestAnimationFrame(frame);if(xr)return;const t=v.currentTime||0;upload();loop(t);update(t);
 gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,cv.width,cv.height);const a=cv.width/cv.height;const cw=screenView();drawView(persp(fov*D,a),cw,t,null);
 const now=performance.now();sample(lastT?Math.min(.25,(now-lastT)/1000):0,yaw/D,pitch/D);lastT=now;
 const F=[cw[8]*-1,cw[9]*-1,cw[10]],R=[cw[0],cw[1],-cw[2]],Up=[cw[4],cw[5],-cw[6]];const th=Math.tan(fov*D/2);
 for(const h of T.hotspots){const e=hsEl(h);const L=live.find(x=>x.id===h.id);if(!L){e.hidden=true;continue}const d=L.d;const z=d[0]*F[0]+d[1]*F[1]+d[2]*F[2];if(z<.05){e.hidden=true;continue}const x=(d[0]*R[0]+d[1]*R[1]+d[2]*R[2])/z/(th*a),y=(d[0]*Up[0]+d[1]*Up[1]+d[2]*Up[2])/z/th;if(Math.abs(x)>1.2||Math.abs(y)>1.2){e.hidden=true;continue}
  e.hidden=false;e.style.left=((x*.5+.5)*innerWidth)+'px';e.style.top=((.5-y*.5)*innerHeight)+'px'}
 const s=scene(t);$('#tt').textContent=(s?s.name+' · ':'')+(T.title||'');$('#prog').style.width=(100*t/(v.duration||T.duration||1))+'%'}
function upload(){if(v.readyState>=2&&!bad){try{gl.bindTexture(gl.TEXTURE_2D,tx);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,v)}catch(e){bad=1;$('#tt').textContent='';$('#start').hidden=false;$('#start p').textContent='Abre esta carpeta desde un servidor web o súbela a tu dominio (el navegador no deja leer el video como archivo local).'}}}
function loop(t){const s=scene(t);if(s&&s.hold==='loop'&&!v.paused&&t>=s.end-.08){v.currentTime=s.start+.01}if(v.duration&&t>=v.duration-.15)ses.completed=true}
frame();v.addEventListener('ended',()=>{ses.completed=true;saveStats(false);$('#bp').textContent='↺';v.currentTime=0;v.pause()});
// ---- VR (WebXR): the sphere per eye, hotspots as floating discs, controller ray + trigger
async function setupXR(){let ok=false;try{ok=!!navigator.xr&&await navigator.xr.isSessionSupported('immersive-vr')}catch(e){ok=false}if(!ok)return;$('#bvr').hidden=false;$('#govr').hidden=false;$('#bvr').onclick=enterVR;$('#govr').onclick=()=>{begin();enterVR()}}
async function enterVR(){if(xr){xr.end();return}try{const s=await navigator.xr.requestSession('immersive-vr',{optionalFeatures:['local-floor']});if(gl.makeXRCompatible){try{await gl.makeXRCompatible()}catch(e){console.warn('makeXRCompatible',e)}}xr=s;ses.vr=true;started=true;$('#start').hidden=true;
 s.updateRenderState({baseLayer:new XRWebGLLayer(s,gl)});xrRef=await s.requestReferenceSpace('local');s.addEventListener('select',onSelect);s.addEventListener('end',()=>{xr=null;card=null;cardTex=null;$('#bvr').textContent='VR';resize()});$('#bvr').textContent='Salir VR';
 if(v.paused)v.play().catch(()=>{v.muted=true;v.play()});s.requestAnimationFrame(xrFrame)}catch(e){console.warn(e);$('#tt').textContent='No se pudo entrar en VR: '+e.message}}
let hoverH=null;
function onSelect(){if(card){card=null;cardTex=null;v.play();return}if(hoverH){act(hoverH);return}if(v.paused)v.play();else v.pause()}
function xrFrame(time,fr){const s=fr.session;s.requestAnimationFrame(xrFrame);const pose=fr.getViewerPose(xrRef);if(!pose)return;const L=s.renderState.baseLayer;gl.bindFramebuffer(gl.FRAMEBUFFER,L.framebuffer);gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
 const t=v.currentTime||0;upload();loop(t);update(t);
 const hm=pose.transform.matrix;headFwd=[-hm[8],-hm[9],hm[10]];const [hl,hb]=llOf(headFwd);const now=performance.now();sample(lastT?Math.min(.25,(now-lastT)/1000):0,hl,hb);lastT=now;
 ray=null;hoverH=null;for(const src of s.inputSources){if(!src.targetRaySpace)continue;const rp=fr.getPose(src.targetRaySpace,xrRef);if(!rp)continue;const m=rp.transform.matrix;const d=[-m[8],-m[9],m[10]];ray=d;hoverH=pick(d);if(src.handedness==='right')break}
 if(!ray){ray=headFwd;hoverH=null}
 for(const view of pose.views){const vp=L.getViewport(view);gl.viewport(vp.x,vp.y,vp.width,vp.height);drawView(view.projectionMatrix,view.transform.matrix,t,hoverH&&hoverH.id)}}
setupXR();
</script></body></html>`;
}
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
