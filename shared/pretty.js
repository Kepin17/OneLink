// Membuat log dan JSON lebih enak dibaca. Dipakai jendela keluaran dan terminal SSH di laptop dan HP.
// Baris yang tidak dikenali dibiarkan apa adanya.

const ANSI = /\x1b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[@-_])/g;
const LEVELS = { 10: 'TRACE', 20: 'DEBUG', 30: 'INFO', 40: 'WARN', 50: 'ERROR', 60: 'FATAL' };
const TIME = ['time', 'timestamp', 'ts', '@timestamp', 'datetime'];
const LEVEL = ['level', 'severity', 'lvl'];
const MESSAGE = ['msg', 'message'];

const parse = (text) => {
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' ? value : undefined;
  } catch {
    return undefined;
  }
};

const pad = (n) => String(n).padStart(2, '0');
const when = (value) => {
  if (typeof value !== 'number') return String(value);
  const d = new Date(value < 1e12 ? value * 1000 : value);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

/** Bentuk mirip YAML: tanpa kurung kurawal dan tanda kutip. */
const tree = (value, indent) => Object.entries(value).flatMap(([key, item]) => {
  const name = Array.isArray(value) ? `${Number(key) + 1}.` : `${key}:`;
  if (item && typeof item === 'object' && Object.keys(item).length) return [`${indent}${name}`, ...tree(item, `${indent}   `)];
  const shown = typeof item === 'string' ? item.replace(/\n/g, `\n${indent}   `) : JSON.stringify(item);
  return [`${indent}${name} ${shown}`];
});

/** Satu catatan log menjadi "waktu LEVEL pesan", sisanya di bawahnya. JSON lain jadi pohon. */
const entry = (value) => {
  const find = (names) => names.find((n) => value[n] !== undefined && typeof value[n] !== 'object');
  const message = find(MESSAGE), level = find(LEVEL);
  if (Array.isArray(value) || (message === undefined && level === undefined)) return tree(value, '');
  const time = find(TIME);
  const head = [
    time && when(value[time]),
    level && (LEVELS[value[level]] ?? String(value[level]).toUpperCase()),
    message && String(value[message]),
  ].filter(Boolean).join('  ');
  const rest = Object.fromEntries(Object.entries(value).filter(([k]) => k !== time && k !== level && k !== message));
  return [head, ...tree(rest, '   ')];
};

const line = (text) => {
  // Boleh ada awalan di depan JSON, mis. waktu atau nama container dari docker
  for (let at = text.search(/[{[]/); at >= 0;) {
    const value = parse(text.slice(at).trim());
    if (value && Object.keys(value).length) {
      const prefix = text.slice(0, at).trim();
      const [first, ...more] = entry(value);
      return [prefix ? `${prefix}  ${first}` : first, ...more].join('\n');
    }
    const next = text.slice(at + 1).search(/[{[]/);
    at = next < 0 ? -1 : at + 1 + next;
  }
  return text;
};

export function pretty(text) {
  const clean = String(text ?? '').replace(ANSI, '').replace(/\r\n/g, '\n');
  const whole = parse(clean.trim()); // seluruhnya satu dokumen JSON
  return whole && Object.keys(whole).length ? entry(whole).join('\n') : clean.split('\n').map(line).join('\n');
}
