package com.onelink

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ContentValues
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.ImageFormat
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.media.ImageReader
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.provider.MediaStore
import android.util.Size
import android.util.TypedValue
import android.view.Gravity
import android.view.OrientationEventListener
import android.view.Surface
import android.view.TextureView
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.view.ScaleGestureDetector
import android.graphics.drawable.GradientDrawable
import android.widget.TextView
import android.widget.ImageView
import android.content.ContentUris
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Paint
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.annotation.RequiresApi
import com.onelink.watch.Words.tr
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Kamera HP yang dikendalikan jam: foto, video, balik kamera, dan hitung mundur 0 sampai 30 detik.
 * Harus berupa layar yang terbuka, karena Android melarang kamera dipakai dari latar. Hasilnya masuk galeri (DCIM/Olyzano Link).
 * Semua perubahan terjadi di thread utama; kamera memakai threadnya sendiri hanya untuk menerima gambar.
 */
private const val YELLOW = 0xFFFFD60A.toInt()

@RequiresApi(29)
class WatchCamera : Activity(), TextureView.SurfaceTextureListener {
  private val main = Handler(Looper.getMainLooper())
  private lateinit var thread: HandlerThread
  private lateinit var back: Handler
  private lateinit var view: TextureView
  private lateinit var big: TextView
  private lateinit var line: TextView
  private lateinit var controls: LinearLayout
  private lateinit var top: FrameLayout
  private lateinit var focus: View
  private var tab = "iso" // kendali Pro yang penggarisnya sedang tampil
  private var last: Uri? = null // hasil terakhir, untuk gambar kecil di kiri bawah
  private var trigger: (() -> Unit)? = null // minta kamera memfokus sekali

  private var front = false
  private val settings = ProCamera()
  private var repeat: (() -> Unit)? = null // kirim ulang pratinjau setelah pengaturan berubah
  private var video = false
  private var delay = 0
  private var count = 0
  private var shots = 0
  private var recordedAt = 0L
  private var why: String? = null

  private var camera: CameraDevice? = null
  private var session: CameraCaptureSession? = null
  private var photo: ImageReader? = null
  private var recorder: MediaRecorder? = null
  private var file: Pair<Uri, ParcelFileDescriptor>? = null
  private var sensor = 90
  private var degrees = 0
  private var generation = 0 // kamera dibuka ulang: jawaban dari yang lama diabaikan
  private var orientation: OrientationEventListener? = null

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    now = this
    WatchHub.clearCameraNote(this)
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    video = intent.getBooleanExtra("video", false); delay = intent.getIntExtra("delay", 0).coerceIn(0, 30)
    thread = HandlerThread("oneLink-kamera").also { it.start() }; back = Handler(thread.looper)
    val root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
    view = TextureView(this).also { it.surfaceTextureListener = this }
    root.addView(view, FrameLayout.LayoutParams(-1, -1, Gravity.TOP or Gravity.CENTER_HORIZONTAL).apply { topMargin = dp(56) })
    focus = View(this).apply { visibility = View.GONE; background = GradientDrawable().apply { setStroke(dp(2), YELLOW) } }
    root.addView(focus, FrameLayout.LayoutParams(dp(72), dp(72)))
    big = label(140f).apply { visibility = View.GONE }
    root.addView(big, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))
    top = FrameLayout(this).apply { setPadding(dp(12), dp(6), dp(12), dp(6)) }
    root.addView(top, FrameLayout.LayoutParams(-1, dp(56), Gravity.TOP))
    line = label(13f).apply { setPadding(dp(12), dp(4), dp(12), dp(4)) }
    root.addView(line, FrameLayout.LayoutParams(-2, -2, Gravity.TOP or Gravity.CENTER_HORIZONTAL).apply { topMargin = dp(60) })
    controls = column().apply { setPadding(0, 0, 0, dp(16)) }
    root.addView(controls, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM))
    @Suppress("DEPRECATION")
    root.setOnApplyWindowInsetsListener { v, i -> v.setPadding(0, i.systemWindowInsetTop, 0, i.systemWindowInsetBottom); i }
    // Di pratinjau: cubit untuk zoom, ketuk untuk fokus, geser ke samping untuk ganti mode
    val pinch = ScaleGestureDetector(this, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
      override fun onScale(d: ScaleGestureDetector): Boolean { setZoom(settings.zoom.toDouble() * d.scaleFactor); return true }
      override fun onScaleEnd(d: ScaleGestureDetector) = show()
    })
    val touch = GestureDetector(this, object : GestureDetector.SimpleOnGestureListener() {
      override fun onDown(e: MotionEvent) = true
      override fun onSingleTapUp(e: MotionEvent): Boolean { focusAt(e.x, e.y); return true }
      override fun onFling(a: MotionEvent?, b: MotionEvent, vx: Float, vy: Float): Boolean {
        if (a == null || kotlin.math.abs(b.x - a.x) < dp(60) || kotlin.math.abs(vx) < kotlin.math.abs(vy) * 1.5f) return false
        val all = modes(); val to = all.indexOf(mode()) + if (b.x < a.x) 1 else -1
        if (to in all.indices) pickMode(all[to])
        return true
      }
    })
    view.setOnTouchListener { _, e -> pinch.onTouchEvent(e); if (!pinch.isInProgress && e.pointerCount == 1) touch.onTouchEvent(e); true }
    setContentView(root)
    orientation = object : OrientationEventListener(this) { override fun onOrientationChanged(d: Int) { if (d != ORIENTATION_UNKNOWN) degrees = ((d + 45) / 90 * 90) % 360 } }
    val need = listOf(Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO).filter { checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
    if (Manifest.permission.CAMERA in need) requestPermissions(need.toTypedArray(), 1)
    show()
  }

  private fun label(size: Float) = TextView(this).apply { setTextColor(Color.WHITE); setTextSize(TypedValue.COMPLEX_UNIT_SP, size); gravity = Gravity.CENTER; setShadowLayer(12f, 0f, 0f, Color.BLACK) }

  override fun onRequestPermissionsResult(code: Int, names: Array<out String>, results: IntArray) {
    if (granted(Manifest.permission.CAMERA)) return start()
    end("Izin kamera belum diberikan di HP")
  }
  private fun granted(p: String) = checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED

  override fun onResume() { super.onResume(); orientation?.enable(); if (view.isAvailable) start() }

  override fun onPause() {
    super.onPause()
    orientation?.disable()
    stopCount(); if (recorder != null) stopVideo(); close()
    if (!isFinishing && !isChangingConfigurations && granted(Manifest.permission.CAMERA)) end("Kamera di HP sudah ditutup") // app lain terbuka atau layar dikunci
  }

  override fun onDestroy() {
    if (now === this) { now = null; WatchHub.send(this, "cam") { put("state", "closed"); put("why", this@WatchCamera.why ?: JSONObject.NULL) } }
    main.removeCallbacksAndMessages(null); thread.quitSafely()
    super.onDestroy()
  }

  private fun end(reason: String?) { why = reason; finish() }

  /** Jam pindah ke kamera bawaan HP: tutup tanpa mengabari jam bahwa kamera ditutup. */
  fun leave() { if (now === this) now = null; finish() }

  // ---------- Perintah dari jam ----------

  fun command(j: JSONObject) { main.post {
    if (isDestroyed) return@post
    why = null
    when (j.optString("do")) {
      "open" -> { video = j.optBoolean("video", video); delay = j.optInt("delay", delay).coerceIn(0, 30); if (video) settings.preset("Otomatis") }
      "zoom" -> { setZoom(j.optDouble("value")) }
      "shoot" -> if (recorder == null && count == 0) { if (session == null) why = "Kamera belum siap" else if (delay == 0) fire() else { count = delay; tick() } }
      "stop" -> if (count > 0) stopCount() else if (recorder != null) stopVideo()
      "flip" -> if (recorder == null && count == 0) { front = !front; focus.visibility = View.GONE; start() }
      "mode" -> pickMode(if (j.optBoolean("video")) "Video" else "Foto")
      "delay" -> if (count == 0) delay = j.optInt("value").coerceIn(0, 30)
      "close" -> return@post end(null)
    }
    show()
  } }

  private val second = Runnable { count--; if (count <= 0) { count = 0; fire() } else tick() }
  private fun tick() { show(); main.postDelayed(second, 1000) }
  private fun stopCount() { main.removeCallbacks(second); count = 0; show() }
  private fun fire() { if (video) startVideo() else takePhoto(); show() }

  // ---------- Kendali di layar HP ----------

  private fun setZoom(value: Double) { settings.zoom(value); repeat?.invoke() }

  private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
  private fun column() = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
  private fun oval(fill: Int, ring: Int = 0) = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(fill); if (ring != 0) setStroke(dp(4), ring) }

  private fun button(text: String, size: Float, description: String, click: () -> Unit) = label(size).apply {
    this.text = text; contentDescription = description; minWidth = dp(44); minHeight = dp(44); setOnClickListener { click() }
  }

  // ---------- Mode ----------

  private fun modes() = listOf("Cepat", "Video", "Foto", "Malam", "Pro").filter { m ->
    when (m) { "Cepat" -> "Gerak cepat" in settings.presets(); "Malam" -> "Malam" in settings.presets(); else -> true }
  }

  private fun mode() = if (video) "Video" else when (settings.preset) { "Gerak cepat" -> "Cepat"; "Malam" -> "Malam"; "Manual" -> "Pro"; else -> "Foto" }

  private fun pickMode(m: String) {
    if (recorder != null || count > 0) return
    video = m == "Video"
    settings.preset(when (m) { "Cepat" -> "Gerak cepat"; "Malam" -> "Malam"; "Pro" -> "Manual"; else -> "Otomatis" })
    settings.point = null; focus.visibility = View.GONE
    repeat?.invoke(); show()
  }

  private fun focusAt(x: Float, y: Float) {
    if (session == null || view.width == 0 || view.height == 0) return
    val nx = x / view.width; val ny = y / view.height
    // Layar tegak, sensor terpasang menyamping; kamera depan juga dicerminkan di pratinjau
    settings.point = if (sensor == 270) 1 - ny to 1 - nx else ny to 1 - nx
    focus.visibility = View.VISIBLE; focus.x = view.x + x - dp(36); focus.y = view.y + y - dp(36)
    focus.scaleX = 1.3f; focus.scaleY = 1.3f; focus.animate().scaleX(1f).scaleY(1f).duration = 180
    repeat?.invoke(); trigger?.invoke()
  }

  // ---------- Susunan layar: atas (tutup, lampu, delay), bawah (zoom, Pro, mode, rana) ----------

  private fun panel() {
    if (!::controls.isInitialized) return
    val busy = recorder != null || count > 0
    top.removeAllViews()
    top.addView(button("✕", 22f, tr("Tutup")) { end(null) }, FrameLayout.LayoutParams(-2, -2, Gravity.START or Gravity.CENTER_VERTICAL))
    settings.lamp?.let { lamp -> top.addView(button("⚡ " + tr(lamp), 14f, tr("Lampu")) { settings.nextLamp(); repeat?.invoke(); show() }.apply { if (lamp != "Mati") setTextColor(YELLOW) },
      FrameLayout.LayoutParams(-2, -2, Gravity.CENTER)) }
    top.addView(button(if (delay == 0) "⏱" else "⏱ $delay", 18f, tr("Delay")) { if (!busy) { delay = if (delay < 3) 3 else if (delay < 10) 10 else 0; show() } }.apply { if (delay > 0) setTextColor(YELLOW) },
      FrameLayout.LayoutParams(-2, -2, Gravity.END or Gravity.CENTER_VERTICAL))

    controls.removeAllViews()
    zoomRow()
    if (mode() == "Pro") proRows()
    if (!busy) modeRow()
    shutterRow(busy)
  }

  private fun zoomRow() {
    val steps = settings.zoomSteps(); if (steps.isEmpty()) return
    val near = steps.minByOrNull { kotlin.math.abs(it - settings.zoom) }
    val row = LinearLayout(this).apply { gravity = Gravity.CENTER; setPadding(0, dp(6), 0, dp(6)) }
    steps.forEach { z ->
      val on = z == near
      val shown = if (on) settings.zoom else z
      val text = (if (shown % 1f == 0f) "%.0f".format(Locale.ROOT, shown) else "%.1f".format(Locale.ROOT, shown)) + if (on) "x" else ""
      row.addView(button(text, 12f, "Zoom $text") { setZoom(z.toDouble()); show() }.apply { background = oval(0x99000000.toInt()); if (on) setTextColor(YELLOW) },
        LinearLayout.LayoutParams(dp(44), dp(44)).apply { marginStart = dp(5); marginEnd = dp(5) })
    }
    controls.addView(row)
  }

  /** Seperti Pro di Samsung: satu baris nilai, lalu penggaris geser untuk yang dipilih. */
  private fun proRows() {
    val rows = settings.rows().filter { it.key != "preset" && it.key != "lamp" }
    val open = rows.firstOrNull { it.key == tab } ?: rows.firstOrNull() ?: return
    tab = open.key
    val names = mapOf("ev" to "EV", "iso" to "ISO", "shutter" to "Rana", "wb" to "WB", "focus" to "Fokus")
    val panel = column().apply { setBackgroundColor(0xCC000000.toInt()); setPadding(0, dp(6), 0, dp(6)) }
    val value = label(15f).apply { setTextColor(YELLOW) }
    val cells = HashMap<String, TextView>()
    fun say(r: ProCamera.Row, i: Int) {
      val v = tr(r.labels[i]).let { if (it == tr("Otomatis")) "Auto" else it }
      if (r.key == tab) value.text = "${names[r.key]} $v"
      cells[r.key]?.text = "${names[r.key]}\n$v"
    }
    // Terang diurutkan dari gelap ke terang
    val order = if (open.key == "ev") open.labels.indices.sortedBy { open.labels[it].toFloatOrNull() ?: 0f } else open.labels.indices.toList()
    panel.addView(value)
    panel.addView(Ruler(open.labels.size, order.indexOf(open.at), tr(open.name)) { i -> choose(open.key, order[i]); say(open, order[i]) }, LinearLayout.LayoutParams(-1, dp(36)))
    val bar = LinearLayout(this)
    rows.forEach { r ->
      val cell = button("", 12f, tr(r.name)) { tab = r.key; show() }.apply { if (r.key == tab) setTextColor(YELLOW) }
      cells[r.key] = cell
      bar.addView(cell, LinearLayout.LayoutParams(0, -2, 1f))
    }
    bar.addView(button("↺", 18f, tr("Atur ulang")) { settings.reset(); settings.point = null; focus.visibility = View.GONE; repeat?.invoke(); show() }, LinearLayout.LayoutParams(0, -2, 0.7f))
    panel.addView(bar)
    rows.forEach { say(it, it.at) }
    controls.addView(panel)
  }

  private fun modeRow() {
    val row = LinearLayout(this).apply { gravity = Gravity.CENTER; setPadding(0, dp(4), 0, dp(4)) }
    modes().forEach { m ->
      row.addView(button(tr(m), 14f, tr(m)) { pickMode(m) }.apply { if (m == mode()) setTextColor(YELLOW); isSelected = m == mode() },
        LinearLayout.LayoutParams(-2, -2).apply { marginStart = dp(9); marginEnd = dp(9) })
    }
    controls.addView(row)
  }

  private fun shutterRow(busy: Boolean) {
    val bar = FrameLayout(this).apply { setPadding(dp(28), dp(4), dp(28), 0) }
    val shutter = View(this).apply {
      background = if (recorder != null) GradientDrawable().apply { cornerRadius = dp(12).toFloat(); setColor(Color.RED); setStroke(dp(4), Color.WHITE) }
        else oval(if (video) Color.RED else Color.WHITE, 0x88FFFFFF.toInt())
      contentDescription = tr(if (busy) "Berhenti" else if (video) "Mulai rekam" else "Ambil foto")
      setOnClickListener { command(JSONObject().put("do", if (recorder != null || count > 0) "stop" else "shoot")) }
    }
    bar.addView(shutter, FrameLayout.LayoutParams(dp(72), dp(72), Gravity.CENTER))
    if (!busy) {
      val thumb = ImageView(this).apply {
        scaleType = ImageView.ScaleType.CENTER_CROP; background = GradientDrawable().apply { cornerRadius = dp(10).toFloat(); setColor(0x33FFFFFF) }; clipToOutline = true
        contentDescription = tr("Foto terakhir")
        last?.let { uri -> runCatching { setImageBitmap(contentResolver.loadThumbnail(uri, Size(160, 160), null)) } }
        setOnClickListener { last?.let { uri -> runCatching { startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)) } } }
      }
      bar.addView(thumb, FrameLayout.LayoutParams(dp(48), dp(48), Gravity.START or Gravity.CENTER_VERTICAL))
      bar.addView(button("⟲", 24f, tr("Balik")) { command(JSONObject().put("do", "flip")) }.apply { background = oval(0x33FFFFFF) },
        FrameLayout.LayoutParams(dp(48), dp(48), Gravity.END or Gravity.CENTER_VERTICAL))
    }
    controls.addView(bar)
  }

  private fun choose(key: String, index: Int) { settings.pick(key, index); repeat?.invoke() }

  /** Penggaris geser: nilai terpilih selalu di tengah, satu garis per nilai. */
  private inner class Ruler(private val size: Int, private var at: Int, name: String, private val pick: (Int) -> Unit) : View(this@WatchCamera) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val step = dp(18).toFloat()
    private var from = 0f
    private var start = 0

    init { contentDescription = name; isFocusable = true }

    private fun move(i: Int) { val to = i.coerceIn(0, size - 1); if (to != at) { at = to; pick(to); invalidate() } }

    override fun onDraw(c: Canvas) {
      for (i in 0 until size) {
        val x = width / 2f + (i - at) * step
        paint.color = if (i == at) YELLOW else 0x99FFFFFF.toInt(); paint.strokeWidth = dp(if (i == at) 3 else 1).toFloat()
        c.drawLine(x, height * (if (i == at) 0.1f else 0.3f), x, height * 0.85f, paint)
      }
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(e: MotionEvent): Boolean {
      if (e.action == MotionEvent.ACTION_DOWN) { from = e.x; start = at; parent.requestDisallowInterceptTouchEvent(true) }
      else if (e.action == MotionEvent.ACTION_MOVE) move(start + ((from - e.x) / step).toInt())
      return true
    }

    override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
      super.onInitializeAccessibilityNodeInfo(info)
      info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_FORWARD); info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD)
    }

    override fun performAccessibilityAction(action: Int, args: Bundle?): Boolean = when (action) {
      AccessibilityNodeInfo.ACTION_SCROLL_FORWARD -> { move(at + 1); true }
      AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD -> { move(at - 1); true }
      else -> super.performAccessibilityAction(action, args)
    }
  }

  /** Tulisan kecil di atas pratinjau: hanya pesan atau lama rekaman. */
  private fun status() {
    val secs = if (recorder != null) (System.currentTimeMillis() - recordedAt) / 1000 else 0
    val text = why?.let { tr(it) } ?: if (recorder != null) "%02d:%02d".format(secs / 60, secs % 60) else null
    line.visibility = if (text == null) View.GONE else View.VISIBLE; line.text = text
    line.setBackgroundColor(if (why == null) 0xCCD32F2F.toInt() else 0x99000000.toInt())
  }

  private val clock = object : Runnable { override fun run() { status(); if (recorder != null) main.postDelayed(this, 500) } }

  /** Tampilkan di HP dan kabarkan ke jam. */
  private fun show() {
    big.visibility = if (count > 0) View.VISIBLE else View.GONE; big.text = "$count"
    panel()
    main.removeCallbacks(clock); clock.run()
    WatchHub.send(this, "cam") {
      put("state", if (session != null || recorder != null) "open" else "opening"); put("side", if (front) "front" else "back"); put("video", video); put("delay", delay); put("count", count)
      settings.describe(this)
      put("recording", recorder != null); put("secs", if (recorder != null) (System.currentTimeMillis() - recordedAt) / 1000 else 0); put("shots", shots); put("flip", both()); put("why", why ?: JSONObject.NULL)
    }
  }

  private fun both() = runCatching { getSystemService(CameraManager::class.java).run { cameraIdList.map { getCameraCharacteristics(it).get(CameraCharacteristics.LENS_FACING) }.toSet() } }
    .getOrDefault(emptySet()).containsAll(listOf(CameraCharacteristics.LENS_FACING_FRONT, CameraCharacteristics.LENS_FACING_BACK))

  // ---------- Kamera ----------

  override fun onSurfaceTextureAvailable(s: SurfaceTexture, w: Int, h: Int) = start()
  override fun onSurfaceTextureSizeChanged(s: SurfaceTexture, w: Int, h: Int) = Unit
  override fun onSurfaceTextureDestroyed(s: SurfaceTexture) = true
  override fun onSurfaceTextureUpdated(s: SurfaceTexture) = Unit

  @SuppressLint("MissingPermission")
  private fun start() {
    if (!granted(Manifest.permission.CAMERA) || !view.isAvailable || isFinishing) return
    close()
    val mine = generation
    val manager = getSystemService(CameraManager::class.java)
    runCatching {
      val want = if (front) CameraCharacteristics.LENS_FACING_FRONT else CameraCharacteristics.LENS_FACING_BACK
      val id = manager.cameraIdList.firstOrNull { manager.getCameraCharacteristics(it).get(CameraCharacteristics.LENS_FACING) == want } ?: manager.cameraIdList.first()
      val c = manager.getCameraCharacteristics(id)
      sensor = c.get(CameraCharacteristics.SENSOR_ORIENTATION) ?: 90
      settings.load(c)
      focus.visibility = View.GONE
      latest()
      panel()
      val sizes = c.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)!!
      val still = sizes.getOutputSizes(ImageFormat.JPEG).maxBy { it.width.toLong() * it.height }
      val seen = preview(sizes.getOutputSizes(SurfaceTexture::class.java).toList(), still)
      view.surfaceTexture!!.setDefaultBufferSize(seen.width, seen.height)
      fit(seen)
      photo = ImageReader.newInstance(still.width, still.height, ImageFormat.JPEG, 2).apply {
        setOnImageAvailableListener({ r ->
          val bytes = r.acquireNextImage()?.use { i -> i.planes[0].buffer.let { b -> ByteArray(b.remaining()).also(b::get) } } ?: return@setOnImageAvailableListener
          val ok = runCatching { savePhoto(bytes) }.isSuccess
          main.post { if (ok) shots++ else why = "Foto tidak bisa disimpan"; show() }
        }, back)
      }
      manager.openCamera(id, object : CameraDevice.StateCallback() {
        override fun onOpened(d: CameraDevice) { main.post { if (mine != generation) d.close() else { camera = d; watchOnly() } } }
        override fun onDisconnected(d: CameraDevice) { d.close(); lost(mine, "Kamera dipakai app lain") }
        override fun onError(d: CameraDevice, code: Int) { d.close(); lost(mine, "Kamera HP sedang bermasalah") }
      }, back)
    }.onFailure { why = "Kamera HP tidak bisa dibuka"; show() }
  }

  private fun lost(mine: Int, reason: String) { main.post { if (mine == generation) { if (recorder != null) stopVideo(); close(); why = reason; show() } } }

  /** Pratinjau dengan bentuk yang sama dengan fotonya, paling besar 1920. */
  private fun preview(all: List<Size>, still: Size): Size {
    val same = all.filter { it.width <= 1920 && kotlin.math.abs(it.width.toFloat() / it.height - still.width.toFloat() / still.height) < 0.02f }
    return same.maxByOrNull { it.width } ?: all.filter { it.width <= 1920 }.maxByOrNull { it.width } ?: all.first()
  }

  /** Layar ini selalu tegak, jadi lebar sensor menjadi tinggi gambar. */
  private fun fit(s: Size) {
    val parent = view.parent as View; if (parent.width == 0) return
    val scale = minOf(parent.width.toFloat() / s.height, parent.height.toFloat() / s.width)
    view.layoutParams = (view.layoutParams as FrameLayout.LayoutParams).apply { width = (s.height * scale).toInt(); height = (s.width * scale).toInt() }
  }

  private fun surface() = Surface(view.surfaceTexture)

  /** Sesi baru dengan pratinjau dan satu tujuan lain: foto atau perekam. */
  @Suppress("DEPRECATION")
  private fun connect(extra: Surface, template: Int, targets: (Surface) -> List<Surface>, ready: () -> Unit) {
    val d = camera ?: return
    val mine = generation; val shown = surface()
    session = null
    runCatching {
      d.createCaptureSession(listOf(shown, extra), object : CameraCaptureSession.StateCallback() {
        override fun onConfigured(s: CameraCaptureSession) { main.post {
          if (mine != generation || camera !== d) return@post
          runCatching {
            val send = {
              s.setRepeatingRequest(d.createCaptureRequest(template).apply {
                targets(shown).forEach(::addTarget)
                set(CaptureRequest.CONTROL_AF_MODE, if (video) CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_VIDEO else CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE)
                settings.apply(this, false)
              }.build(), null, back)
              Unit
            }
            send()
            repeat = { runCatching { send() }.onFailure { why = "Pengaturan itu ditolak kamera"; status() } }
            trigger = { runCatching {
              s.capture(d.createCaptureRequest(template).apply {
                targets(shown).forEach(::addTarget)
                settings.apply(this, false)
                set(CaptureRequest.CONTROL_AF_TRIGGER, CaptureRequest.CONTROL_AF_TRIGGER_START)
              }.build(), null, back)
            } }
            session = s; ready()
          }.onFailure { why = "Kamera HP gagal dimulai" }
          show()
        } }
        override fun onConfigureFailed(s: CameraCaptureSession) { lost(mine, "Kamera HP gagal dimulai") }
      }, back)
    }.onFailure { lost(mine, "Kamera HP gagal dimulai") }
  }

  private fun watchOnly() { connect(photo!!.surface, CameraDevice.TEMPLATE_PREVIEW, { listOf(it) }) {} }

  private fun close() {
    generation++
    session = null; repeat = null; trigger = null
    runCatching { camera?.close() }; camera = null
    runCatching { photo?.close() }; photo = null
  }

  private fun takePhoto() {
    val d = camera; val s = session; val p = photo
    if (d == null || s == null || p == null) { why = "Kamera belum siap"; return }
    runCatching {
      s.capture(d.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE).apply {
        addTarget(p.surface)
        set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE)
        set(CaptureRequest.JPEG_ORIENTATION, CamService.rotation(sensor, degrees, front))
        set(CaptureRequest.JPEG_QUALITY, 95.toByte())
        settings.apply(this, true)
      }.build(), null, back)
      view.alpha = 0.3f; view.animate().alpha(1f).duration = 180
    }.onFailure { why = "Foto gagal diambil" }
  }

  private fun fresh(kind: String, type: String, where: Uri): Uri {
    val name = "oneLink_" + SimpleDateFormat("yyyyMMdd_HHmmss_SSS", Locale.US).format(Date())
    return contentResolver.insert(where, ContentValues().apply {
      put(MediaStore.MediaColumns.DISPLAY_NAME, "$name.$kind"); put(MediaStore.MediaColumns.MIME_TYPE, type)
      put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DCIM + "/Olyzano Link"); put(MediaStore.MediaColumns.IS_PENDING, 1)
    }) ?: error("galeri menolak")
  }
  private fun done(uri: Uri) = contentResolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)

  private fun savePhoto(bytes: ByteArray) {
    val uri = fresh("jpg", "image/jpeg", MediaStore.Images.Media.EXTERNAL_CONTENT_URI)
    runCatching { contentResolver.openOutputStream(uri)!!.use { it.write(bytes) }; done(uri) }.onFailure { contentResolver.delete(uri, null, null); throw it }
    last = uri
  }

  /** Hasil terakhir buatan app ini di galeri, untuk gambar kecil. */
  private fun latest() {
    if (last != null) return
    runCatching {
      contentResolver.query(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, arrayOf(MediaStore.MediaColumns._ID), MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ?",
        arrayOf(Environment.DIRECTORY_DCIM + "/oneLink%"), MediaStore.MediaColumns.DATE_ADDED + " DESC")?.use {
        if (it.moveToFirst()) last = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, it.getLong(0))
      }
    }
  }

  @Suppress("DEPRECATION")
  private fun startVideo() {
    val d = camera ?: run { why = "Kamera belum siap"; return }
    val sizes = getSystemService(CameraManager::class.java).getCameraCharacteristics(d.id).get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)!!.getOutputSizes(MediaRecorder::class.java).toList()
    val size = sizes.firstOrNull { it.width == 1920 && it.height == 1080 } ?: CamService.pickSize(sizes)
    val sound = granted(Manifest.permission.RECORD_AUDIO)
    runCatching {
      val uri = fresh("mp4", "video/mp4", MediaStore.Video.Media.EXTERNAL_CONTENT_URI)
      val out = uri to contentResolver.openFileDescriptor(uri, "rw")!!
      file = out
      val r = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(this) else MediaRecorder()
      recorder = r
      if (sound) r.setAudioSource(MediaRecorder.AudioSource.CAMCORDER)
      r.setVideoSource(MediaRecorder.VideoSource.SURFACE)
      r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
      r.setOutputFile(out.second.fileDescriptor)
      r.setVideoEncodingBitRate(if (size.width >= 1920) 16_000_000 else 8_000_000); r.setVideoFrameRate(30); r.setVideoSize(size.width, size.height)
      r.setVideoEncoder(MediaRecorder.VideoEncoder.H264)
      if (sound) { r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC); r.setAudioSamplingRate(48_000); r.setAudioEncodingBitRate(128_000) }
      r.setOrientationHint(CamService.rotation(sensor, degrees, front))
      r.prepare()
      recordedAt = System.currentTimeMillis()
      connect(r.surface, CameraDevice.TEMPLATE_RECORD, { listOf(it, r.surface) }) {
        runCatching { r.start() }.onFailure { drop(); why = "Rekaman gagal dimulai"; watchOnly() }
        recordedAt = System.currentTimeMillis()
        if (!sound) why = "Tanpa suara, izin mikrofon belum diberikan"
      }
    }.onFailure { drop(); why = "Rekaman gagal dimulai"; watchOnly() }
  }

  /** Buang rekaman yang gagal, supaya tidak ada video kosong di galeri. */
  private fun drop() {
    runCatching { recorder?.release() }; recorder = null
    file?.let { (uri, fd) -> runCatching { fd.close() }; runCatching { contentResolver.delete(uri, null, null) } }; file = null
  }

  private fun stopVideo() {
    val r = recorder ?: return; val out = file
    runCatching { session?.stopRepeating() }
    // stop() gagal jika belum ada satu gambar pun, misalnya ditekan dua kali dengan cepat
    if (out == null || runCatching { r.stop() }.isFailure) { drop(); why = "Rekaman terlalu pendek" }
    else { r.release(); recorder = null; file = null; runCatching { out.second.close() }; done(out.first); shots++ }
    if (camera != null && photo != null) watchOnly()
    show()
  }

  companion object {
    /** Layar kamera yang sedang terbuka, tempat perintah dari jam. */
    @Volatile var now: WatchCamera? = null
      private set
  }
}
