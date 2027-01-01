// HP sebagai webcam laptop.
// HP mengirim video H.264 dari kamera lewat aliran "cam" (stream.js), paketnya sama dengan mirroring:
// [jenis(1) | lebar(2) | tinggi(2) | data]. Laptop selalu menampilkannya di jendela "Kamera HP".
// Linux: jika modul v4l2loopback terpasang, video juga diteruskan ke kamera virtual lewat ffmpeg,
//        jadi muncul sebagai kamera di Zoom/Meet. Windows tidak punya kamera virtual bawaan; jendela
//        Kamera HP bisa ditangkap OBS (Window Capture) lalu Start Virtual Camera.
// Tidak mengimpor electron supaya bagian murninya bisa diuji (lihat cam.test.js).
import { readdirSync, readFileSync } from 'node:fs';

export const LOOPBACK_SETUP = 'sudo apt install v4l2loopback-dkms ffmpeg && sudo modprobe v4l2loopback exclusive_caps=1 card_label="Olyzano Link"';

/** Pilih perangkat v4l2loopback dari [{path, name}]: yang bernama oneLink dulu, lalu loopback lain. */
export function findLoopback(devices) {
  return devices.find((d) => /onelink|olyzano/i.test(d.name))?.path
    ?? devices.find((d) => /loopback|dummy video device/i.test(d.name))?.path
    ?? null;
}

/** Daftar perangkat video Linux dari /sys/class/video4linux. */
export function listVideoDevices(root = '/sys/class/video4linux') {
  try {
    return readdirSync(root).filter((n) => /^video\d+$/.test(n)).map((n) => {
      let name = '';
      try { name = readFileSync(`${root}/${n}/name`, 'utf8').trim(); } catch { /* tanpa nama */ }
      return { path: `/dev/${n}`, name };
    }).sort((a, b) => a.path.localeCompare(b.path, 'en', { numeric: true }));
  } catch {
    return [];
  }
}

/**
 * Filter ffmpeg: putar gambar sensor (rot x90 derajat searah jarum jam) sampai tegak, lalu muat ke 1280x720 dengan
 * bingkai hitam di sisi. Ukuran keluaran tetap supaya Zoom/Meet tidak terganggu saat HP diputar.
 */
export function rotateFilter(rot) {
  const turn = ['', 'transpose=1,', 'transpose=1,transpose=1,', 'transpose=2,'][rot & 3];
  return `${turn}scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2`;
}

/** Argumen ffmpeg: H.264 Annex B dari stdin ke kamera virtual, dengan jeda sekecil mungkin. */
export function ffmpegArgs(device, rot = 0) {
  return ['-hide_banner', '-loglevel', 'error', '-fflags', 'nobuffer', '-flags', 'low_delay', '-probesize', '65536',
    '-analyzeduration', '0', '-f', 'h264', '-i', 'pipe:0', '-vf', rotateFilter(rot), '-f', 'v4l2', '-pix_fmt', 'yuv420p', device];
}

/**
 * Kamera virtual Linux. spawn(cmd, args, opts) seperti child_process.spawn.
 * write(packet) menerima paket kamera utuh. onState({virtual, error}) mengabari keadaan.
 */
export function createLinuxCam({ spawn, devices = listVideoDevices, onState = () => {} }) {
  let ff = null;
  let config = null; // SPS/PPS terakhir: ffmpeg yang baru dimulai butuh ini sebelum bingkai pertama
  let gotKey = false;
  let configSent = false; // ffmpeg yang sedang berjalan sudah menerima SPS/PPS
  let failed = false;
  let rot = 0; // putaran gambar dari HP; berubah berarti ffmpeg dimulai ulang dengan filter baru

  function start() {
    const device = findLoopback(devices());
    if (!device) {
      failed = true; // tidak dicari lagi sampai aliran berikutnya
      onState({ virtual: null, error: null });
      return false;
    }
    try {
      ff = spawn('ffmpeg', ffmpegArgs(device, rot), { stdio: ['pipe', 'ignore', 'pipe'] });
    } catch {
      failed = true;
      onState({ virtual: null, error: 'Kamera virtual butuh ffmpeg. Pasang: sudo apt install ffmpeg' });
      return false;
    }
    const proc = ff;
    let stderr = '';
    proc.stderr?.on('data', (c) => { stderr = (stderr + c).slice(-400); });
    proc.on('error', (e) => {
      failed = true;
      onState({ virtual: null, error: e.code === 'ENOENT' ? 'Kamera virtual butuh ffmpeg. Pasang: sudo apt install ffmpeg' : e.message });
    });
    proc.on('close', (code) => {
      if (ff === proc) ff = null;
      if (code && !failed) onState({ virtual: null, error: /busy|permission/i.test(stderr) ? `${device} sedang dipakai atau tidak boleh ditulis` : 'Kamera virtual berhenti' });
    });
    proc.stdin.on('error', () => {});
    gotKey = false;
    configSent = false;
    onState({ virtual: device, error: null });
    return true;
  }

  return {
    write(packet) {
      if (!packet || packet.length < 5 || failed) return;
      const kind = packet[0] & 15; // 4 bit atas: putaran
      const turn = packet[0] >> 4;
      const data = packet.subarray(5);
      if (turn !== rot) {
        rot = turn;
        ff?.stdin.end();
        ff = null;
        gotKey = false;
        configSent = false;
      }
      if (kind === 0) config = Buffer.from(data);
      if (!ff && !start()) return;
      if (kind === 0) {
        configSent = true;
        return void ff.stdin.write(data);
      }
      if (kind === 1) {
        if (!configSent && config) ff.stdin.write(config);
        configSent = true;
        gotKey = true;
      }
      if (!gotKey) return;
      if (ff.stdin.writableLength > 4 * 1024 * 1024) { gotKey = false; return; } // ffmpeg tertinggal: tunggu bingkai kunci berikutnya
      ff.stdin.write(data);
    },
    stop() {
      ff?.stdin.end();
      ff = null;
      gotKey = false;
      failed = false;
    },
  };
}
