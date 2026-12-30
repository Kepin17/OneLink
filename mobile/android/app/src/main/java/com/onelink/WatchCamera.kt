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
import android.widget.TextView
import androidx.annotation.RequiresApi
import com.onelink.watch.Words.tr
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Kamera HP yang dikendalikan jam: foto, video, balik kamera, dan hitung mundur 0 sampai 30 detik.
 * Harus berupa layar yang terbuka, karena Android melarang kamera dipakai dari latar. Hasilnya masuk galeri (DCIM/oneLink).
 * Semua perubahan terjadi di thread utama; kamera memakai threadnya sendiri hanya untuk menerima gambar.
 */
@RequiresApi(29)
class WatchCamera : Activity(), TextureView.SurfaceTextureListener {
  private val main = Handler(Looper.getMainLooper())
  private lateinit var thread: HandlerThread
  private lateinit var back: Handler
  private lateinit var view: TextureView
  private lateinit var big: TextView
  private lateinit var line: TextView

  private var front = false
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
    val dp = resources.displayMetrics.density
    val root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
    view = TextureView(this).also { it.surfaceTextureListener = this }
    root.addView(view, FrameLayout.LayoutParams(-1, -1, Gravity.CENTER))
    big = label(140f).apply { visibility = View.GONE }
    root.addView(big, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))
    line = label(15f).apply { setPadding((18 * dp).toInt(), (10 * dp).toInt(), (18 * dp).toInt(), (10 * dp).toInt()); setBackgroundColor(0x99000000.toInt()) }
    root.addView(line, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM))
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

  // ---------- Perintah dari jam ----------

  fun command(j: JSONObject) { main.post {
    if (isDestroyed) return@post
    why = null
    when (j.optString("do")) {
      "open" -> { video = j.optBoolean("video", video); delay = j.optInt("delay", delay).coerceIn(0, 30) }
      "shoot" -> if (recorder == null && count == 0) { if (session == null) why = "Kamera belum siap" else if (delay == 0) fire() else { count = delay; tick() } }
      "stop" -> if (count > 0) stopCount() else if (recorder != null) stopVideo()
      "flip" -> if (recorder == null && count == 0) { front = !front; start() }
      "mode" -> if (recorder == null && count == 0) video = j.optBoolean("video")
      "delay" -> if (count == 0) delay = j.optInt("value").coerceIn(0, 30)
      "close" -> return@post end(null)
    }
    show()
  } }

  private val second = Runnable { count--; if (count <= 0) { count = 0; fire() } else tick() }
  private fun tick() { show(); main.postDelayed(second, 1000) }
  private fun stopCount() { main.removeCallbacks(second); count = 0; show() }
  private fun fire() { if (video) startVideo() else takePhoto(); show() }

  /** Tampilkan di HP dan kabarkan ke jam. */
  private fun show() {
    big.visibility = if (count > 0) View.VISIBLE else View.GONE; big.text = "$count"
    val side = if (front) "Kamera depan" else "Kamera belakang"
    line.text = why?.let { tr(it) } ?: if (recorder != null) tr("Merekam, hentikan dari jam") else tr("%s, dikendalikan dari jam", tr(side))
    WatchHub.send(this, "cam") {
      put("state", if (session != null || recorder != null) "open" else "opening"); put("side", if (front) "front" else "back"); put("video", video); put("delay", delay); put("count", count)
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
            s.setRepeatingRequest(d.createCaptureRequest(template).apply {
              targets(shown).forEach(::addTarget)
              set(CaptureRequest.CONTROL_AF_MODE, if (video) CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_VIDEO else CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE)
            }.build(), null, back)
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
    session = null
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
      }.build(), null, back)
      view.alpha = 0.3f; view.animate().alpha(1f).duration = 180
    }.onFailure { why = "Foto gagal diambil" }
  }

  private fun fresh(kind: String, type: String, where: Uri): Uri {
    val name = "oneLink_" + SimpleDateFormat("yyyyMMdd_HHmmss_SSS", Locale.US).format(Date())
    return contentResolver.insert(where, ContentValues().apply {
      put(MediaStore.MediaColumns.DISPLAY_NAME, "$name.$kind"); put(MediaStore.MediaColumns.MIME_TYPE, type)
      put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DCIM + "/oneLink"); put(MediaStore.MediaColumns.IS_PENDING, 1)
    }) ?: error("galeri menolak")
  }
  private fun done(uri: Uri) = contentResolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)

  private fun savePhoto(bytes: ByteArray) {
    val uri = fresh("jpg", "image/jpeg", MediaStore.Images.Media.EXTERNAL_CONTENT_URI)
    runCatching { contentResolver.openOutputStream(uri)!!.use { it.write(bytes) }; done(uri) }.onFailure { contentResolver.delete(uri, null, null); throw it }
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
