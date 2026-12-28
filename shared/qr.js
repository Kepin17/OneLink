// Kode QR untuk tautan berbagi, dihitung sendiri supaya tautannya tidak dikirim ke layanan lain.
// Mode byte, tingkat koreksi M, versi 1 sampai 10 (213 byte). Hasilnya baris berisi true untuk kotak gelap, tanpa tepi putih.
// Diperiksa terhadap libqrencode. Contoh hasilnya dikunci di desktop/src/cloud.test.js.
const EC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26]; // kata koreksi per blok
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const ALIGN = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2,
  (x, y) => ((x * y) % 2) + ((x * y) % 3), (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2];

const mul = (a, b) => { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >> 7) * 0x11d); if ((b >> i) & 1) z ^= a; } return z; };
/** Sisa pembagian biner, untuk kode format dan versi. */
const rest = (value, poly, size) => { let r = value; for (let i = 0; i < size; i++) r = (r << 1) ^ (((r >> (size - 1)) & 1) * poly); return (value << size) | r; };

/** Banyaknya kata (data dan koreksi) yang muat di satu versi. */
function room(v) {
  const n = Math.floor(v / 7) + 2;
  return Math.floor(((16 * v + 128) * v + 64 - (v > 1 ? (25 * n - 10) * n - 55 : 0) - (v > 6 ? 36 : 0)) / 8);
}

function correction(data, size) {
  let gen = [1];
  for (let i = 0, root = 1; i < size; i++, root = mul(root, 2)) {
    const next = [...gen, 0];
    gen.forEach((g, k) => { next[k + 1] ^= mul(g, root); });
    gen = next;
  }
  const out = Array(size).fill(0);
  for (const b of data) {
    const f = b ^ out.shift();
    out.push(0);
    for (let i = 0; i < size; i++) out[i] ^= mul(gen[i + 1], f);
  }
  return out;
}

/** Makin kecil makin mudah dibaca kamera: garis panjang, kotak 2 x 2, pola mirip penanda sudut, dan gelap terang yang timpang. */
function penalty(m) {
  const n = m.length;
  let bad = 0;
  let dark = 0;
  for (const at of [(a, b) => m[a][b], (a, b) => m[b][a]]) {
    for (let a = 0; a < n; a++) {
      let line = '';
      for (let b = 0; b < n; b++) line += at(a, b) ? '1' : '0';
      for (const [run] of line.matchAll(/0{5,}|1{5,}/g)) bad += run.length - 2;
      for (let b = 0; b + 11 <= n; b++) if (['10111010000', '00001011101'].includes(line.slice(b, b + 11))) bad += 40;
    }
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    dark += m[y][x] ? 1 : 0;
    if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) bad += 3;
  }
  return bad + Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n)) * 10;
}

/** want: nomor pola 0 sampai 7, hanya untuk tes. Teks yang terlalu panjang menghasilkan null. */
export function qr(text, want) {
  const bytes = [...unescape(encodeURIComponent(text))].map((ch) => ch.charCodeAt(0)); // Hermes lama belum punya TextEncoder
  const fits = (v) => room(v) - EC[v] * BLOCKS[v];
  let v = 1;
  while (v <= 10 && bytes.length + (v > 9 ? 3 : 2) > fits(v)) v++;
  if (v > 10) return null;

  // Data: mode, panjang, isi, penutup, lalu pengisi
  let bits = `0100${bytes.length.toString(2).padStart(v > 9 ? 16 : 8, '0')}${bytes.map((b) => b.toString(2).padStart(8, '0')).join('')}0000`;
  bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, '0');
  const data = bits.match(/.{8}/g).slice(0, fits(v)).map((b) => parseInt(b, 2));
  for (let pad = 0xec; data.length < fits(v); pad ^= 0xfd) data.push(pad);

  // Dibagi ke beberapa blok, lalu diselang seling
  const short = BLOCKS[v] - (room(v) % BLOCKS[v]);
  const size = Math.floor(room(v) / BLOCKS[v]) - EC[v];
  const blocks = [];
  for (let i = 0, at = 0; i < BLOCKS[v]; i++) { const n = size + (i < short ? 0 : 1); blocks.push(data.slice(at, at + n)); at += n; }
  const ecs = blocks.map((b) => correction(b, EC[v]));
  const words = [];
  for (let i = 0; i <= size; i++) for (const b of blocks) if (i < b.length) words.push(b[i]);
  for (let i = 0; i < EC[v]; i++) for (const e of ecs) words.push(e[i]);

  // Pola tetap. Kotak yang masih undefined diisi data
  const n = v * 4 + 17;
  const base = Array.from({ length: n }, () => Array(n));
  const set = (x, y, on) => { if (x >= 0 && y >= 0 && x < n && y < n) base[y][x] = Boolean(on); };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const d = Math.max(Math.abs(x), Math.abs(y)); set(cx + x, cy + y, d !== 2 && d !== 4); }
  const last = ALIGN[v].length - 1;
  ALIGN[v].forEach((cx, i) => ALIGN[v].forEach((cy, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(cx + x, cy + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
  }));
  if (v > 6) { const code = rest(v, 0x1f25, 12); for (let i = 0; i < 18; i++) { const a = n - 11 + (i % 3); const b = Math.floor(i / 3); set(a, b, (code >> i) & 1); set(b, a, (code >> i) & 1); } }
  const format = (mask) => {
    const code = rest(mask, 0x537, 10) ^ 0x5412; // tingkat M bernilai 00
    const bit = (i) => (code >> i) & 1;
    for (let i = 0; i < 6; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
    set(8, n - 8, 1);
  };
  format(0);

  // Data naik turun dari kanan bawah, dua kolom sekaligus
  const cells = [];
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right = 5;
    for (let k = 0; k < n; k++) for (const x of [right, right - 1]) { const y = up ? n - 1 - k : k; if (base[y][x] === undefined) cells.push([x, y]); }
  }
  let best = null;
  for (const mask of want === undefined ? MASKS.keys() : [want]) {
    format(mask);
    const m = base.map((row) => [...row]);
    cells.forEach(([x, y], i) => { m[y][x] = Boolean(((words[i >> 3] >> (7 - (i & 7))) & 1) ^ (MASKS[mask](x, y) === 0 ? 1 : 0)); });
    const bad = penalty(m);
    if (!best || bad < best.bad) best = { m, bad };
  }
  return best.m;
}
