import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandoff, createMove, micBusy, pickVideo } from './handoff.js';

const P = 'org.mpris.MediaPlayer2.plasma-browser-integration';

test('video: hanya dari ekstensi browser, dan hanya alamat web', () => {
  const v = { name: P, status: 'Playing', url: 'https://www.youtube.com/watch?v=a', title: 'Judul', position: 61.7 };
  assert.deepEqual(pickVideo([{ name: 'org.mpris.MediaPlayer2.spotify', status: 'Playing', url: 'https://open.spotify.com/x' }, { ...v, status: 'Paused', url: 'https://b.test/' }, v]),
    { player: P, url: v.url, site: 'YouTube', title: 'Judul', playing: true, position: 61 });
  for (const bad of [{ ...v, url: '' }, { ...v, url: 'file:///home/a.mp4' }, { ...v, url: 'http://localhost/x' }, { ...v, status: 'Stopped' }]) assert.equal(pickVideo([bad]), null);
});

test('video: ditawarkan sekali, digantikan saat berubah, dan dijeda saat dilanjutkan di HP', async () => {
  const log = [], paused = [];
  let now = { player: P, url: 'https://www.youtube.com/watch?v=a', site: 'YouTube', title: 'A', playing: true, position: 10 };
  const h = createHandoff({ read: async () => now, pause: async (p) => { paused.push(p); }, tell: (n) => log.push(n) });
  await assert.rejects(h.take(true), /sudah ditutup/);
  await h.step(true);
  assert.equal(log.length, 0); // baru sekilas
  for (let i = 0; i < 5; i++) { now = { ...now, position: now.position + 5 }; await h.step(true); }
  assert.equal(log.length, 1);
  assert.equal(log[0].url, 'https://www.youtube.com/watch?v=a&t=15s');
  now = { ...now, position: 125 };
  assert.deepEqual(await h.take(true), { url: 'https://www.youtube.com/watch?v=a&t=125s' });
  assert.deepEqual(paused, [P]);
  await assert.rejects(h.take(false), /sudah ditutup/);
  now = { ...now, playing: false };
  await h.step(true);
  assert.deepEqual([log.length, log[1].playing, log[1].position], [2, false, 125]);
  await h.step(false); // dimatikan di pengaturan
  await h.step(false);
  assert.deepEqual(log.slice(2), [{ kind: 'video-gone' }]);
});

test('mikrofon dipakai: rapat dihitung, pengukur suara dan perekam keluaran tidak', () => {
  const sources = [{ index: 1, name: 'mik' }, { index: 2, name: 'buds.monitor' }];
  const use = (binary, more = {}) => ({ source: 1, corked: false, properties: { 'application.process.binary': binary }, ...more });
  assert.equal(micBusy([use('Discord')], sources), true);
  assert.equal(micBusy([use('plasmashell'), use('pacat'), use(undefined), use('obs', { source: 2 }), use('zoom', { corked: true })], sources), false);
});

test('Buds: dilepas saat berdering, ditahan saat rapat, dan diambil lagi sesudahnya', async () => {
  const log = [], head = { mac: 'A', name: 'Buds', type: 'Headset', audio: true, connected: true };
  let fail = 1, busy = false, there = false, stay = null;
  const opt = { meeting: true, back: true };
  const m = createMove({
    bt: { list: async () => ({ devices: [head, { mac: 'B', type: 'Speaker', audio: true, connected: true }, { mac: 'C', type: 'Headset', audio: true, connected: false }] }),
      setConnected: async (mac, on) => { log.push([mac, on]); if (on && fail-- > 0) throw new Error('masih dipakai HP'); } },
    meeting: async () => busy, onPhone: async () => there, options: () => opt, told: (name, back) => { stay = back; }, wait: async () => {},
  });
  const taken = await m.pause();
  assert.deepEqual([taken, log], [['A'], [['A', false]]]);
  assert.equal(await m.play(taken), true);
  assert.deepEqual(log.slice(1), [['A', true], ['A', true]]); // percobaan kedua berhasil
  await stay();
  assert.equal(log.length, 4);
  busy = true;
  assert.deepEqual(await m.pause(), []);
  opt.meeting = false; there = true;
  assert.deepEqual(await m.pause(), []); // sudah tersambung ke HP juga
  opt.back = false;
  assert.equal(await m.play(['A']), false); // tetap di HP, jadi musik tidak dilanjutkan lewat speaker laptop
  assert.equal(log.length, 4);
});
