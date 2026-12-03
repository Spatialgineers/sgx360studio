// Camera-rotation tracking for 360 video, in the browser. Port of sgx360/analyze.py (solve_pair):
// Shi-Tomasi corners -> pyramidal Lucas-Kanade (forward-backward checked) -> bearings on the sphere ->
// essential-matrix RANSAC (8-point) -> cheirality -> robust refinement of (R, t). Returns R with x_{i+1} = R x_i.
// `kernel` is SELF-CONTAINED (no outside references): it is stringified into a Web Worker.
export function kernel() {
  const TAU = Math.PI * 2;

  // ---------------------------------------------------------------- small dense linear algebra
  function jacobiEigen(A, n) {                     // symmetric n x n (row-major Float64Array) -> {values, vectors(cols)}
    const a = Float64Array.from(A), v = new Float64Array(n * n);
    for (let i = 0; i < n; i++) v[i * n + i] = 1;
    for (let sweep = 0; sweep < 60; sweep++) {
      let off = 0;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p * n + q] * a[p * n + q];
      if (off < 1e-22) break;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
        const apq = a[p * n + q]; if (Math.abs(apq) < 1e-30) continue;
        const app = a[p * n + p], aqq = a[q * n + q];
        const th = (aqq - app) / (2 * apq); const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
        const c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (let k = 0; k < n; k++) { const akp = a[k * n + p], akq = a[k * n + q]; a[k * n + p] = c * akp - s * akq; a[k * n + q] = s * akp + c * akq; }
        for (let k = 0; k < n; k++) { const apk = a[p * n + k], aqk = a[q * n + k]; a[p * n + k] = c * apk - s * aqk; a[q * n + k] = s * apk + c * aqk; }
        for (let k = 0; k < n; k++) { const vkp = v[k * n + p], vkq = v[k * n + q]; v[k * n + p] = c * vkp - s * vkq; v[k * n + q] = s * vkp + c * vkq; }
      }
    }
    const values = []; for (let i = 0; i < n; i++) values.push(a[i * n + i]);
    return { values, vectors: v };
  }
  const mat3mul = (A, B) => { const C = new Float64Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]; return C; };
  const transpose3 = (A) => Float64Array.from([A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]]);
  const det3 = (A) => A[0] * (A[4] * A[8] - A[5] * A[7]) - A[1] * (A[3] * A[8] - A[5] * A[6]) + A[2] * (A[3] * A[7] - A[4] * A[6]);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  function svd3(E) {                               // E = U diag(s) V^T  (U, V rotations-or-reflections, s descending)
    const { values, vectors } = jacobiEigen(mat3mul(transpose3(E), E), 3);
    const order = [0, 1, 2].sort((i, j) => values[j] - values[i]);
    const V = new Float64Array(9), s = [0, 0, 0];
    order.forEach((oi, c) => { for (let r = 0; r < 3; r++) V[r * 3 + c] = vectors[r * 3 + oi]; s[c] = Math.sqrt(Math.max(0, values[oi])); });
    const U = new Float64Array(9);
    for (let c = 0; c < 2; c++) {
      const vc = [V[c], V[3 + c], V[6 + c]];
      const u = [E[0] * vc[0] + E[1] * vc[1] + E[2] * vc[2], E[3] * vc[0] + E[4] * vc[1] + E[5] * vc[2], E[6] * vc[0] + E[7] * vc[1] + E[8] * vc[2]];
      const nrm = Math.hypot(...u) || 1; for (let r = 0; r < 3; r++) U[r * 3 + c] = u[r] / nrm;
    }
    const u3 = cross([U[0], U[3], U[6]], [U[1], U[4], U[7]]); for (let r = 0; r < 3; r++) U[r * 3 + 2] = u3[r];
    return { U, s, V };
  }
  function rotvecToMat(r) {
    const th = Math.hypot(r[0], r[1], r[2]); if (th < 1e-12) return Float64Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    const k = [r[0] / th, r[1] / th, r[2] / th], c = Math.cos(th), s = Math.sin(th), C = 1 - c;
    return Float64Array.from([c + k[0] * k[0] * C, k[0] * k[1] * C - k[2] * s, k[0] * k[2] * C + k[1] * s,
      k[1] * k[0] * C + k[2] * s, c + k[1] * k[1] * C, k[1] * k[2] * C - k[0] * s,
      k[2] * k[0] * C - k[1] * s, k[2] * k[1] * C + k[0] * s, c + k[2] * k[2] * C]);
  }
  function matToRotvec(R) {
    const tr = Math.min(3, Math.max(-1, R[0] + R[4] + R[8])); const th = Math.acos(Math.min(1, Math.max(-1, (tr - 1) / 2)));
    if (th < 1e-9) return [0, 0, 0];
    if (Math.PI - th < 1e-6) {                      // ~180 degrees: axis from the diagonal
      const x = Math.sqrt(Math.max(0, (R[0] + 1) / 2)), y = Math.sqrt(Math.max(0, (R[4] + 1) / 2)) * Math.sign(R[1] || 1), z = Math.sqrt(Math.max(0, (R[8] + 1) / 2)) * Math.sign(R[2] || 1);
      return [x * th, y * th, z * th];
    }
    const f = th / (2 * Math.sin(th));
    return [(R[7] - R[5]) * f, (R[2] - R[6]) * f, (R[3] - R[1]) * f];
  }
  function matToQuat(m) {                          // -> [x,y,z,w]
    const tr = m[0] + m[4] + m[8]; let x, y, z, w;
    if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; w = 0.25 * s; x = (m[7] - m[5]) / s; y = (m[2] - m[6]) / s; z = (m[3] - m[1]) / s; }
    else if (m[0] > m[4] && m[0] > m[8]) { const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2; w = (m[7] - m[5]) / s; x = 0.25 * s; y = (m[1] + m[3]) / s; z = (m[2] + m[6]) / s; }
    else if (m[4] > m[8]) { const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2; w = (m[2] - m[6]) / s; x = (m[1] + m[3]) / s; y = 0.25 * s; z = (m[5] + m[7]) / s; }
    else { const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2; w = (m[3] - m[1]) / s; x = (m[2] + m[6]) / s; y = (m[5] + m[7]) / s; z = 0.25 * s; }
    const n = Math.hypot(x, y, z, w); return [x / n, y / n, z / n, w / n];
  }

  // ---------------------------------------------------------------- images
  function toFloat(g, w, h) { const f = new Float32Array(w * h); for (let i = 0; i < w * h; i++) f[i] = g[i]; return f; }
  function down2(src, w, h) {                       // [1 2 1] blur + decimate
    const W = w >> 1, H = h >> 1, out = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      const y0 = Math.max(0, 2 * y - 1), y1 = 2 * y, y2 = Math.min(h - 1, 2 * y + 1);
      for (let x = 0; x < W; x++) {
        const x0 = Math.max(0, 2 * x - 1), x1 = 2 * x, x2 = Math.min(w - 1, 2 * x + 1);
        const r = (yy) => src[yy * w + x0] + 2 * src[yy * w + x1] + src[yy * w + x2];
        out[y * W + x] = (r(y0) + 2 * r(y1) + r(y2)) / 16;
      }
    }
    return { img: out, w: W, h: H };
  }
  function grads(L) {                              // central-difference gradients of one pyramid level
    const { img, w, h } = L, gx = new Float32Array(w * h), gy = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; gx[i] = (img[i + 1] - img[i - 1]) * 0.5; gy[i] = (img[i + w] - img[i - w]) * 0.5; }
    L.gx = gx; L.gy = gy; return L;
  }
  function pyramid(g, w, h, levels) { const L = [{ img: toFloat(g, w, h), w, h }]; for (let i = 1; i < levels; i++) L.push(down2(L[i - 1].img, L[i - 1].w, L[i - 1].h)); L.forEach(grads); return L; }
  function bil(img, w, h, x, y) {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    if (x0 >= 0 && y0 >= 0 && x0 < w - 1 && y0 < h - 1) { const i = y0 * w + x0; return (img[i] * (1 - fx) + img[i + 1] * fx) * (1 - fy) + (img[i + w] * (1 - fx) + img[i + w + 1] * fx) * fy; }
    const xa = Math.min(w - 1, Math.max(0, x0)), xb = Math.min(w - 1, Math.max(0, x0 + 1)), ya = Math.min(h - 1, Math.max(0, y0)), yb = Math.min(h - 1, Math.max(0, y0 + 1));
    return (img[ya * w + xa] * (1 - fx) + img[ya * w + xb] * fx) * (1 - fy) + (img[yb * w + xa] * (1 - fx) + img[yb * w + xb] * fx) * fy;
  }
  // Shi-Tomasi corners (min eigenvalue of the 5x5 structure tensor), one per 8x8 cell, strongest first
  function corners(img, w, h, r0, r1, maxN, margin) {
    const n = w * h, ixx = new Float64Array(n), iyy = new Float64Array(n), ixy = new Float64Array(n);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x, gx = (img[i + 1] - img[i - 1]) * 0.5, gy = (img[i + w] - img[i - w]) * 0.5;
      ixx[i] = gx * gx; iyy[i] = gy * gy; ixy[i] = gx * gy;
    }
    const integ = (a) => { const I = new Float64Array((w + 1) * (h + 1)); for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += a[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; } } return I; };
    const Ixx = integ(ixx), Iyy = integ(iyy), Ixy = integ(ixy);
    const box = (I, x, y, r) => I[(y + r + 1) * (w + 1) + x + r + 1] - I[(y - r) * (w + 1) + x + r + 1] - I[(y + r + 1) * (w + 1) + x - r] + I[(y - r) * (w + 1) + x - r];
    const cell = 8, cand = []; let maxL = 0;
    for (let cy = Math.max(r0, 3); cy + cell <= Math.min(r1, h - 3); cy += cell) for (let cx = margin; cx + cell <= w - margin; cx += cell) {
      let best = 0, bx = 0, by = 0;
      for (let y = cy; y < cy + cell; y++) for (let x = cx; x < cx + cell; x++) {
        const a = box(Ixx, x, y, 2), c = box(Iyy, x, y, 2), b = box(Ixy, x, y, 2);
        const l = (a + c) / 2 - Math.sqrt(((a - c) / 2) ** 2 + b * b);
        if (l > best) { best = l; bx = x; by = y; }
      }
      if (best > 0) { cand.push([best, bx, by]); if (best > maxL) maxL = best; }
    }
    cand.sort((p, q) => q[0] - p[0]);
    const out = []; for (const c of cand) { if (c[0] < maxL * 0.004 || out.length >= maxN) break; out.push(c[1], c[2]); }
    return Float32Array.from(out);
  }
  // pyramidal Lucas-Kanade for one point; returns [x, y, ok]. The window offsets are integers, so the bilinear weights
  // are the same for every sample of a window: computed once, then plain indexed reads (fast path when inside the image).
  let LKN = 13 * 13, _T = new Float32Array(LKN), _DX = new Float32Array(LKN), _DY = new Float32Array(LKN), _S = new Float32Array(LKN);
  function sampleWin(img, w, h, cx, cy, half, out) {
    const x0 = Math.floor(cx), y0 = Math.floor(cy), fx = cx - x0, fy = cy - y0;
    const w00 = (1 - fx) * (1 - fy), w01 = fx * (1 - fy), w10 = (1 - fx) * fy, w11 = fx * fy;
    if (x0 - half >= 0 && y0 - half >= 0 && x0 + half + 1 < w && y0 + half + 1 < h) {
      let k = 0;
      for (let dy = -half; dy <= half; dy++) { let i = (y0 + dy) * w + x0 - half; for (let dx = -half; dx <= half; dx++, k++, i++) out[k] = img[i] * w00 + img[i + 1] * w01 + img[i + w] * w10 + img[i + w + 1] * w11; }
      return true;
    }
    let k = 0; for (let dy = -half; dy <= half; dy++) for (let dx = -half; dx <= half; dx++, k++) out[k] = bil(img, w, h, cx + dx, cy + dy);
    return false;
  }
  function lkPoint(PA, PB, x, y, half, iters) {
    let gx = 0, gy = 0; const L = PA.length, n = (2 * half + 1) ** 2;
    if (n > LKN) { LKN = n; _T = new Float32Array(n); _DX = new Float32Array(n); _DY = new Float32Array(n); _S = new Float32Array(n); }
    for (let l = L - 1; l >= 0; l--) {
      const A = PA[l], B = PB[l], s = 1 / (1 << l), px = x * s, py = y * s;
      sampleWin(A.img, A.w, A.h, px, py, half, _T); sampleWin(A.gx, A.w, A.h, px, py, half, _DX); sampleWin(A.gy, A.w, A.h, px, py, half, _DY);
      let g11 = 0, g12 = 0, g22 = 0;
      for (let k = 0; k < n; k++) { g11 += _DX[k] * _DX[k]; g12 += _DX[k] * _DY[k]; g22 += _DY[k] * _DY[k]; }
      const det = g11 * g22 - g12 * g12; if (det < 1e-6 * n) return [0, 0, 0];
      let vx = 0, vy = 0;
      for (let it = 0; it < iters; it++) {
        sampleWin(B.img, B.w, B.h, px + gx + vx, py + gy + vy, half, _S);
        let b1 = 0, b2 = 0; for (let k = 0; k < n; k++) { const e = _T[k] - _S[k]; b1 += e * _DX[k]; b2 += e * _DY[k]; }
        const ux = (g22 * b1 - g12 * b2) / det, uy = (g11 * b2 - g12 * b1) / det; vx += ux; vy += uy;
        if (ux * ux + uy * uy < 4e-4) break;
      }
      gx += vx; gy += vy; if (l > 0) { gx *= 2; gy *= 2; }
    }
    const nx = x + gx, ny = y + gy; const W0 = PA[0].w, H0 = PA[0].h;
    return [nx, ny, nx >= 0 && ny >= 0 && nx < W0 && ny < H0 ? 1 : 0];
  }
  const bearing = (x, y, w, h) => { const lon = ((x + 0.5) / w - 0.5) * TAU, lat = (0.5 - (y + 0.5) / h) * Math.PI; return [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)]; };

  // ---------------------------------------------------------------- two-view geometry on the sphere
  function epiErr(t, R, x1, x2, out) {             // angular distance of x2 to the epipolar plane of x1
    const n = x1.length / 3; let cnt = 0;
    for (let i = 0; i < n; i++) {
      const a = x1[3 * i], b = x1[3 * i + 1], c = x1[3 * i + 2];
      const r0 = R[0] * a + R[1] * b + R[2] * c, r1 = R[3] * a + R[4] * b + R[5] * c, r2 = R[6] * a + R[7] * b + R[8] * c;
      const n0 = t[1] * r2 - t[2] * r1, n1 = t[2] * r0 - t[0] * r2, n2 = t[0] * r1 - t[1] * r0; const nn = Math.hypot(n0, n1, n2);
      let e = nn < 0.05 ? 10 : Math.asin(Math.min(1, Math.abs(x2[3 * i] * n0 + x2[3 * i + 1] * n1 + x2[3 * i + 2] * n2) / Math.max(nn, 1e-9)));
      out[i] = e;
    }
    return out;
  }
  function decompose(E, x1, x2, step) {
    let { U, V } = svd3(E);
    if (det3(U) < 0) for (let r = 0; r < 3; r++) U[r * 3 + 2] *= -1;
    let Vt = transpose3(V); if (det3(Vt) < 0) for (let c = 0; c < 3; c++) Vt[6 + c] *= -1;
    const Wm = Float64Array.from([0, -1, 0, 1, 0, 0, 0, 0, 1]); let best = null;
    for (const R of [mat3mul(mat3mul(U, Wm), Vt), mat3mul(mat3mul(U, transpose3(Wm)), Vt)]) {
      for (const sg of [1, -1]) {
        const t = [sg * U[2], sg * U[5], sg * U[8]]; let good = 0;
        for (let i = 0; i < x1.length / 3; i += step) {
          const a = x1[3 * i], b = x1[3 * i + 1], c = x1[3 * i + 2];
          const r = [R[0] * a + R[1] * b + R[2] * c, R[3] * a + R[4] * b + R[5] * c, R[6] * a + R[7] * b + R[8] * c];
          const q = [x2[3 * i], x2[3 * i + 1], x2[3 * i + 2]];
          const aa = r[0] * r[0] + r[1] * r[1] + r[2] * r[2], bb = -(r[0] * q[0] + r[1] * q[1] + r[2] * q[2]), cc = q[0] * q[0] + q[1] * q[1] + q[2] * q[2];
          const d1 = -(r[0] * t[0] + r[1] * t[1] + r[2] * t[2]), d2 = q[0] * t[0] + q[1] * t[1] + q[2] * t[2];
          let det = aa * cc - bb * bb; if (Math.abs(det) < 1e-9) det = 1e-9;
          const l1 = (d1 * cc - bb * d2) / det, l2 = (aa * d2 - bb * d1) / det; if (l1 > 0 && l2 > 0) good++;
        }
        if (!best || good > best[0]) best = [good, R, t];
      }
    }
    return { R: best[1], t: best[2] };
  }
  function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
  function ransac(x1, x2, iters, thr, seed) {
    const n = x1.length / 3, rand = rng(seed), err = new Float64Array(n); let best = null;
    for (let it = 0; it < iters; it++) {
      const idx = []; while (idx.length < 8) { const k = Math.floor(rand() * n); if (!idx.includes(k)) idx.push(k); }
      const AtA = new Float64Array(81);
      for (const k of idx) {
        const row = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) row.push(x2[3 * k + i] * x1[3 * k + j]);
        for (let p = 0; p < 9; p++) for (let q = 0; q < 9; q++) AtA[p * 9 + q] += row[p] * row[q];
      }
      const { values, vectors } = jacobiEigen(AtA, 9); let mi = 0; for (let i = 1; i < 9; i++) if (values[i] < values[mi]) mi = i;
      let E = new Float64Array(9); for (let r = 0; r < 9; r++) E[r] = vectors[r * 9 + mi];
      const { U, V } = svd3(E); E = mat3mul(mat3mul(U, Float64Array.from([1, 0, 0, 0, 1, 0, 0, 0, 0])), transpose3(V));
      let R, t; try { ({ R, t } = decompose(E, x1, x2, 4)); } catch (e) { continue; }
      epiErr(t, R, x1, x2, err); let sc = 0; for (let i = 0; i < n; i++) if (err[i] < thr) sc++;
      if (!best || sc > best.sc) best = { sc, R, t };
    }
    return best;
  }
  function refine(R, t, x1, x2) {                  // robust Gauss-Newton on (rotvec, t on the unit sphere), soft-L1 loss
    const n = x1.length / 3; const fs = 0.1 * Math.PI / 180;
    let p = [...matToRotvec(R), Math.acos(Math.max(-1, Math.min(1, t[2]))), Math.atan2(t[1], t[0])];
    const resid = (q) => {
      const Rm = rotvecToMat(q), tt = [Math.sin(q[3]) * Math.cos(q[4]), Math.sin(q[3]) * Math.sin(q[4]), Math.cos(q[3])], r = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const a = x1[3 * i], b = x1[3 * i + 1], c = x1[3 * i + 2];
        const r0 = Rm[0] * a + Rm[1] * b + Rm[2] * c, r1 = Rm[3] * a + Rm[4] * b + Rm[5] * c, r2 = Rm[6] * a + Rm[7] * b + Rm[8] * c;
        const n0 = tt[1] * r2 - tt[2] * r1, n1 = tt[2] * r0 - tt[0] * r2, n2 = tt[0] * r1 - tt[1] * r0; const nn = Math.max(Math.hypot(n0, n1, n2), 1e-6);
        r[i] = (x2[3 * i] * n0 + x2[3 * i + 1] * n1 + x2[3 * i + 2] * n2) / nn;
      }
      return r;
    };
    for (let it = 0; it < 12; it++) {
      const r = resid(p); const J = []; const h = 1e-6;
      for (let k = 0; k < 5; k++) { const q = p.slice(); q[k] += h; const rk = resid(q); const col = new Float64Array(n); for (let i = 0; i < n; i++) col[i] = (rk[i] - r[i]) / h; J.push(col); }
      const JtJ = new Float64Array(25), Jtr = new Float64Array(5);
      for (let i = 0; i < n; i++) {
        const w = 1 / Math.sqrt(1 + (r[i] / fs) ** 2);                    // IRLS weight of the soft-L1 loss
        for (let a = 0; a < 5; a++) { Jtr[a] += w * J[a][i] * r[i]; for (let b = 0; b < 5; b++) JtJ[a * 5 + b] += w * J[a][i] * J[b][i]; }
      }
      for (let a = 0; a < 5; a++) JtJ[a * 5 + a] *= 1.0001;
      const dx = solve5(JtJ, Jtr); if (!dx) break;
      let step = 0; for (let a = 0; a < 5; a++) { p[a] -= dx[a]; step += dx[a] * dx[a]; }
      if (step < 1e-16) break;
    }
    return { R: rotvecToMat(p), t: [Math.sin(p[3]) * Math.cos(p[4]), Math.sin(p[3]) * Math.sin(p[4]), Math.cos(p[3])] };
  }
  function solve5(A, b) {                           // Gaussian elimination with partial pivoting
    const n = 5, M = []; for (let i = 0; i < n; i++) { M.push([...A.slice(i * n, i * n + n), b[i]]); }
    for (let c = 0; c < n; c++) {
      let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
      if (Math.abs(M[piv][c]) < 1e-18) return null; [M[c], M[piv]] = [M[piv], M[c]];
      for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
    }
    const x = new Array(n).fill(0); for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / M[r][r]; }
    return x;
  }

  // ---------------------------------------------------------------- one frame pair
  const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  function solvePair(ga, gb, w, h, seed = 1) {
    const r0 = Math.floor(h * (0.5 - 68 / 180)), r1 = Math.floor(h * (0.5 + 68 / 180)), margin = Math.round(24 * w / 1920);
    const PA = pyramid(ga, w, h, 4), PB = pyramid(gb, w, h, 4);
    const pts = corners(PA[0].img, w, h, r0, r1, 1500, margin);
    const x1 = [], x2 = []; const fbThr = 0.4 * w / 1920 + 0.15;
    for (let i = 0; i < pts.length; i += 2) {
      const [bx, by, ok] = lkPoint(PA, PB, pts[i], pts[i + 1], 6, 10); if (!ok) continue;
      const [ax, ay, ok2] = lkPoint(PB, PA, bx, by, 6, 10); if (!ok2) continue;
      if (Math.hypot(ax - pts[i], ay - pts[i + 1]) > fbThr) continue;
      if (bx < margin || bx > w - margin || by < r0 || by > r1) continue;
      x1.push(...bearing(pts[i], pts[i + 1], w, h)); x2.push(...bearing(bx, by, w, h));
    }
    const n = x1.length / 3;
    if (n < 40) return { R: I3, t: [0, 0, 0], ni: 0, n };
    const X1 = Float64Array.from(x1), X2 = Float64Array.from(x2);
    const thr = 0.22 * Math.PI / 180 * Math.max(1, 1920 / w);
    const best = ransac(X1, X2, 300, thr, seed);
    if (!best) return { R: I3, t: [0, 0, 0], ni: 0, n };
    let { R, t } = best; const err = new Float64Array(n);
    const pick = (thrI) => { epiErr(t, R, X1, X2, err); const a = [], b = []; for (let i = 0; i < n; i++) if (err[i] < thrI) { a.push(X1[3 * i], X1[3 * i + 1], X1[3 * i + 2]); b.push(X2[3 * i], X2[3 * i + 1], X2[3 * i + 2]); } return [Float64Array.from(a), Float64Array.from(b)]; };
    let [i1, i2] = pick(thr); let ni = i1.length / 3;
    if (ni >= 30) { ({ R, t } = refine(R, t, i1, i2)); [i1, i2] = pick(thr * 0.9); ni = i1.length / 3; if (ni >= 30) ({ R, t } = refine(R, t, i1, i2)); }
    return { R: Array.from(R), t, ni, n };
  }

  // ---------------------------------------------------------------- 'up' from the sky (per shot), like analyze.py
  function skyDir(rgba, w, h) {                     // average camera-frame direction of sky-ish pixels (blue sky / bright cloud, smooth)
    const g = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) g[i] = 0.299 * rgba[4 * i] + 0.587 * rgba[4 * i + 1] + 0.114 * rgba[4 * i + 2];
    let ax = 0, ay = 0, az = 0, ws = 0;
    for (let y = 1; y < h - 1; y++) {
      const lat = (0.5 - (y + 0.5) / h) * Math.PI, cl = Math.cos(lat);
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x, r = rgba[4 * i] / 255, gg = rgba[4 * i + 1] / 255, b = rgba[4 * i + 2] / 255;
        const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), s = mx > 0 ? (mx - mn) / mx : 0, v = mx;
        let hue = 0; if (mx > mn) { if (mx === r) hue = 60 * (((gg - b) / (mx - mn)) % 6); else if (mx === gg) hue = 60 * ((b - r) / (mx - mn) + 2); else hue = 60 * ((r - gg) / (mx - mn) + 4); } if (hue < 0) hue += 360;
        const blue = hue > 185 && hue < 255 && s > 0.18 && v > 0.35, cloud = s < 0.22 && v > 0.72;
        if (!(blue || cloud)) continue;
        const lap = Math.abs(4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w]); if (lap > 10) continue;
        const lon = ((x + 0.5) / w - 0.5) * TAU; ax += cl * Math.sin(lon) * cl; ay += Math.sin(lat) * cl; az += cl * Math.cos(lon) * cl; ws += cl;
      }
    }
    return { d: [ax, ay, az], w: ws };
  }

  // ---------------------------------------------------------------- point tracking (port of sgx360/pointtrack.py)
  // Follow one image point through a shot: each step renders small rectilinear views of both frames (rotation-compensated
  // with the analysed camera path), measures the residual motion with LK on a 3x3 grid, and checks the result with NCC.
  const VN = 160, FOV = 30 * Math.PI / 180, F = (VN / 2) / Math.tan(FOV / 2);
  const qm = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
  const qc = (q) => [-q[0], -q[1], -q[2], q[3]];
  const qa = (q, v) => { const [x, y, z, w] = q; const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]); return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx]; };
  const nrm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  function basis(c) { let r = cross([0, 1, 0], c); if (Math.hypot(...r) < 1e-3) r = cross([0, 0, 1], c); r = nrm(r); return [r, cross(c, r)]; }
  function view(frame, w, h, c, r, u) {
    const out = new Float32Array(VN * VN);
    for (let i = 0; i < VN; i++) {
      const gy = -(i - (VN - 1) / 2) / F;
      for (let j = 0; j < VN; j++) {
        const gx = (j - (VN - 1) / 2) / F;
        let dx = c[0] + gx * r[0] + gy * u[0], dy = c[1] + gx * r[1] + gy * u[1], dz = c[2] + gx * r[2] + gy * u[2]; const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
        const lon = Math.atan2(dx, dz), lat = Math.asin(Math.max(-1, Math.min(1, dy)));
        let mx = (lon / TAU + 0.5) * w - 0.5; const my = Math.min(h - 1, Math.max(0, (0.5 - lat / Math.PI) * h - 0.5));
        const x0 = Math.floor(mx), fx = mx - x0, y0 = Math.floor(my), fy = my - y0, y1 = Math.min(h - 1, y0 + 1);
        const xa = ((x0 % w) + w) % w, xb = (xa + 1) % w;
        out[i * VN + j] = (frame[y0 * w + xa] * (1 - fx) + frame[y0 * w + xb] * fx) * (1 - fy) + (frame[y1 * w + xa] * (1 - fx) + frame[y1 * w + xb] * fx) * fy;
      }
    }
    return out;
  }
  function viewPyr(v) { const L = [{ img: v, w: VN, h: VN }]; for (let i = 1; i < 3; i++) L.push(down2(L[i - 1].img, L[i - 1].w, L[i - 1].h)); L.forEach(grads); return L; }
  function ncc(a, b, m = 36) {
    const c = VN >> 1; let sa = 0, sb = 0, n = 0;
    for (let y = c - m; y < c + m; y++) for (let x = c - m; x < c + m; x++) { sa += a[y * VN + x]; sb += b[y * VN + x]; n++; }
    const ma = sa / n, mb = sb / n; let num = 0, da = 0, db = 0;
    for (let y = c - m; y < c + m; y++) for (let x = c - m; x < c + m; x++) { const p = a[y * VN + x] - ma, q = b[y * VN + x] - mb; num += p * q; da += p * p; db += q * q; }
    return num / (Math.sqrt(da * db) + 1e-6);
  }
  const GRID = []; { const C = (VN - 1) / 2; for (const dy of [-14, 0, 14]) for (const dx of [-14, 0, 14]) GRID.push([C + dx, C + dy]); }
  function step(fa, fb, w, h, d, rel) {
    const [r, u] = basis(d);
    const A = view(fa, w, h, d, r, u);
    const cp = qa(rel, d), rb = qa(rel, r), ub = qa(rel, u);
    const B = view(fb, w, h, cp, rb, ub);
    const PA = viewPyr(A), PB = viewPyr(B); const ds = [];
    for (const [gx, gy] of GRID) {
      const [bx, by, ok] = lkPoint(PA, PB, gx, gy, 15, 30); if (!ok) continue;
      const [ax, ay, ok2] = lkPoint(PB, PA, bx, by, 15, 30); if (!ok2 || Math.hypot(ax - gx, ay - gy) > 1.0) continue;
      ds.push([bx - gx, by - gy]);
    }
    if (ds.length < 4) return [null, 0];
    const med = (k) => { const v = ds.map((x) => x[k]).sort((a, b) => a - b); return v[v.length >> 1]; };
    const dx = med(0), dy = med(1);
    const nd = nrm([cp[0] + (dx / F) * rb[0] - (dy / F) * ub[0], cp[1] + (dx / F) * rb[1] - (dy / F) * ub[1], cp[2] + (dx / F) * rb[2] - (dy / F) * ub[2]]);
    const dU = ub[0] * nd[0] + ub[1] * nd[1] + ub[2] * nd[2]; let un2 = nrm([ub[0] - dU * nd[0], ub[1] - dU * nd[1], ub[2] - dU * nd[2]]); const rn2 = nrm(cross(un2, nd));
    const B2 = view(fb, w, h, nd, rn2, un2);
    const conf = Math.max(0, ncc(A, B2)) * Math.sqrt(ds.length / GRID.length);
    return [nd, conf];
  }
  // frames: array of gray Uint8Array (index = source frame - lo); quat: camera path; returns the 'point track' structure
  function trackPoint(frames, w, h, quat, lo, frame, d0, rng) {
    const walk = (dir) => {
      const out = []; let d = d0.slice(), bad = 0, t = frame;
      for (;;) {
        const t2 = t + dir; if (t2 < rng[0] || t2 >= rng[1] || !frames[t2 - lo] || !frames[t - lo]) break;
        const rel = qm(quat[t2], qc(quat[t]));
        let [nd, conf] = step(frames[t - lo], frames[t2 - lo], w, h, d, rel);
        if (!nd || conf < 0.3) { bad++; if (bad >= 3 || !nd) break; nd = qa(rel, d); conf = 0; } else bad = 0;
        d = nd; t = t2; out.push([t, d.slice(), conf]);
      }
      return out;
    };
    const fw = walk(1), bw = walk(-1);
    const seq = [...bw.reverse(), [frame, d0, 1], ...fw];
    while (seq.length > 1 && seq[seq.length - 1][2] === 0) seq.pop();
    while (seq.length > 1 && seq[0][2] === 0) seq.shift();
    return { start: seq[0][0], frame0: frame, dirs: seq.map((x) => x[1].map((v) => +v.toFixed(6))), scale: seq.map(() => 1), conf: seq.map((x) => +x[2].toFixed(3)) };
  }

  return { solvePair, skyDir, matToQuat, jacobiEigen, svd3, refine, rotvecToMat, trackPoint };
}
