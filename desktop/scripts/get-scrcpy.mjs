// Unduh scrcpy resmi (Genymobile) ke vendor/ dan cek SHA256 yang dipatok.
// Pakai: node scripts/get-scrcpy.mjs [linux|win]
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const VERSION = 'v5.1';
const BUILDS = {
  linux: ['scrcpy-linux-x86_64-v5.1.tar.gz', '2baf9aa7ce484f23fea9acde48dc9d339a271c04ba36df301a6741ffa96e769e'],
  win: ['scrcpy-win64-v5.1.zip', 'c605b06a5875f54dcceecc499dcee0eca0e3102ecfacf738660c12dbcbdc78d4'],
};

const os = process.argv[2] ?? (process.platform === 'win32' ? 'win' : 'linux');
const [file, sha256] = BUILDS[os];
const res = await fetch(`https://github.com/Genymobile/scrcpy/releases/download/${VERSION}/${file}`);
if (!res.ok) throw new Error(`Unduhan gagal: HTTP ${res.status}`);
const data = Buffer.from(await res.arrayBuffer());
const actual = createHash('sha256').update(data).digest('hex');
if (actual !== sha256) throw new Error(`SHA256 tidak cocok: ${actual}`);

const dir = fileURLToPath(new URL(`../vendor/scrcpy-${os}/`, import.meta.url));
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
writeFileSync(dir + file, data);
execFileSync('tar', ['-xf', file, '--strip-components=1'], { cwd: dir });
rmSync(dir + file);
console.log(`scrcpy ${VERSION} siap di ${dir}`);
