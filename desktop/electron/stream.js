// Aliran dari HP ke laptop: touchpad dan keyboard ("input"), mikrofon ("mic") dan kamera ("cam").
// Satu permintaan POST yang terus terbuka berisi paket [panjang 4 byte | amplop AES-GCM].
// Amplop dikunci dengan token HP dan aad = jenis aliran, jadi paket satu jenis tidak bisa dipakai sebagai jenis lain.
// Dipakai dua jalur yang sama persis: POST /stream (lewat adb reverse) dan POST /lan/stream (WiFi).
// Tidak mengimpor electron supaya bisa diuji (lihat stream.test.js).
import { lanKey, open } from './lan.js';

export const STREAM_KINDS = ['input', 'mic', 'cam'];
const MAX_PACKET = { input: 64 * 1024, mic: 64 * 1024, cam: 4 * 1024 * 1024 };

/**
 * Pengurai paket bertahap: panggil push(chunk) untuk tiap potongan data.
 * onPacket(buffer) dipanggil untuk tiap paket utuh. Melempar galat jika paket melebihi `max`.
 */
export function packetReader(max, onPacket) {
  let buf = Buffer.alloc(0);
  return {
    push(chunk) {
      buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
      while (buf.length >= 4) {
        const len = buf.readUInt32BE(0);
        if (len > max) throw new Error('Paket terlalu besar');
        if (buf.length < 4 + len) break;
        onPacket(buf.subarray(4, 4 + len));
        buf = buf.subarray(4 + len);
      }
    },
  };
}

/**
 * Layani satu aliran. token: token HP (sudah diperiksa pemanggil). onPacket({kind, packet}) menerima isi
 * yang sudah dibuka; packet null berarti aliran selesai. accept(kind) boleh menolak jenis tertentu
 * (mis. touchpad belum diizinkan di laptop) dengan mengembalikan pesan alasan.
 */
export function serveStream(req, res, { token, kind, onPacket, accept = () => null }) {
  const end = (status, body = '') => { if (!res.headersSent) res.writeHead(status).end(body); };
  if (!STREAM_KINDS.includes(kind)) return end(404);
  const refusal = accept(kind);
  if (refusal) return end(409, refusal);
  const key = lanKey(token);
  let closed = false;
  const finish = () => {
    if (closed) return;
    closed = true;
    try { onPacket({ kind, packet: null }); } catch { /* penerima sudah tutup */ }
  };
  const reader = packetReader(MAX_PACKET[kind], (sealed) => {
    onPacket({ kind, packet: open(key, sealed, kind) });
  });
  req.on('data', (c) => {
    if (closed) return;
    try { reader.push(c); } catch (e) { console.error(`aliran ${kind} ditutup: ${e.message}`); finish(); end(400); req.destroy(); }
  });
  req.on('end', () => { finish(); end(204); });
  req.on('close', finish);
  req.on('error', finish);
}
