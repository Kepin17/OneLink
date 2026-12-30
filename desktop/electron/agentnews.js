// Kabar Agent OneDesk ke HP, dan kabar "sudah dijawab" yang tidak boleh hilang.
// HP yang sedang tidak terjangkau saat permintaan dijawab menerima "gone" begitu tersambung lagi,
// jadi notifikasinya (juga yang di jam) tidak tertinggal. Tidak mengimpor electron supaya bisa diuji (agentnews.test.js).

const MAX = 50; // permintaan yang diingat per HP

/**
 * phones(): HP yang sedang tersambung, [{key, id}]. key tetap sama lewat kabel atau WiFi.
 * send(id, news): kirim ke satu HP; hasilnya 'ok' jika app di HP menerimanya.
 */
export function createAgentNews({ phones, send }) {
  const shown = new Map(); // key -> Set id permintaan yang tampil di HP itu
  const owed = new Map(); // key -> Set id yang sudah dijawab, tetapi HP itu belum tahu
  const add = (map, key, id) => {
    const set = map.get(key) ?? new Set();
    set.add(id);
    if (set.size > MAX) set.delete(set.values().next().value);
    map.set(key, set);
  };
  const deliver = async (p, news) => {
    const ok = await Promise.resolve().then(() => send(p.id, news)).then((r) => r === 'ok', () => false);
    if (news.kind === 'ask') { if (ok) add(shown, p.key, news.id); return; }
    if (news.kind !== 'gone') return;
    if (ok) { shown.get(p.key)?.delete(news.id); owed.get(p.key)?.delete(news.id); } else add(owed, p.key, news.id);
  };
  let line = Promise.resolve(); // urut: "gone" tidak pernah mendahului "ask"-nya
  const next = (work) => (line = line.then(work, work));
  return {
    tell: (news) => next(async () => {
      const online = phones();
      if (news.kind === 'gone') for (const [key, ids] of shown) if (ids.has(news.id) && !online.some((p) => p.key === key)) add(owed, key, news.id);
      await Promise.all(online.map((p) => deliver(p, news)));
    }),
    /** Dipanggil berkala: lunasi kabar yang belum sampai ke HP yang sudah kembali. */
    again: () => {
      if (![...owed.values()].some((s) => s.size)) return line;
      return next(async () => {
        for (const p of phones()) for (const id of [...(owed.get(p.key) ?? [])]) await deliver(p, { kind: 'gone', id });
      });
    },
  };
}
