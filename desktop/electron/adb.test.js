import test from 'node:test';
import assert from 'node:assert/strict';
import * as a from './adb.js';

test('parseDevices membaca status dan model', () => {
  const out = 'List of devices attached\nR58M usb:1-2 x\nR58M123 device usb:1-2 model:SM_A525F\n192.168.1.5:5555 unauthorized\n\n';
  assert.deepEqual(a.parseDevices(out), [
    { serial: 'R58M123', state: 'device', model: 'SM A525F' },
    { serial: '192.168.1.5:5555', state: 'unauthorized', model: '192.168.1.5:5555' },
  ]);
});

test('parser lain', () => {
  assert.equal(a.parseBroadcast('Broadcast completed: result=0, data="ok:ab12"'), 'ok:ab12');
  assert.equal(a.parseBroadcast('Broadcast completed: result=0'), '');
  assert.equal(a.parseIp('    inet 192.168.1.7/24 brd x'), '192.168.1.7');
  assert.deepEqual(a.parseFiles('a b.pdf\nfolder/\n.x\n'), ['a b.pdf', '.x']);
});

test('hasPackage hanya cocok dengan nama paket persis', () => {
  assert.ok(a.hasPackage('package:com.onelink\r\n', 'com.onelink'));
  assert.ok(a.hasPackage('package:com.onelinkpro\npackage:com.onelink\n', 'com.onelink'));
  assert.ok(!a.hasPackage('package:com.onelinkpro\n', 'com.onelink'));
  assert.ok(!a.hasPackage('', 'com.onelink'));
});

test('validasi menolak input berbahaya', () => {
  assert.ok(a.isAddress('192.168.1.5:37123'));
  assert.ok(!a.isAddress('1.2.3.4:5; rm -rf /'));
  assert.ok(!a.isPairCode('12345'));
  assert.ok(!a.isDeviceId('x;reboot'));
  assert.ok(a.isFileName('foto (1).jpg'));
  assert.ok(!a.isFileName('../x'));
  assert.ok(!a.isFileName('..'));
});

test('HMAC dibandingkan dengan benar', () => {
  assert.ok(a.sameMac(a.hmac('k', 'm'), a.hmac('k', 'm')));
  assert.ok(!a.sameMac(a.hmac('k', 'm'), a.hmac('k2', 'm')));
  assert.ok(!a.sameMac('', a.hmac('k', 'm')));
});
