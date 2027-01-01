package com.onecamera

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.ImageFormat
import android.graphics.Rect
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
import android.media.MediaRecorder
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Size
import android.view.Surface
import java.io.FileDescriptor
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import kotlin.math.roundToInt

/** Yang diminta dari kamera. Diatur di thread utama, lalu salinannya dikirim lewat Cam.apply. */
class Wish {
  var zoom = 1f
  var ev = 0f
  var flash = Flash.OFF
  var iso: Int? = null; var timeNs: Long? = null // manual, selalu berdua
  var far: Float? = null // jarak fokus manual, dioptri
  var white = M.CONTROL_AWB_MODE_AUTO
  var spot: MeteringRectangle? = null; var locked = false
  var torch = false // lampu menyala terus, untuk video
  var ring = false // simpan terus gambar terakhir, supaya jepretannya tanpa jeda
  fun copy() = Wish().also { it.zoom = zoom; it.ev = ev; it.flash = flash; it.iso = iso; it.timeNs = timeNs; it.far = far; it.white = white; it.spot = spot; it.locked = locked; it.torch = torch; it.ring = ring }
}

/** Data satu foto untuk EXIF dan rincian. */
class Meta(val iso: Int, val timeNs: Long, val aperture: Float, val focal: Float, val flash: Boolean)

/** Rentetan yang sudah selesai: jepretan urut terang, dan data dari jepretan acuannya. plain: kameranya tidak ikut mempertajam. keep: gambar tepat saat tombol ditekan, jadi acuan penggabungannya. */
class Burst(val frames: List<Frame>, val meta: Meta, val lens: Lens, val plain: Boolean = false, val keep: Int = -1)

/**
 * Camera2: pratinjau dan jepretan YUV ukuran penuh dalam satu sesi, jadi tidak ada jeda saat tombol ditekan.
 *
 * Membuka, menutup, dan menyusun kamera bisa memakan ratusan milidetik. Semuanya dikerjakan di thread kamera (back),
 * supaya layar tidak pernah menunggu. Yang dipanggil dari luar hanya menitipkan pekerjaan, dan jawabannya datang di
 * thread utama. generation: jawaban dari kamera yang sudah diganti diabaikan.
 */
class Cam(private val context: Context, private val manager: CameraManager, private val listener: Listener) {
  companion object {
    private const val PREVIEW = 0; private const val STILL = 1
    /** Bidikan kunci tegak, digambar app sendiri. */
    val UPRIGHT = Size(1080, 1920)
    private const val GAP = 24L // jarak paling dekat antara dua perubahan pengaturan, dalam milidetik
    // Milik proses dan tidak pernah dihentikan: Android masih mengirim jawaban kamera setelah layarnya ditutup
    val back by lazy { Handler(HandlerThread("kamera").also { it.start() }.looper) }
  }

  interface Listener {
    fun ready(lens: Lens) {}
    /** Gambar pertama sudah tampil. */
    fun live() {}
    /** again: kemungkinan hanya sebentar, misalnya app kamera lain belum selesai menutup kameranya. */
    fun failed(reason: String, again: Boolean) {}
    fun shot(done: Int) {}
    fun burst(b: Burst) {}
    fun burstFailed(reason: String) {}
    /** Cahaya panjang sedang dikumpulkan, 0 sampai 1. */
    fun gathering(part: Float) {}
    /** Rekaman benar-benar mulai. */
    fun rolling() {}
    fun loud(level: Float) {}
    /** Rekaman selesai. good: berkasnya utuh. Selalu datang sekali setelah record, juga saat kameranya hilang. */
    fun filmed(good: Boolean, reason: String) {}
    /** Foto jadi dari mode pabrikan. */
    fun made(jpeg: ByteArray, meta: Meta, lens: Lens) {}
    /** Mode pabrikan ditolak HP: kembali ke cara sendiri. */
    fun refused(extra: Extra) {}
    /** Kunci tegak tidak bisa dipakai. */
    fun tilted() {}
  }

  private val main = Handler(Looper.getMainLooper())

  // Diubah di thread utama
  @Volatile private var generation = 0
  val wish = Wish()
  @Volatile var lens: Lens? = null; private set
  @Volatile var busy = false; private set
  @Volatile var open = false; private set
  @Volatile private var seen: TotalCaptureResult? = null

  // Hanya disentuh di thread kamera
  private var device: CameraDevice? = null
  private var session: CameraCaptureSession? = null
  private var wiring = false // sesi sedang disusun
  private var reader: ImageReader? = null
  private var shown: Surface? = null; private var shownSize: Size? = null; private var shownTurn = 0
  private var step = 0 // ukuran foto ke berapa yang dipakai, lihat Lens.stills
  private var now = Wish()
  private var fresh = false // gambar pertama belum datang
  private var job: Job? = null
  private var id = "" // kamera yang sedang terbuka
  private var bulb: Gather? = null // cahaya panjang yang sedang berjalan
  @Volatile private var rig: Rig? = null // kunci tegak
  private var extra: Extra? = null; private var maker: Maker? = null
  private var film: Film? = null; private var filmSurface: Surface? = null; private var tape: MediaRecorder? = null

  private fun work(delay: Long = 0, what: () -> Unit) { back.postDelayed({ runCatching(what).onFailure { Crash.note("pekerjaan kamera gagal", it) } }, delay) }
  private fun tell(mine: Int, what: () -> Unit) { main.post { if (mine == generation) what() } }

  /** Ukuran otomatis HP untuk pemandangan sekarang: ISO kali rana, dan nilai yang ditampilkan di Manual. */
  fun metered(): Pair<Int, Long>? = seen?.let(::metered)
  private fun metered(r: TotalCaptureResult): Pair<Int, Long>? { val iso = r.get(CaptureResult.SENSOR_SENSITIVITY) ?: return null; val t = r.get(CaptureResult.SENSOR_EXPOSURE_TIME) ?: return null; return (iso * (r.get(CaptureResult.CONTROL_POST_RAW_SENSITIVITY_BOOST) ?: 100) / 100) to t }

  /** Membuka kamera. Tidak perlu menunggu layar bidiknya: keduanya disiapkan bersamaan, lalu disambung begitu dua-duanya ada. */
  fun start(l: Lens, id: String, film: Film? = null, extra: Extra? = null) {
    val mine = ++generation; lens = l; open = false; seen = null; val w = wish.copy()
    work { if (mine == generation) {
      // Pindah antara foto dan video di kamera yang sama: kameranya tetap terbuka, hanya sambungannya yang disusun ulang
      val stay = device != null && this.id == id && this.extra == null && extra == null; if (stay) unwire() else release()
      now = w; step = 0; this.film = film; this.extra = extra; this.id = id
      if (stay) { wire(mine); work(900) { if (mine == generation && session == null) wire(mine, true) } } else begin(l, id, mine)
    } }
  }
  /** Layar bidik siap, berganti ukuran, atau hilang (null). */
  fun show(surface: Surface?, w: Int, h: Int) { val mine = generation; work { shown = surface; shownSize = Size(w, h); shownTurn++; if (surface == null) { loose(); maker?.close(); maker = null; runCatching { session?.close() }; session = null } else wire(mine) } }
  fun stop() { generation++; open = false; seen = null; work { release() } }

  private fun begin(l: Lens, id: String, mine: Int) {
    Crash.note("buka kamera $id")
    if (runCatching { l.preview; l.stills[0] }.onFailure { Crash.note("ukuran tidak ada", it) }.isFailure) return lost(mine, "Kamera ini tidak memberi ukuran foto yang bisa dipakai.")
    runCatching {
      @SuppressLint("MissingPermission")
      manager.openCamera(id, object : CameraDevice.StateCallback() {
        override fun onOpened(d: CameraDevice) { if (mine != generation) return d.close(); device = d; wire(mine); work(900) { if (mine == generation && session == null) wire(mine, true) } }
        override fun onDisconnected(d: CameraDevice) { d.close(); Crash.note("kamera $id diputus"); lost(mine, "Kamera sedang dipakai app lain. Buka Olyzano Cam lagi setelah app itu ditutup.", true) }
        override fun onError(d: CameraDevice, code: Int) { d.close(); Crash.note("kamera $id error $code"); lost(mine, if (code == ERROR_CAMERA_IN_USE || code == ERROR_MAX_CAMERAS_IN_USE) "Kamera sedang dipakai app lain." else "Kamera HP sedang bermasalah. Tutup Olyzano Cam, lalu buka lagi.", code != ERROR_CAMERA_DISABLED) }
      }, back)
    }.onFailure { Crash.note("kamera $id tidak terbuka", it); val off = (it as? CameraAccessException)?.reason == CameraAccessException.CAMERA_DISABLED; lost(mine, if (off) "Kamera dimatikan di setelan HP." else "Kamera HP tidak bisa dibuka.", !off) }
  }

  private fun lost(mine: Int, why: String, again: Boolean = false) { if (mine != generation) return; release(); tell(mine) { open = false; listener.failed(why, again) } }

  /** Menyambung kamera ke layar bidik. anyway: ukuran layarnya belum seperti yang diminta, tetapi sudah terlalu lama ditunggu. */
  private fun wire(mine: Int, anyway: Boolean = false) {
    val d = device ?: return; val to = shown ?: return; val l = lens ?: return; val turn = shownTurn // Surface-nya objek yang sama walau isinya sudah diganti sistem
    if (mine != generation || session != null || maker != null || wiring || !to.isValid || !anyway && shownSize != (film.let { if (it == null) extra?.preview ?: l.preview else if (it.own) UPRIGHT else l.wideView })) return
    val f = film; if (f != null) return wireFilm(d, to, l, f, mine, turn)
    extra?.let { return wireMaker(d, to, l, it, mine) }
    val size = l.stills[step]; Crash.note("susun, pratinjau $shownSize, foto $size"); wiring = true
    fun smaller(why: String) { wiring = false; if (mine != generation) return; if (shownTurn != turn) return wire(mine); if (step + 1 < l.stills.size) { step++; wire(mine, true) } else lost(mine, why) }
    runCatching {
      drain(); reader?.close(); val r = ImageReader.newInstance(size.width, size.height, ImageFormat.YUV_420_888, 6).also { reader = it }
      r.setOnImageAvailableListener({ image(it) }, back)
      d.createCaptureSession(SessionConfiguration(SessionConfiguration.SESSION_REGULAR, listOf(OutputConfiguration(to), OutputConfiguration(r.surface)), { back.post(it) }, object : CameraCaptureSession.StateCallback() {
        override fun onConfigured(s: CameraCaptureSession) { if (mine != generation || device !== d || shownTurn != turn) { wiring = false; if (device === d) wire(mine); return }; wiring = false; session = s; fresh = true; Crash.note("kamera siap"); send(); tell(mine) { open = true; listener.ready(l) } }
        override fun onConfigureFailed(s: CameraCaptureSession) { Crash.note("ukuran foto ditolak"); smaller("Kamera HP menolak ukuran foto ini.") }
      }))
    }.onFailure { Crash.note("sesi gagal", it); smaller("Kamera HP gagal dimulai.") }
  }

  /** Malam, HDR, atau bokeh yang diolah HP sendiri. */
  private fun wireMaker(d: CameraDevice, to: Surface, l: Lens, x: Extra, mine: Int) {
    Crash.note("susun mode pabrikan ${x.kind}, pratinjau ${x.preview}, foto ${x.still}")
    val m = Maker(d, manager, l, x, to, back, object : Maker.Events {
      override fun ready() { if (mine != generation) return; Crash.note("mode pabrikan siap"); maker?.send(now); tell(mine) { open = true; listener.ready(l) } }
      override fun live() = tell(mine) { listener.live() }
      override fun lost(why: Throwable) { if (mine != generation) return; Crash.note("mode pabrikan gagal", why); maker?.close(); maker = null; tell(mine) { open = false; listener.refused(x) } }
      override fun taking() { main.post { if (busy) listener.shot(0) } }
      override fun photo(jpeg: ByteArray, meta: Meta) { main.post { busy = false; listener.made(jpeg, meta, l) } }
      override fun missed(why: String) { main.post { busy = false; listener.burstFailed(why) } }
    })
    maker = m; runCatching { m.open() }.onFailure { Crash.note("mode pabrikan gagal disusun", it); m.close(); maker = null; tell(mine) { listener.refused(x) } }
  }

  /** Video: bidikan dan perekam dalam satu sesi, tanpa jepretan ukuran penuh. */
  private fun wireFilm(d: CameraDevice, to: Surface, l: Lens, f: Film, mine: Int, turn: Int) {
    loose(); val eye = if (f.own) { runCatching { Rig(context, l.films.round!!, l.sensor, f.level, ::lag, { metered()?.first ?: 100 }) { e -> work { tilted(mine, e) } } }.onFailure { tilted(mine, it) }.getOrNull()?.also { rig = it } ?: return } else null
    Crash.note("susun video ${f.name} ${f.fps}, stabil ${f.stable}, ${if (f.level) "kunci tegak" else if (f.gimbal) "gimbal" else "biasa"} ${l.films.round}, pratinjau $shownSize"); wiring = true
    runCatching {
      val into = Tape.surface(context, f); filmSurface = into
      d.createCaptureSession(SessionConfiguration(SessionConfiguration.SESSION_REGULAR, if (eye != null) listOf(OutputConfiguration(eye.surface)) else listOf(OutputConfiguration(to), OutputConfiguration(into)), { back.post(it) }, object : CameraCaptureSession.StateCallback() {
        override fun onConfigured(s: CameraCaptureSession) { wiring = false; if (mine != generation || device !== d || shownTurn != turn) { if (device === d) { unwire(); wire(generation) }; return }; session = s; fresh = true; Crash.note("video siap"); eye?.show(to); send(); tell(mine) { open = true; listener.ready(l) } }
        override fun onConfigureFailed(s: CameraCaptureSession) { Crash.note("video ditolak"); if (eye != null) tilted(mine, IllegalStateException("susunannya ditolak kamera")) else lost(mine, "HP menolak kualitas video ini. Pilih kualitas lain.") }
      }).apply { sessionParameters = request(PREVIEW).build() })
    }.onFailure { if (eye != null) return tilted(mine, it); Crash.note("video gagal disusun", it); lost(mine, "Kualitas video ini tidak bisa dipakai. Pilih kualitas lain.") }
  }

  private fun loose(delay: Long = 400) { rig?.close(delay); rig = null }
  /** Kunci tegak tidak jalan di HP ini: kembali ke video biasa. */
  private fun tilted(mine: Int, why: Throwable) { if (mine != generation) return; Crash.note("kunci tegak gagal", why); wiring = false; tell(mine) { listener.tilted() } }
  /** Dari awal pencahayaan sampai tengah gambarnya. */
  private fun lag(): Long { val r = seen ?: return 15_000_000; return ((r.get(CaptureResult.SENSOR_EXPOSURE_TIME) ?: 15_000_000) + (r.get(CaptureResult.SENSOR_ROLLING_SHUTTER_SKEW) ?: 15_000_000)) / 2 }

  /** Melepas sambungan, kameranya tetap terbuka. */
  private fun unwire() {
    endTape(""); drop()
    job?.let { j -> job = null; back.removeCallbacks(j.late); main.post { busy = false; listener.burstFailed("") } }
    runCatching { session?.stopRepeating() }; runCatching { session?.close() }; session = null; wiring = false; seen = null; loose()
    drain(); reader?.let { r -> work(400) { r.close() } }; reader = null; filmSurface?.let { s -> work(400) { s.release() } }; filmSurface = null
  }

  private fun release() {
    endTape(""); drop(); maker?.close(); maker = null
    job?.let { j -> job = null; back.removeCallbacks(j.late); main.post { busy = false; listener.burstFailed("") } }
    session = null; wiring = false; loose(); runCatching { device?.close() }; device = null; id = "" // menutup kamera sekaligus menutup sesinya
    drain(); runCatching { reader?.close() }; reader = null; filmSurface?.release(); filmSurface = null; seen = null
  }

  // ---------- Merekam ----------

  /** turned: putaran supaya videonya tegak. to: berkas tujuan, tetap milik pemanggil. */
  fun record(to: FileDescriptor, sound: Boolean, turned: Int) {
    busy = true
    work { val f = film; val into = filmSurface; if (f == null || into == null || session == null || tape != null) main.post { busy = false; listener.filmed(false, "Kameranya belum siap, coba lagi.") } else runCatching {
      val r = Tape.make(context, f, into, sound, turned) { it.setOutputFile(to) }; tape = r
      r.setOnErrorListener { _, what, extra -> Crash.note("perekam error $what $extra"); work { endTape("Rekaman berhenti karena HP bermasalah.") } }
      send(); r.start(); rig?.record(into); Crash.note("merekam"); main.post { if (busy) listener.rolling() }; if (sound) hear(r)
    }.onFailure { Crash.note("gagal merekam", it); rig?.cut(); runCatching { tape?.release() }; tape = null; send(); main.post { busy = false; listener.filmed(false, if (sound) "Rekaman gagal dimulai. Mikrofon mungkin sedang dipakai app lain." else "Rekaman gagal dimulai.") } } }
  }
  private fun hear(r: MediaRecorder) { work(110) { if (tape === r) { val v = runCatching { r.maxAmplitude }.getOrDefault(0) / 32767f; main.post { listener.loud(v) }; hear(r) } } }
  fun pause(on: Boolean) { work { tape?.let { if (on) it.pause() else it.resume() } } }
  fun cut() { work { endTape("") } }
  private fun endTape(why: String) {
    val r = tape ?: return; tape = null; rig?.cut(); send() // gambar berhenti mengalir dulu, baru perekamnya ditutup
    val good = runCatching { r.stop() }.onFailure { Crash.note("rekaman kosong", it) }.isSuccess; runCatching { r.release() }
    main.post { busy = false; listener.filmed(good, why) }
  }

  // ---------- Pratinjau ----------

  private val want = AtomicReference<Wish?>(null)
  private val queued = AtomicBoolean(false); @Volatile private var sent = 0L
  /** Mengirim pengaturan terbaru. Jari bisa menggeser 120 kali per detik: yang dikirim hanya yang terakhir, paling cepat tiap GAP. */
  fun apply() { want.set(wish.copy()); if (queued.compareAndSet(false, true)) work((sent + GAP - SystemClock.uptimeMillis()).coerceIn(0, GAP)) { queued.set(false); want.getAndSet(null)?.let { now = it; if (job == null && bulb == null) send() } } }

  private fun send() {
    maker?.let { return it.send(now) }; val s = session ?: return; sent = SystemClock.uptimeMillis()
    runCatching { s.setRepeatingRequest(request(PREVIEW).build(), watch, back) }.onFailure {
      // Satu pengaturan yang ditolak HP tidak boleh membuat layarnya hitam: coba lagi dengan bawaan HP
      Crash.note("pengaturan pratinjau ditolak", it)
      runCatching { s.setRepeatingRequest(device!!.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply { addTarget(rig?.surface ?: shown!!) }.build(), watch, back) }.onFailure { e -> Crash.note("pratinjau gagal", e) }
    }
  }

  private val watch = object : CameraCaptureSession.CaptureCallback() {
    override fun onCaptureCompleted(s: CameraCaptureSession, r: R, t: TotalCaptureResult) { if (s !== session) return; seen = t; follow(t); if (fresh) { fresh = false; tell(generation) { listener.live() } } }
  }

  private fun request(template: Int, ev: Float = now.ev): R.Builder {
    val l = lens!!; val b = device!!.createCaptureRequest(if (template == PREVIEW) if (film == null) CameraDevice.TEMPLATE_PREVIEW else CameraDevice.TEMPLATE_RECORD else CameraDevice.TEMPLATE_STILL_CAPTURE)
    val eye = rig; if (eye != null) { b.addTarget(eye.surface); eye.level.focal = l.focal(l.films.round!!.width) * l.real(now.zoom) }
    else if (template == PREVIEW) { b.addTarget(shown!!); if (tape != null) b.addTarget(filmSurface!!); if (quick(l)) { b.addTarget(reader!!.surface); if (l.zslEdge) b.set(R.EDGE_MODE, M.EDGE_MODE_ZERO_SHUTTER_LAG); if (l.zslNoise) b.set(R.NOISE_REDUCTION_MODE, M.NOISE_REDUCTION_MODE_ZERO_SHUTTER_LAG) } }
    b.set(R.CONTROL_MODE, M.CONTROL_MODE_AUTO)
    l.zooms?.let { b.set(R.CONTROL_ZOOM_RATIO, now.zoom.coerceIn(it.lower, it.upper)) } ?: crop(b, l, now.zoom)
    // Lampu di Indonesia berkedip 50 Hz
    b.set(R.CONTROL_AE_ANTIBANDING_MODE, M.CONTROL_AE_ANTIBANDING_MODE_AUTO.let { if (l.c.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_ANTIBANDING_MODES)?.contains(M.CONTROL_AE_ANTIBANDING_MODE_50HZ) == true) M.CONTROL_AE_ANTIBANDING_MODE_50HZ else it })
    val iso = now.iso; val time = now.timeNs
    if (l.manual && iso != null && time != null) {
      b.set(R.CONTROL_AE_MODE, M.CONTROL_AE_MODE_OFF); b.set(R.SENSOR_SENSITIVITY, iso.coerceIn(l.iso!!.first, l.iso.last))
      // Pratinjau tetap lancar: rana lama hanya dipakai saat memotret, diganti ISO selama membidik
      val live = if (template == PREVIEW) minOf(time, 100_000_000) else time
      b.set(R.SENSOR_EXPOSURE_TIME, live); if (live < time) b.set(R.SENSOR_SENSITIVITY, (iso * time / live).coerceIn(l.iso.first.toLong(), l.iso.last.toLong()).toInt())
    } else {
      b.set(R.CONTROL_AE_MODE, M.CONTROL_AE_MODE_ON); b.set(R.CONTROL_AE_LOCK, now.locked)
      if (l.evStep > 0) b.set(R.CONTROL_AE_EXPOSURE_COMPENSATION, (ev / l.evStep).roundToInt().coerceIn(l.evRange))
    }
    b.set(R.CONTROL_AWB_MODE, if (now.white in l.white) now.white else M.CONTROL_AWB_MODE_AUTO)
    val far = now.far
    if (far != null && M.CONTROL_AF_MODE_OFF in l.focus) { b.set(R.CONTROL_AF_MODE, M.CONTROL_AF_MODE_OFF); b.set(R.LENS_FOCUS_DISTANCE, far.coerceIn(0f, l.far)) }
    else if (now.spot != null && M.CONTROL_AF_MODE_AUTO in l.focus) b.set(R.CONTROL_AF_MODE, M.CONTROL_AF_MODE_AUTO)
    else if (film != null && M.CONTROL_AF_MODE_CONTINUOUS_VIDEO in l.focus) b.set(R.CONTROL_AF_MODE, M.CONTROL_AF_MODE_CONTINUOUS_VIDEO)
    else if (M.CONTROL_AF_MODE_CONTINUOUS_PICTURE in l.focus) b.set(R.CONTROL_AF_MODE, M.CONTROL_AF_MODE_CONTINUOUS_PICTURE)
    now.spot?.let { s -> val a = arrayOf(s)
      if ((l.c.get(CameraCharacteristics.CONTROL_MAX_REGIONS_AF) ?: 0) > 0) b.set(R.CONTROL_AF_REGIONS, a)
      if ((l.c.get(CameraCharacteristics.CONTROL_MAX_REGIONS_AE) ?: 0) > 0) b.set(R.CONTROL_AE_REGIONS, a) }
    if (l.c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_OPTICAL_STABILIZATION)?.contains(M.LENS_OPTICAL_STABILIZATION_MODE_ON) == true) b.set(R.LENS_OPTICAL_STABILIZATION_MODE, M.LENS_OPTICAL_STABILIZATION_MODE_ON)
    film?.let { f ->
      l.c.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES)?.let { all -> all.firstOrNull { it.lower == f.fps && it.upper == f.fps } ?: all.filter { it.upper == f.fps }.maxByOrNull { it.lower } }?.let { b.set(R.CONTROL_AE_TARGET_FPS_RANGE, it) }
      val steady = l.films.steady; b.set(R.CONTROL_VIDEO_STABILIZATION_MODE, if (f.stable && steady != null) steady else M.CONTROL_VIDEO_STABILIZATION_MODE_OFF)
      // Penstabil lensa dan penstabil gambar bisa saling melawan: cukup salah satu
      if (f.own || f.stable && steady == M.CONTROL_VIDEO_STABILIZATION_MODE_ON) b.set(R.LENS_OPTICAL_STABILIZATION_MODE, M.LENS_OPTICAL_STABILIZATION_MODE_OFF)
      if (l.flash) b.set(R.FLASH_MODE, if (now.torch) M.FLASH_MODE_TORCH else M.FLASH_MODE_OFF)
    }
    return b
  }

  /** Zoom untuk HP yang belum punya CONTROL_ZOOM_RATIO. */
  private fun crop(b: R.Builder, l: Lens, zoom: Float) { val a = l.c.get(CameraCharacteristics.SENSOR_INFO_ACTIVE_ARRAY_SIZE) ?: return; val z = zoom.coerceIn(1f, l.c.get(CameraCharacteristics.SCALER_AVAILABLE_MAX_DIGITAL_ZOOM) ?: 1f); val w = (a.width() / z).toInt(); val h = (a.height() / z).toInt(); val x = (a.width() - w) / 2; val y = (a.height() - h) / 2; b.set(R.SCALER_CROP_REGION, Rect(x, y, x + w, y + h)) }

  /** Fokus di titik x, y jendela bidik (0 sampai 1). */
  fun focus(x: Float, y: Float, film: Boolean) {
    val l = lens ?: return; if (!open) return
    val a = l.c.get(CameraCharacteristics.SENSOR_INFO_ACTIVE_ARRAY_SIZE) ?: return
    val at = rig?.level?.touch(x, y); var (sx, sy) = Turn.toSensor(at?.first ?: x, at?.second ?: y, l.sensor, l.front); if (film && at == null) sy = 0.5f + (sy - 0.5f) * 0.75f // video 16:9 memakai tengah sensor saja
    val side = (minOf(a.width(), a.height()) * 0.14f).toInt()
    val left = (sx * a.width() - side / 2).toInt().coerceIn(0, a.width() - side - 1); val top = (sy * a.height() - side / 2).toInt().coerceIn(0, a.height() - side - 1)
    wish.spot = MeteringRectangle(left, top, side, side, MeteringRectangle.METERING_WEIGHT_MAX - 1); wish.locked = false
    trigger(if (M.CONTROL_AF_MODE_AUTO in l.focus && wish.far == null) M.CONTROL_AF_TRIGGER_START else null)
  }
  fun unfocus() { wish.spot = null; wish.locked = false; trigger(M.CONTROL_AF_TRIGGER_CANCEL) }
  private fun trigger(af: Int?) { val w = wish.copy(); work { val before = now; now = w; maker?.let { m -> m.send(w, af == M.CONTROL_AF_TRIGGER_START); return@work }; val s = session; if (s != null && job == null && bulb == null) {
    if (af == M.CONTROL_AF_TRIGGER_CANCEL) { now = before; runCatching { s.capture(request(PREVIEW).apply { set(R.CONTROL_AF_TRIGGER, af) }.build(), null, back) }; now = w; send() }
    else { send(); if (af != null) runCatching { s.capture(request(PREVIEW).apply { set(R.CONTROL_AF_TRIGGER, af) }.build(), watch, back) } } } } }

  // ---------- Tanpa jeda ----------

  // Gambar ukuran penuh yang terakhir, terbaru di belakang. Tetap di tempat kamera menaruhnya, jadi tidak ada yang disalin sampai tombolnya ditekan
  private val ring = ArrayDeque<Image>(); private val notes = ArrayDeque<TotalCaptureResult>()
  private var slow = 0; private var paced = 0; private var stamp = 0L; private val tired = HashSet<String>()
  private val heat = context.getSystemService(PowerManager::class.java)

  private fun quick(l: Lens) = now.ring && film == null && job == null && bulb == null && reader != null && step == 0 && now.iso == null && l.swift && l.id !in tired
  private fun drain() { while (ring.isNotEmpty()) runCatching { ring.removeFirst().close() }; notes.clear(); stamp = 0; slow = 0; paced = 0 }

  /** Mencatat keterangan tiap gambar. Kalau HP tidak sanggup mengalirkan ukuran penuh, atau sedang panas, fiturnya berhenti sendiri. */
  private fun follow(t: TotalCaptureResult) {
    val l = lens ?: return; if (job != null) return; if (!quick(l)) { if (ring.isNotEmpty()) drain(); return }
    notes.addLast(t); while (notes.size > 14) notes.removeFirst(); val at = t.get(CaptureResult.SENSOR_TIMESTAMP) ?: return; val need = maxOf(34_000_000L, t.get(CaptureResult.SENSOR_EXPOSURE_TIME) ?: 0, t.get(CaptureResult.SENSOR_FRAME_DURATION) ?: 0)
    if (stamp > 0) { paced++; if (at - stamp > need * 1.6) slow++ }; stamp = at; if (paced < 90) return
    val why = if (slow > 30) "gambarnya tersendat $slow dari $paced" else if (heat != null && heat.currentThermalStatus >= PowerManager.THERMAL_STATUS_MODERATE) "HP-nya hangat" else null; paced = 0; slow = 0
    if (why != null) { Crash.note("tanpa jeda berhenti: $why"); tired += l.id; drain(); send() }
  }

  /** Gambar yang ada tepat saat tombol ditekan: yang paling tajam dari yang baru saja lewat. most: berapa yang diminta, terbaru di belakang. */
  private class Kept(val frame: Frame, val note: TotalCaptureResult, val best: Boolean)
  private fun catch(most: Int): List<Kept> {
    val fresh = ring.mapNotNull { i -> val at = runCatching { i.timestamp }.getOrNull() ?: return@mapNotNull null; notes.lastOrNull { it.get(CaptureResult.SENSOR_TIMESTAMP) == at }?.let { i to it } }.filter { (_, t) -> t.get(CaptureResult.CONTROL_AE_STATE).let { it == null || it == M.CONTROL_AE_STATE_CONVERGED || it == M.CONTROL_AE_STATE_LOCKED || it == M.CONTROL_AE_STATE_FLASH_REQUIRED } && t.get(CaptureResult.CONTROL_AF_STATE).let { it != M.CONTROL_AF_STATE_PASSIVE_SCAN && it != M.CONTROL_AF_STATE_ACTIVE_SCAN } }
    val last = fresh.lastOrNull()?.second?.get(CaptureResult.SENSOR_TIMESTAMP) ?: 0; val near = fresh.filter { (it.second.get(CaptureResult.SENSOR_TIMESTAMP) ?: 0) > last - 180_000_000 }
    val rank = near.associateWith { crisp(it.first) }; val best = near.maxByOrNull { rank.getValue(it) }; val use = near.sortedByDescending { rank.getValue(it) }.take(most)
    val out = near.filter { it in use }.mapNotNull { p -> runCatching { Kept(copy(p.first), p.second, p === best) }.getOrNull() }; drain(); return out
  }
  /** Ketajaman kasar dari bidang terang, langsung di memori kamera. */
  private fun crisp(i: Image): Long = runCatching { val p = i.planes[0]; val b = p.buffer; var s = 0L; var y = i.height / 4; while (y < i.height * 3 / 4) { var x = i.width / 4; val o = y * p.rowStride; while (x < i.width * 3 / 4) { val d = (b.get(o + x).toInt() and 255) - (b.get(o + x + 3).toInt() and 255); s += d * d; x += 23 }; y += 29 }; s }.getOrDefault(0)

  // ---------- Memotret ----------

  private inner class Job(val total: Int, val evs: List<Float>, val plain: Boolean) {
    val images = HashMap<Long, Frame>(); val results = ArrayList<Pair<Int, TotalCaptureResult>>(); var lost = 0; var keep = -1; var first = 0L; var mixed = false // mixed: sisa gambar pratinjau masih bisa datang, sebelum first
    val late = Runnable { finish(true) }
  }

  /** Memotret sekali tekan. night dan stack menentukan rentetannya, flash dipakai jika diminta atau Auto menganggap perlu. */
  fun shoot(night: Boolean, stack: Boolean) {
    if (!open || busy || film != null) return
    busy = true; val w = wish.copy(); work { now = w; maker?.let { m -> m.shoot(w); return@work }; val l = lens; val s = session; if (l == null || s == null || job != null) main.post { busy = false; listener.burstFailed("") } else runCatching { shoot(l, s, night, stack) }.onFailure { e -> job?.let { broken(it, e) } ?: main.post { busy = false; listener.burstFailed("Fotonya gagal diambil, coba lagi.") } } }
  }

  private fun shoot(l: Lens, s: CameraCaptureSession, night: Boolean, stack: Boolean) {
    val ringed = ring.isNotEmpty()
    // Tidak semua HP melaporkan perlu kilat, jadi terangnya juga dihitung sendiri: setara ISO 800 di 1/30 detik atau lebih gelap
    val dark = seen?.get(CaptureResult.CONTROL_AE_STATE) == M.CONTROL_AE_STATE_FLASH_REQUIRED || metered()?.let { it.first.toDouble() * it.second > 800.0 * 1e9 / 30 } == true
    if (l.flash && now.iso == null && (now.flash == Flash.ON || now.flash == Flash.AUTO && dark)) return withFlash(l, s, stack)
    val kept = if (ringed && stack && !night && !dark) catch(if (l.bracket) 1 else 3) else emptyList(); drain(); val one = kept.firstOrNull { it.best }
    val auto = one?.note?.let(::metered) ?: metered()
    if (one != null && l.bracket && auto != null) {
      val light = auto.first.toDouble() * auto.second; val plan = Bracket.photo(light, l.iso!!, l.time!!, l.boost); val mid = plan.indexOfFirst { it.ev == 0f }; val j = begin(plan.map { it.ev }, 5000); seed(j, listOf(one), mid)
      Crash.note("tanpa jeda, gambar ${(SystemClock.elapsedRealtimeNanos() - (one.note.get(CaptureResult.SENSOR_TIMESTAMP) ?: 0)) / 1_000_000} ms sebelum rentetan")
      runCatching { s.setRepeatingRequest(request(PREVIEW).build(), watch, back); s.captureBurst(plan.mapIndexedNotNull { i, shot -> if (i == mid) null else ready(exposed(l, shot), i) }, taken(j), back) }.onFailure { broken(j, it) }
    } else if (now.iso == null && l.bracket && auto != null && (night || stack)) {
      val light = auto.first.toDouble() * auto.second
      val plan = if (night) Bracket.night(light, l.iso!!, l.time!!, l.boost) else Bracket.photo(light, l.iso!!, l.time!!, l.boost)
      burst(s, plan.map { it.ev }, plan.map { exposed(l, it) }, night, ringed)
    } else if (now.iso == null && night && !l.bracket) burst(s, List(Bracket.NIGHT) { 0f }, List(Bracket.NIGHT) { raw(l, request(STILL)).apply { set(R.CONTROL_AE_LOCK, true); set(R.CONTROL_AWB_LOCK, true) } }, true, ringed) // terangnya diatur HP, tetapi tetap bisa dirata-rata
    else if (now.iso == null && stack && !l.bracket && l.evStep > 0 && l.evRange.first * l.evStep <= -1.5f) pair(s, l, kept, ringed)
    else burst(s, listOf(0f), listOf(request(STILL)), false, ringed)
  }
  private fun exposed(l: Lens, shot: Shot) = raw(l, request(STILL)).apply {
    set(R.CONTROL_AE_MODE, M.CONTROL_AE_MODE_OFF); set(R.SENSOR_SENSITIVITY, shot.iso); set(R.SENSOR_EXPOSURE_TIME, shot.timeNs); set(R.SENSOR_FRAME_DURATION, shot.timeNs)
    if (l.boost > 100) set(R.CONTROL_POST_RAW_SENSITIVITY_BOOST, shot.boost)
    set(R.CONTROL_AWB_LOCK, true)
  }
  /** Memasukkan gambar yang sudah ada ke rentetan, mulai dari urutan from. */
  private fun seed(j: Job, kept: List<Kept>, from: Int) { j.mixed = true; kept.forEachIndexed { i, k -> val at = k.note.get(CaptureResult.SENSOR_TIMESTAMP) ?: 0; j.images[at] = k.frame; j.results.add(from + i to k.note); if (k.best) j.keep = from + i }; if (kept.isNotEmpty()) main.post { if (busy) listener.shot(0) } }

  /** Untuk jepretan yang akan digabung: HP tidak perlu menghaluskan dan mempertajam lebih dulu. */
  private fun raw(l: Lens, b: R.Builder) = b.apply { l.calm?.let { set(R.NOISE_REDUCTION_MODE, it) }; if (l.plain) set(R.EDGE_MODE, M.EDGE_MODE_OFF) }

  private fun begin(evs: List<Float>, millis: Long): Job { val j = Job(evs.size, evs, evs.size > 1 && lens?.plain == true); job = j; back.postDelayed(j.late, millis); return j }

  private fun burst(s: CameraCaptureSession, evs: List<Float>, requests: List<R.Builder>, night: Boolean, ringed: Boolean = false) {
    val long = requests.sumOf { (it.get(R.SENSOR_EXPOSURE_TIME) ?: 100_000_000L) / 1_000_000 }
    val j = begin(if (night) evs.map { 0f } else evs, 4000 + long * 2); if (ringed) { j.mixed = true; send() }
    runCatching { s.captureBurst(requests.mapIndexed { i, b -> ready(b, i) }, taken(j), back) }.onFailure { broken(j, it) }
  }
  private fun ready(b: R.Builder, tag: Int): R = b.apply { addTarget(reader!!.surface); setTag(tag); set(R.JPEG_QUALITY, 95.toByte()) }.build()
  private fun broken(j: Job, e: Throwable? = null) { Crash.note("rentetan gagal", e); if (job === j) { job = null; back.removeCallbacks(j.late); send(); main.post { busy = false; listener.burstFailed("Fotonya gagal diambil, coba lagi.") } } }

  /** HP tanpa kendali ISO dan rana: tiga foto biasa, lalu satu yang digelapkan lewat kompensasi setelah terangnya tenang. */
  private fun pair(s: CameraCaptureSession, l: Lens, kept: List<Kept>, ringed: Boolean) {
    val drop = maxOf(-3f, l.evRange.first * l.evStep); val j = begin(listOf(0f, 0f, 0f, drop), 6000); j.mixed = ringed; seed(j, kept, 0)
    if (kept.size < 3) runCatching { s.captureBurst(List(3 - kept.size) { ready(raw(l, request(STILL)), kept.size + it) }, taken(j), back) }.onFailure { return broken(j) }
    val dark = now.ev + drop; val want = (dark / l.evStep).roundToInt().coerceIn(l.evRange); var frames = 0; var sent = false
    runCatching {
      s.setRepeatingRequest(request(PREVIEW, dark).build(), object : CameraCaptureSession.CaptureCallback() {
        override fun onCaptureCompleted(cs: CameraCaptureSession, r: R, t: TotalCaptureResult) {
          frames++
          val calm = t.get(CaptureResult.CONTROL_AE_STATE).let { it == M.CONTROL_AE_STATE_CONVERGED || it == M.CONTROL_AE_STATE_FLASH_REQUIRED } && t.get(CaptureResult.CONTROL_AE_EXPOSURE_COMPENSATION) == want && frames > 4
          if (!sent && (calm || frames > 24)) { sent = true; if (job === j && session === s) runCatching { s.capture(ready(raw(l, request(STILL, dark)), 3), taken(j), back) }.onFailure { broken(j) } }
        }
      }, back)
    }.onFailure { broken(j) }
  }

  /**
   * Lampu kilat. Lampunya dinyalakan terus sampai HP selesai mengukur terangnya, baru difoto, lalu dimatikan lagi. Kilat sekejap
   * dari Camera2 (AE_MODE_ON_ALWAYS_FLASH) tidak bisa diandalkan di sebagian HP, termasuk A56 yang dipakai mencoba.
   */
  private fun withFlash(l: Lens, s: CameraCaptureSession, stack: Boolean) {
    val n = if (stack) 3 else 1; val ringed = ring.isNotEmpty(); drain(); val j = begin(List(n) { 0f }, 7000); j.mixed = ringed; var frames = 0; var lit = 0; var sent = false
    fun shining(b: R.Builder) = b.apply { set(R.CONTROL_AE_MODE, M.CONTROL_AE_MODE_ON); set(R.CONTROL_AE_LOCK, false); set(R.FLASH_MODE, M.FLASH_MODE_TORCH) }
    runCatching {
      s.setRepeatingRequest(shining(request(PREVIEW)).build(), object : CameraCaptureSession.CaptureCallback() {
        override fun onCaptureCompleted(cs: CameraCaptureSession, r: R, t: TotalCaptureResult) {
          if (sent) return; frames++; if (t.get(CaptureResult.FLASH_STATE) == M.FLASH_STATE_FIRED) lit++
          // Lampunya butuh beberapa gambar sampai terangnya terbaca, dan sesudah itu HP masih menyesuaikan
          val calm = t.get(CaptureResult.CONTROL_AE_STATE).let { it == M.CONTROL_AE_STATE_CONVERGED || it == M.CONTROL_AE_STATE_FLASH_REQUIRED || it == M.CONTROL_AE_STATE_LOCKED }
          if (!(calm && (lit >= 8 || frames >= 20)) && frames < 45) return
          sent = true; Crash.note("lampu kilat: menyala di $lit dari $frames gambar, terang ${t.get(CaptureResult.CONTROL_AE_STATE)}")
          if (job === j && session === s) runCatching { s.captureBurst(List(n) { ready(shining(if (n > 1) raw(l, request(STILL)) else request(STILL)).apply { set(R.CONTROL_AE_LOCK, true); set(R.CONTROL_AWB_LOCK, true) }, it) }, taken(j), back) }.onFailure { broken(j, it) }
        }
      }, back)
    }.onFailure { broken(j, it) }
  }

  private fun taken(j: Job) = object : CameraCaptureSession.CaptureCallback() {
    override fun onCaptureStarted(s: CameraCaptureSession, r: R, stamp: Long, n: Long) { if (job === j) { if (j.first == 0L) j.first = stamp; val i = r.tag as Int; main.post { if (busy) listener.shot(i) } } }
    override fun onCaptureCompleted(s: CameraCaptureSession, r: R, t: TotalCaptureResult) { if (job === j) { j.results.add(r.tag as Int to t); finish(false) } }
    override fun onCaptureFailed(s: CameraCaptureSession, r: R, f: CaptureFailure) { if (job === j) { Crash.note("jepretan gagal, alasan ${f.reason}"); j.lost++; finish(false) } }
  }

  /** Di thread kamera: salin gambarnya secepatnya, supaya tempatnya bisa dipakai jepretan berikutnya. */
  private fun image(r: ImageReader) {
    bulb?.let { return gather(r, it) }
    val i = runCatching { r.acquireNextImage() }.getOrNull() ?: return
    val stamp = runCatching { i.timestamp }.getOrDefault(-1)
    val now = job; if (now == null) { val l = lens; if (l != null && quick(l)) { ring.addLast(i); while (ring.size > 3) ring.removeFirst().close() } else i.close(); return }
    if (now.mixed && (now.first == 0L || stamp < now.first)) return i.close() // sisa pratinjau, bukan jepretan
    val f = try { copy(i) } catch (e: OutOfMemoryError) { null } catch (e: RuntimeException) { null } finally { i.close() }
    val j = job ?: return; if (f == null) j.lost++ else j.images[stamp] = f; finish(false)
  }

  private fun copy(i: Image, y: ByteArray = ByteArray(i.width * i.height), vu: ByteArray = ByteArray(i.width * i.height / 2)): Frame {
    val w = i.width; val h = i.height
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

  // ---------- Cahaya panjang ----------

  private inner class Gather(val trail: Trail, val y: ByteArray, val vu: ByteArray, val millis: Long, val meta: Meta) { var from = 0L; var last = 0L; val late = Runnable { gathered(this) } }

  /** Mengumpulkan cahaya selama beberapa detik. smooth: dihaluskan, kalau tidak lampunya meninggalkan jejak. */
  fun expose(seconds: Int, smooth: Boolean) {
    if (!open || busy || film != null) return
    busy = true; val w = wish.copy(); work { now = w; val l = lens; val s = session; val r = reader; if (l == null || s == null || r == null || job != null) main.post { busy = false; listener.burstFailed("") } else runCatching {
      val size = l.stills[step]; val n = size.width * size.height; val b = request(PREVIEW); val auto = metered(); var iso = auto?.first ?: 0; var time = auto?.second ?: 0
      if (l.bracket && auto != null && now.iso == null) {
        // Rananya selama mungkin sampai seperempat detik, supaya jejaknya tersambung. ISO-nya serendah mungkin
        val light = auto.first.toDouble() * auto.second; val t = (light / l.iso!!.first).coerceIn(l.time!!.first.toDouble(), minOf(250_000_000L, l.time.last).toDouble()); iso = (light / t).toInt().coerceIn(l.iso.first, l.iso.last); time = t.toLong()
        b.set(R.CONTROL_AE_MODE, M.CONTROL_AE_MODE_OFF); b.set(R.SENSOR_SENSITIVITY, iso); b.set(R.SENSOR_EXPOSURE_TIME, time); b.set(R.SENSOR_FRAME_DURATION, time)
      } else b.set(R.CONTROL_AE_LOCK, true)
      b.set(R.CONTROL_AWB_LOCK, true); b.addTarget(r.surface)
      val g = Gather(Trail(size.width, size.height, smooth), ByteArray(n), ByteArray(n / 2), seconds * 1000L, Meta(iso, seconds * 1_000_000_000L, l.c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_APERTURES)?.firstOrNull() ?: 0f, l.c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS)?.firstOrNull() ?: 0f, false))
      bulb = g; Crash.note("cahaya panjang $seconds detik, ISO $iso, rana ${time / 1_000_000} ms"); s.setRepeatingRequest(b.build(), null, back); back.postDelayed(g.late, g.millis + 3000)
    }.onFailure { e -> Crash.note("cahaya panjang gagal", e); bulb = null; send(); main.post { busy = false; listener.burstFailed(if (e is OutOfMemoryError) "Memori HP tidak cukup untuk ini." else "Fotonya gagal diambil, coba lagi.") } } }
  }
  /** Selesai lebih cepat: yang sudah terkumpul tetap jadi foto. */
  fun enough() { work { bulb?.let(::gathered) } }
  private fun gather(r: ImageReader, g: Gather) {
    val i = runCatching { r.acquireLatestImage() }.getOrNull() ?: return
    val at = SystemClock.elapsedRealtime(); if (g.from == 0L) g.from = at
    val due = at - g.last >= g.millis / (Trail.MOST - 10) // jepretannya disebar sampai akhir
    val ok = try { if (due) copy(i, g.y, g.vu); due } catch (e: RuntimeException) { false } finally { i.close() }
    if (ok) { g.last = at; g.trail.add(g.y, g.vu) }; val part = (at - g.from).toFloat() / g.millis; main.post { if (busy) listener.gathering(part.coerceAtMost(1f)) }
    if (part >= 1) gathered(g)
  }
  private fun gathered(g: Gather) {
    if (bulb !== g) return; bulb = null; back.removeCallbacks(g.late); send(); work(1500) { if (job == null && bulb == null) reader?.discardFreeBuffers() }
    val l = lens; Crash.note("terkumpul ${g.trail.count} jepretan")
    if (g.trail.count == 0 || l == null) return main.post { busy = false; listener.burstFailed("Fotonya gagal diambil, coba lagi.") }.let {}
    val spent = (SystemClock.elapsedRealtime() - g.from).coerceAtLeast(1) * 1_000_000; val b = Burst(listOf(g.trail.result()), Meta(g.meta.iso, spent, g.meta.aperture, g.meta.focal, false), l); main.post { busy = false; listener.burst(b) }
  }
  private fun drop() { bulb?.let { g -> bulb = null; back.removeCallbacks(g.late); main.post { busy = false; listener.burstFailed("") } } }

  private fun finish(late: Boolean) {
    val j = job ?: return
    val got = j.results.mapNotNull { (tag, r) -> r.get(CaptureResult.SENSOR_TIMESTAMP)?.let(j.images::get)?.let { Triple(tag, r, it) } }
    if (!late && got.size < j.total && !(j.lost > 0 && got.size + j.lost >= j.total)) return
    job = null; back.removeCallbacks(j.late); send() // setelah kilat atau kompensasi, pratinjau kembali seperti semula
    // Tempat gambar ukuran penuh dilepas lagi jika tidak segera memotret lagi, supaya app tidak menahan memori
    work(4000) { if (job == null && lens?.let(::quick) != true) reader?.discardFreeBuffers() }
    val l = lens
    if (got.size < j.total) Crash.note("jepretan jadi ${got.size} dari ${j.total}, hasil ${j.results.size}, gambar ${j.images.size}")
    if (got.isEmpty() || l == null) { main.post { busy = false; listener.burstFailed("Fotonya gagal diambil, coba lagi.") }; return }
    val sorted = got.sortedBy { j.evs[it.first] }; val ref = sorted.minBy { kotlin.math.abs(j.evs[it.first]) }.second
    val order = sorted.indexOfFirst { it.first == j.keep }
    val meta = Meta((ref.get(CaptureResult.SENSOR_SENSITIVITY) ?: 0) * (ref.get(CaptureResult.CONTROL_POST_RAW_SENSITIVITY_BOOST) ?: 100) / 100, ref.get(CaptureResult.SENSOR_EXPOSURE_TIME) ?: 0, ref.get(CaptureResult.LENS_APERTURE) ?: 0f, ref.get(CaptureResult.LENS_FOCAL_LENGTH) ?: 0f, ref.get(CaptureResult.FLASH_STATE) == M.FLASH_STATE_FIRED)
    val b = Burst(sorted.map { (tag, _, f) -> Frame(f.w, f.h, f.y, f.vu, j.evs[tag]) }, meta, l, j.plain && (j.keep < 0 || l.zslEdge), order)
    main.post { busy = false; listener.burst(b) }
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

  /** Gambar kecil yang sudah tegak, langsung dari data kameranya. */
  fun small(w: Int, h: Int, y: ByteArray, vu: ByteArray, turned: Int, side: Int): Pic {
    val k = maxOf(2, (maxOf(w, h) + side - 1) / side) and 1.inv(); val a = w / k; val b = h / k; val side90 = turned % 180 != 0; val ow = if (side90) b else a; val oh = if (side90) a else b; val out = IntArray(a * b)
    for (j in 0 until b) for (i in 0 until a) {
      var l = 0; for (q in 0 until k) { val o = (j * k + q) * w + i * k; for (p in 0 until k) l += y[o + p].toInt() and 255 }; var v = 0; var u = 0; val c = k / 2; for (q in 0 until c) { val o = (j * c + q) * w + i * k; for (p in 0 until k step 2) { v += vu[o + p].toInt() and 255; u += vu[o + p + 1].toInt() and 255 } }
      val yy = l.toFloat() / (k * k); val cr = v.toFloat() / (c * c) - 128; val cb = u.toFloat() / (c * c) - 128
      val rgb = (255 shl 24) or ((yy + 1.402f * cr).toInt().coerceIn(0, 255) shl 16) or ((yy - 0.344f * cb - 0.714f * cr).toInt().coerceIn(0, 255) shl 8) or (yy + 1.772f * cb).toInt().coerceIn(0, 255)
      val x = when (turned) { 90 -> b - 1 - j; 180 -> a - 1 - i; 270 -> j; else -> i }; val z = when (turned) { 90 -> i; 180 -> b - 1 - j; 270 -> a - 1 - i; else -> j }
      out[z * ow + x] = rgb
    }
    return Pic(ow, oh, out)
  }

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
