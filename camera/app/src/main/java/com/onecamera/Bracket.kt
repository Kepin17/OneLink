package com.onecamera

import kotlin.math.pow
import kotlin.math.sqrt

/** Satu jepretan dalam rentetan. ev: selisih terang dari ukuran otomatis HP. boost: penguat tambahan setelah sensor, 100 berarti tidak ada. */
data class Shot(val ev: Float, val iso: Int, val boost: Int, val timeNs: Long)

/** Menghitung ISO dan rana untuk tiap jepretan. Tanpa kelas Android, jadi bisa dites di laptop. */
object Bracket {
  /** Lima terang untuk mode Foto, dari gelap ke terang. Yang paling gelap -3, supaya langit mendung masih punya isi. */
  val PHOTO = floatArrayOf(-3f, -1.5f, 0f, 1f, 2f)
  const val NIGHT = 8
  private const val STEADY = 1e9 / 60 // rana yang masih aman dari goyangan tangan
  private const val KNEE = 400.0      // sampai ISO ini rana tidak perlu diperlambat

  /**
   * light: rana (ns) dikali ISO yang dipilih HP untuk pemandangan ini. Rana diutamakan singkat,
   * lalu ISO dan rana naik bersama saat gelap. slowest: rana paling lama yang diizinkan.
   */
  fun shot(light: Double, ev: Float, iso: IntRange, time: LongRange, slowest: Long, maxBoost: Int = 100): Shot {
    val want = light * 2.0.pow(ev.toDouble())
    val low = iso.first.toDouble(); val limit = slowest.coerceIn(time.first, time.last).toDouble()
    var t = want / low
    if (t > STEADY) t = STEADY * sqrt(maxOf(1.0, want / STEADY / KNEE))
    t = t.coerceIn(time.first.toDouble(), limit)
    var total = want / t
    if (total > iso.last * maxBoost / 100.0) { t = minOf(limit, want / (iso.last * maxBoost / 100.0)); total = want / t }
    val sensor = total.coerceIn(low, iso.last.toDouble())
    val boost = if (total > sensor) (total / sensor * 100).toInt().coerceIn(100, maxBoost) else 100
    return Shot(ev, sensor.toInt(), boost, t.toLong())
  }

  fun photo(light: Double, iso: IntRange, time: LongRange, maxBoost: Int = 100) = PHOTO.map { shot(light, it, iso, time, 83_000_000, maxBoost) }

  /** Malam: jepretan sama terang supaya deraunya saling menghapus, satu tingkat lebih terang dari ukuran HP jika tempatnya gelap. */
  fun night(light: Double, iso: IntRange, time: LongRange, maxBoost: Int = 100): List<Shot> {
    val dark = light / (1e9 / 30) > 1600
    val one = shot(light, if (dark) 1f else 0f, iso, time, 200_000_000, maxBoost)
    return List(NIGHT) { one }
  }
}
