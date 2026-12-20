// Mirror, screenshot, rekam, suara, dan clipboard.
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Chips, T, TextButton, Title, color, space } from '../ui.jsx';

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
  if (mode === 'desktop') return 'Suara HP keluar di speaker komputer dan dibisukan di HP selama mirroring. Mode senyap HP hanya membisukan dering dan notifikasi, jadi suara video, musik dan game tetap terdengar.';
  return 'Mirroring tanpa suara.';
}

const QUALITY = [['hemat', 'Hemat'], ['seimbang', 'Seimbang'], ['tajam', 'Tajam']];
const QUALITY_HINT = {
  hemat: 'Maks 1024 px, 30 fps. Paling ringan untuk laptop, baterai HP, dan WiFi.',
  seimbang: 'Maks 1600 px, 60 fps. Tajam dan tetap ringan untuk sehari-hari.',
  tajam: 'Resolusi penuh HP. Paling berat; cocok lewat kabel USB.',
};

export default function Screen({ device, sessions, act, settings = {}, setSetting }) {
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
              <Button kind="ghost" title="Salin screenshot" onPress={() => act(() => link.screenshotToClipboard(serial), 'Screenshot HP ada di clipboard, siap ditempel (Ctrl+V)')} />
              <Button kind={recording ? 'primary' : 'ghost'} title={recording ? 'Berhenti merekam' : 'Rekam layar'}
                onPress={() => act(() => link.record(serial, !recording, audio), recording ? 'Rekaman disimpan' : null)} />
            </View>
          </Card>
          {/* Jendela lebar: kartu pengaturan tersusun dua kolom */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', columnGap: space.m, alignItems: 'start' }}>
          <Card>
            <T style={{ fontWeight: '700' }}>Suara HP</T>
            <Chips options={AUDIO} value={audio} onChange={setAudio} />
            <T style={{ color: color.mist }}>{audioHint(device.sdk, audio)}{mirroring ? ' Perubahan berlaku saat mirroring dimulai ulang.' : ''}</T>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <T style={{ color: color.mist, fontSize: 12 }}>Suara tidak keluar?</T>
              <TextButton title="Salin log" onPress={() => act(() => link.copyLog('mirror'), 'Log mirroring disalin. Tempel ke chat untuk dicek.')} />
            </View>
          </Card>
          <Card>
            <T style={{ fontWeight: '700' }}>Kualitas mirroring</T>
            <Chips options={QUALITY} value={settings.quality ?? 'seimbang'} onChange={(v) => setSetting('quality', v)} />
            <T style={{ color: color.mist }}>{QUALITY_HINT[settings.quality ?? 'seimbang']}{mirroring ? ' Perubahan berlaku saat mirroring dimulai ulang.' : ''}</T>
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
            <Chips options={[['off', 'Manual'], ['on', 'Otomatis dua arah']]} value={settings.seamlessClipboard ? 'on' : 'off'}
              onChange={(v) => setSetting('seamlessClipboard', v === 'on', v === 'on' ? 'Clipboard otomatis menyala' : 'Clipboard otomatis dimatikan')} />
            {settings.seamlessClipboard ? (
              <>
                <T style={{ color: color.mist }}>
                  Teks dan gambar yang disalin di komputer langsung ada di HP, jadi Ctrl+V di jendela mirror langsung menempel, gambar juga. Teks yang disalin di HP langsung ada di komputer. Berlaku selama oneLink terbuka.
                </T>
                <T style={{ color: color.mist }}>
                  Gambar dari HP ke komputer: di HP tekan Bagikan pada gambar, lalu pilih oneLink. Android tidak mengizinkan app lain membaca gambar di clipboard HP.
                </T>
              </>
            ) : (
              <>
                <View style={row}>
                  <Button kind="dark" title="Kirim clipboard ke HP" onPress={() => act(() => link.sendClipboard(serial), 'Clipboard komputer sudah ada di HP')} />
                  <Button kind="ghost" title="Kirim gambar ke HP" onPress={() => act(() => link.sendImageToPhone(serial), 'Gambar dari komputer sudah ada di clipboard HP. Tempel di HP lewat tahan lalu Tempel.')} />
                </View>
                <T style={{ color: color.mist }}>Dari HP ke komputer: buka app oneLink di HP lalu tekan Kirim clipboard, atau Bagikan gambar ke oneLink. Nyalakan Otomatis supaya Ctrl+V di jendela mirror juga bisa menempel gambar.</T>
              </>
            )}
          </Card>
          </div>
        </>
      )}
    </View>
  );
}
