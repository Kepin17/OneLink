// Mirror, screenshot, rekam, suara, dan clipboard.
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Empty, Head, Icon, Segmented, Switch, T, TextButton, Title, color, space } from '../ui.jsx';
import { isLanDevice } from '../devices.js';

const link = window.oneLink;

export function Locked() {
  return (
    <Card>
      <Empty icon="lock" title="Belum ada HP yang tersambung" hint="Sambungkan HP lewat kabel atau WiFi, lalu cocokkan kode di menu Sambung." />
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

/** Gambar HP. Saat mirroring, layarnya terisi biru. */
function Stage({ live, model, detail }) {
  return (
    <View style={{ alignItems: 'center', gap: 2 }}>
      <svg width="116" height="204" viewBox="0 0 116 204" aria-hidden="true" style={{ display: 'block', marginBottom: 12 }}>
        <rect x="2" y="2" width="112" height="200" rx="22" style={{ fill: color.card, stroke: color.object, strokeWidth: 3 }} />
        <rect x="9" y="9" width="98" height="186" rx="15" style={{ fill: color.accent, opacity: live ? 1 : 0.12, transition: 'opacity 400ms' }} />
        <rect x="46" y="16" width="24" height="6" rx="3" style={{ fill: color.object, opacity: 0.45 }} />
        <svg x="42" y="86" width="32" height="32"><Icon name="monitor" size={32} tint={live ? '#FFFFFF' : color.link} /></svg>
      </svg>
      <T style={{ fontWeight: '600', fontSize: 18, lineHeight: 25 }}>{model}</T>
      <T style={{ color: color.muted, fontSize: 12.5, textAlign: 'center' }}>{detail}</T>
    </View>
  );
}

/** Satu baris pengaturan: judul dan pilihan sejajar, penjelasan di bawahnya. */
const SettingRow = ({ title, children, hint, first }) => (
  <View style={{ gap: 5, paddingVertical: 14, borderTopWidth: first ? 0 : 1, borderColor: color.line }}>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
      <T style={{ fontWeight: '600' }}>{title}</T>
      {children}
    </View>
    {hint ? <T style={{ color: color.muted, fontSize: 12.5, lineHeight: 18 }}>{hint}</T> : null}
  </View>
);

/** Aksi tangkap layar: nama dan tempat simpan, lalu tombolnya. */
const CaptureRow = ({ title, folder, children }) => (
  <View style={{ gap: 8 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <T style={{ fontWeight: '600' }}>{title}</T>
      <TextButton title="Buka folder" onPress={folder} />
    </View>
    <View style={{ flexDirection: 'row', gap: 8 }}>{children}</View>
  </View>
);

const cols = { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.m, alignItems: 'flex-start' };
const left = { flexGrow: 1, flexShrink: 1, flexBasis: 280 };
const right = { flexGrow: 1.7, flexShrink: 1, flexBasis: 430 };

/** Mirroring mode Tanpa debug: HP merekam layar dengan izin Android, kontrol lewat Aksesibilitas oneLink di HP. */
function LanScreen({ device, act }) {
  return (
    <View style={cols}>
      <Card style={left}>
        <Stage live={false} model={device.model} detail="Tanpa debug" />
        <Button title="Mulai mirroring" onPress={() => act(() => link.lanMirror(device.serial), 'Jendela mirror terbuka. Di HP, tekan Mulai lalu izinkan rekam layar.')} />
        <T style={{ color: color.muted, fontSize: 12, textAlign: 'center' }}>Hanya laptop yang sudah dicocokkan yang bisa meminta.</T>
      </Card>
      <Card style={[right, { gap: 0, paddingVertical: 4 }]}>
        <SettingRow first title="Izin" hint="Android selalu meminta izin rekam layar di HP tiap mulai mirroring. Izin ini tidak bisa diberikan dari laptop." />
        <SettingRow title="Kontrol" hint="Klik untuk mengetuk, seret untuk menggeser, klik kanan untuk Kembali. Nyalakan Olyzano Link di Setelan HP, Aksesibilitas, supaya kontrol dari laptop bekerja. Mengetik di HP belum bisa." />
        <SettingRow title="Gambar" hint="Sisi panjang paling besar 1280 px, 30 fps, lewat WiFi. Suara HP, screenshot dan rekam layar butuh mode Debug aktif." />
      </Card>
    </View>
  );
}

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
  const quality = settings.quality ?? 'seimbang';
  const restart = mirroring ? ' Berlaku saat mirroring dimulai lagi.' : '';
  const audioLabel = { desktop: 'suara di komputer', both: 'suara di komputer dan HP', off: 'tanpa suara' }[audio];

  return (
    <View>
      <Title hint="Layar HP tampil di jendela terpisah. Kendalikan dengan mouse dan keyboard.">Layar HP</Title>
      {!device ? <Locked /> : isLanDevice(device) ? <LanScreen device={device} act={act} /> : (
        <View style={cols}>
          {/* Kiri: satu aksi utama, lalu tangkap layar */}
          <View style={left}>
            <Card>
              <Stage live={mirroring} model={device.model}
                detail={mirroring
                  ? 'Sedang tampil. Tutup jendelanya untuk berhenti.'
                  : `${QUALITY.find(([q]) => q === quality)[1]}, ${audioLabel}${screenOff ? ', layar HP mati' : ''}`} />
              <Button title={mirroring ? 'Sedang berjalan' : 'Mulai mirroring'} disabled={mirroring} onPress={() => act(() => link.mirror(serial, audio, screenOff))} />
              <T style={{ color: color.muted, fontSize: 12, textAlign: 'center' }}>Seret file ke jendela mirror untuk mengirimnya ke HP.</T>
            </Card>

            <Card>
              <CaptureRow title="Screenshot" folder={() => act(() => link.openFolder('pictures'))}>
                <Button kind="ghost" title="Simpan" onPress={() => act(() => link.screenshot(serial), (f) => `Disimpan: ${f}`)} />
                <Button kind="ghost" title="Salin" onPress={() => act(() => link.screenshotToClipboard(serial), 'Screenshot HP ada di clipboard, siap ditempel (Ctrl+V)')} />
              </CaptureRow>
              <CaptureRow title="Rekam layar" folder={() => act(() => link.openFolder('videos'))}>
                <Button kind={recording ? 'primary' : 'ghost'} title={recording ? 'Berhenti' : 'Mulai rekam'}
                  onPress={() => act(() => link.record(serial, !recording, audio), recording ? 'Rekaman disimpan' : null)} />
              </CaptureRow>
            </Card>
          </View>

          {/* Kanan: semua pengaturan dalam satu kartu */}
          <View style={right}>
            <Card style={{ gap: 0, paddingBottom: 4 }}>
              <Head title="Pengaturan" />
              <SettingRow first title="Suara HP" hint={audioHint(device.sdk, audio) + restart}>
                <Segmented label="Suara HP" options={AUDIO} value={audio} onChange={setAudio} />
              </SettingRow>
              <SettingRow title="Kualitas" hint={QUALITY_HINT[quality] + restart}>
                <Segmented label="Kualitas" options={QUALITY} value={quality} onChange={(v) => setSetting('quality', v)} />
              </SettingRow>
              <SettingRow title="Matikan layar HP"
                hint={(screenOff
                  ? 'Layar HP gelap selama mirroring, tetap bisa dikendalikan dari komputer. Hemat baterai. Tekan tombol power HP untuk menyalakannya.'
                  : 'Layar HP ikut menampilkan isinya selama mirroring.') + restart}>
                <Switch label="Matikan layar HP" value={screenOff} onChange={setScreenOff} />
              </SettingRow>
              <SettingRow title="Clipboard otomatis"
                hint={settings.seamlessClipboard
                  ? 'Teks dan gambar yang disalin di komputer langsung ada di HP, jadi Ctrl+V di jendela mirror menempelkannya. Teks yang disalin di HP langsung ada di komputer. Gambar dari HP: Bagikan, lalu Kirim ke PC.'
                  : 'Kirim sendiri saat perlu. Dari HP ke komputer: Bagikan, lalu Kirim ke PC, atau tombol Kirim clipboard di app Olyzano Link.'}>
                <Switch label="Clipboard otomatis dua arah" value={settings.seamlessClipboard} onChange={(v) => setSetting('seamlessClipboard', v)} />
              </SettingRow>
              {!settings.seamlessClipboard && (
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', paddingBottom: 14 }}>
                  <Button kind="ghost" title="Kirim teks ke HP" onPress={() => act(() => link.sendClipboard(serial), 'Clipboard komputer sudah ada di HP')} />
                  <Button kind="ghost" title="Kirim gambar ke HP" onPress={() => act(() => link.sendImageToPhone(serial), 'Gambar dari komputer sudah ada di clipboard HP')} />
                </View>
              )}
            </Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.s }}>
              <T style={{ color: color.muted, fontSize: 12 }}>Suara tidak keluar atau layar tidak mati?</T>
              <TextButton title="Salin log" onPress={() => act(() => link.copyLog(), 'Log disalin. Tempel ke chat untuk dicek.')} />
            </View>
          </View>
        </View>
      )}
    </View>
  );
}
