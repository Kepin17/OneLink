// Isi satu server setelah masuk: beranda sesuai isi VPS, pantauan, dan halaman fitur dari shared/tools.js.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pressable, View } from 'react-native';
import { Badge, Boxed, Button, Cell, ConfirmDialog, Segmented, Switch, T, TextButton, color, radius, space } from '../ui.jsx';
import { STATS_COMMAND, parseStats, upFor } from '../../../shared/ssh.js';
import { PANELS, PROBE, parseProbe, perform, runScript, tiles } from '../../../shared/tools.js';
import { STATE_LABEL, checkServer } from '../../../shared/ops.js';
import { formatSize } from '../search.js';
import { pretty } from '../../../shared/pretty.js';

export const MONO = '"DejaVu Sans Mono", Consolas, "Liberation Mono", monospace';

/** Jendela kecil di tengah layar. */
export function Dialog({ title, children, width = 440 }) {
  // Lewat portal supaya menutupi seluruh jendela, walau dipanggil dari dalam kartu
  return createPortal(
    <View dataSet={{ backdrop: 1 }} style={{ position: 'fixed', inset: 0, zIndex: 60, backgroundColor: 'rgba(0,0,0,0.32)', justifyContent: 'center', alignItems: 'center' }}>
      <View dataSet={{ sheet: 1 }} role="dialog" aria-label={title}
        style={{ backgroundColor: color.card, borderRadius: 24, padding: space.l, gap: space.m, width, maxWidth: '92%', maxHeight: '88%' }}>
        <T style={{ fontWeight: '600', fontSize: 18, lineHeight: 25 }}>{title}</T>
        {children}
      </View>
    </View>,
    document.body,
  );
}

const box = { padding: 12, borderRadius: radius.m, backgroundColor: color.tile, borderWidth: 0, color: color.text, fontSize: 12.5, fontFamily: MONO, outline: 'none', resize: 'vertical' };

const typed = (f) => !['switch', 'select', 'area'].includes(f.type);
const runs = (fields) => fields.reduce((all, f) => {
  const last = all[all.length - 1];
  if (last && typed(f) && typed(last[0])) last.push(f);
  else all.push([f]);
  return all;
}, []);

/** Formulir dari daftar `fields`. */
export function FormDialog({ title, fields, submit = 'Jalankan', note, error, busy, onSubmit, onCancel }) {
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((f) => [f.key, f.value ?? (f.type === 'switch' ? false : '')])));
  const set = (key) => (value) => setValues((old) => ({ ...old, [key]: value }));
  const send = () => !busy && onSubmit(values);
  return (
    <Dialog title={title} width={fields.some((f) => f.type === 'area') ? 1200 : 520}>
      {note ? <T style={{ color: color.muted }}>{note}</T> : null}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, overflowY: 'auto', minHeight: 0 }}>
        {runs(fields).map((run) => {
          const f = run[0];
          if (typed(f)) return (
            // Isian teks yang berurutan berbagi satu kotak
            <Boxed key={f.key} style={{ flexShrink: 0 }}>
              {run.map((g) => <Cell key={g.key} label={g.label} value={values[g.key]} onChangeText={set(g.key)} placeholder={g.placeholder}
                secureTextEntry={g.type === 'password'} autoFocus={g === fields[0]} onSubmitEditing={send} />)}
            </Boxed>
          );
          return (
            <View key={f.key} style={{ gap: 5 }}>
              {f.type === 'switch' ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <T style={{ flex: 1 }}>{f.label}</T>
                  <Switch label={f.label} value={values[f.key]} onChange={set(f.key)} />
                </View>
              ) : (
                <>
                  <T style={{ fontSize: 12.5, color: color.muted, fontWeight: '600' }}>{f.label}</T>
                  {f.type === 'select' ? <Segmented wrap label={f.label} options={f.options} value={values[f.key]} onChange={set(f.key)} />
                    : <textarea aria-label={f.label} value={values[f.key]} onChange={(e) => set(f.key)(e.target.value)} placeholder={f.placeholder} rows={f.rows ?? 4} spellCheck={false} autoFocus={f === fields[0]} style={fields.filter((g) => g.type === 'area').length === 1 ? { ...box, height: '62vh' } : box} />}
                </>
              )}
            </View>
          );
        })}
      </div>
      {error ? <T style={{ color: color.bad }}>{error}</T> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 12 }}>
        <Button kind="ghost" title="Batal" onPress={onCancel} />
        <Button title={busy ? 'Menunggu…' : submit} disabled={busy} onPress={send} />
      </View>
    </Dialog>
  );
}

const Meter = ({ label, value, percent, hint }) => (
  <View style={{ flexGrow: 1, flexBasis: 170, gap: 6, padding: 14, borderRadius: radius.m, backgroundColor: color.tile }}>
    <T style={{ color: color.muted, fontSize: 12.5 }}>{label}</T>
    <T style={{ fontWeight: '600', fontSize: 20, lineHeight: 26 }}>{value}</T>
    <View style={{ height: 5, borderRadius: 3, backgroundColor: color.line, overflow: 'hidden' }}>
      <View style={{ height: 5, width: `${Math.min(100, percent)}%`, backgroundColor: percent >= 85 ? color.bad : color.accent }} />
    </View>
    <T numberOfLines={1} style={{ color: color.muted, fontSize: 12 }}>{hint}</T>
  </View>
);

/** CPU, RAM, dan disk; diperbarui tiap 5 detik selama tampil. */
export function Stats({ ssh, session, every = 5000 }) {
  const [s, setS] = useState(undefined);
  useEffect(() => {
    let on = true, timer;
    const read = async () => {
      const r = await ssh({ op: 'exec', session, command: STATS_COMMAND }).catch(() => null);
      if (!on) return;
      setS(r ? parseStats(r.text) : null);
      timer = setTimeout(read, every);
    };
    read();
    return () => { on = false; clearTimeout(timer); };
  }, [session]);
  if (!s) return <T style={{ color: color.muted }}>{s === null ? 'Pantauan hanya untuk server Linux.' : 'Membaca keadaan server…'}</T>;
  const root = s.disks.find((d) => d.mount === '/') ?? s.disks[0];
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <Meter label="CPU" value={`${s.cpu}%`} percent={s.cpu} hint={`${s.cores} inti, beban ${s.load[0]?.toFixed(2)}`} />
        <Meter label="RAM" value={formatSize(s.mem.used)} percent={(s.mem.used / s.mem.total) * 100} hint={`dari ${formatSize(s.mem.total)}`} />
        {root ? <Meter label="Disk" value={`${root.percent}%`} percent={root.percent} hint={`${formatSize(root.used)} dari ${formatSize(root.total)}`} /> : null}
      </View>
      {s.disks.filter((d) => d !== root).map((d) => <T key={d.mount} style={{ color: color.muted, fontSize: 12.5 }}>{d.mount}: {d.percent}% dari {formatSize(d.total)}</T>)}
      <T style={{ color: color.muted, fontSize: 12.5 }}>Hidup {upFor(s.uptime)}</T>
    </View>
  );
}

/** Beranda server: hanya fitur yang memang ada di VPS ini. */
export function ServerHome({ ssh, session, onOpen }) {
  const [info, setInfo] = useState(null);
  const [problem, setProblem] = useState(null);
  useEffect(() => {
    let on = true;
    runScript(ssh, session, PROBE).then((r) => on && setInfo(parseProbe(r.text))).catch((e) => on && setProblem(e.message));
    return () => { on = false; };
  }, [session]);
  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <Stats ssh={ssh} session={session} every={10_000} />
      {problem ? <T style={{ color: color.bad }}>{problem}</T> : null}
      {info ? <T style={{ color: color.muted, fontSize: 12.5 }}>{info.os}, masuk sebagai {info.user}</T> : <T style={{ color: color.muted }}>Mendeteksi isi server…</T>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(220px, 100%), 1fr))', gap: 10 }}>
        {info ? tiles(info).map(([id, icon, title, hint]) => (
          <Pressable key={id} role="button" aria-label={title} onPress={() => onOpen(id, info)}
            style={({ hovered }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.l, backgroundColor: hovered ? color.wash : color.tile })}>
            <Badge name={icon} size={40} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <T style={{ fontWeight: '600' }}>{title}</T>
              <T numberOfLines={2} style={{ color: color.muted, fontSize: 12, lineHeight: 17 }}>{hint}</T>
            </View>
          </Pressable>
        )) : null}
      </div>
    </div>
  );
}

/** Keluaran perintah. `follow`: dibaca ulang tiap 3 detik. */
export function Output({ title, text, onClose }) {
  const el = useRef(null);
  const [raw, setRaw] = useState(false);
  const neat = pretty(text);
  const shown = raw ? text : neat;
  useEffect(() => { if (el.current) el.current.scrollTop = el.current.scrollHeight; }, [shown]);
  return (
    <Dialog title={title} width={1100}>
      <div ref={el} style={{ ...box, overflow: 'auto', whiteSpace: 'pre', minHeight: 120, maxHeight: '60vh', userSelect: 'text' }}>{shown || '(tidak ada keluaran)'}</div>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 12 }}>
        {neat !== text ? <Button kind="ghost" title={raw ? 'Tampilan rapi' : 'Tampilan asli'} onPress={() => setRaw(!raw)} /> : null}
        <Button kind="ghost" title="Tutup" onPress={onClose} />
      </View>
    </Dialog>
  );
}

/** Satu halaman fitur: dibaca dari server, ditampilkan sebagai daftar, tiap aksi jadi formulir atau konfirmasi. */
export function Panel({ ssh, id, session, profile, others, info, act, sudo, connectOther }) {
  const panel = PANELS[id];
  const [view, setView] = useState(null);
  const [problem, setProblem] = useState(null);
  const params = useRef({}); // posisi di dalam halaman (mis. database yang dibuka)
  const [pick, setPick] = useState(null); // baris yang daftar aksinya terbuka
  const [form, setForm] = useState(null); // {action, row, error}
  const [confirm, setConfirm] = useState(null); // {action, row, job, message}
  const [needSudo, setNeedSudo] = useState(null); // {wrong, retry}
  const [busy, setBusy] = useState(null);
  const [output, setOutput] = useState(null);

  const load = useCallback(async (now = params.current) => {
    setProblem(null);
    try {
      const token = panel.token ? (await ssh({ op: 'secret', session, name: 'github' })).value : '';
      const saved = panel.secrets ? JSON.parse((await ssh({ op: 'secret', session, name: panel.secrets[0] })).value || '{}') : undefined;
      const ctx = { profile, info, others, token, saved, params: now };
      const r = await runScript(ssh, session, panel.load(ctx), { root: panel.root, sudo: sudo.current, timeout: 60_000 });
      if (r.needSudo) return setNeedSudo({ wrong: r.wrong, retry: () => load(now) });
      setView(panel.view(r.text, ctx));
    } catch (e) { setProblem(e.message); }
  }, [id, session]);
  useEffect(() => void load({}), [load]);

  const execute = async (action, row, job) => {
    const label = row ? `${action.label} (${row.title})` : action.label;
    setBusy(`${label}…`);
    try {
      const r = await perform(ssh, session, job, { sudo: sudo.current, connectOther, label: `${panel.title}: ${label}` });
      if (r.needSudo) return setNeedSudo({ wrong: r.wrong, retry: () => execute(action, row, job) });
      if (r.params) { params.current = r.params; setView(null); return load(r.params); }
      if (r.message) act(async () => { if (r.bad) throw new Error(r.message); }, r.message);
      if (r.output !== undefined && job.show) setOutput({ title: job.follow ? `${label}, diperbarui tiap 3 detik` : label, text: r.output, follow: job.follow ? job : null });
      if (!job.keep) await load();
    } catch (e) {
      setOutput({ title: `${label} gagal`, text: e.message });
    } finally {
      setBusy(null);
    }
  };

  /** Dari isian ke tugas; galat isian tampil di formulir. */
  // "Ikuti": baca ulang lognya tiap 3 detik, hanya selama jendelanya terbuka
  useEffect(() => {
    const job = output?.follow;
    if (!job) return undefined;
    let on = true, timer;
    const tick = async () => {
      const r = await runScript(ssh, session, job.script, { root: job.root, sudo: sudo.current }).catch(() => null);
      if (!on) return;
      if (r?.text !== undefined) setOutput((now) => (now?.follow === job ? { ...now, text: r.text.trim() } : now));
      timer = setTimeout(tick, 3000);
    };
    timer = setTimeout(tick, 3000);
    return () => { on = false; clearTimeout(timer); };
  }, [output?.follow]);

  const submit = (action, row, values) => {
    let job;
    try { job = action.run(values); } catch (e) { return setForm({ action, row, error: e.message, values }); }
    setForm(null);
    const message = action.ask?.(values) ?? action.confirm;
    if (message) return setConfirm({ action, row, job, message });
    return execute(action, row, job);
  };
  const start = (action, row) => {
    setPick(null);
    if (action.fields) return setForm({ action, row });
    return submit(action, row, {});
  };

  if (needSudo) {
    return (
      <FormDialog title="Kata sandi sudo" submit="Lanjutkan" note="Perlu hak root. Hanya diingat selama tersambung." error={needSudo.wrong ? 'Belum cocok. Coba lagi.' : null}
        fields={[{ key: 'sudo', label: `Kata sandi ${profile.user}`, type: 'password' }]} onCancel={() => setNeedSudo(null)}
        onSubmit={(v) => { sudo.current = v.sudo; const { retry } = needSudo; setNeedSudo(null); retry(); }} />
    );
  }

  const buttons = (actions) => actions.map((a) => <Button key={a.label} kind={a.kind === 'primary' ? 'primary' : 'ghost'} title={a.label} disabled={Boolean(busy)} onPress={() => start(a)} />);
  // Halaman tanpa judul bagian: tombolnya sejajar dengan keterangan di atas
  const pageActions = view?.sections[0] && !view.sections[0].title && view.sections[0].actions?.length ? view.sections[0].actions : null;

  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
      {problem ? <T style={{ color: color.bad }}>{problem}</T> : null}
      {busy ? <T style={{ color: color.link }}>{busy}</T> : null}
      {!view && !problem ? <T style={{ color: color.muted }}>Membaca dari server…</T> : null}
      {view && (view.note || pageActions) ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
          <T style={{ flex: 1, minWidth: 220, color: color.muted, fontSize: 12.5 }}>{view.note}</T>
          {pageActions ? buttons(pageActions) : null}
        </View>
      ) : null}
      {view?.sections.map((section, i) => (
        <View key={section.title ?? i} style={{ gap: 4 }}>
          {section.title ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, minHeight: 36 }}>
              <T style={{ flex: 1, minWidth: 120, fontWeight: '600', fontSize: 15 }}>{section.title}</T>
              {section.actions ? buttons(section.actions) : null}
            </View>
          ) : null}
          {section.rows.length === 0 && section.empty ? <T style={{ color: color.muted }}>{section.empty}</T> : null}
          {section.rows.map((row, n) => (
            <View key={row.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderTopWidth: n ? 1 : 0, borderColor: color.line }}>
              <Badge name={row.icon} size={34} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <T numberOfLines={1} style={{ fontWeight: '600', flexShrink: 1 }}>{row.title}</T>
                  {row.badge ? <T style={{ fontSize: 11, color: color.link, backgroundColor: color.wash, borderRadius: 8, paddingHorizontal: 7 }}>{row.badge}</T> : null}
                </View>
                {row.hint ? <T numberOfLines={3} style={{ color: color.muted, fontSize: 12.5, lineHeight: 18 }}>{row.hint}</T> : null}
              </View>
              {row.main && row.actions?.length > 1 ? <Button title={row.main} disabled={Boolean(busy)} onPress={() => start(row.actions.find((a) => a.label === row.main), row)} /> : null}
              {row.actions?.length === 1 ? <TextButton title={row.actions[0].label} disabled={Boolean(busy)} onPress={() => start(row.actions[0], row)} />
                : row.actions?.length ? <TextButton title="Kelola" disabled={Boolean(busy)} onPress={() => setPick(row)} /> : null}
            </View>
          ))}
        </View>
      ))}
      <View style={{ flexDirection: 'row' }}><TextButton title="Muat ulang" onPress={() => load()} /></View>

      {pick && (
        <Dialog title={pick.title} width={400}>
          {pick.more ? <T style={{ color: color.muted, fontSize: 12.5, lineHeight: 18 }}>{pick.more}</T> : null}
          <View style={{ gap: 8 }}>
            {pick.actions.map((a) => <Button key={a.label} kind={a.kind === 'danger' ? 'danger' : 'ghost'} title={a.label} onPress={() => start(a, pick)} />)}
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}><TextButton title="Tutup" onPress={() => setPick(null)} /></View>
        </Dialog>
      )}
      {form && <FormDialog key={form.action.label} title={form.action.label} submit={form.action.submit} note={form.row?.title} error={form.error} onCancel={() => setForm(null)}
        fields={form.action.fields.map((f) => (form.values ? { ...f, value: form.values[f.key] } : f))} onSubmit={(v) => submit(form.action, form.row, v)} />}
      {confirm && <ConfirmDialog title={`${confirm.action.label}?`} message={confirm.message} confirm="Lanjutkan" onCancel={() => setConfirm(null)}
        onConfirm={() => { const c = confirm; setConfirm(null); execute(c.action, c.row, c.job); }} />}
      {output && <Output title={output.title} text={output.text} onClose={() => setOutput(null)} />}
    </div>
  );
}

/** Cek semua server satu per satu; hasil tiap server muncul begitu selesai. */
function useFleet(ssh, profiles) {
  const [found, setFound] = useState({});
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    let on = true;
    setFound({});
    setBusy(true);
    (async () => {
      for (const p of profiles) {
        const result = await checkServer(ssh, p);
        if (!on) return;
        setFound((now) => ({ ...now, [p.id]: result }));
      }
      setBusy(false);
    })();
    return () => { on = false; };
  }, [round]);
  return { found, busy, again: () => setRound((n) => n + 1) };
}

const STATE_COLOR = { ok: color.good, warn: color.bad, down: color.bad, login: color.muted };

/** Semua server dalam satu layar: sehat atau tidak, pemakaian, dan SSL yang hampir habis. */
export function Fleet({ ssh, profiles, onOpen, onClose }) {
  const { found, busy, again } = useFleet(ssh, profiles);
  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, paddingBottom: 8 }}>
        <View style={{ flex: 1, minWidth: 180 }}>
          <T style={{ fontWeight: '600', fontSize: 15 }}>Semua server</T>
          <T style={{ color: color.muted, fontSize: 12.5 }}>{busy ? 'Mengecek satu per satu…' : 'Selesai dicek.'}</T>
        </View>
        <Button kind="ghost" title="Tutup" onPress={onClose} />
        <Button title="Cek lagi" disabled={busy} onPress={again} />
      </View>
      {profiles.map((p, i) => {
        const r = found[p.id];
        return (
          <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderColor: color.line }}>
            <Badge name="terminal" size={36} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <T numberOfLines={1} style={{ fontWeight: '600', flexShrink: 1 }}>{p.name}</T>
                <T style={{ fontSize: 12, color: r ? STATE_COLOR[r.state] : color.muted }}>{r ? STATE_LABEL[r.state] : 'menunggu'}</T>
              </View>
              {r?.line ? <T style={{ color: color.muted, fontSize: 12.5 }}>{r.line}</T> : null}
              {r?.notes.map((n) => <T key={n} style={{ color: r.state === 'login' ? color.muted : color.bad, fontSize: 12.5 }}>{n}</T>)}
            </View>
            <TextButton title="Buka" onPress={() => onOpen(p)} />
          </View>
        );
      })}
    </div>
  );
}
