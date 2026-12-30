package com.onelink.wear

import com.onelink.watch.Words
import java.util.Locale
import com.onelink.watch.AgentBox
import com.onelink.watch.Away
import com.onelink.watch.Battery
import com.onelink.watch.Fresh
import com.onelink.watch.Path
import com.onelink.watch.WatchCrypto
import com.onelink.watch.WatchShape
import java.util.Random
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin

/**
 * Tes logika jam tanpa jam: ./gradlew :wear:cekJam
 * Gerakannya buatan komputer, bukan rekaman dari pergelangan orang. Jadi angka di sini menjaga aturannya, bukan bukti di jam asli.
 */
private const val STEP = 20L // 50 bacaan per detik, sama dengan SlideService

private class Hand(seed: Long) {
  val r = Random(seed)
  var at = 1000L
  val out = ArrayList<FloatArray>()
  val times = ArrayList<Long>()
  fun add(x: Double, y: Double, z: Double) {
    fun noise() = r.nextGaussian() * 0.12
    out.add(floatArrayOf((x + noise()).toFloat(), (y + noise()).toFloat(), (z + noise()).toFloat())); times.add(at)
    at += STEP + r.nextInt(5) - 2
  }
  fun still(ms: Long) { repeat((ms / STEP).toInt()) { add(0.0, 0.0, 0.0) } }
  /** Satu ayunan setengah gelombang sinus. off: bagian yang bocor ke sumbu lain. */
  fun swing(ms: Int, x: Double, y: Double = 0.0, z: Double = 0.0) { val n = maxOf(2, (ms / STEP).toInt()); for (i in 0 until n) sin(PI * (i + 0.5) / n).let { add(x * it, y * it, z * it) } }
  fun twist(times: Int, sign: Int, peak: Double, ms: Int = 160, gap: Long = 40, leak: Double = 0.2) = repeat(times) {
    swing(ms, sign * peak, peak * leak * r.nextGaussian(), peak * leak * r.nextGaussian()); still(gap)
    swing(ms, -sign * peak * (0.9 + 0.2 * r.nextDouble()), peak * leak * r.nextGaussian(), peak * leak * r.nextGaussian()); if (it < times - 1) still(gap)
  }
  fun read(t: Twist) = out.indices.mapNotNull { t.feed(times[it], out[it][0], out[it][1], out[it][2]) }
}

private val next = Twist.Move.NEXT
private val previous = Twist.Move.PREVIOUS
private fun one(seed: Long = 1, setup: Twist.Setup = Twist.Setup(), play: Hand.() -> Unit) = Hand(seed).run { still(800); play(); still(800); read(Twist(setup)) }

/** Tangan orang yang sedang bicara: ayunan acak ke semua arah, ada jeda, kadang memutar pergelangan sekali. */
private fun Hand.talk(minutes: Int) {
  val end = at + minutes * 60_000L
  while (at < end) when (r.nextInt(10)) {
    0, 1 -> still(200L + r.nextInt(1800))
    2 -> { val p = 4 + r.nextDouble() * 9; swing(120 + r.nextInt(120), p * sign(), p * 0.3 * r.nextGaussian(), p * 0.3 * r.nextGaussian()) } // telapak dibuka
    3 -> { val p = 4 + r.nextDouble() * 8; val s = sign(); swing(150, s * p); still(30L + r.nextInt(300)); swing(150, -s * p) } // sekali putar bolak balik
    4 -> repeat(2 + r.nextInt(6)) { val p = 3 + r.nextDouble() * 7; swing(100 + r.nextInt(150), p * 0.8 * r.nextGaussian(), p * sign(), p * 0.5 * r.nextGaussian()) } // ketukan tangan naik turun
    5 -> repeat(3 + r.nextInt(8)) { val p = 2 + r.nextDouble() * 6; swing(80 + r.nextInt(120), p * (if (it % 2 == 0) 1 else -1), p * 0.6 * r.nextGaussian(), p * 0.6 * r.nextGaussian()) } // telapak goyang "kira kira"
    6 -> { swing(500 + r.nextInt(500), 1.5 * sign(), 2.5 * sign(), 2.0 * sign()) } // menunjuk ke layar
    7 -> { swing(350, 4.0 * sign(), 3.0 * sign(), 1.0); still(1500); swing(350, 3.0 * sign(), 3.0 * sign(), 1.0) } // melihat jam
    else -> repeat(1 + r.nextInt(5)) { swing(150 + r.nextInt(350), 2.5 * r.nextGaussian(), 3.5 * r.nextGaussian(), 3.0 * r.nextGaussian()) }
  }
}
private fun Hand.sign() = if (r.nextBoolean()) 1.0 else -1.0

private fun gestures() {
  check(one { twist(2, -1, 9.0) } == listOf(next)) { "maju" }
  check(one { twist(2, 1, 9.0) } == listOf(previous)) { "mundur" }
  check(one { twist(1, -1, 10.0) }.isEmpty()) { "sekali putar" }
  check(one { twist(3, -1, 9.0) }.isEmpty()) { "tiga kali putar" }
  check(one { twist(2, -1, 2.8) }.isEmpty()) { "terlalu pelan" }
  check(one { swing(400, 1.0, 4.0, 2.0); twist(2, -1, 9.0) }.isEmpty()) { "langsung dari gerakan lain" }
  check(one { twist(2, -1, 9.0); swing(300, 0.5, 4.0, 3.0) }.isEmpty()) { "langsung disambung gerakan lain" }
  check(one { twist(2, -1, 9.0); still(500); twist(2, -1, 9.0) } == listOf(next)) { "yang kedua masih dalam jeda" }
  check(one { twist(2, -1, 9.0); still(1800); twist(2, 1, 9.0) } == listOf(next, previous)) { "setelah jeda" }
  check(one { repeat(4) { swing(150, 1.0, 9.0 * (if (it % 2 == 0) 1 else -1), 1.0) } }.isEmpty()) { "melambai, bukan memutar" }
  check(one(setup = Twist.Setup(level = 0)) { twist(2, -1, 5.2) }.isEmpty() && one(setup = Twist.Setup(level = 2)) { twist(2, -1, 5.2) } == listOf(next)) { "kepekaan" }

  // Gerakan yang disengaja harus terbaca, dengan kekuatan dan kecepatan yang berbeda beda
  val n = 600
  var hit = 0; var wrong = 0
  for (seed in 1L..n) {
    val h = Hand(seed); val s = if (seed % 2 == 0L) -1 else 1
    h.still(500 + h.r.nextInt(600).toLong()); h.twist(2, s, 7 + h.r.nextDouble() * 6, 120 + h.r.nextInt(100), 10L + h.r.nextInt(80), 0.22); h.still(700)
    val got = h.read(Twist())
    if (got == listOf(if (s < 0) next else previous)) hit++ else if (got.isNotEmpty()) wrong++
  }
  println("disengaja: $hit dari $n terbaca, $wrong salah arah")
  check(hit >= n * 0.93 && wrong == 0)

  // Bicara tanpa bermaksud mengganti slide
  for (level in 0..2) {
    var bad = 0; val hours = 5
    for (seed in 1L..(hours * 4)) bad += Hand(seed + 5000).run { talk(15); read(Twist(Twist.Setup(level = level))) }.size
    println("bicara $hours jam, kepekaan ${listOf("Rendah", "Sedang", "Tinggi")[level]}: $bad slide berganti sendiri")
    check(bad <= listOf(3, 4, 6)[level])
  }

  // Kalibrasi mengikuti arah dan kekuatan pemakainya
  val c = Calibration(); val h = Hand(9)
  repeat(3) { h.still(1500); h.twist(2, 1, 6.5) }; h.still(800)
  h.out.indices.forEach { c.feed(h.times[it], h.out[it][0], h.out[it][1], h.out[it][2]) }
  check(c.done) { c.count }
  val mine = c.result(1)
  check(mine.out == 1 && mine.strength in 5f..8f) { mine }
  check(one(setup = mine) { twist(2, 1, 6.5) } == listOf(next) && one(setup = mine) { twist(2, -1, 6.5) } == listOf(previous))
}

private fun pointer() {
  /** Lengan mengarah ke yaw dan pitch (derajat), lalu pergelangan diputar roll. */
  fun q(yaw: Double, pitch: Double, roll: Double): FloatArray {
    fun rad(d: Double) = d * PI / 360
    val (cy, sy) = cos(rad(yaw)) to sin(rad(yaw)); val (cp, sp) = cos(rad(-pitch)) to sin(rad(-pitch)); val (cr, sr) = cos(rad(roll)) to sin(rad(roll))
    return floatArrayOf((sr * cp * cy - cr * sp * sy).toFloat(), (cr * sp * cy + sr * cp * sy).toFloat(), (cr * cp * sy - sr * sp * cy).toFloat(), (cr * cp * cy + sr * sp * sy).toFloat())
  }
  fun Pointer.at(yaw: Double, pitch: Double, roll: Double = 0.0): Pair<Float, Float> { var p = 0f to 0f; repeat(40) { val a = q(yaw, pitch, roll); p = feed(a[0], a[1], a[2], a[3]) }; return p }
  fun near(p: Pair<Float, Float>, x: Double, y: Double) = check(abs(p.first - x) < 0.02 && abs(p.second - y) < 0.02) { "$p, seharusnya $x $y" }
  val p = Pointer()
  near(p.at(30.0, 5.0), 0.5, 0.5)
  near(p.at(30.0, 5.0, 60.0), 0.5, 0.5) // memutar pergelangan tidak menggeser titik
  check(p.at(20.0, 5.0).first > 0.7 && p.at(40.0, 5.0).first < 0.3) // kanan dan kiri
  check(p.at(30.0, 11.0).second < 0.35) // naik
  near(p.at(-60.0, 5.0), 1.0, 0.5) // jauh lewat tepi tertahan di tepi
  check(p.at(-50.0, 5.0).first < 0.8) // kembali sedikit langsung bergerak
  p.center(); near(p.at(-50.0, -20.0), 0.5, 0.5)
  val right = Pointer(rightWrist = true) // di tangan kanan sumbu jam menuju siku
  near(right.at(180.0, 0.0), 0.5, 0.5)
  check(right.at(170.0, 0.0).first > 0.7 && right.at(180.0, -6.0).second < 0.35)
  near(Pointer().run { at(179.0, 0.0); at(181.0, 0.0) }, 0.45, 0.5) // melewati batas 180 derajat tidak melompat
}

private fun pairing() {
  repeat(50) {
    val watch = WatchCrypto.newKeys(); val phone = WatchCrypto.newKeys()
    val w = WatchCrypto.publicBytes(watch); val p = WatchCrypto.publicBytes(phone)
    val a = WatchCrypto.match(watch, p, w, p)!!; val b = WatchCrypto.match(phone, w, w, p)!!
    check(a.code == b.code && a.token == b.token && a.code.length == 6 && a.token.length == 64)
    val other = WatchCrypto.newKeys()
    check(WatchCrypto.match(other, p, WatchCrypto.publicBytes(other), p)!!.token != a.token)
    val sealed = WatchCrypto.seal(a.token, "halo".toByteArray(), Path.WATCH_TO_PHONE)
    check(String(WatchCrypto.open(b.token, sealed, Path.WATCH_TO_PHONE)!!) == "halo")
    check(WatchCrypto.open(b.token, sealed, Path.PHONE_TO_WATCH) == null) // dipantulkan
    check(WatchCrypto.open("lain", sealed, Path.WATCH_TO_PHONE) == null)
    check(WatchCrypto.open(b.token, sealed.also { it[20] = (it[20] + 1).toByte() }, Path.WATCH_TO_PHONE) == null)
    check(WatchCrypto.open(b.token, ByteArray(5), Path.WATCH_TO_PHONE) == null)
    check(WatchCrypto.proof(a.token, "jam") != WatchCrypto.proof(a.token, "hp"))
  }
  val k = WatchCrypto.newKeys(); val good = WatchCrypto.publicBytes(k)
  check(WatchCrypto.match(k, ByteArray(65).also { it[0] = 4; it[64] = 1 }, good, good) == null) { "titik di luar kurva" }
  check(WatchCrypto.match(k, ByteArray(10), good, good) == null)

  val f = Fresh(); val t = 1_000_000L
  check(f.accept(t) && !f.accept(t) && f.accept(t + 5) && f.accept(t + 3) && !f.accept(t - Fresh.WINDOW_MS) && !f.accept(0))
  check(Fresh.next(50) < Fresh.next(50))
}

private fun rules() {
  fun shape(name: String, maker: String, stems: Int, crown: Boolean, round: Boolean = true) = WatchShape.of(round, name, name, maker, stems, crown)
  check(shape("Galaxy Watch Ultra", "samsung", 0, true) == "tangguh" && shape("SM-L705F", "samsung", 0, true) == "tangguh")
  check(shape("Galaxy Watch7", "samsung", 0, true) == "dua" && shape("Pixel Watch 4", "Google", 0, true) == "crown")
  check(shape("Xiaomi Watch 2 Pro", "Xiaomi", 2, true) == "tiga" && shape("Xiaomi Watch 2", "Xiaomi", 1, false) == "dua")
  check(shape("OPPO Watch", "OPPO", 1, false, round = false) == "kotak" && shape("Merek baru", "?", 0, false) == "dua")

  val now = 100 * Away.NEWS_MS
  fun quiet(on: Boolean = true, until: Long = 0, near: Boolean = false, last: Away.Last? = null) = Away.quiet(on, now, until, near, last)
  check(quiet() == null && quiet(on = false) == "mati" && quiet(until = now + 1) == "didiamkan" && quiet(until = now) == null)
  check(quiet(last = Away.Last(now - 1000, charging = true, laptop = false)) == "dicas")
  check(quiet(last = Away.Last(now - Away.NEWS_MS - 1, charging = true, laptop = true), near = true) == null) { "kabar lama tidak dipakai" }
  val desk = Away.Last(now - 1000, charging = false, laptop = true)
  check(quiet(last = desk) == null && quiet(last = desk, near = true) == "dekat laptop")
  val h = 3_600_000L; val wib = (7 * h).toInt() // 30 Des 2026 13.00 WIB menjadi 31 Des 06.00 WIB
  check(Away.tomorrow(20 * 86_400_000L + 6 * h, wib) == 21 * 86_400_000L - h)
  check(Away.tomorrow(20 * 86_400_000L - 5 * h, wib) == 20 * 86_400_000L - h) { "lewat tengah malam: pagi ini juga" }

  check(Battery.valid(Battery.Level(72, now - 1000), now, Battery.LAPTOP_MS) && !Battery.valid(Battery.Level(72, now - Battery.LAPTOP_MS), now, Battery.LAPTOP_MS))
  check(!Battery.valid(null, now, 1) && !Battery.valid(Battery.Level(-1, now), now, 1000))
}

private fun agent() {
  fun ask(id: String) = AgentBox.Ask(id, "c", "Obrolan", "command", "npm run build", true, 1)
  val box = AgentBox()
  check(box.add(ask("a")) && !box.add(ask("a")) && box.add(ask("b")))
  // Dijawab di laptop: hilang, dan ketukan yang terlambat tidak mengenai permintaan b
  check(box.close("a")!!.by == "laptop" && box.close("a") == null)
  check(!box.begin("a", "jam") && box.find("b") != null)
  // Dijawab dari jam: ketukan kedua ditolak, dan kabar laptop yang datang duluan tetap menyebut jam
  check(box.begin("b", "jam") && !box.begin("b", "jam"))
  check(box.close("b")!!.by == "jam" && box.all().isEmpty())
  // Gagal terkirim: masih terbuka dan bisa dicoba lagi
  box.add(ask("c")); check(box.begin("c", "HP")); box.failed("c"); check(box.begin("c", "jam"))
  // Tersambung lagi setelah terputus: yang sudah dijawab hilang, yang baru muncul
  box.add(ask("d"))
  check(box.sync(listOf(ask("d"), ask("e"))).map { it.id } == listOf("c") && box.all().map { it.id } == listOf("d", "e"))
  check(!box.begin("c", "jam"))
  repeat(50) { box.add(ask("x$it")) }; check(box.all().size == AgentBox.MAX)
}

/** Bahasa jam: Indonesia atau Inggris, dan setiap terjemahan punya isian yang sama banyaknya. */
private fun words() {
  val was = Locale.getDefault()
  for (id in listOf("in-ID", "id")) { Locale.setDefault(Locale.forLanguageTag(id)); check(Words.tr("%s dari 3", 2) == "2 dari 3" && Words.tr("Cocok") == "Cocok") }
  for (en in listOf("en-US", "ja-JP")) { Locale.setDefault(Locale.forLanguageTag(en)); check(Words.tr("%s dari 3", 2) == "2 of 3" && Words.tr("Cocok") == "Match" && Words.tr("HP Budi 100%") == "HP Budi 100%") }
  Locale.setDefault(was)
  for ((id, en) in Words.english) check(en.isNotBlank() && id.split("%s").size == en.split("%s").size) { id }
}

fun main() {
  gestures(); println("gerakan: lulus")
  pointer(); println("laser: lulus")
  pairing(); println("pencocokan dan amplop: lulus")
  rules(); println("HP tertinggal, baterai, bentuk jam: lulus")
  agent(); println("Agent: lulus")
  words(); println("bahasa: lulus")
}
