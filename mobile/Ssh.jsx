// SSH di HP: daftar server, lalu Terminal atau File Manager. Tersambung langsung dari HP (Ssh.kt), tidak lewat laptop.
// Kunci privat dikunci dengan Android Keystore; antarmuka tidak pernah menerimanya kembali.
// Berkas ini dan App.jsx saling mengimpor, sama seperti Ask.jsx.
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, NativeModules, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { address, checkProfile, emptyProfile, joinPath, parentPath, sortEntries, validName } from '../shared/ssh';
import { TERM_BG, TERM_FG, createVt, ctrl, keyBytes } from '../shared/vt';
import { Act, Badge, Button, Card, FullHead, Icon, Notice, Row, fmtSize, useUi } from './App';
import { MONO } from './Agent';

const { OneLink } = NativeModules;
const ssh = async (request) => {
  const r = JSON.parse(await OneLink.ssh(JSON.stringify(request)));
  if (r.error) throw new Error(r.error);
  return r;
};
const CELL = { w: 7.25, h: 17 }; // satu huruf monospace 12px
const KEYS = [['esc', 'Esc'], ['tab', 'Tab'], ['ctrl', 'Ctrl'], ['up', '↑'], ['down', '↓'], ['left', '←'], ['right', '→'], ['/', '/'], ['-', '-'], ['|', '|'], ['~', '~']];

export function SshPage({ onClose }) {
  const { s } = useUi();
  const [profiles, setProfiles] = useState(null);
  const [form, setForm] = useState(null);
  const [menu, setMenu] = useState(null); // server yang lembar pilihannya terbuka
  const [ask, setAsk] = useState(null);
  const [live, setLive] = useState(null); // {profile, session, mode, vt}
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);

  /** Jalankan permintaan; galatnya tampil di atas halaman. */
  const act = useCallback(async (request) => {
    setProblem(null);
    try { return await ssh(request); } catch (e) { setProblem(e.message); return null; }
  }, []);
  useEffect(() => void act({ op: 'list' }).then((r) => setProfiles(r?.profiles ?? [])), [act]);

  const connect = async (profile, mode, extra = {}) => {
    setMenu(null);
    setBusy(true);
    const r = await act({ op: 'connect', id: profile.id, ...extra });
    setBusy(false);
    if (!r) return setAsk(null);
    if (r.need || r.hostKey) return setAsk({ ...r, profile, mode, extra });
    setAsk(null);
    setLive({ profile, session: r.session, mode, vt: createVt(48, 30, { reply: (data) => ssh({ op: 'write', session: r.session, data }).catch(() => {}) }) });
  };
  const disconnect = useCallback(() => {
    setLive((now) => { if (now) ssh({ op: 'close', session: now.session }).catch(() => {}); return null; });
  }, []);
  useEffect(() => disconnect, [disconnect]); // keluar dari halaman memutus sambungan

  const back = useCallback(() => {
    if (ask) setAsk(null);
    else if (menu) setMenu(null);
    else if (form) setForm(null);
    else if (live) disconnect();
    else onClose();
  }, [ask, menu, form, live, disconnect, onClose]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => sub.remove();
  }, [back]);

  const save = async (profile) => {
    const r = await act({ op: 'save', profile });
    if (r) { setProfiles(r.profiles); setForm(null); }
  };
  const remove = async (profile) => {
    setMenu(null);
    const r = await act({ op: 'remove', id: profile.id });
    if (r) setProfiles(r.profiles);
  };
  const other = (mode) => <Act title={mode === 'terminal' ? 'File' : 'Terminal'} onPress={() => setLive({ ...live, mode: mode === 'terminal' ? 'files' : 'terminal' })} />;

  return (
    <KeyboardAvoidingView behavior="padding" style={s.presenter}>
      {live ? (
        <>
          <FullHead title={live.profile.name} onClose={back} right={other(live.mode)} />
          {problem ? <Notice text={problem} /> : null}
          {live.mode === 'terminal'
            ? <Terminal live={live} onAgain={() => { disconnect(); connect(live.profile, 'terminal'); }} />
            : <Files session={live.session} act={act} />}
        </>
      ) : form ? (
        <Form initial={form} onSave={save} onBack={back} act={act} problem={problem} />
      ) : (
        <>
          <FullHead title="SSH" onClose={back} />
          {problem ? <Notice text={problem} /> : null}
          {busy ? <Text style={[s.hint, s.section]}>Menyambungkan…</Text> : null}
          <ScrollView style={s.flex} showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
            {profiles?.length === 0 ? (
              <Card style={{ alignItems: 'center', paddingVertical: 32 }}>
                <Badge name="terminal" size={60} />
                <Text style={[s.headTitle, s.center]}>Belum ada server</Text>
                <Text style={[s.hint, s.center]}>Tambah server, lalu buka sebagai Terminal atau File Manager.</Text>
              </Card>
            ) : null}
            {profiles?.length ? (
              <Card style={s.list}>
                {profiles.map((p, i) => <Row key={p.id} first={!i} icon="terminal" title={p.name} hint={`${address(p)}, ${p.auth === 'key' ? 'kunci SSH' : 'kata sandi'}`} onPress={() => setMenu(p)} />)}
              </Card>
            ) : null}
          </ScrollView>
          <Button title="Tambah server" onPress={() => { setProblem(null); setForm(emptyProfile()); }} />
        </>
      )}

      {menu && (
        <Sheet onClose={() => setMenu(null)}>
          <Text style={s.heroTitle}>{menu.name}</Text>
          <Text style={s.hintSmall}>{address(menu)}</Text>
          <View style={{ flexDirection: 'row', gap: 12, marginTop: 4 }}>
            {[['terminal', 'terminal', 'Terminal'], ['files', 'folder', 'File Manager']].map(([mode, icon, title]) => (
              <Tile key={mode} icon={icon} title={title} onPress={() => connect(menu, mode)} />
            ))}
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4, marginTop: 6 }}>
            <Act title="Ubah" onPress={() => { setForm({ ...menu, port: String(menu.port) }); setMenu(null); }} />
            <Act title="Hapus server" onPress={() => remove(menu)} />
          </View>
        </Sheet>
      )}
      {ask && <Ask ask={ask} busy={busy} onCancel={() => setAsk(null)} onAnswer={(extra) => connect(ask.profile, ask.mode, { ...ask.extra, ...extra })} />}
    </KeyboardAvoidingView>
  );
}

/** Lembar dari bawah. Menekan bagian gelap menutupnya. */
function Sheet({ children, onClose }) {
  const { s } = useUi();
  return (
    <View style={s.backdrop}>
      <Pressable style={s.flex} onPress={onClose} accessibilityRole="button" accessibilityLabel="Tutup" />
      <View style={[s.codeSheet, { alignItems: 'stretch' }]}>{children}</View>
    </View>
  );
}

function Tile({ icon, title, onPress }) {
  const { s, c } = useUi();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ flex: 1, alignItems: 'center', gap: 9, paddingVertical: 18, borderRadius: 20, backgroundColor: c.tile }, pressed && { opacity: 0.6 }]}>
      <Badge name={icon} size={48} />
      <Text style={s.rowTitle}>{title}</Text>
    </Pressable>
  );
}

function Field({ label, value, onChangeText, ...props }) {
  const { s, c } = useUi();
  return (
    <View style={{ gap: 5 }}>
      <Text style={[s.hintSmall, { fontWeight: '600' }]}>{label}</Text>
      <TextInput value={value} onChangeText={onChangeText} placeholderTextColor={c.muted} accessibilityLabel={label} autoCapitalize="none" autoCorrect={false}
        {...props} style={[{ minHeight: 46, borderRadius: 14, paddingHorizontal: 14, color: c.text, fontSize: 15, backgroundColor: c.tile }, props.style]} />
    </View>
  );
}

function Form({ initial, onSave, onBack, act, problem }) {
  const { s, c } = useUi();
  const [p, setP] = useState(initial);
  const [bad, setBad] = useState(null);
  const [paste, setPaste] = useState(false);
  const set = (key) => (value) => setP((old) => ({ ...old, [key]: value }));
  const submit = () => {
    const wrong = checkProfile(p);
    setBad(wrong);
    if (!wrong) onSave(p);
  };
  const stored = p.key || p.hasKey;
  return (
    <>
      <FullHead title={initial.id ? 'Ubah server' : 'Server baru'} onClose={onBack} />
      <ScrollView style={s.flex} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        <Card style={{ gap: 12 }}>
          <Field label="Nama (boleh kosong)" value={p.name} onChangeText={set('name')} placeholder="VPS utama" />
          <Field label="Alamat server" value={p.host} onChangeText={set('host')} placeholder="IP atau nama domain" keyboardType="url" />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Field label="Nama pengguna" value={p.user} onChangeText={set('user')} placeholder="root" /></View>
            <View style={{ width: 96 }}><Field label="Port" value={p.port} onChangeText={set('port')} placeholder="22" keyboardType="number-pad" /></View>
          </View>
        </Card>
        <Card style={{ gap: 12 }}>
          <Text style={s.headTitle}>Cara masuk</Text>
          <View style={{ flexDirection: 'row', padding: 3, borderRadius: 21, backgroundColor: c.tile }}>
            {[['key', 'Kunci SSH'], ['password', 'Kata sandi']].map(([id, label]) => (
              <Pressable key={id} onPress={() => set('auth')(id)} accessibilityRole="radio" accessibilityState={{ checked: p.auth === id }}
                style={{ flex: 1, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: p.auth === id ? c.thumb : 'transparent' }}>
                <Text style={{ color: c.text, fontSize: 13.5, fontWeight: p.auth === id ? '600' : '400' }}>{label}</Text>
              </Pressable>
            ))}
          </View>
          {p.auth === 'key' ? (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Badge name="lock" size={40} />
                <View style={s.flex}>
                  <Text style={s.rowTitle} numberOfLines={1}>{p.keyName || (stored ? 'Kunci tersimpan' : 'Belum ada kunci')}</Text>
                  <Text style={s.hintSmall}>{stored ? 'Disimpan terkunci di HP ini.' : 'Berkas kunci privat, mis. id_ed25519.'}</Text>
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={s.flex}><Button kind="ghost" title="Pilih berkas" onPress={async () => {
                  const r = await act({ op: 'pickKey' });
                  if (r?.key) { setPaste(false); setP((old) => ({ ...old, key: r.key, keyName: r.keyName })); }
                }} /></View>
                <View style={s.flex}><Button kind="ghost" title="Tempel kunci" onPress={() => setPaste(true)} /></View>
              </View>
              {paste ? <Field label="Isi kunci privat" value={p.key} onChangeText={(key) => setP((old) => ({ ...old, key, keyName: '' }))} multiline secureTextEntry={false}
                placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" style={[MONO, { minHeight: 110, paddingTop: 12, textAlignVertical: 'top' }]} /> : null}
              <Text style={s.hintSmall}>Frasa sandi kunci ditanyakan saat menyambung dan tidak disimpan.</Text>
            </>
          ) : <Text style={s.hintSmall}>Kata sandi ditanyakan saat menyambung dan tidak disimpan.</Text>}
        </Card>
        {bad || problem ? <Notice text={bad || problem} /> : null}
      </ScrollView>
      <Button title="Simpan" onPress={submit} />
    </>
  );
}

function Ask({ ask, busy, onCancel, onAnswer }) {
  const { s, c } = useUi();
  const [secret, setSecret] = useState('');
  useEffect(() => setSecret(''), [ask]);
  const host = ask.hostKey;
  const send = () => secret && onAnswer({ [ask.need]: secret });
  return (
    <Sheet onClose={onCancel}>
      <Text style={s.heroTitle}>{host ? (host.changed ? 'Identitas server berubah' : 'Percaya server ini?') : ask.need === 'passphrase' ? 'Frasa sandi kunci' : `Kata sandi ${ask.profile.user}`}</Text>
      {host ? (
        <>
          <Text style={[s.hint, host.changed && { color: c.bad }]}>
            {host.changed ? 'Sidik jarinya tidak sama dengan yang tersimpan. Bisa karena server dipasang ulang, bisa juga ada yang menyamar.'
              : 'Ini pertama kalinya tersambung. Cocokkan sidik jari ini dengan milik servermu.'}
          </Text>
          <Text selectable style={[MONO, { fontSize: 11.5, color: c.text, padding: 12, borderRadius: 14, backgroundColor: c.tile }]}>{host.fingerprint.replace(':', ':\n')}</Text>
        </>
      ) : (
        <>
          {ask.wrong ? <Text style={[s.hint, { color: c.bad }]}>Belum cocok. Coba lagi.</Text> : null}
          <Field label={ask.need === 'passphrase' ? 'Frasa sandi' : 'Kata sandi'} value={secret} onChangeText={setSecret} secureTextEntry autoFocus onSubmitEditing={send} />
        </>
      )}
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
        <View style={s.flex}><Button kind="ghost" title="Batal" onPress={onCancel} /></View>
        <View style={s.flex}>
          <Button title={busy ? 'Menyambungkan…' : host ? (host.changed ? 'Ganti' : 'Percaya') : 'Sambungkan'} onPress={busy ? undefined : host ? () => onAnswer({ trust: host.fingerprint }) : send} />
        </View>
      </View>
    </Sheet>
  );
}

const SPACE = ' '; // isi tetap kotak ketik tersembunyi, supaya tombol hapus di keyboard tetap terbaca

function Terminal({ live, onAgain }) {
  const { s, c } = useUi();
  const { vt, session } = live;
  const { width } = useWindowDimensions();
  const [, setTick] = useState(0);
  const [closed, setClosed] = useState(null);
  const [control, setControl] = useState(false); // Ctrl menempel untuk satu huruf berikutnya
  const input = useRef(null);
  const scroll = useRef(null);
  const send = (data) => data && ssh({ op: 'write', session, data }).catch(() => {});

  useEffect(() => {
    let on = true;
    (async () => {
      while (on) {
        const r = await ssh({ op: 'read', session }).catch((e) => ({ closed: true, data: '', error: e.message }));
        if (r.data) { vt.write(r.data); if (on) setTick((n) => n + 1); }
        if (!on) return;
        if (r.closed) { setClosed(r.error || 'Sesi terminal berakhir.'); return; }
      }
    })();
    return () => { on = false; };
  }, [session]);

  const fit = (e) => {
    const rows = Math.floor((e.nativeEvent.layout.height - 20) / CELL.h), cols = Math.floor((width - 32 - 16) / CELL.w);
    if (cols < 20 || rows < 5 || (cols === vt.cols && rows === vt.rows)) return;
    vt.resize(cols, rows);
    ssh({ op: 'resize', session, cols, rows }).catch(() => {});
    setTick((n) => n + 1);
  };
  const typed = (text) => {
    if (!text) return send(keyBytes('backspace'));
    const added = text.startsWith(SPACE) ? text.slice(SPACE.length) : text;
    if (!added) return undefined;
    setControl(false);
    return send(control ? ctrl(added[0]) + added.slice(1) : added.replace(/\n/g, '\r'));
  };
  const press = (id) => {
    if (id === 'ctrl') return setControl(!control);
    return send(id.length === 1 ? id : keyBytes(id, vt.appCursor));
  };
  const lines = vt.lines();

  return (
    <>
      <Pressable onPress={() => { input.current?.blur(); input.current?.focus(); }} onLayout={fit} accessibilityLabel="Terminal. Ketuk untuk mengetik"
        style={{ flex: 1, backgroundColor: TERM_BG, borderRadius: 16, padding: 8, overflow: 'hidden' }}>
        <ScrollView ref={scroll} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })} keyboardShouldPersistTaps="always">
          {lines.map((spans, i) => (
            <Text key={i} style={[MONO, { fontSize: 12, lineHeight: CELL.h, color: TERM_FG }]}>
              {spans.length ? spans.map((q, j) => <Text key={j} style={{ color: q.fg ?? TERM_FG, backgroundColor: q.bg ?? 'transparent', fontWeight: q.bold ? '700' : '400' }}>{q.text}</Text>) : ' '}
            </Text>
          ))}
        </ScrollView>
      </Pressable>
      <TextInput ref={input} value={SPACE} onChangeText={typed} onSubmitEditing={() => send('\r')} blurOnSubmit={false} autoFocus autoCapitalize="none" autoCorrect={false}
        keyboardType="visible-password" accessibilityLabel="Ketik perintah" style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} />
      {closed ? (
        <Notice text={closed}><Act title="Sambungkan lagi" onPress={onAgain} /></Notice>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {KEYS.map(([id, label]) => (
            <Pressable key={id} onPress={() => press(id)} accessibilityRole="button" accessibilityState={id === 'ctrl' ? { selected: control } : undefined}
              style={({ pressed }) => [{ flexGrow: 1, minWidth: 48, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: id === 'ctrl' && control ? c.accent : c.card }, pressed && { opacity: 0.6 }]}>
              <Text style={[MONO, { color: id === 'ctrl' && control ? c.onAccent : c.text }]}>{label}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </>
  );
}

function when(ms) {
  return ms ? new Date(ms).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
}

function Files({ session, act }) {
  const { s, c } = useUi();
  const [folder, setFolder] = useState({ path: '', items: null });
  const [menu, setMenu] = useState(null); // file yang lembar aksinya terbuka
  const [name, setName] = useState(null); // {value, from}
  const [note, setNote] = useState(null);

  const open = useCallback(async (path) => {
    const r = await act({ op: 'ls', session, path });
    if (r) setFolder(r);
  }, [act, session]);
  useEffect(() => void open(''), [open]);

  const run = async (label, request, done) => {
    setMenu(null);
    setNote(label);
    const r = await act({ session, ...request });
    setNote(r ? done?.(r) ?? null : null);
    if (r) await open(folder.path);
  };
  const submit = () => {
    const value = name.value.trim();
    if (!validName(value)) return setNote('Nama tidak boleh kosong atau berisi /');
    setName(null);
    if (name.from) return run('Mengganti nama…', { op: 'rename', path: joinPath(folder.path, name.from), to: joinPath(folder.path, value) });
    return run('Membuat folder…', { op: 'mkdir', path: joinPath(folder.path, value) });
  };
  const items = folder.items ? sortEntries(folder.items) : [];

  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 4 }}>
        <Text style={[MONO, s.flex, { color: c.muted }]} numberOfLines={1}>{folder.path || '…'}</Text>
        {folder.path && folder.path !== '/' ? <Act title="Naik" onPress={() => open(parentPath(folder.path))} /> : null}
        <Act title="Muat ulang" onPress={() => open(folder.path)} />
      </View>
      {note ? <Text style={[s.hintSmall, s.section]}>{note}</Text> : null}
      <ScrollView style={s.flex} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 12 }}>
        <Card style={s.list}>
          {!folder.items ? <Text style={[s.hintSmall, s.listNote]}>Memuat…</Text> : null}
          {folder.items?.length === 0 ? <Text style={[s.hintSmall, s.listNote]}>Folder kosong.</Text> : null}
          {items.map((f, i) => (
            <Row key={f.name} first={!i} icon={f.dir ? 'folder' : 'text'} title={f.name} hint={f.dir ? when(f.mtime) : `${fmtSize(f.size)}, ${when(f.mtime)}`}
              onPress={() => (f.dir ? open(joinPath(folder.path, f.name)) : setMenu(f))}
              right={<Pressable onPress={() => setMenu(f)} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Aksi untuk ${f.name}`}><Icon name="more" size={20} tint={c.muted} /></Pressable>} />
          ))}
        </Card>
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={s.flex}><Button kind="ghost" title="Folder baru" onPress={() => setName({ value: '' })} /></View>
        <View style={s.flex}><Button title="Unggah" onPress={() => run('Mengunggah…', { op: 'upload', dir: folder.path }, (r) => (r.count ? `${r.count} file terunggah` : null))} /></View>
      </View>

      {menu && (
        <Sheet onClose={() => setMenu(null)}>
          <Text style={s.heroTitle} numberOfLines={2}>{menu.name}</Text>
          <Card style={[s.list, { padding: 0 }]}>
            {!menu.dir ? <Row first icon="download" title="Unduh ke HP" onPress={() => run('Mengunduh…', { op: 'download', path: joinPath(folder.path, menu.name) }, (r) => (r.saved ? `Disimpan: ${r.saved}` : null))} /> : null}
            <Row first={menu.dir} icon="text" title="Ganti nama" onPress={() => { setName({ value: menu.name, from: menu.name }); setMenu(null); }} />
            <Row icon="trash" title="Hapus" hint={menu.dir ? 'Hanya folder kosong' : 'Tidak bisa dikembalikan'}
              onPress={() => run('Menghapus…', { op: 'delete', path: joinPath(folder.path, menu.name), dir: menu.dir })} />
          </Card>
        </Sheet>
      )}
      {name && (
        <Sheet onClose={() => setName(null)}>
          <Text style={s.heroTitle}>{name.from ? 'Ganti nama' : 'Folder baru'}</Text>
          <Field label="Nama" value={name.value} onChangeText={(value) => setName({ ...name, value })} autoFocus onSubmitEditing={submit} />
          <Button title={name.from ? 'Simpan' : 'Buat'} onPress={submit} />
        </Sheet>
      )}
    </>
  );
}
