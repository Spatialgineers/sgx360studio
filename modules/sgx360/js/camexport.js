// Export the film's camera motion for Blender / any 3D app: one rotation per output frame.
//  'film'     = how the exported 360 film is oriented in the scene (stabilization + leveling + recorded camera / aim keys)
//  'original' = the physical 360 camera's rotation as analysed (shake included), for matching CG to the raw footage
//  'sphere'   = a camera inside a sphere that shows the RAW video (SGX360_Builder): it turns with the shake so the render
//               comes out stabilized and aimed exactly like the web film (output -> raw camera = Q · S'^T)
// Rotation only: the analysis estimates orientation, not position. Formats: Blender Python script (.py) and glTF (.glb).
import { qtoMatrix, qconj } from './plan.js';
import { activeAt, srcF } from './timeline.js';

// SPEC basis (x right, y up, z forward; see plan.js) -> target world basis, then camera local axes -> world columns
const mul3 = (A, B) => { const C = new Array(9).fill(0); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) C[r * 3 + c] += A[r * 3 + k] * B[k * 3 + c]; return C; };
const P_BLENDER = [1, 0, 0, 0, 0, 1, 0, 1, 0];          // (x, y, z)_spec -> (x, z, y): right, forward, up (Z up)
const P_GLTF = [1, 0, 0, 0, 1, 0, 0, 0, -1];            // (x, y, -z): Y up, -Z forward
const FLIPZ = [1, 0, 0, 0, 1, 0, 0, 0, -1];             // camera local: looks down -Z, +Y up (Blender and glTF agree)
function matToQuat(m) {                                 // row-major 3x3 -> [x, y, z, w]
  const [a, b, c, d, e, f, g, h, i] = m; const t = a + e + i; let x, y, z, w;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; w = s / 4; x = (h - f) / s; y = (c - g) / s; z = (d - b) / s; }
  else if (a > e && a > i) { const s = Math.sqrt(1 + a - e - i) * 2; w = (h - f) / s; x = s / 4; y = (b + d) / s; z = (c + g) / s; }
  else if (e > i) { const s = Math.sqrt(1 + e - a - i) * 2; w = (c - g) / s; x = (b + d) / s; y = s / 4; z = (f + h) / s; }
  else { const s = Math.sqrt(1 + i - a - e) * 2; w = (d - b) / s; x = (c + g) / s; y = (f + h) / s; z = s / 4; }
  const n = Math.hypot(x, y, z, w); return [x / n, y / n, z / n, w / n];
}

// -> {fps, frames, quats: [[x,y,z,w] per frame]} in the target convention
export function cameraTrack(tl, which = 'film', target = 'blender', k0 = 0, k1 = tl.total) {
  const P = target === 'gltf' ? P_GLTF : P_BLENDER; const out = []; let prev = null;
  for (let k = k0; k < k1; k++) {
    const act = activeAt(tl, k); const c = act[act.length - 1]; let q = [0, 0, 0, 1];
    if (c) { const f = Math.min(Math.max(Math.round(srcF(c, k)), 0), c.plan.n - 1); q = which === 'original' ? qconj(c.plan.Q[f]) : which === 'sphere' ? (c.plan.Mq?.[f] || [0, 0, 0, 1]) : qconj(c.plan.Sp[f]); }
    const R = qtoMatrix(q);                                  // camera/output -> world (SPEC)
    let qq = matToQuat(mul3(mul3(P, R), FLIPZ));
    if (prev && qq[0] * prev[0] + qq[1] * prev[1] + qq[2] * prev[2] + qq[3] * prev[3] < 0) qq = qq.map((v) => -v);   // keep the path continuous
    out.push(qq); prev = qq;
  }
  return { fps: tl.fps, frames: out.length, quats: out };
}

export function blenderScript(track, o = {}) {
  const name = (o.name || 'SGX360_Cam').replace(/[^\w]+/g, '_');
  const Q = track.quats.map((q) => `(${q[3].toFixed(6)},${q[0].toFixed(6)},${q[1].toFixed(6)},${q[2].toFixed(6)})`);
  const rows = []; for (let i = 0; i < Q.length; i += 8) rows.push(Q.slice(i, i + 8).join(','));
  return `# SGX360 Studio — camera motion for Blender (generated ${new Date().toISOString().slice(0, 10)})
# ${o.label || 'Film camera'} · ${track.frames} frames @ ${track.fps} fps · rotation only (the 360 analysis has no position)
# Use: Blender > Scripting > Open this file > Run Script. Creates the empty "${name}_Rig" with the camera "${name}" inside:
# move / rotate the rig to place the camera in your scene; the camera keeps the film's motion. Frame 1 = start of the film.
# The camera is set to an equirectangular panorama (Cycles) so a render lines up with the 360 film; switch it to
# Perspective if you only want the motion.
import bpy

FPS = ${track.fps}
NAME = "${name}"
Q = [  # (w, x, y, z) per frame
${rows.join(',\n')}
]

scn = bpy.context.scene
scn.render.fps = int(round(FPS)); scn.render.fps_base = scn.render.fps / FPS
scn.frame_start = 1; scn.frame_end = len(Q)
data = bpy.data.cameras.new(NAME)
try:
    data.type = 'PANO'
    try: data.panorama_type = 'EQUIRECTANGULAR'          # Blender 4.x+
    except Exception: data.cycles.panorama_type = 'EQUIRECTANGULAR'   # Blender 3.x
    scn.render.engine = 'CYCLES'
    scn.render.resolution_x, scn.render.resolution_y = ${o.width || 3840}, ${(o.width || 3840) / 2}
except Exception as e:
    print('SGX360: panorama not set:', e)
rig = bpy.data.objects.new(NAME + "_Rig", None); rig.empty_display_type = 'ARROWS'
cam = bpy.data.objects.new(NAME, data); cam.parent = rig
for ob in (rig, cam): scn.collection.objects.link(ob)
cam.rotation_mode = 'QUATERNION'
for i, q in enumerate(Q):
    cam.rotation_quaternion = q
    cam.keyframe_insert(data_path="rotation_quaternion", frame=i + 1)
scn.camera = cam
print("SGX360: camera", NAME, "with", len(Q), "frames")
`;
}

// glTF 2.0 binary: a rig node with an animated camera (LINEAR quaternion samples, one per frame)
export function cameraGlb(track, o = {}) {
  const n = track.frames; const times = new Float32Array(n), rots = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { times[i] = i / track.fps; rots.set(track.quats[i], i * 4); }
  const bin = new Uint8Array(times.byteLength + rots.byteLength); bin.set(new Uint8Array(times.buffer), 0); bin.set(new Uint8Array(rots.buffer), times.byteLength);
  const name = o.name || 'SGX360_Cam';
  const json = {
    asset: { version: '2.0', generator: 'SGX360 Studio' }, scene: 0, scenes: [{ name: 'SGX360', nodes: [0] }],
    nodes: [{ name: name + '_Rig', children: [1] }, { name, camera: 0, rotation: Array.from(track.quats[0] || [0, 0, 0, 1]) }],
    cameras: [{ name, type: 'perspective', perspective: { yfov: 1.48, znear: 0.01, zfar: 1000, aspectRatio: 16 / 9 } }],
    buffers: [{ byteLength: bin.byteLength }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: times.byteLength }, { buffer: 0, byteOffset: times.byteLength, byteLength: rots.byteLength }],
    accessors: [{ bufferView: 0, componentType: 5126, count: n, type: 'SCALAR', min: [0], max: [times[n - 1] || 0] }, { bufferView: 1, componentType: 5126, count: n, type: 'VEC4' }],
    animations: [{ name: name + '_Motion', channels: [{ sampler: 0, target: { node: 1, path: 'rotation' } }], samplers: [{ input: 0, output: 1, interpolation: 'LINEAR' }] }],
  };
  let js = new TextEncoder().encode(JSON.stringify(json)); const jpad = (4 - (js.length % 4)) % 4;
  if (jpad) { const t = new Uint8Array(js.length + jpad).fill(0x20); t.set(js); js = t; }
  const bpad = (4 - (bin.length % 4)) % 4; const total = 12 + 8 + js.length + 8 + bin.length + bpad;
  const buf = new ArrayBuffer(total); const dv = new DataView(buf); const u8 = new Uint8Array(buf);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, js.length, true); dv.setUint32(16, 0x4e4f534a, true); u8.set(js, 20);
  const b0 = 20 + js.length; dv.setUint32(b0, bin.length + bpad, true); dv.setUint32(b0 + 4, 0x004e4942, true); u8.set(bin, b0 + 8);
  return new Blob([buf], { type: 'model/gltf-binary' });
}
