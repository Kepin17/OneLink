// Pintasan: mode presentasi, hotspot, kunci otomatis, OTP otomatis, Lanjut di laptop, dan panggilan.
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Segmented, T, TextButton, Title, color, serif, space } from '../ui.jsx';
import { Locked } from './Screen.jsx';
import { linksLabel } from '../devices.js';

const link = window.oneLink;
const linux = navigator.userAgent.includes('Linux');
const onOff = [['off', 'Mati'], ['on', 'Nyala']];

// Dua kolom sama lebar yang turun jadi satu kolom di jendela sempit; kartu satu baris sama tinggi.
const twoCols = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(max(380px, calc(50% - 12px)), 1fr))', gap: 24, alignItems: 'stretch' };

/** Tanda bagian: kanji merah, label kapital kecil, garis tipis sampai tepi. */
function Mark({ kanji, label }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 36, marginBottom: 16 }}>
      <T style={{ fontFamily: serif, color: color.torii, fontSize: 14, letterSpacing: 4 }}>{kanji}</T>
      <T style={{ color: color.mist, fontSize: 11, fontWeight: '700', letterSpacing: 1.8, textTransform: 'uppercase' }}>{label}</T>
      <View style={{ flex: 1, height: 1, backgroundColor: color.line }} />
    </View>
  );
}

/** Kartu: kertas, garis tipis, judul serif. Mengisi tinggi sel grid supaya satu baris rata. */
function Sheet({ title, aside, children, style, fill = true }) {
  return (
    <View dataSet={{ item: 1 }} style={[{ height: fill ? '100%' : undefined, backgroundColor: color.paper, borderRadius: 14, borderWidth: 1, borderColor: color.line,
      padding: 28, gap: 12 }, style]}>
      {title ? (
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.m }}>
          <T style={{ fontFamily: serif, fontSize: 22, lineHeight: 30 }}>{title}</T>
          {aside}
        </View>
      ) : null}
      {children}
    </View>
  );
}

const Hint = ({ children, style }) => <T style={[{ color: color.mist, fontSize: 13.5, lineHeight: 21 }, style]}>{children}</T>;
const Rule = () => <View style={{ height: 1, backgroundColor: color.line, marginVertical: 6 }} />;

/** Satu pengaturan: judul tebal dan pilihan di kanan, keterangan di bawahnya. */
function Setting({ label, value, onChange, disabled, children }) {
  return (
    <View style={{ gap: 6, opacity: disabled ? 0.5 : 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.m }}>
        <T style={{ fontWeight: '700', fontSize: 14.5 }}>{label}</T>
        <Segmented label={label} options={onOff.map(([v, t]) => [v, t, disabled])} value={value ? 'on' : 'off'} onChange={(v) => onChange(v === 'on')} />
      </View>
      <Hint>{children}</Hint>
    </View>
  );
}

/** Status kecil di kanan judul kartu: warna hanya untuk keadaan. */
const State = ({ on, text }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
    <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: on ? color.matcha : color.line }} />
    <T style={{ fontSize: 11, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase', color: on ? color.matcha : color.mist }}>{text}</T>
  </View>
);

/** Gambar garis slide: bingkai 16:9 dengan tanda sudut, kisi samar, dan titik laser merah. */
function SlideArt() {
  const corner = (pos) => ({ position: 'absolute', width: 18, height: 18, borderColor: 'var(--c-torii)', borderStyle: 'solid', borderWidth: 0, ...pos });
  return (
    <div aria-hidden style={{ position: 'relative', width: '100%', aspectRatio: '16 / 9', background: 'var(--c-washi)', border: '1px solid var(--c-line)', borderRadius: 6, overflow: 'hidden' }}>
      {[1, 2].map((i) => <div key={i} style={{ position: 'absolute', top: 0, bottom: 0, left: `${(i * 100) / 3}%`, width: 1, background: 'var(--c-line)' }} />)}
      <div style={{ position: 'absolute', left: 0, right: 0, top: '50%', height: 1, background: 'var(--c-line)' }} />
      <div style={{ position: 'absolute', left: '12%', top: '18%', width: '34%', height: 6, borderRadius: 3, background: 'var(--c-sumi)', opacity: 0.8 }} />
      <div style={{ position: 'absolute', left: '12%', top: '30%', width: '52%', height: 4, borderRadius: 2, background: 'var(--c-line)' }} />
      <div style={{ position: 'absolute', left: '12%', top: '37%', width: '44%', height: 4, borderRadius: 2, background: 'var(--c-line)' }} />
      <div style={corner({ top: 10, left: 10, borderTopWidth: 1.5, borderLeftWidth: 1.5 })} />
      <div style={corner({ top: 10, right: 10, borderTopWidth: 1.5, borderRightWidth: 1.5 })} />
      <div style={corner({ bottom: 10, left: 10, borderBottomWidth: 1.5, borderLeftWidth: 1.5 })} />
      <div style={corner({ bottom: 10, right: 10, borderBottomWidth: 1.5, borderRightWidth: 1.5 })} />
      <div style={{ position: 'absolute', left: '64%', top: '62%', width: 14, height: 14, marginLeft: -7, marginTop: -7, borderRadius: 7, background: '#FF3B30', boxShadow: '0 0 0 5px rgba(255,59,48,0.18), 0 0 16px 4px rgba(255,59,48,0.55)' }} />
      <div style={{ position: 'absolute', right: 14, bottom: 12, display: 'flex', gap: 6 }}>
        {['‹', '›'].map((k) => <span key={k} style={{ font: '600 13px var(--font-sans, sans-serif)', color: 'var(--c-mist)', border: '1px solid var(--c-line)', borderRadius: 4, padding: '1px 7px', background: 'var(--c-paper)' }}>{k}</span>)}
      </div>
    </div>
  );
}

const hz = (f) => (f >= 1000 ? `${f / 1000}k` : String(f));

/**
 * Equalizer suara laptop: preset, tujuh pita, nyala/mati. Bisa juga diatur dari app oneLink di HP;
 * perubahan dari HP tampil di sini lewat peristiwa 'eq'.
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
  return (
    <Sheet fill={false} title="Equalizer laptop" aside={<State on={eq.ready && eq.enabled} text={!eq.ready ? 'Belum siap' : eq.enabled ? 'Nyala' : 'Mati'} />}>
      <Hint>Atur warna suara speaker atau headset laptop, dari sini atau dari app oneLink di HP (Remote, lalu Equalizer). {eq.backend ? `Lewat ${eq.backend}.` : ''}</Hint>
      {off ? <Hint style={{ color: color.torii }}>{eq.hint}</Hint> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 40, alignItems: 'flex-start', marginTop: 6, opacity: off ? 0.45 : 1 }}>
        <View style={{ gap: 14, minWidth: 260, flex: 1 }}>
          <Setting label="Equalizer" value={eq.enabled} disabled={off} onChange={(v) => change({ enabled: v })}>
            Mati: suara laptop kembali seperti aslinya.
          </Setting>
          <View style={{ gap: 8 }}>
            <T style={{ fontWeight: '700', fontSize: 14.5 }}>Preset</T>
            <Segmented label="Preset equalizer" value={eq.preset}
              options={[...eq.presets.map((p) => [p.id, p.label, off]), ...(eq.preset === 'custom' ? [['custom', 'Sendiri', true]] : [])]}
              onChange={(id) => change({ preset: id })} />
          </View>
        </View>
        <div style={{ display: 'flex', gap: 18, alignItems: 'flex-end', paddingBottom: 4 }}>
          {eq.bands.map((f, i) => (
            <div key={f} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <span style={{ font: '700 11px "Zen Kaku Gothic New", sans-serif', color: gains[i] ? 'var(--c-sumi)' : 'var(--c-mist)', fontVariantNumeric: 'tabular-nums', minWidth: 30, textAlign: 'center' }}>
                {gains[i] > 0 ? '+' : ''}{gains[i]}
              </span>
              <input type="range" className="eq-band" min={-eq.limit} max={eq.limit} step={0.5} value={gains[i]} disabled={off}
                aria-label={`${hz(f)} Hz`} onChange={(e) => slide(i, Number(e.target.value))} />
              <span style={{ font: '400 12px "Shippori Mincho", serif', color: 'var(--c-mist)' }}>{hz(f)}</span>
            </div>
          ))}
        </div>
      </View>
    </Sheet>
  );
}

/** Kolom ringkas berkanji untuk kartu Panggilan. */
const Point = ({ kanji, title, children }) => (
  <View style={{ flex: 1, minWidth: 220, gap: 4 }}>
    <T style={{ fontFamily: serif, color: color.torii, fontSize: 18 }}>{kanji}</T>
    <T style={{ fontWeight: '700', fontSize: 14.5 }}>{title}</T>
    <Hint>{children}</Hint>
  </View>
);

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
      <Title kanji="便利" label="HP dan laptop" hint="Pintasan antara HP dan laptop. Yang menyangkut keamanan mati secara bawaan.">Pintasan</Title>

      {/* Presentasi: satu kartu utama, teks di kiri dan gambar slide di kanan */}
      <Mark kanji="発表" label="Presentasi" />
      <Sheet fill={false} style={{ padding: 32 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 40, alignItems: 'center' }}>
          <View style={{ flex: 6, minWidth: 340, gap: 14 }}>
            <T style={{ fontFamily: serif, fontSize: 30, lineHeight: 40 }}>HP jadi remote presentasi</T>
            <Hint>Di app oneLink HP, buka <T style={{ fontWeight: '700', color: color.sumi }}>Mode presentasi</T>. Tombol besar mengganti slide di PowerPoint, Google Slides atau PDF. Geser jari di kotak laser, titik merah ikut bergerak di layar ini.</Hint>
            <View style={{ borderTopWidth: 1, borderColor: color.line }}>
              {[['Slide', 'tombol panah kiri dan kanan'], ['Laser', 'di atas semua jendela, klik tembus'], ['Di HP', 'timer, catatan, layar tetap menyala']].map(([k, v]) => (
                <View key={k} style={{ flexDirection: 'row', paddingVertical: 9, borderBottomWidth: 1, borderColor: color.line }}>
                  <T style={{ width: 90, fontSize: 12, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase', color: color.mist }}>{k}</T>
                  <T style={{ fontSize: 14 }}>{v}</T>
                </View>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 4 }}>
              <Button kind="ghost" title="‹  Coba sebelumnya" onPress={() => act(() => link.pressKey('prev'))} />
              <Button kind="ghost" title="Coba berikutnya  ›" onPress={() => act(() => link.pressKey('next'))} />
            </View>
            {linux && <Hint style={{ fontSize: 12.5 }}>Linux butuh xdotool (X11) atau ydotool dengan ydotoold (Wayland) untuk menekan tombol.</Hint>}
          </View>
          <View style={{ flex: 5, minWidth: 320 }}><SlideArt /></View>
        </View>
      </Sheet>

      {/* Koneksi */}
      <Mark kanji="接続" label="Koneksi" />
      <div style={twoCols}>
        <Sheet title="Hotspot satu klik" aside={<State on={Boolean(hot && hot.mode !== 'off' && hot.mode !== 'manual')} text={hot && hot.mode !== 'off' && hot.mode !== 'manual' ? (hot.mode === 'usb' ? 'USB tethering' : 'Hotspot') : 'Mati'} />}>
          <Hint>Laptop memakai internet HP. Lewat kabel, USB tethering paling cepat dan tidak memutus WiFi HP.</Hint>
          <View style={{ flex: 1 }} />
          <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            {usb && <Button title="USB tethering" onPress={() => startHotspot('usb')} />}
            <Button kind={usb ? 'ghost' : 'primary'} title="Nyalakan hotspot HP" onPress={() => startHotspot('wifi')} />
            <TextButton title="Matikan" onPress={() => startHotspot('off')} />
          </View>
          {hot?.mode === 'manual' && (
            <Hint>Nyalakan hotspot di HP dengan nama {hot.ssid} dan sandi {hot.pass}, supaya laptop bisa tersambung otomatis berikutnya.</Hint>
          )}
          {!usb && <Hint style={{ fontSize: 12.5 }}>Tersambung lewat {linksLabel(device.links ?? [])}: menyalakan hotspot bisa memutus WiFi HP, jadi oneLink tetap tersambung hanya jika kabel tercolok.</Hint>}
        </Sheet>

        <Sheet title="Lanjut di laptop">
          <Hint>Video YouTube atau artikel yang sedang dibuka di HP langsung terbuka di browser laptop. Video lanjut dari detik yang sama.</Hint>
          <View style={{ flex: 1 }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {['Bagikan', 'Buka di laptop'].map((t, i) => (
              <View key={t} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                {i > 0 && <T style={{ color: color.mist }}>›</T>}
                <View style={{ borderWidth: 1, borderColor: color.line, borderRadius: 8, paddingVertical: 7, paddingHorizontal: 12, backgroundColor: color.washi }}>
                  <T style={{ fontSize: 13, fontWeight: '700' }}>{t}</T>
                </View>
              </View>
            ))}
            <T style={{ color: color.mist, fontSize: 12.5 }}>di menu Bagikan HP</T>
          </View>
        </Sheet>
      </div>

      {/* Keamanan: semua mati secara bawaan */}
      <Mark kanji="安全" label="Keamanan" />
      <div style={twoCols}>
        <Sheet title="Kunci otomatis" aside={<State on={Boolean(linux && settings.autolock)} text={linux ? (settings.autolock ? 'Nyala' : 'Mati') : 'Linux saja'} />}>
          {linux ? (
            <>
              <Setting label="Kunci saat HP menjauh" value={settings.autolock} onChange={(v) => setSetting('autolock', v)}>
                Laptop dikunci 30 detik setelah HP tidak lagi tersambung lewat kabel maupun WiFi.
              </Setting>
              <Rule />
              <Setting label="Buka kunci saat HP kembali" value={settings.autounlock} disabled={!settings.autolock} onChange={(v) => setSetting('autounlock', v)}>
                Hanya membuka kunci yang dibuat oneLink. Siapa pun yang membawa HP-mu ke dekat laptop bisa membukanya, jadi pakai hanya di tempat yang kamu percaya.
              </Setting>
            </>
          ) : <Hint>Hanya tersedia di Linux.</Hint>}
        </Sheet>

        <Sheet title="OTP otomatis" aside={<State on={Boolean(settings.otpAuto)} text={settings.otpAuto ? 'Nyala' : 'Mati'} />}>
          <Setting label="Salin kode dari notifikasi HP" value={settings.otpAuto} onChange={(v) => setSetting('otpAuto', v)}>
            Kode dari notifikasi bank, app atau SMS langsung ada di clipboard laptop, tanpa izin SMS.
          </Setting>
          <Rule />
          <View style={{ gap: 8 }}>
            {[['Disamarkan', 'notifikasi laptop hanya menampilkan dua angka terakhir'], ['30 detik', 'lalu clipboard dikosongkan'], ['Terkunci', 'tidak berjalan saat laptop terkunci']].map(([k, v]) => (
              <View key={k} style={{ flexDirection: 'row', gap: 12 }}>
                <T style={{ width: 96, fontSize: 12, fontWeight: '700', letterSpacing: 1.1, textTransform: 'uppercase', color: color.mist }}>{k}</T>
                <T style={{ flex: 1, fontSize: 13.5, lineHeight: 20 }}>{v}</T>
              </View>
            ))}
          </View>
        </Sheet>
      </div>

      {/* Suara laptop */}
      <Mark kanji="音響" label="Suara laptop" />
      <EqCard act={act} />

      {/* Panggilan: tiga kolom ringkas */}
      <Mark kanji="通話" label="Panggilan" />
      <Sheet fill={false}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 32 }}>
          <Point kanji="受" title="Angkat dari laptop">Tombol Angkat di jendela panggilan. Izinkan Angkat panggilan di app oneLink HP.</Point>
          <Point kanji="聴" title="Dengarkan di laptop">Suara penelepon keluar di laptop. Bicara tetap lewat mikrofon HP, karena Android tidak mengizinkan suara dari luar masuk ke panggilan.</Point>
          <Point kanji="断" title="Tolak, bisukan, akhiri">Lewat tombol keras HP, tanpa izin telepon. Di beberapa HP tombol Tolak bisa tidak berlaku.</Point>
        </View>
      </Sheet>
    </View>
  );
}
