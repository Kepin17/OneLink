import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createUpdate, PART } from './update.js';

test('APK dikirim utuh per potongan, dan versi yang berubah ditolak', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'onelink-update-'));
  const apk = path.join(dir, 'onelink.apk');
  const meta = path.join(dir, 'onelink.json');
  const { answer } = createUpdate(apk, meta);
  assert.deepEqual(answer({}), { code: 0 });
  const bytes = randomBytes(PART + 123);
  writeFileSync(apk, bytes);
  writeFileSync(meta, JSON.stringify({ elements: [{ versionCode: 7 }] }));
  const info = answer({});
  assert.equal(info.code, 7);
  assert.equal(info.size, bytes.length);
  assert.equal(info.sha, createHash('sha256').update(bytes).digest('hex'));
  assert.ok(Buffer.concat([answer({ from: 0, code: 7 }), answer({ from: PART, code: 7 })]).equals(bytes));
  assert.throws(() => answer({ from: 0, code: 6 }), /berubah/);
  for (const from of [-1, 1.5, bytes.length]) assert.throws(() => answer({ from, code: 7 }));
  rmSync(dir, { recursive: true, force: true });
});
