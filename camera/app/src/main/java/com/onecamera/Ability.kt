package com.onecamera

import kotlin.math.roundToInt

/** Yang dibuka HP untuk One Camera. Hanya data, jadi layarnya bisa digambar dan dites tanpa kamera. */
class Ability(
  val raw: Boolean,
  val manual: Boolean,
  val wide: Boolean,
  /** Bisa memotret beruntun dengan ISO dan rana sendiri: lima foto. Kalau tidak, dua foto lewat kompensasi terang. */
  val bracket: Boolean,
  val video4k: Boolean,
  val fps: List<Int>,
  val level: String,
  /** Laporan lengkap untuk disalin, satu baris satu hal. */
  val report: String,
) {
  val full get() = raw && manual && wide
  val videoLine: String get() {
    val slow = fps.filter { it == 24 || it == 25 }
    return (if (video4k) "Sampai 4K 30" else "1080p, 30 fps") + if (slow.isNotEmpty()) ", juga ${slow.joinToString(" dan ")} fps" else ""
  }
}

/** Satu penggaris di mode Manual. Nilai pertama selalu Auto. */
class Dial(val name: String, val labels: List<String>, var at: Int = 0) { val value get() = labels[at.coerceIn(labels.indices)] }

object Values {
  private val ISO = listOf(50, 100, 200, 400, 800, 1600, 3200, 6400)
  private val TIME = listOf(8000, 4000, 2000, 1000, 500, 250, 125, 60, 30, 15, 8, 4, 2, 1)
  /** Jarak fokus dalam sentimeter, 0 berarti tak terhingga. */
  private val FAR = listOf(0, 300, 100, 50, 30, 20, 10)

  fun iso(range: IntRange) = ISO.filter { it in range }
  /** Penyebut rana: 60 berarti 1/60 detik. */
  fun time(range: LongRange) = TIME.filter { 1_000_000_000L / it in range }
  fun far(closest: Float) = FAR.filter { it == 0 || 100f / it <= closest }
  fun evs(low: Float, high: Float) = generateSequence(0.5f * (low / 0.5f).roundToInt()) { it + 0.5f }.takeWhile { it <= high + 0.01f }.toList()

  fun timeLabel(d: Int) = if (d == 1) "1 dtk" else "1/$d"
  fun farLabel(cm: Int) = when { cm == 0 -> "Jauh"; cm >= 100 -> "${cm / 100} m"; else -> "$cm cm" }
  fun evLabel(v: Float): String = (if (v > 0) "+" else "") + (if (v == v.toInt().toFloat()) "${v.toInt()}" else String.format("%.1f", v).replace('.', ','))
  /** Rana dari kamera, dalam nanodetik, seperti yang biasa ditulis di foto. */
  fun exposure(ns: Long): String { val s = ns / 1e9; return if (s >= 0.4) String.format("%.1f dtk", s).replace('.', ',') else "1/${(1 / s).roundToInt()} dtk" }
}
