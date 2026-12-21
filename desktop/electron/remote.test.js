import test from 'node:test';
import assert from 'node:assert/strict';
import * as r from './remote.js';

test('keyCommand per OS', () => {
  assert.deepEqual(r.keyCommand('linux', { DISPLAY: ':0', XDG_SESSION_TYPE: 'x11' }, 'next'), ['xdotool', ['key', 'Right']]);
  const [cmd, , line] = r.keyCommand('linux', { XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0' }, 'prev');
  assert.deepEqual([cmd, line], ['python3', '105\n']);
  assert.equal(r.keyCommand('darwin', {}, 'next')[0], 'osascript');
  assert.equal(r.keyCommand('win32', {}, 'next'), null);
  assert.throws(() => r.keyCommand('linux', {}, 'rm -rf'));
});

test('firstUrl dan withTimestamp', () => {
  assert.equal(r.firstUrl('Tonton ini https://youtu.be/abc123?si=xyz keren').toString(), 'https://youtu.be/abc123?si=xyz');
  assert.equal(r.firstUrl('javascript:alert(1)'), null);
  assert.equal(r.firstUrl('file:///etc/passwd http://localhost'), null);
  assert.equal(r.firstUrl('(https://kompas.com/a).').toString(), 'https://kompas.com/a');
  assert.equal(r.withTimestamp('https://youtu.be/abc123?si=xyz', 754.6), 'https://youtu.be/abc123?si=xyz&t=754s');
  assert.equal(r.withTimestamp('https://www.youtube.com/watch?v=a&t=10s', 90), 'https://www.youtube.com/watch?v=a&t=90s');
  assert.equal(r.withTimestamp('https://kompas.com/a', 90), 'https://kompas.com/a');
});

test('hotspotCredentials dan profil WiFi', () => {
  const c = r.hotspotCredentials((n) => Buffer.from(Array.from({ length: n }, (_, i) => i * 7)));
  assert.match(c.ssid, /^oneLink-[0-9A-F]{4}$/);
  assert.equal(c.pass.length, 16);
  assert.match(c.pass, /^[a-zA-Z2-9]+$/);
  assert.match(r.wlanProfile('a&b', 'p<q'), /<name>a&amp;b<\/name>[\s\S]*<keyMaterial>p&lt;q<\/keyMaterial>/);
  assert.deepEqual(r.nmcliConnect('x', 'y'), ['nmcli', ['--wait', '20', 'device', 'wifi', 'connect', 'x', 'password', 'y']]);
});

test('autolockStep: putus manual (held) tidak mengunci, sampai HP muncul lagi', () => {
  const opt = { enabled: true, unlockEnabled: true };
  let o = r.autolockStep({ held: true }, { ...opt, present: false, now: 0 });
  o = r.autolockStep(o.state, { ...opt, present: false, now: 120_000 });
  assert.equal(o.action, null);
  o = r.autolockStep(o.state, { ...opt, present: true, now: 121_000 });
  o = r.autolockStep(o.state, { ...opt, present: false, now: 122_000 });
  o = r.autolockStep(o.state, { ...opt, present: false, now: 160_000 });
  assert.equal(o.action, 'lock'); // setelah HP terdeteksi lagi, aturan normal berlaku
});

test('autolockStep: kunci sekali setelah 30 detik, buka hanya jika diizinkan', () => {
  const opt = { enabled: true, unlockEnabled: true, awayMs: 30_000 };
  let st = {};
  let o = r.autolockStep(st, { ...opt, present: false, now: 0 });
  assert.equal(o.action, null);
  o = r.autolockStep(o.state, { ...opt, present: false, now: 29_000 });
  assert.equal(o.action, null);
  o = r.autolockStep(o.state, { ...opt, present: false, now: 31_000 });
  assert.equal(o.action, 'lock');
  o = r.autolockStep(o.state, { ...opt, present: false, now: 60_000 });
  assert.equal(o.action, null); // tidak mengunci berulang
  o = r.autolockStep(o.state, { ...opt, present: true, now: 61_000 });
  assert.equal(o.action, 'unlock');
  // Buka otomatis mati: HP kembali tidak membuka kunci
  st = r.autolockStep({ lockedByUs: true, goneSince: 0 }, { ...opt, unlockEnabled: false, present: true, now: 1 });
  assert.equal(st.action, null);
  // Layar dikunci sendiri oleh pengguna (bukan oneLink): tidak pernah dibuka
  assert.equal(r.autolockStep({}, { ...opt, present: true, now: 5 }).action, null);
  assert.equal(r.autolockStep({ lockedByUs: true }, { ...opt, enabled: false, present: true, now: 5 }).action, null);
});

test('clamp01', () => {
  assert.equal(r.clamp01(2), 1);
  assert.equal(r.clamp01(-1), 0);
  assert.equal(r.clamp01(NaN), 0.5);
});
