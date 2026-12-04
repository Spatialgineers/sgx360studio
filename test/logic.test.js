import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { tusSignature, mapVideo, signDirectoryUrl } from '../server/bunny.js';
import { buildRequest } from '../server/claude.js';

test('firma TUS = sha256(library + key + expire + video)', () => {
  const want = createHash('sha256').update('123' + 'KEY' + '1700000000' + 'abc-guid').digest('hex');
  assert.equal(tusSignature(123, 'KEY', 1700000000, 'abc-guid'), want);
});

test('estado de Bunny → entrega', () => {
  const v = { guid: 'g1', status: 4, encodeProgress: 100, width: 3840, height: 1920, length: 92, availableResolutions: '720p,1080p,2160p', thumbnailFileName: 'thumbnail.jpg' };
  const m = mapVideo(v, 'vz-abc.b-cdn.net');
  assert.equal(m.status, 'ready'); assert.equal(m.playable, true);
  assert.equal(m.bunny.hls, 'https://vz-abc.b-cdn.net/g1/playlist.m3u8');
  assert.equal(m.bunny.thumb, 'https://vz-abc.b-cdn.net/g1/thumbnail.jpg');
  assert.deepEqual(m.bunny.resolutions, ['720p', '1080p', '2160p']);
  assert.equal(mapVideo({ guid: 'g', status: 3, availableResolutions: '720p' }, 'h').playable, true);
  assert.equal(mapVideo({ guid: 'g', status: 3 }, 'h').status, 'processing');
  assert.equal(mapVideo({ guid: 'g', status: 5 }, 'h').status, 'error');
  assert.equal(mapVideo({ guid: 'g', status: 0 }, 'h').status, 'uploading');
});

test('token de CDN por carpeta cubre el playlist y sus segmentos', () => {
  const u = signDirectoryUrl('https://vz-abc.b-cdn.net/g1/playlist.m3u8', 'SECRET', 60);
  const m = u.match(/^https:\/\/vz-abc\.b-cdn\.net\/bcdn_token=([A-Za-z0-9_-]+)&token_path=%2Fg1%2F&expires=(\d+)\/g1\/playlist\.m3u8$/);
  assert.ok(m, u);
  const want = createHash('sha256').update('SECRET' + '/g1/' + m[2] + 'token_path=/g1/').digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  assert.equal(m[1], want);
});

test('Claude: manual del 360 en caché, imágenes en el último turno del usuario, turnos alternados', () => {
  const r = buildRequest({
    module: 'sgx360', json: true,
    messages: [{ role: 'assistant', content: 'hola' }, { role: 'user', content: 'a' }, { role: 'user', content: 'b' }, { role: 'assistant', content: '{}' }, { role: 'user', content: 'c' }],
    images: [{ type: 'image/png', data: 'AAAA' }],
  }, 'MODEL');
  assert.equal(r.model, 'MODEL');
  assert.ok(r.system.some((s) => s.cache_control && s.text.length > 1000), 'manual con caché');
  assert.deepEqual(r.messages.map((m) => m.role), ['user', 'assistant', 'user']);
  assert.equal(r.messages[0].content.length, 2);
  assert.equal(r.messages[2].content[0].type, 'image');
  for (const module of ['fooh', 'content']) {
    const f = buildRequest({ module, project: { name: 'Lajas\n2026', client: 'Municipio' }, messages: [{ role: 'user', content: 'x' }] }, 'M');
    assert.ok(f.system.some((s) => s.cache_control && s.text.length > 1000), `${module} lleva su manual con caché`);
    assert.ok(f.system.some((s) => s.text.includes('«Lajas 2026»') && s.text.includes('«Municipio»')), 'el proyecto abierto va como dato, en una línea');
  }
  const n = buildRequest({ module: 'otro', messages: [{ role: 'user', content: 'x' }] }, 'M');
  assert.ok(!n.system.some((s) => s.cache_control), 'un módulo sin manual no lleva caché');
  assert.throws(() => buildRequest({ messages: [] }, 'M'));
});
