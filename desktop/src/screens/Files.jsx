// Kirim dan ambil file di folder Download HP.
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, T, Title, color, radius, space } from '../ui.jsx';
import { Locked } from './Screen.jsx';

const link = window.oneLink;

export default function Files({ device, act }) {
  const [files, setFiles] = useState([]);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const serial = device?.serial;

  const refresh = useCallback(async () => {
    if (serial) setFiles((await act(() => link.listFiles(serial))) ?? []);
  }, [serial]);
  useEffect(() => void refresh(), [refresh]);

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
      <Title kanji="書類" hint="Folder Download di HP.">File</Title>
      {!device ? <Locked /> : (
        <>
          <div
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); send(e.dataTransfer.files); }}>
            <View style={{
              borderWidth: 2, borderStyle: 'dashed', borderRadius: radius.l, padding: space.xl, alignItems: 'center', marginBottom: space.m,
              borderColor: over ? color.torii : color.line, transform: [{ scale: over ? 1.02 : 1 }],
              transitionProperty: 'transform', transitionDuration: '300ms',
            }}>
              <T style={{ fontWeight: '700' }}>{busy ? 'Mengirim…' : 'Seret file ke sini'}</T>
              <T style={{ color: color.mist }}>File dikirim ke folder Download HP.</T>
            </View>
          </div>
          <Card>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <Button kind="ghost" title="Muat ulang" onPress={refresh} />
              <Button kind="ghost" title="Buka folder unduhan" onPress={() => act(() => link.openFolder('downloads'))} />
            </View>
            {files.length === 0 && <T style={{ color: color.mist }}>Folder kosong.</T>}
            {files.map((name) => (
              <View key={name} dataSet={{ item: 1 }} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <T numberOfLines={1} style={{ flex: 1 }}>{name}</T>
                <Button kind="ghost" title="Ambil" onPress={() => act(() => link.pullFile(serial, name), (f) => `Disimpan: ${f}`)} />
              </View>
            ))}
          </Card>
        </>
      )}
    </View>
  );
}
