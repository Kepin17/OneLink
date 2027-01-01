// Menjalankan aplikasi di VPS: deploy (PM2 atau Docker), domain dan SSL lewat Nginx, dan layanan yang jalan.
// Sama seperti shared/tools.js: tiap halaman berupa skrip bash yang dibaca jadi daftar, dan tiap aksi jadi skrip lain.
import { formatSize } from './size.js';
import { GIT_FN, NODE_PATH, checkToken, fromBase64, gitHead, must, oneLine, path, port, q, rows, withToken } from './shell.js';

const FAIL = '@@GAGAL';
const json = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };
const b64json = (text, fallback) => (text ? json(fromBase64(text), fallback) : fallback);

/** Daftar proses PM2 milik pengguna login, sebagai satu baris base64. */
const PM2_LIST = `"$(pm2 jlist 2>/dev/null | sed -n '/^\\[\\({\\|\\]\\)/,$p' | base64 -w0)"`;
const pm2Apps = (text) => (b64json(rows(text, 'pm2')[0]?.[0], []) ?? []).map((p) => ({ name: p.name, status: p.pm2_env?.status ?? '?', restarts: p.pm2_env?.restart_time ?? 0, cwd: p.pm2_env?.pm_cwd ?? '', memory: p.monit?.memory ?? 0 }));

// ---------- Deteksi teknologi ----------

const MARKS = 'package.json pnpm-lock.yaml yarn.lock package-lock.json composer.json artisan requirements.txt pyproject.toml app.py main.py manage.py go.mod Cargo.toml Gemfile pom.xml build.gradle Dockerfile docker-compose.yml docker-compose.yaml compose.yml compose.yaml index.html';
const FIND = 'package.json composer.json requirements.txt pyproject.toml go.mod Cargo.toml Gemfile pom.xml build.gradle Dockerfile docker-compose.yml docker-compose.yaml compose.yml compose.yaml index.html'.split(' ').map((f) => `-name ${f}`).join(' -o ');

export const METHODS = { pm2: 'PM2', docker: 'Docker', compose: 'Docker Compose', files: 'Tanpa proses' };

/** Teknologi project dan cara menjalankannya, ditebak dari isi foldernya. Semua tebakan bisa diubah di "Atur deploy". */
export function detect(files, pkg) {
  const has = (f) => files.includes(f);
  const make = (tech, method, install = '', build = '', start = '') => ({ tech, method, install, build, start });
  if (['docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml'].some(has)) return make('Docker Compose', 'compose');
  if (has('Dockerfile')) return make('Docker', 'docker');
  if (has('package.json')) {
    const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
    const scripts = pkg?.scripts ?? {};
    const tool = has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : 'npm';
    const install = tool === 'npm' ? (has('package-lock.json') ? 'npm ci' : 'npm install') : `${tool} install --frozen-lockfile`;
    const build = scripts.build ? `${tool} run build` : '';
    const start = scripts['start:prod'] ? `${tool} run start:prod` : scripts.start ? `${tool} start` : `node ${/^[\w./-]+$/.test(pkg?.main ?? '') ? pkg.main : 'server.js'}`;
    if (deps.next) return make('Next.js', 'pm2', install, build, `${tool} start`);
    if (deps.nuxt) return make('Nuxt', 'pm2', install, build, 'node .output/server/index.mjs');
    if (deps['@nestjs/core']) return make('NestJS', 'pm2', install, build, start);
    const server = ['express', 'fastify', 'koa', '@hapi/hapi', 'hono', 'socket.io'].find((d) => deps[d]);
    if (server) return make(`Node.js (${server})`, 'pm2', install, build, start);
    const front = ['vite', 'react-scripts', '@angular/core', 'astro'].find((d) => deps[d]);
    if (front) return make(deps.react ? 'React' : deps.vue ? 'Vue' : deps['@angular/core'] ? 'Angular' : 'Situs statis', 'files', install, build);
    return make('Node.js', 'pm2', install, build, start);
  }
  if (has('composer.json')) return make(has('artisan') ? 'Laravel' : 'PHP', 'files', 'composer install --no-dev --optimize-autoloader', has('artisan') ? 'php artisan config:cache' : '');
  if (has('requirements.txt') || has('pyproject.toml')) {
    return make(has('manage.py') ? 'Django' : 'Python', 'pm2', `python3 -m venv .venv && .venv/bin/pip install ${has('requirements.txt') ? '-r requirements.txt' : '.'}`, '',
      `.venv/bin/python ${has('manage.py') ? 'manage.py runserver 127.0.0.1:8000' : has('main.py') && !has('app.py') ? 'main.py' : 'app.py'}`);
  }
  if (has('go.mod')) return make('Go', 'pm2', '', 'go build -o app .', './app');
  if (has('Cargo.toml')) return make('Rust', 'pm2', '', 'cargo build --release', './target/release/app');
  if (has('Gemfile')) return make('Ruby', 'pm2', 'bundle install', '', 'bundle exec rails server -e production');
  if (has('pom.xml')) return make('Java (Maven)', 'pm2', '', 'mvn -q package -DskipTests', 'java -jar target/app.jar');
  if (has('build.gradle')) return make('Java (Gradle)', 'pm2', '', './gradlew build -x test', 'java -jar build/libs/app.jar');
  return make('Situs statis', 'files');
}

// ---------- Deploy ----------

const APP = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/;
const STORE = '"$OL_HOME"/.onelink/deploy';

/** `U`: jalankan sebagai pemilik project, juga saat skripnya berjalan sebagai root. */
const AS_USER = `U() { if [ "$(id -u)" = 0 ] && [ "$OL_USER" != root ]; then sudo -H -u "$OL_USER" env PATH="$PATH" "$@"; else "$@"; fi; }`;

/** Langkah build dan jalankan ulang, sebagai fungsi bash `jalankan` yang gagalnya bisa ditangkap. */
function steps(app, cfg) {
  const command = (label, cmd) => (cmd ? `echo; echo ${q(`== ${label}: ${cmd}`)}; U bash -o pipefail -c ${q(cmd)} 2>&1 || return 1` : ':');
  const lines = [command('Pasang dependensi', cfg.install), command('Build', cfg.build)];
  const name = q(cfg.name);
  if (cfg.method === 'pm2') {
    lines.push(`echo; echo '== Jalankan dengan PM2'
${cfg.port ? `export PORT=${q(cfg.port)}` : ':'}
if pm2 describe ${name} >/dev/null 2>&1 && [ ! -f ${STORE}/${app.id}.changed ]; then pm2 restart ${name} --update-env >/dev/null || return 1
else pm2 delete ${name} >/dev/null 2>&1 || true; pm2 start ${q(cfg.start)} --name ${name} --cwd ${q(app.dir)} >/dev/null || return 1; fi
sleep 4; a="$(pm2 pid ${name})"; sleep 4; b="$(pm2 pid ${name})"
if [ -z "$a" ] || [ "$a" = 0 ] || [ "$a" != "$b" ]; then echo 'Aplikasi mati lagi setelah dijalankan:'; pm2 logs ${name} --lines 30 --nostream 2>&1; return 1; fi${listens(cfg, `pm2 logs ${name} --lines 30 --nostream`)}
pm2 save >/dev/null
echo 'Jalan.'`);
  } else if (cfg.method === 'docker') {
    const box = q(`ol-${cfg.name.toLowerCase()}`);
    lines.push(`echo; echo '== Build image'
docker build -t ${box} . 2>&1 || return 1
echo; echo '== Jalankan container'
docker rm -f ${box} >/dev/null 2>&1 || true
ENVFILE=; [ -f .env ] && ENVFILE='--env-file .env'
docker run -d --name ${box} --restart unless-stopped ${cfg.port ? `-p ${q(`${cfg.port}:${cfg.port}`)}` : ''} $ENVFILE ${box} >/dev/null || return 1
sleep 6
if [ "$(docker inspect -f '{{.State.Running}} {{.RestartCount}}' ${box})" != 'true 0' ]; then echo 'Container mati lagi setelah dijalankan:'; docker logs --tail 30 ${box} 2>&1; return 1; fi${listens(cfg, `docker logs --tail 30 ${box}`)}
echo 'Jalan.'`);
  } else if (cfg.method === 'compose') {
    lines.push(`echo; echo '== docker compose up'
docker compose up -d --build 2>&1 || return 1
docker compose ps -q | xargs -r docker update --restart unless-stopped >/dev/null || return 1
sleep 6
if [ -n "$(docker compose ps -q --status restarting)" ]; then echo 'Ada container yang terus mati:'; docker compose logs --tail 30 2>&1; return 1; fi
echo 'Jalan.'`);
  }
  return `${AS_USER}\njalankan() {\n${lines.join('\n')}\n}`;
}

/** Kalau portnya diisi, aplikasi baru dianggap hidup setelah portnya bisa disambungi. */
const listens = (cfg, logs) => (cfg.port ? `
OPEN=; for i in 1 2 3 4 5 6 7 8 9 10; do if (exec 3<>/dev/tcp/127.0.0.1/${port(cfg.port)}) 2>/dev/null; then OPEN=1; break; fi; sleep 1; done
if [ -z "$OPEN" ]; then echo 'Port ${port(cfg.port)} tidak terbuka:'; ${logs} 2>&1; return 1; fi` : '');

const header = (app) => `${NODE_PATH}
mkdir -p ${STORE}; chown "$OL_USER" "$OL_HOME"/.onelink ${STORE} 2>/dev/null || true
cd ${q(app.dir)}
PREVF=${STORE}/${app.id}.prev`;

/** Tarik kode, build, jalankan ulang. Kalau gagal dan kodenya baru, versi lama dipasang lagi. */
function deployScript(app, cfg, token) {
  return withToken(token, `${header(app)}
${steps(app, cfg)}
OLD="$(G rev-parse HEAD 2>/dev/null || true)"
if G remote get-url origin >/dev/null 2>&1; then echo '== Ambil kode terbaru'; G pull --ff-only 2>&1; else echo 'Tidak ada remote, memakai kode yang ada di server.'; fi
NEW="$(G rev-parse HEAD 2>/dev/null || true)"
if jalankan; then
  if [ "$OLD" != "$NEW" ]; then echo "$OLD" > "$PREVF"; chown "$OL_USER" "$PREVF" 2>/dev/null || true; fi
  rm -f ${STORE}/${app.id}.changed
  touch ${STORE}/${app.id}.ok; chown "$OL_USER" ${STORE}/${app.id}.ok 2>/dev/null || true
  echo; echo 'Deploy selesai.'
else
  echo; echo '${FAIL}'
  if [ -n "$OLD" ] && [ "$OLD" != "$NEW" ]; then
    echo '== Kembali ke versi sebelumnya'
    if G reset --keep "$OLD" 2>&1 && jalankan; then echo; echo 'Deploy gagal. Versi sebelumnya sudah dijalankan lagi.'; else echo; echo 'Deploy gagal, dan versi sebelumnya juga tidak mau jalan.'; fi
  else echo 'Deploy gagal. Kode tidak berubah, jadi tidak ada versi lain untuk dikembalikan.'; fi
fi`);
}

function rollbackScript(app, cfg) {
  return withToken('', `${header(app)}
${steps(app, cfg)}
TARGET="$(cat "$PREVF")"; NOW="$(G rev-parse HEAD)"
echo "== Kembali ke $(G log -1 --format='%h %s' "$TARGET")"
G reset --keep "$TARGET" 2>&1
if jalankan; then echo "$NOW" > "$PREVF"; chown "$OL_USER" "$PREVF" 2>/dev/null || true; echo; echo 'Versi sebelumnya sudah jalan.'
else
  echo; echo '${FAIL}'; G reset --keep "$NOW" 2>&1; jalankan || true
  echo 'Versi sebelumnya tidak mau jalan, jadi dikembalikan ke versi tadi.'
fi`);
}

const BOOT_PM2 = `${NODE_PATH}
if [ -d /run/systemd/system ]; then env PATH="$PATH" "$(command -v pm2)" startup systemd -u "$OL_USER" --hp "$OL_HOME" >/dev/null; echo 'PM2 akan hidup lagi sendiri saat server dinyalakan ulang.'
else echo 'Server ini tidak memakai systemd, jadi PM2 perlu dinyalakan sendiri setelah reboot.'; fi`;
const BOOT_DOCKER = 'if [ -d /run/systemd/system ]; then systemctl enable --now docker >/dev/null 2>&1; fi';

const INSTALL_PM2 = `${NODE_PATH}
command -v npm >/dev/null 2>&1 || { echo 'Node.js belum terpasang di server ini.'; exit 1; }
if [ "$(stat -c %U "$(command -v npm)")" = "$OL_USER" ]; then sudo -H -u "$OL_USER" env PATH="$PATH" npm install -g pm2 2>&1
else npm install -g pm2 2>&1; fi`;

/** Halaman .env satu project: isinya baru diambil saat dibuka. */
function envView(dir, [name, content = ''] = []) {
  const current = fromBase64(content);
  const back = { label: 'Kembali', run: () => ({ params: {} }) };
  const edit = {
    label: 'Edit .env', kind: 'primary', submit: 'Simpan',
    fields: [{ key: 'content', label: `${dir}/.env`, type: 'area', rows: 14, value: current, placeholder: 'NAMA=nilai' }],
    run: (v) => {
      const next = String(v.content ?? '').replace(/\r\n/g, '\n').replace(/\n*$/, '\n');
      // Kalau .env di server berubah sejak dibuka, jangan ditimpa
      const check = name === '.env' ? `[ "$(base64 -w0 < .env)" = ${q(content)} ] || { echo '.env sudah berubah di server. Muat ulang dulu.'; exit 1; }` : `[ ! -f .env ] || { echo '.env sudah dibuat orang lain. Muat ulang dulu.'; exit 1; }`;
      return { script: `cd ${q(dir)}\n${check}\n(umask 077; printf '%s' ${q(next)} > .env)\nchmod 600 .env`, done: '.env disimpan. Deploy ulang supaya dipakai' };
    },
  };
  return {
    note: name === '.env' ? 'Simpan, lalu Deploy ulang supaya aplikasinya memakai isi yang baru.' : name ? `Belum ada .env. Isinya diambil dari ${name}.` : 'Belum ada .env di project ini.',
    sections: [{ rows: [], actions: [edit, back] }],
  };
}

export const deploy = {
  title: 'Deploy',
  root: false,
  token: true,
  load: ({ params = {} } = {}) => (params.env ? `cd ${q(path(params.env, 'Folder'))}
F=.env; [ -f "$F" ] || F=.env.example
if [ -f "$F" ]; then [ "$(stat -c %s "$F")" -le 65536 ] || { echo 'File .env terlalu besar untuk disunting di sini.'; exit 1; }; printf 'env\\t%s\\t%s\\n' "$F" "$(base64 -w0 < "$F")"; fi` : `${NODE_PATH}
for b in pm2 node npm docker; do if command -v $b >/dev/null 2>&1; then printf 'has\\t%s\\n' $b; fi; done
if docker info >/dev/null 2>&1; then printf 'dockerok\\tyes\\n'; fi
if command -v pm2 >/dev/null 2>&1; then printf 'pm2\\t%s\\n' ${PM2_LIST}; fi
if systemctl is-enabled "pm2-$(id -un)" >/dev/null 2>&1; then printf 'boot\\tyes\\n'; fi
find "$HOME" /var/www /srv /opt -maxdepth 3 \\( -name node_modules -o -name vendor -o -name dist -o -name build -o -name public -o -name target -o -name '.?*' \\) -prune -o -type f \\( ${FIND} \\) -print 2>/dev/null | sed 's:/[^/]*$::' | sort -u | head -n 40 | while read -r d; do
  files="$(cd "$d" && ls -1d ${MARKS} 2>/dev/null | tr '\\n' ' ')" || true
  pkg=''; if [ -f "$d/package.json" ]; then pkg="$(head -c 30000 "$d/package.json" | base64 -w0)"; fi
  id="$(printf '%s' "$d" | sha1sum | cut -c1-16)"
  cfg=''; if [ -f "$HOME/.onelink/deploy/$id.json" ]; then cfg="$(base64 -w0 < "$HOME/.onelink/deploy/$id.json")"; fi
  head=''; commit=''
  if [ -e "$d/.git" ]; then
    head="$(git -C "$d" status --porcelain=v1 -b 2>/dev/null | head -n1 | sed 's/^## //')" || true
    commit="$(git -C "$d" log -1 --format='%h %s' 2>/dev/null | tr '\\t' ' ' | cut -c1-80)" || true
  fi
  prev=''; if [ -f "$HOME/.onelink/deploy/$id.prev" ]; then prev=yes; fi
  ${AUTO_LOAD}
  printf 'proj\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\n' "$d" "$id" "$files" "$pkg" "$cfg" "$head" "$commit" "$prev" "$auto" "$st" "$ok"
done || true`),
  view(text, { token, params = {} }) {
    if (params.env) return envView(params.env, rows(text, 'env')[0]);
    const has = new Set(rows(text, 'has').map((r) => r[0]));
    const dockerOk = rows(text, 'dockerok').length > 0;
    const boot = rows(text, 'boot').length > 0;
    const apps = pm2Apps(text);
    const list = rows(text, 'proj').map(([dir, id, files = '', pkg = '', saved = '', head = '', commit = '', prev = '', auto = '', status = '', ok = '']) => {
      const app = { dir, id };
      const folder = dir.split('/').pop();
      const found = detect(files.trim().split(' '), b64json(pkg, {}));
      const cfg = b64json(saved, null);
      const run = cfg ?? { ...found, name: folder.replace(/[^A-Za-z0-9_.-]/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 40) || 'app', port: '' };
      const docker = run.method === 'docker' || run.method === 'compose';
      const root = docker && !dockerOk; // tanpa hak ke Docker, perintahnya perlu sudo
      const proc = run.method === 'pm2' ? apps.find((a) => a.name === run.name) : null;
      const job = (script, done) => ({ script, root, done, show: true, failMark: FAIL, timeout: 3_600_000 });
      const setup = {
        label: 'Atur deploy', submit: 'Simpan',
        fields: [
          { key: 'method', label: 'Dijalankan dengan', type: 'select', value: run.method, options: Object.entries(METHODS) },
          { key: 'name', label: 'Nama aplikasi', value: run.name },
          { key: 'install', label: 'Perintah pasang (boleh kosong)', value: run.install, optional: true },
          { key: 'build', label: 'Perintah build (boleh kosong)', value: run.build, optional: true },
          { key: 'start', label: 'Perintah jalan (untuk PM2)', value: run.start, optional: true },
          { key: 'port', label: 'Port aplikasi (boleh kosong)', value: run.port ?? '', optional: true },
        ],
        run: (v) => {
          const next = { method: v.method, name: String(v.name ?? '').trim(), install: String(v.install ?? '').trim(), build: String(v.build ?? '').trim(), start: String(v.start ?? '').trim(), port: String(v.port ?? '').trim() };
          must(METHODS[next.method], 'Pilih cara menjalankan.');
          must(APP.test(next.name), 'Nama aplikasi: huruf, angka, titik, garis, tanpa spasi.');
          must([next.install, next.build, next.start].every(oneLine), 'Tiap perintah harus satu baris.');
          must(next.method !== 'pm2' || next.start, 'PM2 perlu perintah jalan, mis. npm start.');
          if (next.port) next.port = String(port(next.port));
          const save = `mkdir -p ${STORE}; chmod 700 "$OL_HOME"/.onelink
printf '%s' ${q(JSON.stringify(next))} > ${STORE}/${id}.json
touch ${STORE}/${id}.changed`;
          const then = next.method === 'pm2' && !boot && has.has('pm2') ? { root: true, script: BOOT_PM2, show: true }
            : next.method === 'docker' || next.method === 'compose' ? { root: true, script: BOOT_DOCKER } : undefined;
          // Pengaturan berubah berarti belum teruji: deploy manual dulu sebelum jalan otomatis lagi
          const current = b64json(auto, null);
          const elevated = (next.method === 'docker' || next.method === 'compose') && !dockerOk;
          const update = current?.mode === 'deploy' && !elevated && !current.root
            ? `\n${autoInstall(app, next, { mode: current.mode, every: current.every, token: current.token ? checkToken(token) : '', root: false })}` : '';
          return { script: `${save}\nrm -f ${STORE}/${id}.ok${update}`, then, done: 'Pengaturan deploy disimpan' };
        },
      };
      const main = cfg
        ? { label: 'Deploy', kind: 'primary', confirm: `${run.name}: ambil kode terbaru, build, lalu jalankan ulang.`, run: () => job(deployScript(app, run, token), `${run.name} di-deploy`) }
        : setup;
      const env = { label: 'Edit .env', run: () => ({ params: { env: dir } }) };
      const watch = head ? autoInfo(app, cfg, { auto, status, token: String(token ?? '').trim(), dockerOk, deployed: ok === 'yes' }) : { actions: [], badge: '', line: '' };
      const actions = cfg ? [
        main,
        prev && { label: 'Kembali ke versi sebelumnya', confirm: `${run.name} dikembalikan ke commit sebelum deploy terakhir, lalu di-build ulang.`, run: () => job(rollbackScript(app, run), `${run.name} dikembalikan`) },
        run.method !== 'files' && { label: 'Log', run: () => ({ root, show: true, script: run.method === 'pm2' ? `${NODE_PATH}\npm2 logs ${q(run.name)} --lines 200 --nostream 2>&1`
          : run.method === 'docker' ? `docker logs --tail 200 ${q(`ol-${run.name.toLowerCase()}`)} 2>&1` : `cd ${q(dir)}\ndocker compose logs --tail 200 2>&1` }) },
        ...watch.actions,
        env,
        setup,
      ].filter(Boolean) : [setup, env, ...watch.actions];
      const state = !cfg ? '' : run.method !== 'pm2' ? 'siap' : !proc ? 'belum jalan' : proc.status === 'online' ? 'jalan' : 'mati';
      return {
        key: dir, icon: 'folder', title: folder, badge: watch.badge || state, main: main.label,
        hint: [[...new Set([found.tech, METHODS[run.method]])].join(', '), head && gitHead(head), watch.line].filter(Boolean).join('\n'),
        more: [dir, commit].filter(Boolean).join('\n'),
        actions,
      };
    });
    const missing = has.has('node') && !has.has('pm2');
    return {
      note: missing ? 'PM2 belum terpasang, jadi aplikasi Node belum bisa dijalankan dengannya.' : 'Tekan "Atur deploy" sekali per project, lalu cukup tekan "Deploy". Project baru diambil lewat halaman Git.',
      sections: [{
        rows: list,
        empty: 'Belum ada project di server ini. Clone dulu lewat halaman Git.',
        actions: missing ? [{ label: 'Pasang PM2', kind: 'primary', confirm: 'PM2 dipasang di server lewat npm.', run: () => ({ root: true, script: INSTALL_PM2, done: 'PM2 terpasang', show: true, timeout: 600_000 }) }] : undefined,
      }],
    };
  },
};

// ---------- Cek otomatis (jalan di server lewat cron) ----------

export const AUTO_MODES = { off: 'Mati', notify: 'Beri tahu', pull: 'Pull saja', deploy: 'Build & restart' };
const EVERY = { 5: '5 menit', 15: '15 menit', 60: '1 jam' };
const ROOT_DIR = '/var/lib/onelink-auto'; // milik root, untuk skrip yang perlu root (Docker tanpa hak akses)
const autoDir = (root) => (root ? ROOT_DIR : '"$OL_HOME"/.onelink/auto');

/** Fungsi bash `uji`: pasang dan build di salinan terpisah. Untuk Docker, image-nya juga dicoba dijalankan sebentar. */
function trial(app, cfg) {
  const lines = [cfg.install, cfg.build].filter(Boolean).map((c) => `U bash -o pipefail -c ${q(c)} 2>&1 || return 1`);
  if (cfg.method === 'docker') {
    const image = q(`ol-${cfg.name.toLowerCase()}-uji`);
    lines.push(`docker build -t ${image} . 2>&1 || return 1
docker rm -f ${image} >/dev/null 2>&1 || true
ENVFILE=; [ -f .env ] && ENVFILE='--env-file .env'
docker run -d --name ${image} $ENVFILE ${image} >/dev/null || return 1
sleep 6
STATE="$(docker inspect -f '{{.State.Running}}' ${image})"
[ "$STATE" = true ] || docker logs --tail 30 ${image} 2>&1
docker rm -f ${image} >/dev/null 2>&1 || true
[ "$STATE" = true ] || return 1`);
  } else if (cfg.method === 'compose') {
    lines.push(`docker compose -p ol-uji-${app.id} build 2>&1 || return 1
docker compose -p ol-uji-${app.id} down --rmi local >/dev/null 2>&1 || true`);
  }
  return `uji() {\n${lines.join('\n') || ':'}\n}`;
}
const MIGRATION = /migrat|db[ :]push|schema:(sync|update)/i;

/** Skrip yang dijalankan cron: ambil kabar dari remote, lalu beri tahu, pull, atau pull + build + restart. */
function autoBody(app, cfg, mode, root) {
  return `set -o pipefail
export LC_ALL=C.UTF-8
umask 022
${NODE_PATH}
D=${autoDir(root)}
S="$D/${app.id}.status"; LOG="$D/${app.id}.log"; BAD="$D/${app.id}.gagal"
if command -v flock >/dev/null 2>&1; then exec 9>"$D/${app.id}.lock"; flock -n 9 || exit 0; fi
catat() { printf '%s\\t%s\\t%s\\n' "$1" "$(date '+%d/%m %H:%M')" "$2" > "$S"; }
if [ -f "$LOG" ]; then tail -n 400 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"; fi
exec >>"$LOG" 2>&1
echo "--- $(date '+%F %T')"
unset OL_GH; if [ -f "$D/${app.id}.token" ]; then export OL_GH="$(cat "$D/${app.id}.token")"; fi
${GIT_FN}
cd ${q(app.dir)} || { catat gagal 'Folder project tidak ada'; exit 1; }
G fetch --quiet || { catat gagal 'Tidak bisa mengambil dari remote'; exit 1; }
N="$(G rev-list --count 'HEAD..@{u}')" || { catat gagal 'Branch ini tidak mengikuti remote'; exit 1; }
if [ "$N" = 0 ]; then catat sama 'Sudah yang terbaru'; exit 0; fi
${mode === 'notify' ? 'catat baru "$N commit baru"; exit 0' : ''}
if [ -n "$(G status --porcelain --untracked-files=no)" ]; then catat tahan "$N commit baru ditahan: ada perubahan di server yang belum di-commit"; exit 0; fi
TARGET="$(G rev-parse '@{u}')"
# Commit yang sudah pernah gagal tidak dicoba terus-menerus
[ "$(cat "$BAD" 2>/dev/null)" != "$TARGET" ] || exit 0
OLD="$(G rev-parse HEAD)"
${steps(app, cfg)}
${mode === 'deploy' ? `[ -f ${STORE}/${app.id}.ok ] || { catat tahan "$N commit baru ditahan: deploy sekali lewat tombol Deploy sampai berhasil"; exit 0; }
if G show "$TARGET:package.json" 2>/dev/null | grep -qiE '"(preinstall|install|postinstall|prebuild|build|postbuild|prestart|start|start:prod)"[[:space:]]*:[[:space:]]*"[^"]*(migrat|db[ :]push)'; then catat tahan "$N commit baru ditahan: build-nya menjalankan migrasi database, deploy manual saja"; exit 0; fi
STAGE="$OL_HOME"/.onelink/uji/${app.id}
echo '== Coba build di salinan terpisah'
U rm -rf "$STAGE"; U mkdir -p "$OL_HOME"/.onelink/uji
${trial(app, cfg)}
G clone -q --local . "$STAGE" && G -C "$STAGE" checkout -q --detach "$TARGET" || { catat gagal 'Tidak bisa membuat salinan untuk dicoba'; exit 1; }
# File pengaturan yang tidak ikut git, mis. .env, disalin juga
for f in .env .env.* */.env */.env.*; do if [ -f "$f" ]; then U mkdir -p "$STAGE/$(dirname "$f")"; U cp -p "$f" "$STAGE/$f"; fi; done
if ! ( cd "$STAGE" && uji ); then
  echo "$TARGET" > "$BAD"; U rm -rf "$STAGE"
  catat gagal 'Build versi baru gagal, versi lama tidak disentuh'; exit 1
fi
U rm -rf "$STAGE"
echo '== Lolos, pasang versi baru'` : ''}
G merge --ff-only "$TARGET" || { catat gagal 'Tidak bisa digabung maju, riwayatnya bercabang'; exit 1; }
if jalankan; then
  printf '%s\\n' "$OLD" | U tee ${STORE}/${app.id}.prev >/dev/null 2>&1 || true
  rm -f "$BAD" ${STORE}/${app.id}.changed
  catat terpasang "$N commit baru terpasang"
else
  echo "$TARGET" > "$BAD"
  if G reset --keep "$OLD" && jalankan; then catat gagal 'Versi baru gagal, versi lama tetap jalan'
  else catat gagal 'Versi baru gagal, dan versi lama tidak mau jalan'; fi
fi`;
}

/** Pasang atau cabut cek otomatis satu project di crontab. */
function autoInstall(app, cfg, { mode, every, token, root }) {
  const id = app.id;
  const remove = (dir, sudo) => `rm -f ${dir}/${id}.sh ${dir}/${id}.token ${dir}/${id}.status ${dir}/${id}.gagal ${dir}/${id}.lock 2>/dev/null || true
if command -v crontab >/dev/null 2>&1; then T="$(mktemp)"; ${sudo}crontab -l 2>/dev/null | grep -v '# onelink:${id}$' > "$T" || true; ${sudo}crontab - < "$T"; rm -f "$T"; fi`;
  // Pindah dari cron root ke cron pengguna (atau sebaliknya) tidak boleh meninggalkan jadwal lama
  const cleanOther = root ? remove('"$OL_HOME"/.onelink/auto', 'U ') : '';
  const settings = `${AS_USER}
U mkdir -p "$OL_HOME"/.onelink/auto
printf '%s' ${q(JSON.stringify({ mode, every, token: Boolean(token), root }))} | U tee "$OL_HOME"/.onelink/auto/${id}.json >/dev/null`;
  if (mode === 'off') return `${settings}\n${remove(autoDir(root), '')}\n${cleanOther}\necho 'Cek otomatis dimatikan.'`;
  const when = every === '60' ? '0 * * * *' : `*/${every} * * * *`;
  return `command -v crontab >/dev/null 2>&1 || { echo 'Server ini tidak punya crontab, jadi cek otomatis tidak bisa dipasang.'; exit 1; }
${NODE_PATH}
${settings}
${cleanOther}
SD=${autoDir(root)}
mkdir -p "$SD"
{ printf '#!/usr/bin/env bash\\nexport PATH=%q OL_HOME=%q OL_USER=%q\\n' "$PATH" "$OL_HOME" "$OL_USER"; printf '%s\\n' ${q(autoBody(app, cfg, mode, root))}; } > "$SD/${id}.sh"
chmod 700 "$SD/${id}.sh"
rm -f "$SD/${id}.token" "$SD/${id}.status" "$SD/${id}.gagal"
${token ? `(umask 077; printf '%s' ${q(token)} > "$SD/${id}.token")` : ':'}
T="$(mktemp)"; crontab -l 2>/dev/null | grep -v '# onelink:${id}$' > "$T" || true
printf '%s bash %q # onelink:${id}\\n' ${q(when)} "$SD/${id}.sh" >> "$T"
crontab - < "$T"; rm -f "$T"
pgrep -x cron >/dev/null 2>&1 || pgrep -x crond >/dev/null 2>&1 || echo 'Catatan: layanan cron belum jalan di server ini.'
echo 'Cek otomatis dipasang.'`;
}

/** Potongan skrip untuk membaca pengaturan dan kabar terakhir cek otomatis; `$id` sudah diisi. */
export const AUTO_LOAD = `ok=''; if [ -f "$HOME/.onelink/deploy/$id.ok" ]; then ok=yes; fi
  auto=''; if [ -f "$HOME/.onelink/auto/$id.json" ]; then auto="$(base64 -w0 < "$HOME/.onelink/auto/$id.json")"; fi
  st=''; for f in "$HOME/.onelink/auto/$id.status" ${ROOT_DIR}/"$id".status; do if [ -f "$f" ]; then st="$(head -n1 "$f" | base64 -w0)"; fi; done`;

/** Keterangan, tanda, dan tombol cek otomatis untuk satu project. `saved` = pengaturan deploy yang tersimpan. */
export function autoInfo(app, saved, { auto, status, token, dockerOk, deployed }) {
  const now = b64json(auto, null);
  const on = now && now.mode !== 'off';
  const [code, time, message] = status ? fromBase64(status).split('\t') : [];
  const root = (mode) => mode === 'deploy' && ['docker', 'compose'].includes(saved?.method) && !dockerOk;
  const fields = [
    { key: 'mode', label: 'Kalau ada commit baru', type: 'select', value: now?.mode ?? 'notify', options: Object.entries(AUTO_MODES) },
    { key: 'every', label: 'Dicek tiap', type: 'select', value: now?.every ?? '5', options: Object.entries(EVERY) },
    token && { key: 'keep', label: 'Simpan token GitHub di server, untuk repo pribadi', type: 'switch', value: Boolean(now?.token) },
  ].filter(Boolean);
  const actions = [
    {
      label: 'Cek otomatis', submit: 'Simpan',
      fields,
      ask: (v) => (v.mode === 'deploy' ? 'Tiap ada commit baru, server mencoba build di salinan terpisah, lalu memasang dan restart sendiri tanpa ditanya. Siapa pun yang bisa push ke branch ini ikut bisa menjalankan kode di server.' : undefined),
      run: (v) => {
        must(AUTO_MODES[v.mode] && EVERY[v.every], 'Pilih cara dan jaraknya.');
        must(v.mode !== 'deploy' || saved, 'Atur dulu project ini di halaman Deploy.');
        must(v.mode !== 'deploy' || deployed, 'Deploy sekali lewat tombol Deploy sampai berhasil dulu, baru bisa otomatis.');
        must(v.mode !== 'deploy' || ![saved.install, saved.build, saved.start].some((c) => MIGRATION.test(c ?? '')), 'Perintahnya menjalankan migrasi database, jadi tidak bisa dibuat otomatis.');
        const cfg = v.mode === 'deploy' ? saved : { method: 'files', name: 'app', install: '', build: '' };
        const elevated = root(v.mode) || Boolean(now?.root);
        const script = autoInstall(app, cfg, { mode: v.mode, every: v.every, token: v.keep ? checkToken(token) : '', root: root(v.mode) });
        return { root: elevated, script, done: v.mode === 'off' ? 'Cek otomatis dimatikan' : `Dicek tiap ${EVERY[v.every]}` };
      },
    },
    on && {
      label: 'Cek sekarang',
      run: () => ({ root: Boolean(now.root), show: true, timeout: 3_600_000, done: '', script: `D=${autoDir(now.root).replace('$OL_HOME', '$OL_HOME')}\nbash "$D/${app.id}.sh" || true\ntail -n 40 "$D/${app.id}.log"\necho\ncut -f3 "$D/${app.id}.status"` }),
    },
  ].filter(Boolean);
  return {
    actions,
    badge: { baru: 'ada update', tahan: 'update ditahan', gagal: 'cek gagal' }[code] ?? '',
    line: on ? `Otomatis tiap ${EVERY[now.every]}: ${message ? `${message.trim()} (${time})` : 'menunggu cek pertama'}` : '',
  };
}

// ---------- Domain dan SSL (Nginx) ----------

const DOMAIN = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/i;
const META = '# oneLink: ';
const domains = (text) => {
  const list = String(text ?? '').trim().toLowerCase().split(/[\s,]+/).filter(Boolean);
  must(list.length && list.every((d) => DOMAIN.test(d)), 'Isi nama domain, mis. contoh.com atau app.contoh.com.');
  return list;
};
const upstream = (v) => {
  const t = String(v ?? '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  if (/^\d+$/.test(t)) return `127.0.0.1:${port(t)}`;
  const m = t.match(/^([A-Za-z0-9.-]+|\[[0-9a-fA-F:]+\]):(\d+)$/);
  must(m, 'Isi tujuan sebagai IP:port, mis. 127.0.0.1:3000.');
  port(m[2]);
  return t;
};

const REGION = /^ *# oneLink:mulai[^\n]*\n[\s\S]*?^ *# oneLink:selesai$/gm;
const PATHNAME = /^(\/[A-Za-z0-9._~-]+)+$/;

/** "/api" dan "4000" menjadi jalur yang sudah diperiksa. */
function route(pathname, target, strip) {
  const p = String(pathname ?? '').trim().replace(/\/+$/, '');
  must(PATHNAME.test(p) && !p.split('/').includes('..'), 'Jalur diawali /, mis. /api.');
  return { path: p, target: upstream(target), strip: Boolean(strip) };
}
/** Satu baris "jalur = port" menjadi daftar jalur. Awalan jalur tidak diteruskan ke aplikasinya. */
export function routeLines(text) {
  const list = String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = l.match(/^(\S+)\s*(?:=|ke|\s)\s*(\S+)$/);
    must(m, `Baris "${l}" belum benar. Tulis mis. /api = 4000.`);
    return route(m[1], m[2], true);
  });
  must(new Set(list.map((r) => r.path)).size === list.length, 'Ada jalur yang ditulis dua kali.');
  return list;
}

const proxy = (location, url) => `    location ${location} {
        proxy_pass ${url};
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $http_connection;
    }`;

/** Bagian file yang diatur oneLink: tujuan utama dan jalur-jalurnya. Di luar penanda, suntingan sendiri tidak disentuh. */
function region(site) {
  const main = site.type === 'proxy' ? proxy('/', `http://${site.target}`) : `    root ${site.target};
    index index.html;
    location / {
        try_files $uri $uri/ ${site.spa ? '/index.html' : '=404'};
    }`;
  const extra = (site.paths ?? []).map((r) => proxy(`^~ ${r.path}/`, `http://${r.target}${r.strip ? '/' : ''}`));
  return `    # oneLink:mulai (ditulis ulang oleh app; tambahan sendiri taruh di luar penanda)\n${[main, ...extra].join('\n')}\n    # oneLink:selesai`;
}

/** Isi file situs Nginx yang baru, masih HTTP. */
export function siteConfig(site) {
  return `${META}${JSON.stringify(site)}
server {
    listen 80;
    listen [::]:80;
    server_name ${site.domains.join(' ')};

${region(site)}
}
`;
}

/** File situs yang sudah ada dengan tujuan atau jalur baru; bagian lain, termasuk SSL dari certbot, tetap. */
export function withSite(conf, site) {
  return conf.replace(/^# oneLink: .*$/m, () => `${META}${JSON.stringify(site)}`).replace(REGION, () => region(site));
}

/** Pasang sertifikat di file situs: ganti berkasnya kalau sudah HTTPS, atau pindahkan ke 443 dan alihkan HTTP. */
export function withCert(conf, base, names) {
  if (/^\s*ssl_certificate\s/m.test(conf)) {
    return conf.replace(/^(\s*ssl_certificate)\s+[^;]+;/gm, `$1 ${base}.crt;`).replace(/^(\s*ssl_certificate_key)\s+[^;]+;/gm, `$1 ${base}.key;`);
  }
  const moved = conf.replace(/^( *)listen 80;(?:\n *listen \[::\]:80;)?/m, `$1listen 443 ssl;\n$1listen [::]:443 ssl;\n$1ssl_certificate ${base}.crt;\n$1ssl_certificate_key ${base}.key;`);
  must(moved !== conf, 'File ini sudah diubah sendiri, jadi pasang sertifikatnya lewat "Edit file".');
  return `${moved.replace(/\n*$/, '\n')}
server {
    listen 80;
    listen [::]:80;
    server_name ${names.join(' ')};
    return 301 https://$host$request_uri;
}
`;
}

const RELOAD = `muat_ulang() { if [ -d /run/systemd/system ]; then systemctl reload-or-restart nginx; elif pgrep -x nginx >/dev/null; then nginx -s reload; else nginx; fi; sleep 1; }`;

/**
 * Ubah satu file situs dengan jaring pengaman: kalau `nginx -t` menolak, file dan tautannya kembali seperti semula.
 */
function changeSite(file, link, change) {
  return `${RELOAD}
F=${q(file)}; L=${q(link)}
B="$(mktemp -d)"; if [ -e "$F" ]; then cp -a "$F" "$B/file"; fi
HAD=0; if [ -n "$L" ] && [ -L "$L" ]; then HAD=1; fi
kembalikan() {
  if [ -e "$B/file" ]; then cp -a "$B/file" "$F"; else rm -f "$F"; fi
  if [ -n "$L" ]; then if [ "$HAD" = 1 ]; then ln -sfn "$F" "$L"; else rm -f "$L"; fi; fi
}
${change}
if ! nginx -t >"$B/uji" 2>&1; then kembalikan; cat "$B/uji"; echo 'Ditolak uji Nginx, semua dikembalikan seperti semula.'; rm -rf "$B"; exit 1; fi
muat_ulang
rm -rf "$B"`;
}
const write = (content) => `printf '%s' ${q(content)} > "$F"`;
/** Untuk file buatan oneLink: server tanpa IPv6 akan menolak baris [::], jadi dibuang di sana. */
const writeSite = (content) => `${write(content)}\n[ -f /proc/net/if_inet6 ] || sed -i '/^ *listen \\[::\\]/d' "$F"`;
const OPEN_WEB = `if command -v ufw >/dev/null 2>&1 && ufw status | grep -q '^Status: active'; then ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; fi`;
const INSTALL = (pkg) => `if command -v apt-get >/dev/null 2>&1; then apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y ${pkg} 2>&1 | tail -n 5
elif command -v dnf >/dev/null 2>&1; then dnf install -y ${pkg} 2>&1 | tail -n 5
else echo 'Pasang lewat Terminal: pengelola paket server ini tidak dikenali.'; exit 1; fi`;

export const nginx = {
  title: 'Domain dan SSL',
  root: true,
  load: () => `if command -v certbot >/dev/null 2>&1; then printf 'certbot\\tyes\\n'; fi
if command -v nginx >/dev/null 2>&1; then
  printf 'nginx\\t%s\\n' "$(nginx -v 2>&1 | sed 's:.*/::')"
  if out="$(nginx -t 2>&1)"; then printf 'test\\tok\\n'; else printf 'test\\t%s\\n' "$(printf '%s' "$out" | head -n 2 | tr '\\n\\t' '  ')"; fi
  if pgrep -x nginx >/dev/null 2>&1; then printf 'running\\tyes\\n'; fi
  dir=/etc/nginx/conf.d; en=''
  if [ -d /etc/nginx/sites-available ]; then dir=/etc/nginx/sites-available; en=/etc/nginx/sites-enabled; fi
  printf 'dir\\t%s\\t%s\\n' "$dir" "$en"
  for f in "$dir"/*; do
    [ -f "$f" ] || continue
    n="\${f##*/}"; on=yes
    if [ -n "$en" ]; then [ -e "$en/$n" ] || on=no; else case "$n" in *.conf) ;; *.conf.off) on=no ;; *) continue ;; esac; fi
    crt="$(awk '$1=="ssl_certificate"{gsub(";","",$2); print $2; exit}' "$f")"
    until=''; if [ -n "$crt" ] && [ -f "$crt" ]; then until="$(openssl x509 -enddate -noout -in "$crt" 2>/dev/null | cut -d= -f2)" || true; fi
    printf 'site\\t%s\\t%s\\t%s\\t%s\\n' "$n" "$on" "$until" "$(head -c 65536 "$f" | base64 -w0)"
  done
fi`,
  view(text) {
    const version = rows(text, 'nginx')[0]?.[0];
    if (!version) {
      return {
        note: 'Nginx belum terpasang di server ini.',
        sections: [{ rows: [], actions: [{ label: 'Pasang Nginx', kind: 'primary', confirm: 'Nginx dipasang di server.', run: () => ({ root: true, script: INSTALL('nginx'), done: 'Nginx terpasang', show: true, timeout: 600_000 }) }] }],
      };
    }
    const [dir, enabled = ''] = rows(text, 'dir')[0] ?? ['/etc/nginx/conf.d'];
    const certbot = rows(text, 'certbot').length > 0;
    const test = rows(text, 'test')[0]?.[0];
    const running = rows(text, 'running').length > 0;
    const linkOf = (name) => (enabled ? `${enabled}/${name}` : '');

    const list = rows(text, 'site').map(([name, on, until = '', content = '']) => {
      const conf = fromBase64(content);
      const file = `${dir}/${name}`;
      const link = linkOf(name);
      const site = conf.startsWith(META) ? json(conf.slice(META.length, conf.indexOf('\n')), null) : null;
      const names = [...new Set([...conf.matchAll(/^\s*server_name\s+([^;]+);/gm)].flatMap((m) => m[1].split(/\s+/)).filter((d) => DOMAIN.test(d)))];
      const target = site ? [site.target, ...(site.paths ?? []).map((r) => `${r.path} ke ${r.target}`)].join(', ') : conf.match(/^\s*proxy_pass\s+([^;]+);/m)?.[1] ?? conf.match(/^\s*root\s+([^;]+);/m)?.[1] ?? '';
      const ssl = /^\s*ssl_certificate\s/m.test(conf);
      const end = until ? new Date(until) : null;
      const expires = end && !Number.isNaN(end.getTime()) ? `SSL sampai ${end.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'][end.getMonth()]} ${end.getFullYear()}` : '';
      // Kalau file di server sudah berubah sejak dibaca, jangan ditimpa
      const unchanged = `[ "$(base64 -w0 < "$F")" = ${q(content)} ] || { echo 'File sudah berubah di server. Muat ulang dulu.'; exit 1; }`;
      const rewrite = (next, done, how = writeSite) => ({ root: true, done, script: changeSite(file, link, `${unchanged}\n${how(next)}`) });
      // Tombol jalur hanya muncul kalau bagian yang diatur app belum disunting sendiri, supaya suntingan itu tidak hilang
      const managed = Boolean(site) && (conf.match(REGION) ?? []).length > 0 && conf.match(REGION).every((part) => part === region(site));
      const paths = site?.paths ?? [];
      const actions = [
        managed && {
          label: 'Tambah jalur', submit: 'Tambah',
          fields: [
            { key: 'path', label: 'Jalur di domain ini', placeholder: '/api' },
            { key: 'target', label: 'Teruskan ke: port atau IP:port', placeholder: '4000' },
            { key: 'strip', label: 'Buang awalan jalur sebelum diteruskan', type: 'switch', value: true },
          ],
          run: (v) => {
            const next = route(v.path, v.target, v.strip);
            return rewrite(withSite(conf, { ...site, paths: [...paths.filter((r) => r.path !== next.path), next] }), `${next.path} diteruskan ke ${next.target}`);
          },
        },
        managed && paths.length > 0 && {
          label: 'Hapus jalur', submit: 'Hapus',
          fields: [{ key: 'path', label: 'Jalur', type: 'select', value: paths[0].path, options: paths.map((r) => [r.path, r.path]) }],
          run: (v) => rewrite(withSite(conf, { ...site, paths: paths.filter((r) => r.path !== v.path) }), `Jalur ${v.path} dihapus`),
        },
        managed && {
          label: 'Ubah tujuan', submit: 'Simpan',
          fields: [{ key: 'target', label: site.type === 'proxy' ? 'Port atau IP:port aplikasi' : 'Folder situs', value: site.target }],
          run: (v) => {
            const next = site.type === 'proxy' ? upstream(v.target) : path(v.target, 'Folder');
            must(!/[\s;{}]/.test(next), 'Tidak boleh berisi spasi, titik koma, atau kurung.');
            return rewrite(withSite(conf, { ...site, target: next }), `Diteruskan ke ${next}`);
          },
        },
        {
          label: 'Edit file', submit: 'Simpan',
          fields: [{ key: 'content', label: file, type: 'area', rows: 18, value: conf }],
          run: (v) => {
            const next = String(v.content ?? '').replace(/\r\n/g, '\n');
            must(next.trim(), 'File tidak boleh kosong.');
            return rewrite(next.endsWith('\n') ? next : `${next}\n`, 'Tersimpan, lolos uji, dan Nginx dimuat ulang', write);
          },
        },
        !ssl && names.length > 0 && {
          label: 'Pasang SSL gratis', submit: 'Pasang',
          fields: [
            { key: 'email', label: 'Email untuk Let’s Encrypt', placeholder: 'kamu@contoh.com' },
            { key: 'agree', label: 'Aku menyetujui ketentuan Let’s Encrypt (letsencrypt.org/repository)', type: 'switch' },
          ],
          run: (v) => {
            must(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v.email ?? '').trim()), 'Isi email yang benar.');
            must(v.agree, 'Nyalakan persetujuan ketentuan Let’s Encrypt dulu.');
            must(certbot, 'Certbot belum terpasang. Pasang dulu lewat tombol di atas.');
            return { root: true, script: `${OPEN_WEB}\ncertbot --nginx ${names.map((d) => `-d ${q(d)}`).join(' ')} --non-interactive --agree-tos -m ${q(v.email.trim())} --redirect 2>&1`, done: 'SSL terpasang', show: true, timeout: 600_000 };
          },
        },
        names.length > 0 && {
          label: 'Sertifikat sendiri', submit: 'Pasang',
          fields: [
            { key: 'cert', label: 'Sertifikat (PEM), mis. Cloudflare Origin', type: 'area', rows: 6, placeholder: '-----BEGIN CERTIFICATE-----' },
            { key: 'key', label: 'Kunci privat sertifikat (PEM)', type: 'area', rows: 6, placeholder: '-----BEGIN PRIVATE KEY-----' },
          ],
          run: (v) => {
            const cert = String(v.cert ?? '').replace(/\r\n/g, '\n').trim();
            const key = String(v.key ?? '').replace(/\r\n/g, '\n').trim();
            must(/^-----BEGIN CERTIFICATE-----\n[\s\S]+-----END CERTIFICATE-----$/.test(cert), 'Tempel sertifikat lengkap, dari BEGIN sampai END.');
            must(/^-----BEGIN ((RSA|EC) )?PRIVATE KEY-----\n[\s\S]+PRIVATE KEY-----$/.test(key), 'Tempel kunci privat lengkap dan tidak berkata sandi.');
            const base = `/etc/nginx/ssl/${names[0]}`;
            const next = withCert(conf, base, names);
            return { root: true, done: 'Sertifikat dipasang, lolos uji, dan Nginx dimuat ulang', script: `install -d -m 700 /etc/nginx/ssl
T="$(mktemp -d)"; chmod 700 "$T"
printf '%s\\n' ${q(cert)} > "$T/crt"; printf '%s\\n' ${q(key)} > "$T/key"
[ "$(openssl x509 -noout -pubkey -in "$T/crt" 2>/dev/null)" = "$(openssl pkey -pubout -in "$T/key" 2>/dev/null)" ] || { rm -rf "$T"; echo 'Sertifikat dan kuncinya tidak cocok, tidak ada yang diubah.'; exit 1; }
for x in crt key; do if [ -f ${q(base)}.$x ]; then cp -a ${q(base)}.$x "$T/lama.$x"; fi; install -m 600 "$T/$x" ${q(base)}.$x; done
${OPEN_WEB}
( ${changeSite(file, link, `${unchanged}\n${writeSite(next)}`)} ) || { for x in crt key; do if [ -f "$T/lama.$x" ]; then cp -a "$T/lama.$x" ${q(base)}.$x; else rm -f ${q(base)}.$x; fi; done; rm -rf "$T"; exit 1; }
rm -rf "$T"` };
          },
        },
        on === 'yes'
          ? { label: 'Nonaktifkan', confirm: `${names[0] ?? name} tidak dilayani lagi sampai diaktifkan.`, run: () => ({ root: true, done: 'Situs dinonaktifkan', script: enabled ? changeSite(file, link, 'rm -f "$L"') : `${RELOAD}\nmv ${q(file)} ${q(`${file}.off`)}\nmuat_ulang` }) }
          : { label: 'Aktifkan', run: () => ({ root: true, done: 'Situs diaktifkan', script: enabled ? changeSite(file, link, 'ln -sfn "$F" "$L"') : `${changeSite(file.replace(/\.off$/, ''), '', `cp -a ${q(file)} "$F"`)}\nrm -f ${q(file)}` }) },
        {
          label: 'Hapus situs', kind: 'danger', confirm: `File ${file} dihapus. Folder aplikasi dan sertifikatnya tidak disentuh.`,
          run: () => ({ root: true, done: 'Situs dihapus', script: changeSite(file, link, 'rm -f "$F"; if [ -n "$L" ]; then rm -f "$L"; fi') }),
        },
      ].filter(Boolean);
      return {
        key: name, icon: ssl ? 'lock' : 'wifi', title: names[0] ?? name, badge: on !== 'yes' ? 'nonaktif' : ssl ? 'HTTPS' : 'HTTP',
        hint: [target ? `ke ${target}` : 'pengaturan sendiri', expires, site && !managed && 'Sudah disunting sendiri, jadi jalurnya diatur lewat Edit file'].filter(Boolean).join('\n'),
        more: file,
        actions,
      };
    });

    const actions = [
      {
        label: 'Tambah domain', kind: 'primary', submit: 'Tambah',
        fields: [
          { key: 'domain', label: 'Domain', placeholder: 'contoh.com www.contoh.com' },
          { key: 'type', label: 'Jenis', type: 'select', value: 'proxy', options: [['proxy', 'Ke aplikasi'], ['static', 'Situs statis']] },
          { key: 'target', label: 'Ke aplikasi: IP:port tujuan', value: '127.0.0.1:3000', optional: true },
          { key: 'root', label: 'Situs statis: folder', placeholder: '/var/www/contoh', optional: true },
          { key: 'paths', label: 'Jalur ke port lain (boleh kosong), mis. /api = 4000', type: 'area', rows: 3, optional: true, placeholder: '/api = 4000' },
          { key: 'spa', label: 'Aplikasi satu halaman (React, Vue)', type: 'switch' },
        ],
        run: (v) => {
          const list2 = domains(v.domain);
          must(['proxy', 'static'].includes(v.type), 'Pilih jenis situs.');
          const site = { type: v.type, domains: list2, target: v.type === 'proxy' ? upstream(v.target) : path(v.root, 'Folder'), spa: v.type === 'static' && Boolean(v.spa), paths: routeLines(v.paths) };
          must(v.type === 'proxy' || !/[\s;{}]/.test(site.target), 'Nama folder tidak boleh berisi spasi, titik koma, atau kurung.');
          const name = enabled ? list2[0] : `${list2[0]}.conf`;
          const file = `${dir}/${name}`;
          const script = `${OPEN_WEB}\n[ ! -e ${q(file)} ] || { echo 'Situs untuk domain itu sudah ada.'; exit 1; }
${changeSite(file, linkOf(name), `${writeSite(siteConfig(site))}\nif [ -n "$L" ]; then ln -sfn "$F" "$L"; fi`)}`;
          return { root: true, script, done: `${list2[0]} aktif` };
        },
      },
      { label: 'Uji dan muat ulang', run: () => ({ root: true, script: `${RELOAD}\nnginx -t 2>&1\nmuat_ulang`, done: 'Lolos uji, Nginx dimuat ulang', show: true }) },
      { label: 'Restart Nginx', confirm: 'Situs terputus sebentar selama Nginx dinyalakan ulang.', run: () => ({ root: true, script: `nginx -t 2>&1\nif [ -d /run/systemd/system ]; then systemctl restart nginx; else nginx -s stop 2>/dev/null || true; sleep 1; nginx; fi`, done: 'Nginx dinyalakan ulang' }) },
      !certbot && { label: 'Pasang certbot', confirm: 'Certbot dipasang di server, untuk SSL gratis dari Let’s Encrypt.', run: () => ({ root: true, script: INSTALL('certbot python3-certbot-nginx'), done: 'Certbot terpasang', show: true, timeout: 600_000 }) },
    ].filter(Boolean);

    return {
      note: test && test !== 'ok' ? `Pengaturan Nginx sekarang gagal uji: ${test}` : `Nginx ${version} ${running ? 'jalan' : 'mati'}. Tiap perubahan diuji dulu; kalau gagal, dikembalikan.`,
      sections: [{ rows: list, empty: 'Belum ada situs.', actions }],
    };
  },
};

// ---------- Layanan: PM2, Docker, systemd ----------

const PROTECTED = /^(ssh|sshd|systemd-networkd|NetworkManager|networking|dbus)([.@]|$)/;
const NOISE = /^(systemd-|getty@|serial-getty@|user@|user-runtime-dir@|dbus|polkit|ModemManager|multipathd|udisks2|unattended-upgrades|plymouth|keyboard-setup|console-setup|setvtrgb|apparmor|kmod|cloud-)/;
const UNIT = /^[\w@.\\:-]+\.service$/;

export const services = {
  title: 'Layanan',
  root: true,
  load: () => `${NODE_PATH}
if [ -d /run/systemd/system ] && command -v systemctl >/dev/null 2>&1; then
  printf 'systemd\\tyes\\n'
  systemctl list-units --type=service --all --no-legend --plain --no-pager | awk '{u=$1; a=$3; s=$4; $1=$2=$3=$4=""; sub(/^ +/,""); print "unit\\t"u"\\t"a"\\t"s"\\t"$0}'
  systemctl list-unit-files --type=service --state=enabled --no-legend --plain --no-pager | awk '{print "enabled\\t"$1}'
fi
if command -v docker >/dev/null 2>&1; then docker ps -a --format '{{.Names}}\\t{{.State}}\\t{{.Status}}\\t{{.Image}}' 2>/dev/null | sed 's/^/ctr\\t/' || true; fi
if command -v pm2 >/dev/null 2>&1; then
  printf 'pm2\\t%s\\n' "$(sudo -H -u "$OL_USER" env PATH="$PATH" pm2 jlist 2>/dev/null | sed -n '/^\\[\\({\\|\\]\\)/,$p' | base64 -w0)" || true
fi`,
  view(text) {
    const sections = [];
    const logs = (script, root) => ({ label: 'Log', run: () => ({ root, script, show: true }) });
    const apps = pm2Apps(text);
    if (apps.length) {
      sections.push({
        title: 'PM2',
        rows: apps.map((a) => {
          const pm2 = (label, verb, done, extra) => ({ label, ...extra, run: () => ({ root: false, done, script: `${NODE_PATH}\npm2 ${verb} ${q(a.name)} >/dev/null\npm2 save >/dev/null` }) });
          const on = a.status === 'online';
          return {
            key: `pm2:${a.name}`, icon: 'bolt', title: a.name, badge: on ? 'jalan' : 'mati',
            hint: `${on ? `Memakai ${formatSize(a.memory)}` : ({ errored: 'Berhenti karena error', stopped: 'Dihentikan' })[a.status] ?? a.status}${a.restarts ? `, sudah ${a.restarts} kali restart` : ''}${a.cwd ? `\n${a.cwd}` : ''}`,
            actions: [
              on ? pm2('Restart', 'restart', `${a.name} dinyalakan ulang`) : pm2('Mulai', 'restart', `${a.name} dijalankan`),
              on && pm2('Hentikan', 'stop', `${a.name} dihentikan`, { kind: 'danger', confirm: `${a.name} berhenti sampai dimulai lagi.` }),
              logs(`${NODE_PATH}\npm2 logs ${q(a.name)} --lines 200 --nostream 2>&1`, false),
              pm2('Hapus dari PM2', 'delete', `${a.name} dihapus dari PM2`, { kind: 'danger', confirm: `${a.name} dihapus dari daftar PM2. Foldernya tidak disentuh.` }),
            ].filter(Boolean),
          };
        }),
      });
    }
    const boxes = rows(text, 'ctr');
    if (boxes.length) {
      sections.push({
        title: 'Docker',
        rows: boxes.map(([name, state, status, image]) => {
          const docker = (label, verb, done, extra) => ({ label, ...extra, run: () => ({ root: true, done, script: `docker ${verb} ${q(name)} >/dev/null` }) });
          const on = state === 'running';
          return {
            key: `docker:${name}`, icon: 'apps', title: name, badge: on ? 'jalan' : 'mati', hint: `${image}\n${status}`,
            actions: [
              on ? docker('Restart', 'restart', `${name} dinyalakan ulang`) : docker('Mulai', 'start', `${name} dijalankan`),
              on && docker('Hentikan', 'stop', `${name} dihentikan`, { kind: 'danger', confirm: `Container ${name} berhenti sampai dimulai lagi.` }),
              logs(`docker logs --tail 200 ${q(name)} 2>&1`, true),
              !on && docker('Hapus container', 'rm', `${name} dihapus`, { kind: 'danger', confirm: `Container ${name} dihapus. Datanya di dalam container ikut hilang.` }),
            ].filter(Boolean),
          };
        }),
      });
    }
    if (rows(text, 'systemd').length) {
      const enabled = new Set(rows(text, 'enabled').map((r) => r[0]));
      const rank = { failed: 0, active: 1, activating: 1 };
      const units = rows(text, 'unit').filter(([u, active]) => UNIT.test(u) && (active === 'failed' || (!NOISE.test(u) && (active === 'active' || enabled.has(u)))))
        .sort((a, b) => (rank[a[1]] ?? 2) - (rank[b[1]] ?? 2) || a[0].localeCompare(b[0]));
      sections.push({
        title: 'Layanan sistem',
        rows: units.map(([unit, active, sub, description = '']) => {
          const name = unit.replace(/\.service$/, '');
          const sys = (label, verb, done, extra) => ({ label, ...extra, run: () => ({ root: true, done, script: `systemctl ${verb} ${q(unit)}` }) });
          const on = active === 'active';
          const log = logs(`journalctl -u ${q(unit)} -n 200 --no-pager 2>&1`, true);
          return {
            key: unit, icon: 'settings', title: name, badge: active === 'failed' ? 'gagal' : on ? (sub === 'exited' ? 'selesai' : 'jalan') : 'mati',
            hint: `${description}${enabled.has(unit) ? ', ikut menyala saat boot' : ''}`,
            actions: PROTECTED.test(unit) ? [log] : [
              on ? sys('Restart', 'restart', `${name} dinyalakan ulang`) : sys('Mulai', 'start', `${name} dijalankan`),
              on && sys('Hentikan', 'stop', `${name} dihentikan`, { kind: 'danger', confirm: `${name} berhenti sampai dimulai lagi.` }),
              log,
              enabled.has(unit) ? sys('Jangan nyalakan saat boot', 'disable', `${name} tidak lagi menyala saat boot`) : sys('Nyalakan saat boot', 'enable', `${name} akan menyala saat boot`),
            ].filter(Boolean),
          };
        }),
      });
    }
    const failed = rows(text, 'unit').filter((r) => r[1] === 'failed').length;
    return {
      note: failed ? `${failed} layanan sistem gagal jalan.` : rows(text, 'systemd').length ? 'SSH dan jaringan hanya bisa dilihat lognya, supaya kamu tidak terkunci.' : '',
      sections: sections.length ? sections : [{ rows: [], empty: 'Tidak ada PM2, Docker, atau systemd yang bisa dibaca di server ini.' }],
    };
  },
};
