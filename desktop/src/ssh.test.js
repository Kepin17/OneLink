// Aturan bersama SSH, penerjemah terminal, dan bagian ssh.js yang tidak butuh server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { address, checkProfile, joinPath, parentPath, sortEntries, validName } from '../../shared/ssh.js';
import { createVt, ctrl, keyBytes } from '../../shared/vt.js';
import { createSsh } from '../electron/ssh.js';
import { detect, siteConfig, withSite, withCert, routeLines, autoInfo } from '../../shared/web.js';
import { fromBase64, gitHead } from '../../shared/shell.js';
import { canEdit } from '../../shared/ssh.js';

const ok = { host: 'contoh.my.id', port: '2222', user: 'olyzano', auth: 'key', keyPath: '/k' };
const text = (vt) => vt.lines().map((l) => l.map((s) => s.text).join('').trimEnd());

test('isian server diperiksa', () => {
  assert.equal(checkProfile(ok), null);
  for (const bad of [{ host: '' }, { host: 'a b' }, { host: '-oProxyCommand=x' }, { port: '0' }, { port: '65536' }, { port: '2a' }, { user: '' }, { user: 'a@b' }, { keyPath: '' }]) assert.ok(checkProfile({ ...ok, ...bad }), JSON.stringify(bad));
  assert.equal(checkProfile({ ...ok, auth: 'password', keyPath: '' }), null);
  assert.equal(address(ok), 'olyzano@contoh.my.id:2222');
  assert.equal(address({ ...ok, port: 22 }), 'olyzano@contoh.my.id');
});

test('jalur, nama, dan urutan file', () => {
  assert.equal(joinPath('/', 'a'), '/a');
  assert.equal(joinPath('/home/x', 'a'), '/home/x/a');
  assert.equal(parentPath('/home/x'), '/home');
  assert.equal(parentPath('/home'), '/');
  for (const bad of ['', '.', '..', 'a/b']) assert.equal(validName(bad), false, bad);
  assert.deepEqual(sortEntries([{ name: 'b', dir: false }, { name: 'z', dir: true }, { name: 'a10', dir: false }, { name: 'a2', dir: false }]).map((f) => f.name), ['z', 'a2', 'a10', 'b']);
});

test('terminal: baris, warna, kursor, dan urutan yang terpotong', () => {
  const vt = createVt(20, 4);
  vt.write('satu\r\n\x1b[1;3');
  vt.write('2mdua\x1b[0m tiga');
  assert.deepEqual(text(vt), ['satu', 'dua tiga']);
  const [dua] = vt.lines()[1];
  assert.equal(dua.bold, true);
  assert.equal(dua.fg, '#8CCF7E');
  vt.write('\r\x1b[KX');
  assert.equal(text(vt)[1], 'X');
  vt.write('\x1b[2J\x1b[Hbersih');
  assert.deepEqual(text(vt).filter(Boolean), ['bersih']);
});

test('terminal: riwayat, layar kedua, ubah ukuran, dan balasan posisi', () => {
  const replies = [];
  const vt = createVt(10, 3, { reply: (s) => replies.push(s) });
  vt.write('1\r\n2\r\n3\r\n4\r\n5');
  assert.deepEqual(text(vt), ['1', '2', '3', '4', '5']);
  vt.write('\x1b[?1049h\x1b[Hnano\x1b[?1049l');
  assert.deepEqual(text(vt), ['1', '2', '3', '4', '5']);
  vt.resize(12, 2);
  vt.write('\r\n6\x1b[6n');
  assert.deepEqual(text(vt), ['1', '2', '3', '4', '5', '6']);
  assert.deepEqual(replies, ['\x1b[2;2R']);
});

test('tombol khusus', () => {
  assert.equal(keyBytes('up'), '\x1b[A');
  assert.equal(keyBytes('up', true), '\x1bOA');
  assert.equal(keyBytes('enter'), '\r');
  assert.equal(ctrl('c'), '\x03');
});

test('server disimpan, identitas server ditanyakan dulu, dan kata sandi hanya tersimpan terenkripsi', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ssh-'));
  const file = path.join(dir, 'ssh.json');
  const hostKey = Buffer.from('kunci-server');
  // Klien tiruan: cukup untuk alur identitas server dan kata sandi
  class Client {
    handlers = {};
    on(name, fn) { this.handlers[name] = fn; return this; }
    once(name, fn) { return this.on(name, fn); }
    connect(config) {
      queueMicrotask(() => {
        if (!config.hostVerifier(hostKey)) return this.handlers.error(new Error('Host denied'));
        if (config.password !== 'sandi-benar') return this.handlers.error(Object.assign(new Error('auth'), { level: 'client-authentication' }));
        return this.handlers.ready();
      });
    }
    end() {}
  }
  const flip = (t) => [...t].reverse().join('');
  const make = (vault) => createSsh({ file, loadSsh: async () => ({ Client, utils: {} }), ...vault });
  const ssh = make({ seal: (t) => flip(t), unseal: (t) => flip(t) });
  try {
    const { id, profiles } = await ssh({ op: 'save', profile: { host: 'x.my.id', port: '2200', user: 'a', auth: 'password' } });
    assert.equal(profiles[0].name, 'x.my.id');
    assert.deepEqual(await ssh({ op: 'connect', id }), { need: 'password' });
    const first = await ssh({ op: 'connect', id, password: 'sandi-benar' });
    assert.equal(first.hostKey.changed, false);
    assert.deepEqual(await ssh({ op: 'connect', id, password: 'salah', trust: first.hostKey.fingerprint }), { need: 'password', wrong: true });
    assert.ok((await ssh({ op: 'connect', id, password: 'sandi-benar', trust: first.hostKey.fingerprint })).session);
    assert.ok((await ssh({ op: 'connect', id })).session); // identitas dipercaya dan kata sandi diingat
    assert.ok(!readFileSync(file, 'utf8').includes('sandi-benar'));
    assert.deepEqual(await make({})({ op: 'connect', id }), { need: 'password' }); // tanpa enkripsi sistem, tidak dipakai
    writeFileSync(file, readFileSync(file, 'utf8').replace(first.hostKey.fingerprint, 'SHA256:lain'));
    assert.equal((await ssh({ op: 'connect', id })).hostKey.changed, true);
    assert.deepEqual((await ssh({ op: 'remove', id })).profiles, []);
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).secrets, {});
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('deteksi teknologi project', () => {
  assert.equal(detect(['package.json', 'package-lock.json'], { dependencies: { next: '15' }, scripts: { build: 'next build', start: 'next start' } }).tech, 'Next.js');
  const vite = detect(['package.json', 'pnpm-lock.yaml'], { dependencies: { react: '19' }, devDependencies: { vite: '6' }, scripts: { build: 'vite build' } });
  assert.deepEqual([vite.tech, vite.method, vite.install, vite.build], ['React', 'files', 'pnpm install --frozen-lockfile', 'pnpm run build']);
  assert.equal(detect(['Dockerfile', 'package.json'], {}).method, 'docker');
  assert.equal(detect(['compose.yml', 'Dockerfile'], {}).method, 'compose');
  assert.equal(detect(['composer.json', 'artisan'], null).tech, 'Laravel');
  assert.equal(detect(['go.mod'], null).build, 'go build -o app .');
  assert.equal(detect(['index.html'], null).method, 'files');
});

test('file situs Nginx: jalur, SSL, dan suntingan di luar penanda', () => {
  const site = { type: 'proxy', domains: ['app.contoh.com'], target: '127.0.0.1:3000', spa: false, paths: [] };
  const first = siteConfig(site);
  const edited = first.replace('server_name app.contoh.com;', 'server_name app.contoh.com;\n    client_max_body_size 20m;');
  const next = withSite(edited, { ...site, paths: routeLines('/api = 4000\n/ws/ ke 10.0.0.2:9000') });
  assert.match(next, /client_max_body_size 20m;/);
  assert.match(next, /location \^~ \/api\/ \{\n        proxy_pass http:\/\/127\.0\.0\.1:4000\/;/);
  assert.match(next, /location \^~ \/ws\/ \{\n        proxy_pass http:\/\/10\.0\.0\.2:9000\/;/);
  const secure = withCert(next, '/etc/nginx/ssl/app.contoh.com', site.domains);
  assert.match(secure, /listen 443 ssl;/);
  assert.match(secure, /return 301 https:/);
  assert.match(secure, /client_max_body_size 20m;/);
  assert.equal(withCert(secure, '/tmp/baru', site.domains).match(/ssl_certificate \/tmp\/baru\.crt;/g).length, 1);
  assert.throws(() => routeLines('/api'), /belum benar/);
  assert.throws(() => routeLines('api = 4000'), /diawali/);
  assert.throws(() => routeLines('/a = 4000\n/a = 5000'), /dua kali/);
  assert.throws(() => routeLines('/a;x = 4000'), /diawali/);
});

test('cek otomatis: aturan sebelum build sendiri', () => {
  const app = { dir: '/var/www/a', id: 'abc' };
  const saved = { method: 'pm2', name: 'a', install: 'npm ci', build: 'npm run build', start: 'npm start', port: '' };
  const action = (cfg, deployed) => autoInfo(app, cfg, { auto: '', status: '', token: '', dockerOk: true, deployed }).actions[0];
  assert.throws(() => action(null, false).run({ mode: 'deploy', every: '5' }), /halaman Deploy/);
  assert.throws(() => action(saved, false).run({ mode: 'deploy', every: '5' }), /Deploy sekali/);
  assert.throws(() => action({ ...saved, build: 'npx prisma migrate deploy' }, true).run({ mode: 'deploy', every: '5' }), /migrasi/);
  assert.ok(action(saved, true).run({ mode: 'deploy', every: '5' }).script.includes('crontab'));
  assert.ok(action(null, false).run({ mode: 'notify', every: '60' }).script.includes('0 * * * *'));
});

test('kabar git, file yang bisa diedit, dan isi base64', () => {
  assert.equal(gitHead('main...origin/main [ahead 1, behind 2]'), 'main, tertinggal 2 commit dari origin/main, 1 commit belum di-push');
  assert.equal(gitHead('main'), 'main, belum terhubung ke remote');
  assert.equal(canEdit({ name: 'a.sql.gz', size: 10 }), false);
  assert.equal(canEdit({ name: '.env', size: 10 }), true);
  assert.equal(canEdit({ name: 'besar.log', size: 10_000_000 }), false);
  const text = 'server { # halo é 🚀 }\n';
  assert.equal(fromBase64(Buffer.from(text).toString('base64')), text);
});
