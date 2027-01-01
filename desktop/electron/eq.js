// Equalizer untuk suara laptop, diatur dari app oneLink di HP atau dari halaman Pintasan.
// Windows: Equalizer APO (file config dibaca ulang otomatis oleh APO).
// Linux: EasyEffects (PipeWire), lewat preset "oneLink" yang dimuat dengan `easyeffects -l`.
// `-l` hanya menitip perintah ke EasyEffects yang sudah jalan; jika belum jalan, ia membuka jendela baru dan tidak selesai.
// Jadi oneLink menyalakan EasyEffects dulu sebagai layanan latar (--service-mode), lalu memuat presetnya.
// Di laptop dengan tema OneDesk berkas ini tidak dipakai: equalizernya milik OneDesk (lihat onedesk.js).
// Tidak mengimpor electron supaya fungsi murninya bisa diuji (lihat eq.test.js).
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Pita frekuensi (Hz) dan batas penguatan (dB). */
export const BANDS = [60, 150, 400, 1000, 2400, 6000, 15000];
export const LIMIT = 12;

/** Preset: nama tampil dan penguatan per pita, urut sesuai BANDS. */
export const PRESETS = {
  datar: ['Datar', [0, 0, 0, 0, 0, 0, 0]],
  bass: ['Bass', [7, 5, 1, 0, 0, 1, 2]],
  vokal: ['Vokal', [-2, -1, 2, 4, 4, 2, 0]],
  film: ['Film', [5, 3, 0, 1, 3, 3, 2]],
  malam: ['Malam', [-3, -1, 1, 2, 1, -2, -4]],
  // Mendekati karakter Harman Kardon: bass hangat, vokal jelas, treble halus. Diturunkan dari kurva target Harman
  // (bass naik, tengah rata, sedikit presence di 2,4 kHz, treble turun pelan); bukan salinan DSP aslinya, jadi setel selera lewat slider.
  harman: ['Harman', [4.5, 2.5, -0.5, 0, 1.5, -1, -3]],
};

/** Penguatan yang aman: tepat 7 angka, dibulatkan ke 0,5 dB, dalam ±LIMIT. Selain itu null. */
export function cleanGains(gains) {
  if (!Array.isArray(gains) || gains.length !== BANDS.length) return null;
  const out = gains.map((g) => (Number.isFinite(Number(g)) ? Math.round(Math.min(LIMIT, Math.max(-LIMIT, Number(g))) * 2) / 2 : NaN));
  return out.some(Number.isNaN) ? null : out;
}

/** Preset yang persis sama dengan penguatan ini, atau 'custom'. */
export const presetOf = (gains) => Object.entries(PRESETS).find(([, [, g]]) => g.every((v, i) => v === gains[i]))?.[0] ?? 'custom';

/** Penguatan sebelum EQ supaya pita yang dinaikkan tidak membuat suara pecah. */
export const preamp = (gains) => 0 - Math.max(0, ...gains) || 0;

/** Isi file Equalizer APO (oneLink.txt). Mati: tanpa filter, suara tetap seperti aslinya. */
export function apoConfig(gains, enabled) {
  const head = '# Dibuat oleh Olyzano Link. Diubah dari halaman Pintasan atau app Olyzano Link di HP.';
  if (!enabled) return `${head}\n# Equalizer mati.\n`;
  return `${head}\nPreamp: ${preamp(gains).toFixed(1)} dB\nGraphicEQ: ${BANDS.map((f, i) => `${f} ${gains[i].toFixed(1)}`).join('; ')}\n`;
}

const INCLUDE = 'Include: oneLink.txt';
/** config.txt Equalizer APO dengan baris Include oneLink (ditambahkan sekali, sisanya tidak diubah). */
export function withInclude(config) {
  const text = String(config ?? '');
  if (text.split(/\r?\n/).some((l) => l.trim().toLowerCase() === INCLUDE.toLowerCase())) return text;
  return `${text}${text && !text.endsWith('\n') ? '\r\n' : ''}${INCLUDE}\r\n`;
}

/** Preset EasyEffects (format JSON preset keluaran) dengan satu equalizer 7 pita. */
export function easyEffectsPreset(gains, enabled) {
  const side = Object.fromEntries(BANDS.map((f, i) => [`band${i}`, {
    frequency: f, gain: enabled ? gains[i] : 0, mode: 'RLC (BT)', mute: false, q: 1.2, slope: 'x1', solo: false, type: 'Bell',
  }]));
  return {
    output: {
      blocklist: [],
      'equalizer#0': {
        balance: 0, bypass: !enabled, 'input-gain': enabled ? preamp(gains) : 0, 'output-gain': 0,
        mode: 'IIR', 'num-bands': BANDS.length, 'split-channels': false, left: side, right: side,
      },
      plugins_order: ['equalizer#0'],
    },
  };
}

// ---------- Menerapkan ke sistem ----------

async function apoDir() {
  try {
    const { stdout } = await run('reg', ['query', 'HKLM\\SOFTWARE\\EqualizerAPO', '/v', 'ConfigPath'], { timeout: 4000, windowsHide: true });
    const m = stdout.match(/ConfigPath\s+REG_\w+\s+(.+)/);
    if (m && existsSync(m[1].trim())) return m[1].trim();
  } catch { /* belum terpasang */ }
  const fallback = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'EqualizerAPO', 'config');
  return existsSync(fallback) ? fallback : null;
}

const FLATPAK = 'com.github.wwmm.easyeffects';
async function easyEffects() {
  try {
    await run('easyeffects', ['--version'], { timeout: 4000 });
    const home = homedir();
    return { cmd: ['easyeffects'], dirs: [path.join(home, '.local', 'share', 'easyeffects', 'output'), path.join(home, '.config', 'easyeffects', 'output')] };
  } catch { /* coba flatpak */ }
  try {
    await run('flatpak', ['info', FLATPAK], { timeout: 4000 });
    const base = path.join(homedir(), '.var', 'app', FLATPAK);
    return { cmd: ['flatpak', 'run', FLATPAK], dirs: [path.join(base, 'data', 'easyeffects', 'output'), path.join(base, 'config', 'easyeffects', 'output')] };
  } catch {
    return null;
  }
}

/** Mesin EQ yang tersedia di laptop ini: { backend, ready, hint }. */
export async function detect(platform = process.platform) {
  if (platform === 'win32') {
    const dir = await apoDir();
    return dir ? { backend: 'Equalizer APO', ready: true }
      : { backend: 'Equalizer APO', ready: false, hint: 'Pasang Equalizer APO (gratis) dan pilih perangkat speaker laptop saat memasangnya, lalu buka lagi halaman ini.' };
  }
  if (platform === 'linux') {
    return (await easyEffects()) ? { backend: 'EasyEffects', ready: true }
      : { backend: 'EasyEffects', ready: false, hint: 'Pasang EasyEffects (PipeWire), misalnya dari Flathub atau paket distro, lalu buka lagi halaman ini.' };
  }
  return { backend: null, ready: false, hint: 'Equalizer laptop baru tersedia di Windows dan Linux.' };
}

/** EasyEffects sedang berjalan? */
export const running = () => run('pgrep', ['-x', 'easyeffects']).then(() => true, () => false);

/** Terapkan EQ ke sistem. Melempar galat dengan pesan yang bisa dibaca jika gagal. */
export async function apply(gains, enabled, platform = process.platform) {
  if (platform === 'win32') {
    const dir = await apoDir();
    if (!dir) throw new Error('Equalizer APO belum terpasang');
    try {
      writeFileSync(path.join(dir, 'oneLink.txt'), apoConfig(gains, enabled));
      const config = path.join(dir, 'config.txt');
      const before = existsSync(config) ? readFileSync(config, 'utf8') : '';
      const after = withInclude(before);
      if (after !== before) writeFileSync(config, after);
    } catch (e) {
      if (e.code === 'EACCES' || e.code === 'EPERM') throw new Error(`Folder Equalizer APO tidak bisa ditulis. Beri izin tulis untuk akun ini di ${dir}.`);
      throw e;
    }
    return;
  }
  if (platform === 'linux') {
    const ee = await easyEffects();
    if (!ee) throw new Error('EasyEffects belum terpasang');
    const json = JSON.stringify(easyEffectsPreset(gains, enabled), null, 2);
    // Tulis ke satu folder saja: yang induknya ada (versi baru memakai folder data). Menulis ke dua folder
    // membuat EasyEffects "memigrasi" folder lama tiap kali.
    const dir = ee.dirs.find((d) => existsSync(path.dirname(d))) ?? ee.dirs[0];
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'oneLink.json'), json);
    if (!await running()) {
      spawn(ee.cmd[0], [...ee.cmd.slice(1), '--service-mode'], { detached: true, stdio: 'ignore' }).unref();
      await new Promise((r) => setTimeout(r, 4000)); // tunggu EasyEffects siap menerima perintah
    }
    await run(ee.cmd[0], [...ee.cmd.slice(1), '-l', 'oneLink'], { timeout: 8000 });
    return;
  }
  throw new Error('Equalizer laptop baru tersedia di Windows dan Linux');
}
