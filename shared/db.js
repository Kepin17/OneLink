// Manajemen database: masuk dengan user dan kata sandi database, lalu lihat isinya dan jalankan query.
// MySQL/MariaDB, PostgreSQL, MongoDB, Redis, dan SQLite, di server langsung atau di container Docker.
// Kata sandi dikirim lewat stdin dan variabel lingkungan, tidak pernah jadi argumen perintah.
import { must, oneLine, port, q, rows } from './shell.js';

export const ENGINES = {
  mysql: { label: 'MySQL / MariaDB', port: '3306', user: 'root' },
  postgres: { label: 'PostgreSQL', port: '5432', user: 'postgres' },
  mongo: { label: 'MongoDB', port: '27017', user: '' },
  redis: { label: 'Redis', port: '6379', user: '' },
  sqlite: { label: 'SQLite', port: '', user: '' },
};
const PAGE = 100;
/** Perintah yang mengubah data: ditanyakan dulu sebelum dijalankan. */
const CHANGES = /\b(drop|delete|truncate|update|alter|insert|replace|create|rename|grant|revoke|flushall|flushdb|del|unlink|set|hset|hdel|lpush|rpush|sadd|srem|zadd|zrem|expire|remove|deleteOne|deleteMany|updateOne|updateMany|insertOne|insertMany)\b/i;

const sqlName = (engine, name) => (engine === 'mysql' ? `\`${String(name).replace(/`/g, '``')}\`` : `"${String(name).replace(/"/g, '""')}"`);
/** "skema.tabel" dari PostgreSQL menjadi "skema"."tabel". */
const tableName = (engine, name) => (engine === 'postgres' ? String(name).split('.').map((p) => sqlName(engine, p)).join('.') : sqlName(engine, name));
const json = (v) => JSON.stringify(v);

/**
 * Klien database sebagai {setup, cmd}: `setup` menyiapkan kata sandi di lingkungan, `cmd` menjalankan klien yang membaca stdin.
 * `where`: {engine, container, login, db}. `list`: keluaran dipisah tab, tanpa judul.
 */
function cli(where, { list = false, db = where.db } = {}) {
  const { engine, container, login = {} } = where;
  const { user = '', password = '', host = 'localhost', port: at = ENGINES[engine]?.port } = login;
  const inside = (env) => (container ? `docker exec -i ${env ? `-e ${env} ` : ''}${q(container)} ` : '');
  const net = (flag) => (container ? '' : `-h ${q(host)} ${flag} ${q(at)} `);
  const tab = `"$(printf '\\t')"`;
  if (engine === 'mysql') {
    const find = container ? `CLI="$(docker exec ${q(container)} sh -c 'command -v mysql || command -v mariadb')"` : 'CLI=mysql; command -v mysql >/dev/null 2>&1 || CLI=mariadb';
    return { setup: `export MYSQL_PWD=${q(password)}\n${find}`, cmd: `${inside('MYSQL_PWD')}"$CLI" --default-character-set=utf8mb4 ${list ? '-N -B' : '-t'} ${net('-P')}-u ${q(user)} ${db ? q(db) : ''}` };
  }
  if (engine === 'postgres') {
    return { setup: `export PGPASSWORD=${q(password)}`, cmd: `${inside('PGPASSWORD')}psql -X -v ON_ERROR_STOP=1 -P pager=off ${list ? `-At -F ${tab} ` : ''}${net('-p')}-U ${q(user)} -d ${q(db || 'postgres')}` };
  }
  if (engine === 'redis') {
    return { setup: password ? `export REDISCLI_AUTH=${q(password)}` : 'unset REDISCLI_AUTH', cmd: `${inside(password ? 'REDISCLI_AUTH' : '')}redis-cli ${net('-p')}${user ? `--user ${q(user)} ` : ''}${db ? `-n ${Number(db)}` : ''}` };
  }
  if (engine === 'mongo') return { setup: ':', cmd: `${inside('')}mongosh --quiet --nodb --file /dev/stdin` };
  return { setup: ':', cmd: `sqlite3 -bail ${list ? `-separator ${tab}` : '-header -column'} ${q(where.db)}` };
}

/** Potongan bash yang menjalankan `input` di klien database. */
export function client(where, input, options = {}) {
  const { setup, cmd } = cli(where, options);
  let text = input;
  if (where.engine === 'mongo') {
    // Alamat berisi kata sandi ikut di dalam skrip lewat stdin, bukan di argumen perintah
    const { user = '', password = '', host = 'localhost', port: at = ENGINES.mongo.port } = where.login ?? {};
    const auth = user ? `${encodeURIComponent(user)}:${encodeURIComponent(password)}@` : '';
    const uri = `mongodb://${auth}${where.container ? '127.0.0.1:27017' : `${host}:${at}`}/${encodeURIComponent((options.db ?? where.db) || 'test')}${user ? '?authSource=admin' : ''}`;
    text = `const db = connect(${json(uri)});\n${input}`;
  }
  return `${setup}\nprintf '%s\\n' ${q(text)} | ${cmd} 2>&1`;
}

/** Perintah pertama sesudah login: gagal berarti user, kata sandi, atau alamatnya salah. */
function ping(where) {
  if (where.engine === 'redis') return `OUT="$(${client(where, 'PING')})" || true\n[ "$(printf '%s' "$OUT" | tail -n 1)" = PONG ] || { echo "$OUT"; exit 1; }`;
  if (where.engine === 'mongo') return client(where, 'db.runCommand({ ping: 1 })');
  return client(where, 'SELECT 1;', { list: true });
}

const LIST_DB = {
  mysql: 'SHOW DATABASES;',
  postgres: 'SELECT datname, pg_size_pretty(pg_database_size(datname)) FROM pg_database WHERE NOT datistemplate AND has_database_privilege(datname, \'CONNECT\') ORDER BY 1;',
  redis: 'INFO keyspace',
  mongo: 'db.adminCommand({ listDatabases: 1 }).databases.forEach((d) => print(d.name + "\\t" + d.sizeOnDisk))',
};
const LIST_TABLE = {
  mysql: "SELECT table_name, COALESCE(table_rows, 0), COALESCE(ROUND((data_length + index_length) / 1024), 0) FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY 1;",
  postgres: "SELECT n.nspname || '.' || c.relname, GREATEST(c.reltuples::bigint, 0), pg_total_relation_size(c.oid) / 1024 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('r','p','v','m') AND n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' ORDER BY 1;",
  sqlite: "SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY 1;",
  mongo: 'db.getCollectionNames().forEach((c) => print(c + "\\t" + db.getCollection(c).estimatedDocumentCount()))',
};

/** Nama dan jenis 200 key pertama. */
function redisList(where) {
  const { setup, cmd } = cli(where);
  return `${setup}
{ ${cmd} --scan 2>/dev/null </dev/null | head -n 200 || true; } | while IFS= read -r k; do
  printf 'item\\t%s\\t%s\\n' "$k" "$(${cmd} TYPE "$k" </dev/null 2>/dev/null)"
done`;
}

const size = (kb) => (Number(kb) >= 1024 ? `${(Number(kb) / 1024).toFixed(1)} MB` : `${Number(kb)} KB`);

export const database = {
  title: 'Database',
  root: false,
  secrets: ['db'],
  load: ({ params = {} }) => {
    const { engine, db } = params;
    if (!engine) {
      return `for c in mysql mariadb psql mongosh redis-cli sqlite3 docker; do if command -v $c >/dev/null 2>&1; then printf 'has\\t%s\\n' $c; fi; done
if docker ps >/dev/null 2>&1; then docker ps --format '{{.Names}}\\t{{.Image}}' | grep -Ei '(mysql|mariadb|postgres|mongo|redis)' | sed 's/^/box\\t/' || true; elif command -v docker >/dev/null 2>&1; then printf 'nodocker\\tyes\\n'; fi
if command -v sqlite3 >/dev/null 2>&1; then
  find "$HOME" /var/www /srv /opt -maxdepth 4 \\( -name node_modules -o -name '.?*' \\) -prune -o -type f \\( -name '*.sqlite' -o -name '*.sqlite3' -o -name '*.db' \\) -print 2>/dev/null | head -n 30 | while IFS= read -r f; do
    if [ "$(head -c 15 "$f" 2>/dev/null)" = 'SQLite format 3' ]; then printf 'file\\t%s\\n' "$f"; fi
  done || true
fi`;
    }
    if (engine === 'redis' && db !== undefined && db !== '') return redisList(params);
    const level = engine === 'sqlite' || db ? LIST_TABLE : LIST_DB;
    return `OUT="$(
${client(params, level[engine], { list: true })}
)" || { echo "$OUT"; exit 1; }
printf '%s\\n' "$OUT" | sed 's/^/item\\t/'`;
  },

  view(text, { params = {}, saved = {} }) {
    const { engine, container = '', db, login } = params;
    const go = (next) => ({ params: next });
    const keep = (value) => ({ secret: 'db', value: json(value) });
    const show = (where, input, options) => ({ script: client(where, input, options), show: true, done: '', timeout: 120_000 });
    const change = (where, input, done, options) => ({ script: client(where, input, options), done, show: true, timeout: 120_000 });

    // ----- pilih database -----
    if (!engine) {
      const has = new Set(rows(text, 'has').map((r) => r[0]));
      const found = [];
      if (has.has('mysql') || has.has('mariadb')) found.push(['mysql', '']);
      if (has.has('psql')) found.push(['postgres', '']);
      if (has.has('mongosh')) found.push(['mongo', '']);
      if (has.has('redis-cli')) found.push(['redis', '']);
      for (const [name, image = ''] of rows(text, 'box')) {
        const kind = /mysql|mariadb/i.test(image) ? 'mysql' : /postgres/i.test(image) ? 'postgres' : /mongo/i.test(image) ? 'mongo' : 'redis';
        found.push([kind, name]);
      }
      const list = found.map(([kind, box]) => {
        const key = `${kind}:${box}`;
        const stored = saved[key];
        const where = { engine: kind, container: box };
        const enter = (value, remember) => {
          const at = { ...where, login: value };
          const next = { ...saved };
          if (remember) next[key] = value; else delete next[key];
          return { script: ping(at), params: at, ...keep(next), done: '' };
        };
        const form = {
          label: 'Masuk', submit: 'Masuk',
          fields: [
            kind !== 'redis' && kind !== 'mongo' && { key: 'user', label: 'User database', value: stored?.user ?? ENGINES[kind].user },
            (kind === 'redis' || kind === 'mongo') && { key: 'user', label: 'User (boleh kosong)', value: stored?.user ?? '', optional: true },
            { key: 'password', label: 'Kata sandi database', type: 'password', optional: true },
            !box && { key: 'host', label: 'Alamat', value: stored?.host ?? 'localhost' },
            !box && { key: 'port', label: 'Port', value: stored?.port ?? ENGINES[kind].port },
            { key: 'remember', label: 'Ingat di perangkat ini', type: 'switch', value: Boolean(stored) },
          ].filter(Boolean),
          run: (v) => {
            const value = { user: String(v.user ?? '').trim(), password: String(v.password ?? ''), host: String(v.host ?? 'localhost').trim() || 'localhost', port: String(v.port ?? ENGINES[kind].port).trim() };
            must(oneLine(value.user) && oneLine(value.password) && !value.user.startsWith('-'), 'User atau kata sandi tidak bisa dipakai.');
            must(/^[A-Za-z0-9.:_-]+$/.test(value.host) && !value.host.startsWith('-'), 'Alamat tidak bisa dipakai.');
            port(value.port);
            return enter(value, v.remember);
          },
        };
        const open = stored && { label: 'Buka', run: () => ({ script: ping({ ...where, login: stored }), params: { ...where, login: stored }, done: '' }) };
        const forget = stored && { label: 'Lupakan login', run: () => { const next = { ...saved }; delete next[key]; return { ...keep(next), done: 'Login dilupakan', params: {} }; } };
        return {
          key, icon: 'list', title: ENGINES[kind].label, main: stored ? 'Buka' : 'Masuk',
          hint: `${box ? `Container ${box}` : 'Di server ini'}${stored ? `, tersimpan: ${stored.user || 'tanpa user'}` : ''}`,
          actions: [open, form, forget].filter(Boolean),
        };
      });
      const files = rows(text, 'file').map(([file]) => ({
        key: file, icon: 'archive', title: file.split('/').pop(), hint: `SQLite\n${file}`,
        actions: [{ label: 'Buka', run: () => go({ engine: 'sqlite', db: file }) }],
      }));
      return {
        note: `Masuk dengan user database, bukan user server. Kata sandinya hanya disimpan kalau kamu minta, terkunci di perangkat ini.${rows(text, 'nodocker').length ? ' Container Docker tidak terlihat karena user ini bukan anggota grup docker.' : ''}`,
        sections: [{ rows: [...list, ...files], empty: 'Belum ada klien database di server ini (mysql, psql, mongosh, redis-cli, sqlite3) atau container database.' }],
      };
    }

    const where = { engine, container, login, db };
    const label = `${ENGINES[engine].label}${container ? ` (${container})` : ''}`;
    const exit = { label: 'Keluar', run: () => go({}) };
    const items = rows(text, 'item');
    const query = (title, placeholder) => ({
      label: title, kind: 'primary', submit: 'Jalankan',
      fields: [{ key: 'query', label: title, type: 'area', rows: 6, placeholder }],
      ask: (v) => (CHANGES.test(v.query ?? '') ? 'Perintah ini mengubah data di database dan tidak bisa dibatalkan.' : undefined),
      run: (v) => {
        const input = String(v.query ?? '').trim();
        must(input, 'Isi perintahnya dulu.');
        const sql = engine === 'mysql' || engine === 'postgres' || engine === 'sqlite';
        const full = sql && !input.endsWith(';') && !input.startsWith('.') && !input.startsWith('\\') ? `${input};` : input;
        return CHANGES.test(full) ? change(where, full, 'Perintah database dijalankan') : show(where, full);
      },
    });

    // ----- daftar database -----
    if (engine !== 'sqlite' && (db === undefined || db === '')) {
      let list;
      if (engine === 'redis') {
        const used = items.map(([line = '']) => line.match(/^db(\d+):keys=(\d+)/)).filter(Boolean);
        list = (used.length ? used.map((m) => [m[1], `${m[2]} key`]) : [['0', 'kosong']]).map(([n, hint]) => ({ key: n, icon: 'list', title: `db${n}`, hint, actions: [{ label: 'Buka', run: () => go({ ...where, db: n }) }] }));
      } else {
        list = items.filter(([n]) => n).map(([name, extra = '']) => ({
          key: name, icon: 'list', title: name, hint: engine === 'mongo' ? size(Number(extra) / 1024) : extra,
          actions: [{ label: 'Buka', run: () => go({ ...where, db: name }) }],
        }));
      }
      const create = (engine === 'mysql' || engine === 'postgres') && {
        label: 'Buat database', submit: 'Buat', fields: [{ key: 'name', label: 'Nama database' }],
        run: (v) => {
          must(/^[A-Za-z0-9_]{1,63}$/.test(v.name ?? ''), 'Nama database: huruf, angka, dan garis bawah.');
          return { ...change(where, `CREATE DATABASE ${sqlName(engine, v.name)};`, `Database ${v.name} dibuat`), show: false };
        },
      };
      return { note: `${label}, masuk sebagai ${login.user || 'tanpa user'}.`, sections: [{ rows: [], actions: [create, exit].filter(Boolean) }, { title: 'Database', rows: list, empty: 'Tidak ada database yang bisa dilihat user ini.' }] };
    }

    // ----- isi satu database -----
    const up = { label: 'Kembali', run: () => go(engine === 'sqlite' ? {} : { ...where, db: undefined }) };
    let list;
    if (engine === 'redis') {
      list = items.map(([key, type = '']) => {
        const read = { string: `GET`, hash: 'HGETALL', list: 'LRANGE', set: 'SMEMBERS', zset: 'ZRANGE' }[type];
        const arg = `"${String(key).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
        const range = read === 'LRANGE' ? ' 0 99' : read === 'ZRANGE' ? ' 0 99 WITHSCORES' : '';
        return {
          key, icon: 'text', title: key, hint: type, main: 'Lihat',
          actions: [
            read && { label: 'Lihat', run: () => show(where, `${read} ${arg}${range}`) },
            { label: 'Hapus key', kind: 'danger', confirm: `Key ${key} dihapus.`, run: () => ({ ...change(where, `DEL ${arg}`, `Key ${key} dihapus`), show: false }) },
          ].filter(Boolean),
        };
      });
    } else if (engine === 'mongo') {
      list = items.filter(([n]) => n).map(([name, count = '']) => {
        const coll = `db.getCollection(${json(name)})`;
        return {
          key: name, icon: 'list', title: name, hint: `${count} dokumen`, main: 'Lihat isi',
          actions: [
            { label: 'Lihat isi', run: () => show(where, `print(EJSON.stringify(${coll}.find().limit(${PAGE}).toArray(), null, 2))`) },
            { label: 'Hapus koleksi', kind: 'danger', confirm: `Koleksi ${name} beserta seluruh isinya dihapus.`, run: () => ({ ...change(where, `${coll}.drop()`, `Koleksi ${name} dihapus`), show: false }) },
          ],
        };
      });
    } else {
      list = items.filter(([n]) => n).map(([name, count, kb]) => {
        const table = tableName(engine, name);
        const info = engine === 'mysql' ? `SHOW COLUMNS FROM ${table};` : engine === 'sqlite' ? `.schema ${table}`
          : `SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema || '.' || table_name = '${String(name).replace(/'/g, "''")}' ORDER BY ordinal_position;`;
        return {
          key: name, icon: 'list', title: name, hint: count === undefined ? '' : `sekitar ${count} baris, ${size(kb)}`, main: 'Lihat isi',
          actions: [
            { label: 'Lihat isi', run: () => show(where, `SELECT * FROM ${table} LIMIT ${PAGE};`) },
            { label: 'Struktur', run: () => show(where, info) },
            { label: 'Kosongkan tabel', kind: 'danger', confirm: `Semua baris di ${name} dihapus. Tidak bisa dibatalkan.`, run: () => ({ ...change(where, engine === 'sqlite' ? `DELETE FROM ${table};` : `TRUNCATE TABLE ${table};`, `${name} dikosongkan`), show: false }) },
            { label: 'Hapus tabel', kind: 'danger', confirm: `Tabel ${name} beserta isinya dihapus. Tidak bisa dibatalkan.`, run: () => ({ ...change(where, `DROP TABLE ${table};`, `${name} dihapus`), show: false }) },
          ],
        };
      });
    }
    const placeholder = engine === 'redis' ? 'GET sesi:1' : engine === 'mongo' ? 'printjson(db.users.find().limit(20).toArray())' : 'SELECT * FROM users LIMIT 20';
    return {
      note: `${label}, ${engine === 'redis' ? `db${db}` : engine === 'sqlite' ? db : `database ${db}`}. "Lihat isi" menampilkan ${PAGE} baris pertama.`,
      sections: [
        { rows: [], actions: [query(engine === 'redis' ? 'Perintah' : 'Query', placeholder), up, engine !== 'sqlite' && exit].filter(Boolean) },
        { title: engine === 'redis' ? 'Key (200 pertama)' : engine === 'mongo' ? 'Koleksi' : 'Tabel', rows: list, empty: 'Masih kosong.' },
      ],
    };
  },
};
