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

/** Hasil gabungan. used: berapa jepretan yang benar-benar ikut, selain yang dibuang karena bergerak. base: urutan jepretan acuannya. */
class Merged(val w: Int, val h: Int, val y: ByteArray, val vu: ByteArray, val used: Int, val base: Int = 0, val glow: Glow? = null)

/** Peta terang untuk Ultra HDR: seberapa lebih terang tiap titik di layar HDR. v: 0 sampai 255, dari sama terang sampai 2 pangkat stops kali. */
class Glow(val w: Int, val h: Int, val v: ByteArray, val stops: Float)

/**
 * Menggabungkan beberapa jepretan jadi satu foto, tanpa kelas Android supaya bisa dites di laptop.
 *
 * 1. Acuannya jepretan yang paling tajam. Yang lain diselaraskan per petak 128 piksel sampai pecahan piksel, karena
 *    tangan tidak pernah benar-benar diam dan meleset setengah piksel saja sudah membuat gabungannya lembek.
 * 2. Bagian yang bergerak dibuang per titik, jadi tidak ada bayangan ganda. Jepretan yang kabur dikurangi bagiannya.
 * 3. Terang digabung bertingkat (exposure fusion): langit dari jepretan gelap, bayangan dari jepretan terang.
 *    Bagian halusnya dihitung di seperempat ukuran, detailnya di ukuran penuh, supaya ringan di HP.
 * 4. Sisa derau diukur dari fotonya sendiri, lalu dihaluskan sebesar itu saja. Setelah itu baru dipertajam, supaya
 *    yang menajam detailnya, bukan deraunya. Sumber tiap cara ada di camera/KUALITAS.md.
 *
 * Tidak butuh kurva kamera, jadi jalan di HP mana pun yang memberi foto YUV.
 */
/** begin: dijalankan sekali di tiap thread, misalnya untuk menurunkan prioritasnya. */
class Merge(private val threads: Int = (Runtime.getRuntime().availableProcessors() - 1).coerceIn(2, 8), private val begin: () -> Unit = {}) {
  private companion object { const val Q = 4; const val TILE = 32; const val CALM = 1.6f; const val EDGE = 0.7f; const val TINT = 1.5f; const val SHARP = 1.5f }
  private val pool = Executors.newFixedThreadPool(threads) { Thread({ begin(); it.run() }, "gabung").apply { isDaemon = true } }
  fun close() = pool.shutdown()

  private inline fun rows(n: Int, crossinline work: (Int, Int) -> Unit) {
    val step = max(1, (n + threads * 2 - 1) / (threads * 2))
    pool.invokeAll((0 until n step step).map { from -> Callable { work(from, min(n, from + step)) } }).forEach { it.get() }
  }

  /** night: semua jepretan sama terang, jadi dirata-rata. Selain itu dipilih yang terangnya pas. Isi frames selain acuannya ikut berubah. plain: kameranya sudah diminta tidak mempertajam, jadi di sini boleh lebih banyak. keep: acuan yang harus dipakai, misalnya gambar tepat saat tombol ditekan. */
  fun merge(frames: List<Frame>, night: Boolean = false, plain: Boolean = true, keep: Int = -1, progress: (Float) -> Unit = {}): Merged {
    val n = frames.size; val w = frames[0].w; val h = frames[0].h
    if (n == 1) return frames[0].let { Merged(w, h, it.y.clone(), it.vu.clone(), 1) }
    val crisp = FloatArray(n) { crisp(frames[it]) }; val r = if (keep in 0 until n) keep else refer(frames, crisp); val ref = frames[r]
    val qw = w / Q; val qh = h / Q
    val refLow = shrink(ref.y, w, h, qw, qh)
    val refTint = tint(ref.vu, refLow, w, h, qw, qh)
    // Jepretan yang sudah lurus dengan acuan. Tempatnya bergantian, jadi hanya perlu satu tempat tambahan
    val ys = Array(n) { frames[it].y }; val cs = Array(n) { frames[it].vu }; var spareY = ByteArray(w * h); var spareC = ByteArray(w * h / 2)
    val low = arrayOfNulls<FloatArray>(n); val trust = arrayOfNulls<FloatArray>(n)
    var used = 1
    for (i in 0 until n) {
      if (i == r) { low[i] = refLow; continue }
      val f = frames[i]
      val s = align(ref, refLow, f, shrink(f.y, w, h, qw, qh), qw, qh); warp(f, s, spareY, spareC, qw, qh)
      ys[i] = spareY; cs[i] = spareC; spareY = f.y; spareC = f.vu
      val moved = shrink(ys[i], w, h, qw, qh); low[i] = moved
      trust[i] = trust(refLow, moved, refTint, tint(cs[i], moved, w, h, qw, qh), qw, qh)
      if (trust[i]!!.average() > 0.2) used++
      // Yang dibuang diganti isi acuan, digelapkan atau diterangkan ke jepretan ini. Tanpa ini bekasnya masih merembes lewat tingkat yang kasar.
      val back = match(refLow, moved); val t = trust[i]!!
      for (p in moved.indices) if (t[p] < 0.98f) { val k = (t[p] * 1.6f).coerceAtMost(1f); moved[p] = moved[p] * k + back.at(refLow[p]) * (1 - k) }
      progress(0.5f * (i + 1) / n)
    }

    // Jepretan yang lebih kabur dari acuannya menyumbang lebih sedikit. Hanya bisa dibandingkan jika sama terang
    val sharp = FloatArray(n) { i -> if (i == r || abs(frames[i].ev - ref.ev) > 0.01f) 1f else (crisp[i] / max(crisp[r], 1e-3f)).coerceIn(0.05f, 1f).pow(SHARP) }
    val grain = Array(n) { noise(ys[it], w, h) }
    // Bobot tiap jepretan di seperempat ukuran
    val weight = Array(n) { FloatArray(qw * qh) }; val rest = FloatArray(qw * qh)
    rows(qh) { a, b ->
      for (y in a until b) for (x in 0 until qw) {
        val p = y * qw + x; var sum = 0f
        for (i in 0 until n) {
          val l = low[i]!!; val v = l[p] / 255f
          var g = if (night) sharp[i] else {
            val lap = abs(4 * l[p] - l[if (x > 0) p - 1 else p] - l[if (x < qw - 1) p + 1 else p] - l[if (y > 0) p - qw else p] - l[if (y < qh - 1) p + qw else p]) / 255f
            val e = (v - 0.5f) / 0.22f
            exp(-0.5f * e * e) * (0.25f + min(lap, 0.5f)) * sharp[i]
          }
          if (v > 0.965f) g *= 0.02f + max(0f, 1 - v) * 20
          g = if (i == r) g + 1e-3f else g * trust[i]!![p]
          weight[i][p] = g; sum += g
        }
        for (i in 0 until n) weight[i][p] /= sum
      }
    }
    val lamp = if (night) null else frames.indices.minByOrNull { frames[it].ev }?.takeIf { frames[it].ev <= ref.ev - 1f }; val sure = lamp?.let { trust[it] }
    trust.fill(null) // tidak dipakai lagi, memorinya dibutuhkan di bawah
    val base = fuse(low.requireNoNulls(), weight, qw, qh)
    progress(0.6f)
    for (i in 0 until n) weight[i] = soften(weight[i], qw, qh)
    // Derau yang tersisa di tiap titik setelah digabung
    rows(qh) { a, b -> for (p in a * qw until b * qw) { var s = 0f; for (i in 0 until n) { val g = weight[i][p] * grain[i][low[i]!![p].toInt().coerceIn(0, 255)]; s += g * g }; rest[p] = kotlin.math.sqrt(s) } }
    val outY = ByteArray(w * h); val outVU = ByteArray(ref.vu.size)
    // Meja nada: rentangnya dibuka secukupnya, lalu sedikit kontras karena gabungan cenderung datar
    val tone = tone(base, night); val glow = lamp?.let { glow(low[it]!!, low[r]!!, sure, base, tone, ref.ev - frames[it].ev, qw, qh) }

    // Dikerjakan per lajur dengan tepi yang tumpang tindih, supaya tidak perlu menyimpan foto penuh dalam bentuk pecahan
    lanes(h, 48) { from, to ->
      val pad = 6; val top = max(0, from - pad); val end = min(h, to + pad); val m = end - top; val v = FloatArray(w * m); val s = FloatArray(w * m)
      for (y in top until end) {
        val fy = (y + 0.5f) / Q - 0.5f; val y0 = if (fy < 0) 0 else min(fy.toInt(), qh - 1); val y1 = min(y0 + 1, qh - 1); val ty = (fy - y0).coerceIn(0f, 1f); val row = (y - top) * w
        for (x in 0 until w) {
          val fx = (x + 0.5f) / Q - 0.5f; val x0 = if (fx < 0) 0 else min(fx.toInt(), qw - 1); val x1 = min(x0 + 1, qw - 1); val tx = (fx - x0).coerceIn(0f, 1f)
          val p00 = y0 * qw + x0; val p01 = y0 * qw + x1; val p10 = y1 * qw + x0; val p11 = y1 * qw + x1
          val k00 = (1 - ty) * (1 - tx); val k01 = (1 - ty) * tx; val k10 = ty * (1 - tx); val k11 = ty * tx
          var detail = 0f
          for (i in 0 until n) {
            val u = weight[i]; val g = u[p00] * k00 + u[p01] * k01 + u[p10] * k10 + u[p11] * k11
            if (g < 0.004f) continue
            val l = low[i]!!
            detail += g * ((ys[i][y * w + x].toInt() and 255) - (l[p00] * k00 + l[p01] * k01 + l[p10] * k10 + l[p11] * k11))
          }
          v[row + x] = base[p00] * k00 + base[p01] * k01 + base[p10] * k10 + base[p11] * k11 + detail
          s[row + x] = rest[p00] * k00 + rest[p01] * k01 + rest[p10] * k10 + rest[p11] * k11
        }
      }
      finish(v, s, w, m, from - top, to - top, tone, outY, from * w, if (plain) EDGE else EDGE * 0.4f)
    }
    progress(0.85f)

    // Warna: ikut bobot yang sama, dan disesuaikan supaya bayangan yang diangkat tidak pucat
    val cw = w / 2; val ch = h / 2
    lanes(ch, 64) { from, to ->
      val pad = 14; val top = max(0, from - pad); val end = min(ch, to + pad); val m = end - top; val cr = FloatArray(cw * m); val cb = FloatArray(cw * m); val g0 = FloatArray(cw * m); val s = FloatArray(cw * m)
      for (y in top until end) for (x in 0 until cw) {
        val block = min(y * 2 / Q, qh - 1) * qw + min(x * 2 / Q, qw - 1); val k = (y - top) * cw + x
        val lit = (tone[(base[block] * 4).roundToInt().coerceIn(0, 1023)].toInt() and 255) + 6f
        var r1 = 0f; var b1 = 0f; var sum = 0f; var lift = 0f
        for (i in 0 until n) {
          val l = low[i]!![block]
          var g = weight[i][block]
          if (g < 0.004f) continue
          if (l > 235) g *= 0.15f
          val o = (y * cw + x) * 2; val gain = (lit / (l + 6)).coerceIn(0.75f, 1.35f)
          r1 += g * gain * ((cs[i][o].toInt() and 255) - 128); b1 += g * gain * ((cs[i][o + 1].toInt() and 255) - 128); sum += g; lift += g * gain
        }
        val o = 2 * y * w + 2 * x; g0[k] = ((outY[o].toInt() and 255) + (outY[o + 1].toInt() and 255) + (outY[o + w].toInt() and 255) + (outY[o + w + 1].toInt() and 255)) / 4f
        val q = 1 / max(sum, 1e-6f); cr[k] = r1 * q; cb[k] = b1 * q; s[k] = rest[block] * lift * q
      }
      tidy(cr, cb, g0, s, cw, m)
      for (y in from until to) for (x in 0 until cw) { val o = (y * cw + x) * 2; val k = (y - top) * cw + x; val z = calm(g0[k], cr[k], cb[k])
        outVU[o] = (cr[k] * z + 128).roundToInt().coerceIn(0, 255).toByte(); outVU[o + 1] = (cb[k] * z + 128).roundToInt().coerceIn(0, 255).toByte() }
    }
    progress(1f)
    return Merged(w, h, outY, outVU, used, r, glow)
  }

  private inline fun lanes(n: Int, size: Int, crossinline work: (Int, Int) -> Unit) { pool.invokeAll((0 until n step size).map { from -> Callable { work(from, min(n, from + size)) } }).forEach { it.get() } }

  /** Saringan rata-rata (2r+1) kali (2r+1), dihitung berjalan jadi lamanya tidak tergantung r. */
  private fun mean(v: FloatArray, w: Int, h: Int, r: Int, t: FloatArray, o: FloatArray) {
    for (y in 0 until h) { val a = y * w; var s = 0f; for (x in -r..r) s += v[a + x.coerceIn(0, w - 1)]; val k = 1f / (2 * r + 1)
      for (x in 0 until w) { t[a + x] = s * k; s += v[a + min(w - 1, x + r + 1)] - v[a + max(0, x - r)] } }
    val s = FloatArray(w); val k = 1f / (2 * r + 1)
    for (y in -r..r) { val a = y.coerceIn(0, h - 1) * w; for (x in 0 until w) s[x] += t[a + x] }
    for (y in 0 until h) { val a = y * w; val on = min(h - 1, y + r + 1) * w; val off = max(0, y - r) * w; for (x in 0 until w) { o[a + x] = s[x] * k; s[x] += t[on + x] - t[off + x] } }
  }

  /**
   * Menghaluskan derau, mengatur nada, lalu mempertajam. v: terang gabungan, s: perkiraan deraunya di tiap titik.
   * Guided filter: di tempat yang ragamnya hanya sebesar derau hasilnya rata-rata, di tepi benda hasilnya tetap.
   */
  private fun finish(v: FloatArray, s: FloatArray, w: Int, h: Int, from: Int, to: Int, tone: ByteArray, out: ByteArray, at: Int, edge: Float) {
    val n = w * h; val t = FloatArray(n); val m = FloatArray(n); val q = FloatArray(n); val sq = FloatArray(n) { v[it] * v[it] }
    mean(v, w, h, 2, t, m); mean(sq, w, h, 2, t, q)
    for (p in 0 until n) { val e = s[p] * CALM; val e2 = e * e; val va = max(0f, q[p] - m[p] * m[p]); val a = va / (va + e2 + 1e-3f); q[p] = a; sq[p] = (1 - a) * m[p] }
    val a = FloatArray(n); val b = m; mean(q, w, h, 1, t, a); mean(sq, w, h, 1, t, b)
    for (p in 0 until n) b[p] += a[p] * v[p]
    // b: sudah bersih. Dipertajam terhadap versi lembutnya, dan dibatasi oleh tetangganya supaya tidak muncul garis putih di tepi
    mean(b, w, h, 1, t, q)
    for (y in from until to) { val row = y * w; val up = max(0, y - 1) * w; val dn = min(h - 1, y + 1) * w; val o = at + (y - from) * w
      for (x in 0 until w) { val p = row + x; val l = max(0, x - 1); val r = min(w - 1, x + 1); val c = b[p]
        val hi = max(c, max(max(b[row + l], b[row + r]), max(b[up + x], b[dn + x]))); val lo = min(c, min(min(b[row + l], b[row + r]), min(b[up + x], b[dn + x])))
        val e = c - q[p]; val f = s[p] * 0.7f; val k = edge * e * e / (e * e + f * f + 0.3f); val u = (c + k * e).coerceIn(lo - (hi - lo) * 0.12f - 0.5f, hi + (hi - lo) * 0.12f + 0.5f)
        out[o + x] = tone[(u * 4 + 0.5f).toInt().coerceIn(0, 1023)] } }
  }

  /** Pengali warna supaya merah, hijau, atau birunya tidak mentok. Daun yang terkena matahari jadi tetap punya urat, tidak hijau polos. */
  private fun calm(y: Float, cr: Float, cb: Float): Float {
    val up = max(4f, 255 - y); val down = max(4f, y)
    fun part(d: Float) = if (d > 0) d / up else -d / down
    val t = max(part(1.402f * cr), max(part(-0.344f * cb - 0.714f * cr), part(1.772f * cb)))
    return if (t < 0.75f) 1f else (0.75f + 0.25f * (1 - exp(-(t - 0.75f) / 0.25f))) / t
  }

  /** Bercak warna dihilangkan dengan panduan terangnya: warna boleh berubah di tepi benda, tidak di bidang polos. */
  private fun tidy(cr: FloatArray, cb: FloatArray, g: FloatArray, s: FloatArray, w: Int, h: Int) {
    val n = w * h; val t = FloatArray(n); val gm = FloatArray(n); val gv = FloatArray(n); val x = FloatArray(n)
    for (r in intArrayOf(2, 6)) {
      mean(g, w, h, r, t, gm); for (p in 0 until n) x[p] = g[p] * g[p]; mean(x, w, h, r, t, gv); for (p in 0 until n) gv[p] = max(0f, gv[p] - gm[p] * gm[p])
      for (c in arrayOf(cr, cb)) {
        val cm = FloatArray(n); val co = FloatArray(n); val cv = FloatArray(n); mean(c, w, h, r, t, cm); for (p in 0 until n) x[p] = g[p] * c[p]; mean(x, w, h, r, t, co); for (p in 0 until n) x[p] = c[p] * c[p]; mean(x, w, h, r, t, cv)
        // Yang dijelaskan oleh terangnya, ditambah sisa ragam warna yang lebih besar dari derau
        for (p in 0 until n) { val e = s[p] * TINT; val e2 = e * e + 0.05f; val k = (co[p] - gm[p] * cm[p]) / (gv[p] + e2); val left = max(0f, cv[p] - cm[p] * cm[p] - k * k * gv[p]); val own = left / (left + e2 * 3); x[p] = k; co[p] = own; cv[p] = cm[p] - k * gm[p] }
        val kk = FloatArray(n); val bb = FloatArray(n); val oo = FloatArray(n); mean(x, w, h, 1, t, kk); mean(cv, w, h, 1, t, bb); mean(co, w, h, 1, t, oo)
        for (p in 0 until n) { val y = kk[p] * g[p] + bb[p]; c[p] = y + (c[p] - y) * oo[p] }
      }
    }
  }

  /** Geseran tiap blok 4x4, dalam piksel ukuran penuh. */
  private class Shift(val x: FloatArray, val y: FloatArray)

  /** Rata-rata blok 4x4. */
  private fun shrink(y: ByteArray, w: Int, h: Int, qw: Int, qh: Int): FloatArray {
    val out = FloatArray(qw * qh)
    rows(qh) { a, b -> for (r in a until b) for (x in 0 until qw) { var sum = 0; for (j in 0 until Q) { val o = (r * Q + j) * w + x * Q; for (i in 0 until Q) sum += y[o + i].toInt() and 255 }; out[r * qw + x] = sum / (Q * Q).toFloat() } }
    return out
  }

  /** Menggeser satu jepretan sampai pecahan piksel. Kurva Catmull-Rom, karena rata-rata biasa membuat gambarnya lembek. */
  private fun warp(f: Frame, s: Shift, outY: ByteArray, outC: ByteArray, qw: Int, qh: Int) {
    val w = f.w; val h = f.h; val cw = w / 2; val ch = h / 2; val y = f.y; val vu = f.vu
    fun weigh(t: Float, k: FloatArray) { val u = t * t; val v = u * t; k[0] = -0.5f * v + u - 0.5f * t; k[1] = 1.5f * v - 2.5f * u + 1; k[2] = -1.5f * v + 2 * u + 0.5f * t; k[3] = 0.5f * v - 0.5f * u }
    rows((h + Q - 1) / Q) { a, b ->
      val kx = FloatArray(4); val ky = FloatArray(4); val t = FloatArray(Q * 7)
      for (r in a until b) for (c in 0 until (w + Q - 1) / Q) {
        val p = min(r, qh - 1) * qw + min(c, qw - 1); val x0 = c * Q; val y0 = r * Q; val gx = x0 + s.x[p]; val gy = y0 + s.y[p]
        val ix = kotlin.math.floor(gx).toInt(); val iy = kotlin.math.floor(gy).toInt(); weigh(gx - ix, kx); weigh(gy - iy, ky)
        val safe = ix >= 1 && iy >= 1 && ix + 6 < w && iy + 6 < h
        for (j in 0 until 7) { val row = (if (safe) iy - 1 + j else (iy - 1 + j).coerceIn(0, h - 1)) * w
          if (safe) { val o = row + ix - 1; val k0 = kx[0]; val k1 = kx[1]; val k2 = kx[2]; val k3 = kx[3]; val a0 = y[o].toInt() and 255; val a1 = y[o + 1].toInt() and 255; val a2 = y[o + 2].toInt() and 255; val a3 = y[o + 3].toInt() and 255; val a4 = y[o + 4].toInt() and 255; val a5 = y[o + 5].toInt() and 255; val a6 = y[o + 6].toInt() and 255
            t[j * Q] = k0 * a0 + k1 * a1 + k2 * a2 + k3 * a3; t[j * Q + 1] = k0 * a1 + k1 * a2 + k2 * a3 + k3 * a4; t[j * Q + 2] = k0 * a2 + k1 * a3 + k2 * a4 + k3 * a5; t[j * Q + 3] = k0 * a3 + k1 * a4 + k2 * a5 + k3 * a6 }
          else for (i in 0 until Q) { var v = 0f; for (k in 0..3) v += kx[k] * (y[row + (ix - 1 + i + k).coerceIn(0, w - 1)].toInt() and 255); t[j * Q + i] = v } }
        for (j in 0 until min(Q, h - y0)) for (i in 0 until min(Q, w - x0)) outY[(y0 + j) * w + x0 + i] = (ky[0] * t[j * Q + i] + ky[1] * t[(j + 1) * Q + i] + ky[2] * t[(j + 2) * Q + i] + ky[3] * t[(j + 3) * Q + i] + 0.5f).toInt().coerceIn(0, 255).toByte()
        // Warnanya setengah ukuran dan lebih halus, jadi cukup rata-rata berbobot
        val hx = x0 / 2 + s.x[p] / 2; val hy = y0 / 2 + s.y[p] / 2; val cx = kotlin.math.floor(hx).toInt(); val cy = kotlin.math.floor(hy).toInt(); val tx = hx - cx; val ty = hy - cy
        for (j in 0 until min(Q / 2, ch - y0 / 2)) for (i in 0 until min(Q / 2, cw - x0 / 2)) {
          val xa = (cx + i).coerceIn(0, cw - 1); val xb = (cx + i + 1).coerceIn(0, cw - 1); val ya = (cy + j).coerceIn(0, ch - 1) * cw; val yb = (cy + j + 1).coerceIn(0, ch - 1) * cw; val o = ((y0 / 2 + j) * cw + x0 / 2 + i) * 2
          for (z in 0..1) outC[o + z] = ((vu[(ya + xa) * 2 + z].toInt() and 255) * (1 - tx) * (1 - ty) + (vu[(ya + xb) * 2 + z].toInt() and 255) * tx * (1 - ty) + (vu[(yb + xa) * 2 + z].toInt() and 255) * (1 - tx) * ty + (vu[(yb + xb) * 2 + z].toInt() and 255) * tx * ty + 0.5f).toInt().toByte()
        }
      }
    }
  }

  /** Ketajaman satu jepretan: rata-rata beda antar piksel berjarak 2 dan 4, dikurangi beda yang berasal dari derau. Hanya untuk dibandingkan antar jepretan yang sama terang. */
  private fun crisp(f: Frame): Float {
    val part = FloatArray(16); val step = max(1, f.h / 16)
    rows(16) { a, b -> for (k in a until b) { var s = 0.0; var c = 0; var y = k * step + 4; while (y < min(f.h - 5, (k + 1) * step)) { val o = y * f.w; var x = 4
      while (x < f.w - 9) { // rata-rata 2x2 dulu, supaya deraunya kecil
        fun at(d: Int) = (f.y[o + x + d].toInt() and 255) + (f.y[o + x + d + 1].toInt() and 255) + (f.y[o + f.w + x + d].toInt() and 255) + (f.y[o + f.w + x + d + 1].toInt() and 255)
        val g = (2 * at(0) - at(-3) - at(3)) / 8.0; s += g * g; c++; x += 5 }
      y += 5 }; part[k] = (s / max(1, c)).toFloat() } }
    return part.average().toFloat()
  }
  /** Acuan: di antara yang terangnya pas, yang paling tajam. Yang di tengah rentetan didahulukan kalau ketajamannya hampir sama. */
  private fun refer(frames: List<Frame>, crisp: FloatArray): Int {
    val same = frames.indices.filter { abs(frames[it].ev) < 0.01f }.ifEmpty { listOf(frames.size / 2) }; val mid = same.average()
    return same.maxByOrNull { crisp[it] * (1 - 0.02f * abs(it - mid).toFloat()) }!!
  }

  /** Derau per tingkat terang (256 langkah), diukur dari petak-petak paling polos di fotonya sendiri. */
  private fun noise(y: ByteArray, w: Int, h: Int): FloatArray {
    val bins = 16; val found = Array(bins) { ArrayList<Float>() }; val lock = Any(); val bh = h / 8
    rows(bh) { a, b ->
      val mine = Array(bins) { ArrayList<Float>() }
      for (r in a until b step 2) { var x = 8; while (x < w - 16) { var s = 0f; var m = 0; var c = 0; val y0 = (r * 8).coerceIn(2, h - 11)
        for (j in 0 until 8) { val o = (y0 + j) * w + x; for (i in 0 until 8) { val v = y[o + i].toInt() and 255; val d = 4 * v - (y[o + i - 2].toInt() and 255) - (y[o + i + 2].toInt() and 255) - (y[o + i - 2 * w].toInt() and 255) - (y[o + i + 2 * w].toInt() and 255); s += d * d; m += v; c++ } }
        val mean = m / c; if (mean in 3..250) mine[mean / 16].add(s / c / 20f); x += 24 } }
      synchronized(lock) { for (k in 0 until bins) found[k].addAll(mine[k]) }
    }
    val level = FloatArray(bins) { k -> val l = found[k]; if (l.size < 40) -1f else { l.sort(); kotlin.math.sqrt(l[l.size / 6]) } }
    val known = (0 until bins).filter { level[it] >= 0 }; if (known.isEmpty()) return FloatArray(256) { 1.5f }
    return FloatArray(256) { v -> val p = v / 16f - 0.5f; val lo = known.lastOrNull { it <= p } ?: known.first(); val hi = known.firstOrNull { it > p } ?: known.last()
      (if (hi == lo) level[lo] else level[lo] + (level[hi] - level[lo]) * ((p - lo) / (hi - lo)).coerceIn(0f, 1f)).coerceIn(0.35f, 14f) }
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
        // Biaya kuadrat di 9x9 geseran, supaya titik terendahnya bisa dicari sampai pecahan piksel
        val X0 = x0 * Q; val Y0 = y0 * Q; val S = TILE * Q; val cost = FloatArray(81) { Float.MAX_VALUE }; var best9 = -1
        for (dy in -4..4) for (dx in -4..4) {
          val mx = bx * Q + dx; val my = bz * Q + dy; var s = 0f; var c = 0
          var y = Y0; while (y < Y0 + S) { val yy = y + my
            if (yy in 0 until f.h) { var x = X0 + (y - Y0) / 3 % 3; while (x < X0 + S) { val xx = x + mx
              if (xx in 0 until f.w) { val u = ref.y[y * ref.w + x].toInt() and 255; val v = f.y[yy * f.w + xx].toInt() and 255; if (u in 6..247 && v in 6..247) { val e = u - map[v]; s += min(e * e, 900f); c++ } }
              x += 3 } }
            y += 3 }
          if (c > 60) { val j = (dy + 4) * 9 + dx + 4; cost[j] = s / c + 0.02f * (abs(dx) + abs(dy)); if (best9 < 0 || cost[j] < cost[best9]) best9 = j }
        }
        var px = bx * Q.toFloat(); var py = bz * Q.toFloat()
        if (best9 >= 0) { val i = best9 % 9; val j = best9 / 9; px += i - 4; py += j - 4
          fun dip(a: Float, m: Float, b: Float) = if (a == Float.MAX_VALUE || b == Float.MAX_VALUE || a + b - 2 * m < 1e-4f) 0f else ((a - b) / (2 * (a + b - 2 * m))).coerceIn(-0.5f, 0.5f)
          if (i in 1..7) px += dip(cost[best9 - 1], cost[best9], cost[best9 + 1]); if (j in 1..7) py += dip(cost[best9 - 9], cost[best9], cost[best9 + 9]) }
        fx[k] = px; fy[k] = py; sure[k] = true
      }
    }
    // Petak yang nyasar sendirian diganti nilai tengah tetangganya
    fun median(v: FloatArray) = FloatArray(v.size) { k -> val cx = k % nx; val cy = k / nx; val l = ArrayList<Float>(9); for (y in max(0, cy - 1)..min(ny - 1, cy + 1)) for (x in max(0, cx - 1)..min(nx - 1, cx + 1)) if (sure[y * nx + x] || (x == cx && y == cy)) l.add(v[y * nx + x]); l.sort(); l[l.size / 2] }
    val sx = median(fx); val sy = median(fy); val ox = FloatArray(qw * qh); val oy = FloatArray(qw * qh)
    rows(qh) { a, b ->
      for (y in a until b) {
        val v = ((y + 0.5f) / TILE - 0.5f).coerceIn(0f, ny - 1f); val y0 = v.toInt(); val y1 = min(y0 + 1, ny - 1); val ty = v - y0
        for (x in 0 until qw) {
          val u = ((x + 0.5f) / TILE - 0.5f).coerceIn(0f, nx - 1f); val x0 = u.toInt(); val x1 = min(x0 + 1, nx - 1); val tx = u - x0
          fun mix(m: FloatArray) = ((m[y0 * nx + x0] * (1 - tx) + m[y0 * nx + x1] * tx) * (1 - ty) + (m[y1 * nx + x0] * (1 - tx) + m[y1 * nx + x1] * tx) * ty)
          ox[y * qw + x] = mix(sx); oy[y * qw + x] = mix(sy)
        }
      }
    }
    return Shift(ox, oy)
  }

  /** Warna tiap blok dibagi terangnya, supaya jepretan gelap dan terang bisa dibandingkan. */
  private fun tint(vu: ByteArray, low: FloatArray, w: Int, h: Int, qw: Int, qh: Int): FloatArray {
    val out = FloatArray(qw * qh * 2); val cw = w / 2; val ch = h / 2
    rows(qh) { a, b ->
      for (y in a until b) for (x in 0 until qw) {
        val p = y * qw + x; var r = 0; var c = 0
        for (j in 0..1) for (i in 0..1) { val o = (min(y * 2 + j, ch - 1) * cw + min(x * 2 + i, cw - 1)) * 2; r += vu[o].toInt() and 255; c += vu[o + 1].toInt() and 255 }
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

  /**
   * Terang asli pemandangan dibanding fotonya. Bagian yang pecah putih di jepretan acuan masih terbaca di jepretan paling
   * gelap, jadi dari situ diketahui berapa kali lebih terang seharusnya. Bagian tengah dan gelap tidak diubah.
   */
  private fun glow(dark: FloatArray, mid: FloatArray, sure: FloatArray?, base: FloatArray, tone: ByteArray, gap: Float, qw: Int, qh: Int): Glow? {
    val line = FloatArray(256) { (it / 255f).let { v -> if (v <= 0.0405f) v / 12.92f else ((v + 0.055f) / 1.055f).pow(2.4f) } }; val scale = 2f.pow(gap); val w = qw / 2; val h = qh / 2; val stops = 2.3f
    fun lit(v: Float) = line[v.toInt().coerceIn(0, 255)]
    // Skala jepretan gelap diukur dari bagian yang terbaca di keduanya, karena kurva kameranya bukan sRGB murni
    val ratios = ArrayList<Float>(); var p = 0; while (p < mid.size) { if (mid[p] in 110f..215f && dark[p] > 12) ratios += lit(mid[p]) / lit(dark[p]).coerceAtLeast(1e-4f); p += 37 }
    ratios.sort(); val up = if (ratios.size > 50) ratios[ratios.size / 2].coerceIn(scale * 0.4f, scale * 2f) else scale
    val v = FloatArray(w * h); var bright = 0
    rows(h) { a, b -> for (y in a until b) for (x in 0 until w) { var g = 0f
      for (d in 0..3) { val q = (y * 2 + d / 2) * qw + x * 2 + d % 2; val scene = lit(dark[q]) * up; val shown = lit((tone[(base[q] * 4).roundToInt().coerceIn(0, 1023)].toInt() and 255).toFloat())
        val part = ((shown - 0.32f) / 0.4f).coerceIn(0f, 1f); val much = ln((scene / shown.coerceAtLeast(0.05f)).coerceIn(1f, 16f)) / ln(2f); g += much * part * part * (3 - 2 * part) * (sure?.get(q) ?: 1f) }
      v[y * w + x] = (g / 4 / stops).coerceIn(0f, 1f) } }
    val calm = soften(soften(v, w, h), w, h); val out = ByteArray(w * h) { val g = (calm[it] * 255).roundToInt().coerceIn(0, 255); if (g > 25) bright++; g.toByte() }
    return if (bright > w * h / 400) Glow(w, h, out, stops) else null // tidak ada yang perlu lebih terang
  }

  private fun tone(base: FloatArray, night: Boolean): ByteArray {
    val c = IntArray(256); for (v in base) c[v.toInt().coerceIn(0, 255)]++
    fun at(part: Double): Float { var s = 0; val want = (base.size * part).toInt(); for (i in 0..255) { s += c[i]; if (s > want) return i.toFloat() }; return 255f }
    val lo = min(at(0.001), 14f) * if (night) 0.4f else 0.7f; val hi = max(at(0.997), if (night) 150f else 205f)
    // Gabungan yang masih gelap diangkat, paling banyak secukupnya. Malam tetap terlihat malam.
    val mean = ((base.average().toFloat() - lo) / (hi - lo)).coerceIn(0.02f, 0.98f); val want = if (night) 0.27f else 0.43f
    val lift = (ln(want) / ln(mean)).coerceIn(if (night) 0.62f else 0.72f, 1f); val punch = if (night) 0.1f else 0.22f
    return ByteArray(1024) { i ->
      val x = ((i / 4f - lo) / (hi - lo)).coerceIn(0f, 1.2f)
      val roll = if (x > 0.9f) 0.9f + 0.1f * (1 - exp(-(x - 0.9f) / 0.1f)) else x // puncaknya melandai, tidak terpotong
      val u = roll.pow(lift); val s = u * u * (3 - 2 * u)
      ((u + (s - u) * punch) * 254f).roundToInt().coerceIn(0, 255).toByte()
    }
  }
}
