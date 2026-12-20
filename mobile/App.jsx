// App oneLink di HP: status sambungan, kode pencocokan, izin, kirim clipboard, dan Cari HP.
// Mode presentasi (ganti slide, timer, catatan, laser) ada di layar Presenter di bawah.
// Bahasa visualnya sama dengan desktop: kertas washi, aksen merah, judul serif, logo Enso terbuka,
// mode terang dan gelap mengikuti pengaturan HP. Tiap fitur punya warna aksennya sendiri.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, NativeModules, PermissionsAndroid, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View,
  useColorScheme,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import theme from '../shared/theme';

const { OneLink } = NativeModules;
const { space, radius, motion } = theme;

// Palet gelap sama dengan variabel --c-* di desktop (styles.css); ditambah aksen per fitur
const LIGHT = { ...theme.color, ochre: '#B7862E', plum: '#7A4E7E', teal: '#2F7A76', ink: '#1F1D1B', onInk: '#F5F0E6' };
const DARK = {
  washi: '#151413', paper: '#1F1D1B', sumi: '#ECE5D8', mist: '#A39C90', line: '#34302B',
  torii: '#D65A4C', ai: '#6A8BBE', matcha: '#8BAE6C', ochre: '#D4A24C', plum: '#B07FB4', teal: '#5FB0AA', ink: '#2A2724', onInk: '#ECE5D8',
};
const SERIF = 'serif';
const PAPER = '#FFFCF5';

/** Nilai 0 ke 1 dengan pegas. Langsung 1 jika "kurangi gerakan" aktif. */
function useEntrance(delay = 0) {
  const value = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) value.setValue(1);
      else Animated.spring(value, { toValue: 1, delay, ...motion.spring, useNativeDriver: true }).start();
    });
  }, [value, delay]);
  return value;
}

function Rise({ delay, distance = 18, style, children }) {
  const v = useEntrance(delay);
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

/** Tombol yang mengecil halus saat disentuh. kind: primary | ghost | inverse (di atas warna penuh). */
function Button({ title, onPress, kind = 'primary', s }) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (v) => Animated.spring(scale, { toValue: v, ...motion.spring, useNativeDriver: true }).start();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} onPressIn={() => to(0.96)} onPressOut={() => to(1)}>
      <Animated.View style={[s.button, s[`button_${kind}`], { transform: [{ scale }] }]}>
        <Text style={[s.buttonText, s[`buttonText_${kind}`]]}>{title}</Text>
      </Animated.View>
    </Pressable>
  );
}

/** Tautan teks kecil berhuruf kapital, untuk aksi di dalam baris. */
const Link = ({ title, onPress, s, color }) => (
  <Pressable accessibilityRole="button" onPress={onPress} hitSlop={10} style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
    <Text style={[s.link, color && { color }]}>{title}</Text>
  </Pressable>
);

/** Logo Enso terbuka tanpa SVG: lingkaran tinta dengan celah di atas, titik merah menutup celahnya. */
function Enso({ size = 28, ink, dot }) {
  const stroke = Math.max(2.5, size * 0.13);
  const d = Math.max(5, size * 0.2);
  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no">
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: size / 2, borderWidth: stroke, borderColor: ink, borderTopColor: 'transparent' }} />
      <View style={{ position: 'absolute', top: -d / 2 + stroke / 2, left: size / 2 - d / 2, width: d, height: d, borderRadius: d / 2, backgroundColor: dot }} />
    </View>
  );
}

/** Lencana kanji dalam lingkaran berwarna: ikon fitur yang serasi dengan label kanji di desktop. */
const Glyph = ({ kanji, tint, size = 38 }) => (
  <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: `${tint}22`, alignItems: 'center', justifyContent: 'center' }}>
    <Text style={{ fontFamily: SERIF, fontSize: size * 0.42, color: tint }}>{kanji}</Text>
  </View>
);

/** Baris izin: lencana, judul dan keterangan, lalu status Aktif atau aksinya. */
function Row({ kanji, tint, title, hint, on, action, onAction, last, s, c }) {
  return (
    <View style={[s.row, !last && s.rowRule]}>
      <Glyph kanji={kanji} tint={tint} size={34} />
      <View style={s.flex}>
        <Text style={s.rowTitle}>{title}</Text>
        {hint ? <Text style={s.hintSmall}>{hint}</Text> : null}
      </View>
      {on ? (
        <View style={[s.pill, { backgroundColor: `${c.matcha}22` }]}>
          <Text style={[s.pillText, { color: c.matcha }]}>Aktif</Text>
        </View>
      ) : action ? <Link title={action} onPress={onAction} s={s} /> : null}
    </View>
  );
}

/** Kepala bagian: kanji merah kecil lalu judul serif, keterangan opsional di kanan. */
const Section = ({ kanji, title, aside, s }) => (
  <View style={s.sectionHead}>
    <View style={s.flex}>
      <Text style={s.kanji}>{kanji}</Text>
      <Text style={s.sectionTitle}>{title}</Text>
    </View>
    {aside ? <Text style={s.aside}>{aside}</Text> : null}
  </View>
);

const CLIP_RESULT = {
  sent: 'Terkirim. Tempel di komputer.',
  empty: 'Clipboard HP kosong. Salin teks dulu.',
  not_paired: 'Cocokkan dulu dengan komputer.',
  unreachable: 'Komputer tidak terjangkau. Pastikan oneLink terbuka di komputer.',
  rejected: 'Komputer menolak. Coba cocokkan ulang.',
};

/** Apa saja yang bisa dilakukan dari komputer; tiap fitur dengan warnanya sendiri. */
const FEATURES = [
  ['知', 'Notifikasi', 'Baca dan balas dari komputer', 'torii'],
  ['画', 'Layar HP', 'Mirroring, rekam, screenshot', 'ai'],
  ['写', 'Galeri dan file', 'Ambil foto, kirim file', 'matcha'],
  ['文', 'SMS dan panggilan', 'Kirim SMS, angkat dan tolak panggilan', 'ochre'],
  ['器', 'Aplikasi', 'Buka app HP di komputer', 'plum'],
  ['鳴', 'Cari HP', 'Bunyikan walau mode senyap', 'teal'],
];

const pad2 = (n) => String(n).padStart(2, '0');
const clock = (sec) => `${pad2(Math.floor(sec / 60))}:${pad2(sec % 60)}`;
const REMOTE_RESULT = {
  not_paired: 'Cocokkan dulu dengan komputer.',
  unreachable: 'Laptop tidak terjangkau. Pastikan oneLink terbuka.',
  rejected: 'Laptop menolak. Coba cocokkan ulang.',
};

/**
 * Mode presentasi: tombol besar Sebelumnya dan Berikutnya, timer, catatan, dan bidang laser.
 * Geser jari di bidang laser, titik merah ikut bergerak di layar laptop. Layar HP tetap menyala selama terbuka.
 */
function Presenter({ onClose, s, c }) {
  const [sec, setSec] = useState(0);
  const [running, setRunning] = useState(false);
  const [notes, setNotes] = useState('');
  const [msg, setMsg] = useState(null);
  const [dot, setDot] = useState(null);
  const pad = useRef({ w: 1, h: 1, last: 0 });

  useEffect(() => {
    OneLink.keepAwake?.(true);
    return () => OneLink.keepAwake?.(false);
  }, []);
  useEffect(() => {
    if (!running) return undefined;
    const id = setInterval(() => setSec((v) => v + 1), 1000);
    return () => clearInterval(id);
  }, [running]);

  const send = async (action, x = 0, y = 0) => {
    const r = await OneLink.remote(action, x, y);
    setMsg(r === 'sent' ? null : REMOTE_RESULT[r] ?? 'Gagal mengirim ke laptop');
  };
  // Posisi jari 0..1 di bidang laser; dikirim paling sering tiap 33 md supaya laptop tidak kebanjiran
  const laser = (e, force) => {
    const { locationX, locationY } = e.nativeEvent;
    const x = Math.min(1, Math.max(0, locationX / pad.current.w));
    const y = Math.min(1, Math.max(0, locationY / pad.current.h));
    setDot({ x, y });
    const now = Date.now();
    if (!force && now - pad.current.last < 33) return;
    pad.current.last = now;
    send('laser', x, y);
  };
  const laserEnd = () => {
    setDot(null);
    send('laser-end');
  };

  return (
    <View style={s.presenter}>
      <View style={s.header}>
        <Pressable onPress={onClose} accessibilityRole="button" hitSlop={10}>
          <Text style={s.link}>‹ Selesai</Text>
        </Pressable>
        <Text style={s.kanji}>発表</Text>
      </View>

      <View style={s.timerRow}>
        <View>
          <Text style={s.statLabelPlain}>Waktu presentasi</Text>
          <Text style={[s.timer, running && { color: c.torii }]}>{clock(sec)}</Text>
        </View>
        <View style={s.timerActions}>
          <Button kind={running ? 'onInk' : 'primary'} title={running ? 'Jeda' : sec ? 'Lanjut' : 'Mulai'} onPress={() => setRunning(!running)} s={s} />
          <Button kind="onInk" title="Ulang" onPress={() => { setRunning(false); setSec(0); }} s={s} />
        </View>
      </View>

      <View
        style={s.laserPad}
        onLayout={(e) => { pad.current.w = e.nativeEvent.layout.width; pad.current.h = e.nativeEvent.layout.height; }}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => laser(e, true)}
        onResponderMove={(e) => laser(e)}
        onResponderRelease={laserEnd}
        onResponderTerminate={laserEnd}
        accessibilityLabel="Bidang laser. Geser jari untuk menggerakkan titik merah di layar laptop."
      >
        {dot ? (
          <View pointerEvents="none" style={[s.laserDot, { left: `${dot.x * 100}%`, top: `${dot.y * 100}%` }]} />
        ) : (
          <View pointerEvents="none" style={s.laserHint}>
            <Text style={[s.kanji, { letterSpacing: 2 }]}>光</Text>
            <Text style={s.laserText}>Geser jari di sini untuk laser</Text>
            <Text style={s.hintSmall}>Titik merah muncul di layar laptop, hilang saat jari diangkat.</Text>
          </View>
        )}
      </View>

      <View style={s.slideRow}>
        <Pressable style={({ pressed }) => [s.slideBtn, s.slidePrev, pressed && { opacity: 0.7 }]} onPress={() => send('prev')} accessibilityRole="button">
          <Text style={[s.slideArrow, { color: c.sumi }]}>‹</Text>
          <Text style={[s.slideLabel, { color: c.sumi }]}>Sebelumnya</Text>
        </Pressable>
        <Pressable style={({ pressed }) => [s.slideBtn, s.slideNext, pressed && { opacity: 0.8 }]} onPress={() => send('next')} accessibilityRole="button">
          <Text style={[s.slideArrow, { color: PAPER }]}>›</Text>
          <Text style={[s.slideLabel, { color: PAPER }]}>Berikutnya</Text>
        </Pressable>
      </View>
      {msg && <Text style={[s.note, s.center, { color: c.torii }]}>{msg}</Text>}

      <TextInput
        style={s.notes}
        value={notes}
        onChangeText={setNotes}
        placeholder="Catatan pembicara (hanya di HP ini)"
        placeholderTextColor={c.mist}
        multiline
      />
    </View>
  );
}

export default function App() {
  const scheme = useColorScheme();
  const c = scheme === 'dark' ? DARK : LIGHT;
  const s = useMemo(() => makeStyles(c), [c]);
  const device = Platform.constants ?? {};

  const [state, setState] = useState({ code: null, paired: false, notifications: false, sms: false, ringing: false, usbDebug: false, battery: -1, charging: false });
  const [answered, setAnswered] = useState(null);
  const [clipMsg, setClipMsg] = useState(null);
  const [presenting, setPresenting] = useState(false);

  const allowCalls = () => PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ANSWER_PHONE_CALLS);

  const allowSms = async () => {
    const P = PermissionsAndroid.PERMISSIONS;
    await PermissionsAndroid.requestMultiple([P.READ_SMS, P.SEND_SMS, P.READ_CONTACTS]);
  };

  const sendClipboard = async () => {
    setClipMsg('Mengirim…');
    const r = await OneLink.sendClipboard();
    setClipMsg(CLIP_RESULT[r] ?? 'Gagal mengirim');
  };

  useEffect(() => {
    const read = () => OneLink.getState().then(setState);
    read();
    const id = setInterval(read, 700);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!state.code) setAnswered(null);
  }, [state.code]);

  const answer = (match) => {
    setAnswered(match);
    OneLink.answer(match);
  };
  const waiting = state.code && answered === null;
  const paired = state.paired;
  const ready = [state.usbDebug, state.notifications, paired && state.sms, paired && state.answerCalls].filter(Boolean).length;
  const total = paired ? 4 : 2;
  const model = device.Model ?? '';

  return (
    <SafeAreaProvider>
      <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} backgroundColor={c.washi} />
      <SafeAreaView style={s.screen}>
        {presenting && paired ? <Presenter onClose={() => setPresenting(false)} s={s} c={c} /> : (
        <ScrollView contentContainerStyle={s.content}>
          {/* Kepala: logo dan nama, status ringkas di kanan */}
          <Rise style={s.header}>
            <View style={s.brand}>
              <Enso size={26} ink={c.sumi} dot={c.torii} />
              <Text style={s.wordmark}>oneLink</Text>
            </View>
            <View style={[s.status, { backgroundColor: paired ? `${c.matcha}22` : `${c.mist}1F` }]}>
              <View style={[s.statusDot, { backgroundColor: paired ? c.matcha : c.mist }]} />
              <Text style={[s.statusText, { color: paired ? c.matcha : c.mist }]}>{paired ? 'Terhubung' : 'Belum dipasangkan'}</Text>
            </View>
          </Rise>

          {/* Cari HP: blok merah penuh, karena perlu ditanggapi sekarang */}
          {state.ringing && (
            <Rise style={s.alert}>
              <View style={s.alertHead}>
                <Glyph kanji="鳴" tint={PAPER} size={36} />
                <View style={s.flex}>
                  <Text style={s.alertTitle}>HP ini sedang dicari</Text>
                  <Text style={s.alertHint}>Alarm berbunyi 30 detik dari oneLink di komputer.</Text>
                </View>
              </View>
              <Button kind="inverse" title="Hentikan bunyi" onPress={() => OneLink.stopRing()} s={s} />
            </Rise>
          )}

          {/* Kartu utama: tinta gelap saat terhubung, merah lembut saat belum */}
          {paired ? (
            <Rise delay={40} style={s.inkCard}>
              <View style={s.inkTop}>
                <View style={s.flex}>
                  <Text style={[s.kanji, { color: c.torii }]}>接続中</Text>
                  <Text style={s.inkTitle}>Terhubung ke komputer</Text>
                  <Text style={s.inkHint}>Lewat kabel atau WiFi, selama oneLink di komputer terbuka.</Text>
                </View>
                <Enso size={54} ink={c.onInk} dot={c.torii} />
              </View>
              <View style={s.inkStats}>
                <View style={s.stat}>
                  <Text style={s.statLabel}>HP</Text>
                  <Text style={s.statValue} numberOfLines={1}>{model || 'Android'}</Text>
                </View>
                <View style={s.stat}>
                  <Text style={s.statLabel}>Android</Text>
                  <Text style={s.statValue}>{device.Release ?? '–'}</Text>
                </View>
                <View style={s.stat}>
                  <Text style={s.statLabel}>Baterai</Text>
                  <Text style={s.statValue}>{state.battery >= 0 ? `${state.battery}%${state.charging ? ' ⚡' : ''}` : '–'}</Text>
                  {state.battery >= 0 && (
                    <View style={s.bar}><View style={[s.barFill, { width: `${state.battery}%`, backgroundColor: state.battery <= 15 ? c.torii : c.matcha }]} /></View>
                  )}
                </View>
              </View>
            </Rise>
          ) : (
            <Rise delay={40} style={[s.sheet, { backgroundColor: `${c.torii}14`, borderColor: `${c.torii}40` }]}>
              <View style={s.inkTop}>
                <View style={s.flex}>
                  <Text style={s.kanji}>未接続</Text>
                  <Text style={s.sectionTitle}>Pasangkan dengan komputer</Text>
                </View>
                <Enso size={44} ink={c.line} dot={c.torii} />
              </View>
              {[
                'Buka oneLink di komputer.',
                'Sambungkan HP lewat kabel USB, atau Proses debug nirkabel.',
                'Tekan Cocokkan kode di komputer. Kodenya muncul di sini.',
              ].map((t, i) => (
                <View key={t} style={s.step}>
                  <View style={[s.stepNo, { backgroundColor: c.torii }]}><Text style={s.stepNoText}>{i + 1}</Text></View>
                  <Text style={[s.hint, s.flex]}>{t}</Text>
                </View>
              ))}
            </Rise>
          )}

          {/* Aksi cepat: kirim clipboard */}
          {paired && (
            <Rise delay={90} style={[s.sheet, s.quick]}>
              <Glyph kanji="転" tint={c.ai} size={44} />
              <View style={s.flex}>
                <Text style={s.rowTitle}>Kirim clipboard ke komputer</Text>
                <Text style={s.hintSmall}>{clipMsg ?? 'Salin teks, lalu tekan Kirim. Gambar: Bagikan > Kirim ke PC.'}</Text>
              </View>
              <Button title="Kirim" onPress={sendClipboard} s={s} />
            </Rise>
          )}

          {/* Mode presentasi dan Lanjut di laptop */}
          {paired && (
            <Rise delay={110} style={s.duo}>
              <Pressable style={({ pressed }) => [s.duoCard, { backgroundColor: c.ochre }, pressed && { opacity: 0.85 }]} onPress={() => setPresenting(true)} accessibilityRole="button">
                <Text style={[s.duoKanji, { color: PAPER }]}>発表</Text>
                <Text style={[s.duoTitle, { color: PAPER }]}>Mode presentasi</Text>
                <Text style={[s.hintSmall, { color: PAPER, opacity: 0.85 }]}>Ganti slide dan laser dari HP</Text>
              </Pressable>
              <View style={[s.duoCard, { backgroundColor: `${c.teal}18`, borderWidth: 1, borderColor: `${c.teal}40` }]}>
                <Text style={[s.duoKanji, { color: c.teal }]}>続き</Text>
                <Text style={s.duoTitle}>Lanjut di laptop</Text>
                <Text style={s.hintSmall}>Di YouTube atau browser: Bagikan, lalu Buka di laptop</Text>
              </View>
            </Rise>
          )}

          {/* Fitur: kisi dua kolom, tiap ubin dengan warna aksennya */}
          <Rise delay={140}>
            <Section kanji="機能" title="Dari komputer kamu bisa" s={s} />
            <View style={s.grid}>
              {FEATURES.map(([kanji, title, hint, tone]) => (
                <View key={title} style={[s.tile, { backgroundColor: `${c[tone]}14`, borderColor: `${c[tone]}33` }]}>
                  <Glyph kanji={kanji} tint={c[tone]} size={36} />
                  <Text style={s.tileTitle}>{title}</Text>
                  <Text style={s.hintSmall}>{hint}</Text>
                </View>
              ))}
            </View>
          </Rise>

          {/* Izin: daftar dengan status, berapa yang sudah aktif di kanan */}
          <Rise delay={190} style={s.sheet}>
            <Section kanji="設定" title="Izin" aside={`${ready} dari ${total} aktif`} s={s} />
            <Row s={s} c={c} kanji="開" tint={c.ai} title="Debug USB"
              hint={state.usbDebug ? null : 'Ketuk Nomor Versi 7 kali, lalu nyalakan USB debugging.'}
              on={state.usbDebug} action="Buka" onAction={() => OneLink.openSettings('developer')} />
            <Row s={s} c={c} kanji="通" tint={c.torii} title="Notifikasi ke komputer"
              hint={state.notifications ? null : 'Agar notifikasi dan panggilan tampil di komputer.'}
              on={state.notifications} action="Atur" onAction={() => OneLink.openSettings('notifications')} last={!paired} />
            {paired && (
              <Row s={s} c={c} kanji="文" tint={c.ochre} title="SMS di komputer"
                hint={state.sms ? null : 'Membaca dan mengirim SMS dari komputer.'}
                on={state.sms} action="Izinkan" onAction={allowSms} />
            )}
            {paired && (
              <Row s={s} c={c} kanji="受" tint={c.matcha} title="Angkat panggilan dari laptop"
                hint={state.answerCalls ? null : 'Agar tombol Angkat di laptop bisa menjawab panggilan.'}
                on={state.answerCalls} action="Izinkan" onAction={allowCalls} last />
            )}
          </Rise>

          {paired && (
            <View style={s.footer}>
              <Link color={c.mist} title="Lupakan komputer" onPress={() => OneLink.forget()} s={s} />
            </View>
          )}
        </ScrollView>
        )}

        {/* Pencocokan kode: lembar dari bawah, angka dalam dua kelompok supaya mudah dibandingkan */}
        {state.code && (
          <View style={s.backdrop}>
            <Rise key={state.code} distance={320} style={s.codeSheet}>
              <View style={s.grabber} />
              <Text style={s.kanji}>照合</Text>
              <Text style={s.codeTitle}>Cocokkan kode</Text>
              <Text style={[s.hint, s.center]}>Pastikan angka ini sama dengan yang tampil di komputer.</Text>
              <View style={s.digits}>
                {[...state.code].map((d, i) => (
                  <Rise key={i} delay={150 + i * 55} style={[s.digit, i === 3 && { marginLeft: space.m }]}>
                    <Text style={s.digitText}>{d}</Text>
                  </Rise>
                ))}
              </View>
              {waiting ? (
                <View style={s.codeActions}>
                  <View style={s.flex}><Button kind="ghost" title="Tidak cocok" onPress={() => answer(false)} s={s} /></View>
                  <View style={s.flex}><Button title="Cocok" onPress={() => answer(true)} s={s} /></View>
                </View>
              ) : (
                <Text style={s.note}>{answered ? 'Menunggu komputer…' : 'Dibatalkan.'}</Text>
              )}
            </Rise>
          </View>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const makeStyles = (c) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.washi },
  content: { paddingHorizontal: 20, paddingTop: space.m, paddingBottom: space.xl, gap: space.m },
  flex: { flex: 1 },
  center: { textAlign: 'center' },

  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  wordmark: { fontFamily: SERIF, fontSize: 24, color: c.sumi, letterSpacing: 0.3 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 5, paddingHorizontal: 10, borderRadius: 999 },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { fontSize: 12, fontWeight: '700' },

  alert: { backgroundColor: c.torii, borderRadius: radius.l, padding: space.l, gap: space.m },
  alertHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  alertTitle: { color: PAPER, fontSize: 17, fontWeight: '700' },
  alertHint: { color: PAPER, opacity: 0.85, lineHeight: 20 },

  inkCard: { backgroundColor: c.ink, borderRadius: radius.l, padding: space.l, gap: space.l },
  inkTop: { flexDirection: 'row', alignItems: 'flex-start', gap: space.m },
  inkTitle: { fontFamily: SERIF, fontSize: 24, lineHeight: 32, color: c.onInk },
  inkHint: { color: c.onInk, opacity: 0.7, lineHeight: 20, marginTop: 2 },
  inkStats: { flexDirection: 'row', borderTopWidth: 1, borderColor: `${c.onInk}22`, paddingTop: space.m, gap: space.m },
  stat: { flex: 1, gap: 3 },
  statLabel: { color: c.onInk, opacity: 0.6, fontSize: 11, letterSpacing: 1.2, textTransform: 'uppercase' },
  statValue: { color: c.onInk, fontFamily: SERIF, fontSize: 17 },
  bar: { height: 3, borderRadius: 2, backgroundColor: `${c.onInk}22`, overflow: 'hidden', marginTop: 4 },
  barFill: { height: '100%' },

  sheet: { backgroundColor: c.paper, borderRadius: radius.l, borderWidth: 1, borderColor: c.line, padding: space.l, gap: space.s },
  quick: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: space.m },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: 4 },
  stepNo: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  stepNoText: { color: PAPER, fontSize: 12, fontWeight: '700' },

  sectionHead: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: space.s },
  kanji: { color: c.torii, fontFamily: SERIF, fontSize: 12, letterSpacing: 4 },
  sectionTitle: { fontFamily: SERIF, fontSize: 20, lineHeight: 28, color: c.sumi },
  aside: { color: c.mist, fontSize: 12, paddingBottom: 4 },
  hint: { color: c.mist, fontSize: 14, lineHeight: 21 },
  hintSmall: { color: c.mist, fontSize: 12.5, lineHeight: 18 },
  note: { color: c.sumi, fontSize: 13, lineHeight: 19 },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { width: '48%', flexGrow: 1, borderRadius: 18, borderWidth: 1, padding: 14, gap: 6 },
  tileTitle: { color: c.sumi, fontSize: 14.5, fontWeight: '700', marginTop: 4 },

  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  rowRule: { borderBottomWidth: 1, borderColor: c.line },
  rowTitle: { color: c.sumi, fontSize: 15, fontWeight: '700', marginBottom: 2 },
  pill: { paddingVertical: 4, paddingHorizontal: 10, borderRadius: 999 },
  pillText: { fontSize: 12, fontWeight: '700' },
  link: { color: c.torii, fontSize: 12, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase' },

  footer: { alignItems: 'center', marginTop: space.s },

  button: { borderRadius: radius.m, paddingVertical: 12, paddingHorizontal: 20, alignItems: 'center' },
  button_primary: { backgroundColor: c.torii },
  button_ghost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: c.line },
  button_inverse: { backgroundColor: PAPER },
  button_onInk: { backgroundColor: 'transparent', borderWidth: 1, borderColor: `${c.onInk}40` },
  buttonText: { fontWeight: '700', fontSize: 15 },
  buttonText_primary: { color: PAPER },
  buttonText_ghost: { color: c.sumi },
  buttonText_inverse: { color: '#B23A2E' },
  buttonText_onInk: { color: c.onInk },

  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(21,20,19,0.5)', justifyContent: 'flex-end' },
  codeSheet: { backgroundColor: c.paper, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: space.l, paddingTop: 10, paddingBottom: space.xl, gap: 8, alignItems: 'center' },
  grabber: { width: 40, height: 4, borderRadius: 2, backgroundColor: c.line, marginBottom: space.s },
  codeTitle: { fontFamily: SERIF, fontSize: 24, lineHeight: 32, color: c.sumi },
  digits: { flexDirection: 'row', gap: 8, marginVertical: space.m },
  digit: { width: 44, height: 58, borderRadius: 12, backgroundColor: c.washi, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center' },
  digitText: { fontFamily: SERIF, fontSize: 30, color: c.sumi },
  codeActions: { flexDirection: 'row', gap: space.m, alignSelf: 'stretch' },

  duo: { flexDirection: 'row', gap: 10 },
  duoCard: { flex: 1, borderRadius: 18, padding: 14, gap: 4, minHeight: 118 },
  duoKanji: { fontFamily: SERIF, fontSize: 13, letterSpacing: 3 },
  duoTitle: { color: c.sumi, fontFamily: SERIF, fontSize: 18, lineHeight: 24, marginTop: 6 },

  presenter: { flex: 1, backgroundColor: c.washi, paddingHorizontal: 20, paddingTop: space.m, paddingBottom: space.l, gap: space.m },
  timerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: c.ink, borderRadius: radius.l, padding: space.l },
  statLabelPlain: { color: c.onInk, opacity: 0.6, fontSize: 11, letterSpacing: 1.2, textTransform: 'uppercase' },
  timer: { color: c.onInk, fontFamily: SERIF, fontSize: 40, lineHeight: 48, fontVariant: ['tabular-nums'] },
  timerActions: { gap: 8, width: 104 },
  laserPad: { flex: 1, minHeight: 180, borderRadius: radius.l, borderWidth: 1, borderColor: `${c.torii}40`, backgroundColor: `${c.torii}0D`, overflow: 'hidden', justifyContent: 'center' },
  laserHint: { alignItems: 'center', gap: 6, paddingHorizontal: space.l },
  laserText: { color: c.sumi, fontSize: 15, fontWeight: '700' },
  laserDot: { position: 'absolute', width: 22, height: 22, marginLeft: -11, marginTop: -11, borderRadius: 11, backgroundColor: '#FF3B30', shadowColor: '#FF3B30', shadowOpacity: 0.9, shadowRadius: 12, elevation: 8 },
  slideRow: { flexDirection: 'row', gap: 10 },
  slideBtn: { flex: 1, height: 112, borderRadius: radius.l, alignItems: 'center', justifyContent: 'center' },
  slidePrev: { backgroundColor: c.paper, borderWidth: 1, borderColor: c.line },
  slideNext: { backgroundColor: c.torii, flex: 1.6 },
  slideArrow: { fontFamily: SERIF, fontSize: 44, lineHeight: 48 },
  slideLabel: { fontSize: 13, fontWeight: '700', letterSpacing: 0.5 },
  notes: { minHeight: 76, maxHeight: 120, borderRadius: radius.m, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, color: c.sumi, padding: 12, fontSize: 14, lineHeight: 20, textAlignVertical: 'top' },
});
