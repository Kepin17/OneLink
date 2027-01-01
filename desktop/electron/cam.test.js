// Webcam HP: memilih kamera virtual dan meneruskan H.264 ke ffmpeg.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import * as C from './cam.js';

test('findLoopback memilih kamera virtual, bukan kamera laptop', () => {
  assert.equal(C.findLoopback([{ path: '/dev/video0', name: 'Integrated Camera' }, { path: '/dev/video4', name: 'Olyzano Link' }]), '/dev/video4');
  assert.equal(C.findLoopback([{ path: '/dev/video0', name: 'Integrated Camera' }, { path: '/dev/video2', name: 'Dummy video device (0x0000)' }]), '/dev/video2');
  assert.equal(C.findLoopback([{ path: '/dev/video0', name: 'Integrated Camera' }]), null);
});

test('ffmpeg menerima SPS/PPS lalu bingkai kunci, bingkai sebelum kunci dibuang', () => {
  const written = [];
  const spawned = [];
  const spawn = (cmd, args) => {
    spawned.push([cmd, args.at(-1)]);
    const p = new EventEmitter();
    p.stdin = Object.assign(new EventEmitter(), { writableLength: 0, write: (b) => written.push(b.toString()), end() {} });
    p.stderr = new EventEmitter();
    return p;
  };
  const states = [];
  const cam = C.createLinuxCam({ spawn, devices: () => [{ path: '/dev/video9', name: 'Olyzano Link' }], onState: (s) => states.push(s) });
  const pkt = (kind, s) => Buffer.concat([Buffer.from([kind, 0, 0, 0, 0]), Buffer.from(s)]);
  cam.write(pkt(2, 'delta-awal'));
  cam.write(pkt(0, 'SPS'));
  cam.write(pkt(2, 'delta-tanpa-kunci'));
  cam.write(pkt(1, 'KUNCI'));
  cam.write(pkt(2, 'delta'));
  assert.deepEqual(spawned, [['ffmpeg', '/dev/video9']]);
  assert.deepEqual(written, ['SPS', 'KUNCI', 'delta']);
  assert.deepEqual(states, [{ virtual: '/dev/video9', error: null }]);
});

test('tanpa kamera virtual: ffmpeg tidak dijalankan dan tidak dicari ulang tiap bingkai', () => {
  let looked = 0;
  let spawned = 0;
  const cam = C.createLinuxCam({ spawn: () => { spawned++; }, devices: () => { looked++; return []; } });
  for (let i = 0; i < 5; i++) cam.write(Buffer.from([1, 0, 0, 0, 0, 9]));
  assert.equal(spawned, 0);
  assert.equal(looked, 1);
});

test('rotateFilter memutar sensor sampai tegak dan menjaga keluaran 1280x720', () => {
  assert.match(C.rotateFilter(0), /^scale=1280:720/);
  assert.match(C.rotateFilter(1), /^transpose=1,scale/);
  assert.match(C.rotateFilter(2), /^transpose=1,transpose=1,scale/);
  assert.match(C.rotateFilter(3), /^transpose=2,scale/);
  assert.ok(C.ffmpegArgs('/dev/video9', 1).includes(C.rotateFilter(1)));
});

test('putaran HP berubah: ffmpeg dimulai ulang dengan filter baru dan menunggu bingkai kunci', () => {
  const written = [];
  const spawned = [];
  const spawn = (cmd, args) => {
    spawned.push(args[args.indexOf('-vf') + 1].split(',')[0]);
    const p = new EventEmitter();
    p.stdin = Object.assign(new EventEmitter(), { writableLength: 0, write: (b) => written.push(b.toString()), end() {} });
    p.stderr = new EventEmitter();
    return p;
  };
  const cam = C.createLinuxCam({ spawn, devices: () => [{ path: '/dev/video9', name: 'Olyzano Link' }] });
  const pkt = (kind, rot, s) => Buffer.concat([Buffer.from([kind | (rot << 4), 0, 0, 0, 0]), Buffer.from(s)]);
  cam.write(pkt(0, 1, 'SPS'));
  cam.write(pkt(1, 1, 'K1'));
  cam.write(pkt(2, 0, 'delta-sesudah-putar')); // HP diputar ke landscape: dibuang sampai kunci berikutnya
  cam.write(pkt(1, 0, 'K2'));
  assert.deepEqual(spawned, ['transpose=1', 'scale=1280:720:force_original_aspect_ratio=decrease']);
  assert.deepEqual(written, ['SPS', 'K1', 'SPS', 'K2']);
});
