import test from 'node:test';
import assert from 'node:assert/strict';
import { buckets, fmtDuration, summarize } from '../../shared/usage.js';

const M = 60_000;

test('fmtDuration', () => {
  assert.equal(fmtDuration(59 * M), '59 mnt');
  assert.equal(fmtDuration(125 * M), '2 j 5 mnt');
  assert.equal(fmtDuration(-5), '0 mnt');
});

test('summarize: mengisi, sesi, dan persen turun', () => {
  // turun 90 -> 80, dicolok (sesi 1) 80 -> 95 selama 30 mnt, dicabut, turun 95 -> 90, dicolok lagi (sesi 2)
  const s = [[0, 90, 0], [15 * M, 80, 0], [30 * M, 80, 1], [60 * M, 95, 0], [75 * M, 90, 1], [90 * M, 92, 1]];
  assert.deepEqual(summarize(s), { chargeMs: 30 * M + 15 * M, drop: 10 + 5, sessions: 2 });
  assert.deepEqual(summarize([[0, 50, 1], [10 * M, 60, 1]]), { chargeMs: 10 * M, drop: 0, sessions: 1 });
  // jeda panjang (HP mati) dibatasi 30 menit
  assert.equal(summarize([[0, 50, 1], [600 * M, 60, 0]]).chargeMs, 30 * M);
});

test('buckets: titik terakhir tiap kotak, kosong jadi null', () => {
  const b = buckets([[1 * M, 70, 0], [20 * M, 68, 1], [95 * M, 60, 0]], 0, 4);
  assert.deepEqual(b, [{ level: 68, charging: true }, null, null, { level: 60, charging: false }]);
});
