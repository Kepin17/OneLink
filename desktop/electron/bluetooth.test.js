import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanPhone, lowBattery, merge, parseInfo, setConnected } from './bluetooth.js';

test('parseInfo membaca nama, jenis, status dan baterai', () => {
  const text = 'Device AA:BB:CC:DD:EE:01 (public)\n\tName: EDIFIER W60\n\tAlias: Headset Saya\n\tIcon: audio-headset\n\tPaired: yes\n\tConnected: yes\n\tBattery Percentage: 0x14 (20)\n';
  assert.deepEqual(parseInfo('AA:BB:CC:DD:EE:01', text), { mac: 'AA:BB:CC:DD:EE:01', name: 'Headset Saya', type: 'Headset', audio: true, paired: true, connected: true, battery: 20 });
  const mouse = parseInfo('AA:BB:CC:DD:EE:FF', '\tName: MX\n\tIcon: input-mouse\n\tConnected: no\n');
  assert.deepEqual([mouse.name, mouse.type, mouse.connected, mouse.battery], ['MX', 'Mouse', false, null]);
});

const dev = (mac, o) => ({ mac, name: mac, type: 'Headset', audio: true, paired: true, connected: false, battery: null, ...o });
const [A, B, C, D] = ['AA', 'BB', 'CC', 'DD'].map((x) => `${x}:00:00:00:00:01`);

test('merge: headset yang sama di HP dan laptop jadi satu baris', () => {
  const phone = cleanPhone([{ mac: A.toLowerCase(), name: 'Buds', connected: true, battery: 70 }, { mac: D, name: 'Jam', connected: true, battery: -1 }, { mac: 'ngawur' }]);
  const out = merge([dev(A), dev(B, { connected: true, battery: 90 }), dev(C, { audio: false, type: 'Mouse' })], phone);
  assert.deepEqual(out.map((d) => [d.mac, d.connected, d.onPhone, d.battery]), [[B, true, false, 90], [A, false, true, 70], [D, false, true, null]]);
  assert.equal(cleanPhone(undefined), null);
  assert.equal(merge([dev(A)], null).length, 1);
});

test('lowBattery: sekali per penurunan, siap lagi setelah diisi', () => {
  const told = new Set();
  const at = (battery) => lowBattery(told, [dev(A, { connected: true, battery })], 20).length;
  assert.deepEqual([at(30), at(20), at(18), at(23), at(19), at(60), at(20)], [0, 1, 0, 0, 0, 0, 1]);
});

test('setConnected menolak alamat yang bukan MAC', async () => {
  await assert.rejects(setConnected('--help', true), /tidak valid/);
});
