import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDoor, hasFace, parseRequest, phonesOf, pickPhone, readFace, soundState, watchSound, writeSound } from './onedesk.js';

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

test('equalizer: oneLink membaca dan mengubah setelan OneDesk', async () => {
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

test('equalizer: perubahan dari OneDesk terdengar sekali', async () => {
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
