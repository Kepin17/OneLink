# oneLink

Mirroring dan kontrol HP Android dari desktop (Linux dan Windows), lewat kabel USB atau WiFi yang sama. Tema Washi Zen.

## Fitur

1. Mirror layar HP dan kendalikan dengan mouse serta keyboard (mesin [scrcpy](https://github.com/Genymobile/scrcpy)). Suara HP ikut keluar di komputer: pilih Komputer saja (Android 11+), Komputer dan HP (Android 13+), atau Mati.
2. Sambung lewat kabel atau WiFi. Tombol **Cari perangkat** mencari HP lewat kabel dan HP di WiFi yang sama yang membuka Proses debug nirkabel.
3. Pencocokan kode 6 digit saat pertama kali tersambung.
4. Screenshot dan rekam layar.
5. Kirim dan ambil file di folder Download.
6. Notifikasi HP tampil di desktop, dan bisa dibalas langsung dari desktop jika app pengirim punya tombol Balas.
7. Clipboard bersama: kirim clipboard komputer ke HP, atau dari app oneLink di HP ke komputer.
8. Mode koneksi per HP: **Turbo** (kabel dan WiFi bersamaan; kabel untuk mirroring dan file, WiFi cadangan), **Kabel**, atau **WiFi**. HP yang pernah lewat WiFi disambung ulang otomatis, kecuali yang memilih Kabel.
9. Baterai HP tampil di bilah samping.
10. Galeri: lihat foto dan video (Kamera, Screenshot, Download) dengan pratinjau cepat (thumbnail bawaan foto, di-cache), penampil foto besar dengan tombol panah, lalu simpan ke komputer.
11. Pencarian cerdas dan filter di Galeri dan File: tahan salah ketik, paham tanggal ("des 2026") dan jenis file ("video", "pdf").
12. Seret file ke mana saja di jendela oneLink untuk mengirimnya ke folder Download HP.
13. SMS: baca dan kirim SMS dari desktop (izin SMS di app HP; bisa dikenai tarif operator).
14. Panggilan masuk tampil sebagai pop-up di desktop, dengan tombol **Angkat**, Tolak dan Bisukan. Setelah diangkat, **Dengarkan di laptop** memutar suara penelepon di komputer (bicara tetap lewat mikrofon HP).
15. Kontrol media di bilah samping: lagu yang diputar, putar/jeda, berikutnya, sebelumnya, dan volume.
16. Cari HP: bunyikan nada alarm dengan volume penuh selama 30 detik, tetap terdengar di mode senyap.
17. Aplikasi: buka app HP dari komputer, langsung di layar HP lewat jendela mirror (bawaan), atau di jendela terpisah seperti Phone Link (Android 10+, layar virtual), dengan pencarian cerdas.
18. Kelola app: ukuran (app, data, cache), info app di HP, paksa berhenti, hapus app (dengan konfirmasi), dan bersihkan cache semua app.
19. Pilihan matikan layar HP selama mirroring (hemat baterai).
20. Notifikasi: bisukan per app, dan riwayat notifikasi yang bisa dicari (hanya di memori, paling banyak 500).
21. **Salin screenshot**: satu tombol, screenshot HP langsung ada di clipboard komputer, siap ditempel (Ctrl+V) ke chat atau dokumen.
22. Clipboard **Otomatis dua arah** (pilihan, mati secara bawaan): teks yang disalin di komputer langsung ada di HP dan sebaliknya, tanpa menekan apa pun.
23. Banyak HP sekaligus: sambungkan dua HP atau lebih, lalu pindah perangkat dari daftar **Perangkat** di bilah samping. Notifikasi menampilkan nama HP asalnya.
24. Kualitas mirroring: Hemat (1024 px, 30 fps), Seimbang (1600 px, 60 fps, bawaan) atau Tajam.
25. Mode gelap: tombol di samping logo oneLink mengganti tampilan Ikuti sistem, Terang atau Gelap.
26. Halaman Sambung: kondisi HP (baterai dan grafiknya, suhu, memori, penyimpanan per kategori, sinyal WiFi) dan panel koneksi (jalur kabel dan WiFi, alamat IP, tombol Uji koneksi dengan saran kualitas mirroring). HP yang tersambung lewat kabel dan WiFi sekaligus tampil sebagai satu kartu.
27. Salin tempel gambar: dengan Clipboard otomatis, gambar yang disalin di komputer langsung ada di clipboard HP, jadi Ctrl+V di jendela mirror menempelkannya. Dari HP ke komputer: Bagikan gambar atau teks ke **Kirim ke PC** (oneLink), lalu langsung tempel di komputer.
28. Status sambungan di app HP diperiksa sendiri tiap 2 detik selama app dibuka: **Tersambung** begitu laptop menjawab, **Tidak terhubung** dalam beberapa detik setelah laptop mati, oneLink di laptop ditutup, atau kabel dan WiFi putus. Ada tombol **Cek sekarang** untuk memeriksa saat itu juga.
29. **Kirim file dua arah**: dari HP, Bagikan file apa pun ke **File ke laptop** (atau tab Kirim di app) dan file masuk ke Unduhan/oneLink di laptop. Dari laptop, tombol **Kirim file ke HP** atau seret file ke jendela; HP memberi kabar dan mencatatnya di tab Kirim.
30. **Equalizer laptop**: preset Datar, Bass, Vokal, Film, Malam dan tujuh pita, diatur dari halaman Pintasan atau tab Remote di app HP. Windows lewat Equalizer APO, Linux lewat EasyEffects; mati secara bawaan.
31. Pemutar musik di bilah samping: ikon app, posisi lagu yang bisa digeser, tombol putar/jeda yang langsung berganti, dan volume yang bisa diklik.
32. Splash screen saat app dibuka (Enso tergambar, lalu nama oneLink), hilang sendiri dalam sekitar 1,7 detik.
33. Halaman **Pintasan**:
    - **Mode presentasi**: di app HP, tombol besar Sebelumnya/Berikutnya mengganti slide di laptop (tombol panah), dengan timer, catatan pembicara, dan layar HP tetap menyala. **Laser**: geser jari di kotak laser, titik merah bercahaya muncul di layar laptop (jendela transparan di atas semua jendela, klik tembus). Linux butuh `xdotool` (X11) atau `ydotool` (Wayland).
    - **Hotspot satu klik**: USB tethering saat lewat kabel, atau nyalakan hotspot HP dan laptop langsung tersambung (nmcli di Linux, netsh di Windows). Jika HP menolak, halaman Hotspot di HP dibuka.
    - **Lanjut di laptop**: di HP, Bagikan video YouTube atau artikel ke **Buka di laptop**. Halamannya terbuka di browser laptop, video YouTube lanjut dari detik yang sama.
    - **Kunci otomatis** (Linux, pilihan, mati secara bawaan): laptop terkunci 30 detik setelah HP tidak tersambung lagi; bisa juga membuka kunci saat HP kembali.
    - **OTP otomatis** (pilihan, mati secara bawaan): kode OTP dari notifikasi HP langsung disalin ke clipboard laptop dan dihapus setelah 30 detik.

## Dua mode sambungan

- **Debug aktif** (bawaan): kabel USB atau Proses debug nirkabel. Semua fitur, termasuk mirroring dengan kontrol penuh (scrcpy), galeri, file dan app.
- **Tanpa debug**: WiFi biasa lewat app oneLink HP, tanpa Opsi Pengembang. Pilih di halaman Sambung laptop, lalu di HP buka tab Atur, Tanpa debug, Cari laptop, dan cocokkan kode yang sama di kedua layar (ECDH P-256; semua isi lalu dienkripsi AES-256-GCM). HP menjalankan layanan latar dengan notifikasi tetap.
  - Bisa: notifikasi dan balas, SMS, angkat dan tolak panggilan, clipboard teks, kirim file dua arah (sampai 100 MB per file), Cari HP, pemutar musik, presentasi dan laser, equalizer laptop, Lanjut di laptop.
  - Mirroring: HP merekam layar dengan izin Android (MediaProjection), yang selalu diminta di HP tiap sesi. Hanya laptop yang sudah dicocokkan yang bisa meminta, dan namanya tampil sebelum izin. Ketuk dan geser dari laptop lewat Aksesibilitas oneLink (dinyalakan sendiri di Setelan HP); mengetik belum bisa.
  - Butuh Debug aktif: galeri, daftar folder Download, buka dan kelola app, screenshot dan rekam layar, kondisi HP lengkap, clipboard gambar otomatis, suara HP.
  - Laptop membuka port 47801 (TCP) dan 47802 (UDP) di jaringan lokal selama Tanpa debug dipilih.

## Isi project

| Folder | Isi |
| --- | --- |
| `desktop/` | Electron, Vite, React Native Web |
| `mobile/` | App Android (React Native dan Kotlin) |
| `shared/` | Tema bersama |

## Yang dibutuhkan

1. Node 22 ke atas.
2. Untuk membangun APK: JDK 17 dan Android SDK.
3. HP Android dengan USB debugging aktif.

## Menjalankan

Bangun APK (desktop memasangnya otomatis ke HP saat pencocokan pertama):

```bash
cd mobile && npm install && JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64 npm run apk
```

Jalankan desktop:

```bash
cd desktop && npm install && npm run scrcpy && npm start
```

Jika Electron mengeluh binary belum ada, jalankan sekali:

```bash
node desktop/node_modules/electron/install.js
```

## Cara pakai

1. Di HP, aktifkan Opsi Pengembang (ketuk Nomor Versi tujuh kali), lalu nyalakan USB debugging.
2. Colok kabel, izinkan debugging di layar HP.
3. Di desktop tekan **Cocokkan kode**. Pastikan 6 digit di desktop dan HP sama, lalu tekan **Cocok** di keduanya.
4. Untuk notifikasi, buka app oneLink di HP, tekan **Atur akses notifikasi**, lalu aktifkan oneLink.

Untuk WiFi tanpa kabel (Android 11 ke atas), pakai form **Tanpa kabel**. Jika sudah tersambung kabel, pilih mode **WiFi** atau **Turbo** di kartu HP (berlaku sampai HP dinyalakan ulang).

Hasil screenshot, rekaman, dan unduhan ada di folder `oneLink` di dalam Gambar, Video, dan Unduhan.

## Keamanan

1. Fitur terkunci sampai kode dicocokkan di kedua perangkat. Kode berlaku 60 detik.
2. Sambungan berikutnya dibuktikan dengan token rahasia (HMAC). Token di desktop dienkripsi dengan keyring sistem, atau disimpan dengan izin 0600 jika keyring tidak tersedia.
3. Server notifikasi hanya mendengar di `127.0.0.1` dan notifikasi tidak disimpan ke disk.
4. Perintah pencocokan di HP hanya bisa dikirim oleh adb.
5. Balasan notifikasi dan clipboard ke HP juga harus membawa HMAC dari token, jadi program adb lain tanpa token ditolak. Teks dikirim dalam base64 agar aman melewati shell HP.
6. SMS, tolak/bisukan panggilan, dan Cari HP juga memakai HMAC token. SMS hanya dibaca saat diminta dan tidak disimpan ke disk komputer.
7. Pratinjau galeri disimpan sebagai cache kecil (JPEG 320 px) di folder data aplikasi dan dihapus saat perangkat dilupakan. Nama file hanya masuk ke perintah shell HP di dalam kutip tunggal yang aman.

8. Perintah presentasi, laser, dan Buka di laptop dari HP juga membawa HMAC token; Buka di laptop hanya menerima alamat http/https.
9. OTP otomatis tidak berjalan saat laptop terkunci, notifikasinya hanya menampilkan dua angka terakhir, dan clipboard dikosongkan setelah 30 detik (jika isinya masih kode itu).
10. Buka kunci otomatis hanya membuka kunci yang dibuat oneLink. Siapa pun yang membawa HP-mu ke dekat laptop bisa membukanya, jadi pakai hanya di tempat yang kamu percaya.

Izin di HP: SMS butuh izin SMS (dan Kontak untuk nama pengirim) lewat tombol **Izinkan SMS** di app. Pop-up panggilan memakai akses notifikasi yang sama dengan fitur notifikasi. Tolak dan Bisukan memakai tombol keras Android lewat adb, jadi tidak butuh izin telepon; di beberapa HP tombol Tolak bisa tidak berlaku. Cari HP tidak terdengar jika mode Jangan Ganggu juga memblokir alarm. Tombol **Angkat** butuh izin Angkat panggilan di app HP; tanpa izin itu oneLink mencoba tombol keras Android. Dengarkan di laptop memakai sumber suara panggilan scrcpy, yang ditolak oleh sebagian HP. Menyalakan hotspot bisa memutus sambungan WiFi adb HP, dan USB tethering bisa memutus adb kabel sebentar.

Batasan Android: app hanya boleh membaca clipboard saat tampil di depan. Mode **Manual** memakai tombol di app oneLink. Mode **Otomatis dua arah** menjalankan server kecil scrcpy (tanpa video dan audio) lewat adb, yang boleh membaca clipboard; ia hanya bangun saat clipboard berubah, jadi ringan untuk baterai. Server ini hanya jalan selama oneLink di komputer terbuka dan pilihannya menyala. Arah komputer ke HP butuh app oneLink di HP yang sudah dipasang.

Hemat sumber daya: halaman desktop dimuat saat dibuka saja, dan saat jendela oneLink diperkecil atau disembunyikan, oneLink berhenti membaca baterai dan media HP dan memeriksa perangkat lebih jarang.

Batasan: pencocokan kode mengunci fitur oneLink saja. Program lain di komputer yang sudah diizinkan USB debugging tetap bisa mengakses HP. Mode **WiFi** dan **Turbo** membuka port adb di jaringan sampai HP dinyalakan ulang, jadi pakai di jaringan yang Anda percaya.

## Suara HP tidak keluar?

Mode senyap HP hanya membisukan dering dan notifikasi, jadi suara video, musik dan game tetap diteruskan ke komputer. Jika suara tetap tidak keluar, oneLink menampilkan sebabnya (misalnya speaker komputer tidak bisa dibuka, atau suara sedang dipakai rekaman layar). Tekan **Salin log** di kartu Suara HP untuk menyalin log terakhir (mirroring, jendela app, rekam layar dan kontrol media); log juga tersimpan di folder data aplikasi, di `logs/`.

Jendela app: app yang sedang terbuka di HP dimulai ulang supaya tampil di jendela sendiri, karena Android memakai ulang tugas app di layar utama. Layar virtual dibuat tanpa launcher dan taskbar Samsung.

Matikan layar HP: jika HP menolak mematikan layarnya, oneLink memberi tahu setelah 8 detik, dan mirroring tetap jalan dengan layar menyala.

## Kemasan

```bash
cd desktop && npm run dist:linux
```

Jalankan hasilnya dari `desktop/release/`. Jika muncul galat `libfuse.so.2`, pasang FUSE 2 (`sudo apt install libfuse2t64`) atau jalankan:

```bash
./desktop/release/oneLink-1.0.0.AppImage --appimage-extract-and-run
```

Untuk Windows, jalankan di komputer Windows:

```bash
cd desktop && npm run scrcpy -- win && npm run dist:win
```

APK saat ini ditandatangani dengan kunci debug. Buat kunci rilis sendiri sebelum dibagikan ke orang lain.

## Pengujian

```bash
cd desktop && npm test
```

`npm test` juga memeriksa sintaks semua file desktop (termasuk nama yang dideklarasikan dua kali) dan membuka aplikasi Electron sungguhan sekali untuk memastikan tidak crash saat mulai. Di Linux tanpa layar, uji buka aplikasi memakai `xvfb-run` jika ada, dan dilewati jika tidak.
