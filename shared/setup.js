// Siapkan server baru sekali tekan: user, kunci SSH, firewall, Nginx, Docker, Node + PM2, dan fail2ban.
import { addKey, must, oneLine, q, rows } from './shell.js';

const USER = /^[a-z_][a-z0-9_-]{0,31}$/;
const PARTS = [
  ['firewall', 'Firewall (UFW)', 'ufw', 'Hanya SSH, 80, dan 443 yang terbuka'],
  ['nginx', 'Nginx', 'nginx', 'Untuk domain dan SSL'],
  ['docker', 'Docker', 'docker', 'Menjalankan aplikasi dalam container'],
  ['node', 'Node.js dan PM2', 'pm2', 'Menjalankan aplikasi JavaScript'],
  ['fail2ban', 'fail2ban', 'fail2ban-client', 'Memblokir yang berkali-kali salah login'],
];

const APT = (pkgs) => `DEBIAN_FRONTEND=noninteractive apt-get install -y ${pkgs} 2>&1 | tail -n 3`;
const SSH_PORTS = `PORTS="$(/usr/sbin/sshd -T 2>/dev/null | awk '$1=="port"{print $2}')"; PORTS="\${PORTS:-22}"`;

export function setupScript({ user = '', key = '', sudo = false, parts = [] }) {
  const step = (title, body) => `echo; echo ${q(`== ${title}`)}\n${body}`;
  const steps = [step('Daftar paket', 'apt-get update -qq')];
  if (user) {
    steps.push(step(`User ${user}`, `id ${q(user)} >/dev/null 2>&1 || useradd -m -s /bin/bash ${q(user)}
${sudo ? `usermod -aG sudo ${q(user)}\n# Tanpa kata sandi user baru tidak bisa sudo, jadi sudo diizinkan lewat kunci SSH-nya saja\nprintf '%s ALL=(ALL) NOPASSWD:ALL\\n' ${q(user)} > /etc/sudoers.d/90-onelink-${user}; chmod 440 /etc/sudoers.d/90-onelink-${user}; visudo -cf /etc/sudoers.d/90-onelink-${user} >/dev/null` : ':'}
${key ? addKey(user, key) : ':'}`));
  }
  if (parts.includes('nginx')) steps.push(step('Nginx', APT('nginx')));
  if (parts.includes('docker')) steps.push(step('Docker', `command -v docker >/dev/null 2>&1 || ${APT('docker.io')}\napt-cache show docker-compose-v2 >/dev/null 2>&1 && ${APT('docker-compose-v2')} || true\nif [ -d /run/systemd/system ]; then systemctl enable --now docker >/dev/null 2>&1; fi
for u in "$OL_USER" ${user ? q(user) : ''}; do [ "$u" = root ] || usermod -aG docker "$u"; done`));
  if (parts.includes('node')) steps.push(step('Node.js dan PM2', `command -v npm >/dev/null 2>&1 || ${APT('nodejs npm')}\ncommand -v pm2 >/dev/null 2>&1 || npm install -g pm2 2>&1 | tail -n 3`));
  if (parts.includes('fail2ban')) {
    steps.push(step('fail2ban', `${APT('fail2ban')}
${SSH_PORTS}
printf '[DEFAULT]\\nignoreip = 127.0.0.1/8 ::1 %s\\n\\n[sshd]\\nenabled = true\\nport = %s\\n' "$OL_CLIENT" "$(echo $PORTS | tr ' ' ,)" > /etc/fail2ban/jail.d/onelink.conf
if [ -d /run/systemd/system ]; then systemctl enable --now fail2ban >/dev/null 2>&1; systemctl restart fail2ban; fi`));
  }
  // Firewall paling akhir, sesudah port SSH-nya pasti diizinkan
  if (parts.includes('firewall')) {
    steps.push(step('Firewall', `command -v ufw >/dev/null 2>&1 || ${APT('ufw')}
${SSH_PORTS}
for p in $PORTS; do ufw allow "$p/tcp" >/dev/null; done
[ -z "\${SSH_CONNECTION_PORT:-}" ] || ufw allow "$SSH_CONNECTION_PORT/tcp" >/dev/null
ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
ufw --force enable`));
  }
  return `command -v apt-get >/dev/null 2>&1 || { echo 'Penyiapan otomatis baru untuk Ubuntu dan Debian.'; exit 1; }\n${steps.join('\n')}\necho; echo 'Server siap.'`;
}

export const setup = {
  title: 'Siapkan server',
  root: false,
  load: () => `for c in ${PARTS.map((p) => p[2]).join(' ')}; do if command -v $c >/dev/null 2>&1 || [ -x /usr/sbin/$c ]; then printf 'has\\t%s\\n' $c; fi; done`,
  view(text, { profile }) {
    const has = new Set(rows(text, 'has').map((r) => r[0]));
    const list = PARTS.map(([id, title, command, hint]) => ({ key: id, icon: has.has(command) ? 'check' : 'plus', title, badge: has.has(command) ? 'ada' : '', hint, actions: [] }));
    return {
      note: 'Untuk server baru. Centang yang mau dipasang; yang sudah ada dibiarkan.',
      sections: [{
        rows: list,
        actions: [{
          label: 'Siapkan', kind: 'primary', submit: 'Lanjutkan',
          fields: [
            { key: 'user', label: 'Buat user baru (boleh kosong)', optional: true, placeholder: 'deploy' },
            { key: 'key', label: 'Kunci publik SSH untuk user itu', type: 'area', rows: 3, optional: true, placeholder: 'ssh-ed25519 AAAA...' },
            { key: 'sudo', label: 'User itu boleh sudo tanpa kata sandi', type: 'switch' },
            ...PARTS.map(([id, title, command]) => ({ key: id, label: title, type: 'switch', value: !has.has(command) })),
          ],
          ask: (v) => `Server diubah: ${[v.user && `user ${v.user} dibuat`, ...PARTS.filter(([id]) => v[id]).map((p) => p[1])].filter(Boolean).join(', ')}.${v.firewall ? ` Port SSH ${profile.port} tetap diizinkan.` : ''}`,
          run: (v) => {
            const user = String(v.user ?? '').trim();
            const key = String(v.key ?? '').trim();
            must(!user || (USER.test(user) && user !== 'root'), 'Nama user: huruf kecil, angka, garis.');
            must(!key || (user && oneLine(key)), 'Kunci publik dipakai untuk user baru, satu baris.');
            must(!user || key, 'User baru perlu kunci publik supaya bisa masuk.');
            const parts = PARTS.map((p) => p[0]).filter((id) => v[id]);
            must(user || parts.length, 'Pilih minimal satu.');
            const script = `SSH_CONNECTION_PORT=${q(String(Number(profile.port)))}\n${setupScript({ user, key, sudo: Boolean(v.sudo), parts })}`;
            return { root: true, script, done: 'Server disiapkan', show: true, timeout: 1_800_000 };
          },
        }],
      }],
    };
  },
};
