// Satu HP bisa tersambung lewat kabel dan WiFi sekaligus: adb melihatnya sebagai dua perangkat.
// Gabungkan menurut id (nomor seri HP) supaya tampil sebagai satu kartu.

export const linkKind = (serial) => (serial.includes(':') || serial.includes('_adb') ? 'wifi' : 'usb');

const rank = (d) => (d.status === 'ready' ? 0 : 2) + (linkKind(d.serial) === 'usb' ? 0 : 1);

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
export const linksLabel = (links) => [...new Set(links.map((l) => l.kind))].map((k) => (k === 'usb' ? 'Kabel' : 'WiFi')).join(' + ');
