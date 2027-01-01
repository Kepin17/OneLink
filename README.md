# Olyzano Link

Sebelumnya bernama oneLink. Nama paket, folder data, dan pesan antarperangkat sengaja tetap, supaya app yang sudah terpasang tidak perlu dicocokkan ulang. Folder hasil `oneLink` di Unduhan, Gambar, dan Video tetap dipakai jika sudah ada; pemasangan baru memakai `Olyzano Link`.

Mirroring dan kontrol HP Android dari desktop (Linux dan Windows), lewat kabel USB atau WiFi yang sama. Tampilannya sama dengan Olyzano Desk: kartu membulat, satu aksen biru, ikon garis, terang dan gelap.

## Fitur

1. Mirror layar HP dan kendalikan dengan mouse serta keyboard (mesin [scrcpy](https://github.com/Genymobile/scrcpy)). Suara HP ikut keluar di komputer: pilih Komputer saja (Android 11+), Komputer dan HP (Android 13+), atau Mati.
2. Sambung lewat kabel atau WiFi. Tombol **Cari perangkat** mencari HP lewat kabel dan HP di WiFi yang sama yang membuka Proses debug nirkabel.
3. Pencocokan kode 6 digit saat pertama kali tersambung.
4. Screenshot dan rekam layar.
5. Kirim dan ambil file di folder Download.
6. Notifikasi HP tampil di desktop, dan bisa dibalas langsung dari desktop jika app pengirim punya tombol Balas. Kartu pemutar video dan musik (misalnya YouTube yang sedang ditonton) tidak ikut dikirim, dan isi yang sama dalam 10 detik hanya muncul sekali.
7. Clipboard bersama: kirim clipboard komputer ke HP, atau dari app Olyzano Link di HP ke komputer.
8. Mode koneksi per HP: **Turbo** (kabel dan WiFi bersamaan; kabel untuk mirroring dan file, WiFi cadangan), **Kabel**, atau **WiFi**. HP yang pernah lewat WiFi disambung ulang otomatis, kecuali yang memilih Kabel.
9. Baterai HP tampil di bilah samping.
10. Galeri: lihat foto dan video (Kamera, Screenshot, Download) dengan pratinjau cepat (thumbnail bawaan foto, di-cache), penampil foto besar dengan tombol panah, lalu simpan ke komputer.
11. Pencarian cerdas dan filter di Galeri dan File: tahan salah ketik, paham tanggal ("des 2026") dan jenis file ("video", "pdf").
12. Seret file ke mana saja di jendela Olyzano Link untuk mengirimnya ke folder Download HP.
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
25. Mode gelap: tombol di samping logo Olyzano Link mengganti tampilan Ikuti sistem, Terang atau Gelap.
26. Halaman Sambung: kondisi HP (baterai dan grafiknya, suhu, memori, penyimpanan per kategori, sinyal WiFi) dan panel koneksi (jalur kabel dan WiFi, alamat IP, tombol Uji koneksi dengan saran kualitas mirroring). HP yang tersambung lewat kabel dan WiFi sekaligus tampil sebagai satu kartu.
27. Salin tempel gambar: dengan Clipboard otomatis, gambar yang disalin di komputer langsung ada di clipboard HP, jadi Ctrl+V di jendela mirror menempelkannya. Dari HP ke komputer: Bagikan gambar atau teks ke **Kirim ke PC** (Olyzano Link), lalu langsung tempel di komputer.
28. Status sambungan di app HP diperiksa sendiri tiap 2 detik selama app dibuka: **Tersambung** begitu laptop menjawab, **Tidak terhubung** dalam beberapa detik setelah laptop mati, Olyzano Link di laptop ditutup, atau kabel dan WiFi putus. Ada tombol **Cek sekarang** untuk memeriksa saat itu juga.
29. **Kirim file dua arah**: dari HP, Bagikan file apa pun ke **File ke laptop** (atau tab Kirim di app) dan file masuk ke Unduhan/Olyzano Link di laptop. Dari laptop, tombol **Kirim file ke HP** atau seret file ke jendela; HP memberi kabar dan mencatatnya di tab Kirim.
30. **Equalizer laptop**: preset Datar, Bass, Vokal, Film, Malam dan tujuh pita (lima pita dan preset milik Olyzano Desk jika Olyzano Desk terpasang), diatur dari halaman Pintasan atau tab Remote di app HP. Windows lewat Equalizer APO, Linux lewat EasyEffects; mati secara bawaan.
31. Pemutar musik di bilah samping: ikon app, posisi lagu yang bisa digeser, tombol putar/jeda yang langsung berganti, dan volume yang bisa diklik.
32. Splash screen saat app dibuka (logonya menjadi huruf O di nama Olyzano Link), hilang sendiri dalam sekitar 1,7 detik.
33. Halaman **Pintasan**:
    - **Mode presentasi**: di app HP, tombol besar Sebelumnya/Berikutnya mengganti slide di laptop (tombol panah), dengan timer, catatan pembicara, dan layar HP tetap menyala. **Laser**: geser jari di kotak laser, titik merah bercahaya muncul di layar laptop (jendela transparan di atas semua jendela, klik tembus). Linux butuh `xdotool` (X11), atau `python3` dengan izin `/dev/uinput` (Wayland).
    - **Hotspot satu klik**: USB tethering saat lewat kabel, atau nyalakan hotspot HP dan laptop langsung tersambung (nmcli di Linux, netsh di Windows). Jika HP menolak, halaman Hotspot di HP dibuka.
    - **Lanjut di laptop**: di HP, Bagikan video YouTube atau artikel ke **Buka di laptop**. Halamannya terbuka di browser laptop, video YouTube lanjut dari detik yang sama.
    - **Kunci otomatis** (Linux, pilihan, mati secara bawaan): laptop terkunci 30 detik setelah HP tidak tersambung lagi, kecuali laptop masih disentuh dalam 20 detik terakhir (`desktop/electron/idle.js`). Kalau begitu yang putus dianggap HP-nya, dan kunci ditahan sampai HP terdeteksi lagi; bisa juga membuka kunci saat HP kembali. Memutuskan HP sendiri lewat tombol Lupakan tidak ikut mengunci: kunci otomatis ditahan sampai HP terdeteksi lagi. Hanya HP yang hilang (kabel dicabut, WiFi putus, jauh) yang memicu kunci.
    - **OTP otomatis** (pilihan, mati secara bawaan): kode OTP dari notifikasi HP langsung disalin ke clipboard laptop dan dihapus setelah 30 detik.
34. **Touchpad dan keyboard dari HP** (mati secara bawaan, nyalakan di Pintasan): di app HP buka Remote, Touchpad. Satu jari menggerakkan penunjuk (makin cepat makin jauh), ketuk untuk klik, ketuk lalu ketuk-tahan untuk menyeret; dua jari menggulir, ketuk dua jari untuk klik kanan. Ada keyboard dan tombol Esc, Tab, panah, Salin, Tempel, Batal, Alt+Tab. Jika sambungan putus selagi pad terbuka (app laptop dimulai ulang, laptop tidur, WiFi sempat putus), HP menyambung ulang sendiri. Linux lewat `xdotool` (X11) atau mouse dan keyboard virtual `/dev/uinput` dengan `python3` (Wayland, tanpa paket tambahan; huruf, angka dan tanda baca tata letak US), Windows lewat SendInput tanpa pasang apa pun.
35. **Peringatan baterai HP** di laptop: hampir habis (10, 15, 20 atau 30%) dan penuh saat diisi (80, 90 atau 100%), sekali per kejadian, juga saat jendela Olyzano Link diperkecil.
36. **Screenshot otomatis ke laptop** (mati secara bawaan, nyalakan di app HP: Atur): setiap screenshot HP langsung ada di clipboard laptop, siap di-paste. Disimpan sementara di Gambar/Olyzano Link Screenshot dan dihapus otomatis setelah 24 jam; hanya file di folder itu yang dihapus.
37. **Scan dokumen ke PDF** (tab Kirim di app HP): pemindai dokumen Google memotong dan meluruskan halaman otomatis, bisa beberapa halaman, lalu PDF-nya masuk ke Unduhan/Olyzano Link di laptop. Butuh Layanan Google Play.
38. **HP sebagai mikrofon laptop** (tab Remote di app HP): suara 48 kHz dengan peredam gema dan derau HP. Linux: muncul sebagai mikrofon `Olyzano-Link-Mikrofon-HP` (PulseAudio atau PipeWire, butuh `pactl`). Windows: butuh VB-Audio Virtual Cable, lalu pilih mikrofon "CABLE Output". Suara diolah di laptop: volume naik otomatis ke tingkat bicara yang nyaman, dengung rendah dibuang, derau antar kata diredam, dan puncak dibatasi halus supaya tidak pecah.
39. **HP sebagai webcam laptop** (tab Remote di app HP): 720p H.264, kamera belakang atau depan, tampil di jendela Kamera HP. Linux: dengan v4l2loopback dan ffmpeg juga muncul sebagai kamera "Olyzano Link" di Zoom/Meet (`sudo apt install v4l2loopback-dkms ffmpeg && sudo modprobe v4l2loopback exclusive_caps=1 card_label="Olyzano Link"`). Windows: tangkap jendela Kamera HP dengan OBS lalu Start Virtual Camera. Gambar selalu tegak: HP mengirim posisi putarnya (portrait atau landscape, dari akselerometer) dan laptop memutarnya, juga untuk kamera virtual.
40. **Jalan di latar**: menutup jendela Olyzano Link hanya menyembunyikannya, jadi sambungan HP, notifikasi, clipboard, mirror dan equalizer tetap jalan. Ikon Olyzano Link di tray (dekat jam) membuka jendelanya lagi atau memilih **Keluar** untuk benar-benar menutup. Membuka Olyzano Link lagi dari menu aplikasi juga menampilkan jendela yang tersembunyi.
41. **Tampilan responsif**: di bawah 900 px lebar jendela, bilah samping menjadi rel ikon (pemutar musik disembunyikan, tombol tema di bawah); di bawah 640 px jarak dirapatkan. Jendela bisa diperkecil sampai 520 px.
42. **Bluetooth laptop**: halaman Sambung menampilkan perangkat Bluetooth yang sedang tersambung ke laptop (headset, speaker, mouse, keyboard, HP) dengan persen baterainya jika perangkat melaporkan, diperbarui tiap 30 detik. Linux lewat `bluetoothctl` (BlueZ); Windows dan macOS belum.
43. **Getaran halus (haptic) di HP**: tiap tombol di app bergetar singkat saat disentuh; di touchpad ada getaran berbeda untuk ketuk, klik kanan (dua kali), mulai menyeret (berat), dan tiap langkah gulir (ringan). Memakai efek bawaan Android 10 ke atas dan mengikuti pengaturan getar HP.
44. **Mirroring lebih stabil di WiFi**: lewat WiFi, scrcpy memakai penyangga video 40 ms dan suara 120 ms supaya gambar tidak patah dan suara tidak berderak; lewat kabel penyangga nol agar delay terendah. Jika HP terputus mendadak (WiFi hilang atau kabel tersenggol), mirroring menyambung ulang sendiri sampai 3 kali. Tutup jendela atau tombol Berhenti tidak memicu sambung ulang.
45. **Kesehatan baterai di HP**: beranda menampilkan kesehatan baterai (Baik, Terlalu panas, dan seterusnya), suhu, serta siklus pengisian dan persen kesehatan di Android 14 ke atas. Hanya nilai yang dilaporkan HP yang tampil; sebagian pabrikan (mis. Samsung) melaporkan siklus 0, jadi siklus disembunyikan.
46. **Sisa waktu kode pencocokan**: lembar Cocokkan kode di desktop dan di HP menampilkan hitung mundur "Berlaku 0:42". Lewat kabel 60 detik, lewat WiFi (Tanpa debug) 90 detik. Setelah habis tampil "Kode kedaluwarsa" dan pencocokan diulang dari awal.
47. **Statistik hari ini**: kartu "Hari ini" di beranda HP dan layar Statistik di desktop menampilkan waktu layar menyala, jumlah dan lama mengisi charger, persen baterai yang turun, grafik baterai tiap 30 menit (hijau saat mengisi), dan lima app terlama dipakai. Waktu layar dan app butuh izin khusus Akses penggunaan (tombol Izinkan di kartu). Baterai dan charger dicatat Olyzano Link sendiri tiap sekitar 15 menit dan saat charger dicolok atau dicabut, disimpan 7 hari di HP; Android tidak menyediakan riwayat ini, jadi grafik baru lengkap setelah app berjalan seharian dan bisa bolong jika sistem menghentikan app. Perhitungan ringkasan ada di shared/usage.js (ada tesnya).
48. **Halaman Sambung lebih rapi saat belum ada HP**: kartu Tanpa kabel dan Bluetooth pindah ke kolom kanan sehingga dua kolom seimbang, gambar HP dan laptop sejajar kolom itu, dan petunjuk "Belum ada HP terdeteksi" dipisah per cara (kabel, WiFi, tanpa debug).
49. **Ekosistem Bluetooth**: halaman Sambung di laptop dan tab Remote di HP menampilkan perangkat Bluetooth kedua sisi dalam satu daftar (di laptop, di HP, baterainya). Headset dan speaker yang sudah dipasangkan ke laptop bisa disambungkan atau dilepas dari kedua layar. Android tidak mengizinkan app menyambungkan headset, jadi memindahkannya kembali ke HP dilakukan dengan Lepas, lalu headset tersambung sendiri atau dipilih di Setelan HP. Mouse dan keyboard sengaja tidak bisa dilepas dari jauh. Laptop memberi kabar saat baterai perangkat Bluetooth hampir habis, mengikuti batas peringatan baterai HP. Linux saja.
50. **Salin tempel lewat Bluetooth**: di mode Tanpa debug, saat WiFi tidak terjangkau, HP otomatis pindah ke Bluetooth, jadi clipboard teks, notifikasi, SMS, remote dan file kecil (sampai 10 MB) tetap jalan. Syarat: HP dan laptop sudah dipasangkan di Setelan Bluetooth, kode Olyzano Link sudah dicocokkan sekali lewat WiFi, dan izin Bluetooth diberikan di app HP (Atur, Izin). Begitu laptop tersambung lewat Bluetooth, layanan Olyzano Link di HP dinyalakan lagi sendiri jika sempat dimatikan Android (`LaptopNearReceiver`), lalu mencoba WiFi dulu. Ini tidak berlaku jika app HP dihentikan paksa atau dimasukkan ke daftar tidur nyenyak Samsung. Mirroring, touchpad, mikrofon dan webcam tetap butuh WiFi atau kabel. Linux saja, butuh `python3-dbus` dan `python3-gi`.
51. **Salin ke laptop dari menu teks**: pilih teks di app mana pun di HP, lalu ketuk **Salin ke laptop** (kadang di balik titik tiga). Berlaku di semua cara sambung.
52. **Kendali laptop dari HP** (tab Remote): lihat baterai laptop, kunci layar, tidurkan, atau matikan. Tidur dan matikan mati secara bawaan; izinkan di Pintasan, Kendali dari HP, dan HP tetap meminta konfirmasi tiap kali. Linux saja.
53. **Remote media laptop** (tab Remote): judul yang sedang diputar, putar, jeda, lagu berikutnya atau sebelumnya, dan volume laptop. Berlaku untuk browser, Spotify, VLC dan app lain yang mendukung MPRIS.
54. **Jeda otomatis saat ada telepon**: musik dan video di laptop berhenti saat HP berdering, lalu lanjut setelah telepon selesai. Hanya yang dijeda Olyzano Link yang dilanjutkan. Menyala secara bawaan, bisa dimatikan di Pintasan.
55. **Tombol Setelan Cepat di HP**: Kunci laptop, Clipboard ke laptop, dan Touchpad laptop. Tambahkan lewat ikon pensil di panel Setelan Cepat HP.
56. **Pintu untuk Olyzano Desk** (`desktop/electron/onedesk.js`, Linux): tema Olyzano Desk dan program lain di laptop bisa membaca status HP serta meminta mirroring dan kirim file. Status ada di `$XDG_RUNTIME_DIR/onelink/status.json` selama Olyzano Link berjalan. Perintahnya `onelink-desktop --mirror` dan `onelink-desktop --send -- FILE...`, keduanya boleh ditambah `--phone=ID` dari berkas status. Perintah diteruskan ke Olyzano Link yang sudah berjalan, atau membukanya di tray lalu menunggu HP sampai 20 detik. Tanpa debug tetap meminta izin mirroring di HP. Equalizer juga memakai mesin suara Olyzano Desk jika tema itu terpasang, jadi pita dan presetnya mengikuti Olyzano Desk (lima pita), dan setelan di laptop, di HP, dan di Control Center selalu sama.
57. **Olyzano Cloud di HP** (tab Cloud, Linux dengan Olyzano Desk): lihat, buka, simpan, bagikan, dan unggah file yang tersimpan di server milikmu sendiri. Susunannya seperti pengelola file di HP: file terbaru, enam kategori, lalu semua folder dengan jalur di atasnya, urutan nama, tanggal, atau ukuran, dan tampilan daftar atau kotak. Tahan lama satu file untuk memilih beberapa sekaligus, lalu **Simpan ke HP** atau **Bagikan** (paling banyak 100 file sekali bagikan). Folder yang dipilih berarti semua isinya. Selama laptop terhubung semuanya lewat laptop. Untuk membukanya tanpa laptop, lihat nomor 59. **Foto kamera otomatis** menaikkan foto yang diambil setelah sakelarnya dinyalakan (foto lama, screenshot, dan video tidak ikut). Unggahan yang belum terkirim menunggu di HP, juga setelah app ditutup atau HP dimulai ulang, lalu dilanjutkan saat laptop terjangkau. Foto kamera menunggu WiFi atau kabel, tidak lewat Bluetooth. Android menghapus lokasi GPS dari foto yang dibaca app lain, jadi salinan di cloud tidak menyimpan lokasinya. Foto asli di HP tidak diubah.
58. **Pencarian cerdas di HP** (tab Cloud): cari "kucing di sofa", "struk belanja", atau "foto November". Laptop mencarinya di foto Gallery Olyzano Desk, tulisan di dalam foto, nama orang, dan isi dokumen cloud (PDF, Word, PowerPoint, Excel, LibreOffice, teks), lalu menampilkan kalimat dan halaman yang cocok. Tanpa internet dan tanpa saldo API. Isi foto dikenali AI lokal setelah kamu menekan **Mulai** di hasil pencarian atau tombolnya di Gallery. Saat laptop tidak terhubung, yang dicari hanya nama file.
59. **Cloud tanpa laptop** (tab Cloud): setelah dipasang sekali, HP membuka, menyimpan, membagikan, dan mengunggah langsung ke servermu lewat internet, juga saat laptop mati. Di laptop buka Pengaturan Olyzano Desk, **Cloud**, **Set up**, lalu tekan **Pasang** di HP dan jalankan perintah dari **Copy command** di server. Foto kamera menunggu WiFi, sedangkan file yang kamu pilih sendiri juga dikirim lewat data seluler. Foto tanpa gambar kecil di dalamnya tampil sebagai ikon sampai dibuka.
60. **File laptop di HP** (tab Cloud, **Laptop**): selama terhubung, buka, cari, simpan, dan bagikan isi Desktop, Dokumen, Unduhan, Gambar, Musik, dan Video. Hanya bisa dibaca, berkas tersembunyi tidak tampil, dan foldernya dipilih di laptop.
61. **Halaman Cloud di laptop** (Linux dengan Olyzano Desk): lihat ruang yang terpakai, jeda unggahan, buka folder dan enam kategori, dan cari isi foto dan dokumen, tanpa HP tersambung. Seret file atau folder ke mana saja di halaman ini, atau tekan **Pilih file**, untuk menyalinnya ke folder yang sedang dibuka. File aslinya tetap di tempatnya, dan yang tersembunyi tidak ikut. Tiap file bisa dibuka, dikirim ke HP (mode Debug aktif), atau dilihat di Dolphin. Menghapus tetap lewat Dolphin.
62. **Tautan berbagi** (halaman Cloud di laptop, Linux dengan Olyzano Desk): tekan **Bagikan** pada file atau **Bagikan folder**, pilih masa berlaku, sekali unduh, dan kata sandi, lalu tautannya langsung tersalin. Penerima membukanya di browser mana pun dan mengunduh satu per satu atau semuanya sebagai ZIP. **Tautan dibagikan** menampilkan sisa waktu, berapa perangkat yang membuka dan mengunduh, dan berapa kali tiap file diunduh. Masa berlakunya bisa diubah, dan tautannya bisa dimatikan. Domainnya disiapkan sekali di Pengaturan Olyzano Desk.
63. **Tautan berbagi dari HP** (setelah akses cloud dipasang di tab Cloud): tahan lama file di Cloud lalu tekan **Buat tautan**, atau pilih file dari HP lewat tanda tambah di **Tautan**. Di app mana pun, misalnya Galeri atau File Saya, tekan **Bagikan** lalu **Buat tautan**: panelnya tampil di atas app itu, tanpa membuka Olyzano Link. Pilihannya sama dengan di laptop, dan hasilnya langsung tersalin bersama kode QR. HP mengenkripsi dan mengirim sendiri ke server, jadi laptop boleh mati. Panel boleh ditutup selama mengunggah. Daftarnya satu dengan laptop, jadi tautan bisa diperpanjang atau dimatikan dari keduanya. Paling banyak 200 file dan 1 GB per tautan.
64. **Kode QR tautan di laptop:** setelah tautan jadi, laptop menampilkan kode QR nya untuk dipindai kamera HP. Kode itu juga ada di rincian setiap tautan aktif, dan dihitung di laptop oleh `shared/qr.js`.
65. **Agent Olyzano Desk di HP** (tab Remote, **Agent**, Linux dengan Olyzano Desk): lihat apa yang dikerjakan Agent di laptop, balas, jawab pertanyaannya, tinjau rencananya, dan izinkan atau tolak permintaannya. HP mendapat notifikasi saat Agent butuh jawaban atau selesai. Nyalakan dulu di Pengaturan Olyzano Desk, AI search, **Agent on your phone**, dan biarkan jendela Agent terbuka di laptop. Kata sandi hanya bisa diisi di laptop.
66. **Ask AI di HP** (tab Remote, **Ask AI**, Linux dengan Olyzano Desk): riwayat yang sama dengan Ask AI di laptop, pencarian obrolan, dan pertanyaan baru yang jawabannya muncul bertahap. Nyalakan dulu di Pengaturan Olyzano Desk, AI search, **Ask AI on your phone**.
67. **Lanjutkan video di HP** (Linux): video yang dibuka di browser laptop muncul di HP sebagai satu notifikasi tanpa bunyi. **Lanjutkan di sini** menjeda videonya di laptop dan membukanya di HP dari detik yang sama. Butuh ekstensi browser Plasma Integration dari KDE. Bisa dimatikan di Pintasan. Arah sebaliknya: **Bagikan**, lalu **Buka di laptop**.
68. **Pindahkan headset ke HP saat ada telepon** (Linux, mati secara bawaan, halaman Pintasan): laptop melepas headset saat HP berdering, lalu mengambilnya lagi setelah telepon selesai. Tidak berpindah selama app lain memakai mikrofon laptop. Cepatnya tergantung headset dan HP, karena Android tidak mengizinkan app menyambungkan headset.
69. **Olyzano Link di jam Wear OS** (Samsung Galaxy Watch, Google Pixel Watch, Xiaomi Watch, dan jam lain dengan Wear OS 3 ke atas): dicocokkan dengan HP lewat kode 6 digit di kedua layar. Halaman **Jam** di HP (tab Atur) menampilkan gambar jam menurut bentuknya. Cara memasangnya ada di [Jam Wear OS](#jam-wear-os).
    - **Kamera**: jam menjadi rana untuk kamera HP. Foto atau video, kamera depan atau belakang, dan delay 0 sampai 30 detik lewat tombol atau bezel. Hasilnya masuk galeri di `DCIM/Olyzano Link`. Android tidak mengizinkan app membuka kamera dari latar, jadi HP menampilkan notifikasi yang perlu diketuk sekali, kecuali Olyzano Link sedang terbuka. Jika layanan aksesibilitas Olyzano Link di HP menyala, jam memakai **app Kamera bawaan HP**: Olyzano Link membukanya lalu mengetuk tombol rananya, tanpa pratinjau dan tanpa balik kamera, dan HP harus dalam keadaan tidak terkunci (`SystemCamera.kt`). Di app HP, tab Atur, jam bisa diatur memakai **kamera Pro** Olyzano Link: layarnya mengikuti kamera iPhone dan Samsung (mode digeser, ketuk untuk fokus, penggaris geser di mode Pro, gambar kecil hasil terakhir): ada zoom (tombol atau cubit, termasuk di bawah 1x jika HP mengizinkan), preset, lampu, serta EV, ISO, rana, white balance, dan fokus manual; dari jam zoom lewat bezel. Kamera Pro juga bisa dibuka langsung dari app (`ProCamera.kt`). Jika Olyzano Cam terpasang (`camera/` ditandatangani kunci yang sama), kamera itu yang dipakai: jam menampilkan bidikannya, dan bisa mengganti mode serta zoom lewat bezel atau crown. Pintunya `CameraDoor.kt`.
    - **Presentasi**: **tangan naik turun dua kali lalu diam** untuk slide berikutnya, mundur lewat tombol di layar jam. Hanya dorongan yang berselang arah dan diapit diam yang dihitung, jadi goyangan terus menerus tidak ikut terbaca. Kekuatannya dipelajari lewat kalibrasi tiga gerakan, kepekaannya bisa diatur, dan gerakan bisa dikunci dengan satu ketukan (`Wave.kt`). **Laser** adalah sakelar: selama menyala, titik merah mengikuti arah tangan dan putaran pergelangan tidak mengganti slide. Saat pertama kali dinyalakan, jam meminta Anda menunjuk pojok kiri atas lalu kanan bawah layar, supaya titiknya pas dengan telunjuk selama lengan lurus; bisa diulang lewat **Kalibrasi ulang**. Titiknya tenang saat tangan diam dan tetap cepat saat bergerak, arah yang ditandai diambil sesaat sebelum ketukan (supaya guncangan ketukan tidak ikut), dan sesudah kalibrasi menunjuk ke luar layar tidak menggeser titik tengah. Selama layar Presentasi terbuka, layar jam tetap menyala supaya tidak tertutup sendiri saat Anda sedang menjelaskan (baterai lebih boros; geser ke kanan untuk mengakhiri).
    - **Laptop**: musik, volume lewat bezel atau crown, dan kunci laptop (Linux).
    - **Cari HP**, juga saat HP senyap dan Olyzano Link tertutup.
    - **Agent**: permintaan izin dari Agent Olyzano Desk tampil di jam. **Izinkan** hanya ada untuk perintah yang terbaca utuh, dan hanya saat jam dipakai dan tidak terkunci. Dijawab di laptop, HP, atau jam, kabarnya hilang di semuanya, juga di perangkat yang sempat terputus.
    - **HP tertinggal**: jam bergetar saat sambungannya putus. Diam saat HP sedang dicas, dan bisa didiamkan. Tanpa izin lokasi, jadi HP yang mati juga terbaca sebagai tertinggal.
    - **Bahasa** mengikuti perangkat: Indonesia jika jam atau HP berbahasa Indonesia, selain itu Inggris. Berlaku di jam, watch face, notifikasi dari jam, dan halaman Jam di HP. Halaman lain di HP masih berbahasa Indonesia. Kalimatnya di `Words.kt` dan `mobile/words.js`.
    - **Perangkat**: ketuk status di beranda jam untuk memutuskan HP atau laptop. **Putuskan** menyimpan pencocokannya dan **Sambungkan** mengembalikannya. **Lupakan perangkat** menghapusnya, jadi perlu kode baru. Laptop tidak mengunci diri karena diputuskan.
70. **Watch face Olyzano Desk** (Wear OS 5 ke atas): dua gaya, **Tumpuk** dan **Cincin baterai**, dengan baterai laptop dan HP, dan lima warna. Keduanya punya versi redup untuk always-on display. Tekan lama watch face untuk mengubahnya. Angka baterai laptop yang lebih lama dari 45 menit disembunyikan.
71. **Perbarui app HP dari laptop:** kalau APK yang dibawa laptop lebih baru, HP menampilkan satu notifikasi tanpa bunyi per versi dan kartu **Versi baru tersedia** di Beranda. Tekan **Perbarui**, lalu Android meminta konfirmasi. Pemeriksaan manual ada di tab **Atur**, baris **Versi app**.

Fitur 34 sampai 39 berjalan di kedua mode (Debug aktif dan Tanpa debug). Mikrofon dan webcam harus dinyalakan dari app HP yang sedang terbuka, karena Android melarang mikrofon dan kamera dimulai dari latar.

## Dua mode sambungan

- **Debug aktif** (bawaan): kabel USB atau Proses debug nirkabel. Semua fitur, termasuk mirroring dengan kontrol penuh (scrcpy), galeri, file dan app.
- **Tanpa debug**: WiFi biasa lewat app Olyzano Link HP, tanpa Opsi Pengembang. Pilih di halaman Sambung laptop, lalu di HP buka tab Atur, Tanpa debug, Cari laptop, dan cocokkan kode yang sama di kedua layar (ECDH P-256; semua isi lalu dienkripsi AES-256-GCM). HP menjalankan layanan latar dengan notifikasi tetap.
  - Bisa: notifikasi dan balas, SMS, angkat dan tolak panggilan, clipboard teks, kirim file dua arah (sampai 100 MB per file), Cari HP, pemutar musik, presentasi dan laser, equalizer laptop, Lanjut di laptop.
  - Mirroring: HP merekam layar dengan izin Android (MediaProjection), yang selalu diminta di HP tiap sesi. Hanya laptop yang sudah dicocokkan yang bisa meminta, dan namanya tampil sebelum izin. Ketuk dan geser dari laptop lewat Aksesibilitas Olyzano Link (dinyalakan sendiri di Setelan HP); mengetik belum bisa.
  - Butuh Debug aktif: galeri, daftar folder Download, buka dan kelola app, screenshot dan rekam layar, kondisi HP lengkap, clipboard gambar otomatis, suara HP.
  - Laptop membuka port 47801 (TCP) dan 47802 (UDP) di jaringan lokal selama Tanpa debug dipilih. Tanpa WiFi ada jalur cadangan lewat Bluetooth (`desktop/electron/btlink.js` dan `BtLink.kt`). Isinya tetap amplop terenkripsi yang sama, dan hanya perangkat yang sudah dipasangkan ke laptop yang bisa membuka sambungan.

## Isi project

| Folder | Isi |
| --- | --- |
| `desktop/` | Electron, Vite, React Native Web |
| `mobile/` | App Android (React Native dan Kotlin) |
| `shared/` | Warna (`theme.js`) dan ikon garis (`icons.js`) untuk laptop dan HP, serta perhitungan pemakaian (`usage.js`) dan susunan file cloud (`cloud.js`) |

Catatan tampilan:

1. Ubah warna di `shared/theme.js`; laptop dan HP mengikutinya. Warna latar jendela Android ada di `res/values/colors.xml` dan `res/values-night/colors.xml`.
2. Setelah mengubah `shared/icons.js`, jalankan `npm run icons` di folder `desktop` untuk membuat ulang `mobile/icons` dan logo.
3. Tab Cloud: antarmukanya `CloudTab` di `mobile/App.jsx`, kategori, urutan, dan isi foldernya dihitung `shared/cloud.js` (tesnya `desktop/src/cloud.test.js`), antrean unggahan dan unduhannya `Cloud.kt`, pintunya `/cloud` dan `/cloud-file` di `desktop/electron/notify.js`, dan isinya dikerjakan `app/awan_hp.py` milik Olyzano Desk lewat `desktop/electron/onedesk.js`. Halaman Cloud di laptop (`desktop/src/screens/Cloud.jsx`) memakai jalur yang sama lewat `cloudHere`. Tanpa laptop, `Direct.kt` membuka servernya lewat SFTP (`CloudServer.kt`, memakai JSch) dan membaca format enkripsi rclone (`CloudCrypt.kt`, memakai Bouncy Castle). Tesnya melawan rclone asli: `./gradlew --offline :app:cekCloud` di `mobile/android`. Tautan berbagi di HP: antarmukanya `mobile/Links.jsx`, pengirimannya `Links.kt` (layanan latar dan panel dari menu Bagikan), enkripsinya `ShareLinks.kt`, daftarnya disusun `linkRows` di `shared/cloud.js`, dan kode QR nya `shared/qr.js`. `python3 mobile/android/tes/tautan_hp.py` mengujinya silang dengan Olyzano Desk memakai server buatan.
4. Di Linux jendela laptop tanpa bingkai sistem; tombol tutup, perkecil dan perbesar digambar Olyzano Link sendiri.
5. Agent di HP: halamannya `mobile/Agent.jsx`, notifikasi dan permintaannya `Agent.kt`, dan sambungan ke Olyzano Desk di `agent` dan `watchAgent` di `desktop/electron/onedesk.js`.
6. Ask AI di HP: halamannya `mobile/Ask.jsx`, dan sambungan ke Olyzano Desk di `askAi` di `desktop/electron/onedesk.js`.
7. Lanjut di perangkat lain: aturannya di `desktop/electron/handoff.js`, dan notifikasi HPnya di `Continue.kt`.
8. Jam Wear OS: app jam di `mobile/android/wear` (layarnya `Screens.kt`, sambungannya `Phone.kt`, gerakannya `Wave.kt` dan `Pointer.kt`), sisi HP di `WatchHub.kt`, `WatchCamera.kt`, `RingService.kt`, dan `mobile/Watch.jsx`, dan aturan yang dipakai keduanya di `mobile/android/watchlink`. Watch face di `mobile/android/watchface`. Setelah mengubah warna atau ikon di `shared/`, jalankan juga `node scripts/wear-look.mjs` di folder `desktop`. Gambar jam di HP adalah gambar umum buatan sendiri, dari kotak dan lingkaran, bukan foto atau logo merek.
9. Pembaruan app HP: sisi laptop di `desktop/electron/update.js`, sisi HP di `Update.kt`. `versionCode` di `build.gradle` adalah waktu build (menit sejak 1970), dan `output-metadata.json` ikut dikemas sebagai `onelink.json` supaya laptop tahu versi APKnya.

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
4. Untuk notifikasi, buka app Olyzano Link di HP, tekan **Atur akses notifikasi**, lalu aktifkan Olyzano Link.

Untuk WiFi tanpa kabel (Android 11 ke atas), pakai form **Tanpa kabel**. Jika sudah tersambung kabel, pilih mode **WiFi** atau **Turbo** di kartu HP (berlaku sampai HP dinyalakan ulang).

Hasil screenshot, rekaman, dan unduhan ada di folder `Olyzano Link` di dalam Gambar, Video, dan Unduhan.

## Jam Wear OS

Butuh jam dengan Wear OS 3 ke atas yang sudah dipasangkan ke HP Android lewat app bawaannya (Galaxy Wearable, Pixel Watch, Mi Fitness). iPhone tidak bisa. Watch face butuh Wear OS 5 ke atas.

Bangun ketiga APK, lalu pasang `app` ke HP dan dua lainnya ke jam. Ketiganya harus ditandatangani kunci yang sama, kalau tidak jam dan HP tidak bisa saling menemukan.

```bash
cd mobile/android && ./gradlew :app:assembleRelease :wear:assembleRelease :watchface:assembleRelease
```

Hasilnya di `app`, `wear`, dan `watchface`, masing masing di `build/outputs/apk/release/`.

**Galaxy Watch Ultra, dan Galaxy Watch lain:**

1. Di jam: Pengaturan, Tentang jam, Informasi perangkat lunak, lalu ketuk Versi perangkat lunak lima kali.
2. Kembali ke Pengaturan, Opsi pengembang. Nyalakan **ADB debugging**, matikan WiFi otomatis (**Turn off automatic Wi-Fi**), sambungkan jam ke WiFi yang sama dengan laptop, lalu nyalakan **Wireless debugging**.
3. Di Wireless debugging, buka **Pair new device**. Jalankan di laptop dengan alamat dan kode yang tampil:

```bash
adb pair ALAMAT:PORT_PAIRING
```

4. Kembali satu layar, lalu pakai alamat dan port yang tampil di Wireless debugging:

```bash
adb connect ALAMAT:PORT
```

```bash
adb -s ALAMAT:PORT install wear/build/outputs/apk/release/wear-release.apk
```

```bash
adb -s ALAMAT:PORT install watchface/build/outputs/apk/release/watchface-release.apk
```

5. Matikan lagi Wireless debugging setelah selesai, karena boros baterai.
6. Buka Olyzano Link di jam, tekan **Mulai**, lalu cocokkan kodenya di HP. Untuk watch face, tekan lama layar jam, geser sampai pilihan tambah, dan pilih **Olyzano Desk**.

**Emulator:** di Android Studio, Device Manager, buat jam Wear OS dan HP Android 11 ke atas dengan Play Store, lalu pilih **Pair Wearable** di menu HP. Pasang APK dengan `adb -s emulator-XXXX install`. Kamera, gerakan, dan getaran hanya bisa dinilai di perangkat asli.

Batasannya:

- Tombol Quick di Galaxy Watch Ultra dan tombol Home milik sistem, jadi Olyzano Link tidak bisa memakainya. Jam yang menyediakan tombol tambahan untuk app memakainya sebagai rana dan ganti slide.
- Slide, laser, dan kendali laptop lewat HP, jadi HP harus tersambung ke laptop.
- Always-on di dalam app Olyzano Link mengikuti Wear OS 6. Di versi sebelumnya jam kembali ke watch face saat layarnya redup, tetapi gerakan presentasi tetap terbaca.

## Keamanan

1. Fitur terkunci sampai kode dicocokkan di kedua perangkat. Kode berlaku 60 detik (WiFi 90 detik), dengan hitung mundur di kedua layar.
2. Sambungan berikutnya dibuktikan dengan token rahasia (HMAC). Token di desktop dienkripsi dengan keyring sistem, atau disimpan dengan izin 0600 jika keyring tidak tersedia.
3. Server notifikasi hanya mendengar di `127.0.0.1` dan notifikasi tidak disimpan ke disk.
4. Perintah pencocokan di HP hanya bisa dikirim oleh adb.
5. Balasan notifikasi dan clipboard ke HP juga harus membawa HMAC dari token, jadi program adb lain tanpa token ditolak. Teks dikirim dalam base64 agar aman melewati shell HP.
6. SMS, tolak/bisukan panggilan, dan Cari HP juga memakai HMAC token. SMS hanya dibaca saat diminta dan tidak disimpan ke disk komputer.
7. Pratinjau galeri disimpan sebagai cache kecil (JPEG 320 px) di folder data aplikasi dan dihapus saat perangkat dilupakan. Nama file hanya masuk ke perintah shell HP di dalam kutip tunggal yang aman.

8. Perintah presentasi, laser, dan Buka di laptop dari HP juga membawa HMAC token; Buka di laptop hanya menerima alamat http/https.
9. OTP otomatis tidak berjalan saat laptop terkunci, notifikasinya hanya menampilkan dua angka terakhir, dan clipboard dikosongkan setelah 30 detik (jika isinya masih kode itu).
10. Buka kunci otomatis hanya membuka kunci yang dibuat Olyzano Link. Jika wajahmu terdaftar di Olyzano Desk, HP saja tidak cukup: laptop baru terbuka setelah wajahmu juga terlihat kamera inframerah (`createOpener` di `desktop/electron/remote.js`). Kameranya hanya dipakai saat laptop disentuh, dan berhenti setelah lima kali melihat orang lain. Tanpa wajah yang terdaftar, siapa pun yang membawa HP-mu ke dekat laptop bisa membukanya, jadi pakai hanya di tempat yang kamu percaya.
11. Touchpad, mikrofon dan webcam dari HP memakai satu aliran per fitur yang setiap paketnya dienkripsi AES-256-GCM dengan token HP dan diikat ke jenisnya, di kedua mode. Laptop hanya menerima aliran dari HP yang sudah dicocokkan, dan touchpad hanya jika diizinkan di Pintasan. Teks yang diketik dikirim ke PowerShell sebagai base64, tidak pernah sebagai perintah.
12. Screenshot otomatis hanya disimpan di folder oneLink Screenshot; pembersihan tiap jam hanya menghapus file biasa di folder itu yang lebih tua dari 24 jam, tanpa masuk subfolder atau mengikuti tautan.
13. Perintah kendali laptop (kunci, tidur, matikan, musik) membawa waktu dan nilai acak sekali pakai, jadi paket yang direkam tidak bisa dikirim ulang.
14. Pintu untuk Olyzano Desk tidak membuka port. Berkas statusnya (nama, ID, dan baterai HP) berizin 0600, dan perintahnya hanya bisa datang dari program yang berjalan di akunmu. File hanya dikirim ke HP yang sudah dicocokkan, dan hasilnya selalu tampil sebagai notifikasi.
15. Olyzano Cloud di HP hanya mengenal ID file, bukan alamatnya di laptop. Laptop menolak semua yang di luar folder `OneDesk Cloud`, folder foto Gallery, dan folder laptop yang kamu pilih, termasuk lewat tautan dan folder tersembunyi. HP yang sudah dicocokkan bisa melihat dan menambah, tetapi tidak bisa menghapus atau menimpa. Daftar nama file terakhir disimpan di penyimpanan privat app dan dihapus saat laptop dilupakan. Untuk akses tanpa laptop, kunci cloud disimpan di HP dalam keadaan terenkripsi oleh Android Keystore, dan kunci SSH HP tidak bisa dikeluarkan dari sana. App hanya menambah berkas di `inbox`, tetapi secara teknis kunci SSH itu boleh menulis di folder cloud server. Kalau HP hilang, cabut aksesnya dari Pengaturan Olyzano Desk dan jalankan perintahnya di server.
16. Tautan berbagi dienkripsi di laptop sebelum diunggah, dan kuncinya hanya ada di tautan itu sendiri. Siapa pun yang memegang tautan lengkapnya bisa membukanya selama masih berlaku, jadi pakai kata sandi untuk isi yang penting. Kartu daftarnya, termasuk tautan lengkapnya, disimpan di server dalam keadaan terenkripsi dengan kunci cloud, jadi HP yang aksesnya sudah dipasang bisa melihat, membuat, dan mematikan tautan. Kode QR dihitung di HP tanpa layanan luar. Panel **Buat tautan** menolak alamat file milik Olyzano Link sendiri, supaya app lain tidak bisa menitipkannya.
17. Agent di HP hanya meneruskan permintaan yang dikenal, dan setiap permintaan membawa waktu serta nilai acak sekali pakai. Olyzano Desk yang memutuskan apa yang boleh dijawab dari HP. Tombol **Izinkan** di notifikasi hanya ada untuk permintaan yang pendek dan jelas, dan HP yang terkunci harus dibuka dulu (Android 12 ke atas). Di Android yang lebih lama tombolnya hanya **Tolak**.
18. Ask AI di HP memakai pengaman yang sama. Kunci API dan isi lampiran tidak pernah dikirim ke HP.
19. Video yang ditawarkan ke HP hanya alamat web dari ekstensi browser, dan hanya dikirim ke HP yang sudah dicocokkan.
20. Jam dan HP mencocokkan kode dengan cara yang sama seperti HP dan laptop (ECDH P-256, berlaku 90 detik), dan token baru dipakai setelah keduanya menekan Cocok. Setiap pesan lalu dienkripsi AES-256-GCM dan bernomor, jadi rekamannya tidak bisa dikirim ulang. Jam tidak memegang token laptop: perintahnya diperiksa HP dulu, dan mematikan laptop tidak bisa dari jam. Jawaban Agent terikat ke ID permintaannya, jadi ketukan yang terlambat tidak pernah menyetujui permintaan lain.
21. Laptop yang diputuskan menolak semua permintaan dari HP itu kecuali disambungkan lagi dengan token yang sama.
22. Pembaruan app diambil lewat jalur bertanda tangan yang sama, diperiksa ukuran dan SHA 256nya, dan selalu dikonfirmasi di Android. APK masih ditandatangani kunci debug yang ada di repo, jadi buat kunci rilis sendiri sebelum Olyzano Link dibagikan ke orang lain.

Izin di HP: SMS butuh izin SMS (dan Kontak untuk nama pengirim) lewat tombol **Izinkan SMS** di app. Pop-up panggilan memakai akses notifikasi yang sama dengan fitur notifikasi. Tolak dan Bisukan memakai tombol keras Android lewat adb, jadi tidak butuh izin telepon; di beberapa HP tombol Tolak bisa tidak berlaku. Cari HP tidak terdengar jika mode Jangan Ganggu juga memblokir alarm. Tombol **Angkat** butuh izin Angkat panggilan di app HP; tanpa izin itu Olyzano Link mencoba tombol keras Android. Dengarkan di laptop memakai sumber suara panggilan scrcpy, yang ditolak oleh sebagian HP. Menyalakan hotspot bisa memutus sambungan WiFi adb HP, dan USB tethering bisa memutus adb kabel sebentar.

Batasan Android: app hanya boleh membaca clipboard saat tampil di depan. Mode **Manual** memakai tombol di app Olyzano Link. Mode **Otomatis dua arah** menjalankan server kecil scrcpy (tanpa video dan audio) lewat adb, yang boleh membaca clipboard; ia hanya bangun saat clipboard berubah, jadi ringan untuk baterai. Server ini hanya jalan selama Olyzano Link di komputer terbuka dan pilihannya menyala. Arah komputer ke HP butuh app Olyzano Link di HP yang sudah dipasang.

Hemat sumber daya: halaman desktop dimuat saat dibuka saja, dan saat jendela Olyzano Link diperkecil atau disembunyikan, Olyzano Link berhenti membaca baterai dan media HP dan memeriksa perangkat lebih jarang.

Batasan: pencocokan kode mengunci fitur Olyzano Link saja. Program lain di komputer yang sudah diizinkan USB debugging tetap bisa mengakses HP. Mode **WiFi** dan **Turbo** membuka port adb di jaringan sampai HP dinyalakan ulang, jadi pakai di jaringan yang Anda percaya.

## Suara HP tidak keluar?

Mode senyap HP hanya membisukan dering dan notifikasi, jadi suara video, musik dan game tetap diteruskan ke komputer. Jika suara tetap tidak keluar, Olyzano Link menampilkan sebabnya (misalnya speaker komputer tidak bisa dibuka, atau suara sedang dipakai rekaman layar). Tekan **Salin log** di kartu Suara HP untuk menyalin log terakhir (mirroring, jendela app, rekam layar dan kontrol media); log juga tersimpan di folder data aplikasi, di `logs/`.

Jendela app: app yang sedang terbuka di HP dimulai ulang supaya tampil di jendela sendiri, karena Android memakai ulang tugas app di layar utama. Layar virtual dibuat tanpa launcher dan taskbar Samsung.

Matikan layar HP: jika HP menolak mematikan layarnya, Olyzano Link memberi tahu setelah 8 detik, dan mirroring tetap jalan dengan layar menyala.

## Kemasan

```bash
cd desktop && npm run dist:linux
```

Jalankan hasilnya dari `desktop/release/`. Jika muncul galat `libfuse.so.2`, pasang FUSE 2 (`sudo apt install libfuse2t64`) atau jalankan:

```bash
./desktop/release/Olyzano\ Link-1.0.0.AppImage --appimage-extract-and-run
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

Gerakan, laser, pencocokan, dan aturan Agent di jam diuji tanpa jam. Gerakannya buatan komputer, bukan rekaman dari pergelangan tangan, jadi kepekaannya tetap perlu dicoba di jam asli:

```bash
cd mobile/android && ./gradlew :wear:cekJam
```

## Unduhan

Folder `download/` (tidak ikut git, ukurannya besar) berisi `Olyzano-Link.apk` untuk HP, `Olyzano-Link-Setup-Windows.exe` untuk Windows 10 atau 11 (x64), dan `Olyzano-Link-Linux.AppImage`, plus `SHA256SUMS.txt` untuk memeriksa berkas. Installer Windows dibangun dengan `npm run dist:win` di folder `desktop` (wine terpasang) dan belum ditandatangani, jadi Windows SmartScreen akan menampilkan peringatan: pilih Informasi lebih lanjut, lalu Tetap jalankan. Fitur khusus Windows (tray, Bluetooth, mikrofon dan kamera virtual) belum diuji di Windows asli.

Keluaran log dan JSON di halaman SSH dirapikan otomatis (`shared/pretty.js`). Tombol **Tampilan asli** mengembalikan teks aslinya, dan di Terminal ada **Baca dengan rapi**.
