// Komponen dasar bergaya OneDesk: kartu putih membulat tanpa garis, satu aksen biru, ikon garis, dan font Inter.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import theme from '../../shared/theme.js';
import ICONS from '../../shared/icons.js';

export const { space, radius, motion } = theme;

/**
 * Warna memakai variabel CSS, jadi mode terang dan gelap cukup mengganti atribut data-theme tanpa merender ulang.
 * Nilainya dari shared/theme.js; light-dark() memilih sendiri menurut color-scheme (lihat styles.css).
 */
export const color = Object.fromEntries(Object.keys(theme.light).map((k) => [k, `var(--c-${k})`]));
document.head.append(Object.assign(document.createElement('style'), {
  textContent: `:root{${Object.keys(theme.light).map((k) => `--c-${k}:light-dark(${theme.light[k]},${theme.dark[k]})`).join(';')}}`,
}));

/** Di Linux oneLink menggambar tombol jendelanya sendiri, sama seperti aplikasi OneDesk (lihat createWindow di main.js). */
export const ownFrame = navigator.userAgent.includes('Linux');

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
export const sans = 'Inter, "Segoe UI", sans-serif';

const smooth = {
  transitionProperty: 'transform, opacity',
  transitionDuration: `${motion.duration}ms`,
  transitionTimingFunction: motion.ease,
};

export const T = ({ style, ...p }) => <Text style={[s.text, style]} {...p} />;

/** Ikon garis dari shared/icons.js. */
export const Icon = ({ name, size = 18, tint = 'currentColor', style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ flex: 'none', ...style }}>
    <path d={ICONS[name]} style={{ fill: 'none', stroke: tint, strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
  </svg>
);

/** Ikon di dalam lingkaran biru muda. `solid`: lingkaran biru penuh, untuk kartu utama. */
export const Badge = ({ name, size = 40, solid }) => (
  <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', flexShrink: 0, backgroundColor: solid ? color.accent : color.wash }}>
    <Icon name={name} size={Math.round(size * 0.48)} tint={solid ? color.onAccent : color.link} />
  </View>
);

/** Kepala halaman: judul dan satu kalimat keterangan. */
export const Title = ({ children, hint }) => (
  <View style={{ marginBottom: space.m + 2, gap: 2 }}>
    <T role="heading" style={s.title}>{children}</T>
    {hint ? <T style={s.hint}>{hint}</T> : null}
  </View>
);

/** Kepala kartu: judul di kiri, keterangan pendek atau sakelar di kanan. */
export const Head = ({ title, aside }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.m, minHeight: 25 }}>
    <T style={{ fontWeight: '600', fontSize: 15 }}>{title}</T>
    {typeof aside === 'string' ? <T style={{ color: color.muted, fontSize: 12.5 }}>{aside}</T> : aside}
  </View>
);

/** Satu baris di kartu berisi daftar: ikon, judul, keterangan, lalu pilihan atau tombol di kanan. */
export const Row = ({ icon, title, hint, children, first, below }) => (
  <View style={{ paddingVertical: 13, gap: 10, borderTopWidth: first ? 0 : 1, borderColor: color.line }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 14, rowGap: 10 }}>
      {icon ? <Badge name={icon} /> : null}
      <View style={{ flex: 1, minWidth: 120 }}>
        <T style={{ fontWeight: '600' }}>{title}</T>
        {hint ? <T style={{ color: color.muted, fontSize: 12.5, lineHeight: 18 }}>{hint}</T> : null}
      </View>
      {children}
    </View>
    {below}
  </View>
);

/** Sakelar nyala dan mati. */
export const Switch = ({ value, onChange, disabled, label }) => (
  <Pressable role="switch" aria-checked={Boolean(value)} aria-label={label} disabled={disabled} onPress={() => onChange(!value)}
    style={{ width: 42, height: 25, borderRadius: 13, padding: 3, backgroundColor: value ? color.accent : color.tile, opacity: disabled ? 0.45 : 1,
      boxShadow: value ? 'none' : `inset 0 0 0 1px ${color.line}`, transitionProperty: 'background-color', transitionDuration: '200ms' }}>
    <View style={{ width: 19, height: 19, borderRadius: 10, backgroundColor: '#FFFFFF', boxShadow: '0 0 0 1px rgba(0,0,0,0.1)',
      transform: [{ translateX: value ? 17 : 0 }], transitionProperty: 'transform', transitionDuration: '200ms', transitionTimingFunction: motion.ease }} />
  </Pressable>
);

/** Kotak aksi ringkas: ikon di kiri, judul dan keterangan di kanannya. */
export const Tile = ({ icon, title, hint, onPress, disabled }) => (
  <Pressable role="button" onPress={onPress} disabled={disabled}
    style={({ hovered, pressed }) => [s.card, { marginBottom: 0, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, opacity: disabled ? 0.5 : 1,
      boxShadow: hovered && !disabled ? `inset 0 0 0 1.5px ${color.line}` : 'none' }, smooth, pressed && { transform: [{ scale: 0.98 }] }]}>
    <Badge name={icon} />
    <View style={{ flex: 1, minWidth: 0 }}>
      <T style={{ fontWeight: '600' }}>{title}</T>
      <T style={{ color: color.muted, fontSize: 12.5, lineHeight: 18 }}>{hint}</T>
    </View>
  </Pressable>
);

/** Penanda fitur yang hanya ada di mode Debug aktif (HP sedang memakai mode Tanpa debug). */
export const NeedsDebug = ({ what }) => (
  <View dataSet={{ item: 1 }} style={s.card}>
    <Empty icon="lock" title={`${what} butuh mode Debug aktif`}
      hint="HP ini tersambung tanpa debug, lewat WiFi biasa. Fitur ini membaca HP lewat USB debugging. Ganti ke Debug aktif di app oneLink HP (Atur, lalu Mode) bila perlu." />
  </View>
);

/** Keadaan kosong: ikon, satu kalimat, keterangan. Untuk panel yang belum berisi. */
export const Empty = ({ icon, title, hint, children }) => (
  <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, padding: space.xl, minHeight: 260 }}>
    <View style={{ marginBottom: 10 }}><Badge name={icon} size={64} /></View>
    <T style={{ fontWeight: '600', fontSize: 17, lineHeight: 24, textAlign: 'center' }}>{title}</T>
    {hint ? <T style={{ color: color.muted, textAlign: 'center', maxWidth: 400 }}>{hint}</T> : null}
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
      <T numberOfLines={1} style={[s.buttonText, kind === 'ghost' && { color: color.text }, kind === 'danger' && { color: color.bad }]}>{title}</T>
    </Pressable>
  );
}

/** Tombol teks ringkas untuk aksi kedua, mis. Balas atau Hapus. */
export function TextButton({ title, onPress, disabled, light, big }) {
  return (
    <Pressable role="button" disabled={disabled} onPress={onPress}
      style={({ hovered, pressed }) => [
        { paddingVertical: 6, paddingHorizontal: 11, borderRadius: 16 },
        hovered && { backgroundColor: light ? 'rgba(255,255,255,0.12)' : color.tile },
        pressed && { transform: [{ scale: 0.96 }] },
        disabled && { opacity: 0.3 },
      ]}>
      <T style={big
        ? { color: light ? color.onAccent : color.link, fontSize: 40, lineHeight: 44 }
        : { color: light ? color.onAccent : color.link, fontWeight: '600', fontSize: 13 }}>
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
    <View dataSet={{ backdrop: 1 }} style={{ position: 'fixed', inset: 0, zIndex: 60, backgroundColor: 'rgba(0,0,0,0.32)', justifyContent: 'center', alignItems: 'center' }}>
      <View dataSet={{ sheet: 1 }} role="alertdialog" aria-label={title}
        style={{ backgroundColor: color.card, borderRadius: 24, padding: space.l, gap: space.m, width: 400, maxWidth: '90%' }}>
        <T style={{ fontWeight: '600', fontSize: 18, lineHeight: 25 }}>{title}</T>
        <T style={{ color: color.muted }}>{message}</T>
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 12 }}>
          <Button kind="ghost" title="Batal" onPress={onCancel} />
          <Button title={confirm} onPress={onConfirm} />
        </View>
      </View>
    </View>,
    document.body,
  );
}

export const Input = (p) => <TextInput placeholderTextColor={color.muted} style={s.input} {...p} />;

/** Satu kotak berisi beberapa isian; garis pemisahnya dari styles.css. */
export const Boxed = ({ children, style }) => (
  <View dataSet={{ box: 1 }} style={[{ borderRadius: 14, borderWidth: 1, borderColor: color.line, overflow: 'hidden' }, style]}>{children}</View>
);

/** Isian di dalam Boxed: label kecil di atas teksnya, ikon di kiri. Bingkai fokusnya di dalam, jadi tidak terpotong. */
export const Cell = ({ label, icon, style, ...input }) => (
  <View dataSet={{ cell: 1 }} style={[{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8 }, style]}>
    {icon ? <Icon name={icon} tint={color.muted} /> : null}
    <View style={{ flex: 1, minWidth: 0 }}>
      <T style={{ fontSize: 11.5, lineHeight: 15, color: color.muted }}>{label}</T>
      <TextInput placeholderTextColor={color.muted} aria-label={label} {...input}
        style={{ fontFamily: sans, fontSize: 14, color: color.text, height: 24, padding: 0, borderWidth: 0, backgroundColor: 'transparent', width: '100%' }} />
    </View>
  </View>
);

/** Logo oneLink: lingkaran yang belum tertutup, titik biru menutup celahnya. */
export const Logo = ({ size = 26 }) => (
  <svg width={size} height={size} viewBox="20 20 60 60" aria-hidden="true">
    <path d="M59.74 25.9 A26 26 0 1 1 40.26 25.9" style={{ fill: 'none', stroke: color.text, strokeWidth: 7.5, strokeLinecap: 'round' }} />
    <circle cx="50" cy="24" r="5" style={{ fill: color.accent }} />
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
      style={({ hovered }) => [s.chip, active && s.chipActive, hovered && !active && { boxShadow: `inset 0 0 0 1px ${color.line}` }]}>
      <T style={[{ fontSize: 13 }, active && { color: color.onAccent, fontWeight: '600' }]}>{label}</T>
    </Pressable>
  );
}

/**
 * Pilihan bersegmen: satu jalur lembut, pilihan aktif terangkat. Untuk pengaturan yang pilihannya sedikit dan
 * saling meniadakan. Isi ketiga di tiap opsi: true = tidak bisa dipilih. `fill`: selebar wadahnya.
 */
export function Segmented({ options, value, onChange, label, fill, wrap }) {
  return (
    <View role="radiogroup" aria-label={label}
      style={{ flexDirection: 'row', alignSelf: fill ? 'stretch' : 'flex-start', flexWrap: wrap ? 'wrap' : 'nowrap', padding: 2, borderRadius: 18, backgroundColor: color.tile, maxWidth: '100%' }}>
      {options.map(([v, text, off]) => {
        const on = v === value;
        return (
          <Pressable key={v} role="radio" aria-checked={on} aria-disabled={off} disabled={off} onPress={() => onChange(v)}
            style={({ hovered, pressed }) => ({
              flexGrow: fill ? 1 : 0, flexBasis: fill ? 0 : 'auto', alignItems: 'center', justifyContent: 'center', height: 32, paddingHorizontal: 14, borderRadius: 16,
              backgroundColor: on ? color.thumb : hovered && !off ? color.tile : 'transparent',
              boxShadow: on ? `0 0 0 1px ${color.line}` : 'none',
              transform: [{ scale: pressed ? 0.97 : 1 }], opacity: off && !on ? 0.4 : 1, cursor: off ? 'not-allowed' : 'pointer',
              transitionProperty: 'background-color, transform', transitionDuration: '180ms',
            })}>
            <T numberOfLines={1} style={{ fontSize: 13, fontWeight: on ? '600' : '400' }}>{text}</T>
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
  chip: { borderRadius: 999, paddingVertical: 5, paddingHorizontal: 13, backgroundColor: color.tile },
  chipActive: { backgroundColor: color.accent },
  text: { fontFamily: sans, color: color.text, fontSize: 14, lineHeight: 20 },
  title: { fontSize: 22, lineHeight: 30, fontWeight: '600', letterSpacing: -0.3 },
  hint: { color: color.muted, fontSize: 13, maxWidth: 640 },
  card: { backgroundColor: color.card, borderRadius: radius.l, padding: 18, gap: space.m, marginBottom: space.m },
  button: { borderRadius: 18, height: 36, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  primary: { backgroundColor: color.accent },
  ghost: { backgroundColor: color.tile },
  danger: { backgroundColor: color.tile },
  buttonText: { color: color.onAccent, fontWeight: '600', fontSize: 13 },
  input: {
    fontFamily: sans, fontSize: 14, color: color.text, borderWidth: 0, borderRadius: 18, height: 36, paddingHorizontal: 15,
    backgroundColor: color.tile, flexGrow: 1, minWidth: 0,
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
