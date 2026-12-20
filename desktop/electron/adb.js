// Fungsi murni: parser keluaran adb dan validasi input. Diuji di adb.test.js.
import { createHmac, timingSafeEqual } from 'node:crypto';

/** Parse `adb devices -l` menjadi [{serial, state, model}]. */
export function parseDevices(out) {
  return out
    .split('\n')
    .slice(1)
    .map((line) => line.trim().match(/^(\S+)\s+(device|unauthorized|offline)\b(.*)$/))
    .filter(Boolean)
    .map(([, serial, state, rest]) => ({
      serial,
      state,
      model: rest.match(/model:(\S+)/)?.[1].replaceAll('_', ' ') ?? serial,
    }));
}

/** Ambil isi data="..." dari keluaran `am broadcast`. */
export const parseBroadcast = (out) => out.match(/data="([^"]*)"/)?.[1] ?? '';

/** Ambil IPv4 WiFi dari `ip -f inet addr show wlan0`. */
export const parseIp = (out) => out.match(/inet (\d+\.\d+\.\d+\.\d+)/)?.[1] ?? null;

/** Apakah `pm list packages` memuat paket ini persis (bukan sekadar awalan nama). */
export const hasPackage = (out, pkg) => out.split('\n').some((l) => l.trim() === `package:${pkg}`);

/** Daftar file (tanpa folder) dari `ls -1Ap`. */
export const parseFiles = (out) =>
  out.split('\n').map((n) => n.replace(/\r$/, '')).filter((n) => n && !n.endsWith('/'));

// Validasi di batas kepercayaan: nilai ini masuk ke argumen adb atau shell HP.
export const isAddress = (s) =>
  typeof s === 'string' && /^(\d{1,3}\.){3}\d{1,3}:\d{1,5}$/.test(s);
export const isPairCode = (s) => typeof s === 'string' && /^\d{6}$/.test(s);
export const isDeviceId = (s) => typeof s === 'string' && /^[\w.:-]{1,64}$/.test(s);
export const isFileName = (s) =>
  typeof s === 'string' && s !== '' && s !== '.' && s !== '..' && !/[/\\\0\n]/.test(s);

export const hmac = (key, msg) => createHmac('sha256', key).update(msg).digest('hex');

export function sameMac(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

// ---------- Fitur tambahan ----------

/** Baca `dumpsys battery` menjadi {level, charging, full, plugged, temp} atau null. */
export function parseBattery(out) {
  const num = (k) => {
    const m = out.match(new RegExp(`^\\s*${k}: (-?\\d+)`, 'm'));
    return m ? Number(m[1]) : null;
  };
  const yes = (k) => new RegExp(`^\\s*${k}: true`, 'm').test(out);
  const level = num('level');
  const scale = num('scale') || 100;
  if (level === null) return null;
  const status = num('status'); // 2 = mengecas, 5 = penuh
  const temp = num('temperature');
  return {
    level: Math.round((level / scale) * 100),
    charging: status === 2,
    full: status === 5,
    plugged: yes('AC powered') || yes('USB powered') || yes('Wireless powered'),
    temp: temp === null ? null : temp / 10,
  };
}

/**
 * Teks bebas dikirim ke HP lewat `adb shell am broadcast --es`, yang melewati shell HP.
 * Base64 hanya memakai A-Z a-z 0-9 + / = sehingga aman dari injeksi shell.
 */
export const b64 = (s) => Buffer.from(String(s), 'utf8').toString('base64');
export const MAX_SHARED_TEXT = 4000;

/** Alamat WiFi perangkat tepercaya yang perlu disambung ulang (belum tersambung). */
export function reconnectTargets(trust, connectedSerials) {
  const connected = new Set(connectedSerials);
  return [...new Set(Object.values(trust).map((e) => e?.address).filter((a) => isAddress(a) && !connected.has(a)))];
}

// Galeri: hanya folder ini yang boleh dibuka
export const ALBUMS = {
  camera: { label: 'Kamera', path: '/sdcard/DCIM/Camera' },
  screenshots: { label: 'Screenshot', path: '/sdcard/Pictures/Screenshots' },
  dcimScreenshots: { label: 'Screenshot (DCIM)', path: '/sdcard/DCIM/Screenshots' },
  download: { label: 'Download', path: '/sdcard/Download' },
};
const IMAGE = /\.(jpe?g|png)$/i;
const MEDIA = /\.(jpe?g|png|webp|heic|heif|gif|mp4|mov|3gp|mkv|webm)$/i;
/** Bisa dibuatkan pratinjau di desktop (nativeImage hanya membaca JPEG dan PNG). */
export const canPreview = (name) => IMAGE.test(name);
/**
 * Baca keluaran `find DIR -maxdepth 1 -type f -exec stat -c %Y:%s:%n {} +`
 * menjadi [{name, mtime (ms), size}] terbaru dulu.
 */
export function parseStat(out) {
  const list = [];
  for (const line of out.split('\n')) {
    const m = line.replace(/\r$/, '').match(/^(\d+):(\d+):(.*\/)?([^/]+)$/);
    if (m && isFileName(m[4])) list.push({ name: m[4], mtime: Number(m[1]) * 1000, size: Number(m[2]) });
  }
  return list.sort((x, y) => y.mtime - x.mtime || x.name.localeCompare(y.name));
}
export const isMedia = (name) => MEDIA.test(name);


// ---------- Suara saat mirroring (scrcpy) ----------

/**
 * Mode suara:
 * - desktop : suara HP keluar di komputer saja (bawaan scrcpy, Android 11+)
 * - both    : di komputer dan tetap di HP (--audio-dup, Android 13+; sebagian app menolak direkam)
 * - off     : tanpa suara
 */
export const AUDIO_MODES = ['desktop', 'both', 'off'];

/** Kemampuan suara menurut versi SDK Android (null jika tidak diketahui). */
export const audioSupport = (sdk) => ({
  forward: sdk == null || sdk >= 30,
  dup: sdk == null || sdk >= 33,
});

/** Argumen scrcpy untuk mode suara. Mode tak dikenal dianggap bawaan. */
export function audioArgs(mode, sdk) {
  const can = audioSupport(sdk);
  if (mode === 'off' || !can.forward) return ['--no-audio'];
  if (mode === 'both' && can.dup) return ['--audio-source=playback', '--audio-dup'];
  return [];
}
