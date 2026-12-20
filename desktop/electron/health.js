// Kondisi HP dan kualitas koneksi: pengurai keluaran adb yang murni (bisa diuji tanpa HP).

const num = (s) => (s == null ? null : Number(s));

/** `/proc/meminfo` -> { total, available } dalam byte, atau null. */
export function parseMeminfo(out) {
  const kb = (k) => num(out.match(new RegExp(`^${k}:\\s+(\\d+) kB`, 'm'))?.[1]);
  const total = kb('MemTotal');
  const available = kb('MemAvailable') ?? kb('MemFree');
  if (!total || available == null) return null;
  return { total: total * 1024, available: available * 1024 };
}

/**
 * Ringkasan penyimpanan dari `dumpsys diskstats`.
 * Kategori dihitung sistem secara berkala, jadi bisa sedikit tertinggal dari isi HP saat ini.
 */
export function parseStorage(out) {
  const free = out.match(/^Data-Free:\s*(\d+)K\s*\/\s*(\d+)K total/m);
  if (!free) return null;
  const size = (k) => num(out.match(new RegExp(`^${k} Size:\\s*(\\d+)`, 'm'))?.[1]) ?? 0;
  const total = Number(free[2]) * 1024;
  const available = Number(free[1]) * 1024;
  const parts = {
    photos: size('Photos'),
    videos: size('Videos'),
    apps: size('App') + size('App Data'),
    audio: size('Audio'),
    downloads: size('Downloads'),
  };
  const known = Object.values(parts).reduce((a, b) => a + b, 0);
  // Sisanya (sistem, cache, file lain) agar jumlah bagian sama dengan yang terpakai
  parts.other = Math.max(0, total - available - known);
  return { total, available, parts };
}

/** `cmd wifi status` atau `dumpsys wifi` -> { ssid, rssi, linkMbps, freqMhz, ip } atau null jika tidak tersambung WiFi. */
export function parseWifi(out) {
  const info = out.match(/(?:WifiInfo|mWifiInfo):?\s*(SSID:.*)/)?.[1];
  if (!info) return null;
  const field = (k) => info.match(new RegExp(`(?:^|, )${k}: ([^,]*)`))?.[1]?.trim();
  const rssi = num(field('RSSI')?.match(/-?\d+/)?.[0]);
  if (rssi == null || rssi <= -127) return null;
  const ssid = field('SSID')?.replace(/^"|"$/g, '');
  return {
    ssid: ssid && ssid !== '<unknown ssid>' ? ssid : null,
    rssi,
    linkMbps: num(field('Link speed')?.match(/\d+/)?.[0]),
    freqMhz: num(field('Frequency')?.match(/\d+/)?.[0]),
    ip: field('IP')?.replace(/^\//, '') || null,
  };
}

/** Mutu sinyal WiFi dari RSSI (dBm): 0..4 garis dan kata. */
export function signalQuality(rssi) {
  if (rssi == null) return { bars: 0, label: 'tidak tersambung' };
  if (rssi >= -55) return { bars: 4, label: 'kuat' };
  if (rssi >= -67) return { bars: 3, label: 'baik' };
  if (rssi >= -75) return { bars: 2, label: 'cukup' };
  return { bars: 1, label: 'lemah' };
}

/** Suhu dari `dumpsys thermalservice` (bagian "Current temperatures from HAL"): { cpu, skin } °C. */
export function parseThermal(out) {
  const section = out.split(/Current temperatures from HAL:/)[1]?.split(/\n\S/)[0] ?? '';
  const max = (type) => {
    const v = [...section.matchAll(/Temperature\{mValue=(-?[\d.]+), mType=(\d+)/g)]
      .filter((m) => Number(m[2]) === type).map((m) => Number(m[1])).filter((x) => x > 0 && x < 150);
    return v.length ? Math.round(Math.max(...v) * 10) / 10 : null;
  };
  return { cpu: max(0), skin: max(3) };
}

/** Tambah titik riwayat baterai: paling banyak satu per menit, simpan `hours` jam terakhir. */
export function pushHistory(list, point, hours = 6) {
  const last = list.at(-1);
  if (last && point.t - last.t < 60_000 && last.level === point.level) return list;
  const from = point.t - hours * 3600_000;
  return [...list.filter((p) => p.t >= from), point];
}

export const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : null;
};

/** Saran mutu mirroring dari hasil uji koneksi terbaik. */
export function verdict(result) {
  if (!result || result.mbps == null) return null;
  const { mbps, latencyMs } = result;
  if (mbps >= 25 && latencyMs < 30) return { quality: 'tajam', text: 'Lancar untuk mirroring Tajam.' };
  if (mbps >= 8 && latencyMs < 80) return { quality: 'seimbang', text: 'Cukup untuk mirroring Seimbang.' };
  return { quality: 'hemat', text: 'Agak lambat. Pakai mirroring Hemat, atau sambungkan kabel.' };
}

/** Jenis jalur dari serial adb: kabel atau WiFi (alamat IP, atau nama mDNS _adb-tls-connect). */
export const linkKind = (serial) => (serial.includes(':') || serial.includes('_adb') ? 'wifi' : 'usb');
