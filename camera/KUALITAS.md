# Kualitas foto dan video

Cara yang dipakai mulai versi 0.7, asalnya, dan hasil ukurnya. Diukur di komputer, di pemandangan buatan yang dilewatkan ke kamera tiruan (goyangan tangan, derau foton, mosaik Bayer, penghalus derau HP, YUV 8 bit). Belum diukur di HP sungguhan.

## Yang diubah

| Bagian | Sebelumnya | Sekarang | Sumber |
| --- | --- | --- | --- |
| Penyelarasan | Bulat ke satu piksel | Sampai pecahan piksel, disusun ulang dengan kurva Catmull-Rom | Monod dkk., 2021 (kurva kuadrat di sekitar beda terkecil) |
| Acuan mode Malam | Jepretan pertama | Jepretan yang paling tajam, dan yang kabur menyumbang lebih sedikit | Li dkk., 2026 (idenya: yang kabur bobotnya kecil) |
| Sisa derau | Tidak diolah | Diukur dari fotonya sendiri per tingkat terang, lalu dihaluskan sebesar itu saja | Liba dkk., 2019; Wang dan Leng, 2026 |
| Bercak warna | Tidak diolah | Penyaring terpandu dengan terangnya sebagai panduan, dua ukuran | Wang dan Leng, 2026; He dkk., 2013 |
| Ketajaman | HP mempertajam tiap jepretan, lalu ditambah lagi | HP diminta tidak mempertajam, dan dipertajam sekali di akhir dengan batas supaya tepinya tidak bergaris | Urutan yang sama dengan HDR+ (dibahas di Liba dkk., 2019) |
| Bagian terang | Jepretan tergelap -2 | -3, dan warna yang hampir mentok diredam | |
| Video Kunci tegak | Tiap gambar berdiri sendiri | Ditumpuk dengan gambar sebelumnya, diluruskan dari giroskop, yang bergerak tidak ikut | Ehmann dkk., 2018 (idenya: tumpukan yang tahan salah sejajar) |
| Rekaman H.264 | Profil bawaan, 16 Mbps di 1080p 30 | Profil High, 20 Mbps | |
| Potret | Model khusus orang | Model benda menonjol, dilihat dua kali, tepi dari penyaring terpandu warna | Qin dkk., 2020 (U-2-Net); He dkk., 2013 |

## Hasil ukur

Detail: kemiripan pola halus dengan gambar yang bersih, 1 berarti sama persis. Derau: persen dari terangnya di bidang polos.

| Pemandangan | Detail, satu jepretan | Detail, 0.6 | Detail, 0.7 | Derau, satu jepretan | Derau, 0.6 | Derau, 0.7 |
| --- | --- | --- | --- | --- | --- | --- |
| Terang | 0,981 | 0,970 | 0,982 | 3,6 | 2,0 | 1,8 |
| Dalam ruangan | 0,929 | 0,955 | 0,965 | 4,8 | 2,5 | 2,4 |
| Malam | 0,820 | 0,925 | 0,927 | 6,3 | 4,9 | 4,4 |

Kolom 0.6 memakai jepretan yang sudah dihaluskan dan dipertajam HP, kolom 0.7 yang belum. Di tempat terang, 0.6 kalah tajam dari satu jepretan karena meleset sampai setengah piksel.

Video Kunci tegak, dibanding gambar tanpa derau: ISO 1600 dari 33,1 ke 39,6 dB, ISO 3200 dari 30,2 ke 37,4 dB. Di ISO 100 turun 0,7 dB dan tidak terlihat. Angka ini memakai giroskop yang sempurna, jadi di HP hasilnya akan lebih kecil.

## Tambahan 0.8, diukur di komputer

- Gimbal: goyangan jalan di giroskop buatan turun dari 46 ke 2 derajat, HP tegak maupun mendatar.
- Tepi kertas: meleset paling besar 6 titik di kertas uji, dan tidak ada yang ketemu di sembilan foto tanpa kertas.
- Ultra HDR: berkasnya dibuka oleh `libultrahdr` 2.0.2. Di foto uji, jendelanya 2,9 kali putih biasa dan ruangannya tidak berubah.
- Jepret tanpa jeda: diuji dengan kamera tiruan. Gambar paling tajam sebelum tombol ditekan jadi acuannya. Selisih waktunya di HP belum diukur.

## Sumber

Yang dibaca isinya:

- Monod, Delon, Veit. An Analysis and Implementation of the HDR+ Burst Denoising Method. Image Processing On Line 11, 2021. https://arxiv.org/abs/2110.09354
- Liba dkk. Handheld Mobile Photography in Very Low Light. ACM Transactions on Graphics, 2019. https://arxiv.org/abs/1910.11336
- Li dkk. Lucky High Dynamic Range Smartphone Imaging. ACM Transactions on Graphics 45(4), 2026. https://arxiv.org/abs/2604.19976

Yang dibaca abstraknya saja:

- Wang, Leng. Multi resolution based local adaptive guided filter for fast large scale image denoising. Pattern Recognition 171, 112110, 2026. https://doi.org/10.1016/j.patcog.2025.112110
- Ehmann dkk. Real-Time Video Denoising on Mobile Phones. ICIP 2018. https://research.google/pubs/real-time-video-denoising-on-mobile-phones/

Rujukan umum: Mertens dkk. (2007) untuk exposure fusion, He dkk. (2013) untuk guided filter, dan Qin dkk. (2020) untuk U-2-Net.

Dibaca tetapi tidak dipakai: Dong dkk., Sensors 25(8) 2452, 2025 (bobot terang yang berubah-ubah, untuk kamera industri yang diam) dan Jiang dkk., Sensors 25, 5567, 2025 (sekitar 1,2 detik per gambar, terlalu lama untuk merekam).
