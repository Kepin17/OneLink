// SSH di HP: daftar server, lalu Terminal atau File Manager. Tersambung langsung dari HP (Ssh.kt), tidak lewat laptop.
// Kunci privat dikunci dengan Android Keystore; antarmuka tidak pernah menerimanya kembali.
// Berkas ini dan App.jsx saling mengimpor, sama seperti Ask.jsx.
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, NativeModules, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { address, canEdit, checkProfile, cleanCommands, emptyProfile, joinPath, parentPath, sortEntries, validName } from '../shared/ssh';
import { PANELS } from '../shared/tools';
import { TERM_BG, TERM_FG, createVt, ctrl, keyBytes } from '../shared/vt';
import { Act, Badge, Button, Card, FullHead, Icon, Notice, Row, fmtSize, useUi } from './App';
import { MONO } from './Agent';
import { Boxed, Choices, ConfirmSheet, Field, Fleet, FormSheet, Output, Panel, ServerHome, Sheet, Stats, Toggle } from './SshServer';

const { OneLink } = NativeModules;
const ssh = async (request) => {
  const r = JSON.parse((await OneLink.ssh(JSON.stringify(request))) || '{}'); // null: batal memilih berkas
  if (r.error) throw new Error(r.error);
  return r;
};
const CELL = { w: 7.25, h: 17 }; // satu huruf monospace 12px
// Baris atas tombol dan tanda baca, baris bawah panah
const KEYS = [['esc', 'Esc'], ['tab', 'Tab'], ['ctrl', 'Ctrl'], ['/', '/'], ['-', '-'], ['|', '|'], ['~', '~'], ['left', '←'], ['up', '↑'], ['down', '↓'], ['right', '→']];

// Diingat selama app hidup: keluar halaman atau app tidak memutus sambungan
const kept = { live: null, sudo: { current: '' } };
const TITLES = { terminal: 'Terminal', files: 'File Manager', stats: 'Pantau', ...Object.fromEntries(Object.entries(PANELS).map(([id, p]) => [id, p.title])) };

export function SshPage({ onClose }) {
  const { s } = useUi();
  const [profiles, setProfiles] = useState(null);
  const [canLock, setCanLock] = useState(false);
  const [form, setForm] = useState(null);
  const [menu, setMenu] = useState(null); // server yang lembar pilihannya terbuka
  const [removing, setRemoving] = useState(null);
  const [fleet, setFleet] = useState(false);
  const [ask, setAsk] = useState(null); // yang ditanyakan sebelum tersambung
  const [live, setLive] = useState(kept.live); // {id, session, page, info, vt}
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const sudo = kept.sudo;
  kept.live = live;

  /** Jalankan permintaan; galatnya tampil di atas halaman. */
  const act = useCallback(async (request) => {
    setProblem(null);
    try { return await ssh(request); } catch (e) { setProblem(e.message); return null; }
  }, []);
  const refresh = (r) => { setProfiles(r.profiles); setCanLock(Boolean(r.canLock)); };
  useEffect(() => void act({ op: 'list' }).then((r) => r && refresh(r)), [act]);

  const disconnect = () => {
    if (live) ssh({ op: 'close', session: live.session }).catch(() => {});
    sudo.current = '';
    setLive(null);
  };

  const prompt = (options) => new Promise((done) => setAsk({ ...options, done: (v) => { setAsk(null); done(v); } }));

  /** Masuk ke server: tanyakan hanya yang belum tersimpan, sampai tersambung. Hasil: id sesi, atau null. */
  const login = async (p) => {
    let extra = {};
    for (;;) {
      setBusy(true);
      const why = await act({ op: 'connect', id: p.id, ...extra });
      setBusy(false);
      if (!why) return null;
      if (why.session) return why.session;
      if (why.hostKey) {
        if (!(await prompt({ host: why.hostKey }))) return null;
        extra.trust = why.hostKey.fingerprint;
      } else {
        const v = await prompt({
          title: `Masuk ke ${p.name}`, error: why.wrong ? 'Belum cocok. Coba lagi.' : null,
          fields: [{ key: why.need, label: why.need === 'passphrase' ? 'Frasa sandi kunci' : `Kata sandi ${p.user} di server`, type: 'password' }, { key: 'remember', label: 'Ingat di HP ini', type: 'switch', value: true }],
        });
        if (!v) return null;
        extra = { ...extra, ...v };
      }
    }
  };
  const connect = async (p) => {
    setMenu(null);
    const id = await login(p);
    if (!id) return;
    sudo.current = '';
    setLive({ id: p.id, session: id, page: 'home', info: null, vt: createVt(48, 30, { reply: (data) => ssh({ op: 'write', session: id, data }).catch(() => {}) }) });
  };

  const save = async (profile, enter) => {
    const r = await act({ op: 'save', profile });
    if (!r) return;
    refresh(r);
    setForm(null);
    if (enter) connect(r.profiles.find((x) => x.id === r.id));
  };
  const remove = async (profile) => {
    setRemoving(null);
    const r = await act({ op: 'remove', id: profile.id });
    if (r) refresh(r);
  };

  const profile = profiles?.find((p) => p.id === live?.id);
  const open = (page, info) => setLive((now) => ({ ...now, page, info: info ?? now.info }));
  // Kembali dari beranda server menutup halaman SSH; sambungannya tetap hidup sampai ditekan Putuskan
  const back = useCallback(() => {
    if (form) setForm(null);
    else if (fleet) setFleet(false);
    else if (live && live.page !== 'home') open('home');
    else onClose();
  }, [form, fleet, live, onClose]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => sub.remove();
  }, [back]);

  return (
    <KeyboardAvoidingView behavior="padding" style={s.presenter}>
      {fleet ? (
        <>
          <FullHead title="Semua server" onClose={back} />
          <Fleet ssh={ssh} profiles={profiles} onOpen={(p) => { setFleet(false); if (live?.id !== p.id) { disconnect(); connect(p); } }} />
        </>
      ) : live && profile ? (
        <>
          <FullHead title={live.page === 'home' ? profile.name : TITLES[live.page]} onClose={back} right={<Act title="Putuskan" onPress={disconnect} />} />
          {problem ? <Notice text={problem} /> : null}
          {live.page === 'home' ? <ServerHome ssh={ssh} session={live.session} onOpen={open} />
            : live.page === 'terminal' ? <Terminal live={live} profile={profile} act={act} onCommands={refresh} onAgain={() => { disconnect(); connect(profile); }} />
              : live.page === 'files' ? <Files session={live.session} act={act} />
                : live.page === 'stats' ? <Stats ssh={ssh} session={live.session} />
                  : <Panel key={live.page} id={live.page} ssh={ssh} session={live.session} profile={profile} info={live.info} sudo={sudo}
                    others={profiles.filter((p) => p.id !== profile.id)} connectOther={(id) => login(profiles.find((p) => p.id === id))} />}
        </>
      ) : form ? (
        <Form initial={form} canLock={canLock} onSave={save} onBack={back} act={act} problem={problem} />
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
                <Text style={[s.hint, s.center]}>Tambah server, lalu masuk dengan kunci SSH atau kata sandi.</Text>
              </Card>
            ) : null}
            {profiles?.length ? (
              <Card style={s.list}>
                {profiles.map((p, i) => <Row key={p.id} first={!i} icon="terminal" title={p.name} hint={`${address(p)}, ${p.auth === 'key' ? (p.lock ? 'kunci SSH dengan sidik jari' : 'kunci SSH') : 'kata sandi'}`} onPress={() => setMenu(p)} />)}
              </Card>
            ) : null}
          </ScrollView>
          {profiles?.length > 1 ? <Button kind="ghost" title="Cek semua server" onPress={() => setFleet(true)} /> : null}
          <Button title="Tambah server" onPress={() => { setProblem(null); setForm(emptyProfile()); }} />
        </>
      )}

      {menu ? (
        <Sheet onClose={() => setMenu(null)}>
          <Text style={s.heroTitle}>{menu.name}</Text>
          <Text style={s.hintSmall}>{address(menu)}</Text>
          <Button title="Masuk" onPress={() => connect(menu)} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4, marginTop: 6 }}>
            <Act title="Ubah" onPress={() => { setForm({ ...menu, port: String(menu.port) }); setMenu(null); }} />
            <Act title="Hapus server" onPress={() => { setRemoving(menu); setMenu(null); }} />
          </View>
        </Sheet>
      ) : null}
      {ask?.fields ? <FormSheet key={`${ask.title}${ask.error}${ask.fields.length}`} title={ask.title} fields={ask.fields} error={ask.error} submit="Lanjutkan" onSubmit={ask.done} onCancel={() => ask.done(null)} /> : null}
      {ask?.host ? <HostKey host={ask.host} onDone={ask.done} /> : null}
      {removing ? <ConfirmSheet title={`Hapus ${removing.name}?`} message="Data server ini dihapus dari Olyzano Link. File di server tidak disentuh." confirm="Hapus"
        onCancel={() => setRemoving(null)} onConfirm={() => remove(removing)} /> : null}
    </KeyboardAvoidingView>
  );
}

function HostKey({ host, onDone }) {
  const { s, c } = useUi();
  return (
    <Sheet onClose={() => onDone(null)}>
      <Text style={s.heroTitle}>{host.changed ? 'Identitas server berubah' : 'Percaya server ini?'}</Text>
      <Text style={[s.hint, host.changed && { color: c.bad }]}>
        {host.changed ? 'Sidik jarinya tidak sama dengan yang tersimpan. Bisa karena server dipasang ulang, bisa juga ada yang menyamar.'
          : 'Ini pertama kalinya tersambung. Cocokkan sidik jari ini dengan milik servermu.'}
      </Text>
      <Text selectable style={[MONO, { fontSize: 11, color: c.text, padding: 12, borderRadius: 14, backgroundColor: c.tile }]}>{host.fingerprint.replace(':', ':\n')}</Text>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
        <View style={s.flex}><Button kind="ghost" title="Batal" onPress={() => onDone(null)} /></View>
        <View style={s.flex}><Button title={host.changed ? 'Ganti' : 'Percaya'} onPress={() => onDone(true)} /></View>
      </View>
    </Sheet>
  );
}

function Form({ initial, canLock, onSave, onBack, act, problem }) {
  const { s, c } = useUi();
  const [p, setP] = useState(initial);
  const [bad, setBad] = useState(null);
  const [paste, setPaste] = useState(false);
  const set = (key) => (value) => setP((old) => ({ ...old, [key]: value }));
  const submit = (enter) => {
    const wrong = checkProfile(p);
    setBad(wrong);
    if (!wrong) onSave(p, enter);
  };
  const stored = p.key || p.hasKey;
  return (
    <>
      <FullHead title={initial.id ? 'Ubah server' : 'Server baru'} onClose={onBack} />
      <ScrollView style={s.flex} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        <Card style={{ gap: 12 }}>
          <Text style={s.headTitle}>Server</Text>
          <Boxed>
            <Field bare icon="text" label="Nama (boleh kosong)" value={p.name} onChangeText={set('name')} placeholder="VPS utama" />
            <View style={{ flexDirection: 'row' }}>
              <Field bare icon="link" label="Alamat server" box={s.flex} value={p.host} onChangeText={set('host')} placeholder="IP atau nama domain" keyboardType="url" />
              <View style={{ width: 84, borderLeftWidth: 1, borderLeftColor: c.line }}><Field bare label="Port" value={p.port} onChangeText={set('port')} placeholder="22" keyboardType="number-pad" /></View>
            </View>
            <Field bare icon="user" label="Nama pengguna" value={p.user} onChangeText={set('user')} placeholder="root" />
          </Boxed>
        </Card>
        <Card style={{ gap: 12 }}>
          <Text style={s.headTitle}>Cara masuk</Text>
          <View style={{ flexDirection: 'row', gap: 10 }} accessibilityRole="radiogroup">
            {[['key', 'unlock', 'Kunci SSH', 'Lebih aman'], ['password', 'lock', 'Kata sandi', 'Ditanya saat masuk']].map(([id, icon, title, hint]) => (
              <Pressable key={id} onPress={() => set('auth')(id)} accessibilityRole="radio" accessibilityState={{ checked: p.auth === id }}
                style={{ flex: 1, gap: 3, padding: 12, borderRadius: 16, borderWidth: 2, borderColor: p.auth === id ? c.accent : c.line, backgroundColor: p.auth === id ? c.wash : 'transparent' }}>
                <Icon name={icon} size={22} tint={c.text} />
                <Text style={s.rowTitle}>{title}</Text>
                <Text style={s.hintSmall}>{hint}</Text>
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
              {paste ? <Field label="Isi kunci privat" value={p.key} onChangeText={(key) => setP((old) => ({ ...old, key, keyName: '' }))} multiline
                placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" style={[MONO, { minHeight: 110, paddingTop: 12, textAlignVertical: 'top' }]} /> : null}
              {canLock ? <Toggle label="Kunci dengan sidik jari" hint="Sidik jari diminta tiap masuk ke server ini." value={p.lock} onChange={set('lock')} /> : null}
              <Text style={s.hintSmall}>Frasa sandi ditanyakan sekali, lalu bisa diingat terkunci di HP ini.</Text>
            </>
          ) : <Text style={s.hintSmall}>Kata sandi ditanyakan sekali, lalu bisa diingat terkunci di HP ini.</Text>}
        </Card>
        {bad || problem ? <Notice text={bad || problem} /> : null}
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={s.flex}><Button kind="ghost" title="Simpan" onPress={() => submit(false)} /></View>
        <View style={s.flex}><Button title="Simpan dan masuk" onPress={() => submit(true)} /></View>
      </View>
    </>
  );
}

const SPACE = ' '; // isi tetap kotak ketik tersembunyi, supaya tombol hapus di keyboard tetap terbaca

function Terminal({ live, profile, act, onCommands, onAgain }) {
  const { s, c } = useUi();
  const { vt, session } = live;
  const { width } = useWindowDimensions();
  const [, setTick] = useState(0);
  const [closed, setClosed] = useState(null);
  const [control, setControl] = useState(false); // Ctrl menempel untuk satu huruf berikutnya
  const input = useRef(null);
  const scroll = useRef(null);
  const [editing, setEditing] = useState(false);
  const [reading, setReading] = useState(null); // salinan keluaran terminal untuk dibaca dengan rapi
  const saveCommands = async (commands) => {
    const r = await act({ op: 'commands', session, commands: cleanCommands(commands) });
    if (r) onCommands(r);
  };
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
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6 }}>
        {profile.commands?.map((q) => <Pressable key={q.label} onPress={() => send(`${q.command}\r`)} accessibilityRole="button" style={s.chip}><Text style={s.chipText}>{q.label}</Text></Pressable>)}
        <Pressable onPress={() => setReading(vt.text())} accessibilityRole="button" style={[s.chip, { backgroundColor: c.wash }]}><Text style={s.chipText}>Rapikan</Text></Pressable>
        <Pressable onPress={() => setEditing(true)} accessibilityRole="button" style={[s.chip, { backgroundColor: c.wash }]}>
          <Text style={[s.chipText, { color: c.link, fontWeight: '600' }]}>{profile.commands?.length ? 'Atur' : 'Tambah perintah favorit'}</Text>
        </Pressable>
      </ScrollView>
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
      {reading !== null ? <Output title="Keluaran terminal" text={reading} onClose={() => setReading(null)} /> : null}
      {editing ? <FormSheet title="Perintah favorit" submit="Simpan" note="Satu baris untuk tiap perintah, ditulis nama = perintah."
        fields={[{ key: 'list', label: 'Daftar', type: 'area', rows: 6, placeholder: 'Restart web = sudo systemctl restart nginx', value: (profile.commands ?? []).map((q) => `${q.label} = ${q.command}`).join('\n') }]}
        onCancel={() => setEditing(false)}
        onSubmit={(v) => { setEditing(false); saveCommands(v.list.split('\n').map((l) => { const i = l.indexOf(' = '); return i < 0 ? { command: l } : { label: l.slice(0, i), command: l.slice(i + 3) }; })); }} /> : null}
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
  const [edit, setEdit] = useState(null);
  const [removing, setRemoving] = useState(null);

  const openFile = async (f) => {
    setMenu(null);
    setNote('Membuka…');
    const file = joinPath(folder.path, f.name);
    const r = await act({ op: 'readFile', session, path: file });
    setNote(null);
    if (r) setEdit({ path: file, name: f.name, original: r.text, ...r });
  };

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
  if (edit) return <Editor session={session} act={act} file={edit} onClose={() => { setEdit(null); open(folder.path); }} />;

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
              right={<Pressable onPress={() => setMenu(f)} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Aksi untuk ${f.name}`}><Icon name="more" size={20} tint={c.text} /></Pressable>} />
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
            {canEdit(menu) ? <Row first icon="text" title="Edit" hint="File teks" onPress={() => openFile(menu)} /> : null}
            {!menu.dir ? <Row first={!canEdit(menu)} icon="download" title="Unduh ke HP" onPress={() => run('Mengunduh…', { op: 'download', path: joinPath(folder.path, menu.name) }, (r) => (r.saved ? `Disimpan: ${r.saved}` : null))} /> : null}
            <Row first={menu.dir} icon="text" title="Ganti nama" onPress={() => { setName({ value: menu.name, from: menu.name }); setMenu(null); }} />
            <Row icon="trash" title="Hapus" hint={menu.dir ? 'Hanya folder kosong' : 'Tidak bisa dikembalikan'}
              onPress={() => { setRemoving(menu); setMenu(null); }} />
          </Card>
        </Sheet>
      )}
      {removing && (
        <ConfirmSheet title={`Hapus ${removing.name}?`} confirm="Hapus" message={removing.dir ? 'Folder hanya bisa dihapus kalau sudah kosong. Ini tidak bisa dibatalkan.' : 'File ini dihapus dari server dan tidak bisa dikembalikan.'}
          onCancel={() => setRemoving(null)}
          onConfirm={() => { const f = removing; setRemoving(null); run('Menghapus…', { op: 'delete', path: joinPath(folder.path, f.name), dir: f.dir }); }} />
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

/** Edit file teks langsung di server. */
function Editor({ session, act, file, onClose }) {
  const { s, c } = useUi();
  const [text, setText] = useState(file.text);
  const [saved, setSaved] = useState(file);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [confirm, setConfirm] = useState(null); // 'timpa' atau 'tutup'
  const dirty = text !== saved.text;
  const close = useCallback(() => (dirty ? setConfirm('tutup') : onClose()), [dirty, onClose]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => sub.remove();
  }, [close]);
  const save = async (force) => {
    setBusy(true);
    const r = await act({ op: 'writeFile', session, path: file.path, text, crlf: file.crlf, hash: saved.hash, force });
    setBusy(false);
    if (r?.changed) return setConfirm('timpa');
    if (r) { setSaved({ ...saved, text, hash: r.hash }); setDone(true); }
  };
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 }}>
        <Text style={[s.rowTitle, s.flex]} numberOfLines={1}>{file.name}</Text>
        <Act title="Tutup" onPress={close} />
        <Act title={busy ? 'Menyimpan…' : 'Simpan'} color={dirty ? undefined : c.muted} onPress={() => dirty && !busy && save(false)} />
      </View>
      {done && !dirty ? <Text style={[s.hintSmall, s.section, { color: c.good }]}>Tersimpan</Text> : null}
      <TextInput value={text} onChangeText={setText} multiline autoCapitalize="none" autoCorrect={false} spellCheck={false} accessibilityLabel={file.name}
        style={[MONO, { flex: 1, textAlignVertical: 'top', padding: 12, borderRadius: 16, backgroundColor: TERM_BG, color: TERM_FG, fontSize: 12 }]} />
      {confirm ? <ConfirmSheet title={confirm === 'timpa' ? 'File sudah berubah di server' : 'Buang perubahan?'} confirm={confirm === 'timpa' ? 'Timpa' : 'Buang'}
        message={confirm === 'timpa' ? 'Ada yang mengubahnya sejak kamu buka. Menimpa akan menghapus perubahan itu.' : 'Yang belum disimpan akan hilang.'}
        onCancel={() => setConfirm(null)} onConfirm={() => { const x = confirm; setConfirm(null); if (x === 'timpa') save(true); else onClose(); }} /> : null}
    </>
  );
}
