// Jendela mirror mode Tanpa debug: H.264 dari HP diurai dengan WebCodecs dan digambar ke kanvas.
// Klik = ketuk, seret = geser, klik kanan = Kembali. Sentuhan dikirim dalam koordinat 0..1.
const canvas = document.getElementById('screen');
const ctx = canvas.getContext('2d');
const wait = document.getElementById('wait');
// Jendela yang sama dipakai untuk kamera HP (#cam): tanpa bilah tombol dan tanpa sentuhan
const CAM = location.hash === '#cam';
if (CAM) {
  document.title = 'Kamera HP · oneLink';
  document.getElementById('bar').remove();
  document.getElementById('stage').style.bottom = '0';
  canvas.style.cursor = 'default';
  wait.innerHTML = '<b><span class="k">写真</span>Menunggu kamera HP</b>Di app oneLink HP, buka Remote lalu Webcam.';
}
let decoder = null;
let config = null; // SPS/PPS terakhir, ditempel di depan bingkai kunci
let codec = null;
let gotKey = false;

/** "avc1.PPCCLL" dari SPS (NAL tipe 7) di dalam aliran Annex B. */
function codecFromConfig(data) {
  for (let i = 0; i + 4 < data.length; i++) {
    const start3 = data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 1;
    if (!start3) continue;
    const nal = data[i + 3];
    if ((nal & 0x1f) === 7) {
      const hex = (b) => b.toString(16).padStart(2, '0');
      return `avc1.${hex(data[i + 4])}${hex(data[i + 5])}${hex(data[i + 6])}`;
    }
  }
  return 'avc1.42e01f';
}

function makeDecoder() {
  decoder?.close?.();
  decoder = new VideoDecoder({
    output: (frame) => {
      if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
        canvas.width = frame.displayWidth;
        canvas.height = frame.displayHeight;
      }
      ctx.drawImage(frame, 0, 0);
      frame.close();
      canvas.style.display = 'block';
      wait.style.display = 'none';
    },
    error: () => { gotKey = false; makeDecoder(); },
  });
  decoder.configure({ codec, optimizeForLatency: true });
}

window.mirror.onPacket(({ kind, data }) => {
  const bytes = new Uint8Array(data);
  if (kind === 0) {
    config = bytes;
    const c = codecFromConfig(bytes);
    if (c !== codec || !decoder) { codec = c; gotKey = false; makeDecoder(); }
    return;
  }
  if (!decoder || !config) return;
  if (kind === 1) gotKey = true;
  if (!gotKey) return;
  let chunk = bytes;
  if (kind === 1) {
    chunk = new Uint8Array(config.length + bytes.length);
    chunk.set(config);
    chunk.set(bytes, config.length);
  }
  if (decoder.decodeQueueSize > 6 && kind !== 1) return; // tertinggal: lewati sampai bingkai kunci
  decoder.decode(new EncodedVideoChunk({ type: kind === 1 ? 'key' : 'delta', timestamp: Math.round(performance.now() * 1000), data: chunk }));
});

window.mirror.onStatus((s) => {
  if (s.ended) {
    canvas.style.display = 'none';
    wait.style.display = 'block';
    wait.innerHTML = CAM
      ? '<b><span class="k">写真</span>Kamera berhenti</b>Webcam dimatikan di HP atau sambungan putus. Jendela ini menunggu kamera dinyalakan lagi.'
      : '<b><span class="k">画面</span>Mirroring berhenti</b>HP berhenti merekam layar atau sambungan WiFi putus. Tutup jendela ini lalu mulai lagi dari oneLink.';
  } else if (s.text) {
    wait.lastChild.textContent = s.text;
  }
});

// Sentuhan (tidak untuk kamera)
const at = (e) => {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
};
let down = null;
canvas.addEventListener('mousedown', (e) => { if (!CAM && e.button === 0) down = { ...at(e), t: performance.now(), px: e.clientX, py: e.clientY }; });
canvas.addEventListener('mouseup', (e) => {
  if (e.button !== 0 || !down) return;
  const p = at(e);
  const moved = Math.hypot(e.clientX - down.px, e.clientY - down.py) > 8;
  const ms = Math.min(1500, Math.max(80, Math.round(performance.now() - down.t)));
  window.mirror.input(moved ? { kind: 'swipe', x: down.x, y: down.y, x2: p.x, y2: p.y, ms } : { kind: 'tap', x: p.x, y: p.y, ms: 60 });
  down = null;
});
canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!CAM) window.mirror.input({ kind: 'back' }); });
document.querySelectorAll('button[data-kind]').forEach((b) => b.addEventListener('click', () => window.mirror.input({ kind: b.dataset.kind })));
