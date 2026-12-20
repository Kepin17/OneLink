import test from 'node:test';
import assert from 'node:assert/strict';
import { availableModes, connectionMode, linksLabel, mergeDevices } from './devices.js';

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

test('mode WiFi mengutamakan jalur WiFi walau kabel tercolok', () => {
  const [d] = mergeDevices([
    { serial: 'R5', id: 'R5', status: 'ready', mode: 'wifi' },
    { serial: '10.0.0.2:5555', id: 'R5', status: 'ready', mode: 'wifi' },
  ]);
  assert.equal(d.serial, '10.0.0.2:5555');
  assert.equal(connectionMode(d), 'wifi');
  const [t] = mergeDevices([{ serial: 'R5', id: 'R5', status: 'ready' }, { serial: '10.0.0.2:5555', id: 'R5', status: 'ready' }]);
  assert.equal(t.serial, 'R5');
  assert.equal(connectionMode(t), 'turbo');
  assert.equal(connectionMode(mergeDevices([{ serial: 'R5', id: 'R5', status: 'ready' }])[0]), 'kabel');
});

test('Turbo hanya bisa dipilih saat kabel dan WiFi tersambung', () => {
  const both = mergeDevices([{ serial: 'R5', id: 'R5', status: 'ready' }, { serial: '10.0.0.2:5555', id: 'R5', status: 'ready' }])[0];
  assert.deepEqual(availableModes(both), { turbo: true, kabel: true, wifi: true });
  const usb = mergeDevices([{ serial: 'R5', id: 'R5', status: 'ready', mode: 'turbo' }])[0];
  assert.deepEqual(availableModes(usb), { turbo: false, kabel: true, wifi: true });
  assert.equal(connectionMode(usb), 'kabel'); // Turbo tersimpan, tapi WiFi sedang tidak tersambung
  const wifi = mergeDevices([{ serial: '10.0.0.2:5555', id: 'R5', status: 'ready' }])[0];
  assert.deepEqual(availableModes(wifi), { turbo: false, kabel: false, wifi: true });
});
