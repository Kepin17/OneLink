// Notifikasi HP. Hanya di memori, tidak disimpan ke disk. Bisa dibalas jika app pengirim mendukung.
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Input, T, TextButton, Title, color } from '../ui.jsx';
import { Locked } from './Screen.jsx';

const link = window.oneLink;
const clock = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' });
const ago = (ms) => (Date.now() - ms < 60_000 ? 'baru saja' : clock.format(ms));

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

export default function Notifications({ device, notes, clearNotes, dismissNote, act }) {
  const [replying, setReplying] = useState(null); // key notifikasi yang sedang dibalas

  return (
    <View>
      <Title kanji="通知" hint="Aktifkan akses notifikasi di app oneLink pada HP.">Notifikasi</Title>
      {!device ? <Locked /> : notes.length === 0 ? (
        <Card><T style={{ color: color.mist }}>Belum ada notifikasi.</T></Card>
      ) : (
        <>
          <View style={{ alignItems: 'flex-end', marginBottom: 12 }}>
            <Button kind="ghost" title="Bersihkan" onPress={clearNotes} />
          </View>
          {notes.map((n) => (
            <Card key={n.key} style={{ gap: 2, paddingBottom: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <T style={{ color: color.torii, fontSize: 12, flex: 1 }}>{n.app}</T>
                {n.at ? <T style={{ color: color.mist, fontSize: 11 }}>{ago(n.at)}</T> : null}
              </View>
              {n.title ? <T style={{ fontWeight: '700' }}>{n.title}</T> : null}
              {n.text ? <T>{n.text}</T> : null}
              <View style={{ flexDirection: 'row', gap: 4, marginTop: 6, marginLeft: -8 }}>
                {n.canReply && replying !== n.key && <TextButton title="Balas" onPress={() => setReplying(n.key)} />}
                {replying === n.key && <TextButton title="Batal" onPress={() => setReplying(null)} />}
                <TextButton title="Hapus" onPress={() => dismissNote(n.key)} />
              </View>
              {replying === n.key && <Reply note={n} act={act} close={() => setReplying(null)} />}
            </Card>
          ))}
        </>
      )}
    </View>
  );
}
