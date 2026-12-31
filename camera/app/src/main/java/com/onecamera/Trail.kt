package com.onecamera

import java.util.concurrent.Callable
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.min

/**
 * Cahaya panjang tanpa membuat foto putih: banyak jepretan ditumpuk selama beberapa detik. Tanpa kelas Android.
 *
 * smooth false: yang paling terang di tiap titik disimpan, jadi lampu yang lewat meninggalkan jejak. Bagian yang diam memakai rata-ratanya supaya bersih.
 * smooth true: semuanya dirata-rata, jadi air dan awan terlihat halus.
 */
class Trail(private val w: Int, private val h: Int, private val smooth: Boolean) {
  companion object { const val MOST = 256; private val pool by lazy { Executors.newFixedThreadPool(4) { Thread(it, "jejak").apply { isDaemon = true } } } }
  private val sumY = ShortArray(w * h); private val sumC = ShortArray(w * h / 2) // tanpa tanda, cukup untuk 256 jepretan
  private val topY = if (smooth) null else ByteArray(w * h); private val topC = if (smooth) null else ByteArray(w * h / 2)
  var count = 0; private set
  private fun rows(work: (Int, Int) -> Unit) { val half = h / 2; val step = max(1, (half + 7) / 8); pool.invokeAll((0 until half step step).map { from -> Callable { work(from, min(half, from + step)) } }).forEach { it.get() } }

  fun add(y: ByteArray, vu: ByteArray) {
    if (count >= MOST) return; count++
    rows { a, b ->
      for (r in a until b) {
        val c = r * w; val top = topY; val tint = topC
        if (top != null && tint != null) for (x in 0 until w step 2) { val o = r * 2 * w + x; if ((y[o].toInt() and 255) > (top[o].toInt() and 255)) { tint[c + x] = vu[c + x]; tint[c + x + 1] = vu[c + x + 1] } } // warnanya ikut saat titiknya paling terang
        for (o in c until c + w) sumC[o] = (sumC[o] + (vu[o].toInt() and 255)).toShort()
        for (o in r * 2 * w until (r * 2 + 2) * w) { val v = y[o].toInt() and 255; sumY[o] = (sumY[o] + v).toShort(); if (top != null && v > (top[o].toInt() and 255)) top[o] = v.toByte() }
      }
    }
  }

  fun result(): Frame {
    val y = ByteArray(w * h); val vu = ByteArray(w * h / 2); val n = count.coerceAtLeast(1); val half = n / 2
    rows { a, b ->
      for (r in a until b) {
        for (o in r * 2 * w until (r * 2 + 2) * w) { val mean = ((sumY[o].toInt() and 0xFFFF) + half) / n; val top = topY; y[o] = if (top == null) mean.toByte() else { val t = top[o].toInt() and 255; (mean + (t - mean) * share(t, mean)).toInt().toByte() } }
        for (x in 0 until w) { val o = r * w + x; val mean = ((sumC[o].toInt() and 0xFFFF) + half) / n; val top = topC; vu[o] = if (top == null) mean.toByte() else { val q = r * 2 * w + (x and 1.inv()); val k = share(topY!![q].toInt() and 255, ((sumY[q].toInt() and 0xFFFF) + half) / n); (mean + ((top[o].toInt() and 255) - mean) * k).toInt().toByte() } }
      }
    }
    return Frame(w, h, y, vu)
  }
  /** Seberapa besar bedanya bukan sekadar derau: 0 pakai rata-rata, 1 pakai yang paling terang. */
  private fun share(top: Int, mean: Int): Float { val t = ((top - mean - 14) / 26f).coerceIn(0f, 1f); return t * t * (3 - 2 * t) }
}
