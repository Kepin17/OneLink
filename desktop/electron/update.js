// Pembaruan app HP dari laptop. HP bertanya versi APK yang dibawa laptop, lalu mengambilnya per potongan
// lewat jalur /agent yang sudah bertanda tangan ({to: 'update'}). Pasangannya Update.kt di HP.
import { createHash } from 'node:crypto';
import { closeSync, openSync, readFileSync, readSync, statSync } from 'node:fs';

// Potongan kecil supaya persennya terus bergerak di HP, juga saat lewat Bluetooth yang pelan
export const PART = 256 * 1024;

/** apk: berkas APK. meta: berkas JSON keluaran Gradle (output-metadata.json) yang memuat versionCode. */
export function createUpdate(apk, meta) {
  let cache = null; // {key, code, size, sha, at}

  function info() {
    try {
      const file = statSync(apk);
      const key = `${file.mtimeMs}:${file.size}`;
      const code = JSON.parse(readFileSync(meta, 'utf8')).elements[0].versionCode;
      if (cache?.key !== key || cache.code !== code) {
        cache = { key, code, size: file.size, sha: createHash('sha256').update(readFileSync(apk)).digest('hex'), at: Math.round(file.mtimeMs) };
      }
      return { code: cache.code, size: cache.size, sha: cache.sha, at: cache.at };
    } catch {
      return { code: 0 }; // APK belum dibangun atau tidak lengkap: tidak ada yang ditawarkan
    }
  }

  /** {} menjawab keterangan versi; {from, code} menjawab satu potongan APK. */
  function answer({ from, code }) {
    const now = info();
    if (from === undefined) return now;
    if (!now.code || code !== now.code) throw new Error('Versi di laptop berubah. Coba lagi.');
    if (!Number.isSafeInteger(from) || from < 0 || from >= now.size) throw new Error('Potongan tidak ada');
    const part = Buffer.alloc(Math.min(PART, now.size - from));
    const fd = openSync(apk, 'r');
    try { readSync(fd, part, 0, part.length, from); } finally { closeSync(fd); }
    return part;
  }

  return { answer };
}
