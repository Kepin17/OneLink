import test from 'node:test';
import assert from 'node:assert/strict';
import { createCallPause, createFresh, parsePlayer, perform, pickPlayer } from './laptop.js';

test('parsePlayer dan pickPlayer memilih yang sedang memutar', () => {
  const meta = JSON.stringify({ type: 'a{sv}', data: { 'xesam:title': { type: 's', data: 'Lagu' }, 'xesam:artist': { type: 'as', data: ['A', 'B'] } } });
  const p = parsePlayer('org.mpris.MediaPlayer2.spotify', `{"type":"s","data":"Paused"}\n${meta}\n`);
  assert.deepEqual([p.app, p.status, p.title, p.artist], ['spotify', 'Paused', 'Lagu', 'A, B']);
  assert.equal(pickPlayer([{ status: 'Stopped' }, p, { status: 'Playing', app: 'x' }]).app, 'x');
  assert.equal(pickPlayer([{ status: 'Stopped' }]), null);
});

test('createFresh menolak ulangan, nonce pendek, dan waktu yang jauh', () => {
  let t = 1_000_000;
  const fresh = createFresh(() => t);
  const n = 'a'.repeat(16);
  assert.equal(fresh({ at: t, nonce: n }), true);
  assert.equal(fresh({ at: t, nonce: n }), false);
  assert.equal(fresh({ at: t, nonce: 'x' }), false);
  assert.equal(fresh({ nonce: 'b'.repeat(16) }), false);
  t += 500_000; // nonce lama sudah dibuang, tetapi waktunya juga sudah lewat
  assert.equal(fresh({ at: 1_000_000, nonce: n }), false);
});

test('tidur dan matikan ditolak selama belum diizinkan', { skip: process.platform !== 'linux' }, async () => {
  for (const action of ['suspend', 'poweroff']) await assert.rejects(perform({ action }, { power: false }), /Izinkan dulu/);
  await assert.rejects(perform({ action: 'volume', value: 900 }, {}), /Volume/);
  await assert.rejects(perform({ action: 'rm' }, {}), /tidak dikenal/);
});

test('jeda saat telepon: sekali jeda, lanjut setelah panggilan terakhir selesai', async () => {
  const log = [];
  const c = createCallPause({ pause: async () => { log.push('jeda'); return ['p']; }, play: (n) => log.push(n), delay: 20 });
  const wait = () => new Promise((r) => { setTimeout(r, 50); });
  c.event({ deviceId: 'hp', key: 'dering' }, true);
  c.event({ deviceId: 'hp', key: 'dering', removed: true }, true);
  c.event({ deviceId: 'hp', key: 'bicara' }, true); // diangkat: kunci baru, musik tetap dijeda
  await wait();
  assert.deepEqual(log, ['jeda']);
  c.prune(() => false); // HP terputus
  await wait();
  assert.deepEqual(log, ['jeda', ['p']]);
  c.event({ deviceId: 'hp', key: 'x' }, false); // dimatikan di pengaturan
  await wait();
  assert.equal(log.length, 2);
});
