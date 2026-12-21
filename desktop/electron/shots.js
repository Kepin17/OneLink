// Screenshot HP otomatis: disimpan di folder sementara milik oneLink sendiri, lalu dihapus setelah 24 jam.
// Penghapusan hanya menyentuh file biasa langsung di folder itu: tidak masuk subfolder, tidak mengikuti tautan.
// Tidak mengimpor electron supaya bisa diuji (lihat shots.test.js).
import { lstatSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';

export const SHOTS_FOLDER = 'oneLink Screenshot';
export const SHOT_MAX_AGE = 24 * 3600_000;

/** Nama file screenshot yang unik: "Screenshot HP 2026-12-21 10.15.03.png". */
export function shotName(at, kind, taken = new Set()) {
  const d = new Date(at);
  const p = (n) => String(n).padStart(2, '0');
  const base = `Screenshot HP ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}`;
  const ext = kind === 'jpeg' ? 'jpg' : 'png';
  let name = `${base}.${ext}`;
  for (let i = 2; taken.has(name); i++) name = `${base} (${i}).${ext}`;
  return name;
}

/**
 * File mana yang sudah kedaluwarsa. entries: [{name, isFile, mtimeMs}] (isFile false untuk folder dan tautan).
 * Murni, supaya aturannya bisa diuji tanpa menyentuh disk.
 */
export function expiredShots(entries, now, maxAge = SHOT_MAX_AGE) {
  return entries.filter((e) => e.isFile && Number.isFinite(e.mtimeMs) && now - e.mtimeMs > maxAge).map((e) => e.name);
}

/** Hapus screenshot yang lebih tua dari 24 jam di `dir`. Mengembalikan jumlah yang dihapus. */
export function cleanShots(dir, now = Date.now(), maxAge = SHOT_MAX_AGE) {
  let names;
  try { names = readdirSync(dir); } catch { return 0; }
  const entries = names.map((name) => {
    try {
      const st = lstatSync(path.join(dir, name)); // lstat: tautan simbolik tidak diikuti
      return { name, isFile: st.isFile(), mtimeMs: st.mtimeMs };
    } catch {
      return { name, isFile: false };
    }
  });
  let removed = 0;
  for (const name of expiredShots(entries, now, maxAge)) {
    try { rmSync(path.join(dir, name)); removed++; } catch { /* sedang dipakai: coba lagi jam berikutnya */ }
  }
  return removed;
}

/** Buat folder jika belum ada. */
export function ensureShotsDir(dir) {
  mkdirSync(dir, { recursive: true });
  return dir;
}
