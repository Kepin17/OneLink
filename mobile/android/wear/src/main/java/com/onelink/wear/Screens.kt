package com.onelink.wear

import android.app.KeyguardManager
import android.graphics.Bitmap
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.SystemClock
import android.text.format.DateFormat
import android.view.HapticFeedbackConstants
import com.onelink.watch.Away
import com.onelink.watch.Words.tr
import org.json.JSONObject
import java.util.Date
import java.util.TimeZone

/** Satu layar jam. draw() menggambar semuanya dari keadaan di Phone dan SlideService, jadi tidak ada salinan yang bisa basi. */
abstract class Screen(protected val host: WatchActivity) {
  protected val memory = Memory(host)
  /** Gambar ulang tiap sekian milidetik; 0 berarti hanya saat ada perubahan. */
  open val every = 0L
  /** Layar tidak padam selama terbuka. */
  open val awake = false
  open fun start() {}
  open fun stop() {}
  /** Ada kabar baru dari HP. */
  open fun changed() {}
  abstract fun draw(p: Pen)
  open fun rotary(turn: Float) = false
  open fun side(button: Int) = false

  protected val now get() = SystemClock.elapsedRealtime()
  protected fun send(type: String, fill: JSONObject.() -> Unit = {}) = Phone.send(host, Phone.say(type).apply(fill))
  protected fun click() = host.window.decorView.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
}

object Screens {
  fun make(host: WatchActivity, name: String, id: String): Screen = when (name) {
    "camera" -> CameraScreen(host)
    "slides" -> SlideScreen(host)
    "level" -> LevelScreen(host)
    "laptop" -> LaptopScreen(host)
    "ring" -> RingScreen(host)
    "agent" -> AgentScreen(host, id)
    "away" -> AwayScreen(host)
    "devices" -> DevicesScreen(host)
    else -> HomeScreen(host)
  }

  fun time(seconds: Long) = "%02d:%02d".format(seconds / 60, seconds % 60)
}

private const val ACCENT = Look.ACCENT

/** Beranda, atau pencocokan jika jam belum tersambung ke HP. */
class HomeScreen(host: WatchActivity) : Screen(host) {
  private var greeted = false
  override val every get() = if (memory.token == null) 1000L else 0L
  override val awake get() = false

  override fun start() { if (memory.token != null) { Phone.hello(host); greeted = true; host.askNotifications() } }
  override fun changed() {
    host.keepOn(Phone.code != null)
    if (memory.token != null && !greeted) { greeted = true; host.askNotifications() }
  }

  override fun draw(p: Pen) {
    if (memory.token == null) { if (Phone.code != null && now < Phone.codeUntil) code(p) else connect(p); return }
    if (memory.paused) return paused(p)
    val ask = Phone.agent.all().lastOrNull()
    if (p.round) {
      p.clock()
      if (ask != null) p.pill(240f, 82f, 264f, 50f, "Agent menunggu", Look.WASH, Look.LINK, "spark", 22f) { host.go("agent", ask.id) }
      else { p.status(92f, state(), if (Phone.linked) Look.GOOD else Look.CAUTION, more = true); p.tap(110f, 54f, 260f, 56f, tr("Perangkat, %s", tr(state()))) { host.go("devices") } }
      for ((i, t) in items.withIndex()) {
        val x = if (i % 2 == 0) 164f else 316f; val y = if (i < 2) 172f else 326f
        p.button(x, y, 54f, t.icon, t.name, if (i < 2) ACCENT else Look.CARD, if (i < 2) Pen.WHITE else Look.TEXT, 52f) { host.go(t.screen) }
        p.text(t.name, x, y + 82, 23f, weight = 600)
      }
      return
    }
    // Jam kotak: jam di pojok, dan susunan kartu
    p.text("Olyzano Link", 50f, 48f, 26f, weight = 600, align = android.graphics.Paint.Align.LEFT)
    p.text(DateFormat.getTimeFormat(host).format(Date()), 430f, 48f, 26f, Look.MUTED, 600, 160f, android.graphics.Paint.Align.RIGHT)
    if (ask != null) p.pill(240f, 90f, 300f, 48f, "Agent menunggu", Look.WASH, Look.LINK, "spark", 22f) { host.go("agent", ask.id) }
    else { p.status(98f, state(), if (Phone.linked) Look.GOOD else Look.CAUTION, more = true); p.tap(60f, 62f, 360f, 52f, tr("Perangkat, %s", tr(state()))) { host.go("devices") } }
    for ((i, t) in items.withIndex()) {
      val x = if (i % 2 == 0) 40f else 246f; val y = if (i < 2) 124f else 304f
      p.box(x, y, 194f, 168f, 34f, Look.CARD)
      p.circle(x + 97, y + 66, 44f, if (i < 2) ACCENT else Look.WASH)
      p.icon(t.icon, x + 97, y + 66, 44f, if (i < 2) Pen.WHITE else Look.LINK)
      p.text(t.name, x + 97, y + 144, 24f, weight = 600)
      p.tap(x, y, 194f, 168f, t.name) { host.go(t.screen) }
    }
  }

  private class Item(val icon: String, val name: String, val screen: String)
  private val items = listOf(Item("camera", "Kamera", "camera"), Item("play", "Presentasi", "slides"), Item("monitor", "Laptop", "laptop"), Item("phone", "Cari HP", "ring"))
  private fun state() = if (Phone.linked) "HP tersambung" else "HP tidak terjangkau"

  private fun paused(p: Pen) {
    p.clock(); p.ring(Pen.GREY, width = 4f)
    p.circle(240f, 150f, 54f, Look.CARD); p.icon("phone", 240f, 150f, 56f, Look.MUTED)
    p.text("HP diputuskan", 240f, 254f, 30f, weight = 600)
    p.text("Pencocokannya tetap tersimpan", 240f, 290f, 22f, Look.MUTED)
    p.pill(240f, 354f, 226f, 66f, "Sambungkan", ACCENT, Pen.WHITE) { Phone.resumePhone(host) }
    p.text("Perangkat", 240f, 424f, 22f, Look.LINK, 600); p.tap(170f, 394f, 140f, 48f, "Perangkat") { host.go("devices") }
  }

  private fun connect(p: Pen) {
    p.clock()
    p.frame(136f, 104f, 62f, 116f, 16f, Look.OBJECT, 5f)
    for (x in listOf(212f, 226f, 240f, 254f, 268f)) p.circle(x, 162f, 3.5f, Look.OBJECT)
    // Gambar jam umum, buatan sendiri
    p.box(304f, 88f, 48f, 44f, 9f, Look.CARD); p.box(304f, 192f, 48f, 44f, 9f, Look.CARD)
    if (p.round) { p.circle(328f, 162f, 43f, Look.CARD); p.hoop(328f, 162f, 43f, Look.OBJECT, 4f) }
    else { p.box(288f, 118f, 80f, 88f, 22f, Look.CARD); p.frame(288f, 118f, 80f, 88f, 22f, Look.OBJECT, 4f) }
    p.box(309f, 152f, 22f, 6f, 3f, ACCENT); p.box(309f, 166f, 40f, 6f, 3f, Look.OBJECT)
    p.text("Hubungkan ke HP", 240f, 288f, 29f, weight = 600)
    val problem = Phone.problem
    if (problem == null) p.text("Buka Olyzano Link di HP dulu", 240f, 324f, 23f, Look.MUTED)
    else tr(problem).split(". ", limit = 2).forEachIndexed { i, line -> p.text(line, 240f, 318f + i * 26, 20f, Look.CAUTION, max = 380f - i * 20) }
    p.pill(240f, 392f, 190f, 62f, "Mulai", ACCENT, Pen.WHITE) { Phone.startPairing(host) }
  }

  private fun code(p: Pen) {
    val left = ((Phone.codeUntil - now) / 1000).coerceAtLeast(0)
    val code = Phone.code ?: return
    p.clock(); p.ring(Look.CARD); p.ring(ACCENT, left / 90f)
    p.text("Sama dengan di HP?", 240f, 112f, 28f, weight = 600)
    p.text(code.take(3), 158f, 226f, 84f, weight = 600); p.text(code.drop(3), 324f, 226f, 84f, weight = 600)
    p.text(tr("Berlaku %s", "${left / 60}:${"%02d".format(left % 60)}"), 240f, 276f, 23f, Look.MUTED)
    if (Phone.waiting) return p.text("Tekan Cocok di HP juga", 240f, 364f, 25f, weight = 600)
    p.button(172f, 356f, 52f, "close", "Tidak cocok") { Phone.answer(host, false) }
    p.button(308f, 356f, 52f, "check", "Cocok", ACCENT, Pen.WHITE) { Phone.answer(host, true) }
  }
}

/** Remote kamera HP: foto, video, balik kamera, dan delay 0 sampai 30 detik. */
class CameraScreen(host: WatchActivity) : Screen(host) {
  private var picking = false
  private var pick = memory.delay.toFloat()
  private var openedAt = 0L
  override val every get() = 500L
  override val awake = true

  private var zoomTo = 0.0 // zoom yang diminta lewat bezel, belum tentu sudah dijawab HP
  private var zoomAt = 0L

  override fun start() { openedAt = now; Phone.dropFrame(); send("cam") { put("do", "open").put("video", memory.video).put("delay", memory.delay) } }
  override fun stop() { if (host.isFinishing) send("cam") { put("do", "close") } }

  override fun draw(p: Pen) {
    val c = Phone.cam; val seen = Phone.frame?.takeIf { !p.dim && c != null && c.optString("state") == "open" && now - Phone.frameAt < 5000 }
    if (seen != null && !picking) return live(p, c!!, seen)
    p.clock()
    when {
      picking -> delay(p)
      c == null || c.optString("state") != "open" -> wait(p, c)
      c.optInt("count") > 0 -> countdown(p, c)
      c.optBoolean("recording") -> recording(p, c)
      else -> ready(p, c)
    }
  }

  private fun wait(p: Pen, c: JSONObject?) {
    val asked = c?.optString("state") == "asked"
    val problem = if (c == null || c.isNull("why")) Phone.problem else c.optString("why")
    p.circle(240f, 150f, 58f, Look.WASH); p.icon(if (asked) "bell" else "camera", 240f, 150f, 60f, Look.LINK)
    when {
      problem != null -> { p.text("Kamera belum terbuka", 240f, 254f, 28f, weight = 600); p.text(problem, 240f, 296f, 22f, Look.MUTED, max = 400f) }
      asked -> {
        p.text("Ketuk notifikasi di HP", 240f, 254f, 28f, weight = 600)
        p.text("Android tidak mengizinkan jam", 240f, 296f, 22f, Look.MUTED); p.text("membuka kamera sendiri", 240f, 326f, 22f, Look.MUTED)
      }
      else -> p.text("Membuka kamera", 240f, 254f, 28f, weight = 600)
    }
    p.pill(240f, 392f, 170f, 62f, if (problem != null) "Coba lagi" else "Batal", size = 25f) { if (problem != null) { Phone.problem = null; start() } else host.finish() }
  }

  private fun side(c: JSONObject) = if (c.optString("side") == "front") "Kamera depan" else "Kamera belakang"

  private fun ready(p: Pen, c: JSONObject) {
    val video = c.optBoolean("video"); val delay = c.optInt("delay")
    p.text(if (now - zoomAt < 1500) zoomText(zoomTo) else if (c.isNull("why")) side(c) else c.optString("why"), 240f, 92f, 25f, weight = 600, max = 340f, own = now - zoomAt < 1500)
    p.hoop(240f, 226f, 77f, Pen.WHITE, 7f); p.circle(240f, 226f, 63f, if (video) Pen.RECORD else Pen.WHITE)
    p.tap(160f, 146f, 160f, 160f, if (video) "Mulai merekam" else "Ambil foto") { send("cam") { put("do", "shoot") } }
    if (c.optBoolean("flip", true)) { p.button(95f, 226f, 48f, "flip", "Balik kamera") { send("cam") { put("do", "flip") } }; p.text("Balik", 95f, 304f, 21f, Look.MUTED) }
    p.circle(385f, 226f, 48f, if (delay > 0) Look.WASH else Look.CARD)
    if (delay > 0) { p.text("$delay", 385f, 231f, 34f, Look.LINK, 600); p.text("dtk", 385f, 252f, 16f, Look.LINK, 600) } else p.icon("clock", 385f, 226f, 44f, Look.TEXT)
    p.text("Delay", 385f, 304f, 21f, Look.MUTED)
    p.tap(337f, 178f, 96f, 96f, tr("Delay %s detik", delay)) { pick = delay.toFloat(); picking = true; host.refresh() }
    // Foto atau Video
    p.box(124f, 338f, 232f, 58f, 29f, Look.CARD); p.box(if (video) 240f else 129f, 343f, 111f, 48f, 24f, Pen.GREY)
    p.text("Foto", 183f, 376f, 25f, if (video) Look.MUTED else Pen.WHITE, 600); p.text("Video", 297f, 376f, 25f, if (video) Pen.WHITE else Look.MUTED, 600)
    p.tap(124f, 334f, 116f, 66f, "Foto") { mode(false) }; p.tap(240f, 334f, 116f, 66f, "Video") { mode(true) }
    val shots = c.optInt("shots")
    if (shots > 0) p.text(if (shots == 1) "1 tersimpan di HP" else tr("%s tersimpan di HP", shots), 240f, 430f, 20f, Look.MUTED, max = 240f)
  }

  private fun zoomText(z: Double) = "%.1fx".format(java.util.Locale.ROOT, z)

  // ---------- Dengan bidikan dari One Camera ----------

  private var shots = -1; private var shotAt = 0L; private var turned = 0f
  /** Bidikannya memenuhi layar, tombolnya di bawah. Bezel atau crown mengatur zoom. */
  private fun live(p: Pen, c: JSONObject, b: Bitmap) {
    val video = c.optBoolean("video"); val rolling = c.optBoolean("recording"); val count = c.optInt("count"); val delay = c.optInt("delay"); val n = c.optInt("shots")
    if (n > shots && shots >= 0) shotAt = now; shots = n
    p.view(b); p.clock()
    if (rolling) { val secs = c.optLong("secs") + (now - c.optLong("got", now)) / 1000; p.ring(Pen.RECORD); p.circle(184f, 71f, 8f, Pen.RECORD); p.text(Screens.time(secs), 254f, 81f, 30f, weight = 600) }
    else if (count == 0) {
      val zoom = c.optDouble("zoom", 1.0); val name = c.optString("title").ifBlank { if (video) "Video" else "Foto" }
      p.pill(240f, 74f, 132f, 44f, name, 0xB3101113.toInt(), Pen.WHITE, size = 23f, spoken = tr("Mode %s, ganti", tr(name))) { next(c.optString("mode")) }
      if (kotlin.math.abs(zoom - 1) > 0.05 || now - zoomAt < 1500) p.text("%.1f×".format(zoom), 240f, 128f, 24f, Pen.WHITE, 600, own = true)
    }
    if (count > 0) {
      p.ring(ACCENT, count.toFloat() / maxOf(delay, count)); p.text("$count", 240f, 290f, 190f, Pen.WHITE, 600)
      p.pill(240f, 404f, 150f, 58f, "Batal", size = 24f) { send("cam") { put("do", "stop") } }; return
    }
    if (n > 0 && now - shotAt < 2200) p.text("Tersimpan di HP", 240f, 330f, 23f, Pen.WHITE, 600)
    p.hoop(240f, 404f, 46f, Pen.WHITE, 6f)
    if (rolling) p.box(222f, 386f, 36f, 36f, 9f, Pen.RECORD) else p.circle(240f, 404f, 36f, if (video) Pen.RECORD else if (c.optBoolean("busy")) Look.MUTED else Pen.WHITE)
    p.tap(188f, 352f, 104f, 104f, if (rolling) "Berhenti merekam" else if (video) "Mulai merekam" else "Ambil foto") { send("cam") { put("do", if (rolling) "stop" else "shoot") } }
    if (rolling) return
    if (c.optBoolean("flip", true)) p.button(132f, 378f, 34f, "flip", "Balik kamera") { Phone.dropFrame(); send("cam") { put("do", "flip") } }
    p.circle(348f, 378f, 34f, if (delay > 0) Look.WASH else Look.CARD); if (delay > 0) p.text("$delay", 348f, 389f, 30f, Look.LINK, 600) else p.icon("clock", 348f, 378f, 32f, Look.TEXT)
    p.tap(314f, 344f, 68f, 68f, tr("Delay %s detik", delay)) { pick = delay.toFloat(); picking = true; host.refresh() }
  }
  private fun next(mode: String) { val all = listOf("PHOTO", "VIDEO", "PORTRAIT", "NIGHT"); val to = all[(all.indexOf(mode) + 1) % all.size]; memory.video = to == "VIDEO"; Phone.dropFrame(); send("cam") { put("do", "mode").put("name", to).put("video", to == "VIDEO") } }

  private fun mode(video: Boolean) { memory.video = video; send("cam") { put("do", "mode").put("video", video) } }

  private fun delay(p: Pen) {
    val n = pick.toInt()
    for (i in 0..30) {
      val a = Pen.GAP + 6 + i * (360 - 2 * Pen.GAP - 12) / 30; val big = i % 5 == 0
      val (x1, y1) = Pen.edge(a, 234f); val (x2, y2) = Pen.edge(a, if (big) 212f else 220f)
      p.stroke("M$x1 ${y1}L$x2 $y2", if (i <= n) ACCENT else Pen.GREY, if (big) 6f else 4f)
    }
    p.text("Delay", 240f, 122f, 26f, Look.MUTED, 600); p.text("$n", 240f, 262f, 150f, weight = 600); p.text("detik", 240f, 306f, 26f, Look.MUTED)
    p.button(110f, 226f, 44f, "minus", "Kurangi satu detik") { turn(-1f) }; p.button(370f, 226f, 44f, "plus", "Tambah satu detik") { turn(1f) }
    p.pill(240f, 378f, 176f, 64f, "Pakai", ACCENT, Pen.WHITE) { picking = false; memory.delay = n; send("cam") { put("do", "delay").put("value", n) }; host.refresh() }
  }

  private fun turn(by: Float) { val before = pick.toInt(); pick = (pick + by).coerceIn(0f, 30.4f); if (pick.toInt() != before) click(); host.refresh() }
  /** Bezel: delay saat memilih delay, selain itu zoom (kamera oneLink atau One Camera). */
  override fun rotary(turn: Float): Boolean {
    if (picking) { turn(turn); return true }
    if (Phone.frame != null) { // One Camera: bidikannya tampil di jam
      // Putaran dikumpulkan sebentar, supaya sambungannya tidak penuh oleh perintah kecil
      if (turned == 0f) host.later(90) { val by = turned; turned = 0f; if (by != 0f) send("cam") { put("do", "zoom").put("by", by.toDouble()) } }
      turned += turn; zoomAt = now; click(); return true
    }
    val c = Phone.cam ?: return false
    if (!c.optBoolean("pro") || c.optString("state") != "open" || kotlin.math.abs(turn) < 0.01f) return false
    if (now - zoomAt < 150) return true // batasi kiriman ke HP
    val from = if (now - zoomAt < 1200 && zoomTo > 0) zoomTo else c.optDouble("zoom", 1.0)
    zoomTo = (from * if (turn > 0) 1.15 else 1 / 1.15).coerceIn(c.optDouble("zoomMin", 1.0), c.optDouble("zoomMax", 1.0))
    zoomAt = now
    val value = zoomTo
    click(); send("cam") { put("do", "zoom").put("value", value) }
    host.refresh(); host.later(1600) { host.refresh() }
    return true
  }

  private fun countdown(p: Pen, c: JSONObject) {
    val n = c.optInt("count")
    p.ring(Look.CARD); p.ring(ACCENT, n.toFloat() / maxOf(c.optInt("delay"), n))
    p.text("Bersiap", 240f, 122f, 26f, Look.MUTED, 600); p.text("$n", 240f, 296f, 210f, weight = 600)
    p.pill(240f, 384f, 170f, 62f, "Batal", size = 25f) { send("cam") { put("do", "stop") } }
  }

  private fun recording(p: Pen, c: JSONObject) {
    val secs = c.optLong("secs") + (now - c.optLong("got", now)) / 1000
    p.ring(Pen.RECORD); p.circle(182f, 101f, 8f, Pen.RECORD); p.text(Screens.time(secs), 254f, 112f, 34f, weight = 600)
    p.hoop(240f, 226f, 77f, Pen.WHITE, 7f); p.box(210f, 196f, 60f, 60f, 13f, Pen.RECORD)
    p.tap(160f, 146f, 160f, 160f, "Berhenti merekam") { send("cam") { put("do", "stop") } }
    p.text("Ketuk untuk berhenti", 240f, 352f, 25f, weight = 600); p.text(side(c), 240f, 388f, 22f, Look.MUTED)
  }

  /** Tombol samping, jika ada: rana. */
  override fun side(button: Int): Boolean {
    val c = Phone.cam ?: return false
    if (picking || c.optString("state") != "open") return false
    send("cam") { put("do", if (c.optBoolean("recording") || c.optInt("count") > 0) "stop" else "shoot") }
    return true
  }
}

/** Presentasi: gerakan tangan, tombol, dan laser. Pertama kali: pilih tangan lalu kalibrasi. */
class SlideScreen(host: WatchActivity) : Screen(host) {
  private var skipped = false
  private var side = memory.calibrated // false: tanya dulu jam dipakai di tangan mana
  override val every get() = if ((learning && side) || now < SlideService.flashUntil) 16L else 500L // cepat hanya selama ada animasi
  // Selama presentasi layar tidak boleh mati: setelah diam sebentar jam menutup app, dan gerakan atau tombol slide tidak bisa dipakai lagi
  override val awake get() = true
  private val learning get() = !memory.calibrated && !skipped

  override fun start() { if (SlideService.startedAt == 0L) SlideService.start(host) }
  override fun stop() { if (host.isFinishing) SlideService.stop(host) }
  override fun changed() { host.keepOn(awake); if (now < SlideService.flashUntil) host.refresh() }

  override fun draw(p: Pen) {
    p.clock()
    val flash = SlideService.flash
    when {
      learning && !side -> wrist(p)
      learning -> learn(p)
      SlideService.laser -> laser(p)
      // Animasi digambar di atas tombol, jadi tombol tetap bisa diketuk selagi halaman membalik
      else -> { buttons(p); if (flash != null && now < SlideService.flashUntil) moved(p, flash) }
    }
  }

  /** Lama presentasi. Layar redup hanya digambar tiap menit, jadi di sana tanpa detik. */
  private fun clockSince(p: Pen): String {
    val secs = if (SlideService.startedAt == 0L) 0 else (now - SlideService.startedAt).coerceAtLeast(0) / 1000
    return if (p.dim) tr("%s mnt", secs / 60) else Screens.time(secs)
  }

  private fun buttons(p: Pen) {
    val on = SlideService.gestures && !SlideService.missing
    p.ring(if (on) ACCENT else Pen.GREY, width = if (on) 8f else 4f)
    val problem = Phone.problem
    if (problem != null) p.text(problem, 240f, 106f, 22f, Look.CAUTION, max = 320f) else p.text(clockSince(p), 240f, 108f, 42f, weight = 600)
    p.button(118f, 216f, 56f, "back", "Slide sebelumnya") { SlideService.slide(host, false) }
    p.circle(300f, 216f, 82f, ACCENT); p.icon("next", 304f, 216f, 86f, Pen.WHITE, 2f); p.tap(218f, 134f, 164f, 164f, "Slide berikutnya") { SlideService.slide(host, true) }
    if (SlideService.missing) p.text("Jam tanpa sensor gerak", 186f, 360f, 21f, Look.MUTED, max = 200f)
    else p.pill(186f, 352f, 192f, 64f, if (on) "Gerakan" else "Dikunci", if (on) Look.WASH else Look.CARD, if (on) Look.LINK else Look.TEXT, if (on) "unlock" else "lock", 25f,
      if (on) "Gerakan aktif, ketuk untuk mengunci" else "Gerakan dikunci, ketuk untuk mengaktifkan") { SlideService.gestures(!SlideService.gestures) }
    p.box(290f, 320f, 124f, 64f, 32f, Look.CARD); p.circle(316f, 352f, 8f, Pen.RED); p.text("Laser", 362f, 361f, 25f, weight = 600)
    p.tap(290f, 320f, 124f, 64f, "Nyalakan laser") { SlideService.laser(host, true) }
    p.icon("settings", 240f, 424f, 36f, Look.MUTED); p.tap(208f, 394f, 64f, 60f, "Kepekaan gerakan") { host.go("level") }
  }

  private fun aim(p: Pen) {
    p.ring(Pen.RED)
    val note = SlideService.aimNote
    p.text(note.ifEmpty { "Tunjuk, diam sebentar" }, 240f, 96f, 23f, if (note.isEmpty()) Look.MUTED else Look.CAUTION, max = 340f)
    p.text(if (SlideService.aiming == 1) "Pojok kiri atas" else "Pojok kanan bawah", 240f, 134f, 32f, weight = 600, max = 380f)
    p.circle(240f, 240f, 84f, ACCENT); p.text("Ketuk", 240f, 251f, 32f, Pen.WHITE, 600)
    p.tap(156f, 156f, 168f, 168f, if (SlideService.aiming == 1) "Tandai pojok kiri atas" else "Tandai pojok kanan bawah") { SlideService.mark() }
    p.pill(150f, 372f, 130f, 60f, "Lewati", Look.CARD, Look.TEXT, size = 24f) { SlideService.aim(false) }
    p.pill(320f, 372f, 160f, 60f, "Matikan laser", Pen.RED, Pen.WHITE, size = 22f) { SlideService.laser(host, false) }
  }

  private fun laser(p: Pen) {
    if (SlideService.aiming > 0 && !SlideService.missing) return aim(p)
    p.ring(Pen.RED); p.text(clockSince(p), 240f, 106f, 36f, weight = 600)
    p.circle(240f, 214f, 84f, Look.CARD)
    p.stroke("M240 144V168M240 260V284M170 214H194M286 214H310", Look.MUTED, 4f)
    p.circle(240f, 214f, 26f, Pen.RED, 0.3f); p.circle(240f, 214f, 13f, Pen.RED)
    p.tap(156f, 130f, 168f, 168f, "Jadikan arah tangan ini tengah layar") { SlideService.center() }
    p.button(98f, 214f, 44f, "back", "Slide sebelumnya") { SlideService.slide(host, false) }
    p.button(382f, 214f, 44f, "next", "Slide berikutnya") { SlideService.slide(host, true) }
    if (SlideService.missing) p.text("Jam ini tidak punya sensor arah", 240f, 328f, 22f, Look.CAUTION) else p.text(Phone.problem ?: "Ketuk untuk ke tengah", 240f, 328f, 22f, Look.MUTED, max = 360f)
    p.pill(240f, 378f, 226f, 64f, "Matikan laser", Pen.RED, Pen.WHITE, size = 25f) { SlideService.laser(host, false) }
    p.text("Kalibrasi ulang", 240f, 440f, 22f, Look.LINK, 600); p.tap(150f, 414f, 180f, 48f, "Kalibrasi ulang layar") { SlideService.aim(true) }
  }

  /** Halaman dibalik seperti kertas: maju membalik ke kiri, mundur membawa halaman kembali dari kiri. */
  private fun moved(p: Pen, next: Boolean) {
    val done = 1f - ((SlideService.flashUntil - now).toFloat() / SlideService.FLIP_MS).coerceIn(0f, 1f)
    val angle = Math.PI * (if (next) done else 1f - done)
    val edge = 150f + 180f * kotlin.math.cos(angle).toFloat() // tepi bebas halaman, dari kanan ke kiri jilidan
    val lift = 34f * kotlin.math.sin(angle).toFloat()
    p.circle(240f, 240f, 240f, 0xFF000000.toInt()); p.ring(Look.LINK)
    p.box(150f, 130f, 180f, 220f, 14f, Look.CARD)
    for (y in 0..3) p.box(172f, 168f + y * 40, if (y == 3) 80f else 136f, 12f, 6f, Pen.GREY)
    val page = android.graphics.Path().apply {
      moveTo(150f, 130f); quadTo((150f + edge) / 2, 130f - lift, edge, 130f - lift * 0.6f)
      lineTo(edge, 350f - lift * 0.6f); quadTo((150f + edge) / 2, 350f - lift, 150f, 350f); close()
    }
    p.shape(page, if (edge > 150f) Pen.WHITE else 0xFFC7C7CC.toInt()) // sisi belakang kertas lebih gelap
    p.text(if (next) "Slide berikutnya" else "Slide sebelumnya", 240f, 404f, 28f, Pen.WHITE, 600)
  }

  private fun wrist(p: Pen) {
    p.text("Jam dipakai di", 240f, 116f, 28f, weight = 600); p.text("tangan mana?", 240f, 150f, 28f, weight = 600)
    p.pill(240f, 224f, 250f, 72f, "Kiri", ACCENT, Pen.WHITE) { pick(false) }; p.pill(240f, 310f, 250f, 72f, "Kanan", ACCENT, Pen.WHITE) { pick(true) }
    p.text("Tanpa gerakan", 240f, 394f, 23f, Look.LINK, 600); p.tap(150f, 364f, 180f, 50f, "Pakai tombol saja, tanpa gerakan") { skipped = true; SlideService.gestures(false) }
  }
  private fun pick(right: Boolean) { memory.rightWrist = right; side = true; SlideService.calibrate(true) }

  private var shown = 0f // tinggi tangan yang digambar, mengejar bacaan sensor supaya halus

  private fun learn(p: Pen) {
    p.text("Slide berikutnya", 240f, 92f, 28f, weight = 600)
    // Tangan naik dan turun mengikuti tangan asli; panah yang menyala menunjukkan arahnya sekarang
    shown += (SlideService.learnLift - shown) * 0.35f
    p.shifted(262f, 190f - shown * 30f, 0.85f, 0.85f) {
      p.stroke("M-150 -33L34 -26M-150 33L34 26", Look.OBJECT, 5f)
      p.stroke("M34 -26C44 -44 58 -50 74 -50L112 -50C130 -50 138 -40 138 -26L138 28C138 44 128 52 112 52L72 52C54 52 42 42 34 26", Look.OBJECT, 5f)
      p.stroke("M138 -24L104 -24M138 1L104 1M138 26L104 26M52 -48C58 -26 72 -16 88 -14C100 -12 102 -2 92 4C78 8 62 4 52 -4", Look.OBJECT, 5f)
      p.box(-44f, -41f, 50f, 82f, 10f, 0xFF000000.toInt()); p.frame(-44f, -41f, 50f, 82f, 10f, Look.OBJECT, 5f)
      p.circle(-19f, 0f, 35f, Look.WASH); p.hoop(-19f, 0f, 35f, Look.LINK, 5f); p.stroke("M-19 -13V2L-9 8", Look.LINK, 5f)
    }
    p.stroke("M78 164L96 144L114 164", if (shown > 0.15f) Look.LINK else Pen.GREY, 9f)
    p.stroke("M78 214L96 234L114 214", if (shown < -0.15f) Look.LINK else Pen.GREY, 9f)
    // Empat kotak: naik, turun, naik, turun. Terisi sesuai gerakan yang sudah terbaca.
    val hint = SlideService.learnHint
    val right = hint == "Benar"
    for (i in 0..3) p.box(142f + i * 52, 272f, 40f, 10f, 5f, if (right || i < SlideService.learnSwings) ACCENT else Pen.GREY)
    p.text("Naik turun 2 kali, lalu diam", 240f, 308f, 22f, Look.MUTED, max = 380f)
    p.text(if (hint.isEmpty()) "Ikuti dengan tanganmu" else hint, 240f, 342f, 28f, if (hint.isEmpty()) Look.TEXT else if (right) Look.LINK else Look.CAUTION, 600, max = 400f)
    val n = SlideService.learned
    for (i in 0..2) p.circle(204f + i * 36, 370f, 10f, if (i < n) ACCENT else Pen.GREY)
    if (SlideService.missing) p.text("Jam ini tidak punya sensor gerak", 240f, 392f, 18f, Look.CAUTION, max = 280f)
    // Dua tombol berdampingan, tidak bertumpuk
    p.pill(240f, 418f, 150f, 48f, "Lewati", Look.CARD, Look.TEXT, size = 19f) { skipped = true; SlideService.calibrate(false); SlideService.gestures(false) }
  }

  /** Tombol samping, jika ada: atas berikutnya, bawah sebelumnya. */
  override fun side(button: Int): Boolean { if (learning) return false; SlideService.slide(host, button == 1); return true }
}

class LevelScreen(host: WatchActivity) : Screen(host) {
  override fun draw(p: Pen) {
    val level = memory.level
    p.clock(); p.text("Kepekaan", 240f, 100f, 28f, weight = 600)
    listOf("Rendah", "Sedang", "Tinggi").forEachIndexed { i, name ->
      val y = 124f + i * 76; val on = i == level
      p.box(84f, y, 312f, 66f, 33f, if (on) Look.WASH else Look.CARD)
      p.text(name, 120f, y + 42, 26f, if (on) Look.LINK else Look.TEXT, 600, align = android.graphics.Paint.Align.LEFT)
      p.hoop(360f, y + 33, 11f, if (on) ACCENT else Look.MUTED, if (on) 9f else 3f)
      p.tap(84f, y, 312f, 66f, if (on) tr("%s, dipilih", tr(name)) else name) { memory.level = i; SlideService.reload(); host.refresh() }
    }
    p.pill(240f, 392f, 236f, 58f, "Kalibrasi ulang", size = 23f) { memory.calibrated = false; host.finish() }
  }
}

class RingScreen(host: WatchActivity) : Screen(host) {
  override val every = 500L
  private var asked = false
  override fun start() { if (!asked) { asked = true; Phone.problem = null; send("ring") { put("on", true) } } }

  override fun draw(p: Pen) {
    val left = (Phone.ringUntil - now).coerceAtLeast(0)
    p.clock(); p.ring(Look.CARD)
    if (left > 0) { p.ring(ACCENT, left / 30_000f); p.circle(240f, 176f, 96f, ACCENT, 0.18f); p.circle(240f, 176f, 72f, ACCENT, 0.3f) }
    p.circle(240f, 176f, 50f, if (left > 0) ACCENT else Look.CARD); p.icon("phone", 240f, 176f, 56f, if (left > 0) Pen.WHITE else Look.TEXT)
    val problem = Phone.problem
    when {
      left > 0 -> { p.text("HP berbunyi", 240f, 318f, 29f, weight = 600); p.text(tr("%s detik lagi", left / 1000 + 1), 240f, 350f, 22f, Look.MUTED) }
      problem != null -> { p.text("HP tidak berbunyi", 240f, 318f, 29f, weight = 600); p.text(problem, 240f, 350f, 22f, Look.MUTED, max = 380f) }
      else -> p.text("Cari HP", 240f, 318f, 29f, weight = 600)
    }
    if (left > 0) p.pill(240f, 400f, 200f, 60f, "Hentikan", ACCENT, Pen.WHITE, size = 25f) { send("ring") { put("on", false) } }
    else p.pill(240f, 400f, 220f, 60f, "Bunyikan", ACCENT, Pen.WHITE, size = 25f) { asked = false; start() }
  }
}

/** Satu permintaan Agent. Layar ini terikat ke satu ID: permintaan lain tidak pernah menggantikannya saat jari hendak menekan. */
class AgentScreen(host: WatchActivity, private val id: String) : Screen(host), SensorEventListener {
  private var ask = Phone.agent.find(id)
  private var done: String? = null        // kalimat setelah selesai
  private var good = false
  private var sending: String? = null
  private var worn: Boolean? = null       // null: sensornya tidak ada atau belum menjawab
  private val openedAt = SystemClock.elapsedRealtime()
  private val sensors = host.getSystemService(SensorManager::class.java)

  override fun start() {
    sensors.getDefaultSensor(Sensor.TYPE_LOW_LATENCY_OFFBODY_DETECT)?.let { sensors.registerListener(this, it, SensorManager.SENSOR_DELAY_NORMAL) }
    if (ask == null) Phone.hello(host)
    changed()
  }
  override fun stop() = sensors.unregisterListener(this)
  override fun onSensorChanged(e: SensorEvent) { worn = e.values[0] >= 1f; host.refresh() }
  override fun onAccuracyChanged(s: Sensor?, a: Int) = Unit

  override fun changed() {
    if (done != null) return
    val open = Phone.agent.find(id)
    if (open != null) { ask = open; if (sending != null && Phone.problem != null) sending = null; return }
    if (ask == null && Phone.syncedAt < openedAt) return // belum ada kabar lengkap dari HP
    val note = Phone.agentNote?.takeIf { it.first == id }?.second
    val mine = sending
    good = mine != null && note.isNullOrEmpty()
    done = if (good) (if (mine == "allow") "Diizinkan" else "Ditolak") else note?.ifEmpty { null } ?: "Permintaan ditutup"
    if (good) Buzz.next(host)
    host.later(2500) { host.finish() }
  }

  /** Izinkan hanya dari jam yang sedang dipakai dan tidak terkunci. */
  private fun safe(): Boolean {
    val guard = host.getSystemService(KeyguardManager::class.java)
    return !guard.isDeviceLocked && (worn ?: guard.isDeviceSecure)
  }

  private fun answer(what: String) {
    if (what == "allow" && !safe()) return
    if (!Phone.agent.begin(id, "jam")) return changed() // sudah dijawab atau diganti: ketukan terlambat tidak melakukan apa pun
    sending = what; Phone.problem = null
    Phone.send(host, Phone.say("agent").put("id", id).put("what", what)) { ok -> if (!ok) { Phone.agent.failed(id); sending = null; Buzz.wrong(host) }; host.refresh() }
    host.later(20_000) { if (done == null && sending != null) { Phone.agent.failed(id); sending = null; Phone.problem = "Laptop belum menjawab"; host.refresh() } }
    host.refresh()
  }

  override fun draw(p: Pen) {
    p.clock()
    done?.let { return finished(p, it) }
    val a = ask ?: return p.text("Memuat permintaan", 240f, 250f, 26f, Look.MUTED)
    p.icon("spark", 240f, 82f, 40f, Look.LINK)
    val title = tr(AgentNote.title(a.what))
    val cut = title.indexOf(' ', 7).takeIf { title.length > 22 && it > 0 } ?: title.length
    p.text(title.take(cut), 240f, 134f, 27f, weight = 600); p.text(title.drop(cut).trim(), 240f, 167f, 27f, weight = 600)
    p.box(62f, 188f, 356f, 76f, 24f, Look.CARD)
    // Perintah harus terbaca utuh sebelum bisa diizinkan dari jam. Yang panjang dibuka di HP.
    val text = a.text.ifBlank { a.title }.replace('\n', ' ')
    val whole = text.length <= 48 && !text.endsWith("…") && '\n' !in a.text.trim()
    if (text.length <= 24) p.text(text, 240f, 234f, 23f, mono = true, own = true, max = 330f)
    else { p.text(text.take(24), 240f, 220f, 20f, mono = true, own = true, max = 330f); p.text(if (whole) text.drop(24) else text.substring(24, minOf(46, text.length)) + "…", 240f, 248f, 20f, mono = true, own = true, max = 330f) }
    p.text(Phone.problem ?: tr("Obrolan: %s", a.title.ifBlank { tr("baru") }), 240f, 292f, 21f, if (Phone.problem != null) Look.CAUTION else Look.MUTED, max = 390f)
    if (sending != null) return p.text("Mengirim jawaban", 240f, 362f, 25f, weight = 600)
    if (a.easy && whole && safe()) {
      p.pill(160f, 352f, 146f, 68f, "Tolak", size = 25f) { answer("deny") }
      p.pill(320f, 352f, 146f, 68f, "Izinkan", ACCENT, Pen.WHITE, size = 25f) { answer("allow") }
      p.text("Buka di HP", 240f, 424f, 22f, Look.LINK, 600); p.tap(160f, 394f, 160f, 50f, "Buka di HP") { onPhone() }
    } else if (a.easy) {
      p.pill(160f, 352f, 146f, 68f, "Tolak", size = 25f) { answer("deny") }
      p.pill(320f, 352f, 156f, 68f, "Buka di HP", ACCENT, Pen.WHITE, size = 23f) { onPhone() }
      p.text(if (!whole) "Baca lengkapnya di HP" else "Pakai dan buka kunci jam", 240f, 424f, 20f, Look.MUTED, max = 240f)
    } else p.pill(240f, 352f, 210f, 68f, "Buka di HP", ACCENT, Pen.WHITE, size = 25f) { onPhone() }
  }

  private fun onPhone() = send("agent-open") { put("id", id) }

  private fun finished(p: Pen, line: String) {
    p.ring(if (good) Look.GOOD else Pen.GREY); p.circle(240f, 178f, 66f, Look.CARD); p.icon("check", 240f, 178f, 78f, if (good) Look.GOOD else Look.MUTED, 2f)
    p.text(line, 240f, 298f, 30f, weight = 600)
    p.text(if (!good) "Tidak ada yang perlu dilakukan" else if (sending == "allow") "Agent lanjut bekerja" else "Agent mencari cara lain", 240f, 336f, 23f, Look.MUTED)
  }
}

/** Laptop: musik, volume lewat bezel, dan kunci. */
class LaptopScreen(host: WatchActivity) : Screen(host) {
  private var volume = -1f
  private var turnedAt = 0L
  private var sentAt = 0L
  override val every get() = if (now - turnedAt < 1600) 200L else 0L

  override fun start() = ask(null)
  private fun ask(action: String?, value: Int? = null) = send("pc") { action?.let { put("action", it) }; value?.let { put("value", it) } }

  override fun draw(p: Pen) {
    p.clock()
    val j = Phone.pc
    if (j == null || !j.optBoolean("supported", true)) {
      p.circle(240f, 170f, 58f, Look.CARD); p.icon("monitor", 240f, 170f, 60f, Look.TEXT)
      p.text(if (Phone.problem != null) "Laptop belum terjangkau" else if (j != null) "Belum ada untuk laptop ini" else "Menghubungi laptop", 240f, 274f, 27f, weight = 600)
      Phone.problem?.let { p.text(it, 240f, 310f, 21f, Look.MUTED, max = 400f) }
      if (Phone.problem != null) p.pill(240f, 384f, 190f, 62f, "Coba lagi", size = 25f) { Phone.problem = null; ask(null) }
      return
    }
    val turning = now - turnedAt < 1500
    val v = if (turning && volume >= 0) volume else j.optDouble("volume", 0.0).toFloat()
    p.ring(Look.CARD, width = 12f); p.ring(ACCENT, v / 100, 12f)
    Pen.edge(Pen.GAP + (360 - 2 * Pen.GAP) * v / 100, Pen.EDGE).let { (x, y) -> p.circle(x, y, 13f, Pen.WHITE) }
    if (turning) {
      p.icon("volume", 240f, 118f, 48f, Look.MUTED); p.text("${v.toInt()}", 240f, 276f, 140f, weight = 600); p.text("persen", 240f, 326f, 26f, Look.MUTED); p.text("Volume laptop", 240f, 384f, 24f, weight = 600)
      return
    }
    val b = j.optJSONObject("battery")
    p.status(92f, if (b == null) Phone.laptopName else tr("Laptop, baterai %s", "${b.optInt("level")}%"), Look.GOOD)
    val m = j.optJSONObject("media")
    p.text(m?.optString("title")?.ifBlank { null } ?: tr("Tidak ada musik"), 240f, 146f, 28f, weight = 600, max = 360f, own = true)
    p.text(Phone.problem?.let { tr(it) } ?: m?.optString("artist").orEmpty(), 240f, 178f, 22f, if (Phone.problem != null) Look.CAUTION else Look.MUTED, max = 380f, own = true)
    p.button(118f, 256f, 42f, "previous", "Lagu sebelumnya") { ask("prev") }
    p.button(240f, 256f, 58f, if (m?.optBoolean("playing") == true) "pause" else "play", if (m?.optBoolean("playing") == true) "Jeda" else "Putar", ACCENT, Pen.WHITE) { ask("playpause") }
    p.button(362f, 256f, 42f, "skip", "Lagu berikutnya") { ask("next") }
    p.pill(240f, 372f, 222f, 66f, "Kunci laptop", icon = "lock", size = 24f) { ask("lock") }
  }

  override fun rotary(turn: Float): Boolean {
    val j = Phone.pc ?: return false
    if (now - turnedAt > 1500 || volume < 0) volume = j.optDouble("volume", 50.0).toFloat()
    val before = volume.toInt()
    volume = (volume + turn * 4).coerceIn(0f, 100f); turnedAt = now
    if (volume.toInt() != before) click()
    host.refresh()
    // Kirim paling sering tiap 150 ms, dan selalu kirim angka terakhir setelah putaran berhenti
    if (now - sentAt > 150) { sentAt = now; ask("volume", volume.toInt()) }
    val at = turnedAt
    host.later(180) { if (turnedAt == at && sentAt < at) { sentAt = now; ask("volume", volume.toInt()) } }
    return true
  }
}

class AwayScreen(host: WatchActivity) : Screen(host) {
  private var hush = false
  override fun draw(p: Pen) {
    p.clock()
    if (hush) {
      p.text("Diamkan", 240f, 98f, 28f, weight = 600)
      row(p, 0, "1 jam", "clock") { AwayAlarm.hush(host, System.currentTimeMillis() + 3_600_000); host.finish() }
      row(p, 1, "Sampai besok", "moon") { System.currentTimeMillis().let { AwayAlarm.hush(host, Away.tomorrow(it, TimeZone.getDefault().getOffset(it))) }; host.finish() }
      row(p, 2, "Selalu dekat laptop", "monitor") { memory.nearLaptop = true; send("away") { put("on", memory.awayOn).put("near", true) }; AwayAlarm.cancel(host); host.finish() }
      return p.text("Tanpa izin lokasi", 240f, 392f, 21f, Look.MUTED)
    }
    val lost = memory.lostAt
    p.ring(if (lost > 0) Look.CAUTION else Look.GOOD); p.circle(240f, 138f, 52f, Look.CARD); p.icon("phone", 240f, 138f, 58f, if (lost > 0) Look.CAUTION else Look.GOOD)
    p.text(if (lost > 0) "HP tertinggal?" else "HP sudah dekat lagi", 240f, 238f, 32f, weight = 600)
    if (lost > 0) p.text(tr("Terputus sejak %s", DateFormat.getTimeFormat(host).format(Date(lost))), 240f, 274f, 23f, Look.MUTED)
    p.pill(160f, 340f, 146f, 66f, "Diamkan", size = 24f) { hush = true; host.refresh() }
    p.pill(320f, 340f, 146f, 66f, "Oke", ACCENT, Pen.WHITE, size = 25f) { AwayAlarm.cancel(host); host.finish() }
  }
  private fun row(p: Pen, i: Int, name: String, icon: String, click: () -> Unit) {
    val y = 122f + i * 78
    p.box(66f, y, 348f, 68f, 34f, Look.CARD); p.icon(icon, 104f, y + 34, 34f, Look.LINK)
    p.text(name, 136f, y + 43, 25f, weight = 600, max = 260f, align = android.graphics.Paint.Align.LEFT); p.tap(66f, y, 348f, 68f, name, click)
  }
}

/** Perangkat: HP dan laptop, putuskan, sambungkan, atau lupakan. */
class DevicesScreen(host: WatchActivity) : Screen(host) {
  private var open: String? = null     // "hp" atau "laptop"
  private var confirm: String? = null  // "pause" atau "forget"

  override fun start() { if (memory.token != null && !memory.paused) Phone.hello(host) }

  private fun name(who: String) = if (who == "hp") memory.phoneName else Phone.laptopName
  private fun state(who: String): Pair<String, Int> = when {
    who == "hp" && memory.paused -> "Diputuskan" to Look.MUTED
    who == "hp" -> if (Phone.linked) "Tersambung" to Look.GOOD else "Tidak terjangkau" to Look.CAUTION
    memory.paused || !Phone.linked -> "Lewat HP" to Look.MUTED
    else -> when (Phone.laptop) { "connected" -> "Tersambung" to Look.GOOD; "paused" -> "Diputuskan" to Look.MUTED; "unpaired" -> "Belum dicocokkan" to Look.MUTED; "unknown" -> "Memeriksa" to Look.MUTED; else -> "Tidak terjangkau" to Look.CAUTION }
  }
  private fun paused(who: String) = if (who == "hp") memory.paused else Phone.laptop == "paused"

  override fun draw(p: Pen) {
    if (memory.token == null) return host.finish()
    p.clock()
    val who = open; val what = confirm
    if (who == null) list(p) else if (what == null) one(p, who) else sure(p, who, what)
  }

  private fun list(p: Pen) {
    p.text("Perangkat", 240f, 98f, 28f, weight = 600)
    for ((i, who) in listOf("hp", "laptop").withIndex()) {
      val y = 128f + i * 106; val (label, color) = state(who)
      p.box(48f, y, 384f, 94f, 40f, Look.CARD); p.icon(if (who == "hp") "phone" else "monitor", 98f, y + 47, 44f, Look.LINK)
      p.text(name(who), 138f, y + 42, 25f, weight = 600, max = 250f, own = true, align = android.graphics.Paint.Align.LEFT)
      p.circle(145f, y + 66, 6f, color); p.text(label, 160f, y + 74, 21f, Look.MUTED, max = 220f, align = android.graphics.Paint.Align.LEFT)
      if (who == "hp" || !memory.paused && Phone.laptop != "unpaired") p.tap(48f, y, 384f, 94f, "${name(who)}, ${tr(label)}") { open = who; host.refresh() }
    }
    p.text("Ketuk untuk mengatur", 240f, 384f, 21f, Look.MUTED)
  }

  private fun one(p: Pen, who: String) {
    val (label, color) = state(who); val off = paused(who)
    p.circle(240f, 124f, 48f, Look.CARD); p.icon(if (who == "hp") "phone" else "monitor", 240f, 124f, 52f, Look.LINK)
    p.text(name(who), 240f, 212f, 29f, weight = 600, max = 380f, own = true); p.status(246f, label, color)
    val reachable = who == "hp" || Phone.linked
    if (off) p.pill(240f, 310f, 250f, 68f, "Sambungkan", ACCENT, Pen.WHITE) { if (who == "hp") Phone.resumePhone(host) else Phone.laptopLink(host, "resume"); back() }
    else if (reachable) p.pill(240f, 310f, 250f, 68f, "Putuskan", icon = "close", size = 26f) { confirm = "pause"; host.refresh() }
    if (reachable) { p.text("Lupakan perangkat", 240f, 392f, 23f, Look.BAD, 600); p.tap(120f, 364f, 240f, 50f, "Lupakan perangkat") { confirm = "forget"; host.refresh() } }
    else p.text("Dekatkan HP dulu", 240f, 320f, 23f, Look.MUTED)
  }

  private fun sure(p: Pen, who: String, what: String) {
    val short = if (who == "hp") "HP" else "laptop"
    p.text(if (what == "pause") "Putuskan $short?" else "Lupakan $short?", 240f, 128f, 32f, weight = 600)
    val lines = when {
      what == "pause" && who == "hp" -> listOf("Jam berhenti menerima kabar", "dan tidak bergetar saat HP jauh.", "Sambungkan lagi dari jam ini.")
      what == "pause" -> listOf("Laptop berhenti terhubung ke HP", "dan tidak terkunci otomatis.", "Sambungkan lagi dari jam atau HP.")
      who == "hp" -> listOf("Pencocokannya dihapus.", "Untuk menyambung lagi,", "kamu perlu mencocokkan kode baru.")
      else -> listOf("Pencocokan HP dan laptop dihapus.", "Tidak bisa dikembalikan dari jam,", "perlu kode baru di HP dan laptop.")
    }
    lines.forEachIndexed { i, l -> p.text(l, 240f, 178f + i * 32, 23f, Look.MUTED, max = 420f) }
    p.pill(150f, 332f, 156f, 68f, "Batal", size = 24f) { confirm = null; host.refresh() }
    p.pill(324f, 332f, 164f, 68f, if (what == "pause") "Putuskan" else "Lupakan", if (what == "pause") ACCENT else Pen.RECORD, Pen.WHITE, size = 24f, spoken = if (what == "pause") "Putuskan $short sekarang" else "Lupakan $short sekarang") {
      when {
        who == "hp" && what == "pause" -> Phone.pausePhone(host)
        who == "hp" -> Phone.forgetPhone(host)
        else -> Phone.laptopLink(host, if (what == "pause") "pause" else "forget")
      }
      back()
    }
  }

  private fun back() { open = null; confirm = null; host.refresh() }
}
