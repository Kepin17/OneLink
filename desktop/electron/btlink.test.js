import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { BRIDGE } from './btlink.js';

// socketpair menggantikan RFCOMM: permintaan HTTP dari HP harus sampai ke server lokal dan jawabannya kembali utuh
test('jembatan Bluetooth meneruskan satu permintaan HTTP dan jawabannya', { skip: process.platform !== 'linux' }, async () => {
  const server = http.createServer((req, res) => {
    let n = 0;
    req.on('data', (c) => { n += c.length; });
    req.on('end', () => res.writeHead(200, { connection: 'close' }).end(`${req.url} ${n} ${'x'.repeat(200_000)}`));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const py = `${BRIDGE}
import sys
phone, laptop = socket.socketpair()
threading.Thread(target=bridge, args=(laptop, int(sys.argv[1])), daemon=True).start()
phone.sendall(b'POST /lan/x HTTP/1.1\\r\\nHost: x\\r\\nContent-Length: 300000\\r\\nConnection: close\\r\\n\\r\\n' + b'a' * 300000)
out = b''
while True:
    d = phone.recv(65536)
    if not d: break
    out += d
body = out.split(b'\\r\\n\\r\\n', 1)[1]
print(body.count(b'x' * 1000), b'/lan/x 300000' in body)
`;
  const child = spawn('python3', ['-I', '-c', py, String(server.address().port)], { timeout: 10_000 });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  await new Promise((r) => child.on('close', r));
  server.close();
  assert.equal(out.trim(), '200 True');
});
