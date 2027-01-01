package com.onecamera

import android.graphics.Color
import android.graphics.Paint
import android.view.animation.AnimationUtils
import com.onecamera.Pen.Companion.GLASS
import com.onecamera.Pen.Companion.INK
import com.onecamera.Pen.Companion.SHEET
import com.onecamera.Pen.Companion.WHITE
import kotlin.math.abs
import kotlin.math.roundToInt

/** Menggambar tiap layar sesuai rancangan di lebar acuan 412. Jendela bidik 3:4 di atas, semua tombol di bawahnya. */
class Screens(private val ui: Ui, private val host: Host, private val look: ((Page) -> Palette)? = null, still: Boolean = true) {
  companion object {
    const val VH = 412f * 4 / 3
    const val FILM = 412f * 16 / 9 // tinggi bidikan video
    private const val SPACE = 428f // jarak dari satu foto ke foto berikutnya
    private const val RED = 0xFFE5484D.toInt()
    private const val SPAN = 298.3f // ruang di bawah bidik pada rancangan
    fun viewTop(inset: Float) = maxOf(46f, inset + 6)
    /** Tangga cahaya pada cincin tombol: jepretan gelap ke terang. */
    private val LADDER = intArrayOf(0xFF4B4E55.toInt(), 0xFF74777F.toInt(), 0xFF9EA1A8.toInt(), 0xFFCACCD1.toInt(), 0xFFFFFFFF.toInt())
    private const val SOFT = 0xFFC3C5CA.toInt()
  }

  // Jarak geseran penggaris dan mode dihitung dari keadaan saat jari mulai menggeser
  private var from = Float.NaN

  // ---------- Gerakan ----------

  private val motion = Motion().also { it.still = still }
  var still by motion::still
  private val leaf = motion.glide(1f, 380f)   // pergantian halaman
  private val pill = motion.glide(Float.NaN, 520f) // penanda di bilah mode
  private val tools = motion.glide(1f, 480f)  // isi yang berganti bersama mode
  private val panel = motion.glide(0f, 560f)  // panel Lainnya
  private val lift = motion.glide(0f, 520f)   // penggaris terbuka, tombol zoom naik
  private val needle = motion.glide(0f, 700f) // letak penggaris
  private val veil = motion.glide(1f, 300f)   // tirai gelap sampai gambar kamera tampil
  private val turn = motion.glide(0f, 260f)   // ikon tukar kamera
  private val press = motion.glide(0f, 1400f) // tombol jepret ditekan
  private val pop = motion.glide(1f, 420f)    // foto baru di pratinjau
  private val aim = motion.glide(1f, 520f)    // bidikan fokus mengecil ke tempatnya
  private val said = motion.glide(0f, 700f)   // pesan pendek
  private val tall = motion.glide(0f, 420f)   // bidikan memanjang untuk video
  private val roll = motion.glide(0f, 520f)   // sedang merekam
  private val rate = motion.glide(0f, 560f)   // pilihan kualitas
  private val ask = motion.glide(0f, 480f)    // pertanyaan mikrofon
  private val strip = motion.glide(0f, 460f)  // foto yang digeser
  private val lead = motion.glide(0f, 600f)   // jari menggeser ke gembok
  private var page: Page? = null; private var gone: Page? = null; private var kept: Shown? = null
  private var mode: Mode? = null; private var way = 1; private var front = false; private var thumb: Any? = null; private var focus: Focus? = null; private var note = ""
  private var scale = ""; private var ruled: Pair<List<String>, Int>? = null; private var fingers = false

  /** Membandingkan keadaan sekarang dengan gambar sebelumnya, lalu menentukan apa yang bergerak ke mana. */
  private fun follow(pen: Pen) {
    if (page != ui.page) { if (page != null) { gone = page; leaf.snap(0f); leaf.to = 1f }; page = ui.page }
    if (ui.shown != null) kept = ui.shown
    if (mode != ui.mode) { if (mode != null) { way = if (ui.mode > mode!!) 1 else -1; tools.snap(0f); tools.to = 1f }; mode = ui.mode }
    val to = next(if (ui.slide < 0) 1 else -1)
    if (pill.at.isNaN()) pill.snap(ui.mode.ordinal.toFloat())
    if (ui.slide != 0f) pill.snap(ui.mode.ordinal - ui.slide / 70 * (if (to == null) 0.12f else 0.55f)) else pill.to = ui.mode.ordinal.toFloat()
    panel.to = if (ui.more) 1f else 0f; tall.to = if (ui.mode == Mode.VIDEO) 1f else 0f; roll.to = if (ui.rolling) 1f else 0f; rate.to = if (ui.quality) 1f else 0f; ask.to = if (ui.askMic) 1f else 0f
    if (ui.grip != Grip.HELD) lead.to = 0f
    lift.to = if (ui.light || ui.mode == Mode.MANUAL && ui.dials.isNotEmpty()) 1f else 0f
    veil.stiff = if (ui.live) 300f else 1800f; veil.to = if (ui.live) 0f else 1f
    if (front != ui.front) { front = ui.front; turn.to += 180f }
    press.to = if (pen.pressed == "Ambil foto" || ui.total > 0) 1f else 0f
    if (thumb !== ui.thumb) { pop.snap(0.55f); pop.to = 1f; thumb = ui.thumb }
    if (focus !== ui.focus) { focus = ui.focus; if (focus != null) { aim.snap(0f); aim.to = 1f } }
    ui.note?.let { note = it }; said.to = if (ui.note != null) 1f else 0f
  }

  fun draw(pen: Pen) {
    motion.tick(AnimationUtils.currentAnimationTimeMillis()); follow(pen)
    if (still) for (g in listOf(leaf, pill, tools, panel, lift, veil, turn, press, pop, aim, said, tall, roll, rate, ask, lead, strip)) g.snap(g.to)
    val t = leaf.at; val old = gone
    if (t >= 0.995f || old == null) { gone = null; if (ui.shown == null) kept = null; one(pen, ui.page, 1f) }
    // Halaman lain selalu berada di atas kamera: datang dari bawah, dan pergi ke bawah
    else if (ui.page == Page.CAMERA) { one(pen, Page.CAMERA, 1f); pen.ghost { over(pen, old, 1 - t) } }
    else { pen.ghost { one(pen, old, 1f) }; over(pen, ui.page, t) }
    pen.p = palette(ui.page) ?: pen.p
    if (motion.moving) host.redraw()
  }
  private fun palette(p: Page) = look?.invoke(p)
  private fun over(pen: Pen, which: Page, t: Float) = if (which == Page.RESULT) one(pen, which, t) else pen.sheet(t * 1.7f) { pen.moved(0f, (1 - t) * 60) { one(pen, which, 1f) } }
  private fun one(pen: Pen, which: Page, t: Float) { palette(which)?.let { pen.p = it }; when (which) { Page.CAMERA -> camera(pen); Page.RESULT -> result(pen, t); Page.SAFE -> safe(pen); Page.SCAN -> scan(pen); Page.CHECK -> check(pen); Page.PERMISSION -> permission(pen) } }

  // ---------- Kamera ----------

  private fun camera(pen: Pen) = with(pen) {
    val vy = viewTop(ui.top); val vb = vy + VH; val k = ((height - vb) / SPAN).coerceIn(0.72f, 1.12f)
    fun at(y: Float) = vb + (y - 595.3f) * k // letak di rancangan ke layar ini
    val long = ui.gathering >= 0; val busy = ui.total > 0 || ui.count > 0 || long
    val film = ui.mode == Mode.VIDEO; val th = minOf(FILM, at(777f) - vy); val vh = mix(VH, th, tall.at); val ve = vy + vh // bidikan video sampai tepat di atas bilah mode
    around(0f, vy, 412f, vh, 24f, Color.BLACK)
    if (ui.problem != null) { box(0f, vy, 412f, vh, 24f, p.window); icon("camera", 206f, vy + VH / 2 - 40, 46f, p.muted, 1.4f); lines(ui.problem!!, 206f, vy + VH / 2 + 16, 15f, p.text, 300f, 22f, Paint.Align.CENTER)
      box(121f, vy + VH / 2 + 92, 170f, 46f, 23f, WHITE); text("Salin laporan", 206f, vy + VH / 2 + 120, 15f, INK, 600); tap(121f, vy + VH / 2 + 91, 170f, 48f, "Salin laporan") { host.copyReport() } }
    else if (veil.at > 0.004f && look != null) faded(veil.at) { box(0f, vy, 412f, vh, 24f, 0xFF0B0B0C.toInt()) }

    val full = if (film) FILM else VH // tinggi gambar kameranya, walau ujungnya bisa tertutup
    if (!busy && ui.problem == null) areas.add(Area(0f, vy, 412f, vh,
      tap = { x, y -> if (ui.more || ui.light || ui.quality) closePanels() else host.focus(x / 412, (y - vy) / full, false) },
      hold = { x, y -> host.focus(x / 412, (y - vy) / full, true) },
      dragX = if (ui.rolling) null else ::swipe, fling = true,
      dragY = { d, end -> if (ui.focus != null && ui.evs.size > 1) { if (from.isNaN()) from = ui.ev; host.ev((from - d / 60f).coerceIn(ui.evs.first(), ui.evs.last())); if (end) from = Float.NaN } },
      pinch = { s -> host.zoom((ui.zoom * s).coerceIn(ui.zooms.first(), ui.zoomMax), false) }))

    if (ui.grid && ui.problem == null) for (i in 1..2) { val g = 0x59FFFFFF; stroke(412f * i / 3, vy + 1, 412f * i / 3, ve - 1, g, 1f); stroke(1f, vy + vh * i / 3, 411f, vy + vh * i / 3, g, 1f) }
    if (!busy) ui.paper?.let { q -> for (i in 0..3) { val j = (i + 1) % 4; stroke(q.x[i] * 412, vy + q.y[i] * VH, q.x[j] * 412, vy + q.y[j] * VH, p.link, 3f) } }
    ui.focus?.let { if (!busy) faded(aim.at) { reticle(it, vy, vh, full, mix(1.3f, 1f, aim.at)) } }
    if (roll.at > 0.01f) faded(roll.at) { frame(1.5f, vy + 1.5f, 409f, vh - 3, 22.5f, RED, 3f) }
    if (ui.rolling) tapeTime(vy) else top(vy)
    if (ui.mode == Mode.MANUAL) ui.bars?.let { faded(tools.at) { histogram(12f, vy + 14, 104f, 58f, it) } }
    if (ui.count > 0) countdown(vy)
    else if (!busy && ui.problem == null) {
      if (panel.at < 0.98f) faded(1 - panel.at) { if (!ui.quality) zoom(vb - 30 - 86 * lift.at - if (film && !ui.rolling) 14 else 0, !ui.more) }
      // Penggaris manual atau penggaris terang. Saat ditutup, yang terakhir memudar di tempatnya
      val manual = ui.mode == Mode.MANUAL && ui.dials.isNotEmpty(); val y = vb - 78
      if (manual || ui.light) {
        val d = if (manual) ui.dials[ui.dial.coerceIn(ui.dials.indices)] else null; val labels = d?.labels ?: ui.evs.map(Values::evLabel); val now = d?.at ?: nearest(ui.evs, ui.ev)
        ruled = labels to now; if (scale != (d?.name ?: "terang")) { scale = d?.name ?: "terang"; needle.snap(now.toFloat()) }
        if (!fingers) needle.to = now.toFloat(); if (still) needle.snap(needle.to)
        faded(lift.at) { moved(0f, (1 - lift.at) * 24) { ruler(y, labels, needle.at, now) } }
        areas.add(Area(10f, y, 392f, 66f,
          tap = { x, _ -> pick((needle.at + (x - 206) / 58).roundToInt().coerceIn(labels.indices)) },
          dragX = { m, end -> if (from.isNaN()) from = needle.at; val v = (from - m / 58).coerceIn(-0.3f, labels.size - 0.7f); fingers = !end; needle.snap(v); val n = v.roundToInt().coerceIn(labels.indices); if (n != ruled?.second) pick(n); if (end) { needle.to = n.toFloat(); from = Float.NaN }; host.redraw() }))
      } else { scale = ""; ruled?.let { (labels, now) -> if (lift.at > 0.02f) faded(lift.at) { moved(0f, (1 - lift.at) * 24) { ruler(y, labels, needle.at, now) } } else ruled = null } }
    }

    when {
      ui.total > 1 -> text("Jepretan ${minOf(ui.done + 1, ui.total)} dari ${ui.total}", 206f, at(634f), 15f, p.text, 600)
      ui.count > 0 -> text("Bersiap", 206f, at(634f), 15f, p.text, 600)
      long -> text((ui.trailTime * (1 - ui.gathering)).roundToInt().let { if (it > 0) "$it detik lagi" else "Menyelesaikan foto" }, 206f, at(634f), 15f, p.text, 600)
      ui.rolling || ui.grip != Grip.NONE -> {}
      film -> faded(tools.at) { moved(way * (1 - tools.at) * 30, 0f) { box(12f, at(596f), 388f, 58f, 24f, GLASS); filmTools(at(626f)) } }
      else -> faded(tools.at) { moved(way * (1 - tools.at) * 30, 0f) { if (ui.mode == Mode.MANUAL) params(at(628f)) else tools(at(628f)) } }
    }
    // Pratinjau foto terakhir, tombol jepret, dan tukar kamera
    val sy = at(716f)
    if (roll.at > 0.01f || ui.grip != Grip.NONE) holding(sy, at(815f))
    faded((if (busy) 0.32f else 1f) * (1 - roll.at)) {
      ui.thumb?.let { b -> moved(0f, 0f, pop.at, 66f, sy) {
        inside(38f, sy - 28, 56f, 56f, 17f) { photo(b, 38f, sy - 28, 56f, 56f); if (ui.merging >= 0) box(38f, sy - 28, 56f, 56f, 0f, 0x80000000.toInt()) }
        if (ui.merging >= 0) { hoop(66f, sy, 16f, 0x4DFFFFFF, 3.5f); arc(66f, sy, 16f, 0f, 360 * ui.merging.coerceAtLeast(0.03f), WHITE, 3.5f) }
        else frame(38f, sy - 28, 56f, 56f, 17f, 0x38FFFFFF, 1f) }
      } ?: box(38f, sy - 28, 56f, 56f, 17f, p.card)
      if (ui.canFlip) { circle(346f, sy, 28f, if (ui.front) p.wash else if (film) GLASS else p.card); moved(0f, 0f, 1f, 346f, sy, turn.at % 360) { icon("flip", 346f, sy, 25f, if (ui.front) p.link else p.text) } }
    }
    val still = !busy && !ui.rolling && ui.grip == Grip.NONE
    if (still && ui.thumb != null) tap(38f, sy - 28, 56f, 56f, if (ui.merging >= 0) "Foto terakhir, sedang digabung" else "Lihat foto terakhir") { host.open(Page.RESULT) }
    if (still && ui.canFlip) tap(318f, sy - 28, 56f, 56f, if (ui.front) "Pakai kamera belakang" else "Pakai kamera depan") { host.flip() }
    shutter(sy)
    if (busy) { if (ui.count > 0) text("Ketuk silang untuk batal", 206f, at(815f), 13.5f, p.muted) else if (long) text("Ketuk untuk selesai lebih cepat", 206f, at(815f), 13.5f, p.muted) else if (ui.mode == Mode.NIGHT) text("Tahan HP, jangan digeser", 206f, at(815f), 13.5f, p.muted) }
    else if (still) faded(1 - roll.at) { modes(at(787f)) }
    if (still && ui.bottom < 34 && at(858f) < height - 22) text("Geser gambar untuk pindah mode", 206f, at(858f), 13f, p.muted)
    if (rate.at > 0.004f) faded(rate.at) { moved(0f, (1 - rate.at) * 28) { val y = at(588f); if (ui.quality) choices(y) else ghost { choices(y) } } }
    if (still && ui.problem == null && !ui.more && !ui.light && (ui.paper != null || ui.adding)) {
      val y = vb - 84; if (ui.adding) { box(136f, y - 21, 140f, 42f, 21f, GLASS); text("Selesai", 206f, y + 5, 14.5f, WHITE, 600); tap(136f, y - 24, 140f, 48f, "Selesai menambah halaman") { host.endPages() } }
      else { box(110f, y - 22, 192f, 44f, 22f, WHITE); icon("scan", 137f, y, 20f, INK, 1.9f); left("Pindai kertas ini", 156f, y + 5, 14.5f, INK, 600); tap(110f, y - 24, 192f, 48f, "Pindai kertas ini") { host.scan() } }
    }
    if (panel.at > 0.004f && !busy) faded(panel.at) { moved(0f, (1 - panel.at) * 28) { if (ui.more) more(if (film) at(598f) else vb) else ghost { more(if (film) at(598f) else vb) } } }
    if (said.at > 0.004f) faded(said.at) { val y = if (ui.more) vy + 58 else if (ui.light || ui.mode == Mode.MANUAL) vb - 180 else if (ui.quality) vy + 58 else vb - 114; pill(206f, y + (1 - said.at) * 10, null, note) }
    if (ask.at > 0.004f) moved(0f, (1 - ask.at) * 80) { faded(ask.at) { if (ui.askMic) voice(vy) else ghost { voice(vy) } } }
  }

  private fun pick(i: Int) { if (ui.mode == Mode.MANUAL) host.dial(ui.dial, i) else ui.evs.getOrNull(i)?.let(host::ev) }

  private fun closePanels() { if (ui.quality) host.toggle("quality") else if (ui.more) host.more() else host.light() }

  private fun Pen.top(vy: Float) {
    val (icon, said) = when {
      ui.problem != null || ui.count > 0 -> return
      ui.total > 1 -> "hand" to if (ui.mode == Mode.NIGHT) "Tahan HP, jangan digeser" else "Tahan HP sebentar"
      ui.total == 1 -> return
      ui.gathering >= 0 -> "hand" to "Taruh HP di tempat yang diam"
      ui.adding -> "scan" to "Halaman ${(ui.sheaf?.slips?.size ?: 0) + 1}, arahkan ke kertas"
      ui.palmSeen -> "palm" to "Telapak terlihat"
      ui.merging >= 0 && ui.working.isNotEmpty() -> (if (ui.working.startsWith("Memisah")) "user" else "stack") to ui.working
      ui.focus?.locked == true -> "lock" to "Fokus dan terang dikunci"
      ui.mode == Mode.NIGHT && ui.trail > 0 -> "trail" to "${if (ui.trail == 1) "Jejak cahaya" else "Air halus"}, ${ui.trailTime} detik"
      ui.maker -> "phone" to "${if (ui.mode == Mode.PHOTO) "HDR" else ui.mode.title} dari ${Extra.maker}"
      ui.mode == Mode.PORTRAIT -> "lens" to "Latar diburamkan setelah jepret"
      ui.mode == Mode.NIGHT -> "moon" to if (ui.shots > 1) "${ui.shots} foto jadi 1, tahan HP" else "Mode Malam"
      ui.front -> "user" to "Kamera depan"
      ui.mode == Mode.MANUAL -> return
      ui.film?.gimbal == true -> "gimbal" to "Gimbal, goyangan tangan dihapus"
      ui.film?.level == true -> "upright" to "Tetap tegak walau HP diputar"
      ui.mode == Mode.VIDEO -> if (!ui.sound) "mic" to "Tanpa suara" else return
      ui.shots > 1 -> "stack" to "${ui.shots} foto jadi 1"
      else -> return
    }
    pill(206f, vy + 14, icon, said)
  }

  private fun Pen.reticle(f: Focus, vy: Float, vh: Float, full: Float, size: Float) {
    val x = (f.x * 412).coerceIn(52f, 360f); val y = vy + (f.y * full).coerceIn(52f, vh - 52); val r = 42f * size
    for ((color, width) in listOf(0x73000000 to 4.2f, (if (f.locked) p.link else WHITE) to 2.2f)) for (sx in listOf(-1, 1)) for (sy in listOf(-1, 1)) {
      arc(x + sx * (r - 13), y + sy * (r - 13), 13f, if (sx > 0) (if (sy > 0) 90f else 0f) else (if (sy > 0) 180f else 270f), (if (sx > 0) (if (sy > 0) 90f else 0f) else (if (sy > 0) 180f else 270f)) + 90, color, width)
      stroke(x + sx * r, y + sy * (r - 13), x + sx * r, y + sy * 16f, color, width); stroke(x + sx * (r - 13), y + sy * r, x + sx * 16f, y + sy * r, color, width)
    }
    if (ui.evs.size < 2 || ui.light) return
    val bx = if (x > 300) x - 98 else x + 54; val by = y.coerceIn(vy + 130, vy + vh - 100)
    box(bx, by - 82, 44f, 164f, 22f, GLASS)
    val sun = by - ui.ev / ui.evs.last().coerceAtLeast(0.5f) * 56
    stroke(bx + 22, by - 62, bx + 22, by + 62, 0x59FFFFFF, 2.5f); if (abs(ui.ev) > 0.05f) stroke(bx + 22, sun, bx + 22, by, WHITE, 2.5f)
    circle(bx + 22, sun, 15f, WHITE); icon("sun", bx + 22, sun, 19f, INK, 1.9f)
    if (abs(ui.ev) > 0.05f) pill(bx + 22, by - 122, null, Values.evLabel((ui.ev * 10).roundToInt() / 10f))
  }

  private fun Pen.zoom(y: Float, live: Boolean) {
    val list = ui.zooms; val w = list.size * 44f + 8; val x = 206 - w / 2; val near = nearest(list, ui.zoom)
    box(x, y - 22, w, 44f, 22f, GLASS)
    list.forEachIndexed { i, z ->
      val cx = x + 26 + i * 44; val on = i == near && ui.zoom >= z - 0.01f || i == near && i == 0; val said = Values.evLabel(if (on) (ui.zoom * 10).roundToInt() / 10f else z).removePrefix("+")
      if (on) circle(cx, y, 18f, WHITE)
      text(if (on) "$said×" else said, cx, y + 4.8f, 13.5f, if (on) INK else WHITE, if (on) 700 else 600)
      if (live) tap(cx - 22, y - 24, 44f, 48f, "Zoom $said kali", on) { host.zoom(z, true) }
    }
  }

  private fun nearest(list: List<Float>, v: Float): Int { var b = 0; for (i in list.indices) if (abs(list[i] - v) < abs(list[b] - v) - 1e-4) b = i; return b }

  /** Penggaris geser. Tiap nilai berjarak 58, dengan garis kecil di antaranya. at: letaknya sekarang, bisa di antara dua nilai. */
  private fun Pen.ruler(y: Float, labels: List<String>, at: Float, now: Int) {
    box(10f, y, 392f, 66f, 22f, GLASS)
    for (i in 0 until (labels.size - 1) * 3 + 1) {
      val x = 206 + (i - at * 3) * 58f / 3; if (x < 24 || x > 388) continue
      val big = i % 3 == 0; val near = (1 - abs(x - 206) / 12).coerceIn(0f, 1f); if (near > 0.9f) continue
      stroke(x, y + if (big) 15 else 19, x, y + 29, if (big) WHITE else 0x80FFFFFF.toInt(), if (big) 2f else 1.4f)
      if (big && i / 3 != now && abs(x - 206) > 40) text(labels[i / 3], x, y + 50, 13f, WHITE, 500, max = 54f)
    }
    stroke(206f, y + 9, 206f, y + 31, p.link, 3.6f)
    text(labels[now], 206f, y + 53, 17f, WHITE, 700)
  }

  private fun Pen.tools(y: Float) {
    val list = ArrayList<Tool>()
    if (ui.hasFlash) list += Tool(if (ui.flash == Flash.OFF) "boltoff" else "bolt", ui.flash.title, "Lampu kilat, ${ui.flash.title}", ui.flash == Flash.ON) { host.flash() }
    list += Tool("clock", if (ui.timer == 0) "Mati" else "${ui.timer} detik", "Timer, ${if (ui.timer == 0) "mati" else "${ui.timer} detik"}", ui.timer > 0) { host.timer() }
    if (ui.mode == Mode.PORTRAIT && !ui.maker) list += Tool("lens", "Buram ${ui.blur}%", "Buram latar ${ui.blur} persen", false) { host.depth() }
    if (ui.mode == Mode.NIGHT) list += Tool("trail", listOf("Cahaya", "Jejak", "Air halus")[ui.trail] + if (ui.trail > 0) " ${ui.trailTime}d" else "", "Cahaya panjang, ${if (ui.trail == 0) "mati" else "${ui.trailTime} detik"}", ui.quality || ui.trail > 0) { host.toggle("quality") }
    if (ui.evs.size > 1) list += Tool("sun", if (abs(ui.ev) < 0.05f) "Terang" else Values.evLabel((ui.ev * 10).roundToInt() / 10f), "Atur terang", ui.light) { host.light() }
    list += Tool("more", "Lainnya", "Lainnya", ui.more) { host.more() }
    row(list, y)
  }
  private fun Pen.row(list: List<Tool>, y: Float, tone: Int = p.muted) {
    val gap = 296.1f / 3; val x0 = 206 - gap * (list.size - 1) / 2
    list.forEachIndexed { i, t ->
      val x = x0 + i * gap
      if (t.on) box(x - 40, y - 26, 80f, 52f, 18f, p.wash)
      icon(t.icon, x, y - 8, 22f, if (t.on) p.link else p.text); text(t.said, x, y + 17.5f, 12f, if (t.on) p.link else tone, if (t.on) 600 else 500, max = 78f)
      tap(x - 44, y - 28, 88f, 56f, t.spoken, t.on, t.click)
    }
  }
  private class Tool(val icon: String, val said: String, val spoken: String, val on: Boolean, val click: () -> Unit)

  private fun Pen.params(y: Float) {
    val n = ui.dials.size; if (n == 0) return; val w = 392f / n
    ui.dials.forEachIndexed { i, d ->
      val x = 10 + w * (i + 0.5f); val on = i == ui.dial
      if (on) box(x - w / 2 + 3, y - 26, w - 6, 52f, 18f, p.wash)
      text(d.name, x, y - 6, 12.5f, if (on) p.link else p.muted, 500); text(d.value, x, y + 15, 16f, if (on) p.link else p.text, 600, max = w - 8)
      tap(x - w / 2, y - 28, w, 56f, "${d.name}, ${d.value}", on) { host.dial(i, d.at) }
    }
  }

  private fun Pen.shutter(y: Float) {
    val n = if (ui.total > 0) ui.total else ui.shots
    if (ui.gathering >= 0) { hoop(206f, y, 41f, 0xFF3C3E44.toInt(), 5.5f); arc(206f, y, 41f, 0f, 360 * ui.gathering.coerceIn(0.01f, 1f), p.link, 5.5f); box(193f, y - 13, 26f, 26f, 5f, WHITE); tap(160f, y - 46, 92f, 92f, "Selesai") { host.shutter() }; return }
    if (ui.mode == Mode.VIDEO || ui.grip != Grip.NONE) {
      hoop(206f, y, 41f, WHITE, 5f); val c = 1 - 0.09f * press.at; val a = roll.at // lingkaran merah mengecil jadi kotak
      if (ui.grip == Grip.HELD) circle(206f, y, 38f, RED) else { val h = mix(31.5f * c, 13f, a); box(206 - h, y - h, h * 2, h * 2, mix(h, 5f, a), RED) }
      if (ui.count > 0) icon("close", 206f, y, 30f, WHITE, 2f)
      if (ui.grip != Grip.HELD) tap(160f, y - 46, 92f, 92f, if (ui.rolling) "Berhenti merekam" else if (ui.count > 0) "Batal" else "Ambil foto") { host.shutter() }
      return
    }
    if (n == 1) hoop(206f, y, 41f, WHITE, 5f)
    else { val gap = if (n > 6) 13f else 15f; val step = 360f / n; val spin = if (ui.total == 0) (1 - tools.at) * -50f * way else 0f
      faded(if (ui.total == 0) mix(0.25f, 1f, tools.at) else 1f) { for (i in 0 until n) arc(206f, y, 41f, i * step + gap / 2 + spin, (i + 1) * step - gap / 2 + spin, if (ui.total == 0) LADDER[if (ui.mode == Mode.NIGHT) 3 else i * 4 / (n - 1)] else if (i < ui.done) p.link else 0xFF3C3E44.toInt(), 5.5f) } }
    val r = 31.5f * (1 - 0.09f * press.at)
    if (ui.count > 0) { circle(206f, y, 31.5f, p.card); icon("close", 206f, y, 30f, WHITE, 2f) } else circle(206f, y, r, if (ui.total > 0) SOFT else WHITE)
    if (ui.total == 0) { if (ui.count == 0 && ui.mode == Mode.PHOTO && ui.filmable.isNotEmpty()) tapOrHold(160f, y - 46, 92f, 92f, "Ambil foto", gripper) { host.shutter() } else tap(160f, y - 46, 92f, 92f, if (ui.count > 0) "Batal" else "Ambil foto") { host.shutter() } }
  }

  // ---------- Video ----------

  private val gripper = object : Hold {
    override fun begin() = host.grip(Grip.HELD)
    override fun moved(dx: Float) { if (ui.grip != Grip.HELD) return; lead.snap((-dx / 104).coerceIn(0f, 1f)); if (dx < -88) host.grip(Grip.LOCKED); host.redraw() }
    override fun end() = host.grip(Grip.NONE)
  }

  private fun time(s: Int) = "%02d:%02d".format(s / 60, s % 60)
  private fun Pen.tapeTime(vy: Float) {
    val said = time(ui.seconds)
    if (ui.paused) { val w = wide(said, 16f, 700) + 118; val x = 206 - w / 2; box(x, vy + 14, w, 36f, 18f, WHITE); icon("pause", x + 20, vy + 32, 18f, INK, 2.4f); left(said, x + 36, vy + 37.8f, 16f, INK, 700); text("Dijeda", x + w - 14, vy + 37.2f, 14f, INK, 600, Paint.Align.RIGHT); return }
    val w = wide(said, 16f, 700) + if (ui.sound) 78 else 46; val x = 206 - w / 2; box(x, vy + 14, w, 36f, 18f, GLASS); circle(x + 18, vy + 32, 5.5f, RED); left(said, x + 32, vy + 37.8f, 16f, WHITE, 700)
    if (ui.sound) for (i in 0..3) { val h = 3f + 11f * (ui.loud * 3).coerceAtMost(1f) * floatArrayOf(0.5f, 0.8f, 1f, 0.65f)[i]; box(x + w - 32 + i * 5.4f, vy + 32 - h / 2, 3f, h, 1.5f, p.good) }
  }

  /** Di samping tombol saat merekam: jeda, atau gembok saat tombolnya masih ditahan. */
  private fun Pen.holding(y: Float, foot: Float) {
    val f = ui.film; val about = if (f == null) "" else "${f.name}, ${f.fps} fps" + if (f.level) ", kunci tegak" else if (f.gimbal) ", gimbal" else if (f.stable) ", stabil" else ""
    if (ui.grip == Grip.HELD) {
      box(38f, y - 27, 150f, 54f, 27f, GLASS); circle(65f, y, 21f, tint(0x00FFFFFF, WHITE, lead.at)); icon("lock", 65f, y, 22f, if (lead.at > 0.6f) INK else WHITE)
      for (i in 0..2) faded(0.35f + 0.3f * i) { icon("back", 98f + i * 13, y, 15f, WHITE, 2.4f) }
      pill(206f, y - 84, null, if (ui.rolling) "Lepas untuk berhenti" else "Menyiapkan video"); text("Geser ke gembok supaya terus merekam", 206f, foot, 13.5f, p.muted); return
    }
    if (!ui.rolling) return
    faded(roll.at) {
      circle(66f, y, 28f, if (ui.paused) WHITE else GLASS); icon(if (ui.paused) "play" else "pause", if (ui.paused) 67.5f else 66f, y, 25f, if (ui.paused) INK else WHITE, 2f); if (foot > y + 78) text(if (ui.paused) "Lanjut" else "Jeda", 66f, y + 45, 12.5f, WHITE, 600)
      text(if (ui.paused) "Lanjutannya masuk ke video yang sama" else about, 206f, foot, 13.5f, p.muted)
    }
    tap(30f, y - 34, 72f, 86f, if (ui.paused) "Lanjut merekam" else "Jeda") { host.pause() }
  }

  private fun Pen.filmTools(y: Float) {
    val f = ui.film; val list = ArrayList<Tool>()
    list += Tool("video", if (f == null) "Kualitas" else "${f.name} ${f.fps}", "Kualitas video, ${f?.name ?: ""} ${f?.fps ?: ""}", ui.quality) { host.toggle("quality") }
    if (ui.canSteady || ui.canLevel) { val up = f?.level == true; val free = f?.gimbal == true; val calm = f?.stable == true; list += Tool(if (up) "upright" else if (free) "gimbal" else "hand", if (up) "Kunci tegak" else if (free) "Gimbal" else if (calm) "Stabil" else "Tidak stabil", if (up) "Kunci tegak menyala" else if (free) "Gimbal menyala" else if (calm) "Penstabil menyala" else "Penstabil mati", up || free || calm) { host.steady() } }
    if (ui.hasTorch) list += Tool(if (ui.torch) "bolt" else "boltoff", if (ui.torch) "Nyala" else "Lampu", if (ui.torch) "Lampu menyala" else "Lampu mati", ui.torch) { host.torch() }
    list += Tool("more", "Lainnya", "Lainnya", ui.more) { host.more() }
    row(list, y, SOFT)
  }

  private fun Pen.qualities(vb: Float) {
    val f = ui.film ?: return; val h = 176f; val y = vb - h - 10; box(20f, y, 372f, h, 28f, SHEET)
    left("Resolusi", 38f, y + 30, 13.5f, SOFT, 500); text("Sekitar ${f.megaPerMinute} MB per menit", 374f, y + 30, 13f, SOFT, 400, Paint.Align.RIGHT)
    val sizes = listOf(720, 1080, 2160)
    segments(y + 42, sizes.map { if (it == 2160) "4K" else "${it}p" }, sizes.indexOf(f.size.height), sizes.map { it in ui.filmable }) { host.quality(sizes[it], f.fps) }
    val all = ui.filmable[f.size.height] ?: emptyList(); val tip = if (f.own) "${if (f.level) "Kunci tegak" else "Gimbal"} memakai 1080p 30" else if (f.size.height == 2160) "4K paling tinggi 30" else when (f.fps) { 24, 25 -> "Terasa seperti film"; 60 -> "Halus, butuh cahaya cukup"; else -> "Yang redup tidak dibuka HP ini" }
    val shown = if (!f.own && f.fps == 30 && f.size.height < 2160 && all.size == Films.FPS.size) "Cocok untuk sehari-hari" else tip
    left("Gambar per detik", 38f, y + 110, 13.5f, SOFT, 500); text(shown, 374f, y + 110, 13f, SOFT, 400, Paint.Align.RIGHT)
    segments(y + 122, Films.FPS.map { "$it" }, Films.FPS.indexOf(f.fps), Films.FPS.map { it in all }) { host.quality(f.size.height, Films.FPS[it]) }
  }
  private fun Pen.choices(vb: Float) { if (ui.mode == Mode.VIDEO) qualities(vb) else if (ui.mode == Mode.NIGHT) trails(vb) }
  /** Cahaya panjang: jenis dan lamanya. */
  private fun Pen.trails(vb: Float) {
    val h = 176f; val y = vb - h - 10; box(20f, y, 372f, h, 28f, SHEET); val times = listOf(5, 10, 20, 30)
    left("Cahaya panjang", 38f, y + 30, 13.5f, SOFT, 500); text(when (ui.trail) { 1 -> "Lampu yang lewat jadi garis"; 2 -> "Air dan awan jadi halus"; else -> "Foto malam biasa" }, 374f, y + 30, 13f, SOFT, 400, Paint.Align.RIGHT, 220f)
    segments(y + 42, listOf("Mati", "Jejak", "Air halus"), ui.trail, List(3) { true }) { host.trail(it, ui.trailTime) }
    left("Lamanya, dalam detik", 38f, y + 110, 13.5f, SOFT, 500); text("HP harus diam", 374f, y + 110, 13f, SOFT, 400, Paint.Align.RIGHT)
    segments(y + 122, times.map { "$it" }, if (ui.trail == 0) -1 else times.indexOf(ui.trailTime), List(4) { ui.trail > 0 }) { host.trail(ui.trail, times[it]) }
  }
  private fun Pen.segments(y: Float, names: List<String>, at: Int, able: List<Boolean>, pick: (Int) -> Unit) {
    val w = 336f / names.size; box(38f, y, 336f, 40f, 20f, 0x1FFFFFFF); if (at >= 0) box(38 + at * w + 2, y + 2, w - 4, 36f, 18f, WHITE)
    names.forEachIndexed { i, n -> text(n, 38 + (i + 0.5f) * w, y + 25.4f, 14.5f, if (i == at) INK else if (able[i]) WHITE else 0xFF6A6C73.toInt(), 600); if (able[i]) tap(38 + i * w, y - 3, w, 46f, n, i == at) { pick(i) } }
  }

  /** Ditanya sekali, di video pertama. */
  private fun Pen.voice(vy: Float) {
    taps.clear(); areas.clear(); box(0f, vy, 412f, height - vy, 0f, 0x80000000.toInt())
    val y = height - 372 - ui.bottom.coerceAtLeast(12f); box(10f, y, 392f, 360f, 30f, p.card)
    circle(206f, y + 58, 30f, p.wash); icon("mic", 206f, y + 58, 30f, p.link)
    text("Videonya mau bersuara?", 206f, y + 122, 21f, p.text, 600); text("Suara direkam hanya selama merekam video.", 206f, y + 151, 14f, p.muted, 400); text("Ditanya sekali, di video pertama.", 206f, y + 171, 14f, p.muted, 400)
    box(28f, y + 198, 356f, 54f, 27f, p.accent); text("Izinkan mikrofon", 206f, y + 231, 16f, WHITE, 600); tap(28f, y + 198, 356f, 54f, "Izinkan mikrofon") { host.voice(true) }
    box(28f, y + 264, 356f, 54f, 27f, p.tile); text("Rekam tanpa suara", 206f, y + 297, 16f, p.text, 600); tap(28f, y + 264, 356f, 54f, "Rekam tanpa suara") { host.voice(false) }
  }

  private fun Pen.countdown(vy: Float) {
    val y = vy + VH / 2
    box(0f, vy, 412f, VH, 24f, 0x47000000); pill(206f, vy + 14, if (ui.palmSeen) "palm" else "clock", if (ui.palmSeen) "Telapak terlihat, bersiap" else "Timer ${ui.countFrom} detik")
    circle(206f, y, 84f, GLASS); arc(206f, y, 84f, 0f, 360f * ui.count / ui.countFrom.coerceAtLeast(1), WHITE, 5f); text("${ui.count}", 206f, y + 36, 100f, WHITE, 600)
  }

  private fun Pen.histogram(x: Float, y: Float, w: Float, h: Float, v: FloatArray) {
    box(x, y, w, h, 14f, GLASS); val step = (w - 18) / v.size
    v.forEachIndexed { i, a -> val b = (a * (h - 18)).coerceAtLeast(1f); box(x + 9 + i * step, y + h - 9 - b, step - 0.8f, b, 0.8f, 0xE0FFFFFF.toInt()) }
  }

  // ---------- Pindah mode ----------

  /** Digeser ke kiri berarti mode di kanannya, seperti membalik halaman. Yang belum ada dilewati. */
  private fun swipe(d: Float, end: Boolean) {
    if (!end) { ui.slide = d.coerceIn(-70f, 70f); host.redraw(); return }
    ui.slide = 0f
    if (abs(d) >= 46) next(if (d < 0) 1 else -1)?.let { host.mode(it) }
    host.redraw()
  }
  private fun next(way: Int): Mode? { var i = ui.mode.ordinal + way; while (i in Mode.values().indices) { val m = Mode.values()[i]; if (m.ready) return m; i += way }; return null }

  private fun Pen.modes(y: Float) {
    val list = Mode.values(); val w = 374f / list.size
    box(16f, y, 380f, 46f, 23f, p.card)
    box(19 + pill.at * w, y + 3, w, 40f, 20f, 0x2BFFFFFF) // ikut jari, lalu meluncur ke mode barunya
    list.forEachIndexed { i, m ->
      text(m.title, 19 + w * (i + 0.5f), y + 28, 13.8f, tint(if (m.ready) p.muted else 0xFF6A6C73.toInt(), WHITE, 1 - abs(pill.at - i) * 1.4f), 600)
      tap(19 + w * i, y, w, 46f, if (m.ready) "Mode ${m.title}" else "Mode ${m.title}, belum ada di versi ini", m == ui.mode) { host.mode(m) }
    }
    areas.add(Area(16f, y - 4, 380f, 54f, dragX = ::swipe, fling = true))
  }

  // ---------- Panel Lainnya ----------

  private fun Pen.more(vb: Float) {
    val rows = ArrayList<Item>()
    rows += Item("grid", "Garis bantu", null, ui.grid) { host.toggle("grid") }
    if (ui.mode == Mode.VIDEO) rows += Item("mic", "Rekam suara", null, ui.sound) { host.toggle("sound") }
    else if (ui.front) rows += Item("flip", "Simpan seperti cermin", "Sama dengan yang tampil di layar", ui.mirror) { host.toggle("mirror") }
    else rows += Item("stack", if (ui.ability?.bracket == false) "Gabung 2 foto" else "Gabung 5 foto", "Lebih bersih, langit tidak putih polos", ui.stack) { host.toggle("stack") }
    if (ui.mode != Mode.VIDEO) {
      if (!ui.front && (ui.mode == Mode.PHOTO || ui.mode == Mode.PORTRAIT) && ui.canQuick) rows += Item("bolt", "Jepret tanpa jeda", "Momen saat ditekan langsung dipakai", ui.quick) { host.toggle("quick") }
      if (ui.canMaker) rows += Item("phone", "${if (ui.mode == Mode.PHOTO) "HDR" else ui.mode.title} dari ${Extra.maker}", "Fotonya diolah HP, bukan Olyzano Cam", ui.maker) { host.toggle("maker") }
      if (ui.mode == Mode.PHOTO) rows += Item("scan", "Pindai dokumen", "Tombolnya muncul saat kertas terlihat", ui.seekPaper) { host.toggle("paper") }
      if (ui.mode != Mode.MANUAL) rows += Item("palm", "Telapak tangan", "Angkat telapak, lalu hitung mundur", ui.palm) { host.toggle("palm") }
      rows += Item("clock", "Cap waktu", null, ui.stampTime) { host.toggle("time") }
      rows += Item("pin", "Cap lokasi", "Nama tempatnya dicari layanan lokasi HP", ui.stampPlace) { host.toggle("place") }
    }
    if (ui.hasLink) rows += Item("watch", "Kendali dari jam", if (ui.wristOn) "Jam tersambung lewat Olyzano Link" else "Buka Kamera di app Olyzano Link di jam", ui.wrist) { host.toggle("wrist") }
    rows += Item("bolt", "Pintasan di panel atas", "Buka kamera sekali ketuk dari app mana pun", null) { host.tile() }
    rows += Item("phone", "Cek kamera HP", "Yang dibuka HP untuk Olyzano Cam", null) { host.open(Page.CHECK) }
    // Barisnya dirapatkan jika semuanya tidak muat di atas tombol
    val sum = rows.sumOf { it.tall.toDouble() }.toFloat(); val k = ((vb - 26 - ui.top - 8) / sum).coerceIn(0.7f, 1f); val h = sum * k + 16; var y = vb - h - 10
    box(20f, y, 372f, h, 28f, SHEET); y += 8
    rows.forEachIndexed { i, r ->
      if (i > 0) stroke(40f, y, 372f, y, 0x1AFFFFFF, 1f)
      val tall = r.tall * k; val m = y + tall / 2
      icon(r.icon, 51f, m, 21f, WHITE)
      left(r.title, 76f, m + if (r.hint == null) 5f else -3f, 14.5f, WHITE, 600, 230f); r.hint?.let { left(it, 76f, m + 16, 12.5f, SOFT, 400, 234f) }
      if (r.on != null) switch(372f, m, r.on) else icon("next", 363f, m, 18f, SOFT)
      tap(20f, y, 372f, tall, r.title, r.on, r.click); y += tall
    }
  }
  private class Item(val icon: String, val title: String, val hint: String?, val on: Boolean?, val click: () -> Unit) { val tall get() = if (hint == null) 52f else 62f }

  // ---------- Hasil ----------

  /** t: 0 fotonya masih di pratinjau kecil, 1 sudah penuh. */
  private fun result(pen: Pen, t: Float) = with(pen) {
    val s = ui.shown ?: if (ui.page == Page.RESULT) null else kept; val vy = viewTop(ui.top); val vb = vy + VH; val k = ((height - vb) / SPAN).coerceIn(0.72f, 1.12f)
    fun at(y: Float) = vb + (y - 595.3f) * k
    val live = t >= 1f && s?.video == true && ui.shown === s && ui.reel?.seen == true // videonya tampil dari balik layar ini
    if (live) around(0f, vy, 412f, VH, 24f, Color.BLACK) else faded(t * 2) { box(0f, 0f, 412f, height, 0f, Color.BLACK) } // kameranya hilang dulu, baru isi halaman ini muncul
    val small = if (ui.place == 0) ui.thumb else null
    if (t < 1f || s == null) { // fotonya membesar dari pratinjau, atau mengecil kembali ke sana
      val sy = at(716f); val x = mix(38f, 0f, t); val y = mix(sy - 28, vy, t); val w = mix(56f, 412f, t); val h = mix(56f, VH, t); val r = mix(17f, 24f, t); val b = s?.picture ?: small
      inside(x, y, w, h, r) { faded(t) { box(x, y, w, h, 0f, 0xFF0B0B0C.toInt()) }; b?.let { growing(it, x, y, w, h, t) } }
      if (b == null) text("Membuka foto", 206f, vy + VH / 2, 15f, p.muted)
      if (s == null) { faded(t) { round("back", 34f, vy + 32, "Kembali ke kamera") { host.back() } }; return@with }
    } else inside(0f, vy, 412f, VH, 24f) {
      val x0 = strip.at; if (s.video) host.follow(s.dx + x0, s.dy, s.zoom)
      if (!live) box(0f, vy, 412f, VH, 0f, 0xFF0B0B0C.toInt())
      if (!live) s.picture?.let { photo(it, 0f, vy, 412f, VH, s.zoom, s.dx + x0, s.dy, whole = true) }
      if (x0 > 0.5f) ui.before?.let { photo(it, x0 - SPACE, vy, 412f, VH, whole = true) }; if (x0 < -0.5f) ui.after?.let { photo(it, x0 + SPACE, vy, 412f, VH, whole = true) }
      if (s.video && ui.reel?.playing != true) { circle(206f + x0, vy + VH / 2, 36f, GLASS); icon("play", 209f + x0, vy + VH / 2, 32f, WHITE, 2f) }
      s.single?.let { one -> if (s.compare) {
        val x = 412 * s.split
        inside(0f, vy, x, VH, 0f) { box(0f, vy, x, VH, 0f, 0xFF0B0B0C.toInt()); photo(one, 0f, vy, 412f, VH, s.zoom, s.dx, s.dy, whole = true) }
        stroke(x, vy, x, vb, WHITE, 2.4f); circle(x, vy + 330, 22f, WHITE); icon("back", x - 8.5f, vy + 330, 16f, INK, 2.4f); icon("next", x + 8.5f, vy + 330, 16f, INK, 2.4f)
        if (s.split > 0.32f) pill(66f, vb - 48, null, if (s.blur != null) "Tanpa buram" else "1 jepretan"); if (s.split < 0.66f) pill(342f, vb - 48, null, if (s.blur != null) "Potret" else "${s.merged} digabung")
      } }
    }
    val late = (t - 0.45f) / 0.55f; if (late > 0) faded(late) { frameOf(s, vy, vb, ::at) } else ghost { faded(0f) { frameOf(s, vy, vb, ::at) } }
    if (said.at > 0.004f && !s.compare) faded(said.at) { pill(206f, vb - 48, null, note) }
    if (s.more) details(s, vb); if (s.asking) ask(s)
  }

  /** Semua di sekeliling foto hasil. */
  private fun Pen.frameOf(s: Shown, vy: Float, vb: Float, at: (Float) -> Float) {
    areas.add(Area(0f, vy, 412f, VH, tap = if (s.video) { _, _ -> host.play() } else null,
      pinch = { g -> s.zoom = (s.zoom * g).coerceIn(1f, 6f); s.keep(); if (s.zoom > 1.5f && !s.sharp && !s.video) { s.sharp = true; host.closer() }; host.redraw() },
      dragX = { d, end -> if (s.zoom > 1.01f || s.compare) pan(s, d, end, true) else slide(d, end) }, fling = s.zoom <= 1.01f && !s.compare,
      dragY = { d, end -> if (s.zoom > 1.01f) pan(s, d, end, false) else if (end && d > 90) host.back() }))
    if (s.video && ui.reel?.playing != true) tap(156f, vy + VH / 2 - 50, 100f, 100f, "Putar video") { host.play() }
    round("back", 34f, vy + 32, "Kembali ke kamera") { host.back() }
    if (s.single != null) { val on = s.compare; circle(378f, vy + 32, 22f, if (on) WHITE else GLASS); icon("compare", 378f, vy + 32, 22f, if (on) INK else WHITE, 1.9f); tap(354f, vy + 8, 48f, 48f, if (s.blur != null) "Bandingkan tanpa buram" else "Bandingkan dengan 1 jepretan", on) { s.compare = !on; host.redraw() } }
    val gx = if (s.single != null) 326f else 378f; round("grid", gx, vy + 32, "Buka di Galeri HP") { host.gallery() }; if (!s.video) round("scan", gx - 52, vy + 32, "Jadikan dokumen") { host.paper() }
    left(s.title, 20f, at(632f), 18f, p.text, 600, 280f); if (ui.many > 1) text("${ui.place + 1} dari ${ui.many}", 392f, at(632f), 13.5f, p.muted, 500, Paint.Align.RIGHT); left(s.where, 20f, at(655f), 13.5f, p.muted, 400, 372f)
    box(20f, at(674f), 372f, 58f, 20f, p.card)
    val depth = s.blur; val reel = if (s.video) ui.reel?.takeIf { it.long > 0 && !it.failed } else null
    if (depth != null) { icon("lens", 47f, at(674f) + 29, 21f, p.text); box(72f, at(674f) + 27, 236f, 4f, 2f, 0x33FFFFFF); box(72f, at(674f) + 27, 236f * depth, 4f, 2f, WHITE); circle(72 + 236f * depth, at(674f) + 29, 11f, WHITE); text("${(depth * 100).roundToInt()}%", 374f, at(674f) + 34, 14.5f, p.text, 600, Paint.Align.RIGHT)
      areas.add(Area(20f, at(674f) - 4, 372f, 66f, tap = { x, _ -> host.blur((x - 72) / 236, true) }, dragX = { d, end -> if (from.isNaN()) from = depth; host.blur(from + d / 236, end); if (end) from = Float.NaN })) }
    else if (reel != null) {
      val now = reel.at; val part = (now.toFloat() / reel.long).coerceIn(0f, 1f); val y = at(674f) + 29; icon(if (reel.playing) "pause" else "play", 47f, y, 22f, p.text, 2f); tap(24f, y - 26, 46f, 52f, if (reel.playing) "Jeda video" else "Lanjut memutar") { host.play() }
      text(time(now / 1000), 90f, y + 5, 13.5f, p.text, 600); text(time((reel.long + 500) / 1000), 366f, y + 5, 13.5f, p.muted, 500); box(120f, y - 2, 212f, 4f, 2f, 0x33FFFFFF); box(120f, y - 2, 212f * part, 4f, 2f, WHITE); circle(120 + 212f * part, y, 9f, WHITE)
      areas.add(Area(108f, y - 30, 236f, 60f, tap = { x, _ -> host.seek(((x - 120) / 212 * reel.long).toInt().coerceIn(0, reel.long), true) }, dragX = { d, end -> if (from.isNaN()) from = part; host.seek(((from + d / 212).coerceIn(0f, 1f) * reel.long).toInt(), end); if (end) from = Float.NaN }))
    } else s.facts.forEachIndexed { i, f -> text(f, 20 + 372f / s.facts.size * (i + 0.5f), at(674f) + 34, 14.5f, p.text, 600, max = 372f / s.facts.size - 6) }
    val acts = listOfNotNull(Triple("monitor", "Ke laptop") { host.laptop() }, Triple("share", "Bagikan") { host.share() }, if (s.video) null else Triple("shield", "Amankan") { host.guard() }, Triple("info", "Rincian") { s.more = !s.more; host.redraw() }, Triple("trash", "Hapus") { s.asking = true; host.redraw() })
    acts.forEachIndexed { i, (icon, said, click) -> val gap = if (acts.size > 4) 78f else 96f; val x = 206 + (i - (acts.size - 1) / 2f) * gap; val y = at(782f); val c = if (icon == "trash") p.bad else p.text
      circle(x, y, 27f, p.card); icon(icon, x, y, 24f, c); text(said, x, y + 45, 13f, c); tap(x - gap / 2 + 1, y - 30, gap - 2, 82f, said, null, click) }
  }

  /** Menggeser ke foto lain. Di ujung, fotonya hanya ikut sedikit lalu kembali. */
  private fun slide(d: Float, end: Boolean) {
    val way = if (d < 0) 1 else -1; val there = ui.place + way in 0 until ui.many
    val x = if (there) d.coerceIn(-412f, 412f) else d * 0.25f
    if (!end) strip.snap(x) else if (there && abs(d) > 96) { val from = strip.at; host.step(way); strip.snap(from + way * SPACE); strip.to = 0f } else strip.to = 0f
    host.redraw()
  }
  private fun Shown.keep() { val m = (zoom - 1) * 206; val n = (zoom - 1) * VH / 2; dx = dx.coerceIn(-m, m); dy = dy.coerceIn(-n, n) }
  private fun pan(s: Shown, d: Float, end: Boolean, x: Boolean) {
    if (from.isNaN()) from = if (s.zoom > 1.01f) (if (x) s.dx else s.dy) else s.split
    if (s.zoom > 1.01f) { if (x) s.dx = from + d else s.dy = from + d; s.keep() } else if (x && s.compare) s.split = (from + d / 412).coerceIn(0.03f, 0.97f)
    if (end) from = Float.NaN
    host.redraw()
  }
  private fun Pen.round(icon: String, x: Float, y: Float, label: String, click: () -> Unit) { circle(x, y, 22f, GLASS); icon(icon, x - 1, y, 22f, WHITE, 2f); tap(x - 24, y - 24, 48f, 48f, label, null, click) }

  private fun Pen.details(s: Shown, vb: Float) {
    val h = s.details.size * 27f + 30; val y = vb - h - 10
    box(20f, y, 372f, h, 26f, SHEET)
    s.details.forEachIndexed { i, (a, b) -> left(a, 40f, y + 33 + i * 27, 13.5f, SOFT, 500, 130f); text(b, 372f, y + 33 + i * 27, 13.5f, WHITE, 600, Paint.Align.RIGHT, 210f) }
    tap(20f, y, 372f, h, "Tutup rincian") { s.more = false; host.redraw() }
  }

  private fun Pen.ask(s: Shown) {
    taps.clear(); areas.clear()
    box(0f, 0f, 412f, height, 0f, 0x80000000.toInt())
    val y = height - 232 - ui.bottom.coerceAtLeast(12f)
    box(12f, y, 388f, 220f, 28f, p.card)
    text(if (s.video) "Hapus video ini?" else "Hapus foto ini?", 206f, y + 44, 20f, p.text, 600); text((if (s.video) "Video" else "Foto") + " dihapus dari galeri HP dan tidak bisa kembali.", 206f, y + 70, 13.5f, p.muted, 400, max = 350f)
    box(28f, y + 92, 356f, 50f, 25f, p.bad); text(if (s.video) "Hapus video" else "Hapus foto", 206f, y + 122.5f, 15.5f, INK, 600); tap(28f, y + 92, 356f, 50f, "Hapus foto") { host.delete() }
    box(28f, y + 152, 356f, 50f, 25f, p.tile); text("Batal", 206f, y + 182.5f, 15.5f, p.text, 600); tap(28f, y + 152, 356f, 50f, "Batal") { s.asking = false; host.redraw() }
  }

  // ---------- Bagikan aman ----------

  /** Salinan yang akan dibagikan: apa yang ditutup, dan watermarknya. */
  private fun safe(pen: Pen) = with(pen) {
    val s = ui.safe; val vy = viewTop(ui.top); val under = maxOf(14f, ui.bottom + 8); val tall = minOf(VH, height - vy - 226 - under); val vb = vy + tall; val room = height - vb - under > 262 // layar pendek: fotonya yang mengalah
    box(0f, 0f, 412f, height, 0f, Color.BLACK); if (s == null) return@with
    val b = s.picture; val z = minOf(412f / b.width, tall / b.height); val x0 = 206 - b.width * z / 2; val y0 = vy + tall / 2 - b.height * z / 2; val ready = s.progress >= 1f
    inside(0f, vy, 412f, tall, 24f) { box(0f, vy, 412f, tall, 0f, 0xFF0B0B0C.toInt()); photo(b, 0f, vy, 412f, tall, whole = true); guarded(s, x0, y0, z)
      for (c in s.covers) if (!s.shut(c) && (c.own || if (c.face) s.faces else s.numbers)) tilted(c.spot, x0, y0, z, WHITE) // dibuka sendiri: garisnya tetap terlihat supaya bisa ditutup lagi
      s.draft?.let { tilted(it, x0, y0, z, p.link) } }
    round("back", 34f, vy + 32, "Kembali ke foto") { host.back() }
    if (!ready) { val said = if (s.progress < 0.2f) "Mencari wajah" else "Mencari nomor, ${(s.progress * 100).roundToInt()}%"; pill(206f, vy + 16, "shield", said) }
    var sx = Float.NaN; var sy = 0f; var dx = 0f; var dy = 0f
    areas.add(Area(0f, vy, 412f, tall, tap = { x, y -> val px = (x - x0) / z; val py = (y - y0) / z; s.covers.lastOrNull { it.spot.has(px, py, 14 / z) && (it.own || if (it.face) s.faces else s.numbers) }?.let { if (it.own) s.covers = s.covers - it else it.off = !it.off; host.redraw() } }, draw = { x, y, end ->
      if (sx.isNaN()) { sx = x; sy = y }; dx = x; dy = y; val l = ((minOf(sx, dx) - x0) / z).coerceIn(0f, b.width.toFloat()); val r = ((maxOf(sx, dx) - x0) / z).coerceIn(0f, b.width.toFloat()); val t = ((minOf(sy, dy) - y0) / z).coerceIn(0f, b.height.toFloat()); val q = ((maxOf(sy, dy) - y0) / z).coerceIn(0f, b.height.toFloat())
      val spot = Spot((l + r) / 2, (t + q) / 2, r - l, q - t); if (!end) s.draft = spot else { s.draft = null; if (ready && spot.w * z > 10 && spot.h * z > 6) host.cover(spot) }; host.redraw() }))

    val faces = s.covers.count { it.face }; val numbers = s.covers.count { !it.face && !it.own }
    fun said(n: Int, wait: Boolean) = if (n > 0) "$n ditutup" else if (wait) "Dicari" else "Tidak ada"
    val tiles = listOf(
      Tile("user", "Wajah", if (faces > 0 && !s.faces) "Dibiarkan" else said(faces, s.progress < 0.2f), s.faces && faces > 0) { s.faces = !s.faces; host.redraw() },
      Tile("hash", "Nomor", if (numbers > 0 && !s.numbers) "Dibiarkan" else said(numbers, !ready), s.numbers && numbers > 0) { s.numbers = !s.numbers; host.redraw() },
      Tile("type", "Watermark", if (s.mark) Guard.TONES[s.tone] else "Mati", s.mark) { if (!s.mark) { s.mark = true; s.tone = 0; if (s.text.isBlank()) host.mark() } else if (s.tone < 2) s.tone++ else s.mark = false; host.redraw() })
    tiles.forEachIndexed { i, t -> val x = 16 + i * 128f; val y = vb + 10; box(x, y, 124f, 62f, 20f, if (t.on) p.wash else p.card); icon(t.icon, x + 24, y + 31, 21f, if (t.on) p.link else p.muted); left(t.title, x + 43, y + 27, 13.5f, if (t.on) p.link else p.text, 600, 78f); left(t.hint, x + 43, y + 45, 12f, p.muted, 500, 78f); tap(x, y, 124f, 62f, "${t.title}, ${t.hint}", t.on, t.click) }
    val y = vb + 82; box(16f, y, 380f, 46f, 18f, p.card); left(s.text.ifBlank { "Tulis watermark" }, 34f, y + 28.5f, 14.5f, if (s.mark) p.text else p.muted, 500, 270f); text("Ubah", 378f, y + 28.5f, 14f, p.link, 600, Paint.Align.RIGHT); tap(16f, y, 380f, 46f, "Ubah tulisan watermark") { host.mark() }
    text(if (s.failed) "Pencari otomatisnya gagal. Tutup sendiri dengan jari." else "Seret jari untuk menutup bagian lain. Ketuk untuk membuka.", 206f, y + 70, 13f, if (s.failed) p.bad else p.muted, 400, max = 380f)
    val by = y + 90; val on = ready && !s.sending
    box(16f, by, 380f, 54f, 27f, if (on) p.accent else p.card); text(if (s.sending) "Menyiapkan salinan" else if (!ready) "Tunggu, sedang diperiksa" else "Bagikan salinan", 206f, by + 33, 16f, if (on) WHITE else p.muted, 600); if (on) tap(16f, by, 380f, 54f, "Bagikan salinan") { host.send() }
    if (room) text("Periksa dulu gambarnya. Foto aslinya tidak berubah.", 206f, by + 76, 13f, p.muted, 400, max = 380f)
    if (this@Screens.said.at > 0.004f) faded(this@Screens.said.at) { pill(206f, vb - 48, null, note) }
  }
  private class Tile(val icon: String, val title: String, val hint: String, val on: Boolean, val click: () -> Unit)
  private fun Pen.tilted(s: Spot, x: Float, y: Float, z: Float, color: Int) = moved(x + s.x * z, y + s.y * z, 1f, 0f, 0f, Math.toDegrees(s.angle.toDouble()).toFloat()) { frame(-s.w * z / 2, -s.h * z / 2, s.w * z, s.h * z, 5f, color, 1.8f) }

  // ---------- Pindai dokumen ----------

  private fun scan(pen: Pen) = with(pen) {
    val d = ui.sheaf; val vy = viewTop(ui.top); box(0f, 0f, 412f, height, 0f, Color.BLACK); round("back", 34f, vy + 26, if (d?.draft != null) "Batal mengatur tepi" else "Kembali ke kamera") { host.back() }
    val slip = d?.now; if (d == null || slip == null) return@with
    val foot = height - maxOf(10f, ui.bottom + 2); val top = vy + 60; val q = d.draft
    if (q != null) {
      left("Atur tepi", 70f, vy + 33, 18f, p.text, 600, 260f)
      val end = foot - 116; val b = slip.small; val z = minOf(388f / b.width, (end - top) / b.height); val w = b.width * z; val h = b.height * z; val x0 = 206 - w / 2; val y0 = (top + end) / 2 - h / 2
      photo(b, x0, y0, w, h, whole = true)
      for (i in 0..3) { val j = (i + 1) % 4; stroke(x0 + q.x[i] * w, y0 + q.y[i] * h, x0 + q.x[j] * w, y0 + q.y[j] * h, if (q.sane) p.link else p.bad, 2.6f) }
      for (i in 0..3) { circle(x0 + q.x[i] * w, y0 + q.y[i] * h, 11f, 0x66FFFFFF); hoop(x0 + q.x[i] * w, y0 + q.y[i] * h, 11f, WHITE, 2.4f) }
      var held = -1; var sx = 0f; var sy = 0f; var ox = 0f; var oy = 0f // sudut terdekat ikut bergeser, jadi jarinya tidak perlu menutupi sudutnya
      areas.add(Area(0f, vy + 50, 412f, end - vy - 40, draw = { x, y, _ ->
        if (held < 0) { held = (0..3).minByOrNull { val a = x0 + q.x[it] * w - x; val c = y0 + q.y[it] * h - y; a * a + c * c }!!; sx = x; sy = y; ox = q.x[held]; oy = q.y[held] }
        q.x[held] = (ox + (x - sx) / w).coerceIn(0f, 1f); q.y[held] = (oy + (y - sy) / h).coerceIn(0f, 1f); host.redraw() }))
      text("Seret sudutnya ke ujung kertas", 206f, end + 34, 13.5f, p.muted, 400)
      box(16f, foot - 62, 184f, 52f, 26f, p.card); text("Batal", 108f, foot - 30.5f, 15.5f, p.text, 600); tap(16f, foot - 62, 184f, 52f, "Batal") { host.edges(false) }
      box(212f, foot - 62, 184f, 52f, 26f, if (q.sane) p.accent else p.card); text("Pakai", 304f, foot - 30.5f, 15.5f, if (q.sane) WHITE else p.muted, 600); if (q.sane) tap(212f, foot - 62, 184f, 52f, "Pakai tepi ini") { host.edges(true) }
      return@with
    }
    val n = d.slips.size; left(if (n > 1) "Dokumen, $n halaman" else "Dokumen", 70f, vy + 33, 18f, p.text, 600, 230f)
    text("Tambah", 392f, vy + 32, 14.5f, p.link, 600, Paint.Align.RIGHT); tap(316f, vy + 2, 90f, 48f, "Tambah halaman") { host.addPage() }
    val ay = foot - 52; val ty = ay - 116; val sy = if (n > 1) ty - 56 else ay - 102; val end = sy - 14
    slip.view.let { b -> if (b == null) text("Merapikan halaman", 206f, (top + end) / 2, 15f, p.muted) else { val z = minOf(372f / b.width, (end - top) / b.height); val w = b.width * z; val h = b.height * z; val x = 206 - w / 2 + strip.at; val y = (top + end) / 2 - h / 2; inside(x, y, w, h, 8f) { photo(b, x, y, w, h, whole = true) } } }
    areas.add(Area(0f, top, 412f, end - top, dragX = { m, done -> val to = d.at + if (m < 0) 1 else -1; if (!done) strip.snap(if (to in d.slips.indices) m else m * 0.25f) else { if (to in d.slips.indices && abs(m) > 80) host.leaf(to); strip.to = 0f }; host.redraw() }, fling = true))
    circle(376f, end - 26, 22f, GLASS); icon("crop", 376f, end - 26, 21f, WHITE, 1.9f); tap(352f, end - 50, 48f, 48f, "Atur tepi") { host.edges(null) }
    circle(36f, end - 26, 22f, GLASS); icon("turn", 36f, end - 26, 21f, WHITE, 1.9f); tap(12f, end - 50, 48f, 48f, "Putar halaman") { host.turnPage() }
    val looks = listOf(Scan.Look.PLAIN, Scan.Look.CLEAN, Scan.Look.INK); box(38f, sy, 336f, 42f, 21f, p.card)
    looks.forEachIndexed { i, k -> val x = 42 + i * 109.3f; val on = k == d.look; if (on) box(x, sy + 4, 109.3f, 34f, 17f, p.wash); text(k.title, x + 54.6f, sy + 26, 13.5f, if (on) p.link else p.muted, 600, max = 102f); tap(x, sy - 3, 109.3f, 48f, k.title, on) { host.dress(k) } }
    if (n > 1) { val from = (d.at - 3).coerceIn(0, maxOf(0, n - 7)); val seen = minOf(7, n)
      for (i in 0 until seen) { val at = from + i; val x = 206 + (i - (seen - 1) / 2f) * 52 - 21; val on = at == d.at; inside(x, ty, 42f, 56f, 7f) { box(x, ty, 42f, 56f, 0f, p.card); (d.slips[at].view ?: d.slips[at].small).let { photo(it, x, ty, 42f, 56f) } }; if (on) frame(x - 2, ty - 2, 46f, 60f, 9f, p.link, 2.4f); tap(x - 4, ty - 3, 50f, 62f, "Halaman ${at + 1}", on) { host.leaf(at) } } }
    if (d.working >= 0) { box(20f, ay - 30, 372f, 60f, 22f, p.card); text("Membuat PDF, ${(d.working * 100).roundToInt()}%", 206f, ay + 5, 15f, p.text, 600) }
    else listOf(Triple("monitor", "Ke laptop") { host.laptop() }, Triple("share", "Bagikan") { host.sharePdf() }, Triple("archive", "Simpan PDF") { host.savePdf() }, Triple("trash", "Hapus") { host.dropPage() }).forEachIndexed { i, (icon, said, click) -> val x = 206 + (i - 1.5f) * 94; val c = if (icon == "trash") p.bad else p.text
      circle(x, ay - 12, 26f, p.card); icon(icon, x, ay - 12, 23f, c); text(said, x, ay + 32, 13f, c); tap(x - 46, ay - 42, 92f, 82f, if (icon == "trash") "Hapus halaman ini" else said, null, click) }
    if (this@Screens.said.at > 0.004f) faded(this@Screens.said.at) { pill(206f, end - 44, null, note) }
  }

  // ---------- Cek kamera HP ----------

  private fun check(pen: Pen) = with(pen) {
    val a = ui.ability; val shift = maxOf(0f, ui.top + 6 - 46)
    box(0f, 0f, 412f, height, 0f, p.window)
    circle(38f, 74 + shift, 22f, p.card); icon("back", 37f, 74 + shift, 21f, p.text); tap(14f, 50 + shift, 48f, 48f, "Kembali ke kamera") { host.back() }
    left("Cek kamera HP", 74f, 82 + shift, 22f, p.text, 600, 220f)
    if (a == null) { text("Membaca kemampuan kamera", 206f, height / 2, 15f, p.muted); return@with }
    text("Salin laporan", 392f, 80 + shift, 14f, p.link, 600, Paint.Align.RIGHT); tap(286f, 50 + shift, 112f, 48f, "Salin laporan") { host.copyReport() }
    val foot = height - maxOf(36.7f, ui.bottom + 14) - 54
    val squeeze = maxOf(0f, 802 + shift - foot) // layar pendek: gambar HP-nya yang mengalah
    val hero = maxOf(104f, 250 - squeeze); var y = 110 + shift
    box(16f, y, 380f, hero, 26f, p.wash)
    if (hero > 200) inside(16f, y, 380f, hero - 108, 0f) { back(206f, y + 102, listOf("0,5×" to a.wide, "1×" to true)) }
    text(if (a.full) "Semua kontrol terbuka" else "Kamera utama siap dipakai", 206f, y + hero - 66, 21f, p.text, 600)
    text(if (a.bracket) "Lima jepretan digabung jadi satu foto" else "Olyzano Cam memakai jalur cadangan", 206f, y + hero - 40, 14f, p.muted, 400)
    y += hero + 12
    val rows = listOf(
      Line("archive", "Foto mentah (RAW)", if (a.raw) "Dibuka untuk app lain" else "Tidak dibuka untuk app lain", a.raw),
      Line("dial", "ISO dan rana", if (a.manual) "Bisa diatur sendiri" else "Diatur HP, terang tetap bisa digeser", a.manual),
      Line("lens", "Lensa lebar 0,5×", if (a.wide) "Dibuka, tombol 0,5 tampil" else "Tombol 0,5 disembunyikan", a.wide),
      Line("video", "Video", a.videoLine, true))
    box(16f, y, 380f, rows.size * 62f + 12, 22f, p.card)
    rows.forEachIndexed { i, r ->
      val m = y + 6 + i * 62 + 31; if (i > 0) stroke(34f, m - 31, 378f, m - 31, p.line, 1f)
      circle(55f, m, 21f, if (r.ok) p.wash else p.tile); icon(r.icon, 55f, m, 21f, if (r.ok) p.link else p.muted)
      left(r.title, 90f, m - 4, 15.5f, p.text, 600, 250f); left(r.hint, 90f, m + 15, 13f, p.muted, 400, 256f)
      icon(if (r.ok) "check" else "close", 367f, m, if (r.ok) 21f else 19f, if (r.ok) p.good else p.muted, 2f)
    }
    y += rows.size * 62f + 24
    if (y + 140 < foot + 8) {
      box(16f, y, 380f, 140f, 22f, p.card); left("Cara memotret di HP ini", 34f, y + 31, 14f, p.muted, 600)
      circle(55f, y + 86, 21f, p.wash); icon("stack", 55f, y + 86, 21f, p.link)
      left(if (a.bracket) "5 foto jadi 1" else "2 foto jadi 1", 90f, y + 73, 15.5f, p.text, 600)
      lines(if (a.bracket) "Dari gelap ke terang. Mode Malam memakai ${Bracket.NIGHT} foto yang sama terang." else "Satu biasa, satu gelap supaya langitnya tidak putih polos.", 90f, y + 92, 13f, p.muted, 280f, 18f)
    }
    button(foot, "Mulai memotret") { host.back() }
    if (said.at > 0.004f) faded(said.at) { pill(206f, foot - 44, null, note) }
  }
  private class Line(val icon: String, val title: String, val hint: String, val ok: Boolean)

  /** Punggung HP. Lensa yang dibuka untuk app menyala biru. */
  private fun Pen.back(x: Float, y: Float, lens: List<Pair<String, Boolean>>) {
    box(x - 62, y - 84, 124f, 190f, 26f, p.card); frame(x - 62, y - 84, 124f, 190f, 26f, p.outline, 3f)
    lens.forEachIndexed { i, (said, on) ->
      val cy = y - 46 + i * 48
      if (on) { circle(x - 34, cy, 16.5f, p.accent); hoop(x - 34, cy, 7f, WHITE, 2.2f) } else hoop(x - 34, cy, 15.5f, p.muted, 1.8f)
      left(said, x - 6, cy + 5, 14f, if (on) p.text else p.muted, 600)
    }
  }

  private fun Pen.button(y: Float, said: String, click: () -> Unit) { box(16f, y, 380f, 54f, 27f, p.accent); text(said, 206f, y + 33, 16f, WHITE, 600); tap(16f, y, 380f, 54f, said, null, click) }

  private fun permission(pen: Pen) = with(pen) {
    box(0f, 0f, 412f, height, 0f, p.window); val m = height * 0.37f
    circle(206f, m, 62f, p.wash); icon("camera", 206f, m, 60f, p.link, 1.5f)
    text("Izin kamera belum aktif", 206f, m + 114, 23f, p.text, 600)
    text("Izinkan kamera supaya bidikannya tampil.", 206f, m + 147, 15f, p.muted, 400); text("Foto disimpan di galeri HP-mu.", 206f, m + 170, 15f, p.muted, 400)
    button(height - maxOf(102f, ui.bottom + 70), "Izinkan kamera") { host.allow() }
  }
}
