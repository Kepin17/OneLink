package com.onecamera

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/** Empat sudut kertas, urut dari kiri atas searah jarum jam. x dan y 0 sampai 1 dari lebar dan tinggi fotonya. */
class Quad(val x: FloatArray, val y: FloatArray) {
  fun copy() = Quad(x.clone(), y.clone())
  /** Bentuknya masih segi empat yang wajar: semua sudutnya menonjol ke luar. */
  val sane: Boolean get() { for (i in 0..3) { val a = (i + 1) % 4; val b = (i + 2) % 4; if ((x[a] - x[i]) * (y[b] - y[a]) - (y[a] - y[i]) * (x[b] - x[a]) < 1e-3f) return false }; return true }
  companion object { fun whole(inset: Float = 0f) = Quad(floatArrayOf(inset, 1 - inset, 1 - inset, inset), floatArrayOf(inset, inset, 1 - inset, 1 - inset)) }
}

/**
 * Pindai dokumen, tanpa kelas Android. Tepi kertas dicari dari garis lurus yang paling kuat (transformasi Hough), lalu
 * fotonya diluruskan dan bayangannya dihapus.
 */
object Scan {
  enum class Look(val title: String) { CLEAN("Bersih"), INK("Hitam putih"), PLAIN("Asli") }

  /** Kamera utama HP: jarak fokus dibanding diagonal gambarnya, di zoom 1. */
  const val LENS = 0.55f

  private class Line(val c: Float, val s: Float, val r: Float, val votes: Int, val angle: Int)

  /** null jika tidak ada kertas yang jelas. sure: untuk tombol yang muncul sendiri, keempat tepinya harus hampir utuh. */
  fun find(photo: Pic, sure: Boolean = false): Quad? {
    val need = if (sure) 0.62f else 0.4f
    val p = photo.shrink(max(1, max(photo.w, photo.h) / 400)); val w = p.w; val h = p.h; val n = w * h
    // Selisih warna terbesar di antara tiga warna, supaya kertas putih di meja terang masih terlihat
    val ch = Array(3) { c -> soft(FloatArray(n) { (p.px[it] shr (16 - c * 8) and 255).toFloat() }, w, h) }; val gx = FloatArray(n); val gy = FloatArray(n); val g = FloatArray(n)
    for (y in 1 until h - 1) for (x in 1 until w - 1) { val o = y * w + x; for (v in ch) {
      val dx = v[o - w + 1] + 2 * v[o + 1] + v[o + w + 1] - v[o - w - 1] - 2 * v[o - 1] - v[o + w - 1]; val dy = v[o + w - 1] + 2 * v[o + w] + v[o + w + 1] - v[o - w - 1] - 2 * v[o - w] - v[o - w + 1]; val m = dx * dx + dy * dy
      if (m > g[o]) { g[o] = m; gx[o] = dx; gy[o] = dy } } }
    for (o in 0 until n) g[o] = sqrt(g[o])
    // Hanya puncaknya, dan hanya yang cukup kuat dibanding sekitarnya
    val near = box(g, w, h, 14); val edge = BooleanArray(n); for (y in 2 until h - 2) for (x in 2 until w - 2) { val o = y * w + x; if (g[o] < 24 || g[o] < near[o] * 1.35f) continue; val k = if (abs(gx[o]) > abs(gy[o])) 1 else w; if (g[o] >= g[o - k] && g[o] > g[o + k]) edge[o] = true }
    val half = hypot(w.toFloat(), h.toFloat()).toInt() + 1; val bins = 180; val c = FloatArray(bins) { cos(it * PI / bins).toFloat() }; val s = FloatArray(bins) { sin(it * PI / bins).toFloat() }; val vote = IntArray(bins * (2 * half + 1))
    for (y in 0 until h) for (x in 0 until w) { val o = y * w + x; if (!edge[o]) continue
      val a = ((kotlin.math.atan2(gy[o], gx[o]) / PI * bins).roundToInt() + 2 * bins) % bins
      for (d in -4..4) { val t = (a + d + bins) % bins; val r = (x * c[t] + y * s[t]).roundToInt() + half; vote[t * (2 * half + 1) + r] += (g[o] / 30).toInt().coerceIn(1, 6) } } // tepi yang tegas dihitung lebih banyak daripada serat meja
    val lines = ArrayList<Line>(); val span = 2 * half + 1; val least = min(w, h) / 5; val room = IntArray(4) { 9 } // paling banyak sembilan garis per arah, supaya meja bergaris tidak menghabiskan tempat
    val order = vote.indices.filter { vote[it] >= least }.sortedByDescending { vote[it] }
    for (i in order) { val t = i / span; val r = i % span - half; if (lines.none { l -> val d = abs(l.angle - t).let { min(it, bins - it) }; d < 7 && abs(if (abs(l.angle - t) > bins / 2) l.r + r else l.r - r) < 9 } && room[(t + 22) % bins / 45]-- > 0) lines.add(Line(c[t], s[t], r.toFloat(), vote[i], t)); if (room.all { it <= 0 }) break }

    fun turn(a: Line, b: Line) = abs(a.angle - b.angle).let { min(it, bins - it) }
    /** Berapa bagian dari sisi ini yang benar-benar ada tepinya, yang searah. */
    fun support(x0: Float, y0: Float, x1: Float, y1: Float): Float { val long = hypot(x1 - x0, y1 - y0); if (long < 8) return 0f; val nx = -(y1 - y0) / long; val ny = (x1 - x0) / long; val steps = long.toInt(); var hit = 0; var seen = 0
      for (i in 2 until steps - 1) { val t = i / long; val x = x0 + (x1 - x0) * t; val y = y0 + (y1 - y0) * t; if (x < 1 || y < 1 || x > w - 2 || y > h - 2) continue; seen++; var ok = false
        for (d in -2..2) { val px = (x + nx * d).roundToInt().coerceIn(0, w - 1); val py = (y + ny * d).roundToInt().coerceIn(0, h - 1); val o = py * w + px; if (edge[o] && abs(gx[o] * nx + gy[o] * ny) > g[o] * 0.85f) { ok = true; break } }; if (ok) hit++ }
      return if (seen < steps * 0.6f) 0f else hit / seen.toFloat() }
    fun cross(a: Line, b: Line): FloatArray? { val d = a.c * b.s - a.s * b.c; if (abs(d) < 0.2f) return null; return floatArrayOf((a.r * b.s - b.r * a.s) / d, (a.c * b.r - b.c * a.r) / d) }

    val pairs = ArrayList<Pair<Line, Line>>(); for (i in lines.indices) for (j in i + 1 until lines.size) if (turn(lines[i], lines[j]) < 28) pairs.add(lines[i] to lines[j])
    var best: Quad? = null; var top = 0f; val slack = 0.03f
    for (i in pairs.indices) for (j in i + 1 until pairs.size) { val (a, b) = pairs[i]; val (d, e) = pairs[j]; if (turn(a, d) < 52) continue
      val q = listOf(cross(a, d) ?: continue, cross(d, b) ?: continue, cross(b, e) ?: continue, cross(e, a) ?: continue); if (q.any { it[0] < -w * slack || it[1] < -h * slack || it[0] > w * (1 + slack) || it[1] > h * (1 + slack) }) continue
      var area = 0f; for (k in 0..3) { val u = q[k]; val v = q[(k + 1) % 4]; area += u[0] * v[1] - v[0] * u[1] }; area = abs(area) / 2 / n; if (area < 0.1f) continue
      val side = FloatArray(4) { hypot(q[(it + 1) % 4][0] - q[it][0], q[(it + 1) % 4][1] - q[it][1]) }; if (min(side[0], side[2]) < 0.45f * max(side[0], side[2]) || min(side[1], side[3]) < 0.45f * max(side[1], side[3])) continue
      var sum = 0f; var low = 1f; for (k in 0..3) { val v = support(q[k][0], q[k][1], q[(k + 1) % 4][0], q[(k + 1) % 4][1]); sum += v; low = min(low, v); if (low < need) break }; if (low < need) continue
      val score = (sum / 4 * 0.6f + low * 0.4f) * (0.55f + 0.45f * sqrt(area)); if (score > top) { top = score; best = arrange(q, w.toFloat(), h.toFloat()) } }
    return best?.takeIf { it.sane && top > need * 0.95f }
  }

  /** Diurutkan dari kiri atas searah jarum jam. */
  private fun arrange(q: List<FloatArray>, w: Float, h: Float): Quad {
    val cx = q.map { it[0] }.average(); val cy = q.map { it[1] }.average(); val r = q.sortedBy { kotlin.math.atan2(it[1] - cy, it[0] - cx) }; val at = r.indices.minByOrNull { r[it][0] / w + r[it][1] / h }!!
    return Quad(FloatArray(4) { (r[(at + it) % 4][0] / w).coerceIn(0f, 1f) }, FloatArray(4) { (r[(at + it) % 4][1] / h).coerceIn(0f, 1f) })
  }

  private fun soft(v: FloatArray, w: Int, h: Int) = box(box(v, w, h, 1), w, h, 1)
  private fun box(v: FloatArray, w: Int, h: Int, r: Int): FloatArray {
    val t = FloatArray(v.size); val o = FloatArray(v.size); val k = 1f / (2 * r + 1)
    for (y in 0 until h) { val a = y * w; var s = 0f; for (x in -r..r) s += v[a + x.coerceIn(0, w - 1)]; for (x in 0 until w) { t[a + x] = s * k; s += v[a + min(w - 1, x + r + 1)] - v[a + max(0, x - r)] } }
    for (x in 0 until w) { var s = 0f; for (y in -r..r) s += t[y.coerceIn(0, h - 1) * w + x]; for (y in 0 until h) { o[y * w + x] = s * k; s += t[min(h - 1, y + r + 1) * w + x] - t[max(0, y - r) * w + x] } }
    return o
  }

  /** Dari kertas yang sudah lurus (0 sampai 1) ke titik di foto. Delapan bilangan. */
  private fun map(q: Quad): FloatArray {
    val x = q.x; val y = q.y; val dx1 = x[1] - x[2]; val dx2 = x[3] - x[2]; val sx = x[0] - x[1] + x[2] - x[3]; val dy1 = y[1] - y[2]; val dy2 = y[3] - y[2]; val sy = y[0] - y[1] + y[2] - y[3]; val d = dx1 * dy2 - dx2 * dy1
    val g = (sx * dy2 - dx2 * sy) / d; val h = (dx1 * sy - sx * dy1) / d; return floatArrayOf(x[1] - x[0] + g * x[1], x[3] - x[0] + h * x[3], x[0], y[1] - y[0] + g * y[1], y[3] - y[0] + h * y[3], y[0], g, h)
  }

  /**
   * Lebar dibanding tinggi kertas yang sebenarnya. Kertas yang dipotret miring terlihat lebih pendek, jadi bentuknya
   * dihitung dari letak keempat sudutnya. lens: jarak fokus dibanding diagonal gambarnya.
   */
  fun shape(w: Int, h: Int, q: Quad, lens: Float): Float {
    val m = map(q); val f = lens * hypot(w.toFloat(), h.toFloat())
    fun long(a: Float, b: Float, g: Float) = sqrt(((a * w - w / 2f * g) / f).let { it * it } + ((b * h - h / 2f * g) / f).let { it * it } + g * g)
    return long(m[0], m[3], m[6]) / long(m[1], m[4], m[7])
  }

  /** Meluruskan kertasnya. Hasilnya paling panjang long titik. */
  private const val TRIM = 0.004f // sedikit ke dalam, supaya meja di belakang kertas tidak ikut
  fun flat(p: Pic, q: Quad, lens: Float = LENS, long: Int = 2400): Pic {
    fun side(a: Int, b: Int) = hypot((q.x[a] - q.x[b]) * p.w, (q.y[a] - q.y[b]) * p.h)
    var a = max(side(0, 1), side(3, 2)); var b = max(side(0, 3), side(1, 2)); var ratio = shape(p.w, p.h, q, lens); if (!(ratio in a / b * 0.55f..a / b * 1.8f)) ratio = a / b
    // Kertas yang hampir A4 dijadikan tepat A4
    if (abs(max(ratio, 1 / ratio) / 1.414f - 1) < 0.07f) ratio = if (ratio > 1) 1.414f else 1 / 1.414f
    if (a / b > ratio) b = a / ratio else a = b * ratio; val k = min(1f, long / max(a, b)); a *= k; b *= k
    val w = a.roundToInt().coerceAtLeast(16); val h = b.roundToInt().coerceAtLeast(16); val m = map(q); val out = IntArray(w * h)
    for (j in 0 until h) { val v = TRIM + (1 - 2 * TRIM) * (j + 0.5f) / h; for (i in 0 until w) { val u = TRIM + (1 - 2 * TRIM) * (i + 0.5f) / w; val z = m[6] * u + m[7] * v + 1; val x = (m[0] * u + m[1] * v + m[2]) / z * p.w - 0.5f; val y = (m[3] * u + m[4] * v + m[5]) / z * p.h - 0.5f
      val x0 = x.toInt().coerceIn(0, p.w - 2); val y0 = y.toInt().coerceIn(0, p.h - 2); val tx = (x - x0).coerceIn(0f, 1f); val ty = (y - y0).coerceIn(0f, 1f); val o = y0 * p.w + x0; val c0 = p.px[o]; val c1 = p.px[o + 1]; val c2 = p.px[o + p.w]; val c3 = p.px[o + p.w + 1]; var c = 255 shl 24
      for (s in intArrayOf(16, 8, 0)) c = c or (((c0 shr s and 255) * (1 - tx) * (1 - ty) + (c1 shr s and 255) * tx * (1 - ty) + (c2 shr s and 255) * (1 - tx) * ty + (c3 shr s and 255) * tx * ty + 0.5f).toInt().coerceIn(0, 255) shl s); out[j * w + i] = c } }
    return Pic(w, h, out)
  }

  /** Menghapus bayangan: tiap bagian dibagi terang kertas di sekitarnya, jadi kertasnya putih rata dan tintanya tetap gelap. */
  fun dress(p: Pic, look: Look): Pic {
    if (look == Look.PLAIN) return p
    val k = max(1, max(p.w, p.h) / 220); val s = p.shrink(k); val w = s.w; val h = s.h; val r = max(3, max(w, h) / 22)
    val paper = Array(3) { c -> // terang kertas: nilai tinggi di sekitar, dihaluskan
      val v = FloatArray(w * h) { (s.px[it] shr (16 - c * 8) and 255).toFloat() }; val t = FloatArray(w * h); val o = FloatArray(w * h)
      for (y in 0 until h) for (x in 0 until w) { var m = 0f; for (i in max(0, x - r)..min(w - 1, x + r)) m = max(m, v[y * w + i]); t[y * w + x] = m }
      for (y in 0 until h) for (x in 0 until w) { var m = 0f; for (i in max(0, y - r)..min(h - 1, y + r)) m = max(m, t[i * w + x]); o[y * w + x] = m }
      box(box(o, w, h, r), w, h, r) }
    // Kertas berwarna tidak dipaksa putih sepenuhnya, dan bagian yang gelap seluruhnya (foto di dokumen) tidak diangkat berlebihan
    val out = IntArray(p.w * p.h)
    for (y in 0 until p.h) { val fy = ((y + 0.5f) / k - 0.5f).coerceIn(0f, h - 1.001f); val ya = fy.toInt(); val ty = fy - ya; for (x in 0 until p.w) { val fx = ((x + 0.5f) / k - 0.5f).coerceIn(0f, w - 1.001f); val xa = fx.toInt(); val tx = fx - xa; val o = ya * w + xa; val src = p.px[y * p.w + x]; var c = 255 shl 24; var gray = 0f
      for (i in 0..2) { val q = paper[i]; val white = max(70f, (q[o] * (1 - tx) + q[o + 1] * tx) * (1 - ty) + (q[o + w] * (1 - tx) + q[o + w + 1] * tx) * ty); val v = (src shr (16 - i * 8) and 255) / white
        val u = ((v - 0.12f) / 0.76f).coerceIn(0f, 1f); val e = u * u * (3 - 2 * u); val z = v.coerceAtMost(1f) * 0.25f + e * 0.75f; gray += z * (if (i == 1) 0.59f else if (i == 0) 0.3f else 0.11f); c = c or ((z * 255 + 0.5f).toInt().coerceIn(0, 255) shl (16 - i * 8)) }
      if (look == Look.INK) { val t = ((gray - 0.42f) / 0.34f).coerceIn(0f, 1f); val g = (t * t * (3 - 2 * t) * 255).roundToInt(); c = (255 shl 24) or (g shl 16) or (g shl 8) or g }
      out[y * p.w + x] = c } }
    return Pic(p.w, p.h, out)
  }

  fun turn(p: Pic, by: Int): Pic {
    if (by == 0) return p; val side = by % 180 != 0; val w = if (side) p.h else p.w; val h = if (side) p.w else p.h; val o = IntArray(p.px.size)
    for (y in 0 until p.h) for (x in 0 until p.w) o[when (by) { 90 -> x * w + (w - 1 - y); 180 -> (h - 1 - y) * w + (w - 1 - x); else -> (h - 1 - x) * w + y }] = p.px[y * p.w + x]
    return Pic(w, h, o)
  }

  /** Untuk tombol yang muncul sendiri: isinya terang, hampir tanpa warna, dan lebih terang dari sekelilingnya. Pintu atau meja tidak ikut dianggap kertas. */
  fun paper(p: Pic, q: Quad): Boolean {
    val cx = q.x.average().toFloat(); val cy = q.y.average().toFloat(); val m = map(q); val inner = ArrayList<Float>(); val outer = ArrayList<Float>(); var tint = 0f
    fun at(u: Float, v: Float, k: Float): Int { val z = m[6] * u + m[7] * v + 1; val x = cx + ((m[0] * u + m[1] * v + m[2]) / z - cx) * k; val y = cy + ((m[3] * u + m[4] * v + m[5]) / z - cy) * k; return if (x !in 0f..0.999f || y !in 0f..0.999f) 0 else p.px[(y * p.h).toInt() * p.w + (x * p.w).toInt()] }
    fun luma(c: Int) = (c shr 16 and 255) * 0.3f + (c shr 8 and 255) * 0.59f + (c and 255) * 0.11f
    for (i in 0..11) for (j in 0..11) { val c = at((i + 0.5f) / 12, (j + 0.5f) / 12, 0.96f); if (c == 0) continue; inner += luma(c); tint += max(c shr 16 and 255, max(c shr 8 and 255, c and 255)) - min(c shr 16 and 255, min(c shr 8 and 255, c and 255)) }
    for (i in 0..23) { val t = i / 24f; for ((u, v) in listOf(t to 0f, 1f to t, 1 - t to 1f, 0f to 1 - t)) { val c = at(u, v, 1.09f); if (c != 0) outer += luma(c) } }
    if (inner.size < 100 || outer.size < 24) return false; inner.sort(); outer.sort(); val a = inner[inner.size * 6 / 10]
    return a > 95 && tint / inner.size < 46 && a > outer[outer.size / 2] + 14
  }
}
