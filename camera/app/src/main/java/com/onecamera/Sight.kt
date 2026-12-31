package com.onecamera

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/** Satu model. Masukannya warna per titik berurutan (R, G, B), keluarannya semua tabel hasilnya. */
fun interface Net { fun run(input: FloatArray): List<FloatArray> }

/** Gambar biasa: satu bilangan ARGB per titik. */
class Pic(val w: Int, val h: Int, val px: IntArray) {
  /** Potongan miring di sekitar cx, cy, dijadikan outW kali outH. Yang di luar gambar jadi hitam. put: tujuan, lalu R, G, B 0 sampai 255. */
  inline fun patch(cx: Float, cy: Float, pw: Float, ph: Float, angle: Float, outW: Int, outH: Int, put: (Int, Float, Float, Float) -> Unit) {
    val c = cos(angle); val s = sin(angle)
    for (j in 0 until outH) for (i in 0 until outW) {
      val u = ((i + 0.5f) / outW - 0.5f) * pw; val v = ((j + 0.5f) / outH - 0.5f) * ph
      val x = cx + u * c - v * s - 0.5f; val y = cy + u * s + v * c - 0.5f; val x0 = floor(x).toInt(); val y0 = floor(y).toInt(); val o = j * outW + i
      if (x0 < -1 || y0 < -1 || x0 >= w || y0 >= h) { put(o, 0f, 0f, 0f); continue }
      val tx = x - x0; val ty = y - y0; val xa = x0.coerceIn(0, w - 1); val xb = (x0 + 1).coerceIn(0, w - 1); val ya = y0.coerceIn(0, h - 1) * w; val yb = (y0 + 1).coerceIn(0, h - 1) * w
      val a = px[ya + xa]; val b = px[ya + xb]; val d = px[yb + xa]; val e = px[yb + xb]; val k0 = (1 - tx) * (1 - ty); val k1 = tx * (1 - ty); val k2 = (1 - tx) * ty; val k3 = tx * ty
      put(o, (a shr 16 and 255) * k0 + (b shr 16 and 255) * k1 + (d shr 16 and 255) * k2 + (e shr 16 and 255) * k3, (a shr 8 and 255) * k0 + (b shr 8 and 255) * k1 + (d shr 8 and 255) * k2 + (e shr 8 and 255) * k3, (a and 255) * k0 + (b and 255) * k1 + (d and 255) * k2 + (e and 255) * k3)
    }
  }
  /** Diperkecil dengan rata-rata, supaya tulisan kecil tidak pecah. */
  fun shrink(k: Int): Pic { if (k <= 1) return this; val a = w / k; val b = h / k; val out = IntArray(a * b)
    for (y in 0 until b) for (x in 0 until a) { var r = 0; var g = 0; var l = 0; for (j in 0 until k) { val o = (y * k + j) * w + x * k; for (i in 0 until k) { val p = px[o + i]; r += p shr 16 and 255; g += p shr 8 and 255; l += p and 255 } }; val n = k * k; out[y * a + x] = (255 shl 24) or (r / n shl 16) or (g / n shl 8) or (l / n) }
    return Pic(a, b, out) }
}

/** Kotak yang boleh miring, dalam titik gambar. angle: putaran searah jarum jam, radian. */
data class Spot(val x: Float, val y: Float, val w: Float, val h: Float, val angle: Float = 0f) {
  fun has(px: Float, py: Float, slack: Float = 0f): Boolean { val c = cos(angle); val s = sin(angle); val dx = px - x; val dy = py - y; return abs(dx * c + dy * s) <= w / 2 + slack && abs(-dx * s + dy * c) <= h / 2 + slack }
  /** Kotak tegak yang memuatnya: kiri, atas, kanan, bawah. */
  val bounds: FloatArray get() { val c = abs(cos(angle)); val s = abs(sin(angle)); val a = (w * c + h * s) / 2; val b = (w * s + h * c) / 2; return floatArrayOf(x - a, y - b, x + a, y + b) }
  /** Berapa bagian dari yang lebih kecil yang tertutup yang lain. */
  fun over(o: Spot): Float { val a = bounds; val b = o.bounds; val iw = min(a[2], b[2]) - max(a[0], b[0]); val ih = min(a[3], b[3]) - max(a[1], b[1]); if (iw <= 0 || ih <= 0) return 0f; return iw * ih / min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1])) }
}

private fun sigmoid(v: Float) = 1f / (1f + exp(-v.coerceIn(-100f, 100f)))

/** Satu temuan dengan titik-titik pentingnya. */
class Find(val spot: Spot, val score: Float, val points: FloatArray)

/** Menerjemahkan keluaran model pencari MediaPipe: banyak tebakan bertumpuk, digabung jadi satu per benda. */
private fun gather(raw: List<Find>): List<Find> {
  val left = raw.sortedByDescending { it.score }.toMutableList(); val out = ArrayList<Find>()
  while (left.isNotEmpty()) {
    val best = left[0]; val same = left.filter { a -> val x = a.spot.bounds; val y = best.spot.bounds; val iw = min(x[2], y[2]) - max(x[0], y[0]); val ih = min(x[3], y[3]) - max(x[1], y[1]); val i = max(0f, iw) * max(0f, ih); a === best || i / (a.spot.w * a.spot.h + best.spot.w * best.spot.h - i) > 0.3f }
    left.removeAll(same.toSet()); var sum = 0f; for (s in same) sum += s.score
    fun mean(get: (Find) -> Float): Float { var v = 0f; for (s in same) v += get(s) * s.score; return v / sum }
    out.add(Find(Spot(mean { it.spot.x }, mean { it.spot.y }, mean { it.spot.w }, mean { it.spot.h }), best.score, FloatArray(best.points.size) { i -> mean { it.points[i] } }))
  }
  return out
}

/** Wajah: di seluruh foto, lalu di potongan yang lebih dekat supaya wajah kecil di belakang ikut ketemu. */
class Faces(private val net: Net) {
  private companion object { const val N = 192; const val GRID = 48 }
  fun find(p: Pic, close: Boolean = true): List<Spot> {
    val all = ArrayList<Find>(); val long = max(p.w, p.h).toFloat(); look(p, p.w / 2f, p.h / 2f, long, all)
    if (close) for (part in floatArrayOf(0.5f, 0.28f)) { val side = min(p.w, p.h) * 2 * part; if (side < 150) continue; val nx = steps(p.w, side); val ny = steps(p.h, side); for (j in 0 until ny) for (i in 0 until nx) look(p, at(i, nx, p.w, side), at(j, ny, p.h, side), side, all) }
    // Satu wajah bisa ketemu di beberapa potongan
    val out = ArrayList<Spot>(); for (f in gather(all).sortedByDescending { it.spot.w }) if (out.none { it.over(f.spot) > 0.6f }) out.add(f.spot)
    // Kotak modelnya hanya dari alis ke dagu: dilebarkan supaya rambut dan telinga ikut
    return out.map { Spot(it.x, it.y - it.h * 0.12f, it.w * 1.35f, it.h * 1.6f) }
  }
  private fun steps(size: Int, side: Float) = max(1, kotlin.math.ceil((size - side * 0.25f) / (side * 0.75f)).toInt())
  private fun at(i: Int, n: Int, size: Int, side: Float) = if (n == 1) size / 2f else side / 2 + (size - side) * i / (n - 1)
  private fun look(p: Pic, cx: Float, cy: Float, side: Float, into: MutableList<Find>) {
    val v = FloatArray(N * N * 3); p.patch(cx, cy, side, side, 0f, N, N) { o, r, g, b -> v[o * 3] = r / 127.5f - 1; v[o * 3 + 1] = g / 127.5f - 1; v[o * 3 + 2] = b / 127.5f - 1 }
    val out = net.run(v); val s = out.first { it.size == GRID * GRID }; val d = out.first { it.size == GRID * GRID * 16 }
    for (i in s.indices) { val score = sigmoid(s[i]); if (score < 0.5f) continue
      val ax = (i % GRID + 0.5f) / GRID; val ay = (i / GRID + 0.5f) / GRID
      fun x(v: Float) = cx + (v - 0.5f) * side
      fun y(v: Float) = cy + (v - 0.5f) *  side
      val o = i * 16
      into.add(Find(Spot(x(d[o] / N + ax), y(d[o + 1] / N + ay), d[o + 2] / N * side, d[o + 3] / N * side), score, FloatArray(0))) }
  }
}

/** Telapak tangan yang terbuka dan menghadap ke atas, untuk mulai hitung mundur. */
class Palms(private val palm: Net, private val hand: Net) {
  private companion object { const val N = 192; const val H = 224
    private val ANCHORS = FloatArray(2016 * 2).also { a -> var o = 0; for ((grid, each) in listOf(24 to 2, 12 to 6)) for (y in 0 until grid) for (x in 0 until grid) repeat(each) { a[o++] = (x + 0.5f) / grid; a[o++] = (y + 0.5f) / grid } } }
  /** Letak telapak yang terbuka, atau null. */
  fun open(p: Pic): Spot? {
    val side = max(p.w, p.h).toFloat(); val v = FloatArray(N * N * 3); p.patch(p.w / 2f, p.h / 2f, side, side, 0f, N, N) { o, r, g, b -> v[o * 3] = r / 255; v[o * 3 + 1] = g / 255; v[o * 3 + 2] = b / 255 }
    val out = palm.run(v); val s = out.first { it.size == 2016 }; val d = out.first { it.size == 2016 * 18 }; val all = ArrayList<Find>()
    for (i in s.indices) { val score = sigmoid(s[i]); if (score < 0.6f) continue; val o = i * 18; val ax = ANCHORS[i * 2]; val ay = ANCHORS[i * 2 + 1]
      fun x(v: Float) = p.w / 2f + (v / N + ax - 0.5f) * side
      fun y(v: Float) = p.h / 2f + (v / N + ay - 0.5f) * side
      all.add(Find(Spot(x(d[o]), y(d[o + 1]), d[o + 2] / N * side, d[o + 3] / N * side), score, FloatArray(14) { k -> if (k % 2 == 0) x(d[o + 4 + k]) else y(d[o + 4 + k]) })) }
    return gather(all).filter { it.spot.w > p.w * 0.06f }.take(3).firstOrNull { opened(p, it) }?.spot
  }
  /** Mencari 21 titik jari, lalu melihat apakah keempat jarinya lurus dan mengarah ke atas. */
  private fun opened(p: Pic, f: Find): Boolean {
    val k = f.points; val turn = atan2(k[5] - k[1], k[4] - k[0]) + (PI / 2).toFloat() // dari pergelangan ke pangkal jari tengah, 0 berarti tegak
    val w = f.spot.w; val side = max(f.spot.w, f.spot.h) * 2.6f; val cx = f.spot.x + sin(turn) * w * 0.5f; val cy = f.spot.y - cos(turn) * w * 0.5f
    val v = FloatArray(H * H * 3); p.patch(cx, cy, side, side, turn, H, H) { o, r, g, b -> v[o * 3] = r / 255; v[o * 3 + 1] = g / 255; v[o * 3 + 2] = b / 255 }
    val out = hand.run(v); val at = out.first { it.size == 63 }; if (out.first { it.size == 1 }[0] < 0.6f) return false
    fun far(a: Int, b: Int) = hypot(at[a * 3] - at[b * 3], at[a * 3 + 1] - at[b * 3 + 1])
    for (base in intArrayOf(5, 9, 13, 17)) if (far(0, base + 3) < far(0, base + 1) * 1.12f || far(0, base + 3) < far(0, base) * 1.45f) return false
    // Jempol ikut membuka: kepalan dan dua jari tidak dihitung
    return far(4, 9) > far(5, 17) * 0.75f
  }
}

/** Tulisan yang terbaca. at: letak tiap hurufnya di sepanjang kotak, 0 sampai 1. */
class Words(val spot: Spot, val text: String, val at: FloatArray, val sure: Float)

/** Membaca tulisan di foto: model pertama mencari barisnya, model kedua membacanya. */
class Reader(private val seek: Net, private val read: Net) {
  companion object { const val N = 960; const val W = 480; const val H = 48; const val T = 60
    /** Urutan huruf dari model pembaca. Nomor 0 berarti tidak ada huruf. */
    const val LETTERS = "'208-7>:],13!|;H./*54(6)su[9SYFDAPT@%\"r=q?Jl&xzetb<Lwih+IBN^_M}~ZCoEf\\UapyngQOk\$cvWRGdKXm`V#{j " }

  /** p sebaiknya bersisi panjang sekitar 1920. */
  fun find(p: Pic, progress: (Float) -> Unit = {}): List<Words> {
    val spots = ArrayList<Spot>(); val long = max(p.w, p.h)
    val views = ArrayList<FloatArray>(); views.add(floatArrayOf(p.w / 2f, p.h / 2f, long.toFloat()))
    if (long > N * 1.3f) { val nx = steps(p.w); val ny = steps(p.h); for (j in 0 until ny) for (i in 0 until nx) views.add(floatArrayOf(at(i, nx, p.w), at(j, ny, p.h), N.toFloat())) }
    // Dari dekat dulu. Baris yang terpotong tepi potongannya diganti oleh yang utuh
    views.reversed().forEachIndexed { i, v -> for (s in boxes(p, v[0], v[1], v[2])) { val same = spots.filter { it.over(s) > 0.5f }; if (same.isEmpty()) spots.add(s) else if (same.all { it.w < s.w * 0.8f }) { spots.removeAll(same.toSet()); spots.add(s) } }; progress(0.6f * (i + 1) / views.size) }
    val todo = spots.sortedByDescending { it.w * it.h }.take(90)
    return todo.mapIndexedNotNull { i, s -> progress(0.6f + 0.4f * (i + 1) / todo.size); words(p, s) }
  }
  private fun steps(size: Int) = max(1, kotlin.math.ceil((size - 160f) / (N - 160)).toInt())
  private fun at(i: Int, n: Int, size: Int) = if (n == 1) size / 2f else N / 2f + (size - N).toFloat() * i / (n - 1)

  private fun boxes(p: Pic, cx: Float, cy: Float, side: Float): List<Spot> {
    val v = FloatArray(N * N * 3); p.patch(cx, cy, side, side, 0f, N, N) { o, r, g, b -> v[o * 3] = (b / 255 - 0.485f) / 0.229f; v[o * 3 + 1] = (g / 255 - 0.456f) / 0.224f; v[o * 3 + 2] = (r / 255 - 0.406f) / 0.225f }
    val map = seek.run(v)[0]; val k = side / N; val out = ArrayList<Spot>(); val seen = BooleanArray(N * N); val queue = IntArray(N * N)
    for (start in map.indices) {
      if (seen[start] || !(map[start] > 0.3f)) continue
      var head = 0; var tail = 0; queue[tail++] = start; seen[start] = true; var sum = 0.0; var sx = 0.0; var sy = 0.0
      while (head < tail) { val o = queue[head++]; val x = o % N; val y = o / N; sum += map[o]; sx += x; sy += y
        for (n in 0 until 4) { val nx = x + (if (n == 0) 1 else if (n == 1) -1 else 0); val ny = y + (if (n == 2) 1 else if (n == 3) -1 else 0); if (nx !in 0 until N || ny !in 0 until N) continue; val q = ny * N + nx; if (!seen[q] && map[q] > 0.3f) { seen[q] = true; queue[tail++] = q } } }
      if (tail < 24 || sum / tail < 0.5) continue
      // Arah barisnya dari sebaran titiknya, lalu lebar dan tingginya di arah itu
      val mx = sx / tail; val my = sy / tail; var xx = 0.0; var yy = 0.0; var xy = 0.0
      for (i in 0 until tail) { val x = queue[i] % N - mx; val y = queue[i] / N - my; xx += x * x; yy += y * y; xy += x * y }
      var a = 0.5 * atan2(2 * xy, xx - yy); val spread = sqrt((xx - yy) * (xx - yy) + 4 * xy * xy) / (xx + yy); if (spread < 0.6 || abs(a) < 0.02) a = if (spread >= 0.6 && yy > xx) PI / 2 else 0.0
      val c = cos(a); val s = sin(a); var u0 = 1e9; var u1 = -1e9; var v0 = 1e9; var v1 = -1e9
      for (i in 0 until tail) { val x = queue[i] % N - mx; val y = queue[i] / N - my; val u = x * c + y * s; val w = -x * s + y * c; u0 = min(u0, u); u1 = max(u1, u); v0 = min(v0, w); v1 = max(v1, w) }
      val w = u1 - u0 + 1; val h = v1 - v0 + 1; val grow = tail * 1.6 / (2 * (w + h)) // peta modelnya lebih kecil dari tulisannya
      if (h < 4) continue; val um = (u0 + u1) / 2; val vm = (v0 + v1) / 2
      out.add(Spot(cx + ((mx + um * c - vm * s + 0.5).toFloat() - N / 2f) * k, cy + ((my + um * s + vm * c + 0.5).toFloat() - N / 2f) * k, (w + 2 * grow).toFloat() * k, (h + 2 * grow).toFloat() * k, a.toFloat()))
    }
    return out
  }

  private fun words(p: Pic, s: Spot): Words? {
    if (s.h > s.w * 1.5f) { val up = s.copy(w = s.h, h = s.w, angle = s.angle + (PI / 2).toFloat()); return listOfNotNull(line(p, up), line(p, up.copy(angle = up.angle + PI.toFloat()))).maxByOrNull { it.sure } }
    val a = line(p, s); if (a != null && a.sure > 0.75f) return a
    return listOfNotNull(a, line(p, s.copy(angle = s.angle + PI.toFloat()))).maxByOrNull { it.sure } // mungkin terbalik
  }
  /** Baris yang sangat panjang dibaca beberapa kali, supaya hurufnya tidak terlalu gepeng. */
  private fun line(p: Pic, s: Spot): Words? {
    val want = s.w * H / s.h; val n = kotlin.math.ceil(want / (W * 1.25f)).toInt().coerceIn(1, 6); if (n == 1) return piece(p, s)
    val part = s.w / (n - (n - 1) * 0.15f); val text = StringBuilder(); val at = ArrayList<Float>(); var sure = 0f; var count = 0
    for (i in 0 until n) { val from = i * part * 0.85f; val mid = from + part / 2 - s.w / 2; val w = piece(p, Spot(s.x + mid * cos(s.angle), s.y + mid * sin(s.angle), part, s.h, s.angle)) ?: continue
      for (k in w.text.indices) { val x = (from + w.at[k] * part) / s.w; val low = if (i == 0) 0f else (from + part * 0.075f) / s.w; val high = if (i == n - 1) 2f else (from + part * 0.925f) / s.w; if (x >= low && x < high) { text.append(w.text[k]); at.add(x) } }; sure += w.sure; count++ }
    return if (text.isEmpty()) null else Words(s, text.toString(), at.toFloatArray(), sure / count)
  }
  private fun piece(p: Pic, s: Spot): Words? {
    val w = (s.w * H / s.h).roundToInt().coerceIn(8, W); val v = FloatArray(W * H * 3)
    p.patch(s.x, s.y, s.w, s.h, s.angle, w, H) { o, r, g, b -> val q = (o / w * W + o % w) * 3; v[q] = b / 127.5f - 1; v[q + 1] = g / 127.5f - 1; v[q + 2] = r / 127.5f - 1 }
    val out = read.run(v)[0]; val classes = out.size / T; val text = StringBuilder(); val at = ArrayList<Float>(); var sum = 0f; var last = 0
    for (t in 0 until T) { var best = 0; for (c in 1 until classes) if (out[t * classes + c] > out[t * classes + best]) best = c
      if (best != 0 && best != last) { text.append(LETTERS[best - 1]); at.add(((t + 0.5f) * W / T / w).coerceIn(0f, 1f)); sum += out[t * classes + best] }; last = best }
    return if (text.isBlank()) null else Words(s, text.toString(), at.toFloatArray(), sum / text.length)
  }
}

/** Bagian tulisan yang sebaiknya ditutup sebelum dibagikan. Aturan biasa, bukan model: yang tidak cocok tetap bisa ditandai dengan jari. */
object Secret {
  class Hit(val from: Int, val to: Int, val kind: String)
  private val NUMBER = Regex("\\+?[0-9OolI](?:[ .\\-/]?[0-9OolI]){5,}")
  private val MAIL = Regex("[A-Za-z0-9._%+\\-]+ ?@ ?[A-Za-z0-9\\-]+(?:\\.[A-Za-z0-9\\-]+)*")
  private val PLATE = Regex("^\\W*([A-Z]{1,2} ?[0-9]{1,4} ?[A-Z]{1,3})\\W*$")
  private val DATE = Regex("[0-9]{1,2}[ .\\-/][0-9]{1,2}[ .\\-/](?:19|20)?[0-9]{2}")
  private val MONEY = Regex("^[0-9]{1,3}(?:[.,][0-9]{3})+$")
  private val CODE = Regex("(?i)(?:pin|sandi|password|otp|kode|token|cvv|cvc)\\W{0,4}(?:\\w+\\W{1,3})?([A-Za-z0-9]*[0-9][A-Za-z0-9]{2,})")
  private val BORN = Regex("(?i)lahir|birth|dob|ttl")
  private val HINT = Regex("(?i)rek|nik|npwp|kk\\b|sim|passport|paspor|bpjs|nomor|kartu|nim|nisn|\\bno\\b|telp|hp\\b|wa\\b")

  private fun phoneLike(v: String) = v.startsWith("08") || v.startsWith("+") || v.startsWith("628")
  fun find(text: String): List<Hit> {
    val out = ArrayList<Hit>(); fun add(from: Int, to: Int, kind: String) { if (out.none { from < it.to && to > it.from }) out.add(Hit(from, to, kind)) }
    for (m in MAIL.findAll(text)) if (m.value.length >= 6) add(m.range.first, m.range.last + 1, "Email")
    PLATE.find(text)?.groups?.get(1)?.let { add(it.range.first, it.range.last + 1, "Pelat nomor") }
    for (m in CODE.findAll(text)) m.groups[1]?.let { add(it.range.first, it.range.last + 1, "Kode") }
    if (BORN.containsMatchIn(text)) for (m in DATE.findAll(text)) add(m.range.first, m.range.last + 1, "Tanggal lahir")
    for (m in NUMBER.findAll(text)) {
      val v = m.value; val real = v.count { it.isDigit() }; val n = v.count { it.isLetterOrDigit() }; if (real < n * 0.7f) continue
      val before = text.substring(0, m.range.first).trimEnd().takeLast(4); val whole = m.range.last + 1
      if (Regex("(?i)rp\\.?$|idr$|usd$|[$]$").containsMatchIn(before) || MONEY.matches(v)) continue
      // Tanggal transaksi, juga jika jamnya ikut terbaca di belakangnya, bukan rahasia
      if (DATE.find(v)?.let { it.range.first == 0 && v.substring(it.range.last + 1).count { c -> c.isDigit() } <= 4 && (it.value.any { c -> c in "/-" }) } == true && !phoneLike(v)) continue
      val phone = phoneLike(v)
      if (n < 8 && !HINT.containsMatchIn(text.substring(0, m.range.first))) continue
      add(m.range.first, whole, if (n == 16) "NIK atau nomor kartu" else if (phone && n in 9..15) "Nomor HP" else "Nomor")
    }
    return out.sortedBy { it.from }
  }

  /** Letak yang ditutup di foto, sedikit lebih lebar dari hurufnya. */
  fun spots(w: Words): List<Pair<Spot, String>> = find(w.text).map { h ->
    val a = w.at[h.from]; val b = w.at[h.to - 1]; val step = if (h.to - h.from > 1) (b - a) / (h.to - h.from - 1) else 0.05f
    // Batasnya di tengah antara huruf ini dan tetangganya, supaya tidak ada angka yang mengintip
    val from = if (h.from == 0) -0.02f else max((w.at[h.from - 1] + a) / 2, a - step * 1.4f); val to = if (h.to == w.text.length) 1.02f else min((w.at[h.to] + b) / 2 + step * 0.3f, b + step * 1.4f)
    val mid = ((from + to) / 2 - 0.5f) * w.spot.w; val s = w.spot
    Spot(s.x + mid * cos(s.angle), s.y + mid * sin(s.angle), (to - from) * s.w, s.h * 1.4f, s.angle) to h.kind
  }
}
