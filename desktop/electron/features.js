// Fitur dari HP ke laptop: peringatan baterai, screenshot otomatis, touchpad dan keyboard,
// mikrofon dan webcam. Menyatukan modul murni (health, shots, input, mic, cam) dengan Electron.
import { execFile, spawn } from 'node:child_process';
import { readFileSync, renameSync, copyFileSync, rmSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import * as H from './health.js';
import { appFolder } from './folder.js';
import * as S from './shots.js';
import { createInputDriver, inputTool, missingToolMessage, parseInput } from './input.js';
import { createLinuxMic } from './mic.js';
import { createMicDsp } from './micdsp.js';
import { createLinuxCam, LOOPBACK_SETUP } from './cam.js';
import { STREAM_KINDS } from './stream.js';
import { imageKind } from './notify.js';

const run = (cmd, args) => promisify(execFile)(cmd, args, { timeout: 8000 }).then((r) => r.stdout);

/**
 * deps: { electron: {app, BrowserWindow, Notification, clipboard, nativeImage, shell, ipcMain, session},
 *         here, send(channel, data), loadSettings(), modelOf(id), focusMain() }
 */
export function createFeatures({ electron, here, send, loadSettings, modelOf, focusMain = () => {} }) {
  const { app, BrowserWindow, Notification, clipboard, nativeImage, shell, ipcMain, session } = electron;
  const linux = process.platform === 'linux';
  const win = process.platform === 'win32';

  const state = {
    shots: { dir: null, last: null },
    input: { phone: null, tool: inputTool(process.platform, process.env), error: null },
    mic: { phone: null, ready: null, device: null, error: null, platform: process.platform },
    cam: { phone: null, virtual: null, error: null, setup: linux ? LOOPBACK_SETUP : null, platform: process.platform },
  };
  const emit = () => send('features', state);

  // ---------- Peringatan baterai ----------
  const batteryMemo = new Map();
  function onBattery(d) {
    const key = d.id ?? d.serial;
    const cfg = loadSettings().batteryAlerts;
    const r = H.batteryAlert(batteryMemo.get(key), d.battery, cfg);
    batteryMemo.set(key, r.memo);
    if (!r.alert) return;
    const msg = H.batteryMessage(r.alert, d.model ?? 'HP', d.battery.level);
    const note = new Notification({ ...msg, urgency: r.alert === 'low' ? 'critical' : 'normal' });
    note.on('click', focusMain);
    note.show();
    send('battery-alert', { kind: r.alert, level: d.battery.level, model: d.model ?? 'HP' });
  }

  // ---------- Screenshot otomatis ----------
  const shotsDir = () => appFolder(app.getPath('pictures'), ' Screenshot');
  state.shots.dir = shotsDir();
  const cleanup = () => S.cleanShots(shotsDir());
  cleanup();
  const cleanTimer = setInterval(cleanup, 3600_000);
  cleanTimer.unref?.();

  function onShot({ deviceId, tmp }) {
    let head;
    try { head = readFileSync(tmp).subarray(0, 12); } catch { head = Buffer.alloc(0); }
    const kind = imageKind(head);
    if (!kind) { rmSync(tmp, { force: true }); throw new Error('Bukan gambar'); }
    const dir = S.ensureShotsDir(shotsDir());
    const name = S.shotName(Date.now(), kind, new Set(readdirSync(dir)));
    const dest = path.join(dir, name);
    try { renameSync(tmp, dest); } catch { copyFileSync(tmp, dest); rmSync(tmp, { force: true }); }
    const img = nativeImage.createFromPath(dest);
    if (!img.isEmpty()) clipboard.writeImage(img);
    const model = modelOf(deviceId);
    const note = new Notification({ title: `Screenshot dari ${model} siap di-paste`, body: 'Sudah di clipboard. Tersimpan sementara, terhapus otomatis setelah 24 jam.', silent: true });
    note.on('click', () => shell.showItemInFolder(dest));
    note.show();
    state.shots.last = { name, path: dest, at: Date.now(), from: model };
    send('shot', state.shots.last);
    emit();
  }

  // ---------- Touchpad dan keyboard ----------
  let driver = null;
  const inputDriver = () => {
    driver ??= createInputDriver({
      platform: process.platform, env: process.env, spawn,
      onError: (message) => { state.input.error = message; emit(); },
    });
    return driver;
  };

  // ---------- Mikrofon ----------
  let linuxMic = null;
  let micDsp = createMicDsp(); // volume otomatis, buang dengung, redam derau; dibuat baru tiap sesi
  let micWindow = null;
  function micOutWindow() {
    if (micWindow && !micWindow.isDestroyed()) return micWindow;
    const part = session.fromPartition('onelink-mic');
    // Nama perangkat suara hanya terbaca jika izin media diberikan; hanya untuk jendela tersembunyi ini
    part.setPermissionCheckHandler((_wc, permission) => permission === 'media' || permission === 'speaker-selection');
    part.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media' || permission === 'speaker-selection'));
    micWindow = new BrowserWindow({
      show: false, width: 200, height: 100,
      webPreferences: { preload: path.join(here, 'mic-out-preload.cjs'), contextIsolation: true, sandbox: true, partition: 'onelink-mic', backgroundThrottling: false },
    });
    micWindow.loadFile(path.join(here, 'mic-out.html'));
    micWindow.on('closed', () => { micWindow = null; });
    return micWindow;
  }
  ipcMain.on('mic-out-status', (e, s) => {
    if (!micWindow || e.sender !== micWindow.webContents) return;
    state.mic.ready = s?.ready === true;
    state.mic.device = s?.ready ? String(s.device ?? '').slice(0, 80) : null;
    state.mic.error = s?.ready ? null : 'Pasang VB-Audio Virtual Cable, lalu nyalakan lagi mikrofon di HP.';
    emit();
  });

  async function micPacket(id, packet) {
    if (!packet) {
      state.mic.phone = null;
      await linuxMic?.stop();
      micWindow?.destroy();
      micWindow = null;
      return emit();
    }
    if (state.mic.phone !== modelOf(id)) {
      state.mic.phone = modelOf(id);
      state.mic.error = null;
      micDsp = createMicDsp();
      if (linux) {
        linuxMic ??= createLinuxMic({ run });
        linuxMic.start().then(() => { state.mic.ready = true; state.mic.device = 'Olyzano-Link-Mikrofon-HP'; emit(); },
          (e) => { state.mic.ready = false; state.mic.error = e.message; emit(); });
      } else if (win) micOutWindow();
      else { state.mic.ready = false; state.mic.error = 'Mikrofon HP baru mendukung Linux dan Windows.'; }
      emit();
    }
    const pcm = micDsp.process(packet);
    if (linux) linuxMic?.write(pcm);
    else if (micWindow && !micWindow.isDestroyed() && state.mic.ready) micWindow.webContents.send('pcm', pcm);
  }

  // ---------- Webcam ----------
  let camWindow = null;
  let linuxCam = null;
  function cameraWindow(model) {
    if (camWindow && !camWindow.isDestroyed()) return camWindow;
    camWindow = new BrowserWindow({
      width: 800, height: 470, minWidth: 320, minHeight: 200, title: `Kamera ${model} · Olyzano Link`, backgroundColor: '#1B1C1F', autoHideMenuBar: true,
      webPreferences: { preload: path.join(here, 'lan-mirror-preload.cjs'), contextIsolation: true, sandbox: true },
    });
    camWindow.loadFile(path.join(here, 'lan-mirror.html'), { hash: 'cam' });
    camWindow.on('closed', () => { camWindow = null; });
    return camWindow;
  }
  function camPacket(id, packet) {
    if (!packet) {
      state.cam.phone = null;
      linuxCam?.stop();
      if (camWindow && !camWindow.isDestroyed()) camWindow.webContents.send('status', { ended: true });
      return emit();
    }
    if (!state.cam.phone) {
      state.cam.phone = modelOf(id);
      state.cam.error = null;
      emit();
    }
    if (packet.length < 5) return;
    const w = cameraWindow(state.cam.phone);
    // Byte jenis: 4 bit bawah = jenis paket, 4 bit atas = putaran searah jarum jam (x90 derajat) supaya gambar tegak
    const kind = packet[0] & 15;
    const rot = packet[0] >> 4;
    if (!w.webContents.isLoading()) w.webContents.send('packet', { kind, rot, w: packet.readUInt16BE(1), h: packet.readUInt16BE(3), data: packet.subarray(5) });
    else if (kind === 0) w.webContents.once('did-finish-load', () => w.webContents.send('packet', { kind: 0, rot, w: 0, h: 0, data: packet.subarray(5) }));
    if (linux) {
      linuxCam ??= createLinuxCam({ spawn, onState: ({ virtual, error }) => { state.cam.virtual = virtual; state.cam.error = error; emit(); } });
      linuxCam.write(packet);
    }
  }

  // ---------- Aliran dari HP ----------

  /** Boleh membuka aliran ini? null = boleh, selain itu alasan yang ditampilkan di HP. */
  function acceptStream(id, kind) {
    if (!STREAM_KINDS.includes(kind)) return 'Jenis aliran tidak dikenal';
    if (kind === 'input') {
      if (!loadSettings().phoneInput) return 'Nyalakan dulu di laptop: Olyzano Link, Pintasan, Touchpad dari HP.';
      if (!state.input.tool) return missingToolMessage(null);
    }
    const busy = state[kind === 'input' ? 'input' : kind].phone;
    if (busy && busy !== modelOf(id)) return `Sedang dipakai ${busy}`;
    return null;
  }

  function onStream({ deviceId, kind, packet }) {
    if (kind === 'input') {
      if (!packet) {
        state.input.phone = null;
        return emit();
      }
      if (!state.input.phone) {
        state.input.phone = modelOf(deviceId);
        state.input.error = null;
        emit();
      }
      if (!loadSettings().phoneInput) return; // dimatikan di tengah jalan
      const events = parseInput(packet);
      if (events.length) inputDriver().feed(events);
    } else if (kind === 'mic') micPacket(deviceId, packet).catch(() => {});
    else if (kind === 'cam') camPacket(deviceId, packet);
  }

  return {
    onBattery,
    onShot,
    onStream,
    acceptStream,
    state: () => state,
    openShots: () => shell.openPath(S.ensureShotsDir(shotsDir())),
    showCamera: () => { if (state.cam.phone) cameraWindow(state.cam.phone).show(); },
    close() {
      clearInterval(cleanTimer);
      driver?.close();
      linuxCam?.stop();
      return linuxMic?.stop();
    },
  };
}
