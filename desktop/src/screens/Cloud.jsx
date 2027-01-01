// OneDesk Cloud di laptop ini: ruang, kategori, isi folder, pencarian cerdas, dan menambah file. Tidak butuh HP.
// Yang ditampilkan folder ~/OneDesk Cloud, dikerjakan app/awan_hp.py milik OneDesk (lihat cloudHere di electron/onedesk.js).
// Membagikan lewat tautan ada di Links.jsx.
// Menghapus dan memindahkan sengaja tidak ada di sini: itu tugas Dolphin.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Badge, Button, Card, Empty, Head, Icon, SearchBar, Switch, T, TextButton, Title, color, useDebounced } from '../ui.jsx';
import { isLanDevice } from '../devices.js';
import { formatSize } from '../search.js';
import Links, { ShareDialog } from './Links.jsx';
import { KINDS, SORTS, inFolder, kindOf, sortFiles, sortWord } from '../../../shared/cloud.js';

const link = window.oneLink;
const DATE = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const PHASE = { idle: 'Terbaru', busy: 'Mengunggah', paused: 'Dijeda', metered: 'Menunggu jaringan tanpa kuota', halt: 'Perlu dilihat di Pengaturan', error: 'Server tidak terjangkau' };
const PICTURE = new Set(['photo', 'video']);
const gb = (n) => (n / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 1 });
const muted = { color: color.muted, fontSize: 12.5, lineHeight: 18 };

const Pic = ({ file, thumb, size }) => {
  const [, , icon, tint] = file.dir ? [0, 0, 'folder', 'caution'] : kindOf(file.name);
  return (
    <View style={{ width: size, height: size === '100%' ? 130 : size, borderRadius: 10, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: color.tile, flexShrink: 0 }}>
      {thumb ? <img src={`data:image/jpeg;base64,${thumb}`} alt="" className="fade-in" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <Icon name={icon} size={20} tint={color[tint]} />}
    </View>
  );
};

/** Daftar atau kotak. note: keterangan pengganti, misalnya kalimat yang cocok di hasil pencarian. */
function Files({ items, thumbs, load, grid, onOpen, onDo, note }) {
  const [more, setMore] = useState(1);
  const shown = items.slice(0, more * 60);
  const wanted = shown.filter((f) => !f.dir && PICTURE.has(kindOf(f.name)[0])).map((f) => f.id).join('\n');
  useEffect(() => { if (wanted) load(wanted.split('\n')); }, [wanted]);
  const about = (f) => note?.(f) || `${f.dir ? `${f.count} file` : formatSize(f.size)}, ${DATE.format(f.at * 1000)}`;
  return (
    <>
      <div style={grid ? { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 14 } : undefined}>
        {shown.map((f, i) => (grid ? (
          <View key={f.id} dataSet={{ cloudrow: 1 }}>
            <Pressable role="button" aria-label={f.name} onPress={() => onOpen(f)} style={({ hovered }) => ({ gap: 4, opacity: hovered ? 0.85 : 1 })}>
              <Pic file={f} thumb={thumbs[f.id]} size="100%" />
              <T numberOfLines={1} style={{ fontSize: 13 }}>{f.name}</T>
              <T numberOfLines={1} style={muted}>{about(f)}</T>
            </Pressable>
            {f.dir ? null : (
              <View dataSet={{ tools: 1 }} style={{ position: 'absolute', top: 8, right: 8, flexDirection: 'row', gap: 6 }}>
                {[['share', 'share', 'Bagikan'], ['send', 'phone', 'Kirim ke HP'], ['show', 'folder', 'Lihat di Dolphin']].map(([what, icon, label]) => (
                  <Pressable key={what} role="button" aria-label={`${label}: ${f.name}`} onPress={() => onDo(what, f)}
                    style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: color.card }}>
                    <span title={label} style={{ display: 'flex' }}><Icon name={icon} size={16} tint={color.link} /></span>
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        ) : (
          <View key={f.id} dataSet={{ cloudrow: 1 }} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderColor: color.line }}>
            <Pressable role="button" aria-label={f.name} onPress={() => onOpen(f)} style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Pic file={f} thumb={thumbs[f.id]} size={42} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <T numberOfLines={1}>{f.name}</T>
                <T numberOfLines={note ? 2 : 1} style={muted}>{about(f)}</T>
              </View>
            </Pressable>
            {f.dir ? <Icon name="next" size={16} tint={color.muted} /> : (
              <View dataSet={{ tools: 1 }} style={{ position: 'absolute', right: 0, flexDirection: 'row', backgroundColor: color.card, borderRadius: 16 }}>
                <TextButton title="Buka" onPress={() => onOpen(f)} />
                <TextButton title="Bagikan" onPress={() => onDo('share', f)} />
                <TextButton title="Kirim ke HP" onPress={() => onDo('send', f)} />
                <TextButton title="Lihat di Dolphin" onPress={() => onDo('show', f)} />
              </View>
            )}
          </View>
        )))}
      </div>
      {items.length > shown.length ? <View style={{ alignSelf: 'center' }}><TextButton title={`Tampilkan lainnya (${items.length - shown.length})`} onPress={() => setMore(more + 1)} /></View> : null}
    </>
  );
}

export default function Cloud({ device, act, setCatcher }) {
  const [state, setState] = useState(null); // ruang dan keadaan unggahan
  const [names, setNames] = useState([]); // semua file; folder dan kategorinya disusun dari sini
  const [problem, setProblem] = useState(null);
  const [view, setView] = useState({ folder: '' }); // { folder } atau { kind }
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(null);
  const [thumbs, setThumbs] = useState({});
  const [sort, setSort] = useState('at,1');
  const [grid, setGrid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [links, setLinks] = useState(false); // halaman Tautan dibagikan
  const [sharing, setSharing] = useState(null); // yang akan dibagikan: [{ id atau path, name }]
  const words = useDebounced(query.trim(), 400);
  const top = useRef('');
  const asked = useRef(new Set());
  const last = useRef(0);
  const folder = view.folder ?? '';
  const on = Boolean(state?.on);

  const read = async () => {
    if (document.hidden) return;
    try {
      const { items, ...rest } = await link.cloud({ do: 'list', folder: '' });
      setState(rest);
      setProblem(null);
      const mark = JSON.stringify(items);
      if (mark === top.current) return;
      setNames((await link.cloud({ do: 'names' })).names);
      top.current = mark;
    } catch (e) {
      setProblem(e.message);
    }
  };
  useEffect(() => {
    let alive = true;
    let timer;
    const loop = async () => { await read(); if (alive) timer = setTimeout(loop, 5000); };
    loop();
    return () => { alive = false; clearTimeout(timer); };
  }, []);

  const load = async (ids) => {
    const left = ids.filter((id) => !asked.current.has(id));
    left.forEach((id) => asked.current.add(id));
    for (let i = 0; i < left.length; i += 8) {
      const r = await link.cloud({ do: 'thumbs', ids: left.slice(i, i + 8) }).catch(() => null);
      if (r) setThumbs((t) => ({ ...t, ...r.thumbs }));
    }
  };

  const search = async () => {
    const id = ++last.current; // hanya jawaban terakhir yang dipakai
    if (!words) return setFound(null);
    const r = await act(() => link.cloud({ do: 'search', words }));
    if (id === last.current && r) setFound(r);
    return undefined;
  };
  useEffect(() => void search(), [words]);

  const added = (r) => {
    if (!r) return null;
    if (!r.count) return r.why || 'Tidak ada file yang bisa disalin';
    return `${r.count} file disalin ke Cloud${r.missed ? `, ${r.missed} gagal${r.why ? `: ${r.why}` : ''}` : ''}`;
  };
  const add = async (request) => {
    if (busy) return;
    setBusy(true);
    await act(() => link.cloud({ ...request, folder }), added);
    setBusy(false);
    read();
  };
  // Selama halaman ini terbuka, file yang diseret ke mana saja di jendela masuk ke cloud
  useEffect(() => {
    if (!on || links) return undefined;
    setCatcher({ title: 'Lepas untuk menyimpan', hint: `File disalin ke ${folder || 'Cloud'}.`, take: (paths) => add({ do: 'add', paths }) });
    return () => setCatcher(null);
  }, [on, folder, busy, links]);

  const go = (v) => { setQuery(''); setFound(null); setView(v); };
  const open = (f) => (f.dir ? go({ folder: f.id.slice(5) }) : act(() => link.cloud({ do: 'open', id: f.id })));
  const more = (what, f) => (what === 'share' ? setSharing([{ id: f.id, name: f.name }]) : act(() => link.cloud({ do: what, id: f.id, serial: isLanDevice(device) ? undefined : device?.serial }), what === 'send' ? 'File terkirim ke folder Download HP' : undefined));
  const settings = () => act(() => link.cloud({ do: 'settings' }));

  const kind = KINDS.find((k) => k[0] === view.kind);
  const [by, down] = sort.split(',');
  const items = useMemo(() => sortFiles(kind ? names.filter((f) => kindOf(f.name) === kind) : inFolder(names, folder), by, down === '1'), [names, view, sort]);
  const counts = useMemo(() => KINDS.map((k) => names.filter((f) => kindOf(f.name) === k).length), [names]);
  const shared = { thumbs, load, onOpen: open, onDo: more };

  if (!on) {
    return (
      <View>
        <Title hint="File di server milikmu sendiri.">Cloud</Title>
        <Card>
          {problem ? <Empty icon="cloud" title={problem} /> : !state ? <T style={{ color: color.muted }}>Memuat…</T> : (
            <Empty icon="cloud" title="Cloud belum tersambung" hint="Sambungkan servermu sekali di Pengaturan Olyzano Desk. Sesudah itu isinya tampil di sini.">
              <View style={{ marginTop: 12 }}><Button title="Buka Pengaturan" onPress={settings} /></View>
            </Empty>
          )}
        </Card>
      </View>
    );
  }

  if (links) return <Links act={act} setCatcher={setCatcher} onBack={() => setLinks(false)} onSettings={settings} />;

  const steps = folder ? folder.split('/') : [];
  return (
    <View>
      <Title>Cloud</Title>
      <Card style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <T style={{ fontWeight: '600', fontSize: 15 }}>{gb(state.used)} dari {state.gb} GB</T>
          <T style={{ ...muted, flex: 1, minWidth: 90 }}>{problem ?? (state.paused ? PHASE.paused : PHASE[state.phase] ?? 'Memeriksa')}</T>
          <T style={muted}>Jeda unggahan</T>
          <Switch label="Jeda unggahan" value={state.paused} onChange={async (x) => { setState({ ...state, paused: x }); await act(() => link.cloud({ do: 'pause', on: x })); read(); }} />
          <TextButton title="Tautan dibagikan" onPress={() => setLinks(true)} />
          <TextButton title="Pengaturan" onPress={settings} />
        </View>
        <View role="progressbar" aria-label="Ruang terpakai" aria-valuenow={Math.round((state.used / (state.gb * 1e9)) * 100)} style={{ height: 6, borderRadius: 3, backgroundColor: color.tile, overflow: 'hidden' }}>
          <View style={{ height: 6, borderRadius: 3, width: `${Math.min(100, (state.used / (state.gb * 1e9)) * 100)}%`, backgroundColor: color.accent }} />
        </View>
        <SearchBar value={query} onChange={setQuery} placeholder="Cari foto dan isi file" />
      </Card>
      <Card style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', backgroundColor: color.wash, paddingVertical: 12 }}>
        <Badge name="plus" size={38} solid />
        <View style={{ flex: 1, minWidth: 220 }}>
          <T style={{ fontWeight: '600', fontSize: 16 }}>{busy ? 'Menyalin…' : 'Seret file ke sini'}</T>
          <T style={muted}>Disalin ke {folder || 'folder yang sedang dibuka'}, lalu naik terenkripsi. File aslinya tetap di tempatnya.</T>
        </View>
        <Button title="Pilih file" disabled={busy} onPress={() => add({ do: 'pick' })} />
      </Card>
      {words ? (
        <Card>
          <Head title="Hasil pencarian" aside={found ? `${found.photos.length} foto, ${found.docs.length} file` : 'Mencari…'} />
          {found?.close ? <T style={muted}>Tidak ada yang cocok dengan semua kata. Ini yang paling dekat.</T> : null}
          {found && !found.photos.length && !found.docs.length ? <T style={{ color: color.muted }}>Tidak ada yang cocok. Coba kata lain, misalnya nama benda, bulan, atau kata di dalam dokumen.</T> : null}
          {found?.photos.length ? <Files key={`foto ${words}`} {...shared} items={found.photos} grid /> : null}
          {found?.docs.length ? <Files key={`file ${words}`} {...shared} items={found.docs} note={(d) => d.text && `${d.page ? `Halaman ${d.page}: ` : ''}${d.text}`} /> : null}
          {found?.busy ? <T style={muted}>Foto dan file masih dibaca. Cari lagi nanti untuk hasil yang lebih lengkap.</T> : found?.unknown ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <T style={{ ...muted, flex: 1 }}>{found.unknown} foto belum dikenali. AI di laptop membacanya sekali, tanpa internet.</T>
              <Button kind="ghost" title="Mulai" onPress={async () => { if (await act(() => link.cloud({ do: 'learn' }))) setFound({ ...found, busy: true }); }} />
            </View>
          ) : null}
        </Card>
      ) : (
        <>
          <Card style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, padding: 10 }}>
            {KINDS.map(([id, label, icon, tint], i) => (
              <Pressable key={id} role="button" aria-pressed={view.kind === id} aria-label={`${label}, ${counts[i]} file`} onPress={() => go(view.kind === id ? { folder: '' } : { kind: id })}
                style={({ hovered }) => ({ flex: 1, minWidth: 92, alignItems: 'center', gap: 4, paddingVertical: 10, borderRadius: 14, backgroundColor: view.kind === id ? color.wash : hovered ? color.tile : 'transparent' })}>
                <Icon name={icon} size={22} tint={color[tint]} />
                <T style={{ fontSize: 13 }}>{label}</T>
                <T style={muted}>{counts[i]}</T>
              </Pressable>
            ))}
          </Card>
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <View role="navigation" aria-label="Lokasi" style={{ flex: 1, minWidth: 160, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
                {['Cloud', ...(kind ? [kind[1]] : steps)].map((name, i, all) => (i === all.length - 1
                  ? <T key={i} aria-current="page" style={{ fontWeight: '600', fontSize: 15, paddingHorizontal: i ? 6 : 0 }}>{name}</T>
                  : <View key={i} style={{ flexDirection: 'row', alignItems: 'center', marginLeft: i ? 0 : -11 }}><TextButton title={name} onPress={() => go({ folder: steps.slice(0, i).join('/') })} /><Icon name="next" size={13} tint={color.muted} /></View>))}
              </View>
              {folder && !kind && items.length ? <TextButton title="Bagikan folder" onPress={() => setSharing([{ id: `awan/${folder}`, name: steps.at(-1) }])} /> : null}
              <select aria-label="Urutan" value={sort} onChange={(e) => setSort(e.target.value)} style={{ font: '13px Inter, sans-serif', color: 'var(--c-muted)', background: 'transparent', border: 0, padding: 6, borderRadius: 8 }}>
                {SORTS.flatMap(([id, label, d]) => [d, !d].map((x) => <option key={`${id}${x}`} value={`${id},${x ? 1 : 0}`} style={{ color: 'var(--c-text)', background: 'var(--c-card)' }}>{label}, {sortWord(id, x)}</option>))}
              </select>
              <Pressable role="button" aria-label={grid ? 'Tampilkan sebagai daftar' : 'Tampilkan sebagai kotak'} onPress={() => setGrid(!grid)} style={({ hovered }) => ({ padding: 7, borderRadius: 14, backgroundColor: hovered ? color.tile : 'transparent' })}>
                <Icon name={grid ? 'list' : 'apps'} size={17} tint={color.muted} />
              </Pressable>
            </View>
            {items.length ? <Files key={`${view.kind ?? ''}/${folder}`} {...shared} items={items} grid={grid} /> : <T style={{ color: color.muted }}>{kind ? 'Belum ada file jenis ini.' : 'Belum ada file. Seret ke sini untuk menambah.'}</T>}
          </Card>
        </>
      )}
      {sharing ? <ShareDialog act={act} start={sharing} onClose={(made) => { setSharing(null); if (made) setLinks(true); }} onSettings={settings} /> : null}
    </View>
  );
}
