// Satu cara menulis ukuran untuk HP dan laptop: 1 KB = 1024 byte, sama seperti df -h dan free -h di server.
const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

/** Byte menjadi "820 B", "46,3 MB", "7,6 GB". Kosong kalau bukan angka. */
export function formatSize(bytes) {
  if (!(bytes >= 0)) return '';
  let v = bytes;
  let u = 0;
  // 1023,96 KB akan tertulis "1024,0 KB", jadi sudah naik satuan
  while (v >= 1023.95 && u < UNITS.length - 1) {
    v /= 1024;
    u++;
  }
  return `${u === 0 ? v : v.toFixed(1).replace('.', ',')} ${UNITS[u]}`;
}
