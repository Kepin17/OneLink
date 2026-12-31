# One Camera

App kamera Android yang berdiri sendiri, terpisah dari app oneLink. Kodenya di repo ini karena satu ekosistem. Tampilannya memakai warna dan ikon yang sama (`shared/`).

## Yang sudah ada (versi 0.4)

- **Foto:** sekali tekan mengambil lima jepretan dari gelap ke terang, lalu digabung jadi satu. Benda yang bergerak tidak berbayang. Bisa dimatikan di Lainnya.
- **Malam:** delapan jepretan yang sama terang, digabung untuk menghapus derau.
- **Manual:** ISO, rana, fokus, warna, dan terang, dengan penggaris yang digeser. Ada histogram.
- **Pindah mode:** geser kiri atau kanan di gambar kamera atau di bilah mode, atau ketuk namanya.
- **Membidik:** ketuk untuk fokus, tahan untuk mengunci fokus dan terang, geser naik turun setelah mengetuk untuk mengatur terang, cubit untuk zoom. Ada timer, lampu kilat, garis bantu, dan kamera depan. Tombol volume ikut memotret.
- **Hasil:** geser garisnya untuk membandingkan satu jepretan dengan gabungannya, cubit untuk melihat dari dekat. **Galeri** membuka fotonya di app galeri HP.
- **Cek kamera HP:** menampilkan yang dibuka HP untuk app lain. **Salin laporan** menyalin semuanya sebagai teks.

Belum ada: Potret, Video, scan, dan gaya warna. HP yang tidak membuka ISO dan rana memakai dua jepretan. RAW baru dicek, belum dipakai.

Izinnya hanya kamera. Tidak ada akses internet. Foto masuk ke `DCIM/Camera`.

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
| `Store.kt` | JPEG, EXIF, dan galeri |
| `Ui.kt`, `Screens.kt`, `Stage.kt`, `Pen.kt` | Keadaan layar, gambar layar, sentuhan, dan alat gambarnya |
| `Motion.kt` | Gerakan pegas untuk semua transisi |
| `Crash.kt` | Mencatat error yang menghentikan app, supaya bisa disalin dari HP |
| `Look.kt` | Dibuat oleh `node camera/alat/rupa.mjs` dari `shared/` |

Penggabungnya memakai exposure fusion (Mertens dkk., 2007) dengan penyelarasan per petak dan pembuangan gerakan. Ini hitungan biasa, belum model AI dari daftar jurnal.
