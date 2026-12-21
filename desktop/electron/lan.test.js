// Uji mode Tanpa debug: kripto, pencocokan kode ECDH, dan amplop terenkripsi lewat HTTP dengan "HP tiruan".
import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH } from 'node:crypto';
import http from 'node:http';
import { deriveFromShared, lanKey, open, parsePub, seal, startLan } from './lan.js';
import { hmac } from './adb.js';

test('seal dan open: bolak-balik, dan menolak isi yang diubah atau tujuan lain', () => {
  const key = lanKey('token-rahasia');
  const box = seal(key, Buffer.from('halo'), 'up');
  assert.equal(open(key, box, 'up').toString(), 'halo');
  assert.throws(() => open(key, box, 'down'));
  const bad = Buffer.from(box);
  bad[14] ^= 1;
  assert.throws(() => open(key, bad, 'up'));
  assert.throws(() => open(lanKey('lain'), box, 'up'));
});

test('kode dan token sama di kedua sisi ECDH, beda jika ada penyusup', () => {
  const phone = createECDH('prime256v1');
  const desk = createECDH('prime256v1');
  const pp = phone.generateKeys();
  const dp = desk.generateKeys();
  const a = deriveFromShared(phone.computeSecret(dp), pp, dp);
  const b = deriveFromShared(desk.computeSecret(pp), pp, dp);
  assert.deepEqual(a, b);
  assert.match(a.code, /^\d{6}$/);
  const evil = createECDH('prime256v1');
  const ep = evil.generateKeys();
  const c = deriveFromShared(desk.computeSecret(ep), ep, dp); // laptop menghitung dengan kunci penyusup
  assert.notEqual(c.token, a.token);
  assert.equal(parsePub(pp.toString('base64')).length, 65);
  assert.equal(parsePub('AAAA'), null);
});

const post = (port, path, body, headers = {}) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path, method: 'POST', headers }, (res) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
  });
  req.on('error', reject);
  req.end(body);
});

test('mencocokkan lewat WiFi, lalu amplop diteruskan ke server lokal dan perintah sampai ke HP', async () => {
  const tokens = new Map();
  const seen = [];
  // Server lokal tiruan: memeriksa MAC seperti notify.js
  const local = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const token = tokens.get(req.headers['x-id']);
      const ok = token && req.headers['x-mac'] === hmac(token, Buffer.concat(chunks));
      seen.push([req.url, ok, Buffer.concat(chunks).toString()]);
      res.writeHead(ok ? 204 : 403).end();
    });
  });
  await new Promise((r) => local.listen(0, '127.0.0.1', r));
  let lan;
  lan = startLan({
    name: () => 'Laptop Uji', host: '127.0.0.1', lanPort: 0, discoveryPort: 0, localPort: local.address().port,
    tokenFor: (id) => tokens.get(id) ?? null,
    onPairRequest: ({ phoneId }) => setTimeout(() => lan.answer(phoneId, true), 50),
    onPaired: ({ phoneId, token }) => tokens.set(phoneId, token),
  });
  await lan.listening;
  const port = lan.port();

  // HP: kirim kunci publik, hitung kode dan token sendiri
  const phone = createECDH('prime256v1');
  const pub = phone.generateKeys();
  const hello = JSON.parse((await post(port, '/lan/hello', JSON.stringify({ id: 'hp-uji-1', model: 'SM A566B', pub: pub.toString('base64') }))).body);
  const desktopPub = Buffer.from(hello.pub, 'base64');
  const { token } = deriveFromShared(phone.computeSecret(desktopPub), pub, desktopPub);
  const confirm = await post(port, '/lan/confirm', JSON.stringify({ id: 'hp-uji-1', match: true, mac: hmac(token, 'confirm') }));
  assert.equal(confirm.status, 200);
  assert.equal(JSON.parse(confirm.body).proof, hmac(token, 'desktop-confirm'));
  assert.equal(tokens.get('hp-uji-1'), token);

  // Notifikasi lewat amplop terenkripsi
  const key = lanKey(token);
  const env = seal(key, Buffer.from(JSON.stringify({ path: '/notify', body: Buffer.from('{"title":"Halo"}').toString('base64') })), 'up');
  const r = await post(port, '/lan/x', env, { 'x-id': 'hp-uji-1' });
  assert.equal(JSON.parse(open(key, r.body, 'down')).status, 204);
  assert.deepEqual(seen.at(-1), ['/notify', true, '{"title":"Halo"}']);

  // Amplop dengan kunci salah ditolak
  const wrong = seal(lanKey('salah'), Buffer.from('{}'), 'up');
  assert.equal((await post(port, '/lan/x', wrong, { 'x-id': 'hp-uji-1' })).status, 400);

  // Perintah laptop -> HP lewat poll, jawabannya kembali ke command()
  const pending = lan.command('hp-uji-1', 'RING', { a: '1' });
  const polled = await new Promise((resolve) => http.get({ host: '127.0.0.1', port, path: '/lan/poll?id=hp-uji-1' }, (res) => {
    const c = [];
    res.on('data', (x) => c.push(x));
    res.on('end', () => resolve(JSON.parse(open(key, Buffer.concat(c), 'down'))));
  }));
  assert.equal(polled[0].action, 'RING');
  const result = seal(key, Buffer.from(JSON.stringify({ path: '/lan/result', body: Buffer.from(JSON.stringify({ cid: polled[0].cid, data: 'ok' })).toString('base64') })), 'up');
  await post(port, '/lan/x', result, { 'x-id': 'hp-uji-1' });
  assert.equal(await pending, 'ok');

  // HP tak dikenal ditolak
  assert.equal((await post(port, '/lan/x', env, { 'x-id': 'orang-lain' })).status, 403);
  lan.close();
  local.close();
});
