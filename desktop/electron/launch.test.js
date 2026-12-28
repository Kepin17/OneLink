// Uji jalan: buka aplikasi Electron sungguhan (build dist/ dulu) dan pastikan tidak crash saat mulai.
// Butuh layar; di Linux tanpa layar dipakai xvfb-run jika ada. Dilewati jika keduanya tidak ada.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const has = (cmd) => spawnSync('sh', ['-c', `command -v ${cmd}`]).status === 0;
const headless = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY;
const skip = headless && !has('xvfb-run') ? 'tidak ada layar dan tidak ada xvfb-run' : false;

test('aplikasi desktop bisa dibuka tanpa crash', { skip, timeout: 120_000 }, () => {
  execFileSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'error'], { cwd: root, stdio: 'pipe' });
  assert.ok(existsSync(path.join(root, 'dist/index.html')));
  const electron = createRequire(import.meta.url)('electron'); // path ke binari Electron
  const args = ['--no-sandbox', '--disable-gpu', root];
  const [cmd, argv] = headless ? ['xvfb-run', ['-a', electron, ...args]] : [electron, args];
  const r = spawnSync(cmd, argv, { cwd: root, env: { ...process.env, XDG_CONFIG_HOME: mkdtempSync(path.join(tmpdir(), 'onelink-uji-')), ONELINK_SMOKE: '1', // pengaturan sendiri: oneLink yang sedang terbuka tidak terganggu
    ELECTRON_ENABLE_LOGGING: '0' }, encoding: 'utf8', timeout: 60_000 });
  const out = `${r.stdout}\n${r.stderr}`;
  assert.equal(r.status, 0, out.split('\n').filter((l) => /SMOKE|Error|error:/i.test(l)).slice(0, 10).join('\n'));
  assert.match(out, /SMOKE OK/);
});
