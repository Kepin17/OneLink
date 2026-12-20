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
