# Olyzano Cam

App kamera Android yang berdiri sendiri, terpisah dari app Olyzano Link. Kodenya di repo ini karena satu ekosistem. Tampilannya memakai warna dan ikon yang sama (`shared/`).

## Yang sudah ada (versi 0.8)

- **Foto:** sekali tekan mengambil lima jepretan dari gelap ke terang, lalu digabung jadi satu. Caranya, sumbernya, dan hasil ukurnya ada di `KUALITAS.md`. Benda yang bergerak tidak berbayang. Bisa dimatikan di Lainnya. **Jepret tanpa jeda** memakai gambar pratinjau terakhir sebagai acuannya, jadi momennya tidak telat; hanya di tempat terang dan berhenti sendiri jika HP panas atau pratinjaunya tersendat. Hasil gabungannya disimpan sebagai **Ultra HDR** (`Hdr.kt`): layar yang mendukung menampilkan jendela dan langit lebih terang, layar biasa menampilkan foto biasa.
- **Malam:** delapan jepretan yang sama terang, digabung untuk menghapus derau. **Cahaya** menumpuk jepretan selama 5 sampai 30 detik: *Jejak* menyimpan lampu yang lewat sebagai garis, *Air halus* merata-ratakan semuanya.
- **Potret:** orang, hewan, atau bendanya dipisahkan dari latar, lalu latarnya diburamkan. Buramnya masih bisa diubah di layar hasil, untuk 30 foto terakhir.
- **Video:** 720p, 1080p, dan 4K, 24 sampai 60 fps sesuai yang dibuka HP, dengan jeda, lampu, dan penstabil sampai 1080p 30. Tahan tombol jepret di mode Foto untuk langsung merekam, geser ke gembok supaya terus. **Kunci tegak** menjaga videonya tetap vertikal walau HP diputar sampai satu putaran penuh. Pandangannya dipotong sekitar 1,7 kali, jadi lensa lebar dipakai supaya 1x tetap terasa 1x, dan kualitasnya 1080p 30. Butuh giroskop, hanya kamera belakang.
- **Mode bawaan HP** (Lainnya, "dari Samsung" di HP Samsung): Malam, HDR, dan Bokeh dari pabrikan, jika HP membukanya untuk app lain. Untuk Malam menyala dari awal. Jika HP menolak, app kembali ke caranya sendiri.
- **Gimbal:** pilihan penstabil video yang menghapus goyangan jalan memakai giroskop, tanpa menegakkan arahnya. 1080p 30, kamera belakang.
- **Pindai dokumen:** saat kertas terlihat di mode Foto, tepinya ditandai dan muncul **Pindai kertas ini**. Foto lama juga bisa dijadikan dokumen dari halaman hasil. Kertasnya diluruskan, bayangannya dihapus, tepinya bisa digeser, dan beberapa halaman jadi satu PDF di `Unduhan/Olyzano Cam`.
- **Ke laptop:** mengirim foto, video, atau PDF lewat app Olyzano Link di HP.
- **Kendali dari jam** (Lainnya): layar Kamera di app jam Olyzano Link menampilkan bidikan Olyzano Cam, dan bisa memotret, merekam, zoom, membalik kamera, dan mengganti mode. Jam hanya bisa bicara dengan app Olyzano Link, jadi Olyzano Cam lewat pintu `CameraDoor` di sana. Butuh Olyzano Link HP dan jam dari cabang `claude/onelink-wear-camera`.
- **Manual:** ISO, rana, fokus, warna, dan terang, dengan penggaris yang digeser. Ada histogram.
- **Pindah mode:** geser kiri atau kanan di gambar kamera atau di bilah mode, atau ketuk namanya.
- **Membidik:** ketuk untuk fokus, tahan untuk mengunci fokus dan terang, geser naik turun setelah mengetuk untuk mengatur terang, cubit untuk zoom. Ada timer, lampu kilat (menyala sampai terangnya terukur, lalu memotret), garis bantu, dan kamera depan. Tombol volume ikut memotret. Ada pintasan untuk panel atas HP (`CameraTile.kt`).
- **Telapak tangan** (Lainnya): angkat telapak yang terbuka untuk memulai hitung mundur.
- **Cap waktu dan lokasi** (Lainnya): ditulis di pojok foto. Mati dari awalnya. Izin lokasi baru diminta saat cap lokasi dinyalakan.
- **Hasil:** geser untuk melihat foto dan video lain, tarik ke bawah untuk kembali. Video langsung diputar, dengan jeda dan bilah waktu. Ada pembanding satu jepretan dengan gabungannya, dan cubit untuk melihat dari dekat. **Galeri** membuka fotonya di app galeri HP.
- **Amankan:** membuat salinan untuk dibagikan. Wajah, NIK, nomor kartu, rekening, nomor HP, PIN, email, pelat nomor, dan tanggal lahir dicari dan ditutup, lalu diberi watermark. Yang ditutup diganti beberapa warna rata-rata, jadi tidak bisa ditajamkan lagi. Bagian lain ditutup dengan jari. Salinannya tanpa EXIF, foto aslinya tidak berubah.
- **Cek kamera HP:** menampilkan yang dibuka HP untuk app lain. **Salin laporan** menyalin semuanya sebagai teks.

Belum ada: gaya warna, ikuti objek, dan rekam mundur. HP yang tidak membuka ISO dan rana memakai empat jepretan. RAW baru dicek, belum dipakai.

Izinnya kamera, mikrofon (hanya saat video pertama), dan lokasi (hanya untuk cap lokasi). App ini tidak punya akses internet: semua pengenalan dihitung di HP. Satu pengecualian yang tidak lewat app ini: nama tempat untuk cap lokasi ditanyakan ke layanan lokasi Android (`Geocoder`). Foto masuk ke `DCIM/Camera`.

## Membangun

Butuh Android SDK 37 dan JDK 17, sama dengan `mobile/`. Isi `local.properties` dengan `sdk.dir=...`, atau pasang `ANDROID_HOME`.

```
cd camera
./gradlew assembleRelease      # app/build/outputs/apk/release/app-release.apk
./gradlew :app:cekKamera       # tes tanpa HP
```

Kerja kamera (`Cam.kt`) selalu di thread `kamera`, bacaan lensa dan galeri di thread `IO`. Jangan panggil Camera2 dari thread utama: membuka dan menutup kamera bisa memakan ratusan milidetik.

Jika APK dirakit tanpa Gradle, kode Kotlin dan pustakanya harus melewati D8 atau desugar yang setara. Android tidak punya `LambdaMetafactory`, jadi lambda yang belum diubah membuat app berhenti saat dibuka (itu yang terjadi di APK 0.1).

## Isi

| Berkas | Tugasnya |
| --- | --- |
| `MainActivity.kt` | Menyambungkan semuanya |
| `Cam.kt` | Camera2: pratinjau, fokus, dan rentetan jepretan YUV |
| `Bracket.kt` | ISO dan rana untuk tiap jepretan |
| `Merge.kt` | Menyelaraskan dan menggabungkan jepretan, tanpa kelas Android |
| `Probe.kt`, `Ability.kt` | Kemampuan kamera HP dan laporannya |
| `Film.kt` | Kualitas video dan perekamnya |
| `Level.kt`, `Rig.kt` | Kunci tegak dan Gimbal: hitungannya dari giroskop, dan gambarnya di GPU |
| `Extra.kt` | Mode Malam, HDR, dan Bokeh dari pabrikan (Camera2 Extensions) |
| `Hdr.kt` | Menyusun berkas Ultra HDR dari foto dan peta terangnya |
| `Scan.kt`, `Papers.kt` | Mencari tepi kertas, meluruskan, menghapus bayangan, dan menulis PDF. `Scan.kt` tanpa kelas Android |
| `Wrist.kt` | Sambungan ke jam lewat app Olyzano Link |
| `Reel.kt` | Memutar video di halaman hasil |
| `Portrait.kt` | Memisahkan subjek dan memburamkan latar, tanpa kelas Android |
| `Trail.kt` | Menumpuk cahaya panjang, tanpa kelas Android |
| `Sight.kt` | Mencari wajah, telapak, dan tulisan dari keluaran model, serta aturan nomor yang ditutup. Tanpa kelas Android |
| `Net.kt` | Menjalankan model TensorFlow Lite dari `assets/` |
| `Guard.kt` | Penutup, watermark, cap, dan berkas salinan untuk dibagikan |
| `Place.kt` | Nama tempat untuk cap lokasi |
| `Store.kt` | JPEG, EXIF, dan galeri |
| `Ui.kt`, `Screens.kt`, `Stage.kt`, `Pen.kt` | Keadaan layar, gambar layar, sentuhan, dan alat gambarnya |
| `Motion.kt` | Gerakan pegas untuk semua transisi |
| `Crash.kt` | Mencatat error yang menghentikan app, supaya bisa disalin dari HP |
| `Look.kt` | Dibuat oleh `node camera/alat/rupa.mjs` dari `shared/` |

## Model

Semuanya model terbuka berlisensi Apache 2.0, di `app/src/main/assets/`:

| Berkas | Asalnya |
| --- | --- |
| `utama.tflite` | U-2-Net kecil (`u2netp`), pencari benda yang menonjol. Berkas ONNX resminya diubah dengan onnx2tf, hanya keluaran pertamanya yang dipakai, lalu bobotnya dijadikan float16 oleh `alat/model-setengah.py` |
| `orang.tflite` | Cadangan jika `utama` tidak menemukan subjek. MediaPipe Selfie Segmentation. Satu operasi khususnya diganti `TRANSPOSE_CONV` bawaan oleh `alat/model-potret.py`, hasilnya sama persis |
| `wajah.tflite`, `telapak.tflite`, `tangan.tflite` | MediaPipe Face Detection, Palm Detection, dan Hand Landmark |
| `teks.tflite`, `baca.tflite` | PaddleOCR PP-OCRv3, diubah dari ONNX dengan onnx2tf. Model bacanya dipangkas ke huruf Latin dan angka oleh `alat/model-pangkas.py`, dan bobot keduanya dijadikan float16 oleh `alat/model-setengah.py` |

Penggabungnya memakai exposure fusion (Mertens dkk., 2007) dengan penyelarasan per petak dan pembuangan gerakan. Ini hitungan biasa, bukan model AI. Tepi Potret diluruskan dengan guided filter (He dkk., 2013).
