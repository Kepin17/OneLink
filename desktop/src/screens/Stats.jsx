// Statistik pemakaian HP hari ini: waktu layar, baterai dan charger, app terlama.
// Data dihitung HP (UsageLog.kt) dan diambil lewat perintah USAGE; ringkasannya dihitung di shared/usage.js.
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, T, Title, color, space } from '../ui.jsx';
import { buckets, fmtDuration, summarize } from '../../../shared/usage.js';
import { Locked } from './Screen.jsx';

const link = window.oneLink;

function Fact({ label, value, first }) {
  return (
    <View style={{ flex: 1, minWidth: 150, gap: 2, paddingLeft: first ? 0 : 16, borderLeftWidth: first ? 0 : 1, borderColor: color.line }}>
      <T style={{ color: color.mist, fontSize: 11, letterSpacing: 1.4, textTransform: 'uppercase' }}>{label}</T>
      <T style={{ fontSize: 22, lineHeight: 30 }}>{value}</T>
    </View>
  );
}

export default function Stats({ device, act }) {
  const [u, setU] = useState(null);
  const serial = device?.status === 'ready' ? device.serial : null;
  const load = async () => {
    if (!serial) return;
    const r = await act(() => link.usage(serial));
    if (r) setU(r);
  };
  useEffect(() => {
    setU(null);
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [serial]);

  if (!serial) return <Locked />;
  const samples = u?.samples ?? [];
  const sum = summarize(samples);
  const bars = u ? buckets(samples, u.day) : [];
  const top = u?.apps ?? [];
  return (
    <View style={{ gap: space.m }}>
      <Title kanji="統計" hint="Dicatat oleh HP sejak tengah malam. Baterai dicatat tiap sekitar 15 menit.">Hari ini</Title>
      {!u ? <T style={{ color: color.mist }}>Mengambil data dari HP…</T> : (
        <>
          <Card>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 }}>
              <Fact first label="Layar menyala" value={u.screenMs != null ? fmtDuration(u.screenMs) : '–'} />
              <Fact label="Mengisi" value={sum.sessions ? `${sum.sessions}x · ${fmtDuration(sum.chargeMs)}` : 'Belum'} />
              <Fact label="Baterai turun" value={samples.length > 1 ? `${sum.drop}%` : '–'} />
            </View>
          </Card>
          <Card>
            <T style={{ fontWeight: '700' }}>Baterai sepanjang hari</T>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 96, gap: 2 }}>
              {bars.map((b, i) => (
                <View key={i} title={b ? `${b.level}%${b.charging ? ' · mengisi' : ''}` : 'Belum dicatat'}
                  style={{ flex: 1, height: b ? Math.max(3, b.level * 0.96) : 3, backgroundColor: b ? (b.charging ? color.matcha : color.mist) : color.line, borderRadius: 2 }} />
              ))}
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              {['00', '06', '12', '18', '24'].map((h) => <T key={h} style={{ color: color.mist, fontSize: 12 }}>{h}</T>)}
            </View>
            <T style={{ color: color.mist, fontSize: 12 }}>Hijau: sedang mengisi. Kotak kosong: belum ada catatan (HP mati atau app dihentikan sistem).</T>
          </Card>
          <Card>
            <T style={{ fontWeight: '700' }}>App terlama dipakai</T>
            {u.granted === false && (
              <T style={{ color: color.mist }}>Waktu layar dan daftar app butuh izin Akses penggunaan di HP: buka app oneLink, beranda, kartu Hari ini, ketuk Izinkan.</T>
            )}
            {u.granted !== false && top.length === 0 && <T style={{ color: color.mist }}>Belum ada app yang dipakai lebih dari 30 detik hari ini.</T>}
            {top.map((a) => (
              <View key={a.pkg} style={{ gap: 4 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <T>{a.label}</T>
                  <T style={{ color: color.mist }}>{fmtDuration(a.ms)}</T>
                </View>
                <View style={{ height: 3, backgroundColor: color.line, borderRadius: 2 }}>
                  <View style={{ height: 3, borderRadius: 2, width: `${Math.max(3, (a.ms / top[0].ms) * 100)}%`, backgroundColor: color.torii }} />
                </View>
              </View>
            ))}
          </Card>
          <Button kind="ghost" title="Segarkan" onPress={load} />
        </>
      )}
    </View>
  );
}
