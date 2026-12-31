package com.onecamera

import android.graphics.Bitmap

enum class Page { CAMERA, RESULT, SAFE, SCAN, CHECK, PERMISSION }

/** Urutan di bilah mode, dan juga urutan saat digeser. ready: sudah bisa dipakai di versi ini. */
enum class Mode(val title: String, val ready: Boolean = true) { NIGHT("Malam"), PORTRAIT("Potret"), PHOTO("Foto"), VIDEO("Video"), MANUAL("Manual") }

enum class Flash(val title: String) { OFF("Mati"), AUTO("Auto"), ON("Nyala") }

/** Tombol jepret di mode Foto yang ditahan: jari masih menahan, atau sudah dikunci supaya jari boleh dilepas. */
enum class Grip { NONE, HELD, LOCKED }

/** Titik fokus, 0 sampai 1 di jendela bidik. */
class Focus(val x: Float, val y: Float, var locked: Boolean = false)

/** Foto yang sedang dilihat. */
class Shown(var picture: Bitmap?, var single: Bitmap?, val title: String, val where: String, val facts: List<String>, val details: List<Pair<String, String>>, val merged: Int, val video: Boolean = false) {
  var split = 0.5f; var compare = false // digeser untuk membandingkan, atau untuk pindah foto
  var zoom = 1f; var dx = 0f; var dy = 0f
  var more = false; var asking = false
  var sharp = false // ukuran penuhnya sudah diminta
  /** Buram latar untuk foto Potret, 0 sampai 1. null jika bukan Potret, atau aslinya sudah tidak disimpan. */
  var blur: Float? = null
}

/** Semua yang tampil di layar. Diubah hanya di thread utama. */
class Ui {
  var page = Page.PERMISSION
  var top = 0f; var bottom = 0f // tinggi bilah status dan navigasi, dalam satuan gambar
  var ability: Ability? = null
  var mode = Mode.PHOTO
  var slide = 0f // jari sedang menggeser bilah mode
  var front = false; var canFlip = true
  var zoom = 1f; var zooms = listOf(1f, 2f); var zoomMax = 10f
  var flash = Flash.OFF; var hasFlash = true
  var timer = 0; var count = 0; var countFrom = 3
  var ev = 0f; var evs = listOf(0f); var light = false // penggaris terang terbuka
  var more = false
  var grid = false; var stack = true; var quick = true; var canQuick = false;
  var maker = false; var canMaker = false // foto di mode ini diolah HP sendiri (mode pabrikan)
  var mirror = true
  var focus: Focus? = null
  var total = 0; var done = 0 // jepretan dalam rentetan yang sedang berjalan
  var merging = -1f // kemajuan penggabungan, -1 jika tidak ada
  var thumb: Bitmap? = null
  var note: String? = null
  // Video
  var film: Film? = null // kualitas yang dipakai, null jika bukan mode Video
  var filmable: Map<Int, List<Int>> = emptyMap(); var canSteady = false; var canLevel = false; var hasTorch = false; var torch = false; var sound = true
  var narrow = 1f // seberapa sempit pandangannya karena kunci tegak
  var quality = false // pilihan kualitas terbuka
  var rolling = false; var paused = false; var seconds = 0; var loud = 0f
  var grip = Grip.NONE // tombol jepret ditahan untuk merekam
  var askMic = false
  // Potret, cahaya panjang, dan cap
  var blur = 60 // persen
  var trail = 0; var trailTime = 10 // 0 mati, 1 jejak cahaya, 2 air halus; lamanya dalam detik
  var gathering = -1f // cahaya panjang yang sedang dikumpulkan
  var palm = false; var palmSeen = false // telapak tangan memulai hitung mundur
  var stampTime = false; var stampPlace = false
  var hasLink = false; var wrist = false; var wristOn = false // kendali dari jam: dinyalakan, dan jamnya sudah tersambung
  // Pindai dokumen
  var seekPaper = true; var paper: Quad? = null // kertas yang sedang terlihat di bidikan
  var sheaf: Sheaf? = null; var adding = false // jepretan berikutnya jadi halaman baru

  var working = "" // yang sedang dikerjakan pada foto barusan
  var safe: Safe? = null
  var problem: String? = null // kamera tidak bisa dipakai
  var live = false // gambar kamera sudah tampil
  var dials: List<Dial> = emptyList(); var dial = 0
  var bars: FloatArray? = null
  var shown: Shown? = null
  var reel: Reel? = null // video yang sedang diputar di halaman hasil
  var place = 0; var many = 0 // foto ke berapa, terbaru dulu
  var before: Bitmap? = null; var after: Bitmap? = null // tetangganya, untuk digeser

  /** Jumlah jepretan sekali tekan, sama dengan jumlah ruas di cincin tombol. */
  val shots: Int get() = when {
    mode == Mode.VIDEO || mode == Mode.NIGHT && trail > 0 -> 1
    mode == Mode.MANUAL || maker -> 1
    flash == Flash.ON && hasFlash -> if (stack) 3 else 1
    mode == Mode.NIGHT -> Bracket.NIGHT
    ability?.bracket == false -> if (stack && !front) 4 else 1
    front || !stack -> 1
    else -> 5
  }
}

/** Yang bisa diminta dari layar. Diisi MainActivity, atau kosong saat layarnya hanya digambar untuk tes. */
interface Host {
  fun shutter() {}
  fun mode(m: Mode) {}
  fun flip() {}
  fun flash() {}
  fun timer() {}
  fun light() {}
  fun more() {}
  fun toggle(what: String) {}
  /** glide: pindah pelan, untuk tombol. Cubitan langsung mengikuti jari. */
  fun zoom(value: Float, glide: Boolean) {}
  fun ev(value: Float) {}
  fun focus(x: Float, y: Float, lock: Boolean) {}
  fun dial(which: Int, at: Int) {}
  fun open(page: Page) {}
  fun back() {}
  fun allow() {}
  fun quality(height: Int, fps: Int) {}
  fun steady() {}
  fun torch() {}
  fun pause() {}
  /** Jawaban untuk "Videonya mau bersuara?" */
  fun voice(yes: Boolean) {}
  /** Tombol jepret ditahan, digeser ke gembok, lalu dilepas. */
  fun grip(g: Grip) {}
  fun play() {}
  fun seek(ms: Int, end: Boolean) {}
  /** Letak video yang diputar mengikuti fotonya, dalam satuan gambar. */
  fun follow(dx: Float, dy: Float, zoom: Float) {}
  /** Foto berikutnya (1, lebih lama) atau sebelumnya (-1). */
  fun step(way: Int) {}
  fun tile() {}
  /** Buram berikutnya untuk foto Potret yang akan diambil. */
  fun depth() {}
  /** Mengubah buram foto Potret yang sedang dilihat. end: jari sudah dilepas, simpan. */
  fun blur(value: Float, end: Boolean) {}
  fun trail(kind: Int, seconds: Int) {}
  // Bagikan aman
  fun guard() {}
  fun cover(at: Spot) {}
  fun mark() {}
  fun send() {}
  // Pindai dokumen
  /** Memotret kertas yang terlihat. */
  fun scan() {}
  /** Menjadikan foto yang sedang dilihat dokumen. */
  fun paper() {}
  fun addPage() {}
  fun endPages() {}
  fun leaf(at: Int) {}
  fun dress(look: Scan.Look) {}
  /** Mengatur tepi sendiri: mulai, lalu pakai atau batal. */
  fun edges(use: Boolean?) {}
  fun turnPage() {}
  fun dropPage() {}
  fun sharePdf() {}
  fun savePdf() {}
  /** Mengirim foto, video, atau dokumen yang sedang dilihat ke laptop lewat oneLink. */
  fun laptop() {}
  fun copyReport() {}
  fun share() {}
  fun gallery() {}
  fun closer() {}
  fun delete() {}
  fun redraw() {}
}
