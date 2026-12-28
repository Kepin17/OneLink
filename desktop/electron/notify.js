// Server notifikasi. Hanya mendengar di 127.0.0.1; HP masuk lewat `adb reverse`.
// GET  /hello?id&nonce  : desktop membuktikan token sebelum HP mengirim apa pun
// POST /notify          : header x-id dan x-mac = HMAC(token, isi)
// POST /clip            : sama, isi {text}: clipboard HP yang dikirim dari app oneLink
// POST /clip-image      : isi = byte gambar (PNG/JPEG), MAC = HMAC(token, "clipimg:" + isi): gambar dari menu Bagikan HP
// POST /remote          : {action: next|prev|laser|laser-end, x, y}, MAC "remote:": mode presentasi di HP
// POST /open            : {url}, MAC "open:": Bagikan > Buka di laptop dari HP
// POST /eq            : {enabled?, preset?, gains?} atau {} untuk membaca, MAC "eq:"; jawaban JSON keadaan equalizer laptop
// POST /bt            : {action?: connect|disconnect, mac?, phone?: [...]}, MAC "bt:"; jawaban JSON perangkat Bluetooth laptop dan HP
// POST /pc            : {action?, value?, at, nonce}, MAC "pc:"; jawaban JSON keadaan laptop (lihat laptop.js)
// POST /file          : isi = byte file, x-name = base64(nama), MAC = HMAC(token, "file:" + x-name + ":" + isi); file dari HP
// POST /shot          : sama seperti /file dengan MAC "shot:": screenshot HP otomatis (paling besar 25 MB, PNG/JPEG)
// POST /cloud         : {do, ...}, MAC "cloud:"; daftar, pencarian, gambar kecil, dan potongan berkas OneDesk Cloud (lihat onedesk.js)
// POST /agent         : {do, ..., at, nonce}, MAC "agent:"; Agent OneDesk dari HP (lihat onedesk.js)
// POST /cloud-file    : sama seperti /file dengan MAC "cloud-file:"; x-name = base64(JSON {name, folder?, at?, camera?}), masuk ke OneDesk Cloud
// POST /stream-ok     : {kind}, MAC "stream:"; jawaban "ok" atau alasan (409) sebelum HP membuka aliran
// POST /stream?kind   : aliran touchpad/mikrofon/kamera, x-id; paket terenkripsi dengan token (lihat stream.js)
// GET  /clip-image?id   : HP mengambil gambar clipboard komputer; id acak sekali pakai yang dikirim lewat broadcast ber-HMAC
// Tidak mengimpor electron supaya bisa diuji langsung (lihat notify.test.js).
import http from 'node:http';
import { createHmac, randomBytes } from 'node:crypto';
import { createWriteStream, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { hmac, sameMac } from './adb.js';
import { serveStream } from './stream.js';

const MAX_BODY = 16_384;
export const MAX_FILE = 4 * 1024 * 1024 * 1024; // 4 GB per file

/** Nama file yang aman untuk disimpan: tanpa folder, tanpa karakter terlarang, paling panjang 180. */
export function safeFileName(name) {
  const base = String(name ?? '').split(/[\\/]/).pop().replace(/[\u0000-\u001f<>:"|?*]/g, '_').replace(/^\.+/, '').trim().slice(0, 180);
  return base || 'file';
}
export const MAX_IMAGE = 25 * 1024 * 1024;

/** Jenis gambar dari byte awal, atau null. Hanya PNG dan JPEG yang bisa ditaruh di clipboard komputer. */
export function imageKind(buf) {
  if (buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47) return 'png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  return null;
}
const text = (v, max = 500) => String(v ?? '').slice(0, max);
const MAX_CLIP = 4000;

/**
 * Buat server tanpa langsung mendengar.
 * tokenFor(id) mengembalikan token jika perangkat itu terpercaya dan sedang tersambung, selain itu null.
 */
export function createNotifyServer({ tokenFor, onNotification, onClipboard = () => {}, onImage = () => {}, takeImage = () => null, onRemote = () => {}, onOpen = () => {}, onEq = null, onBt = null, onPc = null, onCloud = null, onAgent = null, onCloudFile = null, onFile = null, onShot = null, onStream = null, acceptStream = () => null }) {
  const onFileDep = onFile;
  const tokenOf = (id) => (typeof id === 'string' && id ? tokenFor(id) : null);

  return http.createServer((req, res) => {
    const end = (status, body = '') => {
      if (!res.headersSent) res.writeHead(status).end(body);
    };
    const url = new URL(req.url, 'http://localhost');

    if (req.method === 'GET' && url.pathname === '/hello') {
      const token = tokenOf(url.searchParams.get('id'));
      const nonce = url.searchParams.get('nonce') ?? '';
      return token ? end(200, hmac(token, `desktop:${nonce.slice(0, 64)}`)) : end(403);
    }

    if (req.method === 'GET' && url.pathname === '/clip-image') {
      const data = takeImage(url.searchParams.get('id') ?? '');
      if (!data) return end(404);
      res.writeHead(200, { 'content-type': 'image/png', 'content-length': data.length }).end(data);
      return;
    }

    // Aliran dari HP: paket terenkripsi dengan token HP itu sendiri
    if (req.method === 'POST' && url.pathname === '/stream') {
      const id = req.headers['x-id'];
      const token = tokenOf(id);
      if (!token || !onStream) return end(403);
      return serveStream(req, res, {
        token, kind: url.searchParams.get('kind') ?? '',
        onPacket: ({ kind, packet }) => onStream({ deviceId: id, kind, packet }),
        accept: (kind) => acceptStream(id, kind),
      });
    }

    // File dari HP: ditulis langsung ke berkas sementara sambil MAC dihitung, baru diserahkan jika MAC cocok.
    // /shot sama, untuk screenshot otomatis (lebih kecil, MAC berawalan lain supaya tidak tertukar dengan file biasa).
    if (req.method === 'POST' && ['/file', '/shot', '/cloud-file'].includes(url.pathname)) {
      const shot = url.pathname === '/shot';
      const cloud = url.pathname === '/cloud-file';
      const onFile = shot ? onShot : cloud ? onCloudFile : onFileDep;
      const limitFile = shot ? MAX_IMAGE : MAX_FILE;
      const id = req.headers['x-id'];
      const token = tokenOf(id);
      const nameB64 = String(req.headers['x-name'] ?? '');
      if (!token || !onFile || !nameB64 || nameB64.length > (cloud ? 6000 : 1000)) return end(403);
      const given = Buffer.from(nameB64, 'base64').toString('utf8');
      const name = cloud ? given : safeFileName(given); // untuk cloud diurai dan dibersihkan di onedesk.js dan awan_hp.py
      const tmp = path.join(tmpdir(), `onelink-${randomBytes(8).toString('hex')}`);
      const out = createWriteStream(tmp, { mode: 0o600 });
      const mac = createHmac('sha256', token).update(`${url.pathname.slice(1)}:${nameB64}:`);
      let size = 0;
      let failed = false;
      const fail = (status) => {
        if (failed) return;
        failed = true;
        out.destroy();
        rmSync(tmp, { force: true });
        end(status);
      };
      req.on('data', (c) => {
        size += c.length;
        if (size > limitFile) { fail(413); req.destroy(); return; }
        mac.update(c);
        if (!out.write(c)) { req.pause(); out.once('drain', () => req.resume()); }
      });
      req.on('error', () => fail(400));
      req.on('end', () => {
        if (failed) return;
        out.end(() => {
          if (!sameMac(req.headers['x-mac'], mac.digest('hex'))) return fail(403);
          Promise.resolve().then(() => onFile({ deviceId: id, name, tmp, size }))
            .then(() => end(204))
            .catch((e) => { rmSync(tmp, { force: true }); end(cloud ? 409 : 500, cloud ? text(e.message, 200) : ''); });
        });
      });
      return;
    }

    if (req.method !== 'POST' || !['/notify', '/clip', '/clip-image', '/remote', '/open', '/eq', '/bt', '/pc', '/cloud', '/agent', '/stream-ok'].includes(url.pathname)) return end(404);
    const limit = url.pathname === '/clip-image' ? MAX_IMAGE : MAX_BODY;
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        end(413);
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      const id = req.headers['x-id'];
      const token = tokenOf(id);
      const body = Buffer.concat(chunks);
      // Path ikut di-MAC supaya notifikasi tidak bisa diputar ulang sebagai clipboard
      const prefix = { '/clip': 'clip:', '/clip-image': 'clipimg:', '/remote': 'remote:', '/open': 'open:', '/eq': 'eq:', '/bt': 'bt:', '/pc': 'pc:', '/cloud': 'cloud:', '/agent': 'agent:', '/stream-ok': 'stream:' }[url.pathname];
      const signed = prefix ? Buffer.concat([Buffer.from(prefix), body]) : body;
      if (!token || !sameMac(req.headers['x-mac'], hmac(token, signed))) return end(403);
      if (url.pathname === '/clip-image') {
        const kind = imageKind(body);
        if (!kind) return end(415);
        onImage({ deviceId: id, data: body, kind });
        return end(204);
      }
      try {
        const n = JSON.parse(body);
        if (url.pathname === '/eq') {
          if (!onEq || typeof n !== 'object' || n === null) return end(404);
          const patch = {};
          if (typeof n.enabled === 'boolean') patch.enabled = n.enabled;
          if (typeof n.preset === 'string') patch.preset = n.preset.slice(0, 20);
          if (Array.isArray(n.gains)) patch.gains = n.gains.slice(0, 20);
          Promise.resolve(onEq({ deviceId: id, patch }))
            .then((state) => { if (!res.headersSent) res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(state)); })
            .catch(() => end(500));
          return;
        }
        if (url.pathname === '/pc') {
          if (!onPc || typeof n !== 'object' || n === null) return end(404);
          Promise.resolve(onPc({ deviceId: id, action: n.action, value: n.value, at: n.at, nonce: n.nonce }))
            .then((state) => { if (!res.headersSent) res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(state)); })
            .catch(() => end(500));
          return;
        }
        if (url.pathname === '/cloud' || url.pathname === '/agent') {
          const answer = url.pathname === '/agent' ? onAgent : onCloud;
          if (!answer || typeof n !== 'object' || n === null) return end(404);
          Promise.resolve(answer(n))
            .then((out) => {
              if (Buffer.isBuffer(out)) res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': out.length }).end(out);
              else res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
            })
            .catch((e) => end(409, text(e.message, 200)));
          return;
        }
        if (url.pathname === '/bt') {
          if (!onBt || typeof n !== 'object' || n === null) return end(404);
          if (n.action !== undefined && !['connect', 'disconnect'].includes(n.action)) return end(400);
          Promise.resolve(onBt({ deviceId: id, action: n.action, mac: n.mac, phone: n.phone }))
            .then((state) => { if (!res.headersSent) res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(state)); })
            .catch(() => end(500));
          return;
        }
        if (url.pathname === '/stream-ok') {
          const why = onStream ? acceptStream(id, String(n.kind ?? '')) : 'Laptop belum mendukung aliran';
          return why ? end(409, why) : end(200, 'ok');
        }
        if (url.pathname === '/remote') {
          if (!['next', 'prev', 'laser', 'laser-end'].includes(n.action)) return end(400);
          onRemote({ deviceId: id, action: n.action, x: Number(n.x), y: Number(n.y) });
        } else if (url.pathname === '/open') {
          if (typeof n.url !== 'string' || n.url.length > 2000) return end(400);
          onOpen({ deviceId: id, url: n.url, position: Number(n.position) || 0 });
        } else if (url.pathname === '/clip') {
          const clip = text(n.text, MAX_CLIP);
          if (!clip) return end(400);
          onClipboard({ deviceId: id, text: clip });
        } else {
          onNotification({
            deviceId: id, key: text(n.key), app: text(n.app), pkg: text(n.pkg, 200), title: text(n.title), text: text(n.text),
            removed: n.removed === true, canReply: n.canReply === true, call: n.call === true,
          });
        }
        end(204);
      } catch {
        end(400);
      }
    });
  });
}

// App yang biasanya punya kartu pemutar di laci notifikasi HP
const PLAYER = /youtube|music|spotify|video|player|vlc|netflix|tiktok|podcast|soundcloud|deezer|joox|vidio/i;

/**
 * Notifikasi yang tidak perlu dimunculkan. Kartu pemutar HP dikirim ulang tiap jeda, iklan, dan ganti video,
 * jadi tanpa saringan ini menonton YouTube di HP membanjiri laptop.
 * mediaOf(deviceId) membaca pemutar yang aktif di HP: {app, title} atau null.
 * check() menjawab 'media' (kartu pemutar, buang), 'repeat' (isi sama baru saja tampil), atau null (tampilkan).
 */
export function createNoticeFilter(mediaOf) {
  const cards = new Set(); // key yang sudah pernah datang dari app pemutar
  const shown = new Map(); // key -> { body, at }
  return async function check(n, now = Date.now()) {
    const id = `${n.deviceId}|${n.key}`;
    if (n.removed) { shown.delete(id); return null; }
    if (PLAYER.test(n.pkg)) {
      // Video baru dari kanal punya key sendiri, sedangkan kartu pemutar memakai key yang sama terus
      const again = cards.has(id);
      if (cards.size > 500) cards.clear();
      cards.add(id);
      if (again) return 'media';
      const media = await mediaOf(n.deviceId).catch(() => null);
      if (media && media.app === n.pkg && media.title === n.title) return 'media';
    }
    const body = `${n.title}\n${n.text}`;
    const last = shown.get(id);
    if (shown.size > 500) shown.clear();
    shown.set(id, { body, at: now });
    return last && last.body === body && now - last.at < 10_000 ? 'repeat' : null;
  };
}

export function startNotifyServer({ port, ...deps }) {
  const server = createNotifyServer(deps);
  server.on('error', (e) => console.error('Server notifikasi:', e.message));
  server.listen(port, '127.0.0.1');
  return server;
}
