// App oneLink di HP: status sambungan, kode pencocokan, izin, kirim file dan clipboard, kendali laptop, dan Cari HP.
// Tampilannya sama dengan OneDesk dan oneLink di laptop: kartu membulat, satu aksen biru, ikon garis (lihat shared/theme.js).
// Mode presentasi (ganti slide, timer, catatan, laser) dan Touchpad menempati seluruh layar, komponennya ada di bawah.
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo, Alert, Animated, BackHandler, Image, Modal, NativeModules, PermissionsAndroid, Platform, Pressable as RNPressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View,
  useColorScheme,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { KINDS, SORTS, filesIn, inFolder, kindOf, sortFiles, sortWord } from '../shared/cloud';
import theme from '../shared/theme';
import { buckets, fmtDuration, summarize } from '../shared/usage';
import * as ICONS from './icons';
import { AgentPage } from './Agent';
import { AskPage } from './Ask';
import { LinkPanel, LinksPage } from './Links';
import { WatchPage, WatchRow, WatchSheet } from './Watch';
import { SshPage } from './Ssh';

const { OneLink } = NativeModules;

/** Getaran halus (haptic): 'tick' paling ringan, 'tap', 'double', 'heavy'. Mengikuti pengaturan getar HP. */
const buzz = (kind = 'tap') => OneLink.haptic?.(kind);
/** Pressable biasa dengan getaran 'tap' saat disentuh. Matikan di satu tombol dengan haptic={false}. */
const Pressable = ({ onPressIn, haptic = true, ...props }) => (
  <RNPressable {...props} onPressIn={(e) => { if (haptic) buzz('tap'); onPressIn?.(e); }} />
);
const { space, motion } = theme;

/** Warna (c) dan gaya (s) menurut mode terang atau gelap HP. Dipasang App, dibaca tiap komponen lewat useUi(). */
const HAIR = StyleSheet.hairlineWidth * 2;
export const Ui = createContext(null);
export const useUi = () => useContext(Ui);
/** Nilai untuk Ui. Dipakai App dan panel di atas app lain (Links.jsx). */
export function useTheme() {
  const c = useColorScheme() === 'dark' ? theme.dark : theme.light;
  return useMemo(() => ({ c, s: makeStyles(c) }), [c]);
}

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

export function Rise({ delay, distance = 14, style, children }) {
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

/** Ikon garis putih dari mobile/icons, diwarnai di sini. */
export const Icon = ({ name, size = 20, tint }) => <Image source={ICONS[name]} tintColor={tint} style={{ width: size, height: size }} />;

/** Ikon di dalam lingkaran biru muda; `solid` untuk lingkaran biru penuh. */
export function Badge({ name, size = 42, solid }) {
  const { c } = useUi();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: solid ? c.accent : c.wash }}>
      <Icon name={name} size={Math.round(size * 0.48)} tint={solid ? c.onAccent : c.link} />
    </View>
  );
}

/** Tombol yang mengecil halus saat disentuh. kind: primary | ghost | inverse (di atas kartu biru). */
/** "hari ini, 19.48" atau "24/12, 19.48". */
const madeAt = (ms) => {
  const d = new Date(ms);
  const two = (n) => String(n).padStart(2, '0');
  const day = d.toDateString() === new Date().toDateString() ? 'hari ini' : `${d.getDate()}/${d.getMonth() + 1}`;
  return `${day}, ${two(d.getHours())}.${two(d.getMinutes())}`;
};

export function Button({ title, onPress, kind = 'primary' }) {
  const { s } = useUi();
  const scale = useRef(new Animated.Value(1)).current;
  const to = (v) => Animated.spring(scale, { toValue: v, ...motion.spring, useNativeDriver: true }).start();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} onPressIn={() => to(0.96)} onPressOut={() => to(1)}>
      <Animated.View style={[s.button, s[`button_${kind}`], { transform: [{ scale }] }]}>
        <Text numberOfLines={1} style={[s.buttonText, s[`buttonText_${kind}`]]}>{title}</Text>
      </Animated.View>
    </Pressable>
  );
}

/** Aksi teks ringkas. */
export function Act({ title, onPress, color }) {
  const { s } = useUi();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={12} style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
      <Text style={[s.act, color && { color }]}>{title}</Text>
    </Pressable>
  );
}

/** Sakelar nyala dan mati. */
export function Switch({ value, onChange, disabled, label }) {
  const { c } = useUi();
  return (
    <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: Boolean(value), disabled: Boolean(disabled) }} disabled={disabled} hitSlop={10}
      onPress={() => onChange(!value)}
      style={{ width: 46, height: 27, borderRadius: 14, padding: 3, backgroundColor: value ? c.accent : c.tile, borderWidth: 1, borderColor: value ? c.accent : c.line, opacity: disabled ? 0.45 : 1 }}>
      <View style={{ width: 19, height: 19, borderRadius: 10, backgroundColor: '#FFFFFF', borderWidth: HAIR, borderColor: 'rgba(0,0,0,0.12)', alignSelf: value ? 'flex-end' : 'flex-start' }} />
    </Pressable>
  );
}

export function Card({ children, style }) {
  const { s } = useUi();
  return <View style={[s.card, style]}>{children}</View>;
}

/** Kepala kartu: judul di kiri, keterangan pendek atau sakelar di kanan. */
function Head({ title, aside }) {
  const { s } = useUi();
  return (
    <View style={s.head}>
      <Text style={s.headTitle}>{title}</Text>
      {typeof aside === 'string' ? <Text style={s.hintSmall}>{aside}</Text> : aside}
    </View>
  );
}

/** Satu baris di kartu berisi daftar. Dengan onPress seluruh baris bisa disentuh dan bertanda panah. */
export function Row({ icon, title, hint, bad, right, onPress, disabled, first, children, role = 'button', state }) {
  const { s, c } = useUi();
  const body = (
    <>
      {icon ? <Badge name={icon} /> : null}
      <View style={s.flex}>
        <Text style={s.rowTitle} numberOfLines={2}>{title}</Text>
        {hint ? <Text style={[s.hintSmall, bad && { color: c.bad }]}>{hint}</Text> : null}
        {children}
      </View>
      {right ?? (onPress ? <Icon name="next" size={16} tint={c.muted} /> : null)}
    </>
  );
  const look = [s.row, !first && s.rowRule, disabled && { opacity: 0.5 }];
  return onPress
    ? <Pressable onPress={onPress} disabled={disabled} accessibilityRole={role} accessibilityState={state} style={({ pressed }) => [look, pressed && { opacity: 0.6 }]}>{body}</Pressable>
    : <View style={look}>{body}</View>;
}

/** Kotak aksi ringkas, dua sebaris: ikon di kiri, nama di kanan. */
function Tile({ icon, title, hint, onPress, disabled }) {
  const { s } = useUi();
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" style={({ pressed }) => [s.card, s.tile, disabled && { opacity: 0.5 }, pressed && { opacity: 0.7 }]}>
      <Badge name={icon} size={38} />
      <View style={s.flex}>
        <Text style={s.rowTitle} numberOfLines={1}>{title}</Text>
        <Text style={s.hintSmall} numberOfLines={1}>{hint}</Text>
      </View>
    </Pressable>
  );
}

/** Aksi cepat di Beranda: empat sebaris, ikon di atas nama. */
function Quick({ icon, label, onPress, disabled }) {
  const { s } = useUi();
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" style={({ pressed }) => [s.quick, disabled && { opacity: 0.4 }, pressed && { opacity: 0.6 }]}>
      <Badge name={icon} size={46} />
      <Text style={s.quickText} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

/** Angka kecil dengan keterangan di bawahnya, tiga sebaris di dalam kartu. */
function Stat({ value, label, bad }) {
  const { s, c } = useUi();
  return (
    <View style={s.stat}>
      <Text style={[s.statValue, bad && { color: c.bad }]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      <Text style={s.hintSmall}>{label}</Text>
    </View>
  );
}

/** Logo oneLink tanpa SVG: lingkaran dengan celah di atas, titik biru menutup celahnya. */
function Logo({ size = 24 }) {
  const { c } = useUi();
  const stroke = size * 0.13;
  const d = size * 0.2;
  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: size / 2, borderWidth: stroke, borderColor: c.text }} />
      <View style={{ position: 'absolute', top: -d, left: size / 2 - d, width: d * 2, height: d * 1.7, backgroundColor: c.window }} />
      <View style={{ position: 'absolute', top: -d / 2 + stroke / 2, left: size / 2 - d / 2, width: d, height: d, borderRadius: d / 2, backgroundColor: c.accent }} />
    </View>
  );
}

/** HP dan laptop. Layar HP terisi sesuai baterainya; lingkaran di tengah menunjukkan jalurnya dan berdenyut pelan. */
function LinkArt({ online, level, icon }) {
  const { c, s } = useUi();
  const pulse = usePulse(online);
  const line = { borderColor: c.object, backgroundColor: c.card };
  const dots = [0, 1, 2, 3].map((i) => <View key={i} style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: c.object, opacity: online ? 1 : 0.4 }} />);
  return (
    <View style={s.art} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[s.artPhone, line]}>
        <View style={{ width: 14, height: 3, borderRadius: 2, backgroundColor: c.object, opacity: 0.35, alignSelf: 'center' }} />
        <View style={s.artScreen}>{online ? <View style={{ height: `${Math.max(8, Math.min(100, level))}%`, backgroundColor: c.accent }} /> : null}</View>
      </View>
      <View style={s.artDots}>{dots}</View>
      <View style={{ width: 26, height: 26, alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: 13, backgroundColor: online ? c.accent : c.object, opacity: pulse }]} />
        <Icon name={online ? icon : 'close'} size={15} tint="#FFFFFF" />
      </View>
      <View style={s.artDots}>{dots}</View>
      <View style={{ alignItems: 'center' }}>
        <View style={[s.artLaptop, line]}>
          <View style={{ flex: 1, borderRadius: 4, padding: 5, gap: 4 }}>
            <View style={[StyleSheet.absoluteFill, { borderRadius: 4, backgroundColor: c.accent, opacity: online ? 0.22 : 0.08 }]} />
            <View style={{ width: 26, height: 5, borderRadius: 3, backgroundColor: online ? c.accent : c.object, opacity: online ? 1 : 0.35 }} />
            <View style={{ width: 42, height: 5, borderRadius: 3, backgroundColor: c.object, opacity: 0.35 }} />
          </View>
        </View>
        <View style={{ width: 92, height: 6, marginTop: 3, borderBottomLeftRadius: 8, borderBottomRightRadius: 8, backgroundColor: c.object }} />
      </View>
    </View>
  );
}

/** Baterai dengan isi sesuai persennya; merah saat hampir habis, petir saat mengisi. */
function BatteryArt({ level, charging, low }) {
  const { c } = useUi();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ width: 106, height: 50, borderRadius: 14, borderWidth: 2.5, borderColor: c.object, padding: 4 }}>
        <View style={{ width: `${Math.max(12, Math.min(100, level))}%`, height: '100%', borderRadius: 8, backgroundColor: low && !charging ? c.bad : c.accent }} />
        {charging ? <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}><Icon name="bolt" size={22} tint={level > 50 ? '#FFFFFF' : c.text} /></View> : null}
      </View>
      <View style={{ width: 5, height: 18, borderRadius: 3, marginLeft: 3, backgroundColor: c.object }} />
    </View>
  );
}

/** Baris izin: yang sudah aktif bertanda centang, yang belum punya tombol. */
function Permission({ title, hint, on, action, onAction, icon, first }) {
  const { c } = useUi();
  return (
    <Row icon={icon} title={title} hint={on ? null : hint} first={first}
      right={on ? <Icon name="check" size={18} tint={c.good} /> : <Act title={action} onPress={onAction} />} />
  );
}

const CLIP_RESULT = {
  sent: 'Terkirim. Tempel di komputer.',
  empty: 'Clipboard HP kosong. Salin teks dulu.',
  not_paired: 'Cocokkan dulu dengan komputer.',
  unreachable: 'Komputer tidak terjangkau. Pastikan oneLink terbuka di komputer.',
  rejected: 'Komputer menolak. Coba cocokkan ulang.',
};

/** Yang bisa dilakukan dari laptop. */
const FEATURES = [
  ['bell', 'Notifikasi', 'baca dan balas'],
  ['monitor', 'Layar HP', 'mirroring dan rekam'],
  ['picture', 'Galeri dan file', 'ambil dan kirim'],
  ['chat', 'SMS dan panggilan', 'kirim, angkat, tolak'],
  ['apps', 'Aplikasi', 'buka di komputer'],
  ['search', 'Cari HP', 'bunyi walau senyap'],
];

/** Kepala layar penuh: tombol kembali dan judul. */
export function FullHead({ title, onClose, right }) {
  const { s, c } = useUi();
  return (
    <View style={s.fullHead}>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Selesai" hitSlop={8} style={({ pressed }) => [s.backBtn, pressed && { opacity: 0.6 }]}>
        <Icon name="back" size={20} tint={c.text} />
      </Pressable>
      <Text style={[s.fullTitle, s.flex]} numberOfLines={1}>{title}</Text>
      {right}
    </View>
  );
}

/** Pemberitahuan singkat di atas halaman, mis. laptop tidak terhubung. */
export function Notice({ text, children }) {
  const { s, c } = useUi();
  return (
    <View style={s.notice}>
      <Icon name="alert" size={20} tint={c.bad} />
      <Text style={[s.note, s.flex]}>{text}</Text>
      {children}
    </View>
  );
}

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
function Presenter({ onClose, online }) {
  const { s, c } = useUi();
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
      <FullHead title="Presentasi" onClose={onClose} />
      {!online && <Notice text="Sambungan ke laptop terputus. Tombol aktif lagi begitu tersambung." />}

      <Card style={s.timerCard}>
        <View style={s.flex}>
          <Text style={[s.timer, running && { color: c.link }]}>{clock(sec)}</Text>
          <Text style={s.hintSmall}>{running ? 'Berjalan' : sec ? 'Dijeda' : 'Siap'}</Text>
        </View>
        {sec ? <Act title="Ulang" color={c.muted} onPress={() => { setRunning(false); setSec(0); }} /> : null}
        <Pressable onPress={() => setRunning(!running)} accessibilityRole="button" accessibilityLabel={running ? 'Jeda' : sec ? 'Lanjut' : 'Mulai'}
          style={({ pressed }) => [s.round, pressed && { opacity: 0.7 }]}>
          <Icon name={running ? 'pause' : 'play'} size={24} tint={c.onAccent} />
        </Pressable>
      </Card>

      {/* Bidang laser: posisi jari di sini menjadi posisi titik merah di layar laptop */}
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
            <Text style={s.laserTitle}>Geser jari di sini</Text>
            <Text style={[s.hintSmall, s.center]}>Titik laser merah muncul di layar laptop,{'\n'}hilang saat jari diangkat.</Text>
          </View>
        )}
      </View>

      <View style={s.slideRow}>
        <Pressable style={({ pressed }) => [s.slideBtn, s.slidePrev, pressed && { opacity: 0.6 }]} onPress={() => send('prev')} accessibilityRole="button" accessibilityLabel="Slide sebelumnya">
          <Icon name="back" size={28} tint={c.text} />
        </Pressable>
        <Pressable style={({ pressed }) => [s.slideBtn, s.slideNext, pressed && { opacity: 0.8 }]} onPress={() => send('next')} accessibilityRole="button">
          <Text style={s.slideLabel}>Berikutnya</Text>
          <Icon name="next" size={26} tint={c.onAccent} />
        </Pressable>
      </View>
      {msg && <Text style={[s.note, s.center, { color: c.bad }]}>{msg}</Text>}

      <TextInput
        style={s.notes}
        value={notes}
        onChangeText={setNotes}
        placeholder="Catatan, hanya tersimpan di layar ini"
        placeholderTextColor={c.muted}
        multiline
      />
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
function Touchpad({ onClose, online }) {
  const { s, c } = useUi();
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
      <FullHead title="Touchpad" onClose={onClose} />
      {(!online || msg) && (
        <Notice text={!online ? 'Sambungan ke laptop terputus.' : msg}>
          {!ready && online ? <Act title="Coba lagi" onPress={() => OneLink.inputStart?.().then((why) => { setReady(!why); setMsg(why ?? null); })} /> : null}
        </Notice>
      )}
      <View
        style={[s.laserPad, s.pad, dragging && { backgroundColor: c.wash }]}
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
        <Pressable style={({ pressed }) => [s.clickBtn, pressed && { opacity: 0.6 }]} onPress={() => push({ t: 'c', b: 'left', n: 1 })} accessibilityRole="button">
          <Text style={s.rowTitle}>Klik</Text>
        </Pressable>
        <Pressable style={({ pressed }) => [s.clickBtn, pressed && { opacity: 0.6 }]} onPress={() => push({ t: 'c', b: 'right', n: 1 })} accessibilityRole="button">
          <Text style={s.rowTitle}>Klik kanan</Text>
        </Pressable>
      </View>
      <ScrollView horizontal style={{ flexGrow: 0 }} showsHorizontalScrollIndicator={false} contentContainerStyle={s.keyRow} keyboardShouldPersistTaps="always">
        {PAD_KEYS.map(([k, label]) => (
          <Pressable key={k} onPress={() => key(k)} accessibilityRole="button" style={({ pressed }) => [s.keyCap, pressed && { opacity: 0.6 }]}>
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
        placeholderTextColor={c.muted}
        returnKeyType="send"
      />
    </View>
  );
}

// ---------- Mikrofon dan webcam untuk laptop ----------

/** Dua alat yang dinyalakan dari HP: mikrofon dan kamera dipakai laptop (Zoom, Meet). */
function MicCam({ state, online }) {
  const { s, c } = useUi();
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
    <Card style={s.list}>
      <Row first icon="mic" title="Mikrofon HP" bad={micError}
        hint={micError || (state.mic ? `${state.micMuted ? 'Dibisukan. ' : ''}Pilih mikrofon oneLink di Zoom atau Meet.` : 'Pakai HP sebagai mikrofon laptop.')}
        right={<Switch label="Mikrofon HP" value={state.mic || busy === 'mic'} disabled={busy === 'mic' || (!state.mic && !online)} onChange={(v) => (v ? startMic() : OneLink.micStop())} />}>
        {state.mic ? <View style={s.acts}><Act title={state.micMuted ? 'Suarakan' : 'Bisukan'} onPress={() => OneLink.micMute(!state.micMuted)} /></View> : null}
      </Row>
      <Row icon="camera" title="Webcam HP" bad={camError}
        hint={camError || (state.cam ? `Kamera ${state.camFront ? 'depan' : 'belakang'}. Gambar tampil di jendela Kamera HP di laptop.` : 'Pakai kamera HP sebagai webcam, gambar 720p.')}
        right={<Switch label="Webcam HP" value={state.cam || busy === 'cam'} disabled={busy === 'cam' || (!state.cam && !online)} onChange={(v) => (v ? startCam(false) : OneLink.camStop())} />}>
        {state.cam ? <View style={s.acts}><Act title={state.camFront ? 'Pakai kamera belakang' : 'Pakai kamera depan'} onPress={() => startCam(!state.camFront)} /></View> : null}
      </Row>
      {msg ? <Text style={[s.hintSmall, s.listNote, { color: c.bad }]}>{msg}</Text> : null}
    </Card>
  );
}

const PHOTO = /\.(jpe?g|png|webp|heic|heif|avif|gif|bmp|mp4|mov|mkv|webm|m4v|3gp)$/i; // yang punya gambar kecil dari laptop
const EXAMPLES = ['kucing di sofa', 'struk belanja', 'foto November', 'tugas basis data'];

/** Ukuran singkat: "820 KB", "46 MB", "7,4 GB". */
export function fmtSize(n) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace('.', ',')} GB`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`;
  return `${Math.max(1, Math.round(n / 1e3))} KB`;
}

const askCloud = async (request) => {
  try { return JSON.parse(await OneLink.cloud(JSON.stringify(request))); } catch { return { problem: 'Laptop tidak menjawab. Coba lagi.' }; }
};

/** Keadaan cloud di laptop dalam kata sehari hari. */
function cloudPhase(list) {
  if (!list.on) return 'Belum tersambung';
  return { idle: 'Terbaru', busy: 'Laptop sedang mengunggah', paused: 'Dijeda di laptop', metered: 'Menunggu WiFi', halt: 'Perlu dilihat di laptop', error: 'Server tidak terjangkau' }[list.phase] ?? 'Menunggu laptop';
}

/** Lembar bawah untuk satu file cloud atau foto hasil pencarian: Buka, Simpan ke HP, Bagikan. */
function CloudSheet({ file, thumb, online, onClose, onLink }) {
  const { s } = useUi();
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const use = async (what) => {
    setBusy(what);
    setMsg(null);
    const r = await OneLink.cloudUse(what, file.id, file.name, file.size, file.at);
    setBusy(null);
    setMsg(r);
  };
  const go = (what) => (busy || !online ? undefined : () => use(what));
  return (
    <Modal transparent statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={onClose}>
      <RNPressable style={s.veil} onPress={onClose} accessibilityLabel="Tutup" />
      <SafeAreaView edges={['bottom']} style={s.sheetWrap} pointerEvents="box-none">
        <Rise distance={240} style={[s.codeSheet, { alignItems: 'stretch' }]}>
          {thumb ? <Image source={{ uri: thumb }} style={s.preview} resizeMode="contain" accessibilityLabel={file.name} /> : null}
          <View style={s.heroRow}>
            {thumb ? null : <Badge name={fileIcon(file.name)} />}
            <View style={s.flex}>
              <Text style={s.rowTitle} numberOfLines={3}>{file.name}</Text>
              <Text style={s.hintSmall}>{fmtSize(file.size)}, {new Date(file.when ?? file.at * 1000).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</Text>
            </View>
          </View>
          {file.text ? <Text style={s.hint}>{file.page ? `Halaman ${file.page}: ` : ''}{file.text}</Text> : null}
          <Button title={busy === 'open' ? 'Mengambil…' : 'Buka'} onPress={go('open')} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={s.flex}><Button kind="ghost" title={busy === 'save' ? 'Menyimpan…' : 'Simpan ke HP'} onPress={go('save')} /></View>
            <View style={s.flex}><Button kind="ghost" title={busy === 'share' ? 'Mengambil…' : 'Bagikan'} onPress={go('share')} /></View>
          </View>
          {onLink && online ? <Button kind="ghost" title="Buat tautan" onPress={busy ? undefined : onLink} /> : null}
          <Text accessibilityLiveRegion="polite" style={[s.hintSmall, s.center]}>{online ? (msg ?? 'File diambil saat tombolnya ditekan.') : 'Hubungkan laptop untuk mengambil file ini.'}</Text>
        </Rise>
      </SafeAreaView>
    </Modal>
  );
}

/** Hasil pencarian: foto dalam kisi, lalu dokumen dengan kalimat yang cocok. */
function CloudResults({ found, online, live, thumbs, load, onFile, onLearn }) {
  const { s, c } = useUi();
  const [kind, setKind] = useState('all');
  const [more, setMore] = useState(1);
  const photos = kind === 'docs' ? [] : found.photos.slice(0, more * 12);
  const docs = kind === 'photos' ? [] : found.docs;
  const wanted = photos.map((p) => p.id).join('\n');
  useEffect(() => { if (live && wanted) load(wanted.split('\n')); }, [wanted, live]); // eslint-disable-line react-hooks/exhaustive-deps
  const none = !photos.length && !docs.length;
  return (
    <>
      <View style={s.presets}>
        {[['all', 'Semua'], ['photos', `Foto ${found.photos.length}`], ['docs', `Dokumen ${found.docs.length}`]].map(([id, label]) => (
          <Pressable key={id} onPress={() => setKind(id)} accessibilityRole="button" accessibilityState={{ selected: kind === id }} hitSlop={4} style={[s.chip, kind === id && { backgroundColor: c.accent }]}>
            <Text style={[s.chipText, kind === id && { color: c.onAccent, fontWeight: '600' }]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {found.close ? <Text style={[s.hint, s.section]}>Tidak ada yang cocok dengan semua kata. Ini yang paling dekat.</Text> : null}
      {none ? <Card><Text style={s.note}>Tidak ada yang cocok. Coba kata lain, misalnya nama benda, bulan, atau kata di dalam dokumen.</Text></Card> : null}
      {photos.length ? (
        <View style={s.photoGrid}>
          {photos.map((p) => (
            <Pressable key={p.id} onPress={() => onFile(p)} accessibilityRole="imagebutton" accessibilityLabel={p.name} style={({ pressed }) => [s.photo, pressed && { opacity: 0.7 }]}>
              {thumbs[p.id] ? <Image source={{ uri: thumbs[p.id] }} style={StyleSheet.absoluteFill} /> : <Icon name={p.video ? 'play' : 'picture'} tint={c.muted} />}
              {p.video && thumbs[p.id] ? <View style={s.playMark}><Icon name="play" size={14} tint="#FFFFFF" /></View> : null}
            </Pressable>
          ))}
        </View>
      ) : null}
      {kind !== 'docs' && found.photos.length > photos.length ? <Button kind="ghost" title="Tampilkan foto lainnya" onPress={() => setMore(more + 1)} /> : null}
      {docs.length ? (
        <Card style={s.list}>
          {docs.map((d, i) => <Row key={d.id} first={i === 0} icon={fileIcon(d.name)} title={d.name} onPress={() => onFile(d)} hint={d.text ? `${d.page ? `Halaman ${d.page}: ` : ''}${d.text}` : `${fmtSize(d.size)}, ${ago(d.at * 1000)}`} />)}
        </Card>
      ) : null}
      {found.busy ? <Text style={[s.hintSmall, s.center]}>Laptop masih membaca foto dan file. Hasilnya bertambah sendiri nanti.</Text>
        : found.unknown ? (
          <Card style={s.list}>
            <Row first icon="spark" title="Kenali isi foto" hint={`${found.unknown} foto belum dikenali. AI di laptop membacanya sekali, tanpa internet.`} right={<Act title="Mulai" onPress={onLearn} />} />
          </Card>
        ) : null}
      <Text style={[s.hintSmall, s.center]}>{online ? 'Dicari oleh laptopmu, tanpa internet' : 'Hanya nama file. Hubungkan laptop untuk mencari isi foto dan dokumen'}</Text>
    </>
  );
}

/** "27 Des 18.20", dengan tahunnya jika bukan tahun ini. */
function fmtDate(at) {
  const d = new Date(at * 1000);
  const old = d.getFullYear() !== new Date().getFullYear();
  return `${d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', ...(old && { year: 'numeric' }) })}${old ? '' : ` ${pad2(d.getHours())}.${pad2(d.getMinutes())}`}`;
}

/** Tombol ikon di kepala tab Cloud. */
export function HeadBtn({ icon, label, onPress }) {
  const { s, c } = useUi();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [s.headBtn, pressed && { opacity: 0.5 }]}>
      <Icon name={icon} size={23} tint={c.text} />
    </Pressable>
  );
}

/** Gambar kecil foto, atau ikon berwarna menurut jenisnya. */
export function FilePic({ file, thumb, style, size = 26 }) {
  const { c } = useUi();
  const [, , icon, color] = file.dir ? [null, null, 'folder', 'caution'] : kindOf(file.name);
  return <View style={style}>{thumb ? <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} /> : <Icon name={icon} size={size} tint={c[color]} />}</View>;
}

/** Isi folder atau satu jenis file: urutan, daftar atau kotak, dan pilihan dengan menahan lama. */
function FileList({ items, sort, onSort, grid, onGrid, thumbs, load, online, picked, onPick, onOpen, empty }) {
  const { s, c } = useUi();
  const [more, setMore] = useState(1);
  const [asking, setAsking] = useState(false);
  const [by, down] = sort;
  const shown = sortFiles(items, by, down).slice(0, more * 60);
  const wanted = shown.filter((f) => !f.dir && PHOTO.test(f.name)).map((f) => f.id).join('\n');
  useEffect(() => { if (online && wanted) load(wanted.split('\n')); }, [wanted, online]); // eslint-disable-line react-hooks/exhaustive-deps
  const press = (f) => (picked.size ? onPick(f) : onOpen(f));
  const props = (f) => ({
    onPress: () => press(f), onLongPress: () => { buzz('heavy'); onPick(f); }, delayLongPress: 350, accessibilityRole: picked.size ? 'checkbox' : 'button',
    accessibilityLabel: f.dir ? `Folder ${f.name}, ${f.count} file` : f.name, accessibilityHint: 'Tahan lama untuk memilih', accessibilityState: picked.size ? { checked: picked.has(f.id) } : undefined,
  });
  const mark = (f) => (picked.size ? <Icon name={picked.has(f.id) ? 'picked' : 'circle'} size={24} tint={picked.has(f.id) ? c.link : c.muted} /> : null);
  const hint = (f) => (f.dir ? `${f.count} file, ${fmtDate(f.at)}` : `${fmtSize(f.size)}, ${fmtDate(f.at)}`);
  return (
    <>
      <View style={s.bar}>
        <Pressable onPress={() => setAsking(true)} accessibilityRole="button" accessibilityLabel={`Urutan: ${SORTS.find((x) => x[0] === by)[1]}, ${sortWord(by, down)}`} hitSlop={10} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Icon name="sort" size={17} tint={c.muted} />
          <Text style={s.hint}>{SORTS.find((x) => x[0] === by)[1]}, {sortWord(by, down)}</Text>
        </Pressable>
        <Pressable onPress={onGrid} accessibilityRole="button" accessibilityLabel={grid ? 'Tampilkan sebagai daftar' : 'Tampilkan sebagai kotak'} hitSlop={12}><Icon name={grid ? 'list' : 'apps'} size={20} tint={c.muted} /></Pressable>
      </View>
      {!items.length ? <Card><Text style={s.note}>{empty}</Text></Card> : grid ? (
        <View style={[s.photoGrid, { rowGap: 14 }]}>
          {shown.map((f) => (
            <Pressable key={f.id} {...props(f)} style={({ pressed }) => [{ width: '31.9%', gap: 5 }, pressed && { opacity: 0.6 }]}>
              <View>
                <FilePic file={f} thumb={thumbs[f.id]} size={38} style={[s.photo, { width: '100%' }]} />
                {picked.size ? <View style={s.mark}>{mark(f)}</View> : null}
              </View>
              <Text style={s.tileName} numberOfLines={2}>{f.name}</Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <Card style={s.list}>
          {shown.map((f, i) => (
            <Pressable key={f.id} {...props(f)} style={({ pressed }) => [s.fileRow, i > 0 && s.rowRule, pressed && { opacity: 0.6 }]}>
              {mark(f)}
              <FilePic file={f} thumb={thumbs[f.id]} style={s.filePic} />
              <View style={s.flex}>
                <Text style={s.fileName} numberOfLines={1} ellipsizeMode="middle">{f.name}</Text>
                <Text style={s.hintSmall}>{hint(f)}</Text>
              </View>
            </Pressable>
          ))}
        </Card>
      )}
      {items.length > shown.length ? <Button kind="ghost" title={`Tampilkan ${Math.min(60, items.length - shown.length)} lagi`} onPress={() => setMore(more + 1)} /> : null}
      {asking ? (
        <Modal transparent statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={() => setAsking(false)}>
          <RNPressable style={s.veil} onPress={() => setAsking(false)} accessibilityLabel="Tutup" />
          <SafeAreaView edges={['bottom']} style={s.sheetWrap} pointerEvents="box-none">
            <Rise distance={240} style={[s.codeSheet, { alignItems: 'stretch', gap: 2 }]}>
              <Text style={[s.headTitle, { marginBottom: 8 }]}>Urutkan</Text>
              {SORTS.flatMap(([id, label, first]) => [first, !first].map((d) => [id, label, d])).map(([id, label, d]) => {
                const on = id === by && d === down;
                return (
                  <Pressable key={`${id}${d}`} onPress={() => { onSort([id, d]); setAsking(false); }} accessibilityRole="radio" accessibilityState={{ checked: on }} style={({ pressed }) => [s.bar, { minHeight: 46 }, pressed && { opacity: 0.6 }]}>
                    <Text style={[s.fileName, on && { color: c.link, fontWeight: '600' }]}>{label}, {sortWord(id, d)}</Text>
                    {on ? <Icon name="check" tint={c.link} /> : null}
                  </Pressable>
                );
              })}
            </Rise>
          </SafeAreaView>
        </Modal>
      ) : null}
    </>
  );
}

const NONE = new Map();

/**
 * Cloud: isi OneDesk Cloud dengan susunan seperti pengelola file di HP, foto kamera otomatis, dan pencarian cerdas.
 * Selama laptop terhubung semuanya dikerjakan laptop (OneLink.cloud, lihat Cloud.kt). Saat laptop mati atau jauh, daftar dan filenya
 * langsung dari server (Direct.kt) jika aksesnya sudah dipasang. Tanpa keduanya, yang tampil daftar nama terakhir (shared/cloud.js).
 *
 * view: null (halaman awal), { folder }, { kind }, { links: true } untuk tautan berbagi, atau { laptop: true, folder } untuk folder laptop yang hanya bisa dibaca. onBar mengganti bilah tab dengan aksi selama memilih file.
 */
function CloudTab({ online, paired, mode, notifications, links, onBar, onTop }) {
  const { s, c } = useUi();
  const [view, setView] = useState(null);
  const [list, setList] = useState(null);
  const [names, setNames] = useState([]);
  const [msg, setMsg] = useState(null);
  const [queue, setQueue] = useState({ waiting: [], count: 0, bytes: 0 });
  const [searching, setSearching] = useState(false);
  const [words, setWords] = useState('');
  const [found, setFound] = useState(null);
  const [thumbs, setThumbs] = useState({});
  const [file, setFile] = useState(null);
  const [sort, setSort] = useState(['at', true]);
  const [grid, setGrid] = useState(false);
  const [picked, setPicked] = useState(NONE);
  const [making, setMaking] = useState(null); // file untuk panel Buat tautan
  const [work, setWork] = useState(null); // yang sedang diambil dari laptop, untuk banyak file
  const last = useRef(0); // hanya jawaban pencarian terakhir yang ditampilkan
  const top = useRef(null); // isi folder teratas saat daftar nama terakhir dibaca
  const asked = useRef(new Set());
  const folder = view?.folder ?? '';
  const laptop = Boolean(view?.laptop);
  const [lap, setLap] = useState(null); // isi folder laptop
  const direct = queue.direct ?? '';
  const [installing, setInstalling] = useState(false);
  const far = !online && direct === 'works'; // laptop tidak ada, server dibuka langsung
  const live = online || far;
  const ask = (request) => askCloud(far ? { ...request, direct: true } : request);

  const load = async (ids) => {
    const left = ids.filter((id) => !asked.current.has(id));
    left.forEach((id) => asked.current.add(id));
    for (let i = 0; i < left.length; i += 6) {
      const r = await ask({ do: 'thumbs', ids: left.slice(i, i + 6) });
      if (!r.thumbs) { left.slice(i).forEach((id) => asked.current.delete(id)); return; }
      setThumbs((t) => ({ ...t, ...Object.fromEntries(Object.entries(r.thumbs).map(([id, data]) => [id, `data:image/jpeg;base64,${data}`])) }));
    }
  };

  // Daftar terakhir disimpan di HP, supaya nama file tetap bisa dilihat dan dicari tanpa laptop
  useEffect(() => {
    OneLink.cloudKept?.().then((text) => {
      const kept = JSON.parse(text || 'null');
      if (!kept) return;
      setNames((n) => (n.length ? n : kept.names));
      setList((l) => l ?? kept.list);
    }).catch(() => {});
  }, []);

  // Yang belum punya gambar kecil dicoba lagi saat jalurnya berganti
  useEffect(() => { asked.current = new Set(Object.keys(thumbs)); }, [online]); // eslint-disable-line react-hooks/exhaustive-deps

  // Langsung dari server: satu daftar berisi semuanya, dan foldernya disusun di HP
  useEffect(() => {
    if (!far) return undefined;
    let on = true;
    const read = async () => {
      const r = await askCloud({ do: 'names', direct: true });
      if (!on) return;
      setMsg(r.problem ?? null);
      if (r.problem) return;
      const { names: all, ...rest } = r;
      setNames(all);
      setList(rest);
      top.current = null;
      OneLink.cloudKeep(JSON.stringify({ list: rest, names: all }));
    };
    read();
    const id = setInterval(read, 30_000);
    return () => { on = false; clearInterval(id); };
  }, [far]);

  // Pemasangan akses langsung: HP mencoba servernya sendiri, lalu memberi tahu laptop setelah berhasil
  useEffect(() => {
    if (!online || !direct) return undefined;
    if (list?.direct === 'gone') { OneLink.cloudDirectOff(); return undefined; }
    if (direct === 'works') { if (list?.direct === 'key') askCloud({ do: 'direct', works: true }); return undefined; }
    const id = setInterval(() => askCloud({ do: 'names', direct: true }), 15_000);
    return () => clearInterval(id);
  }, [online, direct, list?.direct]);

  useEffect(() => {
    if (!online || !laptop) return undefined;
    let on = true;
    const read = async () => {
      const r = await askCloud({ do: 'laptop', folder });
      if (!on) return;
      setMsg(r.problem ?? null);
      if (!r.problem) setLap(r);
    };
    read();
    const id = setInterval(read, 15_000);
    return () => { on = false; clearInterval(id); };
  }, [online, laptop, folder]);

  useEffect(() => {
    if (!online || laptop) return undefined;
    let on = true;
    const read = async () => {
      const r = await askCloud({ do: 'list', folder });
      if (!on) return;
      if (r.problem) return setMsg(r.problem);
      setMsg(null);
      setList(r);
      if (folder) return;
      // Nama dibaca ulang hanya jika isinya berubah
      const now = JSON.stringify(r.items);
      if (top.current === now) return;
      const all = await askCloud({ do: 'names' });
      if (!on || !all.names) return;
      setNames(all.names);
      top.current = now;
      OneLink.cloudKeep(JSON.stringify({ list: r, names: all.names }));
    };
    read();
    const id = setInterval(read, 10_000);
    return () => { on = false; clearInterval(id); };
  }, [online, laptop, folder]);

  useEffect(() => {
    const read = () => OneLink.cloudState?.().then((j) => setQueue(JSON.parse(j))).catch(() => {});
    read();
    const id = setInterval(read, 2000);
    return () => clearInterval(id);
  }, []);

  // Pencarian menunggu jari berhenti mengetik sebentar
  const search = async (text) => {
    const id = ++last.current;
    const asks = text.toLowerCase().split(/\s+/).filter(Boolean);
    if (!asks.length) return setFound(null);
    if (laptop) {
      const r = online ? await askCloud({ do: 'laptop', folder, words: text }) : { problem: 'Hubungkan laptop untuk mencari di dalamnya.' };
      if (id !== last.current) return undefined;
      setMsg(r.problem ?? null);
      return setFound(r.problem ? null : { laptop: r.items });
    }
    if (!online) {
      const hits = names.filter((n) => asks.every((w) => n.id.toLowerCase().includes(w)));
      return setFound({ photos: hits.filter((n) => PHOTO.test(n.name)).slice(0, 120), docs: hits.filter((n) => !PHOTO.test(n.name)).slice(0, 60) });
    }
    const r = await askCloud({ do: 'search', words: text });
    if (id !== last.current) return undefined;
    if (r.problem) { setMsg(r.problem); return setFound(null); }
    setMsg(null);
    return setFound(r);
  };
  useEffect(() => {
    if (!words.trim()) { last.current++; setFound(null); return undefined; }
    const id = setTimeout(() => search(words), 450);
    return () => clearTimeout(id);
  }, [words, online]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (next) => { setPicked(NONE); setMsg(null); setView(next); onTop(); };
  useEffect(() => { if (links) go({ links: true }); }, [links]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeSearch = () => { setWords(''); setSearching(false); onTop(); };
  const up = () => go(folder ? { ...view, folder: folder.split('/').slice(0, -1).join('/') } : null);
  // Tombol kembali HP: batal memilih, tutup pencarian, lalu naik satu folder
  const choosing = picked.size > 0;
  useEffect(() => {
    if ((!choosing && !searching && !view) || view?.links) return undefined; // halaman Tautan mengurus tombolnya sendiri
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (choosing) setPicked(NONE); else if (searching) closeSearch(); else up(); return true; });
    return () => sub.remove();
  }, [choosing, searching, view]); // eslint-disable-line react-hooks/exhaustive-deps

  // Folder laptop dibuka satu per satu, jadi yang bisa dipilih di sana hanya filenya
  const pick = (f) => (laptop && f.dir) || setPicked((old) => { const next = new Map(old); if (!next.delete(f.id)) next.set(f.id, f); return next; });
  const chosen = useMemo(() => filesIn([...picked.values()], names), [picked, names]);
  const takeAll = async (what) => {
    setMsg(null);
    // Laptop mengirim paling banyak 5000 nama. Folder yang belum lengkap tidak diam diam diambil sebagian
    const short = [...picked.values()].find((p) => p.dir && filesIn([p], names).length < p.count);
    if (short) return setMsg(`Daftar isi ${short.name} di HP belum lengkap. Buka foldernya, lalu pilih filenya.`);
    if (what === 'link') {
      if (!direct) return setMsg('Pasang dulu akses cloud di halaman Cloud, supaya HP bisa membuat tautan.');
      // Isi folder memakai nama foldernya, sama dengan tautan dari laptop
      const base = (f) => [...picked.values()].find((p) => p.dir && f.id.startsWith(`${p.id}/`));
      setMaking(chosen.map((f) => { const p = base(f); return { ...f, name: p ? p.name + f.id.slice(p.id.length) : f.name, thumb: thumbs[f.id] }; }));
      return undefined;
    }
    if (what === 'share') {
      if (chosen.length > 100) return setMsg('Android hanya bisa membagikan sekitar 100 file sekaligus. Kurangi pilihannya.');
      setWork(`Mengambil ${chosen.length} file…`);
      const why = chosen.length === 1 ? await OneLink.cloudUse('share', chosen[0].id, chosen[0].name, chosen[0].size, chosen[0].at) : await OneLink.cloudShareAll(JSON.stringify(chosen));
      setWork(null);
      if (why) setMsg(why); else setPicked(NONE);
      return undefined;
    }
    let failed = 0;
    let why = null;
    for (const [i, f] of chosen.entries()) {
      setWork(`Menyimpan ${i + 1} dari ${chosen.length} file…`);
      const r = await OneLink.cloudUse('save', f.id, f.name, f.size, f.at);
      if (!r?.startsWith('Tersimpan')) { failed++; why = r; }
    }
    setWork(null);
    setPicked(NONE);
    setMsg(failed ? `${failed} dari ${chosen.length} file gagal disimpan. ${why ?? ''}` : null);
    if (!failed) Alert.alert('Tersimpan', `${chosen.length} file ada di folder Download HP.`);
    return undefined;
  };
  useEffect(() => {
    const can = (laptop ? online : live) && !work && chosen.length > 0;
    onBar(choosing || work ? [['download', 'Simpan ke HP', can ? () => takeAll('save') : null], ['share', 'Bagikan', can ? () => takeAll('share') : null], ['link', 'Buat tautan', can ? () => takeAll('link') : null]] : null);
  }, [choosing, chosen, names, online, far, laptop, work, direct, thumbs]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onBar(null), []); // eslint-disable-line react-hooks/exhaustive-deps

  const camera = async (on) => {
    if (on) {
      const P = PermissionsAndroid.PERMISSIONS;
      if (await PermissionsAndroid.request(Platform.Version >= 33 ? P.READ_MEDIA_IMAGES : P.READ_EXTERNAL_STORAGE) !== 'granted') {
        return setMsg('Izinkan oneLink membaca semua foto di Setelan HP, supaya foto baru bisa ikut naik.');
      }
    }
    OneLink.cloudCamera(on);
    return setQueue((q) => ({ ...q, camera: on, allowed: on || q.allowed }));
  };
  const learn = async () => { setFound((f) => ({ ...f, busy: true })); const r = await askCloud({ do: 'learn' }); if (r.problem) setMsg(r.problem); };

  const kinds = useMemo(() => { const n = {}; for (const f of names) { const id = kindOf(f.name)[0]; n[id] = (n[id] ?? 0) + 1; } return n; }, [names]);
  const recent = names.slice(0, 9);
  const recentPhotos = recent.filter((f) => PHOTO.test(f.name)).map((f) => f.id).join('\n');
  useEffect(() => { if (live && recentPhotos) load(recentPhotos.split('\n')); }, [online, far, recentPhotos]); // eslint-disable-line react-hooks/exhaustive-deps

  if (view?.links) return <LinksPage direct={direct} onTop={onTop} onBack={() => go(null)} />;
  if (!paired) return <><PageHead title="Cloud" /><Rise delay={40}><Card><Text style={s.note}>Cocokkan HP dengan laptop dulu di Beranda. Cloud dipasang dari laptopmu.</Text></Card></Rise></>;

  const lines = [live && (online || !laptop) ? null : laptop ? 'Laptop tidak terhubung. Isinya bisa dibuka lagi saat tersambung.' : 'Laptop tidak terhubung. Unggahan dilanjutkan sendiri saat tersambung lagi.', msg].filter(Boolean);
  const share = list?.on ? Math.min(100, (list.used / (list.gb * 1e9)) * 100) : 0;
  const shotHint = !queue.camera ? 'Foto baru dari kamera naik sendiri saat terhubung ke laptop. Foto lama tidak ikut.'
    : !queue.allowed ? 'Izin foto dicabut. Matikan lalu nyalakan lagi untuk mengizinkan.'
    : list?.camera?.count ? `${list.camera.count} foto tersimpan, terakhir ${ago(list.camera.at * 1000)}` : 'Menyala. Foto berikutnya ikut naik.';
  const open = (f) => { if (f.dir) go(laptop ? { laptop: true, folder: f.id.slice(7) } : { folder: f.id.slice(5) }); else { setFile(f); if (live && PHOTO.test(f.name)) load([f.id]); } };
  const sheet = file ? <CloudSheet file={file} thumb={thumbs[file.id]} online={file.id.startsWith('awan/') ? live : online} onClose={() => setFile(null)} onLink={direct ? () => { setMaking([{ ...file, thumb: thumbs[file.id] }]); setFile(null); } : null} />
    : making ? <LinkPanel files={making} onClose={(made) => { setMaking(null); setPicked(NONE); if (made) go({ links: true }); }} /> : null;
  const notices = lines.map((t) => <Notice key={t} text={t} />);

  if (searching) {
    return (
      <>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <HeadBtn icon="back" label="Tutup pencarian" onPress={closeSearch} />
          <View style={[s.searchBox, s.flex]}>
            <TextInput autoFocus style={s.searchInput} value={words} onChangeText={setWords} placeholder={laptop ? 'Cari nama file di laptop' : 'Cari foto dan isi file'} placeholderTextColor={c.muted} returnKeyType="search" onSubmitEditing={() => search(words)} accessibilityLabel={laptop ? 'Cari nama file di laptop' : 'Cari foto dan isi file'} />
            {words ? <Pressable onPress={() => setWords('')} accessibilityRole="button" accessibilityLabel="Hapus pencarian" hitSlop={12}><Icon name="close" size={18} tint={c.muted} /></Pressable> : null}
          </View>
        </View>
        {notices}
        {laptop && !words.trim() ? null : found?.laptop ? (
          <FileList items={found.laptop} sort={sort} onSort={setSort} grid={grid} onGrid={() => setGrid(!grid)} thumbs={thumbs} load={load} online={online}
            picked={picked} onPick={() => {}} onOpen={open} empty="Tidak ada nama file yang cocok." />
        ) : !words.trim() ? (
          <>
            <Text style={[s.hint, s.section]}>Coba cari</Text>
            <View style={s.presets}>
              {EXAMPLES.map((t) => <Pressable key={t} onPress={() => setWords(t)} accessibilityRole="button" hitSlop={4} style={s.chip}><Text style={s.chipText}>{t}</Text></Pressable>)}
            </View>
          </>
        ) : found ? <CloudResults key={online ? 'laptop' : 'nama'} found={found} online={online} live={live} thumbs={thumbs} load={load} onFile={setFile} onLearn={learn} />
          : msg ? null : <Text style={[s.hint, s.center]}>Mencari…</Text>}
        {sheet}
      </>
    );
  }

  if (view) {
    const kind = view.kind && KINDS.find((k) => k[0] === view.kind);
    // Jawaban laptop untuk folder lain tidak dipakai. Sambil menunggu, isinya disusun dari daftar nama
    const items = laptop ? (lap?.folder === folder ? lap.items : []) : kind ? names.filter((f) => kindOf(f.name) === kind) : online && list?.folder === folder ? list.items : inFolder(names, folder);
    const steps = folder.split('/').filter(Boolean);
    const able = laptop ? items.filter((f) => !f.dir) : items;
    const all = able.length > 0 && picked.size === able.length;
    return (
      <>
        {choosing || work ? (
          <View style={[s.bar, { minHeight: 44 }]}>
            <View style={s.flex}>
              <Text style={s.fullTitle}>{work ?? `${picked.size} dipilih`}</Text>
              {work ? null : <Text style={s.hintSmall}>{chosen.length} file, {fmtSize(chosen.reduce((n, f) => n + f.size, 0))}</Text>}
            </View>
            {work ? null : (
              <View style={{ flexDirection: 'row', gap: 22 }}>
                <Act title={all ? 'Hapus pilihan' : 'Semua'} onPress={() => setPicked(all ? NONE : new Map(able.map((f) => [f.id, f])))} />
                <Act title="Batal" onPress={() => setPicked(NONE)} />
              </View>
            )}
          </View>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <HeadBtn icon="back" label="Kembali" onPress={up} />
            <Text style={[s.fullTitle, s.flex]} numberOfLines={1}>{kind ? kind[1] : steps.at(-1) ?? (laptop ? 'Laptop' : 'Cloud')}</Text>
            <HeadBtn icon="search" label="Cari" onPress={() => setSearching(true)} />
            {kind || laptop ? null : <HeadBtn icon="plus" label="Unggah file ke folder ini" onPress={() => OneLink.cloudPick(folder)} />}
          </View>
        )}
        {steps.length && !choosing ? (
          <View style={s.path}>
            {[laptop ? 'Laptop' : 'Cloud', ...steps].map((t, i) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                {i ? <Icon name="next" size={13} tint={c.muted} /> : null}
                {i === steps.length ? <Text style={[s.hint, { color: c.link }]}>{t}</Text>
                  : <Pressable onPress={() => go({ ...view, folder: steps.slice(0, i).join('/') })} accessibilityRole="button" hitSlop={8}><Text style={s.hint}>{t}</Text></Pressable>}
              </View>
            ))}
          </View>
        ) : null}
        {notices}
        <FileList key={`${laptop ? 'laptop' : view.kind ?? ''}/${folder}`} items={items} sort={sort} onSort={setSort} grid={grid} onGrid={() => setGrid(!grid)} thumbs={thumbs} load={load} online={laptop ? online : live}
          picked={picked} onPick={pick} onOpen={open} empty={laptop ? (lap?.folder === folder ? (folder ? 'Folder ini kosong.' : 'Belum ada folder yang dibuka. Pilih di laptop: Pengaturan OneDesk, Cloud, Choose folders.') : 'Membaca folder…') : kind ? `Belum ada ${kind[1].toLowerCase()} di cloud.` : 'Belum ada file di sini. Tekan tanda tambah di atas untuk mengunggah.'} />
        {sheet}
      </>
    );
  }

  return (
    <>
      <Rise style={[s.pageHead, { flexDirection: 'row', alignItems: 'center' }]}>
        <Text style={[s.pageTitle, s.flex]}>Cloud</Text>
        <HeadBtn icon="search" label="Cari foto dan isi file" onPress={() => { setSearching(true); onTop(); }} />
        <HeadBtn icon="plus" label="Unggah file" onPress={() => OneLink.cloudPick('')} />
      </Rise>
      {notices}
      {queue.count ? (
        <Card style={s.list}>
          <View style={s.listNote}>
            <Head title={`${queue.count} file menunggu, ${fmtSize(queue.bytes)}`} />
            <Text style={[s.hintSmall, queue.error && { color: c.bad }]}>{queue.error ?? (queue.sending ? `Mengirim ${queue.sending}` : 'Masih aman di HP')}</Text>
          </View>
          {queue.waiting.slice(0, 3).map((f) => (
            <Row key={`${f.uri}${f.name}`} icon={fileIcon(f.name)} title={f.name} hint={fmtSize(f.size)} right={f.camera ? <View /> : <Act title="Batal" onPress={() => OneLink.cloudCancel(f.uri)} />} />
          ))}
          {queue.count > 3 ? <Text style={[s.hintSmall, s.listNote]}>dan {queue.count - 3} lainnya</Text> : null}
        </Card>
      ) : null}
      {online && (list?.direct === 'offer' || direct === 'ready') ? (
        <Card>
          <Head title="Buka cloud tanpa laptop" />
          <Text style={s.note}>{direct === 'ready' && list?.direct !== 'offer'
            ? 'Tinggal satu langkah. Di laptop buka Pengaturan OneDesk, Cloud, tekan Copy command, lalu jalankan di servermu. HP mencobanya sendiri.'
            : 'Kunci cloud akan disimpan terkunci di HP ini, supaya isinya bisa dibuka langsung dari server. Pasang hanya di HP milikmu.'}</Text>
          {list?.direct === 'offer' ? <Button title={installing ? 'Memasang…' : 'Pasang'} onPress={async () => {
            if (installing) return;
            setInstalling(true);
            const why = await OneLink.cloudDirect();
            setInstalling(false);
            setMsg(why ?? null);
            if (!why) { setQueue((q) => ({ ...q, direct: 'ready' })); setList((l) => ({ ...l, direct: 'key' })); }
          }} /> : null}
        </Card>
      ) : null}
      {recent.length ? (
        <Card style={{ paddingHorizontal: 0 }}>
          <Text style={[s.headTitle, { paddingHorizontal: 18 }]}>File terbaru</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: 18 }}>
            {recent.map((f) => (
              <Pressable key={f.id} onPress={() => open(f)} accessibilityRole="button" accessibilityLabel={f.name} style={({ pressed }) => [s.recent, pressed && { opacity: 0.6 }]}>
                <FilePic file={f} thumb={thumbs[f.id]} size={34} style={s.recentPic} />
                <Text style={s.tileName} numberOfLines={1} ellipsizeMode="middle">{f.name}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </Card>
      ) : null}
      <Card>
        <View style={s.kinds}>
          {KINDS.map(([id, label, icon, color]) => (
            <Pressable key={id} onPress={() => go({ kind: id })} accessibilityRole="button" accessibilityLabel={`${label}, ${kinds[id] ?? 0} file`} style={({ pressed }) => [s.kind, pressed && { opacity: 0.5 }]}>
              <Icon name={icon} size={24} tint={c[color]} />
              <View style={{ alignItems: 'center' }}>
                <Text style={s.kindText}>{label}</Text>
                <Text style={s.hintSmall}>{kinds[id] ?? 0}</Text>
              </View>
            </Pressable>
          ))}
        </View>
      </Card>
      <Card style={s.list}>
        <Row first icon="cloud" title="Cloud" onPress={() => go({ folder: '' })}
          hint={!list ? (online ? 'Membaca daftar…' : 'Hubungkan laptop untuk melihat isinya') : list.on ? `${(list.used / 1e9).toFixed(1).replace('.', ',')} dari ${list.gb} GB, ${online ? cloudPhase(list) : far ? 'langsung dari server' : 'terakhir dilihat'}`
            : 'Sambungkan server di laptop: Pengaturan OneDesk, Cloud. Pencarian sudah bisa dipakai.'}>
          {list?.on ? <View style={s.meter}><View style={[s.meterFill, { width: `${Math.max(1, share)}%` }]} /></View> : null}
        </Row>
        <Row icon="monitor" title="Laptop" onPress={() => go({ laptop: true, folder: '' })} disabled={!online}
          hint={!online ? 'Tidak terhubung. Isinya bisa dibaca saat tersambung.' : list?.laptop?.length ? list.laptop.join(', ') : 'Folder laptop, hanya bisa dibaca'} />
        <Row icon="link" title="Tautan" onPress={() => go({ links: true })} hint="File yang kamu bagikan lewat tautan" />
        <Row icon="camera" title="Foto kamera otomatis" hint={shotHint} right={<Switch label="Foto kamera otomatis" value={queue.camera} onChange={camera} />} />
        {mode === 'debug' && queue.camera && !notifications ? <Text style={[s.hintSmall, s.listNote]}>Nyalakan juga Notifikasi ke laptop di Atur, supaya foto tetap naik saat app ditutup.</Text> : null}
      </Card>
      <Text style={[s.hintSmall, s.center]}>Terenkripsi di servermu. App ini tidak bisa menghapus isinya.</Text>
      {sheet}
    </>
  );
}

const TABS = [['home', 'home', 'Beranda'], ['send', 'send', 'Kirim'], ['cloud', 'cloud', 'Cloud'], ['remote', 'touch', 'Remote'], ['setup', 'settings', 'Atur']];

/** Kepala halaman tab. */
function PageHead({ title }) {
  const { s } = useUi();
  return <Rise style={s.pageHead}><Text style={s.pageTitle}>{title}</Text></Rise>;
}

/** Ikon jenis file dari ekstensinya. */
function fileIcon(name) {
  return kindOf(String(name))[2];
}

/** Waktu singkat: "baru saja", "5 menit lalu", "3 jam lalu", "2 hari lalu". */
function ago(at) {
  const m = Math.floor((Date.now() - at) / 60000);
  if (m < 1) return 'baru saja';
  if (m < 60) return `${m} menit lalu`;
  if (m < 1440) return `${Math.floor(m / 60)} jam lalu`;
  return `${Math.floor(m / 1440)} hari lalu`;
}

const HEALTH = { good: 'Baik', overheat: 'Terlalu panas', dead: 'Rusak', overvoltage: 'Tegangan berlebih', cold: 'Terlalu dingin', failure: 'Gagal' };
const EQ_RESULT = {
  not_paired: 'Cocokkan dulu dengan laptop.',
  unreachable: 'Laptop tidak terjangkau, atau oneLink di laptop perlu diperbarui.',
  rejected: 'Laptop menolak. Coba cocokkan ulang.',
};
const hz = (f) => (f >= 1000 ? `${f / 1000}k` : String(f));

/** Satu pita equalizer: garis tegak, garis nol, isian biru dari nol, kenop. Geser naik atau turun. */
function Band({ value, limit, freq, onChange, disabled }) {
  const { s, c } = useUi();
  const box = useRef({ h: 1 });
  const pick = (e) => {
    if (disabled) return;
    const y = Math.min(1, Math.max(0, e.nativeEvent.locationY / box.current.h));
    onChange(Math.round((0.5 - y) * 2 * limit * 2) / 2);
  };
  const pct = (v) => `${50 - (v / limit) * 50}%`;
  return (
    <View style={s.band}>
      <Text style={[s.bandValue, value !== 0 && { color: c.text }]}>{value > 0 ? '+' : ''}{value}</Text>
      <View style={s.bandTrack}
        onLayout={(e) => { box.current.h = e.nativeEvent.layout.height; }}
        onStartShouldSetResponder={() => !disabled} onMoveShouldSetResponder={() => !disabled}
        onResponderTerminationRequest={() => false}
        onResponderGrant={pick} onResponderMove={pick}
        accessibilityRole="adjustable" accessibilityLabel={`${hz(freq)} hertz, ${value} desibel`}>
        <View pointerEvents="none" style={s.bandLine} />
        <View pointerEvents="none" style={[s.bandFill, value >= 0 ? { top: pct(value), bottom: '50%' } : { top: '50%', bottom: pct(-value) }]} />
        <View pointerEvents="none" style={[s.bandKnob, { top: pct(value) }]} />
      </View>
      <Text style={s.bandFreq}>{hz(freq)}</Text>
    </View>
  );
}

/**
 * Equalizer suara laptop, diatur dari HP: preset, pita, nyala atau mati.
 * Keadaan dibaca dari laptop (POST /eq) dan dikirim balik saat diubah. Dibaca ulang tiap 5 detik selama terlihat,
 * karena bisa juga diubah di laptop. Pita dan presetnya mengikuti laptop: di OneDesk lima pita, selain itu tujuh.
 */
function Equalizer({ online }) {
  const { s, c } = useUi();
  const [eq, setEq] = useState(null);
  const [msg, setMsg] = useState(null);
  const [open, setOpen] = useState(false); // pita per frekuensi dibuka bila perlu; preset selalu terlihat
  const timer = useRef(null);
  const last = useRef(0); // hanya jawaban permintaan terbaru yang dipakai, supaya penggeser tidak melompat balik
  const send = async (patch) => {
    const id = ++last.current;
    const r = await OneLink.eq?.(JSON.stringify(patch));
    if (!r || id !== last.current) return;
    if (r.startsWith('{')) {
      const next = JSON.parse(r);
      setEq(next);
      setMsg(next.error ?? null);
    } else setMsg(EQ_RESULT[r] ?? 'Gagal menghubungi laptop');
  };
  useEffect(() => {
    if (!online) return undefined;
    send({});
    const id = setInterval(() => { if (!timer.current) send({}); }, 5000);
    return () => clearInterval(id);
  }, [online]);
  const slide = (i, v) => {
    last.current++;
    const gains = eq.gains.map((g, k) => (k === i ? v : g));
    setEq({ ...eq, gains, preset: 'custom', enabled: true });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { timer.current = null; send({ gains }); }, 180);
  };
  const off = !eq || !eq.ready || !online;
  return (
    <Card>
      <Head title="Suara laptop" aside={eq?.ready ? <Switch label="Equalizer laptop" value={eq.enabled} disabled={!online} onChange={(enabled) => send({ enabled })} /> : null} />
      {!eq ? (
        <Text style={s.hintSmall}>{online ? (msg ?? 'Membaca equalizer laptop…') : 'Tersambung dulu ke laptop untuk mengatur equalizer.'}</Text>
      ) : (
        <>
          {eq.ready ? null : <Text style={s.hintSmall}>{eq.hint}</Text>}
          <View style={[s.presets, off && { opacity: 0.45 }]}>
            {eq.presets.map((p) => {
              const on = eq.enabled && eq.preset === p.id;
              return (
                <Pressable key={p.id} disabled={off} onPress={() => send({ preset: p.id })} accessibilityRole="button" accessibilityState={{ selected: on }}
                  hitSlop={4} style={[s.chip, on && { backgroundColor: c.accent }]}>
                  <Text style={[s.chipText, on && { color: c.onAccent, fontWeight: '600' }]}>{p.label}</Text>
                </Pressable>
              );
            })}
          </View>
          {open ? (
            <View style={[s.bands, off && { opacity: 0.45 }]}>
              {eq.bands.map((f, i) => (
                <Band key={f} freq={f} value={eq.gains[i]} limit={eq.limit} disabled={off} onChange={(v) => slide(i, v)} />
              ))}
            </View>
          ) : null}
          <Act title={open ? 'Sembunyikan pita' : 'Atur per frekuensi'} onPress={() => setOpen(!open)} />
          {msg ? <Text style={[s.hintSmall, { color: c.bad }]}>{msg}</Text> : null}
        </>
      )}
    </Card>
  );
}

/**
 * Laptop: baterai, musik yang diputar, volume, kunci, tidur dan matikan. Dibaca ulang tiap 5 detik selama tab Remote terbuka.
 * Tidur dan matikan harus diizinkan dulu di laptop, dan selalu meminta konfirmasi di sini.
 */
function Laptop({ online }) {
  const { s, c } = useUi();
  const [pc, setPc] = useState(null);
  const [msg, setMsg] = useState(null);
  const last = useRef(0); // hanya jawaban permintaan terbaru yang dipakai, supaya volume tidak melompat balik
  const send = async (request = {}) => {
    const id = ++last.current;
    const r = await OneLink.laptop?.(JSON.stringify(request));
    if (!r) return;
    if (r.startsWith('{')) {
      const next = JSON.parse(r);
      if (request.action) setMsg(next.error ?? null);
      if (id === last.current) setPc(next);
    } else setMsg(EQ_RESULT[r] ?? 'Gagal menghubungi laptop');
  };
  useEffect(() => {
    if (!online) return undefined;
    send();
    const id = setInterval(send, 5000);
    return () => clearInterval(id);
  }, [online]);
  const power = (action, title, text) => {
    if (!pc.power) return setMsg('Izinkan dulu di laptop: Pintasan, Kendali dari HP.');
    return Alert.alert(title, text, [{ text: 'Batal', style: 'cancel' }, { text: 'Ya', onPress: () => send({ action }) }]);
  };
  const volume = (step) => {
    const value = Math.min(100, Math.max(0, pc.volume + step));
    setPc({ ...pc, volume: value });
    send({ action: 'volume', value });
  };
  const b = pc?.battery;
  const round = (icon, label, onPress, main) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [s.round, !main && s.roundSoft, pressed && { opacity: 0.6 }]}>
      <Icon name={icon} size={main ? 24 : 20} tint={main ? c.onAccent : c.text} />
    </Pressable>
  );
  return (
    <Card style={s.list}>
      <View style={s.listNote}><Head title="Laptop" aside={online && b ? `Baterai ${b.level}%${b.charging ? ', mengisi' : ''}` : null} /></View>
      {!online || !pc ? (
        <Text style={[s.hintSmall, s.listNote]}>{online ? (msg ?? 'Membaca keadaan laptop…') : 'Tersambung dulu ke laptop.'}</Text>
      ) : !pc.supported ? (
        <Text style={[s.hintSmall, s.listNote]}>Kendali laptop baru tersedia untuk Linux.</Text>
      ) : (
        <>
          <Row first icon="music" title={pc.media ? pc.media.title : 'Tidak ada yang diputar'} hint={pc.media ? pc.media.artist || 'Di laptop' : 'Buka musik atau video di laptop.'} />
          {pc.media ? (
            <View style={s.player}>
              {round('previous', 'Sebelumnya', () => send({ action: 'prev' }))}
              {round(pc.media.playing ? 'pause' : 'play', pc.media.playing ? 'Jeda' : 'Putar', () => send({ action: 'playpause' }), true)}
              {round('skip', 'Berikutnya', () => send({ action: 'next' }))}
            </View>
          ) : null}
          {pc.volume != null ? (
            <Row icon="volume" title={`Volume ${pc.volume}%`} right={(
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {round('minus', 'Kecilkan volume', () => volume(-5))}
                {round('plus', 'Besarkan volume', () => volume(5))}
              </View>
            )}>
              <View style={s.meter}><View style={[s.meterFill, { width: `${pc.volume}%` }]} /></View>
            </Row>
          ) : null}
          <Row icon="lock" title="Kunci laptop" hint="Sekarang juga" onPress={() => send({ action: 'lock' })} />
          <Row icon="moon" title="Tidurkan laptop" onPress={() => power('suspend', 'Tidurkan laptop?', 'Sambungan ke HP terputus sampai laptop dibangunkan.')} />
          <Row icon="power" title="Matikan laptop" onPress={() => power('poweroff', 'Matikan laptop?', 'Simpan dulu pekerjaan yang masih terbuka di laptop.')} />
          {msg ? <Text style={[s.hintSmall, s.listNote, { color: c.bad }]}>{msg}</Text> : null}
        </>
      )}
    </Card>
  );
}

/**
 * Perangkat Bluetooth laptop dan HP. Headset yang dipasangkan ke laptop bisa disambungkan atau dilepas dari sini,
 * jadi bisa berpindah antara HP dan laptop. Dibaca ulang tiap 30 detik selama tab Remote terbuka.
 */
function Bluetooth({ online }) {
  const { s, c } = useUi();
  const [bt, setBt] = useState(null);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(null);
  const send = async (request = {}) => {
    setBusy(request.mac ?? null);
    const r = await OneLink.bluetooth?.(JSON.stringify(request));
    setBusy(null);
    if (!r) return;
    if (r.startsWith('{')) {
      const next = JSON.parse(r);
      setBt(next);
      setMsg(next.error ?? null);
    } else setMsg(EQ_RESULT[r] ?? 'Gagal menghubungi laptop');
  };
  useEffect(() => {
    if (!online) return undefined;
    send();
    const id = setInterval(send, 30_000);
    return () => clearInterval(id);
  }, [online]);
  return (
    <Card style={s.list}>
      <View style={s.listNote}><Head title="Bluetooth" /></View>
      {!online || !bt ? (
        <Text style={[s.hintSmall, s.listNote]}>{online ? (msg ?? 'Membaca perangkat Bluetooth…') : 'Tersambung dulu ke laptop untuk melihat perangkat Bluetooth.'}</Text>
      ) : (
        <>
          {!bt.supported ? <Text style={[s.hintSmall, s.listNote]}>Bluetooth laptop mati atau belum didukung di sistem ini.</Text> : null}
          {bt.devices.map((d, i) => (
            <Row key={d.mac} first={i === 0} icon={d.audio ? 'music' : 'bluetooth'} title={d.name}
              hint={[d.connected && 'di laptop', d.onPhone && 'di HP', !d.connected && !d.onPhone && 'tidak tersambung', d.battery != null && `baterai ${d.battery}%`].filter(Boolean).join(', ')}
              right={d.audio && d.paired ? (
                busy === d.mac ? <Text style={s.hintSmall}>Sebentar…</Text>
                  : <Act title={d.connected ? 'Lepas' : 'Ke laptop'} color={d.connected ? c.muted : c.link} onPress={() => busy || send({ action: d.connected ? 'disconnect' : 'connect', mac: d.mac })} />
              ) : null} />
          ))}
          {msg ? <Text style={[s.hintSmall, s.listNote, { color: c.bad }]}>{msg}</Text> : null}
        </>
      )}
    </Card>
  );
}

/**
 * Kartu "Hari ini": waktu layar, baterai dan charger, app terlama. Data dari UsageLog.kt, diambil ulang tiap menit.
 * Waktu layar dan app butuh izin Akses penggunaan; grafik baterai tidak.
 */
function TodayCard({ state }) {
  const { s, c } = useUi();
  const [u, setU] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => OneLink.getUsage?.().then((j) => alive && setU(JSON.parse(j))).catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  const samples = u?.samples ?? [];
  const sum = summarize(samples);
  const bars = u?.day ? buckets(samples, u.day) : [];
  const top = (u?.apps ?? []).slice(0, 5);
  // Kesehatan baterai: hanya yang dilaporkan HP yang ditampilkan. Persennya nilai resmi HP (Android 14 ke atas) jika ada,
  // kalau tidak perkiraan dari kapasitas penuh dibagi kapasitas desain.
  const est = state.batDesign > 0 && state.batFull > 0 ? Math.min(100, Math.round((state.batFull / state.batDesign) * 100)) : 0;
  const health = state.batSoh > 0 ? state.batSoh : est;
  const known = state.batHealth && state.batHealth !== 'unknown';
  const stats = [
    typeof state.batTemp === 'number' && state.batTemp > -100 && { value: `${state.batTemp.toFixed(1)}°`, label: 'Suhu baterai' },
    (known || health > 0) && { value: [known && (HEALTH[state.batHealth] ?? '–'), health > 0 && `${health}%`].filter(Boolean).join(', '), label: health > 0 && state.batSoh <= 0 ? 'Kesehatan, perkiraan' : 'Kesehatan', bad: known && state.batHealth !== 'good' },
    state.batCycles >= 0 && { value: String(state.batCycles), label: 'Siklus pengisian' },
    u?.screenMs != null && { value: fmtDuration(u.screenMs), label: 'Layar hari ini' },
    u?.day && { value: sum.sessions ? `${sum.sessions}x, ${fmtDuration(sum.chargeMs)}` : 'Belum', label: 'Mengisi hari ini' },
    samples.length > 1 && { value: `${sum.drop}%`, label: 'Baterai turun' },
  ].filter(Boolean);
  const lowBattery = state.battery >= 0 && state.battery <= 15;
  return (
    <>
      {state.battery >= 0 || stats.length ? (
        <Card>
          {state.battery >= 0 ? (
            <View style={s.battery}>
              <View style={s.flex}>
                <Text style={[s.big, lowBattery && { color: c.bad }]}>{state.battery}%</Text>
                <Text style={s.hintSmall}>{state.charging ? 'Mengisi' : 'Tidak mengisi'}</Text>
              </View>
              <BatteryArt level={state.battery} charging={state.charging} low={lowBattery} />
            </View>
          ) : null}
          {state.battery >= 0 && stats.length ? <View style={s.rule} /> : null}
          {stats.length ? <View style={s.stats}>{stats.map((x) => <Stat key={x.label} {...x} />)}</View> : null}
        </Card>
      ) : null}
      {u?.day ? (
        <Card>
          <Head title="Baterai hari ini" aside="Hijau: mengisi" />
          {/* 48 batang, 30 menit tiap batang */}
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 64, gap: 2 }}>
              {bars.map((b, i) => (
                <View key={i} style={{ flex: 1, height: b ? Math.max(3, (b.level / 100) * 64) : 3, borderRadius: 2, backgroundColor: b ? (b.charging ? c.good : c.accent) : c.line }} />
              ))}
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 5 }}>
              {['00', '06', '12', '18', '24'].map((h) => <Text key={h} style={s.hintSmall}>{h}</Text>)}
            </View>
          </View>
        </Card>
      ) : null}
      {u?.granted === false ? (
        <Card style={s.list}><Row first icon="chart" title="Waktu layar dan app terlama" hint="Butuh izin Akses penggunaan." right={<Act title="Izinkan" onPress={() => OneLink.openUsageAccess()} />} /></Card>
      ) : null}
      {top.length ? (
        <Card>
          <Head title="App terlama hari ini" />
          {top.map((a) => (
            <View key={a.pkg} style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
                <Text style={[s.note, s.flex]} numberOfLines={1}>{a.label}</Text>
                <Text style={[s.note, { color: c.muted }]}>{fmtDuration(a.ms)}</Text>
              </View>
              <View style={[s.meter, { marginTop: 0 }]}><View style={[s.meterFill, { width: `${Math.max(4, (a.ms / top[0].ms) * 100)}%` }]} /></View>
            </View>
          ))}
        </Card>
      ) : null}
    </>
  );
}

export default function App() {
  const scheme = useColorScheme();
  const ui = useTheme();
  const { c, s } = ui;
  const device = Platform.constants ?? {};

  const [state, setState] = useState({ code: null, paired: false, notifications: false, sms: false, ringing: false, usbDebug: false, battery: -1, charging: false });
  const [answered, setAnswered] = useState(null);
  const [clipMsg, setClipMsg] = useState(null);
  const [presenting, setPresenting] = useState(false);
  const [padOpen, setPadOpen] = useState(false);
  const [agent, setAgent] = useState(null); // halaman Agent: '' untuk daftarnya, atau ID obrolan
  const [watch, setWatch] = useState(false); // halaman Jam
  const [asking, setAsking] = useState(false); // halaman Ask AI
  const [shell, setShell] = useState(false); // halaman SSH
  const [scanMsg, setScanMsg] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [checking, setChecking] = useState(false);
  const [tab, setTab] = useState('home');
  const [allPerms, setAllPerms] = useState(false); // izin yang sudah aktif disembunyikan sampai diminta
  const [can, setCan] = useState(false); // daftar "yang bisa dilakukan dari laptop"
  const [links, setLinks] = useState(0); // bertambah tiap halaman Tautan diminta dari luar
  const [bar, setBar] = useState(null); // aksi untuk file cloud yang dipilih, menggantikan bilah tab
  const scroll = useRef(null);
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
  // Android 12 ke atas meminta izin Perangkat sekitar; versi lama tidak perlu
  const allowBluetooth = () => Platform.Version >= 31 && PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT);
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

  // Laptop yang diputuskan dari jam: sambungkan lagi
  const resumeLaptop = async () => {
    setChecking(true);
    await OneLink.laptopLink('resume');
    await checkNow();
  };

  // Pembaruan dari laptop (Update.kt). Android hanya meminta izin pemasangan sekali.
  const runUpdate = async () => {
    if (await OneLink.updateApp() !== 'permission') return;
    Alert.alert('Izinkan oneLink memasang pembaruan', 'Di halaman yang terbuka, nyalakan "Izinkan dari sumber ini", lalu kembali dan tekan Perbarui lagi.',
      [{ text: 'Nanti', style: 'cancel' }, { text: 'Buka pengaturan', onPress: () => OneLink.allowInstall() }]);
  };
  const [updateNote, setUpdateNote] = useState('');
  const update = state.update ? JSON.parse(state.update) : null;
  const checkUpdate = async () => {
    setUpdateNote('Memeriksa…');
    setUpdateNote(await OneLink.checkUpdate() ? '' : 'Laptop tidak bisa ditanya');
  };

  const sendClipboard = async () => {
    setClipMsg('Mengirim…');
    const r = await OneLink.sendClipboard();
    setClipMsg(CLIP_RESULT[r] ?? 'Gagal mengirim');
  };

  useEffect(() => {
    const read = () => OneLink.getState().then((st) => {
      setState(st);
      if (st.open === 'touchpad') setPadOpen(true); // dari tombol Setelan Cepat
      if (st.open?.startsWith('agent:')) setAgent(st.open.slice(6)); // dari notifikasi Agent
      if (st.open === 'watch') setWatch(true); // dari notifikasi jam
      if (st.open === 'update') { setTab('home'); runUpdate(); } // dari notifikasi versi baru
      if (st.open === 'links') { setTab('cloud'); setLinks((n) => n + 1); } // dari notifikasi tautan berbagi
    });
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
    connected: ['Tersambung', c.good],
    offline: ['Tidak terhubung', c.muted],
    rejected: ['Ditolak laptop', c.bad],
    unknown: ['Memeriksa…', c.muted],
    unpaired: ['Belum dipasangkan', c.muted],
    paused: ['Diputuskan', c.muted],
  };
  const [statusText, statusColor] = STATUS[link] ?? STATUS.unknown;
  // Izin yang relevan: Debug USB hanya untuk mode Debug aktif
  const perms = [
    mode === 'debug' && { icon: 'link', title: 'Debug USB', hint: 'Ketuk Nomor Versi 7 kali, lalu nyalakan USB debugging.', on: state.usbDebug, action: 'Buka', onAction: () => OneLink.openSettings('developer') },
    { icon: 'bell', title: 'Notifikasi ke laptop', hint: 'Agar notifikasi dan panggilan tampil di laptop.', on: state.notifications, action: 'Atur', onAction: () => OneLink.openSettings('notifications') },
    paired && { icon: 'chat', title: 'SMS di laptop', hint: 'Membaca dan mengirim SMS dari laptop.', on: state.sms, action: 'Izinkan', onAction: allowSms },
    paired && { icon: 'call', title: 'Angkat panggilan', hint: 'Agar tombol Angkat di laptop bisa menjawab panggilan.', on: state.answerCalls, action: 'Izinkan', onAction: allowCalls },
    paired && { icon: 'bluetooth', title: 'Bluetooth', on: state.bluetooth, action: 'Izinkan', onAction: allowBluetooth,
      hint: mode === 'lan' ? 'Agar tetap tersambung ke laptop tanpa WiFi, dan headset tampil di kedua perangkat.' : 'Agar headset HP dan baterainya tampil di laptop.' },
    paired && { icon: 'download', title: 'Kabar file dari laptop', hint: 'Notifikasi saat laptop mengirim file ke HP ini.', on: state.postNotifications, action: 'Izinkan', onAction: allowPost },
    paired && mode === 'lan' && { icon: 'touch', title: 'Kontrol dari laptop dan jam', hint: 'Nyalakan oneLink di Setelan, Aksesibilitas. Untuk ketukan saat mirroring, dan agar jam bisa memakai kamera bawaan HP.', on: state.touch, action: 'Buka', onAction: () => OneLink.openAccessibility?.() },
  ].filter(Boolean);
  const ready = perms.filter((p) => p.on).length;
  const shown = allPerms ? perms : perms.filter((p) => !p.on);
  const total = perms.length;
  const model = device.Model ?? 'HP ini';
  const laptop = (mode === 'lan' && state.lanName) || 'Laptop';
  const LINK_TEXT = {
    connected: `Tersambung${state.viaBluetooth ? ' lewat Bluetooth' : mode === 'lan' ? ' lewat WiFi' : ''}`,
    offline: 'Mati, oneLink tertutup, atau jaringannya terputus. Status berubah sendiri begitu laptop terjangkau lagi.',
    rejected: 'Laptop menjawab, tapi tidak mengenali HP ini. Cocokkan ulang dari laptop: Sambung, lalu Cocokkan kode.',
    unknown: 'Memeriksa sambungan…',
    paused: 'Pencocokannya tetap tersimpan. Tidak ada yang dikirim ke laptop sampai kamu menyambungkannya lagi.',
    unpaired: mode === 'lan' ? 'Tiga langkah, tanpa kabel dan tanpa Opsi Pengembang.' : 'Tiga langkah, lewat kabel USB atau debug nirkabel.',
  };
  const step = (n) => <View style={s.step}><Text style={s.stepText}>{n}</Text></View>;

  const offlineBand = paired && !online && link !== 'unknown' ? <Notice text={link === 'paused' ? 'Sambungan ke laptop sedang diputuskan. Sambungkan lagi dari Beranda.' : 'Laptop tidak terhubung. Fitur di sini aktif lagi begitu tersambung.'} /> : null;

  return (
    <SafeAreaProvider>
      <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} backgroundColor={c.window} />
      <Ui.Provider value={ui}>
      <SafeAreaView style={s.screen} edges={['top', 'left', 'right']}>
        {watch ? <WatchPage onClose={() => setWatch(false)} link={link} />
        : shell ? <SshPage onClose={() => setShell(false)} />
          : presenting && paired ? <Presenter onClose={() => setPresenting(false)} online={online || link === 'unknown'} />
          : padOpen && paired ? <Touchpad onClose={() => setPadOpen(false)} online={online || link === 'unknown'} />
          : asking && paired ? <AskPage onClose={() => setAsking(false)} online={online || link === 'unknown'} />
          : agent !== null && paired ? <AgentPage key={agent} first={agent} onClose={() => setAgent(null)} online={online || link === 'unknown'} /> : (
        <>
        <ScrollView key={tab} ref={scroll} contentContainerStyle={s.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {/* Cari HP: kartu biru penuh, karena perlu ditanggapi sekarang */}
          {state.ringing && (
            <Rise style={s.alert}>
              <Icon name="bell" size={26} tint={c.onAccent} />
              <View style={s.flex}>
                <Text style={s.alertTitle}>HP ini sedang dicari</Text>
                <Text style={s.alertHint}>Berbunyi 30 detik, dicari dari laptop atau jam.</Text>
              </View>
              <Button kind="inverse" title="Hentikan" onPress={() => OneLink.stopRing()} />
            </Rise>
          )}

          {/* Beranda: keadaan sambungan, aksi utama, lalu keadaan HP */}
          {tab === 'home' && (
            <>
              <Rise style={s.header}>
                <View style={s.brand}>
                  <Logo />
                  <Text style={s.wordmark}>oneLink</Text>
                </View>
                <View style={s.status} accessibilityLiveRegion="polite">
                  <View style={[s.statusDot, { backgroundColor: statusColor }]} />
                  <Text style={[s.statusText, { color: statusColor }]}>{statusText}</Text>
                </View>
              </Rise>

              {/* Versi oneLink yang lebih baru ada di laptop (Update.kt) */}
              {update ? (
                <Rise delay={20}>
                  <Card>
                    <Head title="Versi baru tersedia" />
                    <Text style={s.hintSmall}>Dibuat di laptop {madeAt(update.at)}, {Math.round(update.size / 1e6)} MB</Text>
                    {update.bluetooth ? <Text style={[s.hintSmall, { color: c.bad }]}>Sedang lewat Bluetooth, jadi sangat lama. Sambungkan HP ke WiFi yang sama dengan laptop.</Text> : null}
                    {update.percent >= 0 ? (
                      <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: update.percent }} style={{ marginTop: 12 }}>
                        <Text style={s.hintSmall}>Mengunduh {update.percent}%</Text>
                        <View style={{ height: 6, borderRadius: 3, marginTop: 6, backgroundColor: c.line }}>
                          <View style={{ height: 6, borderRadius: 3, width: `${update.percent}%`, backgroundColor: c.accent }} />
                        </View>
                      </View>
                    ) : (
                      <View style={{ marginTop: 12 }}>
                        {update.message ? <Text style={[s.hintSmall, { color: c.bad, marginBottom: 8 }]}>{update.message}</Text> : null}
                        <Button title="Perbarui" onPress={runUpdate} />
                      </View>
                    )}
                  </Card>
                </Rise>
              ) : null}

              <Rise delay={40} style={s.hero}>
                <LinkArt online={online} level={state.battery} icon={state.viaBluetooth ? 'bluetooth' : mode === 'lan' ? 'wifi' : 'link'} />
                <Text style={[s.heroTitle, s.center]}>{paired ? laptop : 'Hubungkan ke laptop'}</Text>
                <Text style={[s.hint, s.center]}>{LINK_TEXT[link] ?? LINK_TEXT.unknown}</Text>
                {link === 'offline' || link === 'rejected' ? (
                  <View style={{ marginTop: 14 }}><Button title={checking ? 'Memeriksa…' : 'Cek sekarang'} onPress={checking ? undefined : checkNow} /></View>
                ) : link === 'paused' ? (
                  <View style={{ marginTop: 14 }}><Button title={checking ? 'Menyambungkan…' : 'Sambungkan'} onPress={checking ? undefined : resumeLaptop} /></View>
                ) : null}
              </Rise>

              {paired ? (
                <Rise delay={80}>
                  <Card style={s.quicks}>
                    <Quick icon="send" label={sending ? 'Mengirim…' : 'Kirim file'} disabled={!online || sending} onPress={pickFiles} />
                    <Quick icon="text" label="Clipboard" disabled={!online} onPress={sendClipboard} />
                    <Quick icon="play" label="Presentasi" disabled={!online} onPress={() => setPresenting(true)} />
                    <Quick icon="touch" label="Touchpad" disabled={!online} onPress={() => setPadOpen(true)} />
                  </Card>
                  {fileMsg || clipMsg ? <Text style={[s.hintSmall, s.center, { marginTop: 8 }]}>{[fileMsg, clipMsg].filter(Boolean).join(' ')}</Text> : null}
                </Rise>
              ) : mode === 'lan' ? (
                <Rise delay={80}>
                  <Card style={s.list}>
                    <View style={s.row}>{step(1)}<Text style={[s.note, s.flex]}>Di laptop, buka oneLink dan pilih Tanpa debug di halaman Sambung.</Text></View>
                    <View style={[s.row, s.rowRule]}>
                      {step(2)}
                      <Text style={[s.note, s.flex]}>{searching ? 'Mencari laptop di WiFi yang sama…' : 'Cari laptop di WiFi yang sama.'}</Text>
                      <Button title={searching ? 'Mencari…' : 'Cari'} onPress={searching ? undefined : findLaptops} />
                    </View>
                    {laptops?.map((l) => <Row key={l.host} icon="monitor" title={l.name} onPress={() => pairLaptop(l)} right={<Text style={s.act}>Sambungkan</Text>} />)}
                    {laptops && laptops.length === 0 && (
                      <Text style={[s.hintSmall, s.listNote]}>Belum ada laptop. Pastikan HP dan laptop di WiFi yang sama dan Tanpa debug dipilih di laptop.</Text>
                    )}
                    {lanMsg ? <Text style={[s.hintSmall, s.listNote, { color: c.bad }]}>{lanMsg}</Text> : null}
                    <View style={[s.row, s.rowRule]}>{step(3)}<Text style={[s.note, s.flex]}>Cocokkan kode yang tampil di HP dan laptop.</Text></View>
                  </Card>
                </Rise>
              ) : (
                <Rise delay={80}>
                  <Card style={s.list}>
                    {['Buka oneLink di laptop.', 'Sambungkan HP lewat kabel USB, atau nyalakan Proses debug nirkabel.', 'Tekan Cocokkan kode di laptop. Kodenya muncul di sini.'].map((t, i) => (
                      <View key={t} style={[s.row, i > 0 && s.rowRule]}>{step(i + 1)}<Text style={[s.note, s.flex]}>{t}</Text></View>
                    ))}
                  </Card>
                </Rise>
              )}

              <TodayCard state={state} />
              <Text style={[s.hintSmall, s.center]}>{model}, Android {device.Release ?? ''}</Text>
            </>
          )}

          {/* Kirim: HP ke laptop, lalu yang datang dari laptop */}
          {tab === 'send' && (
            <>
              <PageHead title="Kirim" />
              {offlineBand}
              <Rise delay={40}>
                <Pressable onPress={pickFiles} disabled={!online || sending} accessibilityRole="button" style={({ pressed }) => [s.hero, s.heroRow, (!online || sending) && { opacity: 0.5 }, pressed && { opacity: 0.7 }]}>
                  <Badge name="send" size={58} solid />
                  <View style={s.flex}>
                    <Text style={s.heroTitle}>{sending ? 'Mengirim…' : 'Pilih file'}</Text>
                    <Text style={s.hintSmall}>{fileMsg ?? 'Foto, video atau dokumen. Tersimpan di Unduhan/oneLink di laptop.'}</Text>
                  </View>
                </Pressable>
              </Rise>
              <Rise delay={70}>
                <Card style={s.list}>
                  <Row first icon="scan" title={scanning ? 'Mengirim pindaian…' : 'Pindai dokumen'} disabled={!online || scanning} onPress={scanDocument}
                    hint={scanMsg ?? 'Tepi kertas dipotong otomatis, bisa beberapa halaman, jadi PDF di laptop.'} />
                  <Row icon="text" title="Kirim clipboard" disabled={!online} onPress={sendClipboard} hint={clipMsg ?? 'Teks yang baru disalin di HP.'} />
                  <Row icon="apps" title="Dari app lain" hint="Tekan Bagikan, lalu pilih File ke laptop untuk file, Kirim ke PC untuk clipboard, atau Buka di laptop untuk tautan dan video." />
                </Card>
              </Rise>
              <Rise delay={100} style={{ gap: 10 }}>
                <View style={s.section}><Head title="Dari laptop" aside={incoming.length ? <Act title="Buka Download" onPress={() => OneLink.openDownloads?.()} /> : null} /></View>
                <Card style={s.list}>
                  {incoming.length ? incoming.slice(0, 8).map((f, i) => (
                    <Row key={`${f.name}-${f.at}-${i}`} first={i === 0} icon={fileIcon(f.name)} title={f.name} hint={ago(f.at)} />
                  )) : (
                    <Text style={[s.hintSmall, s.listNote]}>Belum ada. Di laptop, seret file ke jendela oneLink; file masuk ke folder Download HP.</Text>
                  )}
                </Card>
              </Rise>
            </>
          )}

          {/* Cloud: file di server sendiri dan pencarian cerdas, lewat laptop */}
          {tab === 'cloud' && (
            <>
              <CloudTab online={online} paired={paired} mode={mode} notifications={state.notifications} links={links} onBar={setBar} onTop={() => scroll.current?.scrollTo({ y: 0, animated: false })} />
            </>
          )}

          {/* Remote: kendali laptop dari HP */}
          {tab === 'remote' && (
            <>
              <PageHead title="Remote" />
              {offlineBand}
              <Rise delay={40} style={s.grid}>
                <Tile icon="play" title="Presentasi" hint="Slide dan laser" disabled={!online} onPress={() => setPresenting(true)} />
                <Tile icon="touch" title="Touchpad" hint="Dan keyboard" disabled={!online} onPress={() => setPadOpen(true)} />
              </Rise>
              <Rise delay={42}>
                <Card style={s.list}>
                  <Row first icon="terminal" title="SSH" hint="Terminal dan file di server, langsung dari HP" onPress={() => setShell(true)} />
                </Card>
              </Rise>
              <Rise delay={45}><Laptop online={online} /></Rise>
              <Rise delay={50}>
                <Card style={s.list}>
                  <Row first icon="chat" title="Ask AI" hint="Riwayat yang sama dengan laptop" disabled={!online} onPress={() => setAsking(true)} />
                  <Row icon="spark" title="Agent" hint="Lihat pekerjaannya, balas, dan beri izin" disabled={!online} onPress={() => setAgent('')} />
                </Card>
              </Rise>
              <Rise delay={60}><Equalizer online={online} /></Rise>
              <Rise delay={80}><MicCam state={state} online={online} /></Rise>
              <Rise delay={120}><Bluetooth online={online} /></Rise>
            </>
          )}

          {/* Atur: cara tersambung, izin, yang bisa dilakukan dari laptop, lupakan */}
          {tab === 'setup' && (
            <>
              <PageHead title="Atur" />
              <Rise delay={20}>
                <Card style={s.list}>
                  <View style={s.listNote}><Head title="Izin" aside={ready < total ? `${total - ready} belum aktif` : 'Semua aktif'} /></View>
                  {shown.map((p, i) => <Permission key={p.icon} first={i === 0} {...p} />)}
                  {ready ? (
                    <Row first={!shown.length} title={allPerms ? 'Sembunyikan yang sudah aktif' : `${ready} izin sudah aktif`} onPress={() => setAllPerms(!allPerms)}
                      right={<Text style={s.act}>{allPerms ? 'Tutup' : 'Lihat'}</Text>} />
                  ) : null}
                </Card>
              </Rise>
              <Rise delay={50}>
                <Card style={s.list}>
                  <View style={s.listNote}><Head title="Cara tersambung" /></View>
                  {[
                    ['debug', 'link', 'Debug aktif', 'Kabel USB atau debug nirkabel. Semua fitur aktif.'],
                    ['lan', 'wifi', 'Tanpa debug', 'WiFi biasa, tanpa Opsi Pengembang. Mirroring minta izin tiap sesi; tanpa galeri, app, dan rekam layar.'],
                  ].map(([id, icon, title, hint], i) => (
                    <Row key={id} first={i === 0} icon={icon} title={title} hint={hint} onPress={() => chooseMode(id)} role="radio" state={{ checked: mode === id }}
                      right={<View style={[s.radio, mode === id && s.radioOn]} />} />
                  ))}
                  {paired || state.viaBluetooth ? (
                    <Text style={[s.hintSmall, s.listNote]}>{state.viaBluetooth ? 'WiFi tidak terjangkau, sekarang tersambung lewat Bluetooth. ' : ''}{paired ? 'Mengganti cara melupakan laptop yang sudah dicocokkan.' : ''}</Text>
                  ) : null}
                </Card>
              </Rise>
              <Rise delay={35}><Card style={s.list}><WatchRow onPress={() => setWatch(true)} /></Card></Rise>
              <Rise delay={80}>
                <Card style={s.list}>
                  <Row first icon="picture" title="Screenshot otomatis"
                    hint={state.autoShot && !state.shotAllowed ? 'Izin foto dicabut. Matikan lalu nyalakan lagi untuk mengizinkan.'
                      : 'Tiap screenshot langsung ada di clipboard laptop, dan terhapus dari laptop setelah 24 jam.'}
                    right={<Switch label="Screenshot otomatis ke laptop" value={state.autoShot} disabled={!paired} onChange={toggleAutoShot} />} />
                  {mode === 'debug' && state.autoShot && !state.notifications ? (
                    <Text style={[s.hintSmall, s.listNote]}>Nyalakan juga Notifikasi ke laptop di Izin, supaya pemantau screenshot tetap berjalan.</Text>
                  ) : null}
                </Card>
              </Rise>
              <Rise delay={100}>
                <Card style={s.list}>
                  <Row first icon="camera" title="Kamera Pro" hint="Zoom, preset, dan kendali manual." onPress={() => OneLink.openProCamera?.()} />
                  <Row icon="camera" title="Jam memakai kamera Pro" hint={state.watchPro ? 'Tombol kamera di jam membuka kamera oneLink.' : 'Tombol kamera di jam membuka app Kamera bawaan HP, jika aksesibilitas oneLink menyala.'}
                    right={<Switch label="Jam memakai kamera Pro" value={Boolean(state.watchPro)} onChange={(v) => OneLink.setWatchCameraPro?.(v)} />} />
                </Card>
              </Rise>
              <Rise delay={110}>
                <Card style={s.list}>
                  <Row first icon="monitor" title="Yang bisa dilakukan dari laptop" onPress={() => setCan(!can)} right={<Text style={s.act}>{can ? 'Tutup' : 'Lihat'}</Text>} />
                  {can ? FEATURES.map(([icon, title, hint]) => <Row key={title} icon={icon} title={title} hint={hint} />) : null}
                </Card>
              </Rise>
              {paired ? (
                <Rise delay={130}>
                  <Card style={s.list}>
                    <Row first icon="download" title="Versi app" onPress={checkUpdate}
                      hint={updateNote || (update ? 'Ada versi baru di laptop, lihat Beranda.' : 'Sudah terbaru. Sentuh untuk memeriksa lagi.')} />
                  </Card>
                </Rise>
              ) : null}
              {paired ? <Button kind="danger" title="Lupakan laptop" onPress={() => OneLink.forget()} /> : null}
            </>
          )}
        </ScrollView>

        {/* Bilah tab mengambang, seperti dock OneDesk. Titik di Atur: masih ada izin yang belum aktif */}
        <SafeAreaView edges={['bottom']} style={s.navWrap} pointerEvents="box-none">
          {/* Selama memilih file di Cloud, tempat ini berisi aksinya */}
          {tab === 'cloud' && bar ? (
            <View style={s.nav}>
              {bar.map(([icon, label, onPress]) => (
                <Pressable key={label} onPress={onPress} disabled={!onPress} accessibilityRole="button" style={({ pressed }) => [s.navItem, !onPress && { opacity: 0.4 }, pressed && { opacity: 0.6 }]}>
                  <Icon name={icon} size={20} tint={c.text} />
                  <Text style={[s.navLabel, { color: c.text }]}>{label}</Text>
                </Pressable>
              ))}
            </View>
          ) : (
          <View style={s.nav} accessibilityRole="tablist">
            {TABS.map(([id, icon, label]) => {
              const on = tab === id;
              return (
                <Pressable key={id} onPress={() => setTab(id)} accessibilityRole="tab" accessibilityState={{ selected: on }}
                  style={({ pressed }) => [s.navItem, on && { backgroundColor: c.wash }, pressed && { opacity: 0.6 }]}>
                  <Icon name={icon} size={20} tint={on ? c.link : c.muted} />
                  <Text style={[s.navLabel, on && { color: c.link, fontWeight: '600' }]}>{label}</Text>
                  {id === 'setup' && ready < total ? <View style={s.navDot} /> : null}
                </Pressable>
              );
            })}
          </View>
          )}
        </SafeAreaView>
        </>
        )}

        {/* Pencocokan kode: lembar dari bawah, angka dalam dua kelompok */}
        {sheetCode && (
          <View style={s.backdrop}>
            <Rise key={sheetCode} distance={320} style={s.codeSheet}>
              <Badge name="lock" size={54} />
              <Text style={[s.heroTitle, s.center]}>Sama dengan angka{'\n'}di {lanCode ? lanCode.name : 'laptop'}?</Text>
              <View style={s.digits}>
                {[...sheetCode].map((d, i) => (
                  <Rise key={i} delay={150 + i * 55} style={[s.digit, i === 3 && { marginLeft: 10 }]}>
                    <Text style={s.digitText}>{d}</Text>
                  </Rise>
                ))}
              </View>
              {secLeft !== null && (
                <Text style={[s.hintSmall, s.center, secLeft === 0 && { color: c.bad }]}>
                  {secLeft ? `Berlaku ${Math.floor(secLeft / 60)}:${String(secLeft % 60).padStart(2, '0')}` : 'Kode kedaluwarsa'}
                </Text>
              )}
              {waiting ? (
                <View style={s.codeActions}>
                  <View style={s.flex}><Button kind="ghost" title="Tidak cocok" onPress={() => answer(false)} /></View>
                  <View style={s.flex}><Button title="Cocok" onPress={() => answer(true)} /></View>
                </View>
              ) : (
                <Text style={s.note}>{answered ? 'Menunggu laptop…' : 'Dibatalkan.'}</Text>
              )}
            </Rise>
          </View>
        )}
        {sheetCode ? null : <WatchSheet />}
      </SafeAreaView>
      </Ui.Provider>
    </SafeAreaProvider>
  );
}

const makeStyles = (c) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.window },
  content: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 110, gap: 12 }, // 110: ruang untuk bilah tab mengambang
  flex: { flex: 1 },
  center: { textAlign: 'center' },

  card: { backgroundColor: c.card, borderRadius: theme.radius.l, padding: 18, gap: 14 },
  list: { paddingVertical: 4, gap: 0 },
  listNote: { paddingVertical: 11 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: { flexGrow: 1, flexBasis: '45%', flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 },
  quicks: { flexDirection: 'row', paddingHorizontal: 6, paddingVertical: 14, gap: 4 },
  quick: { flex: 1, alignItems: 'center', gap: 7 },
  quickText: { color: c.text, fontSize: 12.5, lineHeight: 17 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 },
  stat: { width: '33.33%', gap: 1, paddingRight: 8 },
  statValue: { color: c.text, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  rule: { height: HAIR, backgroundColor: c.line },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, minHeight: 60 },
  rowRule: { borderTopWidth: HAIR, borderColor: c.line },
  rowTitle: { color: c.text, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  headTitle: { color: c.text, fontSize: 15.5, lineHeight: 22, fontWeight: '600' },
  section: { paddingHorizontal: 4, marginTop: 6 },

  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4, minHeight: 40 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  wordmark: { fontSize: 18, fontWeight: '600', color: c.text, letterSpacing: -0.2 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { fontSize: 13, fontWeight: '600' },
  pageHead: { paddingHorizontal: 4, paddingTop: 8, paddingBottom: 4 },
  pageTitle: { fontSize: 29, lineHeight: 38, fontWeight: '600', letterSpacing: -0.6, color: c.text },

  hero: { backgroundColor: c.wash, borderRadius: 24, padding: 18, alignItems: 'center', gap: 2 },
  heroRow: { flexDirection: 'row', gap: 18 },
  heroTitle: { color: c.text, fontSize: 21, lineHeight: 28, fontWeight: '600', letterSpacing: -0.3 },
  art: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  artPhone: { width: 40, height: 72, borderWidth: 2.5, borderRadius: 11, paddingHorizontal: 3, paddingTop: 4, paddingBottom: 3, gap: 4 },
  artScreen: { flex: 1, borderRadius: 6, overflow: 'hidden', justifyContent: 'flex-end' },
  artDots: { flexDirection: 'row', gap: 4 },
  artLaptop: { width: 72, height: 48, borderWidth: 2.5, borderRadius: 8, padding: 3 },
  battery: { flexDirection: 'row', alignItems: 'center' },
  big: { color: c.text, fontSize: 32, lineHeight: 40, fontWeight: '600', letterSpacing: -0.8 },
  meter: { height: 6, borderRadius: 3, backgroundColor: c.tile, marginTop: 7, overflow: 'hidden' },
  meterFill: { height: 6, borderRadius: 3, backgroundColor: c.accent },
  step: { width: 30, height: 30, borderRadius: 15, backgroundColor: c.wash, alignItems: 'center', justifyContent: 'center' },
  stepText: { color: c.link, fontSize: 14, fontWeight: '600' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: c.muted },
  radioOn: { borderWidth: 7, borderColor: c.accent },

  alert: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: c.accent, borderRadius: theme.radius.l, padding: 16 },
  alertTitle: { color: c.onAccent, fontSize: 16, fontWeight: '600' },
  alertHint: { color: c.onAccent, fontSize: 12.5, marginTop: 2 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingHorizontal: 16, borderRadius: 16, backgroundColor: c.card },

  hint: { color: c.muted, fontSize: 13.5, lineHeight: 20 },
  hintSmall: { color: c.muted, fontSize: 12.5, lineHeight: 18 },
  note: { color: c.text, fontSize: 14, lineHeight: 20 },
  act: { color: c.link, fontSize: 13.5, fontWeight: '600' },
  acts: { flexDirection: 'row', gap: 20, marginTop: 8 },

  button: { borderRadius: 21, height: 42, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  button_primary: { backgroundColor: c.accent },
  button_ghost: { backgroundColor: c.tile },
  button_danger: { backgroundColor: c.card },
  button_inverse: { backgroundColor: '#FFFFFF', height: 38, paddingHorizontal: 16 },
  buttonText: { fontWeight: '600', fontSize: 14 },
  buttonText_primary: { color: c.onAccent },
  buttonText_ghost: { color: c.text },
  buttonText_danger: { color: c.bad },
  buttonText_inverse: { color: theme.light.accent },

  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderRadius: 16, paddingVertical: 6, paddingHorizontal: 14, backgroundColor: c.tile },
  chipText: { color: c.text, fontSize: 13, lineHeight: 19 },
  bands: { flexDirection: 'row', justifyContent: 'space-between' },
  band: { alignItems: 'center', gap: 6, flex: 1 },
  bandValue: { color: c.muted, fontSize: 12, fontVariant: ['tabular-nums'] },
  bandTrack: { width: 44, height: 150 },
  bandLine: { position: 'absolute', top: 0, bottom: 0, left: 20, width: 4, borderRadius: 2, backgroundColor: c.tile },
  bandFill: { position: 'absolute', left: 20, width: 4, borderRadius: 2, backgroundColor: c.accent },
  bandKnob: { position: 'absolute', left: 12, width: 20, height: 20, marginTop: -10, borderRadius: 10, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: 'rgba(0,0,0,0.18)' },
  bandFreq: { color: c.muted, fontSize: 12.5 },
  player: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 16, paddingBottom: 14 },
  round: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent },
  roundSoft: { width: 40, height: 40, backgroundColor: c.tile },

  navWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16 },
  nav: { flexDirection: 'row', gap: 2, padding: 6, marginBottom: 12, borderRadius: 33, backgroundColor: c.card, borderWidth: HAIR, borderColor: c.line, elevation: 6 },
  navItem: { flex: 1, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', gap: 2 },
  navLabel: { fontSize: 11.5, lineHeight: 15, color: c.muted },
  navDot: { position: 'absolute', top: 8, right: '30%', width: 7, height: 7, borderRadius: 4, backgroundColor: c.bad },

  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.42)', justifyContent: 'flex-end', elevation: 12 },
  veil: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.42)' }, // di belakang lembar. Tanpa elevation, karena Android menggambar yang berelevasi di atas saudaranya
  codeSheet: { backgroundColor: c.card, borderRadius: 28, margin: 12, padding: 24, paddingBottom: 28, gap: 12, alignItems: 'center' },
  digits: { flexDirection: 'row', gap: 7, marginVertical: 8 },
  digit: { width: 42, height: 54, borderRadius: 14, backgroundColor: c.tile, alignItems: 'center', justifyContent: 'center' },
  digitText: { fontSize: 25, lineHeight: 32, fontWeight: '600', fontVariant: ['tabular-nums'], color: c.text },
  codeActions: { flexDirection: 'row', gap: space.m, alignSelf: 'stretch', marginTop: 8 },

  presenter: { flex: 1, backgroundColor: c.window, paddingHorizontal: 16, paddingTop: 10, paddingBottom: space.l, gap: 12 },
  fullHead: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 44 },
  backBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center' },
  fullTitle: { color: c.text, fontSize: 21, fontWeight: '600', letterSpacing: -0.3 },
  timerCard: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  timer: { color: c.text, fontSize: 42, lineHeight: 50, fontWeight: '600', fontVariant: ['tabular-nums'], letterSpacing: -1 },
  laserPad: { flex: 1, minHeight: 170, backgroundColor: c.card, borderRadius: 24, overflow: 'hidden', justifyContent: 'center' },
  laserHint: { alignItems: 'center', gap: 4, paddingHorizontal: space.l },
  laserTitle: { color: c.text, fontSize: 17, fontWeight: '600' },
  laserDot: { position: 'absolute', width: 22, height: 22, marginLeft: -11, marginTop: -11, borderRadius: 11, backgroundColor: '#FF3B30' },
  slideRow: { flexDirection: 'row', gap: 12 },
  slideBtn: { height: 84, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  slidePrev: { width: 92, backgroundColor: c.card },
  slideNext: { flex: 1, backgroundColor: c.accent, flexDirection: 'row', gap: 10 },
  slideLabel: { color: c.onAccent, fontSize: 19, fontWeight: '600' },
  notes: { minHeight: 64, maxHeight: 110, color: c.text, fontSize: 15, lineHeight: 22, textAlignVertical: 'top', padding: 16, borderRadius: 18, backgroundColor: c.card },
  pad: { minHeight: 220 },
  clickBtn: { flex: 1, height: 56, backgroundColor: c.card, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  keyRow: { gap: 8 },
  keyCap: { minWidth: 48, height: 40, paddingHorizontal: 14, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: c.card },
  keyText: { color: c.text, fontSize: 13.5, fontWeight: '600' },
  typeBox: { borderRadius: 25, paddingHorizontal: 18, height: 50, color: c.text, fontSize: 15, backgroundColor: c.card },

  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 25, paddingHorizontal: 18, height: 50, backgroundColor: c.card },
  searchInput: { flex: 1, height: 50, padding: 0, color: c.text, fontSize: 15 },
  headBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  linkTile: { borderRadius: 18, padding: 14, gap: 11, backgroundColor: c.tile },
  linkInput: { height: 52, borderRadius: 18, paddingHorizontal: 16, backgroundColor: c.tile },
  linkGo: { height: 42, borderRadius: 21, backgroundColor: c.tile, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  linkGone: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: c.wash },
  kinds: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 },
  kind: { width: '33.33%', alignItems: 'center', gap: 5 },
  kindText: { color: c.text, fontSize: 13, lineHeight: 18 },
  recent: { width: 92, gap: 6 },
  recentPic: { width: 92, height: 92, borderRadius: 14, overflow: 'hidden', backgroundColor: c.tile, alignItems: 'center', justifyContent: 'center' },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10, minHeight: 64 },
  filePic: { width: 42, height: 42, borderRadius: 10, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  fileName: { color: c.text, fontSize: 15, lineHeight: 21 },
  tileName: { color: c.text, fontSize: 12, lineHeight: 16, textAlign: 'center' },
  mark: { position: 'absolute', left: 6, top: 6, borderRadius: 12, backgroundColor: c.card },
  path: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4, paddingHorizontal: 4 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  photo: { width: '31.9%', aspectRatio: 1, borderRadius: 14, overflow: 'hidden', backgroundColor: c.tile, alignItems: 'center', justifyContent: 'center' },
  playMark: { position: 'absolute', right: 6, bottom: 6, width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  preview: { height: 260, borderRadius: 16, backgroundColor: c.tile },
});
