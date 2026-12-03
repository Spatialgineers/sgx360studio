// Spherical Video V2 metadata (st3d + sv3d/equi, the boxes Google's spatial-media writes) injected into an MP4 made in
// the browser, so YouTube, Meta/Quest players and VLC open it as 360. Inserted at the end of the video sample entry;
// all parent box sizes are patched, and chunk offsets are shifted when the moov box precedes the media data.
const u32 = (dv, o) => dv.getUint32(o);
const type = (dv, o) => String.fromCharCode(dv.getUint8(o + 4), dv.getUint8(o + 5), dv.getUint8(o + 6), dv.getUint8(o + 7));
function boxes(dv, start, end) {
  const out = [];
  for (let o = start; o + 8 <= end;) {
    let size = u32(dv, o), hdr = 8;
    if (size === 1) { size = Number(dv.getBigUint64(o + 8)); hdr = 16; } else if (size === 0) size = end - o;
    if (size < hdr) break;
    out.push({ type: type(dv, o), start: o, end: o + size, hdr }); o += size;
  }
  return out;
}
const child = (dv, b, t, skip = 0) => boxes(dv, b.start + b.hdr + skip, b.end).find((x) => x.type === t);
function box(t, ...parts) {
  const len = 8 + parts.reduce((s, p) => s + p.length, 0); const b = new Uint8Array(len); const dv = new DataView(b.buffer);
  dv.setUint32(0, len); for (let i = 0; i < 4; i++) b[4 + i] = t.charCodeAt(i);
  let o = 8; for (const p of parts) { b.set(p, o); o += p.length; } return b;
}
const bytes = (...n) => Uint8Array.from(n);
const u32b = (...v) => { const b = new Uint8Array(4 * v.length); const dv = new DataView(b.buffer); v.forEach((x, i) => dv.setUint32(4 * i, x >>> 0)); return b; };
function sphericalBoxes() {
  const st3d = box('st3d', u32b(0), bytes(0));                                       // mono
  const svhd = box('svhd', u32b(0), new TextEncoder().encode('SGX360 Studio\0'));
  const prhd = box('prhd', u32b(0), u32b(0, 0, 0));                                   // yaw, pitch, roll = 0
  const equi = box('equi', u32b(0), u32b(0, 0, 0, 0));                                // full sphere, no crop
  const sv3d = box('sv3d', svhd, box('proj', prhd, equi));
  const out = new Uint8Array(st3d.length + sv3d.length); out.set(st3d, 0); out.set(sv3d, st3d.length); return out;
}
export function injectSpherical(buf) {
  const src = new Uint8Array(buf); const dv = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const top = boxes(dv, 0, src.length); const moov = top.find((b) => b.type === 'moov'); const mdat = top.find((b) => b.type === 'mdat');
  if (!moov) throw new Error('MP4 sin moov');
  let path = null;
  for (const trak of boxes(dv, moov.start + 8, moov.end).filter((b) => b.type === 'trak')) {
    const mdia = child(dv, trak, 'mdia'); const hdlr = mdia && child(dv, mdia, 'hdlr');
    if (!hdlr || type(dv, hdlr.start + 8 + 4) !== 'vide') continue;               // handler_type sits after version/flags + pre_defined
    const minf = child(dv, mdia, 'minf'), stbl = minf && child(dv, minf, 'stbl'), stsd = stbl && child(dv, stbl, 'stsd');
    if (!stsd) continue;
    const entry = boxes(dv, stsd.start + 16, stsd.end)[0]; if (!entry) continue;
    if (boxes(dv, entry.start + 86, entry.end).some((b) => b.type === 'sv3d')) return src;      // already tagged
    path = { chain: [moov, trak, mdia, minf, stbl, stsd, entry], trak }; break;
  }
  if (!path) throw new Error('MP4 sin pista de video');
  const ins = sphericalBoxes(); const at = path.chain[path.chain.length - 1].end;
  const out = new Uint8Array(src.length + ins.length); out.set(src.subarray(0, at), 0); out.set(ins, at); out.set(src.subarray(at), at + ins.length);
  const odv = new DataView(out.buffer);
  for (const b of path.chain) { if (b.hdr === 16) odv.setBigUint64(b.start + 8, BigInt(b.end - b.start + ins.length)); else odv.setUint32(b.start, b.end - b.start + ins.length); }
  if (mdat && moov.start < mdat.start) {                                              // media moved: shift every chunk offset
    const moovN = { start: moov.start, end: moov.end + ins.length, hdr: moov.hdr };
    for (const trak of boxes(odv, moovN.start + 8, moovN.end).filter((b) => b.type === 'trak')) {
      const stbl = child(odv, child(odv, child(odv, trak, 'mdia'), 'minf'), 'stbl');
      for (const t of boxes(odv, stbl.start + 8, stbl.end)) {
        if (t.type === 'stco') { const n = u32(odv, t.start + 12); for (let i = 0; i < n; i++) { const o = t.start + 16 + 4 * i; odv.setUint32(o, u32(odv, o) + ins.length); } }
        if (t.type === 'co64') { const n = u32(odv, t.start + 12); for (let i = 0; i < n; i++) { const o = t.start + 16 + 8 * i; odv.setBigUint64(o, odv.getBigUint64(o) + BigInt(ins.length)); } }
      }
    }
  }
  return out;
}
