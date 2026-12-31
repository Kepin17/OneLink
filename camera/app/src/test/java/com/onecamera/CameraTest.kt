package com.onecamera

import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.random.Random
import kotlin.system.exitProcess

// Tes tanpa HP dan tanpa JUnit: ./gradlew :app:cekKamera
private var failed = 0
private fun check(what: String, ok: Boolean) { println("${if (ok) "lulus" else "GAGAL"}  $what"); if (!ok) failed++ }

private const val W = 768; private const val H = 576

/** Pemandangan buatan: ruang gelap, jendela terang, dan pola halus. ball: benda merah yang berpindah. */
private fun scene(x: Double, y: Double, ball: Double?): DoubleArray {
  val window = x > 470 && y < 260
  var v = if (window) 1.1 + 0.9 * (1 - y / 260) + 0.25 * sin(x / 9) else 0.05 + 0.12 * (y / H) + 0.05 * sin(x / 5.0) * cos(y / 7.0) * (if (x < 380) 1 else 0) + 0.03 * sin(x / 31 + y / 47)
  v = v.coerceAtLeast(0.004)
  if (ball != null && hypot(x - ball, y - 540) < 24) return doubleArrayOf(0.30, 0.03, 0.03)
  return if (window) doubleArrayOf(v * 0.8, v * 0.95, v * 1.1) else doubleArrayOf(v * 1.05, v, v * 0.85)
}

private fun shoot(ev: Float, dx: Int, dy: Int, ball: Double?, noise: Double, seed: Int): Frame {
  val r = Random(seed); val rgb = DoubleArray(3); val y = ByteArray(W * H); val vu = ByteArray(W * H / 2); val cr = DoubleArray(W * H / 4); val cb = DoubleArray(W * H / 4)
  fun gauss() = (r.nextDouble() + r.nextDouble() + r.nextDouble() + r.nextDouble() - 2) * 1.73
  for (j in 0 until H) for (i in 0 until W) {
    val c = scene((i - dx).toDouble(), (j - dy).toDouble(), ball); for (k in 0..2) { val v = c[k] * 2.0.pow(ev.toDouble()); rgb[k] = (v + gauss() * kotlin.math.sqrt(v * noise + noise * noise)).coerceIn(0.0, 1.0).pow(1 / 2.2) * 255 }
    val l = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]; y[j * W + i] = l.roundToInt().coerceIn(0, 255).toByte()
    val q = j / 2 * (W / 2) + i / 2; cr[q] += (rgb[0] - l) * 0.713 / 4; cb[q] += (rgb[2] - l) * 0.564 / 4
  }
  for (q in cr.indices) { vu[q * 2] = (cr[q] + 128).roundToInt().coerceIn(0, 255).toByte(); vu[q * 2 + 1] = (cb[q] + 128).roundToInt().coerceIn(0, 255).toByte() }
  return Frame(W, H, y, vu, ev)
}

private fun ByteArray.u(i: Int) = this[i].toInt() and 255
/** Derau dibanding pola aslinya, dalam persen. Dihitung per petak dan tidak terpengaruh terang atau kontras, jadi foto yang diangkat terangnya tetap bisa dibandingkan. */
private fun rough(a: ByteArray, clean: ByteArray, x: IntRange, y: IntRange): Double {
  var sum = 0.0; var c = 0
  for (y0 in y step 16) for (x0 in x step 16) {
    var sa = 0.0; var sb = 0.0; var aa = 0.0; var bb = 0.0; var ab = 0.0; val n = 256.0
    for (j in y0 until y0 + 16) for (i in x0 until x0 + 16) { val u = a.u(j * W + i).toDouble(); val v = clean.u(j * W + i).toDouble(); sa += u; sb += v; aa += u * u; bb += v * v; ab += u * v }
    val r = ((ab - sa * sb / n) / kotlin.math.sqrt((aa - sa * sa / n) * (bb - sb * sb / n))).coerceIn(0.05, 0.99999)
    sum += kotlin.math.sqrt(1 - r * r) / r; c++
  }
  return sum / c * 100
}

fun main() {
  // ---------- ISO dan rana ----------
  val iso = 50..3200; val time = 60_000L..500_000_000L
  val day = Bracket.photo(50.0 * 1e9 / 500, iso, time); val total = { s: Shot -> s.iso.toDouble() * s.timeNs * s.boost / 100 }
  check("lima jepretan, dari gelap ke terang", day.size == 5 && day.zipWithNext().all { (a, b) -> total(b) > total(a) * 1.8 })
  check("siang: ISO paling rendah dan rana singkat", day.all { it.iso <= 60 && it.timeNs <= 1e9 / 60 })
  val dim = Bracket.photo(1600.0 * 1e9 / 30, iso, time)
  check("ruang gelap: rana tidak lebih lama dari 1/12 detik", dim.all { it.timeNs <= 83_400_000 } && dim.all { it.iso in iso })
  check("jepretan tengah sama terang dengan ukuran HP", abs(total(dim[2]) / (1600.0 * 1e9 / 30) - 1) < 0.03)
  val night = Bracket.night(3200.0 * 1e9 / 15, iso, time); check("malam: ${Bracket.NIGHT} jepretan yang sama", night.size == Bracket.NIGHT && night.distinct().size == 1 && night[0].timeNs <= 200_000_000)
  check("penguat dipakai saat ISO sensor habis", Bracket.shot(800.0 * 1e9 / 12, 2f, 50..800, time, 83_000_000, 400).let { it.boost > 100 && it.iso == 800 })

  // ---------- Arah ----------
  check("titik ketuk ke sensor, kamera belakang", Turn.toSensor(0.2f, 0.3f, 90, false).let { abs(it.first - 0.3f) < 1e-5 && abs(it.second - 0.8f) < 1e-5 })
  check("titik ketuk ke sensor, kamera depan", Turn.toSensor(0.2f, 0.3f, 270, true).let { abs(it.first - 0.7f) < 1e-5 && abs(it.second - 0.8f) < 1e-5 })
  check("foto tegak di semua pegangan", listOf(0 to 90, 90 to 180, 180 to 270, 270 to 0).all { (h, w) -> Turn.upright(90, h, false) == w } && Turn.upright(270, 90, true) == 180)
  val my = ByteArray(16) { it.toByte() }; val mv = ByteArray(8) { it.toByte() }
  Turn.mirror(4, 4, my, mv, 0); check("cermin, foto tegak: kolom ditukar, pasangan warna tetap utuh", my.take(4) == listOf<Byte>(3, 2, 1, 0) && mv.take(4) == listOf<Byte>(2, 3, 0, 1))
  Turn.mirror(4, 4, my, mv, 0); Turn.mirror(4, 4, my, mv, 90); check("cermin, foto miring: baris ditukar", my.take(4) == listOf<Byte>(12, 13, 14, 15) && mv.take(4) == listOf<Byte>(4, 5, 6, 7))

  // ---------- Nilai di penggaris ----------
  check("rana dari 1/8000 sampai 1/2 detik", Values.time(100_000L..500_000_000L).let { it.first() == 8000 && it.last() == 2 })
  check("fokus tidak lebih dekat dari kemampuan lensa", Values.far(10f).last() == 10 && Values.far(3f).last() == 50)
  check("tulisan terang", Values.evLabel(-0.5f) == "-0,5" && Values.evLabel(1f) == "+1" && Values.evLabel(0f) == "0")
  check("tulisan rana", Values.exposure(16_666_667) == "1/60 dtk" && Values.exposure(500_000_000) == "0,5 dtk")
  check("catatan foto terbaca lagi", Note.read(Note(4, 5, 1830).toString())!!.let { it.used == 4 && it.total == 5 && it.millis == 1830L } && Note.read("lain") == null)

  check("catatan Potret dan capnya terbaca lagi", Note.read(Note(5, 5, 900, 60, listOf("31 Des 2026, 12.34", "Solo, Jawa Tengah")).toString())!!.let { it.blur == 60 && it.lines == listOf("31 Des 2026, 12.34", "Solo, Jawa Tengah") })

  // ---------- Bagikan aman: yang ditutup dan yang dibiarkan ----------
  fun kinds(s: String) = Secret.find(s).map { s.substring(it.from, it.to) to it.kind }
  check("NIK ditutup tanpa tulisan di depannya", kinds("NIK : 3372014507990001") == listOf("3372014507990001" to "NIK atau nomor kartu"))
  check("nomor HP, juga yang bertanda hubung", kinds("WA 0812-3456-7890") == listOf("0812-3456-7890" to "Nomor HP") && kinds("+62 812 3456 789").single().second == "Nomor HP")
  check("rekening dan nomor pendek yang ada petunjuknya", kinds("No. Rek 0123456789").single().second == "Nomor" && kinds("rek 1234567").size == 1)
  check("PIN dan email", kinds("PIN: 482913") == listOf("482913" to "Kode") && kinds("contoh.surat@contoh.id").single().second == "Email")
  check("pelat nomor dan tanggal lahir", kinds("AD 1234 XY").single().second == "Pelat nomor" && kinds("Tgl Lahir : 05-07-1999") == listOf("05-07-1999" to "Tanggal lahir"))
  check("harga, tanggal transaksi, dan tulisan biasa dibiarkan", listOf("Total Rp 1.250.000", "1.250.000", "12/03/2026 14:22", "12/03/2026", "Alamat : JL. MELATI NO. 12", "RT/RW : 001/002", "Berlaku Hingga : SEUMUR HIDUP").all { kinds(it).isEmpty() })

  // ---------- Cahaya panjang ----------
  // Titik lampu berjalan di latar gelap yang berderau: jadi garis, latarnya jadi bersih
  val road = Trail(64, 48, false); val water = Trail(64, 48, true); val dice = java.util.Random(4)
  for (i in 0 until 60) { val y = ByteArray(64 * 48) { (30 + dice.nextGaussian() * 6).toInt().coerceIn(0, 255).toByte() }; val c = ByteArray(64 * 24) { 128.toByte() }; for (r in 20..23) { y[r * 64 + i] = 230.toByte(); y[r * 64 + i + 1] = 230.toByte() }; for (r in 10..11) for (x in listOf(i, i + 1)) c[r * 64 + (x and 1.inv())] = 200.toByte(); road.add(y, c); water.add(y, c) }
  val line = road.result(); val calm = water.result()
  check("lampu yang lewat jadi garis yang tersambung", (2..58).all { line.y.u(21 * 64 + it) > 200 } && line.vu.u(10 * 64 + 30) > 180)
  check("latarnya tidak ikut terang (${line.y.u(5 * 64 + 9)})", (0 until 64).all { line.y.u(5 * 64 + it) in 27..33 })
  check("air halus: semuanya dirata-rata", (2..58).all { calm.y.u(21 * 64 + it) < 50 })

  // ---------- Kunci tegak ----------
  // HP diputar satu putaran penuh sambil goyang dan menunduk. Arah tiap titik video dihitung lagi lewat kameranya sendiri
  fun mul(a: FloatArray, b: FloatArray) = floatArrayOf(a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2])
  fun about(x: Float, y: Float, z: Float, deg: Double): FloatArray { val h = Math.toRadians(deg / 2); val k = Math.sin(h).toFloat(); return floatArrayOf(x * k, y * k, z * k, Math.cos(h).toFloat()) }
  fun spin(q: FloatArray, v: FloatArray): FloatArray { val r = mul(mul(q, floatArrayOf(v[0], v[1], v[2], 0f)), floatArrayOf(-q[0], -q[1], -q[2], q[3])); return floatArrayOf(r[0], r[1], r[2]) }
  val lv = Level(2208, 2944); lv.focal = 2150f; val shake = java.util.Random(9); var tilt = 0.0; var out = 0.0; var jump = 0.0; var raw = 0.0; var pc: FloatArray? = null; var pr: FloatArray? = null
  for (i in 0 until 600) {
    val t = 1_000_000_000L + i * 5_000_000L; val roll = if (i < 100) 0.0 else (i - 100) * 0.9
    // Berdiri menghadap utara (layar tegak), lalu menunduk 20 derajat, lalu diputar di bidang layarnya
    val q = mul(mul(about(1f, 0f, 0f, 90.0 - 20 + shake.nextGaussian() * 0.25), about(0f, 1f, 0f, shake.nextGaussian() * 0.25)), about(0f, 0f, 1f, roll))
    lv.feel(t, q[0], q[1], q[2], q[3]); if (i % 6 != 0 || i < 12) continue; lv.aim(t)
    fun world(x: Float, y: Float): FloatArray { val s = lv.seen(x, y)!!; out = maxOf(out, abs(s[0]) - 1104.0, abs(s[1]) - 1472.0); val v = floatArrayOf(s[0], s[1], -lv.focal); val l = Math.sqrt(v.sumOf { (it * it).toDouble() }).toFloat(); return spin(q, FloatArray(3) { v[it] / l }) }
    val c = world(0f, 0f); val u = world(0f, 300f); val r = world(300f, 0f); val k = world(-300f, 0f); for (a in listOf(-1, 1)) for (b in listOf(-1, 1)) world(a * lv.short / 2, b * lv.long / 2)
    tilt = maxOf(tilt, abs(Math.toDegrees(Math.atan2((r[2] - k[2]).toDouble(), Math.hypot((r[0] - k[0]).toDouble(), (r[1] - k[1]).toDouble()))))); if (u[2] <= c[2]) tilt = 180.0
    val ahead = spin(q, floatArrayOf(0f, 0f, -1f))
    fun step(a: FloatArray, b: FloatArray?) = if (b == null) 0.0 else Math.toDegrees(Math.sqrt((0..2).sumOf { ((a[it] - b[it]) * (a[it] - b[it])).toDouble() }))
    if (i > 60) { jump += step(c, pc); raw += step(ahead, pr) }; pc = c; pr = ahead
  }
  check("kunci tegak: diputar 450 derajat, miringnya paling besar ${"%.2f".format(tilt)} derajat", tilt < 0.2)
  check("sudut videonya selalu ada gambarnya", out <= 1.0)
  check("goyangan tangan teredam (${"%.0f".format(raw)} ke ${"%.0f".format(jump)})", jump < raw * 0.35)
  check("bentuk videonya tepat 9:16", abs(lv.long / lv.short - 16f / 9) < 1e-3 && lv.touch(0.5f, 0.5f).let { abs(it.first - 0.5f) < 0.1f })
  for (i in 0 until 200) { val q = about(1f, 0f, 0f, i * 0.4); lv.feel(9_000_000_000L + i * 5_000_000L, q[0], q[1], q[2], q[3]); lv.aim(9_000_000_000L + i * 5_000_000L) }
  check("HP menghadap lurus ke bawah tidak merusak hitungannya", lv.m.all { !it.isNaN() } && lv.seen(0f, 0f) != null)

  // ---------- Gambar tegak untuk pengenal ----------
  val py = ByteArray(8 * 4) { (it % 8 * 10 + it / 8 * 100 % 156).toByte() }; val pv = ByteArray(8 * 2) { 128.toByte() }
  check("gambar kecil ikut tegak", Turn.small(8, 4, py, pv, 90, 4).let { it.w == 2 && it.h == 4 } && Turn.small(8, 4, py, pv, 0, 4).let { it.w == 4 && it.h == 2 } && (Turn.small(8, 4, ByteArray(32) { if (it % 8 < 2 && it / 8 < 2) 200.toByte() else 0 }, pv, 90, 4).px[1] and 255) == 200)

  // ---------- Penggabung ----------
  val merge = Merge(4); val clean = shoot(0f, 0, 0, 300.0, 1e-9, 1)
  val moves = listOf(9 to -6, -7 to 4, 0 to 0, 12 to 8, -10 to -9)
  val five = Bracket.PHOTO.mapIndexed { i, ev -> shoot(ev, moves[i].first, moves[i].second, 300.0, 0.003, 10 + i) }
  val m = merge.merge(five); val one = five[2]
  val room = rough(m.y, clean.y, 24..360, 300..500) ; val before = rough(one.y, clean.y, 24..360, 300..500)
  check("derau ruang turun, polanya tetap tajam (${"%.0f%%".format(before)} ke ${"%.0f%%".format(room)})", room < before * 0.9)
  fun spread(b: ByteArray): Double { val v = (480..750).map { x -> (40..200).sumOf { y -> b.u(y * W + x) } / 161.0 }; return v.maxOrNull()!! - v.minOrNull()!! }
  check("isi jendela kembali terlihat (${"%.1f".format(spread(one.y))} ke ${"%.1f".format(spread(m.y))})", spread(m.y) > spread(one.y) + 6)
  check("semua jepretan ikut", m.used == 5)

  // Bola merah berpindah di tiap jepretan: hasilnya harus satu bola, di tempat acuannya
  val balls = listOf(180.0, 240.0, 300.0, 360.0, 420.0)
  val moving = merge.merge(Bracket.PHOTO.mapIndexed { i, ev -> shoot(ev, moves[i].first, moves[i].second, balls[i], 0.002, 30 + i) })
  fun red(x: Int) = (535..545).sumOf { y -> moving.vu.u((y / 2 * (W / 2) + x / 2) * 2) } / 11 - 128
  check("benda bergerak tidak berbayang (${balls.joinToString { "${red(it.toInt())}" }})", red(300) > 40 && listOf(180, 240, 360, 420).all { red(it) < 14 })

  val dark = List(8) { i -> shoot(0f, (i * 7 % 11) - 5, (i * 5 % 9) - 4, 300.0, 0.02, 50 + i).let { f -> Frame(f.w, f.h, f.y, f.vu, 0f) } }
  val n = merge.merge(dark, night = true); val ref = dark[n.base]; val still = shoot(0f, (n.base * 7 % 11) - 5, (n.base * 5 % 9) - 4, 300.0, 1e-9, 1)
  val a = rough(ref.y, still.y, 24..360, 300..500); val b = rough(n.y, still.y, 24..360, 300..500)
  check("malam: derau turun jauh (${"%.0f%%".format(a)} ke ${"%.0f%%".format(b)})", b < a * 0.6)
  // Satu jepretan tajam di antara yang kabur: itu yang jadi acuannya
  fun smear(f: Frame, r: Int) = Frame(f.w, f.h, ByteArray(f.y.size) { o -> val x = o % W; var s = 0; for (d in -r..r) s += f.y.u(o - x + (x + d).coerceIn(0, W - 1)); (s / (2 * r + 1)).toByte() }, f.vu, 0f)
  check("acuan malam dipilih yang paling tajam", merge.merge(List(5) { i -> shoot(0f, i, -i, 300.0, 0.01, 70 + i).let { if (i == 3) it else smear(it, 3) } }, night = true).base == 3)
  check("satu foto disimpan apa adanya", merge.merge(listOf(one)).let { it.y.contentEquals(one.y) && it.used == 1 })
  merge.close()

  // ---------- Potret ----------
  // Latar terang yang lebar di kiri lalu subjek yang penuh di kanan: di 0.6 pembaginya jadi nol dan app berhenti
  val pw = 1000; val ph = 700; val cut = Cut(FloatArray(Cut.N * Cut.N) { i -> ((i % Cut.N) / Cut.N.toFloat() * 6 - 2.5f).coerceIn(0f, 1f) }); val portrait = Portrait(4); var broken = 0; var moved = 0
  for (k in listOf(2, 5, 12, 30, 60, 100)) {
    val px = IntArray(pw * ph) { i -> val x = i % pw; val v = if (x < 450) 250 - (i * 31 % 6) else (i * 7919L % 256).toInt(); (255 shl 24) or (v shl 16) or (v shl 8) or v }; val before2 = px.clone()
    runCatching { portrait.render(object : Sheet { override val w = pw; override val h = ph; override fun read(y: Int, rows: Int, into: IntArray) { System.arraycopy(px, y * pw, into, 0, rows * pw) }; override fun write(y: Int, rows: Int, from: IntArray) { System.arraycopy(from, 0, px, y * pw, rows * pw) } }, cut, k / 100f) }.onFailure { broken++ }
    for (y in 0 until ph step 50) for (x in 750 until pw step 7) if (px[y * pw + x] != before2[y * pw + x]) moved++
  }
  portrait.close(); check("buram tidak pernah gagal, dari 2% sampai 100%", broken == 0); check("subjeknya tetap persis sama", moved == 0)
  check("batas potret dari versi lama tetap terbaca", Cut.of(ByteArray(256 * 256) { if (it % 256 < 128) 0 else 255.toByte() })!!.let { abs(it.share - 0.5f) < 0.01f } && Cut.of(ByteArray(7)) == null)

  println(if (failed == 0) "Semua tes lulus" else "$failed tes gagal"); exitProcess(if (failed == 0) 0 else 1)
}
