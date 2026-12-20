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

import { addHistory, appsFrom, appId } from './notes.js';

test('addHistory menyimpan, memperbarui, dan menandai yang dihapus', () => {
  let h = addHistory([], wa('a'), 1);
  h = addHistory(h, wa('b', { text: 'kedua' }), 2);
  h = addHistory(h, wa('a', { text: 'diperbarui' }), 3);
  assert.deepEqual(h.map((n) => [n.key, n.text, n.at]), [['a', 'diperbarui', 3], ['b', 'kedua', 2]]);
  h = addHistory(h, { key: 'b', removed: true });
  assert.equal(h.find((n) => n.key === 'b').removed, true);
  assert.equal(h.length, 2);
  assert.equal(addHistory(h, { key: 'tidak-ada', removed: true }), h);
});

test('appsFrom merangkum app dari riwayat dan daftar bisukan', () => {
  let h = addHistory([], { key: '1', app: 'WhatsApp', pkg: 'com.whatsapp', text: 'a' }, 5);
  h = addHistory(h, { key: '2', app: 'WhatsApp', pkg: 'com.whatsapp', text: 'b' }, 9);
  h = addHistory(h, { key: '3', app: 'Telegram', text: 'c' }, 7);
  const apps = appsFrom(h, ['com.whatsapp', 'com.shopee.id']);
  assert.deepEqual(apps.map((a) => [a.id, a.count, a.muted]), [['com.whatsapp', 2, true], ['Telegram', 1, false], ['com.shopee.id', 0, true]]);
  assert.equal(appId({ app: 'Telegram' }), 'Telegram');
});

test('addHistory mencatat kembaran yang datang bersamaan sekali saja', () => {
  let h = addHistory([], wa('ringkasan'), 1000);
  h = addHistory(h, wa('pesan', { canReply: true }), 1500);
  assert.deepEqual(h.map((n) => [n.key, n.canReply]), [['pesan', true]]);
  h = addHistory(h, wa('besok'), 1500 + 60_000); // pesan sama tapi jauh kemudian: dicatat lagi
  assert.equal(h.length, 2);
});
