// Halaman Sambung: HP yang aktif, aksi utama, baterai, cara tersambung, dan perangkat lain.
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Head, Input, Row, Segmented, T, TextButton, Tile, Title, color, radius, space, useBreakpoint } from '../ui.jsx';
import { LinkArt } from '../Art.jsx';
import { availableModes, connectionMode, isLanDevice, linksLabel, mergeDevices } from '../devices.js';
import ConnectPanels, { BluetoothPanel } from './ConnectPanels.jsx';

const link = window.oneLink;
const STATUS = {
  unauthorized: 'Izinkan USB debugging di layar HP',
  offline: 'Offline, cabut lalu pasang lagi',
  verifying: 'Memeriksa…',
  new: 'Perangkat baru, perlu dicocokkan',
  ready: 'Terpercaya',
  paused: 'Diputuskan, sambungkan lagi dari HP atau jam',
};
const MODES = [['turbo', 'Turbo'], ['kabel', 'Kabel'], ['wifi', 'WiFi']];
const MODE_HINT = {
  turbo: 'Kabel dan WiFi sekaligus. Mirroring dan kirim file lewat kabel yang lebih cepat; kalau kabel dicabut, Olyzano Link tetap tersambung lewat WiFi.',
  kabel: 'Hanya lewat kabel. WiFi HP tidak dipakai dan tidak disambung ulang otomatis.',
  wifi: 'Tanpa kabel. Kalau kabel tetap tercolok, kabel hanya mengecas.',
};
const row = { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' };
const LAN_HINT = {
  false: 'Kabel USB atau debug nirkabel. Semua fitur aktif.',
  true: 'WiFi lewat app HP, tanpa Opsi Pengembang. Di HP: Atur, Tanpa debug, lalu Cari laptop.',
};

/** Kartu utama: gambar HP dan laptop, keadaan sambungan, dan jalur yang dipakai (kabel, WiFi, atau keduanya). */
function Hero({ device, switching, switchMode, scan, scanning }) {
  const { narrow } = useBreakpoint();
  const lan = device && isLanDevice(device);
  const mode = device && connectionMode(device);
  const can = device && !lan ? availableModes(device) : {};
  const missing = device && !lan && !can.turbo ? (can.kabel ? 'WiFi' : 'kabel') : null;
  const busy = device && switching === device.serial;
  return (
    <View dataSet={{ item: 1 }} style={{ flexDirection: 'row', flexWrap: narrow ? 'wrap' : 'nowrap', alignItems: 'center', gap: 26, paddingVertical: 20, paddingHorizontal: 24, borderRadius: 22, backgroundColor: color.wash, marginBottom: space.m }}>
      <LinkArt connected={Boolean(device)} level={device?.battery?.level} icon={mode === 'kabel' ? 'bolt' : 'wifi'} />
      <View style={{ flex: 1, minWidth: 260, gap: 3 }}>
        <View style={row}>
          <T style={{ fontSize: 21, lineHeight: 28, fontWeight: '600', letterSpacing: -0.3 }}>{device ? 'Tersambung ke laptop ini' : 'Belum ada HP yang tersambung'}</T>
          {batteryText(device?.battery) ? (
            <View style={{ backgroundColor: color.card, borderRadius: 12, paddingVertical: 3, paddingHorizontal: 10 }}>
              <T style={{ fontSize: 12.5, lineHeight: 18, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{batteryText(device.battery)}</T>
            </View>
          ) : null}
        </View>
        <T style={{ color: color.muted, fontSize: 13 }}>
          {!device ? 'Colok kabel USB, atau pakai WiFi yang sama lalu tekan Cari perangkat.'
            : busy ? 'Mengganti jalur. HP bisa menghilang sebentar lalu kembali sendiri.'
              : lan ? 'Lewat WiFi tanpa debug. Galeri, daftar file dan app butuh Debug aktif.' : MODE_HINT[mode]}
        </T>
        <View style={{ marginTop: 13 }} dataSet={busy || (!device && scanning) ? { scanning: 1 } : undefined}>
          {!device ? <View style={{ alignSelf: 'flex-start' }}><Button title={scanning ? 'Mencari…' : 'Cari perangkat'} disabled={scanning} onPress={scan} /></View>
            : lan ? null
              : <Segmented fill label={`Jalur ${device.model}`} options={MODES.map(([v, t]) => [v, t, !can[v]])} value={mode} onChange={(m) => m !== mode && !switching && switchMode(device, m)} />}
        </View>
        {missing && !busy && (
          <T style={{ color: color.muted, fontSize: 12, marginTop: 6 }}>
            Turbo butuh kabel dan WiFi bersamaan; {missing} belum tersambung.{can.kabel ? ' Pilih WiFi untuk menyambungkannya lewat kabel ini.' : ''}
          </T>
        )}
      </View>
    </View>
  );
}

/** Satu kalimat baterai untuk kartu utama. Grafik dan suhunya ada di Kondisi HP. */
const batteryText = (b) => (b ? `Baterai ${b.level}%${b.full ? ', penuh' : b.charging ? ', mengisi' : ''}` : null);
const column = { display: 'flex', flexDirection: 'column', gap: space.m, minWidth: 0 };

export default function Connect({ devices, device, sessions, adbError, act, pair, select, settings, setSetting }) {
  const [busy, setBusy] = useState(false);
  const [ringing, setRinging] = useState(null); // serial yang sedang dibunyikan
  const [pairAddr, setPairAddr] = useState('');
  const [code, setCode] = useState('');
  const [addr, setAddr] = useState('');
  const [scanning, setScanning] = useState(false);
  const [found, setFound] = useState(null); // hasil Cari perangkat (HP WiFi di jaringan)
  const codeInput = useRef(null);
  const { width } = useBreakpoint();
  const [pairing, setPairing] = useState(false); // formulir pasangkan dengan kode dibuka bila diperlukan
  const [switching, setSwitching] = useState(null); // serial yang sedang berganti mode koneksi
  const switchMode = async (d, mode) => {
    setSwitching(d.serial);
    await act(() => link.setConnectionMode(d.serial, mode), (r) => (
      mode === 'kabel' ? 'Mode Kabel: WiFi HP tidak dipakai'
        : `${mode === 'wifi' ? 'Mode WiFi' : 'Mode Turbo'} aktif${r?.restarted ? '. WiFi di HP dinyalakan; tidak perlu lagi lain kali.' : ''}`));
    setSwitching(null);
  };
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
    setPairing(true);
    setTimeout(() => codeInput.current?.focus(), 0);
  };

  const list = mergeDevices(devices);

  const lanOn = settings?.lanEnabled === true;
  const serial = device?.serial;
  const mirroring = sessions?.mirror.includes(serial);

  const ring = async (d) => {
    const start = ringing !== d.serial;
    const ok = await act(async () => {
      await link.ring(d.serial, start);
      return true;
    }, start ? 'HP berbunyi selama 30 detik' : null);
    if (!ok) return;
    setRinging(start ? d.serial : null);
    if (start) setTimeout(() => setRinging((s) => (s === d.serial ? null : s)), 30_000);
  };
  // Suara dan layar HP mengikuti pilihan di halaman Layar
  const mirror = () => (isLanDevice(device)
    ? act(() => link.lanMirror(serial), 'Jendela mirror terbuka. Di HP, tekan Mulai lalu izinkan rekam layar.')
    : act(() => link.mirror(serial, localStorage.getItem('onelink.audio') ?? 'desktop', localStorage.getItem('onelink.screenOff') === '1')));

  return (
    <View>
      <Title>{device?.model ?? 'Hubungkan HP'}</Title>
      <Hero device={device} switching={switching} switchMode={switchMode} scan={scan} scanning={scanning} />

      {adbError && (
        <Card style={{ gap: 4 }}>
          <T style={{ fontWeight: '600', color: color.bad }}>adb belum berjalan</T>
          <T style={{ color: color.muted }}>{adbError}</T>
        </Card>
      )}

      {device && (
        <div style={{ display: 'grid', gridTemplateColumns: width < 1100 ? '1fr 1fr' : '1fr 1fr 1fr 1fr', gap: space.m, marginBottom: space.m }}>
          <Tile icon="send" title="Kirim file" hint="Atau seret ke jendela"
            onPress={() => act(() => link.pickAndPush(serial), (k) => (k ? `${k} file terkirim ke folder Download HP` : null))} />
          <Tile icon="monitor" title={mirroring ? 'Layar sedang tampil' : 'Tampilkan layar'} hint={mirroring ? 'Tutup jendelanya' : 'Kendalikan dari laptop'} disabled={mirroring} onPress={mirror} />
          <Tile icon="bell" title={ringing === serial ? 'Hentikan bunyi' : 'Cari HP'} hint="Bunyi walau senyap" onPress={() => ring(device)} />
          <Tile icon="folder" title="File dari HP" hint="Di folder Unduhan" onPress={() => act(() => link.openFolder('downloads'))} />
        </div>
      )}

      {/* Dua kolom: kiri mengurus perangkat, kanan keadaan HP. Jadi satu kolom di jendela sempit. */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(400px, 100%), 1fr))', gap: space.m, alignItems: 'start' }}>
        <div style={column}>
          <Card style={{ gap: 0, paddingVertical: 4, marginBottom: 0 }}>
            <Row first icon="link" title="Cara tersambung" hint={LAN_HINT[lanOn]}
              below={<Segmented fill label="Cara tersambung" options={[['debug', 'Debug aktif'], ['lan', 'Tanpa debug']]} value={lanOn ? 'lan' : 'debug'}
                onChange={(v) => setSetting('lanEnabled', v === 'lan', v === 'lan' ? 'Tanpa debug menyala: buka Olyzano Link di HP, Atur, lalu Tanpa debug' : 'Debug aktif')} />} />
            {list.map((d) => (
              <Row key={d.id ?? d.serial} icon="phone" title={d.model}
                hint={`${linksLabel(d.links)}, ${isLanDevice(d) && d.status === 'offline' ? 'tidak terhubung, buka Olyzano Link di HP' : (STATUS[d.status] ?? '').toLowerCase()}`}>
                {d.status === 'new' && <Button title="Cocokkan kode" disabled={busy} onPress={() => run(() => pair(d.serial))} />}
                {d.status === 'paused' && <TextButton title="Lupakan" disabled={busy} onPress={() => run(() => link.forget(d.serial), 'Perangkat dilupakan')} />}
                {d.status === 'ready' && (
                  <View style={{ flexDirection: 'row' }}>
                    {serial !== d.serial && <TextButton title="Pakai" onPress={() => select(d.serial)} />}
                    {serial !== d.serial && <TextButton title={ringing === d.serial ? 'Hentikan bunyi' : 'Cari HP'} onPress={() => ring(d)} />}
                    <TextButton title="Lupakan" disabled={busy} onPress={() => run(() => link.forget(d.serial), 'Perangkat dilupakan')} />
                  </View>
                )}
              </Row>
            ))}
            {(found ?? []).map((s) => (
              <Row key={`${s.type}${s.address}`} icon="wifi" title={s.serial} hint={`${s.address}, ${s.type === 'pairing' ? 'menunggu kode penyambungan' : 'debug nirkabel aktif'}`}>
                {s.type === 'pairing'
                  ? <Button kind="ghost" title="Pasangkan" onPress={() => startPair(s)} />
                  : <Button kind="ghost" title="Sambungkan" onPress={() => run(() => link.wifiConnect(s.address), 'Tersambung lewat WiFi')} />}
              </Row>
            ))}
            {(device || list.length > 0) && (
              <Row icon="plus" title="Tambah HP" hint={scanning ? 'Memeriksa kabel USB dan HP di WiFi yang sama…' : 'Lewat kabel USB, atau WiFi yang sama'}>
                <View dataSet={scanning ? { scanning: 1 } : undefined}>
                  <Button kind="ghost" title={scanning ? 'Mencari…' : 'Cari perangkat'} disabled={scanning} onPress={scan} />
                </View>
              </Row>
            )}
            {!lanOn && (
              <Row icon="text" title="Pasangkan dengan kode" hint="Android 11 ke atas, tanpa kabel"
                below={pairing ? (
                  <View style={{ gap: 10 }}>
                    <T style={{ color: color.muted, fontSize: 12.5, lineHeight: 18 }}>Opsi Pengembang, Proses debug nirkabel, lalu Pasangkan dengan kode. HP yang pernah tersambung lewat WiFi disambung ulang sendiri.</T>
                    <View style={row}>
                      <Input value={pairAddr} onChangeText={setPairAddr} placeholder="Alamat, mis. 192.168.1.5:37123" />
                      <Input ref={codeInput} value={code} onChangeText={setCode} placeholder="Kode 6 digit" maxLength={6} />
                      <Input value={addr} onChangeText={setAddr} placeholder="Alamat sambung (opsional)" />
                    </View>
                    <View style={row}>
                      <Button title="Pasangkan" disabled={busy || !pairAddr || !code} onPress={() => run(() => link.wifiPair(pairAddr.trim(), code.trim(), addr.trim()), 'Pairing berhasil')} />
                      <Button kind="ghost" title="Sambung saja" disabled={busy || !addr} onPress={() => run(() => link.wifiConnect(addr.trim()), 'Tersambung')} />
                    </View>
                  </View>
                ) : null}>
                <Button kind="ghost" title={pairing ? 'Tutup' : 'Isi kode'} onPress={() => setPairing(!pairing)} />
              </Row>
            )}
          </Card>

          <BluetoothPanel serial={serial} act={act} />
        </div>
        <div style={column}>
          {device && <ConnectPanels device={device} settings={settings} setSetting={setSetting} act={act} />}
          {list.length === 0 && !adbError && (
            <Card style={{ gap: 0, paddingVertical: 4, marginBottom: 0 }}>
              <Row first icon="bolt" title="Lewat kabel" hint="Aktifkan Opsi Pengembang di HP, nyalakan USB debugging, colok kabel, lalu izinkan di layar HP." />
              <Row icon="wifi" title="Lewat WiFi (Android 11 ke atas)" hint="Buka Proses debug nirkabel di HP pada WiFi yang sama, lalu tekan Cari perangkat." />
              <Row icon="phone" title="Tanpa debug" hint="Pilih Tanpa debug di atas, lalu cari laptop dari app Olyzano Link di HP." />
            </Card>
          )}
        </div>
      </div>
    </View>
  );
}
