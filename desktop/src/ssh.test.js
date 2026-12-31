// Aturan bersama SSH, penerjemah terminal, dan bagian ssh.js yang tidak butuh server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { address, checkProfile, joinPath, parentPath, sortEntries, validName } from '../../shared/ssh.js';
import { createVt, ctrl, keyBytes } from '../../shared/vt.js';
import { createSsh } from '../electron/ssh.js';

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
