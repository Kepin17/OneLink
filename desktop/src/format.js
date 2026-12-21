// Format teks untuk antarmuka. Fungsi murni, diuji di format.test.js.

/** Teks singkat untuk bilah samping, mis. "Baterai 82% · Mengecas". */
export function batteryLabel(b) {
  if (!b) return null;
  const state = b.full ? 'Penuh' : b.charging ? 'Mengecas' : null;
  return `Baterai ${b.level}%${state ? ` · ${state}` : ''}`;
}

const DATE = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
/** Tanggal pendek, mis. "20 Des 2026". */
export const formatDate = (ms) => (ms ? DATE.format(new Date(ms)) : '');

/** Teks sisa waktu kode pencocokan: "Berlaku 0:42", atau "Kode kedaluwarsa" jika sudah lewat. */
export const codeLeft = (end, now = Date.now()) => {
  const s = Math.max(0, Math.ceil((end - now) / 1000));
  return s ? `Berlaku ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'Kode kedaluwarsa';
};
