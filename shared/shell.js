// Pembantu kecil untuk menyusun skrip bash dengan aman: dipakai shared/tools.js dan shared/web.js.

export const q = (value) => `'${String(value).replace(/'/g, `'\\''`)}'`;
export const rows = (text, tag) => text.split('\n').filter((l) => l.startsWith(`${tag}\t`)).map((l) => l.split('\t').slice(1));
export const must = (ok, message) => { if (!ok) throw new Error(message); };
export const oneLine = (v) => !/[\r\n\t\0]/.test(v);
export const port = (v) => { must(/^\d{1,5}$/.test(String(v).trim()) && +v >= 1 && +v <= 65535, 'Port harus angka 1 sampai 65535.'); return Number(v); };
export const path = (v, what = 'Jalur') => {
  const p = String(v ?? '').trim().replace(/(?!^)\/+$/, '');
  must(p.startsWith('/') && oneLine(p) && p !== '/' && !p.split('/').includes('..'), `${what} harus jalur lengkap, mis. /var/www/app.`);
  return p;
};

/** Node dari nvm tidak ada di PATH sesi non-interaktif, jadi ditambahkan di sini. */
export const NODE_PATH = `for d in "$OL_HOME"/.nvm/versions/node/*/bin "$OL_HOME"/.local/bin "$OL_HOME"/.npm-global/bin; do [ -d "$d" ] && PATH="$d:$PATH"; done; export PATH`;

/**
 * Fungsi bash `G`: git dengan token GitHub dari variabel OL_GH kalau ada.
 * Saat skrip berjalan sebagai root, git tetap dijalankan sebagai pemilik folder supaya kepemilikan file tidak berubah.
 */
export const GIT_FN = `export GIT_TERMINAL_PROMPT=0 OL_USER="\${OL_USER:-$(id -un)}"
G() {
  if [ -n "\${OL_GH:-}" ]; then set -- -c credential.helper= -c 'credential.https://github.com.helper=!f() { test "$1" = get && echo username=x-access-token && echo "password=$OL_GH"; }; f' "$@"; fi
  if [ "$(id -u)" = 0 ] && [ "$OL_USER" != root ]; then sudo -H --preserve-env=OL_GH,GIT_TERMINAL_PROMPT -u "$OL_USER" git "$@"; else git "$@"; fi
}`;

export const checkToken = (token) => {
  const t = String(token ?? '').trim();
  must(!t || /^[A-Za-z0-9_]+$/.test(t), 'Token GitHub tidak dikenali.');
  return t;
};

/** Token GitHub hanya dipakai untuk perintah ini, lewat variabel lingkungan; tidak ditulis ke disk server. */
export const withToken = (token, script) => {
  const t = checkToken(token);
  return `${t ? `export OL_GH=${q(t)}` : 'unset OL_GH'}\n${GIT_FN}\n${script}`;
};

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** Isi file dikirim sebagai base64 supaya baris dan tab-nya utuh; dibaca kembali sebagai UTF-8. */
export function fromBase64(text) {
  let bits = 0, have = 0, out = '';
  const bytes = [];
  for (const ch of String(text ?? '')) {
    const v = B64.indexOf(ch);
    if (v < 0) continue;
    bits = ((bits << 6) | v) & 0xffffff;
    have += 6;
    if (have >= 8) { have -= 8; bytes.push((bits >> have) & 0xff); }
  }
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i++];
    const extra = b >= 0xf0 ? 3 : b >= 0xe0 ? 2 : b >= 0xc0 ? 1 : 0;
    let code = extra ? b & (0x3f >> extra) : b;
    for (let n = 0; n < extra; n++) code = (code << 6) | (bytes[i++] & 0x3f);
    out += String.fromCodePoint(code);
  }
  return out;
}

/** "main...origin/main [ahead 1, behind 2]" menjadi kalimat biasa. */
export function gitHead(head) {
  const [, name, remote, state = ''] = head.match(/^(.*?)(?:\.\.\.(\S+))?(?: \[(.*)\])?$/) ?? [];
  if (!name) return head;
  if (name.startsWith('No commits yet on ')) return `${name.slice(18)}, belum ada commit`;
  if (!remote) return `${name}, belum terhubung ke remote`;
  if (state === 'gone') return `${name}, branch ${remote} sudah tidak ada`;
  const behind = state.match(/behind (\d+)/)?.[1];
  const ahead = state.match(/ahead (\d+)/)?.[1];
  const parts = [behind && `tertinggal ${behind} commit dari ${remote}`, ahead && `${ahead} commit belum di-push`].filter(Boolean);
  return `${name}, ${parts.length ? parts.join(', ') : `sama dengan ${remote}`}`;
}

/** Pasang kunci publik ke authorized_keys milik `user` (skrip root). */
export const addKey = (user, key) => {
  const k = String(key ?? '').trim();
  must(/^(ssh-(ed25519|rsa)|ecdsa-sha2-nistp\d+|sk-[a-z0-9@.-]+) [A-Za-z0-9+/=]+( [^\r\n]*)?$/.test(k), 'Tempel kunci publik (isi berkas .pub), satu baris.');
  return `H="$(getent passwd ${q(user)} | cut -d: -f6)"; G="$(id -gn ${q(user)})"
install -d -m 700 -o ${q(user)} -g "$G" "$H/.ssh"
touch "$H/.ssh/authorized_keys"
grep -qxF ${q(k)} "$H/.ssh/authorized_keys" || { [ -s "$H/.ssh/authorized_keys" ] && [ -n "$(tail -c1 "$H/.ssh/authorized_keys")" ] && echo >> "$H/.ssh/authorized_keys"; printf '%s\\n' ${q(k)} >> "$H/.ssh/authorized_keys"; }
chown ${q(user)}:"$G" "$H/.ssh/authorized_keys"; chmod 600 "$H/.ssh/authorized_keys"`;
};
