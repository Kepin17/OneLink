// Menyalin warna (shared/theme.js) dan ikon garis (shared/icons.js) ke One Camera sebagai Kotlin, supaya sumbernya tetap satu.
// Jalankan `node camera/alat/rupa.mjs` setelah mengubah warna atau ikon yang dipakai kamera.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// shared/ tidak punya package.json, jadi dibaca sebagai modul lewat teksnya
const load = async (f) => (await import(`data:text/javascript,${encodeURIComponent(readFileSync(path.join(root, 'shared', f), 'utf8'))}`)).default;
const theme = await load('theme.js');
const shared = await load('icons.js');
// Ikon khusus kamera, gaya garis yang sama
const own = {
  boltoff: 'M10.2 6.9l2.8-3.9l-1 7.5h5.5l-2.7 3.8M13.2 16.5l-3.2 4.5l1-7.5h-5.5l2.6-3.6M4 4l16 16',
  compare: 'M12 3.5v17M9 6h-3.5a1.5 1.5 0 0 0-1.5 1.5v9a1.5 1.5 0 0 0 1.5 1.5h3.5M15 6h3.5a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-3.5',
  dial: 'M4 16.5a8.5 8.5 0 1 1 16 0M12 14.5l3.5-5M4.5 19.5h15',
  flip: 'M5 9.5a7.5 7.5 0 0 1 13.2-2.2M18.8 3.8v3.8h-3.8M19 14.5a7.5 7.5 0 0 1-13.2 2.2M5.2 20.2v-3.8h3.8',
  grid: 'M5.5 4h13a1.5 1.5 0 0 1 1.5 1.5v13a1.5 1.5 0 0 1-1.5 1.5h-13a1.5 1.5 0 0 1-1.5-1.5v-13a1.5 1.5 0 0 1 1.5-1.5zM9.3 4v16M14.7 4v16M4 9.3h16M4 14.7h16',
  hand: 'M12 3v3M12 18v3M3 12h3M18 12h3M12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z',
  hash: 'M9.5 4l-2 16M16.5 4l-2 16M4.5 9h15.5M4 15h15.5',
  palm: 'M8 13v-6.5a1.4 1.4 0 0 1 2.8 0v4.5M10.8 10.8v-6.3a1.4 1.4 0 0 1 2.8 0v6.3M13.6 11v-5a1.4 1.4 0 0 1 2.8 0v8.5a6.2 6.2 0 0 1-6.2 6.2c-2.6 0-4-1.2-5.3-3.4l-2-3.4a1.4 1.4 0 0 1 2.4-1.4l2.5 2.8',
  pin: 'M12 21c-4-4.6-6.5-7.6-6.5-11a6.5 6.5 0 0 1 13 0c0 3.4-2.5 6.4-6.5 11zM12 7.7a2.3 2.3 0 1 0 0 4.6a2.3 2.3 0 1 0 0-4.6z',
  shield: 'M12 3l7.5 3v5.5c0 4.6-3 7.9-7.5 9.5c-4.5-1.6-7.5-4.9-7.5-9.5v-5.5z',
  trail: 'M3.5 17c4.5-1 6-9 10.5-10M6.5 20.5c4.5-1 6.5-9 11-10M18.5 3.5v4M16.5 5.5h4',
  upright: 'M9 7h6a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zM12 15.5v-5M10.3 12l1.7-1.7l1.7 1.7M4 9a9 9 0 0 1 5-5M20 15a9 9 0 0 1-5 5',
  gimbal: 'M9.5 3.5h5a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-6.5a1 1 0 0 1 1-1zM12 12v3.5M9.5 15.5h5v4a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1zM5.5 5a7 7 0 0 0 0 5.5M18.5 5a7 7 0 0 1 0 5.5',
  crop: 'M7 3.5v12a1.5 1.5 0 0 0 1.5 1.5h12M3.5 7h12a1.5 1.5 0 0 1 1.5 1.5v12',
  turn: 'M19 12a7 7 0 1 1-2.4-5.3M19.2 3.6v4h-4',
  watch: 'M12 6.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11zM9 7.4l.6-3.9h4.8l.6 3.9M9 16.6l.6 3.9h4.8l.6-3.9M12 9.8v2.4l1.5 1',
  type: 'M5 7.5v-2.5h14v2.5M12 5v14M9 19h6',
  lens: 'M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17zM12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z',
  more: 'M6 11.3a.7.7 0 1 0 0 1.4a.7.7 0 1 0 0-1.4zM12 11.3a.7.7 0 1 0 0 1.4a.7.7 0 1 0 0-1.4zM18 11.3a.7.7 0 1 0 0 1.4a.7.7 0 1 0 0-1.4z',
  stack: 'M9 8.5h9a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5h-9a1.5 1.5 0 0 1-1.5-1.5v-8.5a1.5 1.5 0 0 1 1.5-1.5zM4.5 15v-9a1.8 1.8 0 0 1 1.8-1.8h9.2',
};
const icons = { ...shared, ...own };
const USED = ['archive', 'back', 'bolt', 'boltoff', 'camera', 'check', 'clock', 'close', 'compare', 'crop', 'dial', 'flip', 'gimbal', 'grid', 'hand', 'hash', 'info', 'lens', 'lock', 'mic', 'monitor', 'moon', 'more', 'next', 'palm', 'pause', 'phone', 'pin', 'play', 'scan', 'share', 'shield', 'stack', 'sun', 'trail', 'trash', 'turn', 'type', 'upright', 'user', 'video', 'watch'];
const COLORS = ['window', 'card', 'text', 'muted', 'line', 'tile', 'accent', 'link', 'wash', 'object', 'good', 'bad'];
const hex = (v) => { const m = v.match(/rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/); return m ? [Math.round(m[4] * 255), m[1], m[2], m[3]].map((n) => (+n).toString(16).padStart(2, '0')).join('').toUpperCase() : `FF${v.slice(1).toUpperCase()}`; };
writeFileSync(path.join(root, 'camera/app/src/main/java/com/onecamera/Look.kt'), `package com.onecamera

// Dibuat oleh camera/alat/rupa.mjs dari shared/theme.js dan shared/icons.js, jangan diubah dengan tangan.
class Palette(${COLORS.map((c) => `val ${c === 'object' ? 'outline' : c}: Int`).join(', ')})

object Look {
${['light', 'dark'].map((n) => `  val ${n.toUpperCase()} = Palette(${COLORS.map((c) => `0x${hex(theme[n][c])}${hex(theme[n][c]) > '7FFFFFFF' ? '.toInt()' : ''}`).join(', ')})`).join('\n')}

  val ICONS = mapOf(
${USED.map((n) => { if (!icons[n]) throw Error(`Ikon ${n} tidak ada`); return `    "${n}" to "${icons[n]}",`; }).join('\n')}
  )
}
`);
