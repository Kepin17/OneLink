// Aturan bersama untuk akses SSH di laptop dan HP: isian server, jalur folder, dan urutan file.

export const DEFAULT_PORT = 22;

/** Profil kosong untuk formulir Tambah server. */
export const emptyProfile = () => ({ id: '', name: '', host: '', port: String(DEFAULT_PORT), user: '', auth: 'key', keyPath: '', keyName: '', key: '' });

/** Kalimat galat untuk isian formulir, atau null jika sudah benar. */
export function checkProfile(p) {
  if (!p.host?.trim()) return 'Isi alamat server.';
  if (/[\s@/]/.test(p.host.trim()) || p.host.trim().startsWith('-')) return 'Alamat server berisi nama atau IP saja, tanpa spasi, @, atau /.';
  const port = Number(p.port);
  if (!/^\d+$/.test(String(p.port).trim()) || port < 1 || port > 65535) return 'Port harus angka 1 sampai 65535.';
  if (!p.user?.trim()) return 'Isi nama pengguna.';
  if (/[\s@:]/.test(p.user.trim()) || p.user.trim().startsWith('-')) return 'Nama pengguna tanpa spasi, @, atau titik dua.';
  if (p.auth === 'key' && !p.keyPath && !p.key?.trim() && !p.hasKey) return 'Pilih berkas kunci SSH.';
  return null;
}

/** "olyzano@10.0.0.5:2222"; port 22 tidak ditulis. */
export const address = (p) => `${p.user}@${p.host}${Number(p.port) === DEFAULT_PORT ? '' : `:${p.port}`}`;

export const joinPath = (dir, name) => `${dir.replace(/\/+$/, '')}/${name}`;
export const parentPath = (dir) => dir.replace(/\/+$/, '').replace(/\/[^/]*$/, '') || '/';

/** Nama yang aman untuk file atau folder baru: satu bagian jalur saja. */
export const validName = (name) => Boolean(name) && name !== '.' && name !== '..' && !name.includes('/') && !name.includes('\0');

/** Folder dulu, lalu menurut nama. */
export const sortEntries = (items) => [...items].sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, 'id', { numeric: true }));
