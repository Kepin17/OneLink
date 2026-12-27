// Apakah laptop sedang dipakai? Dibutuhkan kunci otomatis, supaya laptop tidak terkunci saat HP putus padahal masih dipakai.
// powerMonitor.getSystemIdleTime() selalu 0 di KDE Wayland, jadi KWin ditanya langsung lewat ext_idle_notifier_v1 dengan python3.
// Pesan Wayland disusun sendiri karena tidak ada modul Python bawaan untuk itu. X11 memakai powerMonitor.
import { spawn } from 'node:child_process';

export const QUIET = 20; // detik tanpa ketikan dan gerakan sebelum dianggap ditinggal; harus kurang dari awayMs kunci otomatis

/** Mencetak 0 saat laptop dipakai dan 1 setelah didiamkan `QUIET` detik. Versi 2 tidak terpengaruh video yang sedang diputar. */
export const SCRIPT = `
import os, socket, struct, sys
p = struct.pack
def msg(target, code, body=b""): return p("<II", target, (8 + len(body)) << 16 | code) + body
def text(s):
    raw = s.encode() + b"\\0"
    return p("<I", len(raw)) + raw + b"\\0" * (-len(raw) % 4)
link = socket.socket(socket.AF_UNIX)
link.connect(os.path.join(os.environ["XDG_RUNTIME_DIR"], os.environ.get("WAYLAND_DISPLAY", "wayland-0")))
link.sendall(msg(1, 1, p("<I", 2)) + msg(1, 0, p("<I", 3)))
data, found = b"", {}
while chunk := link.recv(4096):
    data += chunk
    while len(data) >= 8 and len(data) >= (size := struct.unpack_from("<I", data, 4)[0] >> 16) >= 8:
        target, head = struct.unpack_from("<II", data)
        code, body, data = head & 0xFFFF, data[8:size], data[size:]
        if target == 1 and code == 0: sys.exit("Wayland menolak")
        if target == 2 and code == 0:
            n = struct.unpack_from("<I", body, 4)[0]
            found.setdefault(body[8:7 + n].decode(), struct.unpack_from("<I", body)[0:1] + struct.unpack_from("<I", body, len(body) - 4))
        elif target == 3:
            v = min(2, found["ext_idle_notifier_v1"][1])
            bind = lambda name, new, ver: msg(2, 0, p("<I", found[name][0]) + text(name) + p("<II", ver, new))
            link.sendall(bind("wl_seat", 4, 1) + bind("ext_idle_notifier_v1", 5, v) + msg(5, v, p("<III", 6, int(sys.argv[1]) * 1000, 4)))
            print(0, flush=True)
        elif target == 6:
            print(int(code == 0), flush=True)
`;

/** Penjaga yang hanya hidup selama HP hilang. busy(): true dipakai, false didiamkan atau tidak diketahui. */
export function idleWatch(systemIdle, env = process.env) {
  let child = null;
  let used = null;
  return {
    start() {
      if (child || !env.WAYLAND_DISPLAY) return;
      const c = child = spawn('python3', ['-I', '-u', '-c', SCRIPT, String(QUIET)], { env, stdio: ['ignore', 'pipe', 'ignore'] });
      c.stdout.on('data', (d) => { used = String(d).trim().endsWith('0'); });
      c.on('error', () => { used = null; });
      c.on('exit', () => { if (child === c) used = null; });
    },
    stop() { child?.kill(); child = null; used = null; },
    busy: () => (env.WAYLAND_DISPLAY ? used === true : systemIdle() < QUIET),
  };
}
