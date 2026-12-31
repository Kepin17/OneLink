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

/** Seberapa yakin tiap titik adalah orangnya, 0 sampai 1. Selalu 256 kali 256, dilebarkan ke bentuk fotonya. */
class Cut(val v: FloatArray) {
  companion object { const val N = 256 }
  /** Bagian foto yang berisi orang. */
  val share get() = v.count { it > 0.5f } / v.size.toFloat()
}

/**
 * Mode Potret: model memisahkan orang dari latarnya, lalu latarnya diburamkan seperti lensa besar. Tanpa kelas Android.
 *
 * Tepi dari model masih kasar, jadi diluruskan dengan penyaring terpandu (He dkk.): tepinya ikut tepi yang benar-benar ada
 * di foto, sampai ke rambut. Latar diburamkan dengan bentuk lingkaran, dan warna orangnya tidak ikut merembes.
 */
class Portrait(private val threads: Int = (Runtime.getRuntime().availableProcessors() - 1).coerceIn(2, 8), begin: () -> Unit = {}) {
  private companion object { const val N = Cut.N; const val LONG = 960 }
  private val pool = Executors.newFixedThreadPool(threads) { Thread({ begin(); it.run() }, "potret").apply { isDaemon = true } }
  fun close() = pool.shutdown()
  private fun rows(n: Int, work: (Int, Int) -> Unit) { val step = max(1, (n + threads * 2 - 1) / (threads * 2)); pool.invokeAll((0 until n step step).map { from -> Callable { work(from, min(n, from + step)) } }).forEach { it.get() } }

  /** p: foto yang sudah tegak, sisi panjang sekitar 1000. null jika tidak ada orang yang cukup besar. */
  fun cut(net: Net, p: Pic): Cut? {
    val v = FloatArray(N * N * 3); p.shrink(min(p.w, p.h) / (N * 2)).run { patch(w / 2f, h / 2f, w.toFloat(), h.toFloat(), 0f, N, N) { o, r, g, b -> v[o * 3] = r / 255; v[o * 3 + 1] = g / 255; v[o * 3 + 2] = b / 255 } }
    val m = net.run(v)[0]
    // Bercak kecil di latar dibuang: yang disimpan hanya bagian yang besar
    val mark = IntArray(N * N); val sizes = ArrayList<Int>().apply { add(0) }; val queue = IntArray(N * N)
    for (s in m.indices) { if (mark[s] != 0 || m[s] < 0.4f) continue; val id = sizes.size; var head = 0; var tail = 0; queue[tail++] = s; mark[s] = id
      while (head < tail) { val o = queue[head++]; val x = o % N; fun go(q: Int, ok: Boolean) { if (ok && mark[q] == 0 && m[q] >= 0.4f) { mark[q] = id; queue[tail++] = q } }; go(o - 1, x > 0); go(o + 1, x < N - 1); go(o - N, o >= N); go(o + N, o < N * (N - 1)) }
      sizes.add(tail) }
    val top = sizes.max(); if (top < N * N * 0.012f) return null
    val out = FloatArray(N * N) { i -> if (mark[i] == 0) if (near(mark, sizes, i, top)) m[i] else 0f else if (sizes[mark[i]] < top * 0.12f) 0f else m[i] }
    return Cut(out)
  }
  private fun near(mark: IntArray, sizes: List<Int>, i: Int, top: Int): Boolean { val x = i % N; val y = i / N; for (dy in -4..4 step 2) for (dx in -4..4 step 2) { val a = x + dx; val b = y + dy; if (a in 0 until N && b in 0 until N) { val k = mark[b * N + a]; if (k != 0 && sizes[k] >= top * 0.12f) return true } }; return false }

  /** Memburamkan latar di tempat. strength: 0 sampai 1. */
  fun render(s: Sheet, cut: Cut, strength: Float, progress: (Float) -> Unit = {}) {
    if (strength <= 0.01f) return
    val k = max(1, (max(s.w, s.h) + LONG - 1) / LONG); val w = s.w / k; val h = s.h / k; val n = w * h
    // Versi kecil dalam cahaya sebenarnya (kira-kira kuadrat), supaya lampu di latar melebar jadi bulatan terang
    val cr = FloatArray(n); val cg = FloatArray(n); val cb = FloatArray(n); val gray = FloatArray(n); val block = IntArray(s.w * k)
    for (y in 0 until h) { s.read(y * k, k, block)
      for (x in 0 until w) { var r = 0; var g = 0; var b = 0; for (j in 0 until k) { val o = j * s.w + x * k; for (i in 0 until k) { val p = block[o + i]; r += p shr 16 and 255; g += p shr 8 and 255; b += p and 255 } }
        val q = 1f / (k * k * 255f); val fr = r * q; val fg = g * q; val fb = b * q; val o = y * w + x; cr[o] = fr * fr; cg[o] = fg * fg; cb[o] = fb * fb; gray[o] = 0.3f * fr + 0.59f * fg + 0.11f * fb } }
    progress(0.15f)
    val rough = FloatArray(n) { o -> val fx = ((o % w + 0.5f) / w * N - 0.5f).coerceIn(0f, N - 1.001f); val fy = ((o / w + 0.5f) / h * N - 0.5f).coerceIn(0f, N - 1.001f); val x = fx.toInt(); val y = fy.toInt(); val tx = fx - x; val ty = fy - y; val c = cut.v
      (c[y * N + x] * (1 - tx) + c[y * N + x + 1] * tx) * (1 - ty) + (c[(y + 1) * N + x] * (1 - tx) + c[(y + 1) * N + x + 1] * tx) * ty }
    val (a, b) = guide(gray, rough, w, h, max(4, max(w, h) / 90), 2e-4f)
    progress(0.35f)
    // Di tengah orangnya dan jauh di latar, model sudah yakin: penyaringnya hanya berlaku di sekitar tepi
    val sure = box(rough, w, h, max(3, max(w, h) / 120))
    val alpha = FloatArray(n) { hold(edge(a[it] * gray[it] + b[it]), sure[it]) }
    blur(cr, cg, cb, gray, alpha, w, h, max(1, (strength * max(w, h) * 0.021f).roundToInt()))
    progress(0.7f)

    val rows = 96; val full = IntArray(s.w * rows); var y0 = 0
    while (y0 < s.h) {
      val count = min(rows, s.h - y0); s.read(y0, count, full); val from = y0
      rows(count) { p, q -> for (j in p until q) {
        val fy = ((from + j + 0.5f) / k - 0.5f).coerceIn(0f, h - 1f); val ya = fy.toInt(); val yb = min(ya + 1, h - 1); val ty = fy - ya
        for (x in 0 until s.w) {
          val fx = ((x + 0.5f) / k - 0.5f).coerceIn(0f, w - 1f); val xa = fx.toInt(); val xb = min(xa + 1, w - 1); val tx = fx - xa
          val o0 = ya * w + xa; val o1 = ya * w + xb; val o2 = yb * w + xa; val o3 = yb * w + xb; val k0 = (1 - tx) * (1 - ty); val k1 = tx * (1 - ty); val k2 = (1 - tx) * ty; val k3 = tx * ty
          val c = full[j * s.w + x]; val r = c shr 16 and 255; val g = c shr 8 and 255; val l = c and 255; val lum = (0.3f * r + 0.59f * g + 0.11f * l) / 255
          val t = hold(edge((a[o0] * k0 + a[o1] * k1 + a[o2] * k2 + a[o3] * k3) * lum + b[o0] * k0 + b[o1] * k1 + b[o2] * k2 + b[o3] * k3), sure[o0] * k0 + sure[o1] * k1 + sure[o2] * k2 + sure[o3] * k3); if (t > 0.996f) continue
          val u = 1 - t
          full[j * s.w + x] = (255 shl 24) or ((r * t + (cr[o0] * k0 + cr[o1] * k1 + cr[o2] * k2 + cr[o3] * k3) * u).roundToInt().coerceIn(0, 255) shl 16) or
            ((g * t + (cg[o0] * k0 + cg[o1] * k1 + cg[o2] * k2 + cg[o3] * k3) * u).roundToInt().coerceIn(0, 255) shl 8) or (l * t + (cb[o0] * k0 + cb[o1] * k1 + cb[o2] * k2 + cb[o3] * k3) * u).roundToInt().coerceIn(0, 255)
        }
      } }
      s.write(y0, count, full); y0 += count; progress(0.7f + 0.3f * y0 / s.h)
    }
  }
  /** Yang hampir pasti dibulatkan, supaya orangnya tidak ikut sedikit buram. */
  private fun edge(v: Float): Float { val t = ((v - 0.12f) / 0.76f).coerceIn(0f, 1f); return t * t * (3 - 2 * t) }

  private fun hold(t: Float, sure: Float): Float { val hi = ((sure - 0.84f) / 0.12f).coerceIn(0f, 1f); val lo = ((sure - 0.02f) / 0.08f).coerceIn(0f, 1f); return max(t, hi) * lo }

  /** Penyaring terpandu: hasilnya garis lurus a kali terang ditambah b, di tiap jendela kecil. */
  private fun guide(i: FloatArray, p: FloatArray, w: Int, h: Int, r: Int, eps: Float): Pair<FloatArray, FloatArray> {
    val mi = box(i, w, h, r); val mp = box(p, w, h, r); val ii = box(FloatArray(i.size) { i[it] * i[it] }, w, h, r); val ip = box(FloatArray(i.size) { i[it] * p[it] }, w, h, r)
    val a = FloatArray(i.size) { (ip[it] - mi[it] * mp[it]) / (ii[it] - mi[it] * mi[it] + eps) }; val b = FloatArray(i.size) { mp[it] - a[it] * mi[it] }
    return box(a, w, h, r) to box(b, w, h, r)
  }
  /** Rata-rata kotak dengan jumlah berjalan, jadi lebarnya tidak berpengaruh ke waktunya. */
  private fun box(v: FloatArray, w: Int, h: Int, r: Int): FloatArray {
    val t = FloatArray(v.size); val o = FloatArray(v.size)
    rows(h) { p, q -> for (y in p until q) { val at = y * w; var s = 0.0; for (x in 0..min(r, w - 1)) s += v[at + x]; for (x in 0 until w) { val lo = max(0, x - r); val hi = min(w - 1, x + r); t[at + x] = (s / (hi - lo + 1)).toFloat(); if (x + r + 1 < w) s += v[at + x + r + 1]; if (x - r >= 0) s -= v[at + x - r] } } }
    rows(w) { p, q -> for (x in p until q) { var s = 0.0; for (y in 0..min(r, h - 1)) s += t[y * w + x]; for (y in 0 until h) { val lo = max(0, y - r); val hi = min(h - 1, y + r); o[y * w + x] = (s / (hi - lo + 1)).toFloat(); if (y + r + 1 < h) s += t[(y + r + 1) * w + x]; if (y - r >= 0) s -= t[(y - r) * w + x] } } }
    return o
  }

  /** Buram berbentuk lingkaran. Hasilnya menggantikan r, g, b, sudah kembali ke 0 sampai 255. Orangnya tidak ikut dihitung. */
  private fun blur(cr: FloatArray, cg: FloatArray, cb: FloatArray, gray: FloatArray, alpha: FloatArray, w: Int, h: Int, radius: Int) {
    val row = w + 1; val sr = FloatArray(row * h); val sg = FloatArray(row * h); val sb = FloatArray(row * h); val sw = FloatArray(row * h)
    rows(h) { p, q -> for (y in p until q) { var r = 0f; var g = 0f; var b = 0f; var t = 0f; for (x in 0 until w) { val o = y * w + x; val u = 1 - alpha[o]; val hot = max(0f, gray[o] - 0.8f) * 5; val m = u * u * (1 + 5 * hot * hot) + 1e-5f
      r += cr[o] * m; g += cg[o] * m; b += cb[o] * m; t += m; val s = y * row + x + 1; sr[s] = r; sg[s] = g; sb[s] = b; sw[s] = t } } }
    val wide = IntArray(radius + 1) { sqrt(radius * radius + radius * 0.8f - it * it).toInt() }
    val r2 = FloatArray(cr.size); val g2 = FloatArray(cr.size); val b2 = FloatArray(cr.size)
    rows(h) { p, q -> for (y in p until q) for (x in 0 until w) {
      var r = 0f; var g = 0f; var b = 0f; var t = 0f
      for (d in max(-radius, -y)..min(radius, h - 1 - y)) { val e = wide[if (d < 0) -d else d]; val at = (y + d) * row; val hi = at + min(w, x + e + 1); val lo = at + max(0, x - e); r += sr[hi] - sr[lo]; g += sg[hi] - sg[lo]; b += sb[hi] - sb[lo]; t += sw[hi] - sw[lo] }
      val o = y * w + x; val n = 1 / t; r2[o] = sqrt(max(0f, r * n)) * 255; g2[o] = sqrt(max(0f, g * n)) * 255; b2[o] = sqrt(max(0f, b * n)) * 255 } }
    r2.copyInto(cr); g2.copyInto(cg); b2.copyInto(cb)
  }
}
