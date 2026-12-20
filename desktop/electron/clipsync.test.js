import test from 'node:test';
import assert from 'node:assert/strict';
import { newScid, parseDeviceMessages, serverArgs, SCRCPY_VERSION } from './clipsync.js';

const clip = (text) => {
  const body = Buffer.from(text, 'utf8');
  const head = Buffer.alloc(5);
  head[0] = 0;
  head.writeUInt32BE(body.length, 1);
  return Buffer.concat([head, body]);
};

test('parseDeviceMessages membaca clipboard, melewati ack dan uhid', () => {
  const ack = Buffer.from([1, 0, 0, 0, 0, 0, 0, 0, 7]);
  const uhid = Buffer.from([2, 0, 1, 0, 2, 9, 9]);
  const r = parseDeviceMessages(Buffer.concat([clip('halo'), ack, uhid, clip('kode 1234 🙂')]));
  assert.deepEqual(r.messages.map((m) => m.text), ['halo', 'kode 1234 🙂']);
  assert.equal(r.rest.length, 0);
  assert.equal(r.error, undefined);
});

test('parseDeviceMessages menyimpan potongan yang belum lengkap', () => {
  const full = Buffer.concat([clip('pertama'), clip('kedua')]);
  for (let cut = 0; cut <= full.length; cut++) {
    const a = parseDeviceMessages(full.subarray(0, cut));
    const b = parseDeviceMessages(Buffer.concat([a.rest, full.subarray(cut)]));
    assert.deepEqual([...a.messages, ...b.messages].map((m) => m.text), ['pertama', 'kedua']);
  }
});

test('parseDeviceMessages berhenti di pesan tak dikenal', () => {
  const r = parseDeviceMessages(Buffer.concat([clip('a'), Buffer.from([99, 1, 2])]));
  assert.deepEqual(r.messages.map((m) => m.text), ['a']);
  assert.match(r.error, /tidak dikenal/);
});

test('serverArgs dan newScid', () => {
  const { scid, socket } = newScid(() => 0.5);
  assert.match(scid, /^[0-9a-f]{8}$/);
  assert.equal(socket, `scrcpy_${scid}`);
  const args = serverArgs(scid);
  assert.equal(args[0], SCRCPY_VERSION);
  assert.ok(args.includes('video=false') && args.includes('audio=false') && args.includes('clipboard_autosync=true'));
});
