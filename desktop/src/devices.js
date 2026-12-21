// Satu HP bisa tersambung lewat kabel dan WiFi sekaligus: adb melihatnya sebagai dua perangkat.
// Gabungkan menurut id (nomor seri HP) supaya tampil sebagai satu kartu.

export const linkKind = (serial) => (serial.startsWith('lan:') ? 'lan' : serial.includes(':') || serial.includes('_adb') ? 'wifi' : 'usb');

/** HP mode Tanpa debug: tanpa adb, jadi fitur yang membaca HP lewat adb tidak tersedia. */
export const isLanDevice = (d) => Boolean(d?.serial?.startsWith('lan:'));

// Siap lebih dulu; lalu jalur yang diutamakan mode: WiFi untuk mode wifi, kabel untuk lainnya
const rank = (d) => (d.status === 'ready' ? 0 : 2) + ((linkKind(d.serial) === 'wifi') === (d.mode === 'wifi') ? 0 : 1);

/**
 * Kelompokkan perangkat per HP. Tiap hasil adalah perangkat utama (siap dulu, lalu kabel)
 * ditambah `links`: semua jalurnya [{ kind, serial, status }], kabel lebih dulu.
 */
export function mergeDevices(devices) {
  const groups = new Map();
  for (const d of devices) {
    const key = d.id ?? d.serial;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(d);
  }
  return [...groups.values()].map((list) => {
    const sorted = [...list].sort((a, b) => rank(a) - rank(b));
    const links = sorted.map((d) => ({ kind: linkKind(d.serial), serial: d.serial, status: d.status }))
      .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'usb' ? -1 : 1));
    return { ...sorted[0], links };
  });
}

/** "Kabel", "WiFi" atau "Kabel + WiFi". */
export const linksLabel = (links) => [...new Set(links.map((l) => l.kind))].map((k) => (k === 'usb' ? 'Kabel' : k === 'lan' ? 'WiFi tanpa debug' : 'WiFi')).join(' + ');

const readyKinds = (device) => new Set(device.links.filter((l) => l.status === 'ready').map((l) => l.kind));

/**
 * Mode yang bisa dipilih sekarang. Turbo hanya jika kabel dan WiFi sama-sama tersambung;
 * Kabel hanya jika kabel tercolok; WiFi jika sudah lewat WiFi, atau kabel tercolok (WiFi bisa dinyalakan lewat kabel).
 */
export function availableModes(device) {
  const k = readyKinds(device);
  return { turbo: k.has('usb') && k.has('wifi'), kabel: k.has('usb'), wifi: k.has('wifi') || k.has('usb') };
}

/** Mode yang tampil: pilihan tersimpan jika masih mungkin, selain itu ditebak dari jalur yang ada. */
export function connectionMode(device) {
  if (isLanDevice(device)) return 'lan';
  const k = readyKinds(device);
  if (device.mode && availableModes(device)[device.mode] && (device.mode !== 'wifi' || k.has('wifi'))) return device.mode;
  return k.has('usb') && k.has('wifi') ? 'turbo' : k.has('wifi') ? 'wifi' : 'kabel';
}
