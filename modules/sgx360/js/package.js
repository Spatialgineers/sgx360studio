// .sgx360.zip project packages: a plain (stored, uncompressed) ZIP with project.json + every blob the project uses, so a
// project moves between browsers / devices / the claude.ai app. Streams blobs; nothing is recompressed.
// 0.5.17: packages over 4 GB in total (each file still < 4 GB) get the standard zip64 directory records; zipRead also opens the
// broken >4 GB zips written by 0.5.16 and earlier (their central-directory offset wrapped around 2^32).
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
async function crc32(blob) {
  let c = 0xffffffff; const r = blob.stream().getReader();
  for (;;) { const { done, value } = await r.read(); if (done) break; for (let i = 0; i < value.length; i++) c = CRC[(c ^ value[i]) & 0xff] ^ (c >>> 8); }
  return (c ^ 0xffffffff) >>> 0;
}
const u16 = (v) => [v & 255, (v >>> 8) & 255], u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
const W32 = 2 ** 32, MAX32 = 0xffffffff;
const u64 = (v) => [...u32(v % W32), ...u32(Math.floor(v / W32))];                  // exact up to 2^53 (9 PB)
// files: [{name, blob}] -> Blob (zip). Each file must be < 4 GB (sizes are not zip64); the total can be larger.
// opts.limit: the "needs zip64" threshold (default 0xFFFFFFFF); tests lower it to exercise the zip64 branch with tiny files.
export async function zipPack(files, onProgress = () => {}, opts = {}) {
  const limit = opts.limit ?? MAX32;
  const enc = new TextEncoder(); const parts = [], central = []; let off = 0, i = 0;
  for (const f of files) {
    const name = enc.encode(f.name); const crc = await crc32(f.blob); const size = f.blob.size;
    if (size >= limit) throw new Error(`${f.name} pesa ${(size / 1e9).toFixed(2)} GB: un archivo del paquete no puede pasar de 4 GB`);
    const big = off >= limit;                                                       // this entry starts beyond 4 GB: offset goes in a zip64 extra field
    const local = Uint8Array.from([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0), ...u32(crc), ...u32(size), ...u32(size), ...u16(name.length), ...u16(0)]);
    parts.push(local, name, f.blob);
    const extra = big ? Uint8Array.from([...u16(1), ...u16(8), ...u64(off)]) : new Uint8Array(0);
    central.push(Uint8Array.from([...u32(0x02014b50), ...u16(big ? 45 : 20), ...u16(big ? 45 : 20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0), ...u32(crc), ...u32(size), ...u32(size), ...u16(name.length), ...u16(extra.length), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(big ? MAX32 : off)]), name, extra);
    off += local.length + name.length + size; onProgress(++i / files.length);
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const tail = [];
  if (off >= limit || files.length >= 0xffff) {                                      // zip64 end of central directory + locator, then the classic record with 0xFFFFFFFF
    tail.push(Uint8Array.from([...u32(0x06064b50), ...u64(44), ...u16(45), ...u16(45), ...u32(0), ...u32(0), ...u64(files.length), ...u64(files.length), ...u64(cdSize), ...u64(off)]));
    tail.push(Uint8Array.from([...u32(0x07064b50), ...u32(0), ...u64(off + cdSize), ...u32(1)]));
    tail.push(Uint8Array.from([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(Math.min(files.length, 0xffff)), ...u16(Math.min(files.length, 0xffff)), ...u32(Math.min(cdSize, MAX32)), ...u32(MAX32), ...u16(0)]));
  } else tail.push(Uint8Array.from([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(off), ...u16(0)]));
  return new Blob([...parts, ...central, ...tail], { type: 'application/zip' });
}
// Blob (zip, stored or deflate entries) -> {name: Blob}
export async function zipRead(blob) {
  const tail = new Uint8Array(await blob.slice(Math.max(0, blob.size - 65557)).arrayBuffer()); let e = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 5 && tail[i + 3] === 6) { e = i; break; }
  if (e < 0) throw new Error('no es un paquete .zip válido');
  const dv = new DataView(tail.buffer, e); let n = dv.getUint16(10, true), cdSize = dv.getUint32(12, true), cdOff = dv.getUint32(16, true);
  const eAbs = blob.size - tail.length + e;                                          // absolute position of the end record
  const u64at = (d, p) => d.getUint32(p, true) + d.getUint32(p + 4, true) * W32;
  let shift = 0, wrapped = false;
  if (e >= 20 && tail[e - 20] === 0x50 && tail[e - 19] === 0x4b && tail[e - 18] === 6 && tail[e - 17] === 7) {          // zip64 locator -> zip64 end record
    let z64 = u64at(new DataView(tail.buffer, e - 20), 8);
    let zd = new DataView(await blob.slice(z64, z64 + 56).arrayBuffer());
    if (zd.getUint32(0, true) !== 0x06064b50) {                                     // bytes in front of the zip: the record sits right before its locator
      const at = eAbs - 20 - 56; zd = new DataView(await blob.slice(at, at + 56).arrayBuffer());
      if (at < 0 || zd.getUint32(0, true) !== 0x06064b50) throw new Error('paquete zip64 dañado');
      shift = at - z64;
    }
    n = u64at(zd, 32); cdSize = u64at(zd, 40); cdOff = u64at(zd, 48) + shift;
  } else {
    const base = eAbs - cdSize - cdOff;                                             // 0 for a normal zip
    if (base > 0 && base % W32 === 0) { wrapped = true; cdOff += base; }            // 0.5.16 and earlier: the end record's offset wrapped around 2^32 (the entry offsets are right but also wrapped)
    else if (base > 0) { shift = base; cdOff += base; }                             // bytes in front of the zip (self-extractor): every offset moves
  }
  const cd = new DataView(await blob.slice(cdOff, cdOff + cdSize).arrayBuffer()); const out = {}; const dec = new TextDecoder(); let p = 0, prevEnd = 0;
  for (let k = 0; k < n; k++) {
    const method = cd.getUint16(p + 10, true); let size = cd.getUint32(p + 20, true), usize = cd.getUint32(p + 24, true); const nl = cd.getUint16(p + 28, true), xl = cd.getUint16(p + 30, true), cl = cd.getUint16(p + 32, true); let lo = cd.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nl));
    if (xl) {                                                                        // zip64 extra field: only the values that were 0xFFFFFFFF, in this order
      let q = p + 46 + nl; const end = q + xl;
      while (q + 4 <= end) {
        const id = cd.getUint16(q, true), len = cd.getUint16(q + 2, true);
        if (id === 1) { let r = q + 4; if (usize === MAX32) { usize = u64at(cd, r); r += 8; } if (size === MAX32) { size = u64at(cd, r); r += 8; } if (lo === MAX32) { lo = u64at(cd, r); } }
        q += 4 + len;
      }
    }
    p += 46 + nl + xl + cl;
    if (method !== 0 && method !== 8) throw new Error(`paquete con compresión ${method} no soportada (usa ZIP normal)`);
    if (wrapped) { while (lo < prevEnd) lo += W32; prevEnd = lo + 30 + nl + size; }  // entries are stored in order: lift each offset past the previous entry
    else lo += shift;
    const lh = new DataView(await blob.slice(lo, lo + 30).arrayBuffer()); const start = lo + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    if (method === 0) out[name] = blob.slice(start, start + size);
    else {                                              // deflate (zips made by Windows / 7-Zip / Claude Code): the browser inflates it
      out[name] = await new Response(blob.slice(start, start + size).stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    }
  }
  return out;
}
