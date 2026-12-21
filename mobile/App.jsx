// App oneLink di HP: status sambungan, kode pencocokan, izin, kirim clipboard, mode presentasi, dan Cari HP.
// Gaya editorial yang sama dengan desktop: kertas washi, judul serif, tanda bagian berkanji, garis tipis,
// satu aksen merah. Warna lain hanya untuk status (tersambung, aktif, baterai lemah), bukan hiasan.
// Mode presentasi (ganti slide, timer, catatan, laser) ada di layar Presenter di bawah.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, NativeModules, PermissionsAndroid, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View,
  useColorScheme,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import theme from '../shared/theme';

const { OneLink } = NativeModules;
const { space, motion } = theme;

// Palet gelap sama dengan variabel --c-* di desktop (styles.css)
const LIGHT = { ...theme.color };
const DARK = {
  washi: '#151413', paper: '#1F1D1B', sumi: '#ECE5D8', mist: '#A39C90', line: '#34302B',
  torii: '#D65A4C', ai: '#6A8BBE', matcha: '#8BAE6C',
};
const SERIF = 'serif';
const PAPER = '#FFFCF5';
const HAIR = StyleSheet.hairlineWidth * 2;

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

function Rise({ delay, distance = 14, style, children }) {
  const v = useEntrance(delay);
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

/** Denyut pelan untuk titik sambungan. Diam jika "kurangi gerakan" aktif. */
function usePulse(on) {
  const v = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!on) { v.setValue(1); return undefined; }
    let loop;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) return;
      loop = Animated.loop(Animated.sequence([
        Animated.timing(v, { toValue: 0.35, duration: 1100, useNativeDriver: true }),
        Animated.timing(v, { toValue: 1, duration: 1100, useNativeDriver: true }),
      ]));
      loop.start();
    });
    return () => loop?.stop();
  }, [on, v]);
  return v;
}

/** Tombol yang mengecil halus saat disentuh. kind: primary | ghost | inverse (di atas merah). */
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

/** Aksi teks kecil berhuruf kapital, dengan panah tipis. */
const Act = ({ title, onPress, s, color, arrow = true }) => (
  <Pressable accessibilityRole="button" onPress={onPress} hitSlop={12} style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
    <Text style={[s.act, color && { color }]}>{title}{arrow ? '  →' : ''}</Text>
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

/** Ombak seigaiha dari garis: setengah lingkaran bertumpuk, motif yang sama dengan bilah samping desktop. */
function Waves({ c }) {
  const centers = [[0, 0], [56, 0], [112, 0], [28, 22], [84, 22]];
  return (
    <View style={{ position: 'absolute', right: -24, top: -4, width: 168, height: 80 }} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no">
      {centers.map(([x, y]) => [52, 36, 20].map((d) => (
        <View key={`${x}-${y}-${d}`} style={{ position: 'absolute', left: x + (56 - d) / 2, top: y + (56 - d) / 2, width: d, height: d, borderRadius: d / 2,
          borderWidth: 1, borderColor: c.line, borderBottomColor: 'transparent', backgroundColor: d === 52 ? c.washi : 'transparent' }} />
      )))}
    </View>
  );
}

/**
 * Gambar garis HP dan laptop. Tersambung: garis utuh dengan titik merah yang berdenyut.
 * Belum: garis putus-putus yang terputus di tengah.
 */
function LinkArt({ paired, c, s }) {
  const pulse = usePulse(paired);
  const ink = c.sumi;
  return (
    <View style={s.art} accessibilityElementsHidden importantForAccessibility="no">
      <View style={s.artCol}>
        <View style={[s.phone, { borderColor: ink }]}>
          <View style={[s.phoneSpeaker, { backgroundColor: ink }]} />
          <View style={[s.phoneLine, { backgroundColor: paired ? c.torii : c.line, width: 14 }]} />
          <View style={[s.phoneLine, { backgroundColor: c.line, width: 18 }]} />
          <View style={[s.phoneLine, { backgroundColor: c.line, width: 10 }]} />
        </View>
        <Text style={s.artLabel}>HP ini</Text>
      </View>

      <View style={s.wire}>
        {paired ? (
          <>
            <View style={[s.wireLine, { backgroundColor: ink }]} />
            <Animated.View style={[s.wireDot, { backgroundColor: c.torii, opacity: pulse }]} />
          </>
        ) : (
          <View style={s.dashRow}>
            {Array.from({ length: 9 }, (_, i) => (
              <View key={i} style={[s.dash, { backgroundColor: i === 4 ? 'transparent' : c.mist }]} />
            ))}
          </View>
        )}
      </View>

      <View style={s.artCol}>
        <View style={[s.laptop, { borderColor: ink }]}>
          <View style={[s.lapBar, { backgroundColor: paired ? c.torii : c.line }]} />
          <View style={[s.lapText, { backgroundColor: c.line, width: 44 }]} />
          <View style={[s.lapText, { backgroundColor: c.line, width: 30 }]} />
        </View>
        <View style={[s.lapBase, { backgroundColor: ink }]} />
        <Text style={s.artLabel}>Laptop</Text>
      </View>
    </View>
  );
}

/** Tanda bagian: kanji merah, label kapital kecil, garis tipis sampai tepi, keterangan opsional. */
const Mark = ({ kanji, label, aside, s }) => (
  <View style={s.mark}>
    <Text style={s.markKanji}>{kanji}</Text>
    <Text style={s.markLabel}>{label}</Text>
    <View style={s.markRule} />
    {aside ? <Text style={s.markAside}>{aside}</Text> : null}
  </View>
);

/** Baris izin: lingkaran status (penuh = aktif), judul dan keterangan, lalu Aktif atau aksinya. */
function Permission({ title, hint, on, action, onAction, last, s, c }) {
  return (
    <View style={[s.perm, !last && s.rule]}>
      <View style={[s.permDot, on ? { backgroundColor: c.matcha, borderColor: c.matcha } : { borderColor: c.mist }]} />
      <View style={s.flex}>
        <Text style={s.rowTitle}>{title}</Text>
        {!on && hint ? <Text style={s.hintSmall}>{hint}</Text> : null}
      </View>
      {on ? <Text style={[s.state, { color: c.matcha }]}>Aktif</Text> : <Act title={action} onPress={onAction} s={s} />}
    </View>
  );
}

const CLIP_RESULT = {
  sent: 'Terkirim. Tempel di komputer.',
  empty: 'Clipboard HP kosong. Salin teks dulu.',
  not_paired: 'Cocokkan dulu dengan komputer.',
  unreachable: 'Komputer tidak terjangkau. Pastikan oneLink terbuka di komputer.',
  rejected: 'Komputer menolak. Coba cocokkan ulang.',
};

/** Yang bisa dilakukan dari laptop: indeks bergaya daftar isi, bukan ubin. */
const FEATURES = [
  ['知', 'Notifikasi', 'baca dan balas'],
  ['画', 'Layar HP', 'mirroring dan rekam'],
  ['写', 'Galeri dan file', 'ambil dan kirim'],
  ['文', 'SMS dan panggilan', 'kirim, angkat, tolak'],
  ['器', 'Aplikasi', 'buka di komputer'],
  ['鳴', 'Cari HP', 'bunyi walau senyap'],
];

const pad2 = (n) => String(n).padStart(2, '0');
const clock = (sec) => `${pad2(Math.floor(sec / 60))}:${pad2(sec % 60)}`;
const REMOTE_RESULT = {
  not_paired: 'Cocokkan dulu dengan komputer.',
  unreachable: 'Laptop tidak terjangkau. Pastikan oneLink terbuka.',
  rejected: 'Laptop menolak. Coba cocokkan ulang.',
};

/**
 * Mode presentasi: timer besar, bidang laser berbingkai seperti slide, tombol Sebelumnya dan Berikutnya, catatan.
 * Geser jari di bidang laser, titik merah ikut bergerak di layar laptop. Layar HP tetap menyala selama terbuka.
 */
function Presenter({ onClose, online, s, c }) {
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
  const corners = [
    { top: 10, left: 10, borderTopWidth: 1.5, borderLeftWidth: 1.5 },
    { top: 10, right: 10, borderTopWidth: 1.5, borderRightWidth: 1.5 },
    { bottom: 10, left: 10, borderBottomWidth: 1.5, borderLeftWidth: 1.5 },
    { bottom: 10, right: 10, borderBottomWidth: 1.5, borderRightWidth: 1.5 },
  ];

  return (
    <View style={s.presenter}>
      <View style={s.topBar}>
        <Act title="‹ Selesai" onPress={onClose} s={s} arrow={false} />
        <Text style={s.markLabel}>発表 · Presentasi</Text>
      </View>

      {!online && (
        <View style={s.lostBand}>
          <View style={[s.statusDot, { backgroundColor: c.torii }]} />
          <Text style={[s.note, s.flex]}>Sambungan ke laptop terputus. Tombol aktif lagi begitu tersambung.</Text>
        </View>
      )}

      {/* Timer: angka serif besar, kontrolnya teks kecil di bawah */}
      <View style={[s.timerBlock, s.rule]}>
        <Text style={[s.timer, running && { color: c.torii }]}>{clock(sec)}</Text>
        <View style={s.timerActs}>
          <Act title={running ? 'Jeda' : sec ? 'Lanjut' : 'Mulai'} onPress={() => setRunning(!running)} s={s} arrow={false} />
          <Text style={s.sep}>·</Text>
          <Act title="Ulang" color={c.mist} onPress={() => { setRunning(false); setSec(0); }} s={s} arrow={false} />
          <View style={s.flex} />
          <Text style={s.hintSmall}>{running ? 'Berjalan' : sec ? 'Dijeda' : 'Siap'}</Text>
        </View>
      </View>

      {/* Bidang laser: bingkai slide dengan tanda sudut dan kisi samar */}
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
        {[1, 2].map((i) => <View key={`v${i}`} pointerEvents="none" style={[s.gridV, { left: `${(i * 100) / 3}%` }]} />)}
        <View pointerEvents="none" style={[s.gridH, { top: '50%' }]} />
        {corners.map((st, i) => <View key={i} pointerEvents="none" style={[s.corner, st]} />)}
        {dot ? (
          <View pointerEvents="none" style={[s.laserDot, { left: `${dot.x * 100}%`, top: `${dot.y * 100}%` }]} />
        ) : (
          <View pointerEvents="none" style={s.laserHint}>
            <Text style={s.laserTitle}>Geser jari di sini</Text>
            <Text style={[s.hintSmall, s.center]}>Titik laser merah muncul di layar laptop,{'\n'}hilang saat jari diangkat.</Text>
          </View>
        )}
      </View>

      <View style={s.slideRow}>
        <Pressable style={({ pressed }) => [s.slideBtn, s.slidePrev, pressed && { opacity: 0.6 }]} onPress={() => send('prev')} accessibilityRole="button" accessibilityLabel="Slide sebelumnya">
          <Text style={[s.slideArrow, { color: c.sumi }]}>‹</Text>
        </Pressable>
        <Pressable style={({ pressed }) => [s.slideBtn, s.slideNext, pressed && { opacity: 0.8 }]} onPress={() => send('next')} accessibilityRole="button">
          <Text style={[s.slideLabel, { color: PAPER }]}>Berikutnya</Text>
          <Text style={[s.slideArrow, { color: PAPER }]}>›</Text>
        </Pressable>
      </View>
      {msg && <Text style={[s.note, s.center, { color: c.torii }]}>{msg}</Text>}

      <View style={s.notesWrap}>
        <Text style={s.markLabel}>Catatan</Text>
        <TextInput
          style={s.notes}
          value={notes}
          onChangeText={setNotes}
          placeholder="Hanya tersimpan di layar ini"
          placeholderTextColor={c.mist}
          multiline
        />
      </View>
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
  const [checking, setChecking] = useState(false);

  const allowCalls = () => PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ANSWER_PHONE_CALLS);
  const allowSms = async () => {
    const P = PermissionsAndroid.PERMISSIONS;
    await PermissionsAndroid.requestMultiple([P.READ_SMS, P.SEND_SMS, P.READ_CONTACTS]);
  };

  // Cek sekarang: periksa sambungan ke laptop saat itu juga (biasanya juga diperiksa otomatis tiap 2 detik)
  const checkNow = async () => {
    setChecking(true);
    const link = await OneLink.checkLink();
    setState((st) => ({ ...st, link }));
    setChecking(false);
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
  // Dipasangkan belum tentu tersambung: laptop bisa mati atau kabel/WiFi putus. Status ini diperiksa di latar oleh app.
  const link = paired ? (state.link ?? 'unknown') : 'unpaired';
  const online = link === 'connected';
  const STATUS = {
    connected: ['Tersambung', c.matcha, true],
    offline: ['Tidak terhubung', c.mist, false],
    rejected: ['Ditolak laptop', c.torii, false],
    unknown: ['Memeriksa…', c.mist, false],
    unpaired: ['Belum dipasangkan', c.mist, false],
  };
  const [statusText, statusColor, statusFilled] = STATUS[link] ?? STATUS.unknown;
  const ready = [state.usbDebug, state.notifications, paired && state.sms, paired && state.answerCalls].filter(Boolean).length;
  const total = paired ? 4 : 2;
  const model = device.Model ?? 'HP ini';
  const lowBattery = state.battery >= 0 && state.battery <= 15;

  return (
    <SafeAreaProvider>
      <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} backgroundColor={c.washi} />
      <SafeAreaView style={s.screen}>
        {presenting && paired ? <Presenter onClose={() => setPresenting(false)} online={online || link === 'unknown'} s={s} c={c} /> : (
        <ScrollView contentContainerStyle={s.content}>
          {/* Kepala: logo, nama, status sebagai teks */}
          <Rise style={s.header}>
            <View style={s.brand}>
              <Enso size={22} ink={c.sumi} dot={c.torii} />
              <Text style={s.wordmark}>oneLink</Text>
            </View>
            <View style={s.status} accessibilityLiveRegion="polite">
              <View style={[s.statusDot, statusFilled ? { backgroundColor: statusColor } : { borderWidth: 1.5, borderColor: statusColor }]} />
              <Text style={[s.statusText, { color: statusColor }]}>{statusText}</Text>
            </View>
          </Rise>

          {/* Cari HP: pita merah, karena perlu ditanggapi sekarang */}
          {state.ringing && (
            <Rise style={s.alert}>
              <Text style={s.alertKanji}>鳴</Text>
              <View style={s.flex}>
                <Text style={s.alertTitle}>HP ini sedang dicari</Text>
                <Text style={s.alertHint}>Alarm berbunyi 30 detik dari laptop.</Text>
              </View>
              <Button kind="inverse" title="Hentikan" onPress={() => OneLink.stopRing()} s={s} />
            </Rise>
          )}

          {/* Bagian utama: judul serif besar, gambar garis sambungan, lalu angka-angka HP */}
          <Rise delay={40} style={s.hero}>
            <Waves c={c} />
            <Text style={s.eyebrow}>{!paired ? '縁 · Langkah pertama' : online ? '縁 · Terhubung' : link === 'unknown' ? '縁 · Memeriksa' : link === 'rejected' ? '縁 · Ditolak' : '縁 · Terputus'}</Text>
            <Text style={s.headline}>
              {paired ? model : 'Hubungkan'}{'\n'}
              <Text style={s.headlineSoft}>
                {!paired ? 'HP ini ke laptop.' : online ? 'tersambung ke laptop.' : link === 'rejected' ? 'tidak dikenali laptop.' : link === 'unknown' ? 'memeriksa laptop…' : 'belum terhubung ke laptop.'}
              </Text>
            </Text>
            <LinkArt paired={online} c={c} s={s} />

            {/* Dipasangkan tapi laptop tidak terjangkau: penyebab umum dan Cek sekarang */}
            {paired && (link === 'offline' || link === 'rejected') && (
              <View style={s.offline}>
                <Text style={s.note}>
                  {link === 'rejected'
                    ? 'Laptop menjawab, tapi tidak mengenali HP ini. Cocokkan ulang dari laptop: Sambung, lalu Cocokkan kode.'
                    : 'Laptop mati, oneLink di laptop tertutup, atau kabel dan WiFi terputus. Status berubah sendiri begitu laptop terjangkau lagi.'}
                </Text>
                <Act title={checking ? 'Memeriksa…' : 'Cek sekarang'} onPress={checking ? undefined : checkNow} s={s} arrow={!checking} />
              </View>
            )}

            {paired ? (
              <View style={s.facts}>
                <View style={s.fact}>
                  <Text style={s.factLabel}>Baterai</Text>
                  <Text style={[s.factValue, lowBattery && { color: c.torii }]}>{state.battery >= 0 ? `${state.battery}%` : '–'}</Text>
                  {state.battery >= 0 && (
                    <View style={s.meter}><View style={[s.meterFill, { width: `${state.battery}%`, backgroundColor: lowBattery ? c.torii : c.matcha }]} /></View>
                  )}
                </View>
                <View style={[s.fact, s.factRule]}>
                  <Text style={s.factLabel}>Daya</Text>
                  <Text style={s.factValue}>{state.charging ? 'Mengisi' : 'Baterai'}</Text>
                </View>
                <View style={[s.fact, s.factRule]}>
                  <Text style={s.factLabel}>Android</Text>
                  <Text style={s.factValue}>{device.Release ?? '–'}</Text>
                </View>
              </View>
            ) : (
              <View style={s.steps}>
                {[
                  ['一', 'Buka oneLink di laptop.'],
                  ['二', 'Sambungkan HP lewat kabel USB, atau nyalakan Proses debug nirkabel.'],
                  ['三', 'Tekan Cocokkan kode di laptop. Kodenya muncul di sini.'],
                ].map(([n, t], i) => (
                  <View key={n} style={[s.stepRow, i < 2 && s.rule]}>
                    <Text style={s.stepNo}>{n}</Text>
                    <Text style={[s.note, s.flex]}>{t}</Text>
                  </View>
                ))}
              </View>
            )}
          </Rise>

          {/* Lakukan sekarang: presentasi sebagai baris utama, lalu clipboard dan Lanjut di laptop */}
          {paired && online && (
            <Rise delay={90}>
              <Mark kanji="操作" label="Lakukan sekarang" s={s} />
              <Pressable onPress={() => setPresenting(true)} accessibilityRole="button" style={({ pressed }) => [s.lead, pressed && { opacity: 0.7 }]}>
                <View style={s.flex}>
                  <Text style={s.leadKanji}>発表</Text>
                  <Text style={s.leadTitle}>Mode presentasi</Text>
                  <Text style={s.hintSmall}>Ganti slide, timer, catatan, dan laser merah di layar laptop.</Text>
                </View>
                <Text style={s.leadArrow}>→</Text>
              </Pressable>
              <View style={[s.item, s.rule]}>
                <View style={s.flex}>
                  <Text style={s.rowTitle}>Kirim clipboard</Text>
                  <Text style={s.hintSmall}>{clipMsg ?? 'Teks yang kamu salin di HP, langsung ke laptop.'}</Text>
                </View>
                <Act title="Kirim" onPress={sendClipboard} s={s} />
              </View>
              <View style={s.item}>
                <View style={s.flex}>
                  <Text style={s.rowTitle}>Lanjut di laptop</Text>
                  <Text style={s.hintSmall}>
                    Di YouTube atau browser, tekan <Text style={s.em}>Bagikan › Buka di laptop</Text>. Video lanjut dari detik yang sama.
                  </Text>
                </View>
              </View>
            </Rise>
          )}

          {/* Dari laptop: indeks berkanji */}
          <Rise delay={140}>
            <Mark kanji="機能" label="Dari laptop kamu bisa" s={s} />
            {FEATURES.map(([kanji, title, hint], i) => (
              <View key={title} style={[s.index, i < FEATURES.length - 1 && s.rule]}>
                <Text style={s.indexKanji}>{kanji}</Text>
                <Text style={s.indexTitle}>{title}</Text>
                <Text style={s.indexHint}>{hint}</Text>
              </View>
            ))}
          </Rise>

          {/* Izin: lingkaran penuh berarti aktif */}
          <Rise delay={190}>
            <Mark kanji="設定" label="Izin" aside={`${ready} / ${total}`} s={s} />
            <Permission s={s} c={c} title="Debug USB"
              hint="Ketuk Nomor Versi 7 kali, lalu nyalakan USB debugging."
              on={state.usbDebug} action="Buka" onAction={() => OneLink.openSettings('developer')} />
            <Permission s={s} c={c} title="Notifikasi ke laptop"
              hint="Agar notifikasi dan panggilan tampil di laptop."
              on={state.notifications} action="Atur" onAction={() => OneLink.openSettings('notifications')} last={!paired} />
            {paired && (
              <Permission s={s} c={c} title="SMS di laptop"
                hint="Membaca dan mengirim SMS dari laptop."
                on={state.sms} action="Izinkan" onAction={allowSms} />
            )}
            {paired && (
              <Permission s={s} c={c} title="Angkat panggilan dari laptop"
                hint="Agar tombol Angkat di laptop bisa menjawab panggilan."
                on={state.answerCalls} action="Izinkan" onAction={allowCalls} last />
            )}
          </Rise>

          <View style={s.colophon}>
            {paired ? <Act title="Lupakan laptop" color={c.mist} onPress={() => OneLink.forget()} s={s} arrow={false} /> : <View />}
            <Text style={s.colophonText}>oneLink · 縁</Text>
          </View>
        </ScrollView>
        )}

        {/* Pencocokan kode: lembar dari bawah, angka serif besar bergaris bawah, dua kelompok */}
        {state.code && (
          <View style={s.backdrop}>
            <Rise key={state.code} distance={320} style={s.codeSheet}>
              <View style={s.grabber} />
              <Text style={s.eyebrow}>照合 · Cocokkan kode</Text>
              <Text style={[s.codeTitle, s.center]}>Sama dengan angka{'\n'}di laptop?</Text>
              <View style={s.digits}>
                {[...state.code].map((d, i) => (
                  <Rise key={i} delay={150 + i * 55} style={[s.digit, i === 3 && { marginLeft: 22 }]}>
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
                <Text style={s.note}>{answered ? 'Menunggu laptop…' : 'Dibatalkan.'}</Text>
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
  content: { paddingHorizontal: 24, paddingTop: space.m, paddingBottom: space.xl, gap: 30 },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  rule: { borderBottomWidth: HAIR, borderColor: c.line },

  alert: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: c.torii, borderRadius: 4, paddingHorizontal: 18, paddingVertical: 16, marginBottom: -10 },
  alertKanji: { fontFamily: SERIF, fontSize: 30, color: PAPER },
  alertTitle: { color: PAPER, fontFamily: SERIF, fontSize: 18 },
  alertHint: { color: PAPER, opacity: 0.85, fontSize: 12.5, marginTop: 2 },

  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  wordmark: { fontFamily: SERIF, fontSize: 21, color: c.sumi, letterSpacing: 0.2 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: 12, fontWeight: '700', letterSpacing: 0.4 },

  hero: { gap: 6 },
  offline: { gap: 10, alignItems: 'flex-start', marginTop: 10, paddingVertical: 14, paddingHorizontal: 16, borderLeftWidth: 3, borderColor: c.mist, backgroundColor: c.paper },
  lostBand: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 14, borderLeftWidth: 3, borderColor: c.torii, backgroundColor: c.paper },
  eyebrow: { color: c.torii, fontFamily: SERIF, fontSize: 12.5, letterSpacing: 2.5 },
  headline: { fontFamily: SERIF, fontSize: 34, lineHeight: 42, color: c.sumi, marginTop: 4 },
  headlineSoft: { color: c.mist },

  art: { flexDirection: 'row', alignItems: 'flex-end', marginTop: 22, marginBottom: 6 },
  artCol: { alignItems: 'center' },
  artLabel: { color: c.mist, fontSize: 10.5, letterSpacing: 1.4, textTransform: 'uppercase', marginTop: 8 },
  phone: { width: 38, height: 66, borderWidth: 1.5, borderRadius: 8, alignItems: 'center', paddingTop: 6, gap: 5, backgroundColor: c.paper },
  phoneSpeaker: { width: 10, height: 1.5, borderRadius: 1, marginBottom: 4 },
  phoneLine: { height: 2, borderRadius: 1 },
  wire: { flex: 1, height: 66, justifyContent: 'center', marginHorizontal: 10 },
  wireLine: { height: 1 },
  wireDot: { position: 'absolute', left: '50%', marginLeft: -5, width: 10, height: 10, borderRadius: 5 },
  dashRow: { flexDirection: 'row', justifyContent: 'space-between' },
  dash: { width: 8, height: 1 },
  laptop: { width: 96, height: 60, borderWidth: 1.5, borderRadius: 5, padding: 8, gap: 6, backgroundColor: c.paper },
  lapBar: { width: 20, height: 2, borderRadius: 1, marginBottom: 2 },
  lapText: { height: 2, borderRadius: 1 },
  lapBase: { width: 122, height: 3, borderRadius: 2, marginTop: 1 },

  facts: { flexDirection: 'row', marginTop: 14, borderTopWidth: HAIR, borderBottomWidth: HAIR, borderColor: c.line, paddingVertical: 14 },
  fact: { flex: 1, gap: 2 },
  factRule: { borderLeftWidth: HAIR, borderColor: c.line, paddingLeft: 14 },
  factLabel: { color: c.mist, fontSize: 10.5, letterSpacing: 1.4, textTransform: 'uppercase' },
  factValue: { color: c.sumi, fontFamily: SERIF, fontSize: 20, lineHeight: 26 },
  meter: { height: 2, backgroundColor: c.line, marginTop: 6, marginRight: 14 },
  meterFill: { height: 2 },

  steps: { marginTop: 14, borderTopWidth: HAIR, borderColor: c.line },
  stepRow: { flexDirection: 'row', gap: 16, paddingVertical: 13, alignItems: 'baseline' },
  stepNo: { fontFamily: SERIF, fontSize: 18, color: c.torii, width: 20 },

  mark: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 },
  markKanji: { color: c.torii, fontFamily: SERIF, fontSize: 13, letterSpacing: 3 },
  markLabel: { color: c.mist, fontSize: 11, fontWeight: '700', letterSpacing: 1.6, textTransform: 'uppercase' },
  markRule: { flex: 1, height: HAIR, backgroundColor: c.line },
  markAside: { color: c.sumi, fontFamily: SERIF, fontSize: 15 },

  lead: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 6, marginBottom: 4, paddingVertical: 18, paddingLeft: 16, borderLeftWidth: 3, borderColor: c.torii, backgroundColor: c.paper },
  leadKanji: { color: c.torii, fontFamily: SERIF, fontSize: 12, letterSpacing: 3 },
  leadTitle: { color: c.sumi, fontFamily: SERIF, fontSize: 24, lineHeight: 31, marginBottom: 2 },
  leadArrow: { color: c.torii, fontFamily: SERIF, fontSize: 26, paddingRight: 16 },

  item: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 15 },
  rowTitle: { color: c.sumi, fontSize: 15.5, fontWeight: '700', marginBottom: 3 },
  em: { color: c.sumi, fontWeight: '700' },

  index: { flexDirection: 'row', alignItems: 'baseline', gap: 14, paddingVertical: 12 },
  indexKanji: { fontFamily: SERIF, fontSize: 17, color: c.mist, width: 22 },
  indexTitle: { color: c.sumi, fontFamily: SERIF, fontSize: 17, flex: 1 },
  indexHint: { color: c.mist, fontSize: 12.5 },

  perm: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 },
  permDot: { width: 11, height: 11, borderRadius: 6, borderWidth: 1.5 },
  state: { fontSize: 12, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase' },

  hint: { color: c.mist, fontSize: 14, lineHeight: 21 },
  hintSmall: { color: c.mist, fontSize: 12.5, lineHeight: 18 },
  note: { color: c.sumi, fontSize: 14, lineHeight: 21 },
  act: { color: c.torii, fontSize: 12, fontWeight: '700', letterSpacing: 1.3, textTransform: 'uppercase' },
  sep: { color: c.mist, fontSize: 14 },

  colophon: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: HAIR, borderColor: c.line, paddingTop: 16 },
  colophonText: { color: c.mist, fontFamily: SERIF, fontSize: 12.5, letterSpacing: 1 },

  button: { borderRadius: 10, paddingVertical: 12, paddingHorizontal: 18, alignItems: 'center' },
  button_primary: { backgroundColor: c.torii },
  button_ghost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: c.line },
  button_inverse: { backgroundColor: PAPER, paddingVertical: 9, paddingHorizontal: 14 },
  buttonText: { fontWeight: '700', fontSize: 14.5 },
  buttonText_primary: { color: PAPER },
  buttonText_ghost: { color: c.sumi },
  buttonText_inverse: { color: '#B23A2E' },

  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(21,20,19,0.5)', justifyContent: 'flex-end' },
  codeSheet: { backgroundColor: c.paper, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: space.l, paddingTop: 10, paddingBottom: space.xl, gap: 10, alignItems: 'center' },
  grabber: { width: 36, height: 3, borderRadius: 2, backgroundColor: c.line, marginBottom: space.m },
  codeTitle: { fontFamily: SERIF, fontSize: 26, lineHeight: 34, color: c.sumi },
  digits: { flexDirection: 'row', gap: 10, marginVertical: space.l },
  digit: { width: 36, borderBottomWidth: 2, borderColor: c.torii, alignItems: 'center', paddingBottom: 4 },
  digitText: { fontFamily: SERIF, fontSize: 40, lineHeight: 48, color: c.sumi },
  codeActions: { flexDirection: 'row', gap: space.m, alignSelf: 'stretch' },

  presenter: { flex: 1, backgroundColor: c.washi, paddingHorizontal: 24, paddingTop: space.m, paddingBottom: space.l, gap: 18 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  timerBlock: { paddingBottom: 14 },
  timer: { color: c.sumi, fontFamily: SERIF, fontSize: 68, lineHeight: 78, fontVariant: ['tabular-nums'], letterSpacing: 1 },
  timerActs: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 2 },
  laserPad: { flex: 1, minHeight: 170, backgroundColor: c.paper, borderWidth: HAIR, borderColor: c.line, overflow: 'hidden', justifyContent: 'center' },
  gridV: { position: 'absolute', top: 0, bottom: 0, width: HAIR, backgroundColor: c.line, opacity: 0.6 },
  gridH: { position: 'absolute', left: 0, right: 0, height: HAIR, backgroundColor: c.line, opacity: 0.6 },
  corner: { position: 'absolute', width: 16, height: 16, borderColor: c.torii },
  laserHint: { alignItems: 'center', gap: 6, paddingHorizontal: space.l, backgroundColor: c.paper, alignSelf: 'center', paddingVertical: 10 },
  laserTitle: { color: c.sumi, fontFamily: SERIF, fontSize: 20 },
  laserDot: { position: 'absolute', width: 22, height: 22, marginLeft: -11, marginTop: -11, borderRadius: 11, backgroundColor: '#FF3B30', shadowColor: '#FF3B30', shadowOpacity: 0.9, shadowRadius: 12, elevation: 8 },
  slideRow: { flexDirection: 'row', gap: 10 },
  slideBtn: { height: 96, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  slidePrev: { width: 96, borderWidth: 1, borderColor: c.line },
  slideNext: { flex: 1, backgroundColor: c.torii, flexDirection: 'row', gap: 14 },
  slideArrow: { fontFamily: SERIF, fontSize: 42, lineHeight: 48 },
  slideLabel: { fontFamily: SERIF, fontSize: 22 },
  notesWrap: { borderTopWidth: HAIR, borderColor: c.line, paddingTop: 10, gap: 4 },
  notes: { minHeight: 64, maxHeight: 110, color: c.sumi, fontSize: 15, lineHeight: 22, textAlignVertical: 'top', padding: 0 },
});
