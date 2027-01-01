// Mode presentasi, Lanjut di laptop, hotspot dan kunci otomatis: bagian murni yang bisa diuji tanpa Electron.

// ---------- Tombol slide ----------

// Wayland: satu keyboard virtual lewat /dev/uinput yang hidup selama aplikasi berjalan; kode tombol dibaca dari stdin.
// Cukup python3 bawaan distro, tanpa paket tambahan; izinnya dari aturan udev "uaccess" untuk pengguna yang masuk.
// Keyboard hilang sendiri saat proses ini selesai (stdin ditutup).
const UINPUT = `
import fcntl, os, struct, sys, time
fd = os.open('/dev/uinput', os.O_WRONLY)
fcntl.ioctl(fd, 0x40045564, 1)        # UI_SET_EVBIT EV_KEY
for key in (105, 106):
    fcntl.ioctl(fd, 0x40045565, key)  # UI_SET_KEYBIT panah kiri dan kanan
os.write(fd, struct.pack('80s4HI256i', b'Olyzano Link remote', 3, 1, 1, 1, 0, *[0] * 256))
fcntl.ioctl(fd, 0x5501)               # UI_DEV_CREATE
time.sleep(0.5)                       # tunggu compositor mengenali keyboard baru
print('siap', flush=True)
def send(kind, code, value):
    os.write(fd, struct.pack('llHHi', 0, 0, kind, code, value))
for line in sys.stdin:
    key = int(line)
    for value in (1, 0):
        send(1, key, value)
        send(0, 0, 0)
        time.sleep(0.02)
`;

/**
 * Perintah sistem untuk menekan panah kanan/kiri di komputer, menurut OS.
 * Linux X11: xdotool. Linux Wayland: uinput lewat python3. macOS: osascript.
 * Windows ditangani terpisah lewat satu proses PowerShell yang tetap hidup (lihat device.js).
 */
export function keyCommand(platform, env, key) {
  if (!['next', 'prev'].includes(key)) throw new Error('Tombol tidak dikenal');
  const right = key === 'next';
  if (platform === 'darwin') return ['osascript', ['-e', `tell application "System Events" to key code ${right ? 124 : 123}`]];
  if (platform === 'linux') {
    const wayland = env.XDG_SESSION_TYPE === 'wayland' || (!!env.WAYLAND_DISPLAY && !env.DISPLAY);
    // Kode tombol Linux: 106 = panah kanan, 105 = panah kiri
    // Elemen ketiga berarti perintah tetap hidup dan menerima baris itu lewat stdin
    return wayland ? ['python3', ['-I', '-c', UINPUT], `${right ? 106 : 105}\n`] : ['xdotool', ['key', right ? 'Right' : 'Left']];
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
  return { ssid: `Olyzano-${tag}`, pass };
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
 * HP sudah kembali, tetapi laptop baru dibuka setelah wajah pemiliknya dikenali OneDesk. Tanpa ini, siapa pun yang membawa HP bisa membukanya.
 * - `face()`: 'owner', 'other', 'no' (belum dikenali), atau 'service' (OneDesk sendiri yang membuka dengan wajah).
 * - `busy()`: laptop sedang disentuh. Kamera hanya dipakai saat itu, jadi laptop yang didiamkan tidak terus menyalakannya.
 * - `allowed()`: pilihannya masih menyala. `present()`: HP masih ada. `locked()`: layar masih terkunci.
 * Setelah `tries` kali terlihat orang lain, berhenti sampai kunci berikutnya. Kata sandi selalu bisa.
 */
export function createOpener({ face, locked, unlock, present, allowed, busy, tries = 5 }) {
  let left = 0;
  let looking = false;
  return {
    waiting: () => left > 0,
    begin() { left = tries; },
    stop() { left = 0; },
    async step() {
      if (!left || looking) return;
      if (!allowed()) { left = 0; return; }
      if (!present() || !busy()) return;
      looking = true;
      try {
        if (!(await locked())) { left = 0; return; } // sudah dibuka dengan kata sandi
        const who = await face();
        if (who === 'other') left = Math.max(0, left - 1);
        else if (who === 'service') left = 0;
        // Melihat butuh beberapa detik, jadi syaratnya diperiksa lagi sebelum membuka
        else if (who === 'owner' && left && present() && allowed()) { left = 0; await unlock(); }
      } finally {
        looking = false;
      }
    },
  };
}

/**
 * Putuskan langkah kunci otomatis. Murni: dipanggil tiap putaran dengan keadaan sekarang.
 * - HP terpercaya hilang lebih dari `awayMs` -> 'lock' (sekali).
 * - `busy` (laptop masih disentuh saat itu): pemiliknya tidak pergi, HP-nya yang putus. Ditahan sampai HP terdeteksi lagi.
 * - HP kembali, layar dikunci oneLink, dan buka otomatis diizinkan -> 'unlock'.
 * - `held` (pengguna memutuskan HP sendiri lewat Lupakan): tidak mengunci sampai HP terdeteksi lagi.
 * Mengembalikan { action: 'lock' | 'unlock' | null, state } dengan state baru.
 */
export function autolockStep(state, { present, now, enabled, unlockEnabled, busy = false, awayMs = 30_000 }) {
  const s = { lockedByUs: false, goneSince: null, ...state };
  if (!enabled) return { action: null, state: { lockedByUs: false, goneSince: null } };
  if (s.held && !present) return { action: null, state: { lockedByUs: false, goneSince: null, held: true } };
  if (present) {
    const action = s.lockedByUs && unlockEnabled ? 'unlock' : null;
    return { action, state: { lockedByUs: false, goneSince: null } };
  }
  const goneSince = s.goneSince ?? now;
  if (!s.lockedByUs && now - goneSince >= awayMs && busy) return { action: null, state: { lockedByUs: false, goneSince: null, held: true } };
  if (!s.lockedByUs && now - goneSince >= awayMs) return { action: 'lock', state: { lockedByUs: true, goneSince } };
  return { action: null, state: { ...s, goneSince } };
}
