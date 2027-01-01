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

test('parseCallState mengambil status tertinggi antar-SIM', () => {
  assert.equal(a.parseCallState('  mCallState=0\n  mCallIncomingNumber=\n  mCallState=1\n'), 1);
  assert.equal(a.parseCallState('mCallState=2'), 2);
  assert.equal(a.parseCallState('kosong'), 0);
});

test('parseMediaSessions mengutamakan yang sedang diputar', () => {
  const out = `Sessions Stack - have 2 sessions:
    com.google.android.youtube/MediaSession (userId=0)
      package=com.google.android.youtube
      active=true
      state=PlaybackState {state=2, position=0, buffered position=0, speed=0.0}
      metadata: size=5, description=Video lama, Kanal, null
    com.spotify.music/spotify-media-session (userId=0)
      package=com.spotify.music
      active=true
      state=PlaybackState {state=3, position=1234, buffered position=0, speed=1.0}
      metadata: size=11, description=Bengawan Solo, Gesang, Album
`;
  assert.deepEqual(a.parseMediaSessions(out), { app: 'com.spotify.music', title: 'Bengawan Solo', artist: 'Gesang', playing: true });
  const paused = out.replace('state=3', 'state=1');
  assert.deepEqual(a.parseMediaSessions(paused), { app: 'com.google.android.youtube', title: 'Video lama', artist: 'Kanal', playing: false });
  assert.equal(a.parseMediaSessions('Sessions Stack - have 0 sessions:\n'), null);
});

test('parseMediaSessions membaca format Android baru dan judul berkoma', () => {
  const out = `Sessions Stack - have 1 sessions:
      package=com.google.android.youtube
      state=PlaybackState {state=PLAYING(3), position=19483, speed=1.0}
      metadata: size=7, description=Kereta, sore hari, Kanal, Kanal
`;
  assert.deepEqual(a.parseMediaSessions(out), { app: 'com.google.android.youtube', title: 'Kereta, sore hari', artist: 'Kanal', playing: true });
  assert.equal(a.parseMediaSessions(out.replace('PLAYING(3)', 'PAUSED(2)')).playing, false);
});

test('parseVolume', () => {
  assert.deepEqual(a.parseVolume('volume is 7 in range [0..15]\n'), { level: 7, max: 15 });
  assert.equal(a.parseVolume('Error'), null);
});

test('isPhoneNumber', () => {
  assert.ok(a.isPhoneNumber('+62 812-3456-7890'));
  assert.ok(a.isPhoneNumber('08123456789'));
  assert.ok(a.isPhoneNumber('3636'));
  assert.ok(!a.isPhoneNumber('0812; reboot'));
  assert.ok(!a.isPhoneNumber('abc'));
  assert.ok(!a.isPhoneNumber(''));
});

test('groupSms mengelompokkan per percakapan, terbaru dulu', () => {
  const t = a.groupSms([
    { id: 1, thread: 5, address: '0811', name: 'Rina', body: 'Halo', date: 100, type: 1, read: true },
    { id: 2, thread: 5, address: '0811', body: 'Hai juga', date: 200, type: 2 },
    { id: 3, thread: 9, address: 'TELKOMSEL', body: 'Kuota', date: 300, type: 1, read: false },
    { id: 4, thread: 5, address: '0811', body: 'Besok?', date: 150, type: 1, read: false },
    { id: 5, body: null },
  ]);
  assert.deepEqual(t.map((x) => [x.thread, x.name, x.unread, x.last]), [['9', '', 1, 300], ['5', 'Rina', 1, 200]]);
  assert.deepEqual(t[1].messages.map((m) => [m.body, m.incoming]), [['Halo', true], ['Besok?', true], ['Hai juga', false]]);
});

test('parseMdns membaca HP yang mengumumkan debug nirkabel', () => {
  const out = `List of discovered mdns services
adb-R58M123-AbCdEf\t_adb-tls-connect._tcp\t192.168.1.5:37123
adb-R58M123-AbCdEf\t_adb-tls-pairing._tcp.\t192.168.1.5:41234
adb-R58M123-AbCdEf\t_adb-tls-connect._tcp\t192.168.1.5:37123
studio-xyz\t_adb._tcp\t192.168.1.9:5555
rusak\t_adb-tls-connect._tcp\t1.2.3.4:5; reboot
`;
  assert.deepEqual(a.parseMdns(out), [
    { name: 'adb-R58M123-AbCdEf', serial: 'R58M123', type: 'connect', address: '192.168.1.5:37123' },
    { name: 'adb-R58M123-AbCdEf', serial: 'R58M123', type: 'pairing', address: '192.168.1.5:41234' },
  ]);
  assert.deepEqual(a.parseMdns(''), []);
});

test('isPackageName dan parsePackages', () => {
  assert.ok(a.isPackageName('com.whatsapp'));
  assert.ok(a.isPackageName('com.google.android.apps.maps'));
  assert.ok(!a.isPackageName('whatsapp'));
  assert.ok(!a.isPackageName('com.x;reboot'));
  assert.ok(!a.isPackageName('com..x'));
  assert.deepEqual(a.parsePackages('package:com.whatsapp\r\npackage:org.telegram.messenger\nrusak\n'), ['com.whatsapp', 'org.telegram.messenger']);
});

test('parseDiskstats membaca ukuran per app', () => {
  const out = `Latency: 1ms [512B Data Write]
Data-Free: 1000K / 2000K total = 50% free
Package Names: ["com.whatsapp","org.telegram.messenger","rusak;x"]
App Sizes: [52428800,40000000,1]
App Data Sizes: [1073741824,200000000,1]
Cache Sizes: [104857600,5000000,1]
Other: 0
`;
  const m = a.parseDiskstats(out);
  assert.deepEqual(m.get('com.whatsapp'), { appSize: 52428800, dataSize: 1073741824, cacheSize: 104857600 });
  assert.equal(m.size, 2);
  assert.equal(a.parseDiskstats('').size, 0);
  assert.equal(a.parseDiskstats('Package Names: [rusak').size, 0);
});

test('cleanApps menyaring data dari HP', () => {
  assert.deepEqual(a.cleanApps([
    { pkg: 'com.whatsapp', label: 'WhatsApp', system: false, version: '2.26', extra: 'x' },
    { pkg: 'com.whatsapp', label: 'Ganda' },
    { pkg: 'bukan paket', label: 'X' },
    null,
    { pkg: 'com.android.chrome', system: true },
  ]), [
    { pkg: 'com.whatsapp', label: 'WhatsApp', system: false, version: '2.26' },
    { pkg: 'com.android.chrome', label: 'com.android.chrome', system: true, version: '' },
  ]);
  assert.equal(a.cleanApps('x'), null);
});

test('appWindowArgs dan screenArgs', () => {
  assert.deepEqual(a.appWindowArgs('com.whatsapp', 'WhatsApp · Olyzano Link', 34),
    ['--new-display', '--no-vd-destroy-content', '--no-vd-system-decorations', '--start-app=+com.whatsapp', '--window-title', 'WhatsApp · Olyzano Link']);
  assert.deepEqual(a.appWindowArgs('com.whatsapp', 'W', 28, 'off'), ['--start-app=com.whatsapp', '--window-title', 'W', '--no-audio']);
  assert.deepEqual(a.screenArgs(true), ['--turn-screen-off', '--stay-awake']);
  assert.deepEqual(a.screenArgs(false), []);
});

test('transportArgs: penyangga hanya untuk WiFi', () => {
  assert.deepEqual(a.transportArgs('RRGL105S34A'), []);
  assert.deepEqual(a.transportArgs('192.168.1.5:5555'), ['--video-buffer=40', '--audio-buffer=120']);
  assert.equal(a.isWifiSerial('adb-X._adb-tls-connect._tcp'), true);
});

test('qualityArgs', () => {
  assert.deepEqual(a.qualityArgs('hemat'), ['--max-size=1024', '--video-bit-rate=3M', '--max-fps=30']);
  assert.deepEqual(a.qualityArgs('aneh'), a.QUALITY.seimbang);
});

test('audioProblem mengenali kegagalan suara scrcpy', () => {
  assert.equal(a.audioProblem('INFO: Renderer: opengl\nINFO: Texture: 1080x2400'), null);
  assert.match(a.audioProblem('[server] WARN: On Android 11, audio capture must be started in the foreground, make sure that the device is unlocked when starting scrcpy.'), /Android 11/);
  assert.match(a.audioProblem('[server] WARN: Audio disabled: audio playback capture source not supported before Android 13'), /Android 13/);
  assert.match(a.audioProblem('ERROR: Could not open audio device: ALSA: Couldn\'t open audio device'), /speaker/);
  assert.match(a.audioProblem('[server] ERROR: Failed to start audio capture\n[server] WARN: Audio disabled'), /direkam di HP/);
  assert.equal(a.audioProblem('[server] WARN: Failed to start audio capture, retrying...'), null);
});

test('audioArgs: Android 17 (SDK 37) tetap meneruskan suara', () => {
  assert.deepEqual(a.audioArgs('desktop', 37), []);
  assert.deepEqual(a.audioArgs('both', 37), ['--audio-source=playback', '--audio-dup']);
  assert.deepEqual(a.audioArgs('off', 37), ['--no-audio']);
});

test('appWindowArgs membuka app di layar virtual tanpa launcher Samsung', () => {
  const args = a.appWindowArgs('com.apple.android.music', 'Apple Music · Olyzano Link', 37);
  assert.ok(args.includes('--new-display'));
  assert.ok(args.includes('--no-vd-system-decorations'));
  assert.ok(args.includes('--start-app=+com.apple.android.music'));
  assert.ok(a.appWindowArgs('com.x', 't', 28).includes('--start-app=com.x'));
  assert.ok(!a.appWindowArgs('com.x', 't', 28).includes('--new-display'));
  assert.equal(a.screenTurnedOff('[server] INFO: Device display turned off'), true);
  assert.equal(a.screenTurnedOff('INFO: Texture: 1080x2400'), false);
});

test('clipboardArgs mematikan sinkron scrcpy saat Olyzano Link yang menyamakan', () => {
  assert.deepEqual(a.clipboardArgs(true), ['--no-clipboard-autosync']);
  assert.deepEqual(a.clipboardArgs(false), []);
});

test('reconnectTargets melewati HP yang memilih mode Kabel', () => {
  const trust = { A: { address: '192.168.1.5:5555', mode: 'kabel' }, B: { address: '192.168.1.6:5555', mode: 'turbo' }, C: { address: '192.168.1.7:5555' } };
  assert.deepEqual(a.reconnectTargets(trust, []), ['192.168.1.6:5555', '192.168.1.7:5555']);
});

test('parseLaunchComponent', () => {
  assert.equal(a.parseLaunchComponent('priority=0 preferredOrder=0\ncom.whatsapp/.Main\n', 'com.whatsapp'), 'com.whatsapp/.Main');
  assert.equal(a.parseLaunchComponent('No activity found', 'com.whatsapp'), null);
  assert.equal(a.parseLaunchComponent('com.evil/.X', 'com.whatsapp'), null);
  assert.equal(a.parseLaunchComponent('com.whatsapp/.Main; rm -rf /', 'com.whatsapp'), null);
});

test('parseMediaState membaca jawaban app Olyzano Link dan menolak isi rusak', () => {
  const enc = (o) => `ok:${Buffer.from(JSON.stringify(o)).toString('base64')}`;
  const m = a.parseMediaState(enc({ app: 'com.spotify.music', title: 'Bengawan Solo', artist: 'Gesang', album: '', playing: true, position: 61234, duration: 185000, canSeek: true, canNext: true, canPrevious: false }), 5);
  assert.deepEqual(m, { app: 'com.spotify.music', title: 'Bengawan Solo', artist: 'Gesang', album: '', playing: true, position: 61234, duration: 185000, at: 5, canSeek: true, canNext: true, canPrevious: false });
  assert.equal(a.parseMediaState('nosession'), null);
  assert.equal(a.parseMediaState('ok:@@@'), null);
  assert.equal(a.parseMediaState(enc({ app: '', title: 'x' })), null);
  assert.equal(a.parseMediaState(enc({ app: 'p', title: '', playing: false })), null); // tidak ada yang diputar
  assert.equal(a.parseMediaState(enc({ app: 'p', title: 'x', position: -4, duration: 'a' })).position, 0);
});
