// Penyusun daftar file cloud di HP (shared/cloud.js).
import assert from 'node:assert/strict';
import test from 'node:test';
import { filesIn, inFolder, kindOf, linkAbout, linkLeft, sortFiles, linkRows } from '../../shared/cloud.js';
import { qr } from '../../shared/qr.js';
import { createHash } from 'node:crypto';

const f = (id, size, at) => ({ id: `awan/${id}`, name: id.split('/').pop(), size, at });
const names = [f('CV.pdf', 5, 9), f('Kuliah/a10.txt', 1, 8), f('Kuliah/a2.txt', 9, 7), f('Kuliah/Sem 5/x.zip', 3, 10), f('Kuliahan/y.jpg', 2, 1)];

test('isi folder dari daftar nama, folder yang namanya mirip tidak ikut', () => {
  assert.deepEqual(inFolder(names, '').map((i) => [i.name, i.count]), [['Kuliah', 3], ['Kuliahan', 1], ['CV.pdf', undefined]]);
  assert.deepEqual(inFolder(names, 'Kuliah').map((i) => i.id), ['awan/Kuliah/Sem 5', 'awan/Kuliah/a10.txt', 'awan/Kuliah/a2.txt']);
  assert.equal(inFolder(names, '')[0].at, 10);
});

test('urutan: folder dulu, angka di nama dibaca sebagai angka', () => {
  const items = inFolder(names, 'Kuliah');
  assert.deepEqual(sortFiles(items, 'name', false).map((i) => i.name), ['Sem 5', 'a2.txt', 'a10.txt']);
  assert.deepEqual(sortFiles(items, 'size', true).map((i) => i.name), ['Sem 5', 'a2.txt', 'a10.txt']);
  assert.deepEqual(sortFiles(items, 'at', true).map((i) => i.name), ['Sem 5', 'a10.txt', 'a2.txt']);
});

test('folder yang dipilih menjadi semua isinya, tanpa dobel', () => {
  const [folder] = inFolder(names, '');
  assert.deepEqual(filesIn([folder, names[1]], names).map((i) => i.name), ['a10.txt', 'a2.txt', 'x.zip']);
});

test('jenis file', () => {
  assert.deepEqual(['a.JPG', 'b.mp4', 'c.docx', 'd.mp3', 'e.tar.gz', 'tanpa'].map((n) => kindOf(n)[0]), ['photo', 'video', 'doc', 'audio', 'archive', 'other']);
});

test('tautan berbagi: sisa waktu dan ringkasan unduhannya', () => {
  const left = (s) => linkLeft({ made: 0, expires: 1000 * 86400 }, 1000 * 86400 - s).text;
  assert.deepEqual([left(6.9 * 86400), left(7300), left(20), left(-5)], ['Berakhir 6 hari lagi', 'Berakhir 2 jam lagi', 'Berakhir 1 menit lagi', 'Berakhir 1 menit lagi']);
  assert.equal(linkLeft({ made: 0, expires: 100 }, 25).share, 0.75);
  assert.deepEqual([linkAbout({ count: 5, took: 2 }), linkAbout({ count: 0, opened: 1 }), linkAbout({ count: 0, opened: 0 })], ['5 kali diunduh, 2 perangkat', 'Dibuka 1 perangkat, belum diunduh', 'Belum dibuka']);
});

test('daftar tautan di HP memakai aturan yang sama dengan tautan.py', () => {
  const now = 1_000_000;
  const card = (more, info) => ({ url: 'https://share.example.com/a#b', made: now - 100, names: ['a.pdf', 'b.txt'], info: { expires: now + 3600, once: false, password: false, files: [5, 7], ...info }, ...more });
  const phone = { kind: 'Android, Chrome', at: now - 9, count: 2, files: [0] };
  const rows = linkRows({
    aktif: card({ from: 'hp' }), mati: card({ off: now - 5, made: now - 200 }), lewat: card({ made: now - 300 }, { expires: now - 1 }), sekali: card({ made: now - 400 }, { once: true }),
    sebagian: card({ made: now - 500 }, { once: true }), rusak: {}, kosong: null,
  }, {
    aktif: { files: { 0: { count: 2, at: now - 9 } }, devices: { x: phone, y: { kind: 'Windows, Edge', at: now - 3, count: 0, files: [] } } },
    sekali: { files: { 0: { count: 1 }, 1: { claim: { at: now - 1801 } } } }, sebagian: { files: { 0: { count: 1 }, 1: { claim: { at: now - 60 } } } },
  }, now);
  assert.deepEqual(rows.map((r) => [r.id, r.ended]), [['aktif', ''], ['mati', 'Dimatikan'], ['lewat', 'Kedaluwarsa'], ['sekali', 'Semua sudah diunduh'], ['sebagian', '']]);
  const [a] = rows;
  assert.deepEqual([a.size, a.count, a.opened, a.took, a.from, a.files[0].devices, a.files[1].count, a.devices[0].kind], [12, 2, 2, 1, 'hp', 1, 0, 'Windows, Edge']);
});

test('kode QR sama dengan hasil libqrencode', () => {
  const sum = (text, mask) => createHash('sha256').update(qr(text, mask).map((r) => r.map(Number).join('')).join('')).digest('hex').slice(0, 16);
  assert.deepEqual([sum('https://share.example.com/AAAAAAAAAAAAAAAAAAAAAA#BBBBBBBBBBBBBBBBBBBBBB', 4), sum('é'.repeat(80), 2)], ['296b08752fe9ddd6', 'e54aecf0c66254a1']);
  assert.equal(qr('x'.repeat(213)).length, 57);
  assert.equal(qr('x'.repeat(214)), null);
});
