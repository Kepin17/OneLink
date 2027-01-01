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
  return [...new Set(Object.values(trust).filter((e) => e?.mode !== 'kabel').map((e) => e?.address)
    .filter((a) => isAddress(a) && !connected.has(a)))];
}

/**
 * Mode koneksi per HP:
 * - turbo : kabel dan WiFi sekaligus. Perintah, mirroring dan file lewat kabel; WiFi cadangan saat kabel dicabut.
 * - kabel : hanya kabel; WiFi diputus dan tidak disambung ulang otomatis.
 * - wifi  : lewat WiFi walau kabel tercolok (kabel cukup untuk mengecas).
 */
export const CONN_MODES = ['turbo', 'kabel', 'wifi'];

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

/**
 * Cari tanda suara gagal di log scrcpy (klien dan server HP). scrcpy tetap
 * melanjutkan mirroring tanpa suara, jadi tanpa ini kegagalannya diam.
 * Mengembalikan pesan untuk pengguna, atau null.
 */
const AUDIO_PROBLEMS = [
  [/must be started in the foreground|device is unlocked/i,
    'Suara HP tidak jalan: di Android 11 layar HP harus terbuka kuncinya saat mirroring dimulai. Buka kunci HP, lalu mulai mirroring lagi.'],
  [/not supported before Android 11/i,
    'HP ini Android 10 atau lebih lama, jadi suaranya tidak bisa diteruskan.'],
  [/playback capture source not supported before Android 13/i,
    'Mode Komputer dan HP butuh Android 13. Pilih Komputer saja, lalu mulai mirroring lagi.'],
  [/Could not (initialize SDL audio|open audio device|resume audio device|set audio output buffer)|Audio target .* not available/i,
    'Suara dari HP sudah sampai, tapi komputer tidak bisa memutarnya. Cek speaker atau headset komputer, lalu mulai mirroring lagi.'],
  [/Could not create (default )?audio encoder|Audio encoding error/i,
    'Encoder suara di HP gagal. Mulai mirroring lagi; jika tetap, tekan Salin log dan kirim lognya.'],
  [/No known display id to start app|Unknown display id/i,
    'HP tidak bisa membuka app di jendela ini. Tekan Salin log dan kirim lognya.'],
  [/Failed to start audio capture(?!, retrying)|Audio capture error|Cannot create AudioRecord|Could not capture audio playback|Could not read audio|Audio stream error|Audio disabled/i,
    'Suara HP gagal direkam di HP. Tutup rekaman layar atau jendela app Olyzano Link lain yang memakai suara, lalu mulai mirroring lagi. Jika tetap, tekan Salin log.'],
];

/** Apakah server scrcpy melaporkan layar HP sudah dimatikan? */
export const screenTurnedOff = (log) => /Device display turned off/i.test(log);

export function audioProblem(log) {
  for (const [re, msg] of AUDIO_PROBLEMS) if (re.test(log)) return msg;
  return null;
}

// ---------- Panggilan, media, SMS ----------

/** Status telepon dari `dumpsys telephony.registry`: 0 diam, 1 berdering, 2 sedang menelepon (ambil tertinggi antar-SIM). */
export function parseCallState(out) {
  const states = [...out.matchAll(/mCallState=(\d)/g)].map((m) => Number(m[1]));
  return states.length ? Math.max(...states) : 0;
}

/** Sesi media dari `dumpsys media_session`: {app, title, artist, playing} atau null. Diutamakan yang sedang diputar. */
export function parseMediaSessions(out) {
  const blocks = out.split(/\n(?=\s*package=)/).slice(1);
  const sessions = blocks.map((b) => {
    const app = b.match(/package=([\w.]+)/)?.[1] ?? '';
    // Android lama menulis `state=3`, yang baru `state=PLAYING(3)`
    const state = Number(b.match(/state=PlaybackState \{state=(?:[A-Z_]+\()?(\d+)/)?.[1] ?? 0);
    const desc = b.match(/description=(.*)/)?.[1]?.trim() ?? '';
    // Formatnya "judul, subjudul, keterangan"; judul sendiri boleh berisi koma
    const parts = desc === 'null' ? [] : desc.split(', ');
    const [title = '', artist = ''] = parts.length > 3 ? [parts.slice(0, -2).join(', '), parts.at(-2)] : parts;
    return { app, title: title === 'null' ? '' : title, artist: artist === 'null' ? '' : artist, playing: state === 3, state };
  }).filter((s) => s.app && (s.title || s.playing));
  const pick = sessions.find((s) => s.playing) ?? sessions.find((s) => s.state === 2) ?? null; // 2 = dijeda
  if (!pick) return null;
  const { state, ...rest } = pick;
  return rest;
}

/**
 * Keadaan pemutar dari app oneLink di HP (MediaSession): "ok:" + base64(JSON).
 * Lebih tepat daripada dumpsys. null jika app tidak menjawab, tidak ada pemutar, atau isinya rusak.
 */
export function parseMediaState(reply, now = Date.now()) {
  if (typeof reply !== 'string' || !reply.startsWith('ok:')) return null;
  let j;
  try {
    j = JSON.parse(Buffer.from(reply.slice(3), 'base64').toString('utf8'));
  } catch {
    return null;
  }
  if (!j || typeof j !== 'object' || typeof j.app !== 'string' || !j.app) return null;
  const str = (v) => (typeof v === 'string' ? v.slice(0, 300) : '');
  const ms = (v) => (Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);
  if (!str(j.title) && !j.playing) return null;
  return {
    app: str(j.app), title: str(j.title), artist: str(j.artist), album: str(j.album), playing: j.playing === true,
    position: ms(j.position), duration: ms(j.duration), at: now,
    canSeek: j.canSeek === true, canNext: j.canNext !== false, canPrevious: j.canPrevious !== false,
  };
}

/** Volume media dari `cmd media_session volume --get`: "volume is 7 in range [0..15]". */
export function parseVolume(out) {
  const m = out.match(/volume is (\d+) in range \[(\d+)\.\.(\d+)\]/);
  return m ? { level: Number(m[1]), max: Number(m[3]) } : null;
}

export const isPhoneNumber = (s) => typeof s === 'string' && /^\+?[0-9][0-9 ()-]{1,24}$/.test(s.trim());
export const MAX_SMS = 1600;

/**
 * Kelompokkan SMS menjadi percakapan, terbaru dulu.
 * Masukan dari HP: [{id, thread, address, name, body, date (ms), type: 1 masuk/2 keluar, read}]
 */
export function groupSms(messages) {
  const threads = new Map();
  for (const m of messages) {
    if (!m || typeof m.body !== 'string') continue;
    const key = String(m.thread ?? m.address);
    let t = threads.get(key);
    if (!t) threads.set(key, (t = { thread: key, address: String(m.address ?? ''), name: m.name || '', messages: [], unread: 0, last: 0 }));
    if (!t.name && m.name) t.name = m.name;
    t.messages.push({ id: m.id, body: m.body, date: Number(m.date) || 0, incoming: m.type !== 2, read: m.read !== false });
    if (m.type !== 2 && m.read === false) t.unread++;
    t.last = Math.max(t.last, Number(m.date) || 0);
  }
  for (const t of threads.values()) t.messages.sort((a, b) => a.date - b.date);
  return [...threads.values()].sort((a, b) => b.last - a.last);
}

// Tombol keras yang dikirim lewat `input keyevent`
export const KEY = { playPause: 85, next: 87, previous: 88, volumeUp: 24, volumeDown: 25, endCall: 6, call: 5 };

/**
 * HP yang mengumumkan debug nirkabel, dari `adb mdns services`:
 * [{name, serial, type: 'connect' | 'pairing', address}]. 'pairing' muncul saat layar
 * "Pasangkan dengan kode" terbuka di HP.
 */
export function parseMdns(out) {
  const seen = new Set();
  const list = [];
  for (const line of out.split('\n')) {
    const m = line.trim().match(/^(\S+)\s+_adb-tls-(connect|pairing)\._tcp\.?\s+((?:\d{1,3}\.){3}\d{1,3}:\d{1,5})$/);
    if (!m || seen.has(`${m[2]}|${m[3]}`)) continue;
    seen.add(`${m[2]}|${m[3]}`);
    list.push({ name: m[1], serial: m[1].match(/^adb-([^-]+)-/)?.[1] ?? m[1], type: m[2], address: m[3] });
  }
  return list;
}

// ---------- Aplikasi ----------

/** Komponen peluncur dari `cmd package resolve-activity --brief` (baris terakhir, mis. "com.whatsapp/.Main"), atau null. */
export function parseLaunchComponent(out, pkg) {
  const last = String(out).trim().split('\n').map((l) => l.trim()).filter(Boolean).at(-1) ?? '';
  return /^[a-zA-Z][\w.]*\/[\w.$]+$/.test(last) && last.startsWith(`${pkg}/`) ? last : null;
}

export const isPackageName = (s) => typeof s === 'string' && s.length <= 200 && /^[a-zA-Z][\w]*(\.[a-zA-Z_][\w]*)+$/.test(s);

/** Nama paket dari `pm list packages`. */
export const parsePackages = (out) =>
  out.split('\n').map((l) => l.trim().replace(/^package:/, '')).filter(isPackageName);

/** Ukuran per app dari `dumpsys diskstats`: Map paket -> {appSize, dataSize, cacheSize} (byte). */
export function parseDiskstats(out) {
  const arr = (label) => {
    const m = out.match(new RegExp(`^${label}: (\\[.*\\])\\s*$`, 'm'));
    try {
      return m ? JSON.parse(m[1]) : [];
    } catch {
      return [];
    }
  };
  const names = arr('Package Names');
  const app = arr('App Sizes');
  const data = arr('App Data Sizes');
  const cache = arr('Cache Sizes');
  const map = new Map();
  names.forEach((pkg, i) => {
    if (!isPackageName(pkg)) return;
    const n = (v) => (Number.isFinite(v) ? v : 0);
    map.set(pkg, { appSize: n(app[i]), dataSize: n(data[i]), cacheSize: n(cache[i]) });
  });
  return map;
}

/** Bersihkan daftar app dari HP: hanya bidang yang dikenal dan nama paket yang valid. */
export function cleanApps(list) {
  if (!Array.isArray(list)) return null;
  const seen = new Set();
  return list.filter((a) => a && isPackageName(a.pkg) && !seen.has(a.pkg) && seen.add(a.pkg)).map((a) => ({
    pkg: a.pkg,
    label: String(a.label || a.pkg).slice(0, 80),
    system: a.system === true,
    version: String(a.version ?? '').slice(0, 40),
  }));
}

/**
 * Clipboard di jendela mirror. Saat Clipboard otomatis oneLink menyala, oneLink sendiri yang menyamakan
 * clipboard (teks dan gambar), jadi sinkron bawaan scrcpy dimatikan: tanpa itu, Ctrl+V di jendela mirror
 * menimpa clipboard HP dengan teks kosong saat komputer hanya berisi gambar, dan gambarnya hilang.
 */
export const clipboardArgs = (seamless) => (seamless ? ['--no-clipboard-autosync'] : []);

export const screenArgs = (off) => (off ? ['--turn-screen-off', '--stay-awake'] : []);

/** Argumen scrcpy untuk membuka satu app di jendelanya sendiri. */
export function appWindowArgs(pkg, title, sdk, audio = 'desktop') {
  const virtual = sdk == null || sdk >= 29; // layar virtual baru: Android 10+
  return [
    // Tanpa dekorasi sistem: Samsung tidak memasang launcher dan taskbar di layar virtual.
    ...(virtual ? ['--new-display', '--no-vd-destroy-content', '--no-vd-system-decorations'] : []),
    // '+' menghentikan app dulu: app yang sudah terbuka di HP akan tetap muncul di HP,
    // bukan di jendela baru, karena Android memakai ulang tugasnya di layar utama.
    `--start-app=${virtual ? '+' : ''}${pkg}`,
    '--window-title', title,
    ...audioArgs(audio, sdk),
  ];
}

/**
 * Kualitas mirroring. Hemat cocok untuk WiFi dan laptop lama; Seimbang bawaan; Tajam untuk kabel USB 3.
 * Membatasi resolusi dan fps mengurangi beban encoder HP, jaringan, dan decoder komputer.
 */
export const QUALITY = {
  hemat: ['--max-size=1024', '--video-bit-rate=3M', '--max-fps=30'],
  seimbang: ['--max-size=1600', '--video-bit-rate=6M', '--max-fps=60'],
  tajam: ['--video-bit-rate=12M'],
};
export const qualityArgs = (q) => QUALITY[q] ?? QUALITY.seimbang;

/** Serial WiFi: ip:port atau nama mDNS adb-xxx._adb-tls-connect. Kabel USB tidak punya titik dua. */
export const isWifiSerial = (serial) => serial.includes(':') || serial.includes('_adb');

/**
 * Penyangga jitter. Kabel: nol penyangga (delay terendah). WiFi: paket datang tak rata, jadi video
 * ditahan 40 ms dan suara 120 ms; tanpa ini gambar patah dan suara berderak. Harga: delay naik sedikit.
 */
export const transportArgs = (serial) => (isWifiSerial(serial) ? ['--video-buffer=40', '--audio-buffer=120'] : []);

/** scrcpy keluar dengan kode 2 saat HP terputus mendadak (WiFi hilang, kabel tersenggol). */
export const SCRCPY_DISCONNECTED = 2;
