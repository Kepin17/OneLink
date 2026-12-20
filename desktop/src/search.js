// Pencarian cerdas untuk galeri dan file. Fungsi murni, diuji di search.test.js.
// - Tidak peka huruf besar dan aksen ("resume" menemukan "Résumé.pdf")
// - Cocok di awal kata, di tengah, singkatan berurutan ("scrsht" -> Screenshot)
// - Tahan salah ketik ("lapran" -> laporan)
// - Paham tanggal di nama file kamera dan waktu file ("desember", "2026", "des 2026")
// - Paham jenis file ("foto", "video", "pdf", "dokumen")

const MONTHS = [
  ['januari', 'jan', 'january'], ['februari', 'feb', 'february', 'pebruari'], ['maret', 'mar', 'march'],
  ['april', 'apr'], ['mei', 'may'], ['juni', 'jun', 'june'], ['juli', 'jul', 'july'],
  ['agustus', 'agu', 'ags', 'aug', 'august'], ['september', 'sep', 'sept'], ['oktober', 'okt', 'oct', 'october'],
  ['november', 'nov', 'nop', 'nopember'], ['desember', 'des', 'dec', 'december'],
];

export const KINDS = {
  foto: { label: 'Foto', ext: ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'gif', 'bmp'], words: ['foto', 'gambar', 'photo', 'image'] },
  video: { label: 'Video', ext: ['mp4', 'mov', '3gp', 'mkv', 'webm', 'avi'], words: ['video', 'rekaman'] },
  audio: { label: 'Audio', ext: ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'opus', 'flac', 'amr'], words: ['audio', 'musik', 'lagu', 'suara'] },
  dokumen: { label: 'Dokumen', ext: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'odt', 'ods', 'odp', 'md', 'rtf'], words: ['dokumen', 'document', 'doc'] },
  arsip: { label: 'Arsip', ext: ['zip', 'rar', '7z', 'tar', 'gz', 'tgz'], words: ['arsip', 'archive', 'zip'] },
  apk: { label: 'APK', ext: ['apk', 'apks', 'xapk'], words: ['apk', 'aplikasi', 'app'] },
};

export const extOf = (name) => (/\.([^.]+)$/.exec(name)?.[1] ?? '').toLowerCase();
export function kindOf(name) {
  const ext = extOf(name);
  return Object.keys(KINDS).find((k) => KINDS[k].ext.includes(ext)) ?? 'lainnya';
}

export const normalize = (s) =>
  String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Pecah jadi kata: pemisah non-alfanumerik, dan batas huruf-angka ("img2026" -> img, 2026). */
export const words = (s) => normalize(s).match(/[a-z]+|\d+/g) ?? [];

/** Tanggal dari nama file kamera/screenshot, mis. IMG_20261220_101530.jpg. */
export function dateFromName(name) {
  const m = /(?:^|\D)((?:19|20)\d{2})[-_]?(0[1-9]|1[0-2])[-_]?(0[1-9]|[12]\d|3[01])(?!\d)/.exec(name);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

/** Kata kunci yang bisa dicari untuk satu file. */
export function keywords(item) {
  const set = new Set(words(item.name));
  const kind = kindOf(item.name);
  if (KINDS[kind]) KINDS[kind].words.forEach((w) => set.add(w));
  const date = dateFromName(item.name) ?? (item.mtime ? new Date(item.mtime) : null);
  if (date && !Number.isNaN(date.getTime())) {
    set.add(String(date.getFullYear()));
    MONTHS[date.getMonth()].forEach((w) => set.add(w));
    set.add(String(date.getDate()));
  }
  return [...set];
}

/** Jarak edit dengan transposisi (Damerau, versi OSA), berhenti dini jika melewati `max`. */
export function editDistance(a, b, max = Infinity) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2 = null;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      best = Math.min(best, v);
    }
    if (best > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
}

const isSubsequence = (q, w) => {
  let i = 0;
  for (const c of w) if (c === q[i]) i++;
  return i === q.length;
};
const typoBudget = (len) => (len >= 8 ? 2 : len >= 4 ? 1 : 0);

/** Skor satu kata kueri terhadap kata kunci file. 0 berarti tidak cocok. */
export function scoreToken(q, keys, full) {
  const numeric = /^\d+$/.test(q);
  let best = 0;
  for (const w of keys) {
    if (w === q) return 10;
    if (w.startsWith(q)) best = Math.max(best, 8);
    else if (w.includes(q)) best = Math.max(best, 6);
    else if (numeric) continue; // angka harus cocok persis atau berurutan
    else if (q.length >= 3 && q[0] === w[0] && isSubsequence(q, w)) best = Math.max(best, 4);
    else {
      const budget = typoBudget(q.length);
      if (budget && w.length >= 3) {
        // Bandingkan dengan seluruh kata, atau awalannya sepanjang kueri (mengetik belum selesai)
        const d = Math.min(editDistance(q, w, budget), editDistance(q, w.slice(0, q.length), budget));
        if (d <= budget) best = Math.max(best, d === 1 ? 3 : 2);
      }
    }
  }
  if (!best && q.length >= 2 && full.includes(q)) best = 5; // mis. "s2" di tengah nama
  return best;
}

/** Saring dan urutkan. Semua kata kueri harus cocok; kueri kosong = urutan asli. */
export function smartSearch(items, query) {
  const qs = words(query);
  if (!qs.length) return items;
  const out = [];
  items.forEach((item, index) => {
    const keys = keywords(item);
    const full = normalize(item.name);
    let total = full.startsWith(qs[0]) ? 2 : 0; // nama yang diawali kueri lebih relevan
    for (const q of qs) {
      const s = scoreToken(q, keys, full);
      if (!s) return;
      total += s;
    }
    out.push({ item, total, index });
  });
  return out.sort((a, b) => b.total - a.total || a.index - b.index).map((x) => x.item);
}

export const DATE_FILTERS = [
  ['all', 'Semua waktu'],
  ['today', 'Hari ini'],
  ['7d', '7 hari'],
  ['30d', '30 hari'],
  ['year', 'Tahun ini'],
];

/** Filter jenis dan waktu. `now` bisa diisi untuk pengujian. */
export function applyFilters(items, { kind = 'all', date = 'all' } = {}, now = Date.now()) {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  const since = {
    today: day.getTime(),
    '7d': now - 7 * 864e5,
    '30d': now - 30 * 864e5,
    year: new Date(day.getFullYear(), 0, 1).getTime(),
  }[date];
  return items.filter((it) => {
    if (kind !== 'all' && kindOf(it.name) !== kind) return false;
    if (since !== undefined && !(it.mtime >= since)) return false;
    return true;
  });
}

/** Ukuran yang mudah dibaca: 2,4 MB */
export function formatSize(bytes) {
  if (!(bytes >= 0)) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let v = bytes;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u++;
  }
  return `${u === 0 ? v : v.toFixed(1).replace('.', ',')} ${units[u]}`;
}
