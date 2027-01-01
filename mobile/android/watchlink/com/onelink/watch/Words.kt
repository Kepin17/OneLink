package com.onelink.watch

import java.util.Locale

/**
 * Bahasa mengikuti perangkat: Indonesia jika perangkatnya berbahasa Indonesia, selain itu Inggris.
 * Kalimat Indonesia di kode menjadi kuncinya, jadi kode tetap mudah dibaca. Kalimat yang dikirim antar perangkat selalu
 * dikirim dalam bahasa Indonesia, lalu diterjemahkan oleh perangkat yang menampilkannya.
 */
object Words {
  val indonesian: Boolean get() = Locale.getDefault().language.let { it == "in" || it == "id" }

  /** Kalimat dalam bahasa perangkat. %s diisi args sesuai urutan. Yang tidak ada di tabel tampil apa adanya. */
  fun tr(text: String, vararg args: Any): String {
    val parts = (if (indonesian) text else english[text] ?: text).split("%s")
    if (args.isEmpty() || parts.size == 1) return parts.joinToString("%s")
    return parts.foldIndexed("") { i, all, part -> if (i == 0) part else all + args.getOrElse(i - 1) { "" } + part }
  }

  val english: Map<String, String> = """
    # Beranda dan pencocokan
    Agent menunggu = Agent is waiting
    Perangkat = Devices
    Perangkat, %s = Devices, %s
    HP tersambung = Phone connected
    HP tidak terjangkau = Phone out of reach
    Kamera = Camera
    Presentasi = Present
    Laptop = Laptop
    Cari HP = Find phone
    HP diputuskan = Phone disconnected
    Pencocokannya tetap tersimpan = Still paired
    Sambungkan = Connect
    Hubungkan ke HP = Connect to phone
    Buka Olyzano Link di HP dulu = Open Olyzano Link on the phone first
    Mulai = Start
    Sama dengan di HP? = Same as on the phone?
    Berlaku %s = Valid for %s
    Tekan Cocok di HP juga = Tap Match on the phone too
    Tidak cocok = No match
    Cocok = Match
    HP tidak ditemukan. Pasang Olyzano Link terbaru di HP, lalu coba lagi. = Phone not found. Update Olyzano Link on the phone and try again.
    Kode tidak cocok. Coba lagi. = Codes didn't match. Try again.
    HP mengirim kunci yang salah. Coba lagi. = The phone sent a bad key. Try again.
    Dibatalkan di HP = Cancelled on the phone
    HP belum siap = Phone isn't ready
    HP sudah melupakan jam ini. Cocokkan lagi. = The phone forgot this watch. Pair again.
    HP sedang mencocokkan jam lain = The phone is pairing another watch
    Coba lagi dari jam = Try again from the watch
    Dibatalkan di jam = Cancelled on the watch
    Kode tidak cocok. Coba lagi dari jam. = Codes didn't match. Try again from the watch.

    # Kamera
    Kamera belum terbuka = Camera isn't open
    Ketuk notifikasi di HP = Tap the phone notification
    Android tidak mengizinkan jam = Android doesn't let the watch
    membuka kamera sendiri = open the camera itself
    Membuka kamera = Opening camera
    Coba lagi = Try again
    Batal = Cancel
    Kamera bawaan HP = Phone camera app
    Tombol rana tidak ditemukan = Shutter button not found
    Buka kunci HP, lalu buka kameranya lagi = Unlock the phone, then reopen the camera
    Atur = Adjust
    Lainnya = Next
    Selesai = Done
    Nilai sebelumnya = Previous value
    Nilai berikutnya = Next value
    Preset = Preset
    Otomatis = Auto
    Malam = Night
    Gerak cepat = Action
    Pemandangan = Landscape
    Manual = Manual
    Lampu = Light
    Mati = Off
    Kilat = Flash
    Senter = Torch
    Terang = Exposure
    ISO = ISO
    Rana = Shutter
    Warna = White balance
    Fokus = Focus
    Cerah = Daylight
    Mendung = Cloudy
    Lampu pijar = Tungsten
    Neon = Fluorescent
    Jauh = Far
    1 dtk = 1 s
    Kamera HP = Phone camera
    Pro = Pro
    Pengaturan itu ditolak kamera = The camera refused that setting
    Ketuk jari = Finger tap
    Merekam = Recording
    Foto terakhir = Last photo
    Mulai rekam = Start recording
    Berhenti = Stop
    Atur ulang = Reset
    Tutup = Close
    Cepat = Action
    Kamera depan = Front camera
    Kamera belakang = Back camera
    Mulai merekam = Start recording
    Ambil foto = Take photo
    Balik kamera = Flip camera
    Balik = Flip
    detik = seconds
    dtk = sec
    Delay = Timer
    Delay %s detik = Timer, %s seconds
    Foto = Photo
    Video = Video
    1 tersimpan di HP = 1 saved on phone
    %s tersimpan di HP = %s saved on phone
    Kurangi satu detik = One second less
    Tambah satu detik = One second more
    Pakai = Use
    Bersiap = Get ready
    Berhenti merekam = Stop recording
    Ketuk untuk berhenti = Tap to stop
    Kamera di HP sudah ditutup = Camera closed on the phone
    Butuh Android 10 ke atas di HP = Needs Android 10 or later
    Izin kamera belum diberikan di HP = Allow the camera on the phone
    Kamera belum siap = Camera isn't ready
    Foto tidak bisa disimpan = Couldn't save the photo
    Kamera dipakai app lain = Another app is using the camera
    Kamera HP sedang bermasalah = The phone camera has a problem
    Kamera HP tidak bisa dibuka = Couldn't open the camera
    Kamera HP gagal dimulai = The camera failed to start
    Foto gagal diambil = Couldn't take the photo
    Rekaman gagal dimulai = Couldn't start recording
    Tanpa suara, izin mikrofon belum diberikan = No sound, allow the microphone
    Rekaman terlalu pendek = Recording was too short
    Merekam, hentikan dari jam = Recording, stop it from the watch
    %s, dikendalikan dari jam = %s, controlled from the watch
    Buka Olyzano Cam untuk jam = Open Olyzano Cam for your watch
    Tersimpan di HP = Saved on the phone
    Mode %s, ganti = %s mode, change
    Potret = Portrait
    Malam = Night
    Manual = Manual
    Buka kamera untuk jam = Open the camera for your watch
    Ketuk, lalu ambil foto dari jam = Tap, then take photos from the watch

    # Presentasi
    Slide sebelumnya = Previous slide
    Slide berikutnya = Next slide
    Gerakan = Gesture
    Dikunci = Locked
    Gerakan aktif, ketuk untuk mengunci = Gestures on, tap to lock
    Gerakan dikunci, ketuk untuk mengaktifkan = Gestures locked, tap to turn on
    Laser = Laser
    Nyalakan laser = Turn on laser
    Kepekaan gerakan = Gesture sensitivity
    Jadikan arah tangan ini tengah layar = Make this direction the center
    Jam ini tidak punya sensor arah = This watch has no motion sensor
    Ketuk untuk ke tengah = Tap to center
    Matikan laser = Turn off laser
    Jam dipakai di = Which wrist is
    tangan mana? = the watch on?
    Kiri = Left
    Kanan = Right
    Tanpa gerakan = No gestures
    Pakai tombol saja, tanpa gerakan = Buttons only, no gestures
    Benar = Correct
    Ikuti dengan tanganmu = Follow with your hand
    Cukup dua kali saja = Just twice
    Tunjuk, diam sebentar = Point, then hold still
    Pojoknya terbalik, ulangi = Corners reversed, try again
    Titiknya terlalu dekat, ulangi = Points too close, try again
    Naik turun 2 kali, lalu diam = Up and down twice, then hold still
    Gerakkan lebih tegas = Move more firmly
    Naik turun sekali lagi = Up and down once more
    Sedikit lebih pelan = A little slower
    Sedikit lebih cepat = A little faster
    Jam ini tidak punya sensor gerak = This watch has no motion sensor
    Jam tanpa sensor gerak = No motion sensor
    Diam sebentar dulu = Hold still first
    Pojok kiri atas = Top left corner
    Pojok kanan bawah = Bottom right corner
    Ketuk = Tap
    Kalibrasi ulang layar = Calibrate the screen again
    Tandai pojok kiri atas = Mark the top left corner
    Tandai pojok kanan bawah = Mark the bottom right corner
    %s dari 3 = %s of 3
    %s mnt = %s min
    Lewati = Skip
    Lewati, pakai tombol saja = Skip, use buttons only
    Kepekaan = Sensitivity
    Rendah = Low
    Sedang = Medium
    Tinggi = High
    %s, dipilih = %s, selected
    Kalibrasi ulang = Calibrate again
    Presentasi berjalan = Presentation running
    Ketuk untuk membuka tombol slide = Tap to open the slide buttons

    # Cari HP
    HP berbunyi = Phone is ringing
    %s detik lagi = %s seconds left
    HP tidak berbunyi = Phone isn't ringing
    Hentikan = Stop
    Bunyikan = Ring
    Cari HP dari jam = Find phone from watch
    HP dicari dari jam = Your watch is looking for this phone
    Ketuk Hentikan jika sudah ketemu = Tap Stop once you find it
    Nada alarm HP tidak bisa diputar = Couldn't play the phone alarm
    Android menolak. Buka Olyzano Link di HP sekali, lalu coba lagi = Open Olyzano Link on the phone once, then try again

    # Agent
    Agent ingin menjalankan perintah = Agent wants to run a command
    Agent ingin mengubah berkas = Agent wants to change files
    Agent punya pertanyaan = Agent has a question
    Rencana Agent siap ditinjau = Agent's plan is ready for review
    Agent butuh kata sandi di laptop = Agent needs a password on the laptop
    Agent ingin memasang skill = Agent wants to install a skill
    Agent mengusulkan catatan proyek = Agent suggests a project note
    Agent menunggu jawabanmu = Agent is waiting for your answer
    Agent di laptop = Agent on laptop
    Diizinkan = Allowed
    Ditolak = Denied
    Permintaan ditutup = Request closed
    Sudah dijawab di laptop = Answered on laptop
    Sudah dijawab di HP = Answered on phone
    Laptop belum menjawab = The laptop hasn't answered
    Memuat permintaan = Loading request
    Obrolan: %s = Chat: %s
    baru = new
    Mengirim jawaban = Sending answer
    Tolak = Deny
    Izinkan = Allow
    Buka di HP = Open on phone
    Baca lengkapnya di HP = Read it all on the phone
    Pakai dan buka kunci jam = Wear and unlock the watch
    Tidak ada yang perlu dilakukan = Nothing to do
    Agent lanjut bekerja = Agent keeps working
    Agent mencari cara lain = Agent will try another way
    Jawab permintaan ini di HP = Answer this one on the phone

    # Laptop
    Laptop belum terjangkau = Laptop out of reach
    Belum ada untuk laptop ini = Not available on this laptop
    Menghubungi laptop = Contacting laptop
    persen = percent
    Volume laptop = Laptop volume
    Laptop, baterai %s = Laptop, battery %s
    Tidak ada musik = No music
    Lagu sebelumnya = Previous track
    Lagu berikutnya = Next track
    Jeda = Pause
    Putar = Play
    Kunci laptop = Lock laptop
    Sambungan ke laptop sedang diputuskan = The laptop is disconnected
    HP belum dicocokkan dengan Olyzano Link di laptop = The phone isn't paired with a laptop
    Laptop tidak terjangkau = Laptop out of reach
    Laptop menolak. Cocokkan ulang HP di Olyzano Link. = The laptop refused. Pair the phone again.
    Perintah kedaluwarsa. Pastikan jam HP dan laptop sama, lalu coba lagi. = Expired. Check the phone and laptop clocks.
    Baterai laptop %s persen = Laptop battery %s percent
    Baterai HP %s persen = Phone battery %s percent

    # HP tertinggal
    HP tertinggal? = Left your phone?
    HP tertinggal = Phone left behind
    Sambungan ke %s terputus = Lost connection to %s
    HP sudah dekat lagi = Phone is nearby again
    Terputus sejak %s = Disconnected since %s
    Diamkan = Mute
    Diamkan 1 jam = Mute for 1 hour
    1 jam = 1 hour
    Sampai besok = Until tomorrow
    Selalu dekat laptop = Always near laptop
    Tanpa izin lokasi = No location access
    Oke = OK

    # Perangkat
    HP = Phone
    Jam = Watch
    Diputuskan = Disconnected
    Tersambung = Connected
    Tidak terjangkau = Out of reach
    Lewat HP = Through the phone
    Belum dicocokkan = Not paired
    Memeriksa = Checking
    Ketuk untuk mengatur = Tap to manage
    Putuskan = Disconnect
    Lupakan = Forget
    Lupakan perangkat = Forget device
    Dekatkan HP dulu = Bring the phone closer
    Putuskan HP? = Disconnect phone?
    Putuskan laptop? = Disconnect laptop?
    Lupakan HP? = Forget phone?
    Lupakan laptop? = Forget laptop?
    Putuskan HP sekarang = Disconnect phone now
    Putuskan laptop sekarang = Disconnect laptop now
    Lupakan HP sekarang = Forget phone now
    Lupakan laptop sekarang = Forget laptop now
    Jam berhenti menerima kabar = The watch gets no more news
    dan tidak bergetar saat HP jauh. = and won't buzz if the phone is far.
    Sambungkan lagi dari jam ini. = Reconnect from this watch.
    Laptop berhenti terhubung ke HP = The laptop leaves the phone
    dan tidak terkunci otomatis. = and won't lock by itself.
    Sambungkan lagi dari jam atau HP. = Reconnect from watch or phone.
    Pencocokannya dihapus. = This removes the pairing.
    Untuk menyambung lagi, = To connect again,
    kamu perlu mencocokkan kode baru. = you'll need to match a new code.
    Pencocokan HP dan laptop dihapus. = Unpairs the phone and laptop.
    Tidak bisa dikembalikan dari jam, = It can't be undone here,
    perlu kode baru di HP dan laptop. = you'll need a new code.
    %s ingin tersambung = %s wants to connect
    Ketuk untuk mencocokkan kode = Tap to match the code
  """.lines().map { it.trim() }.filter { it.isNotEmpty() && !it.startsWith("#") }.associate { it.substringBefore(" = ") to it.substringAfter(" = ") }
}
