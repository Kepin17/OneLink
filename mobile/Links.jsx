// Tautan berbagi di HP: panel pembuatnya, daftar, dan rincian satu tautan.
// Pengiriman dan enkripsinya di Links.kt dan ShareLinks.kt. Kode QR dihitung di shared/qr.js, jadi tautannya tidak dikirim ke layanan lain.
// Berkas ini dan App.jsx saling mengimpor. Itu aman karena bagian dari App.jsx baru dipakai saat menggambar.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, Image, KeyboardAvoidingView, Linking, Modal, NativeModules, PixelRatio, PermissionsAndroid, Platform, Pressable, ScrollView, Share, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { linkAbout, linkLeft, linkRows } from '../shared/cloud';
import { qr } from '../shared/qr';
import { Act, Badge, Button, Card, FilePic, HeadBtn, Icon, Rise, Row, Ui, fmtSize, useTheme, useUi } from './App';

const { OneLink } = NativeModules;
const TIMES = [[1, '1 jam'], [24, '1 hari'], [168, '7 hari'], [720, '30 hari']];
const title = (names) => (names.length > 1 ? `${names[0]} dan ${names.length - 1} lagi` : names[0] ?? 'File');
const pad2 = (n) => String(n).padStart(2, '0');

/** "sampai besok, 21.00" atau "sampai 3 Jan, 21.00". */
export function until(at, now = Date.now()) {
  const d = new Date(at);
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000);
  return `${days === 0 ? 'hari ini' : days === 1 ? 'besok' : d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}, ${pad2(d.getHours())}.${pad2(d.getMinutes())}`;
}

/** Kode QR dari kotak biasa. Kotak gelap yang berjajar disatukan supaya tampilannya ringan. Latarnya selalu putih agar terbaca kamera. */
function Code({ text }) {
  const { runs, cell, side } = useMemo(() => {
    const m = qr(text);
    if (!m) return {};
    const cell = PixelRatio.roundToNearestPixel(176 / m.length); // eslint-disable-line no-shadow
    const runs = []; // eslint-disable-line no-shadow
    m.forEach((row, y) => { for (let x = 0; x < row.length; x++) if (row[x]) { const from = x; while (row[x + 1]) x++; runs.push([from, y, x - from + 1]); } });
    return { runs, cell, side: cell * m.length };
  }, [text]);
  if (!runs) return null; // domain yang sangat panjang tidak muat
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="Kode QR tautan" style={{ backgroundColor: '#FFFFFF', borderRadius: 16, padding: cell * 4 }}>
      <View style={{ width: side, height: side }}>
        {runs.map(([x, y, w]) => <View key={`${x} ${y}`} style={{ position: 'absolute', left: x * cell, top: y * cell, width: w * cell, height: cell, backgroundColor: '#000000' }} />)}
      </View>
    </View>
  );
}

const Chip = ({ icon, children }) => {
  const { s, c } = useUi();
  return <View style={[s.chip, { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, paddingVertical: 4 }]}>{icon ? <Icon name={icon} size={13} tint={c.muted} /> : null}<Text style={[s.hintSmall, { color: c.text }]}>{children}</Text></View>;
};

const Bar = ({ share, tint }) => {
  const { s, c } = useUi();
  return <View style={[s.meter, { marginTop: 0 }]}><View style={[s.meterFill, { width: `${Math.max(1, share * 100)}%`, backgroundColor: tint ?? c.accent }]} /></View>;
};

/** Petak pilihan besar. Biru muda selama menyala. */
function Option({ icon, name, value, on, onPress, role = 'switch' }) {
  const { s, c } = useUi();
  return (
    <Pressable onPress={onPress} accessibilityRole={role} accessibilityState={role === 'switch' ? { checked: on } : undefined} accessibilityLabel={`${name}, ${value}`}
      style={({ pressed }) => [s.linkTile, s.flex, on && { backgroundColor: c.wash }, pressed && { opacity: 0.7 }]}>
      <Icon name={icon} size={21} tint={on ? c.link : c.muted} />
      <View><Text style={s.rowTitle}>{name}</Text><Text style={[s.hintSmall, on && { color: c.link }]}>{value}</Text></View>
    </Pressable>
  );
}

/** Gambar kecil dua atau tiga file pertama, bertumpuk. */
function Stack({ files }) {
  const { s, c } = useUi();
  return (
    <View style={{ width: 46 + Math.min(2, files.length - 1) * 9, height: 46 }}>
      {files.slice(0, 3).map((f, i) => (
        <View key={i} style={{ position: 'absolute', left: i * 9, zIndex: 3 - i, borderRadius: 12, backgroundColor: c.card, borderWidth: 2, borderColor: c.card }}>
          <FilePic file={f} thumb={f.thumb} size={23} style={[s.filePic, { backgroundColor: c.wash }]} />
        </View>
      ))}
    </View>
  );
}

/**
 * Isi dan aksi panel Buat tautan. Satu panel yang isinya berganti: pilihan, kata sandi, kemajuan, lalu tautannya.
 * files: [{ id atau uri, name, size, at, thumb }]. Tanpa files, yang tampil pengiriman yang sedang berjalan.
 */
function useLinkSheet({ files, onClose }) {
  const { s, c } = useUi();
  const [hours, setHours] = useState(24);
  const [once, setOnce] = useState(false);
  const [password, setPassword] = useState('');
  const [draft, setDraft] = useState(null); // kata sandi yang sedang diketik
  const [seen, setSeen] = useState(false);
  const [job, setJob] = useState(files ? {} : { busy: true });
  const [msg, setMsg] = useState(null);
  const [started, setStarted] = useState(!files);
  const total = files?.reduce((a, f) => a + Math.max(0, f.size), 0) ?? 0;
  const problem = !files ? null : !files.length ? 'Tidak ada file yang bisa dibagikan.' : files.length > 200 ? 'Paling banyak 200 file dalam satu tautan.' : total > 1e9 ? 'Isi satu tautan paling besar 1 GB (sekitar 953 MB).' : null;

  useEffect(() => {
    if (!started) return undefined;
    const read = () => OneLink.linkJob().then((j) => setJob(JSON.parse(j))).catch(() => {});
    read();
    const id = setInterval(read, 500);
    return () => clearInterval(id);
  }, [started]);
  // Pilihannya tetap ada setelah gagal, jadi tinggal ditekan lagi
  useEffect(() => { if (started && job.problem && files) { setMsg(job.stopped ? null : job.problem); setStarted(false); setJob({}); OneLink.linkSeen(); } }, [started, job.problem]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => { if (job.url || job.problem) OneLink.linkSeen(); onClose(Boolean(job.url)); };
  const back = () => (draft === null ? close() : setDraft(null));
  const make = async () => {
    setMsg(null);
    // Kabar setelah panel ditutup butuh izin notifikasi. Ditolak pun tautannya tetap dibuat
    if (Platform.Version >= 33) await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS).catch(() => {});
    setJob({ busy: true });
    const why = await OneLink.linkMake(JSON.stringify({ files: files.map(({ id, uri, name, size, at }) => ({ id, uri, name, size, at })), hours, once, password }));
    if (why) { setJob({}); setMsg(why); } else setStarted(true);
  };
  const send = (url) => Linking.openURL(url).catch(() => setMsg('App itu tidak ada di HP ini. Tekan Lainnya.'));

  let body;
  if (job.url) {
    const text = encodeURIComponent(job.url);
    body = (
      <>
        <View style={[s.hero, { backgroundColor: c.wash, gap: 12, padding: 18 }]}>
          <Code text={job.url} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}><Icon name="check" size={19} tint={c.link} /><Text accessibilityLiveRegion="polite" style={s.headTitle}>Tautan tersalin</Text></View>
          <Text style={[s.hintSmall, s.center]} numberOfLines={1} ellipsizeMode="middle">{job.url.replace('https://', '')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 }}>
            <Chip icon="clock">{linkLeft({ made: 0, expires: job.expires + 30 }).text.replace('Berakhir ', '').replace(' lagi', '')}</Chip>
            {job.password ? <Chip icon="lock">Kata sandi</Chip> : null}
            {job.once ? <Chip icon="download">Sekali unduh</Chip> : null}
          </View>
        </View>
        <View style={{ flexDirection: 'row' }}>
          {[['chat', 'WhatsApp', () => send(`whatsapp://send?text=${text}`)], ['mail', 'Email', () => send(`mailto:?subject=${encodeURIComponent(job.name ?? '')}&body=${text}`)],
            ['copy', 'Salin', () => { OneLink.linkCopy(job.url); setMsg('Tersalin'); }], ['more', 'Lainnya', () => Share.share({ message: job.url }).catch(() => {})]].map(([icon, label, onPress]) => (
              <Pressable key={label} onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.flex, { alignItems: 'center', gap: 6 }, pressed && { opacity: 0.6 }]}>
                <Badge name={icon} size={50} /><Text style={s.hintSmall}>{label}</Text>
              </Pressable>
          ))}
        </View>
        {msg || job.password ? <Text accessibilityLiveRegion="polite" style={[s.hintSmall, s.center]}>{msg ?? 'Kirim kata sandinya terpisah dari tautan ini.'}</Text> : null}
        <Button title="Selesai" onPress={close} />
      </>
    );
  } else if (draft !== null) {
    const short = draft.length < 6;
    body = (
      <>
        <Text style={s.heroTitle}>Kata sandi</Text>
        <View style={[s.linkInput, { flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
          <TextInput value={draft} onChangeText={setDraft} secureTextEntry={!seen} autoFocus autoCapitalize="none" autoCorrect={false} autoComplete="off" placeholder="Paling sedikit 6 huruf" placeholderTextColor={c.muted}
            accessibilityLabel="Kata sandi tautan" returnKeyType="done" onSubmitEditing={() => { if (!short) { setPassword(draft); setDraft(null); } }} style={[s.searchInput, { fontSize: 16 }]} />
          <Act title={seen ? 'Sembunyikan' : 'Lihat'} onPress={() => setSeen(!seen)} />
        </View>
        <Text style={s.hintSmall}>Penerima memasukkannya sebelum bisa melihat isinya. Kata sandi ini tidak disimpan, jadi catat atau kirim sekarang.</Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={s.flex}><Button kind="ghost" title={password ? 'Hapus kata sandi' : 'Batal'} onPress={() => { setPassword(''); setDraft(null); }} /></View>
          <View style={[s.flex, short && { opacity: 0.4 }]}><Button title="Pakai" onPress={() => { if (!short) { setPassword(draft); setDraft(null); } }} /></View>
        </View>
      </>
    );
  } else {
    const share = Math.round((job.share ?? 0) * 100);
    body = (
      <>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          {files?.length ? <Stack files={files} /> : <Badge name="link" size={46} />}
          <View style={s.flex}>
            <Text style={s.headTitle} numberOfLines={2}>{files ? title(files.map((f) => f.name.split('/').pop())) : `${job.name ?? 'Tautan'}${job.count > 1 ? ` dan ${job.count - 1} lagi` : ''}`}</Text>
            {files ? <Text style={s.hintSmall}>{files.length} file{total ? `, ${fmtSize(total)}` : ''}</Text> : null}
          </View>
        </View>
        {job.busy || job.problem ? null : (
          <>
            <View style={[s.linkTile, { backgroundColor: c.wash }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                <Icon name="clock" size={21} tint={c.link} /><Text style={[s.rowTitle, s.flex]}>Berlaku</Text><Text style={[s.hintSmall, { color: c.link }]}>sampai {until(Date.now() + hours * 3_600_000)}</Text>
              </View>
              <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 4, borderRadius: 19, padding: 3, backgroundColor: c.tile }}>
                {TIMES.map(([h, label]) => (
                  <Pressable key={h} onPress={() => setHours(h)} accessibilityRole="radio" accessibilityState={{ checked: h === hours }} style={[s.flex, { height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' }, h === hours && { backgroundColor: c.accent }]}>
                    <Text style={[s.chipText, h === hours && { color: c.onAccent, fontWeight: '600' }]}>{label}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Option icon="download" name="Sekali unduh" value={once ? 'Menyala' : 'Mati'} on={once} onPress={() => setOnce(!once)} />
              <Option icon="lock" name="Kata sandi" value={password ? 'Menyala, ubah' : 'Mati'} on={Boolean(password)} role="button" onPress={() => setDraft(password)} />
            </View>
          </>
        )}
        {problem || msg || job.problem ? <Text accessibilityLiveRegion="polite" style={[s.hint, { color: c.bad }]}>{problem ?? msg ?? job.problem}</Text> : null}
        {job.busy ? (
          <>
            <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: share }} style={s.linkGo}>
              <View style={[s.linkGone, { width: `${share}%` }]} />
              <Text style={[s.buttonText, { color: c.text }]}>{share ? `Mengunggah ${share}%` : 'Menyiapkan…'}</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Text style={[s.hintSmall, s.flex]}>Panel ini boleh ditutup. Kabarnya masuk lewat notifikasi.</Text>
              <Act title="Batalkan" onPress={() => OneLink.linkCancel()} />
            </View>
          </>
        ) : job.problem ? <Button title="Tutup" onPress={close} /> : <View style={problem && { opacity: 0.4 }}><Button title="Buat tautan" onPress={() => { if (!problem) make(); }} /></View>}
      </>
    );
  }
  return { body, close, back };
}

/** Panelnya sebagai lembar bawah. over: di atas app lain, jadi tidak memakai Modal. */
export function LinkPanel({ files, onClose, over }) {
  const { s } = useUi();
  const { body, close, back } = useLinkSheet({ files, onClose });
  useEffect(() => {
    if (!over) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => sub.remove();
  });
  const sheet = (
    <>
      <Pressable style={s.veil} onPress={close} accessibilityLabel="Tutup" />
      <KeyboardAvoidingView behavior="padding" style={s.flex} pointerEvents="box-none">
        <SafeAreaView edges={['bottom']} style={s.sheetWrap} pointerEvents="box-none">
          <Rise distance={240} style={[s.codeSheet, { alignItems: 'stretch', padding: 18, gap: 14, maxHeight: '94%' }]}>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14 }} showsVerticalScrollIndicator={false}>{body}</ScrollView>
          </Rise>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </>
  );
  return over ? sheet : <Modal transparent statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={back}>{sheet}</Modal>;
}

/** Isi LinkActivity: panel dari menu Bagikan di app lain, tanpa membuka oneLink. */
export function ShareScreen() {
  const ui = useTheme();
  const [files, setFiles] = useState(null);
  useEffect(() => { OneLink.linkFiles().then((j) => setFiles(withPictures(JSON.parse(j)))).catch(() => setFiles([])); }, []);
  return (
    <SafeAreaProvider style={{ backgroundColor: 'transparent' }}>
      <Ui.Provider value={ui}>{files ? <LinkPanel over files={files} onClose={() => OneLink.linkClose()} /> : null}</Ui.Provider>
    </SafeAreaProvider>
  );
}
/** Foto dari HP memakai gambarnya sendiri sebagai gambar kecil. */
const withPictures = (files) => files.map((f) => ({ ...f, thumb: f.picture ? f.uri : undefined }));

// ---------- Daftar ----------

function LinkCard({ row, onOpen }) {
  const { s, c } = useUi();
  const [copied, setCopied] = useState(false);
  const left = linkLeft(row);
  const late = left.share < 0.15;
  const copy = () => { OneLink.linkCopy(row.url); setCopied(true); setTimeout(() => setCopied(false), 1800); };
  return (
    <Card style={row.ended ? { opacity: 0.55, padding: 0 } : { padding: 0 }}>
      <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${title(row.files.map((f) => f.name))}, ${row.ended || left.text}`} style={({ pressed }) => [{ padding: 16, gap: 11 }, pressed && { opacity: 0.6 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 13 }}>
          <FilePic file={row.files[0]} size={23} style={[s.filePic, { backgroundColor: c.wash }]} />
          <View style={s.flex}>
            <Text style={s.rowTitle} numberOfLines={1}>{title(row.files.map((f) => f.name.split('/').pop()))}</Text>
            <Text style={s.hintSmall} numberOfLines={1}>{linkAbout(row)}{row.password ? ', kata sandi' : ''}{row.once ? ', sekali unduh' : ''}</Text>
          </View>
          {row.ended ? null : (
            <Pressable onPress={copy} accessibilityRole="button" accessibilityLabel={copied ? 'Tersalin' : 'Salin tautan'} hitSlop={6} style={({ pressed }) => [s.headBtn, { backgroundColor: c.tile }, pressed && { opacity: 0.5 }]}><Icon name={copied ? 'check' : 'copy'} size={19} tint={c.link} /></Pressable>
          )}
        </View>
        {row.ended ? <Text style={s.hintSmall}>{row.ended}</Text> : <><Bar share={left.share} tint={late ? c.caution : c.accent} /><Text style={[s.hintSmall, late && { color: c.caution }]}>{left.text}</Text></>}
      </Pressable>
    </Card>
  );
}

function Detail({ row, onChange, busy, msg }) {
  const { s, c } = useUi();
  const [longer, setLonger] = useState(false);
  const left = linkLeft(row);
  const late = left.share < 0.15;
  const off = () => Alert.alert('Matikan tautan ini?', 'Tidak ada yang bisa membukanya lagi, dan salinannya dihapus dari server. File aslimu tetap ada.', [{ text: 'Batal', style: 'cancel' }, { text: 'Matikan', style: 'destructive', onPress: () => onChange(0) }]);
  return (
    <>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={s.flex}>
            <Text style={s.headTitle}>{row.ended || `${left.text.replace('Berakhir ', '').replace(' lagi', '')} tersisa`}</Text>
            <Text style={s.hintSmall}>Dibuat dari {row.from === 'hp' ? 'HP' : 'laptop'}{row.ended ? '' : `, sampai ${until(row.expires * 1000)}`}</Text>
          </View>
          {row.ended ? null : <Button kind="ghost" title={longer ? 'Batal' : 'Perpanjang'} onPress={() => setLonger(!longer)} />}
        </View>
        {row.ended ? null : <Bar share={left.share} tint={late ? c.caution : c.accent} />}
        {longer && !row.ended ? (
          <View style={{ gap: 8 }}>
            <Text style={s.hintSmall}>Berlaku lagi mulai sekarang selama</Text>
            <View style={s.presets}>{TIMES.map(([h, label]) => <Pressable key={h} onPress={() => { if (!busy) { setLonger(false); onChange(h); } }} accessibilityRole="button" style={({ pressed }) => [s.chip, pressed && { opacity: 0.6 }]}><Text style={s.chipText}>{label}</Text></Pressable>)}</View>
          </View>
        ) : null}
        {row.ended ? null : (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={s.flex}><Button kind="ghost" title="Salin tautan" onPress={() => { OneLink.linkCopy(row.url); onChange(null, 'Tautan tersalin'); }} /></View>
            <View style={s.flex}><Button kind="ghost" title="Kirim" onPress={() => Share.share({ message: row.url }).catch(() => {})} /></View>
          </View>
        )}
      </Card>
      {msg ? <Text accessibilityLiveRegion="polite" style={[s.hint, s.section]}>{msg}</Text> : null}
      <Text style={[s.headTitle, s.section]}>Isi</Text>
      <Card style={s.list}>
        {row.files.map((f, i) => (
          <View key={i} style={[s.fileRow, i > 0 && s.rowRule]}>
            <FilePic file={f} style={s.filePic} />
            <View style={s.flex}><Text style={s.fileName} numberOfLines={1} ellipsizeMode="middle">{f.name}</Text><Text style={s.hintSmall}>{fmtSize(f.size)}</Text></View>
            <Text style={s.hintSmall}>{f.count ? `${f.count} kali` : 'Belum diunduh'}</Text>
          </View>
        ))}
      </Card>
      <Text style={[s.headTitle, s.section]}>Perangkat</Text>
      <Card style={s.list}>
        {row.devices.length ? row.devices.map((d, i) => (
          <Row key={i} first={i === 0} icon={/Android|iPhone/.test(d.kind) ? 'phone' : 'monitor'} title={d.kind} hint={new Date(d.at * 1000).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
            right={<Text style={s.hintSmall}>{d.count ? `${d.count} kali unduh` : 'Hanya membuka'}</Text>} />
        )) : <Text style={[s.hintSmall, s.listNote]}>Belum ada yang membuka.</Text>}
      </Card>
      {row.ended ? null : <Button kind="danger" title={busy ? 'Sebentar…' : 'Matikan tautan'} onPress={() => { if (!busy) off(); }} />}
    </>
  );
}

/** Halaman Tautan di tab Cloud. direct: akses langsung ke server sudah dipasang. */
export function LinksPage({ direct, onBack, onTop }) {
  const { s } = useUi();
  const [got, setGot] = useState(null);
  const [msg, setMsg] = useState(null);
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);
  const [making, setMaking] = useState(null); // file untuk panel, atau 'jalan' untuk yang sedang dikirim
  const [job, setJob] = useState({});
  const alive = useRef(true);
  const read = async () => {
    const r = JSON.parse(await OneLink.linkList());
    if (!alive.current) return;
    if (r.problem) return setMsg(r.problem);
    setGot(r);
  };
  useEffect(() => {
    alive.current = true;
    if (!direct) return undefined;
    read().catch(() => {});
    const id = setInterval(() => read().catch(() => {}), 15_000);
    return () => { alive.current = false; clearInterval(id); };
  }, [direct]);
  useEffect(() => {
    if (making) return undefined;
    const look = () => OneLink.linkJob().then((j) => setJob(JSON.parse(j))).catch(() => {});
    look();
    const id = setInterval(look, 1000);
    return () => clearInterval(id);
  }, [making]);
  // Selesai selagi halaman ini terbuka, atau dibuka dari notifikasinya
  useEffect(() => { if (job.url || job.problem) { setMaking('jalan'); setMsg(null); read().catch(() => {}); } }, [job.url, job.problem]);
  const back = () => { if (open) { setOpen(null); setMsg(null); onTop(); } else onBack(); };
  useEffect(() => { const sub = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; }); return () => sub.remove(); });

  const rows = useMemo(() => (got ? linkRows(got.cards, got.counts) : []), [got]);
  const row = rows.find((r) => r.id === open);
  const live = rows.filter((r) => !r.ended);
  const change = async (hours, said) => {
    if (hours === null) return setMsg(said);
    setBusy(true);
    setMsg(null);
    const why = await OneLink.linkChange(row.id, hours);
    await read().catch(() => {});
    setBusy(false);
    return setMsg(why ?? (hours ? 'Masa berlakunya sudah diganti.' : 'Tautannya sudah dimatikan.'));
  };
  const pick = async () => { const r = await OneLink.linkPick(); if (r) setMaking(withPictures(JSON.parse(r))); };

  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <HeadBtn icon="back" label="Kembali" onPress={back} />
        <Text style={[s.fullTitle, s.flex]} numberOfLines={1}>{row ? title(row.files.map((f) => f.name.split('/').pop())) : 'Tautan'}</Text>
        {row || !direct ? null : <HeadBtn icon="plus" label="Buat tautan dari file di HP" onPress={pick} />}
      </View>
      {row ? <Detail row={row} onChange={change} busy={busy} msg={msg} /> : (
        <>
          {msg ? <Text style={[s.hint, s.section]}>{msg}</Text> : null}
          {rows.length ? (
            <View style={[s.hero, { flexDirection: 'row', paddingVertical: 15, paddingHorizontal: 8 }]}>
              {[[live.length, 'Aktif'], [live.reduce((a, r) => a + r.opened, 0), 'Perangkat'], [live.reduce((a, r) => a + r.count, 0), 'Unduhan']].map(([n, label]) => (
                <View key={label} style={[s.flex, { alignItems: 'center' }]}><Text style={s.statValue}>{n}</Text><Text style={s.hintSmall}>{label}</Text></View>
              ))}
            </View>
          ) : null}
          {job.busy ? <Card style={s.list}><Row first icon="send" title={`Mengunggah ${Math.round((job.share ?? 0) * 100)}%`} hint={job.name} onPress={() => setMaking('jalan')} /></Card> : null}
          {!direct ? <Card><Text style={s.note}>Pasang dulu akses cloud di halaman Cloud, saat HP tersambung ke laptop. Sesudah itu tautan bisa dibuat tanpa laptop.</Text></Card>
            : !got ? (msg ? null : <Text style={[s.hint, s.center]}>Membaca daftar…</Text>)
              : !got.ready ? <Card><Text style={s.note}>Domainnya belum siap. Di laptop buka Pengaturan Olyzano Desk, Cloud, lalu siapkan Share links sampai tertulis Ready.</Text></Card>
                : !rows.length ? <Card><Text style={s.note}>Belum ada tautan. Tahan lama file di Cloud lalu tekan Buat tautan, atau pilih Buat tautan di menu Bagikan app mana pun.</Text></Card> : null}
          {[...live, ...rows.filter((r) => r.ended)].map((r) => <LinkCard key={r.id} row={r} onOpen={() => { setOpen(r.id); setMsg(null); onTop(); }} />)}
          {rows.length ? <Text style={[s.hintSmall, s.center]}>Satu daftar dengan laptop. Yang berakhir hilang setelah 30 hari.</Text> : null}
        </>
      )}
      {making ? <LinkPanel files={making === 'jalan' ? undefined : making} onClose={() => { setMaking(null); setJob({}); read().catch(() => {}); }} /> : null}
    </>
  );
}
