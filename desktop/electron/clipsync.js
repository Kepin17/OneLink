// Pembaca pesan dari server scrcpy (mode kontrol saja) untuk clipboard otomatis HP -> komputer.
// Server scrcpy berjalan sebagai shell lewat adb, jadi bisa membaca clipboard walau app lain
// di depan (Android 10+ melarang app biasa membaca clipboard di latar belakang).
// Fungsi murni, diuji di clipsync.test.js.

export const SCRCPY_VERSION = '5.1'; // harus sama persis dengan versi scrcpy-server di vendor/

const TYPE_CLIPBOARD = 0;
const TYPE_ACK_CLIPBOARD = 1;
const TYPE_UHID_OUTPUT = 2;

/**
 * Pecah aliran byte dari soket kontrol menjadi pesan.
 * Mengembalikan {messages: [{type: 'clipboard', text}], rest: Buffer sisa yang belum lengkap}.
 * Tipe yang tidak dikenal membuat aliran tidak bisa dibaca lagi: {error}.
 */
export function parseDeviceMessages(buf) {
  const messages = [];
  let p = 0;
  while (p < buf.length) {
    const type = buf[p];
    if (type === TYPE_CLIPBOARD) {
      if (p + 5 > buf.length) break;
      const len = buf.readUInt32BE(p + 1);
      if (len > 1 << 20) return { messages, rest: Buffer.alloc(0), error: 'clipboard terlalu besar' };
      if (p + 5 + len > buf.length) break;
      messages.push({ type: 'clipboard', text: buf.toString('utf8', p + 5, p + 5 + len) });
      p += 5 + len;
    } else if (type === TYPE_ACK_CLIPBOARD) {
      if (p + 9 > buf.length) break;
      p += 9;
    } else if (type === TYPE_UHID_OUTPUT) {
      if (p + 5 > buf.length) break;
      const size = buf.readUInt16BE(p + 3);
      if (p + 5 + size > buf.length) break;
      p += 5 + size;
    } else {
      return { messages, rest: Buffer.alloc(0), error: `pesan tidak dikenal (${type})` };
    }
  }
  return { messages, rest: buf.subarray(p) };
}

/** Argumen server scrcpy: hanya kontrol, tanpa video/suara, clipboard otomatis menyala. */
export function serverArgs(scid) {
  return [
    SCRCPY_VERSION,
    `scid=${scid}`,
    'log_level=warn',
    'video=false',
    'audio=false',
    'control=true',
    'tunnel_forward=true',
    'send_device_meta=false',
    'send_dummy_byte=false',
    'clipboard_autosync=true',
    'power_on=false',
    'cleanup=true',
  ];
}

/** scid acak 31 bit dan nama soket lokal yang dipakai server. */
export function newScid(random = Math.random) {
  const scid = Math.floor(random() * 0x7fffffff);
  return { scid: scid.toString(16).padStart(8, '0'), socket: `scrcpy_${scid.toString(16).padStart(8, '0')}` };
}
