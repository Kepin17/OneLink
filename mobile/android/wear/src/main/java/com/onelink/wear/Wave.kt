package com.onelink.wear

import java.util.Locale
import kotlin.math.abs
import kotlin.math.sqrt

/**
 * Gerakan ganti slide: tangan naik turun dua kali, lalu diam.
 *
 * Yang dibaca hanya besar percepatan dikurangi gravitasi, jadi tidak bergantung pada arah jam di pergelangan.
 * Satu gerakan naik turun tampak sebagai dorongan berselang: ke atas, ke bawah, ke atas. Dua kali menjadi lima.
 * Tangan harus diam sebentar di akhir, sehingga goyangan terus menerus (bicara, berjalan) tidak ikut terbaca.
 * Ambangnya perkiraan awal dan disetel lewat kalibrasi serta pilihan kepekaan.
 */
class Wave(level: Int = 1, base: Float = DEFAULT) {
  private val threshold = base * floatArrayOf(1.4f, 1f, 0.75f)[level.coerceIn(0, 2)] // m/s²
  private var gravity = 9.81f // mengikuti pelan, supaya selisih kalibrasi sensor tidak terbaca sebagai gerakan
  private var smooth = 0f
  private var sign = 0
  private var first = 0L
  private var active = 0L
  private val peaks = ArrayList<Float>()
  private var speed = 0f
  private var place = 0f

  /** Perkiraan posisi tangan, -1 (bawah) sampai 1 (atas), untuk animasi kalibrasi. */
  var lift = 0f; private set
  /** Sudah berapa dorongan dalam gerakan yang sedang berjalan. */
  val swings get() = peaks.size
  var hint = ""; private set
  var why = ""; private set
  /** Kekuatan khas gerakan yang baru terbaca, untuk kalibrasi. */
  var lastPeak = 0f; private set

  /** Satu bacaan accelerometer mentah (m/s²). true: dua kali naik turun baru saja selesai. */
  fun feed(at: Long, x: Float, y: Float, z: Float): Boolean {
    val size = sqrt(x * x + y * y + z * z)
    gravity += (size - gravity) * 0.005f
    smooth += (size - gravity - smooth) * 0.35f
    speed = speed * 0.94f + smooth * 0.02f
    place = place * 0.96f + speed * 0.02f
    lift = (place * 9f).coerceIn(-1f, 1f)

    val now = if (smooth > threshold) 1 else if (smooth < -threshold) -1 else 0
    if (now != 0) {
      if (now != sign) { if (peaks.isEmpty()) { first = at; hint = "" }; peaks.add(0f); sign = now }
      peaks[peaks.lastIndex] = maxOf(peaks.last(), abs(smooth))
      active = at
    }
    if (peaks.isEmpty() || at - active <= SETTLE) return false
    val count = peaks.size
    val length = active - first
    val typical = peaks.sorted()[count / 2]
    peaks.clear(); sign = 0
    val problem = when {
      count < MIN -> if (count == 1) "Gerakkan lebih tegas" else "Naik turun sekali lagi"
      count > MAX -> "Cukup dua kali saja"
      length < SHORTEST -> "Sedikit lebih pelan"
      length > LONGEST -> "Sedikit lebih cepat"
      else -> null
    }
    why = "dorongan %d, lama %d ms, kuat %.1f, ambang %.1f: %s".format(Locale.ROOT, count, length, typical, threshold, problem ?: "terbaca")
    hint = problem ?: "Benar"
    if (problem != null) return false
    lastPeak = typical
    return true
  }

  companion object {
    const val DEFAULT = 2.5f
    const val LEARN = 1.6f // ambang saat kalibrasi, sengaja rendah supaya gerakan halus pun terukur
    private const val MIN = 4
    private const val MAX = 6 // tiga kali naik turun sudah tujuh
    private const val SETTLE = 400L // diam selama ini berarti gerakannya selesai
    private const val SHORTEST = 450L
    private const val LONGEST = 2800L
  }
}
