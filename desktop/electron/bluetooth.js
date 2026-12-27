// Perangkat Bluetooth yang dipasangkan ke laptop beserta baterainya, digabung dengan perangkat Bluetooth HP.
// Headset dan speaker bisa disambungkan atau dilepas dari laptop maupun dari app HP, jadi bisa berpindah
// antara HP dan laptop. Linux: BlueZ lewat `bluetoothctl`. Baterai hanya ada jika perangkat melaporkannya.
// Android tidak mengizinkan app biasa menyambungkan headset, jadi kendali hanya ada di sisi laptop.
// ponytail: Windows dan macOS belum, tampil sebagai tidak didukung. Tidak mengimpor electron supaya bisa diuji.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

const MAC = /^[0-9A-F]{2}(:[0-9A-F]{2}){5}$/i;

const TYPES = {
  'audio-headset': 'Headset', 'audio-headphones': 'Headphone', 'audio-card': 'Speaker', 'input-keyboard': 'Keyboard',
  'input-mouse': 'Mouse', 'input-gaming': 'Game pad', 'input-tablet': 'Tablet', phone: 'HP', computer: 'Komputer', 'video-display': 'Layar',
};

/** Ubah keluaran `bluetoothctl info <mac>` jadi { mac, name, type, connected, battery }. Baterai null jika tidak dilaporkan. */
export function parseInfo(mac, text) {
  const field = (k) => text.match(new RegExp(`^\\s*${k}:\\s*(.+)$`, 'm'))?.[1].trim();
  const pct = field('Battery Percentage')?.match(/\((\d{1,3})\)/)?.[1];
  const icon = field('Icon');
  return {
    mac: mac.toUpperCase(), name: field('Alias') ?? field('Name') ?? mac, type: TYPES[icon] ?? 'Perangkat',
    audio: Boolean(icon?.startsWith('audio')), paired: field('Paired') === 'yes',
    connected: field('Connected') === 'yes', battery: pct == null ? null : Math.min(100, Number(pct)),
  };
}

/** Daftar dari HP (tidak dipercaya begitu saja): MAC sah, nama pendek, baterai 0 sampai 100. */
export function cleanPhone(list) {
  if (!Array.isArray(list)) return null; // app HP versi lama, tidak tersambung, atau belum diberi izin
  return list.slice(0, 30).filter((d) => MAC.test(d?.mac ?? '')).map((d) => ({
    mac: d.mac.toUpperCase(), name: String(d.name ?? d.mac).slice(0, 60), connected: d.connected === true,
    battery: Number.isInteger(d.battery) && d.battery >= 0 && d.battery <= 100 ? d.battery : null,
  }));
}

/**
 * Gabungkan perangkat laptop dan HP lewat MAC. `onPhone`: sedang tersambung ke HP.
 * Tampil: yang sedang tersambung di salah satu sisi, dan perangkat suara laptop yang siap disambungkan.
 */
export function merge(laptop, phone) {
  const left = new Map((phone ?? []).map((d) => [d.mac, d]));
  const all = laptop.map((d) => {
    const p = left.get(d.mac);
    left.delete(d.mac);
    return { ...d, onPhone: p?.connected === true, battery: d.battery ?? (p?.connected ? p.battery : null) };
  });
  // Hanya dikenal HP: tampil sebagai info, tidak bisa disambungkan dari laptop sebelum dipasangkan di sana
  for (const p of left.values()) all.push({ mac: p.mac, name: p.name, type: 'Perangkat HP', audio: false, paired: false, connected: false, battery: p.battery, onPhone: p.connected });
  return all.filter((d) => d.connected || d.onPhone || (d.audio && d.paired))
    .sort((a, b) => Number(b.connected) - Number(a.connected) || Number(b.onPhone) - Number(a.onPhone) || a.name.localeCompare(b.name));
}

/** Perangkat yang baru melewati batas baterai rendah. `told` (Set MAC) diubah: dikabari sekali, siap lagi setelah naik 5% di atas batas. */
export function lowBattery(told, devices, low) {
  return devices.filter((d) => {
    if (d.battery == null || !d.connected) return false;
    if (d.battery > low + 5) told.delete(d.mac);
    if (d.battery > low || told.has(d.mac)) return false;
    told.add(d.mac);
    return true;
  });
}

/** Perangkat yang dipasangkan ke laptop. { supported, devices }. */
export async function list() {
  if (process.platform !== 'linux') return { supported: false, devices: [] };
  try {
    const { stdout } = await run('bluetoothctl', ['devices'], { timeout: 4000 });
    const macs = [...stdout.matchAll(/^Device ([0-9A-F:]{17})/gim)].map((m) => m[1]);
    const infos = await Promise.all(macs.map((mac) => run('bluetoothctl', ['info', mac], { timeout: 4000 }).then((r) => parseInfo(mac, r.stdout), () => null)));
    return { supported: true, devices: infos.filter((d) => d && (d.paired || d.connected)) };
  } catch {
    return { supported: false, devices: [] }; // bluetoothctl tidak ada atau Bluetooth mati
  }
}

/**
 * Sambungkan atau lepas satu headset/speaker di laptop. Hanya perangkat suara yang sudah dipasangkan:
 * mouse dan keyboard tidak boleh dilepas dari jauh karena pengguna bisa kehilangan kendali laptopnya.
 */
export async function setConnected(mac, on) {
  if (typeof mac !== 'string' || !MAC.test(mac)) throw new Error('Alamat Bluetooth tidak valid');
  const d = (await list()).devices.find((x) => x.mac === mac.toUpperCase());
  if (!d?.audio || !d.paired) throw new Error('Hanya headset atau speaker yang sudah dipasangkan ke laptop yang bisa diatur');
  if (d.connected === on) return;
  try {
    await run('bluetoothctl', [on ? 'connect' : 'disconnect', d.mac], { timeout: 12_000 });
  } catch {
    throw new Error(on ? `${d.name} tidak bisa tersambung. Pastikan menyala dan dekat; jika masih dipakai HP, lepas dulu dari HP.` : `${d.name} gagal dilepas dari laptop.`);
  }
}
