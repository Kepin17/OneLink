// Jendela tersembunyi (Windows): suara mikrofon HP diputar ke "CABLE Input" (VB-Audio Virtual Cable),
// sehingga app rapat bisa memakai "CABLE Output" sebagai mikrofon. PCM 16-bit, 48 kHz, mono.
const RATE = 48000;
let ctx = null;
let playhead = 0;

async function setup() {
  const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  const cable = devices.find((d) => d.kind === 'audiooutput' && /CABLE Input/i.test(d.label));
  if (!cable) return window.micOut.status({ ready: false });
  ctx = new AudioContext({ sampleRate: RATE, sinkId: cable.deviceId, latencyHint: 'interactive' });
  window.micOut.status({ ready: true, device: cable.label });
}

window.micOut.onPcm((data) => {
  if (!ctx) return;
  const bytes = new Uint8Array(data);
  const samples = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1);
  const buf = ctx.createBuffer(1, samples.length, RATE);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < samples.length; i++) ch[i] = samples[i] / 32768;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  // Penyangga kecil 60 md; jika tertinggal atau terlalu jauh di depan, mulai ulang dari sekarang
  const now = ctx.currentTime;
  if (playhead < now + 0.01 || playhead > now + 0.3) playhead = now + 0.06;
  src.start(playhead);
  playhead += buf.duration;
});

setup();
