import test from 'node:test';
import assert from 'node:assert/strict';
import { formatSize } from '../../shared/size.js';
import { formatSize as dariLaptop } from './search.js';
import { PANELS } from '../../shared/tools.js';

test('ukuran ditulis dengan 1 KB = 1024 byte, seperti df -h dan free -h', () => {
  assert.equal(formatSize(8_000_000 * 1024), '7,6 GB'); // RAM 8000000 kB: dulu 8,2 GB di HP, 7,6 GB di laptop
  assert.equal(formatSize(0), '0 B');
  assert.equal(formatSize(1023), '1023 B');
  assert.equal(formatSize(1024), '1,0 KB');
  assert.equal(formatSize(1024 ** 2 - 1), '1,0 MB');
  assert.equal(formatSize(3 * 1024 ** 4), '3,0 TB');
  assert.equal(formatSize(undefined), '');
  assert.equal(dariLaptop, formatSize);
});

test('disk dan sampah memakai tulisan yang sama, termasuk angka desimal dari Docker', () => {
  const view = PANELS.cleanup.view('disk\t/\t81000000\t9800000\t88%\ndocker\tImages\t1.2GB (50%)\n', {});
  const rows = view.sections.flatMap((s) => s.rows);
  assert.equal(rows.find((r) => r.title === 'Disk /').hint, 'Sisa 9,3 GB dari 77,2 GB');
  assert.equal(rows.find((r) => r.title === 'Image Docker tak terpakai').badge, '1,1 GB'); // 1,2 miliar byte
});
