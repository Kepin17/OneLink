// HP sebagai touchpad dan keyboard laptop.
// HP mengirim paket JSON berisi daftar kejadian lewat aliran "input" (stream.js); di sini kejadian itu
// diperiksa lalu dijalankan: xdotool (Linux X11), keyboard dan mouse virtual lewat /dev/uinput dengan python3 (Linux Wayland,
// tanpa paket tambahan) atau satu proses PowerShell yang tetap hidup memanggil SendInput (Windows).
// Tidak mengimpor electron supaya bisa diuji (lihat input.test.js).

/** Tombol dan pintasan yang boleh dikirim HP. x: nama xdotool, l: kode tombol Linux (uinput), w: kode VK Windows. */
export const KEYS = {
  enter: { x: 'Return', l: [28], w: [0x0d] },
  backspace: { x: 'BackSpace', l: [14], w: [0x08] },
  tab: { x: 'Tab', l: [15], w: [0x09] },
  esc: { x: 'Escape', l: [1], w: [0x1b] },
  left: { x: 'Left', l: [105], w: [0x25] },
  right: { x: 'Right', l: [106], w: [0x27] },
  up: { x: 'Up', l: [103], w: [0x26] },
  down: { x: 'Down', l: [108], w: [0x28] },
  delete: { x: 'Delete', l: [111], w: [0x2e] },
  home: { x: 'Home', l: [102], w: [0x24] },
  end: { x: 'End', l: [107], w: [0x23] },
  copy: { x: 'ctrl+c', l: [29, 46], w: [0x11, 0x43] },
  paste: { x: 'ctrl+v', l: [29, 47], w: [0x11, 0x56] },
  undo: { x: 'ctrl+z', l: [29, 44], w: [0x11, 0x5a] },
  selectall: { x: 'ctrl+a', l: [29, 30], w: [0x11, 0x41] },
  alttab: { x: 'alt+Tab', l: [56, 15], w: [0x12, 0x09] },
};

const BUTTONS = { left: 1, middle: 2, right: 3 };
const int = (v, limit) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(-limit, Math.min(limit, n)) : 0;
};

/**
 * Periksa satu paket dari HP. Hasilnya daftar kejadian yang aman dijalankan (paling banyak 64):
 *   {t:'m', x, y}        geser penunjuk relatif (px)
 *   {t:'c', b, n}        klik tombol b (left|right|middle) n kali (1 atau 2)
 *   {t:'d'|'u', b}       tekan atau lepas tombol (untuk menyeret)
 *   {t:'s', x, y}        gulir (langkah; y positif = ke bawah)
 *   {t:'k', k}           tombol atau pintasan dari KEYS
 *   {t:'txt', s}         ketik teks (paling panjang 200, tanpa karakter kendali)
 */
export function parseInput(packet) {
  let list;
  try { list = JSON.parse(Buffer.isBuffer(packet) ? packet.toString('utf8') : String(packet)); } catch { return []; }
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const e of list.slice(0, 64)) {
    if (!e || typeof e !== 'object') continue;
    if (e.t === 'm') {
      const x = int(e.x, 2000);
      const y = int(e.y, 2000);
      if (x || y) out.push({ t: 'm', x, y });
    } else if ((e.t === 'c' || e.t === 'd' || e.t === 'u') && BUTTONS[e.b]) {
      out.push(e.t === 'c' ? { t: 'c', b: e.b, n: e.n === 2 ? 2 : 1 } : { t: e.t, b: e.b });
    } else if (e.t === 's') {
      const x = int(e.x, 20);
      const y = int(e.y, 20);
      if (x || y) out.push({ t: 's', x, y });
    } else if (e.t === 'k' && Object.hasOwn(KEYS, e.k)) {
      out.push({ t: 'k', k: e.k });
    } else if (e.t === 'txt' && typeof e.s === 'string') {
      const s = e.s.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 200);
      if (s) out.push({ t: 'txt', s });
    }
  }
  return out;
}

/** Gabungkan gerakan dan guliran yang berurutan supaya alat sistem dipanggil sesedikit mungkin. */
export function coalesce(events) {
  const out = [];
  for (const e of events) {
    const last = out.at(-1);
    if (last && (e.t === 'm' || e.t === 's') && last.t === e.t) out[out.length - 1] = { t: e.t, x: last.x + e.x, y: last.y + e.y };
    else out.push({ ...e });
  }
  return out;
}

/** Argumen xdotool untuk satu kejadian (X11). */
export function xdotoolArgs(e) {
  switch (e.t) {
    case 'm': return ['mousemove_relative', '--', String(e.x), String(e.y)];
    case 'c': return ['click', '--repeat', String(e.n), String(BUTTONS[e.b])];
    case 'd': return ['mousedown', String(BUTTONS[e.b])];
    case 'u': return ['mouseup', String(BUTTONS[e.b])];
    case 's': {
      // Tombol 4/5 = gulir atas/bawah, 6/7 = kiri/kanan
      const args = [];
      if (e.y) args.push('click', '--repeat', String(Math.abs(e.y)), e.y > 0 ? '5' : '4');
      if (e.x) args.push('click', '--repeat', String(Math.abs(e.x)), e.x > 0 ? '7' : '6');
      return args;
    }
    case 'k': return ['key', KEYS[e.k].x];
    case 'txt': return ['type', '--delay', '0', '--', e.s];
    default: return null;
  }
}

// ---------- Linux Wayland: mouse dan keyboard virtual lewat /dev/uinput ----------

/**
 * Proses python3 yang tetap hidup: membuat satu perangkat mouse+keyboard virtual lalu membaca perintah per baris dari stdin:
 * R dx dy (gerak), W vertikal horizontal (roda), B kode nilai (tombol mouse), K kode nilai (tombol keyboard).
 * Izin /dev/uinput datang dari aturan udev "uaccess" untuk pengguna yang masuk. Perangkat hilang sendiri saat stdin ditutup.
 */
export const UINPUT_SCRIPT = `
import fcntl, os, struct, sys, time
fd = os.open('/dev/uinput', os.O_WRONLY)
def io(request, value): fcntl.ioctl(fd, request, value)
io(0x40045564, 1)                      # UI_SET_EVBIT EV_KEY
io(0x40045564, 2)                      # UI_SET_EVBIT EV_REL
for key in list(range(1, 249)) + [272, 273, 274]:
    io(0x40045565, key)                # UI_SET_KEYBIT: semua tombol keyboard dan tiga tombol mouse
for rel in (0, 1, 6, 8):
    io(0x40045566, rel)                # UI_SET_RELBIT: x, y, roda horizontal, roda vertikal
os.write(fd, struct.pack('80s4HI256i', b'Olyzano Link touchpad', 3, 1, 1, 1, 0, *[0] * 256))
io(0x5501, 0)                          # UI_DEV_CREATE
time.sleep(0.5)                        # tunggu compositor mengenali perangkat baru
print('siap', flush=True)
def send(kind, code, value):
    os.write(fd, struct.pack('llHHi', 0, 0, kind, code, value))
for line in sys.stdin:
    parts = line.split()
    if not parts:
        continue
    op, a = parts[0], [int(x) for x in parts[1:]]
    if op == 'R':
        send(2, 0, a[0]); send(2, 1, a[1])
    elif op == 'W':
        if a[0]: send(2, 8, a[0])
        if a[1]: send(2, 6, a[1])
    elif op in ('B', 'K'):
        send(1, a[0], a[1])
    send(0, 0, 0)
`;

const SHIFT = 42;
const SYMBOLS = {
  '-': [12, 0], '=': [13, 0], '[': [26, 0], ']': [27, 0], ';': [39, 0], "'": [40, 0], '`': [41, 0], '\\': [43, 0], ',': [51, 0], '.': [52, 0], '/': [53, 0], ' ': [57, 0],
  _: [12, 1], '+': [13, 1], '{': [26, 1], '}': [27, 1], ':': [39, 1], '"': [40, 1], '~': [41, 1], '|': [43, 1], '<': [51, 1], '>': [52, 1], '?': [53, 1],
  '!': [2, 1], '@': [3, 1], '#': [4, 1], $: [5, 1], '%': [6, 1], '^': [7, 1], '&': [8, 1], '*': [9, 1], '(': [10, 1], ')': [11, 1],
};
const ROWS = [['1234567890', 2], ['qwertyuiop', 16], ['asdfghjkl', 30], ['zxcvbnm', 44]];

/** [kode tombol, perlu Shift] untuk satu karakter ASCII (tata letak US), atau null jika tidak bisa diketik. */
export function charKey(ch) {
  if (Object.hasOwn(SYMBOLS, ch)) return SYMBOLS[ch];
  const lower = ch.toLowerCase();
  for (const [row, first] of ROWS) {
    const i = row.indexOf(lower);
    if (i >= 0) return [first + i, lower === ch ? 0 : 1];
  }
  return null;
}

/** Baris perintah untuk proses uinput dari satu kejadian ('' jika tidak ada). Gulir: roda Linux positif = ke atas, jadi dibalik. */
export function uinputLines(e) {
  const btn = { left: 272, right: 273, middle: 274 }[e.b];
  switch (e.t) {
    case 'm': return `R ${e.x} ${e.y}`;
    case 'c': return Array.from({ length: e.n }, () => `B ${btn} 1\nB ${btn} 0`).join('\n');
    case 'd': return `B ${btn} 1`;
    case 'u': return `B ${btn} 0`;
    case 's': return `W ${-e.y} ${e.x}`;
    case 'k': return [...KEYS[e.k].l.map((c) => `K ${c} 1`), ...[...KEYS[e.k].l].reverse().map((c) => `K ${c} 0`)].join('\n');
    case 'txt': return [...e.s].map((ch) => {
      const k = charKey(ch);
      if (!k) return '';
      const [code, shift] = k;
      return [shift && `K ${SHIFT} 1`, `K ${code} 1`, `K ${code} 0`, shift && `K ${SHIFT} 0`].filter(Boolean).join('\n');
    }).filter(Boolean).join('\n');
    default: return '';
  }
}

/** Satu baris PowerShell untuk satu kejadian (Windows). Teks dikirim sebagai base64 supaya tidak bisa menyisipkan perintah. */
export function psLine(e) {
  const flags = { left: [0x02, 0x04], right: [0x08, 0x10], middle: [0x20, 0x40] }[e.b];
  switch (e.t) {
    case 'm': return `[OL]::M(${e.x},${e.y})`;
    case 'c': return `[OL]::C(${flags[0]},${flags[1]},${e.n})`;
    case 'd': return `[OL]::F(${flags[0]})`;
    case 'u': return `[OL]::F(${flags[1]})`;
    case 's': return `[OL]::W(${-e.y * 120},${e.x * 120})`;
    case 'k': return `[OL]::K(@(${KEYS[e.k].w.join(',')}))`;
    case 'txt': return `[OL]::T('${Buffer.from(e.s, 'utf8').toString('base64')}')`;
    default: return null;
  }
}

/** Kelas C# kecil untuk SendInput, dimuat sekali saat PowerShell dimulai. */
export const PS_PRELUDE = `Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class OL {
  [StructLayout(LayoutKind.Sequential)] struct MI { public int dx; public int dy; public uint data; public uint flags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KI { public ushort vk; public ushort scan; public uint flags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct U { [FieldOffset(0)] public MI mi; [FieldOffset(0)] public KI ki; }
  [StructLayout(LayoutKind.Sequential)] struct IN { public uint type; public U u; }
  [DllImport("user32.dll")] static extern uint SendInput(uint n, IN[] inputs, int size);
  static void Send(IN[] a) { SendInput((uint)a.Length, a, Marshal.SizeOf(typeof(IN))); }
  static IN Mouse(uint f, int dx, int dy, int data) { var i = new IN(); i.type = 0; i.u.mi.dx = dx; i.u.mi.dy = dy; i.u.mi.data = (uint)data; i.u.mi.flags = f; return i; }
  static IN Key(ushort vk, ushort scan, uint f) { var i = new IN(); i.type = 1; i.u.ki.vk = vk; i.u.ki.scan = scan; i.u.ki.flags = f; return i; }
  public static void M(int x, int y) { Send(new[] { Mouse(1, x, y, 0) }); }
  public static void F(uint f) { Send(new[] { Mouse(f, 0, 0, 0) }); }
  public static void C(uint down, uint up, int n) { for (int k = 0; k < n; k++) Send(new[] { Mouse(down, 0, 0, 0), Mouse(up, 0, 0, 0) }); }
  public static void W(int v, int h) { if (v != 0) Send(new[] { Mouse(0x800, 0, 0, v) }); if (h != 0) Send(new[] { Mouse(0x1000, 0, 0, h) }); }
  public static void K(int[] vks) { var a = new IN[vks.Length * 2]; for (int k = 0; k < vks.Length; k++) { a[k] = Key((ushort)vks[k], 0, 0); a[a.Length - 1 - k] = Key((ushort)vks[k], 0, 2); } Send(a); }
  public static void T(string b64) { foreach (char ch in System.Text.Encoding.UTF8.GetString(Convert.FromBase64String(b64))) Send(new[] { Key(0, ch, 4), Key(0, ch, 6) }); }
}
"@
`;

/** Alat yang dipakai di sistem ini: 'xdotool' | 'uinput' | 'powershell' | null. */
export function inputTool(platform, env) {
  if (platform === 'win32') return 'powershell';
  if (platform !== 'linux') return null;
  const wayland = env.XDG_SESSION_TYPE === 'wayland' || (!!env.WAYLAND_DISPLAY && !env.DISPLAY);
  return wayland ? 'uinput' : 'xdotool';
}

/** Pesan jika alatnya belum terpasang. */
export function missingToolMessage(tool) {
  if (tool === 'uinput') return 'Touchpad dari HP di Wayland butuh python3 dan izin menulis /dev/uinput (biasanya sudah ada untuk pengguna yang masuk).';
  if (tool === 'xdotool') return 'Touchpad dari HP butuh xdotool. Pasang: sudo apt install xdotool';
  return 'Touchpad dari HP belum didukung di sistem ini';
}

/**
 * Penjalan kejadian. X11: satu proses xdotool per kejadian, berurutan; gerakan yang datang selagi alat berjalan digabung,
 * jadi penunjuk tidak tertinggal. Wayland dan Windows: baris dikirim ke satu proses yang tetap hidup (python3 uinput, PowerShell).
 * deps: { platform, env, spawn(cmd, args, opts), onError(message) }
 */
export function createInputDriver({ platform, env, spawn, onError = () => {} }) {
  const tool = inputTool(platform, env);
  let ps = null;
  let helper = null; // Wayland: proses python3 uinput
  let pending = [];
  let busy = false;
  let reported = false;
  let missingUntil = 0; // alat tidak ada: jangan dicoba lagi selama 30 detik
  const fail = (msg) => {
    if (reported) return;
    reported = true;
    onError(msg);
  };

  function next() {
    if (busy) return;
    const e = pending.shift();
    if (!e) return;
    const args = xdotoolArgs(e);
    if (!args?.length) return next();
    busy = true;
    let child;
    try {
      child = spawn(tool, args, { stdio: 'ignore' });
    } catch {
      busy = false;
      return fail(missingToolMessage(tool));
    }
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      busy = false;
      next();
    };
    child.on('error', (err) => {
      if (err.code === 'ENOENT') { pending = []; missingUntil = Date.now() + 30_000; fail(missingToolMessage(tool)); }
      done();
    });
    child.on('close', done);
  }

  return {
    tool,
    feed(events) {
      if (!tool) return fail(missingToolMessage(null));
      if (tool === 'powershell') {
        if (!ps || ps.exitCode !== null) {
          ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '-'], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
          ps.on('error', () => fail('PowerShell tidak bisa dijalankan'));
          ps.stdin.on('error', () => {});
          ps.stdin.write(PS_PRELUDE);
        }
        const lines = coalesce(events).map(psLine).filter(Boolean);
        if (lines.length) ps.stdin.write(`${lines.join('\n')}\n`);
        return;
      }
      if (tool === 'uinput') {
        if (Date.now() < missingUntil) return;
        if (!helper || helper.exitCode !== null) {
          const h = spawn('python3', ['-I', '-u', '-c', UINPUT_SCRIPT], { stdio: ['pipe', 'ignore', 'ignore'] });
          helper = h;
          const dead = () => {
            if (helper === h) helper = null;
            missingUntil = Date.now() + 30_000; // gagal (tanpa python3 atau izin): jangan dicoba tiap gerakan
            fail(missingToolMessage('uinput'));
          };
          h.on('error', dead);
          h.on('exit', (code) => code && dead());
          h.stdin.on('error', () => {});
        }
        const lines = coalesce(events).map(uinputLines).filter(Boolean);
        if (lines.length) helper.stdin.write(`${lines.join('\n')}\n`);
        return;
      }
      if (Date.now() < missingUntil) return;
      pending = coalesce([...pending, ...events]);
      next();
    },
    close() {
      pending = [];
      if (ps && ps.exitCode === null) ps.stdin.end();
      ps = null;
      if (helper && helper.exitCode === null) helper.stdin.end();
      helper = null;
    },
  };
}
