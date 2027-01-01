import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { CLOUD_PART, agent, askAi, cloud, cloudHere, cloudPut, createDoor, hasFace, parseRequest, phonesOf, pickPhone, readFace, soundState, watchAgent, watchSound, writeSound } from './onedesk.js';

const usb = { serial: 'U1', id: 'U1', model: 'Galaxy', status: 'ready', battery: { level: 80, charging: true } };
const lan = { serial: 'lan:p1', id: 'p1', model: 'Galaxy', status: 'ready', transport: 'lan', battery: { level: 79 } };
const other = { serial: 'lan:p2', id: 'p2', model: 'Pixel', status: 'offline', transport: 'lan' };
const fresh = { serial: 'X', id: 'X', model: 'Asing', status: 'new' };

test('argumen dibaca, dan pembukaan biasa bukan perintah', () => {
  assert.equal(parseRequest(['/opt/onelink', '--no-sandbox']), null);
  assert.equal(parseRequest(['--send', '.', '--']), null);
  assert.deepEqual(parseRequest(['--mirror', '--phone=U1', '.']), { action: 'mirror', phone: 'U1', files: [] });
  assert.deepEqual(parseRequest(['--send', '--phone=U1', '.', '--', 'a b.txt', '/x/--mirror'], '/rumah'), { action: 'send', phone: 'U1', files: ['/rumah/a b.txt', '/x/--mirror'] });
});

test('status: satu entri per HP, yang belum dicocokkan tidak ikut', () => {
  assert.deepEqual(phonesOf([other, lan, fresh, usb]), [
    { id: 'U1', name: 'Galaxy', online: true, level: 80, charging: true },
    { id: 'p2', name: 'Pixel', online: false, level: -1, charging: false },
  ]);
  assert.equal(pickPhone([lan, usb], 'p1').serial, 'U1'); // HP yang sama, jalur kabel didahulukan
  assert.equal(pickPhone([lan, usb]).serial, 'U1');
  assert.equal(pickPhone([usb], 'p2'), null); // tidak pernah dikirim ke HP lain
  assert.equal(pickPhone([other, fresh]), null);
});

test('pintu: menulis status, menunggu HP, mengirim, dan melaporkan kegagalan', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'onelink-'));
  const told = [], pushed = [], mirrored = [];
  let list = [];
  const act = { devices: () => list, mirror: async (s) => mirrored.push(s), push: async (s, f) => pushed.push([s, f]), tell: (...t) => told.push(t), show: () => told.push('jendela') };
  const door = createDoor(act, path.join(dir, 'onelink'), 1500);
  const file = path.join(dir, 'onelink/status.json'), note = path.join(dir, 'catatan.txt');
  writeFileSync(note, 'x');
  const job = door.run({ action: 'send', phone: null, files: [note] });
  list = [usb];
  await job;
  assert.deepEqual(pushed, [['U1', [note]]]);
  assert.deepEqual(told.pop(), ['Terkirim ke Galaxy', 'catatan.txt']);
  door.write();
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).phones[0].level, 80);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  await door.run({ action: 'mirror', phone: null, files: [] });
  assert.deepEqual(mirrored, ['U1']);
  await door.run({ action: 'send', phone: null, files: [dir] });
  assert.equal(told.pop()[0], 'File tidak terkirim');
  await createDoor(act, null, 0).run({ action: 'mirror', phone: 'lain', files: [] });
  assert.deepEqual([told.pop(), told.pop()[0]], ['jendela', 'Mirroring tidak bisa dimulai']);
  door.close();
  assert.ok(!existsSync(file) && pushed.length === 1);
  rmSync(dir, { recursive: true });
});

test('equalizer: Olyzano Link membaca dan mengubah setelan Olyzano Desk', async () => {
  let s = { preset: 'Bass', gains: [7, 3, 0, 0, 1], last: ['Bass', [7, 3, 0, 0, 1]], bands: [80, 250, 1000, 3500, 9000], limit: 12, presets: [['Off', [0, 0, 0, 0, 0]], ['Music', [4, 1, -1, 1, 3]], ['Bass', [7, 3, 0, 0, 1]]] };
  const calls = [];
  const run = async (action, name, ...g) => {
    if (action === 'baca') return JSON.stringify(s);
    calls.push(name);
    const gains = g.map(Number);
    s = { ...s, preset: name, gains, last: gains.some(Boolean) ? [name, gains] : s.last };
    return '';
  };
  const look = (x) => [x.enabled, x.preset, x.gains[0]];
  assert.deepEqual(look(soundState(s)), [true, 'Bass', 7]);
  assert.deepEqual(soundState(s).presets, [{ id: 'Music', label: 'Musik' }, { id: 'Bass', label: 'Bass' }]);
  assert.deepEqual(look(soundState(await writeSound({ enabled: false }, run))), [false, 'Bass', 7]);
  assert.deepEqual(look(soundState(await writeSound({ enabled: true }, run))), [true, 'Bass', 7]);
  assert.deepEqual(look(soundState(await writeSound({ preset: 'Music' }, run))), [true, 'Music', 4]);
  assert.deepEqual(look(soundState(await writeSound({ gains: [1, 0, 0, 0, 0] }, run))), [true, 'custom', 1]);
  assert.deepEqual(calls, ['Off', 'Bass', 'Music', 'Custom']);
  for (const bad of [{}, { enabled: true }, { preset: 'datar' }, { gains: [1, 2, 3, 4, 5, 6, 7] }, { gains: ['--x', 0, 0, 0, 0] }]) await writeSound(bad, run);
  assert.equal(calls.length, 4);
});

test('equalizer: perubahan dari Olyzano Desk terdengar sekali', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'onedesk-'));
  const file = path.join(dir, 'suara.json');
  let heard = 0;
  const stop = watchSound(() => heard++, file);
  writeFileSync(path.join(dir, 'lain.json'), '1');
  for (let i = 0; i < 3; i++) { writeFileSync(`${file}.baru`, String(i)); renameSync(`${file}.baru`, file); }
  await new Promise((r) => setTimeout(r, 400));
  stop();
  rmSync(dir, { recursive: true });
  assert.equal(heard, 1);
});

test('readFace: hanya jawaban yang jelas berarti pemiliknya', async () => {
  const fail = (code) => async () => { throw Object.assign(new Error('x'), { code }); };
  assert.equal(await readFace(async () => {}), 'owner');
  assert.equal(await readFace(fail(2)), 'other');
  assert.equal(await readFace(fail(4)), 'service');
  for (const code of [1, 'ENOENT', null, undefined]) assert.equal(await readFace(fail(code)), 'no'); // rusak atau kehabisan waktu
  assert.equal(hasFace('/tidak/ada.py', '/tidak/ada.json'), false);
});

test('cloud: HP tidak bisa meminta alamat atau menaruh berkas langsung, dan berkas diambil sepotong demi sepotong', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'onelink-cloud-'));
  const file = path.join(dir, 'a.bin');
  const data = Buffer.alloc(CLOUD_PART + 5, 7);
  writeFileSync(file, data);
  const asked = [];
  const ask = async (r) => { asked.push(r); return { path: file, size: data.length, at: 9 }; };
  try {
    for (const bad of ['path', 'put', undefined, 'constructor']) await assert.rejects(cloud({ do: bad, id: 'awan/x' }, ask), /tidak dikenal/);
    assert.equal(asked.length, 0);
    await cloud({ do: 'list', folder: '' }, ask);
    const get = (from, more = {}) => cloud({ do: 'get', id: 'awan/a.bin', size: data.length, at: 9, from, ...more }, ask);
    assert.equal((await get(0)).length, CLOUD_PART);
    assert.equal((await get(CLOUD_PART)).length, 5);
    assert.equal((await get(data.length)).length, 0);
    await assert.rejects(get(-1), /tidak dikenal/);
    await assert.rejects(get(0, { at: 8 }), /berubah/);
    await cloudPut({ tmp: '/tmp/x', name: JSON.stringify({ name: 'a.jpg', camera: true, do: 'path' }) }, ask);
    assert.deepEqual(asked.at(-1), { do: 'put', tmp: '/tmp/x', name: 'a.jpg', folder: '', at: 0, camera: true });
    await assert.rejects(cloudPut({ tmp: '/tmp/x', name: 'bukan json' }, ask));
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('halaman Cloud: berkas dibuka lewat alamat dari Olyzano Desk, dan menambah dari laptop tidak bisa diminta HP', async () => {
  const log = [];
  const ask = async (r) => { log.push(r); return r.do === 'path' ? { path: '/awan/a.pdf' } : { count: 1 }; };
  const act = { open: (p) => log.push(['open', p]), send: (p, serial) => log.push(['send', p, serial]), pick: async () => [] };
  await cloudHere({ do: 'open', id: 'awan/a.pdf' }, act, ask);
  await cloudHere({ do: 'send', id: 'awan/a.pdf', serial: 'U1' }, act, ask);
  assert.deepEqual(log.filter(Array.isArray), [['open', '/awan/a.pdf'], ['send', '/awan/a.pdf', 'U1']]);
  assert.equal(await cloudHere({ do: 'pick', folder: 'Kuliah' }, act, ask), null); // dibatalkan
  await cloudHere({ do: 'add', paths: ['/x/a', 'relatif'], folder: 'Kuliah' }, act, ask);
  assert.deepEqual(log.at(-1), { do: 'add', paths: ['/x/a'], folder: 'Kuliah' });
  const ran = [];
  await cloudHere({ do: 'pause', on: true }, act, ask, async (...a) => ran.push(a));
  assert.deepEqual(ran, [['awan.py', 'jeda', 'ya']]);
  // Tautan berbagi: alamat relatif dibuang, tautannya langsung tersalin, dan HP tidak bisa memintanya
  let copied;
  const share = async (r) => { log.push(r); return { id: 'x', url: 'https://a/x#k', links: [{ id: 'x', url: 'https://a/x#k' }] }; };
  await cloudHere({ do: 'linkNew', ids: ['awan/a.pdf'], paths: ['/x/a', 'relatif'], hours: 24, once: 'ya', password: 'rahasia' }, { ...act, copy: (t) => { copied = t; } }, ask, null, share);
  assert.deepEqual(log.at(-1), { do: 'buat', ids: ['awan/a.pdf'], paths: ['/x/a'], hours: 24, once: false, password: 'rahasia' });
  assert.equal(copied, 'https://a/x#k');
  for (const what of ['links', 'linkNew', 'linkOff']) await assert.rejects(cloud({ do: what }, ask), /tidak dikenal/);
  await assert.rejects(cloudHere({ do: 'direct' }, act, ask), /tidak dikenal/); // kunci cloud tidak pernah sampai ke tampilan
  await assert.rejects(cloud({ do: 'add', paths: ['/etc/hosts'] }, ask), /tidak dikenal/);
});

test('Ask AI di HP: hanya permintaan dan isian yang dikenal yang diteruskan', async () => {
  const asked = [], ask = async (r) => { asked.push(r); return { chats: [] }; };
  assert.deepEqual(await askAi({ to: 'ask', do: 'list', find: 'x', at: 1, nonce: 'n', path: '/etc' }, ask), { chats: [] });
  assert.deepEqual(asked, [{ do: 'list', chat: 0, find: 'x', text: '' }]);
  await assert.rejects(askAi({ do: 'jawab' }, ask), /tidak dikenal/);
});

test('Agent di HP: permintaan diteruskan, galat menjadi kalimat, dan kabar menyambung lagi', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'onelink-')), door = path.join(dir, 'hp');
  const news = [], asked = [];
  await assert.rejects(agent({ do: 'list' }, door), /Buka Agent/);
  await assert.rejects(agent({ do: 'watch' }, door), /tidak dikenal/); // HP tidak bisa meminta aliran kabarnya
  const stop = watchAgent((n) => news.push(n), door, 30); // Agent belum dibuka
  const server = net.createServer((link) => link.on('error', () => {}).once('data', (d) => {
    const got = JSON.parse(d);
    if (got.do === 'watch') return link.write('{"kind":"hello"}\nrusak\n{"kind":"ask","id":"a"}\n');
    asked.push(got);
    return link.end(got.do === 'list' ? '{"chats":[]}\n' : '{"error":"laptop"}\n');
  }));
  await new Promise((r) => { server.listen(door, r); });
  assert.deepEqual(await agent({ do: 'list', at: 1, nonce: 'x' }, door), { chats: [] });
  assert.deepEqual(asked, [{ do: 'list' }]);
  await assert.rejects(agent({ do: 'answer', id: 'a', what: 'allow' }, door), /hanya bisa dijawab di laptop/);
  for (let i = 0; i < 100 && !news.length; i++) await new Promise((r) => { setTimeout(r, 20); });
  assert.deepEqual(news, [{ kind: 'ask', id: 'a' }]);
  stop();
  server.close();
  rmSync(dir, { recursive: true });
});
