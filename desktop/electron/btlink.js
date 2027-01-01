// Jalur data Bluetooth untuk mode Tanpa debug: salin tempel, notifikasi, SMS dan lainnya tetap jalan tanpa WiFi.
// HP membuka sambungan RFCOMM, lalu isinya diteruskan apa adanya ke server WiFi (lan.js) di 127.0.0.1.
// Jadi tidak ada protokol baru: token, HMAC dan enkripsi AES-GCM tetap yang di lan.js.
// Dua layanan, karena satu saluran RFCOMM hanya memuat satu sambungan: satu untuk menunggu perintah, satu untuk mengirim.
// Hanya perangkat yang sudah dipasangkan (bonded) di Bluetooth laptop yang bisa tersambung (RequireAuthentication).
// Linux saja: BlueZ lewat python3 dengan modul dbus dan gi, bawaan Ubuntu dan turunannya.
import { spawn } from 'node:child_process';

/** Sama dengan UUID_POLL dan UUID_SEND di BtLink.kt. */
export const UUIDS = ['6f6e654c-696e-6b00-8001-00805f9b34fb', '6f6e654c-696e-6b00-8002-00805f9b34fb'];

/** Salin dua arah sampai salah satu sisi menutup. Dipisah supaya bisa diuji tanpa Bluetooth. */
export const BRIDGE = `
import socket, threading
def pump(a, b):
    try:
        while True:
            data = a.recv(65536)
            if not data: break
            b.sendall(data)
    except OSError:
        pass
    for s in (a, b):
        try: s.shutdown(socket.SHUT_RDWR)
        except OSError: pass
def bridge(remote, port):
    try:
        local = socket.create_connection(('127.0.0.1', port), 5)
    except OSError:
        remote.close()
        return
    local.settimeout(None)
    t = threading.Thread(target=pump, args=(local, remote), daemon=True)
    t.start()
    pump(remote, local)
    t.join()
    remote.close()
    local.close()
`;

const SERVICE = `${BRIDGE}
import sys, dbus, dbus.service, dbus.mainloop.glib
from gi.repository import GLib
port = int(sys.argv[1])
dbus.mainloop.glib.DBusGMainLoop(set_as_default=True)
bus = dbus.SystemBus()
loop = GLib.MainLoop()
class Profile(dbus.service.Object):
    @dbus.service.method('org.bluez.Profile1', in_signature='oha{sv}', out_signature='')
    def NewConnection(self, device, fd, props):
        s = socket.socket(fileno=fd.take())
        s.setblocking(True)
        threading.Thread(target=bridge, args=(s, port), daemon=True).start()
    @dbus.service.method('org.bluez.Profile1', in_signature='o', out_signature='')
    def RequestDisconnection(self, device): pass
    @dbus.service.method('org.bluez.Profile1', in_signature='', out_signature='')
    def Release(self): loop.quit()
manager = dbus.Interface(bus.get_object('org.bluez', '/org/bluez'), 'org.bluez.ProfileManager1')
keep = []
for i, uuid in enumerate(sys.argv[2:]):
    path = '/com/onelink/bt%d' % i
    keep.append(Profile(bus, path))
    manager.RegisterProfile(path, uuid, {'Name': 'Olyzano Link', 'Role': 'server', 'Channel': dbus.UInt16(21 + i),
        'RequireAuthentication': True, 'RequireAuthorization': False, 'AutoConnect': False})
print('ready', flush=True)
bus.watch_name_owner('org.bluez', lambda owner: None if owner else loop.quit())  # bluetoothd mati: keluar, nanti dicoba lagi
GLib.io_add_watch(0, GLib.IO_HUP | GLib.IO_IN, lambda *a: loop.quit())           # Olyzano Link ditutup
loop.run()
`;

/** Nyalakan jalur Bluetooth ke server WiFi di `port`. Mengembalikan fungsi untuk mematikannya. */
export function startBtLink(port) {
  if (process.platform !== 'linux') return () => {};
  let child = null;
  let timer = null;
  let stopped = false;
  let wait = 30_000;
  const start = () => {
    let err = '';
    child = spawn('python3', ['-I', '-u', '-c', SERVICE, String(port), ...UUIDS], { stdio: ['pipe', 'pipe', 'pipe'] });
    child.stdin.on('error', () => {});
    child.stdout.on('data', () => { wait = 30_000; });
    child.stderr.on('data', (d) => { err = (err + d).slice(-300); });
    child.on('error', () => {}); // tanpa python3: jalur Bluetooth tidak ada, WiFi tetap jalan
    child.on('close', () => {
      if (stopped) return;
      if (err) console.error('Jalur Bluetooth:', err.trim().split('\n').pop());
      timer = setTimeout(start, wait); // Bluetooth bisa menyala belakangan
      timer.unref();
      wait = Math.min(wait * 2, 600_000);
    });
  };
  start();
  return () => { stopped = true; clearTimeout(timer); child?.kill(); };
}
