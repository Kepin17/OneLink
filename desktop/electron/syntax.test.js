// Pastikan setiap file bisa diurai sebelum aplikasi dijalankan.
// Tes lain tidak memuat device.js dan main.js (keduanya butuh Electron), jadi galat sintaks di sana,
// mis. fungsi yang dideklarasikan dua kali setelah merge, dulu baru ketahuan saat aplikasi crash.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'rolldown/experimental';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = (dir, re) => readdirSync(path.join(root, dir), { recursive: true })
  .filter((f) => re.test(f) && !f.includes('node_modules')).map((f) => path.join(root, dir, f));

test('semua file electron lolos node --check', () => {
  const list = files('electron', /\.(c|m)?js$/);
  assert.ok(list.some((f) => f.endsWith('device.js')) && list.some((f) => f.endsWith('main.js')));
  for (const f of list) {
    try {
      execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
    } catch (e) {
      assert.fail(`${path.relative(root, f)}:\n${e.stderr}`);
    }
  }
});

test('semua file antarmuka (src) bisa diurai, termasuk JSX', () => {
  for (const f of files('src', /\.(js|jsx)$/)) {
    // Parser bawaan Vite (oxc) dengan cek semantik: menangkap JSX rusak dan nama yang dideklarasikan dua kali
    const { errors } = parseSync(f, readFileSync(f, 'utf8'), { sourceType: 'module', showSemanticErrors: true });
    assert.deepEqual(errors.map((e) => e.message), [], path.relative(root, f));
  }
});
