// Menjaga server: keamanan dan log, notifikasi lewat agen kecil di server, jadwal cron, bersih-bersih disk,
// siapkan server baru, dan jadwal backup. Sama seperti halaman lain: skrip bash dibaca jadi daftar.
import { NODE_PATH, fromBase64, must, oneLine, port, q, rows } from './shell.js';
import { STATS_COMMAND, parseStats, upFor } from './ssh.js';

const AGENT_DIR = '/var/lib/onelink-auto'; // milik root
const json = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };
const IP = /^[0-9a-fA-F:.]{3,45}$/;
const gb = (kb) => (kb >= 1048576 ? `${(kb / 1048576).toFixed(1)} GB` : kb >= 1024 ? `${Math.round(kb / 1024)} MB` : `${Math.round(kb)} KB`);

/** Pasang atau cabut satu baris crontab milik oneLink (crontab milik pengguna yang menjalankan skripnya). */
export const cronSet = (tag, when, command) => `command -v crontab >/dev/null 2>&1 || { echo 'Server ini tidak punya crontab.'; exit 1; }
T="$(mktemp)"; crontab -l 2>/dev/null | grep -v '# onelink:${tag}$' > "$T" || true
${when ? `printf '%s %s # onelink:${tag}\\n' ${q(when)} ${q(command)} >> "$T"` : ':'}
crontab - < "$T"; rm -f "$T"`;

// ---------- Agen notifikasi ----------

export const CHANNELS = { discord: 'Discord', telegram: 'Telegram', ntfy: 'ntfy' };
const TARGET = {
  discord: /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[\w-]+$/,
  telegram: /^\d+:[\w-]+$/,
  ntfy: /^https:\/\/[^\s"'\\]+$/,
};

/** Skrip yang jalan tiap 5 menit sebagai root: periksa keadaan, kirim yang baru, dan kabari saat sudah pulih. */
export function agentScript({ channel, chat = '', disk = 90, watch = [] }) {
  const hosts = watch.map((w) => `check_host ${q(String(w.name).replace(/[\r\n\t]/g, ' '))} ${q(w.host)} ${port(w.port)}`).join('\n');
  return `#!/usr/bin/env bash
# Dibuat oleh Olyzano Link. Jangan disunting; atur dari aplikasinya.
export LC_ALL=C.UTF-8 PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$PATH"
D=${AGENT_DIR}
STATE="$D/agent.state"; touch "$STATE"
NOW="$(mktemp)"; trap 'rm -f "$NOW"' EXIT
add() { printf '%s\\t%s\\n' "$1" "$(printf '%s' "$2" | tr '\\t\\n' '  ')" >> "$NOW"; }

df -P 2>/dev/null | awk '$1 ~ /^\\/dev\\// && $1 !~ /loop/ {sub("%","",$5); if ($5+0 >= ${Number(disk)}) print $6" "$5}' | while read -r m p; do add "disk:$m" "Disk $m terisi $p%"; done
awk '/^MemTotal/{t=$2} /^MemAvailable/{a=$2} END {if (t && a*100/t < 5) exit 0; exit 1}' /proc/meminfo && add ram 'RAM hampir habis (sisa di bawah 5%)'
if [ -d /run/systemd/system ]; then
  systemctl list-units --type=service --state=failed --plain --no-legend 2>/dev/null | awk '{print $1}' | while read -r u; do add "unit:$u" "Layanan $u gagal jalan"; done
fi
if command -v docker >/dev/null 2>&1; then
  docker ps -a --format '{{.Names}}' 2>/dev/null | while read -r c; do
    s="$(docker inspect -f '{{.State.Status}} {{.State.ExitCode}}' "$c" 2>/dev/null)"
    case "$s" in restarting*) add "box:$c" "Container $c terus restart" ;; "exited 0"|"exited 137"|"exited 143") ;; exited*) add "box:$c" "Container $c mati karena error (kode \${s#exited })" ;; esac
  done
fi
for home in /root /home/*; do
  [ -S "$home/.pm2/rpc.sock" ] || continue
  user="$(stat -c %U "$home")"
  PM2="$(ls "$home"/.nvm/versions/node/*/bin/pm2 2>/dev/null | tail -n 1)"; PM2="\${PM2:-$(command -v pm2)}"
  [ -n "$PM2" ] || continue
  sudo -H -u "$user" env PATH="$(dirname "$PM2"):$PATH" "$PM2" jlist 2>/dev/null | sed -n '/^\\[\\({\\|\\]\\)/,$p' | env PATH="$(dirname "$PM2"):$PATH" node -e 'let s="";process.stdin.on("data",(d)=>s+=d).on("end",()=>{try{for(const p of JSON.parse(s))if(p.pm2_env.status!=="online"&&p.pm2_env.status!=="stopped")console.log(p.name)}catch{}})' | while read -r n; do add "pm2:$user:$n" "Aplikasi PM2 $n ($user) berhenti karena error"; done
done
for f in "$D"/*.status /home/*/.onelink/auto/*.status /root/.onelink/auto/*.status; do
  [ -f "$f" ] || continue
  IFS="$(printf '\\t')" read -r code when text < "$f"
  case "$code" in gagal|tahan) add "auto:\${f##*/}" "$text" ;; esac
done
for c in /etc/letsencrypt/live/*/fullchain.pem /etc/nginx/ssl/*.crt; do
  [ -f "$c" ] || continue
  openssl x509 -checkend 1209600 -noout -in "$c" >/dev/null 2>&1 || add "ssl:$c" "SSL $(openssl x509 -noout -subject -in "$c" 2>/dev/null | sed 's/.*CN *= *//') habis dalam 14 hari atau sudah habis"
done
LOG=/var/log/auth.log
if [ -d /run/systemd/system ]; then N="$(journalctl _COMM=sshd --since '5 minutes ago' --no-pager 2>/dev/null | grep -cE 'Failed password|Invalid user')"
else TOTAL="$(grep -cE 'Failed password|Invalid user' "$LOG" 2>/dev/null)"; LAST="$(cat "$D/agent.auth" 2>/dev/null || echo "\${TOTAL:-0}")"; echo "\${TOTAL:-0}" > "$D/agent.auth"; N=$(( \${TOTAL:-0} - LAST )); fi
if [ "\${N:-0}" -ge 30 ]; then add ev:ssh "$N percobaan login SSH gagal dalam 5 menit"; fi
check_host() { timeout 5 bash -c "exec 3<>/dev/tcp/$2/$3" 2>/dev/null || add "down:$2:$3" "Server $1 tidak bisa dihubungi ($2 port $3)"; }
${hosts}

# Kirim yang baru (atau masih terjadi setelah 6 jam), dan yang sudah pulih
T="$(date +%s)"; MSG=''; NEXT="$(mktemp)"
while IFS="$(printf '\\t')" read -r key text; do
  [ -n "$key" ] || continue
  last="$(awk -F '\\t' -v k="$key" '$1==k {print $2}' "$STATE")"
  if [ -z "$last" ] || [ $((T - last)) -ge 21600 ]; then MSG="$MSG
- $text"; last="$T"; fi
  printf '%s\\t%s\\t%s\\n' "$key" "$last" "$text" >> "$NEXT"
done < "$NOW"
while IFS="$(printf '\\t')" read -r key last text; do
  case "$key" in ev:*|'') continue ;; esac
  awk -F '\\t' -v k="$key" '$1==k {found=1} END {exit !found}' "$NOW" || MSG="$MSG
- Sudah pulih: $text"
done < "$STATE"
[ "\${1:-}" != uji ] || MSG="
- Pesan uji: notifikasi server ini sudah jalan."
if [ -n "$MSG" ]; then
  MSG="[Olyzano Link] $(hostname)$MSG"
  SECRET="$(cat "$D/agent.secret")"
  J="$(printf '%s' "$MSG" | sed 's/\\\\/\\\\\\\\/g; s/"/\\\\"/g' | awk 'NR>1{printf "\\\\n"} {printf "%s", $0}')"
${channel === 'discord' ? `  printf 'url = "%s"\\n' "$SECRET" | curl -fsS -m 20 -K - -H 'Content-Type: application/json' -d "{\\"content\\":\\"$J\\"}" >/dev/null` : channel === 'telegram' ? `  printf 'url = "https://api.telegram.org/bot%s/sendMessage"\\n' "$SECRET" | curl -fsS -m 20 -K - --data-urlencode ${q(`chat_id=${chat}`)} --data-urlencode "text=$MSG" >/dev/null` : `  printf 'url = "%s"\\n' "$SECRET" | curl -fsS -m 20 -K - -H 'Title: Olyzano Link' --data-binary "$MSG" >/dev/null`}
  if [ $? -ne 0 ]; then echo 'Pesan tidak terkirim.'; rm -f "$NEXT"; exit 1; fi
fi
[ "\${1:-}" = uji ] && { rm -f "$NEXT"; exit 0; }
mv "$NEXT" "$STATE"
`;
}

function agentInstall(config, secret) {
  return `command -v curl >/dev/null 2>&1 || { echo 'curl belum terpasang di server ini.'; exit 1; }
mkdir -p ${AGENT_DIR}; chmod 755 ${AGENT_DIR}
printf '%s' ${q(agentScript(config))} > ${AGENT_DIR}/agent.sh; chmod 700 ${AGENT_DIR}/agent.sh
(umask 077; printf '%s' ${q(secret)} > ${AGENT_DIR}/agent.secret)
printf '%s' ${q(JSON.stringify(config))} > ${AGENT_DIR}/agent.json
rm -f ${AGENT_DIR}/agent.state
${cronSet('agent', '*/5 * * * *', `bash ${AGENT_DIR}/agent.sh >/dev/null 2>&1`)}
pgrep -x cron >/dev/null 2>&1 || pgrep -x crond >/dev/null 2>&1 || echo 'Catatan: layanan cron belum jalan di server ini.'
echo 'Notifikasi dipasang.'`;
}

// ---------- Keamanan dan log ----------

const AUTH = `if [ -d /run/systemd/system ] && command -v journalctl >/dev/null 2>&1; then journalctl _COMM=sshd --since '24 hours ago' --no-pager 2>/dev/null; else tail -n 20000 /var/log/auth.log 2>/dev/null; fi`;
/** Sumber log: id → [judul, perintah yang mengeluarkan baris-barisnya]. */
const LOGS = {
  auth: ['Login SSH', `if [ -d /run/systemd/system ]; then journalctl _COMM=sshd -n 2000 --no-pager; else tail -n 2000 /var/log/auth.log; fi`],
  system: ['Sistem (galat)', `if [ -d /run/systemd/system ]; then journalctl -p warning -n 2000 --no-pager; else tail -n 2000 /var/log/syslog; fi`],
  nginxError: ['Nginx galat', 'tail -n 2000 /var/log/nginx/error.log'],
  nginxAccess: ['Nginx akses', 'tail -n 2000 /var/log/nginx/access.log'],
  firewall: ['Firewall (yang diblokir)', `if [ -f /var/log/ufw.log ]; then tail -n 2000 /var/log/ufw.log; else dmesg 2>/dev/null | grep 'UFW ' | tail -n 2000; fi`],
  fail2ban: ['fail2ban', 'tail -n 2000 /var/log/fail2ban.log'],
  kernel: ['Kernel', 'dmesg 2>/dev/null | tail -n 2000'],
  activity: ['Aktivitas dari Olyzano Link', 'tail -n 2000 "$OL_HOME"/.onelink/aktivitas.log'],
};
const logScript = (id, search) => `{ ${LOGS[id][1]}; } 2>&1 ${search ? `| grep -iF -- ${q(search)} ` : ''}| tail -n 200 || true`;

export const security = {
  title: 'Keamanan dan Log',
  root: true,
  load: () => `printf 'client\\t%s\\n' "$OL_CLIENT"
df -P 2>/dev/null | awk '$1 ~ /^\\/dev\\// && $1 !~ /loop/ {sub("%","",$5); print "disk\\t"$6"\\t"$5}'
awk '/^MemTotal/{t=$2} /^MemAvailable/{a=$2} END {if (t) printf "ram\\t%d\\n", a*100/t}' /proc/meminfo
if [ -d /run/systemd/system ]; then systemctl list-units --type=service --state=failed --plain --no-legend 2>/dev/null | awk '{print "failed\\t"$1}' || true; fi
if command -v ufw >/dev/null 2>&1; then
  printf 'ufw\\t%s\\n' "$(ufw status | head -n1 | awk '{print $2}')"
  ufw show added | sed -n 's/^ufw deny from \\([0-9a-fA-F:.]*\\)$/blocked\\t\\1/p' || true
fi
if command -v fail2ban-client >/dev/null 2>&1; then printf 'fail2ban\\t%s\\n' "$(fail2ban-client status sshd 2>/dev/null | awk -F '\\t' '/Currently banned/{print $2}')"; fi
if command -v apt >/dev/null 2>&1; then printf 'updates\\t%s\\n' "$(apt list --upgradable 2>/dev/null | grep -ci -- '-security' || true)"; fi
LINES="$({ ${AUTH}; } | grep -E 'Failed password|Invalid user' || true)"
printf 'fails\\t%s\\n' "$(printf '%s' "$LINES" | grep -c . || true)"
printf '%s\\n' "$LINES" | grep -oE 'from [0-9a-fA-F:.]+' | awk '{print $2}' | sort | uniq -c | sort -rn | head -n 8 | awk '{print "attacker\\t"$2"\\t"$1}' || true
/usr/sbin/sshd -T 2>/dev/null | awk '$1=="permitrootlogin"||$1=="passwordauthentication"{print "sshd\\t"$1"\\t"$2}' || true
for c in /etc/letsencrypt/live/*/fullchain.pem /etc/nginx/ssl/*.crt; do
  if [ -f "$c" ] && ! openssl x509 -checkend 1209600 -noout -in "$c" >/dev/null 2>&1; then printf 'expiring\\t%s\\n' "$(openssl x509 -noout -subject -in "$c" 2>/dev/null | sed 's/.*CN *= *//')"; fi
done
for f in ${AGENT_DIR}/*.status "$OL_HOME"/.onelink/auto/*.status; do if [ -f "$f" ]; then printf 'job\\t%s\\n' "$(head -n1 "$f")"; fi; done
if [ -f ${AGENT_DIR}/agent.json ]; then printf 'agent\\t%s\\n' "$(cat ${AGENT_DIR}/agent.json)"; fi
for f in /var/log/nginx/error.log /var/log/nginx/access.log /var/log/fail2ban.log /var/log/ufw.log; do if [ -f "$f" ]; then printf 'log\\t%s\\n' "$f"; fi; done`,
  view(text, { others = [] }) {
    const value = (tag) => rows(text, tag)[0]?.[0] ?? '';
    const client = value('client');
    const firewall = value('ufw') === 'active';
    const blocked = new Set(rows(text, 'blocked').map((r) => r[0]));
    const fails = Number(value('fails')) || 0;
    const agent = json(value('agent'), null);
    const updates = Number(value('updates')) || 0;
    const sshd = Object.fromEntries(rows(text, 'sshd'));

    const warn = [];
    const add = (key, title, hint, actions = []) => warn.push({ key, icon: 'alert', title, hint, actions });
    for (const [mount, used] of rows(text, 'disk')) if (Number(used) >= 85) add(`disk:${mount}`, `Disk ${mount} terisi ${used}%`, 'Lihat halaman Disk dan Sampah.');
    if (value('ram') && Number(value('ram')) < 10) add('ram', 'RAM hampir habis', `Sisa ${value('ram')}%.`);
    for (const [unit] of rows(text, 'failed')) add(`unit:${unit}`, `${unit} gagal jalan`, 'Lihat lognya di halaman Layanan.');
    for (const [name] of rows(text, 'expiring')) add(`ssl:${name}`, `SSL ${name} hampir habis`, 'Kurang dari 14 hari.');
    for (const [code, when, message] of rows(text, 'job')) if (code === 'gagal' || code === 'tahan') add(`job:${when}:${message}`, message, `Cek otomatis atau jadwal, ${when}`);
    if (value('ufw') && !firewall) add('ufw', 'Firewall mati', 'Semua port terbuka. Nyalakan di halaman Firewall.');
    if (updates) add('updates', `${updates} pembaruan keamanan menunggu`, 'Paket sistem yang sudah ada perbaikannya.', [{
      label: 'Pasang pembaruan', confirm: `${updates} paket keamanan diperbarui. Sebagian layanan bisa restart.`,
      run: () => ({ root: true, show: true, done: 'Pembaruan keamanan dipasang', timeout: 1_800_000, script: `apt-get update -qq\nP="$(apt list --upgradable 2>/dev/null | grep -i -- '-security' | cut -d/ -f1)"\n[ -n "$P" ] || { echo 'Sudah yang terbaru.'; exit 0; }\nDEBIAN_FRONTEND=noninteractive apt-get install -y --only-upgrade $P 2>&1 | tail -n 30` }),
    }]);
    if (sshd.passwordauthentication === 'yes') add('pw', 'Login SSH dengan kata sandi masih boleh', 'Lebih aman pakai kunci saja. Ubah di Pengaturan SSH.');
    if (sshd.permitrootlogin === 'yes') add('root', 'Root boleh login dengan kata sandi', 'Ubah di Pengaturan SSH.');

    const attackers = rows(text, 'attacker').filter(([ip]) => IP.test(ip)).map(([ip, count]) => {
      const mine = ip === client;
      const off = blocked.has(ip);
      return {
        key: ip, icon: off ? 'close' : 'user', title: ip, badge: mine ? 'kamu' : off ? 'diblokir' : '', hint: `${count} kali gagal`,
        main: mine || !firewall ? undefined : off ? 'Buka blokir' : 'Blokir',
        actions: mine || !firewall ? [] : [off
          ? { label: 'Buka blokir', run: () => ({ root: true, script: `ufw delete deny from ${q(ip)}`, done: `${ip} dibuka lagi` }) }
          : { label: 'Blokir', kind: 'danger', confirm: `Semua sambungan dari ${ip} ditolak firewall.`, run: () => ({ root: true, script: `[ "$OL_CLIENT" != ${q(ip)} ] || { echo 'Itu alamatmu sendiri.'; exit 1; }\nufw insert 1 deny from ${q(ip)}`, done: `${ip} diblokir` }) }],
      };
    });

    const have = new Set(rows(text, 'log').map((r) => r[0]));
    const needs = { nginxError: '/var/log/nginx/error.log', nginxAccess: '/var/log/nginx/access.log', fail2ban: '/var/log/fail2ban.log' };
    const logRows = Object.entries(LOGS).filter(([id]) => !needs[id] || have.has(needs[id])).map(([id, [title]]) => {
      const show = (label, extra) => ({ label, ...extra, run: (v) => ({ root: true, show: true, done: '', follow: label === 'Ikuti', script: logScript(id, String(v.search ?? '').trim()) }) });
      return {
        key: id, icon: 'text', title, main: 'Lihat', hint: '',
        actions: [show('Lihat'), show('Ikuti'), { ...show('Cari', { submit: 'Cari' }), fields: [{ key: 'search', label: 'Kata yang dicari' }] }],
      };
    });

    const setup = {
      label: agent ? 'Ubah' : 'Pasang notifikasi', submit: 'Simpan',
      fields: [
        { key: 'channel', label: 'Kirim ke', type: 'select', value: agent?.channel ?? 'discord', options: Object.entries(CHANNELS) },
        { key: 'target', label: 'URL webhook Discord, token bot Telegram, atau URL topik ntfy', type: 'password' },
        { key: 'chat', label: 'Chat ID (khusus Telegram)', value: agent?.chat ?? '', optional: true },
        { key: 'disk', label: 'Kabari kalau disk terisi (%)', value: String(agent?.disk ?? 90) },
        others.length > 0 && { key: 'watch', label: 'Awasi juga server lain yang tersimpan', type: 'switch', value: Boolean(agent?.watch?.length) },
      ].filter(Boolean),
      run: (v) => {
        const target = String(v.target ?? '').trim();
        must(TARGET[v.channel]?.test(target), v.channel === 'telegram' ? 'Isi token bot, mis. 12345:abc.' : 'Isi URL https yang benar.');
        const chat = String(v.chat ?? '').trim();
        must(v.channel !== 'telegram' || /^(-?\d+|@\w+)$/.test(chat), 'Isi Chat ID Telegram.');
        const disk = Number(v.disk);
        must(Number.isInteger(disk) && disk >= 50 && disk <= 99, 'Batas disk antara 50 dan 99.');
        const config = { channel: v.channel, chat: v.channel === 'telegram' ? chat : '', disk, watch: v.watch ? others.map((p) => ({ name: p.name, host: p.host, port: Number(p.port) })) : [] };
        return { root: true, script: agentInstall(config, target), done: 'Notifikasi dipasang' };
      },
    };
    const notify = {
      key: 'agent', icon: 'bell', title: agent ? `Aktif lewat ${CHANNELS[agent.channel]}` : 'Belum dipasang',
      hint: agent ? `Dicek tiap 5 menit, juga saat app ditutup.${agent.watch?.length ? ` Mengawasi ${agent.watch.length} server lain.` : ''}` : 'Disk penuh, layanan mati, SSL habis, login dibobol paksa.',
      main: agent ? undefined : 'Pasang notifikasi',
      actions: agent ? [
        { label: 'Kirim pesan uji', run: () => ({ root: true, show: true, script: `bash ${AGENT_DIR}/agent.sh uji 2>&1 && echo 'Pesan uji terkirim.'`, done: '' }) },
        setup,
        { label: 'Matikan', kind: 'danger', confirm: 'Server ini berhenti mengirim notifikasi.', run: () => ({ root: true, script: `${cronSet('agent', '', '')}\nrm -f ${AGENT_DIR}/agent.sh ${AGENT_DIR}/agent.secret ${AGENT_DIR}/agent.json ${AGENT_DIR}/agent.state`, done: 'Notifikasi dimatikan' }) },
      ] : [setup],
    };

    const banned = value('fail2ban');
    const page = [!rows(text, 'fail2ban').length && {
      label: 'Pasang fail2ban', confirm: 'fail2ban memblokir otomatis alamat yang berkali-kali salah login. Alamatmu sekarang dikecualikan.',
      run: () => ({ root: true, show: true, done: 'fail2ban terpasang', timeout: 600_000, script: `apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y fail2ban 2>&1 | tail -n 3
printf '[DEFAULT]\\nignoreip = 127.0.0.1/8 ::1 %s\\n\\n[sshd]\\nenabled = true\\nport = %s\\n' "$OL_CLIENT" "$(/usr/sbin/sshd -T 2>/dev/null | awk '$1=="port"{print $2}' | paste -sd, -)" > /etc/fail2ban/jail.d/onelink.conf
if [ -d /run/systemd/system ]; then systemctl enable --now fail2ban && systemctl restart fail2ban; else fail2ban-client -x start; fi` }),
    }].filter(Boolean);

    return {
      note: `${fails} percobaan login gagal${banned ? `, fail2ban sedang memblokir ${banned} alamat` : ''}.`,
      sections: [
        { rows: [], actions: page },
        { title: 'Perlu perhatian', rows: warn, empty: 'Tidak ada yang mendesak.' },
        { title: 'Notifikasi', rows: [notify] },
        { title: 'Login gagal terbanyak', rows: attackers, empty: 'Belum ada percobaan yang gagal.' },
        { title: 'Log', rows: logRows },
      ],
    };
  },
};

// ---------- Jadwal (cron) ----------

const WHEN = { '*/5 * * * *': 'Tiap 5 menit', '*/15 * * * *': 'Tiap 15 menit', '0 * * * *': 'Tiap jam', daily: 'Tiap hari', weekly: 'Tiap Senin' };
const OFF = '#mati# ';

/** "30 2 * * *" menjadi "Tiap hari 02:30"; yang lain ditulis apa adanya. */
export function cronText(spec) {
  const two = (n) => String(n).padStart(2, '0');
  if (WHEN[spec]) return WHEN[spec];
  let m = spec.match(/^(\d+) (\d+) \* \* \*$/);
  if (m) return `Tiap hari ${two(m[2])}:${two(m[1])}`;
  m = spec.match(/^(\d+) (\d+) \* \* 1$/);
  if (m) return `Tiap Senin ${two(m[2])}:${two(m[1])}`;
  if (spec === '@reboot') return 'Saat server menyala';
  return spec;
}

/** Ubah satu baris crontab yang persis sama dengan `line`; `next` kosong berarti dihapus. */
const editCron = (line, next) => `T="$(mktemp)"; crontab -l 2>/dev/null > "$T.old" || true
OL_LINE=${q(line)} OL_NEXT=${q(next)} awk '$0 == ENVIRON["OL_LINE"] && !done {done=1; if (ENVIRON["OL_NEXT"] != "") print ENVIRON["OL_NEXT"]; next} {print} END {exit !done}' "$T.old" > "$T" || { rm -f "$T" "$T.old"; echo 'Jadwalnya sudah berubah. Muat ulang dulu.'; exit 1; }
crontab - < "$T"; rm -f "$T" "$T.old"`;

export const cron = {
  title: 'Jadwal',
  root: false,
  load: () => `command -v crontab >/dev/null 2>&1 || { printf 'none\\tyes\\n'; exit 0; }
crontab -l 2>/dev/null | while IFS= read -r l; do printf 'line\\t%s\\n' "$(printf '%s' "$l" | base64 -w0)"; done || true`,
  view(text) {
    if (rows(text, 'none').length) return { note: 'Server ini tidak punya crontab.', sections: [{ rows: [] }] };
    const list = rows(text, 'line').map(([b64 = ''], i) => {
      const line = fromBase64(b64);
      const off = line.startsWith(OFF);
      const body = off ? line.slice(OFF.length) : line;
      const m = body.match(/^\s*(@\w+|(?:[\d*/,-]+\s+){4}[\d*/,A-Za-z-]+)\s+(.*)$/);
      if (!m || (body.startsWith('#') && !off)) return null;
      const [, spec, rest] = m;
      const ours = rest.match(/ # onelink:[\w-]+$/);
      const command = ours ? rest.slice(0, ours.index) : rest;
      return {
        key: `${i}`, icon: 'clock', title: cronText(spec.replace(/\s+/g, ' ')), badge: off ? 'mati' : ours ? 'Olyzano Link' : '', hint: command,
        actions: ours ? [] : [
          { label: 'Jalankan sekarang', confirm: `Perintah ini dijalankan sekarang: ${command}`, run: () => ({ root: false, show: true, done: 'Jadwal dijalankan', timeout: 600_000, script: `cd "$OL_HOME"\nbash -c ${q(command)} 2>&1 | tail -n 200` }) },
          off ? { label: 'Nyalakan', run: () => ({ script: editCron(line, body), done: 'Jadwal dinyalakan' }) }
            : { label: 'Matikan', run: () => ({ script: editCron(line, `${OFF}${line}`), done: 'Jadwal dimatikan' }) },
          { label: 'Hapus', kind: 'danger', confirm: `Jadwal ini dihapus: ${command}`, run: () => ({ script: editCron(line, ''), done: 'Jadwal dihapus' }) },
        ],
      };
    }).filter(Boolean);
    return {
      note: 'Jadwal crontab milik user yang sedang login.',
      sections: [{
        rows: list, empty: 'Belum ada jadwal.',
        actions: [{
          label: 'Tambah jadwal', kind: 'primary', submit: 'Tambah',
          fields: [
            { key: 'every', label: 'Kapan', type: 'select', value: 'daily', options: Object.entries(WHEN) },
            { key: 'time', label: 'Jam (untuk harian dan mingguan)', value: '02:00' },
            { key: 'command', label: 'Perintah', placeholder: 'bash /home/aku/backup.sh' },
          ],
          run: (v) => {
            const command = String(v.command ?? '').trim();
            must(command && oneLine(command) && !command.includes('%'), 'Isi satu baris perintah, tanpa tanda %.');
            let spec = v.every;
            if (spec === 'daily' || spec === 'weekly') {
              const m = String(v.time ?? '').match(/^([01]?\d|2[0-3])[:.]([0-5]\d)$/);
              must(m, 'Jam ditulis seperti 02:30.');
              spec = `${Number(m[2])} ${Number(m[1])} * * ${spec === 'weekly' ? '1' : '*'}`;
            }
            must(WHEN[spec] || /^\d+ \d+ \* \* [1*]$/.test(spec), 'Pilih kapan.');
            return { script: `T="$(mktemp)"; crontab -l 2>/dev/null > "$T" || true\nprintf '%s %s\\n' ${q(spec)} ${q(command)} >> "$T"\ncrontab - < "$T"; rm -f "$T"`, done: 'Jadwal ditambahkan' };
          },
        }],
      }],
    };
  },
};

// ---------- Analisa dan bersih-bersih disk ----------

/** Semua pindai dan hapus berjalan dengan prioritas paling rendah, supaya aplikasi di server tidak ikut lambat. */
const LOW = 'renice -n 19 -p $$ >/dev/null 2>&1 || true; ionice -c 3 -p $$ >/dev/null 2>&1 || true';
/** Hapus sedikit-sedikit dengan jeda, bukan sekaligus. */
const SLOWLY = `pelan() { xargs -0 -r -n 200 sh -c 'rm -f -- "$@"; sleep 0.2' sh; }`;

/** Yang boleh dibersihkan. Database, volume Docker, unggahan aplikasi, dan backup tidak ada di sini. */
const TRASH = [
  { id: 'apt', title: 'Unduhan paket', hint: 'Berkas pemasang yang sudah selesai dipakai.', safe: true, script: 'apt-get clean' },
  { id: 'logs', title: 'Log yang sudah diputar', hint: 'Arsip .gz dan .1 di /var/log.', safe: true,
    script: `find /var/log -xdev -type f \\( -name '*.gz' -o -name '*.[0-9]' -o -name '*.old' \\) -print0 | pelan` },
  { id: 'journal', title: 'Log sistem lama', hint: 'Disisakan 200 MB terbaru.', safe: true, script: 'journalctl --vacuum-size=200M 2>&1 | tail -n 3' },
  { id: 'tmp', title: 'File sementara', hint: 'Di /tmp, tidak diubah lebih dari 7 hari.', script: 'find /tmp /var/tmp -xdev -type f -mtime +7 -print0 | pelan' },
  { id: 'pm2', title: 'Log PM2', hint: 'Catatan keluaran aplikasi. Aplikasinya tetap jalan.', script: `${NODE_PATH}\nsudo -H -u "$OL_USER" env PATH="$PATH" pm2 flush >/dev/null` },
  { id: 'npm', title: 'Cache npm', hint: 'Diunduh ulang sendiri saat perlu. Build berikutnya lebih lama.', min: 10240, script: 'find "$OL_HOME"/.npm/_cacache -xdev -type f -print0 | pelan; rm -rf "$OL_HOME"/.npm/_cacache' },
  { id: 'pip', title: 'Cache pip', hint: 'Diunduh ulang sendiri saat perlu.', min: 10240, script: 'find "$OL_HOME"/.cache/pip -xdev -type f -print0 | pelan; rm -rf "$OL_HOME"/.cache/pip' },
  { id: 'cache', title: 'Cache build Docker', hint: 'Sisa proses build.', script: 'docker builder prune -f 2>&1 | tail -n 3' },
  { id: 'images', title: 'Image Docker tak terpakai', hint: 'Tidak dipakai container mana pun. Container dan datanya tidak disentuh.',
    // satu per satu dengan jeda; rmi menolak sendiri image yang masih dipakai container
    script: `for i in $(docker images -q | sort -u); do docker rmi "$i" >/dev/null 2>&1 && sleep 1 || true; done` },
];

const clean = (items) => ({
  root: true, show: true, timeout: 1_800_000, done: `Dibersihkan: ${items.map((t) => t.title).join(', ')}`,
  script: `${LOW}\n${SLOWLY}\nbefore="$(df -Pk / | awk 'NR==2{print $4}')"\n${items.map((t) => `echo ${q(`== ${t.title}`)}\n{ ${t.script}\n} || echo 'Sebagian tidak bisa dihapus.'`).join('\n')}\nafter="$(df -Pk / | awk 'NR==2{print $4}')"\necho "Lega $(( (after - before) / 1024 )) MB."`,
});

/** Isi satu folder: subfolder dan file besar, hanya dibaca. */
const scan = (dir) => `${LOW}
st=0
out="$(timeout 50 du -xk --max-depth=1 ${q(dir)} 2>/dev/null)" || st=$?
[ "$st" != 124 ] || printf 'partial\\t1\\n'
printf '%s\\n' "$out" | awk -F '\\t' -v d=${q(dir)} '$2 != "" && $2 != d {print "big\\t"$2"\\t"$1}' | sort -t "$(printf '\\t')" -k3 -rn | head -n 15 || true
timeout 40 find ${q(dir)} -xdev -type f -size +50M -printf '%s\\t%p\\n' 2>/dev/null | sort -rn | head -n 15 | awk -F '\\t' '{print "file\\t"$2"\\t"$1}' || true`;

export const cleanup = {
  title: 'Disk dan Sampah',
  root: true,
  load: ({ params = {} } = {}) => (params.dir ? scan(params.dir) : `${LOW}
df -Pk 2>/dev/null | awk 'NR>1 && $1 ~ /^\\/dev\\// && $1 !~ /loop/ {print "disk\\t"$6"\\t"$2"\\t"$4"\\t"$5}'
size() { timeout 30 du -skc "$@" 2>/dev/null | tail -n 1 | awk '{print $1}'; }
[ -d /var/cache/apt/archives ] && printf 'apt\\t%s\\n' "$(size /var/cache/apt/archives)" || true
if [ -d /var/log/journal ]; then printf 'journal\\t%s\\n' "$(size /var/log/journal)"; fi
printf 'logs\\t%s\\n' "$(find /var/log -xdev -type f \\( -name '*.gz' -o -name '*.[0-9]' -o -name '*.old' \\) -print0 2>/dev/null | du -skc --files0-from=- 2>/dev/null | tail -n 1 | awk '{print $1}')"
printf 'tmp\\t%s\\n' "$(find /tmp /var/tmp -xdev -type f -mtime +7 -print0 2>/dev/null | du -skc --files0-from=- 2>/dev/null | tail -n 1 | awk '{print $1}')"
[ -d "$OL_HOME/.pm2/logs" ] && printf 'pm2\\t%s\\n' "$(size "$OL_HOME/.pm2/logs")" || true
[ -d "$OL_HOME/.npm/_cacache" ] && printf 'npm\\t%s\\n' "$(size "$OL_HOME/.npm/_cacache")" || true
[ -d "$OL_HOME/.cache/pip" ] && printf 'pip\\t%s\\n' "$(size "$OL_HOME/.cache/pip")" || true
if command -v docker >/dev/null 2>&1; then docker system df --format '{{.Type}}\\t{{.Reclaimable}}' 2>/dev/null | sed 's/^/docker\\t/' || true; fi
find "$OL_HOME"/oneLink-backup -maxdepth 1 -type f ! -name '*.info' -mtime +30 -printf 'old\\t%f\\t%s\\n' 2>/dev/null | head -n 50 || true
timeout 40 du -xk --max-depth=1 /var /home /opt /srv /usr 2>/dev/null | awk -F '\\t' '$2 !~ /^\\/(var|home|opt|srv|usr)$/ {print "big\\t"$2"\\t"$1}' | sort -t "$(printf '\\t')" -k3 -rn | head -n 8 || true`),
  view(text, { params = {} }) {
    const folders = rows(text, 'big').map(([dir, amount]) => ({
      key: dir, icon: 'folder', title: dir, badge: gb(Number(amount)), hint: '', main: 'Lihat isinya',
      actions: [{ label: 'Lihat isinya', run: () => ({ params: { dir } }) }],
    }));
    if (params.dir) {
      const up = params.dir.replace(/\/[^/]*$/, '') || '/';
      const files = rows(text, 'file').map(([file, bytes]) => ({ key: file, icon: 'text', title: file.split('/').pop(), badge: gb(Number(bytes) / 1024), hint: file, actions: [] }));
      return {
        note: `Isi ${params.dir}. Hanya dilihat; untuk menghapus satu file, buka File Manager.${rows(text, 'partial').length ? ' Foldernya besar, sebagian belum terhitung.' : ''}`,
        sections: [
          { rows: [], actions: [{ label: 'Kembali', run: () => ({ params: params.dir === '/' || up === '/' ? {} : { dir: up } }) }, { label: 'Ringkasan', run: () => ({ params: {} }) }] },
          { title: 'Folder di dalamnya', rows: folders, empty: 'Tidak ada subfolder.' },
          { title: 'File besar (di atas 50 MB)', rows: files, empty: 'Tidak ada.' },
        ],
      };
    }
    const kb = (tag) => Number(rows(text, tag)[0]?.[0]) || 0;
    const docker = Object.fromEntries(rows(text, 'docker').map(([type, amount = '']) => {
      const m = amount.match(/^([\d.]+)\s*([kMGT]?B)/);
      return [type, m ? Number(m[1]) * ({ B: 1 / 1024, kB: 1, MB: 1024, GB: 1048576, TB: 1073741824 }[m[2]] ?? 0) : 0];
    }));
    const amounts = { apt: kb('apt'), logs: kb('logs'), journal: kb('journal') - 204800, tmp: kb('tmp'), pm2: kb('pm2'), npm: kb('npm'), pip: kb('pip'), cache: docker['Build Cache'] ?? 0, images: docker.Images ?? 0 };
    const found = TRASH.filter((t) => amounts[t.id] >= (t.min ?? 1024)).sort((a, b) => amounts[b.id] - amounts[a.id]);
    const items = found.map((t) => ({
      key: t.id, icon: 'trash', title: t.title, badge: gb(amounts[t.id]), hint: t.hint, main: 'Bersihkan',
      actions: [{ label: 'Bersihkan', kind: 'danger', confirm: `${t.title} dihapus, sekitar ${gb(amounts[t.id])}. ${t.hint}`, run: () => clean([t]) }],
    }));
    const pick = found.length > 1 && {
      label: 'Bersihkan pilihan', kind: 'primary', submit: 'Lanjutkan',
      fields: found.map((t) => ({ key: t.id, label: `${t.title}, ${gb(amounts[t.id])}`, type: 'switch', value: Boolean(t.safe) })),
      ask: (v) => `Yang dihapus: ${found.filter((t) => v[t.id]).map((t) => `${t.title} (${gb(amounts[t.id])})`).join(', ')}. Tidak bisa dikembalikan.`,
      run: (v) => {
        const chosen = found.filter((t) => v[t.id]);
        must(chosen.length, 'Pilih minimal satu.');
        return clean(chosen);
      },
    };
    const old = rows(text, 'old').map(([name, bytes]) => ({
      key: name, icon: 'archive', title: name, badge: gb(Number(bytes) / 1024), hint: 'Backup lebih tua dari 30 hari', main: 'Hapus',
      actions: [{ label: 'Hapus', kind: 'danger', confirm: `Backup ${name} dihapus. Tidak bisa dikembalikan.`, run: () => { must(/^[\w.-]+$/.test(name), 'Nama berkas tidak bisa dipakai.'); return { root: true, script: `rm -f "$OL_HOME"/oneLink-backup/${q(name)} "$OL_HOME"/oneLink-backup/${q(`${name}.info`)}`, done: 'Backup lama dihapus' }; } }],
    }));
    const disks = rows(text, 'disk').map(([mount, total, free, used]) => ({ key: mount, icon: 'chart', title: `Disk ${mount}`, badge: used, hint: `Sisa ${gb(Number(free))} dari ${gb(Number(total))}`, actions: [] }));
    return {
      note: 'Database, volume Docker, unggahan aplikasi, dan backup tidak pernah dibersihkan sendiri. Hapusnya pelan-pelan supaya server tidak berat.',
      sections: [
        { rows: [], actions: [pick, { label: 'Periksa seluruh disk', run: () => ({ params: { dir: '/' } }) }].filter(Boolean) },
        { title: 'Pemakaian', rows: disks },
        { title: 'Bisa dibersihkan', rows: items, empty: 'Tidak ada sampah yang berarti.' },
        ...(old.length ? [{ title: 'Backup lama (hapus satu per satu)', rows: old }] : []),
        { title: 'Folder terbesar', rows: folders },
      ],
    };
  },
};

// ---------- Semua server sekaligus ----------

/** Tanpa sudo: layanan gagal, dan sisa hari SSL tiap domain di Nginx (ditanya lewat port 443 server itu sendiri). */
const HEALTH = `export LC_ALL=C
if [ -d /run/systemd/system ]; then printf 'failed\\t%s\\n' "$(systemctl list-units --type=service --state=failed --plain --no-legend 2>/dev/null | grep -c .)"; fi
for d in $(grep -rhE '^[[:space:]]*server_name[[:space:]]' /etc/nginx/sites-enabled /etc/nginx/conf.d 2>/dev/null | sed -E 's/^[[:space:]]*server_name//; s/;.*//' | tr ' ' '\\n' | grep -E '^[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$' | sort -u | head -n 20); do
  end="$(echo | timeout 5 openssl s_client -connect 127.0.0.1:443 -servername "$d" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)"
  if [ -n "$end" ]; then printf 'ssl\\t%s\\t%s\\n' "$d" "$(( ($(date -d "$end" +%s) - $(date +%s)) / 86400 ))"; fi
done
cat "$HOME"/.onelink/auto/*.status /var/lib/onelink-auto/*.status 2>/dev/null | grep -cE '^(baru|tahan|gagal)' | sed 's/^/jobs\\t/'`;

/** Keadaan satu server, memakai login yang sudah tersimpan (tidak bertanya apa pun). */
export async function checkServer(ssh, profile) {
  let session;
  try {
    const made = await ssh({ op: 'connect', id: profile.id });
    if (!made.session) return { state: 'login', notes: ['Masuk sekali dulu supaya bisa dicek dari sini.'] };
    session = made.session;
    const stats = parseStats((await ssh({ op: 'exec', session, command: STATS_COMMAND })).text);
    const extra = (await ssh({ op: 'exec', session, command: 'bash -s', input: HEALTH, timeout: 120_000 })).text;
    const notes = [];
    const failed = Number(rows(extra, 'failed')[0]?.[0]) || 0;
    if (failed) notes.push(`${failed} layanan gagal jalan`);
    for (const [domain, days] of rows(extra, 'ssl')) if (Number(days) < 30) notes.push(Number(days) < 0 ? `SSL ${domain} sudah habis` : `SSL ${domain} habis ${days} hari lagi`);
    const jobs = Number(rows(extra, 'jobs')[0]?.[0]) || 0;
    if (jobs) notes.push(`${jobs} pekerjaan otomatis perlu dilihat`);
    if (!stats) return { state: 'ok', line: 'Tersambung', notes };
    const root = stats.disks.find((d) => d.mount === '/') ?? stats.disks[0];
    const ram = Math.round((stats.mem.used / stats.mem.total) * 100);
    if (root && root.percent >= 85) notes.unshift(`Disk terisi ${root.percent}%`);
    if (ram >= 90) notes.unshift('RAM hampir habis');
    return { state: notes.length ? 'warn' : 'ok', line: `CPU ${stats.cpu}%, RAM ${ram}%${root ? `, disk ${root.percent}%` : ''}, hidup ${upFor(stats.uptime)}`, notes };
  } catch (e) {
    return { state: 'down', notes: [e.message] };
  } finally {
    if (session) await ssh({ op: 'close', session }).catch(() => {});
  }
}
export const STATE_LABEL = { ok: 'sehat', warn: 'perlu dilihat', down: 'tidak tersambung', login: 'belum masuk' };
