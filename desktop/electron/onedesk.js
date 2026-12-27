// Sambungan dengan OneDesk (tema desktop Linux) dan program lain di laptop yang sama. Tanpa port dan tanpa server:
// 1. Status HP ditulis ke $XDG_RUNTIME_DIR/onelink/status.json, hanya bisa dibaca pemilik akun.
// 2. Perintah datang lewat oneLink yang dijalankan lagi: `onelink --mirror [--phone=ID]` atau `onelink --send [--phone=ID] -- BERKAS...`.
//    Electron meneruskannya ke oneLink yang sudah berjalan, jadi hanya program di akun ini yang bisa memerintah.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync, statSync, watch, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

/**
 * Baca argumen: {action: 'mirror' | 'send', phone, files} atau null jika oneLink dibuka biasa.
 * Electron memindahkan argumen biasa ke belakang semua opsi, jadi ID HP ditulis menyatu dan berkas didahului `--`.
 */
export function parseRequest(args, cwd = '/') {
  const end = args.indexOf('--');
  const options = end < 0 ? args : args.slice(0, end);
  const phone = options.find((a) => a.startsWith('--phone='))?.slice(8) || null;
  if (options.includes('--mirror')) return { action: 'mirror', phone, files: [] };
  const files = options.includes('--send') && end >= 0 ? args.slice(end + 1).map((f) => path.resolve(cwd, f)) : [];
  return files.length ? { action: 'send', phone, files } : null;
}

/** Satu entri per HP yang sudah dicocokkan. HP yang tersambung kabel dan WiFi sekaligus memakai yang lewat adb. */
export function phonesOf(devices) {
  const out = new Map();
  const known = devices.filter((d) => d.status === 'ready' || (d.status === 'offline' && d.transport === 'lan'));
  const rank = (d) => (d.status === 'ready' ? 0 : 2) + (d.transport === 'lan' ? 1 : 0);
  // ponytail: jalur kabel dan WiFi dianggap HP yang sama jika modelnya sama; dua HP bermodel sama tampil sebagai satu.
  for (const d of [...known].sort((a, b) => rank(a) - rank(b))) {
    if (out.has(d.model)) continue;
    out.set(d.model, {
      id: d.id ?? d.serial, name: d.model, online: d.status === 'ready',
      level: d.battery?.level ?? -1, charging: d.battery?.charging === true,
    });
  }
  return [...out.values()];
}

/** HP tujuan perintah: yang diminta, atau yang pertama siap. Kabel dan debug nirkabel didahulukan. */
export function pickPhone(devices, id) {
  const ready = devices.filter((d) => d.status === 'ready').sort((a, b) => (a.transport === 'lan') - (b.transport === 'lan'));
  const asked = ready.find((d) => d.id === id || d.serial === id);
  return id ? (asked && ready.find((d) => d.model === asked.model)) ?? null : ready[0] ?? null;
}

/**
 * Penulis status dan pelaksana perintah.
 * `act`: {devices(), mirror(serial), push(serial, files), tell(judul, isi), show()}
 */
export function createDoor(act, dir = process.env.XDG_RUNTIME_DIR && path.join(process.env.XDG_RUNTIME_DIR, 'onelink'), wait = 20_000) {
  const file = dir && path.join(dir, 'status.json');
  let last = '';
  function write() {
    if (!file) return; // bukan Linux: tidak ada yang membacanya
    const text = JSON.stringify({ pid: process.pid, phones: phonesOf(act.devices()) });
    if (text === last) return;
    try {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      writeFileSync(`${file}.tmp`, text, { mode: 0o600 });
      renameSync(`${file}.tmp`, file); // pembaca tidak pernah melihat berkas setengah jadi
      last = text;
    } catch { /* status hanya pelengkap, oneLink tetap jalan */ }
  }
  async function run(request) {
    try {
      const wrong = request.files.find((f) => { try { return !statSync(f).isFile(); } catch { return true; } });
      if (wrong) throw new Error(`${path.basename(wrong)} bukan file yang bisa dikirim. Folder perlu dijadikan ZIP dulu.`);
      // oneLink yang baru dibuka butuh beberapa detik untuk menemukan HPnya
      const until = Date.now() + wait;
      let phone = pickPhone(act.devices(), request.phone);
      while (!phone && Date.now() < until) {
        await new Promise((r) => setTimeout(r, Math.min(500, wait)));
        phone = pickPhone(act.devices(), request.phone);
      }
      if (!phone) throw new Error('HP belum tersambung. Buka oneLink di HP, lalu coba lagi.');
      if (request.action === 'mirror') return await act.mirror(phone.serial);
      await act.push(phone.serial, request.files);
      const [first, ...more] = request.files.map((f) => path.basename(f));
      act.tell(`Terkirim ke ${phone.model}`, more.length ? `${first} dan ${more.length} file lain` : first);
    } catch (e) {
      act.tell(request.action === 'mirror' ? 'Mirroring tidak bisa dimulai' : 'File tidak terkirim', e.stderr?.toString().trim() || e.message);
      if (request.action === 'mirror') act.show();
    }
  }
  return { write, run, close: () => { if (file) rmSync(file, { force: true }); last = ''; } };
}

// ---------- Equalizer ----------
// Jika OneDesk terpasang, equalizer oneLink (laptop dan HP) memakai mesin suara OneDesk (app/suara.py), jadi keduanya
// selalu menampilkan setelan yang sama dan suara tidak diolah dua kali. Tanpa OneDesk tetap memakai eq.js.

const SOUND = path.join(process.env.XDG_DATA_HOME || path.join(homedir(), '.local/share'), 'onedesk/app/suara.py');
export const SOUND_FILE = path.join(process.env.XDG_CONFIG_HOME || path.join(homedir(), '.config'), 'onedesk/suara.json');
const LABELS = { Music: 'Musik', Voice: 'Vokal', Movie: 'Film', Night: 'Malam' };
export const hasSound = () => process.platform === 'linux' && existsSync(SOUND);

const sound = async (...args) => (await promisify(execFile)('python3', [SOUND, ...args], { timeout: 25_000 })).stdout;
export const readSound = async (run = sound) => JSON.parse(await run('baca'));

/** Keadaan OneDesk dalam bentuk yang digambar layar equalizer. Saat mati, yang tampil adalah nada terakhir. */
export function soundState(s, error = null) {
  const enabled = s.gains.some(Boolean);
  const [name, gains] = enabled ? [s.preset, s.gains] : s.last;
  const presets = s.presets.filter(([id]) => id !== 'Off').map(([id]) => ({ id, label: LABELS[id] ?? id }));
  return {
    backend: 'OneDesk', ready: true, enabled, gains, error, bands: s.bands, limit: s.limit, presets,
    preset: presets.some((p) => p.id === name) ? name : 'custom',
  };
}

/** Panggil `onChange` setiap setelan OneDesk berubah, dari mana pun. */
export function watchSound(onChange, file = SOUND_FILE) {
  let timer = null;
  mkdirSync(path.dirname(file), { recursive: true });
  // Foldernya yang diawasi, karena berkasnya diganti utuh setiap disimpan
  const watcher = watch(path.dirname(file), (_e, name) => {
    if (name !== path.basename(file)) return;
    clearTimeout(timer);
    timer = setTimeout(onChange, 150);
  });
  watcher.on('error', () => {});
  return () => { clearTimeout(timer); watcher.close(); };
}

/** Ubah equalizer OneDesk: {enabled?, preset?, gains?}, sama dengan setEq di main.js. Tanpa isi yang sah tidak ada yang berubah. */
export async function writeSound(patch, run = sound) {
  const s = await readSound(run);
  const preset = s.presets.find(([id]) => id === patch.preset && id !== 'Off');
  const gains = Array.isArray(patch.gains) && patch.gains.length === s.bands.length && patch.gains.every(Number.isFinite) ? patch.gains : null;
  let next = null;
  if (preset) next = preset;
  if (gains) next = ['Custom', gains];
  if (patch.enabled === true) next ??= s.gains.some(Boolean) ? null : s.last;
  if (patch.enabled === false) next = s.presets.find(([id]) => id === 'Off');
  if (!next) return s;
  await run('nada', next[0], ...next[1].map(String));
  return readSound(run);
}

// ---------- Wajah pemilik ----------
// Kamera dan pencocokannya milik OneDesk (app/wajah.py). oneLink hanya menerima jawabannya, bukan gambar atau angka wajahnya.

const FACE = path.join(process.env.XDG_DATA_HOME || path.join(homedir(), '.local/share'), 'onedesk/app/wajah.py');
const FACE_FILE = path.join(process.env.XDG_CONFIG_HOME || path.join(homedir(), '.config'), 'onedesk/wajah.json');
/** Wajah sudah didaftarkan di OneDesk. Berkasnya dihapus OneDesk saat wajahnya dilupakan. */
export const hasFace = (script = FACE, file = FACE_FILE) => process.platform === 'linux' && existsSync(script) && existsSync(file);

/** Lihat sekitar empat detik. Selain jawaban yang jelas, termasuk program yang gagal, berarti belum dikenali. */
export async function readFace(run = () => promisify(execFile)('python3', [FACE, 'siapa'], { timeout: 20_000 })) {
  try {
    await run();
    return 'owner';
  } catch (e) {
    return { 2: 'other', 4: 'service' }[e.code] ?? 'no';
  }
}
