// Komponen dasar bertema washi.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import theme from '../../shared/theme.js';

export const { space, radius, motion } = theme;

/**
 * Warna desktop memakai variabel CSS (lihat styles.css), jadi mode terang dan gelap
 * cukup mengganti atribut data-theme tanpa merender ulang. onAccent: teks di atas warna aksen.
 */
export const color = Object.fromEntries([...Object.keys(theme.color), 'onAccent', 'hover'].map((k) => [k, `var(--c-${k})`]));

/** Tema tampilan: 'system' (ikuti sistem), 'light' atau 'dark'. Disimpan di perangkat ini. */
export const THEMES = ['system', 'light', 'dark'];
export const loadTheme = () => (THEMES.includes(localStorage.getItem('onelink.theme')) ? localStorage.getItem('onelink.theme') : 'system');
export function applyTheme(t) {
  const theme_ = THEMES.includes(t) ? t : 'system';
  localStorage.setItem('onelink.theme', theme_);
  document.documentElement.dataset.theme = theme_;
  window.oneLink?.setTheme?.(theme_);
  return theme_;
}
/** Ukuran jendela: compact (< 900 px) mengubah bilah samping jadi rel ikon, narrow (< 640 px) merapatkan jarak. */
export function useBreakpoint() {
  const { width } = useWindowDimensions();
  return { width, compact: width < 900, narrow: width < 640 };
}
export const serif = '"Shippori Mincho", serif';
export const sans = '"Zen Kaku Gothic New", sans-serif';

const smooth = {
  transitionProperty: 'transform, opacity',
  transitionDuration: `${motion.duration}ms`,
  transitionTimingFunction: motion.ease,
};

export const T = ({ style, ...p }) => <Text style={[s.text, style]} {...p} />;

/**
 * Ombak seigaiha dari garis tipis: setengah lingkaran bertumpuk dua baris, motif yang sama dengan bilah samping.
 * Lingkaran terluar diisi warna latar supaya baris depan menutupi baris belakang seperti ombak.
 */
export function Waves({ width = 240, style }) {
  const rows = [[0, 52, [0, 48, 96, 144, 192, 240]], [1, 74, [24, 72, 120, 168, 216]]];
  return (
    <svg aria-hidden="true" width={width} height={width * 0.42} viewBox="0 0 240 100"
      style={{ position: 'absolute', right: 0, top: -6, pointerEvents: 'none', overflow: 'visible', ...style }}>
      {rows.map(([r, y, xs]) => xs.map((x) => [22, 15, 8].map((rad) => (
        <path key={`${r}-${x}-${rad}`} d={`M ${x - rad} ${y} A ${rad} ${rad} 0 0 1 ${x + rad} ${y}`}
          style={{ fill: rad === 22 ? 'var(--c-washi)' : 'none', stroke: 'var(--c-line)', strokeWidth: 1.1 }} />
      ))))}
    </svg>
  );
}

/** Kepala halaman: kanji merah dan garis tipis, judul serif besar, keterangan; ombak garis di kanan atas. */
export function Title({ kanji, children, hint, label }) {
  const { compact, narrow } = useBreakpoint();
  return (
    <View style={{ marginBottom: narrow ? space.l : space.xl, position: 'relative' }}>
      {!compact && <Waves />}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10, paddingRight: compact ? 0 : 260 }}>
        <T style={s.kanji}>{kanji}</T>
        {label ? <T style={s.markLabel}>{label}</T> : null}
        <View style={{ flex: 1, height: 1, backgroundColor: color.line }} />
      </View>
      <T style={s.title}>{children}</T>
      {hint ? <T style={s.hint}>{hint}</T> : null}
    </View>
  );
}

/** Tanda bagian: kanji merah, label kapital kecil, garis tipis sampai tepi, keterangan opsional di kanan. */
export const Mark = ({ kanji, label, aside, style }) => (
  <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: space.l, marginBottom: space.m }, style]}>
    <T style={s.kanji}>{kanji}</T>
    {label ? <T style={s.markLabel}>{label}</T> : null}
    <View style={{ flex: 1, height: 1, backgroundColor: color.line }} />
    {aside ? <T style={{ color: color.mist, fontSize: 12 }}>{aside}</T> : null}
  </View>
);

/** Penanda fitur yang hanya ada di mode Debug aktif (HP sedang memakai mode Tanpa debug). */
export const NeedsDebug = ({ what }) => (
  <View dataSet={{ item: 1 }} style={[s.card, { padding: 0 }]}>
    <Empty kanji="鍵" title={`${what} butuh mode Debug aktif`}
      hint="HP ini tersambung tanpa debug, lewat WiFi biasa. Fitur ini membaca HP lewat USB debugging. Ganti ke Debug aktif di app oneLink HP (Atur, lalu Mode) bila perlu." />
  </View>
);

/** Keadaan kosong: kanji besar samar di atas garis, kalimat serif, keterangan. Untuk panel yang belum berisi. */
export const Empty = ({ kanji, title, hint, children }) => (
  <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: space.xl, minHeight: 260 }}>
    <T style={{ fontFamily: serif, fontSize: 64, lineHeight: 76, color: color.line }}>{kanji}</T>
    <View style={{ width: 48, height: 2, backgroundColor: color.torii, marginBottom: 8 }} />
    <T style={{ fontFamily: serif, fontSize: 20, lineHeight: 28, textAlign: 'center' }}>{title}</T>
    {hint ? <T style={{ color: color.mist, textAlign: 'center', maxWidth: 380 }}>{hint}</T> : null}
    {children}
  </View>
);

export const Card = ({ style, ...p }) => <View dataSet={{ item: 1 }} style={[s.card, style]} {...p} />;

/** Tombol dengan respons sentuh halus: mengecil saat ditekan. */
export function Button({ title, onPress, kind = 'primary', disabled }) {
  return (
    <Pressable
      role="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed, hovered }) => [
        s.button,
        s[kind],
        smooth,
        hovered && { opacity: 0.88 },
        pressed && { transform: [{ scale: 0.96 }] },
        disabled && { opacity: 0.4 },
      ]}>
      <T style={[s.buttonText, kind === 'ghost' && { color: color.sumi }]}>{title}</T>
    </Pressable>
  );
}

/** Tombol teks ringkas ala aksi notifikasi Android: BALAS, HAPUS. */
export function TextButton({ title, onPress, disabled, light, big }) {
  return (
    <Pressable role="button" disabled={disabled} onPress={onPress}
      style={({ hovered, pressed }) => [
        { paddingVertical: 6, paddingHorizontal: 8, borderRadius: 8 },
        hovered && { backgroundColor: light ? 'rgba(255,255,255,0.12)' : 'rgba(178,58,46,0.08)' },
        pressed && { transform: [{ scale: 0.96 }] },
        disabled && { opacity: 0.3 },
      ]}>
      <T style={big
        ? { color: light ? color.onAccent : color.torii, fontSize: 40, lineHeight: 44 }
        : { color: light ? color.onAccent : color.torii, fontWeight: '700', fontSize: 12, letterSpacing: 1.2, textTransform: 'uppercase' }}>
        {title}
      </T>
    </Pressable>
  );
}

/**
 * Dialog konfirmasi untuk tindakan yang tidak bisa dibatalkan (mis. hapus app).
 * Dirender ke body agar selalu di tengah jendela.
 */
export function ConfirmDialog({ title, message, confirm = 'Hapus', onConfirm, onCancel }) {
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onCancel]);
  return createPortal(
    <View dataSet={{ backdrop: 1 }} style={{ position: 'fixed', inset: 0, zIndex: 60, backgroundColor: 'rgba(31,29,27,0.32)', justifyContent: 'center', alignItems: 'center' }}>
      <View dataSet={{ sheet: 1 }} role="alertdialog" aria-label={title}
        style={{ backgroundColor: color.paper, borderRadius: 24, padding: space.l, gap: space.m, width: 400, maxWidth: '90%' }}>
        <T style={{ fontFamily: serif, fontSize: 20 }}>{title}</T>
        <T style={{ color: color.mist }}>{message}</T>
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 12 }}>
          <Button kind="ghost" title="Batal" onPress={onCancel} />
          <Button title={confirm} onPress={onConfirm} />
        </View>
      </View>
    </View>,
    document.body,
  );
}

export const Input = (p) => <TextInput placeholderTextColor={color.mist} style={s.input} {...p} />;

/** Logo oneLink "Enso terbuka": lingkaran yang belum tertutup, titik merah menutup celahnya. */
export const Logo = ({ size = 26 }) => (
  <svg width={size} height={size} viewBox="20 20 60 60" aria-hidden="true">
    <path d="M59.74 25.9 A26 26 0 1 1 40.26 25.9" style={{ fill: 'none', stroke: color.sumi, strokeWidth: 7.5, strokeLinecap: 'round' }} />
    <circle cx="50" cy="24" r="5" style={{ fill: color.torii }} />
  </svg>
);

/** Enso: lingkaran kuas sebagai penanda status. */
export const Enso = ({ active, size = 44 }) => (
  <svg key={String(active)} className="enso" width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
    <circle cx="20" cy="20" r="16" fill="none" pathLength="100" strokeWidth="3.5" strokeLinecap="round"
      strokeDashoffset="0" transform="rotate(-70 20 20)"
      style={{ strokeDasharray: '90 100', stroke: active ? color.torii : color.line }} />
  </svg>
);

/** Nilai yang baru berubah setelah pengguna berhenti mengetik selama `delay` ms. */
export function useDebounced(value, delay = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

/** Pil pilihan untuk filter. */
export function Chip({ label, active, onPress }) {
  return (
    <Pressable role="button" aria-pressed={active} onPress={onPress}
      style={({ hovered }) => [s.chip, active && s.chipActive, hovered && !active && { borderColor: color.mist }]}>
      <T style={[{ fontSize: 13 }, active && { color: color.onAccent, fontWeight: '700' }]}>{label}</T>
    </Pressable>
  );
}

/**
 * Pilihan bersegmen: satu jalur tipis, pilihan aktif terangkat seperti kertas di atas meja.
 * Untuk pengaturan yang pilihannya sedikit dan saling meniadakan. Pilihan ketiga di tiap opsi: true = tidak bisa dipilih.
 */
export function Segmented({ options, value, onChange, label }) {
  return (
    <View role="radiogroup" aria-label={label}
      style={{ flexDirection: 'row', alignSelf: 'flex-start', flexWrap: 'wrap', padding: 3, gap: 2, borderRadius: 12,
        backgroundColor: color.washi, borderWidth: 1, borderColor: color.line }}>
      {options.map(([v, text, off]) => {
        const on = v === value;
        return (
          <Pressable key={v} role="radio" aria-checked={on} aria-disabled={off} disabled={off} onPress={() => onChange(v)}
            style={({ hovered, pressed }) => ({
              paddingVertical: 6, paddingHorizontal: 14, borderRadius: 9,
              backgroundColor: on ? color.paper : hovered ? color.hover : 'transparent',
              borderWidth: 1, borderColor: on ? color.line : 'transparent',
              boxShadow: on ? '0 1px 2px rgba(31,29,27,0.08)' : 'none',
              transform: [{ scale: pressed ? 0.97 : 1 }], opacity: off ? 0.4 : 1, cursor: off ? 'not-allowed' : 'pointer',
              transitionProperty: 'background-color, transform', transitionDuration: '180ms',
            })}>
            <T style={{ fontSize: 13, fontWeight: on ? '700' : '400', color: on ? color.sumi : color.mist }}>{text}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

export const Chips = ({ options, value, onChange }) => (
  <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
    {options.map(([id, label]) => <Chip key={id} label={label} active={value === id} onPress={() => onChange(id)} />)}
  </View>
);

/** Kotak cari dengan tombol hapus. Debounce dilakukan pemakai lewat useDebounced. */
export const SearchBar = ({ value, onChange, placeholder }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
    <Input value={value} onChangeText={onChange} placeholder={placeholder} aria-label={placeholder} />
    {value ? <Button kind="ghost" title="Hapus" onPress={() => onChange('')} /> : null}
  </View>
);

const s = StyleSheet.create({
  chip: { borderWidth: 1, borderColor: color.line, borderRadius: 999, paddingVertical: 5, paddingHorizontal: 12, backgroundColor: color.paper },
  chipActive: { backgroundColor: color.ai, borderColor: color.ai },
  text: { fontFamily: sans, color: color.sumi, fontSize: 14, lineHeight: 21 },
  kanji: { color: color.torii, fontFamily: serif, fontSize: 13, letterSpacing: 4 },
  title: { fontFamily: serif, fontSize: 38, lineHeight: 50 },
  markLabel: { color: color.mist, fontSize: 11, fontWeight: '700', letterSpacing: 1.8, textTransform: 'uppercase' },
  hint: { color: color.mist, maxWidth: 560, marginTop: 4 },
  card: {
    backgroundColor: color.paper,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: color.line,
    padding: space.l,
    gap: space.m,
    marginBottom: space.m,
  },
  button: { borderRadius: radius.m, paddingVertical: 10, paddingHorizontal: 18, alignItems: 'center' },
  primary: { backgroundColor: color.torii },
  dark: { backgroundColor: color.ai },
  ghost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: color.line },
  buttonText: { color: color.onAccent, fontWeight: '700' },
  input: {
    fontFamily: sans,
    fontSize: 14,
    color: color.sumi,
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: radius.m,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: color.washi,
    flexGrow: 1,
  },
});

/** Penanda di ujung daftar: memanggil onVisible saat tergulir ke layar. Beri key agar terpasang ulang. */
export function Sentinel({ onVisible }) {
  const ref = useRef(null);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      onVisible();
    });
    io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} style={{ height: 1 }} />;
}
