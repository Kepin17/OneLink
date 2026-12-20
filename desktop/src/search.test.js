import test from 'node:test';
import assert from 'node:assert/strict';
import * as s from './search.js';

const names = (list) => list.map((x) => x.name);
const files = [
  { name: 'Laporan_Magang_Final.pdf', mtime: Date.parse('2026-11-23T10:00:00') },
  { name: 'IMG_20261220_101530.jpg', mtime: Date.parse('2026-12-20T10:15:30') },
  { name: 'Screenshot_20260115-080000.png', mtime: Date.parse('2026-01-15T08:00:00') },
  { name: 'VID_20261201_190000.mp4', mtime: Date.parse('2026-12-01T19:00:00') },
  { name: 'Résumé Kevien.docx', mtime: Date.parse('2026-06-01T09:00:00') },
  { name: 'onelink-release.apk', mtime: Date.parse('2026-12-19T09:00:00') },
  { name: 'backup.zip', mtime: Date.parse('2025-03-02T09:00:00') },
];

test('kueri kosong mengembalikan urutan asli', () => {
  assert.equal(s.smartSearch(files, '  '), files);
});

test('cocok tanpa peduli huruf besar dan aksen', () => {
  assert.deepEqual(names(s.smartSearch(files, 'resume')), ['Résumé Kevien.docx']);
  assert.deepEqual(names(s.smartSearch(files, 'LAPORAN')), ['Laporan_Magang_Final.pdf']);
});

test('tahan salah ketik dan ketikan belum selesai', () => {
  assert.deepEqual(names(s.smartSearch(files, 'lapran')), ['Laporan_Magang_Final.pdf']);
  assert.deepEqual(names(s.smartSearch(files, 'mgang')), ['Laporan_Magang_Final.pdf']);
  assert.deepEqual(names(s.smartSearch(files, 'scrensh')), ['Screenshot_20260115-080000.png']);
  assert.deepEqual(names(s.smartSearch(files, 'relaese')), ['onelink-release.apk']); // transposisi
});

test('singkatan berurutan', () => {
  assert.deepEqual(names(s.smartSearch(files, 'scrsht')), ['Screenshot_20260115-080000.png']);
});

test('paham tanggal dan bulan dalam bahasa Indonesia', () => {
  assert.deepEqual(names(s.smartSearch(files, 'desember')).sort(), ['IMG_20261220_101530.jpg', 'VID_20261201_190000.mp4', 'onelink-release.apk'].sort());
  assert.deepEqual(names(s.smartSearch(files, 'jan 2026')), ['Screenshot_20260115-080000.png']);
  assert.deepEqual(names(s.smartSearch(files, '2025')), ['backup.zip']);
});

test('paham jenis file', () => {
  assert.deepEqual(names(s.smartSearch(files, 'video des')), ['VID_20261201_190000.mp4']);
  assert.deepEqual(names(s.smartSearch(files, 'foto')).sort(), ['IMG_20261220_101530.jpg', 'Screenshot_20260115-080000.png'].sort());
});

test('semua kata harus cocok dan hasil terbaik di atas', () => {
  assert.deepEqual(names(s.smartSearch(files, 'laporan zip')), []);
  const list = [{ name: 'catatan-laporan.txt' }, { name: 'laporan.txt' }, { name: 'laporan-lama.txt' }];
  assert.equal(s.smartSearch(list, 'laporan')[0].name, 'laporan.txt');
});

test('kata pendek tidak dianggap salah ketik', () => {
  assert.deepEqual(names(s.smartSearch(files, 'xyz')), []);
  assert.deepEqual(names(s.smartSearch(files, '2024')), []);
});

test('editDistance', () => {
  assert.equal(s.editDistance('laporan', 'lapran'), 1);
  assert.equal(s.editDistance('ab', 'ba'), 1);
  assert.equal(s.editDistance('kitten', 'sitting'), 3);
  assert.ok(s.editDistance('a'.repeat(10), 'b'.repeat(10), 2) > 2);
});

test('kindOf dan dateFromName', () => {
  assert.equal(s.kindOf('a.JPG'), 'foto');
  assert.equal(s.kindOf('a.tar.gz'), 'arsip');
  assert.equal(s.kindOf('README'), 'lainnya');
  assert.equal(s.dateFromName('PXL_20261220_101530123.jpg').getMonth(), 11);
  assert.equal(s.dateFromName('Screenshot_2026-01-15-08-00-00.png').getDate(), 15);
  assert.equal(s.dateFromName('IMG_1234.jpg'), null);
  assert.equal(s.dateFromName('20261340.jpg'), null);
});

test('applyFilters jenis dan waktu', () => {
  const now = Date.parse('2026-12-20T12:00:00');
  assert.deepEqual(names(s.applyFilters(files, { kind: 'dokumen' })), ['Laporan_Magang_Final.pdf', 'Résumé Kevien.docx']);
  assert.deepEqual(names(s.applyFilters(files, { date: 'today' }, now)), ['IMG_20261220_101530.jpg']);
  assert.deepEqual(names(s.applyFilters(files, { date: '7d' }, now)), ['IMG_20261220_101530.jpg', 'onelink-release.apk']);
  assert.equal(s.applyFilters(files, { date: 'year' }, now).length, 6);
  assert.equal(s.applyFilters(files, { kind: 'foto', date: '30d' }, now).length, 1);
});

test('formatSize', () => {
  assert.equal(s.formatSize(512), '512 B');
  assert.equal(s.formatSize(2.4 * 1024 * 1024), '2,4 MB');
  assert.equal(s.formatSize(undefined), '');
});
