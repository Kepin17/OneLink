// Lanjut di perangkat lain. Video yang dibuka di browser laptop ditawarkan ke HP, dan Buds berpindah ke HP saat ada telepon.
// Tidak mengimpor electron supaya bisa diuji. Linux saja.
import { withTimestamp } from './remote.js';

// ---------- Video di laptop, dilanjutkan di HP ----------
// Alamat halamannya hanya diberikan oleh ekstensi browser Plasma Integration. Tanpa ekstensi itu tidak ada yang ditawarkan.
// Ekstensinya tidak berjalan di jendela Incognito, kecuali pengguna sendiri mengizinkannya di browser.

const BROWSER = /\.plasma-browser-integration/;

/** Video dari daftar pemutar: { player, url, site, title, playing, position (detik) }, atau null. */
export function pickVideo(players) {
  const open = players.filter((p) => BROWSER.test(p.name) && ['Playing', 'Paused'].includes(p.status));
  for (const p of open.sort((a, b) => Number(b.status === 'Playing') - Number(a.status === 'Playing'))) {
    let u = null;
    try { u = new URL(p.url); } catch { continue; }
    if (!['http:', 'https:'].includes(u.protocol) || !u.hostname.includes('.')) continue;
    const site = u.hostname.replace(/^(www|m)\./, '');
    return { player: p.name, url: u.toString(), site: /(^|\.)youtube\.com$/.test(site) ? 'YouTube' : site, title: p.title || site, playing: p.status === 'Playing', position: Math.max(0, Math.floor(p.position || 0)) };
  }
  return null;
}

/**
 * Tawarkan video yang sama sekali saja. Kabar baru hanya saat videonya berganti, dijeda, atau diputar lagi, dan selalu menggantikan
 * yang lama, jadi HP tidak dibanjiri notifikasi. Video baru harus terlihat dua kali berturut turut, supaya yang hanya dilewati tidak ikut.
 */
export function createHandoff({ read, pause, tell }) {
  let told = '', seen = '';
  const drop = () => { if (told) tell({ kind: 'video-gone' }); told = seen = ''; };
  return {
    async step(enabled) {
      const v = enabled ? await read().catch(() => null) : null;
      if (!v) return drop();
      const key = `${v.url} ${v.playing}`;
      if (key !== told && v.url === seen) {
        told = key;
        tell({ kind: 'video', url: withTimestamp(v.url, v.position), site: v.site, title: v.title.slice(0, 200), playing: v.playing, position: v.position });
      }
      seen = v.url;
      return undefined;
    },
    /** HP menekan Lanjutkan: alamat dengan detik yang sekarang, dan videonya dijeda di laptop. Hanya untuk yang sudah ditawarkan. */
    async take(enabled) {
      const v = enabled && told ? await read().catch(() => null) : null;
      if (!v || !told.startsWith(`${v.url} `)) throw new Error('Videonya sudah ditutup di laptop');
      if (v.playing) await pause(v.player).catch(() => {});
      return { url: withTimestamp(v.url, v.position) };
    },
    /** HP baru tersambung: tawarannya dikirim lagi. */
    again() { told = ''; },
  };
}

// ---------- Buds berpindah saat ada telepon ----------

const OWN = ['plasmashell', 'pacat', 'parec', 'cava']; // pengukur suara, bukan rapat

/** App lain sedang merekam dari mikrofon. outputs dan sources: JSON dari pactl. */
export function micBusy(outputs, sources) {
  const monitors = new Set(sources.filter((s) => s.name.endsWith('.monitor')).map((s) => s.index));
  return outputs.some((o) => {
    const p = o.properties ?? {};
    const program = p['application.process.binary'];
    return program && !OWN.includes(program) && p['stream.monitor'] !== 'true' && !monitors.has(o.source) && !o.corked;
  });
}

const HEAD = ['Headset', 'Headphone'];

/**
 * Android tidak mengizinkan app menyambungkan headset. Yang bisa dilakukan: laptop melepasnya, lalu headset atau HP menyambung sendiri.
 * bt: { list, setConnected }, onPhone(mac): sudah tersambung ke HP. pause mengembalikan yang dilepas, play mengambilnya lagi.
 */
export function createMove({ bt, meeting, onPhone, options, told, wait = (ms) => new Promise((r) => { setTimeout(r, ms); }) }) {
  /** true jika semuanya sudah kembali ke laptop. */
  const back = async (macs) => {
    let all = true;
    for (const mac of macs) {
      // Tepat setelah telepon ditutup headsetnya sering masih dipegang HP, jadi dicoba beberapa kali
      let here = false;
      for (let i = 0; i < 4 && !here; i++) {
        here = await bt.setConnected(mac, true).then(() => true, () => false);
        if (!here) await wait(3000);
      }
      all &&= here;
    }
    return all;
  };
  return {
    async pause() {
      if (options().meeting && await meeting().catch(() => true)) return [];
      const found = (await bt.list()).devices.filter((d) => d.audio && d.connected && HEAD.includes(d.type));
      const macs = [];
      for (const d of found) {
        if (await onPhone(d.mac).catch(() => false)) continue; // tersambung ke dua perangkat sekaligus, tidak perlu dipindah
        if (await bt.setConnected(d.mac, false).then(() => true, () => false)) { macs.push(d.mac); told(d.name, () => back([d.mac])); }
      }
      return macs;
    },
    play: async (macs) => (options().back ? back(macs) : !macs.length),
  };
}
