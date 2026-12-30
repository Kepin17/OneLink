package com.onelink.wear

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.sqrt

/**
 * Pembaca gerakan ganti slide: pergelangan diputar dua kali dengan cepat (keluar, balik, keluar, balik), diapit diam.
 * Orang yang bicara juga menggerakkan tangan, jadi semua syarat ini harus terpenuhi sekaligus:
 * diam sebelum dan sesudahnya, empat ayunan berselang arah, tiap ayunan cepat dan pendek, dan putarannya di sumbu lengan.
 * Arah ayunan pertama menentukan maju atau mundur. Setelah terbaca, gerakan lain diabaikan sebentar.
 * Tanpa Android, jadi bisa diuji di komputer dengan gerakan buatan.
 */
class Twist(private val setup: Setup = Setup()) {
  /** out: tanda putaran ke arah luar di sumbu x jam. strength: kecepatan putar biasa pemakainya (rad/dtk), dari kalibrasi. */
  data class Setup(val out: Int = -1, val strength: Float = 9f, val level: Int = 1) {
    /** Rendah butuh putaran lebih tegas, Tinggi lebih ringan. */
    val threshold: Float get() = (strength * 0.5f).coerceIn(3.2f, 8f) * floatArrayOf(1.3f, 1f, 0.78f)[level.coerceIn(0, 2)]
  }

  enum class Move { NEXT, PREVIOUS }

  private class Stroke(val sign: Int, val start: Long) {
    var end = start; var peak = 0f; var angle = 0f; var along = 0f; var across = 0f
    fun good(threshold: Float) = peak >= threshold && end - start in 40..420 && angle in 0.3f..2.8f && along >= 2f * across
  }

  private val strokes = ArrayList<Stroke>()
  private var now: Stroke? = null
  private var lastAt = 0L
  private var calmSince = -1L     // sejak kapan tangan diam
  private var calmBefore = 0L     // lama diam tepat sebelum ayunan pertama
  private var spoiled = false     // ada gerakan lain; tunggu diam lagi
  private var restUntil = 0L
  /** Rata rata puncak dari gerakan terakhir yang lengkap, untuk kalibrasi. */
  var lastPeak = 0f; private set
  var lastSign = 0; private set

  fun reset() { strokes.clear(); now = null; calmSince = -1; spoiled = false; calmBefore = 0 }

  /** Satu bacaan giroskop (rad/dtk). at dalam milidetik dan selalu naik. */
  fun feed(at: Long, x: Float, y: Float, z: Float): Move? {
    val dt = if (lastAt == 0L) 0f else ((at - lastAt).coerceIn(0, 100)) / 1000f
    if (lastAt != 0L && at - lastAt > 200) reset() // bacaan terputus
    lastAt = at
    val total = sqrt(x * x + y * y + z * z)
    val calm = total < CALM

    if (calm) {
      if (calmSince < 0) calmSince = at
      closeStroke()
      val still = at - calmSince
      if (strokes.isNotEmpty() && still >= AFTER_MS) return finish(at)
      if (still >= AFTER_MS) spoiled = false
      return null
    }
    if (calmSince >= 0) {
      if (strokes.isEmpty() && now == null) calmBefore = at - calmSince
      calmSince = -1
    }
    if (spoiled || at < restUntil) return null

    val s = now
    if (abs(x) >= STROKE) {
      val sign = if (x > 0) 1 else -1
      val stroke = if (s == null || s.sign != sign) { closeStroke(); Stroke(sign, at).also { now = it } } else s
      stroke.end = at
      stroke.peak = max(stroke.peak, abs(x))
      stroke.angle += abs(x) * dt
      stroke.along += x * x * dt
      stroke.across += (y * y + z * z) * dt
      if (at - stroke.start > 420) spoil()
    } else {
      closeStroke()
      if (total > 2.6f) spoil() // gerakan kuat ke arah lain
    }
    if (strokes.size > 4) spoil()
    if (strokes.isNotEmpty() && at - strokes[0].start > TOTAL_MS) spoil()
    return null
  }

  private fun closeStroke() { now?.let { strokes.add(it) }; now = null }
  private fun spoil() { strokes.clear(); now = null; spoiled = true }

  private fun finish(at: Long): Move? {
    val done = ArrayList(strokes)
    strokes.clear()
    val before = calmBefore
    calmBefore = 0
    if (at < restUntil || spoiled) return null
    if (done.size != 4 || before < BEFORE_MS) return null
    if (done.zipWithNext().any { (a, b) -> a.sign == b.sign || b.start - a.end > 260 }) return null
    if (done.any { !it.good(setup.threshold) }) return null
    // Kembali ke posisi awal: putaran bolak dan balik kira kira sama besar
    val net = abs(done.sumOf { (it.sign * it.angle).toDouble() })
    if (net > 0.45 * done.sumOf { it.angle.toDouble() } / 2) return null
    // Kekuatan keempat ayunan mirip; bicara menghasilkan yang acak
    if (done.minOf { it.peak } < 0.5f * done.maxOf { it.peak }) return null
    if (done.sumOf { it.along.toDouble() } < 5 * done.sumOf { it.across.toDouble() }) return null
    restUntil = at + REST_MS
    lastPeak = done.map { it.peak }.sorted().let { (it[1] + it[2]) / 2 }
    lastSign = done[0].sign
    return if (done[0].sign == setup.out) Move.NEXT else Move.PREVIOUS
  }

  companion object {
    const val CALM = 1.1f         // rad/dtk, di bawah ini tangan dianggap diam
    const val STROKE = 1.6f       // batas satu ayunan
    const val BEFORE_MS = 350L
    const val AFTER_MS = 260L
    const val TOTAL_MS = 1700L
    const val REST_MS = 1200L
  }
}

/** Kalibrasi: tiga putaran ke luar mengajari arah dan kekuatan putaran pemakainya. */
class Calibration {
  private val reader = Twist(Twist.Setup(strength = 6f, level = 2))
  private val peaks = ArrayList<Float>()
  private var sign = 0
  val count: Int get() = peaks.size
  val done: Boolean get() = peaks.size >= NEEDED

  /** true jika satu putaran baru terbaca. Arah yang berbeda dari sebelumnya memulai dari awal. */
  fun feed(at: Long, x: Float, y: Float, z: Float): Boolean {
    if (done || reader.feed(at, x, y, z) == null) return false
    if (reader.lastSign != sign) { peaks.clear(); sign = reader.lastSign }
    peaks.add(reader.lastPeak)
    return true
  }

  fun result(level: Int) = Twist.Setup(sign, peaks.sorted()[peaks.size / 2], level)

  companion object { const val NEEDED = 3 }
}
