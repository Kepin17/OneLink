// Sambungan dengan OneDesk (tema desktop Linux) dan program lain di laptop yang sama. Tanpa port dan tanpa server:
// 1. Status HP ditulis ke $XDG_RUNTIME_DIR/onelink/status.json, hanya bisa dibaca pemilik akun.
// 2. Perintah datang lewat oneLink yang dijalankan lagi: `onelink --mirror [--phone=ID]` atau `onelink --send [--phone=ID] -- BERKAS...`.
//    Electron meneruskannya ke oneLink yang sudah berjalan, jadi hanya program di akun ini yang bisa memerintah.
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync, statSync, watch, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import net from 'node:net';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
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
    } catch { /* status hanya pelengkap, Olyzano Link tetap jalan */ }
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
      if (!phone) throw new Error('HP belum tersambung. Buka Olyzano Link di HP, lalu coba lagi.');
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
    backend: 'Olyzano Desk', ready: true, enabled, gains, error, bands: s.bands, limit: s.limit, presets,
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

// ---------- OneDesk Cloud ----------
// Daftar, pencarian, dan gambar kecil dikerjakan OneDesk (app/awan_hp.py). HP hanya mengenal ID berkas. Alamat asli di laptop
// dan perintah untuk menaruh berkas (path, put) dipakai di sini saja, jadi tidak bisa diminta langsung oleh HP.

const CLOUD = path.join(process.env.XDG_DATA_HOME || path.join(homedir(), '.local/share'), 'onedesk/app/awan_hp.py');
export const CLOUD_PART = 8 * 1024 * 1024; // berkas diambil HP sepotong demi sepotong, jadi ukurannya tidak dibatasi memori
const ASKED = ['list', 'names', 'search', 'thumbs', 'learn', 'laptop', 'direct']; // laptop: folder laptop yang dibuka pemiliknya, direct: akses HP langsung ke server

const askCloud = (request, timeout) => askDesk(CLOUD, request, timeout);
/** Tautan berbagi: dienkripsi dan diunggah oleh tautan.py. Mengirim 1 GB lewat internet rumah bisa berjam jam. */
const askShare = (request) => askDesk(path.join(path.dirname(CLOUD), 'tautan.py'), request, request.do === 'buat' ? 12 * 60 * 60_000 : 180_000);

async function askDesk(program, request, timeout = 60_000) {
  if (process.platform !== 'linux' || !existsSync(program)) throw new Error('Olyzano Desk belum terpasang di laptop ini');
  const job = promisify(execFile)('python3', [program, 'minta'], { timeout, maxBuffer: 64 * 1024 * 1024 });
  job.child.stdin.on('error', () => {}); // programnya mati lebih dulu; galatnya datang dari job
  job.child.stdin.end(JSON.stringify(request));
  const { stdout } = await job.catch((e) => {
    console.error(`Olyzano Desk ${path.basename(program)}:`, e.stderr?.toString().trim().split('\n').pop() || e.message);
    throw new Error(program === CLOUD ? 'Laptop gagal membaca Olyzano Cloud' : 'Laptop gagal menjalankan Olyzano Desk');
  });
  const out = JSON.parse(stdout);
  if (out.problem) throw new Error(out.problem);
  return out;
}

/** Permintaan HP: objek jawaban, atau Buffer untuk {do: 'get', id, size, at, from}. */
export async function cloud(request, ask = askCloud) {
  if (ASKED.includes(request.do)) return ask(request);
  if (request.do !== 'get') throw new Error('Permintaan tidak dikenal');
  const from = Number(request.from);
  if (!Number.isSafeInteger(from) || from < 0) throw new Error('Permintaan tidak dikenal');
  const found = await ask({ do: 'path', id: request.id });
  // Potongan dari dua versi yang berbeda akan menjadi berkas rusak di HP
  if (found.size !== request.size || found.at !== request.at) throw new Error('Berkas ini baru saja berubah. Muat ulang, lalu coba lagi.');
  const file = await open(found.path);
  try {
    const buffer = Buffer.alloc(Math.max(0, Math.min(CLOUD_PART, found.size - from)));
    let filled = 0;
    while (filled < buffer.length) {
      const { bytesRead } = await file.read(buffer, filled, buffer.length - filled, from + filled);
      if (!bytesRead) throw new Error('Berkas ini baru saja berubah. Muat ulang, lalu coba lagi.');
      filled += bytesRead;
    }
    return buffer;
  } finally {
    await file.close();
  }
}

/** Berkas dari HP yang sudah diterima di `tmp`. `name` berisi JSON {name, folder?, at?, camera?} dari HP. */
export async function cloudPut({ name, tmp }, ask = askCloud) {
  const { name: file, folder, at, camera } = JSON.parse(name);
  return ask({ do: 'put', tmp, name: String(file ?? ''), folder: String(folder ?? ''), at: Number(at) || 0, camera: camera === true });
}

/**
 * Halaman Cloud di laptop ini. Tampilannya hanya mengenal ID berkas, dan alamat aslinya dipakai di sini saja.
 * act: { open, show, send, pick, copy } dari main.js. Tautan berbagi hanya bisa dibuat dari laptop, tidak diteruskan ke permintaan HP.
 */
export async function cloudHere(request, act, ask = askCloud, run = cloudProgram, share = askShare) {
  switch (request.do) {
    case 'list': case 'names': case 'search': case 'thumbs': case 'learn':
      return ask(request);
    case 'open': case 'show': case 'send':
      return act[request.do]((await ask({ do: 'path', id: String(request.id) })).path, request.serial);
    case 'add': case 'pick': {
      const paths = request.do === 'pick' ? await act.pick() : (request.paths ?? []).map(String).filter((p) => path.isAbsolute(p));
      return paths.length ? ask({ do: 'add', paths, folder: String(request.folder ?? '') }, 60 * 60_000) : null;
    }
    case 'links': return share({ do: 'daftar', quick: request.quick === true });
    case 'linkPick': return (await act.pick('Bagikan file')).map((p) => ({ path: p, name: path.basename(p) }));
    case 'linkNew': {
      const made = await share({
        do: 'buat', ids: (request.ids ?? []).map(String), paths: (request.paths ?? []).map(String).filter((p) => path.isAbsolute(p)),
        hours: Number(request.hours), once: request.once === true, password: String(request.password ?? ''),
      });
      act.copy(made.url);
      return made;
    }
    case 'linkCopy': return act.copy(String(request.url));
    case 'linkMore': return share({ do: 'perpanjang', id: String(request.id), hours: Number(request.hours) });
    case 'linkOff': return share({ do: 'matikan', id: String(request.id) });
    case 'pause': return run('awan.py', 'jeda', request.on ? 'ya' : 'tidak');
    case 'settings': return run('pengaturan.py', 'awan');
    default: throw new Error('Permintaan tidak dikenal');
  }
}

/** Perintah pendek milik OneDesk. Pengaturan dibiarkan terbuka sendiri. */
async function cloudProgram(file, ...args) {
  const script = path.join(path.dirname(CLOUD), file);
  if (!existsSync(script)) throw new Error('Olyzano Desk belum terpasang di laptop ini');
  if (file === 'pengaturan.py') return void spawn('python3', [script, ...args], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  await promisify(execFile)('python3', [script, ...args], { timeout: 30_000 });
  return undefined;
}

// ---------- Agent di HP ----------
// Jendela Agent OneDesk membuka soket lokal (app/agen_hp.py). Yang diteruskan dari HP hanya permintaan di bawah ini. Soketnya menolak
// kata sandi, pemasangan skill, dan semuanya selama pengaturan "Agent on your phone" di OneDesk masih mati.

const AGENT = path.join(process.env.XDG_RUNTIME_DIR || tmpdir(), 'onedesk-agen/hp');
const AGENT_ASKS = ['list', 'chat', 'send', 'stop', 'answer', 'pick', 'plan'];
const AGENT_ERRORS = {
  off: 'Nyalakan dulu di laptop: Pengaturan Olyzano Desk, AI search, Agent on your phone.',
  gone: 'Sudah dijawab, atau obrolannya sudah tidak ada.',
  busy: 'Agent masih bersiap. Coba lagi sebentar.',
  laptop: 'Yang ini hanya bisa dijawab di laptop.',
};

// ---------- Ask AI di HP ----------
// Dijawab tanya_hp.py, yang menolak semuanya selama pengaturan "Ask AI on your phone" di OneDesk masih mati.

const askChat = (request) => askDesk(path.join(path.dirname(CLOUD), 'tanya_hp.py'), request, 20_000);

/** Permintaan HP untuk Ask AI: {to: 'ask', do: list|chat|send|stop, ...}. Hanya isian yang dikenal yang diteruskan. */
export function askAi(request, ask = askChat) {
  if (!['list', 'chat', 'send', 'stop'].includes(request.do)) return Promise.reject(new Error('Permintaan tidak dikenal'));
  return ask({ do: request.do, chat: Number(request.chat) || 0, find: String(request.find ?? '').slice(0, 100), text: String(request.text ?? '').slice(0, 8000) });
}

/** Satu permintaan dari HP. Jawaban yang gagal menjadi galat dengan kalimat untuk ditampilkan di HP. */
export function agent({ at, nonce, ...request }, door = AGENT, timeout = 10_000) { // eslint-disable-line no-unused-vars
  if (process.platform !== 'linux' || !AGENT_ASKS.includes(request.do)) return Promise.reject(new Error('Permintaan tidak dikenal'));
  return new Promise((resolve, reject) => {
    const link = net.connect(door);
    let text = '';
    link.setEncoding('utf8').setTimeout(timeout, () => link.destroy(new Error('Agent di laptop tidak menjawab')));
    link.on('data', (part) => { text += part; });
    link.on('error', (e) => reject(e.code === 'ENOENT' || e.code === 'ECONNREFUSED' ? new Error('Buka Agent di laptop dulu.') : e));
    link.on('close', () => {
      try {
        const out = JSON.parse(text);
        if (out.error) reject(new Error(AGENT_ERRORS[out.error] ?? 'Permintaan tidak dikenal'));
        else resolve(out);
      } catch { reject(new Error('Agent di laptop tidak menjawab')); }
    });
    link.write(`${JSON.stringify(request)}\n`);
  });
}

/** Kabar dari Agent selama oneLink terbuka: izin yang menunggu, pekerjaan selesai, dan kabar yang ditarik. Menyambung lagi sendiri. */
export function watchAgent(onNews, door = AGENT, pause = 5000) {
  let link = null, timer = null, closed = false;
  const join = () => {
    link = net.connect(door);
    link.on('error', () => {}); // jendela Agent belum dibuka
    link.on('close', () => { if (!closed) timer = setTimeout(join, pause); });
    createInterface({ input: link }).on('error', () => {}).on('line', (line) => {
      try {
        const news = JSON.parse(line);
        if (['ask', 'done', 'gone'].includes(news.kind)) onNews(news);
      } catch { /* baris rusak dilewati */ }
    });
    link.write('{"do":"watch"}\n');
  };
  if (process.platform === 'linux') join();
  return () => { closed = true; clearTimeout(timer); link?.destroy(); };
}
