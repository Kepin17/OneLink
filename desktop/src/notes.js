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

