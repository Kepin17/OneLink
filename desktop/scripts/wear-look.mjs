// Menyalin warna gelap (shared/theme.js) dan ikon garis (shared/icons.js) ke app jam sebagai Kotlin, supaya sumbernya tetap satu.
// Jalankan `node scripts/wear-look.mjs` di folder desktop setelah mengubah warna atau ikon yang dipakai jam.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import icons from '../../shared/icons.js';
import theme from '../../shared/theme.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const USED = ['back', 'bell', 'camera', 'check', 'clock', 'close', 'flip', 'lock', 'minus', 'monitor', 'moon', 'next', 'pause', 'phone', 'play', 'plus', 'previous', 'settings', 'skip', 'spark', 'unlock', 'volume'];
const COLORS = ['card', 'text', 'muted', 'accent', 'link', 'wash', 'object', 'good', 'bad', 'caution'];
writeFileSync(path.join(root, 'mobile/android/wear/src/main/java/com/onelink/wear/Look.kt'), `package com.onelink.wear

// Dibuat oleh desktop/scripts/wear-look.mjs dari shared/theme.js dan shared/icons.js, jangan diubah dengan tangan.
object Look {
${COLORS.map((c) => `  const val ${c.toUpperCase()} = 0xFF${theme.dark[c].slice(1).toUpperCase()}.toInt()`).join('\n')}

  val ICONS = mapOf(
${USED.map((n) => `    "${n}" to "${icons[n]}",`).join('\n')}
  )
}
`);
