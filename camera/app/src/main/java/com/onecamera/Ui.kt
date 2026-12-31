package com.onecamera

import android.graphics.Bitmap

enum class Page { CAMERA, RESULT, CHECK, PERMISSION }

/** Urutan di bilah mode, dan juga urutan saat digeser. ready: sudah bisa dipakai di versi ini. */
enum class Mode(val title: String, val ready: Boolean = true) { NIGHT("Malam"), PORTRAIT("Potret", false), PHOTO("Foto"), VIDEO("Video"), MANUAL("Manual") }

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
  var timer = 0; var count = 0
  var ev = 0f; var evs = listOf(0f); var light = false // penggaris terang terbuka
  var more = false
  var grid = false; var stack = true; var mirror = true
  var focus: Focus? = null
  var total = 0; var done = 0 // jepretan dalam rentetan yang sedang berjalan
  var merging = -1f // kemajuan penggabungan, -1 jika tidak ada
  var thumb: Bitmap? = null
  var note: String? = null
  // Video
  var film: Film? = null // kualitas yang dipakai, null jika bukan mode Video
  var filmable: Map<Int, List<Int>> = emptyMap(); var canSteady = false; var hasTorch = false; var torch = false; var sound = true
  var quality = false // pilihan kualitas terbuka
  var rolling = false; var paused = false; var seconds = 0; var loud = 0f
  var grip = Grip.NONE // tombol jepret ditahan untuk merekam
  var askMic = false
  var problem: String? = null // kamera tidak bisa dipakai
  var live = false // gambar kamera sudah tampil
  var dials: List<Dial> = emptyList(); var dial = 0
  var bars: FloatArray? = null
  var shown: Shown? = null
  var place = 0; var many = 0 // foto ke berapa, terbaru dulu
  var before: Bitmap? = null; var after: Bitmap? = null // tetangganya, untuk digeser

  /** Jumlah jepretan sekali tekan, sama dengan jumlah ruas di cincin tombol. */
  val shots: Int get() = when {
    mode == Mode.VIDEO -> 1
    mode == Mode.MANUAL || flash == Flash.ON && hasFlash -> 1
    ability?.bracket == false -> if (stack && !front) 2 else 1
    mode == Mode.NIGHT -> Bracket.NIGHT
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
  /** Foto berikutnya (1, lebih lama) atau sebelumnya (-1). */
  fun step(way: Int) {}
  fun tile() {}
  fun copyReport() {}
  fun share() {}
  fun gallery() {}
  fun closer() {}
  fun delete() {}
  fun redraw() {}
}
