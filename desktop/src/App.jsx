// Kerangka aplikasi: bilah samping, halaman, sheet pencocokan kode, pesan.
import { Suspense, lazy, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { Pressable, ScrollView, View } from 'react-native';
import { Button, Enso, Logo, T, THEMES, applyTheme, color, loadTheme, motion, radius, serif, space, useBreakpoint } from './ui.jsx';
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
const Stats = lazy(() => import('./screens/Stats.jsx'));

// [kanji, label, komponen, halaman penuh (menggulir di panelnya sendiri)]
const PAGES = [
  ['接続', 'Sambung', Connect],
  ['画面', 'Layar', Screen],
  ['写真', 'Galeri', Gallery],
  ['書類', 'File', Files],
  ['文', 'SMS', Sms, true],
  ['器', 'Aplikasi', Apps],
  ['通知', 'Notifikasi', Notifications],
  ['統計', 'Statistik', Stats],
  ['便利', 'Pintasan', Shortcuts],
];
const ITEM = 52;
// Lebar maksimum isi tiap halaman: halaman grid memakai seluruh lebar jendela, halaman bacaan tetap nyaman dibaca
const WIDTH = { Pintasan: 1320, Sambung: 1600, Layar: 1320, Galeri: 4000, File: 4000, Aplikasi: 4000, Notifikasi: 880, Statistik: 880 };
const link = window.oneLink;

const THEME_LABEL = { system: 'ikuti sistem', light: 'terang', dark: 'gelap' };
/** Ikon tema digambar sendiri (font tidak selalu punya ☀ ☾ ◐). */
function ThemeIcon({ theme }) {
  const st = { stroke: color.sumi, fill: 'none', strokeWidth: 1.6, strokeLinecap: 'round' };
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      {theme === 'light' && (
        <g style={st}>
          <circle cx="8" cy="8" r="3" />
          {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
            <line key={a} x1="8" y1="1.6" x2="8" y2="3" transform={`rotate(${a} 8 8)`} />
          ))}
        </g>
      )}
      {theme === 'dark' && <path d="M12.5 10.2A5.5 5.5 0 0 1 5.8 3.5 5.5 5.5 0 1 0 12.5 10.2Z" style={st} />}
      {theme === 'system' && (
        <g>
          <circle cx="8" cy="8" r="5.6" style={st} />
          <path d="M8 2.4a5.6 5.6 0 0 1 0 11.2Z" style={{ fill: color.sumi }} />
        </g>
      )}
    </svg>
  );
}

/** Tombol kecil di bilah samping: ganti tampilan sistem → terang → gelap. */
function ThemeToggle({ onChange }) {
  const [theme, setTheme] = useState(loadTheme);
  const next = () => {
    const t = applyTheme(THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]);
    setTheme(t);
    onChange?.(t);
  };
  return (
    <Pressable role="button" onPress={next} aria-label={`Tampilan: ${THEME_LABEL[theme]}. Klik untuk ganti`}
      style={({ hovered, pressed }) => ({ width: 32, height: 32, borderRadius: 999, alignItems: 'center', justifyContent: 'center',
        borderWidth: 1, borderColor: hovered ? color.mist : color.line, backgroundColor: color.paper, transform: [{ scale: pressed ? 0.92 : 1 }] })}>
      <ThemeIcon theme={theme} />
    </Pressable>
  );
}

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
      link.on('devices', setDevices),
      link.on('adb', setAdbError),
      link.on('clipboard', (e) => setToast(e?.image ? 'Gambar dari HP ada di clipboard komputer, siap ditempel' : 'Clipboard dari HP sudah disalin ke komputer')),
      link.on('clip-sync', (e) => (e.error ? setToast(`Clipboard otomatis: ${e.error}`) : e.image && setToast('Gambar dari komputer sudah ada di clipboard HP'))),
      link.on('call', setCall),
      link.on('otp', (o) => setToast(`OTP dari ${o.from} disalin (${o.masked}), terhapus dalam 30 detik`)),
      link.on('file', (f) => setToast(`File dari ${f.from}: ${f.name}, tersimpan di Unduhan/oneLink`)),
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
    if (!activeSerial) return;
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
      if (paths.length) await act(() => link.pushFiles(activeSerial, paths), `${paths.length} file terkirim ke folder Download HP`);
    };
    const events = { dragenter: enter, dragleave: leave, dragover: over, drop };
    Object.entries(events).forEach(([k, f]) => document.addEventListener(k, f));
    return () => Object.entries(events).forEach(([k, f]) => document.removeEventListener(k, f));
  }, [activeSerial]);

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

  return (
    <View style={{ flex: 1, flexDirection: 'row', height: '100%' }}>
      <View dataSet={{ pattern: 1 }} style={{ width: compact ? 72 : 210, borderRightWidth: 1, borderColor: color.line, padding: compact ? space.s : space.m }}>
        {compact ? (
          <View style={{ alignItems: 'center', marginVertical: space.s, marginBottom: space.l }}><Logo size={26} /></View>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', margin: space.s, marginBottom: space.l }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Logo size={24} />
              <T style={{ fontFamily: serif, fontSize: 24, lineHeight: 34 }}>oneLink</T>
            </View>
            <ThemeToggle onChange={(t) => setToast(`Tampilan: ${THEME_LABEL[t]}`)} />
          </View>
        )}
        <View>
          {/* Penanda meluncur mengikuti menu aktif */}
          <View
            style={{
              position: 'absolute', left: 0, right: 0, height: ITEM - 6, borderRadius: 8,
              backgroundColor: color.paper, borderWidth: 1, borderColor: color.line, borderLeftWidth: 3, borderLeftColor: color.torii,
              transform: [{ translateY: page * ITEM }],
              transitionProperty: 'transform', transitionDuration: `${motion.duration}ms`, transitionTimingFunction: motion.ease,
            }}
          />
          {PAGES.map(([kanji, label], i) => (
            <Pressable key={label} role="button" onPress={() => go(i)} aria-label={label}
              style={{ height: ITEM, paddingHorizontal: compact ? 0 : space.m, paddingBottom: 6, flexDirection: 'row', alignItems: 'center', justifyContent: compact ? 'center' : 'flex-start', gap: 12 }}>
              <T style={{ fontFamily: serif, color: page === i ? color.torii : color.mist }}>{kanji}</T>
              {!compact && <T style={{ fontWeight: page === i ? '700' : '400' }}>{label}</T>}
            </Pressable>
          ))}
        </View>
        <View style={{ marginTop: 'auto' }} />
        {!compact && <MiniPlayer device={active} act={act} />}
        {compact && <View style={{ alignItems: 'center', marginBottom: space.m }}><ThemeToggle onChange={(t) => setToast(`Tampilan: ${THEME_LABEL[t]}`)} /></View>}
        {/* Satu HP: kartu status. Beberapa HP: daftar yang bisa diklik untuk berpindah */}
        {ready.length > 1 && <T style={{ color: color.mist, fontSize: 11, letterSpacing: 1, marginBottom: 4 }}>PERANGKAT</T>}
        {(ready.length ? ready : [null]).map((d) => (
          <Pressable key={d?.serial ?? 'none'} role="button" disabled={!d || ready.length < 2} onPress={() => setSelected(d.serial)}
            aria-label={d ? `Pakai ${d.model}` : 'Belum tersambung'}
            style={({ hovered }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: compact ? 'center' : 'flex-start', gap: 10, padding: ready.length > 1 ? 6 : 0, borderRadius: radius.m,
              backgroundColor: ready.length > 1 && d?.serial === active?.serial ? color.paper : hovered && ready.length > 1 ? color.hover : 'transparent',
              borderWidth: ready.length > 1 && d?.serial === active?.serial ? 1 : 0, borderColor: color.line })}>
            <Enso active={Boolean(d) && d.serial === active?.serial} size={ready.length > 1 ? 32 : 44} />
            {!compact && (
              <View style={{ flex: 1 }}>
                <T numberOfLines={1}>{d?.model ?? 'Belum tersambung'}</T>
                <T numberOfLines={1} style={{ color: color.mist, fontSize: 12 }}>{d ? batteryLabel(d.battery) ?? 'Terpercaya' : 'Hubungkan HP Anda'}</T>
              </View>
            )}
          </Pressable>
        ))}
      </View>

      {/* Halaman "penuh" (SMS) mengisi jendela dan menggulir di dalam panelnya sendiri */}
      {fill ? (
        <View style={{ flex: 1, padding: narrow ? space.m : compact ? space.l : space.xl, overflow: 'hidden' }}>
          <View dataSet={{ page: 1 }} style={{ flex: 1 }}>
            <Suspense fallback={<T style={{ color: color.mist }}>Memuat…</T>}>
              <Page devices={devices} device={active} adbError={adbError} sessions={sessions} notes={notes} act={act}
                pair={pair} select={setSelected} clearNotes={() => setNotes([])} dismissNote={(key) => setNotes((l) => l.filter((x) => x.key !== key))}
                history={history} muted={muted} setMuted={setMuted} settings={settings} setSetting={setSetting} multi={ready.length > 1} />
            </Suspense>
          </View>
        </View>
      ) : (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: narrow ? space.m : compact ? space.l : space.xl, maxWidth: WIDTH[PAGES[page][1]] ?? 760, width: '100%' }}>
          <View dataSet={{ page: 1 }}>
            <Suspense fallback={<T style={{ color: color.mist }}>Memuat…</T>}>
              <Page devices={devices} device={active} adbError={adbError} sessions={sessions} notes={notes} act={act}
                pair={pair} select={setSelected} clearNotes={() => setNotes([])} dismissNote={(key) => setNotes((l) => l.filter((x) => x.key !== key))}
                history={history} muted={muted} setMuted={setMuted} settings={settings} setSetting={setSetting} multi={ready.length > 1} />
            </Suspense>
          </View>
        </ScrollView>
      )}

      {code && (
        <View dataSet={{ backdrop: 1 }} style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(31,29,27,0.28)', justifyContent: 'center', alignItems: 'center' }}>
          <View dataSet={{ sheet: 1 }} role="dialog" aria-label="Cocokkan kode"
            style={{ backgroundColor: color.paper, borderRadius: 28, padding: space.xl, gap: space.m, alignItems: 'center', width: 420, maxWidth: '92%' }}>
            <T style={{ color: color.torii, letterSpacing: 4, fontFamily: serif }}>照合</T>
            <T style={{ fontFamily: serif, fontSize: 26, lineHeight: 34 }}>Cocokkan kode</T>
            <T style={{ textAlign: 'center', color: color.mist }}>
              {lanPair ? `${lanPair.model} ingin tersambung tanpa debug lewat WiFi. ` : ''}Pastikan kode ini sama dengan yang tampil di HP, lalu tekan Cocok di kedua perangkat.
            </T>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {[...code].map((digit, i) => (
                <View key={i} dataSet={{ digit: 1 }} style={{ animationDelay: `${150 + i * 55}ms`, width: 40, marginLeft: i === 3 ? 18 : 0, borderBottomWidth: 2, borderColor: color.torii, alignItems: 'center', paddingBottom: 4 }}>
                  <T style={{ fontFamily: serif, fontSize: 40, lineHeight: 52 }}>{digit}</T>
                </View>
              ))}
            </View>
            <T data-tick={tick} style={{ color: Date.now() >= codeEnd ? color.torii : color.mist, fontVariant: ['tabular-nums'] }}>{codeLeft(codeEnd)}</T>
            {agreed && <T style={{ color: color.matcha }}>Menunggu persetujuan di HP…</T>}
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
        <View dataSet={{ backdrop: 1 }} style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(43,65,98,0.22)', justifyContent: 'center', alignItems: 'center', pointerEvents: 'none' }}>
          <View style={{ backgroundColor: color.paper, borderRadius: 28, padding: space.xl, borderWidth: 2, borderStyle: 'dashed', borderColor: color.ai, alignItems: 'center', gap: 6 }}>
            <T style={{ fontFamily: serif, fontSize: 22 }}>Lepas untuk mengirim</T>
            <T style={{ color: color.mist }}>File masuk ke folder Download di {active?.model ?? 'HP'}.</T>
          </View>
        </View>
      )}

      {call && (
        <View dataSet={{ backdrop: 1 }} style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(31,29,27,0.28)', justifyContent: 'center', alignItems: 'center' }}>
          <View dataSet={{ sheet: 1 }} role="alertdialog" aria-label="Panggilan masuk"
            style={{ backgroundColor: color.paper, borderRadius: 28, padding: space.xl, gap: space.m, alignItems: 'center', width: 380, maxWidth: '92%' }}>
            <T style={{ color: color.torii, letterSpacing: 4, fontFamily: serif }}>着信</T>
            <T style={{ color: color.mist }}>{call.active ? 'Sedang menelepon' : 'Panggilan masuk'}</T>
            <T style={{ fontFamily: serif, fontSize: 26, textAlign: 'center' }}>{call.title || 'Tidak dikenal'}</T>
            {call.text ? <T style={{ color: color.mist, textAlign: 'center' }}>{call.text}</T> : null}
            {call.active ? (
              <>
                <View style={{ flexDirection: 'row', gap: 12, marginTop: space.s }}>
                  {sessions.call?.includes(call.serial)
                    ? <Button kind="ghost" title="Berhenti mendengar" onPress={() => act(() => link.callAction(call.serial, 'stop-listen'))} />
                    : <Button kind="ghost" title="Dengarkan di laptop" onPress={() => act(() => link.callAction(call.serial, 'listen'), 'Suara panggilan diputar di laptop')} />}
                  <Button title="Akhiri" onPress={async () => { await act(() => link.callAction(call.serial, 'end'), 'Panggilan diakhiri'); setCall(null); }} />
                </View>
                <T style={{ color: color.mist, fontSize: 12, textAlign: 'center', maxWidth: 320 }}>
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
            <Pressable role="button" onPress={() => setCall(null)}><T style={{ color: color.mist, fontSize: 12 }}>Tutup jendela ini</T></Pressable>
          </View>
        </View>
      )}

      <Splash />

      {toast && (
        <View key={toast} dataSet={{ item: 1 }} role="status"
          style={{ position: 'absolute', bottom: space.l, right: space.l, maxWidth: 420, backgroundColor: color.sumi, borderRadius: radius.m, padding: space.m }}>
          <T style={{ color: color.paper }}>{toast}</T>
        </View>
      )}
    </View>
  );
}
