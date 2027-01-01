// Pintasan, tiga bagian: pengaturan otomatis, equalizer laptop, dan alat yang dijalankan bersama HP.
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Chips, Head, Row, Segmented, Switch, T, TextButton, Title, color, space, useBreakpoint } from '../ui.jsx';
import { Locked } from './Screen.jsx';
import { linksLabel } from '../devices.js';

const link = window.oneLink;
const linux = navigator.userAgent.includes('Linux');
const win = navigator.userAgent.includes('Windows');

// Dua kolom yang turun jadi satu di jendela sempit; kartu satu baris sama tinggi
const twoCols = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))', gap: space.m };

const Hint = ({ children, style }) => <T style={[{ color: color.muted, fontSize: 12.5, lineHeight: 18 }, style]}>{children}</T>;

/** Satu fakta: nama di kiri, isi di kanan. */
const Fact = ({ k, children }) => (
  <View style={{ flexDirection: 'row', gap: 12 }}>
    <T style={{ width: 84, fontSize: 12.5, lineHeight: 18, color: color.muted }}>{k}</T>
    <T style={{ flex: 1, fontSize: 12.5, lineHeight: 18 }}>{children}</T>
  </View>
);

/** Kartu alat: judul, isi, dan tombol yang selalu rata di bawah. */
const Tool = ({ title, aside, children, actions }) => (
  <Card style={{ height: '100%', marginBottom: 0, gap: 10 }}>
    <Head title={title} aside={aside} />
    {children}
    {actions ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 'auto', paddingTop: 4 }}>{actions}</View> : null}
  </Card>
);

/** Gambar slide dengan titik laser. */
const SlideArt = () => (
  <svg viewBox="0 0 220 132" width="220" aria-hidden="true" style={{ display: 'block', flex: 'none' }}>
    <rect x="2" y="2" width="216" height="122" rx="12" style={{ fill: color.card, stroke: color.object, strokeWidth: 3 }} />
    <rect x="22" y="24" width="74" height="9" rx="4.5" style={{ fill: color.accent }} />
    {[[44, 84], [58, 70], [72, 78]].map(([y, w]) => <rect key={y} x="22" y={y} width={w} height="6" rx="3" style={{ fill: color.object, opacity: 0.35 }} />)}
    {[[132, 30], [152, 50], [172, 40]].map(([x, h]) => <rect key={x} x={x} y={98 - h} width="13" height={h} rx="4" style={{ fill: color.accent, opacity: 0.25 }} />)}
    <circle cx="158" cy="42" r="11" style={{ fill: '#FF3B30', opacity: 0.2 }} />
    <circle cx="158" cy="42" r="5.5" style={{ fill: '#FF3B30' }} />
  </svg>
);

const hz = (f) => (f >= 1000 ? `${f / 1000}k` : String(f));

/**
 * Equalizer suara laptop: preset, pita, nyala atau mati. Bisa juga diatur dari app oneLink di HP; perubahan dari HP
 * tampil di sini lewat peristiwa 'eq'. Jumlah pita mengikuti pemiliknya: lima di OneDesk, tujuh di sistem lain.
 */
function EqCard({ act }) {
  const [eq, setEq] = useState(null);
  const [gains, setGains] = useState(null);
  const timer = useRef(null);
  useEffect(() => {
    link.getEq?.().then((e) => { setEq(e); setGains(e.gains); }).catch(() => {});
    return link.on('eq', (e) => { setEq(e); setGains(e.gains); });
  }, []);
  if (!eq) return null;
  const change = (patch) => act(() => link.setEq(patch), (e) => e.error);
  const slide = (i, v) => {
    const next = gains.map((g, k) => (k === i ? v : g));
    setGains(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => change({ gains: next }), 160);
  };
  const off = !eq.ready;
  const zero = 50;
  return (
    <Card>
      <Head title="Suara laptop" aside={<Switch label="Equalizer" value={eq.ready && eq.enabled} disabled={off} onChange={(v) => change({ enabled: v })} />} />
      <Hint>{off ? eq.hint : `${eq.backend ? `Lewat ${eq.backend}. ` : ''}Bisa juga diatur dari HP: Remote, lalu Equalizer.`}</Hint>
      <View style={{ gap: 18, opacity: off ? 0.45 : 1, pointerEvents: off ? 'none' : 'auto' }}>
        <Chips options={[...eq.presets.map((p) => [p.id, p.label]), ...(eq.preset === 'custom' ? [['custom', 'Sendiri']] : [])]}
          value={eq.enabled ? eq.preset : null} onChange={(id) => id !== 'custom' && change({ preset: id })} />
        <div style={{ display: 'flex', justifyContent: 'space-around', maxWidth: 560, width: '100%', alignSelf: 'center' }}>
          {eq.bands.map((f, i) => {
            const at = zero + (gains[i] / eq.limit) * zero;
            return (
              <View key={f} style={{ alignItems: 'center', gap: 8 }}>
                <T style={{ fontSize: 12.5, lineHeight: 16, minWidth: 34, textAlign: 'center', fontVariant: ['tabular-nums'], color: gains[i] ? color.text : color.muted }}>{gains[i] > 0 ? '+' : ''}{gains[i]}</T>
                <input type="range" className="eq-band" min={-eq.limit} max={eq.limit} step={0.5} value={gains[i]} disabled={off}
                  style={{ '--from': `${Math.min(zero, at)}%`, '--to': `${Math.max(zero, at)}%` }}
                  aria-label={`${hz(f)} Hz`} onChange={(e) => slide(i, Number(e.target.value))} />
                <T style={{ fontSize: 12.5, lineHeight: 16, color: color.muted }}>{hz(f)}</T>
              </View>
            );
          })}
        </div>
      </View>
    </Card>
  );
}

const TABS = [['auto', 'Otomatis'], ['sound', 'Suara'], ['tools', 'Alat HP']];
const BATTERY_LOW = [10, 15, 20, 30];
const BATTERY_FULL = [80, 90, 100];

/** Perintah yang perlu dijalankan di terminal: huruf rata, bisa dipilih untuk disalin. */
const Cmd = ({ children }) => (
  <View style={{ backgroundColor: color.tile, borderRadius: 12, paddingVertical: 9, paddingHorizontal: 12 }}>
    <T selectable style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12, lineHeight: 18, userSelect: 'text' }}>{children}</T>
  </View>
);

/** Pilihan persen di bawah baris peringatan baterai. */
const Limit = ({ label, list, value, onChange }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
    <T style={{ color: color.muted, fontSize: 12.5 }}>{label}</T>
    <Segmented label={label} options={list.map((n) => [String(n), `${n}%`])} value={String(value)} onChange={(v) => onChange(Number(v))} />
  </View>
);

/**
 * Sakelar otomatis, dikelompokkan menurut kegunaannya. Yang menyangkut keamanan mati secara bawaan.
 * `input` datang dari featureState: alat yang dipakai untuk menggerakkan penunjuk, dan HP yang sedang memakainya.
 */
function Automatic({ settings, setSetting, input }) {
  const battery = settings.batteryAlerts ?? { enabled: true, low: 20, full: 100 };
  const setBattery = (patch) => setSetting('batteryAlerts', { ...battery, ...patch });
  const row = (icon, title, hint, key, value, extra = {}) => (
    <Row key={key} icon={icon} title={title} hint={hint} first={extra.first} below={extra.below}>
      <Switch label={title} value={value} disabled={extra.disabled} onChange={extra.onChange ?? ((v) => setSetting(key, v))} />
    </Row>
  );
  const touch = input.error ?? (!input.tool ? 'Belum didukung di sistem ini; tersedia untuk Linux dan Windows.'
    : input.phone ? `Sedang dipakai ${input.phone}.`
      : 'HP bisa menggerakkan penunjuk dan mengetik di laptop ini. Di app HP: Remote, lalu Touchpad.');
  const group = (title, rows) => (
    <Card style={{ gap: 0, paddingTop: 14, paddingBottom: 4, marginBottom: 0 }}>
      <Head title={title} />
      {rows}
    </Card>
  );
  const column = { display: 'flex', flexDirection: 'column', gap: space.m, minWidth: 0 };
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))', gap: space.m, alignItems: 'start' }}>
      <div style={column}>
        {group('Keamanan', <>
      {row('lock', 'Kunci otomatis', linux ? 'Laptop terkunci 30 detik setelah HP menjauh, kecuali laptopnya masih dipakai.' : 'Hanya tersedia di Linux.', 'autolock', linux && settings.autolock, { first: true, disabled: !linux })}
      {linux && settings.autolock && row('user', 'Buka kunci saat HP kembali',
        'Hanya kunci yang dibuat Olyzano Link. Jika wajahmu terdaftar di Olyzano Desk, laptop baru terbuka setelah wajahmu juga terlihat. Tanpa itu, siapa pun yang membawa HP ini bisa membukanya.', 'autounlock', settings.autounlock)}
      {row('text', 'Salin kode OTP', 'Dari notifikasi HP ke clipboard, lalu dihapus setelah 30 detik. Tidak berjalan saat laptop terkunci.', 'otpAuto', settings.otpAuto)}
      {row('power', 'Tidurkan dan matikan dari HP', 'HP selalu meminta konfirmasi dulu. Musik, volume dan kunci layar tetap bisa tanpa izin ini.', 'phonePower', settings.phonePower)}
        </>)}
        {group('Kendali dan kabar', <>
      {row('touch', 'Touchpad dari HP', touch, 'phoneInput', settings.phoneInput, { first: true, disabled: !input.tool })}
      {row('battery', 'Kabar baterai HP', 'Notifikasi di laptop saat baterai HP hampir habis atau sudah penuh.', 'battery', battery.enabled, {
        onChange: (v) => setBattery({ enabled: v }),
        below: battery.enabled ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 24, rowGap: 10, paddingLeft: 54 }}>
            <Limit label="Hampir habis" list={BATTERY_LOW} value={battery.low} onChange={(low) => setBattery({ low })} />
            <Limit label="Penuh" list={BATTERY_FULL} value={battery.full} onChange={(full) => setBattery({ full })} />
          </View>
        ) : null,
      })}
        </>)}
      </div>
      <div style={column}>
        {group('Telepon dan media', <>
      {row('pause', 'Jeda musik saat ada telepon', 'Musik dan video di laptop berhenti saat HP berdering, lalu lanjut setelah telepon selesai.', 'callPause', settings.callPause !== false, { first: true })}
      {linux && row('play', 'Lanjutkan video di HP', 'Video yang dibuka di browser laptop ditawarkan di HP tanpa bunyi. Butuh ekstensi browser Plasma Integration dari KDE.', 'handoff', settings.handoff !== false)}
      {linux && row('volume', 'Pindahkan headset ke HP saat ada telepon', 'Laptop melepas Buds saat HP berdering, lalu HP menyambungnya sendiri. Musik ikut dijeda. Coba dulu dengan satu panggilan, karena cepatnya tergantung headset dan HP.', 'budsMove', settings.budsMove)}
      {linux && settings.budsMove && row('monitor', 'Kembali ke laptop setelah selesai', 'Laptop menyambungkan headsetnya lagi setelah telepon ditutup.', 'budsBack', settings.budsBack !== false)}
      {linux && settings.budsMove && row('mic', 'Jangan pindah saat rapat', 'Selama app lain memakai mikrofon laptop, misalnya Discord.', 'budsMeeting', settings.budsMeeting !== false)}
        </>)}
      </div>
    </div>
  );
}

/** Mikrofon dan webcam HP, dan folder screenshot. Keadaannya dari proses utama (featureState). */
function PhoneTools({ f, act }) {
  const mic = f?.mic ?? {};
  const cam = f?.cam ?? {};
  const shot = f?.shots?.last;
  return (
    <>
      <Tool title="Mikrofon dan webcam HP" aside={mic.phone && cam.phone ? 'Keduanya aktif' : mic.phone ? 'Mikrofon aktif' : cam.phone ? 'Webcam aktif' : 'Tidak dipakai'}
        actions={cam.phone && <Button kind="ghost" title="Tampilkan jendela kamera" onPress={() => act(() => link.showCamera())} />}>
        <Hint>Nyalakan dari app HP: Remote, lalu Mikrofon atau Webcam.</Hint>
        <Fact k="Mikrofon">
          {mic.error ? mic.error
            : mic.phone ? (mic.ready ? `Pilih "${mic.device}" sebagai mikrofon di Zoom atau Meet.` : 'Menyiapkan mikrofon virtual…')
              : win ? 'Butuh VB-Audio Virtual Cable. Di Zoom atau Meet pilih mikrofon "CABLE Output".'
                : linux ? 'Muncul sebagai mikrofon "Olyzano-Link-Mikrofon-HP".' : 'Baru untuk Linux dan Windows.'}
        </Fact>
        <Fact k="Webcam">
          {cam.error ? cam.error
            : cam.virtual ? `Kamera virtual ${cam.virtual} aktif. Pilih "Olyzano Link" di Zoom atau Meet.`
              : linux ? 'Tampil di jendela Kamera HP. Supaya muncul di Zoom atau Meet, pasang v4l2loopback dan ffmpeg sekali:'
                : 'Tampil di jendela Kamera HP. Untuk Zoom atau Meet, tangkap jendela itu dengan OBS lalu Start Virtual Camera.'}
        </Fact>
        {linux && !cam.virtual && cam.setup && <Cmd>{cam.setup}</Cmd>}
      </Tool>
      <Tool title="Screenshot dari HP" actions={<Button kind="ghost" title="Buka folder" onPress={() => act(() => link.openShots())} />}>
        <Hint>Screenshot di HP langsung masuk ke clipboard laptop. Nyalakan di app HP: Atur, Screenshot otomatis.</Hint>
        <Fact k="Folder">{f?.shots?.dir ?? 'Gambar/Olyzano Link Screenshot'}, terhapus otomatis setelah 24 jam</Fact>
        {shot && <Fact k="Terakhir">{shot.name}, dari {shot.from}</Fact>}
      </Tool>
    </>
  );
}

export default function Shortcuts({ device, act, settings = {}, setSetting }) {
  const { narrow } = useBreakpoint();
  const [hot, setHot] = useState(null);
  const [tab, setTab] = useState('auto');
  const [f, setF] = useState(null);
  useEffect(() => {
    link.featureState?.().then(setF).catch(() => {});
    return link.on?.('features', setF);
  }, []);
  if (!device) return (<View><Title hint="Hal yang berjalan sendiri antara HP dan laptop.">Pintasan</Title><Locked /></View>);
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

  const hotOn = hot && hot.mode !== 'off' && hot.mode !== 'manual';

  return (
    <View>
      <Title hint="Hal yang berjalan sendiri antara HP dan laptop.">Pintasan</Title>
      <View style={{ marginBottom: space.m }}>
        <Segmented label="Bagian Pintasan" options={TABS} value={tab} onChange={setTab} />
      </View>

      {tab === 'auto' && <Automatic settings={settings} setSetting={setSetting} input={f?.input ?? {}} />}
      {tab === 'sound' && <EqCard act={act} />}
      {tab === 'tools' && (
        <>
          <View dataSet={{ item: 1 }} style={{ flexDirection: 'row', flexWrap: narrow ? 'wrap' : 'nowrap', alignItems: 'center', gap: 30, padding: 26, borderRadius: 22, backgroundColor: color.wash, marginBottom: space.m }}>
            <SlideArt />
            <View style={{ flex: 1, minWidth: 260, gap: 3 }}>
              <T style={{ fontSize: 21, lineHeight: 28, fontWeight: '600', letterSpacing: -0.3 }}>Mode presentasi</T>
              <T style={{ color: color.muted, fontSize: 13 }}>HP menjadi pengganti slide dan laser. Di app HP: Remote, lalu Mode presentasi.</T>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 13 }}>
                <Button kind="ghost" title="Coba sebelumnya" onPress={() => act(() => link.pressKey('prev'))} />
                <Button title="Coba berikutnya" onPress={() => act(() => link.pressKey('next'))} />
              </View>
            </View>
          </View>

          <div style={twoCols}>
            <Tool title="Hotspot HP" aside={hotOn ? (hot.mode === 'usb' ? 'USB tethering' : 'Menyala') : 'Mati'} actions={(
              <>
                {usb && <Button title="USB tethering" onPress={() => startHotspot('usb')} />}
                <Button kind={usb ? 'ghost' : 'primary'} title="Nyalakan hotspot" onPress={() => startHotspot('wifi')} />
                <TextButton title="Matikan" onPress={() => startHotspot('off')} />
              </>
            )}>
              <Hint>Laptop memakai internet HP. Lewat kabel, USB tethering paling cepat dan tidak memutus WiFi HP.</Hint>
              {hot?.mode === 'manual' && <Hint>Nyalakan hotspot di HP dengan nama {hot.ssid} dan sandi {hot.pass}, supaya laptop bisa tersambung otomatis berikutnya.</Hint>}
              {!usb && <Hint>Sekarang tersambung lewat {linksLabel(device.links ?? [])}. Hotspot bisa memutus WiFi HP, jadi colok kabel supaya Olyzano Link tetap tersambung.</Hint>}
            </Tool>
            <PhoneTools f={f} act={act} />
            <Tool title="Lanjut di laptop">
              <Hint>Video YouTube atau artikel di HP langsung terbuka di browser laptop, dan video lanjut dari detik yang sama.</Hint>
              <Fact k="Caranya">Di HP tekan Bagikan, lalu Buka di laptop</Fact>
            </Tool>
            <Tool title="Panggilan">
              <Fact k="Angkat">Lewat jendela panggilan di laptop. Izinkan dulu di app HP: Atur, Angkat panggilan.</Fact>
              <Fact k="Suara">Suara penelepon keluar di laptop. Bicara tetap lewat mikrofon HP, karena Android tidak mengizinkan suara dari luar masuk ke panggilan.</Fact>
              <Fact k="Tolak">Tolak, bisukan dan akhiri lewat tombol keras HP. Di beberapa HP tombol Tolak bisa tidak berlaku.</Fact>
            </Tool>
          </div>
        </>
      )}
    </View>
  );
}
