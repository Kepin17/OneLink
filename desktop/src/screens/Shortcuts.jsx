// Pintasan: mode presentasi, hotspot, kunci otomatis, OTP otomatis, Lanjut di laptop, dan panggilan.
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Segmented, T, TextButton, Title, color, radius, serif, space } from '../ui.jsx';
import { Locked } from './Screen.jsx';
import { linksLabel } from '../devices.js';

const link = window.oneLink;
const linux = navigator.userAgent.includes('Linux');
const onOff = [['off', 'Mati'], ['on', 'Nyala']];

/** Lembar bertopik: lencana kanji berwarna, judul serif, isi. */
function Sheet({ kanji, tint, title, children }) {
  return (
    <View dataSet={{ item: 1 }} style={{ backgroundColor: color.paper, borderRadius: radius.l, borderWidth: 1, borderColor: color.line,
      padding: space.l, gap: space.s, marginBottom: space.m }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 }}>
        <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: tint, opacity: 0.9 }}>
          <T style={{ fontFamily: serif, color: color.onAccent, fontSize: 15 }}>{kanji}</T>
        </View>
        <T style={{ fontFamily: serif, fontSize: 21, lineHeight: 28 }}>{title}</T>
      </View>
      {children}
    </View>
  );
}

const Hint = ({ children }) => <T style={{ color: color.mist, fontSize: 13, lineHeight: 20 }}>{children}</T>;

function Toggle({ label, value, onChange, disabled }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.m, flexWrap: 'wrap', opacity: disabled ? 0.5 : 1 }}>
      <T style={{ fontWeight: '700' }}>{label}</T>
      <Segmented label={label} options={onOff.map(([v, t]) => [v, t, disabled])} value={value ? 'on' : 'off'} onChange={(v) => onChange(v === 'on')} />
    </View>
  );
}

export default function Shortcuts({ device, act, settings = {}, setSetting }) {
  const [hot, setHot] = useState(null);
  if (!device) return (<View><Title kanji="便利" hint="Pintasan antara HP dan laptop.">Pintasan</Title><Locked /></View>);
  const serial = device.serial;
  const usb = device.links?.some((l) => l.kind === 'usb' && l.status === 'ready');
  const startHotspot = async (mode) => {
    const r = await act(() => link.hotspot(serial, mode),
      (x) => (x.mode === 'usb' ? 'USB tethering menyala. Laptop memakai internet HP lewat kabel.'
        : x.mode === 'off' ? 'Hotspot HP dimatikan'
          : x.mode === 'manual' ? 'HP tidak mengizinkan hotspot dinyalakan dari laptop. Halaman Hotspot di HP sudah dibuka.'
            : x.joined === true ? `Laptop tersambung ke ${x.ssid}` : `Hotspot ${x.ssid} menyala. ${x.joined}`));
    if (r) setHot(r);
  };

  return (
    <View>
      <Title kanji="便利" hint="Pintasan antara HP dan laptop. Yang menyangkut keamanan mati secara bawaan.">Pintasan</Title>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', columnGap: space.m, alignItems: 'start' }}>
        <div>
          <Sheet kanji="発" tint={color.torii} title="Mode presentasi">
            <Hint>Di HP buka oneLink, lalu Mode presentasi. Tombol besar mengganti slide di laptop (PowerPoint, Google Slides, PDF), dengan pengatur waktu dan catatan. Tahan dan geser di kotak laser untuk menampilkan titik laser merah di layar laptop.</Hint>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <Button kind="ghost" title="Coba: sebelumnya" onPress={() => act(() => link.pressKey('prev'))} />
              <Button kind="ghost" title="Coba: berikutnya" onPress={() => act(() => link.pressKey('next'))} />
            </View>
            {linux && <Hint>Linux butuh xdotool (X11) atau ydotool dengan ydotoold (Wayland) untuk menekan tombol.</Hint>}
          </Sheet>

          <Sheet kanji="電" tint={color.ai} title="Hotspot satu klik">
            <Hint>Laptop memakai internet HP. Lewat kabel, USB tethering paling cepat dan tidak memutus WiFi HP.</Hint>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {usb && <Button title="USB tethering" onPress={() => startHotspot('usb')} />}
              <Button kind={usb ? 'ghost' : 'primary'} title="Nyalakan hotspot HP" onPress={() => startHotspot('wifi')} />
              <TextButton title="Matikan" onPress={() => startHotspot('off')} />
            </View>
            {hot?.mode === 'manual' && (
              <Hint>Nyalakan hotspot di HP dengan nama {hot.ssid} dan sandi {hot.pass}, supaya laptop bisa tersambung otomatis berikutnya.</Hint>
            )}
            {!usb && <Hint>Tersambung lewat {linksLabel(device.links ?? [])}: menyalakan hotspot bisa memutus WiFi HP, jadi oneLink tetap tersambung hanya jika kabel tercolok.</Hint>}
          </Sheet>

          <Sheet kanji="続" tint={color.matcha} title="Lanjut di laptop">
            <Hint>Di HP, tekan Bagikan pada video YouTube atau artikel, lalu pilih Buka di laptop. Halamannya terbuka di browser laptop; video YouTube lanjut dari detik yang sama.</Hint>
          </Sheet>
        </div>

        <div>
          <Sheet kanji="鍵" tint="#7A4E7E" title="Kunci otomatis">
            {linux ? (
              <>
                <Toggle label="Kunci laptop saat HP menjauh" value={settings.autolock} onChange={(v) => setSetting('autolock', v)} />
                <Hint>Laptop dikunci 30 detik setelah HP tidak lagi tersambung lewat kabel maupun WiFi.</Hint>
                <Toggle label="Buka kunci saat HP kembali" value={settings.autounlock} disabled={!settings.autolock} onChange={(v) => setSetting('autounlock', v)} />
                <Hint>Hanya membuka kunci yang dibuat oneLink. Siapa pun yang membawa HP-mu ke dekat laptop bisa membukanya, jadi pakai hanya di tempat yang kamu percaya.</Hint>
              </>
            ) : <Hint>Hanya tersedia di Linux.</Hint>}
          </Sheet>

          <Sheet kanji="証" tint="#B7862E" title="OTP otomatis">
            <Toggle label="Salin kode OTP dari notifikasi HP" value={settings.otpAuto} onChange={(v) => setSetting('otpAuto', v)} />
            <Hint>Kode dari notifikasi (bank, app, SMS) langsung ada di clipboard laptop. Notifikasi laptop hanya menampilkan dua angka terakhir, dan clipboard dikosongkan setelah 30 detik. Tidak berjalan saat laptop terkunci, dan tidak butuh izin SMS.</Hint>
          </Sheet>

          <Sheet kanji="着" tint="#2F7A76" title="Panggilan">
            <Hint>Saat ada panggilan, jendela oneLink bisa Angkat, Tolak atau Bisukan. Setelah diangkat, Dengarkan di laptop memutar suara penelepon di laptop. Bicara tetap lewat mikrofon HP, karena Android tidak mengizinkan suara dari luar masuk ke panggilan.</Hint>
            <Hint>Untuk Angkat, izinkan Angkat panggilan di app oneLink HP.</Hint>
          </Sheet>
        </div>
      </div>
    </View>
  );
}
