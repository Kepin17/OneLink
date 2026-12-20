// Notifikasi HP. Hanya di memori, tidak disimpan ke disk.
import { View } from 'react-native';
import { Button, Card, T, Title, color } from '../ui.jsx';
import { Locked } from './Screen.jsx';

export default function Notifications({ device, notes, clearNotes }) {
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
            </Card>
          ))}
        </>
      )}
    </View>
  );
}
