import test from 'node:test';
import assert from 'node:assert/strict';
import { createMicDsp, softLimit } from './micdsp.js';

const chunk = (fn) => { const b = Buffer.alloc(1920); for (let i = 0; i < 960; i++) b.writeInt16LE(Math.round(fn(i) * 32767), i * 2); return b; };
const rms = (b) => Math.sqrt([...Array(b.length >> 1).keys()].reduce((s, i) => s + (b.readInt16LE(i * 2) / 32768) ** 2, 0) / (b.length >> 1));
const run = (dsp, fn, n) => { let last; for (let k = 0; k < n; k++) last = dsp.process(chunk((i) => fn(k * 960 + i))); return last; };

test('suara kecil dinaikkan ke tingkat bicara tanpa melewati batas', () => {
  const out = run(createMicDsp(), (i) => 0.02 * Math.sin(i * 0.1), 200); // sinus 600 Hz, RMS 0,014
  assert.ok(rms(out) > 0.1 && rms(out) < 0.2, `rms ${rms(out)}`);
  for (let i = 0; i < out.length; i += 2) assert.ok(Math.abs(out.readInt16LE(i)) < 32768);
});

test('derau hening tidak dikuatkan dan malah diredam', () => {
  const noise = (i) => 0.002 * Math.sin(i * 1.3);
  const out = run(createMicDsp(), noise, 100);
  assert.ok(rms(out) < 0.0015, `rms ${rms(out)}`);
});

test('dengung searah (DC) dibuang dan suara keras dibatasi halus', () => {
  const out = run(createMicDsp(), (i) => 0.2 + 0.75 * Math.sin(i * 0.05), 40);
  let max = 0; let mean = 0;
  for (let i = 0; i < out.length; i += 2) { max = Math.max(max, Math.abs(out.readInt16LE(i))); mean += out.readInt16LE(i); }
  assert.ok(max <= 32767);
  assert.ok(Math.abs(mean / (out.length / 2)) < 2500, 'DC hilang');
  assert.ok(softLimit(0.5) === 0.5 && softLimit(5) <= 1 && softLimit(0.9) > 0.85 && softLimit(0.9) < 0.9);
});
