import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeNote } from './notes.js';

const wa = (key, extra = {}) => ({ key, app: 'WhatsApp', title: 'Kepin Kerja', text: 'hi', ...extra });

test('notifikasi kembar digabung dan versi yang bisa dibalas dipertahankan', () => {
  let list = mergeNote([], wa('ringkasan'), 1);
  list = mergeNote(list, wa('pesan', { canReply: true }), 2);
  assert.deepEqual(list.map((n) => n.key), ['pesan']);
  list = mergeNote(list, wa('ringkasan2'), 3); // kembar tanpa Balas datang belakangan: diabaikan
  assert.deepEqual(list.map((n) => n.key), ['pesan']);
});

test('notifikasi berbeda tetap terpisah, terbaru di atas, dan bisa dihapus', () => {
  let list = mergeNote([], wa('a'), 1);
  list = mergeNote(list, wa('b', { text: 'halo lagi' }), 2);
  assert.deepEqual(list.map((n) => [n.key, n.at]), [['b', 2], ['a', 1]]);
  list = mergeNote(list, { key: 'a', removed: true });
  assert.deepEqual(list.map((n) => n.key), ['b']);
});

test('pembaruan dengan key sama menggantikan yang lama', () => {
  let list = mergeNote([], wa('a'), 1);
  list = mergeNote(list, wa('a', { text: 'hi (2 pesan)' }), 2);
  assert.equal(list.length, 1);
  assert.equal(list[0].text, 'hi (2 pesan)');
});

test('daftar dibatasi 100', () => {
  let list = [];
  for (let i = 0; i < 120; i++) list = mergeNote(list, wa(String(i), { text: String(i) }), i);
  assert.equal(list.length, 100);
  assert.equal(list[0].key, '119');
});
