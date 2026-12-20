// Sambungkan HP lewat kabel atau WiFi.
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Enso, Input, T, Title, color } from '../ui.jsx';

const link = window.oneLink;
const STATUS = {
  unauthorized: 'Izinkan USB debugging di layar HP',
  offline: 'Offline, cabut lalu pasang lagi',
  verifying: 'Memeriksa…',
  new: 'Perangkat baru, perlu dicocokkan',
  ready: 'Terpercaya',
};
const row = { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' };

export default function Connect({ devices, device, adbError, act, pair, select }) {
  const [busy, setBusy] = useState(false);
  const [ringing, setRinging] = useState(null); // serial yang sedang dibunyikan
  const [pairAddr, setPairAddr] = useState('');
  const [code, setCode] = useState('');
  const [addr, setAddr] = useState('');
  const run = async (fn, done) => {
    setBusy(true);
    await act(fn, done);
    setBusy(false);
  };

  return (
    <View>
      <Title kanji="接続" hint="Colok kabel USB atau sambungkan lewat WiFi yang sama.">Sambungkan HP</Title>

      {adbError && (
        <Card style={{ borderColor: color.torii }}>
          <T style={{ fontWeight: '700', color: color.torii }}>adb belum berjalan</T>
          <T style={{ color: color.mist }}>{adbError}</T>
        </Card>
      )}

      {devices.length === 0 && !adbError && (
        <Card>
          <T>Belum ada HP terdeteksi.</T>
          <T style={{ color: color.mist }}>Aktifkan Opsi Pengembang di HP, nyalakan USB debugging, lalu colok kabel.</T>
        </Card>
      )}

      {devices.map((d) => (
        <Card key={d.serial}>
          <View style={row}>
            <Enso active={d.status === 'ready'} />
            <View style={{ flex: 1, minWidth: 180 }}>
              <T style={{ fontWeight: '700' }}>{d.model}</T>
              <T style={{ color: color.mist }}>{d.serial.includes(':') || d.serial.includes('_adb') ? 'WiFi' : 'Kabel'} · {STATUS[d.status]}</T>
            </View>
            {d.status === 'new' && <Button title="Cocokkan kode" disabled={busy} onPress={() => run(() => pair(d.serial))} />}
            {d.status === 'ready' && (
              <>
                {device?.serial !== d.serial && <Button kind="ghost" title="Pakai" onPress={() => select(d.serial)} />}
                {!d.serial.includes(':') && !d.serial.includes('_adb') && (
                  <Button kind="dark" title="Pindah ke WiFi" disabled={busy} onPress={() => run(() => link.usbToWifi(d.serial), 'Tersambung lewat WiFi, kabel boleh dicabut')} />
                )}
                <Button kind="ghost" title={ringing === d.serial ? 'Hentikan bunyi' : 'Cari HP'} onPress={async () => {
                  const start = ringing !== d.serial;
                  const ok = await act(async () => {
                    await link.ring(d.serial, start);
                    return true;
                  }, start ? 'HP berbunyi selama 30 detik' : null);
                  if (!ok) return;
                  setRinging(start ? d.serial : null);
                  if (start) setTimeout(() => setRinging((s) => (s === d.serial ? null : s)), 30_000);
                }} />
                <Button kind="ghost" title="Lupakan perangkat" disabled={busy} onPress={() => run(() => link.forget(d.serial), 'Perangkat dilupakan')} />
              </>
            )}
          </View>
        </Card>
      ))}

      <Card>
        <T style={{ fontWeight: '700' }}>Tanpa kabel (Android 11 ke atas)</T>
        <T style={{ color: color.mist }}>Di HP buka Opsi Pengembang, Proses debug nirkabel, lalu Pasangkan perangkat dengan kode penyambungan.</T>
        <T style={{ color: color.mist }}>HP tepercaya yang pernah tersambung lewat WiFi akan disambung ulang otomatis selama berada di jaringan yang sama.</T>
        <View style={row}>
          <Input value={pairAddr} onChangeText={setPairAddr} placeholder="Alamat pairing, mis. 192.168.1.5:37123" />
          <Input value={code} onChangeText={setCode} placeholder="Kode 6 digit" maxLength={6} />
        </View>
        <View style={row}>
          <Input value={addr} onChangeText={setAddr} placeholder="Alamat sambung (opsional)" />
          <Button title="Pasangkan" disabled={busy || !pairAddr || !code} onPress={() => run(() => link.wifiPair(pairAddr.trim(), code.trim(), addr.trim()), 'Pairing berhasil')} />
          <Button kind="ghost" title="Sambung saja" disabled={busy || !addr} onPress={() => run(() => link.wifiConnect(addr.trim()), 'Tersambung')} />
        </View>
      </Card>
    </View>
  );
}
