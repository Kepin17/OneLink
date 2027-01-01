// Semua yang menyentuh HP: adb, scrcpy, pencocokan kode, file, rekam.
import { execFile, spawn } from 'node:child_process';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { app, clipboard, nativeImage, safeStorage } from 'electron';
import * as A from './adb.js';
import { readExif, shellQuote } from './exif.js';
import * as C from './clipsync.js';
import { appFolder } from './folder.js';
import * as H from './health.js';
import * as R from './remote.js';
import net from 'node:net';

const run = promisify(execFile);
export const PORT = 47800;
const PKG = 'com.onelink';
const CODE_TTL = 60_000;
const here = path.dirname(fileURLToPath(import.meta.url));
const win = process.platform === 'win32';

// Utamakan scrcpy dan adb bawaan (vendor/ atau resources), lalu PATH.
function tool(name) {
  const file = win ? `${name}.exe` : name;
  const dir = app.isPackaged
    ? path.join(process.resourcesPath, 'scrcpy')
    : path.join(here, '..', 'vendor', `scrcpy-${win ? 'win' : 'linux'}`);
  const bundled = path.join(dir, file);
  return existsSync(bundled) ? bundled : file;
}

const apkPath = () =>
  app.isPackaged
    ? path.join(process.resourcesPath, 'onelink.apk')
    : path.join(here, '../../mobile/android/app/build/outputs/apk/release/app-release.apk');

async function adb(args, opts = {}) {
  const { stdout } = await run(tool('adb'), args, { maxBuffer: 64 * 1024 * 1024, timeout: 30_000, ...opts });
  return stdout;
}
const on = (serial, args, opts) => {
  // HP mode Tanpa debug tidak punya adb: fitur yang memakainya ditandai di antarmuka, ini hanya penjaga
  if (isLan(serial)) return Promise.reject(new Error('Butuh mode Debug aktif'));
  return adb(['-s', serial, ...args], opts);
};

// ---------- Mode Tanpa debug (lihat lan.js) ----------
// HP tersambung lewat WiFi biasa. Serialnya "lan:<id>", perintah dikirim lewat antrean di lan.js.
export const isLan = (serial) => typeof serial === 'string' && serial.startsWith('lan:');
let lan = null;
export const setLan = (l) => { lan = l; };
const LAN_SEEN_MS = 60_000; // HP menunggu perintah tiap <= 25 detik; lebih lama dari ini dianggap terputus
const lanFile = () => path.join(app.getPath('userData'), 'lan.json');
const readLan = () => { try { return JSON.parse(readFileSync(lanFile(), 'utf8')); } catch { return {}; } };

/** HP yang dicocokkan lewat WiFi: simpan token dan nama, lalu tampilkan. */
export function lanPaired({ phoneId, model, token }) {
  saveToken(phoneId, token);
  const all = readLan();
  all[phoneId] = { model };
  writeFileSync(lanFile(), JSON.stringify(all), { mode: 0o600 });
  lanSeen({ phoneId });
}

/** HP tepercaya menghubungi lewat WiFi: tandai siap. */
export function lanSeen({ phoneId }) {
  const known = readLan()[phoneId];
  if (!known || !getToken(phoneId)) return;
  const serial = `lan:${phoneId}`;
  let d = devices.get(serial);
  if (isPaused(phoneId)) return; // diputuskan: hanya bukti token (lanProof) atau perintah sambung yang membukanya lagi
  const fresh = !d || d.status !== 'ready';
  if (!d) devices.set(serial, (d = { serial, state: 'device', model: known.model, id: phoneId, status: 'ready', sdk: null, mode: 'lan', transport: 'lan' }));
  d.status = 'ready';
  d.seen = Date.now();
  if (fresh) {
    emit();
    refreshMedia(d).then((c) => c && emit());
  }
}

/** Baterai dan keadaan lain yang dikirim HP sendiri (mode Tanpa debug tidak bisa membaca dumpsys). */
export function lanState({ phoneId, state }) {
  const d = devices.get(`lan:${phoneId}`);
  if (!d || !state || typeof state !== 'object') return;
  const level = Number(state.battery);
  if (Number.isInteger(level) && level >= 0 && level <= 100) {
    d.battery = { level, charging: state.charging === true, full: state.charging === true && level >= 100 };
    const key = d.id;
    batteryHistory.set(key, H.pushHistory(batteryHistory.get(key) ?? [], { t: Date.now(), level }));
    batteryRead(d);
  }
  if (typeof state.sdk === 'number') d.sdk = state.sdk;
  emit();
}

/** HP WiFi yang lama tidak terdengar dianggap terputus. */
function expireLan() {
  let changed = false;
  for (const d of devices.values()) {
    if (d.transport === 'lan' && d.status === 'ready' && Date.now() - (d.seen ?? 0) > LAN_SEEN_MS) {
      d.status = 'offline';
      changed = true;
    }
  }
  if (changed) emit();
}

export const knownLan = (id) => Boolean(readLan()[id]);

export function lanForget(phoneId) {
  const all = readLan();
  delete all[phoneId];
  writeFileSync(lanFile(), JSON.stringify(all), { mode: 0o600 });
  const t = readTrust();
  delete t[phoneId];
  writeTrust(t);
  devices.delete(`lan:${phoneId}`);
  emit();
}

// ---------- Kepercayaan (token per HP) ----------

const trustFile = () => path.join(app.getPath('userData'), 'trust.json');
const readTrust = () => {
  try {
    return JSON.parse(readFileSync(trustFile(), 'utf8'));
  } catch {
    return {};
  }
};
const writeTrust = (t) => writeFileSync(trustFile(), JSON.stringify(t), { mode: 0o600 });

export function getToken(id) {
  const e = readTrust()[id];
  if (!e) return null;
  try {
    return e.enc ? safeStorage.decryptString(Buffer.from(e.token, 'base64')) : e.token;
  } catch {
    return null;
  }
}

function saveToken(id, token) {
  // ponytail: tanpa keyring Linux, token disimpan polos dengan izin 0600
  const enc = safeStorage.isEncryptionAvailable();
  const t = readTrust();
  t[id] = { ...t[id], paused: undefined, enc, token: enc ? safeStorage.encryptString(token).toString('base64') : token };
  writeTrust(t);
}

// ---------- Diputuskan dari HP atau jam ----------
// Pencocokannya tetap tersimpan. HP yang diputuskan berstatus 'paused', jadi trusted() menolak semua fitur untuknya.

const isPaused = (id) => Boolean(readTrust()[id]?.paused);
export const pausedById = (id) => isPaused(id) && [...devices.values()].some((d) => d.id === id && d.status === 'paused');
function markPaused(id, at) {
  const t = readTrust();
  if (!t[id]) return;
  if (at) t[id].paused = at; else delete t[id].paused;
  writeTrust(t);
}

export function pause(id) {
  markPaused(id, Date.now());
  for (const d of devices.values()) if (d.id === id && d.status === 'ready') { stopAll(d.serial); d.status = 'paused'; }
  emit();
}

export async function resume(id) {
  markPaused(id, null);
  for (const d of [...devices.values()].filter((x) => x.id === id && x.status === 'paused')) {
    if (d.transport === 'lan') lanSeen({ phoneId: id }); else await ready(d);
  }
  emit();
}

/** HP WiFi membuktikan tokennya. Yang masih tercatat diputuskan berarti sudah disambungkan lagi saat laptop mati. */
export function lanProof({ phoneId }) {
  const at = readTrust()[phoneId]?.paused;
  if (at && Date.now() - at > 5000) { markPaused(phoneId, null); lanSeen({ phoneId }); } // 5 detik: sisa pesan sebelum HP berhenti
}

/** Ingat alamat WiFi (ip:port) perangkat tepercaya untuk sambung ulang otomatis. */
function rememberAddress(id, address) {
  const t = readTrust();
  if (!t[id] || t[id].address === address) return;
  t[id].address = address;
  writeTrust(t);
}

// ---------- Daftar perangkat ----------

/** serial -> {serial, state, model, id, status: unauthorized|offline|verifying|new|ready|paused} */
export const devices = new Map();
let onChange = () => {};
export const watchDevices = (fn) => {
  onChange = fn;
  poll();
};
const emit = () => onChange([...devices.values()]);

// Galat adb terakhir (null jika adb berjalan), supaya antarmuka bisa memberi tahu penyebabnya
export let adbError = null;
let onAdb = () => {};
export const watchAdb = (fn) => (onAdb = fn);
function setAdbError(e) {
  const msg = !e ? null : e.code === 'ENOENT' ? 'adb tidak ditemukan. Jalankan "npm run scrcpy" atau pasang Android platform-tools.' : e.message;
  if (msg === adbError) return;
  adbError = msg;
  onAdb(msg);
}

async function broadcast(serial, action, extras = {}) {
  if (isLan(serial)) {
    if (!lan) throw new Error('Mode Tanpa debug belum menyala di laptop');
    return lan.command(serial.slice(4), action, extras);
  }
  const args = ['shell', 'am', 'broadcast', '--include-stopped-packages', '-n', `${PKG}/.PairReceiver`, '-a', `${PKG}.${action}`];
  for (const [k, v] of Object.entries(extras)) args.push('--es', k, v);
  return A.parseBroadcast(await on(serial, args));
}

/** Minta HP membuktikan bahwa ia memegang token yang sama. */
async function proves(serial, token) {
  const nonce = randomBytes(16).toString('hex');
  const reply = await broadcast(serial, 'STATUS', { nonce });
  return { reply, ok: A.sameMac(reply, `ok:${A.hmac(token, `phone:${nonce}`)}`) };
}

async function ready(d) {
  d.status = 'ready';
  // Hanya mode tcpip (port 5555, dari "Pindah ke WiFi"). Port debug nirkabel Android 11+ berubah tiap kali,
  // dan adb sudah menyambung ulang perangkat itu sendiri lewat mDNS.
  if (A.isAddress(d.serial) && d.serial.endsWith(':5555')) rememberAddress(d.id, d.serial);
  refreshBattery(d).then(emit);
  // HP mengakses server notifikasi di localhost miliknya sendiri
  await on(d.serial, ['reverse', `tcp:${PORT}`, `tcp:${PORT}`]).catch(() => {});
}

async function identify(d) {
  d.id = (await on(d.serial, ['shell', 'getprop', 'ro.serialno'])).trim();
  if (!A.isDeviceId(d.id)) d.id = d.serial;
  const sdk = Number((await on(d.serial, ['shell', 'getprop', 'ro.build.version.sdk']).catch(() => '')).trim());
  d.sdk = Number.isInteger(sdk) && sdk > 0 ? sdk : null;
  d.mode = readTrust()[d.id]?.mode ?? null;
  const token = getToken(d.id);
  if (token && (await proves(d.serial, token)).ok) { if (isPaused(d.id)) markPaused(d.id, null); await ready(d); }
  else d.status = token && isPaused(d.id) ? 'paused' : 'new';
}

let tick = 0;

// ---------- Baterai ----------

/** Riwayat baterai per HP (id), hanya di memori selama oneLink terbuka. */
const batteryHistory = new Map();

/** Dipanggil tiap kali baterai HP dibaca (untuk peringatan hampir habis atau penuh di main.js). */
let batteryHook = null;
export const onBattery = (fn) => { batteryHook = fn; };
const batteryRead = (d) => { try { batteryHook?.(d); } catch { /* peringatan tidak boleh mengganggu pembacaan */ } };

async function refreshBattery(d) {
  if (d.status !== 'ready') return;
  try {
    d.battery = A.parseBattery(await on(d.serial, ['shell', 'dumpsys', 'battery'], { timeout: 5000 }));
    if (d.battery) {
      const key = d.id ?? d.serial;
      batteryHistory.set(key, H.pushHistory(batteryHistory.get(key) ?? [], { t: Date.now(), level: d.battery.level, temp: d.battery.temp }));
      batteryRead(d);
    }
  } catch {
    // HP sibuk atau terputus: pakai nilai lama
  }
}

// ---------- Media ----------

const mediaKey = (m) => JSON.stringify(m ?? null);

/** Baca lagu yang sedang diputar dan volume media. Mengembalikan true jika berubah. */
async function refreshMedia(d) {
  if (d.status !== 'ready') return false;
  const before = mediaKey(d.media);
  try {
    // App oneLink di HP membaca MediaSession langsung (judul, putar/jeda, posisi, durasi); dumpsys sebagai cadangan
    const reply = getToken(d.id) ? await sendText(d, 'MEDIA', 'media', { pkg: d.media?.app || 'none', command: 'state' }).catch(() => '') : '';
    const session = A.parseMediaState(reply)
      ?? A.parseMediaSessions(await on(d.serial, ['shell', 'dumpsys', 'media_session'], { timeout: 5000 }));
    const volume = await readVolume(d.serial);
    d.media = session || volume ? { ...(session ?? { app: '', title: '', artist: '', playing: false }), volume } : null;
  } catch {
    // pakai nilai lama
  }
  return mediaKey(d.media) !== before;
}

/** Pemutar yang aktif di HP saat ini, dibaca ulang. Menunggu paling lama 1,5 detik. */
export async function mediaOf(id) {
  const d = readyById(id);
  if (!d) return null;
  await Promise.race([refreshMedia(d), sleep(1500)]);
  return d.media ?? null;
}

// `cmd media_session` (Android 10+) lalu `media` (versi lama)
const VOLUME_CMDS = [['cmd', 'media_session'], ['media']];
async function readVolume(serial) {
  for (const c of VOLUME_CMDS) {
    const v = A.parseVolume(await on(serial, ['shell', ...c, 'volume', '--stream', '3', '--get'], { timeout: 5000 }).catch(() => ''));
    if (v) return v;
  }
  return null;
}

const MEDIA_KEYS = { 'play-pause': A.KEY.playPause, play: A.KEY.playPause, pause: A.KEY.playPause, next: A.KEY.next, previous: A.KEY.previous };

/** Kendalikan pemutar di HP: play-pause, next, previous, atau volume (angka). */
const mediaLog = (lines) => {
  try {
    mkdirSync(logDir(), { recursive: true });
    writeFileSync(path.join(logDir(), 'media.log'), `${new Date().toISOString()}\n${lines.join('\n')}\n`);
  } catch { /* log hanya bantuan */ }
};

const mediaState = (m) => (m ? `${m.playing ? 'diputar' : 'dijeda'} · ${m.title}` : 'tidak ada');

/** Tunggu sampai pemutar berubah sesuai harapan, membaca ulang tiap 350 md, paling lama ~2 detik. */
async function waitMedia(d, done, trace) {
  for (let i = 0; i < 6; i++) {
    await sleep(350);
    await refreshMedia(d);
    if (done(d.media)) { trace.push(`  berubah: ${mediaState(d.media)}`); return true; }
  }
  trace.push(`  belum berubah: ${mediaState(d.media)}`);
  return false;
}

/**
 * Kirim perintah ke pemutar, lalu pastikan pemutarnya benar-benar berubah.
 * Urutan: (1) app oneLink lewat MediaSession app yang tampil (paling tepat),
 * (2) `cmd media_session dispatch`, (3) tombol media `input keyevent`.
 * Tombol media dari adb dikirim Android ke sesi "terakhir", yang di sebagian HP (mis. Android 17)
 * bukan app yang sedang memutar, sehingga dulu pause/next/previous tidak berpengaruh.
 */
async function mediaCommand(d, command, key, trace) {
  const before = { title: d.media?.title, playing: d.media?.playing };
  // Untuk play/pause yang diharapkan: status putar berubah. Untuk next/previous: judul berganti.
  const want = command === 'play' ? true : command === 'pause' ? false : command === 'play-pause' ? !before.playing : null;
  const done = (m) => (want === null ? (m?.title ?? '') !== (before.title ?? '') : m?.playing === want);
  const changed = () => waitMedia(d, done, trace);
  const skip = command === 'next' || command === 'previous';
  const ways = [
    ['app Olyzano Link (MediaSession)', async () => {
      const r = await sendText(d, 'MEDIA', 'media', { pkg: d.media?.app || 'none', command });
      if (r !== 'ok') throw new Error(r || 'tidak menjawab');
    }],
    ['cmd media_session dispatch', async () => {
      const out = await on(d.serial, ['shell', 'cmd', 'media_session', 'dispatch', command], { timeout: 5000 });
      if (/error|unknown|exception|no shell command/i.test(out)) throw new Error(out.trim().slice(0, 200));
    }],
    ['input keyevent', () => on(d.serial, ['shell', 'input', 'keyevent', String(key)])],
  ];
  for (const [i, [name, run]] of ways.entries()) {
    try {
      await run();
      trace.push(`${name}: terkirim`);
    } catch (e) {
      trace.push(`${name}: gagal (${String(e.message).trim().slice(0, 200)})`);
      continue;
    }
    if (await changed()) return;
    // App oneLink sudah mengirim next/previous ke pemutarnya: jangan dikirim lagi lewat cara lain,
    // karena lagu bisa terlewat dua kali. Judulnya kadang baru berganti setelah lagu berikutnya dimuat.
    if (i === 0 && skip) return;
  }
  trace.push('pemutar tidak berubah setelah semua cara');
}

export async function mediaControl(serial, command, value) {
  const d = trusted(serial);
  const trace = [`HP: ${d.model} · Android SDK ${d.sdk ?? '?'} · perintah ${command} ${value ?? ''}`];
  if (command === 'volume') {
    const max = d.media?.volume?.max ?? 15;
    const level = Math.round(Number(value));
    if (!Number.isInteger(level) || level < 0 || level > max) throw new Error('Volume tidak valid');
    const before = (await readVolume(serial))?.level ?? d.media?.volume?.level ?? 0;
    for (const c of VOLUME_CMDS) {
      const out = await on(serial, ['shell', ...c, 'volume', '--stream', '3', '--set', String(level)], { timeout: 5000 }).catch((e) => `GAGAL: ${e.message}`);
      trace.push(`${c.join(' ')} volume --set ${level}: ${String(out).trim().slice(0, 300)}`);
      if (!/error|unknown|exception|gagal|no shell command/i.test(out)) break;
    }
    // Android 17 bisa mengabaikan perubahan volume tanpa error, jadi cek hasilnya.
    // Jika tidak berubah, tekan tombol volume HP sebanyak selisihnya (tombol keras selalu diterima).
    const after = (await readVolume(serial))?.level;
    trace.push(`volume sebelum ${before}, sesudah ${after ?? '?'}, target ${level}`);
    if (after !== level) {
      const from = after ?? before;
      const steps = Math.min(Math.abs(level - from), max);
      const key = level > from ? A.KEY.volumeUp : A.KEY.volumeDown;
      for (let i = 0; i < steps; i++) await on(serial, ['shell', 'input', 'keyevent', String(key)]);
      trace.push(`tombol volume ${level > from ? 'naik' : 'turun'} x${steps}; akhir ${(await readVolume(serial))?.level ?? '?'}`);
    }
  } else if (command === 'seek') {
    const ms = Math.round(Number(value));
    if (!Number.isInteger(ms) || ms < 0) throw new Error('Posisi tidak valid');
    const r = await sendText(d, 'MEDIA', 'media', { pkg: d.media?.app || 'none', command: `seek:${ms}` }).catch(() => '');
    trace.push(`seek ${ms}: ${r || 'tidak menjawab'}`);
    if (r !== 'ok') throw new Error('Pemutar ini tidak bisa digeser dari komputer');
  } else {
    const key = MEDIA_KEYS[command];
    if (!key) throw new Error('Perintah media tidak dikenal');
    await mediaCommand(d, command, key, trace);
  }
  await refreshMedia(d);
  // Selalu kabari layar: status sudah dibaca ulang di mediaCommand, jadi refreshMedia di sini sering
  // tidak melihat perubahan lagi, dan dulu ikon putar/jeda tidak ikut berganti.
  emit();
  trace.push(`sesi media terbaca: ${d.media ? `${d.media.playing ? 'diputar' : 'dijeda'}, volume ${d.media.volume?.level ?? '?'}/${d.media.volume?.max ?? '?'}` : 'tidak ada'}`);
  mediaLog(trace);
  return d.media;
}

// ---------- Panggilan masuk ----------

export async function callState(serial) {
  trusted(serial);
  return A.parseCallState(await on(serial, ['shell', 'dumpsys', 'telephony.registry'], { timeout: 5000 }));
}

/**
 * Tolak atau bisukan panggilan yang sedang berdering.
 * Memakai tombol keras Android: tombol volume membisukan dering, ENDCALL menolak.
 * Hanya dikirim saat HP memang berdering, supaya tombol volume tidak mengubah volume biasa.
 */
export async function callAction(serial, action) {
  const d = trusted(serial);
  if (!['mute', 'reject', 'answer', 'listen', 'stop-listen', 'end'].includes(action)) throw new Error('Aksi tidak dikenal');
  if (action === 'stop-listen') return stop('call', serial);
  if (action === 'listen') return listenCall(d);
  if (action === 'end') {
    stop('call', serial);
    return void (await on(serial, ['shell', 'input', 'keyevent', String(A.KEY.endCall)]));
  }
  if ((await callState(serial)) !== 1) throw new Error('Panggilan sudah tidak berdering');
  if (action === 'answer') {
    // App oneLink mengangkat lewat TelecomManager (izin Angkat panggilan); jika belum diizinkan, tombol keras CALL
    const r = await sendText(d, 'CALL', 'call', { action: 'answer' }).catch(() => '');
    if (r === 'ok') return { via: 'app' };
    await on(serial, ['shell', 'input', 'keyevent', String(A.KEY.call)]);
    await sleep(800);
    if ((await callState(serial)) === 1) {
      throw new Error('HP tidak mau mengangkat dari komputer. Buka app Olyzano Link di HP dan izinkan Angkat panggilan.');
    }
    return { via: 'key' };
  }
  await on(serial, ['shell', 'input', 'keyevent', String(action === 'mute' ? A.KEY.volumeDown : A.KEY.endCall)]);
}

/**
 * Dengarkan suara panggilan di komputer (scrcpy, sumber voice-call, tanpa video).
 * Hanya mendengar: mikrofon yang dipakai tetap mikrofon HP, karena Android tidak mengizinkan
 * app atau adb mengirim suara ke dalam panggilan. Sebagian HP juga menolak merekam panggilan.
 */
function listenCall(d) {
  start('call', d.serial, ['--no-video', '--no-window', '--no-control', '--audio-source=voice-call', '--audio-buffer=60'], d.serial,
    { model: d.model, sdk: d.sdk, audio: 'call' });
  return { listening: true };
}

export const serialById = (id) => readyById(id)?.serial ?? null;

// ---------- Sambung ulang WiFi otomatis ----------

const reconnecting = new Set();
function reconnect(connected) {
  for (const address of A.reconnectTargets(readTrust(), connected)) {
    if (reconnecting.has(address)) continue;
    reconnecting.add(address);
    // Identitas tetap dibuktikan dengan token, jadi IP yang kini dipakai HP lain tidak akan dipercaya
    adb(['connect', address], { timeout: 5000 })
      .catch(() => {})
      .finally(() => reconnecting.delete(address));
  }
}

/** Baca `adb devices` dan perbarui daftar. Mengembalikan daftar mentah. */
async function refreshDevices() {
  const list = A.parseDevices(await adb(['devices', '-l']));
  setAdbError(null);
  let changed = false;
  expireLan();
  for (const serial of devices.keys()) {
    if (isLan(serial)) continue;
    if (!list.some((l) => l.serial === serial)) {
      devices.delete(serial);
      stopAll(serial);
      changed = true;
    }
  }
  for (const l of list) {
    let d = devices.get(l.serial);
    if (d?.state === l.state) continue;
    d = { ...l, id: null, status: l.state === 'device' ? 'verifying' : l.state };
    devices.set(l.serial, d);
    changed = true;
    if (l.state === 'device') {
      identify(d).catch(() => (d.status = 'new')).finally(emit);
    }
  }
  if (changed) emit();
  return list;
}

// Saat jendela diperkecil atau disembunyikan: daftar perangkat dicek lebih jarang,
// media tidak dibaca, baterai dibaca tiap menit (untuk peringatan hampir habis atau penuh).
let idle = false;
export const setIdle = (v) => {
  const wake = idle && !v;
  idle = v === true;
  if (wake) Promise.all([...devices.values()].flatMap((d) => [refreshBattery(d), refreshMedia(d)])).then(emit);
};

async function poll() {
  try {
    const list = await refreshDevices();
    tick++;
    if (!idle) {
      if (tick % 15 === 0) Promise.all([...devices.values()].map(refreshBattery)).then(emit); // tiap 30 detik
      if (tick % 3 === 0) Promise.all([...devices.values()].map(refreshMedia)).then((c) => c.some(Boolean) && emit()); // tiap 6 detik
    } else if (tick % 12 === 0) Promise.all([...devices.values()].map(refreshBattery)).then(emit); // tiap menit
    if (tick % 5 === 0) reconnect(list.map((l) => l.serial)); // tiap 10 detik
  } catch (e) {
    if (adbError === null) console.error('adb:', e.message);
    setAdbError(e);
  }
  setTimeout(poll, idle ? 5000 : 2000);
}

/** Gerbang keamanan: semua fitur lewat sini. */
function trusted(serial) {
  const d = devices.get(serial);
  if (d?.status !== 'ready') throw new Error('Perangkat belum dicocokkan');
  return d;
}

export const trustedById = (id) => [...devices.values()].some((d) => d.id === id && d.status === 'ready');
const readyById = (id) => [...devices.values()].find((d) => d.id === id && d.status === 'ready');

// ---------- Pencocokan kode ----------

let pairing = null; // {serial, desktopAnswer}

export function answerPairing(match) {
  if (pairing) pairing.desktopAnswer = match === true;
}

/** Tampilkan kode yang sama di dua layar, lalu tunggu "Cocok" dari keduanya. */
export async function pair(serial, show) {
  const d = devices.get(serial);
  if (!d || !['new', 'ready'].includes(d.status) || pairing) throw new Error('Perangkat belum siap dicocokkan');
  const session = (pairing = { serial, desktopAnswer: null });
  try {
    const installed = A.hasPackage(await on(serial, ['shell', 'pm', 'list', 'packages', PKG]), PKG);
    if (!installed) {
      if (!existsSync(apkPath())) throw new Error('APK Olyzano Link belum dibangun (lihat README)');
      await on(serial, ['install', apkPath()], { timeout: 120_000 });
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const token = randomBytes(32).toString('hex');
    await broadcast(serial, 'PAIR', { code, token, id: d.id });
    await on(serial, ['shell', 'am', 'start', '-n', `${PKG}/.MainActivity`]);
    show(code, Date.now() + CODE_TTL);

    const deadline = Date.now() + CODE_TTL;
    let phoneOk = false;
    while (Date.now() < deadline) {
      if (session.desktopAnswer === false) throw new Error('Dibatalkan: kode tidak cocok');
      if (!phoneOk) {
        const r = await proves(serial, token);
        if (r.reply === 'rejected') throw new Error('Ditolak di HP: kode tidak cocok');
        phoneOk = r.ok;
      }
      if (phoneOk && session.desktopAnswer) {
        saveToken(d.id, token);
        await ready(d);
        emit();
        return;
      }
      await new Promise((r) => setTimeout(r, 700));
    }
    throw new Error('Waktu habis, silakan ulangi');
  } catch (e) {
    await broadcast(serial, 'FORGET').catch(() => {});
    throw e;
  } finally {
    pairing = null;
  }
}

export async function forget(serial) {
  const d = devices.get(serial);
  if (!['ready', 'paused'].includes(d?.status)) throw new Error('Perangkat belum dicocokkan');
  const t = readTrust();
  delete t[d.id];
  writeTrust(t);
  stopAll(serial);
  clearThumbs(); // cache pratinjau dihapus saat perangkat dilupakan
  icons.clear();
  rmSync(iconDir(), { recursive: true, force: true });
  smsCache.delete(serial);
  await broadcast(serial, 'FORGET').catch(() => {});
  if (isLan(serial)) return lanForget(d.id);
  await on(serial, ['reverse', '--remove', `tcp:${PORT}`]).catch(() => {});
  d.status = 'new';
  emit();
}

// ---------- WiFi ----------

async function connect(address) {
  const out = await adb(['connect', address]);
  if (!/connected to/.test(out)) throw new Error(out.trim() || 'Gagal tersambung');
}

export async function wifiPair(address, code, connectAddress) {
  if (!A.isAddress(address) || !A.isPairCode(code)) throw new Error('Alamat atau kode tidak valid');
  if (connectAddress && !A.isAddress(connectAddress)) throw new Error('Alamat sambung tidak valid');
  const out = await adb(['pair', address, code]);
  if (!/Successfully paired/.test(out)) throw new Error(out.trim() || 'Pairing gagal');
  // Tanpa alamat sambung, adb biasanya menyambung sendiri lewat mDNS
  if (connectAddress) await connect(connectAddress);
}

export const wifiConnect = async (address) => {
  if (!A.isAddress(address)) throw new Error('Format alamat: 192.168.1.5:5555');
  await connect(address);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isWifiSerial = A.isWifiSerial;

/** IP WiFi HP: dari wlan0, atau dari status WiFi jika antarmukanya bernama lain. */
async function phoneIp(serial) {
  const fromIp = A.parseIp(await on(serial, ['shell', 'ip', '-f', 'inet', 'addr', 'show', 'wlan0']).catch(() => ''));
  if (fromIp) return fromIp;
  return H.parseWifi(await on(serial, ['shell', 'cmd', 'wifi', 'status'], { timeout: 6000 }).catch(() => ''))?.ip ?? null;
}

/** Sambung ke ip:port, ulangi sampai adbd di HP siap (setelah `adb tcpip` ia butuh beberapa detik). */
async function connectRetry(address, tries = 12) {
  for (let i = 0; i < tries; i++) {
    const out = await adb(['connect', address], { timeout: 5000 }).catch((e) => e.message);
    if (/connected to|already connected/.test(out) && !/cannot|failed|refused/i.test(out)) return;
    await sleep(1000);
  }
  throw new Error('HP tidak menjawab lewat WiFi. Pastikan HP dan komputer di WiFi yang sama.');
}

/**
 * Ganti mode koneksi HP (lihat A.CONN_MODES) tanpa memutusnya.
 * Kabel ke WiFi butuh `adb tcpip 5555` sekali; itu memulai ulang adb di HP sehingga jalur kabel hilang
 * sekitar 2 detik lalu kembali sendiri. Jika port 5555 sudah aktif, langkah itu dilewati.
 * Dulu tombol "Pindah ke WiFi" menyambung hanya 2,5 detik setelah tcpip, sering sebelum HP siap, jadi gagal.
 */
export async function setConnectionMode(serial, mode) {
  const d = trusted(serial);
  if (!A.CONN_MODES.includes(mode)) throw new Error('Mode koneksi tidak dikenal');
  const same = [...devices.values()].filter((x) => x.id === d.id && x.status === 'ready');
  const usb = same.find((x) => !isWifiSerial(x.serial));
  const wifi = same.find((x) => isWifiSerial(x.serial));
  let restarted = false;

  if (mode === 'kabel') {
    if (!usb) throw new Error('Colok kabel USB dulu, lalu pilih Kabel.');
  } else if (mode === 'turbo' && !(usb && wifi)) {
    throw new Error('Turbo butuh kabel dan WiFi tersambung bersamaan.');
  } else if (!wifi) {
    if (!usb) throw new Error('Colok kabel sekali untuk menyalakan WiFi di HP.');
    const ip = await phoneIp(usb.serial);
    if (!ip) throw new Error('HP belum tersambung ke WiFi');
    const port = (await on(usb.serial, ['shell', 'getprop', 'service.adb.tcp.port']).catch(() => '')).trim();
    if (port !== '5555') {
      await on(usb.serial, ['tcpip', '5555']);
      restarted = true;
      await sleep(1500);
    }
    await connectRetry(`${ip}:5555`);
    rememberAddress(d.id, `${ip}:5555`);
  }

  const t = readTrust();
  if (t[d.id]) {
    t[d.id].mode = mode;
    writeTrust(t);
  }
  for (const x of devices.values()) if (x.id === d.id) x.mode = mode;
  // Mode Kabel: putus jalur WiFi setelah mode tersimpan, supaya tidak disambung ulang otomatis
  if (mode === 'kabel') {
    for (const x of same) if (A.isAddress(x.serial)) await adb(['disconnect', x.serial]).catch(() => {});
  }
  emit();
  return { mode, restarted };
}

/** Lama: tetap ada untuk pemanggil lama, sekarang sama dengan memilih mode Turbo. */
export const usbToWifi = (serial) => setConnectionMode(serial, 'wifi');

// ---------- Mirror dan rekam ----------

// mirror dan record dikunci per serial; apps per `${serial}|${paket}` (satu jendela per app)
const running = { mirror: new Map(), record: new Map(), apps: new Map(), call: new Map() };
let onSession = () => {};
export const watchSessions = (fn) => (onSession = fn);
export const sessions = () => ({ mirror: [...running.mirror.keys()], record: [...running.record.keys()], apps: [...running.apps.keys()], call: [...running.call.keys()] });

const logDir = () => path.join(app.getPath('userData'), 'logs');
const logFile = (kind) => path.join(logDir(), `scrcpy-${kind}.log`);
const LOG_MAX = 200_000;

/**
 * Jalankan scrcpy. stdout dan stderr dicatat: pesan server dari HP (mis. suara gagal)
 * keluar di stdout, jadi keduanya perlu dibaca. Log sesi terakhir tiap jenis disimpan di
 * <userData>/logs/scrcpy-<jenis>.log agar bisa disalin pengguna lewat tombol Salin log.
 */
function start(kind, key, args, serial = key, meta = {}) {
  if (running[kind].has(key)) return;
  const full = ['--serial', serial, ...args];
  const child = spawn(tool('scrcpy'), full, {
    // SDL_APP_ID: jendela mirror dikelompokkan dengan oneLink di dock, jadi ikonnya sama dan tidak jadi ikon kosong
    env: { ...process.env, ADB: tool('adb'), SDL_APP_ID: 'onelink' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let tail = '';
  let all = `Olyzano Link ${app.getVersion?.() ?? ''} · ${process.platform} ${os.release()} · ${new Date().toISOString()}\n`
    + `HP: ${meta.model ?? '?'} · Android SDK ${meta.sdk ?? '?'}\n`
    + `scrcpy ${full.join(' ')}\n\n`;
  let warned = false;
  const save = () => {
    try {
      mkdirSync(logDir(), { recursive: true });
      writeFileSync(logFile(kind), all);
    } catch { /* log hanya bantuan */ }
  };
  const take = (b) => {
    const t = String(b);
    tail = (tail + t).slice(-600);
    if (all.length < LOG_MAX) all += t;
    if (!warned) {
      const problem = A.audioProblem(all);
      if (problem) {
        warned = true;
        save();
        onSession(sessions(), problem);
      }
    }
  };
  child.stdout.on('data', take);
  child.stderr.on('data', take);
  const done = (error, code) => {
    save();
    if (running[kind].get(key) !== child) return;
    running[kind].delete(key);
    // Terputus mendadak: sambung ulang otomatis (maks 3 kali, jeda 3 dtk). Tutup jendela atau tombol Berhenti = kode 0, tidak diulang.
    if (code === A.SCRCPY_DISCONNECTED && meta.retry && (meta.tries ?? 0) < 3) {
      onSession(sessions(), 'Sambungan putus, mencoba menyambung ulang...');
      setTimeout(() => meta.retry((meta.tries ?? 0) + 1), 3000);
      return;
    }
    onSession(sessions(), error);
  };
  child.on('error', () => done('scrcpy tidak ditemukan (lihat README)'));
  child.on('exit', (code) => done(code ? (tail.split('\n').filter((l) => /ERROR/.test(l)).pop() ?? tail).trim() : null, code));
  running[kind].set(key, child);
  save();
  onSession(sessions(), null);
  // --turn-screen-off: server HP menulis "Device display turned off" jika berhasil.
  // Sebagian HP (mis. Android baru) menolak diam-diam; beri tahu daripada pura-pura jalan.
  if (meta.screenOff) {
    setTimeout(() => {
      if (running[kind].get(key) !== child || A.screenTurnedOff(all)) return;
      all += '\n[Olyzano Link] Layar HP tidak dilaporkan mati 8 detik setelah mirroring mulai.\n';
      save();
      onSession(sessions(), 'HP menolak mematikan layarnya, jadi mirroring jalan dengan layar HP menyala. Tekan Salin log di halaman Layar dan kirim lognya.');
    }, 8000);
  }
}

/** Isi log scrcpy terakhir (mirror, record atau apps), atau '' jika belum ada. */
export function lastLog(kind = 'mirror') {
  if (!['mirror', 'record', 'apps', 'call'].includes(kind)) throw new Error('Jenis log tidak dikenal');
  try { return readFileSync(logFile(kind), 'utf8'); } catch { return ''; }
}

/** Salin semua log terakhir (mirroring, jendela app, rekam, kontrol media) ke clipboard, untuk dikirim ke pengembang. */
export function copyLog() {
  const parts = ['mirror', 'apps', 'record', 'call'].map((k) => [k, lastLog(k)]).filter(([, t]) => t);
  const media = (() => { try { return readFileSync(path.join(logDir(), 'media.log'), 'utf8'); } catch { return ''; } })();
  if (media) parts.push(['media', media]);
  if (!parts.length) throw new Error('Belum ada log. Mulai mirroring dulu.');
  clipboard.writeText(parts.map(([k, t]) => `===== ${k} =====\n${t.trim()}`).join('\n\n'));
  return true;
}

/** Apakah suara HP sedang dipakai sesi lain (rekam atau jendela app)? Suara output HP hanya bisa direkam satu sesi. */
const audioBusy = (serial, except) => (except !== 'record' && running.record.has(serial))
  || (except !== 'mirror' && running.mirror.has(serial))
  || (except !== 'apps' && [...running.apps.keys()].some((k) => k.startsWith(`${serial}|`)));

const stop = (kind, key) => running[kind].get(key)?.kill('SIGINT');
export const stopAll = (serial) => {
  stop('mirror', serial);
  stop('record', serial);
  stop('call', serial);
  stopClipWatch(serial);
  for (const key of running.apps.keys()) if (key.startsWith(`${serial}|`)) stop('apps', key);
};

/**
 * Mulai mirroring. `audio` adalah salah satu A.AUDIO_MODES; berlaku saat mirroring dimulai.
 * `screenOff`: layar HP dimatikan selama mirroring (hemat baterai); tekan tombol power HP untuk menyalakannya.
 */
export async function mirror(serial, audio = 'desktop', screenOff = false, quality = 'seimbang', seamless = false, tries = 0) {
  const d = trusted(serial);
  if (!A.AUDIO_MODES.includes(audio)) throw new Error('Mode suara tidak dikenal');
  if (running.mirror.has(serial)) return;
  // Android 11 hanya mengizinkan rekam suara jika dimulai saat layar menyala dan terbuka.
  if (audio !== 'off' && d.sdk === 30) await on(serial, ['shell', 'input', 'keyevent', 'KEYCODE_WAKEUP']).catch(() => {});
  // Suara HP hanya bisa direkam satu sesi; jika rekaman atau jendela app sedang memakainya, beri tahu.
  const busy = audio !== 'off' && audioBusy(serial, 'mirror');
  start('mirror', serial, ['--window-title', `${d.model} · Olyzano Link`, ...A.qualityArgs(quality), ...A.transportArgs(serial), ...A.audioArgs(audio, d.sdk), ...A.screenArgs(screenOff === true), ...A.clipboardArgs(seamless)],
    serial, { model: d.model, sdk: d.sdk, audio, screenOff: screenOff === true, tries,
      retry: (n) => mirror(serial, audio, screenOff, quality, seamless, n).catch((e) => onSession(sessions(), e.message)) });
  if (busy) onSession(sessions(), 'Suara HP sedang dipakai rekaman layar atau jendela app, jadi mirroring ini bisa tanpa suara. Tutup yang lain, lalu mulai mirroring lagi.');
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, '').slice(0, 17);
const outDir = (base) => {
  const dir = appFolder(app.getPath(base));
  mkdirSync(dir, { recursive: true });
  return dir;
};

export function record(serial, on_, audio = 'desktop') {
  const d = trusted(serial);
  if (!A.AUDIO_MODES.includes(audio)) throw new Error('Mode suara tidak dikenal');
  if (!on_) return stop('record', serial);
  // mkv tetap bisa diputar walau proses dimatikan paksa (penting di Windows)
  const file = path.join(outDir('videos'), `rekam_${stamp()}.mkv`);
  // Mode 'desktop' mematikan suara di HP selama merekam; 'both' tetap membunyikannya (Android 13+)
  start('record', serial, ['--no-window', '--no-playback', '--no-control', ...A.audioArgs(audio, d.sdk), '--record', file], serial, { model: d.model, sdk: d.sdk, audio });
  return file;
}

export async function screenshot(serial) {
  trusted(serial);
  const png = await on(serial, ['exec-out', 'screencap', '-p'], { encoding: 'buffer' });
  const file = path.join(outDir('pictures'), `layar_${stamp()}.png`);
  writeFileSync(file, png);
  return file;
}

// ---------- File ----------

const REMOTE = '/sdcard/Download';

/**
 * Daftar file beserta waktu dan ukuran. Nama file datang dari glob `find` di HP,
 * bukan dari argumen kita, jadi tidak ada nama yang diinjeksikan ke shell.
 */
async function statDir(serial, dir) {
  const out = await on(serial, ['shell', 'find', `${dir}/`, '-maxdepth', '1', '-type', 'f', '-exec', 'stat', '-c', '%Y:%s:%n', '{}', '+'], { timeout: 60_000 })
    .catch((e) => e.stdout ?? ''); // folder tidak ada atau sebagian file tak terbaca
  return A.parseStat(String(out));
}

export async function listFiles(serial) {
  trusted(serial);
  return statDir(serial, REMOTE);
}

// File laptop -> HP pada mode Tanpa debug: HP mengambilnya lewat WiFi (lan.js /lan/fetch)
const lanOutbox = new Map(); // id -> path
export const lanFetch = (id) => {
  const p = lanOutbox.get(id);
  return p ? readFileSync(p) : null;
};
const LAN_FILE_MAX = 100 * 1024 * 1024;

export async function pushFiles(serial, paths) {
  trusted(serial);
  if (isLan(serial)) {
    for (const p of paths) {
      if (typeof p !== 'string' || !path.isAbsolute(p)) throw new Error('File tidak valid');
      if (statSync(p).size > LAN_FILE_MAX) throw new Error(`${path.basename(p)} lebih dari 100 MB; lewat WiFi tanpa debug dibatasi 100 MB per file`);
      const id = randomBytes(12).toString('hex');
      lanOutbox.set(id, p);
      try {
        const r = await lan.command(serial.slice(4), 'FILE_FETCH', { id, name: path.basename(p) }, 180_000);
        if (r !== 'ok') throw new Error(`HP tidak bisa menyimpan ${path.basename(p)}`);
      } finally {
        lanOutbox.delete(id);
      }
    }
    return;
  }
  for (const p of paths) {
    if (typeof p !== 'string' || !path.isAbsolute(p)) throw new Error('File tidak valid');
    await on(serial, ['push', p, `${REMOTE}/`], { timeout: 0 });
  }
  // Kabari app oneLink di HP: notifikasi "File dari laptop" dan daftar File masuk (nama saja, ber-HMAC)
  const d = trusted(serial);
  const names = paths.map((p) => path.basename(p)).join('\n').slice(0, 3000);
  if (getToken(d.id)) await sendText(d, 'FILE_IN', 'filein', { names }).catch(() => '');
}

export async function pullFile(serial, name) {
  trusted(serial);
  if (!A.isFileName(name)) throw new Error('Nama file tidak valid');
  let dest = path.join(outDir('downloads'), name);
  if (existsSync(dest)) dest = path.join(outDir('downloads'), `${stamp()}_${name}`);
  await on(serial, ['pull', `${REMOTE}/${name}`, dest], { timeout: 0 });
  return dest;
}

// ---------- Balas notifikasi dan clipboard ----------

/** Kirim teks bebas ke HP. MAC memastikan hanya desktop pemegang token yang bisa, bukan program adb lain. */
async function sendText(d, action, purpose, fields) {
  const token = getToken(d.id);
  if (!token) throw new Error('Perangkat belum dicocokkan');
  const extras = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, A.b64(v)]));
  extras.mac = A.hmac(token, [purpose, ...Object.values(extras)].join(':'));
  return broadcast(d.serial, action, extras);
}

/** Kabar dari Agent OneDesk untuk HP: {kind: ask|done|gone, id, chat, title, what, text, easy}. */
export const agentNews = (serial, news) => sendText(trusted(serial), 'AGENT', 'agent', { json: JSON.stringify(news) });

const REPLY_ERRORS = {
  gone: 'Notifikasi sudah tidak ada atau tidak bisa dibalas lagi',
  denied: 'HP menolak: perangkat perlu dicocokkan ulang',
  '': 'App Olyzano Link di HP tidak menjawab',
};

export async function replyNotification(id, key, text) {
  const d = readyById(id);
  if (!d) throw new Error('HP pengirim notifikasi tidak tersambung');
  if (typeof key !== 'string' || !key || typeof text !== 'string' || !text.trim()) throw new Error('Balasan kosong');
  if (text.length > A.MAX_SHARED_TEXT) throw new Error('Balasan terlalu panjang');
  const r = await sendText(d, 'REPLY', 'reply', { key, text });
  if (r !== 'ok') throw new Error(REPLY_ERRORS[r] ?? `Gagal membalas: ${r}`);
}

// ---------- Gambar clipboard komputer -> HP ----------
// Broadcast terlalu kecil untuk gambar, jadi desktop hanya mengirim id acak sekali pakai dan sidik SHA-256
// (ber-HMAC token). App oneLink lalu mengambil gambarnya lewat 127.0.0.1 (adb reverse), mencocokkan sidiknya,
// dan menaruhnya di clipboard HP sebagai URI konten. Menulis clipboard dari latar diizinkan Android.
const pendingImages = new Map(); // id -> { data, expires }

/** Dipakai server lokal: serahkan gambar sekali saja, lalu lupakan. */
export function takeImage(id) {
  const p = pendingImages.get(id);
  pendingImages.delete(id);
  return p && p.expires > Date.now() ? p.data : null;
}

/** Kirim gambar (PNG) ke clipboard HP. Tanpa argumen: gambar di clipboard komputer. */
export async function sendImageToPhone(serial, png) {
  const d = trusted(serial);
  const data = png ?? (clipboard.readImage().isEmpty() ? null : clipboard.readImage().toPNG());
  if (!data?.length) throw new Error('Clipboard komputer tidak berisi gambar');
  if (data.length > 25 * 1024 * 1024) throw new Error('Gambar terlalu besar (maks 25 MB)');
  const id = randomBytes(16).toString('hex');
  pendingImages.set(id, { data, expires: Date.now() + 60_000 });
  setTimeout(() => pendingImages.delete(id), 61_000);
  const sha = createHash('sha256').update(data).digest('hex');
  const r = await sendText(d, 'IMAGE', 'image', { id, sha });
  if (r !== 'ok') {
    pendingImages.delete(id);
    throw new Error(r === 'denied' ? REPLY_ERRORS.denied
      : r === 'failed' ? 'App Olyzano Link di HP gagal mengambil gambarnya'
        : 'App Olyzano Link di HP belum mendukung gambar. Pasang versi terbaru app Olyzano Link di HP.');
  }
}

/** Salin isi clipboard komputer ke clipboard HP. */
export async function sendClipboard(serial, given) {
  const d = trusted(serial);
  const text = typeof given === 'string' ? given : clipboard.readText();
  if (!text) throw new Error('Clipboard komputer kosong');
  if (text.length > A.MAX_SHARED_TEXT) throw new Error(`Clipboard terlalu panjang (maks ${A.MAX_SHARED_TEXT} karakter)`);
  const r = await sendText(d, 'CLIP', 'clip', { text });
  if (r !== 'ok') throw new Error(r === 'denied' ? REPLY_ERRORS.denied : 'App Olyzano Link di HP tidak menjawab');
}

// ---------- Galeri ----------

const albumPath = (album) => {
  const a = A.ALBUMS[album];
  if (!a) throw new Error('Album tidak dikenal');
  return a.path;
};

export const albums = () => Object.entries(A.ALBUMS).map(([id, a]) => ({ id, label: a.label }));

/** Semua media di album, terbaru dulu. Folder yang tidak ada dianggap kosong. */
export async function listGallery(serial, album) {
  trusted(serial);
  const files = await statDir(serial, albumPath(album));
  return files
    .filter((f) => !f.name.startsWith('.') && A.isMedia(f.name))
    .slice(0, 5000)
    .map((f) => ({ ...f, preview: A.canPreview(f.name) }));
}

// Pratinjau: memori (LRU) -> cache disk -> thumbnail EXIF (128 KB pertama) -> tarik file utuh.
const thumbs = new Map(); // kunci -> {url, rotate}
const THUMB_MEMORY = 600;
const THUMB_DISK = 3000;
const thumbDir = () => path.join(app.getPath('userData'), 'thumbs');
const thumbKey = (d, album, name, size, mtime) =>
  createHash('sha1').update(`${d.id}|${album}|${name}|${size}|${mtime}`).digest('hex');

function remember(key, value) {
  thumbs.delete(key);
  thumbs.set(key, value);
  if (thumbs.size > THUMB_MEMORY) thumbs.delete(thumbs.keys().next().value);
  return value;
}

function fromDisk(key) {
  for (const rotate of [0, 90, 180, 270]) {
    const file = path.join(thumbDir(), `${key}.r${rotate}.jpg`);
    if (existsSync(file)) return { url: `data:image/jpeg;base64,${readFileSync(file).toString('base64')}`, rotate };
  }
  return null;
}

let pruned = false;
function toDisk(key, jpeg, rotate) {
  const dir = thumbDir();
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `${key}.r${rotate}.jpg`), jpeg, { mode: 0o600 });
  if (pruned) return;
  pruned = true;
  // Sekali per sesi: buang yang paling lama jika cache melebihi batas
  const files = readdirSync(dir).map((f) => ({ f, t: statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => a.t - b.t);
  for (const { f } of files.slice(0, Math.max(0, files.length - THUMB_DISK))) rmSync(path.join(dir, f), { force: true });
}

export const clearThumbs = () => {
  thumbs.clear();
  rmSync(thumbDir(), { recursive: true, force: true });
};

const encodeThumb = (img, width) => {
  const small = img.getSize().width > width ? img.resize({ width, quality: 'good' }) : img;
  return small.toJPEG(78);
};

/**
 * Pratinjau kecil sebagai {url, rotate}. `rotate` (derajat) dipakai antarmuka untuk memutar
 * gambar sesuai orientasi EXIF. Nama file hanya masuk ke shell HP dalam kutip tunggal yang aman.
 */
export async function galleryThumb(serial, album, name, size = 0, mtime = 0) {
  const d = trusted(serial);
  if (!A.isFileName(name) || !A.canPreview(name)) throw new Error('Nama file tidak valid');
  const key = thumbKey(d, album, name, Number(size) || 0, Number(mtime) || 0);
  if (thumbs.has(key)) return remember(key, thumbs.get(key));
  const cached = fromDisk(key);
  if (cached) return remember(key, cached);

  const remote = `${albumPath(album)}/${name}`;
  let rotate = 0;
  // 1) Thumbnail bawaan JPEG: cukup 128 KB pertama, jauh lebih cepat dari menarik foto utuh
  if (/\.jpe?g$/i.test(name)) {
    const head = await on(serial, ['exec-out', `head -c 131072 ${shellQuote(remote)}`], { encoding: 'buffer', timeout: 15_000 }).catch(() => null);
    const exif = head && readExif(head);
    if (exif) rotate = exif.rotate;
    if (exif?.thumbnail) {
      const img = nativeImage.createFromBuffer(exif.thumbnail);
      if (!img.isEmpty() && img.getSize().width >= 120) {
        const jpeg = encodeThumb(img, 320);
        toDisk(key, jpeg, rotate);
        return remember(key, { url: `data:image/jpeg;base64,${jpeg.toString('base64')}`, rotate });
      }
    }
  }
  // 2) Tarik file utuh lewat `adb pull` (tanpa shell), lalu perkecil
  const dir = mkdtempSync(path.join(os.tmpdir(), 'onelink-'));
  try {
    const local = path.join(dir, 'img');
    await on(serial, ['pull', remote, local], { timeout: 60_000 });
    if (!rotate && /\.jpe?g$/i.test(name)) rotate = readExif(readFileSync(local).subarray(0, 131072))?.rotate ?? 0;
    const img = nativeImage.createFromPath(local);
    if (img.isEmpty()) throw new Error('Gambar tidak bisa dibaca');
    const jpeg = encodeThumb(img, 320);
    toDisk(key, jpeg, rotate);
    return remember(key, { url: `data:image/jpeg;base64,${jpeg.toString('base64')}`, rotate });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Gambar besar untuk penampil (lebar maks 1600), tidak disimpan ke disk. */
export async function galleryPreview(serial, album, name) {
  trusted(serial);
  if (!A.isFileName(name) || !A.canPreview(name)) throw new Error('Nama file tidak valid');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'onelink-'));
  try {
    const local = path.join(dir, 'img');
    await on(serial, ['pull', `${albumPath(album)}/${name}`, local], { timeout: 120_000 });
    const rotate = /\.jpe?g$/i.test(name) ? readExif(readFileSync(local).subarray(0, 131072))?.rotate ?? 0 : 0;
    const img = nativeImage.createFromPath(local);
    if (img.isEmpty()) throw new Error('Gambar tidak bisa dibaca');
    const jpeg = encodeThumb(img, 1600);
    return { url: `data:image/jpeg;base64,${jpeg.toString('base64')}`, rotate };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Simpan file asli ke folder Gambar, lihat folder.js. */
export async function saveMedia(serial, album, name) {
  trusted(serial);
  if (!A.isFileName(name)) throw new Error('Nama file tidak valid');
  let dest = path.join(outDir('pictures'), name);
  if (existsSync(dest)) dest = path.join(outDir('pictures'), `${stamp()}_${name}`);
  await on(serial, ['pull', `${albumPath(album)}/${name}`, dest], { timeout: 0 });
  return dest;
}

// ---------- SMS ----------

const SMS_ERRORS = {
  noperm: 'Izinkan akses SMS di app Olyzano Link pada HP (tombol Izinkan SMS)',
  denied: 'HP menolak: perangkat perlu dicocokkan ulang',
  invalid: 'Nomor atau pesan tidak valid',
  '': 'App Olyzano Link di HP tidak menjawab',
};

const SMS_PAGE = 200; // sama dengan LIMIT di Sms.kt
const smsCache = new Map(); // serial -> {byId, more}, hanya di memori

/**
 * Ambil SMS dari HP dan kelompokkan per percakapan.
 * mode: 'reset' mulai dari awal, 'refresh' tambah yang terbaru, 'older' halaman berikutnya.
 */
export async function smsList(serial, mode = 'reset') {
  const d = trusted(serial);
  let cache = mode === 'reset' ? null : smsCache.get(serial);
  const older = mode === 'older' && cache;
  const before = older ? Math.min(...[...cache.byId.values()].map((m) => m.date)) : 0;
  const r = await sendText(d, 'SMS_LIST', 'sms-list', { nonce: randomBytes(8).toString('hex'), before: String(before) });
  if (!r.startsWith('ok:')) throw new Error(SMS_ERRORS[r] ?? `Gagal membaca SMS: ${r}`);
  let list;
  try {
    list = JSON.parse(Buffer.from(r.slice(3), 'base64').toString('utf8'));
  } catch {
    throw new Error('Data SMS dari HP rusak');
  }
  if (!Array.isArray(list)) list = [];
  const first = !cache;
  if (first) cache = { byId: new Map(), more: false };
  const size = cache.byId.size;
  for (const m of list) if (m) cache.byId.set(m.id, m);
  // Halaman penuh berarti mungkin masih ada yang lebih lama
  if (first || older) cache.more = list.length >= SMS_PAGE && cache.byId.size > size;
  smsCache.set(serial, cache);
  return { threads: A.groupSms([...cache.byId.values()]), more: cache.more };
}

/** Kirim SMS dari nomor HP. Bisa dikenai tarif operator. */
export async function smsSend(serial, to, text) {
  const d = trusted(serial);
  if (!A.isPhoneNumber(to)) throw new Error('Nomor tujuan tidak valid');
  if (typeof text !== 'string' || !text.trim()) throw new Error('Pesan kosong');
  if (text.length > A.MAX_SMS) throw new Error(`Pesan terlalu panjang (maks ${A.MAX_SMS} karakter)`);
  const r = await sendText(d, 'SMS_SEND', 'sms-send', { to: to.trim(), text });
  if (r !== 'ok') throw new Error(SMS_ERRORS[r] ?? `Gagal mengirim SMS: ${r}`);
}

// ---------- Cari HP ----------

/** Bunyikan HP keras (suara alarm, tetap terdengar di mode senyap) atau hentikan. */
export async function ring(serial, start) {
  const d = trusted(serial);
  const r = await sendText(d, start ? 'RING' : 'RING_STOP', start ? 'ring' : 'ring-stop', { nonce: randomBytes(8).toString('hex') });
  if (r !== 'ok') throw new Error(r === 'denied' ? SMS_ERRORS.denied : 'App Olyzano Link di HP tidak menjawab');
}

// ---------- Cari perangkat ----------

/**
 * Cari HP sekarang juga: perbarui daftar kabel/WiFi yang sudah tersambung, lalu cari HP di jaringan
 * yang sedang membuka Proses debug nirkabel (Android 11+, diumumkan lewat mDNS oleh adb).
 */
export async function scan() {
  try {
    await refreshDevices();
  } catch (e) {
    setAdbError(e);
    throw new Error(adbError ?? e.message);
  }
  const found = new Map();
  // mDNS butuh sedikit waktu: tanya dua kali
  for (let i = 0; i < 2; i++) {
    if (i) await new Promise((r) => setTimeout(r, 1500));
    const out = await adb(['mdns', 'services'], { timeout: 5000 }).catch(() => '');
    for (const s of A.parseMdns(out)) found.set(`${s.type}|${s.address}`, s);
  }
  const connected = [...devices.keys()];
  return [...found.values()].filter((s) => !connected.some((serial) => serial === s.address || serial.startsWith(s.name)));
}

// ---------- Aplikasi HP ----------

/** Statistik pemakaian HP hari ini (UsageLog.kt). */
export async function usage(serial) {
  const d = trusted(serial);
  const r = await sendText(d, 'USAGE', 'usage', { nonce: randomBytes(8).toString('hex') }).catch(() => '');
  if (!r.startsWith('ok:')) throw new Error(r === 'denied' ? 'HP menolak: perangkat perlu dicocokkan ulang' : 'HP tidak menjawab. Pastikan app Olyzano Link di HP sudah versi terbaru dan terbuka.');
  return JSON.parse(Buffer.from(r.slice(3), 'base64').toString('utf8'));
}

/** Perangkat Bluetooth HP (BtLink.kt): daftar, 'noperm' jika izin belum diberikan, atau null jika HP tidak menjawab. */
export async function phoneBluetooth(serial) {
  const d = devices.get(serial);
  if (d?.status !== 'ready') return null;
  const r = await sendText(d, 'BT_LIST', 'bt-list', { nonce: randomBytes(8).toString('hex') }).catch(() => '');
  if (r === 'noperm') return r;
  try { return r.startsWith('ok:') ? JSON.parse(Buffer.from(r.slice(3), 'base64').toString('utf8')) : null; } catch { return null; }
}

/**
 * Daftar app yang bisa dibuka. Diambil dari app oneLink di HP (nama dan ikon asli);
 * jika app HP versi lama, jatuh ke `pm list packages -3` (nama paket saja).
 * Ukuran diambil dari `dumpsys diskstats` (diperbarui sistem secara berkala, bisa sedikit tertinggal).
 */
export async function listApps(serial) {
  const d = trusted(serial);
  let apps = null;
  const r = await sendText(d, 'APPS_LIST', 'apps', { nonce: randomBytes(8).toString('hex') }).catch(() => '');
  if (r.startsWith('ok:')) {
    try {
      apps = A.cleanApps(JSON.parse(Buffer.from(r.slice(3), 'base64').toString('utf8')));
    } catch {
      apps = null;
    }
  }
  if (!apps) {
    const out = await on(serial, ['shell', 'pm', 'list', 'packages', '-3']);
    apps = A.parsePackages(out).map((pkg) => ({ pkg, label: pkg, system: false, version: '', fallback: true }));
  }
  const sizes = A.parseDiskstats(await on(serial, ['shell', 'dumpsys', 'diskstats'], { timeout: 15_000 }).catch(() => ''));
  return apps
    .filter((a) => a.pkg !== 'com.onelink')
    .map((a) => ({ ...a, ...(sizes.get(a.pkg) ?? {}) }))
    .sort((x, y) => x.label.localeCompare(y.label, 'id'));
}

const icons = new Map(); // `${serial}|${paket}` -> data URL
const iconDir = () => path.join(app.getPath('userData'), 'icons');

/**
 * Ikon asli app (PNG 72 px) dari app oneLink di HP. Disimpan di memori dan di disk
 * (per perangkat, paket, dan versi), jadi setelah dimuat sekali langsung tampil. null jika tidak tersedia.
 */
export async function appIcon(serial, pkg, version = '') {
  const d = trusted(serial);
  if (!A.isPackageName(pkg)) throw new Error('Nama paket tidak valid');
  const key = `${serial}|${pkg}`;
  if (icons.has(key)) return icons.get(key);
  const file = path.join(iconDir(), `${createHash('sha1').update(`${d.id}|${pkg}|${version}`).digest('hex')}.png`);
  let url = null;
  if (existsSync(file)) {
    url = `data:image/png;base64,${readFileSync(file).toString('base64')}`;
  } else {
    const r = await sendText(d, 'APP_ICON', 'icon', { pkg }).catch(() => '');
    if (r.startsWith('ok:') && r.length > 3) {
      url = `data:image/png;base64,${r.slice(3)}`;
      mkdirSync(iconDir(), { recursive: true });
      writeFileSync(file, Buffer.from(r.slice(3), 'base64'), { mode: 0o600 });
    }
  }
  if (icons.size > 500) icons.delete(icons.keys().next().value);
  icons.set(key, url);
  return url;
}

/**
 * Buka app di jendela sendiri. Android 10+ memakai layar virtual baru (app lain di HP tidak
 * terganggu); versi lama membuka app di layar utama lalu mirroring layar itu.
 */
/**
 * Buka app langsung di layar utama HP (tampil di jendela mirror biasa), tanpa layar virtual
 * dan tanpa memulai ulang app. Komponen peluncur dicari dulu; jika gagal, pakai monkey.
 */
export async function launchOnPhone(serial, pkg) {
  trusted(serial);
  if (!A.isPackageName(pkg)) throw new Error('Nama paket tidak valid');
  // Layar HP dinyalakan dulu supaya app tampil (jika terkunci, Android meminta buka kunci)
  await on(serial, ['shell', 'input', 'keyevent', 'KEYCODE_WAKEUP']).catch(() => {});
  const comp = A.parseLaunchComponent(await on(serial, ['shell', 'cmd', 'package', 'resolve-activity', '--brief',
    '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER', pkg]).catch(() => ''), pkg);
  const out = comp
    ? await on(serial, ['shell', 'am', 'start', '-n', comp])
    : await on(serial, ['shell', 'monkey', '-p', pkg, '-c', 'android.intent.category.LAUNCHER', '1']);
  if (/Error|No activities found|aborted/i.test(out)) throw new Error('App ini tidak bisa dibuka dari luar');
}

export async function openApp(serial, pkg, label = pkg, audio = 'desktop', seamless = false) {
  const d = trusted(serial);
  if (!A.isPackageName(pkg)) throw new Error('Nama paket tidak valid');
  if (!A.AUDIO_MODES.includes(audio)) throw new Error('Mode suara tidak dikenal');
  if (running.apps.has(`${serial}|${pkg}`)) return { restarted: false };
  const busy = running.mirror.has(serial) || [...running.apps.keys()].some((k) => k.startsWith(`${serial}|`));
  const title = `${String(label).slice(0, 60)} · Olyzano Link`;
  // App yang sudah jalan dihentikan dulu oleh scrcpy (awalan '+'), supaya terbuka di jendela baru.
  const wasRunning = d.sdk == null || d.sdk >= 29
    ? Boolean((await on(serial, ['shell', 'pidof', pkg], { timeout: 4000 }).catch(() => '')).trim())
    : false;
  // Jendela app memakai kualitas Hemat: cukup tajam untuk satu app dan jauh lebih ringan
  start('apps', `${serial}|${pkg}`, [...A.appWindowArgs(pkg, title, d.sdk, busy ? 'off' : audio), ...A.qualityArgs('hemat'), ...A.clipboardArgs(seamless)], serial,
    { model: d.model, sdk: d.sdk, audio: busy ? 'off' : audio });
  return { restarted: wasRunning };
}

export const closeApp = (serial, pkg) => stop('apps', `${serial}|${pkg}`);

/** Aksi manajer app: stop (paksa berhenti), info (buka halaman info app di HP), uninstall. */
export async function appAction(serial, pkg, action) {
  trusted(serial);
  if (!A.isPackageName(pkg)) throw new Error('Nama paket tidak valid');
  if (pkg === 'com.onelink') throw new Error('App Olyzano Link tidak bisa diubah dari sini');
  if (action === 'stop') return void (await on(serial, ['shell', 'am', 'force-stop', pkg]));
  if (action === 'info') {
    return void (await on(serial, ['shell', 'am', 'start', '-a', 'android.settings.APPLICATION_DETAILS_SETTINGS', '-d', `package:${pkg}`]));
  }
  if (action === 'uninstall') {
    const out = await on(serial, ['uninstall', pkg], { timeout: 60_000 });
    if (!/Success/.test(out)) throw new Error(out.trim() || 'Gagal menghapus app');
    icons.delete(`${serial}|${pkg}`);
    return;
  }
  throw new Error('Aksi tidak dikenal');
}

/** Bersihkan cache semua app (Android tidak menyediakan hapus cache per app lewat adb). */
export async function trimCaches(serial) {
  trusted(serial);
  await on(serial, ['shell', 'pm', 'trim-caches', '999G'], { timeout: 120_000 });
}

// ---------- Screenshot ke clipboard ----------

/** Ambil layar HP dan taruh di clipboard komputer, siap ditempel. */
export async function screenshotToClipboard(serial) {
  trusted(serial);
  const png = await on(serial, ['exec-out', 'screencap', '-p'], { encoding: 'buffer', timeout: 20_000 });
  const img = nativeImage.createFromBuffer(png);
  if (img.isEmpty()) throw new Error('Gambar layar tidak terbaca');
  clipboard.writeImage(img);
  return img.getSize();
}

// ---------- Clipboard otomatis (HP -> komputer) ----------
// Server scrcpy dijalankan dalam mode kontrol saja (tanpa video/suara) dan mengirim isi clipboard HP
// setiap kali berubah. Ringan: hanya mendengar perubahan, tidak menyalakan layar atau encoder.

const watchers = new Map(); // serial -> {child, socket, port, stopped}
const SERVER_REMOTE = '/data/local/tmp/scrcpy-server-onelink.jar';
const serverFile = () => (app.isPackaged
  ? path.join(process.resourcesPath, 'scrcpy', 'scrcpy-server')
  : path.join(here, '..', 'vendor', `scrcpy-${win ? 'win' : 'linux'}`, 'scrcpy-server'));

const freePort = () => new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.once('error', reject);
  srv.listen(0, '127.0.0.1', () => {
    const { port } = srv.address();
    srv.close(() => resolve(port));
  });
});

function connectPort(port, tries = 25) {
  return new Promise((resolve, reject) => {
    const attempt = (n) => {
      const sock = net.connect(port, '127.0.0.1');
      let opened = false;
      // adb forward menerima koneksi walau server belum siap, lalu langsung menutupnya.
      const fail = () => {
        sock.destroy();
        if (n <= 1) reject(new Error('Server clipboard HP tidak menjawab'));
        else setTimeout(() => attempt(n - 1), 200);
      };
      sock.once('connect', () => {
        opened = true;
        // Anggap siap jika tidak ditutup dalam 300 ms
        const t = setTimeout(() => {
          sock.removeListener('close', early);
          resolve(sock);
        }, 300);
        const early = () => {
          clearTimeout(t);
          fail();
        };
        sock.once('close', early);
      });
      sock.once('error', () => !opened && fail());
    };
    attempt(tries);
  });
}

/** Mulai mendengar clipboard HP. onText(serial, text) dipanggil setiap isi clipboard HP berubah. */
export async function startClipWatch(serial, onText) {
  if (watchers.has(serial)) return;
  const d = devices.get(serial);
  if (d?.status !== 'ready') return;
  const w = { stopped: false };
  watchers.set(serial, w);
  try {
    if (!existsSync(serverFile())) throw new Error('scrcpy-server tidak ditemukan (jalankan npm run scrcpy)');
    await on(serial, ['push', serverFile(), SERVER_REMOTE], { timeout: 30_000 });
    const { scid, socket } = C.newScid();
    w.port = await freePort();
    await on(serial, ['forward', `tcp:${w.port}`, `localabstract:${socket}`]);
    w.child = spawn(tool('adb'), ['-s', serial, 'shell', `CLASSPATH=${SERVER_REMOTE}`, 'app_process', '/', 'com.genymobile.scrcpy.Server', ...C.serverArgs(scid)], { stdio: ['ignore', 'ignore', 'ignore'] });
    w.child.on('exit', () => stopClipWatch(serial));
    if (w.stopped) return;
    w.socket = await connectPort(w.port);
    let pending = Buffer.alloc(0);
    w.socket.on('data', (chunk) => {
      const r = C.parseDeviceMessages(Buffer.concat([pending, chunk]));
      pending = r.rest;
      for (const m of r.messages) onText(serial, m.text);
      if (r.error) stopClipWatch(serial);
    });
    w.socket.on('close', () => stopClipWatch(serial));
  } catch (e) {
    stopClipWatch(serial);
    throw e;
  }
}

export function stopClipWatch(serial) {
  const w = watchers.get(serial);
  if (!w || w.stopped) return;
  w.stopped = true;
  watchers.delete(serial);
  w.socket?.destroy();
  w.child?.kill();
  if (w.port) on(serial, ['forward', '--remove', `tcp:${w.port}`]).catch(() => {});
}

export const clipWatching = () => [...watchers.keys()];


// ---------- Kondisi HP dan koneksi (halaman Sambung) ----------

const storageCache = new Map(); // id -> { at, value }: diskstats berat, cukup dibaca tiap 5 menit

/**
 * Kondisi HP: baterai dan riwayatnya, suhu, RAM, penyimpanan per kategori, sinyal WiFi.
 * Dipanggil halaman Sambung selama terbuka (tiap 15 detik), jadi tidak berjalan di latar.
 */
export async function health(serial) {
  const d = trusted(serial);
  const key = d.id ?? serial;
  const q = (args, timeout = 6000) => on(serial, ['shell', ...args], { timeout }).catch(() => '');
  const cached = storageCache.get(key);
  const [, mem, wifiOut, thermal, disk] = await Promise.all([
    refreshBattery(d),
    q(['cat', '/proc/meminfo']),
    q(['cmd', 'wifi', 'status']),
    q(['dumpsys', 'thermalservice']),
    cached && Date.now() - cached.at < 300_000 ? null : q(['dumpsys', 'diskstats'], 15_000),
  ]);
  if (disk !== null) storageCache.set(key, { at: Date.now(), value: H.parseStorage(disk) });
  const wifi = H.parseWifi(wifiOut);
  return {
    battery: d.battery ?? null,
    history: batteryHistory.get(key) ?? [],
    ram: H.parseMeminfo(mem),
    storage: storageCache.get(key)?.value ?? null,
    wifi: wifi && { ...wifi, ...H.signalQuality(wifi.rssi) },
    thermal: H.parseThermal(thermal),
  };
}

/** Semua jalur (kabel dan WiFi) yang menyambung HP yang sama dengan `serial`. */
const linksOf = (serial) => {
  const d = devices.get(serial);
  const id = d?.id ?? serial;
  return [...devices.values()]
    .filter((x) => (x.id ?? x.serial) === id && x.status === 'ready')
    .map((x) => ({ kind: H.linkKind(x.serial), serial: x.serial }))
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'usb' ? -1 : 1));
};

const pcAddress = () => Object.values(os.networkInterfaces()).flat()
  .find((i) => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'))?.address ?? null;

/** Ringkasan koneksi: jalur aktif, alamat IP HP (dari WiFi) dan komputer. */
export async function connection(serial) {
  trusted(serial);
  const links = linksOf(serial);
  const wifiLink = links.find((l) => l.kind === 'wifi');
  const fromStatus = H.parseWifi(await on(serial, ['shell', 'cmd', 'wifi', 'status'], { timeout: 6000 }).catch(() => ''))?.ip;
  const fromSerial = wifiLink?.serial.match(/^(\d+\.\d+\.\d+\.\d+):/)?.[1];
  return { links, phoneIp: fromStatus ?? fromSerial ?? null, pcIp: pcAddress() };
}

/**
 * Uji tiap jalur: jeda perintah (median 5x `echo`) dan kecepatan unduh 4 MB dari HP.
 * Hanya saat pengguna menekan Uji koneksi.
 */
export async function testConnection(serial) {
  trusted(serial);
  const results = [];
  for (const l of linksOf(serial)) {
    const times = [];
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      await on(l.serial, ['shell', 'echo', 'ok'], { timeout: 5000 });
      times.push(performance.now() - t0);
    }
    const bytes = 4 * 1024 * 1024;
    const t0 = performance.now();
    const out = await run(tool('adb'), ['-s', l.serial, 'exec-out', `head -c ${bytes} /dev/zero`],
      { encoding: 'buffer', maxBuffer: bytes * 2, timeout: 30_000 });
    const secs = (performance.now() - t0) / 1000;
    const mbps = Math.round(((out.stdout.length * 8) / secs / 1e6) * 10) / 10;
    results.push({ ...l, latencyMs: Math.round(H.median(times)), mbps });
  }
  const best = [...results].sort((a, b) => b.mbps - a.mbps)[0];
  return { results, verdict: H.verdict(best), at: Date.now() };
}


// ---------- Hotspot satu klik ----------

/**
 * Nyalakan internet HP untuk laptop.
 * - 'usb' : USB tethering (`svc usb setFunctions rndis`), hanya lewat kabel; laptop otomatis dapat jaringan.
 * - 'wifi': hotspot HP dengan nama dan sandi oneLink (`cmd wifi start-softap`), lalu laptop disambungkan.
 *   Jika HP menolak perintah itu (sebagian HP/Android), halaman Hotspot di HP dibuka untuk dinyalakan sendiri.
 * App biasa tidak boleh menyalakan hotspot sendiri; lewat adb ini bisa di banyak HP, tapi tidak semua.
 */
export async function hotspot(serial, mode, creds) {
  const d = trusted(serial);
  if (mode === 'usb') {
    if (isWifiSerial(serial) && ![...devices.values()].some((x) => x.id === d.id && !isWifiSerial(x.serial) && x.status === 'ready')) {
      throw new Error('USB tethering butuh kabel USB.');
    }
    const usb = [...devices.values()].find((x) => x.id === d.id && !isWifiSerial(x.serial) && x.status === 'ready');
    await on(usb.serial, ['shell', 'svc', 'usb', 'setFunctions', 'rndis']);
    return { mode: 'usb' };
  }
  if (mode === 'off') {
    await on(serial, ['shell', 'cmd', 'wifi', 'stop-softap']).catch(() => {});
    return { mode: 'off' };
  }
  if (!creds?.ssid || !creds?.pass) throw new Error('Nama dan sandi hotspot belum dibuat');
  const out = await on(serial, ['shell', 'cmd', 'wifi', 'start-softap', creds.ssid, 'wpa2', creds.pass, '-b', '2']).catch((e) => `GAGAL ${e.message}`);
  if (/GAGAL|Exception|Error|not allowed|permission|Unknown/i.test(out)) {
    await on(serial, ['shell', 'am', 'start', '-a', 'android.settings.TETHER_SETTINGS']).catch(() => {});
    return { mode: 'manual' };
  }
  return { mode: 'wifi' };
}

// ---------- Kunci layar (Linux) ----------

/** Kunci atau buka kunci sesi Linux lewat logind. */
export async function sessionLock(lock) {
  if (process.platform !== 'linux') throw new Error('Kunci otomatis hanya untuk Linux');
  await run('loginctl', [lock ? 'lock-session' : 'unlock-session', ...(process.env.XDG_SESSION_ID ? [process.env.XDG_SESSION_ID] : [])]);
}

/** Apakah layar masih terkunci? Jika tidak diketahui dianggap terkunci. */
export async function sessionLocked() {
  const out = await run('loginctl', ['show-session', ...(process.env.XDG_SESSION_ID ? [process.env.XDG_SESSION_ID] : []), '-p', 'LockedHint', '--value']).catch(() => '');
  return String(out?.stdout ?? out).trim() !== 'no';
}

/** Apakah ada HP terpercaya yang tersambung (lewat jalur mana pun)? Dipakai kunci otomatis. */
export const trustedPresent = () => [...devices.values()].some((d) => d.status === 'ready');

// ---------- Tombol slide ----------

let winKeys = null; // satu PowerShell yang tetap hidup: menekan tombol tanpa jeda memulai proses
let uinput = null; // Wayland: proses keyboard virtual (lihat remote.js)
function startUinput(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'ignore'] });
    const fail = () => {
      uinput = null;
      reject(new Error('Keyboard virtual gagal dibuat (butuh python3 dan izin /dev/uinput), jadi slide tidak bisa digerakkan.'));
    };
    child.once('error', fail);
    child.once('exit', fail);
    child.stdout.once('data', () => resolve(child));
  });
}

export async function pressKey(key) {
  if (process.platform === 'win32') {
    if (!['next', 'prev'].includes(key)) throw new Error('Tombol tidak dikenal');
    if (!winKeys || winKeys.exitCode !== null) {
      winKeys = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '-'], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
      winKeys.stdin.write('Add-Type -AssemblyName System.Windows.Forms\n');
    }
    winKeys.stdin.write(`[System.Windows.Forms.SendKeys]::SendWait('${key === 'next' ? '{RIGHT}' : '{LEFT}'}')\n`);
    return;
  }
  const cmd = R.keyCommand(process.platform, process.env, key);
  if (!cmd) throw new Error('Sistem ini belum didukung');
  if (cmd[2]) {
    uinput ??= startUinput(cmd[0], cmd[1]);
    (await uinput).stdin.write(cmd[2]);
    return;
  }
  try {
    await run(cmd[0], cmd[1], { timeout: 3000 });
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error(`Pasang ${cmd[0]} supaya HP bisa mengganti slide (${cmd[0]}).`);
    throw e;
  }
}
