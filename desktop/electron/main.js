// Proses utama Electron: jendela, IPC, notifikasi sistem.
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, Notification, powerMonitor, safeStorage, screen, session, shell, nativeTheme, Tray } from 'electron';
import { createHash, randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { hostname, tmpdir } from 'node:os';
import { idleWatch } from './idle.js';
import { appFolder } from './folder.js';
import * as R from './remote.js';
import { extractOtp, maskCode } from './otp.js';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as dev from './device.js';
import { startNotifyServer, createNoticeFilter } from './notify.js';
import * as EQ from './eq.js';
import * as BT from './bluetooth.js';
import * as PC from './laptop.js';
import { startBtLink } from './btlink.js';
import { LAN_PORT, startLan } from './lan.js';
import { createAgentNews } from './agentnews.js';
import { createHandoff, createMove, micBusy, pickVideo } from './handoff.js';
import { createUpdate } from './update.js';
import { createFeatures } from './features.js';
import * as OneDesk from './onedesk.js';
import { createSsh } from './ssh.js';
import { BATTERY_FULL, BATTERY_LOW } from './health.js';

const here = path.dirname(fileURLToPath(import.meta.url));
let window;
let tray;
let quitting = false; // true hanya saat pengguna memilih Keluar (atau sistem mematikan app)
const send = (channel, data) => window?.webContents.send(channel, data);

// ---------- Pengaturan (disimpan di folder data aplikasi) ----------
// mutedApps: paket app (atau nama app jika paket tidak dikirim HP lama) yang notifikasinya dibisukan
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = null;
function loadSettings() {
  if (settings) return settings;
  try {
    const s = JSON.parse(readFileSync(settingsFile(), 'utf8'));
    settings = {
      mutedApps: Array.isArray(s.mutedApps) ? s.mutedApps.filter((x) => typeof x === 'string').slice(0, 500) : [],
      seamlessClipboard: s.seamlessClipboard === true,
      quality: QUALITIES.includes(s.quality) ? s.quality : 'seimbang',
      otpAuto: s.otpAuto === true,
      autolock: s.autolock === true,
      autounlock: s.autounlock === true,
      hotspot: s.hotspot?.ssid && s.hotspot?.pass ? { ssid: String(s.hotspot.ssid), pass: String(s.hotspot.pass) } : null,
      lanEnabled: s.lanEnabled === true,
      eq: { enabled: s.eq?.enabled === true, gains: EQ.cleanGains(s.eq?.gains) ?? EQ.PRESETS.datar[1] },
      batteryAlerts: cleanBatteryAlerts(s.batteryAlerts),
      phoneInput: s.phoneInput === true,
      phonePower: s.phonePower === true,
      callPause: s.callPause !== false, handoff: s.handoff !== false, budsMove: s.budsMove === true, budsBack: s.budsBack !== false, budsMeeting: s.budsMeeting !== false,
    };
  } catch {
    settings = { lanEnabled: false, mutedApps: [], seamlessClipboard: false, quality: 'seimbang', otpAuto: false, autolock: false, autounlock: false, hotspot: null,
      eq: { enabled: false, gains: EQ.PRESETS.datar[1] }, batteryAlerts: cleanBatteryAlerts(), phoneInput: false, phonePower: false, callPause: true, handoff: true, budsMove: false, budsBack: true, budsMeeting: true };
  }
  return settings;
}
const QUALITIES = ['hemat', 'seimbang', 'tajam'];
/** Peringatan baterai HP: menyala secara bawaan, hampir habis di 20%, penuh di 100%. */
function cleanBatteryAlerts(b = {}) {
  return {
    enabled: b?.enabled !== false,
    low: BATTERY_LOW.includes(b?.low) ? b.low : 20,
    full: BATTERY_FULL.includes(b?.full) ? b.full : 100,
  };
}
const saveSettings = () => writeFileSync(settingsFile(), JSON.stringify(settings), { mode: 0o600 });

// ---------- File dari HP ----------
// Bagikan > File ke laptop (atau Kirim file di app HP): disimpan di Unduhan (folder.js), lalu dikabari.

function receiveFile({ deviceId, name, tmp, size }) {
  const dir = appFolder(app.getPath('downloads'));
  mkdirSync(dir, { recursive: true });
  const ext = path.extname(name);
  const base = name.slice(0, name.length - ext.length);
  let dest = path.join(dir, name);
  for (let i = 2; existsSync(dest); i++) dest = path.join(dir, `${base} (${i})${ext}`);
  try {
    renameSync(tmp, dest);
  } catch {
    copyFileSync(tmp, dest); // folder sementara di disk lain
    rmSync(tmp, { force: true });
  }
  const from = [...dev.devices.values()].find((d) => d.id === deviceId)?.model ?? 'HP';
  const note = new Notification({ title: `File dari ${from}`, body: `${path.basename(dest)} · klik untuk membuka folder` });
  note.on('click', () => shell.showItemInFolder(dest));
  note.show();
  send('file', { name: path.basename(dest), folder: path.basename(dir), path: dest, size, from });
}

/** Tombol Kirim file ke HP: pilih file di laptop, lalu kirim ke folder Download HP. */
async function pickAndPush(serial) {
  const r = await dialog.showOpenDialog(window, { title: 'Kirim file ke HP', properties: ['openFile', 'multiSelections'] });
  if (r.canceled || !r.filePaths.length) return 0;
  await dev.pushFiles(serial, r.filePaths);
  return r.filePaths.length;
}

// ---------- Mode Tanpa debug ----------
// Server WiFi (lan.js) hanya menyala jika dipilih di halaman Sambung. HP mencocokkan kode lewat WiFi.

let lanServer = null;
let stopBtLink = null; // jalur Bluetooth ke server WiFi yang sama (btlink.js)
let features = null; // fitur dari HP: lihat features.js
function setLanEnabled(on) {
  if (on && !lanServer) {
    lanServer = startLan({
      name: () => hostname(),
      localPort: dev.PORT,
      tokenFor: (id) => (dev.knownLan(id) ? dev.getToken(id) : null),
      onPairRequest: ({ phoneId, model, code }) => {
        window?.show();
        send('lan-code', { phoneId, model, code, expires: Date.now() + 90_000 }); // sama dengan batas waktu di lan.js
      },
      onPaired: (p) => dev.lanPaired(p),
      onPairDone: ({ ok }) => send('lan-code-done', { ok }),
      onSeen: (p) => dev.lanSeen(p),
      onProof: (p) => dev.lanProof(p),
      onState: (p) => dev.lanState(p),
      onScreen: (p) => lanScreen(p),
      onStream: ({ phoneId, kind, packet }) => features?.onStream({ deviceId: phoneId, kind, packet }),
      acceptStream: (phoneId, kind) => (features ? features.acceptStream(phoneId, kind) : 'Laptop belum siap'),
      fetchFile: (id) => dev.lanFetch(id),
    });
    dev.setLan(lanServer);
    stopBtLink = startBtLink(LAN_PORT);
  } else if (!on && lanServer) {
    stopBtLink?.();
    lanServer.close();
    lanServer = null;
    dev.setLan(null);
  }
}

// ---------- Mirroring tanpa debug ----------
// HP merekam layar dengan izin Android (MediaProjection) dan mengirim H.264 lewat WiFi; jendela ini menampilkannya.
const lanMirrors = new Map(); // phoneId -> BrowserWindow

function lanMirrorWindow(phoneId, model) {
  let w = lanMirrors.get(phoneId);
  if (w && !w.isDestroyed()) return w;
  w = new BrowserWindow({
    width: 440, height: 880, minWidth: 300, minHeight: 500, title: `${model ?? 'HP'} · Olyzano Link`, backgroundColor: '#1B1C1F', autoHideMenuBar: true,
    webPreferences: { preload: path.join(here, 'lan-mirror-preload.cjs'), contextIsolation: true, sandbox: true },
  });
  w.loadFile(path.join(here, 'lan-mirror.html'));
  w.on('closed', () => {
    lanMirrors.delete(phoneId);
    lanServer?.push(phoneId, 'MIRROR_STOP', {});
  });
  lanMirrors.set(phoneId, w);
  return w;
}

/** Tombol Mulai mirroring untuk HP mode Tanpa debug. */
async function lanMirror(serial) {
  if (!dev.isLan(serial) || !lanServer) throw new Error('Mirroring tanpa debug butuh HP mode Tanpa debug');
  const phoneId = serial.slice(4);
  const d = dev.devices.get(serial);
  if (d?.status !== 'ready') throw new Error('HP belum tersambung');
  const w = lanMirrorWindow(phoneId, d.model);
  const r = await lanServer.command(phoneId, 'MIRROR_START', { name: hostname() }, 20_000);
  const text = { asked: 'Di HP, tekan Mulai lalu izinkan rekam layar.', notified: 'Ketuk notifikasi Olyzano Link di HP, tekan Mulai, lalu izinkan rekam layar.', running: 'Layar HP sudah dikirim, tunggu sebentar.' }[r];
  if (!text) throw new Error('HP tidak menjawab. Pastikan app Olyzano Link di HP tersambung.');
  if (!w.isDestroyed()) w.webContents.send('status', { text });
  return r;
}

/** Paket video dari HP: [jenis(1) | lebar(2) | tinggi(2) | data]. null berarti aliran berhenti. */
function lanScreen({ phoneId, packet }) {
  const w = lanMirrors.get(phoneId);
  if (!w || w.isDestroyed()) return;
  if (!packet) return w.webContents.send('status', { ended: true });
  if (packet.length < 5) return;
  w.webContents.send('packet', { kind: packet[0], w: packet.readUInt16BE(1), h: packet.readUInt16BE(3), data: packet.subarray(5) });
}

ipcMain.on('lan-input', (e, input) => {
  const phoneId = [...lanMirrors.entries()].find(([, w]) => w.webContents === e.sender)?.[0];
  if (!phoneId || !input || typeof input !== 'object') return;
  const kind = ['tap', 'swipe', 'back', 'home', 'recents'].includes(input.kind) ? input.kind : null;
  if (!kind) return;
  const n = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
  lanServer?.push(phoneId, 'TOUCH', { kind, x: n(input.x), y: n(input.y), x2: n(input.x2), y2: n(input.y2), ms: Math.min(3000, Math.max(40, Number(input.ms) || 60)) });
});

// ---------- Equalizer suara laptop ----------
// Diatur dari halaman Pintasan atau dari app oneLink di HP (POST /eq). Mati secara bawaan.

async function eqState(error = null) {
  if (OneDesk.hasSound()) return OneDesk.soundState(await OneDesk.readSound(), error);
  const s = loadSettings().eq;
  return {
    ...(await EQ.detect()), enabled: s.enabled, gains: s.gains, preset: EQ.presetOf(s.gains), error,
    bands: EQ.BANDS, limit: EQ.LIMIT, presets: Object.entries(EQ.PRESETS).map(([id, [label]]) => ({ id, label })),
  };
}

/** Ubah EQ: {enabled?, preset?, gains?}. Disimpan, diterapkan ke sistem, lalu layar dikabari. */
let eqQueue = Promise.resolve();
function setEq(patch = {}) {
  const job = eqQueue.then(async () => {
    if (OneDesk.hasSound()) {
      const state = await OneDesk.writeSound(patch).then((x) => OneDesk.soundState(x), (e) => eqState(e.message));
      send('eq', state);
      return state;
    }
    const s = loadSettings();
    const before = JSON.stringify(s.eq);
    if (typeof patch.enabled === 'boolean') s.eq.enabled = patch.enabled;
    if (typeof patch.preset === 'string' && EQ.PRESETS[patch.preset]) {
      s.eq.gains = [...EQ.PRESETS[patch.preset][1]];
      if (typeof patch.enabled !== 'boolean') s.eq.enabled = true;
    }
    const g = patch.gains ? EQ.cleanGains(patch.gains) : null;
    if (g) {
      s.eq.gains = g;
      if (typeof patch.enabled !== 'boolean') s.eq.enabled = true;
    }
    let error = null;
    if (JSON.stringify(s.eq) !== before) {
      saveSettings();
      const d = await EQ.detect();
      if (d.ready) await EQ.apply(s.eq.gains, s.eq.enabled).catch((e) => { error = e.message; });
    }
    const state = await eqState(error);
    send('eq', state);
    return state;
  });
  eqQueue = job.catch(() => {});
  return job;
}

/** Pakai equalizer OneDesk: matikan yang lama supaya suara tidak diolah dua kali, lalu ikuti perubahan dari Control Center. */
async function joinOneDeskSound() {
  if (!OneDesk.hasSound()) return;
  const s = loadSettings();
  if (s.eq.enabled) {
    if (await EQ.running()) await EQ.apply(s.eq.gains, false).catch(() => {});
    s.eq.enabled = false;
    saveSettings();
  }
  OneDesk.watchSound(() => eqState().then((state) => send('eq', state), () => {}));
}

/** Ubah satu pengaturan yang dikenal. */
function setSetting(key, value) {
  const s = loadSettings();
  if (key === 'seamlessClipboard' && typeof value === 'boolean') s.seamlessClipboard = value;
  else if (key === 'quality' && QUALITIES.includes(value)) s.quality = value;
  else if (key === 'batteryAlerts' && value && typeof value === 'object') s.batteryAlerts = cleanBatteryAlerts({ ...s.batteryAlerts, ...value });
  // Touchpad dari HP mengendalikan laptop: mati secara bawaan
  else if (key === 'phoneInput' && typeof value === 'boolean') s.phoneInput = value;
  // Tidur dan matikan laptop dari HP: mati secara bawaan. Jeda musik saat telepon: menyala secara bawaan
  else if (['phonePower', 'callPause', 'handoff', 'budsMove', 'budsBack', 'budsMeeting'].includes(key) && typeof value === 'boolean') s[key] = value;
  // Fitur peka keamanan: semuanya mati secara bawaan dan hanya menyala atas pilihan pengguna
  else if (key === 'lanEnabled' && typeof value === 'boolean') {
    s.lanEnabled = value;
    setLanEnabled(value);
  }
  else if (['otpAuto', 'autolock', 'autounlock'].includes(key) && typeof value === 'boolean') {
    if (key !== 'otpAuto' && process.platform !== 'linux') throw new Error('Kunci otomatis hanya untuk Linux');
    s[key] = value;
    if (key === 'autolock' && !value) s.autounlock = false;
    if (key === 'autounlock' && value && !s.autolock) throw new Error('Nyalakan Kunci otomatis dulu');
  }
  else throw new Error('Pengaturan tidak dikenal');
  saveSettings();
  if (key === 'seamlessClipboard') syncClipboard();
  return s;
}

// ---------- Clipboard otomatis ----------
// HP -> komputer: server scrcpy mode kontrol per HP mengirim perubahan clipboard.
// Komputer -> HP: clipboard komputer dibaca tiap 800 ms dan dikirim ke app oneLink di HP.
// lastClip mencegah teks memantul bolak-balik.
let lastClip = null;
let clipTimer = null;

function onPhoneClip(serial, text) {
  if (!text || text === lastClip) return;
  lastClip = text;
  clipboard.writeText(text);
  send('clip-sync', { from: 'hp', serial });
}

function syncClipboard() {
  const enabled = loadSettings().seamlessClipboard;
  const ready = [...dev.devices.values()].filter((d) => d.status === 'ready').map((d) => d.serial);
  for (const serial of dev.clipWatching()) if (!enabled || !ready.includes(serial)) dev.stopClipWatch(serial);
  if (!enabled) {
    clearInterval(clipTimer);
    clipTimer = null;
    return;
  }
  for (const serial of ready) {
    if (dev.isLan(serial)) continue; // Tanpa debug: tidak ada adb, HP mengirim sendiri lewat /clip
    dev.startClipWatch(serial, onPhoneClip).catch((e) => send('clip-sync', { error: e.message }));
  }
  if (!clipTimer) {
    lastClip = clipboard.readText(); // isi yang sudah ada tidak dikirim ulang
    lastImage = imageSignature();
    clipTimer = setInterval(pushPcClipboard, 800);
  }
}

/** Satu jalur per HP: HP yang tersambung kabel dan WiFi sekaligus cukup dikirimi sekali. */
const onePerPhone = () => {
  const seen = new Set();
  return [...dev.devices.values()].filter((d) => d.status === 'ready' && !seen.has(d.id ?? d.serial) && seen.add(d.id ?? d.serial));
};

// Gambar: format clipboard dibaca tiap putaran (murah); gambarnya baru dibaca saat ada gambar,
// dan sidiknya dari versi kecil 16 px supaya tidak memproses gambar penuh tiap 800 ms.
let lastImage = null;
function imageSignature() {
  if (!clipboard.availableFormats().some((f) => f.startsWith('image/'))) return null;
  const img = clipboard.readImage();
  if (img.isEmpty()) return null;
  const { width, height } = img.getSize();
  return `${width}x${height}:${createHash('sha1').update(img.resize({ width: 16 }).toBitmap()).digest('hex')}`;
}

function pushPcClipboard() {
  const text = clipboard.readText();
  if (text && text !== lastClip && text.length <= 4000) {
    lastClip = text;
    for (const d of onePerPhone()) dev.sendClipboard(d.serial, text).catch(() => {});
    return;
  }
  const sig = imageSignature();
  if (!sig || sig === lastImage) return;
  lastImage = sig;
  const png = clipboard.readImage().toPNG();
  for (const d of onePerPhone()) {
    dev.sendImageToPhone(d.serial, png).then(() => send('clip-sync', { image: true }), (e) => send('clip-sync', { error: e.message }));
  }
}

function setMuted(id, muted) {
  if (typeof id !== 'string' || !id || id.length > 200) throw new Error('App tidak valid');
  const s = loadSettings();
  s.mutedApps = s.mutedApps.filter((x) => x !== id);
  if (muted === true) s.mutedApps.push(id);
  writeFileSync(settingsFile(), JSON.stringify(s), { mode: 0o600 });
  return s;
}
const noticeSkip = createNoticeFilter(dev.mediaOf);
const isMuted = (n) => loadSettings().mutedApps.some((x) => x === n.pkg || x === n.app);

// Hanya fungsi di daftar ini yang bisa dipanggil antarmuka
const api = {
  state: () => ({ devices: [...dev.devices.values()], sessions: dev.sessions(), adbError: dev.adbError }),
  pair: (serial) => dev.pair(serial, (code, expires) => send('code', { code, expires })),
  answerPairing: dev.answerPairing,
  // Putus manual (Lupakan) bukan "pengguna menjauh": tahan kunci otomatis sampai HP terdeteksi lagi
  forget: async (serial) => { const r = await dev.forget(serial); lockState = { held: true }; return r; },
  wifiPair: dev.wifiPair,
  wifiConnect: dev.wifiConnect,
  usbToWifi: dev.usbToWifi,
  setConnectionMode: dev.setConnectionMode,
  mirror: (serial, audio, screenOff) => dev.mirror(serial, audio, screenOff, loadSettings().quality, loadSettings().seamlessClipboard),
  // Bawaan: buka di layar HP lewat jendela mirror (dimulai jika belum). 'window': layar virtual terpisah.
  openApp: async (serial, pkg, label, audio, where = 'mirror', screenOff = false) => {
    const set = loadSettings();
    if (where === 'window') return { where, ...(await dev.openApp(serial, pkg, label, audio, set.seamlessClipboard)) };
    await dev.launchOnPhone(serial, pkg);
    const started = !dev.sessions().mirror.includes(serial);
    if (started) await dev.mirror(serial, audio, screenOff === true, set.quality, set.seamlessClipboard);
    return { where: 'mirror', started };
  },
  sendImageToPhone: (serial) => dev.sendImageToPhone(serial),
  record: dev.record,
  copyLog: dev.copyLog,
  hotspot: async (serial, mode) => {
    const set = loadSettings();
    if (mode === 'wifi' && !set.hotspot) {
      set.hotspot = R.hotspotCredentials(randomBytes);
      saveSettings();
    }
    const r = await dev.hotspot(serial, mode, set.hotspot);
    if (r.mode === 'wifi') r.joined = await joinWifi(set.hotspot).then(() => true, (e) => e.message);
    return { ...r, ssid: set.hotspot?.ssid, pass: r.mode === 'manual' ? set.hotspot?.pass : undefined };
  },
  pressKey: dev.pressKey,
  health: dev.health,
  bluetooth: async (serial) => btState(typeof serial === 'string' ? await dev.phoneBluetooth(serial) : null),
  // Sambungkan (ambil dari HP) atau lepas headset laptop
  bluetoothSet: (mac, on) => BT.setConnected(mac, on === true),
  connection: dev.connection,
  testConnection: dev.testConnection,
  // Ikutkan dialog dan bingkai jendela sistem ke tema yang dipilih
  setTheme: (t) => {
    if (!['system', 'light', 'dark'].includes(t)) throw new Error('Tema tidak dikenal');
    nativeTheme.themeSource = t;
  },
  // Tombol jendela yang digambar oneLink sendiri di Linux (Lights di App.jsx)
  windowAction: (a) => {
    if (a === 'close') window.close();
    else if (a === 'minimize') window.minimize();
    else if (a === 'maximize') window[window.isMaximized() ? 'unmaximize' : 'maximize']();
  },
  screenshot: dev.screenshot,
  listFiles: dev.listFiles,
  pushFiles: dev.pushFiles,
  pullFile: dev.pullFile,
  scan: dev.scan,
  getSettings: () => loadSettings(),
  setMuted,
  setSetting,
  getEq: () => eqState(),
  lanAnswer: (phoneId, ok) => lanServer?.answer(String(phoneId), ok === true),
  lanMirror: (serial) => lanMirror(serial),
  pickAndPush: (serial) => pickAndPush(serial),
  showFile: (p) => { if (typeof p === 'string' && path.isAbsolute(p) && existsSync(p)) shell.showItemInFolder(p); },
  setEq: (patch) => setEq(patch),
  featureState: () => features?.state(),
  openShots: () => features?.openShots(),
  showCamera: () => features?.showCamera(),
  screenshotToClipboard: dev.screenshotToClipboard,
  listApps: dev.listApps,
  usage: dev.usage,
  appIcon: dev.appIcon,
  closeApp: dev.closeApp,
  appAction: dev.appAction,
  trimCaches: dev.trimCaches,
  replyNotification: dev.replyNotification,
  smsList: dev.smsList,
  smsSend: dev.smsSend,
  mediaControl: dev.mediaControl,
  callAction: dev.callAction,
  ring: dev.ring,
  sendClipboard: dev.sendClipboard,
  albums: dev.albums,
  listGallery: dev.listGallery,
  galleryThumb: dev.galleryThumb,
  galleryPreview: dev.galleryPreview,
  saveMedia: dev.saveMedia,
  // Hanya file hasil oneLink sendiri yang boleh dibuka
  openSaved: (file) => {
    const ok = ['pictures', 'videos', 'downloads'].some((base) => {
      const rel = path.relative(appFolder(app.getPath(base)), String(file));
      return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
    });
    if (!ok) throw new Error('File tidak dikenal');
    return shell.openPath(file);
  },
  ssh: (request) => ssh(request ?? {}),
  cloud: (request) => OneDesk.cloudHere(request ?? {}, {
    open: async (file) => { const why = await shell.openPath(file); if (why) throw new Error('Tidak ada aplikasi untuk membuka file ini'); },
    show: (file) => shell.showItemInFolder(file),
    send: (file, serial) => {
      if (!serial) throw new Error('Hubungkan HP dalam mode Debug aktif untuk mengirim file');
      return dev.pushFiles(serial, [file]);
    },
    copy: (text) => clipboard.writeText(text),
    pick: async (title = 'Tambah ke Cloud') => (await dialog.showOpenDialog(window, { title, properties: ['openFile', 'multiSelections'] })).filePaths,
  }),
  openFolder: (name) => {
    if (!['pictures', 'videos', 'downloads'].includes(name)) return;
    return shell.openPath(appFolder(app.getPath(name)));
  },
};

function createWindow() {
  window = new BrowserWindow({
    width: 1080,
    height: 780,
    minWidth: 520, // di bawah 900 px bilah samping jadi rel ikon (lihat useBreakpoint di ui.jsx)
    minHeight: 480,
    // Linux: tanpa bingkai dan tembus pandang, supaya tombol dan sudut bulatnya sama dengan aplikasi OneDesk
    ...(process.platform === 'linux' ? { frame: false, transparent: true } : { backgroundColor: nativeTheme.shouldUseDarkColors ? '#1B1C1F' : '#EEF0F4' }),
    title: 'Olyzano Link',
    icon: path.join(here, '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // Menutup jendela hanya menyembunyikannya: sambungan HP, notifikasi, clipboard dan mirror tetap jalan di latar.
  // Keluar sungguhan lewat menu ikon tray. (Uji jalan tetap menutup sungguhan.)
  window.on('close', (e) => {
    if (quitting || process.env.ONELINK_SMOKE) return;
    e.preventDefault();
    window.hide();
  });
  // Saat jendela disembunyikan atau diperkecil, pemantauan media dan baterai dijeda supaya ringan
  for (const [ev, idle] of [['minimize', true], ['hide', true], ['restore', false], ['show', false], ['focus', false]]) {
    window.on(ev, () => dev.setIdle(idle));
  }
  for (const ev of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) {
    window.on(ev, () => send('window', window.isMaximized() || window.isFullScreen()));
  }
  window.webContents.on('will-navigate', (e) => e.preventDefault());
  if (process.env.VITE_URL) window.loadURL(process.env.VITE_URL);
  else window.loadFile(path.join(here, '../dist/index.html'));
  if (process.env.ONELINK_SMOKE) smokeCheck(window);
}

const showWindow = () => {
  if (!window || window.isDestroyed()) return createWindow();
  window.show();
  window.focus();
};

/** Ikon tray: klik membuka jendela, menu punya Buka dan Keluar. */
function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(here, '..', 'build', 'icon.png')).resize({ width: 22, height: 22 }));
  tray.setToolTip('Olyzano Link');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Buka Olyzano Link', click: showWindow },
    { label: 'Keluar', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', showWindow);
}

// ---------- OneDesk dan program lain di laptop (onedesk.js) ----------
const door = OneDesk.createDoor({
  devices: () => [...dev.devices.values()],
  mirror: (serial) => (dev.isLan(serial) ? lanMirror(serial) : api.mirror(serial)),
  push: (serial, files) => dev.pushFiles(serial, files),
  tell: (title, body) => new Notification({ title, body }).show(),
  show: () => showWindow(),
}, process.env.ONELINK_SMOKE ? null : undefined); // uji luncur tidak menyentuh status oneLink yang sedang dipakai
const request = OneDesk.parseRequest(process.argv.slice(1), process.cwd());

// ---------- SSH ----------
const ssh = createSsh({
  get file() { return path.join(app.getPath('userData'), 'ssh.json'); },
  downloads: () => {
    const dir = appFolder(app.getPath('downloads'));
    mkdirSync(dir, { recursive: true });
    return dir;
  },
  pickKey: async () => (await dialog.showOpenDialog(window, { title: 'Pilih kunci privat SSH', defaultPath: path.join(app.getPath('home'), '.ssh'), properties: ['openFile', 'showHiddenFiles'] })).filePaths[0],
  pickFiles: async () => (await dialog.showOpenDialog(window, { title: 'Unggah ke server', properties: ['openFile', 'multiSelections'] })).filePaths,
  // Dienkripsi dengan kunci milik sistem (gnome-keyring, KWallet, atau DPAPI). Tanpa itu, rahasia tidak disimpan.
  seal: (text) => (canSeal() ? safeStorage.encryptString(text).toString('base64') : null),
  unseal: (sealed) => { try { return safeStorage.decryptString(Buffer.from(sealed, 'base64')); } catch { return null; } },
});
const canSeal = () => safeStorage.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend?.() !== 'basic_text';

// ---------- Panggilan masuk ----------
// HP meneruskan notifikasi panggilan; desktop memastikan HP memang berdering lewat adb,
// lalu memantau sampai dering berhenti (diangkat, ditolak, atau tidak terjawab).
const calls = new Map(); // key -> interval

function endCall(key) {
  clearInterval(calls.get(key));
  calls.delete(key);
  send('call-end', key);
}

async function handleCall(n) {
  if (n.removed) return calls.has(n.key) && endCall(n.key);
  const serial = dev.serialById(n.deviceId);
  if (!serial || calls.has(n.key)) return;
  if ((await dev.callState(serial).catch(() => 0)) !== 1) return;
  let active = false;
  calls.set(n.key, setInterval(async () => {
    const state = await dev.callState(serial).catch(() => 0);
    // 2 = sedang menelepon (diangkat): jendela tetap ada untuk Dengarkan dan Akhiri
    if (state === 2 && !active) {
      active = true;
      send('call', { key: n.key, serial, title: n.title, text: n.text, app: n.app, active: true });
    } else if (state === 0) {
      dev.callAction(serial, 'stop-listen').catch(() => {});
      endCall(n.key);
    }
  }, 1500));
  send('call', { key: n.key, serial, title: n.title, text: n.text, app: n.app });
  new Notification({ title: `Panggilan masuk: ${n.title || 'Tidak dikenal'}`, body: 'Buka Olyzano Link untuk mengangkat, menolak atau membisukan' }).show();
}

if (!app.requestSingleInstanceLock({ request })) app.quit();
else {
  app.whenReady().then(() => {
    for (const [name, fn] of Object.entries(api)) {
      ipcMain.handle(name, async (_e, ...args) => {
        // Error dikirim sebagai nilai supaya pesannya tidak dibungkus Electron
        try {
          return { value: await fn(...args) };
        } catch (e) {
          return { error: e.stderr?.toString().trim() || e.message };
        }
      });
    }
    createWindow();
    if (request) window.hide(); // dibuka untuk satu perintah: cukup di tray
    if (!process.env.ONELINK_SMOKE) createTray();
    // Nama yang tampil di notifikasi. productName di package.json sengaja tetap oneLink, karena folder data dan kunci
    // safeStorage (kode pencocokan HP, sandi SSH) memakai nama itu, dan keduanya sudah terbaca sebelum baris ini.
    app.setPath('userData', app.getPath('userData'));
    app.setName('Olyzano Link');
    features = createFeatures({
      electron: { app, BrowserWindow, Notification, clipboard, nativeImage, shell, ipcMain, session },
      here, send, loadSettings,
      modelOf: (id) => [...dev.devices.values()].find((d) => d.id === id)?.model ?? 'HP',
      focusMain: () => { window?.show(); window?.focus(); },
    });
    dev.onBattery((d) => features.onBattery(d));
    dev.watchAdb((error) => send('adb', error));
    dev.watchDevices((list) => {
      send('devices', list);
      door.write();
      callPause.prune((id) => Boolean(dev.serialById(id)));
      syncClipboard();
    });
    dev.watchSessions((sessions, error) => send('sessions', { sessions, error }));
    startNotifyServer({
      port: dev.PORT,
      // HP yang diputuskan masih boleh meminta disambungkan lagi (onPc)
      tokenFor: (id) => (dev.trustedById(id) || dev.pausedById(id) ? dev.getToken(id) : null),
      onNotification: async (n) => {
        if (n.call) {
          const { callPause: hush, budsMove } = loadSettings();
          callPause.event(n, hush || budsMove);
          return void handleCall(n);
        }
        const skip = await noticeSkip(n);
        if (skip === 'media') return; // kartu pemutar, bukan kabar baru
        if (!n.removed) maybeOtp(n);
        const muted = isMuted(n);
        send('notification', { ...n, muted });
        // App yang dibisukan tetap masuk riwayat, tapi tidak memunculkan notifikasi sistem
        if (!n.removed && !muted && !skip) new Notification({ title: n.title || n.app, body: n.text }).show();
      },
      onClipboard: ({ text }) => {
        lastClip = text;
        clipboard.writeText(text);
        send('clipboard', { length: text.length });
      },
      // Gambar dari menu Bagikan > oneLink di HP langsung ke clipboard komputer
      onImage: ({ data }) => {
        const img = nativeImage.createFromBuffer(data);
        if (img.isEmpty()) return;
        clipboard.writeImage(img);
        lastImage = imageSignature();
        send('clipboard', { image: true });
      },
      takeImage: dev.takeImage,
      onRemote: handleRemote,
      onEq: ({ patch }) => setEq(patch),
      onPc: async ({ deviceId, action, value, at, nonce }) => {
        const power = loadSettings().phonePower;
        let error = null;
        if (action !== undefined) {
          if (!freshPc({ at, nonce })) error = 'Perintah kedaluwarsa. Pastikan jam HP dan laptop sama, lalu coba lagi.';
          else if (LINK[action]) await LINK[action](deviceId).catch((e) => { error = e.message; });
          else if (!dev.trustedById(deviceId)) error = 'Sambungan sedang diputuskan';
          else await PC.perform({ action, value }, { power, lock: () => dev.sessionLock(true) }).catch((e) => { error = e.message; });
        }
        return PC.state(power, error);
      },
      onBt: async ({ action, mac, phone }) => {
        const error = action ? await BT.setConnected(mac, action === 'connect').then(() => null, (e) => e.message) : null;
        return btState(phone, error);
      },
      onCloud: (request) => OneDesk.cloud(request),
      onAgent: (request) => {
        if (!freshPc(request)) throw new Error('Perintah kedaluwarsa. Pastikan jam HP dan laptop sama, lalu coba lagi.');
        if (request.to === 'video') return handoff.take(loadSettings().handoff);
        if (request.to === 'update') return update.answer(request);
        return request.to === 'ask' ? OneDesk.askAi(request) : OneDesk.agent(request);
      },
      onCloudFile: (f) => OneDesk.cloudPut(f),
      onFile: receiveFile,
      onShot: (f) => features.onShot(f),
      onStream: (p) => features.onStream(p),
      acceptStream: (id, kind) => features.acceptStream(id, kind),
      onOpen: ({ url, position }) => {
        // Bagikan > Buka di laptop: hanya http/https, posisi video YouTube ikut dibawa
        const u = R.firstUrl(url);
        if (!u) return;
        shell.openExternal(R.withTimestamp(u.toString(), position));
        const at = R.withTimestamp(u.toString(), position) !== R.withTimestamp(u.toString(), 0) ? `, mulai ${clock(position)}` : '';
        new Notification({ title: 'Dilanjutkan dari HP', body: `${u.hostname}${at}` }).show();
      },
    });
    // Kabar dari Agent OneDesk ke semua HP yang tersambung, masing masing lewat satu jalur saja
    if (!process.env.ONELINK_SMOKE) {
      OneDesk.watchAgent(tellPhones);
      setInterval(() => {
        const online = onlinePhones().map((p) => p.id).join();
        if (online !== handoffPhones && online) handoff.again();
        handoffPhones = online;
        agentNews.again();
        if (online) handoff.step(loadSettings().handoff).catch(() => {});
      }, 5000).unref?.();
    }
    setLanEnabled(loadSettings().lanEnabled);
    if (request) door.run(request);
    if (!process.env.ONELINK_SMOKE) joinOneDeskSound().catch((e) => console.error('Equalizer Olyzano Desk:', e.message));
  });
  // Membuka oneLink lagi saat tersembunyi: tampilkan jendelanya, kecuali yang datang adalah perintah
  app.on('second-instance', (_e, _argv, _cwd, data) => (data?.request ? door.run(data.request) : showWindow()));
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => door.close());
  app.on('window-all-closed', () => {
    for (const serial of dev.devices.keys()) dev.stopAll(serial);
    Promise.resolve(features?.close()).catch(() => {}).finally(() => app.quit());
  });
}

/**
 * Uji jalan (lihat launch.test.js): setelah halaman dimuat, pastikan antarmuka benar-benar tergambar,
 * lalu keluar dengan kode 0. Galat apa pun di proses utama atau halaman membuat kode keluar 1.
 */
function smokeCheck(win) {
  const fail = (why) => {
    console.error(`SMOKE GAGAL: ${why}`);
    app.exit(1);
  };
  process.on('uncaughtException', (e) => fail(e.stack ?? e.message));
  win.webContents.on('console-message', (e) => {
    const level = e.level ?? e.params?.level;
    if (level === 'error' || level === 3) fail(`konsol halaman: ${e.message ?? e.params?.message}`);
  });
  win.webContents.on('render-process-gone', (_e, d) => fail(`halaman mati: ${d.reason}`));
  win.webContents.once('did-finish-load', async () => {
    await new Promise((r) => setTimeout(r, 1500));
    const text = await win.webContents.executeJavaScript('document.getElementById("root")?.innerText ?? ""');
    if (!/Sambung/.test(text)) return fail(`antarmuka kosong: ${JSON.stringify(text.slice(0, 120))}`);
    console.log('SMOKE OK');
    app.exit(0);
  });
  setTimeout(() => fail('waktu habis'), 25_000);
}

// ---------- OTP otomatis ----------
// Kode dari notifikasi HP disalin ke clipboard (tanpa izin SMS), notifikasi komputer hanya
// memperlihatkan dua angka terakhir, dan clipboard dikosongkan setelah 30 detik.
// Tidak berjalan saat layar komputer terkunci. Mati secara bawaan.
let otpTimer = null;
function maybeOtp(n) {
  if (!loadSettings().otpAuto) return;
  if (powerMonitor.getSystemIdleState(1) === 'locked') return;
  const otp = extractOtp(n);
  if (!otp) return;
  lastClip = otp.code; // jangan dikirim balik ke HP lewat clipboard otomatis
  clipboard.writeText(otp.code);
  new Notification({ title: `OTP dari ${otp.from} disalin`, body: `${maskCode(otp.code)} · terhapus dari clipboard dalam 30 detik`, silent: true }).show();
  send('otp', { from: otp.from, masked: maskCode(otp.code) });
  clearTimeout(otpTimer);
  otpTimer = setTimeout(() => {
    if (clipboard.readText() === otp.code) clipboard.writeText('');
  }, 30_000);
}

// ---------- Mode presentasi: slide dan laser ----------
let laser = null;
let laserHide = null;
function laserWindow() {
  if (laser && !laser.isDestroyed()) return laser;
  const { bounds } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  laser = new BrowserWindow({
    ...bounds, transparent: true, frame: false, focusable: false, skipTaskbar: true, resizable: false, hasShadow: false,
    alwaysOnTop: true, show: false, webPreferences: { sandbox: true, contextIsolation: true },
  });
  laser.setIgnoreMouseEvents(true);
  laser.setAlwaysOnTop(true, 'screen-saver');
  laser.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  laser.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<!doctype html><html><body style="margin:0;background:transparent;overflow:hidden">
<div id="d" style="position:fixed;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;background:#ff2a1a;
box-shadow:0 0 12px 6px rgba(255,42,26,.65),0 0 40px 18px rgba(255,42,26,.25);left:50%;top:50%;transition:left 40ms linear,top 40ms linear"></div>
</body></html>`));
  return laser;
}

async function handleRemote({ action, x, y }) {
  if (action === 'next' || action === 'prev') {
    return dev.pressKey(action).catch((e) => send('sessions', { sessions: dev.sessions(), error: e.message }));
  }
  const w = laserWindow();
  clearTimeout(laserHide);
  if (action === 'laser-end') {
    laserHide = setTimeout(() => w.hide(), 300);
    return;
  }
  const px = (R.clamp01(x) * 100).toFixed(2);
  const py = (R.clamp01(y) * 100).toFixed(2);
  w.webContents.executeJavaScript(`document.getElementById('d').style.left='${px}%';document.getElementById('d').style.top='${py}%'`).catch(() => {});
  if (!w.isVisible()) w.showInactive();
  laserHide = setTimeout(() => w.hide(), 3000); // HP hilang di tengah jalan: laser tidak tertinggal
}

// ---------- Hotspot: sambungkan laptop ----------
const exec = promisify(execFile);
async function joinWifi({ ssid, pass }) {
  await new Promise((r) => setTimeout(r, 4000)); // tunggu hotspot HP menyiarkan nama
  if (process.platform === 'linux') {
    const [cmd, args] = R.nmcliConnect(ssid, pass);
    await exec(cmd, args, { timeout: 40_000 });
  } else if (process.platform === 'win32') {
    const file = path.join(tmpdir(), `onelink-wifi-${randomBytes(4).toString('hex')}.xml`);
    writeFileSync(file, R.wlanProfile(ssid, pass), { mode: 0o600 });
    try {
      await exec('netsh', ['wlan', 'add', 'profile', `filename=${file}`, 'user=current'], { timeout: 15_000 });
      await exec('netsh', ['wlan', 'connect', `name=${ssid}`], { timeout: 15_000 });
    } finally {
      rmSync(file, { force: true });
    }
  } else throw new Error('Sambungkan laptop ke hotspot secara manual');
}

// ---------- Kendali laptop dari HP (laptop.js) ----------
const freshPc = PC.createFresh();

// ---------- Lanjut di perangkat lain (handoff.js) ----------
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const onlinePhones = () => OneDesk.phonesOf([...dev.devices.values()]).filter((p) => p.online);
/** Kabar ke semua HP yang tersambung, masing masing lewat satu jalur saja. "gone" yang belum sampai dikirim lagi (agentnews.js). */
const agentNews = createAgentNews({
  phones: () => onlinePhones().map((p) => ({ key: p.name, id: p.id })),
  send: (id, news) => dev.agentNews(OneDesk.pickPhone([...dev.devices.values()], id).serial, news),
});
const tellPhones = (news) => { agentNews.tell(news); };

// Diputuskan, disambungkan, atau dilupakan dari HP atau jam. Ini bukan pengguna yang menjauh, jadi kunci otomatis ditahan sampai HP tersambung lagi.
const LINK = {
  pause: async (id) => { dev.pause(id); lockState = { held: true }; },
  resume: (id) => dev.resume(id),
  // Dijalankan setelah jawabannya terkirim, karena melupakan juga menutup jalur jawaban itu
  forget: async (id) => { const serial = dev.serialById(id); lockState = { held: true }; if (serial) setTimeout(() => { api.forget(serial).catch(() => {}); }, 400); },
};
let handoffPhones = '';
// APK yang ditawarkan ke HP: yang ikut terpasang bersama app, atau hasil build terakhir saat pengembangan
const update = app.isPackaged
  ? createUpdate(path.join(process.resourcesPath, 'onelink.apk'), path.join(process.resourcesPath, 'onelink.json'))
  : createUpdate(path.join(here, '../../mobile/android/app/build/outputs/apk/release/app-release.apk'),
    path.join(here, '../../mobile/android/app/build/outputs/apk/release/output-metadata.json'));
const handoff = createHandoff({ read: async () => pickVideo(await PC.playersNow()), pause: PC.pausePlayer, tell: tellPhones });
const buds = createMove({
  bt: BT, meeting: () => PC.meeting(micBusy),
  onPhone: async (mac) => {
    const ask = Promise.all(onlinePhones().map((p) => dev.phoneBluetooth(OneDesk.pickPhone([...dev.devices.values()], p.id).serial)));
    const lists = await Promise.race([ask, new Promise((r) => { setTimeout(r, 1200, []); })]); // teleponnya sedang berdering, jangan menunggu lama
    return lists.some((l) => BT.cleanPhone(l)?.some((d) => d.mac === mac && d.connected));
  },
  options: () => ({ meeting: loadSettings().budsMeeting, back: loadSettings().budsBack }),
  // Notifikasi Electron di Linux tidak punya tombol, jadi memakai notify-send, yang menunggu sampai tombolnya ditekan atau notifikasinya hilang
  told: (name, back) => exec('notify-send', ['-a', 'Olyzano Link', '-A', 'stay=Tetap di laptop', `${name} pindah ke HP`, 'Ada telepon di HP.'], { timeout: 60_000 })
    .then(({ stdout }) => (stdout.trim() === 'stay' ? back() : undefined)).catch(() => {}),
});
// Musik dijeda sebelum headsetnya dilepas dan dilanjutkan setelah headsetnya kembali, supaya tidak tiba tiba berbunyi dari speaker laptop
const callPause = PC.createCallPause({
  pause: async () => ({ names: await PC.pausePlaying(), macs: loadSettings().budsMove ? await buds.pause() : [] }),
  play: async ({ names = [], macs = [] }) => { if (await buds.play(macs)) await PC.resume(names); },
});

// ---------- Bluetooth laptop dan HP ----------
/** Keadaan gabungan untuk halaman Sambung dan app HP. `phone`: daftar dari HP, 'noperm', atau null. */
async function btState(phone, error = null) {
  const { supported, devices } = await BT.list();
  return { supported, phonePermission: phone !== 'noperm', error, devices: BT.merge(devices, BT.cleanPhone(phone)) };
}

// Headset, mouse atau keyboard laptop hampir habis: ikut pengaturan peringatan baterai HP (nyala dan batas persennya)
const btTold = new Set();
setInterval(async () => {
  const alerts = app.isReady() ? loadSettings().batteryAlerts : null;
  if (!alerts?.enabled) return;
  for (const d of BT.lowBattery(btTold, (await BT.list()).devices, alerts.low)) {
    new Notification({ title: `Baterai ${d.name} tinggal ${d.battery}%`, body: 'Isi daya perangkat Bluetooth ini sebentar lagi.' }).show();
  }
}, 120_000).unref?.();

// ---------- Kunci otomatis (Linux) ----------
let lockState = {};
const touched = idleWatch(() => powerMonitor.getSystemIdleTime());
const lockFailed = (e) => send('sessions', { sessions: dev.sessions(), error: `Kunci otomatis: ${e.message}` });
// Jika wajah pemilik terdaftar di OneDesk, HP saja tidak cukup untuk membuka kunci
const opener = R.createOpener({
  face: () => OneDesk.readFace(), locked: dev.sessionLocked, unlock: () => dev.sessionLock(false), present: dev.trustedPresent,
  allowed: () => loadSettings().autolock && loadSettings().autounlock, busy: () => touched.busy(),
});
setInterval(() => {
  const set = loadSettings();
  if (process.platform !== 'linux' || !app.isReady()) return;
  const r = R.autolockStep(lockState, { present: dev.trustedPresent(), now: Date.now(), enabled: set.autolock, unlockEnabled: set.autounlock, busy: touched.busy() });
  lockState = r.state;
  if (r.action === 'unlock' && OneDesk.hasFace()) opener.begin();
  else if (r.action) {
    opener.stop();
    dev.sessionLock(r.action === 'lock').catch(lockFailed);
  }
  // Penjaganya melapor "disentuh" selama 20 detik pertama, jadi wajah langsung dicek begitu HP kembali
  if ((lockState.goneSince && !lockState.lockedByUs) || opener.waiting()) touched.start(); else touched.stop();
  opener.step().catch(lockFailed);
}, 2000).unref?.();
