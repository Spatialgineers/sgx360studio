// Headless overlay renderer: renders the OverlayScene to a premultiplied RGBA equirect frame and POSTs the raw bytes
// to the engine (which writes lossless PNGs). Driven by Python/Playwright: await window.sgxReady; await renderFrame(k).
import * as THREE from 'three';
import { OverlayScene, Portal, portalState } from './scene.js';
import { buildTimeline, transitionAt } from './timeline.js';

const q = new URLSearchParams(location.search);
const W = +(q.get('w') || 2048), H = W / 2;
const FACE = +(q.get('face') || Math.round(W / 2));

async function boot() {
  const project = await (await fetch('/api/project')).json();
  const analyses = {};
  for (const c of project.clips) if (c.kind !== 'title') analyses[c.id] = await (await fetch('/project/' + c.analysis)).json();
  const tl = buildTimeline(project, analyses);
  const os = new OverlayScene({ project, analyses, timeline: tl, urlFor: (p) => (String(p).startsWith('brand/') ? '/web/' + p : '/project/' + p) });
  await os.load();
  os.setPxScale(FACE / 2);                                   // 90deg face => f = S/2 px

  const canvas = document.getElementById('c'); canvas.width = W; canvas.height = H;
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, preserveDrawingBuffer: true, premultipliedAlpha: true });
  renderer.setPixelRatio(1); renderer.setSize(W, H, false);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.setClearColor(0x000000, 0);
  renderer.autoClear = true;

  const cubeRT = new THREE.WebGLCubeRenderTarget(FACE, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const cubeCam = new THREE.CubeCamera(0.1, 200, cubeRT);
  cubeCam.position.set(0, 0, 0);

  // equirect pass: output pixel -> (lon,lat) -> our dir -> three dir (z flipped) -> cube sample
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { tCube: { value: cubeRT.texture } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform samplerCube tCube; varying vec2 vUv;
      void main(){
        float lon = (vUv.x - 0.5) * 6.2831853; float lat = (vUv.y - 0.5) * 3.1415927;
        vec3 d = vec3(cos(lat) * sin(lon), sin(lat), -cos(lat) * cos(lon));
        gl_FragColor = textureCube(tCube, d);
      }`,
  }));
  const post = new THREE.Scene(); post.add(quad);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const gl = renderer.getContext();
  const buf = new Uint8Array(W * H * 4);

  // portal transitions: the portal mesh is rendered to an equirect MASK (white = next clip shows through); Python mixes A/B with it
  const urlFor = (p) => (String(p).startsWith('brand/') ? '/web/' + p : '/project/' + p);
  const maskScene = new THREE.Scene(); const maskMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  const portals = {};
  const portalFor = async (params) => {
    const P = new Portal(params, urlFor); if (portals[P.key]) return portals[P.key];
    await P.load(); P.setMaterial(maskMat); maskScene.add(P.root); return (portals[P.key] = P);
  };
  window.renderFrame = async (k, post_url) => {
    const tr = transitionAt(tl, k);
    if (tr && tr.type === 'portal_mesh') {
      const st = portalState(tr.params, tr.p);
      if (st.full) buf.fill(255);
      else {
        const P = await portalFor(tr.params); Object.values(portals).forEach((x) => { x.root.visible = false; }); P.apply(st);
        cubeCam.update(renderer, maskScene);
        renderer.setRenderTarget(null); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(post, cam);
        gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      }
      const rm = await fetch(`/api/overlay_frame?k=${k}&w=${W}&h=${H}&kind=mask`, { method: 'POST', body: buf });
      if (!rm.ok) throw new Error('mask upload failed ' + rm.status);
    }
    os.update(k);
    const anyVisible = os.items.some((it) => it.root.visible);
    if (!anyVisible) return { visible: false };
    cubeCam.update(renderer, os.scene);
    renderer.setRenderTarget(null); renderer.setClearColor(0x000000, 0); renderer.clear();
    renderer.render(post, cam);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    const r = await fetch(`/api/overlay_frame?k=${k}&w=${W}&h=${H}`, { method: 'POST', body: buf });
    if (!r.ok) throw new Error('frame upload failed ' + r.status);
    return { visible: true };
  };
  window.sgxInfo = { total: tl.total, fps: tl.fps, W, H, FACE, renderer: gl.getParameter(gl.RENDERER) };
  return true;
}
window.sgxReady = boot().catch((e) => { console.error('BOOT FAILED', e); throw e; });
