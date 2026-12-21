// Touchpad dan keyboard dari HP: pemeriksaan kejadian dan perintah per sistem.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import * as I from './input.js';

test('parseInput hanya meloloskan kejadian yang dikenal, dengan batas', () => {
  const ev = I.parseInput(JSON.stringify([
    { t: 'm', x: 5.4, y: -99999 }, { t: 'm', x: 0, y: 0 }, { t: 'c', b: 'right', n: 2 }, { t: 'c', b: 'tengah' },
    { t: 'd', b: 'left' }, { t: 's', y: 50 }, { t: 'k', k: 'paste' }, { t: 'k', k: 'rm -rf' },
    { t: 'txt', s: 'halo\n\u0007dunia' }, { t: 'txt', s: '' }, { t: 'x' }, null,
  ]));
  assert.deepEqual(ev, [
    { t: 'm', x: 5, y: -2000 }, { t: 'c', b: 'right', n: 2 }, { t: 'd', b: 'left' }, { t: 's', x: 0, y: 20 },
    { t: 'k', k: 'paste' }, { t: 'txt', s: 'halodunia' }]);
  assert.deepEqual(I.parseInput('bukan json'), []);
  assert.deepEqual(I.parseInput('{"t":"m"}'), []);
  assert.equal(I.parseInput(JSON.stringify(Array(100).fill({ t: 'm', x: 1, y: 1 }))).length, 64);
  assert.equal(I.parseInput(JSON.stringify([{ t: 'k', k: 'constructor' }])).length, 0);
});

test('coalesce menggabung gerakan dan guliran berurutan', () => {
  assert.deepEqual(I.coalesce([{ t: 'm', x: 1, y: 2 }, { t: 'm', x: 3, y: -1 }, { t: 'c', b: 'left', n: 1 }, { t: 's', x: 0, y: 1 }, { t: 's', x: 0, y: 2 }]),
    [{ t: 'm', x: 4, y: 1 }, { t: 'c', b: 'left', n: 1 }, { t: 's', x: 0, y: 3 }]);
});

test('perintah xdotool dan PowerShell', () => {
  assert.deepEqual(I.xdotoolArgs({ t: 'm', x: -4, y: 2 }), ['mousemove_relative', '--', '-4', '2']);
  assert.deepEqual(I.xdotoolArgs({ t: 'c', b: 'right', n: 1 }), ['click', '--repeat', '1', '3']);
  assert.deepEqual(I.xdotoolArgs({ t: 's', x: 0, y: -2 }), ['click', '--repeat', '2', '4']);
  assert.deepEqual(I.xdotoolArgs({ t: 'k', k: 'copy' }), ['key', 'ctrl+c']);
  assert.deepEqual(I.xdotoolArgs({ t: 'txt', s: '-n halo' }), ['type', '--delay', '0', '--', '-n halo']);
  assert.equal(I.psLine({ t: 'm', x: 3, y: -2 }), '[OL]::M(3,-2)');
  assert.equal(I.psLine({ t: 's', x: 0, y: 1 }), '[OL]::W(-120,0)');
  assert.equal(I.psLine({ t: 'k', k: 'enter' }), '[OL]::K(@(13))');
  // Teks berisi kutip dan perintah tetap jadi base64, tidak bisa keluar dari string PowerShell
  const line = I.psLine({ t: 'txt', s: "'); Remove-Item C:\\ -Recurse; ('" });
  assert.match(line, /^\[OL\]::T\('[A-Za-z0-9+/=]+'\)$/);
});

test('alat per sistem', () => {
  assert.equal(I.inputTool('win32', {}), 'powershell');
  assert.equal(I.inputTool('linux', { DISPLAY: ':0', XDG_SESSION_TYPE: 'x11' }), 'xdotool');
  assert.equal(I.inputTool('linux', { WAYLAND_DISPLAY: 'wayland-0', XDG_SESSION_TYPE: 'wayland' }), 'uinput');
  assert.equal(I.inputTool('darwin', {}), null);
});

test('driver Linux menjalankan satu proses per kejadian dan menggabung gerakan selagi sibuk', async () => {
  const calls = [];
  const children = [];
  const spawn = (cmd, args) => {
    const c = new EventEmitter();
    calls.push([cmd, ...args]);
    children.push(c);
    return c;
  };
  const d = I.createInputDriver({ platform: 'linux', env: { DISPLAY: ':0' }, spawn });
  d.feed([{ t: 'm', x: 1, y: 1 }]);
  d.feed([{ t: 'm', x: 2, y: 0 }]);
  d.feed([{ t: 'm', x: 3, y: 0 }, { t: 'c', b: 'left', n: 1 }]);
  assert.equal(calls.length, 1, 'proses kedua menunggu yang pertama');
  children[0].emit('close', 0);
  children[1].emit('close', 0);
  assert.deepEqual(calls, [
    ['xdotool', 'mousemove_relative', '--', '1', '1'],
    ['xdotool', 'mousemove_relative', '--', '5', '0'],
    ['xdotool', 'click', '--repeat', '1', '1']]);
});

test('driver melapor sekali jika alat belum terpasang', () => {
  const errors = [];
  const spawn = () => {
    const c = new EventEmitter();
    queueMicrotask(() => c.emit('error', Object.assign(new Error('x'), { code: 'ENOENT' })));
    return c;
  };
  const d = I.createInputDriver({ platform: 'linux', env: { DISPLAY: ':0', XDG_SESSION_TYPE: 'x11' }, spawn, onError: (m) => errors.push(m) });
  d.feed([{ t: 'm', x: 1, y: 1 }]);
  return new Promise((r) => setTimeout(r, 5)).then(() => {
    d.feed([{ t: 'm', x: 1, y: 1 }]);
    return new Promise((r) => setTimeout(r, 5));
  }).then(() => assert.deepEqual(errors, [I.missingToolMessage('xdotool')]));
});

test('uinputLines: gerak, klik, roda, kombinasi tombol dan teks', () => {
  assert.equal(I.uinputLines({ t: 'm', x: 3, y: -2 }), 'R 3 -2');
  assert.equal(I.uinputLines({ t: 'c', b: 'left', n: 2 }), 'B 272 1\nB 272 0\nB 272 1\nB 272 0');
  assert.equal(I.uinputLines({ t: 'd', b: 'right' }), 'B 273 1');
  assert.equal(I.uinputLines({ t: 's', x: 0, y: 3 }), 'W -3 0'); // geser ke bawah = roda negatif
  assert.equal(I.uinputLines({ t: 'k', k: 'paste' }), 'K 29 1\nK 47 1\nK 47 0\nK 29 0');
  assert.equal(I.uinputLines({ t: 'txt', s: 'Hi!é' }), 'K 42 1\nK 35 1\nK 35 0\nK 42 0\nK 23 1\nK 23 0\nK 42 1\nK 2 1\nK 2 0\nK 42 0'); // é dilewati
  assert.deepEqual([I.charKey('a'), I.charKey('A'), I.charKey(' '), I.charKey('?'), I.charKey('é')], [[30, 0], [30, 1], [57, 0], [53, 1], null]);
});

test('driver Wayland memakai satu proses uinput yang tetap hidup', () => {
  const spawned = [];
  const written = [];
  const spawn = (cmd, args) => {
    const h = Object.assign(new EventEmitter(), { exitCode: null, stdin: Object.assign(new EventEmitter(), { write: (t) => written.push(t), end() {} }) });
    spawned.push([cmd, args[0]]);
    return h;
  };
  const errors = [];
  const d = I.createInputDriver({ platform: 'linux', env: { XDG_SESSION_TYPE: 'wayland' }, spawn, onError: (m) => errors.push(m) });
  d.feed([{ t: 'm', x: 1, y: 1 }, { t: 'm', x: 2, y: 0 }]);
  d.feed([{ t: 'c', b: 'left', n: 1 }]);
  assert.deepEqual(spawned, [['python3', '-I']]);
  assert.deepEqual(written, ['R 3 1\n', 'B 272 1\nB 272 0\n']);
  assert.deepEqual(errors, []);
});
