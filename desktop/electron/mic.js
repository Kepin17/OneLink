// HP sebagai mikrofon laptop.
// HP merekam suara (PCM 16-bit, 48 kHz, mono) dan mengirimnya lewat aliran "mic" (stream.js).
// Linux: PulseAudio atau PipeWire (pipewire-pulse) membuat mikrofon virtual "oneLink-Mikrofon-HP" dari
//        sebuah FIFO (module-pipe-source); suara HP ditulis ke FIFO itu. Tidak perlu driver tambahan.
// Windows: suara diputar ke perangkat "CABLE Input" dari VB-Audio Virtual Cable (dipasang terpisah),
//        lalu di Zoom/Meet pilih mikrofon "CABLE Output". Bagian itu ada di mic-out.html.
// Tidak mengimpor electron supaya bagian murninya bisa diuji (lihat mic.test.js).
import { createWriteStream, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

export const MIC_RATE = 48_000;
export const MIC_SOURCE = 'onelink_mic';
export const MIC_LABEL = 'Olyzano-Link-Mikrofon-HP';

/** Argumen pactl untuk membuat mikrofon virtual dari FIFO. */
export function pipeSourceArgs(fifo) {
  return ['load-module', 'module-pipe-source', `source_name=${MIC_SOURCE}`, `file=${fifo}`, 'format=s16le',
    `rate=${MIC_RATE}`, 'channels=1', `source_properties=device.description=${MIC_LABEL}`];
}

/** Nomor modul dari keluaran `pactl load-module`, atau null. */
export function parseModuleIndex(out) {
  const s = String(out ?? '').trim();
  return /^\d+$/.test(s) ? Number(s) : null;
}

/** Nomor modul mikrofon oneLink yang tertinggal (mis. oneLink tertutup paksa) dari `pactl list short modules`. */
export function staleModules(out) {
  return String(out ?? '').split('\n')
    .filter((l) => l.includes('module-pipe-source') && l.includes(`source_name=${MIC_SOURCE}`))
    .map((l) => parseModuleIndex(l.split('\t')[0])).filter((n) => n !== null);
}

/** Batas antrean tulis: lebih dari ~1 detik tertinggal berarti potongan baru dibuang supaya suara tidak makin telat. */
export const MIC_BACKLOG = MIC_RATE * 2;

/**
 * Mikrofon virtual Linux. run(cmd, args) -> Promise<stdout>.
 * Mengembalikan { start(), write(pcm), stop() }; start() melempar galat dengan pesan yang bisa ditampilkan.
 */
export function createLinuxMic({ run }) {
  let fifo = null;
  let index = null;
  let out = null;
  let starting = null;

  async function start() {
    if (out) return;
    if (starting) return starting;
    starting = (async () => {
      for (const n of staleModules(await run('pactl', ['list', 'short', 'modules']).catch(() => ''))) {
        await run('pactl', ['unload-module', String(n)]).catch(() => {});
      }
      fifo = path.join(tmpdir(), `onelink-mic-${randomBytes(6).toString('hex')}`);
      try {
        index = parseModuleIndex(await run('pactl', pipeSourceArgs(fifo)));
      } catch (e) {
        throw new Error(e.code === 'ENOENT'
          ? 'Mikrofon HP butuh pactl (paket pulseaudio-utils) dengan PulseAudio atau PipeWire.'
          : 'Mikrofon virtual tidak bisa dibuat. Pastikan PulseAudio atau PipeWire (pipewire-pulse) berjalan.');
      }
      out = createWriteStream(fifo);
      out.on('error', () => { out = null; });
    })().finally(() => { starting = null; });
    return starting;
  }

  return {
    start,
    write(pcm) {
      if (!out || out.writableLength > MIC_BACKLOG) return;
      out.write(pcm);
    },
    async stop() {
      await starting?.catch(() => {});
      out?.end();
      out = null;
      if (index !== null) await run('pactl', ['unload-module', String(index)]).catch(() => {});
      index = null;
      if (fifo) rmSync(fifo, { force: true });
      fifo = null;
    },
  };
}
