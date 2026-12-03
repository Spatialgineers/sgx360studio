// Preview proxies: a light copy (2K) of big 360 videos for smooth playback while editing. Analysis and export always read
// the original file; only the editor's <video> uses the proxy. Made in the browser with Mediabunny (WebCodecs).
import { Input, ALL_FORMATS, BlobSource, Output, Mp4OutputFormat, BufferTarget, Conversion, QUALITY_MEDIUM } from 'mediabunny';
import { chooseCodec } from './export.js';
export const PROXY_MIN_WIDTH = 4096;                     // videos wider than this get a proxy automatically
export async function makeProxy(file, { width = 2048, onProgress = () => {}, signal } = {}) {
  const W = Math.round(width / 2) * 2, H = W / 2; const codec = await chooseCodec(W, H); if (!codec) throw new Error('este navegador no puede codificar el proxy');
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  const target = new BufferTarget(); const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const conv = await Conversion.init({ input, output, video: { width: W, height: H, fit: 'fill', codec, bitrate: QUALITY_MEDIUM, forceTranscode: true }, audio: { discard: true } });
  if (!conv.isValid) throw new Error('no se pudo preparar el proxy de este video');
  conv.onProgress = (p) => onProgress(p);
  if (signal) signal.addEventListener('abort', () => conv.cancel().catch(() => {}));
  await conv.execute();
  return new Blob([target.buffer], { type: 'video/mp4' });
}
