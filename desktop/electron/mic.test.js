// Mikrofon HP: perintah pactl dan siklus hidup mikrofon virtual Linux.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from './mic.js';

test('argumen pactl dan nomor modul', () => {
  assert.deepEqual(M.pipeSourceArgs('/tmp/f'), ['load-module', 'module-pipe-source', 'source_name=onelink_mic', 'file=/tmp/f',
    'format=s16le', 'rate=48000', 'channels=1', 'source_properties=device.description=Olyzano-Link-Mikrofon-HP']);
  assert.equal(M.parseModuleIndex('536870913\n'), 536870913);
  assert.equal(M.parseModuleIndex('Failure: Module initialization failed'), null);
  assert.deepEqual(M.staleModules('12\tmodule-null-sink\tsink_name=x\n31\tmodule-pipe-source\tsource_name=onelink_mic file=/tmp/a\n'), [31]);
});

test('createLinuxMic membersihkan sisa, memuat, lalu melepas modul', async () => {
  const calls = [];
  const run = async (cmd, args) => {
    calls.push(args.slice(0, 2).join(' '));
    if (args[0] === 'list') return '7\tmodule-pipe-source\tsource_name=onelink_mic file=/tmp/lama\n';
    if (args[0] === 'load-module') return '42\n';
    return '';
  };
  const mic = M.createLinuxMic({ run });
  // Tanpa PulseAudio sungguhan FIFO tidak dibuat; tulis ke berkas biasa tetap aman
  await mic.start().catch(() => {});
  mic.write(Buffer.alloc(1920));
  await mic.stop();
  assert.deepEqual(calls, ['list short', 'unload-module 7', 'load-module module-pipe-source', 'unload-module 42']);
});

test('pesan jelas jika pactl tidak ada', async () => {
  const run = async (_cmd, args) => {
    if (args[0] === 'list') return '';
    throw Object.assign(new Error('spawn pactl ENOENT'), { code: 'ENOENT' });
  };
  await assert.rejects(M.createLinuxMic({ run }).start(), /pulseaudio-utils/);
});
