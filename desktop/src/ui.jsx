// Komponen dasar bertema washi.
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import theme from '../../shared/theme.js';

export const { color, space, radius, motion } = theme;
export const serif = '"Shippori Mincho", serif';
export const sans = '"Zen Kaku Gothic New", sans-serif';

const smooth = {
  transitionProperty: 'transform, opacity',
  transitionDuration: `${motion.duration}ms`,
  transitionTimingFunction: motion.ease,
};

export const T = ({ style, ...p }) => <Text style={[s.text, style]} {...p} />;

export const Title = ({ kanji, children, hint }) => (
  <View style={{ marginBottom: space.l }}>
    <T style={s.kanji}>{kanji}</T>
    <T style={s.title}>{children}</T>
    {hint ? <T style={s.hint}>{hint}</T> : null}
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

export const Input = (p) => <TextInput placeholderTextColor={color.mist} style={s.input} {...p} />;

/** Enso: lingkaran kuas sebagai penanda status. */
export const Enso = ({ active, size = 44 }) => (
  <svg key={String(active)} className="enso" width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
    <circle cx="20" cy="20" r="16" fill="none" pathLength="100" strokeWidth="3.5" strokeLinecap="round"
      stroke={active ? color.torii : color.line} strokeDashoffset="0" transform="rotate(-70 20 20)"
      style={{ strokeDasharray: '90 100' }} />
  </svg>
);

const s = StyleSheet.create({
  text: { fontFamily: sans, color: color.sumi, fontSize: 14, lineHeight: 21 },
  kanji: { color: color.torii, fontFamily: serif, fontSize: 13, letterSpacing: 4 },
  title: { fontFamily: serif, fontSize: 30, lineHeight: 42 },
  hint: { color: color.mist, maxWidth: 520 },
  card: {
    backgroundColor: color.paper,
    borderRadius: radius.l,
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
  buttonText: { color: color.paper, fontWeight: '700' },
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
