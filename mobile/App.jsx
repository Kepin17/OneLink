// App oneLink di HP: status sambungan, kode pencocokan, izin, kirim clipboard, mode presentasi, dan Cari HP.
// Gaya editorial yang sama dengan desktop: kertas washi, judul serif, tanda bagian berkanji, garis tipis,
// satu aksen merah. Warna lain hanya untuk status (tersambung, aktif, baterai lemah), bukan hiasan.
// Mode presentasi (ganti slide, timer, catatan, laser) ada di layar Presenter di bawah.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, NativeModules, PermissionsAndroid, Platform, Pressable as RNPressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View,
  useColorScheme,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import theme from '../shared/theme';
import { buckets, fmtDuration, summarize } from '../shared/usage';

const { OneLink } = NativeModules;

/** Getaran halus (haptic): 'tick' paling ringan, 'tap', 'double', 'heavy'. Mengikuti pengaturan getar HP. */
const buzz = (kind = 'tap') => OneLink.haptic?.(kind);
/** Pressable biasa dengan getaran 'tap' saat disentuh. Matikan di satu tombol dengan haptic={false}. */
const Pressable = ({ onPressIn, haptic = true, ...props }) => (
  <RNPressable {...props} onPressIn={(e) => { if (haptic) buzz('tap'); onPressIn?.(e); }} />
);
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
    {aside ? (typeof aside === 'string' ? <Text style={s.markAside}>{aside}</Text> : aside) : null}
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

// ---------- Touchpad dan keyboard ----------

const PAD_KEYS = [['esc', 'Esc'], ['tab', 'Tab'], ['left', '←'], ['up', '↑'], ['down', '↓'], ['right', '→'], ['copy', 'Salin'], ['paste', 'Tempel'], ['undo', 'Batal'], ['alttab', 'Alt+Tab']];

/**
 * HP sebagai touchpad dan keyboard laptop. Kejadian dikumpulkan dan dikirim tiap 16 md lewat satu aliran terbuka.
 * Satu jari: geser = gerak (makin cepat makin jauh), ketuk = klik, ketuk lalu ketuk-tahan = seret.
 * Dua jari: geser = gulir, ketuk = klik kanan. Laptop harus mengizinkan dulu (Pintasan, Touchpad dari HP).
 */
function Touchpad({ onClose, online, s, c }) {
  const [msg, setMsg] = useState('Menyambungkan ke laptop…');
  const [ready, setReady] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [typed, setTyped] = useState('');
  const g = useRef({ out: [], mx: 0, my: 0, sy: 0, last: null, start: 0, maxTouches: 0, moved: 0, lastTap: 0, drag: false });

  useEffect(() => {
    let alive = true;
    OneLink.keepAwake?.(true);
    OneLink.inputStart?.().then((why) => {
      if (!alive) return;
      setReady(!why);
      setMsg(why ?? null);
    });
    const flush = setInterval(() => {
      const st = g.current;
      const mx = Math.trunc(st.mx);
      const my = Math.trunc(st.my);
      if (mx || my) {
        st.out.push({ t: 'm', x: mx, y: my });
        st.mx -= mx;
        st.my -= my;
      }
      if (st.out.length) OneLink.inputSend?.(JSON.stringify(st.out.splice(0)));
    }, 16);
    return () => {
      alive = false;
      clearInterval(flush);
      if (g.current.drag) OneLink.inputSend?.(JSON.stringify([{ t: 'u', b: 'left' }]));
      OneLink.inputStop?.();
      OneLink.keepAwake?.(false);
    };
  }, []);

  const push = (e) => g.current.out.push(e);
  const center = (touches) => {
    const n = touches.length || 1;
    return { x: touches.reduce((a, t) => a + t.pageX, 0) / n, y: touches.reduce((a, t) => a + t.pageY, 0) / n, n: touches.length };
  };
  const grant = (e) => {
    const st = g.current;
    const p = center(e.nativeEvent.touches);
    st.last = p;
    st.start = Date.now();
    st.maxTouches = p.n;
    st.moved = 0;
    st.sy = 0;
    // Ketuk lalu segera sentuh lagi: tahan tombol kiri untuk menyeret
    if (Date.now() - st.lastTap < 280 && p.n === 1) {
      st.drag = true;
      setDragging(true);
      buzz('heavy');
      push({ t: 'd', b: 'left' });
    }
  };
  const move = (e) => {
    const st = g.current;
    const p = center(e.nativeEvent.touches);
    if (!st.last || p.n !== st.last.n) { st.last = p; st.maxTouches = Math.max(st.maxTouches, p.n); return; }
    const dx = p.x - st.last.x;
    const dy = p.y - st.last.y;
    st.last = p;
    st.moved += Math.hypot(dx, dy);
    if (p.n >= 2) {
      // Dua jari: gulir, satu langkah tiap 16 px, arah seperti layar sentuh (geser ke atas = turun)
      st.sy -= dy;
      const steps = Math.trunc(st.sy / 16);
      if (steps) { push({ t: 's', x: 0, y: steps }); st.sy -= steps * 16; buzz('tick'); }
      return;
    }
    const speed = Math.hypot(dx, dy);
    const gain = 1.4 + Math.min(2.2, speed / 10); // percepatan: gerakan cepat menempuh jarak lebih jauh
    st.mx += dx * gain;
    st.my += dy * gain;
  };
  const release = () => {
    const st = g.current;
    const quick = Date.now() - st.start < 220 && st.moved < 12;
    if (st.drag) {
      push({ t: 'u', b: 'left' });
      buzz('tap');
      st.drag = false;
      setDragging(false);
    } else if (quick) {
      push({ t: 'c', b: st.maxTouches >= 2 ? 'right' : 'left', n: 1 });
      buzz(st.maxTouches >= 2 ? 'double' : 'tap');
      if (st.maxTouches < 2) st.lastTap = Date.now();
    }
    st.last = null;
  };
  const key = (k) => push({ t: 'k', k });
  const type = (text) => {
    if (text) push({ t: 'txt', s: text });
    setTyped('');
  };

  return (
    <View style={s.presenter}>
      <View style={s.topBar}>
        <Act title="‹ Selesai" onPress={onClose} s={s} arrow={false} />
        <Text style={s.markLabel}>操作 · Touchpad</Text>
      </View>
      {(!online || msg) && (
        <View style={s.lostBand}>
          <View style={[s.statusDot, { backgroundColor: c.torii }]} />
          <Text style={[s.note, s.flex]}>{!online ? 'Sambungan ke laptop terputus.' : msg}</Text>
          {!ready && online ? <Act title="Coba lagi" onPress={() => OneLink.inputStart?.().then((why) => { setReady(!why); setMsg(why ?? null); })} s={s} arrow={false} /> : null}
        </View>
      )}
      <View
        style={[s.laserPad, s.pad, dragging && { borderColor: c.torii }]}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={grant}
        onResponderMove={move}
        onResponderRelease={release}
        onResponderTerminate={release}
        accessibilityLabel="Touchpad. Geser satu jari untuk menggerakkan penunjuk, ketuk untuk klik, geser dua jari untuk menggulir."
      >
        <View pointerEvents="none" style={s.laserHint}>
          <Text style={s.laserTitle}>{dragging ? 'Menyeret…' : 'Touchpad'}</Text>
          <Text style={[s.hintSmall, s.center]}>Satu jari menggerakkan, ketuk untuk klik.{'\n'}Dua jari menggulir, ketuk dua jari untuk klik kanan.</Text>
        </View>
      </View>
      <View style={s.slideRow}>
        <Pressable style={({ pressed }) => [s.clickBtn, pressed && { backgroundColor: c.line }]} onPress={() => push({ t: 'c', b: 'left', n: 1 })} accessibilityRole="button">
          <Text style={s.rowTitle}>Klik</Text>
        </Pressable>
        <Pressable style={({ pressed }) => [s.clickBtn, pressed && { backgroundColor: c.line }]} onPress={() => push({ t: 'c', b: 'right', n: 1 })} accessibilityRole="button">
          <Text style={s.rowTitle}>Klik kanan</Text>
        </Pressable>
      </View>
      <ScrollView horizontal style={{ flexGrow: 0 }} showsHorizontalScrollIndicator={false} contentContainerStyle={s.keyRow} keyboardShouldPersistTaps="always">
        {PAD_KEYS.map(([k, label]) => (
          <Pressable key={k} onPress={() => key(k)} accessibilityRole="button" style={({ pressed }) => [s.keyCap, pressed && { backgroundColor: c.line }]}>
            <Text style={s.keyText}>{label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <TextInput
        style={s.typeBox}
        value={typed}
        onChangeText={type}
        onKeyPress={(e) => { if (e.nativeEvent.key === 'Backspace') key('backspace'); }}
        onSubmitEditing={() => key('enter')}
        blurOnSubmit={false}
        autoCorrect={false}
        autoCapitalize="none"
        placeholder="Ketik di sini, langsung muncul di laptop"
        placeholderTextColor={c.mist}
        returnKeyType="send"
      />
    </View>
  );
}

// ---------- Mikrofon dan webcam untuk laptop ----------

/** Dua alat yang dinyalakan dari HP: mikrofon dan kamera dipakai laptop (Zoom, Meet). */
function MicCam({ state, online, s, c }) {
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(null);
  const P = PermissionsAndroid.PERMISSIONS;
  const startMic = async () => {
    if (await PermissionsAndroid.request(P.RECORD_AUDIO) !== 'granted') return setMsg('Izin mikrofon dibutuhkan.');
    setBusy('mic');
    setMsg(await OneLink.micStart());
    setBusy(null);
  };
  const startCam = async (front) => {
    if (await PermissionsAndroid.request(P.CAMERA) !== 'granted') return setMsg('Izin kamera dibutuhkan.');
    setBusy('cam');
    setMsg(await OneLink.camStart(front));
    setBusy(null);
  };
  const micError = !state.mic && state.micError;
  const camError = !state.cam && state.camError;
  return (
    <View>
      <Mark kanji="会議" label="Untuk rapat di laptop" s={s} />
      <View style={[s.item, s.rule]}>
        <Text style={s.toolKanji}>音</Text>
        <View style={s.flex}>
          <Text style={s.rowTitle}>Mikrofon laptop{state.mic ? (state.micMuted ? ' · dibisukan' : ' · menyala') : ''}</Text>
          <Text style={[s.hintSmall, micError && { color: c.torii }]}>
            {micError || (state.mic ? 'Suara HP masuk ke laptop. Pilih mikrofon oneLink di Zoom atau Meet.' : 'Pakai HP sebagai mikrofon laptop.')}
          </Text>
          {state.mic ? (
            <View style={s.acts}>
              <Act title={state.micMuted ? 'Suarakan' : 'Bisukan'} arrow={false} onPress={() => OneLink.micMute(!state.micMuted)} s={s} />
              <Act title="Matikan" arrow={false} color={c.mist} onPress={() => OneLink.micStop()} s={s} />
            </View>
          ) : null}
        </View>
        {!state.mic && online ? <Act title={busy === 'mic' ? '…' : 'Nyalakan'} onPress={startMic} s={s} /> : null}
      </View>
      <View style={s.item}>
        <Text style={s.toolKanji}>写</Text>
        <View style={s.flex}>
          <Text style={s.rowTitle}>Webcam laptop{state.cam ? ` · kamera ${state.camFront ? 'depan' : 'belakang'}` : ''}</Text>
          <Text style={[s.hintSmall, camError && { color: c.torii }]}>
            {camError || (state.cam ? 'Letakkan HP mendatar. Gambar tampil di jendela Kamera HP di laptop.' : 'Kamera HP sebagai webcam, gambar 720p.')}
          </Text>
          {state.cam ? (
            <View style={s.acts}>
              <Act title={state.camFront ? 'Kamera belakang' : 'Kamera depan'} arrow={false} onPress={() => startCam(!state.camFront)} s={s} />
              <Act title="Matikan" arrow={false} color={c.mist} onPress={() => OneLink.camStop()} s={s} />
            </View>
          ) : null}
        </View>
        {!state.cam && online ? <Act title={busy === 'cam' ? '…' : 'Nyalakan'} onPress={() => startCam(false)} s={s} /> : null}
      </View>
      {msg ? <Text style={[s.hintSmall, { color: c.torii }]}>{msg}</Text> : null}
    </View>
  );
}

const TABS = [['home', '家', 'Beranda'], ['send', '送', 'Kirim'], ['remote', '操', 'Remote'], ['setup', '設', 'Atur']];

/** Kepala halaman tab: kanji merah, judul serif, keterangan. */
const PageHead = ({ kanji, title, hint, s }) => (
  <Rise style={s.pageHead}>
    <Text style={s.eyebrow}>{kanji} · oneLink</Text>
    <Text style={s.pageTitle}>{title}</Text>
    <Text style={s.hint}>{hint}</Text>
  </Rise>
);

/** Kanji jenis file dari ekstensinya: 写 foto, 映 video, 音 suara, 書 dokumen, 包 arsip, lainnya 物. */
function fileKanji(name) {
  const ext = String(name).split('.').pop().toLowerCase();
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic'].includes(ext)) return '写';
  if (['mp4', 'mkv', 'mov', 'webm', 'avi'].includes(ext)) return '映';
  if (['mp3', 'm4a', 'wav', 'flac', 'ogg', 'aac'].includes(ext)) return '音';
  if (['pdf', 'doc', 'docx', 'txt', 'xls', 'xlsx', 'ppt', 'pptx', 'md', 'csv'].includes(ext)) return '書';
  if (['zip', 'rar', '7z', 'tar', 'gz', 'apk'].includes(ext)) return '包';
  return '物';
}

/** Waktu singkat: "baru saja", "5 mnt", "3 jam", "2 hari". */
function ago(at) {
  const m = Math.floor((Date.now() - at) / 60000);
  if (m < 1) return 'baru saja';
  if (m < 60) return `${m} mnt`;
  if (m < 1440) return `${Math.floor(m / 60)} jam`;
  return `${Math.floor(m / 1440)} hari`;
}

const EQ_RESULT = {
  not_paired: 'Cocokkan dulu dengan laptop.',
  unreachable: 'Laptop tidak terjangkau, atau oneLink di laptop perlu diperbarui.',
  rejected: 'Laptop menolak. Coba cocokkan ulang.',
};
const hz = (f) => (f >= 1000 ? `${f / 1000}k` : String(f));

/** Satu pita equalizer: garis tegak, garis nol, isian merah dari nol, kenop. Geser naik atau turun. */
function Band({ value, limit, freq, onChange, disabled, s, c }) {
  const box = useRef({ h: 1 });
  const pick = (e) => {
    if (disabled) return;
    const y = Math.min(1, Math.max(0, e.nativeEvent.locationY / box.current.h));
    onChange(Math.round((0.5 - y) * 2 * limit * 2) / 2);
  };
  const pct = (v) => `${50 - (v / limit) * 50}%`;
  return (
    <View style={s.band}>
      <Text style={[s.bandValue, value !== 0 && { color: c.sumi }]}>{value > 0 ? '+' : ''}{value}</Text>
      <View style={s.bandTrack}
        onLayout={(e) => { box.current.h = e.nativeEvent.layout.height; }}
        onStartShouldSetResponder={() => !disabled} onMoveShouldSetResponder={() => !disabled}
        onResponderTerminationRequest={() => false}
        onResponderGrant={pick} onResponderMove={pick}
        accessibilityRole="adjustable" accessibilityLabel={`${hz(freq)} hertz, ${value} desibel`}>
        <View pointerEvents="none" style={s.bandLine} />
        <View pointerEvents="none" style={s.bandZero} />
        <View pointerEvents="none" style={[s.bandFill, value >= 0 ? { top: pct(value), bottom: '50%' } : { top: '50%', bottom: pct(-value) }]} />
        <View pointerEvents="none" style={[s.bandKnob, { top: pct(value) }]} />
      </View>
      <Text style={s.bandFreq}>{hz(freq)}</Text>
    </View>
  );
}

/**
 * Equalizer suara laptop, diatur dari HP: preset, tujuh pita, nyala/mati.
 * Keadaan dibaca dari laptop (POST /eq) dan dikirim balik saat diubah.
 */
function Equalizer({ online, s, c }) {
  const [eq, setEq] = useState(null);
  const [msg, setMsg] = useState(null);
  const timer = useRef(null);
  const send = async (patch) => {
    const r = await OneLink.eq?.(JSON.stringify(patch));
    if (!r) return;
    if (r.startsWith('{')) {
      const next = JSON.parse(r);
      setEq(next);
      setMsg(next.error ?? null);
    } else setMsg(EQ_RESULT[r] ?? 'Gagal menghubungi laptop');
  };
  useEffect(() => { if (online) send({}); }, [online]);
  const slide = (i, v) => {
    const gains = eq.gains.map((g, k) => (k === i ? v : g));
    setEq({ ...eq, gains, preset: 'custom', enabled: true });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => send({ gains }), 180);
  };
  const off = !eq || !eq.ready || !online;
  return (
    <View>
      <Mark kanji="音響" label="Equalizer laptop"
        aside={eq?.ready ? <Act title={eq.enabled ? 'Matikan' : 'Nyalakan'} arrow={false} color={eq.enabled ? c.mist : c.torii} onPress={() => send({ enabled: !eq.enabled })} s={s} /> : null} s={s} />
      {!eq ? (
        <Text style={[s.hintSmall, { paddingVertical: 8 }]}>{online ? (msg ?? 'Membaca equalizer laptop…') : 'Tersambung dulu ke laptop untuk mengatur equalizer.'}</Text>
      ) : (
        <>
          <Text style={s.hintSmall}>
            {eq.ready ? `Suara speaker atau headset laptop, lewat ${eq.backend}. ${eq.enabled ? 'Sedang menyala.' : 'Sedang mati.'}` : eq.hint}
          </Text>
          <View style={[s.presets, off && { opacity: 0.45 }]}>
            {eq.presets.map((p) => {
              const on = eq.enabled && eq.preset === p.id;
              return (
                <Pressable key={p.id} disabled={off} onPress={() => send({ preset: p.id })} accessibilityRole="button" accessibilityState={{ selected: on }} hitSlop={6}>
                  <Text style={[s.preset, on && s.presetOn]}>{p.label}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={[s.bands, off && { opacity: 0.45 }]}>
            {eq.bands.map((f, i) => (
              <Band key={f} freq={f} value={eq.gains[i]} limit={eq.limit} disabled={off} onChange={(v) => slide(i, v)} s={s} c={c} />
            ))}
          </View>
          {msg ? <Text style={[s.hintSmall, { color: c.torii }]}>{msg}</Text> : null}
        </>
      )}
    </View>
  );
}

/**
 * Kartu "Hari ini": waktu layar, baterai dan charger, app terlama. Data dari UsageLog.kt, diambil ulang tiap menit.
 * Waktu layar dan app butuh izin Akses penggunaan; grafik baterai tidak.
 */
function TodayCard({ c, s }) {
  const [u, setU] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => OneLink.getUsage?.().then((j) => alive && setU(JSON.parse(j))).catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  if (!u?.day) return null;
  const samples = u.samples ?? [];
  const sum = summarize(samples);
  const bars = buckets(samples, u.day);
  const top = (u.apps ?? []).slice(0, 5);
  return (
    <View style={{ marginTop: 14, gap: 14 }}>
      <Text style={s.eyebrow}>統計 · Hari ini</Text>
      <View style={[s.facts, { marginTop: 0 }]}>
        <View style={s.fact}>
          <Text style={s.factLabel}>Layar menyala</Text>
          <Text style={s.factValue}>{u.screenMs != null ? fmtDuration(u.screenMs) : '–'}</Text>
        </View>
        <View style={[s.fact, s.factRule]}>
          <Text style={s.factLabel}>Mengisi</Text>
          <Text style={s.factValue}>{sum.sessions ? `${sum.sessions}x · ${fmtDuration(sum.chargeMs)}` : 'Belum'}</Text>
        </View>
        <View style={[s.fact, s.factRule]}>
          <Text style={s.factLabel}>Baterai turun</Text>
          <Text style={s.factValue}>{samples.length > 1 ? `${sum.drop}%` : '–'}</Text>
        </View>
      </View>
      {/* Grafik 48 kotak (30 menit tiap kotak): hijau saat mengisi */}
      <View>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 56, gap: 1 }}>
          {bars.map((b, i) => (
            <View key={i} style={{ flex: 1, height: b ? Math.max(2, (b.level / 100) * 56) : 2, backgroundColor: b ? (b.charging ? c.matcha : c.mist) : c.line, opacity: b ? 1 : 0.6 }} />
          ))}
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
          {['00', '06', '12', '18', '24'].map((h) => <Text key={h} style={s.hintSmall}>{h}</Text>)}
        </View>
      </View>
      {u.granted === false && (
        <View style={s.stepRow}>
          <Text style={[s.note, s.flex]}>Waktu layar dan app terlama butuh izin Akses penggunaan.</Text>
          <Act title="Izinkan" onPress={() => OneLink.openUsageAccess()} s={s} arrow />
        </View>
      )}
      {top.map((a) => (
        <View key={a.pkg} style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={[s.note, s.flex]} numberOfLines={1}>{a.label}</Text>
            <Text style={s.note}>{fmtDuration(a.ms)}</Text>
          </View>
          <View style={{ height: 2, backgroundColor: c.line }}><View style={{ height: 2, width: `${Math.max(4, (a.ms / top[0].ms) * 100)}%`, backgroundColor: c.torii }} /></View>
        </View>
      ))}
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
  const [padOpen, setPadOpen] = useState(false);
  const [scanMsg, setScanMsg] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [checking, setChecking] = useState(false);
  const [tab, setTab] = useState('home');
  const [sending, setSending] = useState(false);
  const [fileMsg, setFileMsg] = useState(null);
  const [incoming, setIncoming] = useState([]);

  // Kirim file: pemilih file HP, lalu file yang dipilih dikirim ke laptop
  const pickFiles = async () => {
    setSending(true);
    const r = await OneLink.pickFiles?.();
    setSending(false);
    if (r) setFileMsg(r);
  };
  const allowPost = () => PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);

  // Scan dokumen: pemindai Google memotong dan meluruskan halaman, PDF-nya dikirim ke laptop
  const scanDocument = async () => {
    setScanning(true);
    setScanMsg(null);
    const r = await OneLink.scanDocument?.();
    setScanning(false);
    if (r) setScanMsg(r);
  };

  // Screenshot otomatis: butuh izin membaca foto, lalu pemantau di HP menyala
  const toggleAutoShot = async (on) => {
    if (on) {
      const P = PermissionsAndroid.PERMISSIONS;
      const perm = Platform.Version >= 33 ? P.READ_MEDIA_IMAGES : P.READ_EXTERNAL_STORAGE;
      if (await PermissionsAndroid.request(perm) !== 'granted') return;
    }
    OneLink.setAutoShot?.(on);
    setState((st) => ({ ...st, autoShot: on }));
  };

  // File dari laptop: dibaca saat tab Kirim dibuka dan tiap 3 detik selama terbuka
  useEffect(() => {
    if (tab !== 'send') return undefined;
    const read = () => OneLink.incomingFiles?.().then((j) => setIncoming(JSON.parse(j || '[]'))).catch(() => {});
    read();
    const id = setInterval(read, 3000);
    return () => clearInterval(id);
  }, [tab]);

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

  // Mode Tanpa debug: cari laptop di WiFi, cocokkan kode lewat WiFi
  const mode = state.mode ?? 'debug';
  const [laptops, setLaptops] = useState(null);
  const [searching, setSearching] = useState(false);
  const [lanCode, setLanCode] = useState(null); // {code, name}
  const [lanMsg, setLanMsg] = useState(null);
  const findLaptops = async () => {
    setLanMsg(null);
    // Android 17 ke atas: tanpa izin jaringan lokal, HP tidak bisa melihat laptop di WiFi
    if (Platform.Version >= 37 && await PermissionsAndroid.request('android.permission.ACCESS_LOCAL_NETWORK') !== 'granted') {
      return setLanMsg('Izin jaringan lokal dibutuhkan untuk mencari laptop. Izinkan saat diminta, atau buka Setelan app oneLink, Izin, Perangkat sekitar.');
    }
    setSearching(true);
    setLaptops(await OneLink.discover());
    setSearching(false);
  };
  const pairLaptop = async (l) => {
    setLanMsg(`Menghubungi ${l.name}…`);
    const code = await OneLink.lanPair(l.name, l.host, l.port);
    if (!code) return setLanMsg(`${l.name} tidak menjawab. Pastikan Tanpa debug dipilih di halaman Sambung laptop.`);
    setLanMsg(null);
    setAnswered(null);
    setLanCode({ code, name: l.name, expires: Date.now() + 90_000 }); // laptop menunggu jawaban 90 dtk
  };
  const chooseMode = (m) => {
    if (m === mode) return;
    OneLink.setMode(m);
    setLaptops(null);
    setState((st) => ({ ...st, mode: m, paired: false, link: 'unpaired' }));
  };

  const answer = async (match) => {
    setAnswered(match);
    if (!lanCode) return OneLink.answer(match);
    const ok = await OneLink.lanConfirm(match);
    setLanCode(null);
    setLanMsg(ok ? null : match ? 'Laptop tidak mencocokkan kode. Coba lagi.' : 'Dibatalkan.');
  };
  const sheetCode = state.code ?? lanCode?.code ?? null;
  // Sisa waktu kode: detak tiap 500 ms selama lembar kode terbuka
  const codeEnd = state.code ? state.codeExpires : lanCode?.expires;
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!sheetCode) return undefined;
    const t = setInterval(() => setTick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [sheetCode]);
  const secLeft = codeEnd ? Math.max(0, Math.ceil((codeEnd - Date.now()) / 1000)) : null;
  const waiting = sheetCode && answered === null;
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
  // Izin yang relevan: Debug USB hanya untuk mode Debug aktif
  const perms = [mode === 'debug' && ['usb', state.usbDebug], ['notif', state.notifications],
    paired && ['sms', state.sms], paired && ['calls', state.answerCalls], paired && ['post', state.postNotifications]].filter(Boolean);
  const ready = perms.filter(([, on]) => on).length;
  const total = perms.length;
  const model = device.Model ?? 'HP ini';
  const lowBattery = state.battery >= 0 && state.battery <= 15;
  // Kesehatan baterai: hanya yang dilaporkan HP yang ditampilkan
  const HEALTH = { good: 'Baik', overheat: 'Terlalu panas', dead: 'Rusak', overvoltage: 'Tegangan berlebih', cold: 'Terlalu dingin', failure: 'Gagal' };
  const batBad = !['good', 'unknown', undefined].includes(state.batHealth);
  const hasTemp = typeof state.batTemp === 'number' && state.batTemp > -100;
  const hasHealth = state.batHealth && state.batHealth !== 'unknown';
  // Persen kesehatan: nilai resmi HP (Android 14+) jika ada, kalau tidak perkiraan kapasitas penuh / kapasitas desain
  const estPct = state.batDesign > 0 && state.batFull > 0 ? Math.min(100, Math.round((state.batFull / state.batDesign) * 100)) : 0;
  const healthPct = state.batSoh > 0 ? state.batSoh : estPct;
  const showBat = hasHealth || hasTemp || state.batCycles >= 0 || healthPct > 0;

  const offlineBand = paired && !online && link !== 'unknown' ? (
    <View style={s.lostBand}>
      <View style={[s.statusDot, { backgroundColor: c.torii }]} />
      <Text style={[s.note, s.flex]}>Laptop tidak terhubung. Fitur di sini aktif lagi begitu tersambung.</Text>
    </View>
  ) : null;

  return (
    <SafeAreaProvider>
      <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} backgroundColor={c.washi} />
      <SafeAreaView style={s.screen} edges={['top', 'left', 'right']}>
        {presenting && paired ? <Presenter onClose={() => setPresenting(false)} online={online || link === 'unknown'} s={s} c={c} />
          : padOpen && paired ? <Touchpad onClose={() => setPadOpen(false)} online={online || link === 'unknown'} s={s} c={c} /> : (
        <>
        <ScrollView key={tab} contentContainerStyle={s.content}>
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


          {/* Beranda: hanya keadaan sambungan dan HP, lega */}
          {tab === 'home' && (
            <>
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
  
              {showBat && (
                <View style={s.facts}>
                  {!paired && state.battery >= 0 && (
                    <View style={s.fact}>
                      <Text style={s.factLabel}>Baterai</Text>
                      <Text style={[s.factValue, lowBattery && { color: c.torii }]}>{state.battery}%</Text>
                    </View>
                  )}
                  {(hasHealth || healthPct > 0) && (
                    <View style={[s.fact, !paired && state.battery >= 0 && s.factRule]}>
                      <Text style={s.factLabel}>{healthPct > 0 && state.batSoh <= 0 ? 'Kesehatan (perkiraan)' : 'Kesehatan'}</Text>
                      <Text style={[s.factValue, batBad && { color: c.torii }]}>
                        {[hasHealth ? HEALTH[state.batHealth] ?? '–' : null, healthPct > 0 ? `${healthPct}%` : null].filter(Boolean).join(' · ')}
                      </Text>
                    </View>
                  )}
                  {hasTemp && (
                    <View style={[s.fact, s.factRule]}>
                      <Text style={s.factLabel}>Suhu</Text>
                      <Text style={s.factValue}>{`${state.batTemp.toFixed(1)}°C`}</Text>
                    </View>
                  )}
                  {state.batCycles >= 0 && (
                    <View style={[s.fact, s.factRule]}>
                      <Text style={s.factLabel}>Siklus</Text>
                      <Text style={s.factValue}>{state.batCycles}</Text>
                    </View>
                  )}
                </View>
              )}

              <TodayCard c={c} s={s} />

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
              ) : mode === 'lan' ? (
                <View style={s.steps}>
                  <View style={[s.stepRow, s.rule]}>
                    <Text style={s.stepNo}>一</Text>
                    <Text style={[s.note, s.flex]}>Di laptop, buka oneLink dan pilih Tanpa debug di halaman Sambung.</Text>
                  </View>
                  <View style={[s.stepRow, s.rule]}>
                    <Text style={s.stepNo}>二</Text>
                    <Text style={[s.note, s.flex]}>{searching ? 'Mencari laptop di WiFi yang sama…' : 'Cari laptop di WiFi yang sama.'}</Text>
                    <Act title={searching ? 'Mencari' : 'Cari laptop'} onPress={searching ? undefined : findLaptops} arrow={!searching} s={s} />
                  </View>
                  {laptops?.map((l) => (
                    <Pressable key={l.host} onPress={() => pairLaptop(l)} accessibilityRole="button" style={({ pressed }) => [s.fileRow, s.rule, pressed && { opacity: 0.6 }]}>
                      <Text style={s.fileKind}>機</Text>
                      <Text style={[s.indexTitle, s.flex]} numberOfLines={1}>{l.name}</Text>
                      <Text style={[s.act]}>Sambungkan  →</Text>
                    </Pressable>
                  ))}
                  {laptops && laptops.length === 0 && (
                    <Text style={[s.hintSmall, { paddingVertical: 10 }]}>Belum ada laptop. Pastikan HP dan laptop di WiFi yang sama dan Tanpa debug dipilih di laptop.</Text>
                  )}
                  {lanMsg ? <Text style={[s.hintSmall, { paddingVertical: 10, color: c.torii }]}>{lanMsg}</Text> : null}
                  <View style={s.stepRow}>
                    <Text style={s.stepNo}>三</Text>
                    <Text style={[s.note, s.flex]}>Cocokkan kode yang tampil di HP dan laptop.</Text>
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
  

              {paired && online && (
                <Rise delay={90} style={s.homeActs}>
                  <Pressable onPress={() => setTab('send')} accessibilityRole="button" style={({ pressed }) => [s.homeAct, pressed && { opacity: 0.6 }]}>
                    <Text style={s.homeActKanji}>送</Text>
                    <Text style={s.homeActText}>Kirim ke laptop</Text>
                  </Pressable>
                  <Pressable onPress={() => setPresenting(true)} accessibilityRole="button" style={({ pressed }) => [s.homeAct, s.homeActRule, pressed && { opacity: 0.6 }]}>
                    <Text style={s.homeActKanji}>発</Text>
                    <Text style={s.homeActText}>Presentasi</Text>
                  </Pressable>
                </Rise>
              )}
            </>
          )}

          {/* Kirim: HP ke laptop, lalu yang datang dari laptop */}
          {tab === 'send' && (
            <>
              <PageHead kanji="送" title="Kirim" hint="File, teks dan tautan antara HP dan laptop." s={s} />
              {offlineBand}
              <Rise delay={40}>
                <Mark kanji="送る" label="Ke laptop" s={s} />
                <Pressable onPress={pickFiles} disabled={!online || sending} accessibilityRole="button" style={({ pressed }) => [s.lead, (!online || sending) && { opacity: 0.5 }, pressed && { opacity: 0.7 }]}>
                  <View style={s.flex}>
                    <Text style={s.leadKanji}>書類</Text>
                    <Text style={s.leadTitle}>{sending ? 'Mengirim…' : 'Kirim file'}</Text>
                    <Text style={s.hintSmall}>{fileMsg ?? 'Pilih foto, video atau dokumen. Tersimpan di Unduhan/oneLink di laptop.'}</Text>
                  </View>
                  <Text style={s.leadArrow}>→</Text>
                </Pressable>
                <Pressable onPress={scanDocument} disabled={!online || scanning} accessibilityRole="button" style={({ pressed }) => [s.item, s.rule, (!online || scanning) && { opacity: 0.5 }, pressed && { opacity: 0.7 }]}>
                  <Text style={s.toolKanji}>紙</Text>
                  <View style={s.flex}>
                    <Text style={s.rowTitle}>{scanning ? 'Mengirim scan…' : 'Scan dokumen ke PDF'}</Text>
                    <Text style={s.hintSmall}>{scanMsg ?? 'Foto kertas, tepi dipotong dan diluruskan otomatis, bisa beberapa halaman. PDF-nya masuk ke laptop.'}</Text>
                  </View>
                  <Text style={s.act}>→</Text>
                </Pressable>
                <View style={[s.item, s.rule]}>
                  <View style={s.flex}>
                    <Text style={s.rowTitle}>Clipboard</Text>
                    <Text style={s.hintSmall}>{clipMsg ?? 'Teks yang kamu salin di HP, langsung ke clipboard laptop.'}</Text>
                  </View>
                  {online ? <Act title="Kirim" onPress={sendClipboard} s={s} /> : null}
                </View>
                <View style={s.item}>
                  <View style={s.flex}>
                    <Text style={s.rowTitle}>Dari app lain</Text>
                    <Text style={s.hintSmall}>
                      Tekan <Text style={s.em}>Bagikan</Text>, lalu pilih <Text style={s.em}>File ke laptop</Text> untuk file, <Text style={s.em}>Kirim ke PC</Text> untuk clipboard, atau <Text style={s.em}>Buka di laptop</Text> untuk tautan dan video.
                    </Text>
                  </View>
                </View>
              </Rise>
              <Rise delay={90}>
                <Mark kanji="受け取る" label="Dari laptop" aside={incoming.length ? <Act title="Unduhan" onPress={() => OneLink.openDownloads?.()} s={s} /> : null} s={s} />
                {incoming.length ? incoming.slice(0, 8).map((f, i) => (
                  <View key={`${f.name}-${f.at}-${i}`} style={[s.fileRow, i < Math.min(incoming.length, 8) - 1 && s.rule]}>
                    <Text style={s.fileKind}>{fileKanji(f.name)}</Text>
                    <Text style={[s.indexTitle, s.flex]} numberOfLines={1}>{f.name}</Text>
                    <Text style={s.indexHint}>{ago(f.at)}</Text>
                  </View>
                )) : (
                  <Text style={[s.hintSmall, { paddingVertical: 12 }]}>Belum ada. Di laptop, tekan Kirim file ke HP atau seret file ke jendela oneLink; file masuk ke folder Download HP.</Text>
                )}
              </Rise>
            </>
          )}

          {/* Remote: presentasi dan equalizer laptop */}
          {tab === 'remote' && (
            <>
              <PageHead kanji="操" title="Remote" hint="Kendalikan laptop dari HP." s={s} />
              {offlineBand}
              <Rise delay={40}>
                <Pressable onPress={() => setPresenting(true)} disabled={!online} accessibilityRole="button" style={({ pressed }) => [s.lead, !online && { opacity: 0.5 }, pressed && { opacity: 0.7 }]}>
                  <View style={s.flex}>
                    <Text style={s.leadKanji}>発表</Text>
                    <Text style={s.leadTitle}>Mode presentasi</Text>
                    <Text style={s.hintSmall}>Ganti slide, timer, catatan, dan laser merah di layar laptop.</Text>
                  </View>
                  <Text style={s.leadArrow}>→</Text>
                </Pressable>
              </Rise>
              <Rise delay={60}>
                <Pressable onPress={() => setPadOpen(true)} disabled={!online} accessibilityRole="button" style={({ pressed }) => [s.item, s.rule, !online && { opacity: 0.5 }, pressed && { opacity: 0.7 }]}>
                  <Text style={s.toolKanji}>指</Text>
                  <View style={s.flex}>
                    <Text style={s.rowTitle}>Touchpad dan keyboard</Text>
                    <Text style={s.hintSmall}>Gerakkan penunjuk, klik, gulir dan mengetik di laptop. Izinkan dulu di laptop: Pintasan, Touchpad dari HP.</Text>
                  </View>
                  <Text style={s.act}>→</Text>
                </Pressable>
              </Rise>
              <Rise delay={80}>
                <MicCam state={state} online={online} s={s} c={c} />
              </Rise>
              <Rise delay={100}>
                <Equalizer online={online} s={s} c={c} />
              </Rise>
            </>
          )}

          {/* Atur: izin, yang bisa dilakukan dari laptop, lupakan */}
          {tab === 'setup' && (
            <>
              <PageHead kanji="設" title="Atur" hint="Cara tersambung, izin di HP, dan apa saja yang bisa dilakukan dari laptop." s={s} />
              <Rise delay={20}>
                <Mark kanji="接続" label="Mode sambungan" s={s} />
                {[
                  ['debug', 'Debug aktif', 'Kabel USB atau Proses debug nirkabel. Semua fitur, termasuk galeri, app dan mirroring dengan kontrol penuh.'],
                  ['lan', 'Tanpa debug', 'WiFi biasa, tanpa Opsi Pengembang. Mirroring minta izin di HP tiap sesi; galeri, app dan rekam layar tidak tersedia.'],
                ].map(([id, title, hint], i) => {
                  const on = mode === id;
                  return (
                    <Pressable key={id} onPress={() => chooseMode(id)} accessibilityRole="radio" accessibilityState={{ checked: on }}
                      style={({ pressed }) => [s.modeRow, on && s.modeOn, i === 0 && { marginBottom: 8 }, pressed && { opacity: 0.7 }]}>
                      <View style={[s.permDot, on ? { backgroundColor: c.torii, borderColor: c.torii } : { borderColor: c.mist }]} />
                      <View style={s.flex}>
                        <Text style={s.rowTitle}>{title}</Text>
                        <Text style={s.hintSmall}>{hint}</Text>
                      </View>
                    </Pressable>
                  );
                })}
                <Text style={[s.hintSmall, { marginTop: 8 }]}>{paired ? 'Mengganti mode melupakan laptop yang sudah dicocokkan; cocokkan lagi di mode baru.' : `Dipakai: ${mode === 'lan' ? 'Tanpa debug' : 'Debug aktif'}.`}</Text>
              </Rise>
              <Rise delay={60}>
                <Mark kanji="自動" label="Otomatis" s={s} />
                <Pressable onPress={() => toggleAutoShot(!state.autoShot)} disabled={!paired} accessibilityRole="switch" accessibilityState={{ checked: Boolean(state.autoShot) }}
                  style={({ pressed }) => [s.modeRow, state.autoShot && s.modeOn, !paired && { opacity: 0.5 }, pressed && { opacity: 0.7 }]}>
                  <View style={[s.permDot, state.autoShot ? { backgroundColor: c.torii, borderColor: c.torii } : { borderColor: c.mist }]} />
                  <View style={s.flex}>
                    <Text style={s.rowTitle}>Screenshot otomatis ke laptop</Text>
                    <Text style={s.hintSmall}>
                      {state.autoShot && !state.shotAllowed ? 'Izin foto dicabut. Ketuk untuk mengizinkan lagi.'
                        : 'Setiap screenshot langsung ada di clipboard laptop. Di laptop disimpan sementara dan terhapus setelah 24 jam.'}
                    </Text>
                  </View>
                </Pressable>
                {mode === 'debug' && state.autoShot && !state.notifications ? (
                  <Text style={[s.hintSmall, { marginTop: 8 }]}>Di mode Debug aktif, nyalakan juga Notifikasi ke laptop supaya pemantau screenshot tetap berjalan.</Text>
                ) : null}
              </Rise>
          {/* Izin: lingkaran penuh berarti aktif */}
            <Rise delay={190}>
              <Mark kanji="設定" label="Izin" aside={`${ready} / ${total}`} s={s} />
            {mode === 'debug' && (
              <Permission s={s} c={c} title="Debug USB"
                hint="Ketuk Nomor Versi 7 kali, lalu nyalakan USB debugging."
                on={state.usbDebug} action="Buka" onAction={() => OneLink.openSettings('developer')} />
            )}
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
                  on={state.answerCalls} action="Izinkan" onAction={allowCalls} />
              )}
              {paired && (
                <Permission s={s} c={c} title="Kabar file dari laptop"
                  hint="Notifikasi saat laptop mengirim file ke HP ini."
                  on={state.postNotifications} action="Izinkan" onAction={allowPost} last={mode !== 'lan'} />
            )}
            {paired && mode === 'lan' && (
              <Permission s={s} c={c} title="Kontrol dari laptop saat mirroring"
                hint="Nyalakan oneLink di Setelan, Aksesibilitas. Hanya untuk ketukan dan geseran; isi layar tidak dibaca."
                on={state.touch} action="Buka" onAction={() => OneLink.openAccessibility?.()} last />
              )}
            </Rise>
  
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
  
          <View style={s.colophon}>
              {paired ? <Act title="Lupakan laptop" color={c.mist} onPress={() => OneLink.forget()} s={s} arrow={false} /> : <View />}
              <Text style={s.colophonText}>oneLink · 縁</Text>
            </View>
            </>
          )}
        </ScrollView>

        {/* Navigasi bawah: empat tab berkanji, merah untuk yang aktif */}
        <SafeAreaView edges={['bottom']} style={s.navWrap}>
          <View style={s.nav} accessibilityRole="tablist">
            {TABS.map(([id, kanji, label]) => {
              const on = tab === id;
              const dot = id === 'setup' && ready < total;
              return (
                <Pressable key={id} onPress={() => setTab(id)} accessibilityRole="tab" accessibilityState={{ selected: on }}
                  style={({ pressed }) => [s.navItem, pressed && { opacity: 0.6 }]}>
                  <View style={[s.navMark, on && { backgroundColor: c.torii }]} />
                  <Text style={[s.navKanji, on && { color: c.torii }]}>{kanji}</Text>
                  <Text style={[s.navLabel, on && { color: c.sumi }]}>{label}</Text>
                  {dot ? <View style={s.navDot} /> : null}
                </Pressable>
              );
            })}
          </View>
        </SafeAreaView>
        </>
        )}

        {/* Pencocokan kode: lembar dari bawah, angka serif besar bergaris bawah, dua kelompok */}
        {sheetCode && (
          <View style={s.backdrop}>
            <Rise key={sheetCode} distance={320} style={s.codeSheet}>
              <View style={s.grabber} />
              <Text style={s.eyebrow}>照合 · Cocokkan kode</Text>
              <Text style={[s.codeTitle, s.center]}>Sama dengan angka{'\n'}di {lanCode ? lanCode.name : 'laptop'}?</Text>
              <View style={s.digits}>
                {[...sheetCode].map((d, i) => (
                  <Rise key={i} delay={150 + i * 55} style={[s.digit, i === 3 && { marginLeft: 22 }]}>
                    <Text style={s.digitText}>{d}</Text>
                  </Rise>
                ))}
              </View>
              {secLeft !== null && (
                <Text style={[s.note, s.center, secLeft === 0 && { color: c.torii }]}>
                  {secLeft ? `Berlaku ${Math.floor(secLeft / 60)}:${String(secLeft % 60).padStart(2, '0')}` : 'Kode kedaluwarsa'}
                </Text>
              )}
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
  content: { paddingHorizontal: 24, paddingTop: space.m, paddingBottom: space.xl, gap: 34 },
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

  pageHead: { gap: 4, marginBottom: -6 },
  modeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, padding: 14, borderWidth: HAIR, borderColor: c.line },
  modeOn: { borderColor: c.torii, borderLeftWidth: 3, backgroundColor: c.paper },
  pageTitle: { fontFamily: SERIF, fontSize: 34, lineHeight: 42, color: c.sumi },
  homeActs: { flexDirection: 'row', borderTopWidth: HAIR, borderBottomWidth: HAIR, borderColor: c.line },
  homeAct: { flex: 1, paddingVertical: 18, gap: 4 },
  homeActRule: { borderLeftWidth: HAIR, borderColor: c.line, paddingLeft: 18 },
  homeActKanji: { color: c.torii, fontFamily: SERIF, fontSize: 15 },
  homeActText: { color: c.sumi, fontFamily: SERIF, fontSize: 19 },
  fileRow: { flexDirection: 'row', alignItems: 'baseline', gap: 14, paddingVertical: 12 },
  fileKind: { fontFamily: SERIF, fontSize: 16, color: c.torii, width: 20 },
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: 18, marginTop: 16, marginBottom: 4 },
  preset: { color: c.mist, fontFamily: SERIF, fontSize: 17, paddingBottom: 4, borderBottomWidth: 2, borderColor: 'transparent' },
  presetOn: { color: c.sumi, borderColor: c.torii },
  bands: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 16, marginBottom: 6 },
  band: { alignItems: 'center', gap: 6, flex: 1 },
  bandValue: { color: c.mist, fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
  bandTrack: { width: 36, height: 170 },
  bandLine: { position: 'absolute', top: 0, bottom: 0, left: 17.5, width: 1, backgroundColor: c.line },
  bandZero: { position: 'absolute', top: '50%', left: 8, right: 8, height: 1, backgroundColor: c.mist, opacity: 0.5 },
  bandFill: { position: 'absolute', left: 16.5, width: 3, backgroundColor: c.torii, borderRadius: 2 },
  bandKnob: { position: 'absolute', left: 9, width: 18, height: 18, marginTop: -9, borderRadius: 9, backgroundColor: c.paper, borderWidth: 2, borderColor: c.torii },
  bandFreq: { color: c.mist, fontFamily: SERIF, fontSize: 12 },
  navWrap: { backgroundColor: c.paper, borderTopWidth: HAIR, borderColor: c.line },
  nav: { flexDirection: 'row', paddingHorizontal: 8 },
  navItem: { flex: 1, alignItems: 'center', paddingTop: 10, paddingBottom: 10, gap: 1 },
  navMark: { position: 'absolute', top: -HAIR, width: 22, height: 2, borderRadius: 1, backgroundColor: 'transparent' },
  navKanji: { fontFamily: SERIF, fontSize: 18, lineHeight: 24, color: c.mist },
  navLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6, color: c.mist },
  navDot: { position: 'absolute', top: 8, right: '32%', width: 6, height: 6, borderRadius: 3, backgroundColor: c.torii },

  pad: { minHeight: 220 },
  clickBtn: { flex: 1, height: 54, borderWidth: 1, borderColor: c.line, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  keyRow: { gap: 8, paddingVertical: 2 },
  keyCap: { minWidth: 48, height: 38, paddingHorizontal: 12, borderWidth: HAIR, borderColor: c.line, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: c.paper },
  keyText: { color: c.sumi, fontSize: 13.5, fontWeight: '600' },
  typeBox: { borderWidth: 1, borderColor: c.line, borderRadius: 10, paddingHorizontal: 14, height: 48, color: c.sumi, fontSize: 15, backgroundColor: c.paper },
  toolKanji: { fontFamily: SERIF, fontSize: 22, color: c.torii, width: 28, textAlign: 'center' },
  acts: { flexDirection: 'row', gap: 20, alignItems: 'center', marginTop: 10 },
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
