// Mirror, screenshot, rekam, suara, dan clipboard.
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Chips, T, Title, color } from '../ui.jsx';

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

const AUDIO = [['desktop', 'Komputer saja'], ['both', 'Komputer dan HP'], ['off', 'Mati']];

/** Penjelasan singkat sesuai versi Android HP (sdk 30 = Android 11, 33 = Android 13). */
function audioHint(sdk, mode) {
  if (sdk && sdk < 30) return 'HP ini Android 10 atau lebih lama, jadi suara tidak bisa diteruskan. Mirroring tetap jalan tanpa suara.';
  if (mode === 'both' && sdk && sdk < 33) return 'Komputer dan HP butuh Android 13. Di HP ini suara keluar di komputer saja.';
  if (mode === 'both') return 'Suara tetap keluar di HP. Beberapa app (mis. sebagian app streaming) menolak suaranya direkam.';
  if (mode === 'desktop') return 'Suara HP keluar di speaker komputer dan dibisukan di HP selama mirroring.';
  return 'Mirroring tanpa suara.';
}

export default function Screen({ device, sessions, act }) {
  const serial = device?.serial;
  const recording = sessions.record.includes(serial);
  const mirroring = sessions.mirror.includes(serial);
  const [audio, setAudioState] = useState(() => localStorage.getItem('onelink.audio') ?? 'desktop');
  const [screenOff, setScreenOffState] = useState(() => localStorage.getItem('onelink.screenOff') === '1');
  const setScreenOff = (v) => {
    localStorage.setItem('onelink.screenOff', v ? '1' : '0');
    setScreenOffState(v);
  };
  const setAudio = (m) => {
    localStorage.setItem('onelink.audio', m);
    setAudioState(m);
  };
  return (
    <View>
      <Title kanji="画面" hint="Layar HP tampil di jendela terpisah. Kendalikan dengan mouse dan keyboard.">Layar HP</Title>
      {!device ? <Locked /> : (
        <>
          <Card>
            <View style={row}>
              <Button title={mirroring ? 'Sedang berjalan' : 'Mulai mirroring'}
                disabled={mirroring} onPress={() => act(() => link.mirror(serial, audio, screenOff))} />
              <Button kind="dark" title="Screenshot" onPress={() => act(() => link.screenshot(serial), (f) => `Disimpan: ${f}`)} />
              <Button kind={recording ? 'primary' : 'ghost'} title={recording ? 'Berhenti merekam' : 'Rekam layar'}
                onPress={() => act(() => link.record(serial, !recording, audio), recording ? 'Rekaman disimpan' : null)} />
            </View>
          </Card>
          <Card>
            <T style={{ fontWeight: '700' }}>Suara HP</T>
            <Chips options={AUDIO} value={audio} onChange={setAudio} />
            <T style={{ color: color.mist }}>{audioHint(device.sdk, audio)}{mirroring ? ' Perubahan berlaku saat mirroring dimulai ulang.' : ''}</T>
          </Card>
          <Card>
            <T style={{ fontWeight: '700' }}>Layar HP saat mirroring</T>
            <Chips options={[['on', 'Tetap menyala'], ['off', 'Matikan layar HP']]} value={screenOff ? 'off' : 'on'} onChange={(v) => setScreenOff(v === 'off')} />
            <T style={{ color: color.mist }}>
              {screenOff
                ? 'Layar HP gelap selama mirroring, tapi tetap bisa dikendalikan dari komputer. Hemat baterai. Tekan tombol power HP untuk menyalakannya lagi.'
                : 'Layar HP ikut menampilkan isinya selama mirroring.'}
              {mirroring ? ' Perubahan berlaku saat mirroring dimulai ulang.' : ''}
            </T>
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
