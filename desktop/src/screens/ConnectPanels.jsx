// Bagian bawah halaman Sambung: kondisi HP, jalur koneksi, dan perangkat Bluetooth.
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Head, Icon, Row, T, TextButton, color, sans, space } from '../ui.jsx';
import { ago, batteryPath, bytes } from '../chart.js';
import { isLanDevice, linksLabel } from '../devices.js';

const link = window.oneLink;

/** Ambil data berkala hanya selama halaman terbuka dan jendela terlihat. */
function usePoll(fn, ms, deps) {
  const [value, setValue] = useState(null);
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const v = await fn();
        if (alive) setValue({ ...v, at: Date.now() });
      } catch { /* HP sibuk: coba lagi di putaran berikut */ }
    };
    tick();
    const id = setInterval(tick, ms);
    return () => { alive = false; clearInterval(id); };
  }, deps);
  return value;
}

const Rule = () => <View style={{ height: 1, backgroundColor: color.line }} />;

/** Label kecil di atas angka. */
const Label = ({ children }) => (
  <T style={{ color: color.muted, fontSize: 12.5 }}>{children}</T>
);

// ---------- Kondisi HP ----------

function BatteryChart({ history, now }) {
  const w = 300;
  const h = 80;
  const p = batteryPath(history, { w, h, now, hours: 6, pad: 3 });
  const thin = { vectorEffect: 'non-scaling-stroke' };
  const tick = { color: color.muted, fontSize: 11 };
  return (
    <View style={{ flex: 1, minWidth: 220, maxWidth: 560 }}>
      <View style={{ height: h, position: 'relative' }}>
        {/* Lebar mengikuti kolom, tinggi tetap: garis tidak ikut menebal saat jendela melebar */}
        <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" width="100%" height={h} style={{ display: 'block', overflow: 'visible' }}
          aria-label="Grafik baterai enam jam terakhir">
          <line x1="0" x2={w} y1={h / 2} y2={h / 2} style={{ ...thin, stroke: color.line, strokeDasharray: '1 5' }} />
          <line x1="0" x2={w} y1={h} y2={h} style={{ ...thin, stroke: color.line }} />
          {p && <path d={p.area} style={{ fill: color.accent, opacity: 0.1 }} />}
          {p && <path d={p.line} style={{ ...thin, fill: 'none', stroke: color.accent, strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }} />}
        </svg>
        {p && (
          <View style={{ position: 'absolute', left: `${(p.last.x / w) * 100}%`, top: p.last.y, width: 9, height: 9, marginLeft: -4.5, marginTop: -4.5,
            borderRadius: 5, borderWidth: 1.6, borderColor: color.accent, backgroundColor: color.card }} />
        )}
        {!p && (
          <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
            <T style={tick}>Garis terisi selama oneLink terbuka</T>
          </View>
        )}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
        <T style={tick}>6 jam lalu</T>
        <T style={tick}>3 jam</T>
        <T style={tick}>sekarang</T>
      </View>
    </View>
  );
}

/** Garis isi tipis: memori HP dan baterai perangkat Bluetooth. */
const Meter = ({ value, tone = color.accent }) => (
  <View style={{ height: 6, borderRadius: 3, backgroundColor: color.tile, overflow: 'hidden' }}>
    <View style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`, height: '100%', backgroundColor: tone }} />
  </View>
);

const STORAGE = [
  ['photos', 'Foto', color.accent],
  ['videos', 'Video', color.violet],
  ['apps', 'App', color.good],
  ['downloads', 'Unduhan', color.caution],
  ['audio', 'Audio', color.object],
  ['other', 'Sistem dan lain', color.text],
];

function Storage({ storage }) {
  if (!storage) return <T style={{ color: color.muted }}>Membaca penyimpanan…</T>;
  const used = storage.total - storage.available;
  const parts = STORAGE.filter(([k]) => storage.parts[k] > storage.total * 0.004);
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
        <T style={{ fontWeight: '600', fontSize: 20 }}>{bytes(used)}</T>
        <T style={{ color: color.muted }}>terpakai dari {bytes(storage.total)}, sisa {bytes(storage.available)}</T>
      </View>
      <View style={{ flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: color.tile, gap: 2 }}>
        {parts.map(([k, , c]) => (
          <View key={k} style={{ width: `${(storage.parts[k] / storage.total) * 100}%`, backgroundColor: c, opacity: k === 'other' ? 0.35 : 0.9 }} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, rowGap: 4 }}>
        {parts.map(([k, label, c]) => (
          <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: c, opacity: k === 'other' ? 0.35 : 0.9 }} />
            <T style={{ fontSize: 12 }}>{label}</T>
            <T style={{ fontSize: 12, color: color.muted }}>{bytes(storage.parts[k])}</T>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Empat garis naik, yang terisi sesuai kuat sinyal. */
const Signal = ({ bars }) => (
  <svg width="22" height="16" viewBox="0 0 22 16" aria-hidden="true">
    {[0, 1, 2, 3].map((i) => (
      <rect key={i} x={i * 6} y={12 - i * 4} width="3" height={4 + i * 4} rx="1.5"
        style={{ fill: i < bars ? color.text : color.line }} />
    ))}
  </svg>
);

function Health({ device }) {
  const data = usePoll(() => link.health(device.serial), 15_000, [device.serial]);
  const b = data?.battery ?? device.battery;
  const temp = [b?.temp != null && `baterai ${b.temp}°`, data?.thermal?.cpu != null && `prosesor ${data.thermal.cpu}°`].filter(Boolean).join(', ');
  const hot = Math.max(b?.temp ?? 0, data?.thermal?.skin ?? 0) >= 42;
  const ram = data?.ram;
  return (
    <Card style={{ marginBottom: 0 }}>
      <Head title="Kondisi HP" aside={data ? `Diperbarui ${ago(data.at)}` : 'Membaca…'} />

      {/* Baterai: angka besar di kiri, garis enam jam di kanan */}
      <View style={{ flexDirection: 'row', gap: space.l, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <View style={{ minWidth: 120 }}>
          <Label>Baterai</Label>
          <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
            <T style={{ fontWeight: '600', fontSize: 32, lineHeight: 40 }}>{b?.level ?? '–'}</T>
            <T style={{ fontWeight: '600', fontSize: 18, color: color.muted }}>%</T>
          </View>
          <T style={{ color: color.muted, fontSize: 12 }}>{b?.full ? 'Penuh' : b?.charging ? 'Mengisi' : 'Tidak mengecas'}</T>
        </View>
        <BatteryChart history={data?.history ?? []} now={data?.at ?? Date.now()} />
      </View>

      <Rule />

      <View style={{ flexDirection: 'row', gap: space.xl, flexWrap: 'wrap' }}>
        <View style={{ flex: 1, minWidth: 160, gap: 4 }}>
          <Label>Suhu</Label>
          <T style={{ fontWeight: '600', fontSize: 20, color: hot ? color.bad : color.text }}>
            {data?.thermal?.skin ?? b?.temp ?? '–'}°C
          </T>
          <T style={{ color: color.muted, fontSize: 12 }}>{hot ? 'Agak panas. Kurangi kualitas mirroring atau lepas casing.' : temp || 'Normal'}</T>
        </View>
        <View style={{ flex: 1.4, minWidth: 200, gap: 6 }}>
          <Label>Memori</Label>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <T style={{ fontWeight: '600', fontSize: 20 }}>{ram ? bytes(ram.total - ram.available, true) : '–'}</T>
            <T style={{ color: color.muted, fontSize: 12 }}>{ram ? `dipakai dari ${bytes(ram.total, true)}` : ''}</T>
          </View>
          {ram ? <Meter value={(ram.total - ram.available) / ram.total} /> : null}
        </View>
      </View>

      <Rule />

      <View style={{ gap: 4 }}>
        <Label>Penyimpanan</Label>
        <Storage storage={data?.storage} />
      </View>

      <Rule />

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Signal bars={data?.wifi?.bars ?? 0} />
        <View style={{ flex: 1 }}>
          <T>{data?.wifi ? `${data.wifi.ssid ?? 'WiFi'}, sinyal ${data.wifi.label}` : 'Tidak tersambung WiFi'}</T>
          {data?.wifi ? (
            <T style={{ color: color.muted, fontSize: 12 }}>
              {[data.wifi.freqMhz && `${data.wifi.freqMhz >= 5000 ? '5' : '2,4'} GHz`, data.wifi.linkMbps && `${data.wifi.linkMbps} Mbit/s`, `${data.wifi.rssi} dBm`].filter(Boolean).join(', ')}
            </T>
          ) : null}
        </View>
      </View>
      <T style={{ color: color.muted, fontSize: 12 }}>Dibaca tiap 15 detik selama halaman ini terbuka.</T>
    </Card>
  );
}

// ---------- Jalur koneksi ----------

/**
 * Komputer di kiri, HP di kanan. WiFi melengkung di atas (putus-putus), kabel di bawah.
 * Jalur yang sedang tersambung berwarna merah; yang tidak, garis pucat.
 */
function Diagram({ usb, wifi, result }) {
  const stroke = (on) => ({ fill: 'none', stroke: on ? color.accent : color.line, strokeWidth: on ? 2.4 : 1.6, strokeLinecap: 'round' });
  const label = (kind) => {
    const r = result?.results?.find((x) => x.kind === kind);
    return r ? `${r.latencyMs} ms, ${r.mbps} Mbit/s` : null;
  };
  const text = (on) => ({ fill: on ? color.text : color.muted, fontSize: 12, fontFamily: sans });
  return (
    <svg viewBox="0 0 360 150" width="100%" style={{ display: 'block', maxWidth: 440, margin: '0 auto' }} role="img"
      aria-label={`Komputer ke HP lewat ${[usb && 'kabel', wifi && 'WiFi'].filter(Boolean).join(' dan ') || 'belum ada jalur'}`}>
      {/* Komputer: layar dan alas, digambar dengan garis */}
      <g style={{ fill: 'none', stroke: color.object, strokeWidth: 2.4, strokeLinejoin: 'round' }}>
        <rect x="18" y="52" width="64" height="42" rx="4" />
        <path d="M10 100 H90 L86 106 H14 Z" />
      </g>
      <text x="50" y="124" textAnchor="middle" style={{ fill: color.muted, fontSize: 12, fontFamily: sans }}>Komputer</text>
      {/* HP */}
      <g style={{ fill: 'none', stroke: color.object, strokeWidth: 2.4 }}>
        <rect x="290" y="40" width="40" height="72" rx="8" />
        <line x1="304" y1="46" x2="316" y2="46" style={{ strokeLinecap: 'round' }} />
      </g>
      <text x="310" y="130" textAnchor="middle" style={{ fill: color.muted, fontSize: 12, fontFamily: sans }}>HP</text>

      {/* WiFi: busur atas, putus-putus seperti gelombang udara */}
      <path d="M86 58 C 140 24, 236 24, 288 52" style={{ ...stroke(wifi), strokeDasharray: '2 6' }} />
      <text x="187" y="14" textAnchor="middle" style={text(wifi)}>WiFi{label('wifi') ? `: ${label('wifi')}` : wifi ? '' : ', tidak aktif'}</text>
      {/* Kabel: sedikit melengkung di bawah, berujung colokan kecil */}
      <path d="M90 103 C 150 136, 236 132, 288 100" style={stroke(usb)} />
      <rect x="284" y="96" width="7" height="6" rx="1.5" style={{ fill: usb ? color.accent : color.line }} />
      <text x="187" y="146" textAnchor="middle" style={text(usb)}>Kabel{label('usb') ? `: ${label('usb')}` : usb ? '' : ', tidak tercolok'}</text>
    </svg>
  );
}

const Fact = ({ k, v }) => (
  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.m, paddingVertical: 8, borderTopWidth: 1, borderColor: color.line }}>
    <T style={{ color: color.muted }}>{k}</T>
    <T style={{ fontVariant: ['tabular-nums'] }}>{v ?? '–'}</T>
  </View>
);

function Connection({ device, settings, setSetting, act }) {
  const info = usePoll(() => link.connection(device.serial), 30_000, [device.serial, device.links.map((l) => l.serial).join()]);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState(null);
  useEffect(() => setResult(null), [device.serial]);
  const usb = device.links.some((l) => l.kind === 'usb' && l.status === 'ready');
  const wifi = device.links.some((l) => l.kind === 'wifi' && l.status === 'ready');
  const test = async () => {
    setTesting(true);
    const r = await act(() => link.testConnection(device.serial));
    if (r) setResult(r);
    setTesting(false);
  };
  const suggest = result?.verdict;
  return (
    <Card style={{ marginBottom: 0 }}>
      <Head title="Koneksi" aside={linksLabel(device.links)} />
      <Diagram usb={usb} wifi={wifi} result={result} />
      <View>
        <Fact k="Perintah dikirim lewat" v={usb ? 'Kabel' : wifi ? 'WiFi' : null} />
        <Fact k="IP HP" v={info?.phoneIp} />
        <Fact k="IP komputer" v={info?.pcIp} />
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, flexWrap: 'wrap' }}>
        <View dataSet={testing ? { scanning: 1 } : undefined}>
          <Button kind="ghost" title={testing ? 'Menguji…' : result ? 'Uji lagi' : 'Uji koneksi'} disabled={testing} onPress={test} />
        </View>
        <T style={{ color: color.muted, fontSize: 12, flex: 1, minWidth: 200 }}>
          {result ? `Diuji ${ago(result.at)}. Jeda perintah dan kecepatan unduh 4 MB dari HP.` : 'Mengukur jeda dan kecepatan tiap jalur, sekitar 5 detik.'}
        </T>
      </View>

      {suggest && (
        <View style={{ padding: space.m, borderRadius: 14, backgroundColor: color.wash, gap: 4 }}>
          <T style={{ fontWeight: '600' }}>{suggest.text}</T>
          {settings?.quality !== suggest.quality ? (
            <View style={{ alignSelf: 'flex-start' }}>
              <TextButton title={`Pakai kualitas ${suggest.quality}`} onPress={() => setSetting('quality', suggest.quality)} />
            </View>
          ) : <T style={{ color: color.muted, fontSize: 12 }}>Kualitas mirroring sudah sesuai.</T>}
        </View>
      )}
    </Card>
  );
}

/** Yang bisa dan belum bisa di mode Tanpa debug, supaya jelas sebelum memilih. */
export const LAN_FEATURES = {
  yes: ['Notifikasi dan balas', 'SMS', 'Panggilan: angkat dan tolak', 'Clipboard teks', 'Kirim file dua arah (sampai 100 MB)', 'Cari HP', 'Pemutar musik', 'Presentasi dan laser', 'Equalizer laptop', 'Lanjut di laptop', 'Mirroring, dengan izin di HP tiap sesi'],
  no: ['Galeri', 'Daftar folder Download', 'Buka dan kelola app', 'Screenshot dan rekam layar', 'Kondisi HP lengkap (suhu, memori, penyimpanan)', 'Clipboard gambar otomatis', 'Mengetik di HP saat mirroring'],
};

/** Untuk HP mode Tanpa debug: daftar fitur yang bisa dipakai dan yang butuh Debug aktif. */
const LanPanel = () => (
  <Card>
    <Head title="Fitur tanpa debug" aside="Isi yang dikirim dienkripsi" />
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.l }}>
      {[['Bisa dipakai', LAN_FEATURES.yes, 'check', color.good], ['Butuh Debug aktif', LAN_FEATURES.no, 'close', color.muted]].map(([title, list, icon, tone]) => (
        <View key={title} style={{ flex: 1, minWidth: 240, gap: 7 }}>
          <T style={{ color: color.muted, fontSize: 12.5 }}>{title}</T>
          {list.map((f) => (
            <View key={f} style={{ flexDirection: 'row', gap: 9, alignItems: 'center' }}>
              <Icon name={icon} size={15} tint={tone} />
              <T style={{ flex: 1, fontSize: 13.5 }}>{f}</T>
            </View>
          ))}
        </View>
      ))}
    </View>
  </Card>
);

/**
 * Perangkat Bluetooth laptop dan HP dengan baterainya. Headset yang dipasangkan ke laptop bisa disambungkan
 * atau dilepas, jadi bisa berpindah antara HP dan laptop.
 */
export function BluetoothPanel({ serial, act }) {
  const [round, setRound] = useState(0); // naik setelah menyambungkan atau melepas, supaya daftar langsung dibaca ulang
  const [busy, setBusy] = useState(null);
  const data = usePoll(() => link.bluetooth(serial), 30_000, [serial, round]);
  if (!data?.supported) return null; // belum terbaca, atau Bluetooth/bluetoothctl tidak ada
  const toggle = async (d) => {
    setBusy(d.mac);
    await act(() => link.bluetoothSet(d.mac, !d.connected), `${d.name} ${d.connected ? 'dilepas dari' : 'tersambung ke'} laptop`);
    setBusy(null);
    setRound((n) => n + 1);
  };
  return (
    <Card style={{ gap: 0, marginBottom: 0 }}>
      <Head title="Bluetooth" aside={`Diperbarui ${ago(data.at)}`} />
      {data.devices.length === 0 && <T style={{ color: color.muted, marginTop: 8 }}>Belum ada perangkat Bluetooth yang dipasangkan.</T>}
      {data.devices.map((d, i) => (
        <Row key={d.mac} first={i === 0} icon={d.audio ? 'music' : 'bluetooth'} title={d.name}
          hint={[d.type, d.connected && 'di laptop', d.onPhone && 'di HP', !d.connected && !d.onPhone && 'tidak tersambung'].filter(Boolean).join(', ')}>
          {d.battery != null && (
            <View style={{ width: 64, gap: 4 }}>
              <T style={{ textAlign: 'right', fontWeight: '600', fontSize: 13, color: d.battery <= 20 ? color.bad : color.text }}>{d.battery}%</T>
              <Meter value={d.battery / 100} tone={d.battery <= 20 ? color.bad : undefined} />
            </View>
          )}
          {d.audio && d.paired && (
            <Button kind="ghost" title={busy === d.mac ? 'Sebentar…' : d.connected ? 'Lepas' : 'Sambungkan'} disabled={busy !== null} onPress={() => toggle(d)} />
          )}
        </Row>
      ))}
      {!data.phonePermission && <T style={{ color: color.muted, fontSize: 12, marginTop: space.s }}>Izinkan Bluetooth di app oneLink HP (tab Atur, Izin) untuk melihat perangkat yang tersambung ke HP.</T>}
    </Card>
  );
}

export default function ConnectPanels({ device, settings, setSetting, act }) {
  if (isLanDevice(device)) return <LanPanel />;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))', gap: space.m, alignItems: 'start', marginBottom: space.m }}>
      <Health device={device} />
      <Connection device={device} settings={settings} setSetting={setSetting} act={act} />
    </div>
  );
}
