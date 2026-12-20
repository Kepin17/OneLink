// Mirror, screenshot, dan rekam.
import { View } from 'react-native';
import { Button, Card, T, Title, color } from '../ui.jsx';

const link = window.oneLink;
const row = { flexDirection: 'row', gap: 12, flexWrap: 'wrap' };

export function Locked() {
  return (
    <Card>
      <T>Terkunci.</T>
      <T style={{ color: color.mist }}>Sambungkan HP dan cocokkan kode di menu Sambung.</T>
    </Card>
  );
}

export default function Screen({ device, sessions, act }) {
  const serial = device?.serial;
  const recording = sessions.record.includes(serial);
  return (
    <View>
      <Title kanji="画面" hint="Layar HP tampil di jendela terpisah. Kendalikan dengan mouse dan keyboard.">Layar HP</Title>
      {!device ? <Locked /> : (
        <>
          <Card>
            <View style={row}>
              <Button title={sessions.mirror.includes(serial) ? 'Sedang berjalan' : 'Mulai mirroring'}
                disabled={sessions.mirror.includes(serial)} onPress={() => act(() => link.mirror(serial))} />
              <Button kind="dark" title="Screenshot" onPress={() => act(() => link.screenshot(serial), (f) => `Disimpan: ${f}`)} />
              <Button kind={recording ? 'primary' : 'ghost'} title={recording ? 'Berhenti merekam' : 'Rekam layar'}
                onPress={() => act(() => link.record(serial, !recording), recording ? 'Rekaman disimpan' : null)} />
            </View>
          </Card>
          <Card>
            <View style={row}>
              <Button kind="ghost" title="Buka folder gambar" onPress={() => act(() => link.openFolder('pictures'))} />
              <Button kind="ghost" title="Buka folder video" onPress={() => act(() => link.openFolder('videos'))} />
            </View>
            <T style={{ color: color.mist }}>Tutup jendela mirror untuk berhenti. Seret file ke jendela mirror juga bisa mengirimnya ke HP.</T>
          </Card>
          <Card>
            <T style={{ fontWeight: '700' }}>Clipboard bersama</T>
            <View style={row}>
              <Button kind="dark" title="Kirim clipboard ke HP" onPress={() => act(() => link.sendClipboard(serial), 'Clipboard komputer sudah ada di HP')} />
            </View>
            <T style={{ color: color.mist }}>Dari HP ke komputer: buka app oneLink di HP lalu tekan Kirim clipboard. Android hanya mengizinkan app membaca clipboard saat app terbuka. Selama mirroring, clipboard tersinkron otomatis.</T>
          </Card>
        </>
      )}
    </View>
  );
}
