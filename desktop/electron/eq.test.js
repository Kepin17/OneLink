import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BANDS, PRESETS, apoConfig, cleanGains, easyEffectsPreset, preamp, presetOf, withInclude } from './eq.js';

test('cleanGains membatasi, membulatkan, dan menolak isi yang salah', () => {
  assert.deepEqual(cleanGains([0, 1.24, -30, 30, '2', 0, 0]), [0, 1, -12, 12, 2, 0, 0]);
  assert.equal(cleanGains([0, 0]), null);
  assert.equal(cleanGains([0, 0, 0, 0, 0, 0, 'x']), null);
  assert.equal(cleanGains('bass'), null);
});

test('preset punya satu angka per pita dan dikenali kembali', () => {
  for (const [id, [, g]] of Object.entries(PRESETS)) {
    assert.equal(g.length, BANDS.length);
    assert.equal(presetOf(g), id);
  }
  assert.equal(presetOf([1, 0, 0, 0, 0, 0, 0]), 'custom');
});

test('apoConfig menulis preamp dan GraphicEQ, atau kosong saat mati', () => {
  const t = apoConfig(PRESETS.bass[1], true);
  assert.match(t, /Preamp: -7\.0 dB/);
  assert.match(t, /GraphicEQ: 60 7\.0; 150 5\.0; 400 1\.0; 1000 0\.0; 2400 0\.0; 6000 1\.0; 15000 2\.0/);
  assert.doesNotMatch(apoConfig(PRESETS.bass[1], false), /GraphicEQ/);
  assert.equal(preamp([-3, -1, 0, 0, 0, 0, 0]), 0);
});

test('withInclude menambah baris Include sekali tanpa mengubah isi lain', () => {
  const once = withInclude('Device: all\r\nPreamp: -3 dB');
  assert.equal(once, 'Device: all\r\nPreamp: -3 dB\r\nInclude: oneLink.txt\r\n');
  assert.equal(withInclude(once), once);
  assert.equal(withInclude(''), 'Include: oneLink.txt\r\n');
});

test('easyEffectsPreset: tujuh pita, bypass saat mati', () => {
  const on = easyEffectsPreset(PRESETS.vokal[1], true)['output']['equalizer#0'];
  assert.equal(on['num-bands'], 7);
  assert.equal(on.left.band3.frequency, 1000);
  assert.equal(on.left.band3.gain, 4);
  assert.equal(on.bypass, false);
  const off = easyEffectsPreset(PRESETS.vokal[1], false)['output']['equalizer#0'];
  assert.equal(off.bypass, true);
  assert.equal(off.left.band3.gain, 0);
});
