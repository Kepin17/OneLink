// Server notifikasi. Hanya mendengar di 127.0.0.1; HP masuk lewat `adb reverse`.
// GET  /hello?id&nonce  : desktop membuktikan token sebelum HP mengirim apa pun
// POST /notify          : header x-id dan x-mac = HMAC(token, isi)
// POST /clip            : sama, isi {text}: clipboard HP yang dikirim dari app oneLink
// POST /clip-image      : isi = byte gambar (PNG/JPEG), MAC = HMAC(token, "clipimg:" + isi): gambar dari menu Bagikan HP
// POST /remote          : {action: next|prev|laser|laser-end, x, y}, MAC "remote:": mode presentasi di HP
// POST /open            : {url}, MAC "open:": Bagikan > Buka di laptop dari HP
// GET  /clip-image?id   : HP mengambil gambar clipboard komputer; id acak sekali pakai yang dikirim lewat broadcast ber-HMAC
// Tidak mengimpor electron supaya bisa diuji langsung (lihat notify.test.js).
import http from 'node:http';
import { hmac, sameMac } from './adb.js';

const MAX_BODY = 16_384;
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
export function createNotifyServer({ tokenFor, onNotification, onClipboard = () => {}, onImage = () => {}, takeImage = () => null, onRemote = () => {}, onOpen = () => {} }) {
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

    if (req.method !== 'POST' || !['/notify', '/clip', '/clip-image', '/remote', '/open'].includes(url.pathname)) return end(404);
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
      const prefix = { '/clip': 'clip:', '/clip-image': 'clipimg:', '/remote': 'remote:', '/open': 'open:' }[url.pathname];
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

export function startNotifyServer({ port, ...deps }) {
  const server = createNotifyServer(deps);
  server.on('error', (e) => console.error('Server notifikasi:', e.message));
  server.listen(port, '127.0.0.1');
  return server;
}
