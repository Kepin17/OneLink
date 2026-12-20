import test from 'node:test';
import assert from 'node:assert/strict';
import { linksLabel, mergeDevices } from './devices.js';

test('mergeDevices menggabungkan kabel dan WiFi dari HP yang sama', () => {
  const list = mergeDevices([
    { serial: '192.168.1.9:5555', id: 'R5', model: 'SM A566B', status: 'ready' },
    { serial: 'R5', id: 'R5', model: 'SM A566B', status: 'ready' },
    { serial: 'X1', id: 'X1', model: 'Pixel', status: 'new' },
  ]);
  assert.equal(list.length, 2);
  assert.equal(list[0].serial, 'R5'); // kabel jadi utama
  assert.deepEqual(list[0].links.map((l) => l.kind), ['usb', 'wifi']);
  assert.equal(linksLabel(list[0].links), 'Kabel + WiFi');
  assert.equal(linksLabel(list[1].links), 'Kabel');
});

test('mergeDevices memilih jalur yang siap lebih dulu', () => {
  const [d] = mergeDevices([
    { serial: 'R5', id: 'R5', status: 'unauthorized' },
    { serial: '10.0.0.2:5555', id: 'R5', status: 'ready' },
  ]);
  assert.equal(d.serial, '10.0.0.2:5555');
});
