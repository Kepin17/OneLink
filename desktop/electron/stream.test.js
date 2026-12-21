// Aliran HP ke laptop (touchpad, mikrofon, kamera) lewat server lokal: paket terenkripsi dengan token HP.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createNotifyServer } from './notify.js';
import { lanKey, seal } from './lan.js';
import { packetReader } from './stream.js';
import { hmac } from './adb.js';

const TOKEN = 'b'.repeat(64);
const ID = 'HP-1';
const frame = (buf) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(buf.length);
  return Buffer.concat([len, buf]);
};

test('packetReader merakit paket yang terpotong-potong', () => {
  const got = [];
  const r = packetReader(100, (p) => got.push(p.toString()));
  const all = Buffer.concat([frame(Buffer.from('halo')), frame(Buffer.from('dunia'))]);
  for (const b of all) r.push(Buffer.from([b]));
  assert.deepEqual(got, ['halo', 'dunia']);
  assert.throws(() => packetReader(3, () => {}).push(frame(Buffer.from('terlalu panjang'))), /terlalu besar/);
});

async function withServer(accept, fn) {
  const got = [];
  const server = createNotifyServer({
    tokenFor: (id) => (id === ID ? TOKEN : null),
    onNotification: () => {},
    onStream: (p) => got.push(p),
    acceptStream: accept,
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try { await fn(server.address().port, got); } finally { server.close(); }
}

/** Kirim aliran seperti LinkStream.kt: satu POST chunked berisi paket tersegel. */
function stream(port, kind, packets, { id = ID, sealKind = kind } = {}) {
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path: `/stream?kind=${kind}`, method: 'POST', headers: { 'x-id': id }, agent: false }, (res) => { // agent: false, server menutup sambungan setelah penolakan, jangan dipakai ulang
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', () => resolve('putus'));
    const key = lanKey(TOKEN);
    for (const p of packets) req.write(frame(seal(key, Buffer.from(p), sealKind)));
    req.end();
  });
}

test('aliran input diterima dan dibuka, diakhiri packet null', async () => {
  await withServer(() => null, async (port, got) => {
    assert.equal(await stream(port, 'input', ['[{"t":"m","x":3,"y":4}]', '[{"t":"c","b":"left"}]']), 204);
    assert.deepEqual(got.map((g) => [g.deviceId, g.kind, g.packet?.toString() ?? null]), [
      [ID, 'input', '[{"t":"m","x":3,"y":4}]'], [ID, 'input', '[{"t":"c","b":"left"}]'], [ID, 'input', null]]);
  });
});

test('aliran ditolak: HP asing, jenis lain di aad, jenis tak dikenal, belum diizinkan', async () => {
  await withServer((id, kind) => (kind === 'input' ? 'Nyalakan dulu di laptop' : null), async (port, got) => {
    assert.equal(await stream(port, 'mic', ['x'], { id: 'asing' }), 403);
    assert.equal(await stream(port, 'cam', ['x'], { sealKind: 'mic' }), 400); // paket mic tidak bisa dipakai sebagai cam
    assert.equal(await stream(port, 'layar', ['x']), 404);
    assert.equal(await stream(port, 'input', ['x']), 409);
    assert.ok(got.every((g) => g.packet === null), 'tidak ada paket yang diteruskan');
  });
});

test('/stream-ok menjawab alasan sebelum HP membuka aliran', async () => {
  await withServer((id, kind) => (kind === 'input' ? 'Nyalakan dulu di laptop' : null), async (port) => {
    const ask = async (kind, mac) => {
      const body = Buffer.from(JSON.stringify({ kind }));
      const res = await fetch(`http://127.0.0.1:${port}/stream-ok`, { method: 'POST', body,
        headers: { 'x-id': ID, 'x-mac': mac ?? hmac(TOKEN, Buffer.concat([Buffer.from('stream:'), body])) } });
      return [res.status, await res.text()];
    };
    assert.deepEqual(await ask('mic'), [200, 'ok']);
    assert.deepEqual(await ask('input'), [409, 'Nyalakan dulu di laptop']);
    assert.equal((await ask('mic', 'salah'))[0], 403);
  });
});
