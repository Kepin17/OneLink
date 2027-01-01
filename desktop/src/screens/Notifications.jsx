// Notifikasi HP. Hanya di memori, tidak disimpan ke disk. Bisa dibalas jika app pengirim mendukung.
import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Chips, Input, SearchBar, T, TextButton, Title, color, space, useDebounced, Empty } from '../ui.jsx';
import { smartSearch } from '../search.js';
import { appId, appsFrom } from '../notes.js';
import { formatDate } from '../format.js';
import { Locked } from './Screen.jsx';

const link = window.oneLink;
const clock = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' });
const ago = (ms) => (Date.now() - ms < 60_000 ? 'baru saja' : Date.now() - ms < 864e5 ? clock.format(ms) : `${formatDate(ms)} ${clock.format(ms)}`);
const TABS = [['now', 'Terbaru'], ['history', 'Riwayat'], ['apps', 'Atur app']];

/** Kotak balasan yang muncul di bawah notifikasi setelah BALAS ditekan. */
function Reply({ note, act, close }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef(null);
  useEffect(() => input.current?.focus(), []);
  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    const ok = await act(async () => {
      await link.replyNotification(note.deviceId, note.key, text.trim());
      return true;
    }, `Balasan terkirim ke ${note.title || note.app}`);
    setBusy(false);
    if (ok) close();
  };
  return (
    <View dataSet={{ item: 1 }} style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 4 }}>
      <Input ref={input} value={text} onChangeText={setText} placeholder={`Balas ${note.title || note.app}…`} editable={!busy}
        onSubmitEditing={send} onKeyPress={(e) => e.nativeEvent.key === 'Escape' && close()} />
      <Button title={busy ? 'Mengirim…' : 'Kirim'} disabled={busy || !text.trim()} onPress={send} />
    </View>
  );
}

/** Riwayat yang bisa dicari: nama app, judul, isi, tanggal ("des"), dengan filter app. */
function History({ history }) {
  const [query, setQuery] = useState('');
  const [app, setApp] = useState('all');
  const q = useDebounced(query, 250);
  const apps = useMemo(() => [...new Map(history.map((n) => [appId(n), n.app || appId(n)])).entries()].slice(0, 8), [history]);
  const results = useMemo(() => {
    const items = history.filter((n) => app === 'all' || appId(n) === app).map((n) => ({ ...n, name: `${n.app} ${n.title} ${n.text}`, mtime: n.at }));
    return smartSearch(items, q);
  }, [history, q, app]);
  return (
    <>
      <Card>
        <SearchBar value={query} onChange={setQuery} placeholder="Cari di riwayat: app, pengirim, isi, atau tanggal" />
        {apps.length > 1 && <Chips options={[['all', 'Semua app'], ...apps]} value={app} onChange={setApp} />}
        <T style={{ color: color.muted, fontSize: 12 }}>Riwayat hanya disimpan selama Olyzano Link terbuka, paling banyak 500 notifikasi.</T>
      </Card>
      {results.length === 0 && <Card><T style={{ color: color.muted }}>{history.length ? 'Tidak ada yang cocok.' : 'Riwayat masih kosong.'}</T></Card>}
      {results.length > 0 && <Card style={{ gap: 0, paddingVertical: 4 }}>{results.slice(0, 200).map((n, i) => (
        <View key={n.key} dataSet={{ item: 1 }} style={{ paddingVertical: 12, borderTopWidth: i ? 1 : 0, borderColor: color.line, gap: 2 }}>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <T style={{ color: color.link, fontSize: 12, flex: 1 }}>
              {n.app}{n.muted ? ', dibisukan' : ''}{n.removed ? ', sudah dibaca di HP' : ''}
            </T>
            <T style={{ color: color.muted, fontSize: 11 }}>{ago(n.at)}</T>
          </View>
          {n.title ? <T style={{ fontWeight: '600' }}>{n.title}</T> : null}
          {n.text ? <T numberOfLines={2}>{n.text}</T> : null}
        </View>
      ))}</Card>}
    </>
  );
}

/** Bisukan atau nyalakan notifikasi per app. */
function AppSettings({ history, muted, setMuted }) {
  const [query, setQuery] = useState('');
  const q = useDebounced(query, 250);
  const apps = useMemo(() => smartSearch(appsFrom(history, muted).map((a) => ({ ...a, label: a.name, name: `${a.name} ${a.id}` })), q), [history, muted, q]);
  return (
    <>
      <Card>
        <SearchBar value={query} onChange={setQuery} placeholder="Cari app" />
        <T style={{ color: color.muted, fontSize: 12 }}>App yang dibisukan tidak memunculkan notifikasi di komputer, tapi tetap tercatat di Riwayat. App muncul di sini setelah mengirim notifikasi.</T>
      </Card>
      {apps.length === 0 && <Card><T style={{ color: color.muted }}>{query ? 'Tidak ada yang cocok.' : 'Belum ada app yang mengirim notifikasi.'}</T></Card>}
      {apps.length > 0 && (
        <Card style={{ gap: 0, paddingVertical: space.s }}>
          {apps.map((a) => (
            <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 }}>
              <View style={{ flex: 1 }}>
                <T style={{ fontWeight: a.muted ? '400' : '600', color: a.muted ? color.muted : color.text }}>{a.label}</T>
                <T style={{ color: color.muted, fontSize: 12 }}>{a.muted ? 'Dibisukan' : 'Aktif'}{a.count ? `, ${a.count} notifikasi` : ''}</T>
              </View>
              <TextButton title={a.muted ? 'Nyalakan' : 'Bisukan'} onPress={() => setMuted(a.id, !a.muted)} />
            </View>
          ))}
        </Card>
      )}
    </>
  );
}

export default function Notifications({ device, devices = [], multi, notes, clearNotes, dismissNote, history = [], muted = [], setMuted, act }) {
  // Dengan beberapa HP, tiap notifikasi diberi nama HP pengirimnya
  const from = (n) => (multi ? `, ${devices.find((d) => d.id === n.deviceId)?.model ?? 'HP lain'}` : '');
  const [replying, setReplying] = useState(null); // key notifikasi yang sedang dibalas
  const [tab, setTab] = useState('now');

  return (
    <View>
      <Title hint="Aktifkan akses notifikasi di app Olyzano Link pada HP.">Notifikasi</Title>
      {!device ? <Locked /> : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
            <View style={{ flex: 1 }}><Chips options={TABS} value={tab} onChange={setTab} /></View>
            {tab === 'now' && notes.length > 0 && <Button kind="ghost" title="Bersihkan" onPress={clearNotes} />}
          </View>
          {tab === 'history' && <History history={history} />}
          {tab === 'apps' && <AppSettings history={history} muted={muted} setMuted={setMuted} />}
          {tab === 'now' && notes.length === 0 && <Card><Empty icon="bell" title="Belum ada notifikasi" hint="Notifikasi baru dari HP tampil di sini dan bisa dibalas langsung." /></Card>}
          {tab === 'now' && notes.map((n) => (
            <Card key={n.key} style={{ gap: 2, paddingBottom: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <T style={{ color: color.link, fontSize: 12, flex: 1 }}>{n.app}{from(n)}</T>
                {n.at ? <T style={{ color: color.muted, fontSize: 11 }}>{ago(n.at)}</T> : null}
              </View>
              {n.title ? <T style={{ fontWeight: '600' }}>{n.title}</T> : null}
              {n.text ? <T>{n.text}</T> : null}
              <View style={{ flexDirection: 'row', gap: 4, marginTop: 6, marginLeft: -8 }}>
                {n.canReply && replying !== n.key && <TextButton title="Balas" onPress={() => setReplying(n.key)} />}
                {replying === n.key && <TextButton title="Batal" onPress={() => setReplying(null)} />}
                <TextButton title="Hapus" onPress={() => dismissNote(n.key)} />
                <TextButton title="Bisukan app" onPress={() => setMuted(appId(n), true)} />
              </View>
              {replying === n.key && <Reply note={n} act={act} close={() => setReplying(null)} />}
            </Card>
          ))}
        </>
      )}
    </View>
  );
}
