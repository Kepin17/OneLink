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
