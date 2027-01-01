// Perapi log dan JSON, dan teks polos dari terminal.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pretty } from '../../shared/pretty.js';
import { createVt } from '../../shared/vt.js';

test('log JSON jadi satu baris yang terbaca', () => {
  assert.equal(pretty('{"level":30,"msg":"siap","port":3000}'), 'INFO  siap\n   port: 3000');
  assert.equal(pretty('web-1 | {"level":"error","message":"gagal","err":{"code":"E1"}}'), 'web-1 |  ERROR  gagal\n   err:\n      code: E1');
});

test('JSON biasa jadi pohon, teks lain tetap', () => {
  assert.equal(pretty('{\n "a": [1, {"b": "x"}]\n}'), 'a:\n   1. 1\n   2.\n      b: x');
  for (const plain of ['total 12', 'a [1] b', 'fungsi() { return }', '{rusak', '[]', '']) assert.equal(pretty(plain), plain);
  assert.equal(pretty('\x1b[31mmerah\x1b[0m\r\nlagi'), 'merah\nlagi');
});

test('baris terminal yang terlipat disambung lagi', () => {
  const vt = createVt(10, 5);
  vt.write('{"msg":"panjang sekali"}\r\nok');
  assert.equal(vt.text(), '{"msg":"panjang sekali"}\nok');
});
