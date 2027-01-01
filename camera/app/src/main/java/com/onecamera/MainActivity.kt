package com.onecamera

import android.Manifest
import android.animation.ValueAnimator
import android.app.Activity
import android.app.StatusBarManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CameraMetadata
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.os.Process
import android.os.SystemClock
import android.provider.Settings
import android.util.Size
import android.view.KeyEvent
import android.view.OrientationEventListener
import android.view.PixelCopy
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.view.animation.DecelerateInterpolator
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import java.util.concurrent.Executors
import kotlin.math.abs
import kotlin.math.pow

/** Satu-satunya layar. Menyambungkan kamera (Cam), penggabung (Merge), penyimpanan (Store), dan gambar layar (Screens). */
class MainActivity : Activity(), Host, Cam.Listener, SurfaceHolder.Callback {
  private val main = Handler(Looper.getMainLooper())
  private val ui = Ui()
  private val screens = Screens(ui, this, ::palette)
  private lateinit var stage: Stage
  private lateinit var finder: SurfaceView // gambar kamera. Punya jalur sendiri ke layar, jadi 30 gambar per detik tidak membebani tampilan app
  private lateinit var cam: Cam
  private lateinit var store: Store
  private lateinit var where: Place
  private lateinit var manager: CameraManager
  private val prefs by lazy { getSharedPreferences("setelan", MODE_PRIVATE) }
  private var lens: Lens? = null
  private var onWide = false // lensa lebar yang punya kamera sendiri
  private var last: Uri? = null
  private var held = 0
  private var awake = false
  private var sensor: OrientationEventListener? = null
  private var backCall: Any? = null
  private lateinit var screen: android.view.TextureView // video yang diputar di halaman hasil
  private lateinit var wall: android.view.View // latar di belakang video yang tidak memenuhi kotaknya, supaya kameranya tidak mengintip
  private lateinit var reel: Reel
  private var tall = false // bidikan 16:9 untuk video

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    manager = getSystemService(CameraManager::class.java); cam = Cam(applicationContext, manager, this); store = Store(applicationContext)
    ui.flash = Flash.values()[prefs.getInt("kilat", 0).coerceIn(0, 2)]; ui.timer = prefs.getInt("timer", 0); ui.grid = prefs.getBoolean("garis", false); ui.stack = prefs.getBoolean("gabung", true); ui.quick = prefs.getBoolean("tanpa.jeda", true); ui.mirror = prefs.getBoolean("cermin", true); ui.sound = prefs.getBoolean("suara", true)
    ui.blur = prefs.getInt("buram", 60); ui.trailTime = prefs.getInt("jejak", 10); ui.palm = prefs.getBoolean("telapak", false); ui.seekPaper = prefs.getBoolean("kertas", true); ui.wrist = prefs.getBoolean("jam", false); called(intent); ui.stampTime = prefs.getBoolean("cap.waktu", false); where = Place(this) { redraw() }; ui.stampPlace = prefs.getBoolean("cap.lokasi", false) && where.allowed()
    screens.still = !ValueAnimator.areAnimatorsEnabled()

    finder = SurfaceView(this).also { it.holder.addCallback(this) }
    stage = Stage(this, { palette(ui.page) }, screens::draw)
    screen = android.view.TextureView(this).apply { visibility = android.view.View.GONE }; wall = android.view.View(this).apply { setBackgroundColor(0xFF0B0B0C.toInt()); visibility = android.view.View.GONE }; reel = Reel(this, screen, PLAY) { playing() }; ui.reel = reel
    val root = object : ViewGroup(this) {
      override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
        val w = r - l; val unit = w / 412f; val top = (Screens.viewTop(ui.top) * unit).toInt()
        finder.layout(0, top, w, top + if (tall) w * 16 / 9 else w * 4 / 3); stage.layout(0, 0, w, b - t); wall.layout(0, top, w, top + w * 4 / 3); val m = boxed(w); val y = (Screens.viewTop(ui.top) * unit + Screens.VH * unit / 2).toInt(); screen.layout(w / 2 - m.first / 2, y - m.second / 2, w / 2 + m.first / 2, y + m.second / 2)
      }
      override fun onMeasure(w: Int, h: Int) {
        val x = MeasureSpec.getSize(w); val y = MeasureSpec.getSize(h); setMeasuredDimension(x, y)
        finder.measure(MeasureSpec.makeMeasureSpec(x, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(if (tall) x * 16 / 9 else x * 4 / 3, MeasureSpec.EXACTLY)); stage.measure(MeasureSpec.makeMeasureSpec(x, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(y, MeasureSpec.EXACTLY)); boxed(x).let { screen.measure(MeasureSpec.makeMeasureSpec(it.first, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(it.second, MeasureSpec.EXACTLY)) }
      }
    }
    root.setBackgroundColor(Color.BLACK); root.addView(finder); root.addView(wall); root.addView(screen); root.addView(stage)
    root.setOnApplyWindowInsetsListener { v, i ->
      val bars = i.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout()); val unit = (v.width.takeIf { it > 0 } ?: resources.displayMetrics.widthPixels) / 412f
      ui.top = bars.top / unit; ui.bottom = bars.bottom / unit; root.requestLayout(); redraw(); i
    }
    window.setDecorFitsSystemWindows(false)
    setContentView(root)
    sensor = object : OrientationEventListener(this) { override fun onOrientationChanged(d: Int) { if (d != ORIENTATION_UNKNOWN) held = ((d + 45) / 90 * 90) % 360 } }

    if (granted()) enter() else { ui.page = Page.PERMISSION; if (state == null) requestPermissions(arrayOf(Manifest.permission.CAMERA), 1) }
    redraw()
  }

  /** Ukuran video di layar: utuh di dalam kotak foto 3:4. */
  private fun boxed(w: Int): Pair<Int, Int> { if (reel.wide == 0) return w to w * 4 / 3; val k = minOf(w.toFloat() / reel.wide, w * 4 / 3f / reel.tall); return (reel.wide * k).toInt() to (reel.tall * k).toInt() }

  private fun granted() = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
  private fun night() = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
  /** Layar kamera dan hasil selalu gelap supaya warna foto tidak tertipu. Halaman lain mengikuti HP. */
  private fun palette(page: Page) = if (page == Page.CAMERA || page == Page.RESULT || page == Page.SAFE || page == Page.SCAN || night()) Look.DARK else Look.LIGHT

  /** Izin sudah ada: baca kemampuan HP. Pertama kali dibuka, hasilnya ditampilkan dulu. */
  private fun enter() {
    if (ui.page == Page.PERMISSION) { ui.page = if (prefs.getBoolean("dicek", false)) Page.CAMERA else Page.CHECK; prefs.edit().putBoolean("dicek", true).apply() }
    if (last == null) IO.execute { val u = store.last(); val b = u?.let(store::small); main.post { if (last == null && u != null) { last = u; ui.thumb = b; redraw() } } }
    turn()
  }

  override fun onResume() { super.onResume(); awake = true; sensor?.enable(); if (granted()) { enter(); start() } else ui.page = Page.PERMISSION; redraw(); main.post(tick); main.post(watching); main.post(spotting); ui.hasLink = Wrist.installed(this); if (ui.wrist) join(); if (ui.stampPlace) where.look() }
  override fun onNewIntent(i: Intent) { super.onNewIntent(i); called(i); if (awake) { if (ui.wrist) join(); if (granted()) start() } }
  override fun onPause() { super.onPause(); awake = false; main.removeCallbacks(reporting); wrist.close(); reel.pause(); sensor?.disable(); stopCount(); main.removeCallbacks(tick); main.removeCallbacks(watching); main.removeCallbacks(spotting); where.quit(); PALM.execute { hands?.close(); hands = null }; main.removeCallbacks(retry); tries = 0; cam.stop() }
  override fun onDestroy() { main.removeCallbacksAndMessages(null); reel.close(); cam.stop(); super.onDestroy() }
  override fun onRequestPermissionsResult(code: Int, names: Array<out String>, results: IntArray) {
    if (code == 3) { ui.stampPlace = where.allowed(); prefs.edit().putBoolean("cap.lokasi", ui.stampPlace).apply(); if (ui.stampPlace) where.look() else say("Tanpa izin lokasi, tempatnya tidak ditulis"); return redraw() }
    if (code == 2) { if (!micGranted()) say("Tanpa izin mikrofon, videonya tanpa suara"); return redraw() }
    if (granted()) { enter(); start() }; redraw() }

  override fun allow() {
    if (shouldShowRequestPermissionRationale(Manifest.permission.CAMERA) || !prefs.getBoolean("ditanya", false)) { prefs.edit().putBoolean("ditanya", true).apply(); requestPermissions(arrayOf(Manifest.permission.CAMERA), 1) }
    else startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null))) // sudah ditolak dua kali: hanya bisa dari Setelan
  }

  // ---------- Kamera ----------

  override fun surfaceCreated(h: SurfaceHolder) = Unit
  override fun surfaceChanged(h: SurfaceHolder, format: Int, w: Int, height: Int) = cam.show(h.surface, w, height)
  override fun surfaceDestroyed(h: SurfaceHolder) = cam.show(null, 0, 0)

  /** Membaca lensa dari sistem bisa lambat saat pertama kali, jadi tidak dikerjakan di thread utama. */
  private var reading = false
  private fun read() {
    if (reading) return; reading = true
    IO.execute {
      val e = runCatching { Probe.load(manager) }.exceptionOrNull(); val a = runCatching { Probe.ability() }.onFailure { Crash.note("kemampuan HP tidak terbaca", it) }.getOrNull()
      main.post {
        reading = false; ui.ability = a; ui.canFlip = Probe.back != null && Probe.front != null
        if (e != null) { Crash.note("lensa tidak terbaca", e); failed("Kamera HP tidak bisa dibaca.", true) } else if (Probe.back == null && Probe.front == null) { Crash.note("daftar kamera kosong"); failed("HP tidak menampilkan kameranya ke app ini.", true) } else start()
        redraw()
      }
    }
  }

  /** Kameranya tidak boleh menjatuhkan app: yang gagal selalu jadi pesan di layar. */
  private fun start() { main.removeCallbacks(retry); runCatching(::prepare).onFailure { Crash.note("kamera gagal disiapkan", it); cam.stop(); failed("Kamera HP tidak bisa dibuka.", true) } }

  private fun prepare() {
    if (!awake || !granted()) return; ui.live = false
    if (Probe.back == null && Probe.front == null) return read()
    val l = (if (ui.front) Probe.front else Probe.back) ?: Probe.back ?: Probe.front!!; ui.front = l.front
    ui.problem = null; ui.focus = null; lens = l
    // Kunci tegak menyempitkan pandangan, jadi lensa lebar dipakai lebih awal supaya 1x tetap terasa 1x
    val video = ui.mode == Mode.VIDEO; val lock = prefs.getBoolean("tegak", false); val crop = if (lock) Level.CROP else Level.GIMBAL; val want = video && !l.front && (lock || prefs.getBoolean("gimbal", false)) && Rig.sense(this) != null; if (want && ui.zoom < 1f) ui.zoom = 1f
    val other = if (l.wide != null) Probe.wide else null; onWide = other != null && ui.zoom / (if (want && other.films.canLevel) crop else 1f) < 0.95f
    var used = if (onWide) other!! else l; ui.canLevel = !l.front && used.films.canLevel && Rig.sense(this) != null; val level = want && ui.canLevel; ui.narrow = if (level) crop else 1f
    val low = if (l.wide != null) 0.5f else l.zooms?.lower ?: 1f
    ui.zooms = listOfNotNull(if (low < 0.9f && !level) (if (low in 0.45f..0.62f) 0.5f.coerceAtLeast(low) else low) else null, 1f, 2f)
    ui.zoomMax = (l.zooms?.upper ?: 4f).coerceIn(2f, 10f)
    val top = l.evRange.last * l.evStep; ui.evs = if (l.evStep > 0) Values.evs(maxOf(-3f, l.evRange.first * l.evStep), minOf(3f, top)) else listOf(0f)
    if (ui.dials.isEmpty() || dialsFor != l.id) { dialsFor = l.id; ui.dials = dials(l); ui.dial = 0 }
    val films = used.films
    ui.filmable = films.able; ui.hasTorch = l.flash; ui.film = if (level) Film(Size(1920, 1080), 30, false, lock, !lock) else if (video) films.pick(prefs.getInt("tinggi", 1080), prefs.getInt("fps", 30), prefs.getBoolean("stabil", true)) else null
    ui.canSteady = ui.film?.let { films.canSteady(it.size.height, it.fps) } == true
    if (video && ui.film == null) return failed("Kamera ini tidak bisa merekam video dari app lain.", false)
    // Bentuk bidikannya baru diganti setelah tirainya menutup, supaya gambar terakhir tidak terlihat melar
    val extra = if (video) null else makerOf(used, ui.mode); ui.canMaker = !video && Extra.of(used, ui.mode) != null; ui.maker = extra != null; inUse = extra
    val size = if (level) Cam.UPRIGHT else if (video) used.wideView else extra?.preview ?: used.preview; main.removeCallbacks(shape); main.postDelayed(shape.also { shaped = size to video }, if (tall != video) 110 else 0)
    wish(); cam.start(used, used.id, ui.film, extra); redraw()
  }
  private var dialsFor = ""
  private var inUse: Extra? = null
  /** Mode pabrikan dipakai sendiri di Malam jika HP membukanya, karena sensornya bisa dibaca lebih dalam daripada yang boleh app lain. Di mode lain hanya jika dinyalakan. */
  private fun makerOf(l: Lens, m: Mode) = if (m == Mode.NIGHT && ui.trail > 0 || ui.adding || !prefs.getBoolean("pabrikan.${m.name}", m == Mode.NIGHT)) null else Extra.of(l, m)
  override fun refused(extra: Extra) { lens?.let { Extra.refuse(if (onWide) Probe.wide ?: it else it, extra) }; say("Mode dari ${Extra.maker} ditolak HP, memakai cara Olyzano Cam"); start() }
  override fun made(jpeg: ByteArray, meta: Meta, lens: Lens) {
    ui.total = 0; ui.merging = 0.5f; ui.working = ""; redraw(); val o = order; val at = System.currentTimeMillis(); val turn = Turn.upright(lens.sensor, turned, lens.front)
    if (o.sheet) return enter(Scan.LENS * ui.zoom, null) { store.paper(jpeg, turn, it) }
    WORK.execute {
      val lines = listOfNotNull(if (o.time) store.clock(at) else null, o.place); val r = runCatching { store.keep(jpeg, turn, meta, Note(1, 1, 0, null, lines).toString(), at, if (lines.isEmpty()) null else { pic -> Guard.stamp(pic, lines) }).let { it to store.small(it) } }
      main.post { ui.merging = -1f; r.onSuccess { (u, b) -> taken++; last = u; ui.thumb = b }.onFailure { Crash.note("foto gagal disimpan", it); say("Foto tidak bisa disimpan") }; redraw() }
    }
  }
  private var shaped: Pair<Size, Boolean>? = null
  private val shape = Runnable { val (size, video) = shaped ?: return@Runnable; if (tall != video) { tall = video; finder.requestLayout() }; finder.holder.setFixedSize(size.width, size.height) } // ukuran gambar kamera, bukan ukuran di layar

  private var tries = 0
  private val retry = Runnable { start() }
  override fun ready(lens: Lens) { ui.problem = null; tries = 0; redraw(); if (ui.grip != Grip.NONE && !ui.rolling) roll() }
  override fun live() { ui.live = true; redraw() }
  override fun failed(reason: String, again: Boolean) {
    ui.problem = reason; ui.live = false; ui.total = 0; if (!ui.rolling) ui.grip = Grip.NONE; stopCount(); redraw()
    // Baru kembali dari app kamera lain: kameranya sering baru bebas setelah sebentar
    if (again && awake && tries < 4) main.postDelayed(retry, 400L shl tries++)
  }

  /** Menyusun permintaan kamera dari keadaan layar. */
  private fun wish() {
    val l = lens ?: return; val w = cam.wish; val manual = ui.mode == Mode.MANUAL
    ui.hasFlash = l.flash && (ui.mode == Mode.PHOTO || ui.mode == Mode.PORTRAIT); w.torch = ui.torch && ui.mode == Mode.VIDEO
    ui.canQuick = l.swift; w.ring = ringing(); if (ui.maker) ui.hasFlash = false
    w.zoom = (if (onWide) ui.zoom / 0.5f else ui.zoom) / ui.narrow
    w.flash = if (ui.hasFlash) ui.flash else Flash.OFF
    w.ev = if (manual) pick("Terang")?.let { evs.getOrNull(it - 1) } ?: 0f else ui.ev
    w.iso = if (manual) pick("ISO")?.let { isos.getOrNull(it - 1) } else null
    w.timeNs = if (manual) pick("Rana")?.let { times.getOrNull(it - 1) }?.let { 1_000_000_000L / it } else null
    if (w.iso == null || w.timeNs == null) { w.iso = null; w.timeNs = null }
    w.far = if (manual) pick("Fokus")?.let { fars.getOrNull(it - 1) }?.let { if (it == 0) 0f else 100f / it } else null
    w.white = if (manual) whites.getOrNull(pick("Warna") ?: 0)?.first ?: CameraMetadata.CONTROL_AWB_MODE_AUTO else CameraMetadata.CONTROL_AWB_MODE_AUTO
  }
  /** Hanya selama membidik. Saat melihat foto, kameranya boleh lebih santai. */
  private fun ringing() = !ui.maker && ui.quick && ui.stack && !ui.front && !ui.adding && ui.page == Page.CAMERA && (ui.mode == Mode.PHOTO || ui.mode == Mode.PORTRAIT)
  private fun sync() { wish(); cam.apply(); redraw() }

  // ---------- Penggaris Manual ----------

  private var isos = emptyList<Int>(); private var times = emptyList<Int>(); private var fars = emptyList<Int>(); private var evs = emptyList<Float>(); private var whites = emptyList<Pair<Int, String>>()
  private fun pick(name: String) = ui.dials.firstOrNull { it.name == name }?.at?.takeIf { it > 0 }

  private fun dials(l: Lens): List<Dial> {
    isos = if (l.manual) Values.iso(l.iso!!) else emptyList(); times = if (l.manual) Values.time(l.time!!) else emptyList()
    fars = if (CameraMetadata.CONTROL_AF_MODE_OFF in l.focus && l.far > 0) Values.far(l.far) else emptyList(); evs = ui.evs.filter { it != 0f }.let { if (it.isEmpty()) it else ui.evs }
    whites = listOf(CameraMetadata.CONTROL_AWB_MODE_AUTO to "Auto", CameraMetadata.CONTROL_AWB_MODE_INCANDESCENT to "Bohlam", CameraMetadata.CONTROL_AWB_MODE_FLUORESCENT to "Neon", CameraMetadata.CONTROL_AWB_MODE_DAYLIGHT to "Cerah", CameraMetadata.CONTROL_AWB_MODE_CLOUDY_DAYLIGHT to "Awan").filter { it.first == CameraMetadata.CONTROL_AWB_MODE_AUTO || it.first in l.white }
    return listOfNotNull(
      if (isos.isNotEmpty()) Dial("ISO", listOf("Auto") + isos.map { "$it" }) else null, if (times.isNotEmpty()) Dial("Rana", listOf("Auto") + times.map(Values::timeLabel)) else null,
      if (fars.isNotEmpty()) Dial("Fokus", listOf("Auto") + fars.map(Values::farLabel)) else null, if (whites.size > 1) Dial("Warna", whites.map { it.second }) else null,
      if (evs.isNotEmpty()) Dial("Terang", listOf("Auto") + evs.map(Values::evLabel)) else null)
  }

  override fun dial(which: Int, at: Int) {
    val d = ui.dials.getOrNull(which) ?: return; ui.dial = which; if (d.at == at) return redraw()
    d.at = at
    // ISO dan rana selalu manual berdua: yang belum dipilih memakai nilai yang sedang dipakai HP
    val iso = ui.dials.firstOrNull { it.name == "ISO" }; val time = ui.dials.firstOrNull { it.name == "Rana" }; val ev = ui.dials.firstOrNull { it.name == "Terang" }
    if (iso != null && time != null) when (d) {
      iso, time -> if (at == 0) { iso.at = 0; time.at = 0 } else { ev?.at = 0; cam.metered()?.let { (i, t) ->
        if (iso.at == 0) iso.at = 1 + isos.indices.minBy { abs(isos[it] - i) }; if (time.at == 0) time.at = 1 + times.indices.minBy { abs(1e9 / times[it] - t) } } }
      ev -> if (at > 0) { iso.at = 0; time.at = 0 }
    }
    stage.performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK); sync()
  }

  /** Beberapa kali per detik di mode Manual: histogram dari gambar yang tampil. Disalin oleh sistem di belakang layar, jadi layar tidak menunggu. */
  private val tick = object : Runnable {
    private val small = Bitmap.createBitmap(48, 64, Bitmap.Config.ARGB_8888); private val px = IntArray(48 * 64); private var copying = false
    override fun run() {
      if (ui.mode == Mode.MANUAL && ui.page == Page.CAMERA && ui.live && ui.count == 0 && !copying && finder.holder.surface.isValid) runCatching {
        copying = true
        PixelCopy.request(finder, small, { done -> val v = if (done == PixelCopy.SUCCESS) count() else null; main.post { copying = false; if (v != null && ui.mode == Mode.MANUAL) { ui.bars = v; redraw() } } }, Cam.back)
      }.onFailure { copying = false }
      main.postDelayed(this, 400)
    }
    private fun count(): FloatArray {
      small.getPixels(px, 0, 48, 0, 0, 48, 64); val v = FloatArray(26)
      for (c in px) v[((Color.red(c) * 77 + Color.green(c) * 150 + Color.blue(c) * 29) shr 8) * 26 / 256]++
      val top = v.sorted()[23].coerceAtLeast(1f); for (i in v.indices) v[i] = (v[i] / top).coerceAtMost(1f); return v
    }
  }

  // ---------- Tombol di layar ----------

  override fun redraw() = stage.postInvalidateOnAnimation()
  private fun say(s: String) { ui.note = s; redraw(); main.removeCallbacks(quiet); main.postDelayed(quiet, 2000) }
  private val quiet = Runnable { ui.note = null; redraw() }

  override fun mode(m: Mode) {
    if (!m.ready) return say("${m.title} belum ada di versi ini")
    if (m == ui.mode || ui.rolling || cam.busy) return redraw()
    val at = (if (onWide) Probe.wide else null) ?: lens; val again = m == Mode.VIDEO || ui.mode == Mode.VIDEO || at != null && makerOf(at, m) !== inUse; ui.mode = m; ui.more = false; ui.light = false; ui.quality = false; ui.torch = false; ui.bars = null; dropFocus(); stage.performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK)
    if (again) start() else sync()
  }
  override fun flip() { if (cam.busy) return; zoomer?.cancel(); ui.front = !ui.front; ui.zoom = 1f; onWide = false; ui.ev = 0f; ui.more = false; ui.light = false; start() }
  override fun flash() { ui.flash = Flash.values()[(ui.flash.ordinal + 1) % 3]; prefs.edit().putInt("kilat", ui.flash.ordinal).apply(); sync() }
  override fun timer() { ui.timer = when (ui.timer) { 0 -> 3; 3 -> 5; 5 -> 10; else -> 0 }; prefs.edit().putInt("timer", ui.timer).apply(); redraw() }
  override fun light() { ui.light = !ui.light; ui.more = false; ui.quality = false; if (ui.light) dropFocus(); redraw() }
  override fun more() { ui.more = !ui.more; ui.light = false; ui.quality = false; redraw() }
  override fun toggle(what: String) {
    when (what) { "grid" -> { ui.grid = !ui.grid; prefs.edit().putBoolean("garis", ui.grid).apply() }; "wrist" -> { ui.wrist = !ui.wrist; prefs.edit().putBoolean("jam", ui.wrist).apply(); if (ui.wrist) join() else wrist.close() }; "maker" -> { val on = !ui.maker; prefs.edit().putBoolean("pabrikan.${ui.mode.name}", on).apply(); if (on) { ui.trail = 0; ui.zoom = ui.zoom.coerceAtLeast(1f) }; start() }; "quick" -> { ui.quick = !ui.quick; prefs.edit().putBoolean("tanpa.jeda", ui.quick).apply(); sync() }; "stack" -> { ui.stack = !ui.stack; prefs.edit().putBoolean("gabung", ui.stack).apply() }; "sound" -> { ui.sound = !ui.sound; prefs.edit().putBoolean("suara", ui.sound).apply(); if (ui.sound && !micGranted()) voice(true) }; "quality" -> { ui.quality = !ui.quality; ui.more = false; ui.light = false }; "palm" -> { ui.palm = !ui.palm; prefs.edit().putBoolean("telapak", ui.palm).apply() }; "paper" -> { ui.seekPaper = !ui.seekPaper; ui.paper = null; prefs.edit().putBoolean("kertas", ui.seekPaper).apply() }; "time" -> { ui.stampTime = !ui.stampTime; prefs.edit().putBoolean("cap.waktu", ui.stampTime).apply() }
      "place" -> if (ui.stampPlace) { ui.stampPlace = false; prefs.edit().putBoolean("cap.lokasi", false).apply(); where.quit() } else if (where.allowed()) { ui.stampPlace = true; prefs.edit().putBoolean("cap.lokasi", true).apply(); where.look() } else requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), 3)
      "mirror" -> { ui.mirror = !ui.mirror; prefs.edit().putBoolean("cermin", ui.mirror).apply() } }
    redraw()
  }
  private var zoomer: ValueAnimator? = null
  override fun zoom(value: Float, glide: Boolean) {
    zoomer?.cancel(); zoomer = null; val from = ui.zoom
    val far = { z: Float -> z / ui.narrow < 0.95f && lens?.wide != null } // lensa lebar yang punya kamera sendiri: tidak bisa meluncur ke sana
    if (!glide || screens.still || from == value || far(from) != far(value)) return zoomTo(value)
    zoomer = ValueAnimator.ofFloat(0f, 1f).apply { duration = 260; interpolator = DecelerateInterpolator(1.6f)
      addUpdateListener { val t = it.animatedValue as Float; zoomTo(if (t >= 1f) value else from * (value / from).toDouble().pow(t.toDouble()).toFloat()) }; start() }
  }
  private fun zoomTo(value: Float) {
    if (value == ui.zoom) return
    ui.zoom = value; val wide = value / ui.narrow < 0.95f && lens?.wide != null
    if (wide != onWide && !cam.busy) { onWide = wide; start() } else sync()
  }
  override fun ev(value: Float) { if (value == ui.ev) return; ui.ev = value; if (ui.focus?.locked != true) keepFocus(); sync() }

  private val release = Runnable { dropFocus(); cam.unfocus(); redraw() }
  private val lock = Runnable { cam.wish.locked = true; cam.apply() }
  private fun keepFocus() { main.removeCallbacks(release); if (ui.focus != null) main.postDelayed(release, 4500) }
  private fun dropFocus() { main.removeCallbacks(release); main.removeCallbacks(lock); if (ui.focus != null) { ui.focus = null; cam.wish.spot = null; cam.wish.locked = false } }
  override fun focus(x: Float, y: Float, lock: Boolean) {
    if (!cam.open || cam.busy) return
    ui.focus = Focus(x, y, lock); main.removeCallbacks(this.lock); cam.focus(x, y, ui.mode == Mode.VIDEO)
    if (lock) { main.removeCallbacks(release); main.postDelayed(this.lock, 800) } else keepFocus()
    redraw()
  }

  override fun open(page: Page) {
    if (cam.busy) return
    ui.more = false; ui.light = false; ui.quality = false
    if (page == Page.RESULT) {
      if (ui.merging >= 0 && last == null) return
      val u = last ?: return; ui.shown = null; ui.page = page; album = listOf(u); place = 0; seen.clear(); look()
      IO.execute { val all = store.album(); main.post { if (ui.page == Page.RESULT && all.isNotEmpty()) { val now = album.getOrNull(place); album = all; place = all.indexOf(now).coerceAtLeast(0); look() } } }
    }
    else ui.page = page
    turn(); redraw()
  }
  override fun gallery() {
    val u = current ?: return
    // Galeri HP membuka foto ini, dan foto lain bisa digeser di sana
    runCatching { startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(u, type(u)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)) }.onFailure { say("Tidak ada app galeri di HP ini") }
  }
  // ---------- Memutar video ----------

  override fun play() { reel.toggle(); redraw() }
  private var resume = false; private var seeking = false
  override fun seek(ms: Int, end: Boolean) { if (!seeking) { seeking = true; resume = reel.playing; reel.pause() }; reel.seek(ms); if (end) { seeking = false; if (resume) reel.toggle() } }
  override fun follow(dx: Float, dy: Float, zoom: Float) { val u = stage.unit; screen.translationX = dx * u; screen.translationY = dy * u; screen.scaleX = zoom; screen.scaleY = zoom }
  private fun playing() {
    screen.requestLayout(); if (reel.playing) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else if (!ui.rolling && ui.gathering < 0) window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    main.removeCallbacks(moving); if (reel.playing) main.post(moving) else redraw()
  }
  private val moving = object : Runnable { override fun run() { redraw(); if (reel.playing) main.postDelayed(this, 66) } }
  /** Video yang sedang dilihat langsung diputar. Selain itu pemutarnya ditutup. */
  private fun reel() { val u = if (ui.page == Page.RESULT && awake) current?.takeIf { store.isVideo(it) } else null; val open = u != null; if (open != (screen.visibility == android.view.View.VISIBLE)) for (v in listOf(wall, screen)) v.visibility = if (open) android.view.View.VISIBLE else android.view.View.GONE; if (u != null) reel.open(u) else if (reel.uri != null) { reel.close(); playing() } }

  /** Android menanyakan sendiri apakah tombolnya boleh dipasang di panel atas. */
  override fun tile() {
    if (Build.VERSION.SDK_INT < 33) return say("Tambahkan lewat tombol edit di panel atas HP")
    getSystemService(StatusBarManager::class.java).requestAddTileService(ComponentName(this, CameraTile::class.java), getString(resources.getIdentifier("app_name", "string", packageName)), CameraTile.icon(this), mainExecutor) { done ->
      if (done == StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED) say("Pintasannya sudah terpasang") else if (done == StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED) say("Pintasan terpasang di panel atas") }
  }
  private fun type(u: Uri) = if (u.lastPathSegment?.endsWith(".pdf") == true) "application/pdf" else if (store.isVideo(u)) "video/mp4" else "image/jpeg"
  override fun closer() {
    val u = current ?: return; val s = ui.shown ?: return
    IO.execute { val a = store.sharp(u, false); val b = if (s.single != null) store.sharp(u, true) else null; main.post { if (ui.shown === s) { a?.let { s.picture = it }; b?.let { s.single = it }; redraw() } } }
  }
  override fun back() {
    val s = ui.shown
    if (ui.page == Page.SCAN && ui.sheaf?.draft != null) return edges(false)
    if (ui.page == Page.CAMERA && ui.adding) return endPages()
    if (ui.page == Page.SAFE) { ui.page = Page.RESULT; ui.safe = null; turn(); return redraw() }
    if (ui.page == Page.RESULT && s != null && (s.asking || s.more || s.zoom > 1.01f)) { s.asking = false; s.more = false; s.zoom = 1f; s.dx = 0f; s.dy = 0f }
    else if (ui.page != Page.CAMERA) { ui.page = Page.CAMERA; ui.shown = null; ui.before = null; ui.after = null; seen.clear(); fold() } else { ui.more = false; ui.light = false }
    turn(); redraw()
  }

  // ---------- Melihat foto ----------

  private var album = emptyList<Uri>(); private var place = 0; private val seen = HashMap<Uri, Shown>(); private val asked = HashSet<Uri>()
  private val current get() = album.getOrNull(place)
  /** Menampilkan foto di place, dan menyiapkan dua tetangga di tiap sisi supaya geserannya tidak menunggu. */
  private fun look() {
    val u = current ?: return; val near = (place - 2..place + 2).mapNotNull(album::getOrNull); seen.keys.retainAll(near.toSet())
    seen[u]?.picture?.let(::glowing)
    ui.place = place; ui.many = album.size; ui.shown = seen[u]; ui.before = album.getOrNull(place - 1)?.let { seen[it]?.picture }; ui.after = album.getOrNull(place + 1)?.let { seen[it]?.picture }; reel()
    for (n in near.sortedBy { abs(album.indexOf(it) - place) }) if (n !in seen && asked.add(n)) IO.execute {
      val s = if (n in nearby()) store.open(n) else null
      main.post { asked.remove(n); if (ui.page == Page.RESULT && n in album) { if (s != null) { if (n in nearby()) { seen[n] = s; look() } } else if (n == current) missing(n) } }
    }
    redraw()
  }
  private fun nearby() = (place - 2..place + 2).mapNotNull(album::getOrNull)
  /** Fotonya sudah dihapus lewat app lain. */
  private fun missing(u: Uri) { album = album - u; if (album.isEmpty()) { ui.page = Page.CAMERA; ui.thumb = null; last = null; say("Fotonya sudah tidak ada"); turn(); redraw() } else { place = place.coerceAtMost(album.size - 1); look() } }
  override fun step(way: Int) { if (place + way !in album.indices) return; ui.shown?.run { more = false; zoom = 1f; dx = 0f; dy = 0f; compare = false }; place += way; look() }

  private var glows = false
  /** Foto Ultra HDR ditampilkan dengan terang HDR selama dilihat. Layar biasa mengabaikannya. */
  private fun glowing(b: Bitmap?) { if (Build.VERSION.SDK_INT < 34) return; val on = ui.page == Page.RESULT && b?.hasGainmap() == true; if (on != glows) { glows = on; window.colorMode = if (on) android.content.pm.ActivityInfo.COLOR_MODE_HDR else android.content.pm.ActivityInfo.COLOR_MODE_DEFAULT } }
  /** Setelah halaman berganti: warna ikon bilah status, dan tombol kembali hanya diambil alih di luar kamera. */
  private fun turn() {
    if (ui.page != Page.RESULT) { reel(); glowing(null) }
    if (cam.open && cam.wish.ring != ringing()) sync()
    val bright = palette(ui.page) === Look.LIGHT; val flag = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
    window.insetsController?.setSystemBarsAppearance(if (bright) flag else 0, flag)
    if (Build.VERSION.SDK_INT < 33) return
    val want = ui.page == Page.RESULT || ui.page == Page.CHECK || ui.page == Page.SAFE || ui.page == Page.SCAN || ui.adding; val now = backCall as OnBackInvokedCallback?
    if (want && now == null) backCall = OnBackInvokedCallback { back() }.also { onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, it) }
    else if (!want && now != null) { onBackInvokedDispatcher.unregisterOnBackInvokedCallback(now); backCall = null }
  }
  @Deprecated("Android 12 ke bawah") @Suppress("DEPRECATION") override fun onBackPressed() { if (ui.page == Page.RESULT || ui.page == Page.CHECK || ui.page == Page.SAFE || ui.page == Page.SCAN || ui.adding) back() else super.onBackPressed() }

  override fun copyReport() { IO.execute { val report = runCatching { Probe.report(manager) }.getOrElse { "Laporan kamera tidak terbaca: $it\n" }; main.post { getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("Laporan kamera", Crash.head(this) + report + Crash.story() + Crash.last(this))); say("Laporan disalin") } } }
  override fun share() { val u = current ?: return; EDIT.execute { main.post { hand(u) } } } // buram yang baru diubah ditunggu selesai disimpan
  private fun hand(u: Uri) { startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType(type(u)).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION).apply { clipData = ClipData.newRawUri(null, u) }, null)) }
  override fun delete() {
    val u = current ?: return; ui.shown?.asking = false
    IO.execute {
      val gone = store.delete(u); val next = store.last(); val b = next?.let(store::small)
      main.post {
        if (!gone) say("Tidak bisa dihapus") else { say(if (store.isVideo(u)) "Video dihapus" else "Foto dihapus"); last = next; ui.thumb = b; seen.remove(u); album = album - u
          if (album.isEmpty()) { ui.shown = null; ui.page = Page.CAMERA } else { place = place.coerceAtMost(album.size - 1); look() } }
        turn(); redraw()
      }
    }
  }

  // ---------- Memotret ----------

  override fun onKeyDown(code: Int, e: KeyEvent): Boolean {
    if (ui.page == Page.CAMERA && (code == KeyEvent.KEYCODE_VOLUME_DOWN || code == KeyEvent.KEYCODE_VOLUME_UP || code == KeyEvent.KEYCODE_CAMERA)) { if (e.repeatCount == 0) shutter(); return true }
    return super.onKeyDown(code, e)
  }
  override fun onKeyUp(code: Int, e: KeyEvent) = if (ui.page == Page.CAMERA && (code == KeyEvent.KEYCODE_VOLUME_DOWN || code == KeyEvent.KEYCODE_VOLUME_UP)) true else super.onKeyUp(code, e)

  override fun shutter() {
    if (ui.askMic) return
    if (ui.rolling) return cam.cut()
    if (ui.count > 0) { stopCount(); return redraw() }
    if (ui.gathering >= 0) return cam.enough()
    if (!cam.open || cam.busy || ui.problem != null) return
    if (ui.merging >= 0) return say("Foto tadi masih digabung")
    ui.more = false; ui.quality = false
    if (ui.timer > 0) { ui.count = ui.timer; ui.countFrom = ui.timer; main.postDelayed(second, 1000); redraw() } else fire()
  }
  private val second = object : Runnable { override fun run() { ui.count--; if (ui.count <= 0) { ui.count = 0; fire() } else main.postDelayed(this, 1000); redraw() } }
  private fun stopCount() { main.removeCallbacks(second); ui.count = 0 }

  private fun fire() {
    if (ui.mode == Mode.VIDEO) return roll()
    val sheet = ui.adding || paperNext; paperNext = false
    val night = ui.mode == Mode.NIGHT; turned = held; if (ui.stampPlace) where.look()
    order = Order(ui.mode, if (ui.mode == Mode.PORTRAIT) ui.blur else null, ui.stampTime, if (ui.stampPlace) where.said else null, sheet, if (sheet) ui.paper else null)
    if (night && ui.trail > 0) { ui.gathering = 0f; window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); cam.expose(ui.trailTime, ui.trail == 2); if (!cam.busy) quit(); return redraw() }
    if (sheet) { ui.paper = null; ui.total = 1; ui.done = 0; cam.shoot(false, false); if (!cam.busy) ui.total = 0; return redraw() }
    ui.total = ui.shots; ui.done = 0
    cam.shoot(night, ui.shots > 1)
    if (!cam.busy) ui.total = 0
    redraw()
  }
  private var turned = 0
  /** Yang diminta saat tombol ditekan. Setelah itu modenya boleh sudah berganti. */
  private class Order(val mode: Mode, val blur: Int?, val time: Boolean, val place: String?, val sheet: Boolean = false, val hint: Quad? = null)
  private var order = Order(Mode.PHOTO, null, false, null)
  private fun quit() { ui.gathering = -1f; if (!ui.rolling) window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
  override fun gathering(part: Float) { ui.gathering = part; redraw() }

  // ---------- Merekam ----------

  private fun micGranted() = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
  private var tape: Pair<Uri, ParcelFileDescriptor>? = null; private var began = 0L; private var spent = 0L

  /** Mulai merekam. Mikrofon ditanya sekali, di video pertama. */
  private fun roll() {
    val film = ui.film ?: return; if (!cam.open || cam.busy || tape != null) return
    if (ui.sound && !micGranted() && !prefs.getBoolean("suara.ditanya", false)) { ui.askMic = true; ui.grip = Grip.NONE; return redraw() }
    val sound = ui.sound && micGranted(); val turn = if (film.level) 90 else Turn.upright(cam.lens!!.sensor, held, cam.lens!!.front); val at = System.currentTimeMillis()
    ui.rolling = true; ui.paused = false; ui.seconds = 0; ui.loud = 0f; spent = 0; began = 0; window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); redraw()
    IO.execute {
      val r = runCatching { val u = store.video(at, film); u to store.writable(u) }
      main.post { r.onSuccess { t -> tape = t; if (awake && ui.rolling && cam.open) cam.record(t.second.fileDescriptor, sound, turn) else filmed(false, "") }.onFailure { Crash.note("berkas video gagal dibuat", it); filmed(false, "Video tidak bisa disimpan di HP ini.") } }
    }
  }
  override fun rolling() { began = SystemClock.elapsedRealtime(); main.removeCallbacks(clock); main.post(clock); stage.performHapticFeedback(android.view.HapticFeedbackConstants.VIRTUAL_KEY); if (ui.grip == Grip.NONE && dropped) { dropped = false; cam.cut() } }
  private val clock = object : Runnable { override fun run() { if (ui.rolling && !ui.paused && began > 0) { val s = ((spent + SystemClock.elapsedRealtime() - began) / 1000).toInt(); if (s != ui.seconds) { ui.seconds = s; redraw() } }; if (ui.rolling) main.postDelayed(this, 200) } }
  override fun loud(level: Float) { ui.loud = level; if (ui.rolling && !ui.paused) redraw() }
  override fun pause() { if (!ui.rolling || began == 0L) return; ui.paused = !ui.paused; if (ui.paused) spent += SystemClock.elapsedRealtime() - began else began = SystemClock.elapsedRealtime(); cam.pause(ui.paused); redraw() }

  override fun filmed(good: Boolean, reason: String) {
    val t = tape; tape = null; val long = began > 0; val wasGrip = ui.grip != Grip.NONE || dropped; dropped = false
    ui.rolling = false; ui.paused = false; ui.loud = 0f; began = 0; main.removeCallbacks(clock); window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); ui.grip = Grip.NONE
    if (reason.isNotEmpty()) say(reason) else if (!good && long) say("Rekamannya terlalu pendek")
    if (t != null) IO.execute {
      runCatching { t.second.close() }
      if (good) { runCatching { store.publish(t.first) }.onFailure { Crash.note("video gagal diterbitkan", it) }; val b = store.small(t.first); main.post { last = t.first; ui.thumb = b; redraw() } } else store.delete(t.first)
    }
    if (wasGrip && gripFrom != null) { val m = gripFrom!!; gripFrom = null; if (awake) mode(m) else ui.mode = m }
    redraw()
  }

  override fun quality(height: Int, fps: Int) { if (ui.film?.own == true) { val up = ui.film?.level == true; prefs.edit().putBoolean("tegak", false).putBoolean("gimbal", false).putBoolean("stabil", true).putInt("tinggi", height).putInt("fps", fps).apply(); say(if (up) "Kunci tegak dimatikan" else "Gimbal dimatikan"); return start() }; prefs.edit().putInt("tinggi", height).putInt("fps", fps).apply(); if (ui.film?.let { it.size.height == height && it.fps == fps } != true) start() }
  /** Berputar: stabil dari HP, gimbal, kunci tegak, mati. Yang tidak ada di HP ini dilewati. */
  override fun steady() {
    val f = ui.film ?: return; val next = if (f.level) 0 else if (f.gimbal) 2 else if (f.stable) if (ui.canLevel) 3 else 0 else if (ui.canSteady) 1 else if (ui.canLevel) 3 else 0
    prefs.edit().putBoolean("tegak", next == 2).putBoolean("stabil", next == 1).putBoolean("gimbal", next == 3).apply(); if (next == 2) say("Kunci tegak menyala") else if (next == 3) say("Gimbal menyala, untuk sambil berjalan"); start()
  }
  override fun tilted() { val up = prefs.getBoolean("tegak", false); prefs.edit().putBoolean("tegak", false).putBoolean("gimbal", false).putBoolean("stabil", true).apply(); say(if (up) "Kunci tegak tidak jalan di HP ini" else "Gimbal tidak jalan di HP ini"); start() }
  override fun torch() { ui.torch = !ui.torch; sync() }
  override fun voice(yes: Boolean) {
    ui.askMic = false; prefs.edit().putBoolean("suara.ditanya", true).apply(); if (!yes) { ui.sound = false; prefs.edit().putBoolean("suara", false).apply(); if (ui.mode == Mode.VIDEO) roll() } else requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 2)
    redraw()
  }

  private var gripFrom: Mode? = null; private var dropped = false
  /** Tombol jepret ditahan di mode Foto: pindah ke video, merekam, lalu kembali saat dilepas. */
  override fun grip(g: Grip) {
    when (g) {
      Grip.HELD -> { if (ui.mode != Mode.PHOTO || !cam.open || cam.busy || ui.count > 0) return; gripFrom = Mode.PHOTO; dropped = false; mode(Mode.VIDEO); if (ui.mode == Mode.VIDEO) ui.grip = Grip.HELD }
      Grip.LOCKED -> if (ui.grip == Grip.HELD) { ui.grip = Grip.LOCKED; stage.performHapticFeedback(android.view.HapticFeedbackConstants.LONG_PRESS) }
      Grip.NONE -> if (ui.grip == Grip.HELD) { ui.grip = Grip.NONE
        if (began > 0) { dropped = true; cam.cut() } else if (ui.rolling) dropped = true // baru mau mulai: dihentikan begitu mulai
        else { gripFrom = null; mode(Mode.PHOTO); say("Tahan lebih lama untuk merekam") } }
    }
    redraw()
  }

  override fun shot(done: Int) { ui.done = done; if (done == 0) stage.performHapticFeedback(android.view.HapticFeedbackConstants.VIRTUAL_KEY); redraw() }
  override fun burstFailed(reason: String) { ui.total = 0; quit(); if (reason.isNotEmpty()) say(reason); redraw() }

  override fun burst(b: Burst) {
    if (order.sheet) return leafed(b)
    ui.total = 0; quit(); ui.merging = 0f; ui.working = if (b.frames.size > 1) "Menggabungkan foto" else ""; redraw()
    val o = order; val at = System.currentTimeMillis(); val turn = Turn.upright(b.lens.sensor, turned, b.lens.front); val mirror = b.lens.front && ui.mirror
    WORK.execute {
      Process.setThreadPriority(5) // sedikit mengalah dari layar dan kamera
      val began = System.nanoTime(); val ref = b.frames.minBy { abs(it.ev) }; var lost = false; var failed = false; val share = if (o.blur != null) 0.45f else 0.9f
      val result = runCatching {
        if (mirror) b.frames.forEach { Turn.mirror(it.w, it.h, it.y, it.vu, turn) }
        // Memori habis: fotonya tetap disimpan dari satu jepretan
        val m = if (b.frames.size == 1) Merged(ref.w, ref.h, ref.y, ref.vu, 1) else try { MERGE.merge(b.frames, o.mode == Mode.NIGHT, b.plain, b.keep) { p -> main.post { ui.merging = p * share; redraw() } } } catch (e: OutOfMemoryError) { Merged(ref.w, ref.h, ref.y, ref.vu, 1) }
        val lines = listOfNotNull(if (o.time) store.clock(at) else null, o.place)
        var cut: Cut? = null
        if (o.blur != null) {
          main.post { ui.working = "Memisahkan subjek"; redraw() }
          cut = runCatching { val p = Turn.small(m.w, m.h, m.y, m.vu, turn, 1024); nets("utama", "orang") { PORTRAIT.cut(it[0], it[1], p) } }.onFailure { failed = true; Crash.note("subjek gagal dipisahkan", it) }.getOrNull(); lost = cut == null
        }
        val c = cut; val redo: ((Bitmap) -> Unit)? = if (c == null && lines.isEmpty()) null else { pic -> if (c != null) PORTRAIT.render(Leaf(pic), c, (o.blur ?: 0) / 100f) { p -> main.post { ui.merging = share + p * (0.95f - share); redraw() } }; if (lines.isNotEmpty()) Guard.stamp(pic, lines) }
        fun put(redo: ((Bitmap) -> Unit)?) = store.save(m.w, m.h, m.y, m.vu, turn, b.meta, Note(m.used, b.frames.size, (System.nanoTime() - began) / 1_000_000, if (redo != null && c != null) o.blur else null, if (redo != null) lines else emptyList()).toString(), at, redo, m.glow)
        // Memori habis saat mengolah: fotonya tetap disimpan apa adanya
        val uri = if (redo == null) put(null) else try { put(redo) } catch (e: OutOfMemoryError) { lost = c != null; put(null) }
        if (c != null && !lost) store.keepSharp(uri, m.w, m.h, m.y, m.vu, turn, c) else if (b.frames.size > 1) store.keepSingle(uri, if (m.used > 1 || m.base > 0) b.frames[m.base] else ref, turn)
        uri to store.small(uri)
      }
      main.post {
        ui.merging = -1f; ui.working = ""; result.onFailure { Crash.note("foto gagal disimpan", it) }
        result.onSuccess { (u, small) -> taken++; last = u; ui.thumb = small; if (lost) say(if (failed) "Pemisah subjeknya gagal, disimpan tanpa buram" else "Subjeknya tidak ketemu, disimpan tanpa buram") }.onFailure { say(if (it is java.io.IOException && it.message?.contains("ENOSPC") == true) "Penyimpanan HP penuh" else "Foto tidak bisa disimpan") }
        redraw()
      }
    }
  }

  // ---------- Potret, cahaya panjang ----------

  override fun depth() { val all = listOf(30, 45, 60, 80, 100); ui.blur = all[(all.indexOfFirst { it >= ui.blur } + 1) % all.size]; prefs.edit().putInt("buram", ui.blur).apply(); redraw() }
  override fun trail(kind: Int, seconds: Int) { val on = ui.trail > 0; ui.trail = kind; ui.trailTime = seconds; if (on != kind > 0 && (ui.canMaker || ui.maker)) start(); prefs.edit().putInt("jejak", seconds).apply(); redraw() }

  private var base: Pair<Uri, Bitmap>? = null; private var wanted = 0f; private var drawing = false
  /** Selama digeser, hanya gambar kecilnya yang dihitung ulang. Ukuran penuhnya ditulis setelah jari dilepas. */
  override fun blur(value: Float, end: Boolean) {
    val s = ui.shown ?: return; val u = current ?: return; if (s.blur == null) return
    s.blur = value.coerceIn(0f, 1f); wanted = s.blur!!; redraw()
    if (!drawing) { drawing = true; EDIT.execute { preview(u, s) } }
    if (end) { val percent = (wanted * 100).toInt(); EDIT.execute {
      val c = store.cutOf(u); val done = if (c == null) null else runCatching { val lines = store.note(u)?.lines ?: emptyList(); store.reblur(u, percent) { pic -> PORTRAIT.render(Leaf(pic), c, percent / 100f); if (lines.isNotEmpty()) Guard.stamp(pic, lines) } }.onFailure { Crash.note("buram gagal disimpan", it) }.getOrNull()
      val small = if (done != null) store.small(u) else null; main.post { if (done == null) say("Buramnya tidak bisa disimpan") else if (u == last) ui.thumb = small; redraw() } } }
  }
  private fun preview(u: Uri, s: Shown) {
    val c = store.cutOf(u); val b = base?.takeIf { it.first == u }?.second ?: runCatching { store.sharpBase(u, 1000) }.getOrNull()?.also { base = u to it }; var at = -1f
    while (c != null && b != null && at != wanted) { at = wanted; val pic = runCatching { b.copy(Bitmap.Config.ARGB_8888, true).also { PORTRAIT.render(Leaf(it), c, at) } }.onFailure { Crash.note("buram gagal dihitung", it); main.post { say("Buramnya gagal dihitung, coba lagi") } }.getOrNull() ?: break; main.post { if (ui.shown === s) { s.picture = pic; redraw() } } }
    main.post { drawing = false; if (at != wanted && ui.shown === s) { drawing = true; EDIT.execute { preview(u, s) } } }
  }

  // ---------- Bagikan aman ----------

  private var scanned: Pic? = null
  override fun guard() {
    val u = current ?: return; val s = ui.shown ?: return; if (s.video) return
    EDIT.execute {
      val b = runCatching { store.plain(u, 1920) }.onFailure { Crash.note("foto tidak bisa diperiksa", it) }.getOrNull()
      main.post { if (b == null || ui.page != Page.RESULT || current != u) { if (b == null) say("Foto ini tidak bisa dibuka"); return@post }
        val safe = Safe(b).also { it.text = prefs.getString("watermark", null) ?: "Hanya untuk verifikasi"; it.tone = prefs.getInt("watermark.tebal", 1); it.mark = prefs.getBoolean("watermark.nyala", true) }; ui.safe = safe; ui.page = Page.SAFE; turn(); redraw(); scan(safe) }
    }
  }
  private fun scan(safe: Safe) = EDIT.execute {
    val b = safe.picture; val p = Pic(b.width, b.height, IntArray(b.width * b.height).also { b.getPixels(it, 0, b.width, 0, 0, b.width, b.height) }); val found = ArrayList<Cover>()
    fun step(v: Float) = main.post { if (ui.safe === safe) { safe.progress = v; redraw() } }
    val a = runCatching { nets("wajah") { n -> for (s in Faces(n[0]).find(p)) found += Guard.cover(p, s, "Wajah", true) } }.onFailure { Crash.note("pencari wajah gagal", it) }
    step(0.2f); main.post { if (ui.safe === safe) { scanned = p; safe.covers = found.toList() + safe.covers.filter { it.own } } }
    val c = if (ui.safe !== safe) a else runCatching { nets("teks", "baca") { n -> for (w in Reader(n[0], n[1]).find(p) { step(0.2f + 0.79f * it) }) for ((s, k) in Secret.spots(w)) found += Guard.cover(p, s, k, false) } }.onFailure { Crash.note("pencari nomor gagal", it) }
    main.post { if (ui.safe === safe) { scanned = p; safe.covers = found + safe.covers.filter { it.own }; safe.failed = a.isFailure || c.isFailure; safe.progress = 1f; redraw() } }
  }
  override fun cover(at: Spot) { val s = ui.safe ?: return; val p = scanned ?: return; s.covers = s.covers + Guard.cover(p, at, "Ditandai sendiri", false, true); redraw() }
  override fun mark() {
    val s = ui.safe ?: return
    val field = android.widget.EditText(this).apply { setText(s.text); setSelection(text.length); hint = "Misalnya: Hanya untuk daftar kos"; isSingleLine = true; filters = arrayOf(android.text.InputFilter.LengthFilter(80)) }
    val pad = (20 * resources.displayMetrics.density).toInt(); val box = android.widget.FrameLayout(this).apply { setPadding(pad, pad / 2, pad, 0); addView(field) }
    android.app.AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert).setTitle("Tulisan watermark").setView(box).setPositiveButton("Pakai") { _, _ -> s.text = field.text.toString().trim(); s.mark = s.text.isNotEmpty(); keepMark(s); redraw() }.setNegativeButton("Batal", null).show()
  }
  private fun keepMark(s: Safe) = prefs.edit().putString("watermark", s.text.ifEmpty { null }).putInt("watermark.tebal", s.tone).putBoolean("watermark.nyala", s.mark).apply()
  override fun send() {
    val s = ui.safe ?: return; val u = current ?: return; if (s.sending || s.progress < 1f) return
    s.sending = true; keepMark(s); redraw()
    EDIT.execute {
      val r = runCatching { store.copy(u) { b -> Guard.paint(android.graphics.Canvas(b), s, maxOf(b.width, b.height).toFloat() / maxOf(s.picture.width, s.picture.height)) } }.onFailure { Crash.note("salinan gagal dibuat", it) }
      main.post { s.sending = false; r.onSuccess { if (ui.safe === s) hand(it) }.onFailure { say("Salinannya tidak bisa dibuat") }; redraw() }
    }
  }

  // ---------- Pindai dokumen ----------

  private var paperNext = false; private var glances = 0; private var blind = false
  /** Beberapa kali per detik mencari kertas di bidikan. Tombolnya baru muncul setelah terlihat dua kali berturut-turut. */
  private val spotting = object : Runnable {
    private val b by lazy { Bitmap.createBitmap(300, 400, Bitmap.Config.ARGB_8888) }; private var copying = false
    override fun run() {
      main.removeCallbacks(this); if (!awake) return; main.postDelayed(this, if (glances > 0) 260 else 520)
      if (!ui.seekPaper && !ui.adding || blind || ui.mode != Mode.PHOTO || ui.front || ui.page != Page.CAMERA || !ui.live || ui.count > 0 || cam.busy || ui.merging >= 0 || ui.more || ui.light || copying || (finder.holder.surface as android.view.Surface?)?.isValid != true) { if (!copying) { glances = 0; if (ui.paper != null) { ui.paper = null; redraw() } }; return }
      copying = true
      runCatching { PixelCopy.request(finder, b, { done -> PALM.execute {
        val q = runCatching { if (done != PixelCopy.SUCCESS) null else { val px = IntArray(b.width * b.height); b.getPixels(px, 0, b.width, 0, 0, b.width, b.height); val p = Pic(b.width, b.height, px); Scan.find(p, true)?.takeIf { Scan.paper(p, it) } } }.onFailure { blind = true; Crash.note("pencari kertas gagal", it) }.getOrNull()
        main.post { copying = false; spotted(q) } } }, main) }.onFailure { copying = false }
    }
  }
  private fun spotted(q: Quad?) {
    if (ui.page != Page.CAMERA || cam.busy) return
    glances = if (q != null) minOf(3, glances + 1) else glances - 1; val old = ui.paper
    if (q == null) { if (glances <= 0) { glances = 0; if (old != null) { ui.paper = null; redraw() } }; return }
    // Letaknya dirata-ratakan sedikit supaya garisnya tidak bergetar
    if (glances >= 2) { ui.paper = if (old != null && (0..3).all { abs(old.x[it] - q.x[it]) + abs(old.y[it] - q.y[it]) < 0.06f }) Quad(FloatArray(4) { old.x[it] * 0.4f + q.x[it] * 0.6f }, FloatArray(4) { old.y[it] * 0.4f + q.y[it] * 0.6f }) else q; redraw() }
  }

  override fun scan() { if (!cam.open || cam.busy || ui.problem != null) return; if (ui.merging >= 0) return say("Foto tadi masih digabung"); paperNext = true; stopCount(); fire() }
  override fun addPage() { if ((ui.sheaf?.working ?: 0f) >= 0) return; ui.adding = true; ui.page = Page.CAMERA; turn(); redraw(); if (ui.mode != Mode.PHOTO || ui.front) { ui.front = false; ui.mode = Mode.PHOTO; ui.zoom = 1f; onWide = false; start() } }
  override fun endPages() { ui.adding = false; ui.paper = null; ui.page = Page.SCAN; turn(); redraw() }
  /** Meninggalkan dokumennya: halamannya tidak dipakai lagi. */
  private fun fold() { ui.sheaf = null; ui.adding = false }

  private fun leafed(b: Burst) {
    ui.total = 0; ui.merging = 0f; ui.working = "Meluruskan kertas"; redraw(); val hint = order.hint; val f = b.frames.first(); val angle = Turn.upright(b.lens.sensor, turned, b.lens.front)
    val lens = Scan.LENS * ui.zoom.coerceAtLeast(0.5f); val same = if (angle == Turn.upright(b.lens.sensor, 0, false)) hint else null // HP mendatar: letak kertas di layar tidak sama dengan di fotonya
    enter(lens, same) { store.paper(f.w, f.h, f.y, f.vu, angle, it) }
  }
  override fun paper() { val u = current ?: return; if (ui.shown == null || ui.merging >= 0) return; ui.working = "Mencari kertas"; ui.sheaf = null; EDIT.execute { main.post { enter(Scan.LENS, null) { store.paper(u, it) } } } }
  /** Halaman baru: disimpan, dicari tepinya, lalu ditampilkan. */
  private fun enter(lens: Float, hint: Quad?, put: (java.io.File) -> Unit) {
    val old = ui.sheaf
    EDIT.execute {
      val r = runCatching { if (old == null) Papers.clear(this); val f = Papers.empty(this); put(f); Papers.slip(f, hint, lens) }.onFailure { Crash.note("halaman gagal dibaca", it) }
      main.post { ui.merging = -1f; ui.working = ""; r.onFailure { say("Kertasnya tidak bisa dibaca, coba lagi"); redraw() }.onSuccess { (slip, found) ->
        val d = old ?: Sheaf().also { it.look = Scan.Look.values()[prefs.getInt("dokumen", 0).coerceIn(0, 2)] }; d.slips = d.slips + slip; d.at = d.slips.size - 1; d.draft = if (found) null else slip.quad.copy()
        ui.sheaf = d; ui.adding = false; ui.paper = null; ui.page = Page.SCAN; if (!found) say("Tepinya tidak ketemu, atur sendiri"); turn(); redraw(); iron(slip) } }
    }
  }
  /** Menghitung ulang tampilan satu halaman. Yang sudah tidak diminta lagi dilewati. */
  private fun iron(s: Slip) {
    val d = ui.sheaf ?: return; val look = d.look; val v = ++s.version
    EDIT.execute { if (s.version != v) return@execute; val b = runCatching { Papers.view(s, look) }.onFailure { Crash.note("halaman gagal dirapikan", it) }.getOrNull(); main.post { if (s.version == v) { if (b != null) s.view = b else say("Halamannya tidak bisa dirapikan"); redraw() } } }
  }
  override fun leaf(at: Int) { val d = ui.sheaf ?: return; if (at in d.slips.indices) { d.at = at; redraw() } }
  override fun dress(look: Scan.Look) { val d = ui.sheaf ?: return; if (d.look == look) return; d.look = look; prefs.edit().putInt("dokumen", look.ordinal).apply(); iron(d.now ?: return); d.slips.filter { it !== d.now }.forEach(::iron); redraw() }
  override fun edges(use: Boolean?) { val d = ui.sheaf ?: return; val s = d.now ?: return; val q = d.draft; d.draft = if (use == null) s.quad.copy() else null; if (use == true && q != null && q.sane) { s.quad = q; iron(s) }; redraw() }
  override fun turnPage() { val s = ui.sheaf?.now ?: return; s.turned = (s.turned + 90) % 360; iron(s) }
  override fun dropPage() {
    val d = ui.sheaf ?: return; val s = d.now ?: return; d.slips = d.slips - s; EDIT.execute { s.file.delete() }
    if (d.slips.isEmpty()) { fold(); ui.page = Page.CAMERA; turn() } else d.at = d.at.coerceAtMost(d.slips.size - 1); say("Halamannya dihapus")
  }
  /** Membuat PDF ukuran penuh, halaman demi halaman supaya memorinya tetap kecil. */
  private fun bind(put: (String, (java.io.OutputStream) -> Unit) -> Uri, then: (Uri) -> Unit) {
    val d = ui.sheaf ?: return; if (d.working >= 0 || d.slips.isEmpty()) return; val all = d.slips.toList(); val look = d.look; d.working = 0f; redraw()
    EDIT.execute {
      val name = "Dokumen_${store.stampName(System.currentTimeMillis())}"
      val r = runCatching { put("$name.pdf") { out -> Pdf.write(out, all.size, name) { i -> Papers.page(all[i], look).also { main.post { d.working = (i + 1f) / all.size; redraw() } } } } }.onFailure { Crash.note("PDF gagal dibuat", it) }
      main.post { d.working = -1f; r.onSuccess(then).onFailure { say("PDF-nya tidak bisa dibuat") }; redraw() }
    }
  }
  override fun sharePdf() = bind(store::leaflet, ::hand)
  override fun savePdf() = bind(store::document) { say("Tersimpan di Unduhan, folder Olyzano Cam") }

  /** oneLink di HP yang sama mengirimkannya ke laptop, dan memberi tahu sendiri hasilnya. One Camera tetap tanpa akses internet. */
  override fun laptop() {
    if (ui.page == Page.SCAN) return bind(store::leaflet, ::toLaptop)
    val u = current ?: return; EDIT.execute { main.post { toLaptop(u) } }
  }
  private fun toLaptop(u: Uri) {
    val i = Intent(Intent.ACTION_SEND).setComponent(ComponentName("com.onelink", "com.onelink.FileToPc")).setType(type(u)).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION).apply { clipData = ClipData.newRawUri(null, u) }
    runCatching { startActivity(i) }.onFailure { Crash.note("Olyzano Link tidak terbuka", it); say(if (runCatching { packageManager.getPackageInfo("com.onelink", 0) }.isSuccess) "Perbarui Olyzano Link dulu di HP ini" else "Pasang Olyzano Link dulu di HP ini") }
  }

  // ---------- Kendali dari jam ----------

  private val wrist by lazy { Wrist(this, ::ordered) { on -> ui.wristOn = on; if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else if (!ui.rolling && ui.gathering < 0) window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); redraw() } }
  private var watched = false; private var taken = 0; private var filming = false
  /** Dibuka lewat notifikasi oneLink, karena jamnya meminta kamera. */
  private fun called(i: Intent?) { if (i?.action != "com.onecamera.JAM") return; i.action = null; ui.wrist = true; watched = true; prefs.edit().putBoolean("jam", true).apply(); if (ui.page != Page.PERMISSION) ui.page = Page.CAMERA; ui.mode = if (i.getBooleanExtra("video", false)) Mode.VIDEO else if (ui.mode == Mode.VIDEO) Mode.PHOTO else ui.mode; ui.timer = i.getIntExtra("delay", ui.timer).coerceIn(0, 30) }
  private fun join() { if (!wrist.open()) { ui.wrist = false; say("Pasang Olyzano Link terbaru dulu di HP ini") } else { main.removeCallbacks(reporting); main.post(reporting) } }

  /** Perintah dari jam. Sama dengan menekan tombolnya di layar. */
  private fun ordered(j: org.json.JSONObject) {
    if (!awake) return; val what = j.optString("do"); if (what != "close" && ui.page != Page.CAMERA && ui.page != Page.PERMISSION) { if (ui.adding) endPages(); ui.sheaf = null; ui.safe = null; ui.shown = null; ui.page = Page.CAMERA; seen.clear(); turn() }
    when (what) {
      "open" -> { watched = true; ui.timer = j.optInt("delay", ui.timer).coerceIn(0, 30); val video = j.optBoolean("video", ui.mode == Mode.VIDEO); if (video != (ui.mode == Mode.VIDEO)) mode(if (video) Mode.VIDEO else Mode.PHOTO) }
      "shoot" -> if (!ui.rolling && ui.count == 0) shutter()
      "stop" -> if (ui.count > 0 || ui.rolling || ui.gathering >= 0) shutter()
      "flip" -> if (ui.canFlip && !ui.rolling && ui.count == 0) flip()
      "mode" -> if (!ui.rolling && ui.count == 0) mode(runCatching { Mode.valueOf(j.optString("name")) }.getOrNull() ?: if (j.optBoolean("video")) Mode.VIDEO else Mode.PHOTO)
      "delay" -> { ui.timer = j.optInt("value").coerceIn(0, 30); prefs.edit().putInt("timer", ui.timer).apply() }
      "zoom" -> zoom((ui.zoom * Math.pow(1.15, j.optDouble("by", 0.0)).toFloat()).coerceIn(ui.zooms.first(), ui.zoomMax), false)
      "close" -> watched = false
    }
    redraw(); main.removeCallbacks(reporting); main.post(reporting)
  }

  /** Mengabarkan keadaan kamera ke jam, dan mengirim gambar kecil bidikannya setiap jamnya siap menerima. */
  private val reporting = object : Runnable {
    private var tiny: Bitmap? = null; private var copying = false
    override fun run() {
      main.removeCallbacks(this); if (!awake || !ui.wrist) return; main.postDelayed(this, if (ui.wristOn && watched) 120 else 700)
      if (ui.rolling != filming) { filming = ui.rolling; if (!filming) taken++ }
      wrist.state(org.json.JSONObject().put("app", "Olyzano Cam").put("state", if (cam.open && ui.problem == null) "open" else "opening").put("side", if (ui.front) "front" else "back").put("video", ui.mode == Mode.VIDEO).put("mode", ui.mode.name).put("title", ui.mode.title).put("delay", ui.timer).put("count", ui.count)
        .put("recording", ui.rolling).put("secs", ui.seconds).put("shots", taken).put("flip", ui.canFlip).put("zoom", (ui.zoom * 10).toInt() / 10.0).put("busy", ui.merging >= 0 || ui.total > 0).put("why", ui.problem ?: org.json.JSONObject.NULL))
      if (!wrist.hungry || !watched || copying || !ui.live || ui.page != Page.CAMERA || (finder.holder.surface as android.view.Surface?)?.isValid != true) return
      val w = 240; val h = if (tall) 426 else 320; val b = tiny?.takeIf { it.height == h } ?: Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).also { tiny = it }; val lean = if (ui.film?.level == true) 0 else held; copying = true
      runCatching { PixelCopy.request(finder, b, { done -> PALM.execute {
        val jpeg = if (done != PixelCopy.SUCCESS) null else runCatching { val up = if (lean == 0) b else Bitmap.createBitmap(b, 0, 0, w, h, android.graphics.Matrix().apply { postRotate(lean.toFloat()) }, false); java.io.ByteArrayOutputStream(16_000).also { up.compress(Bitmap.CompressFormat.JPEG, 55, it) }.toByteArray() }.getOrNull()
        main.post { copying = false; if (jpeg != null && awake) wrist.frame(jpeg) } } }, main) }.onFailure { copying = false }
    }
  }

  // ---------- Telapak tangan ----------

  private class Hands(c: Context) { val palm = Nets.open(c, "telapak"); val hand = Nets.open(c, "tangan"); val find = Palms(palm, hand); fun close() { palm.close(); hand.close() } }
  private var hands: Hands? = null; private var broken = false; private var twice = 0; private var rest = 0L
  /** Beberapa kali per detik melihat apakah ada telapak yang diangkat. Hanya jika fiturnya dinyalakan. */
  private val watching = object : Runnable {
    private val b by lazy { Bitmap.createBitmap(288, 384, Bitmap.Config.ARGB_8888) }; private var copying = false
    override fun run() {
      main.removeCallbacks(this); if (!awake) return; main.postDelayed(this, if (twice > 0) 160 else 380)
      if (!ui.palm || broken || ui.mode == Mode.VIDEO || ui.mode == Mode.MANUAL || ui.page != Page.CAMERA || !ui.live || ui.count > 0 || cam.busy || ui.merging >= 0 || ui.more || SystemClock.uptimeMillis() < rest || copying || (finder.holder.surface as android.view.Surface?)?.isValid != true) { if (ui.palmSeen && ui.count == 0) { ui.palmSeen = false; redraw() }; return }
      copying = true
      runCatching { PixelCopy.request(finder, b, { done -> PALM.execute {
        val seen = done == PixelCopy.SUCCESS && runCatching { val px = IntArray(b.width * b.height); b.getPixels(px, 0, b.width, 0, 0, b.width, b.height); val h = hands ?: Hands(this@MainActivity).also { hands = it }; h.find.open(Pic(b.width, b.height, px)) != null }.onFailure { broken = true; Crash.note("pengenal telapak gagal", it) }.getOrDefault(false)
        main.post { copying = false; raised(seen) } } }, main) }.onFailure { copying = false }
    }
  }
  private fun raised(seen: Boolean) {
    twice = if (seen) twice + 1 else 0; if (ui.palmSeen != seen && ui.count == 0) { ui.palmSeen = seen; redraw() }
    if (twice < 2 || !ui.palm || ui.count > 0 || cam.busy || !cam.open || ui.page != Page.CAMERA) return
    twice = 0; rest = SystemClock.uptimeMillis() + 6000; ui.countFrom = maxOf(3, ui.timer); ui.count = ui.countFrom; main.postDelayed(second, 1000); stage.performHapticFeedback(android.view.HapticFeedbackConstants.LONG_PRESS); redraw()
  }

  /** Bitmap yang dibaca dan ditulis per baris. */
  private class Leaf(private val b: Bitmap) : Sheet { override val w = b.width; override val h = b.height
    override fun read(y: Int, rows: Int, into: IntArray) = b.getPixels(into, 0, w, 0, y, w, rows); override fun write(y: Int, rows: Int, from: IntArray) = b.setPixels(from, 0, w, 0, y, w, rows) }

  private companion object {
    // Milik proses, bukan layar: foto tetap selesai digabung walau layarnya ditutup
    val WORK = Executors.newSingleThreadExecutor()
    val IO = Executors.newSingleThreadExecutor()
    val PLAY = Executors.newSingleThreadExecutor()
    val EDIT = Executors.newSingleThreadExecutor() // mengubah buram dan membuat salinan, berurutan
    val PALM = Executors.newSingleThreadExecutor()
    val PORTRAIT by lazy { Portrait(begin = { Process.setThreadPriority(6) }) }
    val MERGE by lazy { Merge(begin = { Process.setThreadPriority(6) }) } // mengalah dari layar, supaya tetap mulus selama menggabung
  }
}
