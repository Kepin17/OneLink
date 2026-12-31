package com.onecamera

import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.sqrt

/**
 * Nilai yang menyusul tujuannya seperti ditarik pegas, tanpa memantul. Bisa berganti tujuan di tengah jalan tanpa tersentak,
 * karena kecepatannya ikut terbawa. stiff: makin besar makin cepat. 420 sampai dalam kira-kira seperempat detik.
 */
class Glide(var at: Float = 0f, var stiff: Float = 420f) {
  var to = at; private var speed = 0f
  val moving get() = at != to || speed != 0f
  /** Langsung di tempat, tanpa gerakan. Juga dipakai saat jari sedang memegangnya. */
  fun snap(v: Float) { at = v; to = v; speed = 0f }
  fun step(seconds: Float) {
    if (!moving) return
    val w = sqrt(stiff); val x = at - to; val c = speed + w * x; val e = exp(-w * seconds)
    at = to + (x + c * seconds) * e; speed = (speed - w * c * seconds) * e
    if (abs(at - to) < 0.0015f && abs(speed) < 0.02f) snap(to)
  }
}

/** Semua gerakan di satu layar. Menghitung sendiri kapan harus berhenti, jadi layar yang diam tidak digambar ulang. */
class Motion {
  private val all = ArrayList<Glide>()
  private var last = 0L
  /** Animasi dimatikan di setelan HP, atau layarnya digambar sekali saja untuk tes. */
  var still = false
  fun glide(at: Float = 0f, stiff: Float = 420f) = Glide(at, stiff).also { all.add(it) }
  /** Maju ke waktu sekarang. Dipanggil sekali di awal tiap gambar. */
  fun tick(millis: Long) {
    // Setelah lama diam, gerakan baru dimulai dari awal dan tidak melompat
    val dt = if (last == 0L || millis - last > 64) 0.008f else (millis - last) / 1000f; last = millis
    for (g in all) if (still) g.snap(g.to) else g.step(dt)
  }
  /** Tujuan bisa baru ditentukan saat menggambar, jadi ditanya setelah selesai. */
  val moving get() = !still && all.any { it.moving }
}

fun mix(a: Float, b: Float, t: Float) = a + (b - a) * t
/** Warna di antara dua warna, termasuk tembus pandangnya. */
fun tint(a: Int, b: Int, t: Float): Int {
  val k = t.coerceIn(0f, 1f); var out = 0
  for (s in intArrayOf(24, 16, 8, 0)) out = out or (mix((a ushr s and 255).toFloat(), (b ushr s and 255).toFloat(), k).toInt() shl s)
  return out
}
