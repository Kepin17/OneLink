// Agent OneDesk di HP: daftar obrolan, isinya, dan jawaban untuk izin, pertanyaan, serta rencana.
// Semua data datang dari laptop (Agent.kt, onedesk.js, lalu agen_hp.py di OneDesk). Laptop yang memutuskan apa yang boleh dijawab dari sini.
// Berkas ini dan App.jsx saling mengimpor, sama seperti Links.jsx.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, KeyboardAvoidingView, NativeModules, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Act, Button, Card, FullHead, Icon, Notice, Row, useUi } from './App';
import { Words } from './Ask';

const { OneLink } = NativeModules;
export const ask = async (request) => {
  try { return JSON.parse(await OneLink.agent(JSON.stringify(request))); } catch { return { problem: 'Gagal menghubungi laptop' }; }
};
const STATE = {
  ask: ['alert', 'Menunggu jawabanmu'], run: ['bolt', 'Bekerja'], held: ['clock', 'Menunggu giliran'], done: ['check', 'Selesai'], bad: ['alert', 'Berhenti karena masalah'], '': ['chat', ''],
};
const MODES = { plan: 'mode Plan', approve: 'mode Approve', auto: 'mode Auto' };
export const MONO = { fontFamily: 'monospace', fontSize: 12.5, lineHeight: 18 };

// Jawaban terakhir tiap permintaan, supaya halaman yang dibuka lagi langsung tampil selagi dibaca ulang
const seen = new Map();

/**
 * Baca dari laptop berulang kali. Satu permintaan saja yang berjalan: kalau laptop lambat dijangkau, giliran berikutnya
 * menunggu. Tanpa itu permintaan menumpuk, dan jawaban yang datang dibuang karena sudah ada yang lebih baru.
 */
export function usePoll(request, every) {
  const key = JSON.stringify(request);
  const [got, setGot] = useState(() => seen.get(key) ?? null);
  const pending = useRef(null);
  const read = useCallback(() => {
    if (key === 'null') return undefined;
    if (pending.current) return pending.current;
    const job = ask(JSON.parse(key)).catch(() => ({ problem: 'Laptop tidak menjawab.' })).then((next) => {
      if (pending.current !== job) return; // yang diminta sudah berganti
      pending.current = null;
      if (!next.problem) seen.set(key, next);
      setGot((old) => (next.problem && old && !old.problem ? { ...old, lost: next.problem } : next));
    });
    pending.current = job;
    return job;
  }, [key]);
  useEffect(() => () => { pending.current = null; }, [key]);
  useEffect(() => {
    read();
    const id = setInterval(read, every);
    return () => clearInterval(id);
  }, [read, every]);
  return [got, read];
}

export function AgentPage({ first, onClose, online }) {
  const { s } = useUi();
  const [chat, setChat] = useState(first);
  const back = useCallback(() => (chat && !first ? setChat('') : onClose()), [chat, first, onClose]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => sub.remove();
  }, [back]);
  return (
    <KeyboardAvoidingView behavior="padding" style={s.presenter}>
      {chat ? <Chat key={chat} id={chat} online={online} onBack={back} /> : <List online={online} onBack={back} onOpen={setChat} />}
    </KeyboardAvoidingView>
  );
}

function List({ online, onBack, onOpen }) {
  const { s } = useUi();
  const [got] = usePoll({ do: 'list' }, 3000);
  const working = got?.chats?.filter((c) => c.state) ?? [];
  const rest = got?.chats?.filter((c) => !c.state) ?? [];
  const group = (title, chats) => (chats.length ? (
    <>
      <Text style={[s.headTitle, s.section]}>{title}</Text>
      <Card style={s.list}>
        {chats.map((c, i) => {
          const [icon, word] = STATE[c.state] ?? STATE[''];
          return <Row key={c.id} first={!i} icon={icon} title={c.title || 'Obrolan baru'} bad={c.state === 'bad'} hint={[word, c.folder].filter(Boolean).join(', ')} onPress={() => onOpen(c.id)} />;
        })}
      </Card>
    </>
  ) : null);
  return (
    <>
      <FullHead title="Agent" onClose={onBack} />
      {!online || got?.lost ? <Notice text={got?.lost ?? 'Laptop tidak terhubung.'} /> : null}
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        {got?.problem ? <Notice text={got.problem} /> : null}
        {!got ? <Text style={[s.hint, s.section]}>Membaca dari laptop…</Text> : null}
        {got?.chats?.length === 0 ? <Text style={[s.hint, s.section]}>Belum ada obrolan. Mulai dari Agent di laptop.</Text> : null}
        {group('Sekarang', working)}
        {group('Terakhir', rest)}
      </ScrollView>
    </>
  );
}

function Chat({ id, online, onBack }) {
  const { s, c } = useUi();
  const [got, read] = usePoll({ do: 'chat', chat: id }, 2500);
  const [draft, setDraft] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const scroll = useRef(null);
  const end = useRef(true); // ikuti isi terbaru, kecuali pengguna sedang membaca ke atas
  const act = async (request) => {
    if (busy) return false;
    setBusy(true);
    setMsg(null);
    const r = await ask({ chat: id, ...request });
    if (r.problem) setMsg(r.problem);
    await read();
    setBusy(false);
    return !r.problem;
  };
  const send = async () => {
    const text = draft.trim();
    end.current = true;
    if (text && await act({ do: 'send', text })) setDraft('');
  };
  const working = Boolean(got?.state);
  const stop = () => Alert.alert('Hentikan pekerjaan ini?', 'Perubahan yang sudah dibuat tetap ada.', [{ text: 'Batal', style: 'cancel' }, { text: 'Hentikan', onPress: () => act({ do: 'stop' }) }]);
  const problem = msg ?? got?.lost ?? (online ? null : 'Laptop tidak terhubung.');
  return (
    <>
      <FullHead title={got?.title || 'Agent'} onClose={onBack} right={working ? <Act title="Hentikan" color={c.bad} onPress={stop} /> : null} />
      {got?.rows ? <Text style={[s.hintSmall, s.section, { marginTop: 0 }]} numberOfLines={1}>{[STATE[got.state]?.[1], got.folder, got.model, MODES[got.mode]].filter(Boolean).join(', ')}</Text> : null}
      {problem ? <Notice text={problem} /> : null}
      <ScrollView ref={scroll} style={s.flex} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 12 }}
        scrollEventThrottle={100} onScroll={({ nativeEvent: e }) => { end.current = e.contentOffset.y + e.layoutMeasurement.height > e.contentSize.height - 80; }}
        onContentSizeChange={() => end.current && scroll.current?.scrollToEnd({ animated: false })}>
        {got?.problem ? <Notice text={got.problem} /> : null}
        {!got ? <Text style={[s.hint, s.section]}>Membaca dari laptop…</Text> : null}
        {got?.rows?.map((r, i) => <Line key={r.id || `n${i}`} row={r} act={act} busy={busy} />)}
      </ScrollView>
      {got?.rows ? (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
          <TextInput value={draft} onChangeText={setDraft} multiline maxLength={4000} placeholder={working ? 'Pesan untuk Agent' : 'Lanjutkan dengan pesan baru'} placeholderTextColor={c.muted} accessibilityLabel="Pesan untuk Agent"
            style={[s.flex, { minHeight: 50, maxHeight: 130, borderRadius: 25, paddingHorizontal: 18, paddingVertical: 13, color: c.text, fontSize: 15, backgroundColor: c.card }]} />
          <Pressable onPress={send} disabled={busy || !draft.trim()} accessibilityRole="button" accessibilityLabel="Kirim" style={({ pressed }) => [s.round, (busy || !draft.trim()) && { opacity: 0.4 }, pressed && { opacity: 0.6 }]}>
            <Icon name="send" size={20} tint={c.onAccent} />
          </Pressable>
        </View>
      ) : null}
    </>
  );
}

const DONE = { ok: 'check', bad: 'alert', no: 'close', stopped: 'minus', run: 'clock', check: 'clock' };

/** Satu baris obrolan. Yang menunggu jawaban menjadi kartu. */
function Line({ row, act, busy }) {
  const { s, c } = useUi();
  if (row.state === 'ask') return <Waiting row={row} act={act} busy={busy} />;
  if (row.kind === 'user') {
    return <View style={{ alignSelf: 'flex-end', maxWidth: '86%', backgroundColor: c.wash, borderRadius: 18, paddingHorizontal: 15, paddingVertical: 10 }}><Text selectable style={s.note}>{row.text}</Text></View>;
  }
  if (row.kind === 'text') return <View style={{ gap: 8, paddingHorizontal: 4 }}><Words text={row.text} /></View>;
  if (row.kind === 'note' || row.kind === 'switch') return <Text style={[s.hintSmall, { paddingHorizontal: 4 }, row.bad && { color: c.bad }]}>{row.text}</Text>;
  if (row.kind === 'plan') return <Card><Text style={s.headTitle}>Rencana{row.state === 'no' ? ', minta diubah' : ''}</Text><Text selectable style={s.note}>{row.text}</Text></Card>;
  if (row.kind === 'question') {
    return <Card style={{ gap: 6 }}>{row.questions.map((q) => <View key={q.question}><Text style={s.hintSmall}>{q.question}</Text><Text style={s.rowTitle}>{row.answers.find((a) => a[0] === q.question)?.[1] ?? 'Dilewati'}</Text></View>)}</Card>;
  }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 4 }}>
      <Icon name={DONE[row.state] ?? 'check'} size={15} tint={row.state === 'bad' || row.state === 'no' ? c.bad : c.muted} />
      <Text numberOfLines={2} style={[s.flex, MONO, { color: c.muted }]}>{row.text}{row.kind === 'change' ? `  +${row.plus} −${row.minus}` : ''}</Text>
    </View>
  );
}

const TITLES = { command: 'Menjalankan perintah', change: 'Mengubah berkas', sudo: 'Butuh kata sandi', skill: 'Memasang skill', remember: 'Menyimpan catatan proyek' };

function Waiting({ row, act, busy }) {
  const { s, c } = useUi();
  const card = { borderWidth: 1.5, borderColor: c.accent };
  if (row.kind === 'question') return <Question row={row} act={act} busy={busy} style={card} />;
  if (row.kind === 'plan') return <Plan row={row} act={act} busy={busy} style={card} />;
  const answer = (what) => act({ do: 'answer', id: row.id, what });
  return (
    <Card style={card}>
      <Text style={s.headTitle}>{TITLES[row.kind] ?? 'Minta izin'}</Text>
      {row.note ? <Text style={s.hintSmall}>{row.note}</Text> : null}
      <Text selectable style={[MONO, { color: c.text, backgroundColor: c.tile, borderRadius: 12, padding: 12, overflow: 'hidden' }]}>{row.text}{row.cut && row.kind !== 'change' ? '…' : ''}</Text>
      {row.lines?.length ? (
        <ScrollView horizontal style={{ backgroundColor: c.tile, borderRadius: 12 }} contentContainerStyle={{ padding: 12 }}>
          <View>
            {row.lines.map(([sign, n, text], i) => <Text key={`${i} ${n}`} style={[MONO, { color: sign === '+' ? c.good : sign === '-' ? c.bad : c.muted }]}>{sign === '…' ? '…' : `${sign || ' '} ${text}`}</Text>)}
          </View>
        </ScrollView>
      ) : null}
      {row.outside ? <Text style={[s.hintSmall, { color: c.bad }]}>Perintah ini berjalan di luar batas aman mode Auto.</Text> : null}
      {row.laptop || row.cut ? <Text style={s.hintSmall}>{row.laptop ? 'Hanya bisa dijawab di laptop.' : 'Isinya terlalu panjang untuk HP. Untuk mengizinkan, buka di laptop.'}</Text> : null}
      {row.laptop ? null : (
        <View style={s.slideRow}>
          <View style={[s.flex, busy && { opacity: 0.5 }]}><Button kind="ghost" title="Tolak" onPress={() => answer('deny')} /></View>
          {row.cut ? null : <View style={[s.flex, busy && { opacity: 0.5 }]}><Button title="Izinkan" onPress={() => answer('allow')} /></View>}
        </View>
      )}
    </Card>
  );
}

function Question({ row, act, busy, style }) {
  const { s, c } = useUi();
  const [picks, setPicks] = useState(() => row.questions.map(() => []));
  const [own, setOwn] = useState(() => row.questions.map(() => ''));
  const pick = (i, value, many) => {
    setPicks((all) => all.map((p, n) => (n !== i ? p : many ? (p.includes(value) ? p.filter((v) => v !== value) : [...p, value]) : [value])));
    if (!many) setOwn((all) => all.map((t, n) => (n === i ? '' : t)));
  };
  const answers = row.questions.map((q, i) => [...(q.many || !own[i].trim() ? picks[i] : []), ...(own[i].trim() ? [own[i].trim()] : [])]);
  const ready = answers.every((a) => a.length);
  return (
    <Card style={style}>
      {row.questions.map((q, i) => (
        <View key={q.question} style={{ gap: 10 }}>
          <Text style={s.headTitle}>{q.question}</Text>
          {q.options.map((o) => {
            const on = answers[i].includes(o.value);
            return (
              <Pressable key={o.value} onPress={() => pick(i, o.value, q.many)} accessibilityRole={q.many ? 'checkbox' : 'radio'} accessibilityState={{ checked: on }}
                style={({ pressed }) => [s.linkTile, { flexDirection: 'row', gap: 12 }, on && { backgroundColor: c.wash }, pressed && { opacity: 0.7 }]}>
                <View style={[s.radio, q.many && { borderRadius: 7 }, on && s.radioOn]} />
                <View style={s.flex}>
                  <Text style={s.rowTitle}>{o.label}</Text>
                  {o.best ? <Text style={[s.hintSmall, { color: c.link, fontWeight: '600' }]}>Disarankan</Text> : null}
                  {o.why ? <Text style={s.hintSmall}>{o.why}</Text> : null}
                </View>
              </Pressable>
            );
          })}
          <TextInput value={own[i]} onChangeText={(t) => setOwn((all) => all.map((v, n) => (n === i ? t : v)))} maxLength={2000} placeholder="Jawaban lain" placeholderTextColor={c.muted} style={[s.linkInput, { color: c.text, fontSize: 15 }]} />
        </View>
      ))}
      <View style={s.slideRow}>
        <View style={[s.flex, busy && { opacity: 0.5 }]}><Button kind="ghost" title="Lewati" onPress={() => act({ do: 'pick', id: row.id, answers: row.questions.map(() => []) })} /></View>
        <View style={[s.flex, (busy || !ready) && { opacity: 0.5 }]}><Button title="Kirim" onPress={() => ready && act({ do: 'pick', id: row.id, answers })} /></View>
      </View>
    </Card>
  );
}

function Plan({ row, act, busy, style }) {
  const { s, c } = useUi();
  const [wish, setWish] = useState(null); // null: belum minta diubah
  const answer = (what, text = '') => act({ do: 'plan', id: row.id, what, text });
  return (
    <Card style={style}>
      <Text style={s.headTitle}>Rencana{row.draft > 1 ? `, draf ${row.draft}` : ''}</Text>
      <Text selectable style={s.note}>{row.text}</Text>
      {row.cut ? <Text style={s.hintSmall}>Rencananya terlalu panjang untuk HP. Untuk memulai, buka di laptop.</Text> : null}
      {wish === null ? null : <TextInput autoFocus multiline value={wish} onChangeText={setWish} maxLength={4000} placeholder="Apa yang perlu diubah?" placeholderTextColor={c.muted} style={[s.linkTile, { minHeight: 80, color: c.text, fontSize: 15, textAlignVertical: 'top' }]} />}
      <View style={s.slideRow}>
        <View style={[s.flex, busy && { opacity: 0.5 }]}><Button kind="ghost" title={wish === null ? 'Minta diubah' : 'Batal'} onPress={() => setWish(wish === null ? '' : null)} /></View>
        {wish === null
          ? row.cut ? null : <View style={[s.flex, busy && { opacity: 0.5 }]}><Button title="Mulai kerjakan" onPress={() => answer('approve')} /></View>
          : <View style={[s.flex, (busy || !wish.trim()) && { opacity: 0.5 }]}><Button title="Kirim" onPress={() => wish.trim() && answer('no', wish.trim())} /></View>}
      </View>
    </Card>
  );
}
