// Kirim dan ambil file di folder Download HP, dengan filter dan pencarian cerdas.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Badge, Button, Card, Chips, SearchBar, T, TextButton, Title, color, radius, space, useDebounced, NeedsDebug } from '../ui.jsx';
import { isLanDevice } from '../devices.js';
import { Locked } from './Screen.jsx';
import { DATE_FILTERS, KINDS, applyFilters, formatSize, kindOf, smartSearch } from '../search.js';
import { formatDate } from '../format.js';

const link = window.oneLink;
const KIND_FILTERS = [['all', 'Semua'], ...Object.entries(KINDS).map(([id, k]) => [id, k.label]), ['lainnya', 'Lainnya']];

// Ikon tiap jenis file; yang tidak disebut memakai ikon folder
const KIND_ICON = { foto: 'picture', video: 'play', audio: 'music', dokumen: 'text', apk: 'apps' };

export default function Files({ device, act }) {
  const [files, setFiles] = useState([]);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('all');
  const [date, setDate] = useState('all');
  const q = useDebounced(query, 250);
  const serial = isLanDevice(device) ? undefined : device?.serial; // mode Tanpa debug: tidak ada adb untuk dibaca

  const refresh = useCallback(async () => {
    if (serial) setFiles((await act(() => link.listFiles(serial))) ?? []);
  }, [serial]);
  useEffect(() => void refresh(), [refresh]);

  const results = useMemo(() => smartSearch(applyFilters(files, { kind, date }), q), [files, kind, date, q]);
  // Sembunyikan pil jenis yang tidak punya file, kecuali yang sedang dipilih
  const kinds = useMemo(() => {
    const present = new Set(files.map((f) => kindOf(f.name)));
    return KIND_FILTERS.filter(([id]) => id === 'all' || id === kind || present.has(id));
  }, [files, kind]);

  const send = async (list) => {
    const paths = [...list].map(link.pathOf).filter(Boolean);
    if (!paths.length || busy) return;
    setBusy(true);
    await act(() => link.pushFiles(serial, paths), `${paths.length} file terkirim`);
    setBusy(false);
    refresh();
  };

  return (
    <View>
      <Title hint="Folder Download di HP.">File</Title>
      {!device ? <Locked /> : isLanDevice(device) ? (
        <>
          <NeedsDebug what="Daftar folder Download HP" />
          <T style={{ color: color.muted, marginTop: space.s }}>Kirim file tetap bisa: di HP lewat Bagikan, lalu File ke laptop. Dari laptop ke HP butuh mode Debug aktif.</T>
        </>
      ) : (
        <>
          <div
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); send(e.dataTransfer.files); }}>
            <View style={{
              flexDirection: 'row', flexWrap: 'wrap', gap: 16, borderRadius: 20, paddingVertical: 14, paddingHorizontal: 18, alignItems: 'center', marginBottom: space.m,
              backgroundColor: color.wash, boxShadow: over ? `inset 0 0 0 2px ${color.accent}` : 'none', transform: [{ scale: over ? 1.01 : 1 }],
              transitionProperty: 'transform', transitionDuration: '300ms',
            }}>
              <Badge name="send" size={42} solid />
              <View style={{ flex: 1, minWidth: 240 }}>
                <T style={{ fontWeight: '600', fontSize: 18, lineHeight: 25 }}>{busy ? 'Mengirim…' : 'Seret file ke sini'}</T>
                <T style={{ color: color.muted, fontSize: 13 }}>Masuk ke folder Download HP. Dari HP: Bagikan, lalu File ke laptop.</T>
              </View>
              <Button title="Pilih file" disabled={busy} onPress={async () => {
                setBusy(true);
                const n = await act(() => link.pickAndPush(serial), (k) => (k ? `${k} file terkirim ke HP` : null));
                setBusy(false);
                if (n) refresh();
              }} />
            </View>
          </div>
          <Card>
            <SearchBar value={query} onChange={setQuery} placeholder="Cari: nama, salah ketik pun boleh, tanggal, atau jenis" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: space.m }}>
              <Chips options={kinds} value={kind} onChange={setKind} />
              <Chips options={DATE_FILTERS} value={date} onChange={setDate} />
            </View>
            <View style={{ height: 1, backgroundColor: color.line }} />
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <T style={{ fontWeight: '600', fontSize: 15 }}>Folder Download HP</T>
              <T style={{ color: color.muted, fontSize: 12.5, flex: 1 }}>{results.length} dari {files.length} file</T>
              <TextButton title="Muat ulang" onPress={refresh} />
              <TextButton title="Buka file dari HP" onPress={() => act(() => link.openFolder('downloads'))} />
            </View>
            {files.length === 0 && <T style={{ color: color.muted }}>Folder kosong.</T>}
            {files.length > 0 && results.length === 0 && <T style={{ color: color.muted }}>Tidak ada yang cocok dengan pencarian atau filter.</T>}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(420px, 100%), 1fr))', columnGap: space.xl, rowGap: space.m }}>
            {results.map((f) => (
              <View key={f.name} dataSet={{ item: 1 }} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Badge name={KIND_ICON[kindOf(f.name)] ?? 'folder'} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T numberOfLines={1}>{f.name}</T>
                  <T style={{ fontSize: 12, color: color.muted }}>{formatDate(f.mtime)}, {formatSize(f.size)}</T>
                </View>
                <Button kind="ghost" title="Ambil" onPress={() => act(() => link.pullFile(serial, f.name), (p) => `Disimpan: ${p}`)} />
              </View>
            ))}
            </div>
          </Card>
        </>
      )}
    </View>
  );
}
