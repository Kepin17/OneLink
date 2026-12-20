import test from 'node:test';
import assert from 'node:assert/strict';
import { ago, batteryPath, bytes } from './chart.js';

test('batteryPath menskalakan level dan waktu', () => {
  const now = 6 * 3600_000;
  const p = batteryPath([{ t: 0, level: 100 }, { t: now, level: 0 }], { w: 104, h: 54, now, pad: 2 });
  assert.match(p.line, /^M2,2 C/);
  assert.deepEqual(p.last, { x: 102, y: 52 });
  assert.match(p.area, /Z$/);
  assert.equal(batteryPath([{ t: now, level: 50 }], { w: 100, h: 50, now }), null);
  // titik di luar jendela waktu diabaikan
  assert.equal(batteryPath([{ t: -1, level: 50 }, { t: now, level: 40 }], { w: 100, h: 50, now }), null);
});

test('bytes dan ago', () => {
  assert.equal(bytes(84e9), '84 GB');
  assert.equal(bytes(128e9), '128 GB');
  assert.equal(bytes(3.14e9), '3.1 GB');
  assert.equal(bytes(512e6), '512 MB');
  assert.equal(bytes(null), '–');
  assert.equal(bytes(8 * 1024 ** 3, true), '8 GB');
  assert.equal(ago(1000, 20_000), 'baru saja');
  assert.equal(ago(0, 5 * 60_000), '5 mnt lalu');
});
