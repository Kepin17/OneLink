package com.onecamera

import android.content.Context
import android.graphics.ImageFormat
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraExtensionCharacteristics
import android.hardware.camera2.CameraExtensionSession
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CameraMetadata as M
import android.hardware.camera2.CaptureRequest as R
import android.hardware.camera2.CaptureResult
import android.hardware.camera2.TotalCaptureResult
import android.hardware.camera2.params.ExtensionSessionConfiguration
import android.hardware.camera2.params.OutputConfiguration
import android.media.ImageReader
import android.os.Build
import android.os.Handler
import android.util.Size
import android.view.Surface
import kotlin.math.abs
import kotlin.math.roundToInt

/** Satu mode olahan pabrikan yang dibuka HP untuk app lain. */
class Extra(val kind: Int, val preview: Size, val still: Size) {
  companion object {
    /** Mode kita dan mode pabrikan yang sepadan. Angkanya dari CameraExtensionCharacteristics. */
    val KINDS = mapOf(Mode.NIGHT to 4, Mode.PORTRAIT to 2, Mode.PHOTO to 3)
    private val found = HashMap<String, Map<Int, Extra>>(); private val refused = HashSet<String>()
    /** Dibaca sekali per lensa, di luar thread utama karena sistemnya bisa lambat menjawab. */
    fun load(m: CameraManager, l: Lens) { if (Build.VERSION.SDK_INT >= 31 && l.id !in found) found[l.id] = runCatching { Reach.read(m, l.id) }.onFailure { Crash.note("mode pabrikan tidak terbaca", it) }.getOrDefault(emptyMap()).also { if (it.isNotEmpty()) Crash.note("mode pabrikan kamera ${l.id}: ${it.keys.sorted()}") } }
    fun of(l: Lens, mode: Mode): Extra? = KINDS[mode]?.takeIf { "${l.id}/$it" !in refused }?.let { found[l.id]?.get(it) }
    /** HP mengaku bisa tetapi menolak saat dipakai: tidak dicoba lagi sampai app dibuka ulang. */
    fun refuse(l: Lens, e: Extra) { refused += "${l.id}/${e.kind}" }
    val maker: String get() = Build.MANUFACTURER.ifEmpty { "HP" }.replaceFirstChar { it.uppercase() }
  }
}

/** Kelas yang baru ada di Android 12, dipisah supaya HP yang lebih lama tidak perlu mengenalnya. */
private object Reach {
  fun read(m: CameraManager, id: String): Map<Int, Extra> {
    val c = m.getCameraExtensionCharacteristics(id); val out = HashMap<Int, Extra>()
    for (kind in c.supportedExtensions) if (kind in Extra.KINDS.values) runCatching {
      fun four(s: Size) = abs(s.width * 3f / (s.height * 4) - 1) < 0.02f
      val seen = c.getExtensionSupportedSizes(kind, SurfaceTexture::class.java).filter { four(it) && it.width in 960..1920 }.maxByOrNull { it.width }
      val still = c.getExtensionSupportedSizes(kind, ImageFormat.JPEG).filter { four(it) && it.width.toLong() * it.height <= 17_000_000 }.maxByOrNull { it.width }
      if (seen != null && still != null) out[kind] = Extra(kind, seen, still)
    }.onFailure { Crash.note("mode pabrikan $kind tidak terbaca", it) }
    return out
  }
}

/** Sesi kamera dengan olahan pabrikan. Semuanya di thread kamera (back). */
class Maker(private val device: CameraDevice, private val manager: CameraManager, private val lens: Lens, private val extra: Extra, private val to: Surface, private val back: Handler, private val on: Events) {
  interface Events { fun ready(); fun live(); fun lost(why: Throwable); fun taking(); fun photo(jpeg: ByteArray, meta: Meta); fun missed(why: String) }
  private val reader = ImageReader.newInstance(extra.still.width, extra.still.height, ImageFormat.JPEG, 2)
  private var session: CameraExtensionSession? = null; private var closed = false; private var fresh = true; private var busy = false
  private var keys: Set<R.Key<*>> = emptySet(); private var note: TotalCaptureResult? = null
  private val late = Runnable { miss("HP terlalu lama mengolah fotonya, coba lagi.") }

  fun open() {
    keys = if (Build.VERSION.SDK_INT >= 33) runCatching { manager.getCameraExtensionCharacteristics(lens.id).getAvailableCaptureRequestKeys(extra.kind) }.getOrDefault(emptySet()) else emptySet()
    reader.setOnImageAvailableListener({ r ->
      val b = runCatching { r.acquireNextImage()?.use { i -> i.planes[0].buffer.let { ByteArray(it.remaining()).also(it::get) } } }.getOrNull() ?: return@setOnImageAvailableListener
      if (busy) { busy = false; back.removeCallbacks(late); val n = note; on.photo(b, Meta(n?.get(CaptureResult.SENSOR_SENSITIVITY) ?: 0, n?.get(CaptureResult.SENSOR_EXPOSURE_TIME) ?: 0, n?.get(CaptureResult.LENS_APERTURE) ?: 0f, n?.get(CaptureResult.LENS_FOCAL_LENGTH) ?: 0f, false)) }
    }, back)
    device.createExtensionSession(ExtensionSessionConfiguration(extra.kind, listOf(OutputConfiguration(to), OutputConfiguration(reader.surface)), { back.post(it) }, object : CameraExtensionSession.StateCallback() {
      override fun onConfigured(s: CameraExtensionSession) { if (closed) { runCatching { s.close() }; return }; session = s; on.ready() }
      override fun onConfigureFailed(s: CameraExtensionSession) { if (!closed) on.lost(IllegalStateException("susunannya ditolak")) }
    }))
  }

  private fun fill(b: R.Builder, w: Wish) {
    fun <T> set(k: R.Key<T>, v: T) { if (k in keys) b.set(k, v) }
    lens.zooms?.let { set(R.CONTROL_ZOOM_RATIO, w.zoom.coerceIn(it.lower, it.upper)) }
    if (w.spot != null) { set(R.CONTROL_AF_MODE, M.CONTROL_AF_MODE_AUTO); set(R.CONTROL_AF_REGIONS, arrayOf(w.spot)) } else set(R.CONTROL_AF_MODE, M.CONTROL_AF_MODE_CONTINUOUS_PICTURE)
    if (lens.evStep > 0) set(R.CONTROL_AE_EXPOSURE_COMPENSATION, (w.ev / lens.evStep).roundToInt().coerceIn(lens.evRange))
  }
  fun send(w: Wish, focus: Boolean = false) {
    val s = session ?: return
    runCatching { s.setRepeatingRequest(device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply { addTarget(to); fill(this, w) }.build(), { back.post(it) }, watch)
      if (focus && R.CONTROL_AF_TRIGGER in keys) s.capture(device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply { addTarget(to); fill(this, w); set(R.CONTROL_AF_TRIGGER, M.CONTROL_AF_TRIGGER_START) }.build(), { back.post(it) }, object : CameraExtensionSession.ExtensionCaptureCallback() {})
    }.onFailure { if (!closed) on.lost(it) }
  }
  private val watch = object : CameraExtensionSession.ExtensionCaptureCallback() {
    override fun onCaptureStarted(s: CameraExtensionSession, r: R, stamp: Long) { if (fresh && !closed) { fresh = false; on.live() } }
    override fun onCaptureResultAvailable(s: CameraExtensionSession, r: R, t: TotalCaptureResult) { note = t }
  }

  fun shoot(w: Wish) {
    val s = session; if (s == null || busy) return miss("Kameranya belum siap, coba lagi."); busy = true; back.postDelayed(late, 25_000)
    runCatching { s.capture(device.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE).apply { addTarget(reader.surface); fill(this, w) }.build(), { back.post(it) }, object : CameraExtensionSession.ExtensionCaptureCallback() {
      override fun onCaptureStarted(s: CameraExtensionSession, r: R, stamp: Long) = on.taking()
      override fun onCaptureResultAvailable(s: CameraExtensionSession, r: R, t: TotalCaptureResult) { note = t }
      override fun onCaptureFailed(s: CameraExtensionSession, r: R) = miss("Fotonya gagal diambil, coba lagi.")
    }) }.onFailure { Crash.note("mode pabrikan gagal memotret", it); miss("Fotonya gagal diambil, coba lagi.") }
  }
  private fun miss(why: String) { if (busy) { busy = false; back.removeCallbacks(late); on.missed(why) } else if (session == null) on.missed(why) }

  fun close() { closed = true; back.removeCallbacks(late); runCatching { session?.close() }; session = null; back.postDelayed({ runCatching { reader.close() } }, 500); if (busy) { busy = false; on.missed("") } }
}
