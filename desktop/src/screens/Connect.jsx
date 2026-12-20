// Sambungkan HP lewat kabel atau WiFi.
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Enso, Input, T, TextButton, Title, color, space } from '../ui.jsx';
import { linksLabel, mergeDevices } from '../devices.js';
import ConnectPanels from './ConnectPanels.jsx';

const link = window.oneLink;
const STATUS = {
  unauthorized: 'Izinkan USB debugging di layar HP',
  offline: 'Offline, cabut lalu pasang lagi',
  verifying: 'Memeriksa…',
  new: 'Perangkat baru, perlu dicocokkan',
  ready: 'Terpercaya',
};
const row = { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' };

export default function Connect({ devices, device, adbError, act, pair, select, settings, setSetting }) {
  const [busy, setBusy] = useState(false);
  const [ringing, setRinging] = useState(null); // serial yang sedang dibunyikan
  const [pairAddr, setPairAddr] = useState('');
  const [code, setCode] = useState('');
  const [addr, setAddr] = useState('');
  const [scanning, setScanning] = useState(false);
  const [found, setFound] = useState(null); // hasil Cari perangkat (HP WiFi di jaringan)
  const codeInput = useRef(null);
  const run = async (fn, done) => {
    setBusy(true);
    await act(fn, done);
    setBusy(false);
  };

  const scan = async () => {
    if (scanning) return;
    setScanning(true);
    const list = await act(() => link.scan());
    setFound(list ?? []);
    setScanning(false);
  };
  useEffect(() => void scan(), []); // cari sekali saat halaman dibuka

  /** Isi form pairing dari hasil pencarian, lalu arahkan ke kotak kode. */
  const startPair = (s) => {
    setPairAddr(s.address);
    codeInput.current?.focus();
  };

  const list = mergeDevices(devices);

  return (
    <View>
      <Title kanji="接続" hint="Colok kabel USB atau sambungkan lewat WiFi yang sama.">Sambungkan HP</Title>
      {/* Dua kolom di jendela lebar: sambung di kiri, kondisi dan koneksi HP aktif di kanan */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.l, alignItems: 'flex-start' }}>
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 460, maxWidth: device ? 700 : 760 }}>

      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, flexWrap: 'wrap' }}>
        <View style={{ flex: 1, minWidth: 240, gap: 2 }}>
          <T style={{ fontWeight: '700' }}>{scanning ? 'Mencari HP…' : 'Cari perangkat'}</T>
          <T style={{ color: color.mist }}>
            {scanning ? 'Memeriksa kabel USB dan HP di jaringan WiFi yang sama.' : 'Cari HP lewat kabel USB dan HP di WiFi yang sama yang membuka Proses debug nirkabel.'}
          </T>
        </View>
        <View dataSet={scanning ? { scanning: 1 } : undefined}>
          <Button title={scanning ? 'Mencari…' : 'Cari perangkat'} disabled={scanning} onPress={scan} />
        </View>
      </Card>

      {found?.length > 0 && (
        <Card>
          <T style={{ fontWeight: '700' }}>Ditemukan di WiFi</T>
          {found.map((s) => (
            <View key={`${s.type}${s.address}`} dataSet={{ item: 1 }} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Enso active={false} size={32} />
              <View style={{ flex: 1 }}>
                <T>{s.serial}</T>
                <T style={{ color: color.mist, fontSize: 12 }}>
                  {s.address} · {s.type === 'pairing' ? 'Menunggu kode penyambungan' : 'Debug nirkabel aktif'}
                </T>
              </View>
              {s.type === 'pairing'
                ? <TextButton title="Pasangkan" onPress={() => startPair(s)} />
                : <TextButton title="Sambungkan" onPress={() => run(() => link.wifiConnect(s.address), 'Tersambung lewat WiFi')} />}
            </View>
          ))}
        </Card>
      )}

      {adbError && (
        <Card style={{ borderColor: color.torii }}>
          <T style={{ fontWeight: '700', color: color.torii }}>adb belum berjalan</T>
          <T style={{ color: color.mist }}>{adbError}</T>
        </Card>
      )}

      {list.length === 0 && !adbError && !scanning && !found?.length && (
        <Card>
          <T>Belum ada HP terdeteksi.</T>
          <T style={{ color: color.mist }}>Lewat kabel: aktifkan Opsi Pengembang di HP, nyalakan USB debugging, colok kabel, lalu izinkan di layar HP.</T>
          <T style={{ color: color.mist }}>Lewat WiFi (Android 11+): buka Proses debug nirkabel di HP pada WiFi yang sama, lalu tekan Cari perangkat.</T>
        </Card>
      )}

      {list.map((d) => (
        <Card key={d.id ?? d.serial}>
          <View style={row}>
            <Enso active={d.status === 'ready'} />
            <View style={{ flex: 1, minWidth: 180 }}>
              <T style={{ fontWeight: '700' }}>{d.model}</T>
              <T style={{ color: color.mist }}>{linksLabel(d.links)} · {STATUS[d.status]}</T>
            </View>
            {d.status === 'new' && <Button title="Cocokkan kode" disabled={busy} onPress={() => run(() => pair(d.serial))} />}
            {d.status === 'ready' && (
              <>
                {device?.serial !== d.serial && <Button kind="ghost" title="Pakai" onPress={() => select(d.serial)} />}
                {d.links.every((l) => l.kind === 'usb') && (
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
          <Input ref={codeInput} value={code} onChangeText={setCode} placeholder="Kode 6 digit" maxLength={6} />
        </View>
        <View style={row}>
          <Input value={addr} onChangeText={setAddr} placeholder="Alamat sambung (opsional)" />
          <Button title="Pasangkan" disabled={busy || !pairAddr || !code} onPress={() => run(() => link.wifiPair(pairAddr.trim(), code.trim(), addr.trim()), 'Pairing berhasil')} />
          <Button kind="ghost" title="Sambung saja" disabled={busy || !addr} onPress={() => run(() => link.wifiConnect(addr.trim()), 'Tersambung')} />
        </View>
      </Card>
      </View>
      {device && (
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 440, maxWidth: 760 }}>
          <ConnectPanels device={device} settings={settings} setSetting={setSetting} act={act} />
        </View>
      )}
      </View>
    </View>
  );
}
