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

// ---------- Edit file ----------

export const MAX_EDIT = 512 * 1024; // byte; file lebih besar diunduh saja
const BINARY = /\.(gz|tgz|zip|tar|xz|bz2|7z|rar|jpe?g|png|gif|webp|ico|pdf|mp[34]|mkv|so|bin|exe|jar|class|pyc|sqlite3?|db|pgdump|rdb|enc|iso|img|woff2?)$/i;
/** File yang masuk akal dibuka di editor: bukan folder, bukan berkas biner, dan tidak terlalu besar. */
export const canEdit = (f) => !f.dir && f.size <= MAX_EDIT && !BINARY.test(f.name);

// ---------- Pantau server (Linux) ----------

/** Satu perintah sh yang hanya membaca. Tiap bagian diawali baris @nama. */
export const STATS_COMMAND = `sh -c 'export LC_ALL=C; echo @load; cat /proc/loadavg; echo @cores; nproc; echo @cpu; head -n1 /proc/stat; sleep 1; head -n1 /proc/stat; echo @mem; cat /proc/meminfo; echo @disk; df -kP 2>/dev/null; echo @uptime; cat /proc/uptime; echo @os; . /etc/os-release 2>/dev/null; echo "$PRETTY_NAME"'`;

/** Hasil STATS_COMMAND menjadi angka. null jika server tidak punya /proc (bukan Linux). */
export function parseStats(text) {
  const parts = {};
  let now;
  for (const row of String(text).split('\n')) {
    if (row.startsWith('@')) parts[(now = row.slice(1).trim())] = [];
    else if (now && row.trim()) parts[now].push(row.trim());
  }
  const [a, b] = (parts.cpu ?? []).map((l) => l.split(/\s+/).slice(1, 9).map(Number)); // user nice system idle iowait irq softirq steal
  const mem = Object.fromEntries((parts.mem ?? []).map((l) => l.split(/:\s+/)).map(([k, v]) => [k, parseInt(v, 10) * 1024]));
  if (!a || !b || !mem.MemTotal) return null;
  const total = b.reduce((s, v, i) => s + v - a[i], 0);
  const idle = b[3] + b[4] - a[3] - a[4];
  const disks = (parts.disk ?? []).slice(1).map((l) => l.split(/\s+/)).filter((f) => f.length >= 6 && (f[0].startsWith('/dev/') || f.slice(5).join(' ') === '/'))
    .filter((f) => !f[0].startsWith('/dev/loop'))
    .map((f) => ({ mount: f.slice(5).join(' '), total: f[1] * 1024, used: f[2] * 1024, percent: parseInt(f[4], 10) || 0 }));
  return {
    cpu: total > 0 ? Math.round(((total - idle) / total) * 100) : 0,
    cores: Number(parts.cores?.[0]) || 1,
    load: (parts.load?.[0] ?? '').split(/\s+/).slice(0, 3).map(Number),
    mem: { total: mem.MemTotal, used: mem.MemTotal - (mem.MemAvailable ?? mem.MemFree) },
    swap: { total: mem.SwapTotal ?? 0, used: (mem.SwapTotal ?? 0) - (mem.SwapFree ?? 0) },
    disks,
    uptime: Math.floor(parseFloat(parts.uptime?.[0]) || 0),
    os: parts.os?.[0] ?? 'Linux',
  };
}

export const upFor = (s) => (s >= 86400 ? `${Math.floor(s / 86400)} hari ${Math.floor((s % 86400) / 3600)} jam` : s >= 3600 ? `${Math.floor(s / 3600)} jam ${Math.floor((s % 3600) / 60)} menit` : `${Math.floor(s / 60)} menit`);

// ---------- Perintah favorit ----------

/** Rapikan daftar perintah dari formulir: paling banyak 30, satu baris per perintah. */
export const cleanCommands = (list) => (Array.isArray(list) ? list : []).map((c) => ({ label: String(c.label ?? '').trim().slice(0, 40), command: String(c.command ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 500) }))
  .filter((c) => c.command).map((c) => ({ ...c, label: c.label || c.command.slice(0, 40) })).slice(0, 30);
