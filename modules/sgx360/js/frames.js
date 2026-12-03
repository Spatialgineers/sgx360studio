// Raw decoded frames -> small gray / RGBA images without a canvas round-trip: the Y plane of a YUV frame IS the gray image,
// so we copy the planes out of the VideoSample and box-filter them down to tracking size in plain JS (fast for software
// and hardware decoders alike, and immune to slow canvas readback).
const YUV = /^(I4[24]0|I444|I420A|I422A|I444A|NV12)/;
function boxIndex(src, dst) {                      // per destination pixel: [start, end) source range
  const a = new Int32Array(dst + 1); for (let i = 0; i <= dst; i++) a[i] = Math.min(src, Math.round((i * src) / dst)); return a;
}
const plane = (u8, deep) => (deep ? new Uint16Array(u8.buffer, u8.byteOffset, u8.byteLength >> 1) : u8);
function downPlane(P, stride, sw, sh, dw, dh, shift, out, outStride = 1, outOff = 0) {
  const xs = boxIndex(sw, dw), ys = boxIndex(sh, dh); const acc = new Float64Array(dw);
  for (let y = 0; y < dh; y++) {
    acc.fill(0); const y0 = ys[y], y1 = Math.max(ys[y + 1], y0 + 1);
    for (let yy = y0; yy < y1; yy++) {
      const r = yy * stride;
      for (let x = 0; x < dw; x++) { let s = 0; const x1 = Math.max(xs[x + 1], xs[x] + 1); for (let xx = xs[x]; xx < x1; xx++) s += P[r + xx]; acc[x] += s; }
    }
    for (let x = 0; x < dw; x++) { const n = (y1 - y0) * (Math.max(xs[x + 1], xs[x] + 1) - xs[x]); out[(y * dw + x) * outStride + outOff] = (acc[x] / n) >> shift; }
  }
}
// interleaved chroma (NV12 UV plane): take every other byte
function downInterleaved(P, stride, sw, sh, dw, dh, comp, out, outStride, outOff) {
  const xs = boxIndex(sw, dw), ys = boxIndex(sh, dh);
  for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
    let s = 0, n = 0; for (let yy = ys[y]; yy < Math.max(ys[y + 1], ys[y] + 1); yy++) for (let xx = xs[x]; xx < Math.max(xs[x + 1], xs[x] + 1); xx++) { s += P[yy * stride + 2 * xx + comp]; n++; }
    out[(y * dw + x) * outStride + outOff] = s / n;
  }
}
async function copyPlanes(sample) {
  const fmt = sample.format; if (!fmt) return null;
  const size = sample.allocationSize(); const buf = new Uint8Array(size); const layout = await sample.copyTo(buf);
  const r = sample.visibleRect || { width: sample.codedWidth, height: sample.codedHeight };
  return { fmt, buf, layout, w: r.width, h: r.height };
}
// -> Uint8Array dw*dh (luma), or null when the format is unknown (caller falls back to a canvas)
export async function sampleToGray(sample, dw, dh) {
  const c = await copyPlanes(sample).catch(() => null); if (!c) return null;
  const out = new Uint8Array(dw * dh); const { fmt, buf, layout, w, h } = c;
  if (YUV.test(fmt)) {
    const deep = /P1[02]/.test(fmt); const bits = /P12/.test(fmt) ? 4 : /P10/.test(fmt) ? 2 : 0;
    const Y = plane(buf.subarray(layout[0].offset), deep); downPlane(Y, deep ? layout[0].stride >> 1 : layout[0].stride, w, h, dw, dh, bits, out); return out;
  }
  if (/^(RGB|BGR)/.test(fmt)) {
    const st = layout[0].stride, o = layout[0].offset; const bgr = fmt.startsWith('BGR'); const L = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = o + y * st + 4 * x; const R = buf[q + (bgr ? 2 : 0)], G = buf[q + 1], B = buf[q + (bgr ? 0 : 2)]; L[y * w + x] = (R * 77 + G * 150 + B * 29) >> 8; }
    downPlane(L, w, w, h, dw, dh, 0, out); return out;
  }
  return null;
}
// -> RGBA Uint8ClampedArray dw*dh (for sky detection), or null
export async function sampleToRgba(sample, dw, dh) {
  const c = await copyPlanes(sample).catch(() => null); if (!c) return null;
  const { fmt, buf, layout, w, h } = c; const out = new Uint8ClampedArray(dw * dh * 4);
  if (YUV.test(fmt)) {
    const deep = /P1[02]/.test(fmt); const bits = /P12/.test(fmt) ? 4 : /P10/.test(fmt) ? 2 : 0;
    const Yp = new Float32Array(dw * dh), Up = new Float32Array(dw * dh), Vp = new Float32Array(dw * dh);
    downPlane(plane(buf.subarray(layout[0].offset), deep), deep ? layout[0].stride >> 1 : layout[0].stride, w, h, dw, dh, bits, Yp);
    const cw = /^I444/.test(fmt) ? w : (w + 1) >> 1, ch = /^(I420|NV12)/.test(fmt) ? (h + 1) >> 1 : h;
    if (fmt.startsWith('NV12')) { downInterleaved(buf.subarray(layout[1].offset), layout[1].stride, cw, ch, dw, dh, 0, Up, 1, 0); downInterleaved(buf.subarray(layout[1].offset), layout[1].stride, cw, ch, dw, dh, 1, Vp, 1, 0); }
    else { downPlane(plane(buf.subarray(layout[1].offset), deep), deep ? layout[1].stride >> 1 : layout[1].stride, cw, ch, dw, dh, bits, Up); downPlane(plane(buf.subarray(layout[2].offset), deep), deep ? layout[2].stride >> 1 : layout[2].stride, cw, ch, dw, dh, bits, Vp); }
    for (let i = 0; i < dw * dh; i++) {                         // BT.709 limited range -> RGB
      const Y = 1.164 * (Yp[i] - 16), U = Up[i] - 128, V = Vp[i] - 128;
      out[4 * i] = Y + 1.793 * V; out[4 * i + 1] = Y - 0.213 * U - 0.533 * V; out[4 * i + 2] = Y + 2.112 * U; out[4 * i + 3] = 255;
    }
    return out;
  }
  if (/^(RGB|BGR)/.test(fmt)) {
    const st = layout[0].stride, o = layout[0].offset; const bgr = fmt.startsWith('BGR');
    for (const [ch, off] of [[0, bgr ? 2 : 0], [1, 1], [2, bgr ? 0 : 2]]) { const P = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) P[y * w + x] = buf[o + y * st + 4 * x + off]; downPlane(P, w, w, h, dw, dh, 0, out, 4, ch); }
    for (let i = 0; i < dw * dh; i++) out[4 * i + 3] = 255; return out;
  }
  return null;
}
