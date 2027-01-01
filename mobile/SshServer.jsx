// Isi satu server setelah masuk (HP): beranda sesuai isi VPS, pantauan, dan halaman fitur dari shared/tools.js.
import { Children, useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { STATS_COMMAND, parseStats, upFor } from '../shared/ssh';
import { TERM_BG, TERM_FG } from '../shared/vt';
import { PANELS, PROBE, parseProbe, perform, runScript, tiles } from '../shared/tools';
import { STATE_LABEL, checkServer } from '../shared/ops';
import { pretty } from '../shared/pretty';
import { Act, Badge, Button, Card, Icon, Notice, Rise, Row, fmtSize, useUi } from './App';
import { MONO } from './Agent';

/** Lembar dari bawah. Menekan bagian gelap atau tombol kembali menutupnya. */
export function Sheet({ children, onClose }) {
  const { s } = useUi();
  // Modal, supaya lembar menutupi seluruh layar termasuk judul halaman; tombol kembali ikut ditangani
  return (
    <Modal transparent statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={onClose}>
      <Pressable style={s.veil} onPress={onClose} accessibilityRole="button" accessibilityLabel="Tutup" />
      <SafeAreaView edges={['top', 'bottom']} style={s.sheetWrap} pointerEvents="box-none">
        <KeyboardAvoidingView behavior="padding" style={s.sheetWrap} pointerEvents="box-none">
          <Rise distance={240} style={[s.codeSheet, { alignItems: 'stretch', maxHeight: '92%' }]}>{children}</Rise>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

/** Satu kotak berisi beberapa isian, dengan garis di antaranya. */
export function Boxed({ children, style }) {
  const { c } = useUi();
  return (
    <View style={[{ borderRadius: 16, borderWidth: 1, borderColor: c.line, overflow: 'hidden' }, style]}>
      {Children.toArray(children).map((child, i) => <View key={child.key ?? i} style={i ? { borderTopWidth: 1, borderTopColor: c.line } : null}>{child}</View>)}
    </View>
  );
}

/** Label kecil di atas teks, ikon di kiri. `bare`: tanpa bingkai sendiri karena berada di dalam Boxed. */
export function Field({ label, value, onChangeText, icon, bare, box, style, ...props }) {
  const { s, c } = useUi();
  const [focus, setFocus] = useState(false);
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8, borderWidth: 2, borderRadius: 14,
      borderColor: focus ? c.accent : bare ? 'transparent' : c.line }, box]}>
      {icon ? <Icon name={icon} size={18} tint={c.muted} /> : null}
      <View style={s.flex}>
        <Text style={{ color: c.muted, fontSize: 11.5 }}>{label}</Text>
        <TextInput value={value} onChangeText={onChangeText} placeholderTextColor={c.muted} accessibilityLabel={label} autoCapitalize="none" autoCorrect={false}
          onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} {...props} style={[{ minHeight: 30, padding: 0, color: c.text, fontSize: 15 }, style]} />
      </View>
    </View>
  );
}

export function Toggle({ label, hint, value, onChange }) {
  const { s, c } = useUi();
  return (
    <Pressable onPress={() => onChange(!value)} accessibilityRole="switch" accessibilityState={{ checked: Boolean(value) }} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 40 }}>
      <View style={s.flex}>
        <Text style={s.note}>{label}</Text>
        {hint ? <Text style={s.hintSmall}>{hint}</Text> : null}
      </View>
      <View style={{ width: 46, height: 27, borderRadius: 14, padding: 3, backgroundColor: value ? c.accent : c.tile, borderWidth: 1, borderColor: value ? c.accent : c.line }}>
        <View style={{ width: 19, height: 19, borderRadius: 10, backgroundColor: '#FFFFFF', alignSelf: value ? 'flex-end' : 'flex-start' }} />
      </View>
    </Pressable>
  );
}

export function Choices({ options, value, onChange }) {
  const { s, c } = useUi();
  // Sedikit pilihan pendek: satu baris bersegmen; selebihnya berupa keping
  if (options.length <= 3 && options.every(([, label]) => label.length <= 16)) {
    return (
      <View style={{ flexDirection: 'row', padding: 3, borderRadius: 21, backgroundColor: c.tile }}>
        {options.map(([id, label]) => (
          <Pressable key={id} onPress={() => onChange(id)} accessibilityRole="radio" accessibilityState={{ checked: value === id }}
            style={{ flex: 1, minHeight: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: value === id ? c.thumb : 'transparent' }}>
            <Text style={{ color: c.text, fontSize: 13.5, fontWeight: value === id ? '600' : '400' }}>{label}</Text>
          </Pressable>
        ))}
      </View>
    );
  }
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {options.map(([id, label]) => (
        <Pressable key={id} onPress={() => onChange(id)} accessibilityRole="radio" accessibilityState={{ checked: value === id }}
          style={[s.chip, value === id && { backgroundColor: c.accent }]}>
          <Text style={[s.chipText, value === id && { color: c.onAccent, fontWeight: '600' }]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** Formulir dari daftar `fields`, di lembar bawah. */
export function FormSheet({ title, fields, submit = 'Jalankan', note, error, busy, onSubmit, onCancel }) {
  const { s, c } = useUi();
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((f) => [f.key, f.value ?? (f.type === 'switch' ? false : '')])));
  const set = (key) => (value) => setValues((old) => ({ ...old, [key]: value }));
  return (
    <Sheet onClose={onCancel}>
      <Text style={s.heroTitle}>{title}</Text>
      {note ? <Text style={s.hintSmall}>{note}</Text> : null}
      <ScrollView style={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
        {fields.map((f, i) => {
          if (f.type === 'switch') return <Toggle key={f.key} label={f.label} value={values[f.key]} onChange={set(f.key)} />;
          if (f.type === 'select') return <View key={f.key} style={{ gap: 6 }}><Text style={[s.hintSmall, { fontWeight: '600' }]}>{f.label}</Text><Choices options={f.options} value={values[f.key]} onChange={set(f.key)} /></View>;
          return <Field key={f.key} label={f.label} value={values[f.key]} onChangeText={set(f.key)} placeholder={f.placeholder} secureTextEntry={f.type === 'password'} autoFocus={i === 0}
            multiline={f.type === 'area'} style={f.type === 'area' ? [MONO, { minHeight: (f.rows ?? 4) * 20, maxHeight: 460, paddingTop: 12, textAlignVertical: 'top', color: c.text }] : undefined}
            onSubmitEditing={f.type === 'area' ? undefined : () => onSubmit(values)} />;
        })}
      </ScrollView>
      {error ? <Text style={[s.hintSmall, { color: c.bad }]}>{error}</Text> : null}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={s.flex}><Button kind="ghost" title="Batal" onPress={onCancel} /></View>
        <View style={s.flex}><Button title={busy ? 'Menunggu…' : submit} onPress={busy ? undefined : () => onSubmit(values)} /></View>
      </View>
    </Sheet>
  );
}

export function ConfirmSheet({ title, message, confirm = 'Lanjutkan', onConfirm, onCancel }) {
  const { s } = useUi();
  return (
    <Sheet onClose={onCancel}>
      <Text style={s.heroTitle}>{title}</Text>
      <Text style={s.hint}>{message}</Text>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={s.flex}><Button kind="ghost" title="Batal" onPress={onCancel} /></View>
        <View style={s.flex}><Button title={confirm} onPress={onConfirm} /></View>
      </View>
    </Sheet>
  );
}

function Meter({ label, value, percent, hint }) {
  const { s, c } = useUi();
  return (
    <View style={{ flex: 1, gap: 5, padding: 12, borderRadius: 16, backgroundColor: c.card }}>
      <Text style={s.hintSmall}>{label}</Text>
      <Text style={s.statValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      <View style={s.meter}><View style={[s.meterFill, { width: `${Math.min(100, percent)}%` }, percent >= 85 && { backgroundColor: c.bad }]} /></View>
      <Text style={s.hintSmall} numberOfLines={1}>{hint}</Text>
    </View>
  );
}

/** CPU, RAM, dan disk; diperbarui berkala selama tampil. */
export function Stats({ ssh, session, every = 5000 }) {
  const { s: style } = useUi();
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
  if (!s) return <Text style={[style.hint, style.section]}>{s === null ? 'Pantauan hanya untuk server Linux.' : 'Membaca keadaan server…'}</Text>;
  const root = s.disks.find((d) => d.mount === '/') ?? s.disks[0];
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Meter label="CPU" value={`${s.cpu}%`} percent={s.cpu} hint={`${s.cores} inti`} />
        <Meter label="RAM" value={fmtSize(s.mem.used)} percent={(s.mem.used / s.mem.total) * 100} hint={`dari ${fmtSize(s.mem.total)}`} />
        {root ? <Meter label="Disk" value={`${root.percent}%`} percent={root.percent} hint={`dari ${fmtSize(root.total)}`} /> : null}
      </View>
      {s.disks.filter((d) => d !== root).map((d) => <Text key={d.mount} style={[style.hintSmall, style.section]}>{d.mount}: {d.percent}% dari {fmtSize(d.total)}</Text>)}
      <Text style={[style.hintSmall, style.section]}>Hidup {upFor(s.uptime)}, beban {s.load[0]?.toFixed(2)}</Text>
    </View>
  );
}

/** Beranda server: hanya fitur yang memang ada di VPS ini. */
export function ServerHome({ ssh, session, onOpen }) {
  const { s, c } = useUi();
  const [info, setInfo] = useState(null);
  const [problem, setProblem] = useState(null);
  useEffect(() => {
    let on = true;
    runScript(ssh, session, PROBE).then((r) => on && setInfo(parseProbe(r.text))).catch((e) => on && setProblem(e.message));
    return () => { on = false; };
  }, [session]);
  return (
    <ScrollView style={s.flex} showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
      <Stats ssh={ssh} session={session} every={10_000} />
      {problem ? <Notice text={problem} /> : null}
      <Text style={[s.hintSmall, s.section]}>{info ? `${info.os}, masuk sebagai ${info.user}` : 'Mendeteksi isi server…'}</Text>
      <View style={s.grid}>
        {info ? tiles(info).map(([id, icon, title, hint]) => (
          <Pressable key={id} accessibilityRole="button" onPress={() => onOpen(id, info)} style={({ pressed }) => [s.card, { flexGrow: 1, flexBasis: '45%', padding: 14, gap: 8, backgroundColor: c.card }, pressed && { opacity: 0.6 }]}>
            <Badge name={icon} size={38} />
            <View>
              <Text style={s.rowTitle} numberOfLines={1}>{title}</Text>
              <Text style={s.hintSmall} numberOfLines={2}>{hint}</Text>
            </View>
          </Pressable>
        )) : null}
      </View>
    </ScrollView>
  );
}

/** Keluaran perintah. */
export function Output({ title, text, onClose }) {
  const { s } = useUi();
  const { height } = useWindowDimensions();
  const [raw, setRaw] = useState(false);
  const neat = pretty(text);
  const scroll = useRef(null);
  return (
    <Sheet onClose={onClose}>
      <Text style={s.heroTitle}>{title}</Text>
      <ScrollView ref={scroll} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })} style={{ flexGrow: 0, maxHeight: height * 0.62, backgroundColor: TERM_BG, borderRadius: 14 }} contentContainerStyle={{ padding: 10 }}>
        <ScrollView horizontal><Text selectable style={[MONO, { color: TERM_FG, fontSize: 11.5 }]}>{(raw ? text : neat) || '(tidak ada keluaran)'}</Text></ScrollView>
      </ScrollView>
      {neat !== text ? <Button kind="ghost" title={raw ? 'Tampilan rapi' : 'Tampilan asli'} onPress={() => setRaw(!raw)} /> : null}
      <Button kind="ghost" title="Tutup" onPress={onClose} />
    </Sheet>
  );
}

/**
 * Satu halaman fitur: dibaca dari server, ditampilkan sebagai daftar, tiap aksi jadi formulir atau konfirmasi.
 * Lembarnya digambar di `overlay` supaya menutupi seluruh halaman.
 */
export function Panel({ ssh, id, session, profile, others, info, sudo, connectOther }) {
  const { s, c } = useUi();
  const panel = PANELS[id];
  const [view, setView] = useState(null);
  const [problem, setProblem] = useState(null);
  const params = useRef({}); // posisi di dalam halaman (mis. database yang dibuka)
  const [pick, setPick] = useState(null);
  const [form, setForm] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [needSudo, setNeedSudo] = useState(null);
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(null);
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
    setNote(null);
    try {
      const r = await perform(ssh, session, job, { sudo: sudo.current, connectOther, label: `${panel.title}: ${label}` });
      if (r.needSudo) return setNeedSudo({ wrong: r.wrong, retry: () => execute(action, row, job) });
      if (r.params) { params.current = r.params; setView(null); return load(r.params); }
      if (r.message) setNote({ text: r.message, bad: r.bad });
      if (r.output !== undefined && job.show) setOutput({ title: job.follow ? `${label}, diperbarui tiap 3 detik` : label, text: r.output, follow: job.follow ? job : null });
      if (!job.keep) await load();
    } catch (e) {
      setOutput({ title: `${label} gagal`, text: e.message });
    } finally {
      setBusy(null);
    }
  };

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

  return (
    <View style={s.flex}>
      <ScrollView style={s.flex} showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
        {problem ? <Notice text={problem} /> : null}
        {busy ? <Text style={[s.act, s.section]}>{busy}</Text> : null}
        {note ? <Text style={[s.hintSmall, s.section, { color: note.bad ? c.bad : c.good }]}>{note.text}</Text> : null}
        {!view && !problem ? <Text style={[s.hint, s.section]}>Membaca dari server…</Text> : null}
        {view?.note ? <Text style={[s.hintSmall, s.section]}>{view.note}</Text> : null}
        {view?.sections.map((section, i) => (
          <View key={section.title ?? i} style={{ gap: 8 }}>
            {section.title ? <Text style={[s.headTitle, s.section]}>{section.title}</Text> : null}
            {section.rows.length || section.empty ? (
              <Card style={s.list}>
                {section.rows.length === 0 ? <Text style={[s.hintSmall, s.listNote]}>{section.empty}</Text> : null}
                {section.rows.map((row, n) => (
                  <Row key={row.key} first={!n} icon={row.icon} title={row.badge ? `${row.title} · ${row.badge}` : row.title} hint={row.hint || undefined}
                    onPress={row.actions?.length ? () => setPick(row) : undefined}
                    right={row.main && row.actions?.length > 1 && !busy ? <Act title={row.main} onPress={() => start(row.actions.find((a) => a.label === row.main), row)} /> : undefined} />
                ))}
              </Card>
            ) : null}
            {section.actions?.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {section.actions.map((a) => <View key={a.label} style={{ flexGrow: 1 }}><Button kind={a.kind === 'primary' ? 'primary' : 'ghost'} title={a.label} onPress={busy ? undefined : () => start(a)} /></View>)}
              </View>
            ) : null}
          </View>
        ))}
        <View style={s.section}><Act title="Muat ulang" onPress={() => load()} /></View>
      </ScrollView>

      {pick ? (
        <Sheet onClose={() => setPick(null)}>
          <Text style={s.heroTitle} numberOfLines={2}>{pick.title}</Text>
          {pick.hint || pick.more ? <Text style={s.hintSmall}>{[pick.hint, pick.more].filter(Boolean).join('\n')}</Text> : null}
          {pick.actions.map((a) => <Button key={a.label} kind={a.kind === 'danger' ? 'danger' : 'ghost'} title={a.label} onPress={busy ? undefined : () => start(a, pick)} />)}
        </Sheet>
      ) : null}
      {form ? <FormSheet key={form.action.label} title={form.action.label} submit={form.action.submit} note={form.row?.title} error={form.error} onCancel={() => setForm(null)}
        fields={form.action.fields.map((f) => (form.values ? { ...f, value: form.values[f.key] } : f))} onSubmit={(v) => submit(form.action, form.row, v)} /> : null}
      {confirm ? <ConfirmSheet title={`${confirm.action.label}?`} message={confirm.message} onCancel={() => setConfirm(null)}
        onConfirm={() => { const x = confirm; setConfirm(null); execute(x.action, x.row, x.job); }} /> : null}
      {needSudo ? <FormSheet key={`sudo${needSudo.wrong}`} title="Kata sandi sudo" submit="Lanjutkan" note="Perlu hak root. Hanya diingat selama tersambung." error={needSudo.wrong ? 'Belum cocok. Coba lagi.' : null}
        fields={[{ key: 'sudo', label: `Kata sandi ${profile.user}`, type: 'password' }]} onCancel={() => setNeedSudo(null)}
        onSubmit={(v) => { sudo.current = v.sudo; const { retry } = needSudo; setNeedSudo(null); retry(); }} /> : null}
      {output ? <Output title={output.title} text={output.text} onClose={() => setOutput(null)} /> : null}
    </View>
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

/** Semua server dalam satu layar: sehat atau tidak, pemakaian, dan SSL yang hampir habis. */
export function Fleet({ ssh, profiles, onOpen }) {
  const { s, c } = useUi();
  const { found, busy, again } = useFleet(ssh, profiles);
  const tone = { ok: c.good, warn: c.bad, down: c.bad, login: c.muted };
  return (
    <>
      <ScrollView style={s.flex} showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
        <Text style={[s.hintSmall, s.section]}>{busy ? 'Mengecek satu per satu…' : 'Selesai dicek.'}</Text>
        {profiles.map((p) => {
          const r = found[p.id];
          return (
            <Pressable key={p.id} accessibilityRole="button" onPress={() => onOpen(p)} style={[s.card, { backgroundColor: c.card, padding: 14, gap: 4 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Text style={[s.rowTitle, s.flex]} numberOfLines={1}>{p.name}</Text>
                <Text style={[s.hintSmall, { color: r ? tone[r.state] : c.muted }]}>{r ? STATE_LABEL[r.state] : 'menunggu'}</Text>
              </View>
              {r?.line ? <Text style={s.hintSmall}>{r.line}</Text> : null}
              {r?.notes.map((n) => <Text key={n} style={[s.hintSmall, { color: r.state === 'login' ? c.muted : c.bad }]}>{n}</Text>)}
            </Pressable>
          );
        })}
      </ScrollView>
      <Button title={busy ? 'Mengecek…' : 'Cek lagi'} onPress={busy ? undefined : again} />
    </>
  );
}
