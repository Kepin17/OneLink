package com.onecamera

import java.util.concurrent.Callable
import java.util.concurrent.Executors
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

/** Satu jepretan: terang (y, satu bita per piksel) dan warna (vu berselang, setengah ukuran), susunan NV21. */
class Frame(val w: Int, val h: Int, val y: ByteArray, val vu: ByteArray, val ev: Float = 0f)

/** Hasil gabungan. used: berapa jepretan yang benar-benar ikut, selain yang dibuang karena bergerak. */
class Merged(val w: Int, val h: Int, val y: ByteArray, val vu: ByteArray, val used: Int)

/**
 * Menggabungkan beberapa jepretan jadi satu foto, tanpa kelas Android supaya bisa dites di laptop.
 *
 * 1. Tiap jepretan diselaraskan ke acuan per petak 128 piksel, karena tangan tidak pernah benar-benar diam.
 * 2. Bagian yang bergerak dibuang per titik, jadi tidak ada bayangan ganda.
 * 3. Terang digabung bertingkat (exposure fusion): langit dari jepretan gelap, bayangan dari jepretan terang.
 *    Bagian halusnya dihitung di seperempat ukuran, detailnya di ukuran penuh, supaya ringan di HP.
 *
 * Tidak butuh kurva kamera, jadi jalan di HP mana pun yang memberi foto YUV.
 */
/** begin: dijalankan sekali di tiap thread, misalnya untuk menurunkan prioritasnya. */
class Merge(private val threads: Int = (Runtime.getRuntime().availableProcessors() - 1).coerceIn(2, 8), private val begin: () -> Unit = {}) {
  private companion object { const val Q = 4; const val TILE = 32 }
  private val pool = Executors.newFixedThreadPool(threads) { Thread({ begin(); it.run() }, "gabung").apply { isDaemon = true } }
  fun close() = pool.shutdown()

  private inline fun rows(n: Int, crossinline work: (Int, Int) -> Unit) {
    val step = max(1, (n + threads * 2 - 1) / (threads * 2))
    pool.invokeAll((0 until n step step).map { from -> Callable { work(from, min(n, from + step)) } }).forEach { it.get() }
  }

  /** night: semua jepretan sama terang, jadi dirata-rata. Selain itu dipilih yang terangnya pas. */
  fun merge(frames: List<Frame>, night: Boolean = false, progress: (Float) -> Unit = {}): Merged {
    val r = frames.indexOfFirst { abs(it.ev) < 0.01f }.let { if (it >= 0) it else frames.size / 2 }
    val ref = frames[r]; val w = ref.w; val h = ref.h; val n = frames.size
    if (n == 1) return Merged(w, h, ref.y.clone(), ref.vu.clone(), 1)
    val qw = w / Q; val qh = h / Q
    val refLow = shrink(ref, qw, qh, null)
    val refTint = tint(ref, refLow, qw, qh, null)
    val shifts = arrayOfNulls<Shift>(n); val low = arrayOfNulls<FloatArray>(n); val trust = arrayOfNulls<FloatArray>(n)
    var used = 1
    for (i in 0 until n) {
      if (i == r) { low[i] = refLow; continue }
      val f = frames[i]
      val plain = shrink(f, qw, qh, null)
      val s = align(ref, refLow, f, plain, qw, qh); shifts[i] = s
      val moved = shrink(f, qw, qh, s); low[i] = moved
      trust[i] = trust(refLow, moved, refTint, tint(f, moved, qw, qh, s), qw, qh)
      if (trust[i]!!.average() > 0.2) used++
      // Yang dibuang diganti isi acuan, digelapkan atau diterangkan ke jepretan ini. Tanpa ini bekasnya masih merembes lewat tingkat yang kasar.
      val back = match(refLow, moved); val t = trust[i]!!
      for (p in moved.indices) if (t[p] < 0.98f) { val k = (t[p] * 1.6f).coerceAtMost(1f); moved[p] = moved[p] * k + back.at(refLow[p]) * (1 - k) }
      progress(0.5f * (i + 1) / n)
    }

    // Bobot tiap jepretan di seperempat ukuran
    val weight = Array(n) { FloatArray(qw * qh) }
    rows(qh) { a, b ->
      for (y in a until b) for (x in 0 until qw) {
        val p = y * qw + x; var sum = 0f
        for (i in 0 until n) {
          val l = low[i]!!; val v = l[p] / 255f
          var g = if (night) 1f else {
            val lap = abs(4 * l[p] - l[if (x > 0) p - 1 else p] - l[if (x < qw - 1) p + 1 else p] - l[if (y > 0) p - qw else p] - l[if (y < qh - 1) p + qw else p]) / 255f
            val e = (v - 0.5f) / 0.22f
            exp(-0.5f * e * e) * (0.25f + min(lap, 0.5f))
          }
          if (v > 0.965f) g *= 0.02f + max(0f, 1 - v) * 20
          g = if (i == r) g + 1e-3f else g * trust[i]!![p]
          weight[i][p] = g; sum += g
        }
        for (i in 0 until n) weight[i][p] /= sum
      }
    }
    val base = fuse(low.requireNoNulls(), weight, qw, qh)
    progress(0.65f)
    for (i in 0 until n) weight[i] = soften(weight[i], qw, qh)
    val outY = ByteArray(w * h); val outVU = ByteArray(ref.vu.size)
    // Meja nada: rentangnya dibuka secukupnya, lalu sedikit kontras karena gabungan cenderung datar
    val tone = tone(base, night)

    rows(h) { a, b ->
      for (y in a until b) {
        val fy = (y + 0.5f) / Q - 0.5f; val y0 = fy.toInt().coerceIn(0, qh - 1).let { if (fy < 0) 0 else it }; val y1 = min(y0 + 1, qh - 1); val ty = (fy - y0).coerceIn(0f, 1f)
        val by = min(y / Q, qh - 1) * qw
        for (x in 0 until w) {
          val fx = (x + 0.5f) / Q - 0.5f; val x0 = if (fx < 0) 0 else min(fx.toInt(), qw - 1); val x1 = min(x0 + 1, qw - 1); val tx = (fx - x0).coerceIn(0f, 1f)
          val p00 = y0 * qw + x0; val p01 = y0 * qw + x1; val p10 = y1 * qw + x0; val p11 = y1 * qw + x1
          val k00 = (1 - ty) * (1 - tx); val k01 = (1 - ty) * tx; val k10 = ty * (1 - tx); val k11 = ty * tx
          val block = by + min(x / Q, qw - 1)
          var detail = 0f
          for (i in 0 until n) {
            val m = weight[i]; val g = m[p00] * k00 + m[p01] * k01 + m[p10] * k10 + m[p11] * k11
            if (g < 0.004f) continue
            val s = shifts[i]
            val v = if (s == null) ref.y[y * w + x].toInt() and 255 else {
              val sx = (x + s.x[block]).coerceIn(0, w - 1); val sy = (y + s.y[block]).coerceIn(0, h - 1)
              frames[i].y[sy * w + sx].toInt() and 255
            }
            val l = low[i]!!
            detail += g * (v - (l[p00] * k00 + l[p01] * k01 + l[p10] * k10 + l[p11] * k11))
          }
          val v = base[p00] * k00 + base[p01] * k01 + base[p10] * k10 + base[p11] * k11 + detail * 1.12f
          outY[y * w + x] = tone[(v * 4).roundToInt().coerceIn(0, 1023)]
        }
      }
    }
    progress(0.9f)

    // Warna: ikut bobot yang sama, dan disesuaikan supaya bayangan yang diangkat tidak pucat
    val cw = w / 2; val ch = h / 2
    rows(ch) { a, b ->
      for (y in a until b) for (x in 0 until cw) {
        val block = min(y * 2 / Q, qh - 1) * qw + min(x * 2 / Q, qw - 1)
        val lit = (tone[(base[block] * 4).roundToInt().coerceIn(0, 1023)].toInt() and 255) + 6f
        var cr = 0f; var cb = 0f; var sum = 0f
        for (i in 0 until n) {
          val l = low[i]!![block]
          var g = weight[i][block]
          if (g < 0.004f) continue
          if (l > 235) g *= 0.15f
          val s = shifts[i]
          val sx = if (s == null) x else (x + s.x[block] / 2).coerceIn(0, cw - 1); val sy = if (s == null) y else (y + s.y[block] / 2).coerceIn(0, ch - 1)
          val o = (sy * cw + sx) * 2; val gain = (lit / (l + 6)).coerceIn(0.75f, 1.6f)
          cr += g * gain * ((frames[i].vu[o].toInt() and 255) - 128); cb += g * gain * ((frames[i].vu[o + 1].toInt() and 255) - 128); sum += g
        }
        val o = (y * cw + x) * 2; val k = 1 / max(sum, 1e-6f)
        outVU[o] = (cr * k + 128).roundToInt().coerceIn(0, 255).toByte(); outVU[o + 1] = (cb * k + 128).roundToInt().coerceIn(0, 255).toByte()
      }
    }
    progress(1f)
    return Merged(w, h, outY, outVU, used)
  }

  /** Geseran tiap blok 4x4, dalam piksel ukuran penuh. */
  private class Shift(val x: IntArray, val y: IntArray)

  /** Rata-rata blok 4x4, setelah digeser jika ada geserannya. */
  private fun shrink(f: Frame, qw: Int, qh: Int, s: Shift?): FloatArray {
    val out = FloatArray(qw * qh)
    rows(qh) { a, b ->
      for (y in a until b) for (x in 0 until qw) {
        val p = y * qw + x; val dx = s?.x?.get(p) ?: 0; val dy = s?.y?.get(p) ?: 0
        val x0 = x * Q + dx; val y0 = y * Q + dy; var sum = 0
        if (x0 >= 0 && y0 >= 0 && x0 + Q <= f.w && y0 + Q <= f.h) for (j in 0 until Q) { val o = (y0 + j) * f.w + x0; for (i in 0 until Q) sum += f.y[o + i].toInt() and 255 }
        else for (j in 0 until Q) { val o = (y0 + j).coerceIn(0, f.h - 1) * f.w; for (i in 0 until Q) sum += f.y[o + (x0 + i).coerceIn(0, f.w - 1)].toInt() and 255 }
        out[p] = sum / (Q * Q).toFloat()
      }
    }
    return out
  }

  /** Tabel terang: nilai di jepretan ini setara berapa di acuan. Dari pencocokan histogram, jadi tidak butuh kurva kamera. */
  private fun match(from: FloatArray, to: FloatArray): FloatArray {
    fun cdf(v: FloatArray): FloatArray { val c = FloatArray(256); for (x in v) c[x.toInt().coerceIn(0, 255)]++; for (i in 1..255) c[i] += c[i - 1]; for (i in 0..255) c[i] /= v.size; return c }
    val a = cdf(from); val b = cdf(to); val out = FloatArray(257); var j = 0
    for (i in 0..255) {
      val mid = if (i == 0) a[0] / 2 else (a[i] + a[i - 1]) / 2
      while (j < 255 && b[j] < mid) j++
      val prev = if (j == 0) 0f else b[j - 1]
      out[i] = j + if (b[j] > prev) ((mid - prev) / (b[j] - prev)).coerceIn(0f, 1f) - 0.5f else 0f
    }
    out[256] = out[255]
    // Nilai yang tidak ada di jepretan ini diisi lurus dari tetangganya
    return out
  }
  private fun FloatArray.at(v: Float): Float { val i = v.toInt().coerceIn(0, 255); return this[i] + (this[i + 1] - this[i]) * (v - i) }

  private fun align(ref: Frame, refLow: FloatArray, f: Frame, low: FloatArray, qw: Int, qh: Int): Shift {
    val map = match(low, refLow)
    val seen = FloatArray(low.size) { map.at(low[it]) }
    // Titik yang putih polos atau hitam pekat di salah satu jepretan tidak bisa dipakai mencocokkan
    val ok = BooleanArray(low.size) { low[it] in 6f..247f && refLow[it] in 6f..247f }

    // Geseran seluruh foto, dicari di 1/16 ukuran
    val tw = qw / Q; val th = qh / Q
    fun tiny(v: FloatArray) = FloatArray(tw * th) { p -> val x = p % tw * Q; val y = p / tw * Q; var s = 0f; for (j in 0 until Q) for (i in 0 until Q) s += v[(y + j) * qw + x + i]; s / (Q * Q) }
    val ta = tiny(refLow); val tb = tiny(seen); val tok = BooleanArray(tw * th) { p -> ok[(p / tw * Q + 1) * qw + p % tw * Q + 1] }
    val reach = 12; val side = 2 * reach + 1; val cost = FloatArray(side * side)
    rows(side * side) { a, b ->
      for (k in a until b) {
        val dx = k % side - reach; val dy = k / side - reach; var s = 0f; var c = 0
        for (y in max(0, -dy) until min(th, th - dy)) for (x in max(0, -dx) until min(tw, tw - dx)) { val p = y * tw + x; val q = (y + dy) * tw + x + dx; if (tok[p] && tok[q]) { s += abs(ta[p] - tb[q]); c++ } }
        cost[k] = if (c < tw * th / 12) Float.MAX_VALUE else s / c + 0.02f * (abs(dx) + abs(dy))
      }
    }
    val best = cost.indices.minBy { cost[it] }.let { if (cost[it] == Float.MAX_VALUE) reach * side + reach else it }
    val gx = (best % side - reach) * Q; val gy = (best / side - reach) * Q

    // Lalu tiap petak: dulu di seperempat ukuran, kemudian piksel penuh
    val nx = (qw + TILE - 1) / TILE; val ny = (qh + TILE - 1) / TILE
    val fx = FloatArray(nx * ny); val fy = FloatArray(nx * ny); val sure = BooleanArray(nx * ny)
    rows(nx * ny) { a, b ->
      for (k in a until b) {
        val x0 = (k % nx * TILE).coerceAtMost(qw - TILE); val y0 = (k / nx * TILE).coerceAtMost(qh - TILE)
        fun score(dx: Int, dy: Int, stop: Float): Float {
          var s = 0f; var c = 0
          for (y in y0 until y0 + TILE) {
            val yy = y + dy; if (yy < 0 || yy >= qh) continue
            for (x in x0 until x0 + TILE) { val xx = x + dx; if (xx < 0 || xx >= qw) continue; val p = y * qw + x; val q = yy * qw + xx; if (ok[p] && ok[q]) { s += abs(refLow[p] - seen[q]); c++ } }
            if (c > 0 && s > stop * TILE * TILE) return Float.MAX_VALUE
          }
          return if (c < TILE * TILE / 5) Float.MAX_VALUE else s / c
        }
        var low0 = score(gx, gy, Float.MAX_VALUE / 2048); val start = low0; var bx = gx; var bz = gy
        for (dy in -5..5) for (dx in -5..5) { val s = score(gx + dx, gy + dy, low0).let { if (it == Float.MAX_VALUE) it else it + 0.015f * (abs(dx) + abs(dy)) }; if (s < low0) { low0 = s; bx = gx + dx; bz = gy + dy } }
        // Petak polos (langit, tembok) tidak punya petunjuk: ikut geseran seluruh foto
        var lo = 255f; var hi = 0f; for (y in y0 until y0 + TILE step 2) for (x in x0 until x0 + TILE step 2) { val p = y * qw + x; if (ok[p]) { lo = min(lo, refLow[p]); hi = max(hi, refLow[p]) } }
        if (start == Float.MAX_VALUE || hi - lo < 10) { fx[k] = gx * Q.toFloat(); fy[k] = gy * Q.toFloat(); continue }
        var least = Float.MAX_VALUE; var px = bx * Q; var py = bz * Q
        val X0 = x0 * Q; val Y0 = y0 * Q; val S = TILE * Q
        for (dy in -4..4) for (dx in -4..4) {
          val mx = bx * Q + dx; val my = bz * Q + dy; var s = 0f; var c = 0
          var y = Y0; while (y < Y0 + S) { val yy = y + my
            if (yy in 0 until f.h) { var x = X0; while (x < X0 + S) { val xx = x + mx
              if (xx in 0 until f.w) { val u = ref.y[y * ref.w + x].toInt() and 255; val v = f.y[yy * f.w + xx].toInt() and 255; if (u in 6..247 && v in 6..247) { s += abs(u - map[v]); c++ } }
              x += 3 } }
            y += 3 }
          if (c > 60) { s = s / c + 0.01f * (abs(dx) + abs(dy)); if (s < least) { least = s; px = mx; py = my } }
        }
        fx[k] = px.toFloat(); fy[k] = py.toFloat(); sure[k] = true
      }
    }
    // Petak yang nyasar sendirian diganti nilai tengah tetangganya
    fun median(v: FloatArray) = FloatArray(v.size) { k -> val cx = k % nx; val cy = k / nx; val l = ArrayList<Float>(9); for (y in max(0, cy - 1)..min(ny - 1, cy + 1)) for (x in max(0, cx - 1)..min(nx - 1, cx + 1)) if (sure[y * nx + x] || (x == cx && y == cy)) l.add(v[y * nx + x]); l.sort(); l[l.size / 2] }
    val sx = median(fx); val sy = median(fy); val ox = IntArray(qw * qh); val oy = IntArray(qw * qh)
    rows(qh) { a, b ->
      for (y in a until b) {
        val v = ((y + 0.5f) / TILE - 0.5f).coerceIn(0f, ny - 1f); val y0 = v.toInt(); val y1 = min(y0 + 1, ny - 1); val ty = v - y0
        for (x in 0 until qw) {
          val u = ((x + 0.5f) / TILE - 0.5f).coerceIn(0f, nx - 1f); val x0 = u.toInt(); val x1 = min(x0 + 1, nx - 1); val tx = u - x0
          fun mix(m: FloatArray) = ((m[y0 * nx + x0] * (1 - tx) + m[y0 * nx + x1] * tx) * (1 - ty) + (m[y1 * nx + x0] * (1 - tx) + m[y1 * nx + x1] * tx) * ty).roundToInt()
          ox[y * qw + x] = mix(sx); oy[y * qw + x] = mix(sy)
        }
      }
    }
    return Shift(ox, oy)
  }

  /** Warna tiap blok dibagi terangnya, supaya jepretan gelap dan terang bisa dibandingkan. */
  private fun tint(f: Frame, low: FloatArray, qw: Int, qh: Int, s: Shift?): FloatArray {
    val out = FloatArray(qw * qh * 2); val cw = f.w / 2; val ch = f.h / 2
    rows(qh) { a, b ->
      for (y in a until b) for (x in 0 until qw) {
        val p = y * qw + x; val x0 = x * 2 + (s?.x?.get(p) ?: 0) / 2; val y0 = y * 2 + (s?.y?.get(p) ?: 0) / 2; var r = 0; var c = 0
        for (j in 0..1) for (i in 0..1) { val o = ((y0 + j).coerceIn(0, ch - 1) * cw + (x0 + i).coerceIn(0, cw - 1)) * 2; r += f.vu[o].toInt() and 255; c += f.vu[o + 1].toInt() and 255 }
        out[p * 2] = (r / 4f - 128) / (low[p] + 10); out[p * 2 + 1] = (c / 4f - 128) / (low[p] + 10)
      }
    }
    return out
  }

  /** Seberapa cocok jepretan ini dengan acuan di tiap titik, 0 sampai 1. Yang bergerak mendekati 0. Terang dan warnanya sama-sama dibandingkan. */
  private fun trust(ref: FloatArray, low: FloatArray, refTint: FloatArray, tint: FloatArray, qw: Int, qh: Int): FloatArray {
    val map = match(low, ref)
    val light = box(FloatArray(ref.size) { abs(map.at(low[it]) - ref[it]) }, qw, qh, 2)
    val color = box(FloatArray(ref.size) { if (low[it] > 225 || ref[it] > 225) 0f else (abs(tint[it * 2] - refTint[it * 2]) + abs(tint[it * 2 + 1] - refTint[it * 2 + 1])) * (ref[it] + 10) }, qw, qh, 2)
    // Beda yang biasa di seluruh foto berasal dari derau, bukan gerakan, jadi dikurangkan dulu
    fun usual(v: FloatArray): Float { val s = FloatArray(v.size / 7) { v[it * 7] }; s.sort(); return s[s.size / 2] }
    val l0 = usual(light).coerceAtMost(12f); val c0 = usual(color).coerceAtMost(14f)
    val same = box(FloatArray(ref.size) {
      // Derau lebih besar di gelap, jadi bedanya dimaklumi sedikit lebih banyak
      val l = max(0f, light[it] - l0) / (9f + 5f * (1 - ref[it] / 255f)); val c = max(0f, color[it] - c0) / 13f
      val g = exp(-l * l - c * c); if (g < 0.12f) 0f else g
    }, qw, qh, 3)
    // Tepi benda yang bergerak ikut dibuang, supaya tidak tersisa garis tipis
    return box(FloatArray(ref.size) { ((same[it] - 0.5f) / 0.4f).coerceIn(0f, 1f) }, qw, qh, 1)
  }

  /** Rata-rata kotak (2r+1), dua arah. */
  private fun box(v: FloatArray, w: Int, h: Int, r: Int): FloatArray {
    val a = FloatArray(v.size); val b = FloatArray(v.size)
    rows(h) { p, q -> for (y in p until q) for (x in 0 until w) { var s = 0f; var c = 0; for (i in max(0, x - r)..min(w - 1, x + r)) { s += v[y * w + i]; c++ }; a[y * w + x] = s / c } }
    rows(h) { p, q -> for (y in p until q) for (x in 0 until w) { var s = 0f; var c = 0; for (i in max(0, y - r)..min(h - 1, y + r)) { s += a[i * w + x]; c++ }; b[y * w + x] = s / c } }
    return b
  }
  private fun soften(v: FloatArray, w: Int, h: Int) = box(v, w, h, 1)

  // ---------- Penggabungan bertingkat ----------

  private class Level(val w: Int, val h: Int, val v: FloatArray)

  private fun half(l: Level): Level {
    val w = (l.w + 1) / 2; val h = (l.h + 1) / 2; val t = FloatArray(w * l.h); val o = FloatArray(w * h); val s = l.v
    rows(l.h) { a, b ->
      for (y in a until b) {
        val r = y * l.w; val end = l.w - 1
        for (x in 0 until w) {
          val c = x * 2
          t[y * w + x] = (s[r + max(0, c - 2)] + 4 * s[r + max(0, c - 1)] + 6 * s[r + c] + 4 * s[r + min(end, c + 1)] + s[r + min(end, c + 2)]) / 16
        }
      }
    }
    rows(h) { a, b ->
      for (y in a until b) {
        val c = y * 2; val end = l.h - 1
        val r0 = max(0, c - 2) * w; val r1 = max(0, c - 1) * w; val r2 = c * w; val r3 = min(end, c + 1) * w; val r4 = min(end, c + 2) * w
        for (x in 0 until w) o[y * w + x] = (t[r0 + x] + 4 * t[r1 + x] + 6 * t[r2 + x] + 4 * t[r3 + x] + t[r4 + x]) / 16
      }
    }
    return Level(w, h, o)
  }

  /** Memperbesar l ke ukuran to, lalu dijumlahkan ke to dengan kali sign. */
  private fun addUp(l: Level, to: Level, sign: Float): Level {
    val o = FloatArray(to.v.size)
    rows(to.h) { a, b ->
      for (y in a until b) { val y0 = y / 2; val y1 = min(y0 + (y and 1), l.h - 1); val r0 = y0 * l.w; val r1 = y1 * l.w
        for (x in 0 until to.w) { val x0 = x / 2; val x1 = min(x0 + (x and 1), l.w - 1); o[y * to.w + x] = to.v[y * to.w + x] + sign * (l.v[r0 + x0] + l.v[r0 + x1] + l.v[r1 + x0] + l.v[r1 + x1]) / 4 } }
    }
    return Level(to.w, to.h, o)
  }

  private fun fuse(low: Array<FloatArray>, weight: Array<FloatArray>, w: Int, h: Int): FloatArray {
    var steps = 1; var s = min(w, h); while (s > 12) { s /= 2; steps++ }
    val out = arrayOfNulls<Level>(steps); val sum = arrayOfNulls<FloatArray>(steps)
    for (i in low.indices) {
      var g = Level(w, h, low[i]); var m = Level(w, h, weight[i])
      for (k in 0 until steps) {
        val next = if (k < steps - 1) half(g) else null
        val band = if (next != null) addUp(next, g, -1f) else g
        val acc = out[k] ?: Level(g.w, g.h, FloatArray(g.v.size)).also { out[k] = it }
        val total = sum[k] ?: FloatArray(g.v.size).also { sum[k] = it }
        val mk = m
        rows(g.h) { a, b -> for (p in a * band.w until b * band.w) { acc.v[p] += band.v[p] * mk.v[p]; total[p] += mk.v[p] } }
        if (next != null) { g = next; m = half(m) }
      }
    }
    for (k in 0 until steps) { val a = out[k]!!.v; val t = sum[k]!!; for (p in a.indices) a[p] /= max(t[p], 1e-6f) }
    var top = out[steps - 1]!!
    for (k in steps - 2 downTo 0) top = addUp(top, out[k]!!, 1f)
    return top.v
  }

  private fun tone(base: FloatArray, night: Boolean): ByteArray {
    val c = IntArray(256); for (v in base) c[v.toInt().coerceIn(0, 255)]++
    fun at(part: Double): Float { var s = 0; val want = (base.size * part).toInt(); for (i in 0..255) { s += c[i]; if (s > want) return i.toFloat() }; return 255f }
    val lo = min(at(0.001), 14f) * 0.7f; val hi = max(at(0.997), if (night) 150f else 205f)
    // Gabungan yang masih gelap diangkat, paling banyak secukupnya. Malam tetap terlihat malam.
    val mean = ((base.average().toFloat() - lo) / (hi - lo)).coerceIn(0.02f, 0.98f); val want = if (night) 0.24f else 0.43f
    val lift = (ln(want) / ln(mean)).coerceIn(0.72f, 1f)
    return ByteArray(1024) { i ->
      val x = ((i / 4f - lo) / (hi - lo)).coerceIn(0f, 1.2f)
      val roll = if (x > 0.9f) 0.9f + 0.1f * (1 - exp(-(x - 0.9f) / 0.1f)) else x // puncaknya melandai, tidak terpotong
      val u = roll.pow(lift); val s = u * u * (3 - 2 * u)
      ((u + (s - u) * 0.22f) * 254f).roundToInt().coerceIn(0, 255).toByte()
    }
  }
}
