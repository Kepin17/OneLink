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

/** Gerakan tangan buatan, 50 bacaan per detik: besar percepatan = gravitasi ditambah dorongan naik turun. */
private class Arm(seed: Long, val setup: Wave = Wave()) {
  private val r = Random(seed)
  private var at = 1000L
  var got = 0; private set
  private fun add(push: Double) {
    if (setup.feed(at, 0.3f, 0.2f, (9.9 + push + r.nextGaussian() * 0.15).toFloat())) got++
    at += STEP
  }
  fun still(ms: Int) = apply { repeat((ms / STEP).toInt()) { add(0.0) } }
  private fun half(ms: Int, peak: Double) { val n = maxOf(2, (ms / STEP).toInt()); for (i in 0 until n) add(peak * sin(PI * (i + 0.5) / n)) }
  /** Satu gerakan naik lalu turun: dorong ke atas, rem, lalu sebaliknya. */
  fun lift(times: Int, peak: Double = 6.0, ms: Int = 180) = apply { repeat(times) { half(ms, peak); half(ms, -peak); half(ms, -peak); half(ms, peak) } }
}

private fun hits(peak: Double = 6.0, times: Int = 2, ms: Int = 180) = Arm(1).still(800).lift(times, peak, ms).still(900).got

private fun gestures() {
  check(hits() == 1) { "dua kali naik turun" }
  check(hits(times = 1) == 0) { "sekali saja" }
  check(hits(times = 3) == 0) { "tiga kali" }
  check(hits(times = 8) == 0) { "goyangan terus" }
  check(hits(peak = 1.5) == 0) { "terlalu pelan" }
  check(Arm(2).still(800).lift(2).still(1800).lift(2).still(900).got == 2) { "setelah jeda" }
  var hit = 0
  val r = Random(7)
  for (seed in 1L..300) if (Arm(seed).still(800).lift(2, 4.5 + r.nextDouble() * 5, 150 + r.nextInt(120)).still(900).got == 1) hit++
  println("disengaja: $hit dari 300 terbaca")
  check(hit >= 285)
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
  p.at(-50.0, -20.0); p.center(); near(p.at(-50.0, -20.0), 0.5, 0.5) // arah yang sedang ditunjuk jadi tengah
  val right = Pointer(rightWrist = true) // di tangan kanan sumbu jam menuju siku
  near(right.at(180.0, 0.0), 0.5, 0.5)
  check(right.at(170.0, 0.0).first > 0.7 && right.at(180.0, -6.0).second < 0.35)
  // Kalibrasi dua titik: pojok yang ditunjuk jadi tepi layar, tengahnya di antara keduanya
  Pointer().run {
    at(20.0, 10.0); val a = mark(); at(-20.0, -10.0); val b = mark()
    check(fit(a, b)) { "kalibrasi ditolak" }
    near(at(20.0, 10.0), 0.0, 0.0); near(at(0.0, 0.0), 0.5, 0.5); near(at(-10.0, -5.0), 0.75, 0.75)
    check(!fit(b, a)) { "pojok terbalik harus ditolak" }
  }
  // Tangan diam yang gemetar sedikit: titik bergetar jauh lebih kecil daripada arah mentahnya
  Pointer().run {
    at(0.0, 0.0); val r = Random(4); var low = 1f; var high = 0f
    repeat(100) { i -> val a = q(r.nextGaussian() * 0.3, 0.0, 0.0); val x = feed(a[0], a[1], a[2], a[3]).first; if (i > 20) { low = minOf(low, x); high = maxOf(high, x) } }
    check(high - low < 0.02f) { "gemetar ${high - low}" }
  }
  // Ketukan di layar mengguncang tangan: yang ditandai arah sebelum guncangan
  Pointer().run { at(10.0, 0.0); val before = mark(); repeat(6) { val a = q(14.0, 4.0, 0.0); feed(a[0], a[1], a[2], a[3]) }; check(abs(mark().first - before.first) < 0.005) { "guncangan ikut tertandai" } }
  // Sesudah kalibrasi, menunjuk ke luar layar tidak menggeser titik tengah
  Pointer().run { at(20.0, 10.0); val a = mark(); at(-20.0, -10.0); check(fit(a, mark())); at(0.0, -60.0); near(at(0.0, 0.0), 0.5, 0.5) }
  // Arah jam terbaca mundur (tinggi terbalik): kalibrasi membetulkannya sendiri
  Pointer(rightWrist = true).run {
    at(20.0, 10.0); val a = mark(); at(-20.0, -10.0)
    check(fit(a, mark()) && !rightWrist) { "arah mundur tidak dibetulkan" }
    near(at(20.0, 10.0), 0.0, 0.0); near(at(-20.0, -10.0), 1.0, 1.0)
  }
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
