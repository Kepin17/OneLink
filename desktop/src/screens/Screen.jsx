// Mirror, screenshot, rekam, suara, dan clipboard.
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Segmented, T, TextButton, Title, color, radius, serif, space, Empty } from '../ui.jsx';
import { isLanDevice } from '../devices.js';

const link = window.oneLink;

export function Locked() {
  return (
    <Card>
      <Empty kanji="鍵" title="Belum ada HP yang tersambung" hint="Sambungkan HP lewat kabel atau WiFi, lalu cocokkan kode di menu Sambung." />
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

/** HP digambar dengan garis. Saat mirroring, layarnya berpendar merah lembut dan lingkaran enso tergambar. */
function Stage({ live, model, detail }) {
  return (
    <View style={{ alignItems: 'center', gap: space.s, paddingVertical: space.m }}>
      <svg width="132" height="232" viewBox="0 0 132 232" aria-hidden="true">
        <rect x="2" y="2" width="128" height="228" rx="22" style={{ fill: 'none', stroke: color.sumi, strokeWidth: 1.6 }} />
        <rect x="10" y="14" width="112" height="204" rx="14"
          style={{ fill: live ? color.torii : color.washi, opacity: live ? 0.1 : 1, transition: 'fill 400ms, opacity 400ms' }} />
        <line x1="54" y1="8" x2="78" y2="8" style={{ stroke: color.sumi, strokeWidth: 1.6, strokeLinecap: 'round' }} />
        {live ? (
          <circle key="on" className="enso-big" cx="66" cy="116" r="30" pathLength="100" transform="rotate(-70 66 116)"
            style={{ fill: 'none', stroke: color.torii, strokeWidth: 3.2, strokeLinecap: 'round', strokeDasharray: '88 100' }} />
        ) : (
          <text x="66" y="128" textAnchor="middle" style={{ fill: color.line, fontFamily: serif, fontSize: 34 }}>画</text>
        )}
      </svg>
      <T style={{ fontFamily: serif, fontSize: 20 }}>{model}</T>
      <T style={{ color: color.mist, fontSize: 12, textAlign: 'center' }}>{detail}</T>
    </View>
  );
}

/** Satu baris pengaturan: judul di kiri, pilihan di kanan, penjelasan di bawah pilihan. */
function SettingRow({ title, children, hint, last }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.l, rowGap: space.s, paddingVertical: space.m,
      borderBottomWidth: last ? 0 : 1, borderColor: color.line }}>
      <T style={{ fontWeight: '700', width: 150, paddingTop: 7 }}>{title}</T>
      <View style={{ flex: 1, minWidth: 260, gap: 8 }}>
        {children}
        {hint ? <T style={{ color: color.mist, fontSize: 13, lineHeight: 20 }}>{hint}</T> : null}
      </View>
    </View>
  );
}

/** Aksi tangkap layar: nama dan tempat simpan di kiri, tombol di kanan, tautan folder kecil. */
function CaptureRow({ title, where, folder, children, last }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.m, paddingVertical: 14,
      borderBottomWidth: last ? 0 : 1, borderColor: color.line }}>
      <View style={{ flex: 1, minWidth: 160 }}>
        <T style={{ fontWeight: '700' }}>{title}</T>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
          <T style={{ color: color.mist, fontSize: 12 }}>{where}</T>
          <TextButton title="Buka folder" onPress={folder} />
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>{children}</View>
    </View>
  );
}

const Sheet = ({ kanji, title, children, style }) => (
  <View dataSet={{ item: 1 }} style={[{ backgroundColor: color.paper, borderRadius: radius.l, borderWidth: 1, borderColor: color.line,
    paddingHorizontal: space.l, paddingVertical: space.l, marginBottom: space.m }, style]}>
    {title ? (
      <View style={{ marginBottom: space.s }}>
        <T style={{ color: color.torii, fontFamily: serif, fontSize: 12, letterSpacing: 4 }}>{kanji}</T>
        <T style={{ fontFamily: serif, fontSize: 22, lineHeight: 30 }}>{title}</T>
      </View>
    ) : null}
    {children}
  </View>
);

/** Mirroring mode Tanpa debug: HP merekam layar dengan izin Android, kontrol lewat Aksesibilitas oneLink di HP. */
function LanScreen({ device, act }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.l, alignItems: 'flex-start' }}>
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 380, maxWidth: 520 }}>
        <Sheet>
          <Stage live={false} model={device.model} detail="Tanpa debug · izin rekam layar di HP tiap sesi" />
          <View style={{ alignItems: 'stretch', marginTop: space.s }}>
            <Button title="Mulai mirroring" onPress={() => act(() => link.lanMirror(device.serial), 'Jendela mirror terbuka. Di HP, tekan Mulai lalu izinkan rekam layar.')} />
          </View>
          <T style={{ color: color.mist, fontSize: 12, textAlign: 'center', marginTop: space.s }}>
            Hanya laptop yang sudah dicocokkan yang bisa meminta. Nama laptop ini tampil di HP sebelum izin Android.
          </T>
        </Sheet>
      </View>
      <View style={{ flexGrow: 1.4, flexShrink: 1, flexBasis: 480, maxWidth: 760 }}>
        <Sheet kanji="無線" title="Mirroring tanpa debug">
          <SettingRow title="Izin" hint="Android selalu meminta izin rekam layar di HP tiap mulai mirroring. Izin ini tidak bisa diberikan dari laptop.">{null}</SettingRow>
          <SettingRow title="Kontrol" hint="Klik untuk mengetuk, seret untuk menggeser, klik kanan untuk Kembali. Nyalakan oneLink di Setelan HP, Aksesibilitas, supaya kontrol dari laptop bekerja. Mengetik di HP belum bisa.">{null}</SettingRow>
          <SettingRow last title="Gambar" hint="Sisi panjang paling besar 1280 px, 30 fps, lewat WiFi. Suara HP, screenshot dan rekam layar butuh mode Debug aktif.">{null}</SettingRow>
        </Sheet>
      </View>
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
      <Title kanji="画面" label="Mirroring" hint="Layar HP tampil di jendela terpisah. Kendalikan dengan mouse dan keyboard.">Layar HP</Title>
      {!device ? <Locked /> : isLanDevice(device) ? <LanScreen device={device} act={act} /> : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.l, alignItems: 'flex-start' }}>
          {/* Kiri: satu aksi utama, lalu tangkap layar */}
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 380, maxWidth: 520 }}>
            <Sheet>
              <Stage live={mirroring} model={device.model}
                detail={mirroring
                  ? 'Sedang mirroring. Tutup jendelanya untuk berhenti.'
                  : `${QUALITY.find(([q]) => q === quality)[1]} · ${audioLabel}${screenOff ? ' · layar HP mati' : ''}`} />
              <View style={{ alignItems: 'stretch', marginTop: space.s }}>
                <Button title={mirroring ? 'Sedang berjalan' : 'Mulai mirroring'} disabled={mirroring}
                  onPress={() => act(() => link.mirror(serial, audio, screenOff))} />
              </View>
              <T style={{ color: color.mist, fontSize: 12, textAlign: 'center', marginTop: space.s }}>
                Seret file ke jendela mirror untuk mengirimnya ke HP.
              </T>
            </Sheet>

            <Sheet kanji="記録" title="Tangkap layar">
              <CaptureRow title="Screenshot" where="Gambar › oneLink" folder={() => act(() => link.openFolder('pictures'))}>
                <Button kind="ghost" title="Simpan" onPress={() => act(() => link.screenshot(serial), (f) => `Disimpan: ${f}`)} />
                <Button kind="ghost" title="Salin" onPress={() => act(() => link.screenshotToClipboard(serial), 'Screenshot HP ada di clipboard, siap ditempel (Ctrl+V)')} />
              </CaptureRow>
              <CaptureRow last title="Rekam layar" where="Video › oneLink" folder={() => act(() => link.openFolder('videos'))}>
                <Button kind={recording ? 'primary' : 'ghost'} title={recording ? 'Berhenti' : 'Mulai rekam'}
                  onPress={() => act(() => link.record(serial, !recording, audio), recording ? 'Rekaman disimpan' : null)} />
              </CaptureRow>
            </Sheet>
          </View>

          {/* Kanan: semua pengaturan dalam satu lembar, baris sejajar */}
          <View style={{ flexGrow: 1.4, flexShrink: 1, flexBasis: 480, maxWidth: 760 }}>
            <Sheet kanji="設定" title="Pengaturan mirroring">
              <SettingRow title="Suara HP" hint={audioHint(device.sdk, audio) + restart}>
                <Segmented label="Suara HP" options={AUDIO} value={audio} onChange={setAudio} />
              </SettingRow>
              <SettingRow title="Kualitas" hint={QUALITY_HINT[quality] + restart}>
                <Segmented label="Kualitas" options={QUALITY} value={quality} onChange={(v) => setSetting('quality', v)} />
              </SettingRow>
              <SettingRow title="Layar HP"
                hint={(screenOff
                  ? 'Layar HP gelap selama mirroring, tetap bisa dikendalikan dari komputer. Hemat baterai. Tekan tombol power HP untuk menyalakannya.'
                  : 'Layar HP ikut menampilkan isinya selama mirroring.') + restart}>
                <Segmented label="Layar HP" options={[['on', 'Tetap menyala'], ['off', 'Matikan']]} value={screenOff ? 'off' : 'on'}
                  onChange={(v) => setScreenOff(v === 'off')} />
              </SettingRow>
              <SettingRow last title="Clipboard"
                hint={settings.seamlessClipboard
                  ? 'Teks dan gambar yang disalin di komputer langsung ada di HP, jadi Ctrl+V di jendela mirror menempelkannya. Teks yang disalin di HP langsung ada di komputer. Gambar dari HP: Bagikan > Kirim ke PC.'
                  : 'Kirim sendiri saat perlu. Dari HP ke komputer: Bagikan > Kirim ke PC, atau tombol Kirim clipboard di app oneLink.'}>
                <Segmented label="Clipboard" options={[['off', 'Manual'], ['on', 'Otomatis dua arah']]} value={settings.seamlessClipboard ? 'on' : 'off'}
                  onChange={(v) => setSetting('seamlessClipboard', v === 'on')} />
                {!settings.seamlessClipboard && (
                  <View style={{ flexDirection: 'row', gap: 4, flexWrap: 'wrap' }}>
                    <TextButton title="Kirim teks ke HP" onPress={() => act(() => link.sendClipboard(serial), 'Clipboard komputer sudah ada di HP')} />
                    <TextButton title="Kirim gambar ke HP" onPress={() => act(() => link.sendImageToPhone(serial), 'Gambar dari komputer sudah ada di clipboard HP')} />
                  </View>
                )}
              </SettingRow>
            </Sheet>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.s }}>
              <T style={{ color: color.mist, fontSize: 12 }}>Suara tidak keluar atau layar tidak mati?</T>
              <TextButton title="Salin log" onPress={() => act(() => link.copyLog(), 'Log disalin. Tempel ke chat untuk dicek.')} />
            </View>
          </View>
        </View>
      )}
    </View>
  );
}
