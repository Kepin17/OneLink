// Tautan berbagi: membuat, melihat siapa yang mengunduh, memperpanjang, dan mematikan.
// Enkripsi dan pengirimannya di app/tautan.py milik OneDesk. Halaman yang dibuka penerima ada di app/tautan/.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pressable, View } from 'react-native';
import { Badge, Button, Card, ConfirmDialog, Empty, Icon, Input, Segmented, Switch, T, TextButton, Title, color, space } from '../ui.jsx';
import { formatSize } from '../search.js';
import { linkAbout, linkLeft } from '../../../shared/cloud.js';
import { qr } from '../../../shared/qr.js';

const link = window.oneLink;
const DATE = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const TIMES = [[1, '1 jam'], [24, '1 hari'], [168, '7 hari'], [720, '30 hari']];
const muted = { color: color.muted, fontSize: 12.5, lineHeight: 18 };
const line = { borderTopWidth: 1, borderColor: color.line };
const title = (names) => (names.length > 1 ? `${names[0]} dan ${names.length - 1} lainnya` : names[0]);

const Option = ({ name, hint, children }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
    <View style={{ flex: 1, minWidth: 150 }}><T style={{ fontWeight: '500' }}>{name}</T>{hint ? <T style={muted}>{hint}</T> : null}</View>
    {children}
  </View>
);

/** Kode QR tautan, dihitung di laptop ini. Selalu hitam di atas putih supaya semua kamera bisa membacanya, dan tepi putih empat kotak bagian dari kodenya. */
const Code = ({ text }) => {
  const m = qr(text);
  if (!m) return null; // domain yang sangat panjang tidak muat
  const d = m.map((row, y) => Array.from(row, (on, x) => (on ? `M${x + 4} ${y + 4}h1v1h-1z` : '')).join('')).join('');
  return (
    <svg role="img" aria-label="Kode QR tautan" viewBox={`0 0 ${m.length + 8} ${m.length + 8}`} width={196} height={196} shapeRendering="crispEdges" style={{ background: '#FFFFFF', borderRadius: 16, flex: 'none' }}>
      <path d={d} fill="#000000" />
    </svg>
  );
};

/** start: [{ id } atau { path }, name]. onClose(true) setelah tautannya jadi. */
export function ShareDialog({ start, act, onClose, onSettings }) {
  const [files, setFiles] = useState(start);
  const [hours, setHours] = useState(24);
  const [once, setOnce] = useState(false);
  const [locked, setLocked] = useState(false);
  const [password, setPassword] = useState('');
  const [seen, setSeen] = useState(false);
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [made, setMade] = useState(null);
  const sending = busy && info?.sending;

  useEffect(() => {
    let timer;
    let alive = true;
    const loop = async () => {
      const r = await link.cloud({ do: 'links', quick: true }).catch((e) => { setProblem(e.message); return null; });
      if (alive && r) setInfo(r);
      if (alive && busy) timer = setTimeout(loop, 1000);
    };
    loop();
    return () => { alive = false; clearTimeout(timer); };
  }, [busy]);
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && !busy && onClose(Boolean(made));
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [busy, made]);

  const short = locked && password.length < 6;
  const make = async () => {
    setBusy(true);
    setProblem('');
    try {
      const got = await link.cloud({ do: 'linkNew', ids: files.map((f) => f.id).filter(Boolean), paths: files.map((f) => f.path).filter(Boolean), hours, once, password: locked ? password : '' });
      setMade(got);
      setBusy(false);
    } catch (e) {
      setProblem(e.message);
      setBusy(false);
    }
  };
  const add = async () => setFiles([...files, ...(await link.cloud({ do: 'linkPick' })).filter((n) => !files.some((f) => f.path === n.path))]);

  return createPortal(
    <View dataSet={{ backdrop: 1 }} style={{ position: 'fixed', inset: 0, zIndex: 60, backgroundColor: 'rgba(0,0,0,0.32)', justifyContent: 'center', alignItems: 'center' }}>
      <View dataSet={{ sheet: 1 }} role="dialog" aria-label="Bagikan lewat tautan"
        style={{ backgroundColor: color.card, borderRadius: 24, padding: 22, gap: 16, width: 480, maxWidth: '92%', maxHeight: '92%', overflow: 'auto' }}>
        {made ? null : <T style={{ fontWeight: '600', fontSize: 18, lineHeight: 25 }}>Bagikan lewat tautan</T>}
        {made ? (
          <>
            <View style={{ alignItems: 'center', gap: 6 }}>
              <Code text={made.url} />
              <T role="status" style={{ fontWeight: '600', fontSize: 18, lineHeight: 25, marginTop: 8 }}>Tautan sudah disalin</T>
              <T style={{ ...muted, textAlign: 'center' }}>Pindai dengan kamera HP, atau tempel tautannya. Berlaku sampai {DATE.format(made.expires * 1000)}.</T>
              <T numberOfLines={1} style={{ ...muted, maxWidth: '100%' }}>{made.url.replace('https://', '')}</T>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 12 }}>
              <Button kind="ghost" title="Salin lagi" onPress={() => act(() => link.cloud({ do: 'linkCopy', url: made.url }), 'Tautan sudah disalin')} />
              <Button title="Selesai" onPress={() => onClose(true)} />
            </View>
          </>
        ) : info && !info.ready ? (
          <>
            <T style={{ color: color.muted }}>Siapkan domainmu sekali di Pengaturan Olyzano Desk, bagian Share links. Sesudah itu file bisa dibagikan ke siapa saja.</T>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 12 }}><Button kind="ghost" title="Tutup" onPress={() => onClose()} /><Button title="Buka Pengaturan" onPress={() => { onSettings(); onClose(); }} /></View>
          </>
        ) : (
          <>
            <View>
              <View style={{ maxHeight: 176, overflow: 'auto' }}>
                {files.map((f, i) => (
                  <View key={f.id ?? f.path} style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 }, i > 0 && line]}>
                    <Badge name="text" size={34} />
                    <T numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>{f.name}</T>
                    {files.length > 1 && !busy ? (
                      <Pressable role="button" aria-label={`Keluarkan ${f.name}`} onPress={() => setFiles(files.filter((x) => x !== f))} style={({ hovered }) => ({ padding: 7, borderRadius: 14, backgroundColor: hovered ? color.tile : 'transparent' })}>
                        <Icon name="close" size={15} tint={color.muted} />
                      </Pressable>
                    ) : null}
                  </View>
                ))}
              </View>
              <View style={{ alignSelf: 'flex-start', marginLeft: -11, marginTop: 4 }}><TextButton title="Tambah file" disabled={busy} onPress={add} /></View>
            </View>
            <View style={{ gap: 8 }}>
              <T style={{ fontWeight: '500' }}>Berlaku selama</T>
              <Segmented fill label="Berlaku selama" options={TIMES} value={hours} onChange={setHours} />
            </View>
            <Option name="Sekali unduh" hint="Setiap file hanya bisa diunduh satu kali"><Switch label="Sekali unduh" value={once} onChange={setOnce} disabled={busy} /></Option>
            <Option name="Kata sandi" hint="Kirim terpisah dari tautannya"><Switch label="Kata sandi" value={locked} onChange={setLocked} disabled={busy} /></Option>
            {locked ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: -6 }}>
                <Input value={password} onChangeText={setPassword} secureTextEntry={!seen} autoFocus autoComplete="off" placeholder="Paling sedikit 6 huruf" aria-label="Isi kata sandi" />
                <TextButton title={seen ? 'Sembunyikan' : 'Lihat'} onPress={() => setSeen(!seen)} />
              </View>
            ) : null}
            {problem ? <T role="alert" style={{ color: color.bad, fontSize: 13 }}>{problem}</T> : null}
            {busy ? <Progress sending={sending} /> : null}
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 12 }}>
              <Button kind="ghost" title={busy ? 'Tutup' : 'Batal'} onPress={() => onClose(busy)} />
              <Button title={busy ? 'Mengunggah…' : 'Buat dan salin tautan'} disabled={busy || short || !files.length || !info} onPress={make} />
            </View>
          </>
        )}
      </View>
    </View>,
    document.body,
  );
}

const Progress = ({ sending }) => (
  <View style={{ gap: 6 }}>
    <T style={muted}>{sending?.share ? `Mengunggah, ${Math.round(sending.share * 100)}%` : 'Mengenkripsi di laptop ini'}</T>
    <View role="progressbar" aria-label="Kemajuan unggahan" aria-valuenow={Math.round((sending?.share ?? 0) * 100)} style={{ height: 5, borderRadius: 3, backgroundColor: color.tile, overflow: 'hidden' }}>
      <View style={{ height: 5, borderRadius: 3, width: `${(sending?.share ?? 0) * 100}%`, backgroundColor: color.accent }} />
    </View>
  </View>
);

const Tag = ({ icon, children }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: color.tile, borderRadius: 11, paddingVertical: 2, paddingHorizontal: 9 }}>
    {icon ? <Icon name={icon} size={12} tint={color.muted} /> : null}<T style={{ ...muted, fontSize: 12 }}>{children}</T>
  </View>
);
const Figure = ({ value, label }) => (
  <View style={{ flex: 1, minWidth: 110, backgroundColor: color.tile, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 14 }}>
    <T style={{ fontSize: 22, lineHeight: 28, fontWeight: '600' }}>{value}</T><T style={muted}>{label}</T>
  </View>
);
const Part = ({ name, items }) => (
  <View>
    <T style={{ fontWeight: '600', fontSize: 13, marginBottom: 4 }}>{name}</T>
    {items.map((x, i) => (
      <View key={i} style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 }, line]}>
        {x.icon ? <Icon name={x.icon} size={18} tint={color.link} /> : null}
        <View style={{ flex: 1, minWidth: 0 }}><T numberOfLines={1}>{x.name}</T>{x.hint ? <T style={muted}>{x.hint}</T> : null}</View>
        <T style={muted}>{x.aside}</T>
      </View>
    ))}
  </View>
);

function LinkCard({ row, act, reload }) {
  const [open, setOpen] = useState(false);
  const [longer, setLonger] = useState(false);
  const [asking, setAsking] = useState(false);
  const left = linkLeft(row);
  const tint = left.share < 0.15 ? color.caution : color.accent;
  const change = async (request, say) => { await act(() => link.cloud({ ...request, id: row.id }), say); reload(); };
  return (
    <Card style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Badge name="share" size={42} />
        <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
          <T numberOfLines={1} style={{ fontWeight: '600', fontSize: 15 }}>{title(row.files.map((f) => f.name))}</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            <Tag>{linkAbout(row)}</Tag>
            {row.password ? <Tag icon="lock">Kata sandi</Tag> : null}
            {row.once ? <Tag>Sekali unduh</Tag> : null}
            {row.from === 'hp' ? <Tag icon="phone">Dari HP</Tag> : null}
          </View>
        </View>
        {row.ended ? null : <Button kind="ghost" title="Salin tautan" onPress={() => act(() => link.cloud({ do: 'linkCopy', url: row.url }), 'Tautan sudah disalin')} />}
        <Pressable role="button" aria-expanded={open} aria-label={`${open ? 'Tutup' : 'Buka'} rincian ${row.files[0].name}`} onPress={() => setOpen(!open)} style={({ hovered }) => ({ padding: 9, borderRadius: 18, backgroundColor: hovered ? color.tile : 'transparent' })}>
          <Icon name="next" size={16} tint={color.muted} style={{ transform: `rotate(${open ? -90 : 90}deg)`, transition: 'transform 220ms' }} />
        </Pressable>
      </View>
      {row.ended ? <T style={muted}>{row.ended}, dibuat {DATE.format(row.made * 1000)}</T> : (
        <View style={{ gap: 6 }}>
          <T style={{ ...muted, color: left.share < 0.15 ? color.caution : color.muted }}>{left.text}</T>
          <View style={{ height: 4, borderRadius: 2, backgroundColor: color.tile, overflow: 'hidden' }}><View style={{ height: 4, borderRadius: 2, width: `${left.share * 100}%`, backgroundColor: tint }} /></View>
        </View>
      )}
      {open ? (
        <View className="fade-in" style={{ gap: 16, marginTop: 4 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <Figure value={row.opened} label="Perangkat membuka" /><Figure value={row.took} label="Perangkat mengunduh" /><Figure value={row.count} label="Kali diunduh" />
          </View>
          {row.ended ? null : (
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
              <Code text={row.url} />
              <View style={{ flex: 1, minWidth: 160 }}><T style={{ fontWeight: '600', fontSize: 13 }}>Buka di HP</T><T style={muted}>Arahkan kamera HP ke kode ini.{row.password ? ' Kata sandinya tetap diminta.' : ''}</T></View>
            </View>
          )}
          <Part name="Per file" items={row.files.map((f) => ({ name: f.name, hint: formatSize(f.size), aside: f.count ? `${f.count} kali, ${f.devices} perangkat` : 'Belum diunduh' }))} />
          {row.devices.length ? <Part name="Per perangkat" items={row.devices.map((d) => ({ name: d.kind, icon: /Android|iPhone/.test(d.kind) ? 'phone' : 'monitor', hint: `Terakhir ${DATE.format(d.at * 1000)}`, aside: d.count ? `${d.count} kali unduh` : 'Hanya membuka' }))} /> : null}
          {row.ended ? null : longer ? (
            <View style={{ gap: 8 }}>
              <T style={muted}>Berlaku lagi mulai sekarang selama</T>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {TIMES.map(([h, label]) => <Button key={h} kind="ghost" title={label} onPress={() => { setLonger(false); change({ do: 'linkMore', hours: h }, 'Masa berlakunya sudah diganti'); }} />)}
                <TextButton title="Batal" onPress={() => setLonger(false)} />
              </View>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10 }}>
              <Button kind="ghost" title="Ubah masa berlaku" onPress={() => setLonger(true)} />
              <Button kind="ghost" title="Matikan tautan" onPress={() => setAsking(true)} />
            </View>
          )}
        </View>
      ) : null}
      {asking ? <ConfirmDialog title="Matikan tautan ini?" message="Tidak ada yang bisa membukanya lagi, dan salinannya dihapus dari server. File aslimu tetap ada. File yang sudah diunduh orang lain tidak bisa ditarik kembali." confirm="Matikan" onCancel={() => setAsking(false)} onConfirm={() => { setAsking(false); change({ do: 'linkOff' }, 'Tautan sudah dimatikan'); }} /> : null}
    </Card>
  );
}

export default function Links({ act, setCatcher, onBack, onSettings }) {
  const [info, setInfo] = useState(null);
  const [problem, setProblem] = useState('');
  const [past, setPast] = useState(false);
  const [sharing, setSharing] = useState(null);
  const read = async () => {
    if (document.hidden) return;
    await link.cloud({ do: 'links' }).then((r) => { setInfo(r); setProblem(''); }, (e) => setProblem(e.message));
  };
  useEffect(() => {
    let alive = true;
    let timer;
    const loop = async () => { await read(); if (alive) timer = setTimeout(loop, 15_000); };
    loop();
    return () => { alive = false; clearTimeout(timer); };
  }, []);
  useEffect(() => {
    if (!info?.ready || sharing) return undefined;
    setCatcher({ title: 'Lepas untuk membagikan', hint: 'Pilih masa berlakunya sesudah ini.', take: (paths) => setSharing(paths.map((p) => ({ path: p, name: p.split('/').pop() }))) });
    return () => setCatcher(null);
  }, [info?.ready, Boolean(sharing)]);
  const pick = async () => { const got = await act(() => link.cloud({ do: 'linkPick' })); if (got?.length) setSharing(got); };

  const live = info?.links.filter((l) => !l.ended) ?? [];
  const over = info?.links.filter((l) => l.ended) ?? [];
  const shown = past ? over : live;
  return (
    <View>
      <View style={{ alignSelf: 'flex-start', marginLeft: -11, marginBottom: 2 }}><TextButton title="Kembali ke Cloud" onPress={onBack} /></View>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.m, marginBottom: 4 }}>
        <View style={{ flex: 1, minWidth: 220 }}>
          <Title hint={live.length ? `${live.length} aktif, memakai ${formatSize(live.reduce((a, l) => a + l.size, 0))} di server` : 'Kirim file ke siapa saja lewat domainmu sendiri.'}>Tautan dibagikan</Title>
        </View>
        {info?.ready ? <Button title="Bagikan file" onPress={pick} /> : null}
      </View>
      {info?.links.length ? <View style={{ marginBottom: space.m }}><Segmented label="Tautan" options={[[false, `Aktif ${live.length}`], [true, `Berakhir ${over.length}`]]} value={past} onChange={setPast} /></View> : null}
      {info?.sending ? <Card><T style={{ fontWeight: '500' }}>{info.sending.name}{info.sending.count > 1 ? ` dan ${info.sending.count - 1} lainnya` : ''}</T><Progress sending={info.sending} /></Card> : null}
      {info && !info.online ? <T style={{ ...muted, marginBottom: space.m }}>Server tidak terjangkau. Jumlah unduhannya dari pembaruan terakhir.</T> : null}
      {!info ? <Card>{problem ? <Empty icon="share" title={problem} /> : <T style={{ color: color.muted }}>Memuat…</T>}</Card>
        : !info.ready && !info.links.length ? (
          <Card><Empty icon="share" title="Domain belum disiapkan" hint="Siapkan sekali di Pengaturan Olyzano Desk, bagian Share links. Sesudah itu file bisa dibagikan ke siapa saja, terenkripsi sejak dari laptop ini.">
            <View style={{ marginTop: 12 }}><Button title="Buka Pengaturan" onPress={onSettings} /></View>
          </Empty></Card>
        ) : shown.length ? shown.map((row) => <LinkCard key={row.id} row={row} act={act} reload={read} />) : (
          <Card><Empty icon="share" title={past ? 'Belum ada yang berakhir' : 'Belum ada tautan aktif'} hint={past ? 'Tautan yang berakhir tampil di sini selama 30 hari.' : 'Tekan Bagikan file, atau seret file ke jendela ini.'} /></Card>
        )}
      {sharing ? <ShareDialog act={act} start={sharing} onSettings={onSettings} onClose={(made) => { setSharing(null); if (made) setPast(false); read(); }} /> : null}
    </View>
  );
}
