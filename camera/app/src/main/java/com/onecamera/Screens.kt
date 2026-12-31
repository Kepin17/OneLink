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
    panel.to = if (ui.more) 1f else 0f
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
    if (still) for (g in listOf(leaf, pill, tools, panel, lift, veil, turn, press, pop, aim, said)) g.snap(g.to)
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
  private fun one(pen: Pen, which: Page, t: Float) { palette(which)?.let { pen.p = it }; when (which) { Page.CAMERA -> camera(pen); Page.RESULT -> result(pen, t); Page.CHECK -> check(pen); Page.PERMISSION -> permission(pen) } }

  // ---------- Kamera ----------

  private fun camera(pen: Pen) = with(pen) {
    val vy = viewTop(ui.top); val vb = vy + VH; val k = ((height - vb) / SPAN).coerceIn(0.72f, 1.12f)
    fun at(y: Float) = vb + (y - 595.3f) * k // letak di rancangan ke layar ini
    val busy = ui.total > 0 || ui.count > 0
    around(0f, vy, 412f, VH, 24f, Color.BLACK)
    if (ui.problem != null) { box(0f, vy, 412f, VH, 24f, p.window); icon("camera", 206f, vy + VH / 2 - 40, 46f, p.muted, 1.4f); lines(ui.problem!!, 206f, vy + VH / 2 + 16, 15f, p.text, 300f, 22f, Paint.Align.CENTER)
      box(121f, vy + VH / 2 + 92, 170f, 46f, 23f, WHITE); text("Salin laporan", 206f, vy + VH / 2 + 120, 15f, INK, 600); tap(121f, vy + VH / 2 + 91, 170f, 48f, "Salin laporan") { host.copyReport() } }
    else if (veil.at > 0.004f && look != null) faded(veil.at) { box(0f, vy, 412f, VH, 24f, 0xFF0B0B0C.toInt()) }

    if (!busy && ui.problem == null) areas.add(Area(0f, vy, 412f, VH,
      tap = { x, y -> if (ui.more || ui.light) closePanels() else host.focus(x / 412, (y - vy) / VH, false) },
      hold = { x, y -> host.focus(x / 412, (y - vy) / VH, true) },
      dragX = ::swipe, fling = true,
      dragY = { d, end -> if (ui.focus != null && ui.evs.size > 1) { if (from.isNaN()) from = ui.ev; host.ev((from - d / 60f).coerceIn(ui.evs.first(), ui.evs.last())); if (end) from = Float.NaN } },
      pinch = { s -> host.zoom((ui.zoom * s).coerceIn(ui.zooms.first(), ui.zoomMax), false) }))

    if (ui.grid && ui.problem == null) for (i in 1..2) { val g = 0x59FFFFFF; stroke(412f * i / 3, vy + 1, 412f * i / 3, vb - 1, g, 1f); stroke(1f, vy + VH * i / 3, 411f, vy + VH * i / 3, g, 1f) }
    ui.focus?.let { if (!busy) faded(aim.at) { reticle(it, vy, mix(1.3f, 1f, aim.at)) } }
    top(vy)
    if (ui.mode == Mode.MANUAL) ui.bars?.let { faded(tools.at) { histogram(12f, vy + 14, 104f, 58f, it) } }
    if (ui.count > 0) countdown(vy)
    else if (!busy && ui.problem == null) {
      if (panel.at < 0.98f) faded(1 - panel.at) { zoom(vb - 30 - 86 * lift.at, !ui.more) }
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
      else -> faded(tools.at) { moved(way * (1 - tools.at) * 30, 0f) { if (ui.mode == Mode.MANUAL) params(at(628f)) else tools(at(628f)) } }
    }
    // Pratinjau foto terakhir, tombol jepret, dan tukar kamera
    val sy = at(716f)
    faded(if (busy) 0.32f else 1f) {
      ui.thumb?.let { b -> moved(0f, 0f, pop.at, 66f, sy) {
        inside(38f, sy - 28, 56f, 56f, 17f) { photo(b, 38f, sy - 28, 56f, 56f); if (ui.merging >= 0) box(38f, sy - 28, 56f, 56f, 0f, 0x80000000.toInt()) }
        if (ui.merging >= 0) { hoop(66f, sy, 16f, 0x4DFFFFFF, 3.5f); arc(66f, sy, 16f, 0f, 360 * ui.merging.coerceAtLeast(0.03f), WHITE, 3.5f) }
        else frame(38f, sy - 28, 56f, 56f, 17f, 0x38FFFFFF, 1f) }
      } ?: box(38f, sy - 28, 56f, 56f, 17f, p.card)
      if (ui.canFlip) { circle(346f, sy, 28f, if (ui.front) p.wash else p.card); moved(0f, 0f, 1f, 346f, sy, turn.at % 360) { icon("flip", 346f, sy, 25f, if (ui.front) p.link else p.text) } }
    }
    if (!busy && ui.thumb != null) tap(38f, sy - 28, 56f, 56f, if (ui.merging >= 0) "Foto terakhir, sedang digabung" else "Lihat foto terakhir") { host.open(Page.RESULT) }
    if (!busy && ui.canFlip) tap(318f, sy - 28, 56f, 56f, if (ui.front) "Pakai kamera belakang" else "Pakai kamera depan") { host.flip() }
    shutter(sy)
    if (busy) { if (ui.count > 0) text("Ketuk silang untuk batal", 206f, at(815f), 13.5f, p.muted) else if (ui.mode == Mode.NIGHT) text("Tahan HP, jangan digeser", 206f, at(815f), 13.5f, p.muted) }
    else modes(at(787f))
    if (!busy && ui.bottom < 34 && at(858f) < height - 22) text("Geser gambar untuk pindah mode", 206f, at(858f), 13f, p.muted)
    if (panel.at > 0.004f && !busy) faded(panel.at) { moved(0f, (1 - panel.at) * 28) { if (ui.more) more(vb) else ghost { more(vb) } } }
    if (said.at > 0.004f) faded(said.at) { val y = if (ui.more) vy + 58 else if (ui.light || ui.mode == Mode.MANUAL) vb - 180 else vb - 100; pill(206f, y + (1 - said.at) * 10, null, note) }
  }

  private fun pick(i: Int) { if (ui.mode == Mode.MANUAL) host.dial(ui.dial, i) else ui.evs.getOrNull(i)?.let(host::ev) }

  private fun closePanels() { if (ui.more) host.more() else host.light() }

  private fun Pen.top(vy: Float) {
    val (icon, said) = when {
      ui.problem != null || ui.count > 0 -> return
      ui.total > 1 -> "hand" to if (ui.mode == Mode.NIGHT) "Tahan HP, jangan digeser" else "Tahan HP sebentar"
      ui.total == 1 -> return
      ui.merging >= 0 -> "stack" to "Menggabungkan foto"
      ui.focus?.locked == true -> "lock" to "Fokus dan terang dikunci"
      ui.mode == Mode.NIGHT -> "moon" to if (ui.shots > 1) "${ui.shots} foto jadi 1, tahan HP" else "Mode Malam"
      ui.front -> "user" to "Kamera depan"
      ui.mode == Mode.MANUAL -> return
      ui.shots > 1 -> "stack" to "${ui.shots} foto jadi 1"
      else -> return
    }
    pill(206f, vy + 14, icon, said)
  }

  private fun Pen.reticle(f: Focus, vy: Float, size: Float) {
    val x = (f.x * 412).coerceIn(52f, 360f); val y = vy + (f.y * VH).coerceIn(52f, VH - 52); val r = 42f * size
    for ((color, width) in listOf(0x73000000 to 4.2f, (if (f.locked) p.link else WHITE) to 2.2f)) for (sx in listOf(-1, 1)) for (sy in listOf(-1, 1)) {
      arc(x + sx * (r - 13), y + sy * (r - 13), 13f, if (sx > 0) (if (sy > 0) 90f else 0f) else (if (sy > 0) 180f else 270f), (if (sx > 0) (if (sy > 0) 90f else 0f) else (if (sy > 0) 180f else 270f)) + 90, color, width)
      stroke(x + sx * r, y + sy * (r - 13), x + sx * r, y + sy * 16f, color, width); stroke(x + sx * (r - 13), y + sy * r, x + sx * 16f, y + sy * r, color, width)
    }
    if (ui.evs.size < 2 || ui.light) return
    val bx = if (x > 300) x - 98 else x + 54; val by = y.coerceIn(vy + 130, vy + VH - 100)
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
    if (ui.evs.size > 1) list += Tool("sun", if (abs(ui.ev) < 0.05f) "Terang" else Values.evLabel((ui.ev * 10).roundToInt() / 10f), "Atur terang", ui.light) { host.light() }
    list += Tool("more", "Lainnya", "Lainnya", ui.more) { host.more() }
    val gap = 296.1f / 3; val x0 = 206 - gap * (list.size - 1) / 2
    list.forEachIndexed { i, t ->
      val x = x0 + i * gap
      if (t.on) box(x - 40, y - 26, 80f, 52f, 18f, p.wash)
      icon(t.icon, x, y - 8, 22f, if (t.on) p.link else p.text); text(t.said, x, y + 17.5f, 12f, if (t.on) p.link else p.muted, if (t.on) 600 else 500, max = 78f)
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
    if (n == 1) hoop(206f, y, 41f, WHITE, 5f)
    else { val gap = if (n > 6) 13f else 15f; val step = 360f / n; val spin = if (ui.total == 0) (1 - tools.at) * -50f * way else 0f
      faded(if (ui.total == 0) mix(0.25f, 1f, tools.at) else 1f) { for (i in 0 until n) arc(206f, y, 41f, i * step + gap / 2 + spin, (i + 1) * step - gap / 2 + spin, if (ui.total == 0) LADDER[if (ui.mode == Mode.NIGHT) 3 else i * 4 / (n - 1)] else if (i < ui.done) p.link else 0xFF3C3E44.toInt(), 5.5f) } }
    val r = 31.5f * (1 - 0.09f * press.at)
    if (ui.count > 0) { circle(206f, y, 31.5f, p.card); icon("close", 206f, y, 30f, WHITE, 2f) } else circle(206f, y, r, if (ui.total > 0) SOFT else WHITE)
    if (ui.total == 0) tap(160f, y - 46, 92f, 92f, if (ui.count > 0) "Batal" else "Ambil foto") { host.shutter() }
  }

  private fun Pen.countdown(vy: Float) {
    val y = vy + VH / 2
    box(0f, vy, 412f, VH, 24f, 0x47000000); pill(206f, vy + 14, "clock", "Timer ${ui.timer} detik")
    circle(206f, y, 84f, GLASS); arc(206f, y, 84f, 0f, 360f * ui.count / ui.timer.coerceAtLeast(1), WHITE, 5f); text("${ui.count}", 206f, y + 36, 100f, WHITE, 600)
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
    if (ui.front) rows += Item("flip", "Simpan seperti cermin", "Sama dengan yang tampil di layar", ui.mirror) { host.toggle("mirror") }
    else rows += Item("stack", if (ui.ability?.bracket == false) "Gabung 2 foto" else "Gabung 5 foto", "Lebih bersih, langit tidak putih polos", ui.stack) { host.toggle("stack") }
    rows += Item("phone", "Cek kamera HP", "Yang dibuka HP untuk One Camera", null) { host.open(Page.CHECK) }
    val h = rows.sumOf { it.tall.toDouble() }.toFloat() + 16; var y = vb - h - 10
    box(20f, y, 372f, h, 28f, SHEET); y += 8
    rows.forEachIndexed { i, r ->
      if (i > 0) stroke(40f, y, 372f, y, 0x1AFFFFFF, 1f)
      val m = y + r.tall / 2
      icon(r.icon, 51f, m, 21f, WHITE)
      left(r.title, 76f, m + if (r.hint == null) 5f else -3f, 14.5f, WHITE, 600, 230f); r.hint?.let { left(it, 76f, m + 16, 12.5f, SOFT, 400, 234f) }
      if (r.on != null) switch(372f, m, r.on) else icon("next", 363f, m, 18f, SOFT)
      tap(20f, y, 372f, r.tall, r.title, r.on, r.click); y += r.tall
    }
  }
  private class Item(val icon: String, val title: String, val hint: String?, val on: Boolean?, val click: () -> Unit) { val tall get() = if (hint == null) 52f else 62f }

  // ---------- Hasil ----------

  /** t: 0 fotonya masih di pratinjau kecil, 1 sudah penuh. */
  private fun result(pen: Pen, t: Float) = with(pen) {
    val s = ui.shown ?: if (ui.page == Page.RESULT) null else kept; val vy = viewTop(ui.top); val vb = vy + VH; val k = ((height - vb) / SPAN).coerceIn(0.72f, 1.12f)
    fun at(y: Float) = vb + (y - 595.3f) * k
    faded(t * 2) { box(0f, 0f, 412f, height, 0f, Color.BLACK) } // kameranya hilang dulu, baru isi halaman ini muncul
    val small = ui.thumb
    if (t < 1f || s == null) { // fotonya membesar dari pratinjau, atau mengecil kembali ke sana
      val sy = at(716f); val x = mix(38f, 0f, t); val y = mix(sy - 28, vy, t); val w = mix(56f, 412f, t); val h = mix(56f, VH, t); val r = mix(17f, 24f, t); val b = s?.picture ?: small
      inside(x, y, w, h, r) { faded(t) { box(x, y, w, h, 0f, 0xFF0B0B0C.toInt()) }; b?.let { growing(it, x, y, w, h, t) } }
      if (b == null) text("Membuka foto", 206f, vy + VH / 2, 15f, p.muted)
      if (s == null) { faded(t) { round("back", 34f, vy + 32, "Kembali ke kamera") { host.back() } }; return@with }
    } else inside(0f, vy, 412f, VH, 24f) {
      box(0f, vy, 412f, VH, 0f, 0xFF0B0B0C.toInt())
      s.picture?.let { photo(it, 0f, vy, 412f, VH, s.zoom, s.dx, s.dy, whole = true) }
      s.single?.let { one -> if (s.compare) {
        val x = 412 * s.split
        inside(0f, vy, x, VH, 0f) { box(0f, vy, x, VH, 0f, 0xFF0B0B0C.toInt()); photo(one, 0f, vy, 412f, VH, s.zoom, s.dx, s.dy, whole = true) }
        stroke(x, vy, x, vb, WHITE, 2.4f); circle(x, vy + 330, 22f, WHITE); icon("back", x - 8.5f, vy + 330, 16f, INK, 2.4f); icon("next", x + 8.5f, vy + 330, 16f, INK, 2.4f)
        if (s.split > 0.32f) pill(66f, vb - 48, null, "1 jepretan"); if (s.split < 0.66f) pill(342f, vb - 48, null, "${s.merged} digabung")
      } }
    }
    val late = (t - 0.45f) / 0.55f; if (late > 0) faded(late) { frameOf(s, vy, vb, ::at) } else ghost { faded(0f) { frameOf(s, vy, vb, ::at) } }
    if (s.more) details(s, vb); if (s.asking) ask(s)
  }

  /** Semua di sekeliling foto hasil. */
  private fun Pen.frameOf(s: Shown, vy: Float, vb: Float, at: (Float) -> Float) {
    areas.add(Area(0f, vy, 412f, VH,
      pinch = { g -> s.zoom = (s.zoom * g).coerceIn(1f, 6f); s.keep(); if (s.zoom > 1.5f && !s.sharp) { s.sharp = true; host.closer() }; host.redraw() },
      dragX = { d, end -> pan(s, d, end, true) }, dragY = { d, end -> pan(s, d, end, false) }))
    round("back", 34f, vy + 32, "Kembali ke kamera") { host.back() }
    if (s.single != null) { val on = s.compare; circle(378f, vy + 32, 22f, if (on) WHITE else GLASS); icon("compare", 378f, vy + 32, 22f, if (on) INK else WHITE, 1.9f); tap(354f, vy + 8, 48f, 48f, "Bandingkan dengan 1 jepretan", on) { s.compare = !on; host.redraw() } }
    left(s.title, 20f, at(632f), 18f, p.text, 600, 372f); left(s.where, 20f, at(655f), 13.5f, p.muted, 400, 372f)
    box(20f, at(674f), 372f, 58f, 20f, p.card)
    s.facts.forEachIndexed { i, f -> text(f, 20 + 372f / s.facts.size * (i + 0.5f), at(674f) + 34, 14.5f, p.text, 600, max = 372f / s.facts.size - 6) }
    val acts = listOf(Triple("share", "Bagikan") { host.share() }, Triple("grid", "Galeri") { host.gallery() }, Triple("info", "Rincian") { s.more = !s.more; host.redraw() }, Triple("trash", "Hapus") { s.asking = true; host.redraw() })
    acts.forEachIndexed { i, (icon, said, click) -> val x = 62 + i * 96f; val y = at(782f); val c = if (icon == "trash") p.bad else p.text
      circle(x, y, 27f, p.card); icon(icon, x, y, 24f, c); text(said, x, y + 45, 13f, c); tap(x - 44, y - 30, 88f, 82f, said, null, click) }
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
    text("Hapus foto ini?", 206f, y + 44, 20f, p.text, 600); text("Foto dihapus dari galeri HP dan tidak bisa kembali.", 206f, y + 70, 13.5f, p.muted, 400, max = 350f)
    box(28f, y + 92, 356f, 50f, 25f, p.bad); text("Hapus foto", 206f, y + 122.5f, 15.5f, INK, 600); tap(28f, y + 92, 356f, 50f, "Hapus foto") { host.delete() }
    box(28f, y + 152, 356f, 50f, 25f, p.tile); text("Batal", 206f, y + 182.5f, 15.5f, p.text, 600); tap(28f, y + 152, 356f, 50f, "Batal") { s.asking = false; host.redraw() }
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
    text(if (a.bracket) "Lima jepretan digabung jadi satu foto" else "One Camera memakai jalur cadangan", 206f, y + hero - 40, 14f, p.muted, 400)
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
