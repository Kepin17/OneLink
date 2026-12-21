// Webcam HP: memilih kamera virtual dan meneruskan H.264 ke ffmpeg.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import * as C from './cam.js';

test('findLoopback memilih kamera virtual, bukan kamera laptop', () => {
  assert.equal(C.findLoopback([{ path: '/dev/video0', name: 'Integrated Camera' }, { path: '/dev/video4', name: 'oneLink' }]), '/dev/video4');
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
  const cam = C.createLinuxCam({ spawn, devices: () => [{ path: '/dev/video9', name: 'oneLink' }], onState: (s) => states.push(s) });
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
