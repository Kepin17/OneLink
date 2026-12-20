// Server notifikasi. Hanya mendengar di 127.0.0.1; HP masuk lewat `adb reverse`.
// GET  /hello?id&nonce  : desktop membuktikan token sebelum HP mengirim apa pun
// POST /notify          : header x-id dan x-mac = HMAC(token, isi)
import http from 'node:http';
import { hmac, sameMac } from './adb.js';
import { PORT, getToken, trustedById } from './device.js';

export function startNotifyServer(onNotification) {
  const server = http.createServer((req, res) => {
    const end = (status, body = '') => res.writeHead(status).end(body);
    const url = new URL(req.url, 'http://localhost');

    if (req.method === 'GET' && url.pathname === '/hello') {
      const id = url.searchParams.get('id');
      const nonce = url.searchParams.get('nonce') ?? '';
      const token = trustedById(id) && getToken(id);
      return token ? end(200, hmac(token, `desktop:${nonce.slice(0, 64)}`)) : end(403);
    }

    if (req.method !== 'POST' || url.pathname !== '/notify') return end(404);
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 16_384) req.destroy();
      else chunks.push(c);
    });
    req.on('end', () => {
      const id = req.headers['x-id'];
      const token = trustedById(id) && getToken(id);
      const body = Buffer.concat(chunks);
      if (!token || !sameMac(req.headers['x-mac'], hmac(token, body))) return end(403);
      try {
        const n = JSON.parse(body);
        const text = (v) => String(v ?? '').slice(0, 500);
        onNotification({ key: text(n.key), app: text(n.app), title: text(n.title), text: text(n.text), removed: n.removed === true });
        end(204);
      } catch {
        end(400);
      }
    });
  });
  server.on('error', (e) => console.error('Server notifikasi:', e.message));
  server.listen(PORT, '127.0.0.1');
}
