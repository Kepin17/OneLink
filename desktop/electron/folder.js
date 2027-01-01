// Folder hasil di Unduhan, Gambar, dan Video. Sebelum ganti nama foldernya "oneLink": yang sudah ada tetap dipakai,
// supaya berkas lama dan baru tidak terpisah. Tidak mengimpor electron supaya bisa diuji (folder.test.js).
import { existsSync } from 'node:fs';
import path from 'node:path';

export function appFolder(parent, suffix = '') {
  const old = path.join(parent, `oneLink${suffix}`);
  return existsSync(old) ? old : path.join(parent, `Olyzano Link${suffix}`);
}
