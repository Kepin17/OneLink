// App oneLink di HP: cocokkan kode, izin notifikasi, panduan sambung.
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, NativeModules, PermissionsAndroid, Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import theme from '../shared/theme';

const { OneLink } = NativeModules;
const { color, space, radius, motion } = theme;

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

function Rise({ delay, distance = 24, style, children }) {
  const v = useEntrance(delay);
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

/** Tombol yang mengecil halus saat disentuh. */
function Button({ title, onPress, ghost }) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (v) => Animated.spring(scale, { toValue: v, ...motion.spring, useNativeDriver: true }).start();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} onPressIn={() => to(0.95)} onPressOut={() => to(1)}>
      <Animated.View style={[s.button, ghost && s.ghost, { transform: [{ scale }] }]}>
        <Text style={[s.buttonText, ghost && { color: color.sumi }]}>{title}</Text>
      </Animated.View>
    </Pressable>
  );
}

/** Enso: lingkaran dengan satu celah, seperti sapuan kuas. */
const Enso = ({ active }) => (
  <View style={[s.enso, { borderColor: active ? color.torii : color.line, borderTopColor: 'transparent' }]} />
);

const CLIP_RESULT = {
  sent: 'Terkirim. Clipboard komputer sudah berisi teks ini.',
  empty: 'Clipboard HP kosong.',
  not_paired: 'Cocokkan dulu dengan komputer.',
  unreachable: 'Komputer tidak terjangkau. Pastikan oneLink terbuka di komputer dan HP tersambung.',
  rejected: 'Komputer menolak. Coba cocokkan ulang.',
};

export default function App() {
  const [state, setState] = useState({ code: null, paired: false, notifications: false, sms: false, ringing: false });
  const [answered, setAnswered] = useState(null);
  const [clipMsg, setClipMsg] = useState(null);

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

  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      <SafeAreaView style={s.screen}>
        <ScrollView contentContainerStyle={s.content}>
          <Rise>
            <Text style={s.kanji}>接続</Text>
            <Text style={s.title}>oneLink</Text>
          </Rise>

          {state.ringing && (
            <View style={[s.card, { borderColor: color.torii }]}>
              <Text style={s.bold}>HP sedang dicari dari komputer</Text>
              <Button title="Hentikan bunyi" onPress={() => OneLink.stopRing()} />
            </View>
          )}

          <Rise delay={60} style={[s.card, s.row]}>
            <Enso active={state.paired} />
            <View style={s.flex}>
              <Text style={s.bold}>{state.paired ? 'Komputer tepercaya' : 'Belum dipasangkan'}</Text>
              <Text style={s.hint}>{state.paired ? 'Sambungkan lewat kabel atau WiFi.' : 'Buka oneLink di komputer lalu tekan Cocokkan kode.'}</Text>
            </View>
          </Rise>

          <Rise delay={120} style={s.card}>
            <Text style={s.bold}>Cara menyambung</Text>
            {/* Panduan menyesuaikan status USB debugging yang sebenarnya */}
            {state.usbDebug ? (
              <Text style={s.hint}>USB debugging sudah aktif. Colok kabel ke komputer, atau pakai Proses debug nirkabel untuk WiFi.</Text>
            ) : (
              <>
                <Text style={s.hint}>1. Aktifkan Opsi Pengembang (ketuk Nomor Versi tujuh kali).</Text>
                <Text style={s.hint}>2. Nyalakan USB debugging, atau Proses debug nirkabel untuk WiFi.</Text>
              </>
            )}
            <Button ghost title="Buka Opsi Pengembang" onPress={() => OneLink.openSettings('developer')} />
          </Rise>

          <Rise delay={180} style={s.card}>
            <Text style={s.bold}>Notifikasi ke komputer</Text>
            <Text style={s.hint}>{state.notifications ? 'Izin sudah aktif.' : 'Beri akses notifikasi agar tampil di komputer.'}</Text>
            <Button ghost title="Atur akses notifikasi" onPress={() => OneLink.openSettings('notifications')} />
          </Rise>

          {state.paired && (
            <Rise delay={210} style={s.card}>
              <Text style={s.bold}>SMS di komputer</Text>
              <Text style={s.hint}>{state.sms ? 'Izin sudah aktif. SMS bisa dibaca dan dikirim dari komputer.' : 'Izinkan oneLink membaca dan mengirim SMS. Nama kontak dipakai untuk menampilkan pengirim.'}</Text>
              {!state.sms && <Button ghost title="Izinkan SMS" onPress={allowSms} />}
            </Rise>
          )}

          {state.paired && (
            <Rise delay={240} style={s.card}>
              <Text style={s.bold}>Clipboard ke komputer</Text>
              <Text style={s.hint}>Salin teks di app mana saja, lalu buka oneLink dan tekan tombol ini.</Text>
              <Button title="Kirim clipboard" onPress={sendClipboard} />
              {clipMsg ? <Text style={s.hint}>{clipMsg}</Text> : null}
            </Rise>
          )}

          {state.paired && <Button ghost title="Lupakan komputer" onPress={() => OneLink.forget()} />}
        </ScrollView>

        {state.code && (
          <View style={s.backdrop}>
            <Rise key={state.code} distance={320} style={s.sheet}>
              <Text style={s.title2}>Cocokkan kode</Text>
              <Text style={[s.hint, s.center]}>Pastikan kode ini sama dengan yang tampil di komputer.</Text>
              <View style={s.digits}>
                {[...state.code].map((d, i) => (
                  <Rise key={i} delay={150 + i * 55} style={s.digit}>
                    <Text style={s.digitText}>{d}</Text>
                  </Rise>
                ))}
              </View>
              {waiting ? (
                <View style={s.row}>
                  <Button ghost title="Tidak cocok" onPress={() => answer(false)} />
                  <Button title="Cocok" onPress={() => answer(true)} />
                </View>
              ) : null}
            </Rise>
          </View>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.washi },
  content: { padding: space.l, gap: space.m },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  center: { textAlign: 'center' },
  kanji: { color: color.torii, fontFamily: 'serif', letterSpacing: 4 },
  title: { fontFamily: 'serif', fontSize: 34, color: color.sumi },
  title2: { fontFamily: 'serif', fontSize: 22, color: color.sumi },
  bold: { fontWeight: '700', color: color.sumi, fontSize: 16 },
  hint: { color: color.mist, lineHeight: 21 },
  card: { backgroundColor: color.paper, borderRadius: radius.l, borderWidth: 1, borderColor: color.line, padding: space.l, gap: space.s },
  enso: { width: 44, height: 44, borderRadius: 22, borderWidth: 4, transform: [{ rotate: '30deg' }] },
  button: { backgroundColor: color.torii, borderRadius: radius.m, paddingVertical: 13, paddingHorizontal: 22, alignItems: 'center' },
  ghost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: color.line },
  buttonText: { color: color.paper, fontWeight: '700' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(31,29,27,0.35)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: color.paper, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: space.l, gap: space.m, alignItems: 'center' },
  digits: { flexDirection: 'row', gap: 8 },
  digit: { width: 44, height: 56, borderRadius: 12, backgroundColor: color.washi, alignItems: 'center', justifyContent: 'center' },
  digitText: { fontFamily: 'serif', fontSize: 28, color: color.sumi },
});
