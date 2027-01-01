// SSH: daftar server di kiri; setelah masuk, isi server di kanan (beranda, terminal, file, dan fitur lain).
// Sambungannya dibuat proses utama (electron/ssh.js) dan tetap hidup saat pindah menu, sampai diputuskan.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Badge, Boxed, Button, Card, Cell, Icon, ConfirmDialog, Empty, Head, Input, Segmented, T, TextButton, color, radius, space } from '../ui.jsx';
import { address, canEdit, checkProfile, cleanCommands, emptyProfile, joinPath, parentPath, sortEntries, validName } from '../../../shared/ssh.js';
import { PANELS } from '../../../shared/tools.js';
import { TERM_BG, TERM_FG, createVt, ctrl, keyBytes } from '../../../shared/vt.js';
import { formatSize } from '../search.js';
import { formatDate } from '../format.js';
import { Dialog, Fleet, FormDialog, MONO, Output, Panel, ServerHome, Stats } from './SshServer.jsx';

const link = window.oneLink;
const ssh = (request) => link.ssh(request);
const CELL = { w: 7.83, h: 18 }; // ukuran satu huruf pada 13px
// Diingat selama aplikasi terbuka, supaya pindah menu tidak memutus sesi
const kept = { picked: null, live: null, sudo: { current: '' } };
const TITLES = { terminal: 'Terminal', files: 'File Manager', stats: 'Pantau', ...Object.fromEntries(Object.entries(PANELS).map(([id, p]) => [id, p.title])) };

export default function Ssh({ act, setCatcher }) {
  const [profiles, setProfiles] = useState(null);
  const [picked, setPicked] = useState(kept.picked);
  const [form, setForm] = useState(null); // profil yang sedang ditambah atau diubah
  const [live, setLive] = useState(kept.live); // {id, session, page, info, vt}
  const [ask, setAsk] = useState(null); // yang ditanyakan sebelum tersambung
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [fleet, setFleet] = useState(false);
  const sudo = kept.sudo;
  kept.picked = picked;
  kept.live = live;

  useEffect(() => void (async () => setProfiles((await act(() => ssh({ op: 'list' })))?.profiles ?? []))(), []);
  const profile = profiles?.find((p) => p.id === picked) ?? profiles?.[0];

  /** Tanyakan lewat formulir; hasilnya null kalau dibatalkan. */
  const prompt = (options) => new Promise((done) => setAsk({ ...options, done: (v) => { setAsk(null); done(v); } }));

  /** Masuk ke server: tanyakan hanya yang belum tersimpan, sampai tersambung. Hasil: id sesi, atau null. */
  const login = async (p) => {
    let extra = {};
    for (;;) {
      setBusy(true);
      const why = await act(() => ssh({ op: 'connect', id: p.id, ...extra }));
      setBusy(false);
      if (!why) return null;
      if (why.session) return why.session;
      if (why.hostKey) {
        if (!(await prompt({ host: why.hostKey }))) return null;
        extra.trust = why.hostKey.fingerprint;
      } else {
        const v = await prompt({
          title: `Masuk ke ${p.name}`, error: why.wrong ? 'Belum cocok. Coba lagi.' : null,
          fields: [{ key: why.need, label: why.need === 'passphrase' ? 'Frasa sandi kunci' : `Kata sandi ${p.user} di server`, type: 'password' }, { key: 'remember', label: 'Ingat di komputer ini', type: 'switch', value: true }],
        });
        if (!v) return null;
        extra = { ...extra, ...v };
      }
    }
  };

  const connect = async (p) => {
    const id = await login(p);
    if (!id) return;
    sudo.current = '';
    setLive({ id: p.id, session: id, page: 'home', info: null, vt: createVt(80, 24, { reply: (data) => ssh({ op: 'write', session: id, data }).catch(() => {}) }) });
  };
  const disconnect = () => {
    if (live) act(() => ssh({ op: 'close', session: live.session }));
    sudo.current = '';
    setLive(null);
  };

  const pick = (p) => {
    if (live && live.id !== p.id) disconnect();
    setFleet(false);
    setForm(null);
    setPicked(p.id);
  };
  const save = async (p, enter) => {
    const r = await act(() => ssh({ op: 'save', profile: p }), 'Server disimpan');
    if (!r) return;
    setProfiles(r.profiles);
    setPicked(r.id);
    setForm(null);
    if (enter) connect(r.profiles.find((x) => x.id === r.id));
  };
  const remove = async (p) => {
    setRemoving(null);
    const r = await act(() => ssh({ op: 'remove', id: p.id }), 'Server dihapus');
    if (!r) return;
    if (live?.id === p.id) setLive(null);
    setProfiles(r.profiles);
  };

  const connected = live && profile && live.id === profile.id && !form;
  const open = (page, info) => setLive((now) => ({ ...now, page, info: info ?? now.info }));

  return (
    <View style={{ flex: 1, flexDirection: 'row', gap: space.m, minHeight: 0 }}>
      <Card style={{ width: 264, marginBottom: 0 }}>
        <Head title="SSH" aside={<TextButton title="Tambah" onPress={() => setForm(emptyProfile())} />} />
        <View style={{ gap: 4 }}>
          {profiles?.map((p) => {
            const on = !form && p.id === profile?.id;
            return (
              <View key={p.id} dataSet={{ item: 1 }}>
                <Choice onPress={() => pick(p)} label={`Buka ${p.name}`} on={on}>
                  <Badge name="terminal" size={36} solid={live?.id === p.id} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <T numberOfLines={1} style={{ fontWeight: '600', fontSize: 13.5 }}>{p.name}</T>
                    <T numberOfLines={1} style={{ color: color.muted, fontSize: 12 }}>{address(p)}</T>
                  </View>
                </Choice>
              </View>
            );
          })}
          {profiles?.length === 0 && <T style={{ color: color.muted, fontSize: 13 }}>Belum ada server.</T>}
        </View>
        {profiles?.length > 1 && <View style={{ flexDirection: 'row', paddingTop: 8 }}><TextButton title="Cek semua server" onPress={() => { setForm(null); setFleet(true); }} /></View>}
      </Card>

      <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
        {form ? <Form initial={form} onSave={save} onCancel={() => setForm(null)} act={act} />
          : fleet ? <Card style={{ flex: 1, marginBottom: 0, minHeight: 0 }}><Fleet ssh={ssh} profiles={profiles} onClose={() => setFleet(false)} onOpen={(p) => { pick(p); if (!live || live.id !== p.id) connect(p); }} /></Card>
          : connected ? (
            <Card style={{ flex: 1, marginBottom: 0, minHeight: 0 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
                {live.page !== 'home' && <Button kind="ghost" title="Beranda" onPress={() => open('home')} />}
                <View style={{ flex: 1, minWidth: 160 }}>
                  <T style={{ fontWeight: '600', fontSize: 15 }}>{live.page === 'home' ? profile.name : TITLES[live.page]}</T>
                  <T style={{ color: color.good, fontSize: 12.5 }}>Tersambung, {address(profile)}</T>
                </View>
                <Button kind="ghost" title="Putuskan" onPress={disconnect} />
              </View>
              {live.page === 'home' ? <ServerHome ssh={ssh} session={live.session} onOpen={open} />
                : live.page === 'terminal' ? <Terminal live={live} profile={profile} act={act} onCommands={setProfiles} onAgain={() => { disconnect(); connect(profile); }} />
                  : live.page === 'files' ? <Files session={live.session} act={act} setCatcher={setCatcher} />
                    : live.page === 'stats' ? <Stats ssh={ssh} session={live.session} />
                      : <Panel key={live.page} id={live.page} ssh={ssh} session={live.session} profile={profile} info={live.info} act={act} sudo={sudo}
                        others={profiles.filter((p) => p.id !== profile.id)} connectOther={(id) => login(profiles.find((p) => p.id === id))} />}
            </Card>
          ) : profile ? (
            <Card style={{ marginBottom: 0, gap: space.l }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <Badge name="terminal" size={46} solid />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T style={{ fontWeight: '600', fontSize: 18, lineHeight: 25 }}>{profile.name}</T>
                  <T style={{ color: color.muted, fontSize: 13 }}>{address(profile)}, {profile.auth === 'key' ? `kunci ${profile.keyName || 'SSH'}` : 'kata sandi'}</T>
                </View>
                <TextButton title="Ubah" onPress={() => setForm({ ...profile, port: String(profile.port) })} />
                <TextButton title="Hapus" onPress={() => setRemoving(profile)} />
              </View>
              <View style={{ flexDirection: 'row' }}><Button title={busy ? 'Menyambungkan…' : 'Masuk'} disabled={busy} onPress={() => connect(profile)} /></View>
              <T style={{ color: color.muted, fontSize: 12.5 }}>Setelah masuk, yang tampil mengikuti isi server ini.</T>
            </Card>
          ) : profiles ? (
            <Card style={{ flex: 1, marginBottom: 0, justifyContent: 'center', alignItems: 'center' }}>
              <Empty icon="terminal" title="Belum ada server" hint="Tambah server, lalu masuk dengan kunci SSH atau kata sandi." />
              <Button title="Tambah server" onPress={() => setForm(emptyProfile())} />
            </Card>
          ) : null}
      </View>

      {ask?.fields && <FormDialog key={`${ask.title}${ask.error}${ask.fields.length}`} title={ask.title} fields={ask.fields} error={ask.error} submit="Lanjutkan" onSubmit={ask.done} onCancel={() => ask.done(null)} />}
      {ask?.host && <HostKey host={ask.host} onDone={ask.done} />}
      {removing && (
        <ConfirmDialog title={`Hapus ${removing.name}?`} message="Data server ini dihapus dari Olyzano Link. File di server dan berkas kuncimu tidak disentuh."
          onCancel={() => setRemoving(null)} onConfirm={() => remove(removing)} />
      )}
    </View>
  );
}

/** Konfirmasi identitas server saat pertama tersambung, atau saat berubah. */
function HostKey({ host, onDone }) {
  return (
    <Dialog title={host.changed ? 'Identitas server berubah' : 'Percaya server ini?'}>
      <T style={{ color: host.changed ? color.bad : color.muted }}>
        {host.changed ? 'Sidik jarinya tidak sama dengan yang tersimpan. Bisa karena server dipasang ulang, bisa juga ada yang menyamar.'
          : 'Ini pertama kalinya tersambung. Cocokkan sidik jari ini dengan milik servermu.'}
      </T>
      <T selectable style={{ fontFamily: MONO, fontSize: 12.5, padding: 12, borderRadius: radius.m, backgroundColor: color.tile }}>{host.fingerprint.replace(':', ':\n')}</T>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 12 }}>
        <Button kind="ghost" title="Batal" onPress={() => onDone(null)} />
        <Button title={host.changed ? 'Ganti dan sambungkan' : 'Percaya dan sambungkan'} onPress={() => onDone(true)} />
      </View>
    </Dialog>
  );
}

/** Baris atau kotak yang bisa diklik. */
function Choice({ children, onPress, label, on, tile, disabled }) {
  return (
    <Pressable role="button" aria-label={label} disabled={disabled} onPress={onPress}
      style={({ hovered }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: tile ? radius.l : radius.m,
        padding: tile ? 18 : 8, flexGrow: tile ? 1 : 0, flexBasis: tile ? 240 : 'auto', opacity: disabled ? 0.5 : 1,
        backgroundColor: on ? color.wash : tile || hovered ? color.tile : 'transparent' })}>
      {children}
    </Pressable>
  );
}

function Form({ initial, onSave, onCancel, act }) {
  const [p, setP] = useState(initial);
  const [problem, setProblem] = useState(null);
  const set = (key) => (value) => setP((old) => ({ ...old, [key]: value }));
  const submit = (enter) => {
    const bad = checkProfile(p);
    setProblem(bad);
    if (!bad) onSave(p, enter);
  };
  return (
    <Card style={{ marginBottom: 0 }}>
      <Head title={initial.id ? 'Ubah server' : 'Server baru'} />
      <View style={{ gap: 6 }}>
        <T style={{ fontWeight: '600' }}>Server</T>
        <Boxed>
          <Cell icon="text" label="Nama (boleh kosong)" value={p.name} onChangeText={set('name')} placeholder="VPS utama" />
          <View style={{ flexDirection: 'row' }}>
            <Cell icon="link" label="Alamat server" value={p.host} onChangeText={set('host')} placeholder="203.0.113.10 atau contoh.my.id" autoFocus style={{ flex: 1 }} />
            <Cell label="Port" value={p.port} onChangeText={set('port')} placeholder="22" inputMode="numeric" style={{ width: 96, borderLeftWidth: 1, borderLeftColor: color.line }} />
          </View>
          <Cell icon="user" label="Nama pengguna" value={p.user} onChangeText={set('user')} placeholder="root" />
        </Boxed>
      </View>
      <View style={{ gap: 8 }}>
        <T style={{ fontWeight: '600' }}>Cara masuk</T>
        <View role="radiogroup" aria-label="Cara masuk" style={{ flexDirection: 'row', gap: 10 }}>
          {[['key', 'unlock', 'Kunci SSH', 'Lebih aman'], ['password', 'lock', 'Kata sandi', 'Ditanya saat masuk']].map(([id, icon, title, hint]) => (
            <Pressable key={id} role="radio" aria-checked={p.auth === id} onPress={() => set('auth')(id)}
              style={{ flex: 1, gap: 2, padding: 12, borderRadius: 14, borderWidth: 2, borderColor: p.auth === id ? color.accent : color.line, backgroundColor: p.auth === id ? color.wash : 'transparent' }}>
              <Icon name={icon} size={20} />
              <T style={{ fontWeight: '600' }}>{title}</T>
              <T style={{ color: color.muted, fontSize: 12 }}>{hint}</T>
            </Pressable>
          ))}
        </View>
        {p.auth === 'key' ? (
          <Pressable role="button" aria-label="Pilih berkas kunci" onPress={async () => {
              const r = await act(() => ssh({ op: 'pickKey' }));
              if (r?.keyPath) setP((old) => ({ ...old, keyPath: r.keyPath, keyName: r.keyName }));
            }}
            style={({ hovered }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14, borderWidth: 1.5, borderStyle: p.keyPath ? 'solid' : 'dashed', borderColor: color.line, backgroundColor: hovered ? color.tile : 'transparent' })}>
            <Badge name="folder" size={36} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <T numberOfLines={1} style={{ fontWeight: '600' }}>{p.keyName || 'Pilih berkas kunci'}</T>
              <T numberOfLines={1} style={{ color: color.muted, fontSize: 12.5 }}>{p.keyPath || 'Berkas kunci privat, mis. ~/.ssh/id_ed25519'}</T>
            </View>
            {p.keyPath ? <T style={{ color: color.link, fontWeight: '600', fontSize: 13 }}>Ganti</T> : null}
          </Pressable>
        ) : null}
        <T style={{ color: color.muted, fontSize: 12.5 }}>
          {p.auth === 'key' ? 'Berkas kunci tetap di tempatnya. Frasa sandinya ditanyakan sekali, lalu bisa diingat terkunci di komputer ini.' : 'Kata sandi ditanyakan sekali, lalu bisa diingat terkunci di komputer ini.'}
        </T>
      </View>
      {problem && <T style={{ color: color.bad }}>{problem}</T>}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 12 }}>
        <Button kind="ghost" title="Batal" onPress={onCancel} />
        <Button kind="ghost" title="Simpan" onPress={() => submit(false)} />
        <Button title="Simpan dan masuk" onPress={() => submit(true)} />
      </View>
    </Card>
  );
}

const SPECIAL = { Enter: 'enter', Backspace: 'backspace', Tab: 'tab', Escape: 'esc', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  Home: 'home', End: 'end', PageUp: 'pageup', PageDown: 'pagedown', Delete: 'delete', Insert: 'insert' };

function Terminal({ live, profile, act, onCommands, onAgain }) {
  const { vt, session } = live;
  const [, setTick] = useState(0);
  const [closed, setClosed] = useState(null);
  const box = useRef(null);
  const [editing, setEditing] = useState(false);
  const [reading, setReading] = useState(null); // salinan keluaran terminal untuk dibaca dengan rapi
  const saveCommands = async (commands) => {
    const r = await act(() => ssh({ op: 'commands', session, commands: cleanCommands(commands) }));
    if (r) onCommands(r.profiles);
  };
  const send = (data) => data && ssh({ op: 'write', session, data }).catch(() => {});

  // Baca keluaran server terus-menerus selama tampilan ini terbuka
  useEffect(() => {
    let on = true;
    (async () => {
      while (on) {
        const r = await ssh({ op: 'read', session }).catch((e) => ({ closed: true, data: '', error: e.message }));
        if (!on) { if (r.data) vt.write(r.data); return; }
        if (r.data) { vt.write(r.data); setTick((n) => n + 1); }
        if (r.closed) { setClosed(r.error || 'Sesi terminal berakhir.'); return; }
      }
    })();
    return () => { on = false; };
  }, [session]);

  // Selalu ikuti baris terbawah
  const lines = vt.lines();
  useEffect(() => { const el = box.current; if (el) el.scrollTop = el.scrollHeight; });

  const fit = useCallback((e) => {
    const { width, height } = e.nativeEvent.layout;
    const cols = Math.floor((width - 28) / CELL.w), rows = Math.floor((height - 24) / CELL.h);
    if (cols < 20 || rows < 5 || (cols === vt.cols && rows === vt.rows)) return;
    vt.resize(cols, rows);
    ssh({ op: 'resize', session, cols, rows }).catch(() => {});
    setTick((n) => n + 1);
  }, [session]);

  const key = (e) => {
    if (e.ctrlKey && e.shiftKey) { // salin dan tempel seperti terminal biasa
      if (e.key.toLowerCase() === 'v') { e.preventDefault(); navigator.clipboard.readText().then(send); }
      if (e.key.toLowerCase() === 'c') { e.preventDefault(); navigator.clipboard.writeText(String(window.getSelection())); }
      return;
    }
    const data = SPECIAL[e.key] ? keyBytes(SPECIAL[e.key], vt.appCursor)
      : e.key.length !== 1 ? '' : e.ctrlKey ? ctrl(e.key) : e.altKey ? `\x1b${e.key}` : e.key;
    if (!data) return;
    e.preventDefault();
    send(data);
  };

  return (
    <View style={{ flex: 1, minHeight: 0, gap: 8 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        {profile.commands?.map((c) => <Button key={c.label} kind="ghost" title={c.label} onPress={() => { send(`${c.command}\r`); box.current?.focus(); }} />)}
        <TextButton title={profile.commands?.length ? 'Atur perintah' : 'Tambah perintah favorit'} onPress={() => setEditing(true)} />
        <View style={{ flex: 1 }} />
        <TextButton title="Baca dengan rapi" onPress={() => setReading(vt.text())} />
      </View>
      {reading !== null && <Output title="Keluaran terminal" text={reading} onClose={() => setReading(null)} />}
      {editing && (
        <FormDialog title="Perintah favorit" submit="Simpan" note="Satu baris untuk tiap perintah, ditulis nama = perintah. Ketuk sekali untuk menjalankannya."
          fields={[{ key: 'list', label: 'Daftar', type: 'area', rows: 8, placeholder: 'Restart web = sudo systemctl restart nginx\nLog = tail -n 50 /var/log/syslog',
            value: (profile.commands ?? []).map((c) => `${c.label} = ${c.command}`).join('\n') }]}
          onCancel={() => setEditing(false)}
          onSubmit={(v) => { setEditing(false); saveCommands(v.list.split('\n').map((l) => { const i = l.indexOf(' = '); return i < 0 ? { command: l } : { label: l.slice(0, i), command: l.slice(i + 3) }; })); }} />
      )}
      <View onLayout={fit} style={{ flex: 1, minHeight: 260, backgroundColor: TERM_BG, borderRadius: radius.m, overflow: 'hidden' }}>
        <div ref={box} role="log" aria-label="Terminal" tabIndex={0} autoFocus onKeyDown={key} onPaste={(e) => send(e.clipboardData.getData('text'))}
          style={{ position: 'absolute', inset: 0, overflowY: 'auto', padding: '12px 14px', userSelect: 'text', cursor: 'text', outline: 'none' }}>
          {lines.map((spans, i) => (
            <T key={i} numberOfLines={1} style={{ display: 'block', height: CELL.h, fontFamily: MONO, fontSize: 13, lineHeight: CELL.h, color: TERM_FG, whiteSpace: 'pre' }}>
              {spans.length ? spans.map((s, j) => (
                <T key={j} style={{ fontFamily: MONO, fontSize: 13, lineHeight: CELL.h, color: s.fg ?? TERM_FG, backgroundColor: s.bg ?? 'transparent', fontWeight: s.bold ? '700' : '400' }}>{s.text}</T>
              )) : ' '}
            </T>
          ))}
        </div>
      </View>
      {closed ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <T style={{ flex: 1, color: color.muted }}>{closed}</T>
          <Button title="Sambungkan lagi" onPress={onAgain} />
        </View>
      ) : <T style={{ color: color.muted, fontSize: 12 }}>Klik terminal untuk mengetik. Salin Ctrl+Shift+C, tempel Ctrl+Shift+V.</T>}
    </View>
  );
}

function Files({ session, act, setCatcher }) {
  const [folder, setFolder] = useState({ path: '', items: null });
  const [name, setName] = useState(null); // {value, from}: folder baru atau ganti nama
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(null);
  const [edit, setEdit] = useState(null); // {path, name, text, original, crlf, hash}

  const openFile = async (f) => {
    setBusy('Membuka…');
    const file = joinPath(folder.path, f.name);
    const r = await act(() => ssh({ op: 'readFile', session, path: file }));
    setBusy(null);
    if (r) setEdit({ path: file, name: f.name, original: r.text, ...r });
  };

  const open = useCallback(async (path) => {
    const r = await act(() => ssh({ op: 'ls', session, path }));
    if (r) setFolder(r);
  }, [session]);
  useEffect(() => void open(''), [open]);

  const run = async (label, request, done) => {
    setBusy(label);
    const r = await act(() => ssh({ session, ...request }), done);
    setBusy(null);
    if (r) await open(folder.path);
  };
  const submit = () => {
    const value = name.value.trim();
    if (!validName(value)) return act(async () => { throw new Error('Nama tidak boleh kosong atau berisi /'); });
    setName(null);
    if (name.from) return run('Mengganti nama…', { op: 'rename', path: joinPath(folder.path, name.from), to: joinPath(folder.path, value) });
    return run('Membuat folder…', { op: 'mkdir', path: joinPath(folder.path, value) });
  };
  const items = folder.items ? sortEntries(folder.items) : [];
  // File yang diseret ke jendela diunggah ke folder server yang terbuka, bukan dikirim ke HP
  useEffect(() => {
    if (edit) return undefined;
    setCatcher?.({ title: 'Lepas untuk mengunggah', hint: `File masuk ke ${folder.path || 'folder'} di server.`,
      take: (paths) => run('Mengunggah…', { op: 'upload', dir: folder.path, paths }, (r) => (r.count ? `${r.count} file terunggah` : null)) });
    return () => setCatcher?.(null);
  }, [folder.path, Boolean(edit)]);
  if (edit) return <Editor session={session} act={act} file={edit} onClose={() => { setEdit(null); open(folder.path); }} />;

  return (
    <View style={{ flex: 1, minHeight: 0, gap: 8 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <Button kind="ghost" title="Naik" disabled={!folder.path || folder.path === '/'} onPress={() => open(parentPath(folder.path))} />
        <T numberOfLines={1} style={{ flex: 1, minWidth: 140, fontFamily: MONO, fontSize: 12.5 }}>{folder.path || '…'}</T>
        <TextButton title="Muat ulang" onPress={() => open(folder.path)} />
        <TextButton title="Folder baru" onPress={() => setName({ value: '' })} />
        <Button title="Unggah" disabled={Boolean(busy)} onPress={() => run('Mengunggah…', { op: 'upload', dir: folder.path }, (r) => (r.count ? `${r.count} file terunggah` : null))} />
      </View>
      {name && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Input value={name.value} onChangeText={(value) => setName({ ...name, value })} onSubmitEditing={submit} autoFocus
            placeholder={name.from ? `Nama baru untuk ${name.from}` : 'Nama folder baru'} aria-label="Nama" />
          <Button kind="ghost" title="Batal" onPress={() => setName(null)} />
          <Button title={name.from ? 'Ganti nama' : 'Buat'} onPress={submit} />
        </View>
      )}
      {busy && <T style={{ color: color.muted }}>{busy}</T>}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        {!folder.items && <T style={{ color: color.muted }}>Memuat…</T>}
        {folder.items?.length === 0 && <T style={{ color: color.muted }}>Folder kosong.</T>}
        {items.map((f, i) => (
          <View key={f.name} dataSet={{ item: 1 }} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6, borderTopWidth: i ? 1 : 0, borderColor: color.line }}>
            <Badge name={f.dir ? 'folder' : 'text'} size={32} />
            <Pressable role="button" aria-label={f.name} disabled={!f.dir} onPress={() => open(joinPath(folder.path, f.name))} style={{ flex: 1, minWidth: 0 }}>
              <T numberOfLines={1} style={{ fontWeight: f.dir ? '600' : '400' }}>{f.name}</T>
            </Pressable>
            <T style={{ width: 80, fontSize: 12.5, color: color.muted, textAlign: 'right' }}>{f.dir ? '' : formatSize(f.size)}</T>
            <T style={{ width: 112, fontSize: 12.5, color: color.muted, textAlign: 'right' }}>{formatDate(f.mtime)}</T>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', width: 280 }}>
              {canEdit(f) && <TextButton title="Edit" onPress={() => openFile(f)} />}
              {!f.dir && <TextButton title="Unduh" onPress={async () => { setBusy('Mengunduh…'); await act(() => ssh({ op: 'download', session, path: joinPath(folder.path, f.name) }), (r) => (r.saved ? `Disimpan: ${r.saved}` : null)); setBusy(null); }} />}
              <TextButton title="Ganti nama" onPress={() => setName({ value: f.name, from: f.name })} />
              <TextButton title="Hapus" onPress={() => setRemoving(f)} />
            </View>
          </View>
        ))}
      </div>
      {removing && (
        <ConfirmDialog title={`Hapus ${removing.name}?`} message={removing.dir ? 'Folder hanya bisa dihapus kalau sudah kosong. Ini tidak bisa dibatalkan.' : 'File ini dihapus dari server dan tidak bisa dikembalikan.'}
          onCancel={() => setRemoving(null)}
          onConfirm={() => { const f = removing; setRemoving(null); run('Menghapus…', { op: 'delete', path: joinPath(folder.path, f.name), dir: f.dir }); }} />
      )}
    </View>
  );
}

/** Edit file teks langsung di server. */
function Editor({ session, act, file, onClose }) {
  const [text, setText] = useState(file.text);
  const [saved, setSaved] = useState(file);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(null); // 'timpa' atau 'tutup'
  const dirty = text !== saved.text;
  const save = async (force) => {
    setBusy(true);
    const r = await act(() => ssh({ op: 'writeFile', session, path: file.path, text, crlf: file.crlf, hash: saved.hash, force }), (v) => (v.changed ? null : 'File disimpan'));
    setBusy(false);
    if (r?.changed) return setConfirm('timpa');
    if (r) setSaved({ ...saved, text, hash: r.hash });
  };
  return (
    <View style={{ flex: 1, minHeight: 0, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <T numberOfLines={1} style={{ flex: 1, fontFamily: MONO, fontSize: 12.5 }}>{file.path}{dirty ? ' (belum disimpan)' : ''}</T>
        <Button kind="ghost" title="Tutup" onPress={() => (dirty ? setConfirm('tutup') : onClose())} />
        <Button title={busy ? 'Menyimpan…' : 'Simpan'} disabled={busy || !dirty} onPress={() => save(false)} />
      </View>
      <textarea aria-label={file.name} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false}
        onKeyDown={(e) => { if (e.ctrlKey && e.key === 's') { e.preventDefault(); if (dirty) save(false); } }}
        style={{ flex: 1, minHeight: 260, resize: 'none', border: 0, outline: 'none', borderRadius: radius.m, padding: 12, backgroundColor: TERM_BG, color: TERM_FG, fontFamily: MONO, fontSize: 13, whiteSpace: 'pre', tabSize: 4 }} />
      {confirm && (
        <ConfirmDialog title={confirm === 'timpa' ? 'File sudah berubah di server' : 'Buang perubahan?'} confirm={confirm === 'timpa' ? 'Timpa' : 'Buang'}
          message={confirm === 'timpa' ? 'Ada yang mengubahnya sejak kamu buka. Menimpa akan menghapus perubahan itu.' : 'Yang belum disimpan akan hilang.'}
          onCancel={() => setConfirm(null)} onConfirm={() => { const c = confirm; setConfirm(null); if (c === 'timpa') save(true); else onClose(); }} />
      )}
    </View>
  );
}
