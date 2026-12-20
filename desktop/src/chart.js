// Garis riwayat baterai untuk SVG. Fungsi murni, diuji di chart.test.js.

/**
 * Ubah titik { t, level } menjadi path SVG berskala ke kotak w x h.
 * Sumbu waktu selalu `hours` jam terakhir sampai `now`, level 0..100 (100 di atas).
 * Kurva dihaluskan dengan titik kendali di tengah tiap ruas, supaya tidak tampak patah-patah.
 * Mengembalikan { line, area, last } atau null jika titik kurang dari dua.
 */
export function batteryPath(points, { w, h, now, hours = 6, pad = 2 }) {
  const from = now - hours * 3600_000;
  const pts = points.filter((p) => p.t >= from && p.t <= now);
  if (pts.length < 2) return null;
  const x = (t) => pad + ((t - from) / (now - from)) * (w - pad * 2);
  const y = (l) => pad + (1 - Math.max(0, Math.min(100, l)) / 100) * (h - pad * 2);
  const xy = pts.map((p) => [x(p.t), y(p.level)]);
  const r = (n) => Math.round(n * 10) / 10;
  let line = `M${r(xy[0][0])},${r(xy[0][1])}`;
  for (let i = 1; i < xy.length; i++) {
    const [px, py] = xy[i - 1];
    const [cx, cy] = xy[i];
    const mx = (px + cx) / 2;
    line += ` C${r(mx)},${r(py)} ${r(mx)},${r(cy)} ${r(cx)},${r(cy)}`;
  }
  const area = `${line} L${r(xy.at(-1)[0])},${h} L${r(xy[0][0])},${h} Z`;
  return { line, area, last: { x: r(xy.at(-1)[0]), y: r(xy.at(-1)[1]) } };
}

/**
 * Byte ke teks GB/MB singkat, mis. "84 GB" atau "512 MB".
 * `binary`: pakai 1024 (RAM dijual dalam GiB: 8 GB RAM = 8 GiB).
 */
export function bytes(n, binary = false) {
  if (n == null) return '–';
  const G = binary ? 1024 ** 3 : 1e9;
  const M = binary ? 1024 ** 2 : 1e6;
  if (n >= G) return `${n >= 100 * G ? Math.round(n / G) : Math.round((n / G) * 10) / 10} GB`;
  return `${Math.round(n / M)} MB`;
}

/** "baru saja", "2 mnt lalu", "1 jam lalu". */
export function ago(ms, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 45) return 'baru saja';
  if (s < 3600) return `${Math.round(s / 60)} mnt lalu`;
  return `${Math.round(s / 3600)} jam lalu`;
}
