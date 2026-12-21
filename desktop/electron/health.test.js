import test from 'node:test';
import assert from 'node:assert/strict';
import * as h from './health.js';

test('parseMeminfo', () => {
  const m = h.parseMeminfo('MemTotal:        7697068 kB\nMemFree:          300000 kB\nMemAvailable:    2345678 kB\n');
  assert.deepEqual(m, { total: 7697068 * 1024, available: 2345678 * 1024 });
  assert.equal(h.parseMeminfo('rusak'), null);
});

test('parseStorage membagi penyimpanan per kategori', () => {
  const out = [
    'Latency: 2ms [512B Data Write]',
    'Data-Free: 40000000K / 120000000K total = 33% free',
    'App Size: 10000000000', 'App Data Size: 5000000000', 'App Cache Size: 900000000',
    'Photos Size: 20000000000', 'Videos Size: 15000000000', 'Audio Size: 1000000000',
    'Downloads Size: 2000000000', 'System Size: 12000000000', 'Other Size: 3000000000',
    'Package Names: ["a"]',
  ].join('\n');
  const s = h.parseStorage(out);
  assert.equal(s.total, 120000000 * 1024);
  assert.equal(s.available, 40000000 * 1024);
  assert.equal(s.parts.photos, 20e9);
  assert.equal(s.parts.apps, 15e9);
  const sum = Object.values(s.parts).reduce((a, b) => a + b, 0);
  assert.equal(sum, s.total - s.available);
  assert.equal(h.parseStorage(''), null);
});

test('parseWifi membaca cmd wifi status', () => {
  const out = 'Wifi is enabled\nWifi is connected to "Rumah"\nWifiInfo: SSID: "Rumah", BSSID: 02:00:00:00:00:00, MAC: 02:00:00:00:00:00, IP: /192.168.1.9, Security type: 2, Supplicant state: COMPLETED, Wi-Fi standard: 11ax, RSSI: -52, Link speed: 864Mbps, Tx Link speed: 864Mbps, Frequency: 5220MHz, Net ID: 3';
  assert.deepEqual(h.parseWifi(out), { ssid: 'Rumah', rssi: -52, linkMbps: 864, freqMhz: 5220, ip: '192.168.1.9' });
  assert.equal(h.parseWifi('Wifi is disabled'), null);
  assert.equal(h.parseWifi('WifiInfo: SSID: <unknown ssid>, RSSI: -127, Link speed: -1Mbps'), null);
});

test('signalQuality', () => {
  assert.equal(h.signalQuality(-50).bars, 4);
  assert.equal(h.signalQuality(-70).label, 'cukup');
  assert.equal(h.signalQuality(-90).bars, 1);
  assert.equal(h.signalQuality(null).bars, 0);
});

test('parseThermal hanya membaca suhu sekarang', () => {
  const out = [
    'Cached temperatures:',
    '\tTemperature{mValue=99.0, mType=0, mName=cpu0, mStatus=0}',
    'Current temperatures from HAL:',
    '\tTemperature{mValue=41.25, mType=0, mName=cpu0, mStatus=0}',
    '\tTemperature{mValue=44.5, mType=0, mName=cpu1, mStatus=0}',
    '\tTemperature{mValue=33.1, mType=3, mName=skin, mStatus=0}',
    'Current cooling devices from HAL:',
  ].join('\n');
  assert.deepEqual(h.parseThermal(out), { cpu: 44.5, skin: 33.1 });
  assert.deepEqual(h.parseThermal(''), { cpu: null, skin: null });
});

test('pushHistory: satu titik per menit, enam jam terakhir', () => {
  let l = [];
  l = h.pushHistory(l, { t: 0, level: 80 });
  l = h.pushHistory(l, { t: 30_000, level: 80 });
  assert.equal(l.length, 1);
  l = h.pushHistory(l, { t: 40_000, level: 79 });
  assert.equal(l.length, 2);
  l = h.pushHistory(l, { t: 7 * 3600_000, level: 50 });
  assert.equal(l.length, 1);
});

test('median, verdict dan linkKind', () => {
  assert.equal(h.median([9, 3, 5, 100, 4]), 5);
  assert.equal(h.verdict({ mbps: 40, latencyMs: 8 }).quality, 'tajam');
  assert.equal(h.verdict({ mbps: 12, latencyMs: 40 }).quality, 'seimbang');
  assert.equal(h.verdict({ mbps: 3, latencyMs: 120 }).quality, 'hemat');
  assert.equal(h.linkKind('R58N12ABC'), 'usb');
  assert.equal(h.linkKind('192.168.1.9:5555'), 'wifi');
  assert.equal(h.linkKind('adb-R58N-xyz._adb-tls-connect._tcp'), 'wifi');
});

test('batteryAlert: sekali per kejadian, dengan jarak 5%', () => {
  const cfg = { enabled: true, low: 20, full: 90 };
  const step = (memo, level, charging) => h.batteryAlert(memo, { level, charging }, cfg);
  let r = step({}, 25, false);
  assert.equal(r.alert, null);
  r = step(r.memo, 20, false);
  assert.equal(r.alert, 'low');
  r = step(r.memo, 19, false);
  assert.equal(r.alert, null, 'tidak berulang');
  r = step(r.memo, 22, false);
  assert.equal(r.alert, null, 'naik sedikit belum menyiapkan ulang');
  r = step(r.memo, 20, false);
  assert.equal(r.alert, null);
  r = step(r.memo, 20, true); // dicolok
  r = step(r.memo, 18, false); // dicabut lagi dan turun
  assert.equal(r.alert, 'low');
  r = step({}, 89, true);
  assert.equal(r.alert, null);
  r = step(r.memo, 90, true);
  assert.equal(r.alert, 'full');
  r = step(r.memo, 91, true);
  assert.equal(r.alert, null);
  r = step(r.memo, 91, false);
  r = step(r.memo, 91, true);
  assert.equal(r.alert, 'full', 'dicabut lalu dicolok lagi');
  assert.equal(h.batteryAlert({}, { level: 100, charging: false, full: true, plugged: true }, cfg).alert, 'full', 'penuh dan masih tercolok');
  assert.equal(h.batteryAlert({}, { level: 5, charging: false }, { enabled: false }).alert, null);
  assert.equal(h.batteryAlert({}, { level: -1 }, cfg).alert, null);
  assert.equal(h.batteryAlert({}, { level: 18, charging: false }, { enabled: true, low: 7 }).alert, 'low', 'batas tak dikenal jadi 20');
});

test('batteryMessage', () => {
  assert.match(h.batteryMessage('low', 'Pixel 8', 15).title, /Pixel 8 tinggal 15%/);
  assert.match(h.batteryMessage('full', 'Pixel 8', 100).body, /penuh/);
});
