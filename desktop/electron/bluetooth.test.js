import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInfo } from './bluetooth.js';

test('parseInfo membaca nama, jenis, status dan baterai', () => {
  const text = 'Device B4:E7:B3:1D:D8:8A (public)\n\tName: EDIFIER W60\n\tAlias: Headset Saya\n\tIcon: audio-headset\n\tPaired: yes\n\tConnected: yes\n\tBattery Percentage: 0x14 (20)\n';
  assert.deepEqual(parseInfo('B4:E7:B3:1D:D8:8A', text), { mac: 'B4:E7:B3:1D:D8:8A', name: 'Headset Saya', type: 'Headset', connected: true, battery: 20 });
  const mouse = parseInfo('AA:BB:CC:DD:EE:FF', '\tName: MX\n\tIcon: input-mouse\n\tConnected: no\n');
  assert.deepEqual([mouse.name, mouse.type, mouse.connected, mouse.battery], ['MX', 'Mouse', false, null]);
});
