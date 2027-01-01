// Penerjemah keluaran terminal (subset VT100/xterm) menjadi baris berwarna. Dipakai terminal SSH di laptop dan HP.
// Cukup untuk shell, nano, htop, dan vim dasar. Tanpa paket tambahan.

/** 16 warna terminal, di atas latar gelap. */
export const PALETTE = [
  '#3B3F46', '#F0776C', '#8CCF7E', '#E5C76B', '#6CA8F0', '#C792EA', '#5CC2C6', '#C9CCD1',
  '#6B7079', '#FF938A', '#A8E89A', '#F5DC8C', '#8CC0FF', '#DDB0F5', '#7FDDE0', '#F4F5F7',
];
export const TERM_BG = '#14161A';
export const TERM_FG = '#E6E8EB';

const color256 = (n) => {
  if (n < 16) return PALETTE[n];
  const hex = (v) => v.toString(16).padStart(2, '0');
  if (n >= 232) { const g = 8 + (n - 232) * 10; return `#${hex(g)}${hex(g)}${hex(g)}`; }
  const k = n - 16;
  const part = (v) => (v ? 55 + v * 40 : 0);
  return `#${hex(part(Math.floor(k / 36)))}${hex(part(Math.floor(k / 6) % 6))}${hex(part(k % 6))}`;
};

const PLAIN = Object.freeze({ fg: null, bg: null, bold: false, inverse: false });
// Huruf garis (DEC Special Graphics), dipakai program ncurses
const BOX = { j: '┘', k: '┐', l: '┌', m: '└', n: '┼', q: '─', t: '├', u: '┤', v: '┴', w: '┬', x: '│', a: '▒', '~': '·', f: '°', g: '±' };

export function createVt(cols = 80, rows = 24, { scrollback = 1000, reply = () => {} } = {}) {
  let x = 0, y = 0, pen = PLAIN, top = 0, bottom = rows - 1, wrapNext = false, saved = { x: 0, y: 0, pen: PLAIN };
  let history = [], screen, main = null, pending = '', graphics = false;
  const modes = { cursor: true, appCursor: false, wrap: true };

  const blank = (style = PLAIN) => ({ ch: ' ', st: style.bg ? { ...PLAIN, bg: style.bg } : PLAIN });
  const line = () => Array.from({ length: cols }, () => blank(pen));
  const clear = () => Array.from({ length: rows }, line);
  screen = clear();

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const moveTo = (nx, ny) => { x = clamp(nx, 0, cols - 1); y = clamp(ny, 0, rows - 1); wrapNext = false; };

  const scrollUp = (n = 1) => {
    for (let i = 0; i < n; i++) {
      const [gone] = screen.splice(top, 1);
      if (!main && top === 0) { history.push(gone); if (history.length > scrollback) history.shift(); }
      screen.splice(bottom, 0, line());
    }
  };
  const scrollDown = (n = 1) => { for (let i = 0; i < n; i++) { screen.splice(bottom, 1); screen.splice(top, 0, line()); } };
  const feed = () => { if (y === bottom) scrollUp(); else if (y < rows - 1) y++; };

  const put = (ch) => {
    if (wrapNext && modes.wrap) { x = 0; feed(); }
    wrapNext = false;
    screen[y][x] = { ch: graphics ? BOX[ch] ?? ch : ch, st: pen };
    if (x === cols - 1) wrapNext = true; else x++;
  };

  const erase = (from, to, row = y) => { for (let i = Math.max(0, from); i <= Math.min(cols - 1, to); i++) screen[row][i] = blank(pen); };

  const sgr = (args) => {
    if (!args.length) args = [0];
    let p = { ...pen };
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === 0) p = { ...PLAIN };
      else if (a === 1) p.bold = true;
      else if (a === 22) p.bold = false;
      else if (a === 7) p.inverse = true;
      else if (a === 27) p.inverse = false;
      else if (a >= 30 && a <= 37) p.fg = PALETTE[a - 30];
      else if (a >= 90 && a <= 97) p.fg = PALETTE[a - 82];
      else if (a >= 40 && a <= 47) p.bg = PALETTE[a - 40];
      else if (a >= 100 && a <= 107) p.bg = PALETTE[a - 92];
      else if (a === 39) p.fg = null;
      else if (a === 49) p.bg = null;
      else if (a === 38 || a === 48) {
        const key = a === 38 ? 'fg' : 'bg';
        if (args[i + 1] === 5) { p[key] = color256(args[i + 2] & 255); i += 2; }
        else if (args[i + 1] === 2) { p[key] = `#${[2, 3, 4].map((k) => (args[i + k] & 255).toString(16).padStart(2, '0')).join('')}`; i += 4; }
      }
    }
    pen = p;
  };

  const alternate = (on) => {
    if (on && !main) { main = { screen, x, y }; screen = clear(); moveTo(0, 0); }
    else if (!on && main) { screen = main.screen; const back = main; main = null; moveTo(back.x, back.y); }
    top = 0; bottom = rows - 1;
  };

  const csi = (prefix, args, final) => {
    const n = args[0] || 1;
    if (prefix === '?') {
      if (final !== 'h' && final !== 'l') return;
      const on = final === 'h';
      for (const a of args) {
        if (a === 1) modes.appCursor = on;
        else if (a === 7) modes.wrap = on;
        else if (a === 25) modes.cursor = on;
        else if (a === 47 || a === 1047 || a === 1049) alternate(on);
      }
      return;
    }
    if (prefix) return;
    switch (final) {
      case 'A': moveTo(x, y - n); break;
      case 'B': case 'e': moveTo(x, y + n); break;
      case 'C': case 'a': moveTo(x + n, y); break;
      case 'D': moveTo(x - n, y); break;
      case 'E': moveTo(0, y + n); break;
      case 'F': moveTo(0, y - n); break;
      case 'G': case '`': moveTo(n - 1, y); break;
      case 'd': moveTo(x, n - 1); break;
      case 'H': case 'f': moveTo((args[1] || 1) - 1, n - 1); break;
      case 'J':
        if (args[0] === 1) { for (let r = 0; r < y; r++) erase(0, cols - 1, r); erase(0, x); }
        else if (args[0] === 2 || args[0] === 3) { for (let r = 0; r < rows; r++) erase(0, cols - 1, r); if (args[0] === 3) history = []; }
        else { erase(x, cols - 1); for (let r = y + 1; r < rows; r++) erase(0, cols - 1, r); }
        break;
      case 'K': if (args[0] === 1) erase(0, x); else if (args[0] === 2) erase(0, cols - 1); else erase(x, cols - 1); break;
      case 'X': erase(x, x + n - 1); break;
      case 'P': { const k = Math.min(n, cols - x); screen[y].splice(x, k); while (screen[y].length < cols) screen[y].push(blank(pen)); break; }
      case '@': { const k = Math.min(n, cols - x); screen[y].splice(x, 0, ...Array.from({ length: k }, () => blank(pen))); screen[y].length = cols; break; }
      case 'L': case 'M':
        if (y >= top && y <= bottom) {
          const keep = top; top = y;
          if (final === 'L') scrollDown(Math.min(n, bottom - y + 1));
          else for (let i = 0; i < Math.min(n, bottom - y + 1); i++) { screen.splice(y, 1); screen.splice(bottom, 0, line()); }
          top = keep; x = 0;
        }
        break;
      case 'S': scrollUp(Math.min(n, rows)); break;
      case 'T': scrollDown(Math.min(n, rows)); break;
      case 'r': {
        const t = (args[0] || 1) - 1, b = (args[1] || rows) - 1;
        if (t < b && b < rows) { top = t; bottom = b; moveTo(0, 0); }
        break;
      }
      case 'm': sgr(args); break;
      case 's': saved = { x, y, pen }; break;
      case 'u': moveTo(saved.x, saved.y); pen = saved.pen; break;
      case 'n': if (args[0] === 6) reply(`\x1b[${y + 1};${x + 1}R`); break;
      case 'c': if (!args[0]) reply('\x1b[?1;2c'); break;
      default: break;
    }
  };

  /** Satu urutan di awal `s` yang diawali ESC. Hasil: panjang yang terpakai, atau 0 jika belum lengkap. */
  const escape = (s) => {
    if (s.length < 2) return 0;
    const k = s[1];
    if (k === '[') {
      const m = /^\x1b\[([?>=!]?)([0-9;:]*)([ -/]*)([@-~])/.exec(s);
      if (!m) return /^\x1b\[[?>=!]?[0-9;:]*[ -/]*$/.test(s) && s.length < 64 ? 0 : 2;
      if (!m[3]) csi(m[1], m[2] ? m[2].split(/[;:]/).map(Number) : [], m[4]);
      return m[0].length;
    }
    if (k === ']' || k === 'P' || k === '_' || k === '^') { // judul jendela dan sejenisnya: diabaikan
      const bel = s.indexOf('\x07'), st = s.indexOf('\x1b\\', 2);
      if (bel < 0 && st < 0) return s.length < 4096 ? 0 : s.length;
      return bel >= 0 && (st < 0 || bel < st) ? bel + 1 : st + 2;
    }
    if (k === '(' || k === ')' || k === '#' || k === '%') {
      if (s.length < 3) return 0;
      if (k === '(') graphics = s[2] === '0';
      return 3;
    }
    if (k === '7') saved = { x, y, pen };
    else if (k === '8') { moveTo(saved.x, saved.y); pen = saved.pen; }
    else if (k === 'D') feed();
    else if (k === 'E') { x = 0; feed(); }
    else if (k === 'M') { if (y === top) scrollDown(); else if (y > 0) y--; }
    else if (k === 'c') { main = null; history = []; pen = PLAIN; screen = clear(); top = 0; bottom = rows - 1; moveTo(0, 0); }
    return 2;
  };

  return {
    get cols() { return cols; },
    get rows() { return rows; },
    get appCursor() { return modes.appCursor; },

    write(text) {
      let s = pending + text;
      pending = '';
      let i = 0;
      while (i < s.length) {
        const c = s[i];
        if (c === '\x1b') {
          const used = escape(s.slice(i, i + 4200));
          if (!used) { pending = s.slice(i); break; }
          i += used;
          continue;
        }
        const code = s.codePointAt(i);
        const ch = String.fromCodePoint(code);
        i += ch.length;
        if (code === 10 || code === 11 || code === 12) { wrapNext = false; feed(); }
        else if (code === 13) moveTo(0, y);
        else if (code === 8) moveTo(x - 1, y);
        else if (code === 9) moveTo((Math.floor(x / 8) + 1) * 8, y);
        else if (code >= 32 && code !== 127) put(ch);
      }
    },

    resize(c, r) {
      c = Math.max(2, c | 0); r = Math.max(2, r | 0);
      if (c === cols && r === rows) return;
      const fit = (lines) => {
        for (const l of lines) { while (l.length < c) l.push(blank()); l.length = c; }
        while (lines.length < r) lines.push(Array.from({ length: c }, () => blank()));
        // Kelebihan baris: buang yang kosong di bawah dulu, sisanya masuk riwayat
        while (lines.length > r && lines.length - 1 > y && lines.at(-1).every((q) => q.ch === ' ')) lines.pop();
        while (lines.length > r) { history.push(lines.shift()); y = Math.max(0, y - 1); }
        while (lines.length < r) lines.push(Array.from({ length: c }, () => blank()));
      };
      cols = c; rows = r;
      fit(screen);
      if (main) fit(main.screen);
      top = 0; bottom = r - 1;
      moveTo(x, y);
    },

    /** Teks polos untuk dirapikan. Baris yang penuh selebar layar dianggap terlipat, lalu disambung. */
    text(max = 400) {
      const rowsText = [...history, ...screen].slice(-max).map((cells) => cells.map((q) => q.ch).join(''));
      return rowsText.map((r) => (r.endsWith(' ') ? `${r.trimEnd()}\n` : r)).join('').trimEnd();
    },

    /** Riwayat lalu layar, tiap baris berupa potongan bergaya sama: [{text, fg, bg, bold}]. Kursor ditandai `cursor`. */
    lines() {
      const all = [...history, ...screen];
      const at = history.length + y;
      let last = all.length - 1;
      while (last > at && all[last].every((q) => q.ch === ' ' && !q.st.bg)) last--;
      return all.slice(0, last + 1).map((cells, row) => {
        let end = cells.length;
        while (end > 0 && cells[end - 1].ch === ' ' && !cells[end - 1].st.bg && !(row === at && modes.cursor && end - 1 <= x)) end--;
        const out = [];
        let prev;
        for (let i = 0; i < end; i++) {
          const cursor = row === at && i === x && modes.cursor;
          const { ch, st } = cells[i];
          if (out.length && prev === st && !cursor && !out.at(-1).cursor) { out.at(-1).text += ch; continue; }
          const fg = st.inverse ? st.bg ?? TERM_BG : st.fg;
          const bg = st.inverse ? st.fg ?? TERM_FG : st.bg;
          out.push({ text: ch, fg: cursor ? TERM_BG : fg, bg: cursor ? TERM_FG : bg, bold: st.bold, cursor });
          prev = st;
        }
        return out;
      });
    },
  };
}

const CSI_KEYS = { up: 'A', down: 'B', right: 'C', left: 'D', home: 'H', end: 'F' };
const KEYS = { enter: '\r', tab: '\t', esc: '\x1b', backspace: '\x7f', delete: '\x1b[3~', pageup: '\x1b[5~', pagedown: '\x1b[6~', insert: '\x1b[2~' };

/** Byte yang dikirim untuk satu tombol khusus. `appCursor` dari terminal (dipakai vim dan sejenisnya). */
export const keyBytes = (name, appCursor = false) => (CSI_KEYS[name] ? `\x1b${appCursor ? 'O' : '['}${CSI_KEYS[name]}` : KEYS[name] ?? '');

/** Ctrl + huruf, mis. ctrl('c') = byte 3. Selain itu teksnya sendiri. */
export const ctrl = (ch) => {
  const code = ch.toUpperCase().charCodeAt(0);
  return code >= 64 && code <= 95 ? String.fromCharCode(code - 64) : ch;
};
