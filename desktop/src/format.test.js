import test from 'node:test';
import assert from 'node:assert/strict';
import { batteryLabel, codeLeft, formatDate } from './format.js';
import { parseBattery } from '../electron/adb.js';

test('batteryLabel', () => {
  assert.equal(batteryLabel({ level: 82, charging: true, full: false }), 'Baterai 82% · Mengecas');
  assert.equal(batteryLabel(parseBattery('  level: 40\n  scale: 50\n  status: 3\n')), 'Baterai 80%');
  assert.equal(batteryLabel(parseBattery('  level: 100\n  status: 5\n')), 'Baterai 100% · Penuh');
  assert.equal(batteryLabel(null), null);
});

test('formatDate', () => {
  assert.match(formatDate(Date.parse('2026-12-20T10:00:00')), /20 Des 2026/);
  assert.equal(formatDate(0), '');
});

test('codeLeft: sisa waktu kode', () => {
  assert.equal(codeLeft(60_000, 0), 'Berlaku 1:00');
  assert.equal(codeLeft(42_100, 0), 'Berlaku 0:43');
  assert.equal(codeLeft(1000, 5000), 'Kode kedaluwarsa');
});
