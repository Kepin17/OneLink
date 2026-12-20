import test from 'node:test';
import assert from 'node:assert/strict';
import { readExif, shellQuote } from './exif.js';

/** Buat JPEG tiruan dengan APP1 Exif: IFD0 berisi orientasi, IFD1 menunjuk thumbnail. */
function fakeJpeg({ orientation = 6, le = true, thumb = Buffer.from([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]) } = {}) {
  const t = Buffer.alloc(80 + thumb.length);
  const w16 = (o, v) => (le ? t.writeUInt16LE(v, o) : t.writeUInt16BE(v, o));
  const w32 = (o, v) => (le ? t.writeUInt32LE(v, o) : t.writeUInt32BE(v, o));
  t.write(le ? 'II' : 'MM', 0, 'latin1');
  w16(2, 42);
  w32(4, 8); // IFD0 di offset 8
  w16(8, 1); // 1 entri
  w16(10, 0x0112); w16(12, 3); w32(14, 1); w16(18, orientation);
  w32(22, 26); // IFD1 di offset 26
  w16(26, 2); // 2 entri
  w16(28, 0x0201); w16(30, 4); w32(32, 1); w32(36, 80);
  w16(40, 0x0202); w16(42, 4); w32(44, 1); w32(48, thumb.length);
  w32(52, 0);
  thumb.copy(t, 80);
  const app1 = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), t]);
  const header = Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 0]);
  header.writeUInt16BE(app1.length + 2, 4);
  return Buffer.concat([header, app1, Buffer.from([0xff, 0xda, 0, 2])]);
}

test('readExif mengambil thumbnail dan orientasi (little dan big endian)', () => {
  for (const le of [true, false]) {
    const r = readExif(fakeJpeg({ le }));
    assert.equal(r.orientation, 6);
    assert.equal(r.rotate, 90);
    assert.deepEqual([...r.thumbnail], [0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
  }
  assert.equal(readExif(fakeJpeg({ orientation: 3 })).rotate, 180);
  assert.equal(readExif(fakeJpeg({ orientation: 1 })).rotate, 0);
});

test('readExif aman untuk data rusak atau terpotong', () => {
  assert.equal(readExif(Buffer.from('bukan jpeg')), null);
  assert.equal(readExif(null), null);
  const full = fakeJpeg();
  for (let n = 4; n < full.length; n += 7) {
    const r = readExif(full.subarray(0, n));
    assert.ok(r === null || typeof r.rotate === 'number');
  }
  // JPEG tanpa EXIF
  assert.deepEqual(readExif(Buffer.from([0xff, 0xd8, 0xff, 0xda, 0, 2])), { orientation: 1, rotate: 0, thumbnail: null });
  // Thumbnail yang bukan JPEG diabaikan
  assert.equal(readExif(fakeJpeg({ thumb: Buffer.from([1, 2, 3]) })).thumbnail, null);
});

test('shellQuote membuat argumen aman untuk shell', () => {
  assert.equal(shellQuote("foto (1).jpg"), "'foto (1).jpg'");
  assert.equal(shellQuote("it's.jpg"), "'it'\\''s.jpg'");
  assert.equal(shellQuote('$(reboot);`x`'), "'$(reboot);`x`'");
});
