package com.onelink

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.util.Range
import android.view.OrientationEventListener
import android.util.Size
import android.view.Surface
import java.nio.ByteBuffer

/**
 * HP sebagai webcam laptop: kamera (Camera2) langsung ke encoder H.264, lalu dialirkan ("cam") dengan paket
 * yang sama seperti mirroring: jenis(1) | lebar(2) | tinggi(2) | data. Gambar mendatar 16:9, paling besar 1280x720.
 * Byte jenis: 4 bit bawah = jenis paket, 4 bit atas = putaran searah jarum jam (x90 derajat) yang dibutuhkan agar gambar
 * sensor tegak menurut posisi HP sekarang (portrait atau landscape). Laptop yang memutarnya.
 * Laptop menampilkannya di jendela Kamera HP, dan di Linux meneruskannya ke kamera virtual (v4l2loopback).
 * Harus dimulai dari app yang sedang terbuka (aturan Android untuk kamera di latar).
 */
class CamService : Service() {
  @Volatile private var active = false
  private var camera: CameraDevice? = null
  private var session: CameraCaptureSession? = null
  private var codec: MediaCodec? = null
  private var thread: HandlerThread? = null
  private var orientation: OrientationEventListener? = null
  @Volatile private var deviceDegrees = 0 // posisi HP, kelipatan 90, dari akselerometer (tidak bergantung app terkunci portrait)

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val note = LanService.notification(this, "Kamera HP dipakai laptop sebagai webcam")
    if (Build.VERSION.SDK_INT >= 30) startForeground(4721, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA)
    else startForeground(4721, note)
    if (!active) {
      active = true
      running = true
      error = null
      front = intent?.getBooleanExtra("front", false) == true
      orientation = object : OrientationEventListener(this) {
        override fun onOrientationChanged(degrees: Int) {
          if (degrees != ORIENTATION_UNKNOWN) deviceDegrees = ((degrees + 45) / 90 * 90) % 360
        }
      }.also { if (it.canDetectOrientation()) it.enable() }
      Thread(::start, "oneLink-cam").start()
    }
    return START_NOT_STICKY
  }

  private fun fail(message: String) {
    error = message
    Handler(Looper.getMainLooper()).post { stopSelf() }
  }

  @Suppress("MissingPermission") // izin CAMERA diperiksa sebelum layanan dimulai (OneLinkModule.camStart)
  private fun start() {
    LinkStream.check(this, "cam")?.let { return fail(it) }
    val stream = LinkStream.open(this, "cam") ?: return fail("Laptop tidak terjangkau.")
    val manager = getSystemService(CameraManager::class.java)
    val facing = if (front) CameraCharacteristics.LENS_FACING_FRONT else CameraCharacteristics.LENS_FACING_BACK
    val id = runCatching {
      manager.cameraIdList.firstOrNull { manager.getCameraCharacteristics(it).get(CameraCharacteristics.LENS_FACING) == facing }
        ?: manager.cameraIdList.first()
    }.getOrNull() ?: run { stream.close(); return fail("Kamera HP tidak ditemukan.") }
    val chars = manager.getCameraCharacteristics(id)
    val sizes = chars.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)?.getOutputSizes(MediaCodec::class.java) ?: emptyArray()
    val size = pickSize(sizes.toList())
    val fps = chars.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES)?.let { pickFps(it.toList()) }

    val format = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, size.width, size.height).apply {
      setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
      setInteger(MediaFormat.KEY_BIT_RATE, 4_000_000)
      setInteger(MediaFormat.KEY_FRAME_RATE, 30)
      setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
    }
    val c = runCatching {
      MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC).also { it.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE) }
    }.getOrElse { stream.close(); return fail("Encoder video HP tidak tersedia.") }
    val surface: Surface = c.createInputSurface()
    c.start()
    codec = c

    val t = HandlerThread("oneLink-cam-cb").also { it.start() }
    thread = t
    val handler = Handler(t.looper)
    runCatching {
      manager.openCamera(id, object : CameraDevice.StateCallback() {
        override fun onOpened(device: CameraDevice) {
          camera = device
          @Suppress("DEPRECATION")
          device.createCaptureSession(listOf(surface), object : CameraCaptureSession.StateCallback() {
            override fun onConfigured(s: CameraCaptureSession) {
              session = s
              val request = device.createCaptureRequest(CameraDevice.TEMPLATE_RECORD).apply {
                addTarget(surface)
                set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_VIDEO)
                fps?.let { set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, it) }
              }
              runCatching { s.setRepeatingRequest(request.build(), null, handler) }.onFailure { fail("Kamera HP gagal dimulai.") }
            }
            override fun onConfigureFailed(s: CameraCaptureSession) = fail("Kamera HP gagal dimulai.")
          }, handler)
        }
        override fun onDisconnected(device: CameraDevice) = fail("Kamera diambil app lain.")
        override fun onError(device: CameraDevice, code: Int) = fail("Kamera HP sedang dipakai app lain.")
      }, handler)
    }.onFailure { stream.close(); return fail("Kamera HP tidak bisa dibuka.") }

    pump(c, stream, size, chars.get(CameraCharacteristics.SENSOR_ORIENTATION) ?: 90)
  }

  /** Alirkan hasil encoder sampai dihentikan atau sambungan putus. */
  private fun pump(c: MediaCodec, stream: LinkStream, size: Size, sensor: Int) {
    val info = MediaCodec.BufferInfo()
    try {
      while (active) {
        val i = c.dequeueOutputBuffer(info, 200_000)
        if (i < 0) continue
        val buf: ByteBuffer = c.getOutputBuffer(i) ?: continue
        val bytes = ByteArray(info.size).also { buf.position(info.offset); buf.get(it) }
        c.releaseOutputBuffer(i, false)
        val kind = when {
          info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0 -> 0
          info.flags and MediaCodec.BUFFER_FLAG_KEY_FRAME != 0 -> 1
          else -> 2
        }
        val turn = rotation(sensor, deviceDegrees, front) / 90
        stream.write(ByteBuffer.allocate(5 + bytes.size).put((kind or (turn shl 4)).toByte()).putShort(size.width.toShort()).putShort(size.height.toShort()).put(bytes).array())
      }
    } catch (_: Exception) {
      if (active) error = "Sambungan ke laptop putus."
    } finally {
      stream.close()
      Handler(Looper.getMainLooper()).post { stopSelf() }
    }
  }

  override fun onDestroy() {
    active = false
    running = false
    orientation?.disable()
    runCatching { session?.close() }
    runCatching { camera?.close() }
    runCatching { codec?.stop() }
    runCatching { codec?.release() }
    thread?.quitSafely()
    super.onDestroy()
  }

  companion object {
    @Volatile var running = false
    @Volatile var front = false
    @Volatile var error: String? = null

    /**
     * Putaran searah jarum jam (0, 90, 180, 270) agar gambar sensor tegak. Rumus resmi Android untuk orientasi JPEG:
     * sensor + posisi HP, dan posisi HP dibalik untuk kamera depan.
     */
    fun rotation(sensor: Int, device: Int, front: Boolean): Int = (sensor + (if (front) -device else device) + 360) % 360

    /** 1280x720 jika ada; selain itu 16:9 terbesar yang tidak lebih dari 1280 lebarnya; selain itu yang terkecil di atas 640. */
    fun pickSize(sizes: List<Size>): Size {
      sizes.firstOrNull { it.width == 1280 && it.height == 720 }?.let { return it }
      val wide = sizes.filter { it.width <= 1280 && it.width * 9 == it.height * 16 }.maxByOrNull { it.width }
      if (wide != null) return wide
      return sizes.filter { it.width in 640..1920 }.minByOrNull { it.width } ?: Size(1280, 720)
    }

    /** Rentang FPS tetap 30 jika didukung, selain itu yang batas atasnya 30 dengan batas bawah tertinggi. */
    fun pickFps(ranges: List<Range<Int>>): Range<Int>? =
      ranges.firstOrNull { it.lower == 30 && it.upper == 30 } ?: ranges.filter { it.upper == 30 }.maxByOrNull { it.lower }

    fun start(context: Context, front: Boolean) {
      val intent = Intent(context, CamService::class.java).putExtra("front", front)
      if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
    }

    fun stop(context: Context) = context.stopService(Intent(context, CamService::class.java))
  }
}
