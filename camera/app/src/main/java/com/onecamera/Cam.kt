package com.onecamera

import android.annotation.SuppressLint
import android.graphics.ImageFormat
import android.graphics.Rect
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraAccessException
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CameraMetadata as M
import android.hardware.camera2.CaptureFailure
import android.hardware.camera2.CaptureRequest as R
import android.hardware.camera2.CaptureResult
import android.hardware.camera2.TotalCaptureResult
import android.hardware.camera2.params.MeteringRectangle
import android.hardware.camera2.params.OutputConfiguration
import android.hardware.camera2.params.SessionConfiguration
import android.media.Image
import android.media.ImageReader
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.util.Size
import android.view.Surface
import kotlin.math.roundToInt

/** Yang diminta dari kamera. Semua diatur di thread utama lalu dikirim lewat Cam.apply. */
class Wish {
  var zoom = 1f
  var ev = 0f
  var flash = Flash.OFF
  var iso: Int? = null; var timeNs: Long? = null // manual, selalu berdua
  var far: Float? = null // jarak fokus manual, dioptri
  var white = M.CONTROL_AWB_MODE_AUTO
  var spot: MeteringRectangle? = null; var locked = false
}

/** Data satu foto untuk EXIF dan rincian. */
class Meta(val iso: Int, val timeNs: Long, val aperture: Float, val focal: Float, val flash: Boolean)

/** Rentetan yang sudah selesai: jepretan urut terang, dan data dari jepretan acuannya. */
class Burst(val frames: List<Frame>, val meta: Meta, val lens: Lens)

/**
 * Camera2: pratinjau dan jepretan YUV ukuran penuh dalam satu sesi, jadi tidak ada jeda saat tombol ditekan.
 * Callback kamera datang di thread sendiri, lalu keadaan diubah di thread utama. generation: jawaban dari sesi lama diabaikan.
 */
class Cam(private val manager: CameraManager, private val listener: Listener) {
  private companion object {
    const val PREVIEW = 0; const val STILL = 1
    // Milik proses dan tidak pernah dihentikan: Android masih mengirim jawaban kamera setelah layarnya ditutup
    val back by lazy { Handler(HandlerThread("kamera").also { it.start() }.looper) }
  }

  interface Listener {
    fun ready(lens: Lens) {}
    /** again: kemungkinan hanya sebentar, misalnya app kamera lain belum selesai menutup kameranya. */
    fun failed(reason: String, again: Boolean) {}
    fun shot(done: Int) {}
    fun burst(b: Burst) {}
    fun burstFailed(reason: String) {}
  }

  private val main = Handler(Looper.getMainLooper())
  private var device: CameraDevice? = null
  private var session: CameraCaptureSession? = null
  private var reader: ImageReader? = null
  private var target: Surface? = null
  private var generation = 0
  val wish = Wish()
  var lens: Lens? = null; private set
  @Volatile private var seen: TotalCaptureResult? = null
  private var job: Job? = null
  val busy get() = job != null
  val open get() = session != null

  /** Ukuran otomatis HP untuk pemandangan sekarang: ISO kali rana, dan nilai yang ditampilkan di Manual. */
  fun metered(): Pair<Int, Long>? { val r = seen ?: return null; val iso = r.get(CaptureResult.SENSOR_SENSITIVITY) ?: return null; val t = r.get(CaptureResult.SENSOR_EXPOSURE_TIME) ?: return null; return (iso * (r.get(CaptureResult.CONTROL_POST_RAW_SENSITIVITY_BOOST) ?: 100) / 100) to t }

  @SuppressLint("MissingPermission")
  fun start(l: Lens, id: String, texture: SurfaceTexture, step: Int = 0) {
    stop(); val mine = generation; lens = l
    val size: Size; val still: Size
    try { size = l.preview; still = l.stills[step] } catch (e: RuntimeException) { Crash.note("ukuran tidak ada", e); return lost(mine, "Kamera ini tidak memberi ukuran foto yang bisa dipakai.") }
    val smaller = { why: String -> main.post { if (mine == generation) { if (step + 1 < l.stills.size) start(l, id, texture, step + 1) else { stop(); listener.failed(why, false) } } }; Unit }
    Crash.note("buka kamera $id, pratinjau $size, foto $still")
    runCatching {
      texture.setDefaultBufferSize(size.width, size.height); val shown = Surface(texture); target = shown
      val r = ImageReader.newInstance(still.width, still.height, ImageFormat.YUV_420_888, if (l.bracket) 6 else 3).also { reader = it }
      r.setOnImageAvailableListener({ image(it) }, back)
      manager.openCamera(id, object : CameraDevice.StateCallback() {
        override fun onOpened(d: CameraDevice) { main.post { if (mine != generation) d.close() else { device = d; connect(d, shown, r.surface, mine, smaller) } } }
        override fun onDisconnected(d: CameraDevice) { d.close(); Crash.note("kamera $id diputus"); lost(mine, "Kamera sedang dipakai app lain. Buka One Camera lagi setelah app itu ditutup.", true) }
        override fun onError(d: CameraDevice, code: Int) { d.close(); Crash.note("kamera $id error $code"); lost(mine, if (code == ERROR_CAMERA_IN_USE || code == ERROR_MAX_CAMERAS_IN_USE) "Kamera sedang dipakai app lain." else "Kamera HP sedang bermasalah. Tutup One Camera, lalu buka lagi.", code != ERROR_CAMERA_DISABLED) }
      }, back)
    }.onFailure { Crash.note("kamera $id tidak terbuka", it); val off = (it as? CameraAccessException)?.reason == CameraAccessException.CAMERA_DISABLED; lost(mine, if (off) "Kamera dimatikan di setelan HP." else "Kamera HP tidak bisa dibuka.", !off) }
  }

  private fun lost(mine: Int, why: String, again: Boolean = false) { main.post { if (mine == generation) { stop(); listener.failed(why, again) } } }

  private fun connect(d: CameraDevice, shown: Surface, still: Surface, mine: Int, smaller: (String) -> Unit) {
    runCatching {
      d.createCaptureSession(SessionConfiguration(SessionConfiguration.SESSION_REGULAR, listOf(OutputConfiguration(shown), OutputConfiguration(still)), { main.post(it) }, object : CameraCaptureSession.StateCallback() {
        override fun onConfigured(s: CameraCaptureSession) { if (mine != generation) return; session = s; Crash.note("kamera siap"); apply(); lens?.let(listener::ready) }
        override fun onConfigureFailed(s: CameraCaptureSession) { Crash.note("ukuran foto ditolak"); smaller("Kamera HP menolak ukuran foto ini.") }
      }))
    }.onFailure { Crash.note("sesi gagal", it); smaller("Kamera HP gagal dimulai.") }
  }

  fun stop() {
    generation++
    job?.let { job = null; main.removeCallbacks(it.late); listener.burstFailed("") }
    runCatching { session?.close() }; session = null
    runCatching { device?.close() }; device = null
    // Ditutup di thread kamera: gambar yang sedang disalin di sana memakai memori pembaca ini
    reader?.let { r -> back.post { runCatching { r.close() } } }; reader = null
    target?.release(); target = null; seen = null
  }

  // ---------- Pratinjau ----------

  /** Mengirim ulang permintaan pratinjau sesuai wish. */
  fun apply() {
    val s = session ?: return
    runCatching { s.setRepeatingRequest(request(PREVIEW).build(), watch, back) }.onFailure {
      // Satu pengaturan yang ditolak HP tidak boleh membuat layarnya hitam: coba lagi dengan bawaan HP
      Crash.note("pengaturan pratinjau ditolak", it)
      runCatching { s.setRepeatingRequest(device!!.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply { addTarget(target!!) }.build(), watch, back) }.onFailure { e -> Crash.note("pratinjau gagal", e) }
    }
  }

  private val watch = object : CameraCaptureSession.CaptureCallback() { override fun onCaptureCompleted(s: CameraCaptureSession, r: R, t: TotalCaptureResult) { seen = t } }

  private fun request(template: Int, ev: Float = wish.ev): R.Builder {
    val l = lens!!; val b = device!!.createCaptureRequest(if (template == PREVIEW) CameraDevice.TEMPLATE_PREVIEW else CameraDevice.TEMPLATE_STILL_CAPTURE)
    if (template == PREVIEW) b.addTarget(target!!)
    b.set(R.CONTROL_MODE, M.CONTROL_MODE_AUTO)
    l.zooms?.let { b.set(R.CONTROL_ZOOM_RATIO, wish.zoom.coerceIn(it.lower, it.upper)) } ?: crop(b, l, wish.zoom)
    // Lampu di Indonesia berkedip 50 Hz
    b.set(R.CONTROL_AE_ANTIBANDING_MODE, M.CONTROL_AE_ANTIBANDING_MODE_AUTO.let { if (l.c.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_ANTIBANDING_MODES)?.contains(M.CONTROL_AE_ANTIBANDING_MODE_50HZ) == true) M.CONTROL_AE_ANTIBANDING_MODE_50HZ else it })
    val iso = wish.iso; val time = wish.timeNs
    if (l.manual && iso != null && time != null) {
      b.set(R.CONTROL_AE_MODE, M.CONTROL_AE_MODE_OFF); b.set(R.SENSOR_SENSITIVITY, iso.coerceIn(l.iso!!.first, l.iso.last))
      // Pratinjau tetap lancar: rana lama hanya dipakai saat memotret, diganti ISO selama membidik
      val live = if (template == PREVIEW) minOf(time, 100_000_000) else time
      b.set(R.SENSOR_EXPOSURE_TIME, live); if (live < time) b.set(R.SENSOR_SENSITIVITY, (iso * time / live).coerceIn(l.iso.first.toLong(), l.iso.last.toLong()).toInt())
    } else {
      b.set(R.CONTROL_AE_MODE, M.CONTROL_AE_MODE_ON); b.set(R.CONTROL_AE_LOCK, wish.locked)
      if (l.evStep > 0) b.set(R.CONTROL_AE_EXPOSURE_COMPENSATION, (ev / l.evStep).roundToInt().coerceIn(l.evRange))
    }
    b.set(R.CONTROL_AWB_MODE, if (wish.white in l.white) wish.white else M.CONTROL_AWB_MODE_AUTO)
    val far = wish.far
    if (far != null && M.CONTROL_AF_MODE_OFF in l.focus) { b.set(R.CONTROL_AF_MODE, M.CONTROL_AF_MODE_OFF); b.set(R.LENS_FOCUS_DISTANCE, far.coerceIn(0f, l.far)) }
    else if (wish.spot != null && M.CONTROL_AF_MODE_AUTO in l.focus) b.set(R.CONTROL_AF_MODE, M.CONTROL_AF_MODE_AUTO)
    else if (M.CONTROL_AF_MODE_CONTINUOUS_PICTURE in l.focus) b.set(R.CONTROL_AF_MODE, M.CONTROL_AF_MODE_CONTINUOUS_PICTURE)
    wish.spot?.let { s -> val a = arrayOf(s)
      if ((l.c.get(CameraCharacteristics.CONTROL_MAX_REGIONS_AF) ?: 0) > 0) b.set(R.CONTROL_AF_REGIONS, a)
      if ((l.c.get(CameraCharacteristics.CONTROL_MAX_REGIONS_AE) ?: 0) > 0) b.set(R.CONTROL_AE_REGIONS, a) }
    if (l.c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_OPTICAL_STABILIZATION)?.contains(M.LENS_OPTICAL_STABILIZATION_MODE_ON) == true) b.set(R.LENS_OPTICAL_STABILIZATION_MODE, M.LENS_OPTICAL_STABILIZATION_MODE_ON)
    return b
  }

  /** Zoom untuk HP yang belum punya CONTROL_ZOOM_RATIO. */
  private fun crop(b: R.Builder, l: Lens, zoom: Float) { val a = l.c.get(CameraCharacteristics.SENSOR_INFO_ACTIVE_ARRAY_SIZE) ?: return; val z = zoom.coerceIn(1f, l.c.get(CameraCharacteristics.SCALER_AVAILABLE_MAX_DIGITAL_ZOOM) ?: 1f); val w = (a.width() / z).toInt(); val h = (a.height() / z).toInt(); val x = (a.width() - w) / 2; val y = (a.height() - h) / 2; b.set(R.SCALER_CROP_REGION, Rect(x, y, x + w, y + h)) }

  /** Fokus di titik x, y jendela bidik (0 sampai 1). */
  fun focus(x: Float, y: Float) {
    val l = lens ?: return; val s = session ?: return
    val a = l.c.get(CameraCharacteristics.SENSOR_INFO_ACTIVE_ARRAY_SIZE) ?: return
    val (sx, sy) = Turn.toSensor(x, y, l.sensor, l.front)
    val side = (minOf(a.width(), a.height()) * 0.14f).toInt()
    val left = (sx * a.width() - side / 2).toInt().coerceIn(0, a.width() - side - 1); val top = (sy * a.height() - side / 2).toInt().coerceIn(0, a.height() - side - 1)
    wish.spot = MeteringRectangle(left, top, side, side, MeteringRectangle.METERING_WEIGHT_MAX - 1); wish.locked = false
    apply()
    if (M.CONTROL_AF_MODE_AUTO in l.focus && wish.far == null) runCatching { s.capture(request(PREVIEW).apply { set(R.CONTROL_AF_TRIGGER, M.CONTROL_AF_TRIGGER_START) }.build(), watch, back) }
  }
  fun unfocus() { val s = session; wish.spot = null; wish.locked = false; if (s != null) { runCatching { s.capture(request(PREVIEW).apply { set(R.CONTROL_AF_TRIGGER, M.CONTROL_AF_TRIGGER_CANCEL) }.build(), null, back) }; apply() } }

  // ---------- Memotret ----------

  private inner class Job(val total: Int, val evs: List<Float>) {
    val images = HashMap<Long, Frame>(); val results = ArrayList<Pair<Int, TotalCaptureResult>>(); var lost = 0
    val late = Runnable { finish(true) }
  }

  /** Memotret sekali tekan. night dan stack menentukan rentetannya, flash dipakai jika diminta atau Auto menganggap perlu. */
  fun shoot(night: Boolean, stack: Boolean) {
    val l = lens ?: return; val s = session ?: return; if (job != null) return
    val dark = seen?.get(CaptureResult.CONTROL_AE_STATE) == M.CONTROL_AE_STATE_FLASH_REQUIRED
    if (l.flash && wish.iso == null && (wish.flash == Flash.ON || wish.flash == Flash.AUTO && dark)) return withFlash(l, s)
    val now = metered()
    if (wish.iso == null && l.bracket && now != null && (night || stack)) {
      val light = now.first.toDouble() * now.second
      val plan = if (night) Bracket.night(light, l.iso!!, l.time!!, l.boost) else Bracket.photo(light, l.iso!!, l.time!!, l.boost)
      burst(s, plan.map { it.ev }, plan.map { shot ->
        request(STILL).apply {
          set(R.CONTROL_AE_MODE, M.CONTROL_AE_MODE_OFF); set(R.SENSOR_SENSITIVITY, shot.iso); set(R.SENSOR_EXPOSURE_TIME, shot.timeNs); set(R.SENSOR_FRAME_DURATION, shot.timeNs)
          if (l.boost > 100) set(R.CONTROL_POST_RAW_SENSITIVITY_BOOST, shot.boost)
          set(R.CONTROL_AWB_LOCK, true)
        }
      }, night)
    } else if (wish.iso == null && stack && !l.bracket && l.evStep > 0 && l.evRange.first * l.evStep <= -1.5f) pair(s, l)
    else burst(s, listOf(0f), listOf(request(STILL)), false)
  }

  private fun begin(evs: List<Float>, millis: Long): Job { val j = Job(evs.size, evs); job = j; main.postDelayed(j.late, millis); return j }

  private fun burst(s: CameraCaptureSession, evs: List<Float>, requests: List<R.Builder>, night: Boolean) {
    val long = requests.sumOf { (it.get(R.SENSOR_EXPOSURE_TIME) ?: 100_000_000L) / 1_000_000 }
    val j = begin(if (night) evs.map { 0f } else evs, 4000 + long * 2)
    runCatching { s.captureBurst(requests.mapIndexed { i, b -> ready(b, i) }, taken(j), back) }.onFailure { broken(j, it) }
  }
  private fun ready(b: R.Builder, tag: Int): R = b.apply { addTarget(reader!!.surface); setTag(tag); set(R.JPEG_QUALITY, 95.toByte()) }.build()
  private fun broken(j: Job, e: Throwable? = null) { Crash.note("rentetan gagal", e); main.post { if (job === j) { job = null; main.removeCallbacks(j.late); listener.burstFailed("Fotonya gagal diambil, coba lagi."); apply() } } }

  /** HP tanpa kendali ISO dan rana: satu foto biasa, lalu satu yang digelapkan lewat kompensasi setelah terangnya tenang. */
  private fun pair(s: CameraCaptureSession, l: Lens) {
    val j = begin(listOf(0f, -2f), 6000)
    runCatching { s.capture(ready(request(STILL), 0), taken(j), back) }.onFailure { return broken(j) }
    val dark = wish.ev - 2f; val want = (dark / l.evStep).roundToInt().coerceIn(l.evRange); var frames = 0; var sent = false
    runCatching {
      s.setRepeatingRequest(request(PREVIEW, dark).build(), object : CameraCaptureSession.CaptureCallback() {
        override fun onCaptureCompleted(cs: CameraCaptureSession, r: R, t: TotalCaptureResult) {
          frames++
          val calm = t.get(CaptureResult.CONTROL_AE_STATE).let { it == M.CONTROL_AE_STATE_CONVERGED || it == M.CONTROL_AE_STATE_FLASH_REQUIRED } && t.get(CaptureResult.CONTROL_AE_EXPOSURE_COMPENSATION) == want && frames > 4
          if (!sent && (calm || frames > 24)) { sent = true; main.post { if (job === j && session === s) runCatching { s.capture(ready(request(STILL, dark), 1), taken(j), back) }.onFailure { broken(j) } } }
        }
      }, back)
    }.onFailure { broken(j) }
  }

  /** Lampu kilat: HP mengukur terang dengan kilat awal dulu, baru memotret satu kali. */
  private fun withFlash(l: Lens, s: CameraCaptureSession) {
    val j = begin(listOf(0f), 6000); var phase = 0; var frames = 0
    fun flashing(t: Int) = request(t).apply { set(R.CONTROL_AE_MODE, M.CONTROL_AE_MODE_ON_ALWAYS_FLASH); set(R.CONTROL_AE_LOCK, false) }
    val look = object : CameraCaptureSession.CaptureCallback() {
      override fun onCaptureCompleted(cs: CameraCaptureSession, r: R, t: TotalCaptureResult) {
        frames++; val ae = t.get(CaptureResult.CONTROL_AE_STATE)
        if (phase == 0 && (ae == M.CONTROL_AE_STATE_PRECAPTURE || frames > 12)) phase = 1
        else if (phase == 1 && (ae != M.CONTROL_AE_STATE_PRECAPTURE || frames > 90)) { phase = 2; main.post { if (job === j && session === s) runCatching { s.capture(ready(flashing(STILL), 0), taken(j), back) }.onFailure { broken(j) } } }
      }
    }
    runCatching {
      s.setRepeatingRequest(flashing(PREVIEW).build(), look, back)
      s.capture(flashing(PREVIEW).apply { set(R.CONTROL_AE_PRECAPTURE_TRIGGER, M.CONTROL_AE_PRECAPTURE_TRIGGER_START) }.build(), look, back)
    }.onFailure { broken(j) }
  }

  private fun taken(j: Job) = object : CameraCaptureSession.CaptureCallback() {
    override fun onCaptureStarted(s: CameraCaptureSession, r: R, stamp: Long, n: Long) { main.post { if (job === j) listener.shot(r.tag as Int) } }
    override fun onCaptureCompleted(s: CameraCaptureSession, r: R, t: TotalCaptureResult) { main.post { if (job === j) { j.results.add(r.tag as Int to t); finish(false) } } }
    override fun onCaptureFailed(s: CameraCaptureSession, r: R, f: CaptureFailure) { main.post { if (job === j) { Crash.note("jepretan gagal, alasan ${f.reason}"); j.lost++; finish(false) } } }
  }

  /** Di thread kamera: salin gambarnya secepatnya, supaya tempatnya bisa dipakai jepretan berikutnya. */
  private fun image(r: ImageReader) {
    val i = runCatching { r.acquireNextImage() }.getOrNull() ?: return
    val stamp = runCatching { i.timestamp }.getOrDefault(-1)
    val f = try { copy(i) } catch (e: OutOfMemoryError) { null } catch (e: RuntimeException) { null } finally { i.close() }
    main.post { val j = job ?: return@post; if (f == null) j.lost++ else j.images[stamp] = f; finish(false) }
  }

  private fun copy(i: Image): Frame {
    val w = i.width; val h = i.height; val y = ByteArray(w * h); val vu = ByteArray(w * h / 2)
    i.planes[0].run { val b = buffer; for (r in 0 until h) { b.position(r * rowStride); b.get(y, r * w, w) } }
    val u = i.planes[1]; val v = i.planes[2]; val ub = u.buffer; val vb = v.buffer
    if (v.pixelStride == 2 && u.pixelStride == 2 && swapped(ub, vb)) {
      // Susunan V U V U: hampir semua HP. Tinggal disalin per baris, kecuali bita terakhir yang ada di bidang U
      for (r in 0 until h / 2) { vb.position(r * v.rowStride); val n = minOf(w, vb.remaining()); vb.get(vu, r * w, n); if (n < w) vu[r * w + w - 1] = ub.get(r * u.rowStride + w - 2) }
    } else for (r in 0 until h / 2) for (x in 0 until w / 2) { vu[r * w + x * 2] = vb.get(r * v.rowStride + x * v.pixelStride); vu[r * w + x * 2 + 1] = ub.get(r * u.rowStride + x * u.pixelStride) }
    return Frame(w, h, y, vu)
  }
  /** Benar jika bita setelah V adalah U dari piksel yang sama. Dilihat dari beberapa titik. */
  private fun swapped(u: java.nio.ByteBuffer, v: java.nio.ByteBuffer): Boolean { val step = maxOf(2, v.limit() / 97 and 1.inv()); var p = 0; while (p + 1 < v.limit() && p < u.limit()) { if (v.get(p + 1) != u.get(p)) return false; p += step }; return true }

  private fun finish(late: Boolean) {
    val j = job ?: return
    val got = j.results.mapNotNull { (tag, r) -> r.get(CaptureResult.SENSOR_TIMESTAMP)?.let(j.images::get)?.let { Triple(tag, r, it) } }
    if (!late && got.size < j.total && !(j.lost > 0 && got.size + j.lost >= j.total)) return
    job = null; main.removeCallbacks(j.late)
    val l = lens
    if (got.size < j.total) Crash.note("jepretan jadi ${got.size} dari ${j.total}, hasil ${j.results.size}, gambar ${j.images.size}")
    if (got.isEmpty() || l == null) { listener.burstFailed("Fotonya gagal diambil, coba lagi."); apply(); return }
    val sorted = got.sortedBy { j.evs[it.first] }; val ref = sorted.minBy { kotlin.math.abs(j.evs[it.first]) }.second
    val meta = Meta((ref.get(CaptureResult.SENSOR_SENSITIVITY) ?: 0) * (ref.get(CaptureResult.CONTROL_POST_RAW_SENSITIVITY_BOOST) ?: 100) / 100, ref.get(CaptureResult.SENSOR_EXPOSURE_TIME) ?: 0, ref.get(CaptureResult.LENS_APERTURE) ?: 0f, ref.get(CaptureResult.LENS_FOCAL_LENGTH) ?: 0f, ref.get(CaptureResult.FLASH_STATE) == M.FLASH_STATE_FIRED)
    apply() // setelah kilat atau kompensasi, pratinjau kembali seperti semula
    listener.burst(Burst(sorted.map { (tag, _, f) -> Frame(f.w, f.h, f.y, f.vu, j.evs[tag]) }, meta, l))
  }

}

/** Hitungan arah, tanpa kelas Android. */
object Turn {
  /** Titik di jendela bidik (tegak) ke titik di sensor, dua-duanya 0 sampai 1. Kamera depan tampil seperti cermin. */
  fun toSensor(x: Float, y: Float, sensor: Int, front: Boolean): Pair<Float, Float> {
    val u = if (front) 1 - x else x
    return when (sensor) { 90 -> y to 1 - u; 180 -> 1 - u to 1 - y; 270 -> 1 - y to u; else -> u to y }
  }
  /** Putaran supaya foto tampil tegak. held: kemiringan HP saat memotret, 0, 90, 180, 270. */
  fun upright(sensor: Int, held: Int, front: Boolean) = if (front) (sensor - held + 360) % 360 else (sensor + held) % 360

  /** Membalik foto seperti cermin, dilihat setelah ditegakkan. */
  fun mirror(w: Int, h: Int, y: ByteArray, vu: ByteArray, turned: Int) {
    if (turned % 180 == 0) { // tegak: tukar kolom
      for (r in 0 until h) { var a = r * w; var b = a + w - 1; while (a < b) { val t = y[a]; y[a++] = y[b]; y[b--] = t } }
      for (r in 0 until h / 2) { var a = r * w; var b = a + w - 2; while (a < b) { val t = vu[a]; val q = vu[a + 1]; vu[a] = vu[b]; vu[a + 1] = vu[b + 1]; vu[b] = t; vu[b + 1] = q; a += 2; b -= 2 } }
    } else { // miring 90 derajat: tukar baris
      val t = ByteArray(w)
      fun rows(v: ByteArray, n: Int) { var a = 0; var b = n - 1; while (a < b) { System.arraycopy(v, a * w, t, 0, w); System.arraycopy(v, b * w, v, a * w, w); System.arraycopy(t, 0, v, b * w, w); a++; b-- } }
      rows(y, h); rows(vu, h / 2)
    }
  }
}
