// Proses utama Electron: jendela, IPC, notifikasi sistem.
import { app, BrowserWindow, clipboard, ipcMain, nativeImage, Notification, shell, nativeTheme } from 'electron';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as dev from './device.js';
import { startNotifyServer } from './notify.js';

const here = path.dirname(fileURLToPath(import.meta.url));
let window;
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
    };
  } catch {
    settings = { mutedApps: [], seamlessClipboard: false, quality: 'seimbang' };
  }
  return settings;
}
const QUALITIES = ['hemat', 'seimbang', 'tajam'];
const saveSettings = () => writeFileSync(settingsFile(), JSON.stringify(settings), { mode: 0o600 });

/** Ubah satu pengaturan yang dikenal. */
function setSetting(key, value) {
  const s = loadSettings();
  if (key === 'seamlessClipboard' && typeof value === 'boolean') s.seamlessClipboard = value;
  else if (key === 'quality' && QUALITIES.includes(value)) s.quality = value;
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
const isMuted = (n) => loadSettings().mutedApps.some((x) => x === n.pkg || x === n.app);

// Hanya fungsi di daftar ini yang bisa dipanggil antarmuka
const api = {
  state: () => ({ devices: [...dev.devices.values()], sessions: dev.sessions(), adbError: dev.adbError }),
  pair: (serial) => dev.pair(serial, (code) => send('code', code)),
  answerPairing: dev.answerPairing,
  forget: dev.forget,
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
  health: dev.health,
  connection: dev.connection,
  testConnection: dev.testConnection,
  // Ikutkan dialog dan bingkai jendela sistem ke tema yang dipilih
  setTheme: (t) => {
    if (!['system', 'light', 'dark'].includes(t)) throw new Error('Tema tidak dikenal');
    nativeTheme.themeSource = t;
  },
  screenshot: dev.screenshot,
  listFiles: dev.listFiles,
  pushFiles: dev.pushFiles,
  pullFile: dev.pullFile,
  scan: dev.scan,
  getSettings: () => loadSettings(),
  setMuted,
  setSetting,
  screenshotToClipboard: dev.screenshotToClipboard,
  listApps: dev.listApps,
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
      const rel = path.relative(path.join(app.getPath(base), 'oneLink'), String(file));
      return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
    });
    if (!ok) throw new Error('File tidak dikenal');
    return shell.openPath(file);
  },
  openFolder: (name) => {
    if (!['pictures', 'videos', 'downloads'].includes(name)) return;
    return shell.openPath(path.join(app.getPath(name), 'oneLink'));
  },
};

function createWindow() {
  window = new BrowserWindow({
    width: 980,
    height: 680,
    minWidth: 760,
    minHeight: 560,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#151413' : '#F5F0E6',
    title: 'oneLink',
    icon: path.join(here, '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // Saat jendela disembunyikan atau diperkecil, pemantauan media dan baterai dijeda supaya ringan
  for (const [ev, idle] of [['minimize', true], ['hide', true], ['restore', false], ['show', false], ['focus', false]]) {
    window.on(ev, () => dev.setIdle(idle));
  }
  window.webContents.on('will-navigate', (e) => e.preventDefault());
  if (process.env.VITE_URL) window.loadURL(process.env.VITE_URL);
  else window.loadFile(path.join(here, '../dist/index.html'));
  if (process.env.ONELINK_SMOKE) smokeCheck(window);
}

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
  calls.set(n.key, setInterval(async () => {
    if ((await dev.callState(serial).catch(() => 0)) !== 1) endCall(n.key);
  }, 1500));
  send('call', { key: n.key, serial, title: n.title, text: n.text, app: n.app });
  new Notification({ title: `Panggilan masuk: ${n.title || 'Tidak dikenal'}`, body: 'Buka oneLink untuk menolak atau membisukan' }).show();
}

if (!app.requestSingleInstanceLock()) app.quit();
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
    dev.watchAdb((error) => send('adb', error));
    dev.watchDevices((list) => {
      send('devices', list);
      syncClipboard();
    });
    dev.watchSessions((sessions, error) => send('sessions', { sessions, error }));
    startNotifyServer({
      port: dev.PORT,
      tokenFor: (id) => (dev.trustedById(id) ? dev.getToken(id) : null),
      onNotification: (n) => {
        if (n.call) return void handleCall(n);
        const muted = isMuted(n);
        send('notification', { ...n, muted });
        // App yang dibisukan tetap masuk riwayat, tapi tidak memunculkan notifikasi sistem
        if (!n.removed && !muted) new Notification({ title: n.title || n.app, body: n.text }).show();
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
    });
  });
  app.on('window-all-closed', () => {
    for (const serial of dev.devices.keys()) dev.stopAll(serial);
    app.quit();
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
    if (!/oneLink/.test(text) || !/Sambung/.test(text)) return fail(`antarmuka kosong: ${JSON.stringify(text.slice(0, 120))}`);
    console.log('SMOKE OK');
    app.exit(0);
  });
  setTimeout(() => fail('waktu habis'), 25_000);
}
