// Notifikasi HP. Hanya di memori, tidak disimpan ke disk. Bisa dibalas jika app pengirim mendukung.
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Input, T, Title, color } from '../ui.jsx';
import { Locked } from './Screen.jsx';

const link = window.oneLink;

function Reply({ note, act }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    const ok = await act(async () => {
      await link.replyNotification(note.deviceId, note.key, text.trim());
      return true;
    }, 'Balasan terkirim');
    setBusy(false);
    if (ok) setText('');
  };
  return (
    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 6 }}>
      <Input value={text} onChangeText={setText} placeholder="Tulis balasan…" onSubmitEditing={send} editable={!busy} />
      <Button title={busy ? 'Mengirim…' : 'Balas'} disabled={busy || !text.trim()} onPress={send} />
    </View>
  );
}

export default function Notifications({ device, notes, clearNotes, act }) {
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
            <Card key={n.key} style={{ gap: 4 }}>
              <T style={{ color: color.torii, fontSize: 12 }}>{n.app}</T>
              <T style={{ fontWeight: '700' }}>{n.title}</T>
              <T>{n.text}</T>
              {n.canReply && <Reply note={n} act={act} />}
            </Card>
          ))}
        </>
      )}
    </View>
  );
}
