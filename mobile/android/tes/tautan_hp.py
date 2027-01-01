#!/usr/bin/env python3
"""Tes silang tautan berbagi: ShareLinks.kt mengirim ke server buatan, lalu isinya dibuka seperti penerima dan dibaca Olyzano Desk di laptop.

    python3 mobile/android/tes/tautan_hp.py [FOLDER APP ONEDESK]    bawaannya ~/.local/share/onedesk/app

Semuanya di folder sementara dan 127.0.0.1. Butuh rclone, Olyzano Desk, dan Gradle yang sudah pernah membangun app.
"""
import base64, json, os, pathlib, shutil, socket, struct, subprocess, sys, tempfile, time, urllib.error, urllib.request

ANDROID = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, sys.argv[1] if len(sys.argv) > 1 else str(pathlib.Path.home() / ".local/share/onedesk/app"))
import awan
import tautan
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

KEY = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


with tempfile.TemporaryDirectory() as base:
    base = pathlib.Path(base)
    awan.CONFIG, awan.DATA, awan.purse = base / "conf", base / "data", lambda text=None: KEY
    for d in ("srv/data/links", "srv/share"):
        (base / d).mkdir(parents=True)
    want = {"laporan.pdf": os.urandom(tautan.PART * 2 + 5), "kosong.txt": b"", "pas.bin": os.urandom(tautan.PART)}
    for name, data in want.items():
        (base / name).write_bytes(data)
    awan.ssh_key()
    subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", base / "host"], check=True)
    sftp, page = port(), port()
    (base / "port").write_text(str(sftp))
    (base / "kunci").write_text(KEY)
    (base / "known").write_text(f"[127.0.0.1]:{sftp} " + " ".join((base / "host.pub").read_text().split()[:2]))
    env = {**os.environ, "RCLONE_CONFIG": "/dev/null", "ONEDESK_LINKS": str(base / "srv/data/links"), "ONEDESK_STATS": str(base / "srv/share"), "ONEDESK_HOST": "share.example.com"}
    phone = subprocess.Popen(["./gradlew", "--offline", "-q", ":app:cekTautan", f"-Pfolder={base}"], cwd=ANDROID)
    running = [phone]
    try:
        while not (base / "hp.pub").exists():
            assert phone.poll() is None, "tes di HP tidak mulai"
            time.sleep(0.2)
        time.sleep(0.2)
        (base / "keys").write_text((awan.CONFIG / "awan-ssh.pub").read_text().strip() + "\n" + (base / "hp.pub").read_text())
        running.append(subprocess.Popen(["rclone", "serve", "sftp", str(base / "srv"), "--addr", f"127.0.0.1:{sftp}", "--user", "onedesk-cloud", "--authorized-keys", str(base / "keys"), "--key", str(base / "host"),
                                         "--vfs-cache-mode", "writes", "--vfs-write-back", "0s", "--cache-dir", str(base / "cache"), "--dir-cache-time", "0s"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env))
        running.append(subprocess.Popen([sys.executable, "-B", str(awan.HERE / "tautan/server.py"), "jalan", str(page)], env=env))
        time.sleep(1.5)
        awan.change(host="127.0.0.1", port=sftp, gb=20, on=True, share={"host": "share.example.com", "ok": True})
        awan.meet(awan.setting())
        assert tautan.listing()["online"]  # menulis domain.json untuk HP
        (base / "mulai").touch()
        assert phone.wait(120) == 0

        def call(path, gate="", method="GET"):
            request = urllib.request.Request(f"http://127.0.0.1:{page}{path}", method=method, headers={"X-Gate": gate, "X-Device": "a" * 32, "User-Agent": "Mozilla/5.0 (Linux; Android 16) Chrome/140 Mobile Safari/537"})
            try:
                with urllib.request.urlopen(request, timeout=20) as got:
                    return got.status, got.read()
            except urllib.error.HTTPError as problem:
                return problem.code, problem.read()

        def unlock(key, number, raw):
            step = tautan.PART + 16
            parts = [raw[i:i + step] for i in range(0, len(raw), step)]
            return b"".join(AESGCM(key).decrypt(struct.pack(">IQ", number, i * 2 + (i == len(parts) - 1)), p, None) for i, p in enumerate(parts))

        rows = [row.split() for row in (base / "hasil").read_text().splitlines()]
        names = ["laporan.pdf", "kosong.txt", 'Liburan/é "kutip".bin', "kosong (2).txt"]
        for (link, secret), password in zip(rows, ("", "kopi susu é")):
            raw = base64.urlsafe_b64decode(secret + "==")
            key, gate = tautan.derive(link, raw, password)
            assert json.loads(call("/i/" + link)[1]) == {"password": bool(password)}
            assert not password or call("/o/" + link, tautan.derive(link, raw)[1], "POST")[0] == 403
            code, body = call("/o/" + link, gate, "POST")
            assert code == 200, (code, body)
            files = json.loads(unlock(key, tautan.MANIFEST, base64.urlsafe_b64decode(json.loads(body)["manifest"] + "==")))["files"]
            assert [f["name"] for f in files] == names, files
            for n, data in enumerate((want["laporan.pdf"], b"", want["pas.bin"], b"")):
                assert files[n]["size"] == len(data) and unlock(key, n, call(f"/d/{link}/{n}", gate)[1]) == data
        assert call(f"/s/{rows[0][0]}/0", method="POST")[0] == 200
        # Laptop mengenal keduanya lewat kartu, lalu mengatur yang dibuat HP
        got = {row["id"]: row for row in tautan.listing()["links"]}
        one, two = got[rows[0][0]], got[rows[1][0]]
        assert (one["from"], one["count"], one["took"], one["once"], two["once"], two["password"]) == ("hp", 1, 1, False, True, True), got
        tautan.change({"do": "perpanjang", "id": one["id"], "hours": 720})
        tautan.change({"do": "matikan", "id": two["id"]})
        assert call("/i/" + two["id"])[0] == 404 and call("/i/" + one["id"])[0] == 200
    finally:
        for p in running:
            p.terminate()
            p.wait()
print("tautan HP: ok")
