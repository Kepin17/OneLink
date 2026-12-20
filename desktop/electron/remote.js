// Mode presentasi, Lanjut di laptop, hotspot dan kunci otomatis: bagian murni yang bisa diuji tanpa Electron.

// ---------- Tombol slide ----------

/**
 * Perintah sistem untuk menekan panah kanan/kiri di komputer, menurut OS.
 * Linux X11: xdotool. Linux Wayland: ydotool (butuh ydotoold berjalan). macOS: osascript.
 * Windows ditangani terpisah lewat satu proses PowerShell yang tetap hidup (lihat device.js).
 */
export function keyCommand(platform, env, key) {
  if (!['next', 'prev'].includes(key)) throw new Error('Tombol tidak dikenal');
  const right = key === 'next';
  if (platform === 'darwin') return ['osascript', ['-e', `tell application "System Events" to key code ${right ? 124 : 123}`]];
  if (platform === 'linux') {
    const wayland = env.XDG_SESSION_TYPE === 'wayland' || (!!env.WAYLAND_DISPLAY && !env.DISPLAY);
    // Kode tombol Linux: 106 = panah kanan, 105 = panah kiri
    return wayland ? ['ydotool', ['key', `${right ? 106 : 105}:1`, `${right ? 106 : 105}:0`]] : ['xdotool', ['key', right ? 'Right' : 'Left']];
  }
  return null;
}

/** Batasi posisi laser ke 0..1 (proporsi layar). */
export const clamp01 = (n) => Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0.5));

// ---------- Lanjut di laptop ----------

/** Ambil alamat http(s) pertama dari teks bagikan, atau null. Hanya http dan https yang dibuka. */
export function firstUrl(text) {
  for (const m of String(text ?? '').matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    try {
      const u = new URL(m[0].replace(/[).,;!?]+$/, ''));
      if ((u.protocol === 'http:' || u.protocol === 'https:') && u.hostname.includes('.')) return u;
    } catch { /* bukan alamat */ }
  }
  return null;
}

const YOUTUBE = /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i;

/** Tambahkan posisi video (detik) ke alamat YouTube sebagai ?t=, ganti t yang sudah ada. */
export function withTimestamp(url, seconds) {
  const u = new URL(url);
  if (!YOUTUBE.test(u.hostname) || !(seconds > 0)) return u.toString();
  u.searchParams.set('t', `${Math.floor(seconds)}s`);
  return u.toString();
}

// ---------- Hotspot ----------

/** Nama dan sandi hotspot oneLink. Sandi 16 huruf/angka acak, tanpa huruf yang mirip (0/O, 1/l). */
export function hotspotCredentials(random) {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = random(18);
  const pass = [...bytes.subarray(0, 16)].map((b) => alphabet[b % alphabet.length]).join('');
  const tag = [...bytes.subarray(16)].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return { ssid: `oneLink-${tag}`, pass };
}

/** Perintah menyambungkan laptop ke WiFi: nmcli (Linux). Windows memakai profil XML (lihat wlanProfile). */
export const nmcliConnect = (ssid, pass) => ['nmcli', ['--wait', '20', 'device', 'wifi', 'connect', ssid, 'password', pass]];

const xml = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));

/** Profil WiFi Windows (netsh wlan add profile) untuk WPA2-Personal. */
export function wlanProfile(ssid, pass) {
  return `<?xml version="1.0"?>
<WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1">
  <name>${xml(ssid)}</name>
  <SSIDConfig><SSID><name>${xml(ssid)}</name></SSID></SSIDConfig>
  <connectionType>ESS</connectionType><connectionMode>manual</connectionMode>
  <MSM><security>
    <authEncryption><authentication>WPA2PSK</authentication><encryption>AES</encryption><useOneX>false</useOneX></authEncryption>
    <sharedKey><keyType>passPhrase</keyType><protected>false</protected><keyMaterial>${xml(pass)}</keyMaterial></sharedKey>
  </security></MSM>
</WLANProfile>`;
}

// ---------- Kunci otomatis (Linux) ----------

/**
 * Putuskan langkah kunci otomatis. Murni: dipanggil tiap putaran dengan keadaan sekarang.
 * - HP terpercaya hilang lebih dari `awayMs` -> 'lock' (sekali).
 * - HP kembali, layar dikunci oneLink, dan buka otomatis diizinkan -> 'unlock'.
 * Mengembalikan { action: 'lock' | 'unlock' | null, state } dengan state baru.
 */
export function autolockStep(state, { present, now, enabled, unlockEnabled, awayMs = 30_000 }) {
  const s = { lockedByUs: false, goneSince: null, ...state };
  if (!enabled) return { action: null, state: { lockedByUs: false, goneSince: null } };
  if (present) {
    const action = s.lockedByUs && unlockEnabled ? 'unlock' : null;
    return { action, state: { lockedByUs: false, goneSince: null } };
  }
  const goneSince = s.goneSince ?? now;
  if (!s.lockedByUs && now - goneSince >= awayMs) return { action: 'lock', state: { lockedByUs: true, goneSince } };
  return { action: null, state: { ...s, goneSince } };
}
