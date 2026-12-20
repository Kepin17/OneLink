// Pembaca EXIF minimal untuk galeri: ambil thumbnail bawaan JPEG dan orientasinya.
// Kamera HP menyimpan thumbnail kecil di awal file, jadi cukup membaca ~128 KB pertama
// alih-alih menarik seluruh foto (beberapa MB). Fungsi murni, diuji di exif.test.js.

const ROTATE = { 3: 180, 6: 90, 8: 270 }; // orientasi EXIF -> derajat putar searah jarum jam

/** {orientation, rotate, thumbnail: Buffer|null} dari awal file JPEG, atau null jika bukan JPEG. */
export function readExif(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let p = 2;
  while (p + 4 <= buf.length) {
    if (buf[p] !== 0xff) return none();
    const marker = buf[p + 1];
    if (marker === 0xda || marker === 0xd9) break; // mulai data gambar: tidak ada EXIF lagi
    const len = buf.readUInt16BE(p + 2);
    const start = p + 4;
    if (marker === 0xe1 && buf.toString('latin1', start, start + 6) === 'Exif\0\0') {
      return parseTiff(buf.subarray(start + 6, Math.min(buf.length, p + 2 + len)));
    }
    p += 2 + len;
  }
  return none();
}

const none = () => ({ orientation: 1, rotate: 0, thumbnail: null });

function parseTiff(t) {
  const out = none();
  if (t.length < 8) return out;
  const le = t.toString('latin1', 0, 2) === 'II';
  if (!le && t.toString('latin1', 0, 2) !== 'MM') return out;
  const u16 = (o) => (o + 2 <= t.length ? (le ? t.readUInt16LE(o) : t.readUInt16BE(o)) : null);
  const u32 = (o) => (o + 4 <= t.length ? (le ? t.readUInt32LE(o) : t.readUInt32BE(o)) : null);
  if (u16(2) !== 42) return out;

  /** Baca entri IFD menjadi Map tag -> nilai (SHORT/LONG tunggal saja). */
  const ifd = (offset) => {
    const tags = new Map();
    const n = u16(offset);
    if (n === null || n > 500) return { tags, next: 0 };
    for (let i = 0; i < n; i++) {
      const e = offset + 2 + i * 12;
      const tag = u16(e);
      const type = u16(e + 2);
      if (tag === null) break;
      tags.set(tag, type === 3 ? u16(e + 8) : u32(e + 8));
    }
    return { tags, next: u32(offset + 2 + n * 12) ?? 0 };
  };

  const ifd0 = ifd(u32(4));
  const orientation = ifd0.tags.get(0x0112);
  if (orientation >= 1 && orientation <= 8) {
    out.orientation = orientation;
    out.rotate = ROTATE[orientation] ?? 0;
  }
  if (ifd0.next && ifd0.next < t.length) {
    const ifd1 = ifd(ifd0.next);
    const off = ifd1.tags.get(0x0201);
    const len = ifd1.tags.get(0x0202);
    if (off && len && off + len <= t.length && t[off] === 0xff && t[off + 1] === 0xd8) {
      out.thumbnail = Buffer.from(t.subarray(off, off + len));
    }
  }
  return out;
}

/** Kutip satu argumen untuk shell HP (sh/mksh): '…' dengan ' di-escape. */
export const shellQuote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
