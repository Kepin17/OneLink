// Menyusun daftar file cloud di HP: jenis, isi folder, urutan, dan isi folder yang dipilih. Tanpa React, supaya bisa dites di desktop.
// Bahannya daftar nama dari laptop: [{ id: 'awan/Kuliah/CV.pdf', name, size, at }], jadi tetap jalan saat laptop terputus.

/** [id, nama, ikon, warna di theme.js, ekstensi]. Yang tidak cocok dengan semuanya masuk Lainnya. */
export const KINDS = [
  ['photo', 'Foto', 'picture', 'good', /\.(jpe?g|png|webp|heic|heif|avif|gif|bmp|tiff?|svg)$/i],
  ['video', 'Video', 'video', 'violet', /\.(mp4|mov|mkv|webm|m4v|3gp|avi)$/i],
  ['doc', 'Dokumen', 'text', 'link', /\.(pdf|docx?|xlsx?|pptx?|od[tsp]|txt|md|csv|rtf|epub|html?|tex|json)$/i],
  ['audio', 'Audio', 'music', 'bad', /\.(mp3|m4a|wav|flac|ogg|opus|aac)$/i],
  ['archive', 'Arsip', 'archive', 'caution', /\.(zip|rar|7z|tar|t?gz|bz2|xz|zst|deb|apk|iso)$/i],
  ['other', 'Lainnya', 'more', 'muted', /^/],
];
export const kindOf = (name) => KINDS.find((k) => k[4].test(name));

/** Isi satu folder ('' untuk yang paling atas), bentuknya sama dengan jawaban "list" dari laptop. */
export function inFolder(names, folder) {
  const start = `awan/${folder ? `${folder}/` : ''}`;
  const folders = new Map();
  const files = [];
  for (const f of names) {
    if (!f.id.startsWith(start)) continue;
    const rest = f.id.slice(start.length);
    const cut = rest.indexOf('/');
    if (cut < 0) { files.push(f); continue; }
    const name = rest.slice(0, cut);
    const old = folders.get(name) ?? { id: start + name, name, dir: true, count: 0, at: 0 };
    folders.set(name, { ...old, count: old.count + 1, at: Math.max(old.at, f.at) });
  }
  return [...folders.values(), ...files];
}

/** by: name, at, atau size. down: dari besar ke kecil. Folder selalu di atas, seperti pengelola file di HP. */
export function sortFiles(items, by, down) {
  const plain = (a, b) => a.name.localeCompare(b.name, 'id', { numeric: true, sensitivity: 'base' });
  const value = (f) => (by === 'size' && f.dir ? f.count : f[by]);
  return [...items].sort((a, b) => Number(Boolean(b.dir)) - Number(Boolean(a.dir)) || (by === 'name' ? plain(a, b) : value(a) - value(b)) * (down ? -1 : 1) || plain(a, b));
}

/** File yang benar benar dipilih: folder diganti semua file di dalamnya, tanpa yang dobel. */
export function filesIn(picked, names) {
  const out = new Map();
  for (const p of picked) for (const f of p.dir ? names.filter((n) => n.id.startsWith(`${p.id}/`)) : [p]) out.set(f.id, f);
  return [...out.values()];
}

/** [kunci, nama, arah awal: true dari besar atau baru] dan kata untuk arahnya. */
export const SORTS = [['name', 'Nama', false], ['at', 'Tanggal', true], ['size', 'Ukuran', true]];
export const sortWord = (by, down) => ({ name: down ? 'Z ke A' : 'A ke Z', at: down ? 'terbaru' : 'terlama', size: down ? 'terbesar' : 'terkecil' })[by];

/** Sisa waktu tautan berbagi: kalimatnya, dan bagian yang tersisa dari 0 sampai 1. */
export function linkLeft({ made, expires }, now = Date.now() / 1000) {
  const s = Math.max(0, expires - now);
  const [n, unit] = s >= 86400 ? [s / 86400, 'hari'] : s >= 3600 ? [s / 3600, 'jam'] : [Math.max(1, s / 60), 'menit'];
  return { text: `Berakhir ${Math.floor(n)} ${unit} lagi`, share: Math.min(1, s / Math.max(1, expires - made)) };
}

/** Ringkasan unduhan untuk kartu yang tertutup. */
export const linkAbout = ({ count, took, opened }) => (count ? `${count} kali diunduh, ${took} perangkat` : opened ? `Dibuka ${opened} perangkat, belum diunduh` : 'Belum dibuka');

/** Daftar tautan di HP dari kartu dan catatan unduhan di server. Bentuk dan aturannya sama dengan listing() di tautan.py. */
export function linkRows(cards, counts, now = Date.now() / 1000) {
  return Object.entries(cards).filter(([, card]) => card?.url && card.info?.files && card.names).map(([id, card]) => {
    const { info } = card;
    const stats = counts[id]?.files ?? {};
    const devices = Object.values(counts[id]?.devices ?? {});
    const files = card.names.map((name, n) => ({ name, size: info.files[n], count: stats[n]?.count ?? 0, devices: devices.filter((d) => d.files.includes(n)).length }));
    const gone = info.once && card.names.every((_, n) => stats[n]?.count || (stats[n]?.claim?.at ?? now) < now - 1800);
    return { id, url: card.url, made: card.made, expires: info.expires, once: info.once, password: info.password, from: card.from ?? 'laptop', files,
      ended: card.off ? 'Dimatikan' : gone ? 'Semua sudah diunduh' : info.expires <= now ? 'Kedaluwarsa' : '',
      size: info.files.reduce((a, b) => a + b, 0), opened: devices.length, took: devices.filter((d) => d.count).length, count: files.reduce((a, f) => a + f.count, 0),
      devices: devices.map(({ kind, at, count }) => ({ kind, at, count })).sort((a, b) => b.at - a.at).slice(0, 50) };
  }).sort((a, b) => b.made - a.made);
}
