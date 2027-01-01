// Jam Wear OS di app HP: halaman Jam, gambar jam menurut bentuknya, dan lembar pencocokan kode.
// Sambungan dan perintahnya di WatchHub.kt. Gambar jamnya umum dan buatan sendiri, dari kotak dan lingkaran biasa.
// Berkas ini dan App.jsx saling mengimpor. Itu aman karena bagian dari App.jsx baru dipakai saat menggambar.
import { useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, NativeModules, PermissionsAndroid, Platform, ScrollView, Text, View } from 'react-native';
import { Act, Badge, Button, Card, HeadBtn, Icon, Rise, Row, Switch, useUi } from './App';
import { tr } from './words';

const { OneLink } = NativeModules;

/** Keadaan jam, dibaca berkala selama dipakai. */
export function useWatch(every = 1000) {
  const [w, setW] = useState({});
  useEffect(() => {
    let on = true;
    const read = () => OneLink.getWatch?.().then((j) => on && setW(JSON.parse(j))).catch(() => {});
    read();
    const id = setInterval(read, every);
    return () => { on = false; clearInterval(id); };
  }, [every]);
  return w;
}

/**
 * Gambar jam dari View biasa. shape: tangguh | dua | tiga | crown | kotak (WatchShape di WatchRules.kt).
 * Ukurannya sama dengan rancangan: badan jam sekitar 92, seluruhnya setinggi 144.
 */
export function WatchArt({ shape = 'dua', on, scale = 1 }) {
  const { c } = useUi();
  const box = (x, y, w, h, r, more) => ({ position: 'absolute', left: 60 + x, top: 72 + y, width: w, height: h, borderRadius: r, ...more });
  const line = { borderWidth: 3, borderColor: c.object, backgroundColor: c.card };
  const square = shape === 'kotak';
  const strap = { crown: 42, dua: 46, tiga: 46, tangguh: 58, kotak: 48 }[shape] ?? 46;
  const edge = square ? 38 : 34;
  const keys = { crown: [[0, 8, 17]], dua: [[-27, 7, 15], [27, 7, 15]], tiga: [[0, 9, 17], [-38, 6, 12], [38, 6, 12]], tangguh: [[0, 8, 20], [-34, 7, 16], [34, 7, 16]], kotak: [[0, 7, 17]] }[shape] ?? [];
  const far = square ? 36 : shape === 'tangguh' ? 46 : 41;
  const body = square ? null : far;
  const face = shape === 'tangguh' ? 31 : 33;
  const wide = square ? 28 : face;
  return (
    <View style={{ width: 120 * scale, height: 144 * scale, alignItems: 'center', justifyContent: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ width: 120, height: 144, transform: [{ scale }] }}>
        <View style={box(-strap / 2, -72, strap, 72 - edge, 9, line)} />
        <View style={box(-strap / 2, edge, strap, 72 - edge, 9, line)} />
        {keys.map(([turn, w, h]) => (
          // Tombol di tepi: batang selebar jam yang diputar, hanya ujung kanannya yang berwarna
          <View key={turn} style={box(-far - w, -h / 2, 2 * (far + w), h, 0, { transform: [{ rotate: `${turn}deg` }], alignItems: 'flex-end' })}>
            <View style={{ width: w + 3, height: h, borderRadius: 3, backgroundColor: c.object }} />
          </View>
        ))}
        {square ? <View style={box(-37.5, -44.5, 75, 89, 22, line)} /> : <View style={box(-body - 1.5, -body - 1.5, 2 * body + 3, 2 * body + 3, body + 2, line)} />}
        {shape === 'tangguh' ? Array.from({ length: 24 }, (_, i) => (
          <View key={i} style={box(-41, -1.2, 82, 2.4, 0, { transform: [{ rotate: `${i * 15}deg` }], alignItems: 'flex-end' })}>
            <View style={{ width: i % 6 ? 4 : 6, height: 2.4, borderRadius: 1.2, backgroundColor: c.object }} />
          </View>
        )) : null}
        {square ? <View style={box(-28, -35, 56, 70, 14, { backgroundColor: c.accent, opacity: on ? 0.22 : 0.08 })} />
          : <View style={box(-face, -face, 2 * face, 2 * face, face, { backgroundColor: c.accent, opacity: on ? 0.22 : 0.08 })} />}
        <View style={box(-wide * 0.45, -9, wide * 0.5, 6, 3, { backgroundColor: on ? c.accent : c.object, opacity: on ? 1 : 0.35 })} />
        <View style={box(-wide * 0.45, 4, wide * 0.9, 6, 3, { backgroundColor: c.object, opacity: 0.35 })} />
      </View>
    </View>
  );
}

/** HP, jalurnya, dan jam. */
function LinkArt({ shape, on }) {
  const { c, s } = useUi();
  const dots = [0, 1, 2, 3].map((i) => <View key={i} style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: c.object, opacity: on ? 1 : 0.4 }} />);
  return (
    <View style={s.art} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[s.artPhone, { borderColor: c.object, backgroundColor: c.card }]}>
        <View style={{ width: 14, height: 3, borderRadius: 2, backgroundColor: c.object, opacity: 0.35, alignSelf: 'center' }} />
        <View style={s.artScreen}>{on ? <View style={{ height: '74%', backgroundColor: c.accent }} /> : null}</View>
      </View>
      <View style={s.artDots}>{dots}</View>
      <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.accent : c.object }}>
        <Icon name={on ? 'link' : 'close'} size={15} tint="#FFFFFF" />
      </View>
      <View style={s.artDots}>{dots}</View>
      <WatchArt shape={shape} on={on} scale={0.86} />
    </View>
  );
}

const P = PermissionsAndroid.PERMISSIONS;
const ago = (at) => { const m = Math.floor((Date.now() - at) / 60_000); return m < 1 ? tr('baru saja') : m < 60 ? tr('%s menit lalu', m) : m < 1440 ? tr('%s jam lalu', Math.floor(m / 60)) : tr('%s hari lalu', Math.floor(m / 1440)); };

/** Halaman Jam: keadaan sambungan, yang bisa dilakukan, izin, dan pengingat HP tertinggal. */
export function WatchPage({ onClose, link }) {
  const { s, c } = useUi();
  const w = useWatch();
  const [allowed, setAllowed] = useState({});
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => back.remove();
  }, [onClose]);
  const check = async () => setAllowed({ camera: await PermissionsAndroid.check(P.CAMERA), mic: await PermissionsAndroid.check(P.RECORD_AUDIO), post: Platform.Version < 33 || await PermissionsAndroid.check(P.POST_NOTIFICATIONS) });
  useEffect(() => { check(); }, []);
  const allow = async (perm) => { await PermissionsAndroid.request(perm); check(); };
  const forget = () => Alert.alert(tr('Lupakan jam ini?'), tr('Untuk menyambung lagi, kodenya perlu dicocokkan dari awal.'), [{ text: tr('Batal'), style: 'cancel' }, { text: tr('Lupakan'), style: 'destructive', onPress: () => OneLink.watchForget() }]);
  const text = w.paused ? tr('Diputuskan dari jam. Sambungkan lagi dari jam.')
    : w.connected ? w.battery >= 0 ? tr('Tersambung, baterai %s%', w.battery) : tr('Tersambung') : w.seen ? tr('Tidak terjangkau, terakhir %s', ago(w.seen)) : tr('Tidak terjangkau');
  const perms = [['camera', 'camera', 'Kamera', 'Untuk foto dan video dari jam', P.CAMERA], ['mic', 'mic', 'Mikrofon', 'Supaya video dari jam bersuara', P.RECORD_AUDIO], ['post', 'bell', 'Notifikasi', 'Untuk membuka kamera dan mencocokkan jam', P.POST_NOTIFICATIONS]];
  return (
    <View style={[s.flex, { paddingHorizontal: 16, paddingTop: 10 }]}>
      <View style={[s.pageHead, { flexDirection: 'row', alignItems: 'center', gap: 6 }]}><HeadBtn icon="back" label={tr('Kembali')} onPress={onClose} /><Text style={s.pageTitle}>{tr('Jam')}</Text></View>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        <Rise style={s.hero}>
          <LinkArt shape={w.shape} on={w.connected} />
          <Text style={[s.heroTitle, s.center]}>{w.paired ? w.name : tr('Hubungkan jam')}</Text>
          <Text style={[s.hint, s.center]}>{w.paired ? text : tr('Samsung Galaxy Watch, Google Pixel Watch, Xiaomi Watch, dan jam lain dengan Wear OS.')}</Text>
        </Rise>
        {w.error && !w.paired ? <Text style={[s.hintSmall, s.center, { color: c.bad }]}>{w.error}</Text> : null}
        {w.paired ? (
          <>
            <Rise delay={40}>
              <Card style={s.list}>
                <Row first icon="camera" title={tr('Kamera dari jam')} hint={tr('Buka Kamera di jam, ketuk notifikasi di HP ini, lalu taruh HP dan potret dari jam.')} />
                <Row icon="play" title={tr('Presentasi dari jam')} hint={link === 'connected' ? tr('Slide dan laser lewat HP ini ke laptop.') : tr('Butuh laptop yang tersambung ke HP ini.')} />
                <Row icon="bell" title={tr('Cari HP dari jam')} hint={tr('Berbunyi 30 detik, juga saat senyap.')} />
              </Card>
            </Rise>
            <Rise delay={70}>
              <Card style={s.list}>
                <Row first icon="phone" title={tr('Ingatkan kalau HP tertinggal')} hint={tr('Jam bergetar saat sambungannya putus. Diam saat HP sedang dicas.')}
                  right={<Switch label={tr('Ingatkan kalau HP tertinggal')} value={w.awayOn} onChange={(v) => OneLink.watchAway(v, w.nearLaptop)} />} />
                <Row icon="monitor" title={tr('Diam di dekat laptop')} hint={tr('Tidak bergetar kalau HP terakhir tersambung ke laptop.')}
                  right={<Switch label={tr('Diam di dekat laptop')} value={w.nearLaptop} disabled={!w.awayOn} onChange={(v) => OneLink.watchAway(w.awayOn, v)} />} />
              </Card>
            </Rise>
            <Rise delay={100}>
              <Card style={s.list}>
                <View style={[s.listNote, s.head]}><Text style={s.headTitle}>{tr('Izin')}</Text><Text style={s.hintSmall}>{tr('%s dari %s aktif', perms.filter(([k]) => allowed[k]).length, perms.length)}</Text></View>
                {perms.map(([k, icon, title, hint, perm], i) => <Row key={k} first={i === 0} icon={icon} title={tr(title)} hint={allowed[k] ? null : tr(hint)} right={allowed[k] ? <Icon name="check" size={18} tint={c.good} /> : <Act title={tr('Izinkan')} onPress={() => allow(perm)} />} />)}
              </Card>
            </Rise>
            <Button kind="danger" title={tr('Lupakan jam')} onPress={forget} />
          </>
        ) : (
          <Rise delay={40}>
            <Card style={s.list}>
              {['Sambungkan jam ke HP ini lewat app bawaannya, misalnya Galaxy Wearable.', 'Pasang Olyzano Link di jam, buka, lalu tekan Mulai.', 'Cocokkan kode yang tampil di jam dan HP.'].map((t, i) => (
                <View key={t} style={[s.row, i > 0 && s.rowRule]}><View style={s.step}><Text style={s.stepText}>{i + 1}</Text></View><Text style={[s.note, s.flex]}>{tr(t)}</Text></View>
              ))}
            </Card>
          </Rise>
        )}
      </ScrollView>
    </View>
  );
}

/** Lembar kode saat jam ingin tersambung. Dipasang di App, jadi muncul di halaman mana pun. */
export function WatchSheet() {
  const { s } = useUi();
  const w = useWatch(1200);
  const [said, setSaid] = useState(null);
  const code = useRef(null);
  if (code.current !== w.code) { code.current = w.code; if (said !== null) setSaid(null); }
  if (!w.code || said === false) return null;
  const answer = (yes) => { setSaid(yes); OneLink.watchAnswer(yes); };
  return (
    <View style={s.backdrop}>
      <Rise key={w.code} distance={320} style={s.codeSheet}>
        <Badge name="watch" size={54} />
        <Text style={[s.heroTitle, s.center]}>{tr('Sama dengan angka\ndi %s?', w.asking || tr('jam'))}</Text>
        <View style={s.digits}>
          {[...w.code].map((d, i) => <View key={i} style={[s.digit, i === 3 && { marginLeft: 10 }]}><Text style={s.digitText}>{d}</Text></View>)}
        </View>
        <Text style={[s.hintSmall, s.center]}>{tr('Berlaku %s', `${Math.floor(w.left / 60)}:${String(w.left % 60).padStart(2, '0')}`)}</Text>
        {said === null ? (
          <View style={s.codeActions}>
            <View style={s.flex}><Button kind="ghost" title={tr('Tidak cocok')} onPress={() => answer(false)} /></View>
            <View style={s.flex}><Button title={tr('Cocok')} onPress={() => answer(true)} /></View>
          </View>
        ) : <Text style={s.note}>{tr('Tekan Cocok di jam juga.')}</Text>}
      </Rise>
    </View>
  );
}

/** Baris Jam di halaman Atur. */
export function WatchRow({ onPress }) {
  const w = useWatch(3000);
  return <Row first icon="watch" title={w.paired ? w.name : tr('Jam Wear OS')} hint={!w.paired ? tr('Kamera, presentasi, dan Cari HP dari pergelangan tangan.') : w.paused ? tr('Diputuskan') : w.connected ? tr('Tersambung') : tr('Tidak terjangkau')} onPress={onPress} />;
}
