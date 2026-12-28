// Laptop dikendalikan dari HP (POST /pc): baterai, pemutar musik, volume, kunci, tidur dan matikan.
// Juga menjeda musik laptop saat ada telepon di HP. Linux saja, memakai alat bawaan:
// pemutar lewat MPRIS (busctl), volume lewat pactl, kunci dan daya lewat logind.
import { execFile } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const linux = process.platform === 'linux';
const PREFIX = 'org.mpris.MediaPlayer2.';
const PLAYER = 'org.mpris.MediaPlayer2.Player';
const OBJECT = '/org/mpris/MediaPlayer2';
const user = (...args) => run('busctl', ['--user', '--json=short', '--timeout=2', ...args], { timeout: 4000 }).then((r) => r.stdout);

export const MEDIA = { playpause: 'PlayPause', next: 'Next', prev: 'Previous' };
export const ACTIONS = [...Object.keys(MEDIA), 'volume', 'lock', 'suspend', 'poweroff'];

// ---------- Pemutar musik ----------

/** Dua baris JSON busctl (PlaybackStatus lalu Metadata) menjadi keadaan pemutar. */
export function parsePlayer(name, text) {
  const [status, meta] = text.trim().split('\n').map((l) => JSON.parse(l).data);
  const get = (k) => meta?.[k]?.data;
  const artist = get('xesam:artist');
  return {
    name, app: name.slice(PREFIX.length).split('.')[0], status,
    url: String(get('xesam:url') ?? '').slice(0, 2000), title: String(get('xesam:title') ?? '').slice(0, 200), artist: (Array.isArray(artist) ? artist.join(', ') : String(artist ?? '')).slice(0, 200),
  };
}

/** Pemutar yang dikendalikan: yang sedang memutar, lalu yang dijeda. Pemutar yang berhenti total diabaikan. */
export const pickPlayer = (players) => players.find((p) => p.status === 'Playing') ?? players.find((p) => p.status === 'Paused') ?? null;

async function players() {
  const names = JSON.parse(await user('list')).map((b) => b.name)
    .filter((n) => n.startsWith(PREFIX) && !n.endsWith(`.instance${process.pid}`)); // suara oneLink sendiri (mis. mirroring) bukan musik
  const all = await Promise.all(names.map((n) => user('get-property', n, OBJECT, PLAYER, 'PlaybackStatus', 'Metadata').then((t) => parsePlayer(n, t)).catch(() => null)));
  return all.filter(Boolean);
}
const call = (name, method) => user('call', name, OBJECT, PLAYER, method);

/** Pemutar beserta posisinya dalam detik, untuk Lanjutkan di HP (lihat handoff.js). */
export async function playersNow() {
  if (!linux) return [];
  return Promise.all((await players()).filter((p) => p.url).map(async (p) => ({
    ...p, position: await user('get-property', p.name, OBJECT, PLAYER, 'Position').then((t) => JSON.parse(t).data / 1e6, () => 0),
  })));
}
export const pausePlayer = (name) => call(name, 'Pause');

/** App lain sedang memakai mikrofon laptop? `check` dari handoff.js. */
export async function meeting(check) {
  const ask = (...a) => run('pactl', ['-f', 'json', 'list', ...a], { timeout: 3000, maxBuffer: 8 * 1024 * 1024 }).then((r) => JSON.parse(r.stdout));
  return check(await ask('source-outputs'), await ask('sources', 'short'));
}

// ---------- Baterai dan volume ----------

/** Baterai laptop {level, charging}, atau null di komputer tanpa baterai. */
export function battery(dir = '/sys/class/power_supply') {
  try {
    const bat = readdirSync(dir).find((n) => /^BAT/.test(n));
    const read = (f) => readFileSync(path.join(dir, bat, f), 'utf8').trim();
    const level = Number(read('capacity'));
    // "Not charging": colokan terpasang tetapi pengisian ditahan di batas tertentu
    return Number.isInteger(level) ? { level, charging: read('status') !== 'Discharging' } : null;
  } catch {
    return null;
  }
}

async function volume() {
  const { stdout } = await run('pactl', ['get-sink-volume', '@DEFAULT_SINK@'], { timeout: 3000 });
  return Number(/(\d+)%/.exec(stdout)?.[1] ?? NaN);
}

// ---------- Keadaan dan perintah ----------

/** Keadaan laptop untuk tab Remote di HP. `power`: apakah tidur dan matikan diizinkan. */
export async function state(power, error = null) {
  if (!linux) return { supported: false, error };
  const [list, vol] = await Promise.all([players().catch(() => []), volume().catch(() => NaN)]);
  const p = pickPlayer(list);
  return {
    supported: true, name: hostname(), power, error, battery: battery(), volume: Number.isFinite(vol) ? vol : null,
    media: p && { title: p.title || p.app, artist: p.artist, playing: p.status === 'Playing' },
  };
}

/** Jalankan satu perintah dari HP. lock: fungsi kunci layar. */
export async function perform({ action, value }, { power, lock }) {
  if (!linux) throw new Error('Kendali laptop baru tersedia untuk Linux');
  if (MEDIA[action]) {
    const p = pickPlayer(await players());
    if (!p) throw new Error('Tidak ada musik atau video yang sedang dibuka di laptop');
    await call(p.name, MEDIA[action]);
    await new Promise((r) => { setTimeout(r, 300); }); // pemutar butuh sebentar untuk mengganti judul
  } else if (action === 'volume') {
    const v = Math.round(Number(value));
    if (!(v >= 0 && v <= 100)) throw new Error('Volume tidak valid');
    await run('pactl', ['set-sink-volume', '@DEFAULT_SINK@', `${v}%`], { timeout: 3000 });
  } else if (action === 'lock') {
    await lock();
  } else if (action === 'suspend' || action === 'poweroff') {
    if (!power) throw new Error('Izinkan dulu di laptop: Pintasan, Kendali dari HP');
    // Ditunda sebentar supaya jawaban sempat sampai ke HP
    setTimeout(() => (action === 'suspend' ? suspend() : poweroff()).catch((e) => console.error('Daya laptop:', e.message)), 1500);
  } else throw new Error('Perintah tidak dikenal');
}
const suspend = () => run('systemctl', ['suspend']);
/** KDE lebih dulu: app dengan pekerjaan yang belum disimpan masih bisa bertanya. Desktop lain lewat systemd. */
const poweroff = () => run('busctl', ['--user', 'call', 'org.kde.Shutdown', '/Shutdown', 'org.kde.Shutdown', 'logoutAndShutdown'])
  .catch(() => run('systemctl', ['poweroff']));

// ---------- Perintah lama tidak bisa diputar ulang ----------

const WINDOW_MS = 120_000;
/**
 * Perintah membawa waktu dan nilai acak sekali pakai. Tanpa ini, orang yang merekam paket WiFi "matikan"
 * bisa mengirimnya lagi kapan saja walau tidak bisa membukanya.
 */
export function createFresh(now = Date.now) {
  const seen = new Map();
  return ({ at, nonce }) => {
    const t = now();
    for (const [k, exp] of seen) if (exp < t) seen.delete(k);
    if (typeof nonce !== 'string' || nonce.length < 16 || nonce.length > 64 || seen.has(nonce)) return false;
    if (!(Math.abs(t - Number(at)) <= WINDOW_MS)) return false;
    seen.set(nonce, t + 2 * WINDOW_MS);
    return true;
  };
}

// ---------- Jeda saat ada telepon ----------

/** Jeda semua yang sedang memutar. Mengembalikan nama pemutarnya. */
export async function pausePlaying() {
  if (!linux) return [];
  const list = (await players()).filter((p) => p.status === 'Playing');
  await Promise.all(list.map((p) => call(p.name, 'Pause').catch(() => {})));
  return list.map((p) => p.name);
}
export const resume = (names) => Promise.all(names.map((n) => call(n, 'Play').catch(() => {}))); // pemutar yang sudah ditutup dilewati

/**
 * Ikuti notifikasi panggilan HP: panggilan pertama menjeda, panggilan terakhir selesai melanjutkan.
 * Notifikasi berdering dan sedang menelepon bisa berbeda kunci, jadi ditunggu `delay` sebelum melanjutkan.
 */
export function createCallPause({ pause, play, delay = 2500 }) {
  const live = new Map(); // "hp|kunci" -> id HP
  let paused = null; // Promise nama pemutar yang dijeda oneLink
  let timer = null;
  const settle = () => {
    clearTimeout(timer);
    if (live.size || !paused) return;
    timer = setTimeout(async () => {
      const names = await paused;
      paused = null;
      play(names);
    }, delay);
  };
  return {
    event({ deviceId, key, removed }, enabled) {
      const id = `${deviceId}|${key}`;
      if (removed) live.delete(id);
      else if (enabled) {
        live.set(id, deviceId);
        clearTimeout(timer);
        paused ??= pause().catch(() => []);
      }
      settle();
    },
    /** HP terputus di tengah panggilan: jangan menunggu kabar selesai yang tidak akan datang. */
    prune(online) {
      for (const [id, phone] of live) if (!online(phone)) live.delete(id);
      settle();
    },
  };
}
