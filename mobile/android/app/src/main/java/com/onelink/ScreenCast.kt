package com.onelink

import android.app.Activity
import android.app.AlertDialog
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.nio.ByteBuffer

/**
 * Mirroring tanpa debug: rekam layar lewat MediaProjection (Android selalu meminta izin di HP tiap sesi),
 * dikodekan H.264, lalu dialirkan terenkripsi ke laptop (POST /lan/screen).
 * Hanya laptop yang sudah dicocokkan yang bisa meminta, dan namanya tampil sebelum izin Android.
 */
object ScreenCast {
  private const val CHANNEL = "cast"
  private const val ASK_ID = 4704
  @Volatile var laptopName = "laptop"

  /**
   * Laptop meminta mirroring. Jika app sedang terbuka, langsung tampilkan pertanyaan; jika tidak,
   * Android melarang membuka layar dari latar, jadi tampilkan notifikasi yang bisa diketuk.
   */
  fun ask(context: Context, name: String): String {
    laptopName = name.take(60)
    if (CastService.running) return "running"
    val intent = Intent(context, CastActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    if (runCatching { context.startActivity(intent) }.isSuccess && AppState.visible) return "asked"
    val manager = context.getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(NotificationChannel(CHANNEL, "Mirroring ke laptop", NotificationManager.IMPORTANCE_HIGH))
    val open = PendingIntent.getActivity(context, 1, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    manager.notify(ASK_ID, Notification.Builder(context, CHANNEL)
      .setSmallIcon(android.R.drawable.ic_menu_slideshow)
      .setContentTitle("$laptopName ingin menampilkan layar HP")
      .setContentText("Ketuk untuk memilih. Android akan meminta izin rekam layar.")
      .setContentIntent(open)
      .setAutoCancel(true)
      .build())
    return "notified"
  }

  fun stop(context: Context) {
    context.stopService(Intent(context, CastService::class.java))
  }

  fun clearAsk(context: Context) = context.getSystemService(NotificationManager::class.java).cancel(ASK_ID)
}

/** Diketahui app sedang tampil di depan (diisi oleh OneLinkModule saat app dibuka atau ditutup). */
object AppState {
  @Volatile var visible = false
}

/** Pertanyaan dengan nama laptop, lalu izin rekam layar dari Android. Tanpa tampilan sendiri selain dialog. */
class CastActivity : Activity() {
  private val REQ = 4705

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    ScreenCast.clearAsk(this)
    AlertDialog.Builder(this)
      .setTitle("Tampilkan layar ke ${ScreenCast.laptopName}?")
      .setMessage("Layar HP ini akan tampil di laptop yang sudah dicocokkan. Android akan meminta izin rekam layar; pilih seluruh layar.")
      .setPositiveButton("Mulai") { _, _ ->
        val manager = getSystemService(MediaProjectionManager::class.java)
        startActivityForResult(manager.createScreenCaptureIntent(), REQ)
      }
      .setNegativeButton("Batal") { _, _ -> finish() }
      .setOnCancelListener { finish() }
      .show()
  }

  @Deprecated("Activity result API sederhana cukup di sini")
  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    super.onActivityResult(requestCode, resultCode, data)
    if (requestCode == REQ && resultCode == RESULT_OK && data != null) {
      val intent = Intent(this, CastService::class.java).putExtra("code", resultCode).putExtra("data", data)
      if (Build.VERSION.SDK_INT >= 26) startForegroundService(intent) else startService(intent)
    }
    finish()
  }
}

/** Layanan rekam layar: wajib berjalan sebagai layanan latar bertipe mediaProjection. */
class CastService : Service() {
  private var projection: MediaProjection? = null
  private var display: VirtualDisplay? = null
  private var codec: MediaCodec? = null
  @Volatile private var active = false

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val note = LanService.notification(this, "Layar HP sedang tampil di ${ScreenCast.laptopName}")
    if (Build.VERSION.SDK_INT >= 29) startForeground(4706, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
    else startForeground(4706, note)
    val data: Intent? = if (Build.VERSION.SDK_INT >= 33) intent?.getParcelableExtra("data", Intent::class.java)
      else @Suppress("DEPRECATION") intent?.getParcelableExtra("data")
    val code = intent?.getIntExtra("code", 0) ?: 0
    if (data == null || active) return START_NOT_STICKY
    start(code, data)
    return START_NOT_STICKY
  }

  private fun start(code: Int, data: Intent) {
    val manager = getSystemService(MediaProjectionManager::class.java)
    val p = manager.getMediaProjection(code, data) ?: return stopSelf()
    projection = p
    p.registerCallback(object : MediaProjection.Callback() {
      override fun onStop() = stopSelf()
    }, Handler(Looper.getMainLooper()))

    // Ukuran: sisi panjang paling besar 1280 px, kelipatan 16 supaya ramah encoder
    val metrics = resources.displayMetrics
    val scale = minOf(1f, 1280f / maxOf(metrics.widthPixels, metrics.heightPixels))
    val w = ((metrics.widthPixels * scale).toInt() / 16) * 16
    val h = ((metrics.heightPixels * scale).toInt() / 16) * 16
    val format = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, w, h).apply {
      setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
      setInteger(MediaFormat.KEY_BIT_RATE, 6_000_000)
      setInteger(MediaFormat.KEY_FRAME_RATE, 30)
      setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 2)
      setLong(MediaFormat.KEY_REPEAT_PREVIOUS_FRAME_AFTER, 100_000) // layar diam tetap mengirim gambar
    }
    val c = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
    c.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
    val surface = c.createInputSurface()
    c.start()
    codec = c
    display = p.createVirtualDisplay("Olyzano Link", w, h, metrics.densityDpi, DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, surface, null, null)
    active = true
    Thread({ stream(c, w, h) }, "oneLink-cast").start()
  }

  /** Alirkan paket: [panjang 4 byte | amplop("screen")], isi amplop: jenis(1) | lebar(2) | tinggi(2) | data. */
  private fun stream(c: MediaCodec, w: Int, h: Int) {
    val store = Store(this)
    val token = store.token ?: return stopSelf()
    val host = store.lanHost ?: return stopSelf()
    var conn: HttpURLConnection? = null
    try {
      conn = (URL("http://$host:${store.lanPort}/lan/screen?id=${store.lanId}").openConnection() as HttpURLConnection).apply {
        requestMethod = "POST"
        doOutput = true
        setChunkedStreamingMode(64 * 1024)
        setRequestProperty("x-id", store.lanId)
        connectTimeout = 4000
      }
      val out: OutputStream = conn.outputStream
      val info = MediaCodec.BufferInfo()
      while (active) {
        val i = c.dequeueOutputBuffer(info, 200_000)
        if (i < 0) continue
        val buf: ByteBuffer = c.getOutputBuffer(i) ?: continue
        val bytes = ByteArray(info.size).also { buf.position(info.offset); buf.get(it) }
        c.releaseOutputBuffer(i, false)
        val kind = when {
          info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0 -> 0 // SPS/PPS
          info.flags and MediaCodec.BUFFER_FLAG_KEY_FRAME != 0 -> 1
          else -> 2
        }
        val packet = ByteBuffer.allocate(5 + bytes.size).put(kind.toByte()).putShort(w.toShort()).putShort(h.toShort()).put(bytes).array()
        val sealed = LanLink.seal(token, packet, "screen")
        out.write(ByteBuffer.allocate(4).putInt(sealed.size).array())
        out.write(sealed)
        out.flush()
      }
      out.close()
      conn.responseCode
    } catch (_: Exception) {
      // laptop menutup jendela mirror atau sambungan putus
    } finally {
      conn?.disconnect()
      Handler(Looper.getMainLooper()).post { stopSelf() }
    }
  }

  override fun onDestroy() {
    active = false
    running = false
    runCatching { display?.release() }
    runCatching { codec?.stop(); codec?.release() }
    runCatching { projection?.stop() }
    super.onDestroy()
  }

  override fun onCreate() {
    super.onCreate()
    running = true
  }

  companion object {
    @Volatile var running = false
  }
}
