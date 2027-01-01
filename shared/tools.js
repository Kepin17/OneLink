// Fitur server di atas SSH: beranda server, pengguna, pengaturan SSH, firewall UFW, Git, dan backup.
// Semuanya berupa skrip bash yang disusun di sini, jadi laptop dan HP memakai logika yang sama dan cukup menjalankan 'exec'.
// Isian pengguna selalu diperiksa dan dikutip (q) sebelum masuk skrip. Skrip dikirim lewat stdin, jadi rahasia tidak tampil di daftar proses.

import { NODE_PATH, addKey, fromBase64, gitHead, must, oneLine, path, port, q, rows, withToken } from './shell.js';
import { nginx, services, deploy, AUTO_LOAD, autoInfo } from './web.js';
import { database } from './db.js';
import { cleanup, cron, cronSet, cronText, security } from './ops.js';
import { setup } from './setup.js';

export { q };
export { gitHead };
const END = 'OL_SELESAI_SKRIP';

/**
 * Bungkus skrip untuk dijalankan sebagai pengguna login, atau root lewat sudo.
 * Keluaran @@SUDO berarti kata sandi sudo diperlukan atau salah.
 */
export function wrap(script, { root = false, sudo = '' } = {}) {
  if (script.split('\n').includes(END)) throw new Error('Isian tidak bisa dipakai');
  const body = `set -eo pipefail\nexport LC_ALL=C.UTF-8\n${script}\n`;
  if (!root) return `OL_HOME="$HOME"\nOL_USER="$(id -un)"\nOL_CLIENT="\${SSH_CONNECTION%% *}"\n${body}`;
  const block = `<<'${END}'\n${body}${END}\n`;
  const vars = 'OL_HOME="$HOME" OL_USER="$(id -un)" OL_CLIENT="${SSH_CONNECTION%% *}"';
  return `if [ "$(id -u)" = 0 ]; then
env ${vars} bash -s ${block}elif sudo -n true 2>/dev/null; then
sudo -n env ${vars} bash -s ${block}elif [ -z ${q(sudo)} ]; then
echo @@SUDO; exit 97
elif ! printf '%s\\n' ${q(sudo)} | sudo -k -S -p '' true >/dev/null 2>&1; then
echo @@SUDO-SALAH; exit 97
else
{ printf '%s\\n' ${q(sudo)}; cat ${block}} | sudo -k -S -p '' env ${vars} bash -s
fi
`;
}

/** Jalankan skrip di sesi yang terbuka. Hasil: {text} atau {needSudo, wrong}. Galat skrip dilempar dengan baris terakhirnya. */
export async function runScript(ssh, session, script, { root, sudo, timeout } = {}) {
  const r = await ssh({ op: 'exec', session, command: 'bash -s', input: wrap(script, { root, sudo }), timeout });
  if (r.code === 97 && r.text.includes('@@SUDO')) return { needSudo: true, wrong: r.text.includes('@@SUDO-SALAH') };
  if (r.code !== 0) throw new Error(r.text.trim().split('\n').filter((l) => !l.startsWith('@')).slice(-4).join('\n') || `Perintah gagal (kode ${r.code})`);
  return { text: r.text };
}

const USER = /^[a-z_][a-z0-9_-]{0,31}$/;
const DBNAME = /^[A-Za-z0-9_$-]{1,63}$/;

// ---------- Beranda server ----------

/** Apa saja yang ada di VPS ini. Hanya membaca, tanpa sudo. */
export const PROBE = `
. /etc/os-release 2>/dev/null || true
printf 'os\\t%s\\n' "\${PRETTY_NAME:-$(uname -sr)}"
printf 'me\\t%s\\t%s\\n' "$(id -un)" "$(id -u)"
printf 'host\\t%s\\n' "$(hostname)"
${NODE_PATH}
for c in mysql psql mongodump redis-cli sqlite3 docker git ufw sshd nginx apache2 node pm2; do
  if command -v $c >/dev/null 2>&1 || [ -x /usr/sbin/$c ]; then printf 'has\\t%s\\n' $c; fi
done
if command -v git >/dev/null 2>&1; then
  printf 'repos\\t%s\\n' "$(find "$HOME" /var/www /srv /opt -maxdepth 4 -type d -name .git 2>/dev/null | sort -u | wc -l)"
fi
printf 'updates\\t%s\\n' "$(cat "$HOME"/.onelink/auto/*.status /var/lib/onelink-auto/*.status 2>/dev/null | grep -cE '^(baru|tahan|gagal)' || true)"
`;

export function parseProbe(text) {
  const [me = 'user', uid = '1000'] = rows(text, 'me')[0] ?? [];
  return { os: rows(text, 'os')[0]?.[0] ?? 'Linux', host: rows(text, 'host')[0]?.[0] ?? '', user: me, root: uid === '0', has: new Set(rows(text, 'has').map((r) => r[0])), repos: Number(rows(text, 'repos')[0]?.[0]) || 0, updates: Number(rows(text, 'updates')[0]?.[0]) || 0 };
}

const ENGINES = { mysql: 'MySQL', psql: 'PostgreSQL', mongodump: 'MongoDB', 'redis-cli': 'Redis', sqlite3: 'SQLite', docker: 'Docker' };

/** Kotak di beranda server: hanya yang memang bisa dipakai di VPS ini. */
export function tiles(info) {
  const found = Object.entries(ENGINES).filter(([c]) => info.has.has(c)).map(([, n]) => n);
  return [
    ['terminal', 'terminal', 'Terminal', 'Ketik perintah sendiri'],
    ['files', 'folder', 'File Manager', 'Lihat, edit, unggah, unduh'],
    ['stats', 'chart', 'Pantau', 'CPU, RAM, dan disk'],
    ['security', 'alert', 'Keamanan dan Log', 'Peringatan, log, notifikasi'],
    ['git', 'node', 'pm2', 'docker'].some((c) => info.has.has(c)) && ['deploy', 'bolt', 'Deploy', 'Tarik, build, jalankan'],
    ['nginx', 'wifi', 'Domain dan SSL', info.has.has('nginx') ? 'Nginx' : 'Pasang Nginx'],
    ['services', 'settings', 'Layanan', 'PM2, Docker, sistem'],
    ['ports', 'link', 'Port', 'Port terpakai dan aplikasinya'],
    ['database', 'list', 'Database', 'Masuk, lihat, query'],
    ['backup', 'archive', 'Backup', found.length ? found.join(', ') : 'Folder dan repo'],
    info.has.has('git') && ['git', 'cloud', 'Git', info.updates ? `${info.updates} repo perlu dilihat` : info.repos ? `${info.repos} repo ditemukan` : 'Clone dari GitHub'],
    ['cron', 'clock', 'Jadwal', 'Perintah berkala (cron)'],
    ['users', 'user', 'Pengguna', 'Tambah user dan kunci SSH'],
    info.has.has('sshd') && ['sshd', 'lock', 'Pengaturan SSH', 'Port dan cara masuk'],
    info.has.has('ufw') && ['ufw', 'power', 'Firewall', 'UFW'],
    ['cleanup', 'trash', 'Disk dan Sampah', 'Analisa dan bersihkan'],
    ['setup', 'spark', 'Siapkan server', 'Untuk server baru'],
  ].filter(Boolean);
}

// ---------- Perubahan yang bisa mengunci diri sendiri ----------

/**
 * Terapkan lalu pasang penjaga: kalau dalam 90 detik tidak ada konfirmasi dari sambungan baru, perubahan dibatalkan sendiri.
 * `apply` dan `revert` adalah potongan bash.
 */
export function guarded(apply, revert) {
  return `B=/var/lib/onelink; mkdir -p "$B"; chmod 700 "$B"
if [ -f "$B/guard.pid" ] && kill -0 "$(cat "$B/guard.pid")" 2>/dev/null; then echo "Masih ada perubahan yang menunggu konfirmasi. Tunggu 90 detik."; exit 1; fi
rm -f "$B/confirmed"
cat > "$B/revert.sh" <<'OL_BATAL'
#!/usr/bin/env bash
sleep "\${1:-90}"
[ -f /var/lib/onelink/confirmed ] && exit 0
${revert}
rm -f /var/lib/onelink/guard.pid
OL_BATAL
${apply}
setsid nohup bash "$B/revert.sh" 90 >/dev/null 2>&1 </dev/null &
echo $! > "$B/guard.pid"`;
}

export const CONFIRM = `touch /var/lib/onelink/confirmed
[ -f /var/lib/onelink/guard.pid ] && kill -- -"$(cat /var/lib/onelink/guard.pid)" 2>/dev/null || true
rm -f /var/lib/onelink/guard.pid /var/lib/onelink/revert.sh`;

const RELOAD_SSHD = `if [ -d /run/systemd/system ]; then
  if systemctl is-active -q ssh.socket; then systemctl daemon-reload; systemctl restart ssh.socket; fi
  systemctl reload ssh 2>/dev/null || systemctl reload sshd 2>/dev/null || true
else
  kill -HUP "$(cat /run/sshd.pid)"
fi`;

// ---------- Pengguna ----------

const setPassword = (user, password) => {
  must(password?.length >= 8 && oneLine(password), 'Kata sandi minimal 8 huruf.');
  return `printf '%s\\n' ${q(`${user}:${password}`)} | chpasswd`;
};
const SUDO_GROUP = 'S=sudo; getent group sudo >/dev/null || S=wheel';

const users = {
  title: 'Pengguna',
  root: false,
  load: () => `getent passwd | awk -F: '($3>=1000 && $3<65000) || $1=="root" {print "user\\t"$1"\\t"$3"\\t"$6"\\t"$7}'
${SUDO_GROUP}; printf 'sudo\\t%s\\n' "$(getent group $S | cut -d: -f4)"`,
  view(text, { info }) {
    const admins = (rows(text, 'sudo')[0]?.[0] ?? '').split(',');
    return {
      sections: [{
        rows: rows(text, 'user').map(([name, , home, shell]) => {
          const sudo = name === 'root' || admins.includes(name);
          const mine = name === info.user;
          return {
            key: name, icon: 'user', title: name, hint: `${home}${/nologin|false$/.test(shell) ? ', tidak bisa login' : ''}`, badge: mine ? 'kamu' : sudo ? 'sudo' : '',
            actions: [
              { label: 'Pasang kunci SSH', fields: [{ key: 'key', label: 'Kunci publik', type: 'area', placeholder: 'ssh-ed25519 AAAA...' }], run: (v) => ({ root: true, script: addKey(name, v.key), done: 'Kunci terpasang' }) },
              { label: 'Ganti kata sandi', fields: [{ key: 'password', label: 'Kata sandi baru', type: 'password' }], run: (v) => ({ root: true, script: setPassword(name, v.password), done: 'Kata sandi diganti' }) },
              name !== 'root' && !mine && {
                label: sudo ? 'Cabut sudo' : 'Jadikan sudo', confirm: sudo ? `${name} tidak bisa lagi menjalankan perintah sebagai root.` : `${name} bisa menjalankan perintah apa pun sebagai root.`,
                run: () => ({ root: true, script: `${SUDO_GROUP}; ${sudo ? `gpasswd -d ${q(name)} $S` : `usermod -aG $S ${q(name)}`}`, done: 'Hak sudo diubah' }),
              },
              name !== 'root' && !mine && { label: 'Hapus user', kind: 'danger', confirm: `User ${name} beserta folder ${home} dihapus dari server. Tidak bisa dibatalkan.`, run: () => ({ root: true, script: `userdel -r ${q(name)} 2>&1`, done: 'User dihapus' }) },
            ].filter(Boolean),
          };
        }),
        actions: [{
          label: 'Tambah user', kind: 'primary',
          fields: [{ key: 'name', label: 'Nama user' }, { key: 'password', label: 'Kata sandi', type: 'password' }, { key: 'sudo', label: 'Boleh sudo', type: 'switch' }, { key: 'key', label: 'Kunci publik SSH (boleh kosong)', type: 'area', optional: true }],
          run: (v) => {
            const name = String(v.name ?? '').trim();
            must(USER.test(name), 'Nama user: huruf kecil, angka, - atau _, diawali huruf.');
            return { root: true, done: `User ${name} dibuat`, script: [`id ${q(name)} >/dev/null 2>&1 && { echo "User ${name} sudah ada"; exit 1; }`, `useradd -m -s /bin/bash ${q(name)}`, setPassword(name, v.password), v.sudo ? `${SUDO_GROUP}; usermod -aG $S ${q(name)}` : '', v.key?.trim() ? addKey(name, v.key) : ''].filter(Boolean).join('\n') };
          },
        }],
      }],
    };
  },
};

// ---------- Pengaturan SSH ----------

const CONF = '/etc/ssh/sshd_config.d/00-onelink.conf'; // dibaca lebih dulu daripada pengaturan lain, jadi menang

const sshd = {
  title: 'Pengaturan SSH',
  root: true,
  load: () => `/usr/sbin/sshd -T 2>/dev/null | awk '$1=="port"||$1=="permitrootlogin"||$1=="passwordauthentication"||$1=="pubkeyauthentication" {print "sshd\\t"$1"\\t"$2}'
grep -qiE '^\\s*Include\\s+/etc/ssh/sshd_config\\.d/' /etc/ssh/sshd_config && printf 'include\\tyes\\n' || true`,
  view(text) {
    const now = {};
    for (const [k, v] of rows(text, 'sshd')) now[k] ??= v;
    const root = now.permitrootlogin === 'without-password' ? 'prohibit-password' : now.permitrootlogin;
    const editable = rows(text, 'include').length > 0;
    return {
      note: editable ? 'Setelah diubah, Olyzano Link mencoba login lagi. Kalau gagal, pengaturan lama kembali sendiri dalam 90 detik.' : 'Server ini tidak memakai folder sshd_config.d, jadi ubah lewat File Manager atau Terminal.',
      sections: [{
        rows: [['Port', now.port], ['Login root', { yes: 'Boleh', no: 'Dilarang', 'prohibit-password': 'Hanya dengan kunci' }[root] ?? root], ['Login dengan kata sandi', now.passwordauthentication === 'yes' ? 'Boleh' : 'Dilarang'], ['Login dengan kunci', now.pubkeyauthentication === 'yes' ? 'Boleh' : 'Dilarang']]
          .map(([title, hint]) => ({ key: title, icon: 'lock', title, hint: String(hint ?? '-') })),
        actions: editable ? [{
          label: 'Ubah pengaturan', kind: 'primary',
          fields: [
            { key: 'port', label: 'Port', value: now.port },
            { key: 'root', label: 'Login root', type: 'select', value: root, options: [['prohibit-password', 'Hanya kunci'], ['no', 'Dilarang'], ['yes', 'Boleh']] },
            { key: 'password', label: 'Login dengan kata sandi', type: 'switch', value: now.passwordauthentication === 'yes' },
            { key: 'pubkey', label: 'Login dengan kunci', type: 'switch', value: now.pubkeyauthentication === 'yes' },
          ],
          run: (v) => {
            const next = port(v.port);
            must(['yes', 'no', 'prohibit-password'].includes(v.root), 'Pilih aturan login root.');
            must(v.password || v.pubkey, 'Minimal satu cara masuk harus boleh.');
            const conf = `# Ditulis oleh Olyzano Link\nPort ${next}\nPermitRootLogin ${v.root}\nPasswordAuthentication ${v.password ? 'yes' : 'no'}\nKbdInteractiveAuthentication ${v.password ? 'yes' : 'no'}\nPubkeyAuthentication ${v.pubkey ? 'yes' : 'no'}`;
            const revert = `if [ -f /var/lib/onelink/sshd.old ]; then cp -a /var/lib/onelink/sshd.old ${CONF}; else rm -f ${CONF}; fi\n${RELOAD_SSHD}`;
            const apply = `rm -f "$B/sshd.old"; [ -f ${CONF} ] && cp -a ${CONF} "$B/sshd.old" || true
# Port baru dibuka dulu di firewall yang menyala, supaya tidak terkunci
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q '^Status: active'; then ufw allow ${next}/tcp; fi
mkdir -p /etc/ssh/sshd_config.d
printf '%s\\n' ${q(conf)} > ${CONF}
if ! /usr/sbin/sshd -t; then if [ -f "$B/sshd.old" ]; then cp -a "$B/sshd.old" ${CONF}; else rm -f ${CONF}; fi; echo "Pengaturan ditolak sshd, tidak ada yang diubah"; exit 1; fi
${RELOAD_SSHD}`;
            return { root: true, script: guarded(apply, revert), guard: { port: next }, done: 'Pengaturan SSH diterapkan' };
          },
        }] : [],
      }],
    };
  },
};

// ---------- Firewall UFW ----------

const RULE = /^(allow|deny|limit|reject) [A-Za-z0-9 .:/_-]+$/;

const ufw = {
  title: 'Firewall (UFW)',
  root: true,
  // Port SSH diambil dari profil dan dari sshd: di balik NAT keduanya bisa berbeda, dan dua-duanya dijaga
  load: ({ profile }) => `ufw status | head -n1 | awk '{print "status\\t"$2}'
ufw show added | sed -n 's/^ufw /rule\\t/p'
printf 'port\\t%s\\n' ${q(profile.port)}
/usr/sbin/sshd -T 2>/dev/null | awk '$1=="port"{print "port\\t"$2}' || true`,
  view(text, { profile }) {
    const on = rows(text, 'status')[0]?.[0] === 'active';
    const ports = [...new Set([String(profile.port), ...rows(text, 'port').map((r) => r[0])].map((p) => String(port(p))))];
    const ssh = ports.join(' dan ');
    const keepsSsh = (rule) => /^(allow|limit)/.test(rule) && new RegExp(`(^| )((${ports.join('|')})(/tcp)?|OpenSSH|ssh)( |$)`, 'i').test(rule);
    const list = rows(text, 'rule').map((r) => r[0]).filter((r) => RULE.test(r));
    const allowSsh = ports.map((p) => `ufw allow ${p}/tcp`).join('\n');
    return {
      note: `Port SSH ${ssh} selalu dibiarkan terbuka. Saat dinyalakan atau diberi aturan tolak, Olyzano Link mencoba login lagi; kalau gagal, firewall mati lagi sendiri dalam 90 detik.`,
      sections: [{
        title: on ? 'Menyala' : 'Mati',
        rows: list.map((rule) => ({
          key: rule, icon: rule.startsWith('allow') || rule.startsWith('limit') ? 'check' : 'close', title: rule.replace(/^allow /, 'Izinkan ').replace(/^deny /, 'Tolak ').replace(/^limit /, 'Batasi ').replace(/^reject /, 'Tolak ').replace(/ comment .*/, ''),
          hint: keepsSsh(rule) ? 'Menjaga login SSH' : '',
          actions: keepsSsh(rule) ? [] : [{ label: 'Hapus aturan', kind: 'danger', confirm: `Aturan "${rule}" dihapus.`, run: () => ({ root: true, script: `ufw delete ${rule.split(' ').map(q).join(' ')}`, done: 'Aturan dihapus' }) }],
        })),
        empty: 'Belum ada aturan.',
        actions: [
          {
            label: 'Tambah aturan', kind: 'primary',
            fields: [{ key: 'action', label: 'Aksi', type: 'select', value: 'allow', options: [['allow', 'Izinkan'], ['deny', 'Tolak']] }, { key: 'port', label: 'Port' }, { key: 'proto', label: 'Protokol', type: 'select', value: 'tcp', options: [['tcp', 'TCP'], ['udp', 'UDP']] }, { key: 'from', label: 'Dari IP (boleh kosong)', optional: true }],
            run: (v) => {
              const n = port(v.port);
              must(['allow', 'deny'].includes(v.action) && ['tcp', 'udp'].includes(v.proto), 'Pilih aksi dan protokol.');
              const from = String(v.from ?? '').trim();
              must(!from || /^[0-9a-fA-F.:]+(\/\d{1,3})?$/.test(from), 'IP tidak dikenali.');
              must(!(v.action === 'deny' && ports.includes(String(n)) && v.proto === 'tcp'), `Port ${n} dipakai SSH, jadi tidak bisa ditolak.`);
              const rule = from ? `${v.action} from ${from} to any port ${n} proto ${v.proto}` : `${v.action} ${n}/${v.proto}`;
              if (v.action === 'allow') return { root: true, script: `ufw ${rule}`, done: 'Aturan ditambah' };
              // Aturan tolak bisa mengunci diri sendiri, jadi dijaga
              return { root: true, script: guarded(`${allowSsh}\nufw ${rule}`, `ufw delete ${rule}`), guard: { port: Number(profile.port) }, done: 'Aturan ditambah' };
            },
          },
          on
            ? { label: 'Matikan firewall', confirm: 'Semua port di server jadi terbuka lagi.', run: () => ({ root: true, script: 'ufw disable', done: 'Firewall dimatikan' }) }
            : { label: 'Nyalakan firewall', confirm: `Port SSH ${ssh} diizinkan dulu. Port lain yang tidak punya aturan akan tertutup.`, run: () => ({ root: true, script: guarded(`${allowSsh}\nufw --force enable`, 'ufw --force disable'), guard: { port: Number(profile.port) }, done: 'Firewall menyala' }) },
        ],
      }],
    };
  },
};

// ---------- Git ----------

const git = {
  title: 'Git',
  root: false,
  token: true,
  load: () => `find "$HOME" /var/www /srv /opt -maxdepth 4 -type d -name .git 2>/dev/null | sort -u | head -n 40 | while read -r g; do
  d="\${g%/.git}"
  head="$(git -C "$d" status --porcelain=v1 -b 2>/dev/null | head -n1 | sed 's/^## //')" || true
  n="$(git -C "$d" status --porcelain=v1 2>/dev/null | wc -l)" || n=0
  url="$(git -C "$d" remote get-url origin 2>/dev/null | sed -E 's#//[^/@]*@#//#')" || url=''
  br="$(git -C "$d" branch --format='%(refname:short)' 2>/dev/null | head -n 30 | tr '\\n' ' ')" || br=''
  id="$(printf '%s' "$d" | sha1sum | cut -c1-16)"
  cfg=''; if [ -f "$HOME/.onelink/deploy/$id.json" ]; then cfg="$(base64 -w0 < "$HOME/.onelink/deploy/$id.json")"; fi
  ${AUTO_LOAD}
  printf 'repo\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\n' "$d" "$head" "$n" "$url" "$br" "$id" "$cfg" "$auto" "$st" "$ok"
done || true
if docker info >/dev/null 2>&1; then printf 'dockerok\\tyes\\n'; fi`,
  view(text, { token, info }) {
    const run = (dir, command, done, timeout) => ({ script: withToken(token, `cd ${q(dir)}\n${command} 2>&1`), done, show: true, timeout: timeout ?? 120_000 });
    return {
      note: token ? '' : 'Untuk repo pribadi, simpan token GitHub dulu. Token disimpan terkunci di perangkat ini, bukan di server.',
      sections: [{
        rows: rows(text, 'repo').map(([dir, head = '', changed = '0', url = '', branches = '', id = '', cfg = '', auto = '', status = '', ok = '']) => {
          let saved = null;
          try { saved = cfg ? JSON.parse(fromBase64(cfg)) : null; } catch {}
          const watch = url && id ? autoInfo({ dir, id }, saved, { auto, status, token: String(token ?? '').trim(), dockerOk: rows(text, 'dockerok').length > 0, deployed: ok === 'yes' }) : { actions: [], badge: '', line: '' };
          return {
          key: dir, icon: 'folder', title: dir.split('/').pop(), badge: watch.badge || (Number(changed) ? `${changed} berubah` : ''),
          hint: `${gitHead(head)}\n${dir}${url ? `\n${url}` : ''}${watch.line ? `\n${watch.line}` : ''}`,
          actions: [
            { label: 'Pull', run: () => run(dir, 'G pull --ff-only', 'Pull selesai') },
            { label: 'Push', confirm: `Commit di ${dir} dikirim ke ${url || 'remote'}.`, run: () => run(dir, 'G push', 'Push selesai') },
            { label: 'Commit semua', fields: [{ key: 'message', label: 'Pesan commit' }], run: (v) => { must(v.message?.trim(), 'Isi pesan commit.'); return run(dir, `git add -A\ngit commit -m ${q(v.message.trim())}`, 'Commit dibuat'); } },
            { label: 'Lihat perubahan', run: () => run(dir, 'git status --short | head -n 100\necho\ngit log --oneline -n 15', '') },
            branches.trim().includes(' ') && { label: 'Ganti branch', fields: [{ key: 'branch', label: 'Branch', type: 'select', value: head.split('...')[0], options: branches.trim().split(' ').map((b) => [b, b]) }], run: (v) => run(dir, `git switch ${q(v.branch)}`, 'Branch diganti') },
            ...watch.actions,
          ].filter(Boolean),
          };
        }),
        empty: 'Belum ada repo di server ini.',
        actions: [
          {
            label: 'Clone dari GitHub', kind: 'primary',
            fields: [{ key: 'repo', label: 'Repo', placeholder: 'pemilik/nama atau URL https' }, { key: 'dir', label: 'Taruh di folder (kosong berarti folder home)', optional: true, placeholder: '/var/www/nama' }],
            run: (v) => {
              const repo = String(v.repo ?? '').trim();
              const url = /^[\w.-]+\/[\w.-]+$/.test(repo) ? `https://github.com/${repo}.git` : repo;
              must(/^(https:\/\/|git@)[\w./:@~-]+$/.test(url), 'Isi pemilik/nama atau URL repo.');
              const name = url.replace(/\.git$/, '').split('/').pop();
              const chosen = v.dir?.trim() ? path(v.dir, 'Folder tujuan') : '';
              const dir = chosen ? q(chosen) : `"$OL_HOME"/${q(name)}`;
              // Di luar folder home (mis. /var/www) foldernya perlu dibuatkan dengan sudo, lalu jadi milik pengguna login
              const root = Boolean(chosen) && !chosen.startsWith(`/home/${info?.user}/`);
              const prepare = root ? `[ -z "$(ls -A ${dir} 2>/dev/null)" ] || { echo 'Folder tujuan sudah berisi.'; exit 1; }
MADE=; [ -d ${dir} ] || MADE=1
install -d -o "$OL_USER" -g "$(id -gn "$OL_USER")" ${dir}
` : '';
              return { root, script: withToken(token, `${prepare}G clone ${q(url)} ${dir} 2>&1${root ? ` || { [ -z "$MADE" ] || rmdir ${dir} 2>/dev/null; exit 1; }` : ''}`), done: 'Repo di-clone', show: true, timeout: 600_000 };
            },
          },
          { label: token ? 'Ganti token GitHub' : 'Simpan token GitHub', fields: [{ key: 'token', label: 'Token GitHub (kosongkan untuk menghapus)', type: 'password', optional: true }], run: (v) => ({ secret: 'github', value: v.token?.trim() ?? '', done: 'Token disimpan' }) },
        ],
      }],
    };
  },
};

// ---------- Backup dan pulihkan ----------

export const TYPES = {
  mysql: { label: 'MySQL', ext: 'sql.gz' }, postgres: { label: 'PostgreSQL', ext: 'pgdump' }, sqlite: { label: 'SQLite', ext: 'sqlite.gz' },
  mongo: { label: 'MongoDB', ext: 'archive.gz' }, redis: { label: 'Redis', ext: 'rdb.gz' }, folder: { label: 'Folder', ext: 'tar.gz' },
  'docker-mysql': { label: 'MySQL di Docker', ext: 'sql.gz' }, 'docker-postgres': { label: 'PostgreSQL di Docker', ext: 'pgdump' },
};

function checkSource(type, source) {
  must(TYPES[type], 'Jenis tidak dikenal');
  if (type === 'folder' || type === 'sqlite') return path(source);
  if (type.startsWith('docker-')) {
    const [c, db, ...more] = String(source).split('/');
    must(/^[\w.-]+$/.test(c) && DBNAME.test(db ?? '') && !more.length, 'Nama container atau database tidak didukung.');
    return source;
  }
  must(DBNAME.test(source), 'Nama database ini belum didukung.');
  return source;
}

const PG = 'cd /tmp; sudo -u postgres';
const DOCKER_MY = (c, command) => `docker exec -i ${q(c)} sh -c ${q(`MYSQL_PWD="\${MYSQL_ROOT_PASSWORD:-$MARIADB_ROOT_PASSWORD}" ${command}`)}`;
const DOCKER_PG = (c, command) => `docker exec -i ${q(c)} sh -c ${q(`${command.replace(/^(\S+)/, '$1 -U "${POSTGRES_USER:-postgres}"')}`)}`;
const MY = '$(command -v mysql || command -v mariadb)';
const MYDUMP = '$(command -v mysqldump || command -v mariadb-dump)';

/** Fungsi bash `dump`: keluarkan isi sumber ke stdout, sudah dikompres. */
function dumpFn(type, source) {
  const [c, db] = source.split('/');
  const body = {
    mysql: `${MYDUMP} --single-transaction --routines --triggers ${q(source)} | gzip`,
    'docker-mysql': `${DOCKER_MY(c, `mysqldump -uroot --single-transaction --routines --triggers ${db}`)} | gzip`,
    postgres: `(${PG} pg_dump -Fc ${q(source)})`,
    'docker-postgres': DOCKER_PG(c, `pg_dump -Fc ${db}`),
    sqlite: `T="$(mktemp -d)"; sqlite3 ${q(source)} ".backup '$T/db'"; gzip -c "$T/db"; rm -rf "$T"`,
    mongo: `mongodump --quiet --db=${q(source)} --archive --gzip`,
    redis: `T="$(mktemp -d)"; redis-cli --rdb "$T/db" >/dev/null; gzip -c "$T/db"; rm -rf "$T"`,
    folder: `tar -czf - -C ${q(source.replace(/\/[^/]*$/, '') || '/')} ${q(source.split('/').pop())}`,
  }[type];
  return `dump() { ${body}; }`;
}

/** Buat satu backup di ~/oneLink-backup, beserta catatan dan sidik SHA-256. */
export function backupScript(type, source, secret = '') {
  const from = checkSource(type, source);
  must(oneLine(secret), 'Kata sandi backup tidak boleh berisi baris baru.');
  const name = from.split('/').filter(Boolean).pop().replace(/[^\w.-]/g, '_').slice(0, 60);
  const enc = secret ? `| openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:OL_ENC` : '';
  return `${secret ? `export OL_ENC=${q(secret)}\n` : ''}${dumpFn(type, from)}
D="$OL_HOME/oneLink-backup"; mkdir -p "$D"; chmod 700 "$D"
F="$D/${type}_${name}_$(date +%Y%m%d-%H%M%S).${TYPES[type].ext}${secret ? '.enc' : ''}"
trap 'rm -f "$F.part"' EXIT
( umask 077; dump ${enc} > "$F.part" )
mv "$F.part" "$F"
printf '%s\\n%s\\n%s\\n' ${q(type)} ${q(from)} "$(sha256sum "$F" | cut -d' ' -f1)" > "$F.info"
chown "$OL_USER" "$D" "$F" "$F.info" 2>/dev/null || true
printf 'dibuat\\t%s\\n' "$F"`;
}

/**
 * Pulihkan `file`. Default ke tujuan baru; `replace` menimpa sumber aslinya, setelah isinya yang sekarang dibackup dulu.
 */
export function restoreScript({ file, type, source }, { mode, target, secret = '' }) {
  const from = checkSource(type, source);
  const f = path(file, 'Berkas backup');
  must(type !== 'redis', 'Redis dipulihkan manual: salin berkas rdb ke folder data lalu mulai ulang Redis.');
  const replace = mode === 'replace';
  const to = replace ? from : checkSource(type, type.startsWith('docker-') ? `${from.split('/')[0]}/${target}` : String(target ?? '').trim());
  must(replace || to !== from, 'Tujuan baru harus berbeda dari sumbernya.');
  const [c, db] = to.split('/');
  const open = f.endsWith('.enc') ? `openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:OL_ENC -in ${q(f)}` : `cat ${q(f)}`;
  must(!f.endsWith('.enc') || secret, 'Backup ini dikunci. Isi kata sandi backupnya.');
  const load = {
    mysql: `${replace ? `${MY} -e ${q(`DROP DATABASE IF EXISTS \`${to}\``)}\n` : ''}${MY} -e ${q(`CREATE DATABASE \`${to}\``)}\n${open} | gunzip | ${MY} ${q(to)}`,
    'docker-mysql': `${replace ? `${DOCKER_MY(c, `mysql -uroot -e ${q(`DROP DATABASE IF EXISTS \`${db}\``)}`)}\n` : ''}${DOCKER_MY(c, `mysql -uroot -e ${q(`CREATE DATABASE \`${db}\``)}`)}\n${open} | gunzip | ${DOCKER_MY(c, `mysql -uroot ${q(db ?? '')}`)}`,
    postgres: `${replace ? `OWNER="$(${PG} psql -Atc ${q(`select pg_get_userbyid(datdba) from pg_database where datname='${to}'`)})"\n(${PG} dropdb --if-exists ${q(to)})\n` : ''}(${PG} createdb \${OWNER:+-O "$OWNER"} ${q(to)})\n${open} | (${PG} pg_restore -d ${q(to)})`,
    'docker-postgres': `${replace ? `${DOCKER_PG(c, `dropdb --if-exists ${db}`)}\n` : ''}${DOCKER_PG(c, `createdb ${db}`)}\n${open} | ${DOCKER_PG(c, `pg_restore -d ${db}`)}`,
    mongo: `${open} | mongorestore --quiet --archive --gzip ${replace ? '--drop' : `--nsFrom=${q(`${from}.*`)} --nsTo=${q(`${to}.*`)}`}`,
    sqlite: replace
      ? `${open} | gunzip > "$T/db"\nsqlite3 "$T/db" 'PRAGMA integrity_check' | grep -qx ok\ncat "$T/db" > ${q(to)}\nrm -f ${q(`${to}-wal`)} ${q(`${to}-shm`)}`
      : `[ -e ${q(to)} ] && { echo "Tujuan sudah ada"; exit 1; }\n${open} | gunzip > ${q(to)}\nchown --reference=${q(from)} ${q(to)} 2>/dev/null || true`,
    folder: replace
      ? `OLD=${q(`${to}.lama-`)}"$(date +%Y%m%d-%H%M%S)"\n${open} | tar -xzf - -C "$T"\n[ -e ${q(to)} ] && mv ${q(to)} "$OLD" && echo "Isi lama dipindah ke $OLD"\nmv "$T"/* ${q(to)}`
      : `[ -e ${q(to)} ] && { echo "Tujuan sudah ada"; exit 1; }\nmkdir -p ${q(to)}\n${open} | tar -xzf - -C ${q(to)} --strip-components=1`,
  }[type];
  // Berkas dicek utuh dan bisa dibuka dulu, sebelum apa pun dihapus
  const check = type === 'postgres' || type === 'docker-postgres' ? '| head -c 5 | grep -q PGDMP' : '| gzip -t';
  return `${secret ? `export OL_ENC=${q(secret)}\n` : ''}[ "$(sha256sum ${q(f)} | cut -d' ' -f1)" = "$(sed -n 3p ${q(`${f}.info`)})" ] || { echo "Berkas backup rusak atau berubah"; exit 1; }
set +o pipefail
${open} 2>/dev/null ${check} || { echo "Backup tidak bisa dibuka. Cek kata sandi backupnya."; exit 1; }
set -o pipefail
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
${replace && type !== 'folder' ? `( ${backupScript(type, from, secret)}\n)\n` : ''}${load}
echo "Dipulihkan ke ${to.replace(/["$`\\]/g, '')}"`;
}

const stamp = () => new Date().toISOString().slice(0, 10).replace(/-/g, '');
const restoreTarget = (type, source) => {
  if (type === 'folder') return `${source}-pulih-${stamp()}`;
  if (type === 'sqlite') return source.replace(/(\.[^./]*)?$/, `-pulih-${stamp()}$1`);
  return `${source.split('/').pop()}_pulih_${stamp()}`.slice(0, 63);
};
const size = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);

const backupName = (from) => from.split('/').filter(Boolean).pop().replace(/[^\w.-]/g, '_').slice(0, 60);
const backupKey = (text) => [...text].reduce((h, c) => (Math.imul(h, 33) ^ c.charCodeAt(0)) >>> 0, 5381).toString(16);
const AUTO_DIR = '/var/lib/onelink-auto';

/** Pasang cron backup: simpan `keep` hasil terakhir, catat berhasil atau gagalnya untuk notifikasi. */
export function scheduleBackup(type, source, { when, keep, secret = '' }) {
  const from = checkSource(type, source);
  must(Number.isInteger(keep) && keep >= 1 && keep <= 90, 'Simpan 1 sampai 90 backup.');
  const key = `backup-${backupKey(`${type}:${from}`)}`;
  const file = `${AUTO_DIR}/${key}`;
  const prefix = `${type}_${backupName(from)}_`;
  const body = `set -eo pipefail\n${backupScript(type, from, secret)}`;
  const runner = `set -o pipefail
catat() { printf '%s\\t%s\\t%s\\n' "$1" "$(date '+%d/%m %H:%M')" "$2" > ${file}.status; chmod 644 ${file}.status; }
if bash ${file}.job > ${file}.log 2>&1; then
  ls -1t "$OL_HOME"/oneLink-backup/${q(prefix)}[0-9]* 2>/dev/null | grep -v -e '\\.info$' -e '\\.part$' | tail -n +${keep + 1} | while IFS= read -r f; do rm -f "$f" "$f.info"; done
  catat ok ${q(`Backup ${from} berhasil`)}
else
  catat gagal ${q(`Backup ${from} gagal`)}; exit 1
fi`;
  return `mkdir -p ${AUTO_DIR}; chmod 755 ${AUTO_DIR}
VARS="$(printf 'export PATH=%q OL_HOME=%q OL_USER=%q LC_ALL=C.UTF-8' "$PATH" "$OL_HOME" "$OL_USER")"
(umask 077; { printf '%s\\n' "$VARS"; printf '%s\\n' ${q(body)}; } > ${file}.job)
{ printf '#!/usr/bin/env bash\\n%s\\n' "$VARS"; printf '%s\\n' ${q(runner)}; } > ${file}.sh; chmod 700 ${file}.sh
printf '%s' ${q(JSON.stringify({ type, source: from, when, keep, locked: Boolean(secret) }))} > ${file}.json; chmod 644 ${file}.json
rm -f ${file}.status
${cronSet(key, when, `bash ${file}.sh >/dev/null 2>&1`)}
pgrep -x cron >/dev/null 2>&1 || pgrep -x crond >/dev/null 2>&1 || echo 'Catatan: layanan cron belum jalan di server ini.'
echo 'Jadwal backup dipasang.'`;
}
const unschedule = (key) => `${cronSet(key, '', '')}\nrm -f ${AUTO_DIR}/${key}.sh ${AUTO_DIR}/${key}.job ${AUTO_DIR}/${key}.json ${AUTO_DIR}/${key}.status ${AUTO_DIR}/${key}.log`;

const backup = {
  title: 'Backup',
  root: true,
  load: () => `if command -v mysql >/dev/null 2>&1 || command -v mariadb >/dev/null 2>&1; then
  ${MY} -N -B -e 'show databases' 2>/dev/null | { grep -Ev '^(information_schema|performance_schema|mysql|sys)$' || true; } | sed 's/^/db\\tmysql\\t/' || printf 'warn\\tMySQL terpasang, tapi root tidak bisa masuk tanpa kata sandi\\n'
fi
if command -v psql >/dev/null 2>&1; then
  (cd /tmp; sudo -u postgres psql -Atc "select datname from pg_database where not datistemplate and datname <> 'postgres'" 2>/dev/null) | sed 's/^/db\\tpostgres\\t/' || printf 'warn\\tPostgreSQL terpasang, tapi tidak bisa dibaca\\n'
fi
if command -v mongodump >/dev/null 2>&1 && command -v mongosh >/dev/null 2>&1; then
  mongosh --quiet --eval 'db.adminCommand({listDatabases:1}).databases.forEach(d=>print(d.name))' 2>/dev/null | grep -Ev '^(admin|config|local)$' | sed 's/^/db\\tmongo\\t/' || true
fi
if command -v redis-cli >/dev/null 2>&1 && [ "$(redis-cli ping 2>/dev/null)" = PONG ]; then printf 'db\\tredis\\tredis\\n'; fi
if command -v sqlite3 >/dev/null 2>&1; then
  find "$OL_HOME" /var/www /srv /opt -maxdepth 4 -type f \\( -name '*.sqlite' -o -name '*.sqlite3' -o -name '*.db' \\) 2>/dev/null | head -n 20 | sed 's/^/db\\tsqlite\\t/' || true
fi
if command -v docker >/dev/null 2>&1; then
  docker ps --format '{{.Names}} {{.Image}}' 2>/dev/null | while read -r n img; do
    case "$img" in
      *postgres*) docker exec "$n" sh -c 'psql -U "\${POSTGRES_USER:-postgres}" -Atc "select datname from pg_database where not datistemplate"' </dev/null 2>/dev/null | sed "s#^#db\\tdocker-postgres\\t$n/#" || true ;;
      *mysql*|*mariadb*) docker exec "$n" sh -c 'MYSQL_PWD="\${MYSQL_ROOT_PASSWORD:-$MARIADB_ROOT_PASSWORD}" mysql -uroot -N -e "show databases"' </dev/null 2>/dev/null | grep -Ev '^(information_schema|performance_schema|mysql|sys)$' | sed "s#^#db\\tdocker-mysql\\t$n/#" || true ;;
    esac
  done || true
fi
for d in /var/www/* "$OL_HOME"/*; do if [ -d "$d" ] && [ "$d" != "$OL_HOME/oneLink-backup" ]; then printf 'dir\\t%s\\n' "$d"; fi; done | head -n 30 || true
for j in /var/lib/onelink-auto/backup-*.json; do if [ -f "$j" ]; then k="\${j##*/}"; k="\${k%.json}"; printf 'job\\t%s\\t%s\\t%s\\n' "$k" "$(base64 -w0 < "$j")" "$(head -n1 "/var/lib/onelink-auto/$k.status" 2>/dev/null | base64 -w0)"; fi; done
for i in "$OL_HOME"/oneLink-backup/*.info; do
  [ -f "$i" ] || continue
  f="\${i%.info}"; [ -f "$f" ] || continue
  printf 'backup\\t%s\\t%s\\t%s\\t%s\\t%s\\n' "$f" "$(sed -n 1p "$i")" "$(sed -n 2p "$i")" "$(stat -c %s "$f")" "$(stat -c %Y "$f")"
done`,
  view(text, { profile, others }) {
    const secretField = { key: 'secret', label: 'Kunci backup dengan kata sandi (boleh kosong)', type: 'password', optional: true };
    const make = (type, source) => ({ label: 'Backup sekarang', kind: 'primary', fields: [secretField], run: (v) => ({ root: true, script: backupScript(type, source, v.secret ?? ''), done: 'Backup selesai', timeout: 3_600_000 }) });
    const plan = (type, source) => ({
      label: 'Jadwalkan', submit: 'Simpan',
      fields: [
        { key: 'every', label: 'Seberapa sering', type: 'select', value: 'daily', options: [['daily', 'Tiap hari'], ['weekly', 'Tiap Senin']] },
        { key: 'time', label: 'Jam (waktu server)', value: '02:00' },
        { key: 'keep', label: 'Simpan berapa hasil terakhir (yang lebih lama dihapus)', value: '7' },
        { key: 'secret', label: 'Kunci dengan kata sandi (boleh kosong; disimpan di server, hanya root)', type: 'password', optional: true },
      ],
      run: (v) => {
        const m = String(v.time ?? '').match(/^([01]?\d|2[0-3])[:.]([0-5]\d)$/);
        must(m, 'Jam ditulis seperti 02:00.');
        must(['daily', 'weekly'].includes(v.every), 'Pilih seberapa sering.');
        const when = `${Number(m[2])} ${Number(m[1])} * * ${v.every === 'weekly' ? '1' : '*'}`;
        return { root: true, script: scheduleBackup(type, source, { when, keep: Number(v.keep), secret: v.secret ?? '' }), done: 'Backup dijadwalkan' };
      },
    });
    const planned = rows(text, 'job').map(([key, meta = '', status = '']) => {
      let info = null;
      try { info = JSON.parse(fromBase64(meta)); } catch {}
      if (!info || !/^backup-[0-9a-f]+$/.test(key)) return null;
      const [code, when, message] = status ? fromBase64(status).trim().split('\t') : [];
      return {
        key, icon: 'clock', title: info.source.split('/').pop(), badge: code === 'gagal' ? 'gagal' : '',
        hint: `${cronText(info.when)}, simpan ${info.keep}${info.locked ? ', terkunci' : ''}\n${message ? `${message} (${when})` : 'Belum pernah jalan.'}`,
        actions: [{ label: 'Hentikan jadwal', kind: 'danger', confirm: `Backup otomatis ${info.source} dihentikan. Hasil yang sudah ada tetap disimpan.`, run: () => ({ root: true, script: unschedule(key), done: 'Jadwal backup dihentikan' }) }],
      };
    }).filter(Boolean);
    const list = rows(text, 'backup').map(([file, type, source, bytes, at]) => ({ file, type, source, bytes: Number(bytes), at: Number(at) * 1000 })).filter((b) => TYPES[b.type]).sort((a, b) => b.at - a.at);
    return {
      note: rows(text, 'warn').map((r) => r[0]).join('. '),
      sections: [
        {
          title: 'Database', empty: 'Tidak ada database yang ditemukan.',
          rows: rows(text, 'db').filter(([type, source]) => TYPES[type] && source).map(([type, source]) => ({ key: `${type}:${source}`, icon: 'list', title: source, hint: TYPES[type].label, main: 'Backup sekarang', actions: [make(type, source), plan(type, source)] })),
        },
        {
          title: 'Folder dan repo',
          rows: rows(text, 'dir').map(([dir]) => ({ key: dir, icon: 'folder', title: dir.split('/').pop(), hint: dir, main: 'Backup sekarang', actions: [make('folder', dir), plan('folder', dir)] })),
          actions: [{ label: 'Backup folder lain', fields: [{ key: 'dir', label: 'Folder', placeholder: '/var/www/app' }, secretField], run: (v) => ({ root: true, script: backupScript('folder', v.dir, v.secret ?? ''), done: 'Backup selesai', timeout: 3_600_000 }) }],
        },
        ...(planned.length ? [{ title: 'Jadwal backup', rows: planned }] : []),
        {
          title: 'Hasil backup', empty: 'Belum ada backup.',
          rows: list.map((b) => ({
            key: b.file, icon: b.file.endsWith('.enc') ? 'lock' : 'archive', title: `${b.source.split('/').pop()} (${TYPES[b.type].label})`,
            hint: `${new Date(b.at).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}, ${size(b.bytes)}${b.file.endsWith('.enc') ? ', terkunci' : ''}`,
            actions: [
              { label: 'Unduh ke perangkat ini', run: () => ({ op: { op: 'download', path: b.file }, done: (r) => `Disimpan: ${r.saved}`, keep: true }) },
              others.length > 0 && { label: 'Kirim ke server lain', fields: [{ key: 'to', label: 'Server tujuan', type: 'select', value: others[0].id, options: others.map((p) => [p.id, p.name]) }], run: (v) => ({ copy: { path: b.file, to: v.to }, done: 'Terkirim ke server tujuan', keep: true }) },
              b.type !== 'redis' && {
                label: 'Pulihkan',
                fields: [
                  { key: 'mode', label: 'Pulihkan ke', type: 'select', value: 'new', options: [['new', 'Tujuan baru'], ['replace', 'Timpa yang asli']] },
                  { key: 'target', label: 'Nama atau folder tujuan baru', value: restoreTarget(b.type, b.source), optional: true },
                  ...(b.file.endsWith('.enc') ? [{ key: 'secret', label: 'Kata sandi backup', type: 'password' }] : []),
                ],
                ask: (v) => (v.mode === 'replace' ? `${b.source} ditimpa dengan isi backup ini. Isinya yang sekarang ${b.type === 'folder' ? 'dipindah ke folder .lama' : 'dibackup dulu'}.` : null),
                run: (v) => ({ root: true, script: restoreScript(b, v), done: 'Selesai dipulihkan', show: true, timeout: 3_600_000 }),
              },
              { label: 'Hapus backup', kind: 'danger', confirm: 'Berkas backup ini dihapus dari server.', run: () => ({ root: true, script: `rm -f ${q(path(b.file))} ${q(`${b.file}.info`)}`, done: 'Backup dihapus' }) },
            ].filter(Boolean),
          })),
        },
      ],
    };
  },
};

// ---------- Port yang dipakai ----------

/** Alamat dengar menjadi penjelasan: terbuka ke luar, hanya di server ini, atau satu antarmuka. */
const reach = (addresses) => (addresses.some((a) => a === '0.0.0.0' || a === '*' || a === '[::]') ? 'Terbuka ke luar'
  : addresses.every((a) => a.startsWith('127.') || a === '[::1]') ? 'Hanya di server ini' : `Di ${addresses.join(', ')}`);

const ports = {
  title: 'Port',
  root: true,
  load: ({ profile }) => `ss -tulpnH 2>/dev/null | awk '{p="";for(i=7;i<=NF;i++)p=p $i " "; print "sock\\t"$1"\\t"$5"\\t"p}'
for pid in $(ss -tulpnH 2>/dev/null | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u); do
  unit="$(sed -n 's#^.*/\\([^/]*\\.service\\)$#\\1#p' "/proc/$pid/cgroup" 2>/dev/null | head -n1)" || unit=''
  printf 'proc\\t%s\\t%s\\t%s\\t%s\\n' "$pid" "$(ps -o user= -p "$pid" | tr -d ' ')" "$unit" "$(tr '\\0\\t\\n' '   ' < "/proc/$pid/cmdline" 2>/dev/null | cut -c1-200)"
done
if command -v docker >/dev/null 2>&1; then docker ps --format '{{.Names}}\\t{{.Ports}}' 2>/dev/null | sed 's/^/docker\\t/' || true; fi
if command -v ufw >/dev/null 2>&1; then ufw status 2>/dev/null | head -n1 | awk '{print "ufw\\t"$2}'; fi
printf 'port\\t%s\\n' ${q(profile.port)}
/usr/sbin/sshd -T 2>/dev/null | awk '$1=="port"{print "port\\t"$2}' || true`,
  view(text, { profile }) {
    const sshPorts = new Set([String(profile.port), ...rows(text, 'port').map((r) => r[0])]);
    const procs = Object.fromEntries(rows(text, 'proc').map(([pid, user, unit, cmd]) => [pid, { user, unit, cmd }]));
    const containers = rows(text, 'docker').map(([name, mapping = '']) => ({ name, ports: [...mapping.matchAll(/:(\d+)->/g)].map((m) => m[1]) }));
    const ufwOn = rows(text, 'ufw')[0]?.[0] === 'active';
    const found = new Map();
    for (const [proto, local, who = ''] of rows(text, 'sock')) {
      const cut = local.lastIndexOf(':');
      const number = local.slice(cut + 1);
      if (!/^\d+$/.test(number)) continue;
      const key = `${number}/${proto}`;
      const entry = found.get(key) ?? { number: Number(number), proto, addresses: new Set(), pids: new Set(), names: new Set() };
      entry.addresses.add(local.slice(0, cut).replace(/%.*/, ''));
      for (const m of who.matchAll(/\("([^"]+)",pid=(\d+)/g)) { entry.names.add(m[1]); entry.pids.add(m[2]); }
      found.set(key, entry);
    }
    const list = [...found.values()].sort((a, b) => a.number - b.number || a.proto.localeCompare(b.proto)).map((e) => {
      const pids = [...e.pids];
      const info = pids.map((p) => procs[p]).find(Boolean);
      const container = containers.find((c) => c.ports.includes(String(e.number)));
      const ssh = sshPorts.has(String(e.number)) && e.proto === 'tcp';
      const name = container ? `Docker: ${container.name}` : [...e.names].join(', ') || 'Tidak diketahui';
      const addresses = [...e.addresses];
      const open = reach(addresses);
      const unit = info?.unit && /^[\w@.\\-]+\.service$/.test(info.unit) && !/^(user@|session-)/.test(info.unit) ? info.unit : '';
      const stop = container ? { label: 'Hentikan container', run: () => ({ root: true, script: `docker stop ${q(container.name)}`, done: `${container.name} dihentikan` }) }
        : unit ? { label: 'Hentikan layanan', unit, run: () => ({ root: true, script: `systemctl stop ${q(unit)}`, done: `${unit} dihentikan` }) }
          : pids.length ? { label: 'Hentikan proses', run: () => ({ root: true, script: `kill ${pids.map((p) => String(Number(p))).join(' ')}`, done: 'Proses dihentikan' }) } : null;
      return {
        key: `${e.number}/${e.proto}`, icon: ssh ? 'lock' : open === 'Terbuka ke luar' ? 'wifi' : 'apps',
        title: `${e.number} ${e.proto.toUpperCase()}  ${name}`, badge: ssh ? 'SSH' : open === 'Terbuka ke luar' ? 'publik' : '',
        hint: `${open}${info ? `, dijalankan ${info.user}` : ''}${info?.cmd ? `\n${info.cmd}` : ''}`,
        actions: ssh ? [] : [
          e.proto === 'tcp' && { label: 'Buka lewat tunnel', run: () => ({ op: { op: 'tunnel', port: e.number }, show: true, text: (r) => `http://127.0.0.1:${r.port}\n\nBuka alamat itu di perangkat ini. Sambungannya lewat SSH, jadi port ${e.number} tidak perlu dibuka ke internet. Tunnel hidup selama kamu tersambung.` }) },
          stop && { ...stop, kind: 'danger', confirm: `${stop.unit ? `Layanan ${stop.unit}` : name} di port ${e.number} berhenti, dan yang memakainya ikut terputus.` },
          ufwOn && open === 'Terbuka ke luar' && !container && { label: 'Tutup di firewall', confirm: `Port ${e.number} ${e.proto.toUpperCase()} tidak bisa diakses dari luar.`, run: () => ({ root: true, script: `ufw insert 1 deny ${port(e.number)}/${e.proto === 'udp' ? 'udp' : 'tcp'}`, done: 'Port ditutup di firewall' }) },
        ].filter(Boolean),
      };
    });
    const publik = list.filter((r) => r.badge === 'publik').length;
    return {
      note: `${list.length} port dipakai, ${publik} terbuka ke luar selain SSH.${containers.some((c) => c.ports.length) ? ' Port Docker melewati UFW, jadi tutup lewat pengaturan container-nya.' : ''}`,
      sections: [{ rows: list, empty: 'Tidak ada port yang terbuka.' }],
    };
  },
};

export const PANELS = { security, deploy, nginx, services, database, backup, git, ports, cron, users, sshd, ufw, cleanup, setup };

// ---------- Menjalankan satu aksi ----------

/** Catatan aktivitas di server: apa yang diubah lewat oneLink, kapan, dan oleh siapa. Gagal mencatat tidak membatalkan aksi. */
const record = (ssh, session, label) => runScript(ssh, session, `mkdir -p "$OL_HOME/.onelink"; printf '%s\\t%s\\t%s\\n' "$(date '+%F %T')" "$OL_USER" ${q(label.replace(/[\r\n\t]+/g, ' ').slice(0, 200))} >> "$OL_HOME/.onelink/aktivitas.log"`).catch(() => {});

/**
 * Jalankan hasil `run()` dari sebuah aksi. Hasil: {needSudo, wrong} jika perlu kata sandi sudo,
 * atau {message, output, bad, params}. `connectOther(id)` menyambung ke server lain (untuk mengirim backup).
 */
export async function perform(ssh, session, job, { sudo, connectOther, label = '' } = {}) {
  // Simpan rahasia terkunci di perangkat (token GitHub, login database)
  const store = () => ssh({ op: 'secret', session, name: job.secret, value: job.value });
  if (!job.script && job.secret) {
    await store();
    return { message: job.value ? job.done : 'Token dihapus', params: job.params };
  }
  if (!job.script && job.params) return { params: job.params };
  if (job.op) {
    const r = await ssh({ session, ...job.op });
    if (job.text) return { output: job.text(r) };
    return { message: typeof job.done === 'function' ? job.done(r) : job.done };
  }
  if (job.copy) {
    const other = await connectOther(job.copy.to);
    if (!other) return {};
    try { await ssh({ op: 'copy', session, to: other, path: job.copy.path }); } finally { ssh({ op: 'close', session: other }).catch(() => {}); }
    record(ssh, session, `${label}: ${job.copy.path}`);
    return { message: job.done };
  }
  const r = await runScript(ssh, session, job.script, { root: job.root, sudo, timeout: job.timeout });
  if (r.needSudo) return r;
  let text = r.text;
  if (job.then) {
    const next = await perform(ssh, session, job.then, { sudo, connectOther });
    if (next.needSudo) return next;
    text += next.output ?? '';
  }
  if (job.guard) {
    // Pastikan server masih bisa dimasuki; kalau tidak, penjaga di server membatalkan perubahannya sendiri
    try {
      // Server butuh sebentar untuk memuat ulang pengaturannya, jadi dicoba beberapa kali
      let next;
      for (let i = 0; !next; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        next = await ssh({ op: 'probe', session, port: job.guard.port }).catch((e) => { if (i >= 5) throw e; return null; });
      }
      const c = await runScript(ssh, next.session, CONFIRM, { root: true, sudo });
      ssh({ op: 'close', session: next.session }).catch(() => {});
      if (c.needSudo) throw new Error('sudo');
    } catch {
      return { message: 'Login ulang gagal, jadi pengaturan lama kembali sendiri dalam 90 detik.', bad: true };
    }
  }
  if (job.failMark && text.includes(job.failMark)) {
    record(ssh, session, `${label}: gagal`);
    return { message: `${label || 'Aksi'} gagal. Lihat keluarannya.`, bad: true, output: text.replace(`${job.failMark}\n`, '').trim() };
  }
  // Skrip yang berhasil (mis. uji login database) baru menyimpan rahasianya dan pindah halaman
  if (job.secret) await store();
  if (job.done) record(ssh, session, label || job.done);
  if (job.params) return { params: job.params };
  return { message: job.guard ? `${job.done}. Login ulang berhasil.` : job.done, output: job.show ? text.trim() : '' };
}
