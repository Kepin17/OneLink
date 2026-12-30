// Mode "Tanpa debug": HP dan laptop tersambung lewat WiFi biasa, tanpa USB debugging.
//
// Menemukan:   HP mengirim "ONELINK?" lewat UDP broadcast ke port 47802, laptop menjawab nama dan port.
// Mencocokkan: ECDH P-256 sekali pakai. Kedua layar menampilkan kode 6 digit dari rahasia bersama;
//              jika pengguna menekan Cocok di keduanya, token diturunkan dari rahasia itu.
//              Penyusup di tengah akan membuat kode yang berbeda, jadi ketahuan saat dibandingkan.
// Bertukar:    setiap isi dienkripsi AES-256-GCM dengan kunci dari token (seal/open di bawah).
//              Isi dari HP diteruskan ke server lokal 127.0.0.1 (notify.js), jadi semua pemeriksaan sama
//              dengan mode Debug aktif. Laptop ke HP: HP menunggu perintah lewat GET /lan/poll.
// Tidak mengimpor electron supaya fungsi murninya bisa diuji (lihat lan.test.js).
import { createCipheriv, createDecipheriv, createECDH, createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import dgram from 'node:dgram';
import http from 'node:http';
import { hostname } from 'node:os';
import { hmac, sameMac } from './adb.js';
import { serveStream } from './stream.js';

export const LAN_PORT = 47801;
export const DISCOVERY_PORT = 47802;
const MAX_ENVELOPE = 300 * 1024 * 1024; // file lewat WiFi dikirim utuh dalam satu amplop
const POLL_MS = 25_000;

// ---------- Kripto (murni) ----------

/** Kunci enkripsi dari token: HMAC(token, "onelink-lan"), 32 byte. */
export const lanKey = (token) => createHmac('sha256', token).update('onelink-lan').digest();

/** Enkripsi: nonce(12) | isi terenkripsi | tag(16). `aad` mengikat isi ke tujuannya (mis. "up" atau "down"). */
export function seal(key, plain, aad = '') {
  const nonce = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, nonce);
  c.setAAD(Buffer.from(aad));
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([nonce, body, c.getAuthTag()]);
}

/** Buka hasil seal. Melempar galat jika kunci, isi atau aad tidak cocok. */
export function open(key, sealed, aad = '') {
  if (!Buffer.isBuffer(sealed) || sealed.length < 28) throw new Error('Amplop rusak');
  const d = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12));
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(sealed.subarray(sealed.length - 16));
  return Buffer.concat([d.update(sealed.subarray(12, sealed.length - 16)), d.final()]);
}

/**
 * Dari rahasia ECDH dan kedua kunci publik: kode 6 digit untuk dibandingkan dan token untuk sambungan.
 * Urutan kunci publik tetap (HP dulu), supaya kedua sisi menghitung hal yang sama.
 */
export function deriveFromShared(shared, phonePub, desktopPub) {
  const transcript = Buffer.concat([shared, phonePub, desktopPub]);
  const digest = createHash('sha256').update(Buffer.from('onelink-code')).update(transcript).digest();
  const code = String(digest.readUInt32BE(0) % 1_000_000).padStart(6, '0');
  const token = createHmac('sha256', shared).update(Buffer.from('onelink-token')).update(phonePub).update(desktopPub).digest('hex');
  return { code, token };
}

/** Kunci publik P-256 tak-terkompresi (65 byte, diawali 0x04), atau null. */
export function parsePub(b64) {
  try {
    const b = Buffer.from(String(b64), 'base64');
    return b.length === 65 && b[0] === 4 ? b : null;
  } catch {
    return null;
  }
}

// ---------- Server WiFi ----------

/**
 * Jalankan penemuan (UDP) dan server WiFi. deps:
 *  - name(): nama laptop yang tampil di HP
 *  - tokenFor(id): token HP yang sudah dicocokkan, atau null
 *  - onPairRequest({phoneId, model, code}): tampilkan kode di laptop; jawabannya lewat answer(phoneId, ok)
 *  - onPaired({phoneId, model, token, address}): simpan HP yang baru dicocokkan
 *  - onSeen({phoneId, address}): HP tepercaya menghubungi lewat WiFi (untuk status Tersambung)
 *  - onProof({phoneId}): isi dari HP itu benar terbuka dengan tokennya
 *  - onState({phoneId, state}): baterai dan keadaan lain dari HP
 *  - onScreen({phoneId, packet}): satu paket video mirroring (sudah dibuka)
 *  - onStream({phoneId, kind, packet}) dan acceptStream(phoneId, kind): aliran touchpad, mikrofon, kamera (stream.js)
 *  - fetchFile(id): isi file yang sedang dikirim laptop ke HP (Buffer), atau null
 *  - localPort: port server lokal (notify.js) tempat isi dari HP diteruskan
 */
export function startLan(deps) {
  const queues = new Map(); // phoneId -> { items: [], waiter, results: Map(cid -> resolve) }
  const queue = (id) => {
    if (!queues.has(id)) queues.set(id, { items: [], waiter: null, results: new Map() });
    return queues.get(id);
  };
  const pending = new Map(); // phoneId -> { ecdh, phonePub, desktopPub, code, token, desktopOk, phoneOk, done }

  // Penemuan: jawab "ONELINK?" dengan nama dan port
  const udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  udp.on('message', (msg, rinfo) => {
    if (msg.toString('utf8', 0, 9) !== 'ONELINK?') return;
    const reply = Buffer.from(JSON.stringify({ app: 'oneLink', v: 1, name: deps.name?.() || hostname(), port: server.address()?.port ?? LAN_PORT }));
    udp.send(reply, rinfo.port, rinfo.address);
  });
  udp.on('error', (e) => console.error('Penemuan WiFi:', e.message));
  udp.bind(deps.discoveryPort ?? DISCOVERY_PORT);

  const json = (res, status, body) => {
    if (!res.headersSent) res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  };
  const raw = (res, status, buf = Buffer.alloc(0)) => {
    if (!res.headersSent) res.writeHead(status, { 'content-type': 'application/octet-stream', 'content-length': buf.length }).end(buf);
  };
  const readBody = (req, limit) => new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('Terlalu besar')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
  /** Teruskan isi dari HP ke server lokal (127.0.0.1), dengan MAC yang sama seperti jalur adb. */
  const forward = (id, token, path, body, extraHeaders = {}, prefix = '') => new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port: deps.localPort, path, method: 'POST',
      headers: { 'x-id': id, 'x-mac': hmac(token, Buffer.concat([Buffer.from(prefix), body])), 'content-length': body.length, ...extraHeaders } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
    });
    req.on('error', () => resolve({ status: 502, body: Buffer.alloc(0) }));
    req.end(body);
  });
  const PREFIX = { '/clip': 'clip:', '/clip-image': 'clipimg:', '/remote': 'remote:', '/open': 'open:', '/eq': 'eq:', '/bt': 'bt:', '/pc': 'pc:', '/cloud': 'cloud:', '/agent': 'agent:', '/stream-ok': 'stream:' };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const address = req.socket.remoteAddress?.replace(/^::ffff:/, '') ?? '';
    try {
      // 1. HP baru: tukar kunci publik, tampilkan kode di laptop
      if (req.method === 'POST' && url.pathname === '/lan/hello') {
        const n = JSON.parse(await readBody(req, 4096));
        const phonePub = parsePub(n.pub);
        const phoneId = typeof n.id === 'string' && /^[\w-]{6,64}$/.test(n.id) ? n.id : null;
        if (!phonePub || !phoneId) return json(res, 400, {});
        const ecdh = createECDH('prime256v1');
        const desktopPub = ecdh.generateKeys();
        const shared = ecdh.computeSecret(phonePub);
        const { code, token } = deriveFromShared(shared, phonePub, desktopPub);
        const model = String(n.model ?? 'HP').slice(0, 60);
        const p = { phoneId, model, code, token, address, desktopOk: null, phoneOk: null, waiters: [] };
        pending.set(phoneId, p);
        deps.onPairRequest({ phoneId, model, code }); // jawaban laptop datang lewat answer()
        setTimeout(() => settle(p, 'desktopOk', false), 90_000);
        return json(res, 200, { pub: desktopPub.toString('base64'), name: deps.name?.() || hostname() });
      }
      // 2. Jawaban HP (Cocok / Tidak cocok), ditunggu sampai laptop juga menjawab
      if (req.method === 'POST' && url.pathname === '/lan/confirm') {
        const n = JSON.parse(await readBody(req, 4096));
        const p = pending.get(n.id);
        if (!p) return json(res, 404, {});
        // HP membuktikan token yang sama: berarti kodenya memang dari pertukaran yang sama
        const ok = n.match === true && sameMac(n.mac, hmac(p.token, 'confirm'));
        settle(p, 'phoneOk', ok);
        const result = await new Promise((r) => (p.done !== undefined ? r(p.done) : p.waiters.push(r)));
        return json(res, result ? 200 : 403, { ok: result, proof: result ? hmac(p.token, 'desktop-confirm') : '' });
      }

      // Selanjutnya hanya HP tepercaya
      const id = String(req.headers['x-id'] ?? url.searchParams.get('id') ?? '');
      const token = id ? deps.tokenFor(id) : null;
      if (!token) return raw(res, 403);
      const key = lanKey(token);
      deps.onSeen?.({ phoneId: id, address });

      // 3. HP menunggu perintah dari laptop
      if (req.method === 'GET' && url.pathname === '/lan/poll') {
        const q = queue(id);
        const reply = () => {
          const items = q.items.splice(0, 20);
          q.waiter = null;
          raw(res, 200, seal(key, Buffer.from(JSON.stringify(items)), 'down'));
        };
        if (q.items.length) return reply();
        if (q.waiter) q.waiter(); // satu penunggu per HP
        q.waiter = reply;
        const t = setTimeout(() => q.waiter === reply && reply(), POLL_MS);
        res.on('close', () => { clearTimeout(t); if (q.waiter === reply) q.waiter = null; });
        return;
      }

      // 4. Mirroring: aliran paket [panjang 4 byte | amplop]
      if (req.method === 'POST' && url.pathname === '/lan/screen') {
        let buf = Buffer.alloc(0);
        req.on('data', (c) => {
          buf = Buffer.concat([buf, c]);
          while (buf.length >= 4) {
            const len = buf.readUInt32BE(0);
            if (len > 8 * 1024 * 1024) { req.destroy(); return; }
            if (buf.length < 4 + len) break;
            const packet = buf.subarray(4, 4 + len);
            buf = buf.subarray(4 + len);
            try { deps.onScreen?.({ phoneId: id, packet: open(key, packet, 'screen') }); } catch { req.destroy(); return; }
          }
        });
        req.on('end', () => { deps.onScreen?.({ phoneId: id, packet: null }); raw(res, 204); });
        return;
      }

      // 4b. Touchpad, mikrofon dan kamera dari HP (lihat stream.js)
      if (req.method === 'POST' && url.pathname === '/lan/stream') {
        return serveStream(req, res, {
          token, kind: url.searchParams.get('kind') ?? '',
          onPacket: ({ kind, packet }) => deps.onStream?.({ phoneId: id, kind, packet }),
          accept: (kind) => deps.acceptStream?.(id, kind) ?? null,
        });
      }

      // 5. Semua lainnya: amplop terenkripsi berisi {path, body(base64), name?}
      if (req.method === 'POST' && url.pathname === '/lan/x') {
        const env = JSON.parse(open(key, await readBody(req, MAX_ENVELOPE), 'up'));
        deps.onProof?.({ phoneId: id });
        const body = Buffer.from(String(env.body ?? ''), 'base64');
        let out = { status: 404, body: Buffer.alloc(0) };
        if (env.path === '/lan/result') {
          const r = JSON.parse(body);
          queue(id).results.get(r.cid)?.(String(r.data ?? ''));
          queue(id).results.delete(r.cid);
          out = { status: 204, body: Buffer.alloc(0) };
        } else if (env.path === '/lan/state') {
          deps.onState?.({ phoneId: id, state: JSON.parse(body) });
          out = { status: 204, body: Buffer.alloc(0) };
        } else if (env.path === '/lan/fetch') {
          // File dari laptop ke HP: HP mengambilnya setelah menerima perintah FILE_FETCH
          const data = deps.fetchFile?.(String(JSON.parse(body).id ?? ''));
          out = data ? { status: 200, body: data } : { status: 404, body: Buffer.alloc(0) };
        } else if (env.path === '/hello') {
          out = { status: 200, body: Buffer.from(hmac(token, `desktop:${String(env.nonce ?? '').slice(0, 64)}`)) };
        } else if (['/file', '/shot', '/cloud-file'].includes(env.path)) {
          const nameB64 = String(env.name ?? '');
          out = await forward(id, token, env.path, body, { 'x-name': nameB64 }, `${env.path.slice(1)}:${nameB64}:`);
        } else if (['/notify', '/clip', '/clip-image', '/remote', '/open', '/eq', '/bt', '/pc', '/cloud', '/agent', '/stream-ok'].includes(env.path)) {
          out = await forward(id, token, env.path, body, {}, PREFIX[env.path] ?? '');
        }
        const reply = JSON.stringify({ status: out.status, body: out.body.toString('base64') });
        return raw(res, 200, seal(key, Buffer.from(reply), 'down'));
      }
      raw(res, 404);
    } catch {
      raw(res, 400);
    }
  });

  function settle(p, field, value) {
    if (p[field] !== null || p.done !== undefined) return;
    p[field] = value;
    if (p.desktopOk === false || p.phoneOk === false) p.done = false;
    else if (p.desktopOk && p.phoneOk) {
      p.done = true;
      deps.onPaired({ phoneId: p.phoneId, model: p.model, token: p.token, address: p.address });
    }
    if (p.done !== undefined) {
      p.waiters.splice(0).forEach((r) => r(p.done));
      pending.delete(p.phoneId);
      deps.onPairDone?.({ phoneId: p.phoneId, ok: p.done });
    }
  }

  server.on('error', (e) => console.error('Server WiFi:', e.message));
  const listening = new Promise((r) => server.listen(deps.lanPort ?? LAN_PORT, deps.host ?? '0.0.0.0', r));

  return {
    listening,
    port: () => server.address()?.port,
    /** Kirim perintah ke HP (sama seperti broadcast adb) dan tunggu jawabannya. */
    command(phoneId, action, extras, timeoutMs = 15_000) {
      const q = queue(phoneId);
      const cid = randomUUID();
      return new Promise((resolve) => {
        const t = setTimeout(() => { q.results.delete(cid); resolve(''); }, timeoutMs);
        q.results.set(cid, (data) => { clearTimeout(t); resolve(data); });
        q.items.push({ cid, action, extras });
        q.waiter?.();
      });
    },
    /** Kirim perintah tanpa menunggu jawaban (mis. sentuhan saat mirroring). */
    push(phoneId, action, extras) {
      const q = queue(phoneId);
      q.items.push({ cid: '', action, extras });
      q.waiter?.();
    },
    /** Jawaban laptop untuk kode yang sedang dicocokkan. */
    answer(phoneId, ok) {
      const p = pending.get(phoneId);
      if (p) settle(p, 'desktopOk', ok === true);
    },
    close() {
      server.close();
      udp.close();
    },
  };
}
