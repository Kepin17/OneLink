// Pemutar mini di bilah samping: lagu yang sedang diputar di HP, kontrol, dan volume.
import { Pressable, View } from 'react-native';
import { T, color, radius } from './ui.jsx';

const link = window.oneLink;

const Icon = ({ d, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d={d} fill={color.sumi} /></svg>
);
const ICON = {
  previous: 'M6 6h2v12H6zM9.5 12 18 18V6z',
  next: 'M16 6h2v12h-2zM6 18l8.5-6L6 6z',
  play: 'M8 5v14l11-7z',
  pause: 'M6 5h4v14H6zm8 0h4v14h-4z',
  minus: 'M5 11h14v2H5z',
  plus: 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z',
};

function IconButton({ icon, label, onPress }) {
  return (
    <Pressable role="button" aria-label={label} onPress={onPress}
      style={({ hovered, pressed }) => ({ padding: 6, borderRadius: 999, backgroundColor: hovered ? color.line : 'transparent', transform: [{ scale: pressed ? 0.92 : 1 }] })}>
      <Icon d={ICON[icon]} />
    </Pressable>
  );
}

export default function MiniPlayer({ device, act }) {
  const m = device?.media;
  if (!m || (!m.title && !m.volume)) return null;
  const control = (cmd, value) => act(() => link.mediaControl(device.serial, cmd, value));
  const vol = m.volume;
  return (
    <View dataSet={{ item: 1 }} style={{ backgroundColor: color.paper, borderWidth: 1, borderColor: color.line, borderRadius: radius.m, padding: 10, gap: 6, marginBottom: 12 }}>
      {m.title ? (
        <View>
          <T numberOfLines={1} style={{ fontWeight: '700', fontSize: 13 }}>{m.title}</T>
          <T numberOfLines={1} style={{ color: color.mist, fontSize: 12 }}>{m.artist || (m.playing ? 'Sedang diputar' : 'Dijeda')}</T>
        </View>
      ) : (
        <T style={{ color: color.mist, fontSize: 12 }}>Tidak ada yang diputar</T>
      )}
      <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center' }}>
        <IconButton icon="previous" label="Sebelumnya" onPress={() => control('previous')} />
        <IconButton icon={m.playing ? 'pause' : 'play'} label={m.playing ? 'Jeda' : 'Putar'} onPress={() => control('play-pause')} />
        <IconButton icon="next" label="Berikutnya" onPress={() => control('next')} />
      </View>
      {vol && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <IconButton icon="minus" label="Kecilkan volume" onPress={() => control('volume', Math.max(0, vol.level - 1))} />
          <View style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: color.line, overflow: 'hidden' }}>
            <View style={{ width: `${(vol.level / vol.max) * 100}%`, height: '100%', backgroundColor: color.torii }} />
          </View>
          <IconButton icon="plus" label="Besarkan volume" onPress={() => control('volume', Math.min(vol.max, vol.level + 1))} />
        </View>
      )}
    </View>
  );
}
