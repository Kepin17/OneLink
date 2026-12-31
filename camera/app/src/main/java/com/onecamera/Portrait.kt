package com.onecamera

import java.util.concurrent.Callable
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

/** Gambar yang dibaca dan ditulis per baris, supaya foto 12 MP tidak perlu disalin utuh. */
interface Sheet {
  val w: Int; val h: Int
  fun read(y: Int, rows: Int, into: IntArray)
  fun write(y: Int, rows: Int, from: IntArray)
}

/** Seberapa yakin tiap titik adalah subjeknya, 0 sampai 1. Selalu persegi, dilebarkan ke bentuk fotonya. */
class Cut(val v: FloatArray) {
  companion object { const val N = 512
    /** Berkas dari 0.6 dan sebelumnya masih 256 kali 256. */
    fun of(b: ByteArray): Cut? { val n = sqrt(b.size.toFloat()).roundToInt(); if (b.isEmpty() || n * n != b.size) return null; val f = FloatArray(b.size) { (b[it].toInt() and 255) / 255f }; return Cut(if (n == N) f else FloatArray(N * N).also { o -> for (y in 0 until N) for (x in 0 until N) o[y * N + x] = f.at(n, (x + 0.5f) / N, (y + 0.5f) / N) }) }
  }
  /** Bagian foto yang berisi subjeknya. */
  val share get() = v.count { it > 0.5f } / v.size.toFloat()
}
/** Isi kotak n kali n di titik x, y (0 sampai 1), dihaluskan di antara titik-titiknya. */
private fun FloatArray.at(n: Int, x: Float, y: Float): Float { val fx = (x * n - 0.5f).coerceIn(0f, n - 1.001f); val fy = (y * n - 0.5f).coerceIn(0f, n - 1.001f); val a = fx.toInt(); val b = fy.toInt(); val tx = fx - a; val ty = fy - b; val o = b * n + a
  return (this[o] * (1 - tx) + this[o + 1] * tx) * (1 - ty) + (this[o + n] * (1 - tx) + this[o + n + 1] * tx) * ty }

/**
 * Mode Potret: model memisahkan subjek dari latarnya, lalu latarnya diburamkan seperti lensa besar. Tanpa kelas Android.
 *
 * Model utamanya mencari benda yang menonjol (orang, hewan, motor, cangkir), dua kali: di seluruh foto, lalu lebih dekat di
 * sekitar subjeknya supaya tepinya lebih teliti. Tepi dari model tetap diluruskan dengan penyaring terpandu warna (He dkk.):
 * tepinya ikut tepi yang benar-benar ada di foto, sampai ke rambut. Di tepi itu warna latar yang tajam dikeluarkan dulu dari
 * warna subjeknya, supaya tidak tersisa garis. Latar diburamkan dengan bentuk lingkaran, dan warna subjeknya tidak ikut merembes.
 */
class Portrait(private val threads: Int = (Runtime.getRuntime().availableProcessors() - 1).coerceIn(2, 8), begin: () -> Unit = {}) {
  private companion object { const val N = Cut.N; const val WIDE = 320; const val SELF = 256; const val LONG = 1100 }
  private val pool = Executors.newFixedThreadPool(threads) { Thread({ begin(); it.run() }, "potret").apply { isDaemon = true } }
  fun close() = pool.shutdown()
  private fun rows(n: Int, work: (Int, Int) -> Unit) { val step = max(1, (n + threads * 2 - 1) / (threads * 2)); pool.invokeAll((0 until n step step).map { from -> Callable { work(from, min(n, from + step)) } }).forEach { it.get() } }

  /** p: foto yang sudah tegak, sisi panjang sekitar 1000. null jika tidak ada subjek yang cukup besar. main: pencari benda, self: pencari orang, dipakai jika yang pertama tidak menemukan apa-apa. */
  fun cut(main: Net, self: Net?, p: Pic): Cut? {
    val all = floatArrayOf(0f, 0f, 1f, 1f)
    val first = keep(look(main, p, all), WIDE)
    if (first == null) { val m = self?.let { keep(ask(it, p, all, SELF) { o, r, g, b, v -> v[o] = r / 255; v[o + 1] = g / 255; v[o + 2] = b / 255 }, SELF) } ?: return null; return Cut(FloatArray(N * N) { m.at(SELF, (it % N + 0.5f) / N, (it / N + 0.5f) / N) }) }
    // Subjeknya dilihat sekali lagi dari dekat. Hasilnya hanya dipakai kalau masih sepakat dengan yang pertama
    var x0 = WIDE; var y0 = WIDE; var x1 = 0; var y1 = 0; for (i in first.indices) if (first[i] > 0.4f) { val x = i % WIDE; val y = i / WIDE; x0 = min(x0, x); x1 = max(x1, x + 1); y0 = min(y0, y); y1 = max(y1, y + 1) }
    val pw = (x1 - x0) * 0.14f + 6; val ph = (y1 - y0) * 0.14f + 6
    val near = floatArrayOf(((x0 - pw) / WIDE).coerceAtLeast(0f), ((y0 - ph) / WIDE).coerceAtLeast(0f), ((x1 + pw) / WIDE).coerceAtMost(1f), ((y1 + ph) / WIDE).coerceAtMost(1f)); val a = near[2] - near[0]; val b = near[3] - near[1]
    val second = if (a * b > 0.72f) null else look(main, p, near).takeIf { m -> var both = 0; var any = 0; for (i in m.indices) { val u = m[i] > 0.5f; val v = first.at(WIDE, near[0] + a * (i % WIDE + 0.5f) / WIDE, near[1] + b * (i / WIDE + 0.5f) / WIDE) > 0.5f; if (u || v) any++; if (u && v) both++ }; both > any * 0.8f }
    return Cut(FloatArray(N * N) { val x = (it % N + 0.5f) / N; val y = (it / N + 0.5f) / N; val v = first.at(WIDE, x, y); val u = (x - near[0]) / a; val w = (y - near[1]) / b; if (second == null || v == 0f && first.none(x, y) || u <= 0 || w <= 0 || u >= 1 || w >= 1) v else second.at(WIDE, u, w) })
  }
  /** Benar jika di sekitarnya juga tidak ada apa-apa, jadi bukan tepi subjeknya. */
  private fun FloatArray.none(x: Float, y: Float): Boolean { val d = 5f / WIDE; return at(WIDE, x - d, y) == 0f && at(WIDE, x + d, y) == 0f && at(WIDE, x, y - d) == 0f && at(WIDE, x, y + d) == 0f }

  private fun look(net: Net, p: Pic, box: FloatArray) = ask(net, p, box, WIDE) { o, r, g, b, v -> v[o] = (r / 255 - 0.485f) / 0.229f; v[o + 1] = (g / 255 - 0.456f) / 0.224f; v[o + 2] = (b / 255 - 0.406f) / 0.225f }
  private inline fun ask(net: Net, p: Pic, box: FloatArray, n: Int, crossinline put: (Int, Float, Float, Float, FloatArray) -> Unit): FloatArray {
    val v = FloatArray(n * n * 3); val pw = (box[2] - box[0]) * p.w; val ph = (box[3] - box[1]) * p.h; val s = p.shrink((min(pw, ph) / n).toInt().coerceAtLeast(1)); val k = s.w.toFloat() / p.w
    s.patch((box[0] + box[2]) / 2 * s.w, (box[1] + box[3]) / 2 * s.h, pw * k, ph * k, 0f, n, n) { o, r, g, b -> put(o * 3, r, g, b, v) }
    return net.run(v)[0]
  }

  /** Bercak kecil di latar dibuang: yang disimpan hanya bagian yang besar. null jika tidak ada yang cukup besar. */
  private fun keep(m: FloatArray, n: Int): FloatArray? {
    val mark = IntArray(n * n); val sizes = ArrayList<Int>().apply { add(0) }; val queue = IntArray(n * n)
    for (s in m.indices) { if (mark[s] != 0 || m[s] < 0.4f) continue; val id = sizes.size; var head = 0; var tail = 0; queue[tail++] = s; mark[s] = id
      while (head < tail) { val o = queue[head++]; val x = o % n; fun go(q: Int, ok: Boolean) { if (ok && mark[q] == 0 && m[q] >= 0.4f) { mark[q] = id; queue[tail++] = q } }; go(o - 1, x > 0); go(o + 1, x < n - 1); go(o - n, o >= n); go(o + n, o < n * (n - 1)) }
      sizes.add(tail) }
    val top = sizes.max(); if (top < n * n * 0.012f) return null
    fun near(i: Int): Boolean { val x = i % n; val y = i / n; for (dy in -4..4 step 2) for (dx in -4..4 step 2) { val a = x + dx; val b = y + dy; if (a in 0 until n && b in 0 until n) { val k = mark[b * n + a]; if (k != 0 && sizes[k] >= top * 0.12f) return true } }; return false }
    return FloatArray(n * n) { i -> if (mark[i] == 0) if (near(i)) m[i] else 0f else if (sizes[mark[i]] < top * 0.12f) 0f else m[i] }
  }

  /** Tepi yang sudah dihitung untuk satu foto. Buramnya bisa diganti berkali-kali tanpa menghitungnya lagi. */
  private class Edge(val cut: Cut, val sw: Int, val sh: Int, val k: Int, val w: Int, val h: Int, val c: Array<FloatArray>, val gray: FloatArray, val a: Array<FloatArray>, val b: FloatArray, val sure: FloatArray, val alpha: FloatArray, val front: Array<FloatArray>, val behind: Array<FloatArray>)
  @Volatile private var last: Edge? = null
  fun forget() { last = null }

  private fun prepare(s: Sheet, cut: Cut): Edge {
    last?.let { if (it.cut === cut && it.sw == s.w && it.sh == s.h) return it }
    val k = max(1, (max(s.w, s.h) + LONG - 1) / LONG); val w = s.w / k; val h = s.h / k; val n = w * h; val c = Array(3) { FloatArray(n) }; val gray = FloatArray(n); val block = IntArray(s.w * k)
    for (y in 0 until h) { s.read(y * k, k, block)
      for (x in 0 until w) { var r = 0; var g = 0; var b = 0; for (j in 0 until k) { val o = j * s.w + x * k; for (i in 0 until k) { val p = block[o + i]; r += p shr 16 and 255; g += p shr 8 and 255; b += p and 255 } }
        val q = 1f / (k * k * 255f); val o = y * w + x; c[0][o] = r * q; c[1][o] = g * q; c[2][o] = b * q; gray[o] = 0.3f * c[0][o] + 0.59f * c[1][o] + 0.11f * c[2][o] } }
    val rough = FloatArray(n) { cut.v.at(N, (it % w + 0.5f) / w, (it / w + 0.5f) / h) }
    val side = max(w, h); val (a, b) = guide(c, rough, w, h, max(3, side / 140), 1e-4f)
    // Di tengah subjeknya dan jauh di latar, model sudah yakin: penyaringnya hanya berlaku di sekitar tepi
    val sure = box(rough, w, h, max(2, side / 180)); val alpha = FloatArray(n) { hold(edge(a[0][it] * c[0][it] + a[1][it] * c[1][it] + a[2][it] * c[2][it] + b[it]), sure[it]) }
    // Warna subjek dan warna latar di sekitar tiap titik, masing-masing tanpa yang lain
    val r = max(3, side / 130); fun only(m: FloatArray): Array<FloatArray> { val t = box(m, w, h, r); return Array(3) { i -> val v = box(FloatArray(n) { c[i][it] * m[it] }, w, h, r); FloatArray(n) { if (t[it] > 1e-3f) v[it] / t[it] else c[i][it] } } }
    val front = only(FloatArray(n) { val t = alpha[it]; if (t > 0.9f) 1f else t * t * t * 0.02f }); val behind = only(FloatArray(n) { val t = 1 - alpha[it]; if (t > 0.9f) 1f else t * t * t * 0.02f })
    return Edge(cut, s.w, s.h, k, w, h, c, gray, a, b, sure, alpha, front, behind).also { last = it }
  }

  /** Memburamkan latar di tempat. strength: 0 sampai 1. */
  fun render(s: Sheet, cut: Cut, strength: Float, progress: (Float) -> Unit = {}) {
    if (strength <= 0.01f) return
    val e = prepare(s, cut); val k = e.k; val w = e.w; val h = e.h; val a = e.a; val b = e.b; val sure = e.sure
    progress(0.4f)
    val soft = blur(e.c, e.gray, e.alpha, w, h, max(1, (strength * max(w, h) * 0.021f).roundToInt()))
    progress(0.7f)

    val rows = 96; val full = IntArray(s.w * rows); var y0 = 0
    while (y0 < s.h) {
      val count = min(rows, s.h - y0); s.read(y0, count, full); val from = y0
      rows(count) { p, q -> for (j in p until q) {
        val fy = ((from + j + 0.5f) / k - 0.5f).coerceIn(0f, h - 1f); val ya = fy.toInt(); val yb = min(ya + 1, h - 1); val ty = fy - ya
        for (x in 0 until s.w) {
          val fx = ((x + 0.5f) / k - 0.5f).coerceIn(0f, w - 1f); val xa = fx.toInt(); val xb = min(xa + 1, w - 1); val tx = fx - xa
          val o0 = ya * w + xa; val o1 = ya * w + xb; val o2 = yb * w + xa; val o3 = yb * w + xb; val k0 = (1 - tx) * (1 - ty); val k1 = tx * (1 - ty); val k2 = (1 - tx) * ty; val k3 = tx * ty
          fun mix(v: FloatArray) = v[o0] * k0 + v[o1] * k1 + v[o2] * k2 + v[o3] * k3
          val rgb = full[j * s.w + x]; val certain = mix(sure); val r = (rgb shr 16 and 255) / 255f; val g = (rgb shr 8 and 255) / 255f; val l = (rgb and 255) / 255f
          val t = hold(edge(mix(a[0]) * r + mix(a[1]) * g + mix(a[2]) * l + mix(b)), certain); if (t > 0.996f) continue
          var out = 255 shl 24
          for (i in 0..2) { val c = if (i == 0) r else if (i == 1) g else l; val back = mix(soft[i])
            // Titik di tepi campuran dua warna: warna subjeknya dihitung balik, lalu dicampur lagi dengan latar yang sudah buram
            val v = if (t < 0.004f) back else { val own = ((c - (1 - t) * mix(e.behind[i])) / max(t, 0.15f)).coerceIn(0f, 1f); val f = own * t + mix(e.front[i]) * (1 - t); f * t + back * (1 - t) }
            out = out or ((v * 255 + 0.5f).toInt().coerceIn(0, 255) shl (16 - i * 8)) }
          full[j * s.w + x] = out
        }
      } }
      s.write(y0, count, full); y0 += count; progress(0.7f + 0.3f * y0 / s.h)
    }
  }
  /** Yang hampir pasti dibulatkan, supaya orangnya tidak ikut sedikit buram. */
  private fun edge(v: Float): Float { val t = ((v - 0.12f) / 0.76f).coerceIn(0f, 1f); return t * t * (3 - 2 * t) }

  private fun hold(t: Float, sure: Float): Float { val hi = ((sure - 0.84f) / 0.12f).coerceIn(0f, 1f); val lo = ((sure - 0.02f) / 0.08f).coerceIn(0f, 1f); return max(t, hi) * lo }

  /** Penyaring terpandu warna: hasilnya campuran lurus merah, hijau, dan biru (a) ditambah b, di tiap jendela kecil. Tiga warna, karena subjek dan latar sering sama terang. */
  private fun guide(c: Array<FloatArray>, p: FloatArray, w: Int, h: Int, r: Int, eps: Float): Pair<Array<FloatArray>, FloatArray> {
    val n = p.size; val m = Array(3) { box(c[it], w, h, r) }; val mp = box(p, w, h, r)
    fun times(u: FloatArray, v: FloatArray) = box(FloatArray(n) { u[it] * v[it] }, w, h, r)
    val rr = times(c[0], c[0]); val rg = times(c[0], c[1]); val rb = times(c[0], c[2]); val gg = times(c[1], c[1]); val gb = times(c[1], c[2]); val bb = times(c[2], c[2]); val cp = Array(3) { times(c[it], p) }
    val a = Array(3) { FloatArray(n) }; val b = FloatArray(n)
    rows(n) { from, to -> for (o in from until to) {
      val x = m[0][o]; val y = m[1][o]; val z = m[2][o]; val q = mp[o]
      val s00 = rr[o] - x * x + eps; val s01 = rg[o] - x * y; val s02 = rb[o] - x * z; val s11 = gg[o] - y * y + eps; val s12 = gb[o] - y * z; val s22 = bb[o] - z * z + eps
      val i00 = s11 * s22 - s12 * s12; val i01 = s02 * s12 - s01 * s22; val i02 = s01 * s12 - s02 * s11; val i11 = s00 * s22 - s02 * s02; val i12 = s01 * s02 - s00 * s12; val i22 = s00 * s11 - s01 * s01
      val d = 1 / max(s00 * i00 + s01 * i01 + s02 * i02, eps * eps * eps); val u0 = cp[0][o] - x * q; val u1 = cp[1][o] - y * q; val u2 = cp[2][o] - z * q
      val a0 = (i00 * u0 + i01 * u1 + i02 * u2) * d; val a1 = (i01 * u0 + i11 * u1 + i12 * u2) * d; val a2 = (i02 * u0 + i12 * u1 + i22 * u2) * d
      a[0][o] = a0; a[1][o] = a1; a[2][o] = a2; b[o] = q - a0 * x - a1 * y - a2 * z
    } }
    return Array(3) { box(a[it], w, h, r) } to box(b, w, h, r)
  }
  /** Rata-rata kotak dengan jumlah berjalan, jadi lebarnya tidak berpengaruh ke waktunya. */
  private fun box(v: FloatArray, w: Int, h: Int, r: Int): FloatArray {
    val t = FloatArray(v.size); val o = FloatArray(v.size)
    rows(h) { p, q -> for (y in p until q) { val at = y * w; var s = 0.0; for (x in 0..min(r, w - 1)) s += v[at + x]; for (x in 0 until w) { val lo = max(0, x - r); val hi = min(w - 1, x + r); t[at + x] = (s / (hi - lo + 1)).toFloat(); if (x + r + 1 < w) s += v[at + x + r + 1]; if (x - r >= 0) s -= v[at + x - r] } } }
    rows(w) { p, q -> for (x in p until q) { var s = 0.0; for (y in 0..min(r, h - 1)) s += t[y * w + x]; for (y in 0 until h) { val lo = max(0, y - r); val hi = min(h - 1, y + r); o[y * w + x] = (s / (hi - lo + 1)).toFloat(); if (y + r + 1 < h) s += t[(y + r + 1) * w + x]; if (y - r >= 0) s -= t[(y - r) * w + x] } } }
    return o
  }

  /**
   * Buram berbentuk lingkaran, hasilnya 0 sampai 1. Subjeknya tidak ikut dihitung, dan lampu di latar melebar jadi bulatan terang
   * karena dihitung dalam cahaya sebenarnya (kira-kira kuadrat). Jumlahnya double: di dalam subjek bobotnya hampir nol, dan float
   * membulatkannya jadi nol sehingga hasil baginya bukan angka (penyebab error di 0.6).
   */
  private fun blur(c: Array<FloatArray>, gray: FloatArray, alpha: FloatArray, w: Int, h: Int, radius: Int): Array<FloatArray> {
    val row = w + 1; val sums = Array(4) { DoubleArray(row * h) }
    rows(h) { p, q -> for (y in p until q) { var r = 0.0; var g = 0.0; var b = 0.0; var t = 0.0; for (x in 0 until w) { val o = y * w + x; val u = 1 - alpha[o]; val hot = max(0f, gray[o] - 0.8f) * 5; val m = (u * u * u * (1 + 5 * hot * hot)).toDouble() + 1e-6
      r += c[0][o] * c[0][o] * m; g += c[1][o] * c[1][o] * m; b += c[2][o] * c[2][o] * m; t += m; val s = y * row + x + 1; sums[0][s] = r; sums[1][s] = g; sums[2][s] = b; sums[3][s] = t } } }
    val wide = IntArray(radius + 1) { sqrt(radius * radius + radius * 0.8f - it * it).toInt() }; val out = Array(3) { FloatArray(w * h) }
    rows(h) { p, q -> for (y in p until q) for (x in 0 until w) {
      var r = 0.0; var g = 0.0; var b = 0.0; var t = 0.0
      for (d in max(-radius, -y)..min(radius, h - 1 - y)) { val e = wide[if (d < 0) -d else d]; val at = (y + d) * row; val hi = at + min(w, x + e + 1); val lo = at + max(0, x - e); r += sums[0][hi] - sums[0][lo]; g += sums[1][hi] - sums[1][lo]; b += sums[2][hi] - sums[2][lo]; t += sums[3][hi] - sums[3][lo] }
      val o = y * w + x; if (t > 1e-9) { out[0][o] = sqrt(max(0.0, r / t)).toFloat(); out[1][o] = sqrt(max(0.0, g / t)).toFloat(); out[2][o] = sqrt(max(0.0, b / t)).toFloat() } else for (i in 0..2) out[i][o] = c[i][o] } }
    return out
  }
}
