package com.onecamera

import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.sqrt

/**
 * Kunci tegak: videonya tetap tegak 9:16 walau HP-nya diputar, sampai satu putaran penuh. Hanya hitungan, tanpa kelas Android.
 *
 * Arah HP dibaca dari giroskop. Dari situ dibuat kamera bayangan yang selalu tegak dan menoleh dengan halus, lalu dihitung
 * titik mana di gambar kamera asli yang dilihatnya. Potongannya harus muat di lingkaran di tengah gambar, jadi pandangannya
 * menyempit sekitar 1,7 kali dibanding video biasa.
 *
 * Sumbu HP: x ke kanan layar, y ke atas layar, z ke arah wajah. Kamera belakang melihat ke arah z negatif.
 * w dan h: ukuran gambar kamera setelah ditegakkan.
 *
 * upright false: mode gimbal. Videonya mengikuti cara HP dipegang, hanya goyangannya yang hilang. Pandangannya cukup
 * menyempit sedikit, karena gambar kameranya 4:3 dan videonya 16:9 sehingga sisi kiri dan kanannya sudah lega.
 */
class Level(private val w: Int, private val h: Int, private val upright: Boolean = true) {
  companion object {
    private const val ROOM = 0.9f // sisanya untuk meredam goyangan
    /** Seberapa sempit pandangannya dibanding video biasa pada zoom yang sama. */
    const val CROP = 1.7f
    const val GIMBAL = 1.18f
  }
  /** Jarak fokus dalam titik gambar kamera, berubah bersama zoom. */
  @Volatile var focal = h.toFloat()
  private val across = minOf(w, h) * ROOM
  val long = if (upright) across * 16 / sqrt(337f) else maxOf(w, h) / GIMBAL; val short = long * 9 / 16

  // ---------- Arah HP ----------

  private val times = LongArray(256); private val turns = Array(256) { FloatArray(4) }; private var n = 0
  /** Satu bacaan arah HP: kuaternion dari HP ke dunia, waktunya dalam nanodetik. */
  @Synchronized fun feel(t: Long, x: Float, y: Float, z: Float, s: Float) { val i = n % 256; times[i] = t; turns[i].let { it[0] = x; it[1] = y; it[2] = z; it[3] = s }; n++ }
  val ready get() = n > 1

  /** Arah HP pada waktu t, di antara dua bacaan yang mengapitnya. */
  private fun turn(t: Long): FloatArray {
    var b = n - 1; val last = maxOf(0, n - 255); while (b > last && times[(b - 1) % 256] >= t) b--
    val a = maxOf(last, b - 1); val ta = times[a % 256]; val tb = times[b % 256]; val k = if (tb <= ta) 1f else ((t - ta).toFloat() / (tb - ta)).coerceIn(0f, 1f)
    val p = turns[a % 256]; val q = turns[b % 256]; val same = if (p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3] < 0) -1 else 1
    val o = FloatArray(4) { p[it] * (1 - k) + q[it] * k * same }; val l = 1 / sqrt(o.sumOf { (it * it).toDouble() }.toFloat()); for (i in 0..3) o[i] *= l; return o
  }

  // ---------- Kamera bayangan ----------

  private var ahead: V? = null; private var smooth = V(0f, 0f, 0f); private var up = V(0f, 1f, 0f); private var tilt = V(0f, 1f, 0f); private var before = 0L
  /** Dari arah kamera bayangan ke arah kamera asli, per baris. */
  val m = floatArrayOf(1f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 1f)

  /** Dari arah kamera bayangan sekarang ke arah kamera bayangan di gambar sebelumnya, per baris. Dipakai untuk menumpuk gambar yang berurutan. */
  val drift = floatArrayOf(1f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 1f)
  private var axes = arrayOf(V(1f, 0f, 0f), V(0f, 1f, 0f), V(0f, 0f, 1f)); private var past = axes

  /** Menghitung m untuk gambar yang diambil pada waktu t. */
  @Synchronized fun aim(t: Long) {
    if (n == 0) return
    val (x, y, z, s) = turn(t)
    val a = V(1 - 2 * (y * y + z * z), 2 * (x * y + z * s), 2 * (x * z - y * s)); val b = V(2 * (x * y - z * s), 1 - 2 * (x * x + z * z), 2 * (y * z + x * s)); val c = V(2 * (x * z + y * s), 2 * (y * z - x * s), 1 - 2 * (x * x + y * y)) // sumbu HP di dunia
    val now = c * -1f; val dt = if (before == 0L) 0f else ((t - before) / 1e9f).coerceIn(0f, 0.2f); before = t
    // Dua kali diredam: goyangan hilang, toleh yang disengaja tetap diikuti
    // Gimbal menahan lebih lama, tetapi makin jauh tolehannya makin cepat ia mengikuti, supaya tidak menabrak tepi gambarnya
    val room = if (upright) 0f else ((ahead ?: now) - now).size / ((h - long) / 2 / focal).coerceAtLeast(0.02f)
    val k = 1 - exp(-dt / if (upright) 0.16f else 0.42f - 0.3f * (room * room).coerceAtMost(1f)); val old = ahead
    if (old == null || old dot now < 0.5f) { ahead = now; smooth = now; up = b; tilt = b } else { smooth = (smooth * (1 - k) + now * k).unit(); ahead = (old * (1 - k) + smooth * k).unit(); if (!upright) { tilt = (tilt * (1 - k) + b * k).unit(); up = (up * (1 - k) + tilt * k).unit() } }
    // Sudah terlalu jauh dari arah aslinya: ditarik secukupnya sampai semua sudutnya masih ada gambarnya
    var f = ahead!!
    if (!upright) { var u = up; frame(f, u, a, b, c); if (!fits()) { var lo = 0f; var hi = 1f; repeat(7) { val mid = (lo + hi) / 2; frame((f * (1 - mid) + now * mid).unit(), (u * (1 - mid) + b * mid).unit(), a, b, c); if (fits()) hi = mid else lo = mid }; f = (f * (1 - hi) + now * hi).unit(); u = (u * (1 - hi) + b * hi).unit(); frame(f, u, a, b, c); ahead = f; up = u }; return moved() }
    build(f, a, b, c, dt)
    if (!fits()) { var lo = 0f; var hi = 1f; repeat(7) { val mid = (lo + hi) / 2; build((f * (1 - mid) + now * mid).unit(), a, b, c, 0f); if (fits()) hi = mid else lo = mid }; f = (f * (1 - hi) + now * hi).unit(); build(f, a, b, c, 0f); ahead = f }
    moved()
  }
  private fun moved() { for (i in 0..2) for (j in 0..2) drift[i * 3 + j] = past[i] dot axes[j]; past = axes }

  private fun build(f: V, a: V, b: V, c: V, dt: Float) {
    // Tegak menurut gravitasi. Saat HP menunduk lurus ke bawah tidak ada atas yang jelas, jadi memakai yang terakhir
    val g = V(0f, 0f, 1f) - f * f.z; val size = g.size; val sure = ((size - 0.15f) / 0.3f).coerceIn(0f, 1f); val held = (up - f * (up dot f)).unit()
    val u = if (sure >= 1f) g * (1 / size) else { val r = 1 - exp(-dt / 0.3f); (held * (1 - sure * r) + g * (sure * r / size.coerceAtLeast(0.01f))).unit() }
    if (dt > 0 || sure >= 1f) up = u
    frame(f, u, a, b, c)
  }
  /** Kamera bayangan yang melihat ke f dengan atasnya ke u. */
  private fun frame(f: V, over: V, a: V, b: V, c: V) {
    val u = (over - f * (over dot f)).unit(); val r = f cross u; val back = f * -1f; val real = arrayOf(a, b, c); axes = arrayOf(r, u, back)
    for (i in 0..2) { m[i * 3] = real[i] dot r; m[i * 3 + 1] = real[i] dot u; m[i * 3 + 2] = real[i] dot back }
  }
  private fun fits(): Boolean { val x = short / 2; val y = long / 2; for (i in 0..3) { val p = seen(if (i % 2 == 0) x else -x, if (i < 2) y else -y) ?: return false; if (abs(p[0]) > w / 2f || abs(p[1]) > h / 2f) return false }; return true }

  /** Titik di gambar kamera untuk satu titik di video, keduanya dari tengah, y ke atas. */
  fun seen(px: Float, py: Float): FloatArray? {
    val x = px / focal; val y = py / focal; val z = m[6] * x + m[7] * y - m[8]; if (z > -0.05f) return null
    return floatArrayOf(-focal * (m[0] * x + m[1] * y - m[2]) / z, -focal * (m[3] * x + m[4] * y - m[5]) / z)
  }
  /** Titik ketuk di bidikan (0 sampai 1, y ke bawah) ke gambar kamera yang tegak. */
  @Synchronized fun touch(x: Float, y: Float): Pair<Float, Float> { val v = seen((x - 0.5f) * short, (0.5f - y) * long) ?: return 0.5f to 0.5f; return (0.5f + v[0] / w).coerceIn(0f, 1f) to (0.5f - v[1] / h).coerceIn(0f, 1f) }

  /** Dari sudut layar bidik 9:16 (-1 sampai 1) ke titik video, per kolom. */
  val view = floatArrayOf(short / 2, 0f, 0f, long / 2)
  /** Sama, untuk perekam. Perekamnya selalu mendatar: gambarnya direbahkan seperempat putaran, dan ditandai 90 derajat supaya pemutarnya menegakkannya lagi. */
  val tape = floatArrayOf(0f, -long / 2, short / 2, 0f)

  private class V(val x: Float, val y: Float, val z: Float) {
    operator fun plus(o: V) = V(x + o.x, y + o.y, z + o.z); operator fun minus(o: V) = V(x - o.x, y - o.y, z - o.z); operator fun times(k: Float) = V(x * k, y * k, z * k)
    infix fun dot(o: V) = x * o.x + y * o.y + z * o.z; infix fun cross(o: V) = V(y * o.z - z * o.y, z * o.x - x * o.z, x * o.y - y * o.x)
    val size get() = sqrt(this dot this); fun unit() = this * (1 / size.coerceAtLeast(1e-6f))
  }
  private operator fun FloatArray.component4() = this[3]
}
