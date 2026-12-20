// Server notifikasi. Hanya mendengar di 127.0.0.1; HP masuk lewat `adb reverse`.
// GET  /hello?id&nonce  : desktop membuktikan token sebelum HP mengirim apa pun
// POST /notify          : header x-id dan x-mac = HMAC(token, isi)
// Tidak mengimpor electron supaya bisa diuji langsung (lihat notify.test.js).
import http from 'node:http';
import { hmac, sameMac } from './adb.js';

const MAX_BODY = 16_384;
const text = (v) => String(v ?? '').slice(0, 500);

/**
 * Buat server tanpa langsung mendengar.
 * tokenFor(id) mengembalikan token jika perangkat itu terpercaya dan sedang tersambung, selain itu null.
 */
export function createNotifyServer({ tokenFor, onNotification }) {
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

    if (req.method !== 'POST' || url.pathname !== '/notify') return end(404);
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        end(413);
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      const token = tokenOf(req.headers['x-id']);
      const body = Buffer.concat(chunks);
      if (!token || !sameMac(req.headers['x-mac'], hmac(token, body))) return end(403);
      try {
        const n = JSON.parse(body);
        onNotification({ key: text(n.key), app: text(n.app), title: text(n.title), text: text(n.text), removed: n.removed === true });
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
