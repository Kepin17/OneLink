// Statistik pemakaian HP hari ini. Murni, dipakai app HP dan desktop (bisa diuji tanpa HP).
// Titik baterai dicatat HP sebagai [waktu ms, persen, mengisi 0/1], urut naik.

const GAP = 30 * 60_000; // jeda catatan lebih lama dari ini (HP mati atau app dihentikan) tidak dihitung sebagai waktu mengisi

/** 3.540.000 ms -> "59 mnt", 7.500.000 ms -> "2 j 5 mnt" */
export const fmtDuration = (ms) => {
  const m = Math.max(0, Math.round(ms / 60_000));
  return m < 60 ? `${m} mnt` : `${Math.floor(m / 60)} j ${m % 60} mnt`;
};

/** Ringkasan dari titik baterai: lama mengisi, jumlah sesi mengisi, dan persen yang turun saat tidak mengisi. */
export function summarize(samples) {
  let chargeMs = 0;
  let drop = 0;
  let sessions = samples[0]?.[2] ? 1 : 0;
  for (let i = 1; i < samples.length; i++) {
    const [t0, l0, c0] = samples[i - 1];
    const [t1, l1, c1] = samples[i];
    if (c0) chargeMs += Math.min(t1 - t0, GAP);
    else if (l0 > l1) drop += l0 - l1;
    if (!c0 && c1) sessions++;
  }
  return { chargeMs, drop, sessions };
}

/** Bagi hari jadi `n` kotak waktu; tiap kotak berisi titik terakhirnya {level, charging}, atau null jika kosong. */
export function buckets(samples, dayStart, n = 48, slot = 30 * 60_000) {
  return Array.from({ length: n }, (_, i) => {
    const from = dayStart + i * slot;
    const last = samples.filter(([t]) => t >= from && t < from + slot).pop();
    return last ? { level: last[1], charging: last[2] === 1 } : null;
  });
}
