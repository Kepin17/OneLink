// Uji server notifikasi dengan "HP tiruan" yang meniru NotifyService.kt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createNotifyServer, createNoticeFilter } from './notify.js';
import { hmac } from './adb.js';

const TOKEN = 'a'.repeat(64);
const ID = 'R58M123';

async function withServer(fn) {
  const got = [];
  const server = createNotifyServer({
    tokenFor: (id) => (id === ID ? TOKEN : null),
    onNotification: (n) => got.push(n),
    onClipboard: (c) => got.push({ clip: c }),
    onImage: (i) => got.push({ image: i }),
    onRemote: (r) => got.push({ remote: r }),
    onOpen: (o) => got.push({ open: o }),
    takeImage: (id) => (id === 'sekali' && !got.some((g) => g.taken) ? (got.push({ taken: true }), Buffer.from('png')) : null),
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base, got);
  } finally {
    server.close();
  }
}

/** Sama seperti NotifyService.forward: cek bukti desktop, lalu kirim dengan MAC. */
async function phoneSend(base, payload, { id = ID, token = TOKEN, path = '/notify' } = {}) {
  const nonce = randomUUID();
  const hello = await fetch(`${base}/hello?id=${id}&nonce=${nonce}`);
  if (hello.status !== 200) return { stage: 'hello', status: hello.status };
  const proof = await hello.text();
  if (proof !== hmac(token, `desktop:${nonce}`)) return { stage: 'proof' };
  const body = Buffer.from(JSON.stringify(payload));
  const signed = path === '/clip' ? Buffer.concat([Buffer.from('clip:'), body]) : body;
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'x-id': id, 'x-mac': hmac(token, signed) },
    body,
  });
  return { stage: 'notify', status: res.status };
}

test('HP terpercaya bisa mengirim notifikasi', () =>
  withServer(async (base, got) => {
    const r = await phoneSend(base, { key: 'k1', app: 'WhatsApp', title: 'Rina', text: 'Halo', removed: false });
    assert.deepEqual(r, { stage: 'notify', status: 204 });
    assert.deepEqual(got, [{ deviceId: ID, key: 'k1', app: 'WhatsApp', pkg: '', title: 'Rina', text: 'Halo', removed: false, canReply: false, call: false }]);
    await phoneSend(base, { key: 'k2', app: 'WhatsApp', title: 'Rina', text: 'Halo', canReply: true });
    assert.equal(got[1].canReply, true);
  }));

test('HP tidak dikenal ditolak di /hello', () =>
  withServer(async (base, got) => {
    assert.deepEqual(await phoneSend(base, { key: 'k' }, { id: 'lain' }), { stage: 'hello', status: 403 });
    assert.equal((await fetch(`${base}/hello?nonce=x`)).status, 403);
    assert.equal(got.length, 0);
  }));

test('HP dengan token salah tidak menerima bukti yang cocok', () =>
  withServer(async (base) => {
    assert.deepEqual(await phoneSend(base, { key: 'k' }, { token: 'salah' }), { stage: 'proof' });
  }));

test('MAC salah atau tidak ada ditolak', () =>
  withServer(async (base, got) => {
    const body = JSON.stringify({ key: 'k', text: 'x' });
    const post = (headers) => fetch(`${base}/notify`, { method: 'POST', headers, body }).then((r) => r.status);
    assert.equal(await post({ 'x-id': ID, 'x-mac': hmac('salah', body) }), 403);
    assert.equal(await post({ 'x-id': ID }), 403);
    assert.equal(await post({ 'x-id': 'lain', 'x-mac': hmac(TOKEN, body) }), 403);
    assert.equal(got.length, 0);
  }));

test('isi dibatasi dan dibersihkan', () =>
  withServer(async (base, got) => {
    const r = await phoneSend(base, { key: 'k', app: 'A', title: 'x'.repeat(900), text: { a: 1 }, removed: 'ya' });
    assert.equal(r.status, 204);
    assert.equal(got[0].title.length, 500);
    assert.equal(got[0].text, '[object Object]');
    assert.equal(got[0].removed, false);
  }));

test('JSON rusak dapat 400, isi terlalu besar diputus', () =>
  withServer(async (base, got) => {
    const bad = Buffer.from('{bukan json');
    const r = await fetch(`${base}/notify`, { method: 'POST', headers: { 'x-id': ID, 'x-mac': hmac(TOKEN, bad) }, body: bad });
    assert.equal(r.status, 400);

    const big = Buffer.alloc(20_000, 'a');
    const status = await fetch(`${base}/notify`, { method: 'POST', headers: { 'x-id': ID, 'x-mac': hmac(TOKEN, big) }, body: big })
      .then((res) => res.status)
      .catch(() => 'putus');
    assert.ok(status === 413 || status === 'putus', `status ${status}`);
    assert.equal(got.length, 0);
  }));

test('rute lain dapat 404', () =>
  withServer(async (base) => {
    assert.equal((await fetch(`${base}/`)).status, 404);
    assert.equal((await fetch(`${base}/notify`)).status, 404);
  }));

test('clipboard dari HP diterima, dibatasi, dan tidak bisa memakai MAC notifikasi', () =>
  withServer(async (base, got) => {
    assert.equal((await phoneSend(base, { text: 'kode 1234' }, { path: '/clip' })).status, 204);
    assert.deepEqual(got[0], { clip: { deviceId: ID, text: 'kode 1234' } });

    assert.equal((await phoneSend(base, { text: 'x'.repeat(5000) }, { path: '/clip' })).status, 204);
    assert.equal(got[1].clip.text.length, 4000);

    assert.equal((await phoneSend(base, { text: '' }, { path: '/clip' })).status, 400);

    // Isi yang ditandatangani untuk /notify ditolak di /clip
    const body = JSON.stringify({ text: 'x' });
    const r = await fetch(`${base}/clip`, { method: 'POST', headers: { 'x-id': ID, 'x-mac': hmac(TOKEN, body) }, body });
    assert.equal(r.status, 403);
    assert.equal(got.length, 2);
  }));

test('notifikasi panggilan ditandai call', () =>
  withServer(async (base, got) => {
    await phoneSend(base, { key: 'c', app: 'Telepon', title: 'Ibu', text: 'Panggilan masuk', call: true });
    assert.equal(got[0].call, true);
  }));

async function sendImage(base, body, { token = TOKEN, prefix = 'clipimg:' } = {}) {
  const res = await fetch(`${base}/clip-image`, {
    method: 'POST', headers: { 'x-id': ID, 'x-mac': hmac(token, Buffer.concat([Buffer.from(prefix), body])) }, body,
  });
  return res.status;
}

test('gambar dari HP: hanya PNG/JPEG ber-MAC yang diterima', () =>
  withServer(async (base, got) => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
    assert.equal(await sendImage(base, png), 204);
    assert.equal(got[0].image.kind, 'png');
    assert.equal(await sendImage(base, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2])), 204);
    assert.equal(await sendImage(base, Buffer.from('bukan gambar')), 415);
    assert.equal(await sendImage(base, png, { token: 'salah' }), 403);
    assert.equal(await sendImage(base, png, { prefix: 'clip:' }), 403); // MAC untuk teks tidak berlaku di gambar
    assert.equal(got.filter((g) => g.image).length, 2);
  }));

test('gambar untuk HP diambil sekali dengan id', () =>
  withServer(async (base) => {
    assert.equal((await fetch(`${base}/clip-image?id=salah`)).status, 404);
    const r = await fetch(`${base}/clip-image?id=sekali`);
    assert.equal(r.status, 200);
    assert.equal(await r.text(), 'png');
    assert.equal((await fetch(`${base}/clip-image?id=sekali`)).status, 404);
  }));

async function sendJson(base, path, prefix, payload, token = TOKEN) {
  const body = Buffer.from(JSON.stringify(payload));
  const res = await fetch(`${base}${path}`, { method: 'POST', headers: { 'x-id': ID, 'x-mac': hmac(token, Buffer.concat([Buffer.from(prefix), body])) }, body });
  return res.status;
}

test('remote presentasi dan buka di laptop hanya dengan MAC yang benar', () =>
  withServer(async (base, got) => {
    assert.equal(await sendJson(base, '/remote', 'remote:', { action: 'next' }), 204);
    assert.equal(await sendJson(base, '/remote', 'remote:', { action: 'laser', x: 0.4, y: 0.6 }), 204);
    assert.equal(await sendJson(base, '/remote', 'remote:', { action: 'shutdown' }), 400);
    assert.equal(await sendJson(base, '/remote', 'clip:', { action: 'next' }), 403);
    assert.equal(await sendJson(base, '/open', 'open:', { url: 'https://youtu.be/x', position: 61 }), 204);
    assert.equal(await sendJson(base, '/open', 'open:', { url: 'https://youtu.be/x' }, 'salah'), 403);
    assert.deepEqual(got.map((g) => g.remote?.action ?? g.open?.url), ['next', 'laser', 'https://youtu.be/x']);
    assert.equal(got[2].open.position, 61);
  }));

test('POST /file menyimpan file hanya jika MAC cocok, dan /eq menjawab JSON', async () => {
  const { createNotifyServer, safeFileName } = await import('./notify.js');
  const { hmac } = await import('./adb.js');
  const { readFileSync, rmSync } = await import('node:fs');
  assert.equal(safeFileName('../../etc/passwd'), 'passwd');
  assert.equal(safeFileName('a:b?.pdf'), 'a_b_.pdf');
  assert.equal(safeFileName('...'), 'file');
  const got = [];
  const server = createNotifyServer({
    tokenFor: (id) => (id === 'hp' ? 'rahasia' : null), onNotification() {},
    onFile: (f) => { got.push({ ...f, data: readFileSync(f.tmp, 'utf8') }); rmSync(f.tmp); },
    onEq: async ({ patch }) => ({ ok: true, patch }),
    onPc: async ({ action, nonce }) => ({ action, nonce }),
    onBt: async ({ action, mac }) => ({ action, mac }),
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  const name = Buffer.from('laporan.pdf').toString('base64');
  const body = 'isi file';
  const ok = await fetch(`${url}/file`, { method: 'POST', headers: { 'x-id': 'hp', 'x-name': name, 'x-mac': hmac('rahasia', `file:${name}:${body}`) }, body });
  assert.equal(ok.status, 204);
  assert.deepEqual(got.map((f) => [f.name, f.data, f.size]), [['laporan.pdf', 'isi file', 8]]);
  const bad = await fetch(`${url}/file`, { method: 'POST', headers: { 'x-id': 'hp', 'x-name': name, 'x-mac': 'salah' }, body });
  assert.equal(bad.status, 403);
  assert.equal(got.length, 1);
  const eqBody = JSON.stringify({ preset: 'bass' });
  const eq = await fetch(`${url}/eq`, { method: 'POST', headers: { 'x-id': 'hp', 'x-mac': hmac('rahasia', `eq:${eqBody}`) }, body: eqBody });
  assert.equal(eq.status, 200);
  assert.deepEqual(await eq.json(), { ok: true, patch: { preset: 'bass' } });
  const bt = (b, prefix = 'bt:') => fetch(`${url}/bt`, { method: 'POST', headers: { 'x-id': 'hp', 'x-mac': hmac('rahasia', prefix + JSON.stringify(b)) }, body: JSON.stringify(b) });
  assert.deepEqual(await (await bt({ action: 'connect', mac: 'x' })).json(), { action: 'connect', mac: 'x' });
  assert.equal((await bt({ action: 'remove' })).status, 400);
  const pcBody = JSON.stringify({ action: 'lock', nonce: 'n' });
  const pc = await fetch(`${url}/pc`, { method: 'POST', headers: { 'x-id': 'hp', 'x-mac': hmac('rahasia', `pc:${pcBody}`) }, body: pcBody });
  assert.deepEqual(await pc.json(), { action: 'lock', nonce: 'n' });
  assert.equal((await bt({}, 'eq:')).status, 403); // MAC equalizer tidak bisa dipakai untuk Bluetooth
  server.close();
});

test('cloud: lewat WiFi dan lewat server lokal, isi biner utuh, alasan penolakan sampai, MAC file biasa ditolak', async () => {
  const { lanKey, open, seal, startLan } = await import('./lan.js');
  const { readFileSync, rmSync } = await import('node:fs');
  const bytes = Buffer.from([0, 255, 13, 10, 200]);
  const got = [];
  const server = createNotifyServer({
    tokenFor: (id) => (id === ID ? TOKEN : null), onNotification() {},
    onCloud: async (r) => { if (r.do === 'gagal') throw new Error('Sudah tidak ada'); return r.do === 'get' ? bytes : r; },
    onCloudFile: async (f) => { got.push([f.name, readFileSync(f.tmp)]); rmSync(f.tmp); if (f.name === 'penuh') throw new Error('Ruang habis'); },
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const localPort = server.address().port;
  const lan = startLan({ host: '127.0.0.1', lanPort: 0, discoveryPort: 0, localPort, tokenFor: (id) => (id === ID ? TOKEN : null) });
  await lan.listening;
  const key = lanKey(TOKEN);
  const ask = async (path, body, name) => {
    const env = seal(key, Buffer.from(JSON.stringify({ path, body: Buffer.from(body).toString('base64'), name })), 'up');
    const res = await fetch(`http://127.0.0.1:${lan.port()}/lan/x`, { method: 'POST', headers: { 'x-id': ID }, body: env });
    const out = JSON.parse(open(key, Buffer.from(await res.arrayBuffer()), 'down'));
    return [out.status, Buffer.from(out.body, 'base64')];
  };
  try {
    assert.deepEqual(JSON.parse((await ask('/cloud', '{"do":"list"}'))[1]), { do: 'list' });
    assert.deepEqual(await ask('/cloud', '{"do":"get"}'), [200, bytes]);
    assert.deepEqual(await ask('/cloud', '{"do":"gagal"}'), [409, Buffer.from('Sudah tidak ada')]);
    const name = JSON.stringify({ name: '../a.jpg', camera: true });
    assert.equal((await ask('/cloud-file', bytes, Buffer.from(name).toString('base64')))[0], 204);
    assert.deepEqual(got[0], [name, bytes]);
    assert.deepEqual(await ask('/cloud-file', bytes, Buffer.from('penuh').toString('base64')), [409, Buffer.from('Ruang habis')]);
    const swapped = await fetch(`http://127.0.0.1:${localPort}/cloud-file`, { method: 'POST', body: 'x', headers: { 'x-id': ID, 'x-name': 'YQ==', 'x-mac': hmac(TOKEN, 'file:YQ==:x') } });
    assert.equal(swapped.status, 403);
  } finally {
    lan.close();
    server.close();
  }
});

test('saringan notifikasi: kartu pemutar dibuang, video baru dan pesan tetap muncul', async () => {
  const yt = 'com.google.android.youtube';
  const check = createNoticeFilter(async () => ({ app: yt, title: 'Video A' }));
  const n = (key, title, text = '', pkg = yt) => ({ deviceId: 'hp', key, pkg, title, text });
  assert.equal(await check(n('pemutar', 'Video A')), 'media');
  assert.equal(await check(n('pemutar', 'Iklan')), 'media');
  await check({ ...n('pemutar', ''), removed: true });
  assert.equal(await check(n('pemutar', 'Video B')), 'media');
  assert.equal(await check(n('unggahan1', 'Kanal X', 'Video baru')), null);
  assert.equal(await check(n('unggahan2', 'Kanal Y', 'Video baru')), null);
  const wa = (text) => n('chat', 'Budi', text, 'com.whatsapp');
  assert.equal(await check(wa('halo'), 0), null);
  assert.equal(await check(wa('halo'), 3000), 'repeat');
  assert.equal(await check(wa('ok'), 4000), null);
  assert.equal(await check(wa('ok'), 20_000), null);
  const off = createNoticeFilter(async () => { throw new Error('HP putus'); });
  assert.equal(await off(n('x', 'Video A')), null);
});
