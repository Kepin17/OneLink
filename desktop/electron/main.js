// Proses utama Electron: jendela, IPC, notifikasi sistem.
import { app, BrowserWindow, clipboard, ipcMain, Notification, shell } from 'electron';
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
    settings = { mutedApps: Array.isArray(s.mutedApps) ? s.mutedApps.filter((x) => typeof x === 'string').slice(0, 500) : [] };
  } catch {
    settings = { mutedApps: [] };
  }
  return settings;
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
  mirror: dev.mirror,
  record: dev.record,
  screenshot: dev.screenshot,
  listFiles: dev.listFiles,
  pushFiles: dev.pushFiles,
  pullFile: dev.pullFile,
  scan: dev.scan,
  getSettings: () => loadSettings(),
  setMuted,
  listApps: dev.listApps,
  appIcon: dev.appIcon,
  openApp: dev.openApp,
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
    backgroundColor: '#F5F0E6',
    title: 'oneLink',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (e) => e.preventDefault());
  if (process.env.VITE_URL) window.loadURL(process.env.VITE_URL);
  else window.loadFile(path.join(here, '../dist/index.html'));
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
    dev.watchDevices((list) => send('devices', list));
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
        clipboard.writeText(text);
        send('clipboard', { length: text.length });
      },
    });
  });
  app.on('window-all-closed', () => {
    for (const serial of dev.devices.keys()) dev.stopAll(serial);
    app.quit();
  });
}
