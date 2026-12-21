// Kolom kanan halaman Sambung: kondisi HP dan jalur koneksi.
// Bahasa visualnya mengikuti oneLink: kertas, garis tipis, judul serif, label kanji, satu aksen merah.
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { T, TextButton, color, radius, sans, serif, space } from '../ui.jsx';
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

/** Kepala bagian: kanji kecil merah, judul serif, keterangan di kanan. */
const Head = ({ kanji, title, aside }) => (
  <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.m, marginBottom: space.m }}>
    <View style={{ flex: 1 }}>
      <T style={{ color: color.torii, fontFamily: serif, fontSize: 12, letterSpacing: 4 }}>{kanji}</T>
      <T style={{ fontFamily: serif, fontSize: 22, lineHeight: 30 }}>{title}</T>
    </View>
    {aside ? <T style={{ color: color.mist, fontSize: 12, paddingBottom: 4 }}>{aside}</T> : null}
  </View>
);

const Rule = () => <View style={{ height: 1, backgroundColor: color.line, marginVertical: space.m }} />;

/** Label kecil berhuruf kapital renggang, untuk baris fakta. */
const Label = ({ children }) => (
  <T style={{ color: color.mist, fontSize: 11, letterSpacing: 1.4, textTransform: 'uppercase' }}>{children}</T>
);

// ---------- Kondisi HP ----------

function BatteryChart({ history, now }) {
  const w = 300;
  const h = 80;
  const p = batteryPath(history, { w, h, now, hours: 6, pad: 3 });
  const thin = { vectorEffect: 'non-scaling-stroke' };
  const tick = { color: color.mist, fontSize: 11 };
  return (
    <View style={{ flex: 1, minWidth: 220, maxWidth: 560 }}>
      <View style={{ height: h, position: 'relative' }}>
        {/* Lebar mengikuti kolom, tinggi tetap: garis tidak ikut menebal saat jendela melebar */}
        <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" width="100%" height={h} style={{ display: 'block', overflow: 'visible' }}
          aria-label="Grafik baterai enam jam terakhir">
          <line x1="0" x2={w} y1={h / 2} y2={h / 2} style={{ ...thin, stroke: color.line, strokeDasharray: '1 5' }} />
          <line x1="0" x2={w} y1={h} y2={h} style={{ ...thin, stroke: color.line }} />
          {p && <path d={p.area} style={{ fill: color.torii, opacity: 0.07 }} />}
          {p && <path d={p.line} style={{ ...thin, fill: 'none', stroke: color.torii, strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }} />}
        </svg>
        {p && (
          <View style={{ position: 'absolute', left: `${(p.last.x / w) * 100}%`, top: p.last.y, width: 9, height: 9, marginLeft: -4.5, marginTop: -4.5,
            borderRadius: 5, borderWidth: 1.6, borderColor: color.torii, backgroundColor: color.paper }} />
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

/** Garis isi setipis 4 px: dipakai RAM. */
const Meter = ({ value, tone = color.ai }) => (
  <View style={{ height: 4, borderRadius: 2, backgroundColor: color.line, overflow: 'hidden' }}>
    <View style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`, height: '100%', backgroundColor: tone }} />
  </View>
);

const STORAGE = [
  ['photos', 'Foto', color.torii],
  ['videos', 'Video', color.ai],
  ['apps', 'App', color.matcha],
  ['downloads', 'Unduhan', color.mist],
  ['audio', 'Audio', color.mist],
  ['other', 'Sistem dan lain', color.sumi],
];

function Storage({ storage }) {
  if (!storage) return <T style={{ color: color.mist }}>Membaca penyimpanan…</T>;
  const used = storage.total - storage.available;
  const parts = STORAGE.filter(([k]) => storage.parts[k] > storage.total * 0.004);
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
        <T style={{ fontFamily: serif, fontSize: 20 }}>{bytes(used)}</T>
        <T style={{ color: color.mist }}>terpakai dari {bytes(storage.total)} · sisa {bytes(storage.available)}</T>
      </View>
      <View style={{ flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: color.line, gap: 2 }}>
        {parts.map(([k, , c]) => (
          <View key={k} style={{ width: `${(storage.parts[k] / storage.total) * 100}%`, backgroundColor: c, opacity: k === 'other' ? 0.35 : 0.9 }} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, rowGap: 4 }}>
        {parts.map(([k, label, c]) => (
          <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 7, height: 7, borderRadius: 1, backgroundColor: c, opacity: k === 'other' ? 0.35 : 0.9 }} />
            <T style={{ fontSize: 12 }}>{label}</T>
            <T style={{ fontSize: 12, color: color.mist }}>{bytes(storage.parts[k])}</T>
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
        style={{ fill: i < bars ? color.sumi : color.line }} />
    ))}
  </svg>
);

function Health({ device }) {
  const data = usePoll(() => link.health(device.serial), 15_000, [device.serial]);
  const b = data?.battery ?? device.battery;
  const temp = [b?.temp != null && `baterai ${b.temp}°`, data?.thermal?.cpu != null && `prosesor ${data.thermal.cpu}°`].filter(Boolean).join(' · ');
  const hot = Math.max(b?.temp ?? 0, data?.thermal?.skin ?? 0) >= 42;
  const ram = data?.ram;
  return (
    <View>
      <Head kanji="容態" title="Kondisi HP" aside={data ? `diperbarui ${ago(data.at)}` : 'membaca…'} />

      {/* Baterai: angka besar di kiri, garis enam jam di kanan */}
      <View style={{ flexDirection: 'row', gap: space.l, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <View style={{ minWidth: 120 }}>
          <Label>Baterai</Label>
          <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
            <T style={{ fontFamily: serif, fontSize: 56, lineHeight: 64 }}>{b?.level ?? '–'}</T>
            <T style={{ fontFamily: serif, fontSize: 20, color: color.mist }}>%</T>
          </View>
          <T style={{ color: color.mist, fontSize: 12 }}>{b?.full ? 'Penuh' : b?.charging ? 'Mengecas' : 'Tidak mengecas'}</T>
        </View>
        <BatteryChart history={data?.history ?? []} now={data?.at ?? Date.now()} />
      </View>

      <Rule />

      <View style={{ flexDirection: 'row', gap: space.xl, flexWrap: 'wrap' }}>
        <View style={{ flex: 1, minWidth: 160, gap: 4 }}>
          <Label>Suhu</Label>
          <T style={{ fontFamily: serif, fontSize: 20, color: hot ? color.torii : color.sumi }}>
            {data?.thermal?.skin ?? b?.temp ?? '–'}°C
          </T>
          <T style={{ color: color.mist, fontSize: 12 }}>{hot ? 'Agak panas. Kurangi kualitas mirroring atau lepas casing.' : temp || 'Normal'}</T>
        </View>
        <View style={{ flex: 1.4, minWidth: 200, gap: 6 }}>
          <Label>Memori</Label>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <T style={{ fontFamily: serif, fontSize: 20 }}>{ram ? bytes(ram.total - ram.available, true) : '–'}</T>
            <T style={{ color: color.mist, fontSize: 12 }}>{ram ? `dipakai dari ${bytes(ram.total, true)}` : ''}</T>
          </View>
          {ram ? <Meter value={(ram.total - ram.available) / ram.total} /> : null}
        </View>
      </View>

      <Rule />

      <Label>Penyimpanan</Label>
      <View style={{ height: 6 }} />
      <Storage storage={data?.storage} />

      <Rule />

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Signal bars={data?.wifi?.bars ?? 0} />
        <View style={{ flex: 1 }}>
          <T>{data?.wifi ? `${data.wifi.ssid ?? 'WiFi'} · sinyal ${data.wifi.label}` : 'Tidak tersambung WiFi'}</T>
          {data?.wifi ? (
            <T style={{ color: color.mist, fontSize: 12 }}>
              {[data.wifi.freqMhz && `${data.wifi.freqMhz >= 5000 ? '5' : '2,4'} GHz`, data.wifi.linkMbps && `${data.wifi.linkMbps} Mbit/s`, `${data.wifi.rssi} dBm`].filter(Boolean).join(' · ')}
            </T>
          ) : null}
        </View>
      </View>
      <T style={{ color: color.mist, fontSize: 11, marginTop: space.m }}>
        Dibaca tiap 15 detik hanya saat halaman ini terbuka. Kategori penyimpanan dihitung Android secara berkala.
      </T>
    </View>
  );
}

// ---------- Jalur koneksi ----------

/**
 * Komputer di kiri, HP di kanan. WiFi melengkung di atas (putus-putus), kabel di bawah.
 * Jalur yang sedang tersambung berwarna merah; yang tidak, garis pucat.
 */
function Diagram({ usb, wifi, result }) {
  const stroke = (on) => ({ fill: 'none', stroke: on ? color.torii : color.line, strokeWidth: on ? 1.8 : 1.2, strokeLinecap: 'round' });
  const label = (kind) => {
    const r = result?.results?.find((x) => x.kind === kind);
    return r ? `${r.latencyMs} ms · ${r.mbps} Mbit/s` : null;
  };
  const text = (on) => ({ fill: on ? color.sumi : color.mist, fontSize: 11, fontFamily: sans });
  return (
    <svg viewBox="0 0 360 150" width="100%" style={{ display: 'block', maxWidth: 440, margin: '0 auto' }} role="img"
      aria-label={`Komputer ke HP lewat ${[usb && 'kabel', wifi && 'WiFi'].filter(Boolean).join(' dan ') || 'belum ada jalur'}`}>
      {/* Komputer: layar dan alas, digambar dengan garis */}
      <g style={{ fill: 'none', stroke: color.sumi, strokeWidth: 1.4, strokeLinejoin: 'round' }}>
        <rect x="18" y="52" width="64" height="42" rx="4" />
        <path d="M10 100 H90 L86 106 H14 Z" />
      </g>
      <text x="50" y="124" textAnchor="middle" style={{ fill: color.mist, fontSize: 11, fontFamily: sans }}>Komputer</text>
      {/* HP */}
      <g style={{ fill: 'none', stroke: color.sumi, strokeWidth: 1.4 }}>
        <rect x="290" y="40" width="40" height="72" rx="8" />
        <line x1="304" y1="46" x2="316" y2="46" style={{ strokeLinecap: 'round' }} />
      </g>
      <text x="310" y="130" textAnchor="middle" style={{ fill: color.mist, fontSize: 11, fontFamily: sans }}>HP</text>

      {/* WiFi: busur atas, putus-putus seperti gelombang udara */}
      <path d="M86 58 C 140 24, 236 24, 288 52" style={{ ...stroke(wifi), strokeDasharray: '2 6' }} />
      <text x="187" y="14" textAnchor="middle" style={text(wifi)}>WiFi{label('wifi') ? ` · ${label('wifi')}` : wifi ? '' : ' · tidak aktif'}</text>
      {/* Kabel: sedikit melengkung di bawah, berujung colokan kecil */}
      <path d="M90 103 C 150 136, 236 132, 288 100" style={stroke(usb)} />
      <rect x="284" y="96" width="7" height="6" rx="1.5" style={{ fill: usb ? color.torii : color.line }} />
      <text x="187" y="146" textAnchor="middle" style={text(usb)}>Kabel{label('usb') ? ` · ${label('usb')}` : usb ? '' : ' · tidak tercolok'}</text>
    </svg>
  );
}

const Fact = ({ k, v }) => (
  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.m, paddingVertical: 6, borderBottomWidth: 1, borderColor: color.line }}>
    <T style={{ color: color.mist }}>{k}</T>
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
    <View>
      <Head kanji="回線" title="Koneksi" aside={linksLabel(device.links)} />
      <Diagram usb={usb} wifi={wifi} result={result} />
      <View style={{ marginTop: space.s }}>
        <Fact k="Perintah dikirim lewat" v={usb ? 'Kabel' : wifi ? 'WiFi' : null} />
        <Fact k="IP HP" v={info?.phoneIp} />
        <Fact k="IP komputer" v={info?.pcIp} />
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, marginTop: space.m, flexWrap: 'wrap' }}>
        <View dataSet={testing ? { scanning: 1 } : undefined}>
          <TextButton title={testing ? 'Menguji…' : result ? 'Uji lagi' : 'Uji koneksi'} disabled={testing} onPress={test} />
        </View>
        <T style={{ color: color.mist, fontSize: 12, flex: 1, minWidth: 200 }}>
          {result ? `Diuji ${ago(result.at)}. Jeda perintah dan kecepatan unduh 4 MB dari HP.` : 'Mengukur jeda dan kecepatan tiap jalur, sekitar 5 detik.'}
        </T>
      </View>

      {suggest && (
        <View style={{ marginTop: space.m, paddingLeft: space.m, borderLeftWidth: 2, borderColor: color.torii, gap: 4 }}>
          <T style={{ fontFamily: serif, fontSize: 16 }}>{suggest.text}</T>
          {settings?.quality !== suggest.quality ? (
            <View style={{ alignSelf: 'flex-start' }}>
              <TextButton title={`Pakai kualitas ${suggest.quality}`} onPress={() => setSetting('quality', suggest.quality)} />
            </View>
          ) : <T style={{ color: color.mist, fontSize: 12 }}>Kualitas mirroring sudah sesuai.</T>}
        </View>
      )}
    </View>
  );
}

/** Kolom kanan: dua lembar kertas dengan jeda, bukan deretan kotak angka. */
/** Yang bisa dan belum bisa di mode Tanpa debug, supaya jelas sebelum memilih. */
export const LAN_FEATURES = {
  yes: ['Notifikasi dan balas', 'SMS', 'Panggilan: angkat dan tolak', 'Clipboard teks', 'Kirim file dua arah (sampai 100 MB)', 'Cari HP', 'Pemutar musik', 'Presentasi dan laser', 'Equalizer laptop', 'Lanjut di laptop', 'Mirroring, dengan izin di HP tiap sesi'],
  no: ['Galeri', 'Daftar folder Download', 'Buka dan kelola app', 'Screenshot dan rekam layar', 'Kondisi HP lengkap (suhu, memori, penyimpanan)', 'Clipboard gambar otomatis', 'Mengetik di HP saat mirroring'],
};

/** Panel kanan untuk HP mode Tanpa debug: baterai dari app HP dan daftar fitur. */
function LanPanel({ device }) {
  const b = device.battery;
  return (
    <View style={{ gap: space.m }}>
      <Head kanji="無線" title="Tanpa debug" aside="WiFi, terenkripsi" />
      <T style={{ color: color.mist }}>
        {device.model} tersambung lewat WiFi biasa, tanpa USB debugging. Isi yang dikirim dienkripsi dengan kunci dari pencocokan kode.
        {b ? ` Baterai ${b.level}%${b.charging ? ', mengecas' : ''}.` : ''}
      </T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.l }}>
        {[['Bisa', LAN_FEATURES.yes, color.matcha], ['Butuh Debug aktif', LAN_FEATURES.no, color.mist]].map(([title, list, tone]) => (
          <View key={title} style={{ flex: 1, minWidth: 220, gap: 6 }}>
            <T style={{ fontSize: 11, fontWeight: '700', letterSpacing: 1.6, textTransform: 'uppercase', color: tone }}>{title}</T>
            {list.map((f) => (
              <View key={f} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: tone }} />
                <T style={{ fontSize: 13.5 }}>{f}</T>
              </View>
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

/** Perangkat Bluetooth laptop yang sedang tersambung, dengan baterainya jika perangkat melaporkan. */
export function BluetoothPanel() {
  const data = usePoll(() => link.bluetooth(), 30_000, []);
  if (!data?.supported) return null; // belum terbaca, atau Bluetooth/bluetoothctl tidak ada
  return (
    <View dataSet={{ item: 1 }} style={sheet}>
      <Head kanji="無線" title="Bluetooth" aside={`diperbarui ${ago(data.at)}`} />
      {data.devices.length === 0 && <T style={{ color: color.mist }}>Belum ada perangkat Bluetooth yang tersambung ke laptop ini.</T>}
      {data.devices.map((d, i) => (
        <View key={d.mac}>
          {i > 0 && <Rule />}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <T numberOfLines={1}>{d.name}</T>
              <T style={{ color: color.mist, fontSize: 12 }}>{d.type}</T>
            </View>
            {d.battery == null ? (
              <T style={{ color: color.mist, fontSize: 12 }}>Baterai tidak dilaporkan</T>
            ) : (
              <View style={{ width: 150, gap: 4 }}>
                <T style={{ textAlign: 'right', fontFamily: serif, fontSize: 18, color: d.battery <= 20 ? color.torii : color.sumi }}>{d.battery}%</T>
                <Meter value={d.battery / 100} tone={d.battery <= 20 ? color.torii : undefined} />
              </View>
            )}
          </View>
        </View>
      ))}
    </View>
  );
}

export default function ConnectPanels({ device, settings, setSetting, act }) {
  if (isLanDevice(device)) return <View dataSet={{ item: 1 }} style={sheet}><LanPanel device={device} /></View>;
  return (
    <View style={{ gap: space.m }}>
      <View dataSet={{ item: 1 }} style={sheet}><Health device={device} /></View>
      <View dataSet={{ item: 1 }} style={sheet}><Connection device={device} settings={settings} setSetting={setSetting} act={act} /></View>
    </View>
  );
}

const sheet = { backgroundColor: color.paper, borderRadius: radius.l, borderWidth: 1, borderColor: color.line, padding: space.l };
