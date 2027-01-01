import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { appFolder } from './folder.js';

test('folder lama tetap dipakai, pemasangan baru memakai nama baru', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'folder-'));
  try {
    assert.equal(appFolder(root), path.join(root, 'Olyzano Link'));
    assert.equal(appFolder(root, ' Screenshot'), path.join(root, 'Olyzano Link Screenshot'));
    mkdirSync(path.join(root, 'oneLink'));
    assert.equal(appFolder(root), path.join(root, 'oneLink'));
    assert.equal(appFolder(root, ' Screenshot'), path.join(root, 'Olyzano Link Screenshot'));
  } finally { rmSync(root, { recursive: true, force: true }); }
});
