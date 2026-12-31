package com.onecamera

import android.Manifest
import android.animation.ValueAnimator
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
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
import android.os.Process
import android.provider.Settings
import android.view.KeyEvent
import android.view.OrientationEventListener
import android.view.PixelCopy
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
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
  private lateinit var manager: CameraManager
  private val prefs by lazy { getSharedPreferences("setelan", MODE_PRIVATE) }
  private var lens: Lens? = null
  private var onWide = false // lensa lebar yang punya kamera sendiri
  private var last: Uri? = null
  private var held = 0
  private var awake = false
  private var sensor: OrientationEventListener? = null
  private var backCall: Any? = null

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    manager = getSystemService(CameraManager::class.java); cam = Cam(manager, this); store = Store(applicationContext)
    ui.flash = Flash.values()[prefs.getInt("kilat", 0).coerceIn(0, 2)]; ui.timer = prefs.getInt("timer", 0); ui.grid = prefs.getBoolean("garis", false); ui.stack = prefs.getBoolean("gabung", true); ui.mirror = prefs.getBoolean("cermin", true)
    screens.still = !ValueAnimator.areAnimatorsEnabled()

    finder = SurfaceView(this).also { it.holder.addCallback(this) }
    stage = Stage(this, { palette(ui.page) }, screens::draw)
    val root = object : ViewGroup(this) {
      override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
        val w = r - l; val unit = w / 412f; val top = (Screens.viewTop(ui.top) * unit).toInt()
        finder.layout(0, top, w, top + w * 4 / 3); stage.layout(0, 0, w, b - t)
      }
      override fun onMeasure(w: Int, h: Int) {
        val x = MeasureSpec.getSize(w); val y = MeasureSpec.getSize(h); setMeasuredDimension(x, y)
        finder.measure(MeasureSpec.makeMeasureSpec(x, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(x * 4 / 3, MeasureSpec.EXACTLY)); stage.measure(MeasureSpec.makeMeasureSpec(x, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(y, MeasureSpec.EXACTLY))
      }
    }
    root.setBackgroundColor(Color.BLACK); root.addView(finder); root.addView(stage)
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

  private fun granted() = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
  private fun night() = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
  /** Layar kamera dan hasil selalu gelap supaya warna foto tidak tertipu. Halaman lain mengikuti HP. */
  private fun palette(page: Page) = if (page == Page.CAMERA || page == Page.RESULT || night()) Look.DARK else Look.LIGHT

  /** Izin sudah ada: baca kemampuan HP. Pertama kali dibuka, hasilnya ditampilkan dulu. */
  private fun enter() {
    if (ui.page == Page.PERMISSION) { ui.page = if (prefs.getBoolean("dicek", false)) Page.CAMERA else Page.CHECK; prefs.edit().putBoolean("dicek", true).apply() }
    if (last == null) IO.execute { val u = store.last(); val b = u?.let(store::small); main.post { if (last == null && u != null) { last = u; ui.thumb = b; redraw() } } }
    turn()
  }

  override fun onResume() { super.onResume(); awake = true; sensor?.enable(); if (granted()) { enter(); start() } else ui.page = Page.PERMISSION; redraw(); main.post(tick) }
  override fun onPause() { super.onPause(); awake = false; sensor?.disable(); stopCount(); main.removeCallbacks(tick); main.removeCallbacks(retry); tries = 0; cam.stop() }
  override fun onDestroy() { main.removeCallbacksAndMessages(null); cam.stop(); super.onDestroy() }
  override fun onRequestPermissionsResult(code: Int, names: Array<out String>, results: IntArray) { if (granted()) { enter(); start() }; redraw() }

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
    val used = if (onWide && l.wide != null) Probe.wide ?: l else l
    val low = if (l.wide != null) 0.5f else l.zooms?.lower ?: 1f
    ui.zooms = listOfNotNull(if (low < 0.9f) (if (low in 0.45f..0.62f) 0.5f.coerceAtLeast(low) else low) else null, 1f, 2f)
    ui.zoomMax = (l.zooms?.upper ?: 4f).coerceIn(2f, 10f)
    val top = l.evRange.last * l.evStep; ui.evs = if (l.evStep > 0) Values.evs(maxOf(-3f, l.evRange.first * l.evStep), minOf(3f, top)) else listOf(0f)
    if (ui.dials.isEmpty() || dialsFor != l.id) { dialsFor = l.id; ui.dials = dials(l); ui.dial = 0 }
    val size = used.preview; finder.holder.setFixedSize(size.width, size.height) // ukuran gambar kamera, bukan ukuran di layar
    wish(); cam.start(used, used.id); redraw()
  }
  private var dialsFor = ""

  private var tries = 0
  private val retry = Runnable { start() }
  override fun ready(lens: Lens) { ui.problem = null; tries = 0; redraw() }
  override fun live() { ui.live = true; redraw() }
  override fun failed(reason: String, again: Boolean) {
    ui.problem = reason; ui.live = false; ui.total = 0; stopCount(); redraw()
    // Baru kembali dari app kamera lain: kameranya sering baru bebas setelah sebentar
    if (again && awake && tries < 4) main.postDelayed(retry, 400L shl tries++)
  }

  /** Menyusun permintaan kamera dari keadaan layar. */
  private fun wish() {
    val l = lens ?: return; val w = cam.wish; val manual = ui.mode == Mode.MANUAL
    ui.hasFlash = l.flash && ui.mode != Mode.NIGHT && !manual
    w.zoom = if (onWide) ui.zoom / 0.5f else ui.zoom
    w.flash = if (ui.hasFlash) ui.flash else Flash.OFF
    w.ev = if (manual) pick("Terang")?.let { evs.getOrNull(it - 1) } ?: 0f else ui.ev
    w.iso = if (manual) pick("ISO")?.let { isos.getOrNull(it - 1) } else null
    w.timeNs = if (manual) pick("Rana")?.let { times.getOrNull(it - 1) }?.let { 1_000_000_000L / it } else null
    if (w.iso == null || w.timeNs == null) { w.iso = null; w.timeNs = null }
    w.far = if (manual) pick("Fokus")?.let { fars.getOrNull(it - 1) }?.let { if (it == 0) 0f else 100f / it } else null
    w.white = if (manual) whites.getOrNull(pick("Warna") ?: 0)?.first ?: CameraMetadata.CONTROL_AWB_MODE_AUTO else CameraMetadata.CONTROL_AWB_MODE_AUTO
  }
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
    if (m == ui.mode) return redraw()
    ui.mode = m; ui.more = false; ui.light = false; ui.bars = null; dropFocus(); stage.performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK); sync()
  }
  override fun flip() { if (cam.busy) return; zoomer?.cancel(); ui.front = !ui.front; ui.zoom = 1f; onWide = false; ui.ev = 0f; ui.more = false; ui.light = false; start() }
  override fun flash() { ui.flash = Flash.values()[(ui.flash.ordinal + 1) % 3]; prefs.edit().putInt("kilat", ui.flash.ordinal).apply(); sync() }
  override fun timer() { ui.timer = when (ui.timer) { 0 -> 3; 3 -> 5; 5 -> 10; else -> 0 }; prefs.edit().putInt("timer", ui.timer).apply(); redraw() }
  override fun light() { ui.light = !ui.light; ui.more = false; if (ui.light) dropFocus(); redraw() }
  override fun more() { ui.more = !ui.more; ui.light = false; redraw() }
  override fun toggle(what: String) {
    when (what) { "grid" -> { ui.grid = !ui.grid; prefs.edit().putBoolean("garis", ui.grid).apply() }; "stack" -> { ui.stack = !ui.stack; prefs.edit().putBoolean("gabung", ui.stack).apply() }; "mirror" -> { ui.mirror = !ui.mirror; prefs.edit().putBoolean("cermin", ui.mirror).apply() } }
    redraw()
  }
  private var zoomer: ValueAnimator? = null
  override fun zoom(value: Float, glide: Boolean) {
    zoomer?.cancel(); zoomer = null; val from = ui.zoom
    val far = { z: Float -> z < 0.95f && lens?.wide != null } // lensa lebar yang punya kamera sendiri: tidak bisa meluncur ke sana
    if (!glide || screens.still || from == value || far(from) != far(value)) return zoomTo(value)
    zoomer = ValueAnimator.ofFloat(0f, 1f).apply { duration = 260; interpolator = DecelerateInterpolator(1.6f)
      addUpdateListener { val t = it.animatedValue as Float; zoomTo(if (t >= 1f) value else from * (value / from).toDouble().pow(t.toDouble()).toFloat()) }; start() }
  }
  private fun zoomTo(value: Float) {
    if (value == ui.zoom) return
    ui.zoom = value; val wide = value < 0.95f && lens?.wide != null
    if (wide != onWide && !cam.busy) { onWide = wide; start() } else sync()
  }
  override fun ev(value: Float) { if (value == ui.ev) return; ui.ev = value; if (ui.focus?.locked != true) keepFocus(); sync() }

  private val release = Runnable { dropFocus(); cam.unfocus(); redraw() }
  private val lock = Runnable { cam.wish.locked = true; cam.apply() }
  private fun keepFocus() { main.removeCallbacks(release); if (ui.focus != null) main.postDelayed(release, 4500) }
  private fun dropFocus() { main.removeCallbacks(release); main.removeCallbacks(lock); if (ui.focus != null) { ui.focus = null; cam.wish.spot = null; cam.wish.locked = false } }
  override fun focus(x: Float, y: Float, lock: Boolean) {
    if (!cam.open || cam.busy) return
    ui.focus = Focus(x, y, lock); main.removeCallbacks(this.lock); cam.focus(x, y)
    if (lock) { main.removeCallbacks(release); main.postDelayed(this.lock, 800) } else keepFocus()
    redraw()
  }

  override fun open(page: Page) {
    if (cam.busy) return
    ui.more = false; ui.light = false
    if (page == Page.RESULT) { val u = last ?: return; ui.shown = null; ui.page = page; IO.execute { val s = store.open(u); main.post { if (ui.page == Page.RESULT) { if (s == null) { ui.page = Page.CAMERA; ui.thumb = null; last = null; say("Fotonya sudah tidak ada") } else ui.shown = s; turn(); redraw() } } } }
    else ui.page = page
    turn(); redraw()
  }
  override fun gallery() {
    val u = last ?: return
    // Galeri HP membuka foto ini, dan foto lain bisa digeser di sana
    runCatching { startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(u, "image/jpeg").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)) }.onFailure { say("Tidak ada app galeri di HP ini") }
  }
  override fun closer() {
    val u = last ?: return; val s = ui.shown ?: return
    IO.execute { val a = store.sharp(u, false); val b = if (s.single != null) store.sharp(u, true) else null; main.post { if (ui.shown === s) { a?.let { s.picture = it }; b?.let { s.single = it }; redraw() } } }
  }
  override fun back() {
    val s = ui.shown
    if (ui.page == Page.RESULT && s != null && (s.asking || s.more || s.zoom > 1.01f)) { s.asking = false; s.more = false; s.zoom = 1f; s.dx = 0f; s.dy = 0f }
    else if (ui.page != Page.CAMERA) { ui.page = Page.CAMERA; ui.shown = null } else { ui.more = false; ui.light = false }
    turn(); redraw()
  }

  /** Setelah halaman berganti: warna ikon bilah status, dan tombol kembali hanya diambil alih di luar kamera. */
  private fun turn() {
    val bright = palette(ui.page) === Look.LIGHT; val flag = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
    window.insetsController?.setSystemBarsAppearance(if (bright) flag else 0, flag)
    if (Build.VERSION.SDK_INT < 33) return
    val want = ui.page == Page.RESULT || ui.page == Page.CHECK; val now = backCall as OnBackInvokedCallback?
    if (want && now == null) backCall = OnBackInvokedCallback { back() }.also { onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, it) }
    else if (!want && now != null) { onBackInvokedDispatcher.unregisterOnBackInvokedCallback(now); backCall = null }
  }
  @Deprecated("Android 12 ke bawah") @Suppress("DEPRECATION") override fun onBackPressed() { if (ui.page == Page.RESULT || ui.page == Page.CHECK) back() else super.onBackPressed() }

  override fun copyReport() { IO.execute { val report = runCatching { Probe.report(manager) }.getOrElse { "Laporan kamera tidak terbaca: $it\n" }; main.post { getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("Laporan kamera", Crash.head(this) + report + Crash.story() + Crash.last(this))); say("Laporan disalin") } } }
  override fun share() { val u = last ?: return; startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("image/jpeg").putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION).apply { clipData = ClipData.newRawUri(null, u) }, null)) }
  override fun delete() {
    val u = last ?: return
    IO.execute { val gone = store.delete(u); val next = store.last(); val b = next?.let(store::small); main.post { ui.shown = null; ui.page = Page.CAMERA; if (gone) { last = next; ui.thumb = b; say("Foto dihapus") } else say("Foto tidak bisa dihapus"); turn(); redraw() } }
  }

  // ---------- Memotret ----------

  override fun onKeyDown(code: Int, e: KeyEvent): Boolean {
    if (ui.page == Page.CAMERA && (code == KeyEvent.KEYCODE_VOLUME_DOWN || code == KeyEvent.KEYCODE_VOLUME_UP || code == KeyEvent.KEYCODE_CAMERA)) { if (e.repeatCount == 0) shutter(); return true }
    return super.onKeyDown(code, e)
  }
  override fun onKeyUp(code: Int, e: KeyEvent) = if (ui.page == Page.CAMERA && (code == KeyEvent.KEYCODE_VOLUME_DOWN || code == KeyEvent.KEYCODE_VOLUME_UP)) true else super.onKeyUp(code, e)

  override fun shutter() {
    if (ui.count > 0) { stopCount(); return redraw() }
    if (!cam.open || cam.busy || ui.problem != null) return
    if (ui.merging >= 0) return say("Foto tadi masih digabung")
    ui.more = false
    if (ui.timer > 0) { ui.count = ui.timer; main.postDelayed(second, 1000); redraw() } else fire()
  }
  private val second = object : Runnable { override fun run() { ui.count--; if (ui.count <= 0) { ui.count = 0; fire() } else main.postDelayed(this, 1000); redraw() } }
  private fun stopCount() { main.removeCallbacks(second); ui.count = 0 }

  private fun fire() {
    val night = ui.mode == Mode.NIGHT
    ui.total = ui.shots; ui.done = 0; turned = held
    cam.shoot(night && ui.ability?.bracket == true, ui.shots > 1)
    if (!cam.busy) ui.total = 0
    redraw()
  }
  private var turned = 0

  override fun shot(done: Int) { ui.done = done; if (done == 0) stage.performHapticFeedback(android.view.HapticFeedbackConstants.VIRTUAL_KEY); redraw() }
  override fun burstFailed(reason: String) { ui.total = 0; if (reason.isNotEmpty()) say(reason); redraw() }

  override fun burst(b: Burst) {
    ui.total = 0; ui.merging = 0f; redraw()
    val night = ui.mode == Mode.NIGHT; val at = System.currentTimeMillis(); val turn = Turn.upright(b.lens.sensor, turned, b.lens.front); val mirror = b.lens.front && ui.mirror
    WORK.execute {
      Process.setThreadPriority(5) // sedikit mengalah dari layar dan kamera
      val began = System.nanoTime(); val ref = b.frames.minBy { abs(it.ev) }
      val result = runCatching {
        if (mirror) b.frames.forEach { Turn.mirror(it.w, it.h, it.y, it.vu, turn) }
        // Memori habis: fotonya tetap disimpan dari satu jepretan
        val m = if (b.frames.size == 1) Merged(ref.w, ref.h, ref.y, ref.vu, 1) else try { MERGE.merge(b.frames, night) { p -> main.post { ui.merging = p * 0.9f; redraw() } } } catch (e: OutOfMemoryError) { Merged(ref.w, ref.h, ref.y, ref.vu, 1) }
        val uri = store.save(m.w, m.h, m.y, m.vu, turn, b.meta, Note(m.used, b.frames.size, (System.nanoTime() - began) / 1_000_000).toString(), at)
        if (b.frames.size > 1) store.keepSingle(uri, ref, turn)
        uri to store.small(uri)
      }
      main.post {
        ui.merging = -1f; result.onFailure { Crash.note("foto gagal disimpan", it) }
        result.onSuccess { (u, small) -> last = u; ui.thumb = small }.onFailure { say(if (it is java.io.IOException && it.message?.contains("ENOSPC") == true) "Penyimpanan HP penuh" else "Foto tidak bisa disimpan") }
        redraw()
      }
    }
  }

  private companion object {
    // Milik proses, bukan layar: foto tetap selesai digabung walau layarnya ditutup
    val WORK = Executors.newSingleThreadExecutor()
    val IO = Executors.newSingleThreadExecutor()
    val MERGE by lazy { Merge(begin = { Process.setThreadPriority(6) }) } // mengalah dari layar, supaya tetap mulus selama menggabung
  }
}
