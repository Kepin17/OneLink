// Daftar notifikasi di desktop. Fungsi murni, diuji di notes.test.js.

/**
 * Masukkan notifikasi baru ke daftar. Beberapa app (mis. WhatsApp) mengirim pesan yang sama dua kali
 * (ringkasan dan pesan); yang isinya sama digabung, dan yang bisa dibalas yang dipertahankan.
 */
export function mergeNote(list, n, now = Date.now()) {
  const rest = list.filter((x) => x.key !== n.key);
  if (n.removed) return rest;
  const same = (x) => x.app === n.app && x.title === n.title && x.text === n.text;
  const twin = rest.find(same);
  if (twin?.canReply && !n.canReply) return rest; // versi yang bisa dibalas sudah ada
  return [{ ...n, at: now }, ...rest.filter((x) => !same(x))].slice(0, 100);
}


export const HISTORY_MAX = 500;

/**
 * Riwayat notifikasi (hanya di memori). Notifikasi yang dihapus di HP tetap tersimpan dan ditandai,
 * pembaruan dengan key yang sama menggantikan isinya. Terbaru di atas.
 */
export function addHistory(list, n, now = Date.now()) {
  const i = list.findIndex((x) => x.key === n.key);
  if (n.removed) {
    if (i < 0) return list;
    const copy = list.slice();
    copy[i] = { ...copy[i], removed: true };
    return copy;
  }
  let rest = i < 0 ? list : list.filter((_, j) => j !== i);
  // Kembaran yang datang hampir bersamaan (ringkasan dan pesan) dicatat sekali
  const twin = rest.find((x) => x.app === n.app && x.title === n.title && x.text === n.text && Math.abs(now - (x.at ?? 0)) < 5000);
  if (twin) rest = rest.filter((x) => x !== twin);
  const canReply = n.canReply || twin?.canReply || false;
  return [{ ...n, canReply, at: now, removed: false }, ...rest].slice(0, HISTORY_MAX);
}

/** Pengenal app untuk pengaturan bisukan: nama paket, atau nama app dari HP versi lama. */
export const appId = (n) => n.pkg || n.app;

/** Daftar app unik dari riwayat dan daftar bisukan, untuk halaman Atur app. */
export function appsFrom(history, muted) {
  const map = new Map();
  for (const n of history) {
    const id = appId(n);
    if (!id) continue;
    const a = map.get(id) ?? { id, name: n.app || id, count: 0, last: 0 };
    a.count++;
    a.last = Math.max(a.last, n.at ?? 0);
    map.set(id, a);
  }
  for (const id of muted) if (!map.has(id)) map.set(id, { id, name: id, count: 0, last: 0 });
  return [...map.values()].map((a) => ({ ...a, muted: muted.includes(a.id) })).sort((x, y) => y.last - x.last || x.name.localeCompare(y.name));
}
