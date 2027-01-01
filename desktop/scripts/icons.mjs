// Membuat semua gambar ikon dari satu sumber: ikon garis app HP (dari shared/icons.js) dan logo Olyzano Link.
// Jalankan `npm run icons` di folder desktop setelah mengubah shared/icons.js atau logo di shared/brand.js.
// Electron dipakai sebagai penggambar SVG supaya tidak perlu paket tambahan.
import { app, BrowserWindow } from 'electron';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import icons from '../../shared/icons.js';
import * as brand from '../../shared/brand.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const line = (d) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${d}" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
// Logo hitam di kotak putih, lingkarannya 66% lebar kotak. rx = kelengkungan kotak, garis tipisnya supaya tepinya terlihat di latar putih.
const logo = (rx) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="0.4" y="0.4" width="99.2" height="99.2" rx="${rx}" fill="${brand.paper}" stroke="#808080" stroke-opacity="0.3" stroke-width="0.8"/><path transform="translate(17 17) scale(0.66)" d="${brand.link}" fill="${brand.ink}"/></svg>`;

const jobs = Object.entries(icons).map(([name, d]) => [`mobile/icons/${name}.png`, line(d), 96]);
jobs.push(['desktop/build/icon.png', logo(26), 1024]);
for (const [dpi, size] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
  jobs.push([`mobile/android/app/src/main/res/mipmap-${dpi}/ic_launcher.png`, logo(26), size]);
  jobs.push([`mobile/android/app/src/main/res/mipmap-${dpi}/ic_launcher_round.png`, logo(50), size]);
}

// Tidak memakai await di tingkat atas: Electron baru siap setelah berkas ini selesai dimuat
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('data:text/html,<meta charset=utf-8>');
  mkdirSync(path.join(root, 'mobile/icons'), { recursive: true });
  for (const [file, svg, size] of jobs) {
    const url = await win.webContents.executeJavaScript(`new Promise((ok, no) => {
      const i = new Image();
      i.onerror = no;
      i.onload = () => { const c = document.createElement('canvas'); c.width = c.height = ${size}; c.getContext('2d').drawImage(i, 0, 0, ${size}, ${size}); ok(c.toDataURL()); };
      i.src = 'data:image/svg+xml,' + encodeURIComponent(${JSON.stringify(svg)});
    })`);
    writeFileSync(path.join(root, file), Buffer.from(url.split(',')[1], 'base64'));
  }
  writeFileSync(path.join(root, 'mobile/icons/index.js'),
    `// Dibuat oleh desktop/scripts/icons.mjs, jangan diubah dengan tangan.\n${Object.keys(icons).map((n) => `export { default as ${n} } from './${n}.png';`).join('\n')}\n`);
  console.log(`${jobs.length} gambar dibuat`);
  app.quit();
}).catch((e) => { console.error(e); app.exit(1); });
