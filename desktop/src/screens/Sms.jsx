// SMS dari HP: daftar percakapan, pencarian, baca, dan kirim.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Button, Card, Input, SearchBar, T, Title, color, radius, space, useDebounced } from '../ui.jsx';
import { Locked } from './Screen.jsx';
import { smartSearch } from '../search.js';
import { formatDate } from '../format.js';

const link = window.oneLink;
const time = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' });
const when = (ms) => (Date.now() - ms < 864e5 ? time.format(ms) : formatDate(ms));

export default function Sms({ device, act }) {
  const serial = device?.serial;
  const [threads, setThreads] = useState(null);
  const [open, setOpen] = useState(null); // thread id, atau 'baru'
  const [to, setTo] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const q = useDebounced(query, 250);
  const bottom = useRef(null);

  const load = async () => {
    if (!serial) return;
    const list = await act(() => link.smsList(serial));
    setThreads(list ?? []);
  };
  useEffect(() => void load(), [serial]);

  const results = useMemo(() => {
    const items = (threads ?? []).map((t) => ({ ...t, name: `${t.name} ${t.address} ${t.messages.at(-1)?.body ?? ''}` }));
    const found = smartSearch(items, q);
    return found.map((x) => threads.find((t) => t.thread === x.thread));
  }, [threads, q]);

  const current = threads?.find((t) => t.thread === open);
  // Kurung kurawal penting: scrollIntoView di Chromium baru mengembalikan Promise, bukan undefined
  useEffect(() => {
    bottom.current?.scrollIntoView?.({ block: 'end' });
  }, [current?.messages.length, open]);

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
      setTimeout(load, 1500); // beri waktu HP menyimpan pesan terkirim
    }
  };

  if (!device) return (<View><Title kanji="文" hint="SMS di HP.">SMS</Title><Locked /></View>);

  return (
    <View>
      <Title kanji="文" hint="Baca dan kirim SMS lewat HP. Pesan dikirim dari nomor HP dan bisa dikenai tarif operator.">SMS</Title>
      <View style={{ flexDirection: 'row', gap: space.m, alignItems: 'flex-start' }}>
        <Card style={{ width: 270, gap: space.s }}>
          <SearchBar value={query} onChange={setQuery} placeholder="Cari nama, nomor, isi" />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Pesan baru" onPress={() => { setOpen('baru'); setText(''); }} />
            <Button kind="ghost" title="Muat ulang" onPress={load} />
          </View>
          {threads === null && <T style={{ color: color.mist }}>Memuat…</T>}
          {threads?.length === 0 && <T style={{ color: color.mist }}>Belum ada SMS.</T>}
          <ScrollView style={{ maxHeight: 440 }}>
            {results.map((t) => (
              <Pressable key={t.thread} role="button" onPress={() => setOpen(t.thread)}
                style={({ hovered }) => ({ padding: 10, borderRadius: radius.m, backgroundColor: open === t.thread ? color.washi : hovered ? color.washi : 'transparent' })}>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <T numberOfLines={1} style={{ flex: 1, fontWeight: t.unread ? '700' : '400' }}>{t.name || t.address}</T>
                  <T style={{ fontSize: 11, color: color.mist }}>{when(t.last)}</T>
                </View>
                <T numberOfLines={1} style={{ fontSize: 12, color: color.mist }}>{t.messages.at(-1)?.body}</T>
              </Pressable>
            ))}
          </ScrollView>
        </Card>

        <Card style={{ flex: 1, minHeight: 420 }}>
          {open === 'baru' ? (
            <>
              <T style={{ fontWeight: '700' }}>Pesan baru</T>
              <Input value={to} onChangeText={setTo} placeholder="Nomor tujuan, mis. 0812 3456 7890" />
            </>
          ) : current ? (
            <>
              <T style={{ fontWeight: '700' }}>{current.name || current.address}</T>
              {current.name ? <T style={{ color: color.mist, marginTop: -12 }}>{current.address}</T> : null}
              <ScrollView style={{ maxHeight: 330 }} contentContainerStyle={{ gap: 8 }}>
                {current.messages.map((m) => (
                  <View key={m.id ?? m.date} style={{ alignSelf: m.incoming ? 'flex-start' : 'flex-end', maxWidth: '78%' }}>
                    <View style={{ backgroundColor: m.incoming ? color.washi : color.ai, borderRadius: 16, paddingVertical: 8, paddingHorizontal: 12 }}>
                      <T style={{ color: m.incoming ? color.sumi : color.paper }}>{m.body}</T>
                    </View>
                    <T style={{ fontSize: 11, color: color.mist, alignSelf: m.incoming ? 'flex-start' : 'flex-end' }}>{when(m.date)}</T>
                  </View>
                ))}
                <div ref={bottom} />
              </ScrollView>
            </>
          ) : (
            <T style={{ color: color.mist }}>Pilih percakapan atau tekan Pesan baru.</T>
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
