// onnx-lite: a tiny ONNX graph runner on TensorFlow.js / WebGL (no WebAssembly), shared with FOOH Lab. Graphs are converted
// offline to JSON + fp16 weights (base64 text parts, because static hosts and artifacts only serve web types).
// Models used: YOLOX-S (people boxes) and EfficientSAM-Ti (silhouettes), both Apache-2.0. TF.js is Apache-2.0.
const F16 = (() => { const t = new Float32Array(65536); for (let h = 0; h < 65536; h++) { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023; t[h] = e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15); } return t; })();
export async function onnxLoad(base, name, onProgress) {
  const tf = window.tf, j = await (await fetch(base + name + '.json')).json();
  const parts = [];
  for (let i = 0; i < j.parts; i++) { const r = await fetch(base + name + '.' + i + '.txt'); if (!r.ok) throw new Error('modelo ' + r.status); parts.push((await r.text()).trim()); onProgress && onProgress((i + 1) / j.parts); }
  const bin = atob(parts.join('')), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const u16 = new Uint16Array(u8.buffer), C = new Map();
  for (const [k, c] of Object.entries(j.consts)) {
    let t;
    if (c.dtype === 'f16') { const f = new Float32Array(c.n), o = c.o / 2; for (let i = 0; i < c.n; i++) f[i] = F16[u16[o + i]]; t = tf.tensor(f, c.shape, 'float32'); }
    else if (c.dtype === 'f32') t = tf.tensor(Float32Array.from(c.v), c.shape, 'float32');
    else t = { int: true, v: c.v, shape: c.shape };
    C.set(k, t);
  }
  return new OnnxNet(j, C);
}
const NHWC = [0, 2, 3, 1], NCHW = [0, 3, 1, 2], AX4 = [0, 3, 1, 2]; // nchw axis -> nhwc axis
export class OnnxNet {
  constructor(j, C) {
    this.j = j; this.C = C; this.cache = new Map();
    const last = new Map(); j.nodes.forEach((n, i) => n.in.forEach(x => last.set(x, i))); this.last = last;
  }
  ints(name) { const c = this.C.get(name); if (!c || !c.int) { if (c && c.dataSync) return Array.from(c.dataSync()).map(Math.round); throw new Error('const ' + name); } return c.v; }
  conv(n) { // HWIO filter (or depthwise) cached
    const key = 'f:' + n.in[1]; if (this.cache.has(key)) return this.cache.get(key);
    const tf = window.tf, W = this.C.get(n.in[1]), [O, Ig] = W.shape, g = n.a.group || 1;
    let r;
    if (g === 1) r = { kind: 'conv', f: tf.transpose(W, [2, 3, 1, 0]) };
    else if (Ig === 1) { const cin = g, mult = O / g; r = { kind: 'dw', f: tf.transpose(tf.reshape(W, [cin, mult, W.shape[2], W.shape[3]]), [2, 3, 0, 1]) }; }
    else throw new Error('group conv');
    window.tf.keep(r.f); r.b = n.in[2] ? this.C.get(n.in[2]) : null; this.cache.set(key, r); return r;
  }
  run(feeds) {
    const tf = window.tf, V = new Map(), j = this.j, keepOut = new Set(j.outputs);
    for (const [k, t] of Object.entries(feeds)) V.set(k, { t, nhwc: false, feed: true });
    const get = name => { if (V.has(name)) return V.get(name); const c = this.C.get(name); if (c) return { t: c, nhwc: false, c: true, name }; if (name === '') return null; throw new Error('falta ' + name); };
    const self = this;
    j.nodes.forEach((n, idx) => {
      const ins = n.in.map(get);
      const outs = tf.tidy(() => { const r = self.op(n, ins); return Array.isArray(r) ? r : [r]; });
      n.out.forEach((o, k) => { if (outs[k]) V.set(o, outs[k]); });
      for (const x of n.in) { if (this.last.get(x) === idx && V.has(x) && !keepOut.has(x)) { const v = V.get(x); if (!v.feed && v.t && v.t.dispose) v.t.dispose(); V.delete(x); } }
    });
    return j.outputs.map(o => { const v = V.get(o); return v.nhwc ? tf.tidy(() => tf.transpose(v.t, NCHW)) : v.t; });
  }
  nchw(v) { return v.nhwc ? window.tf.transpose(v.t, NCHW) : v.t; }
  nhwc(v) { return v.nhwc ? v.t : window.tf.transpose(v.t, NHWC); }
  keepC(key, fn) { if (!this.cache.has(key)) this.cache.set(key, window.tf.keep(fn())); return this.cache.get(key); }
  op(n, I) {
    const tf = window.tf, a = n.a || {}, R = (t, nhwc = false) => ({ t, nhwc });
    switch (n.op) {
      case 'Conv': {
        const x = this.nhwc(I[0]), f = this.conv(n), p = a.pads || [0, 0, 0, 0], s = a.strides || [1, 1], d = a.dilations || [1, 1];
        const xp = p.some(v => v) ? tf.pad(x, [[0, 0], [p[0], p[2]], [p[1], p[3]], [0, 0]]) : x;
        let y = f.kind === 'conv' ? tf.conv2d(xp, f.f, s, 'valid', 'NHWC', d) : tf.depthwiseConv2d(xp, f.f, s, 'valid', 'NHWC', d);
        if (f.b) y = tf.add(y, f.b); return R(y, true);
      }
      case 'ConvTranspose': {
        const x = this.nhwc(I[0]), W = I[1].t, s = a.strides || [1, 1], k = a.kernel_shape || [W.shape[2], W.shape[3]], p = a.pads || [0, 0, 0, 0];
        const f = this.keepC('ct:' + n.in[1], () => tf.transpose(W, [2, 3, 1, 0]));
        const [N, H, Wd] = x.shape, oh = (H - 1) * s[0] + k[0], ow = (Wd - 1) * s[1] + k[1];
        let y = tf.conv2dTranspose(x, f, [N, oh, ow, W.shape[1]], s, 'valid');
        if (p.some(v => v)) y = tf.slice(y, [0, p[0], p[1], 0], [N, oh - p[0] - p[2], ow - p[1] - p[3], W.shape[1]]);
        if (I[2]) y = tf.add(y, I[2].t); return R(y, true);
      }
      case 'MaxPool': {
        const x = this.nhwc(I[0]), k = a.kernel_shape, s = a.strides || [1, 1], p = a.pads || [0, 0, 0, 0];
        const xp = p.some(v => v) ? tf.pad(x, [[0, 0], [p[0], p[2]], [p[1], p[3]], [0, 0]], -1e9) : x;
        return R(tf.maxPool(xp, k, s, 'valid'), true);
      }
      case 'Resize': {
        const x = I[0]; let sizes = null;
        if (I[3]) sizes = this.ints(n.in[3]); else if (I[2]) { const sc = Array.from(I[2].t.dataSync ? I[2].t.dataSync() : this.ints(n.in[2])); const sh = x.nhwc ? [x.t.shape[0], x.t.shape[3], x.t.shape[1], x.t.shape[2]] : x.t.shape; sizes = sh.map((d, i) => Math.floor(d * sc[i])); }
        const t = this.nhwc(x), [h, w] = [sizes[2], sizes[3]], ct = a.coordinate_transformation_mode || 'half_pixel';
        if (h === t.shape[1] && w === t.shape[2]) return R(tf.clone(t), true);
        const ac = ct === 'align_corners', hp = ct === 'half_pixel' || ct === 'pytorch_half_pixel';
        return R(a.mode === 'nearest' ? tf.image.resizeNearestNeighbor(t, [h, w], ac, hp) : tf.image.resizeBilinear(t, [h, w], ac, hp), true);
      }
      case 'Slice': {
        const x = I[0], st = this.ints(n.in[1]), en = this.ints(n.in[2]), rank = x.t.shape.length;
        const axes = n.in[3] ? this.ints(n.in[3]) : st.map((_, i) => i), steps = n.in[4] ? this.ints(n.in[4]) : st.map(() => 1);
        const t = x.t, nh = x.nhwc && rank === 4, b = new Array(rank).fill(0), e = t.shape.slice(), s = new Array(rank).fill(1);
        axes.forEach((ax0, i) => { let ax = ax0 < 0 ? ax0 + rank : ax0; if (nh) ax = AX4[ax]; const d = t.shape[ax]; let s0 = st[i], e0 = en[i]; if (s0 < 0) s0 += d; if (e0 < 0) e0 += d; b[ax] = Math.max(0, Math.min(d, s0)); e[ax] = Math.max(0, Math.min(d, e0)); s[ax] = steps[i]; });
        return R(tf.stridedSlice(t, b, e, s), nh);
      }
      case 'Concat': {
        const r = I[0].t.shape.length, ax = (a.axis < 0 ? a.axis + r : a.axis);
        if (r === 4 && I.some(v => v.nhwc)) return R(tf.concat(I.map(v => this.nhwc(v)), AX4[ax]), true);
        return R(tf.concat(I.map(v => this.nchw(v)), ax));
      }
      case 'Add': case 'Sub': case 'Mul': case 'Div': case 'Pow': {
        const fn = { Add: tf.add, Sub: tf.sub, Mul: tf.mul, Div: tf.div, Pow: tf.pow }[n.op];
        let [A, B] = I;
        if (A.nhwc || B.nhwc) {
          const adapt = (v, nm) => { if (v.nhwc) return v.t; const sh = v.t.shape; if (sh.length === 4) return v.c ? this.keepC('nh:' + nm, () => tf.transpose(v.t, NHWC)) : tf.transpose(v.t, NHWC); if (v.t.size === 1) return v.t; if (v.c && sh.length < 4) return this.keepC('nh:' + nm, () => tf.transpose(tf.reshape(v.t, [...new Array(4 - sh.length).fill(1), ...sh]), NHWC)); return null; };
          const a2 = adapt(A, n.in[0]), b2 = adapt(B, n.in[1]);
          if (a2 && b2) return R(fn(a2, b2), true);
        }
        if (n.op === 'Pow' && B.c && B.t.size === 1 && B.t.dataSync()[0] === 2) return R(tf.square(this.nchw(A)));
        return R(fn(this.nchw(A), this.nchw(B)));
      }
      case 'Sigmoid': return R(tf.sigmoid(I[0].t), I[0].nhwc);
      case 'Relu': return R(tf.relu(I[0].t), I[0].nhwc);
      case 'Erf': return R(tf.erf(I[0].t), I[0].nhwc);
      case 'Sqrt': return R(tf.sqrt(I[0].t), I[0].nhwc);
      case 'Sin': return R(tf.sin(I[0].t), I[0].nhwc);
      case 'Cos': return R(tf.cos(I[0].t), I[0].nhwc);
      case 'Softmax': { const x = this.nchw(I[0]); const ax = a.axis == null ? -1 : a.axis; return R(ax === -1 || ax === x.shape.length - 1 ? tf.softmax(x) : tf.softmax(tf.transpose(x, swapLast(x.shape.length, ax))).transpose(swapLast(x.shape.length, ax))); }
      case 'LayerNormalization': { const x = this.nchw(I[0]); const ax = a.axis == null ? -1 : a.axis, eps = a.epsilon || 1e-5; const axes = ax < 0 ? [x.shape.length + ax] : [ax]; const { mean, variance } = tf.moments(x, axes, true); let y = tf.div(tf.sub(x, mean), tf.sqrt(tf.add(variance, eps))); y = tf.mul(y, I[1].t); if (I[2]) y = tf.add(y, I[2].t); return R(y); }
      case 'InstanceNormalization': {
        const eps = a.epsilon || 1e-5;
        if (I[0].t.shape.length === 4) { const x = this.nhwc(I[0]); const { mean, variance } = tf.moments(x, [1, 2], true); return R(tf.add(tf.mul(tf.div(tf.sub(x, mean), tf.sqrt(tf.add(variance, eps))), I[1].t), I[2].t), true); }
        const x = this.nchw(I[0]), r = x.shape.length, axes = [...Array(r).keys()].slice(2), bs = [x.shape[1], ...new Array(r - 2).fill(1)];
        const { mean, variance } = tf.moments(x, axes, true); return R(tf.add(tf.mul(tf.div(tf.sub(x, mean), tf.sqrt(tf.add(variance, eps))), tf.reshape(I[1].t, bs)), tf.reshape(I[2].t, bs)));
      }
      case 'ReduceMean': { const x = this.nchw(I[0]); const axes = a.axes || (n.in[1] ? this.ints(n.in[1]) : null); return R(tf.mean(x, axes, a.keepdims !== 0)); }
      case 'Gemm': { let y = tf.matMul(this.nchw(I[0]), this.nchw(I[1]), !!a.transA, !!a.transB); if ((a.alpha ?? 1) !== 1) y = tf.mul(y, a.alpha); if (I[2]) y = tf.add(y, (a.beta ?? 1) !== 1 ? tf.mul(I[2].t, a.beta) : I[2].t); return R(y); }
      case 'MatMul': return R(matmulND(this.nchw(I[0]), this.nchw(I[1])));
      case 'Attention': { // softmax(q·kT·scale)·v in query chunks (keeps memory low)
        const q = this.nchw(I[0]), kT = this.nchw(I[1]), v = this.nchw(I[2]), Nq = q.shape[q.shape.length - 2], CH = 1024;
        if (Nq <= CH) return R(matmulND(tf.softmax(tf.mul(matmulND(q, kT), a.scale)), v));
        const outs = []; for (let s = 0; s < Nq; s += CH) { const qs = q.slice(q.shape.map((_, i) => i === q.shape.length - 2 ? s : 0), q.shape.map((d, i) => i === q.shape.length - 2 ? Math.min(CH, Nq - s) : d)); outs.push(matmulND(tf.softmax(tf.mul(matmulND(qs, kT), a.scale)), v)); }
        return R(tf.concat(outs, q.shape.length - 2));
      }
      case 'Reshape': { const x = this.nchw(I[0]); const sh = this.ints(n.in[1]).map((d, i) => d === 0 && !a.allowzero ? x.shape[i] : d); return R(tf.reshape(x, sh)); }
      case 'Transpose': { const p = a.perm; if (I[0].nhwc && p.join() === '0,2,3,1') return R(tf.clone(I[0].t)); const x = this.nchw(I[0]); return R(tf.transpose(x, p || x.shape.map((_, i) => x.shape.length - 1 - i))); }
      case 'Gather': { const x = this.nchw(I[0]), c = this.C.get(n.in[1]); const ax = (a.axis || 0) < 0 ? a.axis + x.shape.length : (a.axis || 0); if (c && c.int) { const idx = c.v; const g = tf.gather(x, tf.tensor1d(idx.map(i => i < 0 ? i + x.shape[ax] : i), 'int32'), ax); return R(c.shape.length === 0 ? tf.squeeze(g, [ax]) : g.reshape([...x.shape.slice(0, ax), ...c.shape, ...x.shape.slice(ax + 1)])); } throw new Error('gather dyn'); }
      case 'Unsqueeze': { const x = this.nchw(I[0]); const axes = (a.axes || this.ints(n.in[1])); const r = x.shape.length + axes.length, sh = []; const ax = axes.map(v => v < 0 ? v + r : v); let k = 0; for (let i = 0; i < r; i++) sh.push(ax.includes(i) ? 1 : x.shape[k++]); return R(tf.reshape(x, sh)); }
      case 'Tile': { const x = this.nchw(I[0]), rp = this.ints(n.in[1]); return R(rp.every(v => v === 1) ? tf.clone(x) : tf.tile(x, rp)); }
      case 'ScatterND': { // small tensors only (prompt coords)
        const x = this.nchw(I[0]), c = this.C.get(n.in[1]), up = this.nchw(I[2]); const data = Float32Array.from(x.dataSync()), u = up.dataSync(), sh = x.shape, st = sh.map((_, i) => sh.slice(i + 1).reduce((p, q) => p * q, 1));
        const ish = c.shape, kdim = ish[ish.length - 1], nIdx = c.v.length / kdim, slice = st[kdim - 1];
        for (let i = 0; i < nIdx; i++) { let off = 0; for (let d = 0; d < kdim; d++) off += c.v[i * kdim + d] * st[d]; for (let e = 0; e < slice; e++) data[off + e] = u[i * slice + e]; }
        return R(tf.tensor(data, sh));
      }
      case 'Cast': return R(I[0].t.clone ? I[0].t.clone() : I[0].t, I[0].nhwc);
      default: throw new Error('op no soportado: ' + n.op);
    }
  }
}
function swapLast(r, ax) { const p = [...Array(r).keys()]; [p[ax], p[r - 1]] = [p[r - 1], p[ax]]; return p; }
function matmulND(A, B) {
  const tf = window.tf, ra = A.shape.length, rb = B.shape.length;
  if (ra === rb) return tf.matMul(A, B);
  if (rb === 2) { const y = tf.matMul(tf.reshape(A, [-1, A.shape[ra - 1]]), B); return tf.reshape(y, [...A.shape.slice(0, -1), B.shape[1]]); }
  const r = Math.max(ra, rb), A2 = tf.reshape(A, [...new Array(r - ra).fill(1), ...A.shape]), B2 = tf.reshape(B, [...new Array(r - rb).fill(1), ...B.shape]); return tf.matMul(A2, B2);
}
