// Akses SSH: daftar server, terminal, file (SFTP), dan perintah. Satu permintaan `{op, ...}` dari antarmuka, sama bentuknya dengan di HP.
// Sambungan tetap hidup selama aplikasi berjalan. Kata sandi, frasa sandi, dan token GitHub disimpan hanya dalam bentuk terenkripsi
// oleh sistem (env.seal); kalau sistem tidak bisa mengenkripsi, tidak disimpan. Kunci tetap berupa berkas milik pengguna.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { MAX_EDIT, checkProfile, cleanCommands, joinPath, validName } from '../../shared/ssh.js';

const WAIT_MS = 1000; // lama satu permintaan 'read' menunggu keluaran baru
const BUFFER = 1_000_000; // keluaran yang belum dibaca antarmuka; yang lebih lama dibuang

export const fingerprint = (key) => `SHA256:${createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`;

/** Panggil fungsi bergaya callback(err, value) sebagai Promise. */
const call = (target, name, ...args) => new Promise((ok, no) => target[name](...args, (err, value) => (err ? no(err) : ok(value))));

/** Nama yang belum dipakai: "a.txt", "a (1).txt", ... Berkas yang sudah ada tidak pernah ditimpa. */
async function freeName(name, taken) {
  const ext = path.extname(name), stem = name.slice(0, name.length - ext.length);
  for (let i = 0; i < 1000; i++) {
    const next = i ? `${stem} (${i})${ext}` : name;
    if (!(await taken(next))) return next;
  }
  throw new Error('Terlalu banyak berkas dengan nama yang sama');
}

export function createSsh(env) {
  const { downloads, pickKey, pickFiles, seal = () => null, unseal = () => null, loadSsh = async () => (await import('ssh2')).default } = env;
  const sessions = new Map();

  // env.file dibaca saat dipakai: folder data aplikasi baru diketahui setelah Electron siap
  // env.file dibaca saat dipakai: folder data aplikasi baru diketahui setelah Electron siap
  const data = () => { try { const d = JSON.parse(readFileSync(env.file, 'utf8')); return { servers: d.servers ?? [], secrets: d.secrets ?? {} }; } catch { return { servers: [], secrets: {} }; } };
  const keep = (d) => writeFileSync(env.file, JSON.stringify(d, null, 2), { mode: 0o600 });
  const load = () => data().servers;
  const store = (servers) => keep({ ...data(), servers });

  // ---------- Rahasia tersimpan ----------
  const secretOf = (server, name) => { const sealed = data().secrets[`${server}:${name}`]; return sealed ? unseal(sealed) ?? '' : ''; };
  function setSecret(server, name, value) {
    const d = data(), id = `${server}:${name}`;
    const sealed = value ? seal(String(value)) : null;
    if (sealed) d.secrets[id] = sealed; else delete d.secrets[id];
    keep(d);
  }
  const forget = (server) => keep({ ...data(), secrets: Object.fromEntries(Object.entries(data().secrets).filter(([k]) => !k.startsWith(`${server}:`))) });

  const shown = (p) => ({ id: p.id, name: p.name, host: p.host, port: p.port, user: p.user, auth: p.auth, keyPath: p.keyPath, keyName: p.keyName, hasKey: Boolean(p.keyPath), commands: p.commands ?? [] });
  const list = () => ({ profiles: load().map(shown) });

  function save(input) {
    const bad = checkProfile(input);
    if (bad) throw new Error(bad);
    const all = load();
    const old = all.find((p) => p.id === input.id);
    const host = input.host.trim(), port = Number(input.port), user = input.user.trim();
    const p = {
      id: old?.id ?? randomUUID(), name: input.name?.trim() || host, host, port, user,
      auth: input.auth === 'password' ? 'password' : 'key', keyPath: input.keyPath || '', keyName: input.keyPath ? path.basename(input.keyPath) : '',
      commands: old?.commands,
      // Alamat atau port lain berarti server lain: identitasnya ditanyakan lagi
      fingerprint: old && old.host === host && old.port === port ? old.fingerprint : undefined,
    };
    store(old ? all.map((x) => (x.id === p.id ? p : x)) : [...all, p]);
    return { ...list(), id: p.id };
  }

  const closeTunnels = (s) => { for (const server of s.tunnels?.values() ?? []) server.close(); s.tunnels = undefined; };
  /** Port di komputer ini yang diteruskan lewat SSH ke port di server (hanya bisa dipakai dari komputer ini). */
  async function tunnel(s, remote) {
    if (!Number.isInteger(remote) || remote < 1 || remote > 65535) throw new Error('Port tidak dikenal');
    s.tunnels ??= new Map();
    if (!s.tunnels.has(remote)) {
      const server = createServer((socket) => {
        s.conn.forwardOut('127.0.0.1', socket.remotePort ?? 0, '127.0.0.1', remote, (error, channel) => {
          if (error) return socket.destroy();
          socket.on('error', () => channel.destroy());
          channel.on('error', () => socket.destroy());
          socket.pipe(channel).pipe(socket);
        });
      });
      await new Promise((ok, no) => server.once('error', no).listen(0, '127.0.0.1', ok));
      s.tunnels.set(remote, server);
    }
    return { port: s.tunnels.get(remote).address().port };
  }
  const get = (id) => {
    const s = sessions.get(id);
    if (!s) throw new Error('Sambungan sudah terputus. Sambungkan lagi.');
    return s;
  };
  const drop = (id) => {
    const s = sessions.get(id);
    if (!s) return;
    sessions.delete(id);
    s.wake?.();
    closeTunnels(s);
    s.conn.end();
  };

  async function connect({ id, password: typed, passphrase: phrase, remember = true, trust, port }) {
    const p = load().find((x) => x.id === id);
    if (!p) throw new Error('Server ini sudah dihapus');
    const { Client, utils } = await loadSsh();
    const password = typed || secretOf(id, 'password') || undefined, passphrase = phrase || secretOf(id, 'passphrase') || undefined;
    const config = { host: p.host, port: port ?? p.port, username: p.user, readyTimeout: 15_000, keepaliveInterval: 15_000 };
    if (p.auth === 'password') {
      if (!password) return { need: 'password' };
      Object.assign(config, { password, tryKeyboard: true });
    } else {
      let key;
      try { key = readFileSync(p.keyPath); } catch { throw new Error('Berkas kunci tidak ditemukan. Pilih lagi di Ubah.'); }
      const parsed = utils.parseKey(key, passphrase);
      if (parsed instanceof Error) {
        if (/passphrase|encrypted/i.test(parsed.message)) { setSecret(id, 'passphrase', ''); return { need: 'passphrase', wrong: Boolean(passphrase) }; }
        throw new Error('Berkas ini bukan kunci privat SSH yang bisa dibaca');
      }
      Object.assign(config, { privateKey: key, passphrase });
    }

    let seen;
    const expected = trust || p.fingerprint;
    config.hostVerifier = (key) => { seen = fingerprint(key); return seen === expected; };

    const conn = new Client();
    conn.on('keyboard-interactive', (_n, _i, _l, prompts, finish) => finish(prompts.map(() => password)));
    try {
      await new Promise((ok, no) => {
        conn.once('ready', ok).once('error', no);
        conn.connect(config);
      });
    } catch (e) {
      conn.end();
      if (seen && seen !== expected) return { hostKey: { fingerprint: seen, changed: Boolean(p.fingerprint) } };
      if (e.level === 'client-authentication') {
        if (p.auth === 'password') { setSecret(id, 'password', ''); return { need: 'password', wrong: true }; }
        throw new Error('Server menolak kunci ini. Pasang kunci publiknya di authorized_keys server.');
      }
      throw new Error(`Tidak bisa tersambung ke ${p.host}:${config.port} (${e.message})`);
    }
    if (seen !== p.fingerprint) store(load().map((x) => (x.id === p.id ? { ...x, fingerprint: seen } : x)));
    if (remember && typed) setSecret(id, 'password', typed);
    if (remember && phrase) setSecret(id, 'passphrase', phrase);

    const session = randomUUID();
    const s = { profile: p.id, conn, out: '', closed: false, cols: 80, rows: 24, login: { id, password, passphrase, remember: false } };
    sessions.set(session, s);
    conn.on('error', (e) => { s.error = e.message; });
    conn.on('close', () => { s.closed = true; closeTunnels(s); s.wake?.(); });
    return { session };
  }

  /** Shell dibuka saat terminal pertama kali dipakai, jadi File Manager saja tidak membukanya. */
  function shell(s) {
    s.shell ??= (async () => {
      const stream = await call(s.conn, 'shell', { term: 'xterm-256color', cols: s.cols, rows: s.rows });
      const push = (decoder) => (data) => {
        s.out = (s.out + decoder.write(data)).slice(-BUFFER);
        s.wake?.();
      };
      stream.on('data', push(new StringDecoder('utf8')));
      stream.stderr.on('data', push(new StringDecoder('utf8')));
      stream.on('close', () => { s.ended = true; s.wake?.(); });
      return stream;
    })();
    return s.shell;
  }

  const sftp = (s) => (s.sftp ??= call(s.conn, 'sftp'));
  const exists = (ftp, p) => call(ftp, 'lstat', p).then(() => true, (e) => { if (e.code === 2) return false; throw e; });

  async function ls(ftp, dir) {
    const at = dir || (await call(ftp, 'realpath', '.'));
    const entries = await call(ftp, 'readdir', at);
    const items = await Promise.all(entries.map(async ({ filename, attrs }) => {
      // Tautan simbolik: yang dilihat tujuannya, supaya tautan ke folder bisa dibuka
      const real = attrs.isSymbolicLink?.() ? await call(ftp, 'stat', joinPath(at, filename)).catch(() => attrs) : attrs;
      return { name: filename, dir: Boolean(real.isDirectory?.()), size: real.size, mtime: real.mtime * 1000 };
    }));
    return { path: at, items: items.filter((f) => f.name !== '.' && f.name !== '..') };
  }

  async function download(ftp, remote) {
    const name = path.posix.basename(remote);
    if (!validName(name)) throw new Error('Nama file ini tidak bisa disimpan');
    const dir = downloads();
    const local = path.join(dir, await freeName(name.replace(/[\\:*?"<>|\u0000-\u001f]/g, '_'), async (n) => existsSync(path.join(dir, n))));
    const part = `${local}.part`;
    try {
      await call(ftp, 'fastGet', remote, part);
      renameSync(part, local);
    } finally {
      rmSync(part, { force: true });
    }
    return { saved: local };
  }

  async function upload(ftp, dir, paths) {
    const files = paths ?? (await pickFiles());
    let count = 0;
    for (const local of files) {
      const name = await freeName(path.basename(local), (n) => exists(ftp, joinPath(dir, n)));
      await call(ftp, 'fastPut', local, joinPath(dir, name));
      count++;
    }
    return { count };
  }

  /** Jalankan satu perintah, isi `input` lewat stdin, dan kumpulkan keluarannya. */
  async function exec(s, { command, input, timeout = 30_000 }) {
    const stream = await call(s.conn, 'exec', command);
    return new Promise((ok, no) => {
      let text = '', code = 0;
      const decoder = new StringDecoder('utf8'), errors = new StringDecoder('utf8');
      const add = (d) => { if (text.length < BUFFER) text += d; };
      const timer = setTimeout(() => { stream.close(); no(new Error('Server tidak menjawab tepat waktu')); }, Math.min(timeout, 3_600_000));
      stream.on('data', (d) => add(decoder.write(d)));
      stream.stderr.on('data', (d) => add(errors.write(d)));
      stream.on('exit', (c) => { code = c ?? 1; });
      stream.on('close', () => { clearTimeout(timer); ok({ text, code }); });
      stream.end(input ?? '');
    });
  }

  /** Salin satu berkas dari sesi ini ke server lain yang juga sedang tersambung, lewat perangkat ini. Tidak menimpa. */
  async function copy(s, { path: from, to, dir }) {
    const a = await sftp(s), b = await sftp(get(to));
    const home = dir || joinPath(await call(b, 'realpath', '.'), 'oneLink-backup');
    if (!(await exists(b, home))) await call(b, 'mkdir', home, { mode: 0o700 });
    const name = await freeName(path.posix.basename(from), (n) => exists(b, joinPath(home, n)));
    for (const [src, dst] of [[from, joinPath(home, name)], [`${from}.info`, joinPath(home, `${name}.info`)]]) {
      if (src.endsWith('.info') && !(await exists(a, src))) continue;
      await new Promise((ok, no) => a.createReadStream(src).once('error', no).pipe(b.createWriteStream(dst, { mode: 0o600 })).once('error', no).once('close', ok));
    }
    return { saved: joinPath(home, name) };
  }

  const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

  /** Isi file teks untuk diedit. File biner atau terlalu besar ditolak, supaya tidak rusak saat disimpan. */
  async function readText(ftp, file) {
    if ((await call(ftp, 'stat', file)).size > MAX_EDIT) throw new Error('File ini terlalu besar untuk diedit di sini. Unduh saja.');
    const bytes = await call(ftp, 'readFile', file);
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch { text = null; }
    if (text === null || text.includes('\0')) throw new Error('Ini bukan file teks, jadi tidak bisa diedit di sini');
    const crlf = text.includes('\r\n');
    return { text: crlf ? text.replace(/\r\n/g, '\n') : text, crlf, hash: digest(bytes) };
  }

  /** Simpan di tempatnya, jadi izin dan pemilik file tidak berubah. Kalau file di server sudah berubah, tanya dulu. */
  async function writeText(ftp, { path: file, text, crlf, hash, force }) {
    if (!force && digest(await call(ftp, 'readFile', file)) !== hash) return { changed: true };
    const bytes = Buffer.from(crlf ? text.replace(/\n/g, '\r\n') : text, 'utf8');
    await call(ftp, 'writeFile', file, bytes);
    return { hash: digest(bytes) };
  }

  return async function ssh(r) {
    switch (r.op) {
      case 'list': return list();
      case 'save': return save(r.profile ?? {});
      case 'remove':
        for (const [id, s] of sessions) if (s.profile === r.id) drop(id);
        forget(r.id);
        store(load().filter((p) => p.id !== r.id));
        return list();
      case 'pickKey': {
        const keyPath = await pickKey();
        return keyPath ? { keyPath, keyName: path.basename(keyPath) } : {};
      }
      case 'connect': return connect(r);
      case 'close': drop(r.session); return {};
      default:
    }
    const s = get(r.session);
    if (r.op === 'read') {
      if (!s.closed) await shell(s);
      if (!s.out && !s.closed && !s.ended) {
        await new Promise((done) => {
          const timer = setTimeout(done, WAIT_MS);
          s.wake = () => { clearTimeout(timer); setTimeout(done, 16); }; // tunggu sebentar supaya keluaran terkumpul
        });
        s.wake = null;
      }
      const data = s.out;
      s.out = '';
      return { data, closed: !data && Boolean(s.closed || s.ended), error: s.error };
    }
    if (r.op === 'write') { (await shell(s)).write(String(r.data)); return {}; }
    if (r.op === 'resize') {
      s.cols = Math.max(2, r.cols | 0);
      s.rows = Math.max(2, r.rows | 0);
      if (s.shell) (await s.shell).setWindow(s.rows, s.cols, 0, 0);
      return {};
    }
    if (r.op === 'exec') return exec(s, r);
    if (r.op === 'tunnel') return tunnel(s, r.port);
    if (r.op === 'commands') {
      store(load().map((p) => (p.id === s.profile ? { ...p, commands: cleanCommands(r.commands) } : p)));
      return list();
    }
    // Sambungan baru dengan login yang sama, untuk memastikan server masih bisa dimasuki setelah pengaturannya diubah
    if (r.op === 'probe') {
      const made = await connect({ ...s.login, port: r.port });
      if (!made.session) throw new Error('Login percobaan gagal');
      if (r.port) store(load().map((p) => (p.id === s.profile ? { ...p, port: r.port } : p)));
      return made;
    }
    if (r.op === 'secret') {
      if (r.value === undefined) return { value: secretOf(s.profile, r.name) };
      setSecret(s.profile, r.name, r.value);
      return { kept: !r.value || Boolean(secretOf(s.profile, r.name)) };
    }
    if (r.op === 'copy') return copy(s, r);
    const ftp = await sftp(s);
    if (r.op === 'readFile') return readText(ftp, r.path);
    if (r.op === 'writeFile') return writeText(ftp, r);
    if (r.op === 'ls') return ls(ftp, r.path);
    if (r.op === 'mkdir') { await call(ftp, 'mkdir', r.path); return {}; }
    if (r.op === 'rename') {
      if (await exists(ftp, r.to)) throw new Error('Nama itu sudah dipakai');
      await call(ftp, 'rename', r.path, r.to);
      return {};
    }
    if (r.op === 'delete') { await call(ftp, r.dir ? 'rmdir' : 'unlink', r.path); return {}; }
    if (r.op === 'download') return download(ftp, r.path);
    if (r.op === 'upload') return upload(ftp, r.dir, r.paths);
    throw new Error('Permintaan SSH tidak dikenal');
  };
}
