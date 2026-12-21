// Kirim dan ambil file di folder Download HP, dengan filter dan pencarian cerdas.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Chips, SearchBar, T, Title, color, radius, space, useDebounced, NeedsDebug } from '../ui.jsx';
import { isLanDevice } from '../devices.js';
import { Locked } from './Screen.jsx';
import { DATE_FILTERS, KINDS, applyFilters, formatSize, kindOf, smartSearch } from '../search.js';
import { formatDate } from '../format.js';

const link = window.oneLink;
const KIND_FILTERS = [['all', 'Semua'], ...Object.entries(KINDS).map(([id, k]) => [id, k.label]), ['lainnya', 'Lainnya']];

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
      <Title kanji="書類" label="Download" hint="Folder Download di HP.">File</Title>
      {!device ? <Locked /> : isLanDevice(device) ? (
        <>
          <NeedsDebug what="Daftar folder Download HP" />
          <T style={{ color: color.mist, marginTop: space.s }}>Kirim file tetap bisa: di HP lewat Bagikan, lalu File ke laptop. Dari laptop ke HP butuh mode Debug aktif.</T>
        </>
      ) : (
        <>
          <div
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); send(e.dataTransfer.files); }}>
            <View style={{
              borderWidth: 2, borderStyle: 'dashed', borderRadius: radius.l, padding: space.xl, alignItems: 'center', marginBottom: space.m,
              borderColor: over ? color.torii : color.line, transform: [{ scale: over ? 1.02 : 1 }],
              transitionProperty: 'transform', transitionDuration: '300ms',
            }}>
              <T style={{ fontWeight: '700' }}>{busy ? 'Mengirim…' : 'Seret file ke sini'}</T>
              <T style={{ color: color.mist }}>File dikirim ke folder Download HP. Dari HP: Bagikan, lalu File ke laptop; file masuk ke Unduhan/oneLink di laptop.</T>
            </View>
          </div>
          <Card>
            <SearchBar value={query} onChange={setQuery} placeholder="Cari: nama, salah ketik pun boleh, tanggal, atau jenis" />
            <Chips options={kinds} value={kind} onChange={setKind} />
            <Chips options={DATE_FILTERS} value={date} onChange={setDate} />
          </Card>
          <Card>
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <Button title="Pilih file untuk dikirim" onPress={async () => {
                setBusy(true);
                const n = await act(() => link.pickAndPush(serial), (k) => (k ? `${k} file terkirim ke HP` : null));
                setBusy(false);
                if (n) refresh();
              }} />
              <Button kind="ghost" title="Muat ulang" onPress={refresh} />
              <Button kind="ghost" title="File dari HP" onPress={() => act(() => link.openFolder('downloads'))} />
              <T style={{ color: color.mist, marginLeft: 'auto' }}>{results.length} dari {files.length} file</T>
            </View>
            {files.length === 0 && <T style={{ color: color.mist }}>Folder kosong.</T>}
            {files.length > 0 && results.length === 0 && <T style={{ color: color.mist }}>Tidak ada yang cocok dengan pencarian atau filter.</T>}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(420px, 100%), 1fr))', columnGap: space.xl, rowGap: space.m }}>
            {results.map((f) => (
              <View key={f.name} dataSet={{ item: 1 }} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <T numberOfLines={1}>{f.name}</T>
                  <T style={{ fontSize: 12, color: color.mist }}>{formatDate(f.mtime)} · {formatSize(f.size)}</T>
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
