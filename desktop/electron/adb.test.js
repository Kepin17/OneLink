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

test('parseBattery', () => {
  const out = `Current Battery Service state:
  AC powered: false
  USB powered: true
  Wireless powered: false
  status: 2
  health: 2
  level: 82
  scale: 100
  temperature: 312
`;
  assert.deepEqual(a.parseBattery(out), { level: 82, charging: true, full: false, plugged: true, temp: 31.2 });
  assert.equal(a.parseBattery('  level: 40\n  scale: 50\n').level, 80);
  assert.equal(a.parseBattery('error'), null);
});

test('b64 aman untuk shell HP', () => {
  const s = `halo "dunia"; rm -rf / && echo $(id) 'é' 🙂\n`;
  const enc = a.b64(s);
  assert.match(enc, /^[A-Za-z0-9+/=]+$/);
  assert.equal(Buffer.from(enc, 'base64').toString('utf8'), s);
});

test('reconnectTargets hanya alamat valid yang belum tersambung', () => {
  const trust = {
    a: { token: 'x', address: '192.168.1.5:5555' },
    b: { token: 'y', address: '192.168.1.9:5555' },
    c: { token: 'z' },
    d: { token: 'w', address: '1.2.3.4:5; reboot' },
    e: { token: 'v', address: '192.168.1.5:5555' },
  };
  assert.deepEqual(a.reconnectTargets(trust, ['192.168.1.9:5555', 'R58M']), ['192.168.1.5:5555']);
  assert.deepEqual(a.reconnectTargets({}, []), []);
});

test('isMedia dan canPreview', () => {
  assert.deepEqual(['IMG_2.jpg', 'VID_1.mp4', 'note.txt', 'PXL_1.HEIC', 'shot.PNG'].filter(a.isMedia), ['IMG_2.jpg', 'VID_1.mp4', 'PXL_1.HEIC', 'shot.PNG']);
  assert.ok(a.canPreview('IMG_2.jpg') && a.canPreview('shot.PNG'));
  assert.ok(!a.canPreview('PXL_1.HEIC') && !a.canPreview('VID_1.mp4'));
});

test('parseStat membaca waktu, ukuran, dan nama (termasuk spasi)', () => {
  const out = '1700000000:2048:/sdcard/Download/laporan akhir.pdf\r\n1700000500:10:/sdcard/Download/a.jpg\nstat: x: No such file\nabc:5:/sdcard/Download/y\n';
  assert.deepEqual(a.parseStat(out), [
    { name: 'a.jpg', mtime: 1700000500000, size: 10 },
    { name: 'laporan akhir.pdf', mtime: 1700000000000, size: 2048 },
  ]);
  assert.deepEqual(a.parseStat(''), []);
});

test('audioArgs memilih argumen scrcpy sesuai mode dan versi Android', () => {
  assert.deepEqual(a.audioArgs('desktop', 34), []);
  assert.deepEqual(a.audioArgs('both', 34), ['--audio-source=playback', '--audio-dup']);
  assert.deepEqual(a.audioArgs('both', 31), []); // Android 12: --audio-dup belum ada, pakai bawaan
  assert.deepEqual(a.audioArgs('off', 34), ['--no-audio']);
  assert.deepEqual(a.audioArgs('desktop', 29), ['--no-audio']); // Android 10: tidak bisa
  assert.deepEqual(a.audioArgs('aneh', 34), []);
  assert.deepEqual(a.audioArgs('both', null), ['--audio-source=playback', '--audio-dup']);
  assert.deepEqual(a.audioSupport(30), { forward: true, dup: false });
});
