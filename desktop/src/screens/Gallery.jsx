// Galeri foto dan video HP: album, filter, pencarian cerdas, pratinjau bertahap.
import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Chips, SearchBar, T, Title, color, radius, space, useDebounced } from '../ui.jsx';
import { Locked } from './Screen.jsx';
import { DATE_FILTERS, applyFilters, formatSize, smartSearch } from '../search.js';
import { formatDate } from '../format.js';

const link = window.oneLink;
const PAGE = 24;
const KIND_FILTERS = [['all', 'Semua'], ['foto', 'Foto'], ['video', 'Video']];

// Antrean pratinjau: paling banyak 3 tarikan adb sekaligus supaya HP tidak kewalahan
const queue = [];
let active = 0;
function enqueue(job) {
  return new Promise((resolve, reject) => {
    queue.push({ job, resolve, reject });
    pump();
  });
}
function pump() {
  while (active < 3 && queue.length) {
    const { job, resolve, reject } = queue.shift();
    active++;
    job().then(resolve, reject).finally(() => {
      active--;
      pump();
    });
  }
}

/** Pratinjau yang baru dimuat saat terlihat di layar. */
function Thumb({ serial, album, item }) {
  const box = useRef(null);
  const [src, setSrc] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!item.preview || !box.current) return;
    let cancelled = false;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      enqueue(() => (cancelled ? Promise.resolve(null) : link.galleryThumb(serial, album, item.name)))
        .then((url) => !cancelled && url && setSrc(url))
        .catch(() => !cancelled && setFailed(true));
    }, { rootMargin: '200px' });
    io.observe(box.current);
    return () => {
      cancelled = true;
      io.disconnect();
    };
  }, [serial, album, item.name, item.preview]);

  const label = item.preview ? (failed ? 'Gagal memuat' : '') : item.name.split('.').pop().toUpperCase();
  return (
    <div ref={box} style={{ width: '100%', aspectRatio: '1 / 1', borderRadius: radius.m, overflow: 'hidden', background: color.washi }}>
      {src ? (
        <img src={src} alt={item.name} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', height: '100%' }}>
          <T style={{ color: color.mist, fontSize: 12 }}>{label}</T>
        </View>
      )}
    </div>
  );
}

export default function Gallery({ device, act }) {
  const serial = device?.serial;
  const [albums, setAlbums] = useState([]);
  const [album, setAlbum] = useState('camera');
  const [items, setItems] = useState(null);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('all');
  const [date, setDate] = useState('all');
  const [shown, setShown] = useState(PAGE);
  const q = useDebounced(query, 250);

  useEffect(() => {
    link.albums().then(setAlbums);
  }, []);

  const load = async () => {
    if (!serial) return;
    setItems(null);
    setItems((await act(() => link.listGallery(serial, album))) ?? []);
  };
  useEffect(() => void load(), [serial, album]);
  useEffect(() => {
    setShown(PAGE);
  }, [q, kind, date, album]);

  const results = useMemo(() => smartSearch(applyFilters(items ?? [], { kind, date }), q), [items, kind, date, q]);

  const save = async (item, open) => {
    const file = await act(() => link.saveMedia(serial, album, item.name), open ? null : (f) => `Disimpan: ${f}`);
    if (file && open) act(() => link.openSaved(file));
  };

  if (!device) return (<View><Title kanji="写真" hint="Foto dan video di HP.">Galeri</Title><Locked /></View>);

  return (
    <View>
      <Title kanji="写真" hint="Foto dan video di HP. Pratinjau dimuat saat digulir.">Galeri</Title>
      <Card>
        <Chips options={albums.map((a) => [a.id, a.label])} value={album} onChange={setAlbum} />
        <SearchBar value={query} onChange={setQuery} placeholder="Cari: nama, tanggal (mis. des 2026), atau jenis" />
        <Chips options={KIND_FILTERS} value={kind} onChange={setKind} />
        <Chips options={DATE_FILTERS} value={date} onChange={setDate} />
      </Card>

      {items === null ? (
        <Card><T style={{ color: color.mist }}>Memuat…</T></Card>
      ) : results.length === 0 ? (
        <Card>
          <T style={{ color: color.mist }}>{items.length ? 'Tidak ada yang cocok dengan pencarian atau filter.' : 'Album ini kosong atau tidak ada di HP.'}</T>
          <Button kind="ghost" title="Muat ulang" onPress={load} />
        </Card>
      ) : (
        <>
          <T style={{ color: color.mist, marginBottom: space.s }}>{results.length} dari {items.length} file</T>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: space.m }}>
            {results.slice(0, shown).map((item) => (
              <View key={item.name} dataSet={{ item: 1 }} style={{ gap: 6 }}>
                <Thumb serial={serial} album={album} item={item} />
                <T numberOfLines={1} style={{ fontSize: 12 }}>{item.name}</T>
                <T style={{ fontSize: 11, color: color.mist }}>{formatDate(item.mtime)} · {formatSize(item.size)}</T>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Button kind="ghost" title="Simpan" onPress={() => save(item, false)} />
                  <Button kind="ghost" title="Buka" onPress={() => save(item, true)} />
                </View>
              </View>
            ))}
          </div>
          {shown < results.length && (
            <View style={{ alignItems: 'center', marginTop: space.l }}>
              <Button kind="ghost" title={`Muat lebih banyak (${results.length - shown} lagi)`} onPress={() => setShown((n) => n + PAGE)} />
            </View>
          )}
        </>
      )}
    </View>
  );
}
