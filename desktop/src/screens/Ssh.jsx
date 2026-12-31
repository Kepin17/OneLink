// SSH: daftar server di kiri, lalu Terminal atau File Manager di kanan. Sambungannya dibuat proses utama (electron/ssh.js),
// jadi kunci dan kata sandi tidak pernah disimpan di antarmuka.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Badge, Button, Card, ConfirmDialog, Empty, Head, Input, Segmented, T, TextButton, color, radius, space } from '../ui.jsx';
import { address, checkProfile, emptyProfile, joinPath, parentPath, sortEntries, validName } from '../../../shared/ssh.js';
import { TERM_BG, TERM_FG, createVt, ctrl, keyBytes } from '../../../shared/vt.js';
import { formatSize } from '../search.js';
import { formatDate } from '../format.js';

const link = window.oneLink;
const ssh = (request) => link.ssh(request);
const MONO = '"DejaVu Sans Mono", Consolas, "Liberation Mono", monospace';
const CELL = { w: 7.83, h: 18 }; // ukuran satu huruf pada 13px
const MODES = [['terminal', 'Terminal'], ['files', 'File Manager']];

// Diingat selama aplikasi terbuka, supaya pindah menu tidak memutus sesi
const kept = { picked: null, live: null };

export default function Ssh({ act, setCatcher }) {
  const [profiles, setProfiles] = useState(null);
  const [picked, setPicked] = useState(kept.picked);
  const [form, setForm] = useState(null); // profil yang sedang ditambah atau diubah
  const [live, setLive] = useState(kept.live); // {id, session, mode, vt}
  const [ask, setAsk] = useState(null); // pertanyaan sebelum tersambung: kata sandi atau identitas server
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(null);
  kept.picked = picked;
  kept.live = live;

  useEffect(() => void (async () => setProfiles((await act(() => ssh({ op: 'list' })))?.profiles ?? []))(), []);
  const profile = profiles?.find((p) => p.id === picked) ?? profiles?.[0];

  const connect = async (p, mode, extra = {}) => {
    setBusy(true);
    const r = await act(() => ssh({ op: 'connect', id: p.id, ...extra }));
    setBusy(false);
    if (!r) return;
    if (r.need || r.hostKey) return setAsk({ ...r, profile: p, mode, extra });
    setAsk(null);
    setLive({ id: p.id, session: r.session, mode, vt: createVt(80, 24, { reply: (data) => ssh({ op: 'write', session: r.session, data }) }) });
  };
  const disconnect = () => {
    if (live) act(() => ssh({ op: 'close', session: live.session }));
    setLive(null);
  };
  const pick = (p) => {
    if (live && live.id !== p.id) disconnect();
    setForm(null);
    setPicked(p.id);
  };
  const save = async (p) => {
    const r = await act(() => ssh({ op: 'save', profile: p }), 'Server disimpan');
    if (!r) return;
    setProfiles(r.profiles);
    setPicked(r.id);
    setForm(null);
  };
  const remove = async (p) => {
    setRemoving(null);
    if (live?.id === p.id) disconnect();
    const r = await act(() => ssh({ op: 'remove', id: p.id }), 'Server dihapus');
    if (r) setProfiles(r.profiles);
  };

  const connected = live && profile && live.id === profile.id && !form;

  return (
    <View style={{ flex: 1, flexDirection: 'row', gap: space.m, minHeight: 0 }}>
      <Card style={{ width: 268, marginBottom: 0 }}>
        <Head title="SSH" aside={<TextButton title="Tambah" onPress={() => { setForm(emptyProfile()); }} />} />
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
      </Card>

      <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
        {form ? <Form initial={form} onSave={save} onCancel={() => setForm(null)} act={act} />
          : connected ? (
            <Card style={{ flex: 1, marginBottom: 0, minHeight: 0 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
                <View style={{ flex: 1, minWidth: 160 }}>
                  <T style={{ fontWeight: '600', fontSize: 15 }}>{profile.name}</T>
                  <T style={{ color: color.good, fontSize: 12.5 }}>Tersambung, {address(profile)}</T>
                </View>
                <Segmented label="Buka sebagai" options={MODES} value={live.mode} onChange={(mode) => setLive({ ...live, mode })} />
                <Button kind="ghost" title="Putuskan" onPress={disconnect} />
              </View>
              {live.mode === 'terminal'
                ? <Terminal live={live} onAgain={() => { disconnect(); connect(profile, 'terminal'); }} />
                : <Files session={live.session} act={act} setCatcher={setCatcher} />}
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
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.m }}>
                {[['terminal', 'terminal', 'Terminal', 'Ketik perintah langsung di server.'], ['files', 'folder', 'File Manager', 'Lihat, unggah, unduh, dan rapikan file.']].map(([mode, icon, title, hint]) => (
                  <Choice key={mode} tile label={title} disabled={busy} onPress={() => connect(profile, mode)}>
                    <Badge name={icon} size={44} />
                    <View style={{ flex: 1 }}>
                      <T style={{ fontWeight: '600', fontSize: 15 }}>{title}</T>
                      <T style={{ color: color.muted, fontSize: 12.5 }}>{hint}</T>
                    </View>
                  </Choice>
                ))}
              </View>
              {busy && <T style={{ color: color.muted }}>Menyambungkan…</T>}
            </Card>
          ) : profiles ? (
            <Card style={{ flex: 1, marginBottom: 0, justifyContent: 'center', alignItems: 'center' }}>
              <Empty icon="terminal" title="Belum ada server" hint="Tambah server, lalu buka sebagai Terminal atau File Manager." />
              <Button title="Tambah server" onPress={() => setForm(emptyProfile())} />
            </Card>
          ) : null}
      </View>

      {ask && <Ask ask={ask} busy={busy} onCancel={() => setAsk(null)} onAnswer={(extra) => connect(ask.profile, ask.mode, { ...ask.extra, ...extra })} />}
      {removing && (
        <ConfirmDialog title={`Hapus ${removing.name}?`} message="Data server ini dihapus dari oneLink. File di server dan berkas kuncimu tidak disentuh."
          onCancel={() => setRemoving(null)} onConfirm={() => remove(removing)} />
      )}
    </View>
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

const Field = ({ label, children, width, grow }) => (
  <View style={{ gap: 5, flexGrow: grow ? 1 : 0, flexBasis: grow ? 200 : 'auto', width }}>
    <T style={{ fontSize: 12.5, color: color.muted, fontWeight: '600' }}>{label}</T>
    <View style={{ flexDirection: 'row' }}>{children}</View>
  </View>
);

function Form({ initial, onSave, onCancel, act }) {
  const [p, setP] = useState(initial);
  const [problem, setProblem] = useState(null);
  const set = (key) => (value) => setP((old) => ({ ...old, [key]: value }));
  const submit = () => {
    const bad = checkProfile(p);
    setProblem(bad);
    if (!bad) onSave(p);
  };
  return (
    <Card style={{ marginBottom: 0 }}>
      <Head title={initial.id ? 'Ubah server' : 'Server baru'} />
      <Field label="Nama (boleh kosong)"><Input value={p.name} onChangeText={set('name')} placeholder="VPS utama" aria-label="Nama" /></Field>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.m }}>
        <Field label="Alamat server" grow><Input value={p.host} onChangeText={set('host')} placeholder="203.0.113.10 atau contoh.my.id" aria-label="Alamat server" autoFocus /></Field>
        <Field label="Port" width={110}><Input value={p.port} onChangeText={set('port')} placeholder="22" inputMode="numeric" aria-label="Port" /></Field>
      </View>
      <Field label="Nama pengguna"><Input value={p.user} onChangeText={set('user')} placeholder="root" aria-label="Nama pengguna" /></Field>
      <View style={{ gap: 8 }}>
        <T style={{ fontSize: 12.5, color: color.muted, fontWeight: '600' }}>Cara masuk</T>
        <Segmented label="Cara masuk" options={[['key', 'Kunci SSH'], ['password', 'Kata sandi']]} value={p.auth} onChange={set('auth')} />
        {p.auth === 'key' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.m, backgroundColor: color.tile }}>
            <Badge name="lock" size={36} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <T numberOfLines={1} style={{ fontWeight: '600' }}>{p.keyName || 'Belum ada kunci dipilih'}</T>
              <T numberOfLines={1} style={{ color: color.muted, fontSize: 12.5 }}>{p.keyPath || 'Berkas kunci privat, mis. ~/.ssh/id_ed25519'}</T>
            </View>
            <Button kind="ghost" title="Pilih berkas" onPress={async () => {
              const r = await act(() => ssh({ op: 'pickKey' }));
              if (r?.keyPath) setP((old) => ({ ...old, keyPath: r.keyPath, keyName: r.keyName }));
            }} />
          </View>
        ) : null}
        <T style={{ color: color.muted, fontSize: 12.5 }}>
          {p.auth === 'key' ? 'Berkas kunci tetap di tempatnya. Frasa sandi ditanyakan saat menyambung dan tidak disimpan.' : 'Kata sandi ditanyakan saat menyambung dan tidak disimpan.'}
        </T>
      </View>
      {problem && <T style={{ color: color.bad }}>{problem}</T>}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 12 }}>
        <Button kind="ghost" title="Batal" onPress={onCancel} />
        <Button title="Simpan" onPress={submit} />
      </View>
    </Card>
  );
}

/** Kata sandi, frasa sandi kunci, atau konfirmasi identitas server saat pertama tersambung. */
function Ask({ ask, busy, onCancel, onAnswer }) {
  const [secret, setSecret] = useState('');
  useEffect(() => setSecret(''), [ask]);
  const host = ask.hostKey;
  const send = () => secret && onAnswer({ [ask.need]: secret });
  return (
    <View dataSet={{ backdrop: 1 }} style={{ position: 'fixed', inset: 0, zIndex: 60, backgroundColor: 'rgba(0,0,0,0.32)', justifyContent: 'center', alignItems: 'center' }}>
      <View dataSet={{ sheet: 1 }} role="dialog" aria-label={host ? 'Identitas server' : 'Masuk'}
        style={{ backgroundColor: color.card, borderRadius: 24, padding: space.l, gap: space.m, width: 440, maxWidth: '92%' }}>
        <T style={{ fontWeight: '600', fontSize: 18, lineHeight: 25 }}>
          {host ? (host.changed ? 'Identitas server berubah' : 'Percaya server ini?') : ask.need === 'passphrase' ? 'Frasa sandi kunci' : `Kata sandi ${ask.profile.user}`}
        </T>
        {host ? (
          <>
            <T style={{ color: host.changed ? color.bad : color.muted }}>
              {host.changed ? 'Sidik jarinya tidak sama dengan yang tersimpan. Bisa karena server dipasang ulang, bisa juga ada yang menyamar.'
                : 'Ini pertama kalinya tersambung. Cocokkan sidik jari ini dengan milik servermu.'}
            </T>
            <T selectable style={{ fontFamily: MONO, fontSize: 12.5, padding: 12, borderRadius: radius.m, backgroundColor: color.tile }}>{host.fingerprint.replace(':', ':\n')}</T>
          </>
        ) : (
          <>
            {ask.wrong && <T style={{ color: color.bad }}>Belum cocok. Coba lagi.</T>}
            <Input value={secret} onChangeText={setSecret} secureTextEntry autoFocus aria-label="Kata sandi" onSubmitEditing={send} />
          </>
        )}
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 12 }}>
          <Button kind="ghost" title="Batal" onPress={onCancel} />
          <Button title={busy ? 'Menyambungkan…' : host ? (host.changed ? 'Ganti dan sambungkan' : 'Percaya dan sambungkan') : 'Sambungkan'} disabled={busy}
            onPress={host ? () => onAnswer({ trust: host.fingerprint }) : send} />
        </View>
      </View>
    </View>
  );
}

const SPECIAL = { Enter: 'enter', Backspace: 'backspace', Tab: 'tab', Escape: 'esc', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  Home: 'home', End: 'end', PageUp: 'pageup', PageDown: 'pagedown', Delete: 'delete', Insert: 'insert' };

function Terminal({ live, onAgain }) {
  const { vt, session } = live;
  const [, setTick] = useState(0);
  const [closed, setClosed] = useState(null);
  const box = useRef(null);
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
      <View onLayout={fit} style={{ flex: 1, minHeight: 260, backgroundColor: TERM_BG, borderRadius: radius.m, overflow: 'hidden' }}>
        <div ref={box} role="log" aria-label="Terminal" tabIndex={0} autoFocus onKeyDown={key} onPaste={(e) => send(e.clipboardData.getData('text'))}
          style={{ position: 'absolute', inset: 0, overflowY: 'auto', padding: '12px 14px', userSelect: 'text', cursor: 'text', outline: 'none' }}>
          {lines.map((spans, i) => (
            <T key={i} numberOfLines={1} style={{ fontFamily: MONO, fontSize: 13, lineHeight: CELL.h, color: TERM_FG, whiteSpace: 'pre' }}>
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
    setCatcher?.({ title: 'Lepas untuk mengunggah', hint: `File masuk ke ${folder.path || 'folder'} di server.`,
      take: (paths) => run('Mengunggah…', { op: 'upload', dir: folder.path, paths }, (r) => (r.count ? `${r.count} file terunggah` : null)) });
    return () => setCatcher?.(null);
  }, [folder.path]);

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
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', width: 208 }}>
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
