// Aplikasi HP: buka app di jendela sendiri (seperti Phone Link) dan kelola app (ukuran, info, hapus).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Card, Chips, ConfirmDialog, SearchBar, Segmented, T, TextButton, Title, color, radius, space, useDebounced, NeedsDebug } from '../ui.jsx';
import { isLanDevice } from '../devices.js';
import { Locked } from './Screen.jsx';
import { formatSize, smartSearch } from '../search.js';

const link = window.oneLink;
const MODES = [['open', 'Buka app'], ['manage', 'Kelola']];
const KINDS = [['user', 'Terpasang'], ['system', 'Bawaan'], ['all', 'Semua']];
const SORTS = [['name', 'Nama'], ['size', 'Ukuran']];
const total = (a) => (a.appSize ?? 0) + (a.dataSize ?? 0) + (a.cacheSize ?? 0);

// Ikon dimuat bertahap (paling banyak 4 sekaligus) saat mendekati layar
const queue = [];
let running = 0;
function pump() {
  while (running < 4 && queue.length) {
    const e = queue.shift();
    if (e.cancelled) continue;
    running++;
    e.job().then(e.done, () => e.done(null)).finally(() => {
      running--;
      pump();
    });
  }
}

function Icon({ serial, app, size = 44 }) {
  const ref = useRef(null);
  const [src, setSrc] = useState(null);
  useEffect(() => {
    if (app.fallback) return; // app HP versi lama tidak mengirim ikon
    let entry = null;
    let alive = true;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting || entry) return;
      io.disconnect();
      entry = { job: () => link.appIcon(serial, app.pkg, app.version), done: (u) => alive && setSrc(u), cancelled: false };
      queue.push(entry);
      pump();
    }, { rootMargin: '300px' });
    io.observe(ref.current);
    return () => {
      alive = false;
      io.disconnect();
      if (entry) entry.cancelled = true;
    };
  }, [serial, app.pkg]);
  return (
    <div ref={ref} style={{ width: size, height: size, borderRadius: size * 0.28, overflow: 'hidden', background: src ? 'transparent' : color.tile, flex: 'none',
      display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {src ? <img src={src} alt="" className="fade-in" style={{ width: '100%', height: '100%' }} />
        : <T style={{ color: color.muted, fontSize: size * 0.4 }}>{app.label.slice(0, 1).toUpperCase()}</T>}
    </div>
  );
}

const PART = [['appSize', 'App', color.accent], ['dataSize', 'Data', color.violet], ['cacheSize', 'Cache', color.good]];

/** Kartu kelola: ikon, nama, total ukuran dengan bar komposisi, Buka, dan menu Lainnya. */
function ManageCard({ serial, app: a, menuOpen, setMenu, open, info, stop, remove }) {
  const sum = total(a);
  return (
    <View dataSet={{ item: 1 }} style={{ backgroundColor: color.card, borderRadius: radius.l, padding: space.m, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Icon serial={serial} app={a} size={40} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <T numberOfLines={1} style={{ fontWeight: '600' }}>{a.label}</T>
          <T numberOfLines={1} style={{ color: color.muted, fontSize: 11 }}>{a.version ? `v${a.version}` : a.pkg}{a.system ? ', bawaan' : ''}</T>
        </View>
      </View>
      {sum > 0 ? (
        <View style={{ gap: 6 }}>
          <T style={{ fontWeight: '600', fontSize: 20 }}>{formatSize(sum)}</T>
          <View style={{ flexDirection: 'row', height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: color.tile, gap: 2 }}>
            {PART.map(([k,, c]) => (a[k] ? <View key={k} style={{ width: `${(a[k] / sum) * 100}%`, backgroundColor: c }} /> : null))}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 10 }}>
            {PART.map(([k, label, c]) => (
              <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c }} />
                <T style={{ fontSize: 11, color: color.muted }}>{label} {formatSize(a[k] ?? 0)}</T>
              </View>
            ))}
          </View>
        </View>
      ) : (
        <T style={{ color: color.muted, fontSize: 12 }}>Ukuran belum tersedia</T>
      )}
      <View style={{ flexDirection: 'row', marginLeft: -8, marginBottom: -6 }}>
        <TextButton title="Buka" onPress={open} />
        <TextButton title={menuOpen ? 'Tutup' : 'Lainnya'} onPress={() => setMenu(!menuOpen)} />
      </View>
      {menuOpen && (
        <View dataSet={{ item: 1 }} style={{ borderTopWidth: 1, borderColor: color.line, paddingTop: 6, marginLeft: -8, gap: 0, alignItems: 'flex-start' }}>
          <TextButton title="Info di HP" onPress={info} />
          <TextButton title="Paksa berhenti" onPress={stop} />
          {remove && <TextButton title="Hapus app" onPress={remove} />}
        </View>
      )}
    </View>
  );
}

export default function Apps({ device, sessions, act }) {
  const serial = isLanDevice(device) ? undefined : device?.serial; // mode Tanpa debug: tidak ada adb untuk dibaca
  const [apps, setApps] = useState(null);
  const [mode, setMode] = useState('open');
  const [kind, setKind] = useState('user');
  const [sort, setSort] = useState('name');
  const [query, setQuery] = useState('');
  const [confirm, setConfirm] = useState(null); // {title, message, confirm, run}
  const [menu, setMenu] = useState(null); // paket yang menu Lainnya-nya terbuka
  const q = useDebounced(query, 250);

  const load = async () => {
    if (!serial) return;
    setApps(null);
    setApps((await act(() => link.listApps(serial))) ?? []);
  };
  useEffect(() => void load(), [serial]);

  const results = useMemo(() => {
    const list = (apps ?? []).filter((a) => kind === 'all' || (kind === 'system' ? a.system : !a.system));
    const sorted = sort === 'size' ? [...list].sort((x, y) => total(y) - total(x)) : list;
    // Cari di nama app dan nama paket, tahan salah ketik
    const found = smartSearch(sorted.map((a) => ({ ...a, name: `${a.label} ${a.pkg}` })), q);
    return found.map((a) => apps.find((x) => x.pkg === a.pkg));
  }, [apps, kind, sort, q]);

  const isOpen = (pkg) => sessions.apps?.includes(`${serial}|${pkg}`);
  const [where, setWhereState] = useState(() => localStorage.getItem('onelink.appWhere') ?? 'mirror');
  const setWhere = (v) => {
    localStorage.setItem('onelink.appWhere', v);
    setWhereState(v);
  };
  const open = (a, at = where) => act(() => link.openApp(serial, a.pkg, a.label, localStorage.getItem('onelink.audio') ?? 'desktop',
    at, localStorage.getItem('onelink.screenOff') === '1'),
  (r) => (r?.where === 'window'
    ? (r.restarted ? `${a.label} sedang terbuka di HP, jadi dimulai ulang supaya tampil di jendela sendiri` : `${a.label} dibuka di jendela sendiri`)
    : `${a.label} dibuka di HP${r?.started ? ', mirroring dimulai' : ''}`));
  const ask = (title, message, confirmLabel, run) => setConfirm({ title, message, confirm: confirmLabel, run });

  if (!device) return (<View><Title hint="App di HP.">Aplikasi</Title><Locked /></View>);
  if (isLanDevice(device)) return (<View><Title hint="App di HP.">Aplikasi</Title><NeedsDebug what="Membuka dan mengelola app" /></View>);

  return (
    <View>
      <Title hint="Buka app HP dari komputer, atau kelola app yang terpasang.">Aplikasi</Title>
      <Card style={{ gap: 10, padding: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.m }}>
          <Segmented label="Yang dilakukan" options={MODES} value={mode} onChange={setMode} />
          <View style={{ flex: 1, minWidth: 260 }}>
            <SearchBar value={query} onChange={setQuery} placeholder="Cari app, mis. whatsap atau com.whatsapp" />
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: space.m, flexWrap: 'wrap', alignItems: 'center' }}>
          <Chips options={KINDS} value={kind} onChange={setKind} />
          {mode === 'manage' && <Chips options={SORTS} value={sort} onChange={setSort} />}
          <View style={{ marginLeft: 'auto' }}><TextButton title="Muat ulang" onPress={load} /></View>
        </View>
        {apps?.some((a) => a.fallback) && (
          <T style={{ color: color.muted, fontSize: 12 }}>Perbarui app Olyzano Link di HP untuk melihat nama dan ikon app. Sekarang hanya nama paket yang tampil.</T>
        )}
      </Card>

      {apps === null ? (
        <Card><T style={{ color: color.muted }}>Memuat daftar app…</T></Card>
      ) : results.length === 0 ? (
        <Card><T style={{ color: color.muted }}>{apps.length ? 'Tidak ada app yang cocok.' : 'Tidak ada app.'}</T></Card>
      ) : mode === 'open' ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.m, marginBottom: space.s }}>
            <T style={{ color: color.muted }}>{results.length} app, klik untuk membuka</T>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 'auto' }}>
              <T style={{ color: color.muted, fontSize: 12 }}>Buka di</T>
              <Segmented label="Buka app di" options={[['mirror', 'Layar HP'], ['window', 'Jendela terpisah']]} value={where} onChange={setWhere} />
            </View>
          </View>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))', gap: space.s }}>
            {results.map((a) => (
              <Pressable key={a.pkg} role="button" aria-label={`Buka ${a.label}`} onPress={() => open(a)}
                style={({ hovered, pressed }) => ({ alignItems: 'center', gap: 8, padding: 12, borderRadius: radius.m,
                  backgroundColor: hovered ? color.card : 'transparent', transform: [{ scale: pressed ? 0.96 : 1 }] })}>
                <Icon serial={serial} app={a} size={52} />
                <T numberOfLines={2} style={{ fontSize: 12, textAlign: 'center' }}>{a.label}</T>
                {isOpen(a.pkg) && <T style={{ fontSize: 10, color: color.good }}>Terbuka</T>}
              </Pressable>
            ))}
          </div>
          <T style={{ color: color.muted, fontSize: 12, marginTop: space.m }}>
            {where === 'mirror'
              ? 'App dibuka di layar HP dan tampil di jendela mirror; mirroring dimulai jika belum berjalan.'
              : 'Jendela terpisah memakai layar virtual (Android 10+), jadi layar HP tidak ikut berubah. App yang sedang terbuka di HP dimulai ulang supaya pindah ke jendela itu.'}
            {' '}Beberapa app (mis. app bank) menampilkan layar hitam karena melarang tangkapan layar.
          </T>
        </>
      ) : (
        <>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.s }}>
            <T style={{ color: color.muted }}>{results.length} app, {formatSize(results.reduce((s, a) => s + total(a), 0))}</T>
            <TextButton title="Bersihkan cache semua app" onPress={() => ask('Bersihkan cache semua app?',
              'Android menghapus file sementara milik semua app untuk mengosongkan ruang. Data, akun, dan chat tidak terhapus. Hapus cache per app tersedia di Info di HP.',
              'Bersihkan', () => act(() => link.trimCaches(serial), 'Cache app dibersihkan').then(load))} />
          </View>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: space.s, alignItems: 'start' }}>
            {results.map((a) => (
              <ManageCard key={a.pkg} serial={serial} app={a} menuOpen={menu === a.pkg} setMenu={(v) => setMenu(v ? a.pkg : null)}
                open={() => open(a)}
                info={() => act(() => link.appAction(serial, a.pkg, 'info'), 'Halaman info app dibuka di HP')}
                stop={() => act(() => link.appAction(serial, a.pkg, 'stop'), `${a.label} dihentikan`)}
                remove={a.system ? null : () => ask(`Hapus ${a.label}?`,
                  `${a.label} dan semua datanya akan dihapus dari HP. Ini tidak bisa dibatalkan.`,
                  'Hapus app', () => act(() => link.appAction(serial, a.pkg, 'uninstall'), `${a.label} dihapus dari HP`).then(load))} />
            ))}
          </div>
        </>
      )}

      {confirm && (
        <ConfirmDialog title={confirm.title} message={confirm.message} confirm={confirm.confirm}
          onCancel={() => setConfirm(null)} onConfirm={() => { const run = confirm.run; setConfirm(null); run(); }} />
      )}
    </View>
  );
}
