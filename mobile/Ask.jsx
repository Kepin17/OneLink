// Ask AI di HP: riwayat yang sama dengan Ask AI OneDesk di laptop, dan pertanyaan baru dari sini.
// Laptop yang bertanya ke penyedianya (tanya_hp.py di OneDesk), jadi kunci API tidak pernah ada di HP.
// Berkas ini dan App.jsx saling mengimpor, sama seperti Links.jsx.
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Act, Button, Card, FullHead, Icon, Notice, Row, useUi } from './App';
import { MONO, ask as send_, usePoll } from './Agent';

const ask = (request) => send_({ to: 'ask', ...request });

export function AskPage({ onClose, online }) {
  const { s } = useUi();
  const [chat, setChat] = useState(null); // null: daftarnya, 0: obrolan baru
  const back = useCallback(() => (chat === null ? onClose() : setChat(null)), [chat, onClose]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => sub.remove();
  }, [back]);
  return (
    <KeyboardAvoidingView behavior="padding" style={s.presenter}>
      {chat === null ? <List online={online} onBack={back} onOpen={setChat} /> : <Chat first={chat} online={online} onBack={back} />}
    </KeyboardAvoidingView>
  );
}

function when(at) {
  const d = new Date(at), today = new Date(), days = Math.round((new Date(today).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
  const clock = `${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}`;
  return days === 0 ? clock : days === 1 ? `Kemarin, ${clock}` : d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', ...(d.getFullYear() !== today.getFullYear() && { year: 'numeric' }) });
}

function List({ online, onBack, onOpen }) {
  const { s, c } = useUi();
  const [find, setFind] = useState('');
  const [asked, setAsked] = useState('');
  useEffect(() => { const id = setTimeout(() => setAsked(find.trim()), 350); return () => clearTimeout(id); }, [find]);
  const [got] = usePoll({ to: 'ask', do: 'list', find: asked }, 10_000);
  return (
    <>
      <FullHead title="Ask AI" onClose={onBack} />
      {!online || got?.lost ? <Notice text={got?.lost ?? 'Laptop tidak terhubung.'} /> : null}
      {got?.problem ? <Notice text={got.problem} /> : null}
      <TextInput value={find} onChangeText={setFind} maxLength={100} placeholder="Cari obrolan" placeholderTextColor={c.muted} accessibilityLabel="Cari obrolan" returnKeyType="search"
        style={{ minHeight: 48, borderRadius: 24, paddingHorizontal: 18, color: c.text, fontSize: 15, backgroundColor: c.card }} />
      <ScrollView style={s.flex} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        {!got ? <Text style={[s.hint, s.section]}>Membaca dari laptop…</Text> : null}
        {got?.chats?.length === 0 ? <Text style={[s.hint, s.section]}>{asked ? 'Tidak ada yang cocok.' : 'Belum ada obrolan.'}</Text> : null}
        {got?.chats?.length ? (
          <Card style={s.list}>
            {got.chats.map((r, i) => <Row key={r.id} first={!i} icon={r.place === 'hp' ? 'phone' : 'monitor'} title={r.title || 'Tanpa judul'} hint={`${r.place === 'hp' ? 'HP' : 'Laptop'}, ${when(r.at)}`} onPress={() => onOpen(r.id)} />)}
          </Card>
        ) : null}
      </ScrollView>
      <Button title="Obrolan baru" onPress={() => onOpen(0)} />
    </>
  );
}

function Chat({ first, online, onBack }) {
  const { s, c } = useUi();
  const [id, setId] = useState(first);
  const [live, setLive] = useState(false); // jawabannya sedang ditulis, jadi dibaca lebih sering
  const [got, read] = usePoll(id ? { to: 'ask', do: 'chat', chat: id } : null, live ? 1200 : 8000);
  const [draft, setDraft] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const scroll = useRef(null);
  const end = useRef(true); // ikuti jawabannya, kecuali pengguna sedang membaca ke atas
  useEffect(() => setLive(Boolean(got?.busy)), [got?.busy]);
  const act = async (request) => {
    if (busy) return null;
    setBusy(true);
    setMsg(null);
    const r = await ask({ chat: id, ...request });
    if (r.problem) setMsg(r.problem);
    else if (r.chat && r.chat !== id) setId(r.chat);
    else await read();
    setBusy(false);
    return r.problem ? null : r;
  };
  const send = async () => {
    const text = draft.trim();
    end.current = true;
    if (text && await act({ do: 'send', text })) { setDraft(''); setLive(true); }
  };
  const working = Boolean(got?.busy);
  const problem = msg ?? got?.lost ?? got?.problem ?? (online ? null : 'Laptop tidak terhubung.');
  const last = got?.rows?.at(-1);
  return (
    <>
      <FullHead title={got?.title || 'Obrolan baru'} onClose={onBack} right={working ? <Act title="Hentikan" color={c.bad} onPress={() => act({ do: 'stop' })} /> : null} />
      {problem ? <Notice text={problem} /> : null}
      <ScrollView ref={scroll} style={s.flex} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14, paddingBottom: 12 }}
        scrollEventThrottle={100} onScroll={({ nativeEvent: e }) => { end.current = e.contentOffset.y + e.layoutMeasurement.height > e.contentSize.height - 80; }}
        onContentSizeChange={() => end.current && scroll.current?.scrollToEnd({ animated: false })}>
        {id && !got ? <Text style={[s.hint, s.section]}>Membaca dari laptop…</Text> : null}
        {id ? null : <Text style={[s.hint, s.section]}>Tanyakan apa saja. Obrolannya juga muncul di riwayat Ask AI di laptop.</Text>}
        {got?.rows?.map((r, i) => (r.me ? (
          <View key={i} style={{ alignSelf: 'flex-end', maxWidth: '86%', gap: 4, backgroundColor: c.wash, borderRadius: 18, paddingHorizontal: 15, paddingVertical: 10 }}>
            {r.files.length ? <Text style={s.hintSmall}>{r.files.join(', ')}</Text> : null}
            {r.text ? <Text selectable style={s.note}>{r.text}</Text> : null}
          </View>
        ) : (
          <View key={i} style={{ gap: 8, paddingHorizontal: 4 }}>
            <Words text={r.text} />
            {r.sources.map((x, n) => <Text key={x.url} onPress={() => Linking.openURL(x.url)} accessibilityRole="link" numberOfLines={1} style={[s.hintSmall, { color: c.link }]}>[{n + 1}] {x.title}</Text>)}
          </View>
        )))}
        {working ? <View style={{ gap: 8, paddingHorizontal: 4 }}>{got.text ? <Words text={got.text} /> : null}<Text style={s.hintSmall}>{got.text ? 'Menulis…' : 'Menunggu jawaban…'}</Text></View> : null}
        {!working && got?.problem_ && last?.me ? <Text style={[s.hintSmall, { color: c.bad, paddingHorizontal: 4 }]}>{got.problem_}</Text> : null}
      </ScrollView>
      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
          <TextInput value={draft} onChangeText={setDraft} multiline maxLength={8000} autoFocus={!first} placeholder="Tanya sesuatu" placeholderTextColor={c.muted} accessibilityLabel="Pertanyaan"
            style={[s.flex, { minHeight: 50, maxHeight: 130, borderRadius: 25, paddingHorizontal: 18, paddingVertical: 13, color: c.text, fontSize: 15, backgroundColor: c.card }]} />
          <Pressable onPress={send} disabled={busy || working || !draft.trim()} accessibilityRole="button" accessibilityLabel="Kirim" style={({ pressed }) => [s.round, (busy || working || !draft.trim()) && { opacity: 0.4 }, pressed && { opacity: 0.6 }]}>
            <Icon name="send" size={20} tint={c.onAccent} />
          </Pressable>
        </View>
        <Text style={[s.hintSmall, { textAlign: 'center' }]}>{got?.via || 'Dijawab lewat laptop'}</Text>
      </View>
    </>
  );
}

/** Jawaban AI: blok kode, judul, tebal, dan `kode`. Tanda Markdown lain tampil apa adanya. */
export function Words({ text }) {
  const { s, c } = useUi();
  return text.split(/^\s*```/m).map((part, i) => {
    if (i % 2) {
      const code = part.replace(/^[^\n]*\n?/, '').trimEnd();
      return <ScrollView key={i} horizontal style={{ backgroundColor: c.tile, borderRadius: 12 }} contentContainerStyle={{ padding: 12 }}><Text selectable style={[MONO, { color: c.text }]}>{code}</Text></ScrollView>;
    }
    return part.trim() ? (
      <Text key={i} selectable style={s.note}>
        {part.trim().replace(/^#{1,6} +(.+)$/gm, (_, title) => `**${title.replace(/\*\*/g, '')}**`).split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/).map((bit, n) => (
          bit.startsWith('**') && bit.length > 4 ? <Text key={n} style={{ fontWeight: '700', color: c.text }}>{bit.slice(2, -2)}</Text>
            : bit.startsWith('`') && bit.length > 2 ? <Text key={n} style={{ fontFamily: 'monospace', color: c.text }}>{bit.slice(1, -1)}</Text> : bit))}
      </Text>
    ) : null;
  });
}
