// Screenshot HP otomatis: nama file dan penghapusan setelah 24 jam, hanya di folder sendiri.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, utimesSync, symlinkSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as S from './shots.js';

test('shotName memberi nama unik', () => {
  const at = new Date(2026, 11, 21, 9, 5, 7).getTime();
  assert.equal(S.shotName(at, 'png'), 'Screenshot HP 2026-12-21 09.05.07.png');
  assert.equal(S.shotName(at, 'jpeg', new Set(['Screenshot HP 2026-12-21 09.05.07.jpg'])), 'Screenshot HP 2026-12-21 09.05.07 (2).jpg');
});

test('expiredShots hanya memilih file biasa yang lebih tua dari 24 jam', () => {
  const now = 100 * 3600_000;
  assert.deepEqual(S.expiredShots([
    { name: 'lama.png', isFile: true, mtimeMs: now - 25 * 3600_000 },
    { name: 'baru.png', isFile: true, mtimeMs: now - 23 * 3600_000 },
    { name: 'folder', isFile: false, mtimeMs: now - 99 * 3600_000 },
    { name: 'rusak', isFile: true },
  ], now), ['lama.png']);
});

test('cleanShots menghapus yang kedaluwarsa, tidak menyentuh subfolder, tautan atau isi di luar folder', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'onelink-shots-'));
  const dir = path.join(root, 'Olyzano Link Screenshot');
  const outside = path.join(root, 'penting.png');
  mkdirSync(path.join(dir, 'sub'), { recursive: true });
  writeFileSync(outside, 'x');
  for (const f of ['lama.png', 'baru.png', 'sub/lama-juga.png']) writeFileSync(path.join(dir, f), 'x');
  symlinkSync(outside, path.join(dir, 'tautan.png'));
  const old = (Date.now() - 30 * 3600_000) / 1000;
  for (const f of [path.join(dir, 'lama.png'), path.join(dir, 'sub/lama-juga.png'), outside]) utimesSync(f, old, old);
  try {
    assert.equal(S.cleanShots(dir), 1);
    assert.deepEqual(readdirSync(dir).sort(), ['baru.png', 'sub', 'tautan.png']);
    assert.ok(existsSync(path.join(dir, 'sub/lama-juga.png')));
    assert.ok(existsSync(outside));
    assert.equal(S.cleanShots(path.join(root, 'tidak-ada')), 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
