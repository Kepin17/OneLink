// Sambungkan HP lewat kabel atau WiFi.
import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Button, Card, Enso, Input, Segmented, T, TextButton, Waves, color, serif, space } from '../ui.jsx';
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
};
const MODES = [['turbo', 'Turbo'], ['kabel', 'Kabel'], ['wifi', 'WiFi']];
const MODE_HINT = {
  turbo: 'Kabel dan WiFi sekaligus. Mirroring dan kirim file lewat kabel yang lebih cepat; kalau kabel dicabut, oneLink tetap tersambung lewat WiFi.',
  kabel: 'Hanya lewat kabel. WiFi HP tidak dipakai dan tidak disambung ulang otomatis.',
  wifi: 'Tanpa kabel. Kalau kabel tetap tercolok, kabel hanya mengecas.',
};
const row = { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' };
const MODE_LABEL = { turbo: 'Turbo', kabel: 'Kabel', wifi: 'WiFi', lan: 'Tanpa debug' };

/**
 * Dua cara HP tersambung. Debug aktif: kabel atau WiFi debug, semua fitur. Tanpa debug: WiFi biasa lewat app HP,
 * tanpa Opsi Pengembang; mirroring minta izin di HP tiap sesi. Tanpa debug menyalakan server WiFi di laptop ini.
 */
function ModeChoice({ settings, setSetting }) {
  const lan = settings?.lanEnabled === true;
  const cards = [
    [false, 'デバッグ', 'Debug aktif', 'Kabel USB atau Proses debug nirkabel. Semua fitur, termasuk mirroring dengan kontrol penuh, galeri dan app.'],
    [true, '無線', 'Tanpa debug', 'WiFi biasa lewat app oneLink HP, tanpa Opsi Pengembang. Mirroring minta izin di HP tiap sesi; galeri, app dan rekam layar tidak tersedia.'],
  ];
  return (
    <View style={{ flexDirection: 'row', gap: space.m, flexWrap: 'wrap', marginBottom: space.m }}>
      {cards.map(([on, kanji, title, hint]) => {
        const active = lan === on;
        return (
          <Pressable key={title} role="radio" aria-checked={active} onPress={() => setSetting('lanEnabled', on, on ? 'Tanpa debug menyala: buka oneLink di HP, Atur, lalu Tanpa debug' : 'Debug aktif')}
            style={({ hovered }) => ({ flex: 1, minWidth: 240, padding: space.l, borderRadius: 14, borderWidth: 1, gap: 4,
              borderColor: active ? color.torii : color.line, borderLeftWidth: active ? 3 : 1,
              backgroundColor: active ? color.paper : hovered ? color.hover : 'transparent' })}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <T style={{ fontFamily: serif, color: active ? color.torii : color.mist, letterSpacing: 2 }}>{kanji}</T>
              <T style={{ fontFamily: serif, fontSize: 19, lineHeight: 26 }}>{title}</T>
              {active && <T style={{ marginLeft: 'auto', fontSize: 11, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase', color: color.torii }}>Dipakai</T>}
            </View>
            <T style={{ color: color.mist, fontSize: 13, lineHeight: 20 }}>{hint}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Satu fakta di baris bawah hero: label kapital kecil, nilai serif, garis pemisah di kiri. */
const Fact = ({ label, value, first, children, tone }) => (
  <View style={{ flex: 1, minWidth: 150, gap: 2, paddingLeft: first ? 0 : 20, borderLeftWidth: first ? 0 : 1, borderColor: color.line }}>
    <T style={{ color: color.mist, fontSize: 11, fontWeight: '700', letterSpacing: 1.6, textTransform: 'uppercase' }}>{label}</T>
    <T style={{ fontFamily: serif, fontSize: 24, lineHeight: 32, color: tone ?? color.sumi }}>{value}</T>
    {children}
  </View>
);

/**
 * Bagian utama halaman Sambung, sama dengan beranda app HP: judul serif besar, gambar garis HP dan laptop,
 * lalu angka-angka HP aktif. Tanpa HP: langkah pertama.
 */
function Hero({ device, count, act }) {
  const route = device ? linksLabel(device.links ?? []) : '';
  const b = device?.battery;
  const low = b && b.level <= 15;
  return (
    <View style={{ marginBottom: space.xl }}>
      <View style={{ position: 'relative', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 48, rowGap: space.l }}>
        <Waves style={{ top: -14, right: -8, opacity: 0.8 }} />
        <View style={{ flexGrow: device ? 1 : 0, flexBasis: device ? 380 : 760, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <T style={{ color: color.torii, fontFamily: serif, fontSize: 13, letterSpacing: 4 }}>接続</T>
            <T style={{ color: color.mist, fontSize: 11, fontWeight: '700', letterSpacing: 1.8, textTransform: 'uppercase' }}>{device ? 'Terhubung' : 'Langkah pertama'}</T>
          </View>
          <T style={{ fontFamily: serif, fontSize: 46, lineHeight: 58 }}>
            {device ? device.model : 'Hubungkan HP'}{'\n'}
            <T style={{ fontFamily: serif, fontSize: 46, lineHeight: 58, color: color.mist }}>{device ? 'tersambung ke laptop ini.' : 'ke laptop ini.'}</T>
          </T>
          {device && (
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 14 }}>
              <Button title="Kirim file ke HP" onPress={() => act(() => window.oneLink.pickAndPush(device.serial), (k) => (k ? `${k} file terkirim ke folder Download HP` : null))} />
              <TextButton title="File dari HP" onPress={() => act(() => window.oneLink.openFolder('downloads'))} />
            </View>
          )}
          {!device && <T style={{ color: color.mist, maxWidth: 480, marginTop: 6 }}>Colok kabel USB, atau buka Proses debug nirkabel di HP pada WiFi yang sama, lalu tekan Cari perangkat.</T>}
        </View>
        <View style={{ flexGrow: 1, flexBasis: 360, maxWidth: 520, paddingTop: 40 }}>
          <LinkArt connected={Boolean(device)} route={route} />
        </View>
      </View>
      {device && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 16, marginTop: space.l, paddingVertical: 18, borderTopWidth: 1, borderBottomWidth: 1, borderColor: color.line }}>
          <Fact first label="Baterai" value={b ? `${b.level}%` : '–'} tone={low ? color.torii : undefined}>
            {b && (
              <View style={{ height: 2, backgroundColor: color.line, marginTop: 6, marginRight: 24 }}>
                <View style={{ height: 2, width: `${b.level}%`, backgroundColor: low ? color.torii : color.matcha }} />
              </View>
            )}
          </Fact>
          <Fact label="Daya" value={b?.full ? 'Penuh' : b?.charging ? 'Mengecas' : 'Baterai'} />
          <Fact label="Jalur" value={route || '–'} />
          <Fact label="Mode" value={MODE_LABEL[connectionMode(device)] ?? '–'} />
          <Fact label="HP terpercaya" value={String(count)} />
        </View>
      )}
    </View>
  );
}

export default function Connect({ devices, device, adbError, act, pair, select, settings, setSetting }) {
  const [busy, setBusy] = useState(false);
  const [ringing, setRinging] = useState(null); // serial yang sedang dibunyikan
  const [pairAddr, setPairAddr] = useState('');
  const [code, setCode] = useState('');
  const [addr, setAddr] = useState('');
  const [scanning, setScanning] = useState(false);
  const [found, setFound] = useState(null); // hasil Cari perangkat (HP WiFi di jaringan)
  const codeInput = useRef(null);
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
    codeInput.current?.focus();
  };

  const list = mergeDevices(devices);

  // Tanpa HP aktif, kartu ini pindah ke kolom kanan supaya dua kolom seimbang (bukan kolom kanan kosong)
  const extras = (
    <>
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
        <BluetoothPanel />
    </>
  );

  return (
    <View>
      <Hero device={device} act={act} count={list.filter((d) => d.status === 'ready').length} />
      {/* Dua kolom di jendela lebar: sambung di kiri, kondisi dan koneksi HP aktif di kanan */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.l, alignItems: 'flex-start' }}>
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 460, maxWidth: device ? 700 : 760 }}>

      <ModeChoice settings={settings} setSetting={setSetting} />
      {settings?.lanEnabled && (
        <Card>
          <T style={{ fontWeight: '700' }}>Menunggu HP tanpa debug</T>
          <T style={{ color: color.mist }}>Di HP: buka oneLink, tab Atur, pilih Tanpa debug, lalu Cari laptop. Pastikan HP dan laptop di WiFi yang sama. Kode yang sama akan tampil di kedua layar.</T>
        </Card>
      )}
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
          <T style={{ fontWeight: '700' }}>Belum ada HP terdeteksi</T>
          <T style={{ color: color.mist }}><T style={{ color: color.sumi, fontWeight: '700' }}>Lewat kabel: </T>aktifkan Opsi Pengembang di HP, nyalakan USB debugging, colok kabel, lalu izinkan di layar HP.</T>
          <T style={{ color: color.mist }}><T style={{ color: color.sumi, fontWeight: '700' }}>Lewat WiFi (Android 11+): </T>buka Proses debug nirkabel di HP pada WiFi yang sama, lalu tekan Cari perangkat.</T>
          <T style={{ color: color.mist }}><T style={{ color: color.sumi, fontWeight: '700' }}>Tanpa debug: </T>pilih Tanpa debug di atas, lalu cari laptop dari app oneLink di HP.</T>
        </Card>
      )}

      {list.map((d) => {
        const mode = connectionMode(d);
        const can = availableModes(d);
        const missing = !can.turbo && (can.kabel ? 'WiFi' : 'kabel');
        return (
        <Card key={d.id ?? d.serial}>
          <View style={row}>
            <Enso active={d.status === 'ready'} />
            <View style={{ flex: 1, minWidth: 180 }}>
              <T style={{ fontWeight: '700' }}>{d.model}</T>
              <T style={{ color: color.mist }}>{linksLabel(d.links)} · {isLanDevice(d) && d.status === 'offline' ? 'Tidak terhubung, buka oneLink di HP' : STATUS[d.status]}</T>
            </View>
            {d.status === 'new' && <Button title="Cocokkan kode" disabled={busy} onPress={() => run(() => pair(d.serial))} />}
            {d.status === 'ready' && (
              <View style={{ flexDirection: 'row', gap: 2, flexWrap: 'wrap' }}>
                {device?.serial !== d.serial && <TextButton title="Pakai" onPress={() => select(d.serial)} />}
                <TextButton title={ringing === d.serial ? 'Hentikan bunyi' : 'Cari HP'} onPress={async () => {
                  const start = ringing !== d.serial;
                  const ok = await act(async () => {
                    await link.ring(d.serial, start);
                    return true;
                  }, start ? 'HP berbunyi selama 30 detik' : null);
                  if (!ok) return;
                  setRinging(start ? d.serial : null);
                  if (start) setTimeout(() => setRinging((s) => (s === d.serial ? null : s)), 30_000);
                }} />
                <TextButton title="Lupakan" disabled={busy} onPress={() => run(() => link.forget(d.serial), 'Perangkat dilupakan')} />
              </View>
            )}
          </View>
          {d.status === 'ready' && !isLanDevice(d) && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.l, rowGap: 8, paddingTop: space.m, borderTopWidth: 1, borderColor: color.line }}>
              <T style={{ fontWeight: '700', width: 80, paddingTop: 7 }}>Koneksi</T>
              <View style={{ flex: 1, minWidth: 240, gap: 6 }}>
                <View dataSet={switching === d.serial ? { scanning: 1 } : undefined} style={{ alignSelf: 'flex-start' }}>
                  <Segmented label={`Mode koneksi ${d.model}`} options={MODES.map(([v, t]) => [v, t, !can[v]])} value={mode}
                    onChange={(m) => m !== mode && !switching && switchMode(d, m)} />
                </View>
                <T style={{ color: color.mist, fontSize: 13, lineHeight: 20 }}>
                  {switching === d.serial ? 'Mengganti mode… HP bisa menghilang sebentar lalu kembali sendiri.' : MODE_HINT[mode]}
                </T>
                {missing && switching !== d.serial && (
                  <T style={{ color: color.mist, fontSize: 12 }}>
                    Turbo butuh kabel dan WiFi tersambung bersamaan; sekarang {missing} belum tersambung.{can.kabel ? ' Pilih WiFi untuk menyambungkannya lewat kabel ini.' : ''}
                  </T>
                )}
              </View>
            </View>
          )}
        </Card>
        );
      })}

      {device && extras}
      </View>
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 440, maxWidth: 760 }}>
        {device ? <ConnectPanels device={device} settings={settings} setSetting={setSetting} act={act} /> : extras}
      </View>
      </View>
    </View>
  );
}
