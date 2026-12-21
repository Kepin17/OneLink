// SMS dari HP: daftar percakapan, pencarian, baca, dan kirim.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Button, Card, Input, SearchBar, T, Title, color, radius, space, useBreakpoint, useDebounced, Empty } from '../ui.jsx';
import { Locked } from './Screen.jsx';
import { smartSearch } from '../search.js';
import { formatDate } from '../format.js';

const link = window.oneLink;
const time = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' });
// Sudah di dekat ujung gulir? Di column-reverse, scrollTop bernilai negatif ke arah atas.
const atBottom = (el) => el.scrollHeight - el.scrollTop - el.clientHeight < 80;
const atTop = (el) => el.scrollHeight - el.clientHeight + el.scrollTop < 80;
const PAGE = 30; // banyaknya percakapan atau pesan yang ditambah tiap kali digulir
const when = (ms) => (Date.now() - ms < 864e5 ? time.format(ms) : formatDate(ms));

export default function Sms({ device, act }) {
  const { narrow } = useBreakpoint();
  const serial = device?.serial;
  const [threads, setThreads] = useState(null);
  const [open, setOpen] = useState(null); // thread id, atau 'baru'
  const [to, setTo] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const q = useDebounced(query, 250);
  const [more, setMore] = useState(false); // masih ada SMS lebih lama di HP
  const [shownThreads, setShownThreads] = useState(PAGE);
  const [shownMessages, setShownMessages] = useState(PAGE);
  const fetching = useRef(false);

  const load = async (mode = 'reset') => {
    if (!serial || (mode === 'older' && fetching.current)) return;
    fetching.current = true;
    const r = await act(() => link.smsList(serial, mode));
    fetching.current = false;
    if (r) {
      setThreads(r.threads);
      setMore(r.more);
    } else if (mode === 'reset') setThreads([]);
  };
  useEffect(() => void load(), [serial]);
  useEffect(() => setShownMessages(PAGE), [open]);
  useEffect(() => setShownThreads(PAGE), [q]);

  const results = useMemo(() => {
    const items = (threads ?? []).map((t) => ({ ...t, name: `${t.name} ${t.address} ${t.messages.at(-1)?.body ?? ''}` }));
    const found = smartSearch(items, q);
    return found.map((x) => threads.find((t) => t.thread === x.thread));
  }, [threads, q]);

  const current = threads?.find((t) => t.thread === open);
  /** Tampilkan yang sudah ada dulu, lalu ambil yang lebih lama dari HP. */
  const moreThreads = () => {
    if (shownThreads < results.length) setShownThreads((n) => n + PAGE);
    else if (more && !q) load('older');
  };
  const moreMessages = () => {
    if (shownMessages < current.messages.length) setShownMessages((n) => n + PAGE);
    else if (more) load('older');
  };

  const send = async () => {
    const dest = open === 'baru' ? to.trim() : current?.address;
    if (!dest || !text.trim() || busy) return;
    setBusy(true);
    const ok = await act(async () => {
      await link.smsSend(serial, dest, text.trim());
      return true;
    }, `SMS terkirim ke ${current?.name || dest}`);
    setBusy(false);
    if (ok) {
      setText('');
      setTimeout(() => load('refresh'), 1500); // beri waktu HP menyimpan pesan terkirim
    }
  };

  if (!device) return (<View><Title kanji="文" hint="SMS di HP.">SMS</Title><Locked /></View>);

  return (
    <View style={{ flex: 1 }}>
      <Title kanji="文" label="Pesan" hint="Baca dan kirim SMS lewat HP. Pesan dikirim dari nomor HP dan bisa dikenai tarif operator.">SMS</Title>
      <View style={{ flex: 1, flexDirection: 'row', gap: space.m }}>
        <Card style={{ width: narrow ? 210 : 300, gap: space.s, marginBottom: 0, overflow: 'hidden' }}>
          <SearchBar value={query} onChange={setQuery} placeholder="Cari nama, nomor, isi" />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Pesan baru" onPress={() => { setOpen('baru'); setText(''); }} />
            <Button kind="ghost" title="Muat ulang" onPress={() => load()} />
          </View>
          {threads === null && <T style={{ color: color.mist }}>Memuat…</T>}
          {threads?.length === 0 && <T style={{ color: color.mist }}>Belum ada SMS.</T>}
          <div
            onScroll={(e) => atBottom(e.currentTarget) && moreThreads()}
            onWheel={(e) => e.deltaY > 0 && atBottom(e.currentTarget) && moreThreads()}
            style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
            {results.slice(0, shownThreads).map((t) => (
              <Pressable key={t.thread} role="button" onPress={() => setOpen(t.thread)}
                style={({ hovered }) => ({ padding: 10, borderRadius: radius.m, backgroundColor: open === t.thread ? color.washi : hovered ? color.washi : 'transparent' })}>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <T numberOfLines={1} style={{ flex: 1, fontWeight: t.unread ? '700' : '400' }}>{t.name || t.address}</T>
                  <T style={{ fontSize: 11, color: color.mist }}>{when(t.last)}</T>
                </View>
                <T numberOfLines={1} style={{ fontSize: 12, color: color.mist }}>{t.messages.at(-1)?.body}</T>
              </Pressable>
            ))}
          </div>
        </Card>

        <Card style={{ flex: 1, marginBottom: 0, overflow: 'hidden' }}>
          {open === 'baru' ? (
            <>
              <T style={{ fontWeight: '700' }}>Pesan baru</T>
              <Input value={to} onChangeText={setTo} placeholder="Nomor tujuan, mis. 0812 3456 7890" />
            </>
          ) : current ? (
            <>
              <T style={{ fontWeight: '700' }}>{current.name || current.address}</T>
              {current.name ? <T style={{ color: color.mist, marginTop: -12 }}>{current.address}</T> : null}
              {/* column-reverse: mulai dari pesan terbaru dan posisi gulir tetap saat pesan lama masuk */}
              <div
                key={current.thread}
                onScroll={(e) => atTop(e.currentTarget) && moreMessages()}
                onWheel={(e) => e.deltaY < 0 && atTop(e.currentTarget) && moreMessages()}
                style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column-reverse', gap: 8 }}>
                {current.messages.slice(-shownMessages).reverse().map((m) => (
                  <View key={m.id ?? m.date} style={{ alignSelf: m.incoming ? 'flex-start' : 'flex-end', maxWidth: '78%' }}>
                    <View style={{ backgroundColor: m.incoming ? color.washi : color.ai, borderRadius: 16, paddingVertical: 8, paddingHorizontal: 12 }}>
                      <T style={{ color: m.incoming ? color.sumi : color.onAccent }}>{m.body}</T>
                    </View>
                    <T style={{ fontSize: 11, color: color.mist, alignSelf: m.incoming ? 'flex-start' : 'flex-end' }}>{when(m.date)}</T>
                  </View>
                ))}
              </div>
            </>
          ) : (
            <Empty kanji="文" title="Pilih percakapan" hint="Pesan dari HP tampil di sini. Tekan Pesan baru untuk menulis SMS dari laptop." />
          )}
          {(open === 'baru' || current) && (
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 'auto' }}>
              <Input value={text} onChangeText={setText} placeholder="Tulis SMS…" onSubmitEditing={send} editable={!busy} />
              <Button title={busy ? 'Mengirim…' : 'Kirim'} disabled={busy || !text.trim() || (open === 'baru' && !to.trim())} onPress={send} />
            </View>
          )}
        </Card>
      </View>
    </View>
  );
}
