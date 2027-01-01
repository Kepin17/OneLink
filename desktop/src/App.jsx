// Kerangka aplikasi: bilah samping, halaman, sheet pencocokan kode, pesan.
import { Suspense, lazy, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { Pressable, ScrollView, View } from 'react-native';
import { Badge, Button, Icon, T, THEMES, applyTheme, color, loadTheme, motion, ownFrame, radius, space, useBreakpoint } from './ui.jsx';
import { Splash } from './Art.jsx';
import Connect from './screens/Connect.jsx';
import MiniPlayer from './MiniPlayer.jsx';
import { batteryLabel, codeLeft } from './format.js';
import { mergeDevices } from './devices.js';
import { addHistory, mergeNote } from './notes.js';

// Halaman selain Sambung dimuat saat pertama dibuka, supaya aplikasi cepat terbuka dan hemat memori
const Screen = lazy(() => import('./screens/Screen.jsx'));
const Gallery = lazy(() => import('./screens/Gallery.jsx'));
const Files = lazy(() => import('./screens/Files.jsx'));
const Sms = lazy(() => import('./screens/Sms.jsx'));
const Apps = lazy(() => import('./screens/Apps.jsx'));
const Notifications = lazy(() => import('./screens/Notifications.jsx'));
const Shortcuts = lazy(() => import('./screens/Shortcuts.jsx'));
const Cloud = lazy(() => import('./screens/Cloud.jsx'));
const Stats = lazy(() => import('./screens/Stats.jsx'));
const Ssh = lazy(() => import('./screens/Ssh.jsx'));

// [ikon, label, komponen, halaman penuh (menggulir di panelnya sendiri)], dikelompokkan menurut isinya
const GROUPS = [
  ['HP', [ // tanpa judul di menu
    ['link', 'Sambung', Connect],
    ['monitor', 'Layar', Screen],
    ['bell', 'Notifikasi', Notifications],
    ['chat', 'SMS', Sms, true],
    ['apps', 'Aplikasi', Apps],
  ]],
  ['File', [
    ['picture', 'Galeri', Gallery],
    ['folder', 'File', Files],
    ...(ownFrame ? [['cloud', 'Cloud', Cloud]] : []), // milik OneDesk, jadi hanya di Linux
  ]],
  ['Lainnya', [
    ['terminal', 'SSH', Ssh, true],
    ['chart', 'Statistik', Stats],
    ['spark', 'Pintasan', Shortcuts],
  ]],
];
const PAGES = GROUPS.flatMap(([, pages]) => pages);
const ITEM = 34; // tinggi satu baris menu
const HEAD = 22; // tinggi judul kelompok (di jendela sempit: garis pemisah)
/** Posisi tiap baris menu, supaya penanda halaman aktif bisa meluncur melewati judul kelompok. */
const menuRows = (head) => {
  let y = 0;
  let index = 0;
  return GROUPS.flatMap(([name, pages], g) => {
    // Kelompok pertama tanpa judul, supaya menu tetap muat di jendela yang pendek
    const rows = g ? [{ name, y }] : [];
    y += g ? head : 0;
    for (const page of pages) {
      rows.push({ page, index: index++, y });
      y += ITEM;
    }
    return rows;
  });
};
// Lebar maksimum isi tiap halaman: halaman grid memakai seluruh lebar jendela, halaman bacaan tetap nyaman dibaca
const WIDTH = { Pintasan: 1320, Sambung: 1600, Layar: 1320, Galeri: 4000, File: 4000, Cloud: 1100, Aplikasi: 4000, Notifikasi: 880, Statistik: 880 };
const link = window.oneLink;

const THEME_LABEL = { system: 'ikuti sistem', light: 'terang', dark: 'gelap' };
const THEME_ICON = { system: 'palette', light: 'sun', dark: 'moon' };

/** Tombol kecil di bilah samping: ganti tampilan sistem, terang, lalu gelap. */
function ThemeToggle({ onChange }) {
  const [theme, setTheme] = useState(loadTheme);
  const next = () => {
    const t = applyTheme(THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]);
    setTheme(t);
    onChange?.(t);
  };
  return (
    <Pressable role="button" onPress={next} aria-label={`Tampilan: ${THEME_LABEL[theme]}. Klik untuk ganti`} title={`Tampilan: ${THEME_LABEL[theme]}`}
      style={({ hovered, pressed }) => ({ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
        backgroundColor: hovered ? color.tile : 'transparent', transform: [{ scale: pressed ? 0.92 : 1 }] })}>
      <Icon name={THEME_ICON[theme]} size={16} tint={color.muted} />
    </Pressable>
  );
}

// Tombol jendela OneDesk: [aksi, warna, garis tepi, warna tanda, gambar tanda, nama]
const LIGHTS = [
  ['close', '#FF5F57', '#CF3A32', '#4D0000', 'M4.5 4.500l5 5M9.500 4.500l-5 5', 'Tutup'],
  ['minimize', '#FEBC2E', '#A87200', '#5C3A00', 'M4 7h6', 'Kecilkan'],
  ['maximize', '#28C840', '#128526', '#0B3D00', 'M7 4v6M4 7h6', 'Besarkan'],
];
const Lights = ({ gap }) => (
  <View dataSet={{ lights: 1 }} style={{ flexDirection: 'row', gap }}>
    {LIGHTS.map(([action, fill, edge, ink, d, label]) => (
      <Pressable key={action} dataSet={{ light: 1 }} role="button" aria-label={label} onPress={() => link.windowAction(action)}
        style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: fill, boxShadow: `inset 0 0 0 1px ${edge}` }}>
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d={d} style={{ stroke: ink, strokeWidth: 1.4, strokeLinecap: 'round' }} /></svg>
      </Pressable>
    ))}
  </View>
);

export default function App() {
  const { compact, narrow } = useBreakpoint(); // jendela sempit: bilah samping jadi rel ikon
  const [page, setPage] = useState(0);
  const [devices, setDevices] = useState([]);
  const [sessions, setSessions] = useState({ mirror: [], record: [] });
  const [selected, setSelected] = useState(null);
  const [notes, setNotes] = useState([]);
  const [code, setCode] = useState(null);
  const [codeEnd, setCodeEnd] = useState(0); // kapan kode pencocokan kedaluwarsa (ms)
  const [tick, setTick] = useState(0); // detak tiap 500 ms supaya hitung mundur bergerak
  useEffect(() => {
    if (!code) return undefined;
    const t = setInterval(() => setTick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [code]);
  const [agreed, setAgreed] = useState(false);
  const [lanPair, setLanPair] = useState(null); // {phoneId, model}: pencocokan lewat WiFi (mode Tanpa debug)
  const [toast, setToast] = useState(null);
  const [adbError, setAdbError] = useState(null);
  const [history, setHistory] = useState([]); // riwayat notifikasi, hanya di memori
  const [muted, setMutedList] = useState([]);
  const [settings, setSettings] = useState({ seamlessClipboard: false, quality: 'seimbang' });
  const [call, setCall] = useState(null);
  const [dropping, setDropping] = useState(false);
  const [catcher, setCatcher] = useState(null); // halaman yang menerima file yang diseret, menggantikan kirim ke HP: {title, hint, take}
  const [full, setFull] = useState(false); // jendela dibesarkan: sudutnya tidak dibulatkan

  useEffect(() => {
    link.getSettings().then((s) => {
      setMutedList(s.mutedApps);
      setSettings(s);
    });
    link.state().then((s) => {
      setDevices(s.devices);
      setSessions(s.sessions);
      setAdbError(s.adbError);
    });
    const off = [
      link.on('window', setFull),
      link.on('devices', setDevices),
      link.on('adb', setAdbError),
      link.on('clipboard', (e) => setToast(e?.image ? 'Gambar dari HP ada di clipboard komputer, siap ditempel' : 'Clipboard dari HP sudah disalin ke komputer')),
      link.on('clip-sync', (e) => (e.error ? setToast(`Clipboard otomatis: ${e.error}`) : e.image && setToast('Gambar dari komputer sudah ada di clipboard HP'))),
      link.on('call', setCall),
      link.on('otp', (o) => setToast(`OTP dari ${o.from} disalin (${o.masked}), terhapus dalam 30 detik`)),
      link.on('file', (f) => setToast(`File dari ${f.from}: ${f.name}, tersimpan di Unduhan, folder ${f.folder ?? 'Olyzano Link'}`)),
      link.on('shot', (f) => setToast(`Screenshot dari ${f.from} sudah di clipboard, siap di-paste`)),
      link.on('battery-alert', (b) => setToast(b.kind === 'low' ? `Baterai ${b.model} tinggal ${b.level}%` : `Baterai ${b.model} sudah ${b.level}%, kabel pengisi bisa dicabut`)),
      link.on('call-end', (key) => setCall((c) => (c?.key === key ? null : c))),
      link.on('sessions', ({ sessions, error }) => {
        setSessions(sessions);
        if (error) setToast(error);
      }),
      link.on('code', ({ code: c, expires }) => {
        setAgreed(false);
        setLanPair(null);
        setCodeEnd(expires);
        setCode(c);
      }),
      link.on('lan-code', ({ phoneId, model, code: c, expires }) => {
        setAgreed(false);
        setLanPair({ phoneId, model });
        setCodeEnd(expires);
        setCode(c);
      }),
      link.on('lan-code-done', ({ ok }) => {
        setCode(null);
        setLanPair(null);
        setToast(ok ? 'HP tersambung tanpa debug, lewat WiFi' : 'Pencocokan dibatalkan');
      }),
      link.on('notification', (n) => {
        setHistory((h) => addHistory(h, n));
        if (!n.muted || n.removed) setNotes((list) => mergeNote(list, n)); // app yang dibisukan hanya masuk riwayat
      }),
    ];
    return () => off.forEach((f) => f());
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(id);
  }, [toast]);

  // Seret file ke mana saja di jendela: dikirim ke folder Download HP yang aktif
  const merged = mergeDevices(devices);
  const ready = merged.filter((d) => d.status === 'ready');
  // HP aktif: yang dipilih (lewat jalur mana pun), atau HP siap pertama. Serialnya jalur utama (kabel lebih dulu).
  const active = ready.find((d) => d.links.some((l) => l.serial === selected)) ?? ready[0];
  const activeSerial = active?.serial;
  useEffect(() => {
    if (!activeSerial && !catcher) return;
    const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
    let depth = 0;
    const enter = (e) => { if (hasFiles(e)) { depth++; setDropping(true); } };
    const leave = () => { depth = Math.max(0, depth - 1); if (!depth) setDropping(false); };
    const over = (e) => { if (hasFiles(e)) e.preventDefault(); };
    const drop = async (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDropping(false);
      const paths = [...e.dataTransfer.files].map(link.pathOf).filter(Boolean);
      if (paths.length && catcher) return catcher.take(paths);
      if (paths.length) await act(() => link.pushFiles(activeSerial, paths), `${paths.length} file terkirim ke folder Download HP`);
    };
    // Halaman File menangani lepasannya sendiri, jadi tanda ini dibersihkan lebih dulu
    const clear = () => { depth = 0; setDropping(false); };
    document.addEventListener('drop', clear, true);
    const events = { dragenter: enter, dragleave: leave, dragover: over, drop };
    Object.entries(events).forEach(([k, f]) => document.addEventListener(k, f));
    return () => { document.removeEventListener('drop', clear, true); Object.entries(events).forEach(([k, f]) => document.removeEventListener(k, f)); };
  }, [activeSerial, catcher]);

  /** Jalankan aksi, tampilkan pesan sukses atau galat. */
  const act = async (fn, done) => {
    try {
      const value = await fn();
      if (done) setToast(typeof done === 'function' ? done(value) : done);
      return value;
    } catch (e) {
      setToast(e.message);
    }
  };

  const setSetting = async (key, value, done) => {
    const s = await act(() => link.setSetting(key, value), done);
    if (s) setSettings(s);
  };

  /** Bisukan atau nyalakan notifikasi satu app (disimpan di pengaturan desktop). */
  const setMuted = async (id, m) => {
    const s = await act(() => link.setMuted(id, m), m ? 'Notifikasi app ini dibisukan' : 'Notifikasi app ini dinyalakan lagi');
    if (!s) return;
    setMutedList(s.mutedApps);
    if (m) setNotes((l) => l.filter((x) => (x.pkg || x.app) !== id));
  };

  const pair = async (serial) => {
    await act(() => link.pair(serial), 'Perangkat cocok dan tersambung');
    setCode(null);
  };

  const go = (i) =>
    document.startViewTransition ? document.startViewTransition(() => flushSync(() => setPage(i))) : setPage(i);

  const Page = PAGES[page][2];
  const fill = PAGES[page][3] === true;

  const body = (
    <View dataSet={{ page: 1 }} style={fill ? { flex: 1 } : null}>
      <Suspense fallback={<T style={{ color: color.muted }}>Memuat…</T>}>
        <Page setCatcher={setCatcher} devices={devices} device={active} adbError={adbError} sessions={sessions} notes={notes} act={act}
          pair={pair} select={setSelected} clearNotes={() => setNotes([])} dismissNote={(key) => setNotes((l) => l.filter((x) => x.key !== key))}
          history={history} muted={muted} setMuted={setMuted} settings={settings} setSetting={setSetting} multi={ready.length > 1} />
      </Suspense>
    </View>
  );
  const gutter = narrow ? space.m : 21;
  const rows = menuRows(compact ? 9 : HEAD);

  return (
    <View dataSet={{ frame: !ownFrame ? 'native' : full ? 'full' : 'own' }} style={{ flex: 1, flexDirection: 'row', height: '100%' }}>
      <View dataSet={{ drag: 1 }} style={{ width: compact ? 72 : 212, paddingHorizontal: 10, paddingTop: ownFrame ? 17 : 12, paddingBottom: space.m }}>
        <View style={{ flexDirection: compact ? 'column' : 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 28, paddingHorizontal: compact ? 0 : 8, marginBottom: 12 }}>
          {ownFrame ? <Lights gap={compact ? 5 : 8} /> : <T style={{ fontWeight: '600', fontSize: 16 }}>{compact ? '' : 'Olyzano Link'}</T>}
          <ThemeToggle onChange={(t) => setToast(`Tampilan: ${THEME_LABEL[t]}`)} />
        </View>
        <View role="navigation" aria-label="Menu">
          {/* Penanda meluncur mengikuti menu aktif */}
          <View
            style={{
              position: 'absolute', left: 0, right: 0, top: 0, height: ITEM - 2, borderRadius: 16, backgroundColor: color.accent,
              transform: [{ translateY: rows.find((r) => r.index === page).y }],
              transitionProperty: 'transform', transitionDuration: `${motion.duration}ms`, transitionTimingFunction: motion.ease,
            }}
          />
          {rows.map((r) => {
            if (!r.page) {
              if (compact) return <View key={`kelompok ${r.name}`} style={{ height: 1, marginVertical: 4, marginHorizontal: 12, backgroundColor: color.line }} />;
              return (
                <View key={`kelompok ${r.name}`} style={{ height: HEAD, justifyContent: 'flex-end', paddingHorizontal: 13, paddingBottom: 4 }}>
                  <T style={{ color: color.muted, fontSize: 11.5, lineHeight: 15, fontWeight: '600' }}>{r.name}</T>
                </View>
              );
            }
            const [icon, label] = r.page;
            const on = page === r.index;
            return (
              <Pressable key={label} role="button" onPress={() => go(r.index)} aria-label={label} aria-current={on ? 'page' : undefined}
                style={({ hovered }) => ({ height: ITEM - 2, marginBottom: 2, borderRadius: 16, paddingHorizontal: compact ? 0 : 13, flexDirection: 'row', alignItems: 'center',
                  justifyContent: compact ? 'center' : 'flex-start', gap: 11, backgroundColor: hovered && !on ? color.tile : 'transparent' })}>
                <Icon name={icon} tint={on ? color.onAccent : color.link} />
                {!compact && <T style={{ color: on ? color.onAccent : color.text }}>{label}</T>}
              </Pressable>
            );
          })}
        </View>
        <View style={{ marginTop: 'auto' }} />
        {!compact && <MiniPlayer device={active} act={act} />}
        {/* Satu HP: kartu status. Beberapa HP: daftar yang bisa diklik untuk berpindah */}
        <View style={{ backgroundColor: color.card, borderRadius: 16, padding: 4 }}>
          {(ready.length ? ready : [null]).map((d) => {
            const on = ready.length > 1 && d?.serial === active?.serial;
            return (
              <Pressable key={d?.serial ?? 'none'} role="button" disabled={!d || ready.length < 2} onPress={() => setSelected(d.serial)}
                aria-label={d ? `Pakai ${d.model}` : 'Belum tersambung'}
                style={({ hovered }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: compact ? 'center' : 'flex-start', gap: 10, paddingVertical: 6, paddingHorizontal: compact ? 0 : 9,
                  borderRadius: 13, cursor: ready.length > 1 ? 'pointer' : 'default', backgroundColor: on ? color.wash : hovered && ready.length > 1 ? color.tile : 'transparent' })}>
                <Icon name="phone" tint={d ? color.link : color.muted} />
                {!compact && (
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <T numberOfLines={1} style={{ fontSize: 13, lineHeight: 18, fontWeight: '600' }}>{d?.model ?? 'Belum tersambung'}</T>
                    <T numberOfLines={1} style={{ color: color.muted, fontSize: 12, lineHeight: 16 }}>{d ? batteryLabel(d.battery) ?? 'Terpercaya' : 'Hubungkan HP Anda'}</T>
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ flex: 1, minWidth: 0 }}>
        <View dataSet={{ drag: 1 }} style={{ height: 20 }} />
        {/* Halaman penuh (SMS) mengisi jendela dan menggulir di dalam panelnya sendiri */}
        {fill ? <View style={{ flex: 1, padding: gutter, paddingTop: 0, paddingLeft: 8, overflow: 'hidden' }}>{body}</View> : (
          <ScrollView key={page} style={{ flex: 1 }} contentContainerStyle={{ padding: gutter, paddingTop: 0, paddingLeft: 8, maxWidth: WIDTH[PAGES[page][1]] ?? 760, width: '100%', alignSelf: 'center' }}>
            {body}
          </ScrollView>
        )}
      </View>

      {code && (
        <View dataSet={{ backdrop: 1 }} style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.3)', justifyContent: 'center', alignItems: 'center' }}>
          <View dataSet={{ sheet: 1 }} role="dialog" aria-label="Cocokkan kode"
            style={{ backgroundColor: color.card, borderRadius: 24, padding: 28, gap: space.m, alignItems: 'center', width: 420, maxWidth: '92%' }}>
            <Badge name="lock" size={52} />
            <T style={{ fontWeight: '600', fontSize: 21, lineHeight: 28 }}>Cocokkan kode</T>
            <T style={{ textAlign: 'center', color: color.muted }}>
              {lanPair ? `${lanPair.model} ingin tersambung tanpa debug lewat WiFi. ` : ''}Pastikan kode ini sama dengan yang tampil di HP, lalu tekan Cocok di kedua perangkat.
            </T>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {[...code].map((digit, i) => (
                <View key={i} dataSet={{ digit: 1 }} style={{ animationDelay: `${150 + i * 55}ms`, width: 44, height: 54, marginLeft: i === 3 ? 12 : 0, borderRadius: 14, backgroundColor: color.tile, alignItems: 'center', justifyContent: 'center' }}>
                  <T style={{ fontWeight: '600', fontSize: 26, lineHeight: 32, fontVariant: ['tabular-nums'] }}>{digit}</T>
                </View>
              ))}
            </View>
            <T data-tick={tick} style={{ color: Date.now() >= codeEnd ? color.bad : color.muted, fontVariant: ['tabular-nums'] }}>{codeLeft(codeEnd)}</T>
            {agreed && <T style={{ color: color.good }}>Menunggu persetujuan di HP…</T>}
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <Button kind="ghost" title="Tidak cocok" onPress={() => {
                if (lanPair) link.lanAnswer(lanPair.phoneId, false); else link.answerPairing(false);
                setCode(null);
                setLanPair(null);
              }} />
              <Button title="Cocok" disabled={agreed} onPress={() => {
                if (lanPair) link.lanAnswer(lanPair.phoneId, true); else link.answerPairing(true);
                setAgreed(true);
              }} />
            </View>
          </View>
        </View>
      )}

      {dropping && (
        <View dataSet={{ backdrop: 1 }} style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.24)', justifyContent: 'center', alignItems: 'center', pointerEvents: 'none' }}>
          <View style={{ backgroundColor: color.card, borderRadius: 24, padding: space.xl, borderWidth: 2, borderStyle: 'dashed', borderColor: color.accent, alignItems: 'center', gap: 6 }}>
            <View style={{ marginBottom: 8 }}><Badge name="send" size={52} solid /></View>
            <T style={{ fontWeight: '600', fontSize: 18, lineHeight: 25 }}>{catcher?.title ?? 'Lepas untuk mengirim'}</T>
            <T style={{ color: color.muted }}>{catcher?.hint ?? `File masuk ke folder Download di ${active?.model ?? 'HP'}.`}</T>
          </View>
        </View>
      )}

      {call && (
        <View dataSet={{ backdrop: 1 }} style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.3)', justifyContent: 'center', alignItems: 'center' }}>
          <View dataSet={{ sheet: 1 }} role="alertdialog" aria-label="Panggilan masuk"
            style={{ backgroundColor: color.card, borderRadius: 24, padding: 28, gap: space.m, alignItems: 'center', width: 380, maxWidth: '92%' }}>
            <Badge name="call" size={52} solid />
            <T style={{ color: color.muted }}>{call.active ? 'Sedang menelepon' : 'Panggilan masuk'}</T>
            <T style={{ fontWeight: '600', fontSize: 21, lineHeight: 28, textAlign: 'center' }}>{call.title || 'Tidak dikenal'}</T>
            {call.text ? <T style={{ color: color.muted, textAlign: 'center' }}>{call.text}</T> : null}
            {call.active ? (
              <>
                <View style={{ flexDirection: 'row', gap: 12, marginTop: space.s }}>
                  {sessions.call?.includes(call.serial)
                    ? <Button kind="ghost" title="Berhenti mendengar" onPress={() => act(() => link.callAction(call.serial, 'stop-listen'))} />
                    : <Button kind="ghost" title="Dengarkan di laptop" onPress={() => act(() => link.callAction(call.serial, 'listen'), 'Suara panggilan diputar di laptop')} />}
                  <Button title="Akhiri" onPress={async () => { await act(() => link.callAction(call.serial, 'end'), 'Panggilan diakhiri'); setCall(null); }} />
                </View>
                <T style={{ color: color.muted, fontSize: 12, textAlign: 'center', maxWidth: 320 }}>
                  Bicara tetap lewat mikrofon HP. Android tidak mengizinkan suara dari laptop masuk ke panggilan, dan sebagian HP menolak suara panggilan diteruskan.
                </T>
              </>
            ) : (
              <View style={{ flexDirection: 'row', gap: 12, marginTop: space.s }}>
                <Button kind="ghost" title="Bisukan" onPress={() => act(() => link.callAction(call.serial, 'mute'), 'Dering dibisukan')} />
                <Button kind="ghost" title="Tolak" onPress={async () => { await act(() => link.callAction(call.serial, 'reject'), 'Panggilan ditolak'); setCall(null); }} />
                <Button title="Angkat" onPress={() => act(() => link.callAction(call.serial, 'answer'), 'Panggilan diangkat')} />
              </View>
            )}
            <Pressable role="button" onPress={() => setCall(null)}><T style={{ color: color.muted, fontSize: 12 }}>Tutup jendela ini</T></Pressable>
          </View>
        </View>
      )}

      <Splash />

      {toast && (
        <View key={toast} dataSet={{ item: 1 }} role="status"
          style={{ position: 'absolute', bottom: space.l, right: space.l, maxWidth: 420, backgroundColor: color.text, borderRadius: radius.m, paddingVertical: 11, paddingHorizontal: 16 }}>
          <T style={{ color: color.window }}>{toast}</T>
        </View>
      )}
    </View>
  );
}
