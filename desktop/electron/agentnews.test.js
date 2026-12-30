import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgentNews } from './agentnews.js';

const setup = () => {
  const s = { online: [{ key: 'Pixel', id: 'usb1' }], got: [], reply: 'ok' };
  s.news = createAgentNews({ phones: () => s.online, send: async (id, n) => { if (s.reply === 'gagal') throw new Error('putus'); s.got.push(`${id} ${n.kind} ${n.id}`); return s.reply; } });
  return s;
};

test('dijawab saat HP tersambung: langsung hilang, sekali saja', async () => {
  const s = setup();
  await s.news.tell({ kind: 'ask', id: 'a' });
  await s.news.tell({ kind: 'gone', id: 'a' });
  await s.news.again();
  assert.deepEqual(s.got, ['usb1 ask a', 'usb1 gone a']);
});

test('dijawab saat HP terputus: hilang begitu HP kembali, juga lewat jalur lain', async () => {
  const s = setup();
  await s.news.tell({ kind: 'ask', id: 'a' });
  await s.news.tell({ kind: 'ask', id: 'b' });
  s.online = [];
  await s.news.tell({ kind: 'gone', id: 'a' });
  await s.news.again();
  s.online = [{ key: 'Pixel', id: 'lan1' }];
  await s.news.again();
  await s.news.again();
  assert.deepEqual(s.got, ['usb1 ask a', 'usb1 ask b', 'lan1 gone a']); // b masih menunggu jawaban, jadi tidak disentuh
});

test('kiriman gagal atau app HP tidak menjawab: dicoba lagi', async () => {
  const s = setup();
  await s.news.tell({ kind: 'ask', id: 'a' });
  s.reply = 'gagal';
  await s.news.tell({ kind: 'gone', id: 'a' });
  s.reply = '';
  await s.news.again();
  s.reply = 'ok';
  await s.news.again();
  await s.news.again();
  assert.deepEqual(s.got, ['usb1 ask a', 'usb1 gone a', 'usb1 gone a']);
});

test('HP yang tidak pernah menerima permintaannya tidak dikirimi apa pun', async () => {
  const s = setup();
  s.online = [];
  await s.news.tell({ kind: 'ask', id: 'a' });
  await s.news.tell({ kind: 'gone', id: 'a' });
  s.online = [{ key: 'Pixel', id: 'usb1' }];
  await s.news.again();
  assert.deepEqual(s.got, []);
});
