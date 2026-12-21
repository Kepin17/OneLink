// Pengolah suara mikrofon HP di laptop: volume otomatis naik ke tingkat bicara yang nyaman, dengung rendah dibuang,
// derau antar kata diredam, dan puncak dibatasi halus supaya tidak pecah. Murni (tanpa Electron) supaya bisa diuji.
// Masukan dan keluaran: Buffer PCM 16-bit little-endian mono 48 kHz, potongan berapa pun (HP mengirim 20 md).

const HIGHPASS = 0.987;      // penyaring dengung di bawah sekitar 100 Hz pada 48 kHz (kipas, getaran meja)
const TARGET = 0.14;         // RMS tujuan, sekitar -17 dBFS: bicara jelas tanpa mendekati batas
const MAX_GAIN = 24;         // penguatan paling besar (sekitar +27 dB); mikrofon HP yang kecil perlu sebesar ini
const GATE = 0.004;          // di bawah RMS ini dianggap hening (derau): penguatan ditahan, suara diredam
const QUIET = 0.3;           // pengali suara saat hening
const KNEE = 0.8;            // di atas ini pembatas halus bekerja

/** Pembatas halus: lurus sampai KNEE, lalu melengkung mendekati 1 tanpa memotong keras. */
export function softLimit(x) {
  const a = Math.abs(x);
  return a <= KNEE ? x : Math.sign(x) * (KNEE + (1 - KNEE) * Math.tanh((a - KNEE) / (1 - KNEE)));
}

export function createMicDsp() {
  let px = 0; // sampel masukan sebelumnya (penyaring dengung)
  let py = 0; // keluaran penyaring sebelumnya
  let gain = 1;
  let quiet = 1;

  return {
    process(buf) {
      const n = buf.length >> 1;
      if (n === 0) return buf;
      const x = new Float32Array(n);
      let sum = 0;
      for (let i = 0; i < n; i++) {
        const s = buf.readInt16LE(i * 2) / 32768;
        py = HIGHPASS * (py + s - px);
        px = s;
        x[i] = py;
        sum += py * py;
      }
      const rms = Math.sqrt(sum / n);
      const from = gain;
      const fromQuiet = quiet;
      if (rms > GATE) {
        const want = Math.min(MAX_GAIN, Math.max(1, TARGET / rms));
        gain += (want - gain) * (want < gain ? 0.5 : 0.05); // turun cepat (hindari pecah), naik pelan (hindari desis)
        quiet += (1 - quiet) * 0.5;
      } else {
        quiet += (QUIET - quiet) * 0.25;
      }
      const out = Buffer.allocUnsafe(n * 2);
      for (let i = 0; i < n; i++) {
        const t = (i + 1) / n; // pindah mulus dari penguatan lama ke baru, tanpa loncatan di batas potongan
        const g = (from + (gain - from) * t) * (fromQuiet + (quiet - fromQuiet) * t);
        out.writeInt16LE(Math.round(softLimit(x[i] * g) * 32767), i * 2);
      }
      return out;
    },
  };
}
