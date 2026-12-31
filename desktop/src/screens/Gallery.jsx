// Galeri foto dan video HP: album, filter, pencarian cerdas, pratinjau cepat, dan penampil.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pressable, View } from 'react-native';
import { Button, Card, Chips, SearchBar, Sentinel, T, TextButton, Title, color, radius, space, useDebounced, NeedsDebug } from '../ui.jsx';
import { isLanDevice } from '../devices.js';
import { Locked } from './Screen.jsx';
import { DATE_FILTERS, applyFilters, formatSize, smartSearch } from '../search.js';
import { formatDate } from '../format.js';

const link = window.oneLink;
const PAGE = 36;
const KIND_FILTERS = [['all', 'Semua'], ['foto', 'Foto'], ['video', 'Video']];

// Antrean pratinjau: paling banyak 4 tarikan adb sekaligus. Yang sudah tidak terlihat dibatalkan
// sebelum sempat jalan, jadi gulir cepat tidak menumpuk pekerjaan.
const queue = [];
let running = 0;
function enqueue(job) {
  const entry = { job, cancelled: false };
  entry.promise = new Promise((resolve, reject) => Object.assign(entry, { resolve, reject }));
  queue.push(entry);
  pump();
  return entry;
}
function pump() {
  while (running < 4 && queue.length) {
    const e = queue.shift();
    if (e.cancelled) {
      e.resolve(null);
      continue;
    }
    running++;
    e.job().then(e.resolve, e.reject).finally(() => {
      running--;
      pump();
    });
  }
}

const rotation = (deg) => (deg ? { transform: `rotate(${deg}deg)` } : null);

/** Pratinjau yang dimuat saat mendekati layar. */
function Thumb({ serial, album, item, onOpen }) {
  const box = useRef(null);
  const [thumb, setThumb] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!item.preview || !box.current) return;
    let entry = null;
    let alive = true;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting || entry) return;
      io.disconnect();
      entry = enqueue(() => link.galleryThumb(serial, album, item.name, item.size, item.mtime));
      entry.promise.then((t) => alive && t && setThumb(t)).catch(() => alive && setFailed(true));
    }, { rootMargin: '400px' });
    io.observe(box.current);
    return () => {
      alive = false;
      io.disconnect();
      if (entry) entry.cancelled = true;
    };
  }, [serial, album, item.name, item.preview]);

  const ext = item.name.split('.').pop().toUpperCase();
  return (
    <Pressable role="button" aria-label={`Buka ${item.name}`} onPress={onOpen}>
      {({ hovered }) => (
        <div ref={box} className={thumb ? 'thumb' : item.preview && !failed ? 'thumb skeleton' : 'thumb'}
          style={{ width: '100%', aspectRatio: '1 / 1', borderRadius: radius.m, overflow: 'hidden', background: color.tile, position: 'relative' }}>
          {thumb ? (
            <img src={thumb.url} alt={item.name} decoding="async" className="fade-in"
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', transition: 'transform 300ms', ...rotation(thumb.rotate),
                scale: hovered ? '1.04' : '1' }} />
          ) : (
            <View style={{ height: '100%', alignItems: 'center', justifyContent: 'center' }}>
              <T style={{ color: color.muted, fontSize: 12 }}>{item.preview ? (failed ? 'Gagal memuat' : '') : ext}</T>
            </View>
          )}
        </div>
      )}
    </Pressable>
  );
}

/** Penampil layar penuh: gambar besar, geser dengan panah, simpan atau buka. */
function Viewer({ serial, album, list, index, setIndex, save }) {
  const item = list[index];
  const [big, setBig] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setBig(null);
    if (!item?.preview) return;
    let alive = true;
    setLoading(true);
    link.galleryPreview(serial, album, item.name)
      .then((b) => alive && setBig(b))
      .catch(() => {})
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [serial, album, item?.name]);

  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') setIndex(null);
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') e.preventDefault(); // jangan menggulir halaman di belakang
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(list.length - 1, i + 1));
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1));
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [list.length]);

  if (!item) return null;
  return (
    <View dataSet={{ backdrop: 1 }} role="dialog" aria-modal="true" aria-label={item.name}
      style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(16,17,20,0.9)', zIndex: 50, padding: space.l, gap: space.m, overscrollBehavior: 'contain' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
        <View style={{ flex: 1 }}>
          <T numberOfLines={1} style={{ color: color.onAccent, fontWeight: '600' }}>{item.name}</T>
          <T style={{ color: '#C4C7CE', fontSize: 12 }}>{formatDate(item.mtime)}, {formatSize(item.size)}, {index + 1} dari {list.length}</T>
        </View>
        <TextButton light title="Simpan" onPress={() => save(item, false)} />
        <TextButton light title="Buka" onPress={() => save(item, true)} />
        <TextButton light title="Tutup" onPress={() => setIndex(null)} />
      </View>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.m }}>
        <TextButton light title="‹" big disabled={index === 0} onPress={() => setIndex(index - 1)} />
        <View style={{ flex: 1, height: '100%', alignItems: 'center', justifyContent: 'center' }}>
          {big ? (
            <img src={big.url} alt={item.name} className="fade-in"
              style={{ maxWidth: big.rotate % 180 ? '70vh' : '100%', maxHeight: big.rotate % 180 ? '70vw' : '100%', objectFit: 'contain', ...rotation(big.rotate) }} />
          ) : (
            <T style={{ color: '#C4C7CE', fontWeight: '600', fontSize: 18 }}>
              {item.preview ? (loading ? 'Memuat gambar…' : 'Gambar tidak bisa dimuat') : 'Pratinjau belum tersedia untuk file ini. Tekan Buka untuk melihatnya di komputer.'}
            </T>
          )}
        </View>
        <TextButton light title="›" big disabled={index === list.length - 1} onPress={() => setIndex(index + 1)} />
      </View>
    </View>
  );
}

export default function Gallery({ device, act }) {
  const serial = isLanDevice(device) ? undefined : device?.serial; // mode Tanpa debug: tidak ada adb untuk dibaca
  const [albums, setAlbums] = useState([]);
  const [album, setAlbum] = useState('camera');
  const [items, setItems] = useState(null);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('all');
  const [date, setDate] = useState('all');
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState(null); // indeks di hasil
  const q = useDebounced(query, 250);

  useEffect(() => {
    link.albums().then(setAlbums);
  }, []);

  const load = async () => {
    if (!serial) return;
    queue.forEach((e) => (e.cancelled = true));
    setItems(null);
    setItems((await act(() => link.listGallery(serial, album))) ?? []);
  };
  useEffect(() => void load(), [serial, album]);
  useEffect(() => {
    setShown(PAGE);
  }, [q, kind, date, album]);

  const results = useMemo(() => smartSearch(applyFilters(items ?? [], { kind, date }), q), [items, kind, date, q]);

  const save = async (item, openIt) => {
    const file = await act(() => link.saveMedia(serial, album, item.name), openIt ? null : (f) => `Disimpan: ${f}`);
    if (file && openIt) act(() => link.openSaved(file));
  };

  if (!device) return (<View><Title hint="Foto dan video di HP.">Galeri</Title><Locked /></View>);
  if (isLanDevice(device)) return (<View><Title hint="Foto dan video di HP.">Galeri</Title><NeedsDebug what="Galeri" /></View>);

  return (
    <View>
      <Title hint="Foto dan video di HP. Klik foto untuk melihat lebih besar.">Galeri</Title>
      <Card style={{ gap: 10, padding: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.m }}>
          <Chips options={albums.map((a) => [a.id, a.label])} value={album} onChange={setAlbum} />
          <View style={{ flex: 1, minWidth: 260 }}>
            <SearchBar value={query} onChange={setQuery} placeholder="Cari: nama, tanggal (mis. des 2026), atau jenis" />
          </View>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.m }}>
          <Chips options={KIND_FILTERS} value={kind} onChange={setKind} />
          <Chips options={DATE_FILTERS} value={date} onChange={setDate} />
        </View>
      </Card>

      {items === null ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: space.s }}>
          {Array.from({ length: 12 }, (_, i) => (
            <div key={i} className="thumb skeleton" style={{ aspectRatio: '1 / 1', borderRadius: radius.m, background: color.tile }} />
          ))}
        </div>
      ) : results.length === 0 ? (
        <Card>
          <T style={{ color: color.muted }}>{items.length ? 'Tidak ada yang cocok dengan pencarian atau filter.' : 'Album ini kosong atau tidak ada di HP.'}</T>
          <Button kind="ghost" title="Muat ulang" onPress={load} />
        </Card>
      ) : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: space.s }}>
            <T style={{ color: color.muted, flex: 1 }}>{results.length} dari {items.length} file</T>
            <TextButton title="Muat ulang" onPress={load} />
          </View>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: space.s }}>
            {results.slice(0, shown).map((item, i) => (
              <View key={item.name} style={{ gap: 4 }}>
                <Thumb serial={serial} album={album} item={item} onOpen={() => setOpen(i)} />
                <T numberOfLines={1} style={{ fontSize: 12 }}>{item.name}</T>
                <T style={{ fontSize: 11, color: color.muted }}>{formatDate(item.mtime)}, {formatSize(item.size)}</T>
              </View>
            ))}
          </div>
          {/* Muat halaman berikutnya otomatis saat ujung daftar terlihat */}
          {shown < results.length && <Sentinel key={shown} onVisible={() => setShown((n) => n + PAGE)} />}
        </>
      )}

      {/* Dirender ke body agar selalu menutupi jendela, di posisi gulir mana pun.
          Elemen halaman yang beranimasi (transform) membuat position: fixed ikut tergulir. */}
      {open !== null && createPortal(
        <Viewer serial={serial} album={album} list={results} index={open} setIndex={setOpen} save={save} />,
        document.body,
      )}
    </View>
  );
}
