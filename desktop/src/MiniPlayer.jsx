// Pemutar mini di bilah samping: lagu yang sedang diputar di HP, posisi lagu, kontrol, dan volume.
// Tombol langsung berubah saat diklik (putar/jeda), lalu menyesuaikan dengan keadaan pemutar yang dibaca dari HP.
import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { T, color, serif } from './ui.jsx';

const link = window.oneLink;

const ICON = {
  previous: 'M7 6.5a1 1 0 0 1 2 0v4.2l8.4-5a1 1 0 0 1 1.6.9v10.8a1 1 0 0 1-1.6.9L9 13.3v4.2a1 1 0 0 1-2 0z',
  next: 'M17 6.5a1 1 0 0 0-2 0v4.2l-8.4-5A1 1 0 0 0 5 6.6v10.8a1 1 0 0 0 1.6.9l8.4-5v4.2a1 1 0 0 0 2 0z',
  play: 'M8.5 5.6a1 1 0 0 1 1.5-.86l9.2 5.9a1.6 1.6 0 0 1 0 2.72L10 19.26a1 1 0 0 1-1.5-.86z',
  pause: 'M7 5.5A1.5 1.5 0 0 1 8.5 4h1A1.5 1.5 0 0 1 11 5.5v13A1.5 1.5 0 0 1 9.5 20h-1A1.5 1.5 0 0 1 7 18.5zm6 0A1.5 1.5 0 0 1 14.5 4h1A1.5 1.5 0 0 1 17 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-1a1.5 1.5 0 0 1-1.5-1.5z',
  speaker: 'M4 9.5h3.2L11.4 6a.6.6 0 0 1 1 .46v11.08a.6.6 0 0 1-1 .46L7.2 14.5H4z',
  waves: 'M15 8.5a5 5 0 0 1 0 7M17.5 6a8.5 8.5 0 0 1 0 12',
};

const Icon = ({ d, size = 18, fill = color.sumi, waves }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <path d={d} style={{ fill }} />
    {waves ? <path d={ICON.waves} style={{ fill: 'none', stroke: fill, strokeWidth: 1.6, strokeLinecap: 'round' }} /> : null}
  </svg>
);

function IconButton({ icon, label, onPress, disabled, busy }) {
  return (
    <Pressable role="button" aria-label={label} onPress={onPress} disabled={disabled}
      style={({ hovered, pressed }) => ({ padding: 7, borderRadius: 999, opacity: disabled ? 0.35 : busy ? 0.5 : 1,
        backgroundColor: hovered && !disabled ? color.hover : 'transparent', transform: [{ scale: pressed ? 0.9 : 1 }],
        transitionProperty: 'transform, opacity', transitionDuration: '160ms' })}>
      <Icon d={ICON[icon]} />
    </Pressable>
  );
}

const clock = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Bilah tipis yang bisa diklik untuk memilih posisi (0..1). */
function Bar({ value, onPick, label, tint = color.torii }) {
  const ref = useRef(null);
  const pick = (e) => {
    const r = ref.current?.getBoundingClientRect?.();
    if (!r || !onPick) return;
    onPick(Math.min(1, Math.max(0, (e.nativeEvent.clientX - r.left) / r.width)));
  };
  const v = Math.min(1, Math.max(0, value || 0));
  return (
    <Pressable role={onPick ? 'slider' : undefined} aria-label={label} aria-valuenow={Math.round(v * 100)} onPress={pick} disabled={!onPick}
      style={{ paddingVertical: 6, cursor: onPick ? 'pointer' : 'default' }}>
      <View ref={ref} style={{ height: 3, borderRadius: 3, backgroundColor: color.line }}>
        <View style={{ width: `${v * 100}%`, height: 3, borderRadius: 3, backgroundColor: tint }} />
        {onPick && <View style={{ position: 'absolute', left: `${v * 100}%`, top: -3, width: 9, height: 9, marginLeft: -4.5, borderRadius: 5, backgroundColor: tint }} />}
      </View>
    </Pressable>
  );
}

/** Ikon app pemutar dari HP; kanji 音 sebagai pengganti selama dimuat atau jika tidak ada. */
function AppMark({ serial, pkg }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let live = true;
    setUrl(null);
    if (pkg) link.appIcon?.(serial, pkg).then((u) => live && setUrl(u)).catch(() => {});
    return () => { live = false; };
  }, [serial, pkg]);
  return (
    <View style={{ width: 38, height: 38, borderRadius: 9, overflow: 'hidden', backgroundColor: color.washi, borderWidth: 1, borderColor: color.line, alignItems: 'center', justifyContent: 'center' }}>
      {url ? <img src={url} alt="" width={38} height={38} style={{ display: 'block' }} />
        : <T style={{ fontFamily: serif, color: color.torii, fontSize: 16 }}>音</T>}
    </View>
  );
}

export default function MiniPlayer({ device, act }) {
  const live = device?.media;
  const [shown, setShown] = useState(null); // keadaan sementara setelah klik, sampai HP mengabari
  const [busy, setBusy] = useState(null); // 'next' | 'previous' saat menunggu
  const [, tick] = useState(0);

  // Keadaan baru dari HP menggantikan tebakan sementara
  useEffect(() => setShown(null), [live?.title, live?.playing, live?.position, live?.volume?.level]);
  const m = shown && live ? { ...live, ...shown } : live;

  // Jalankan jam posisi lagu tiap detik selama diputar
  useEffect(() => {
    if (!m?.playing || !m?.duration) return undefined;
    const id = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(id);
  }, [m?.playing, m?.duration]);

  if (!m || (!m.title && !m.volume)) return null;

  const position = () => {
    if (!m.duration) return 0;
    const p = (m.position ?? 0) + (m.playing && m.at ? Date.now() - m.at : 0);
    return Math.min(m.duration, Math.max(0, p));
  };
  const pos = position();
  const vol = m.volume;

  const run = async (cmd, value, guess) => {
    if (guess) setShown((v) => ({ ...v, ...guess }));
    const r = await act(() => link.mediaControl(device.serial, cmd, value));
    if (r === undefined) setShown(null); // gagal: kembali ke keadaan yang dibaca
  };
  // Ikon langsung berganti; perintahnya eksplisit (putar atau jeda), bukan sekadar tombol bolak-balik
  const togglePlay = () => {
    const playing = !m.playing;
    run(playing ? 'play' : 'pause', undefined, { playing, position: pos, at: Date.now() });
  };
  const skip = async (cmd) => {
    if (busy) return;
    setBusy(cmd);
    await run(cmd);
    setBusy(null);
  };
  const setVolume = (level) => run('volume', level, { volume: { ...vol, level } });

  return (
    <View dataSet={{ item: 1 }} style={{ backgroundColor: color.paper, borderWidth: 1, borderColor: color.line, borderRadius: 12, padding: 12, gap: 8, marginBottom: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <AppMark serial={device.serial} pkg={m.app} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <T numberOfLines={1} style={{ fontWeight: '700', fontSize: 13, lineHeight: 18 }}>{m.title || 'Tidak ada yang diputar'}</T>
          <T numberOfLines={1} style={{ color: color.mist, fontSize: 11.5, lineHeight: 16 }}>
            {busy ? (busy === 'next' ? 'Lagu berikutnya…' : 'Lagu sebelumnya…') : m.artist || (m.playing ? 'Sedang diputar' : 'Dijeda')}
          </T>
        </View>
      </View>

      {m.duration > 0 && (
        <View>
          <Bar value={pos / m.duration} label="Posisi lagu"
            onPick={m.canSeek ? (f) => run('seek', Math.round(f * m.duration), { position: Math.round(f * m.duration), at: Date.now() }) : undefined} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <T style={{ fontSize: 10.5, lineHeight: 14, color: color.mist, fontVariant: ['tabular-nums'] }}>{clock(pos)}</T>
            <T style={{ fontSize: 10.5, lineHeight: 14, color: color.mist, fontVariant: ['tabular-nums'] }}>{clock(m.duration)}</T>
          </View>
        </View>
      )}

      {m.title ? (
        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 }}>
          <IconButton icon="previous" label="Sebelumnya" busy={busy === 'previous'} disabled={m.canPrevious === false} onPress={() => skip('previous')} />
          <Pressable role="button" aria-label={m.playing ? 'Jeda' : 'Putar'} onPress={togglePlay}
            style={({ hovered, pressed }) => ({ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
              backgroundColor: color.torii, opacity: hovered ? 0.9 : 1, transform: [{ scale: pressed ? 0.92 : 1 }],
              transitionProperty: 'transform, opacity', transitionDuration: '160ms' })}>
            <Icon d={ICON[m.playing ? 'pause' : 'play']} size={20} fill={color.onAccent} />
          </Pressable>
          <IconButton icon="next" label="Berikutnya" busy={busy === 'next'} disabled={m.canNext === false} onPress={() => skip('next')} />
        </View>
      ) : null}

      {vol && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Pressable role="button" aria-label="Kecilkan volume" onPress={() => setVolume(Math.max(0, vol.level - 1))} style={{ padding: 3 }}>
            <Icon d={ICON.speaker} size={16} fill={color.mist} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Bar value={vol.level / vol.max} label="Volume" tint={color.sumi} onPick={(f) => setVolume(Math.round(f * vol.max))} />
          </View>
          <Pressable role="button" aria-label="Besarkan volume" onPress={() => setVolume(Math.min(vol.max, vol.level + 1))} style={{ padding: 3 }}>
            <Icon d={ICON.speaker} size={16} fill={color.mist} waves />
          </Pressable>
        </View>
      )}
    </View>
  );
}
