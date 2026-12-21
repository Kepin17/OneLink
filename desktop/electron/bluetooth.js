// Perangkat Bluetooth yang tersambung ke laptop beserta baterainya (headset, speaker, mouse, keyboard, HP).
// Linux: dibaca dari BlueZ lewat `bluetoothctl`. Baterai hanya ada jika perangkat melaporkannya.
// ponytail: Windows dan macOS belum, tampil sebagai tidak didukung. Tidak mengimpor electron supaya bisa diuji.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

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
    mac, name: field('Alias') ?? field('Name') ?? mac, type: TYPES[icon] ?? 'Perangkat',
    connected: field('Connected') === 'yes', battery: pct == null ? null : Math.min(100, Number(pct)),
  };
}

/** Perangkat yang sedang tersambung. { supported, devices }. */
export async function connected() {
  if (process.platform !== 'linux') return { supported: false, devices: [] };
  try {
    const { stdout } = await run('bluetoothctl', ['devices'], { timeout: 4000 });
    const macs = [...stdout.matchAll(/^Device ([0-9A-F:]{17})/gim)].map((m) => m[1]);
    const infos = await Promise.all(macs.map((mac) => run('bluetoothctl', ['info', mac], { timeout: 4000 }).then((r) => parseInfo(mac, r.stdout), () => null)));
    return { supported: true, devices: infos.filter((d) => d?.connected) };
  } catch {
    return { supported: false, devices: [] }; // bluetoothctl tidak ada atau Bluetooth mati
  }
}
