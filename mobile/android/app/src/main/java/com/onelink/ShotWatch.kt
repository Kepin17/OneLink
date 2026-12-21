package com.onelink

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.database.ContentObserver
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.provider.MediaStore

/**
 * Screenshot otomatis ke laptop: memantau galeri, dan setiap screenshot baru langsung dikirim (POST /shot).
 * Laptop menaruhnya di clipboard dan menyimpannya di folder sementara yang dihapus setelah 24 jam.
 * Mati secara bawaan; dinyalakan di Atur. Butuh izin membaca foto (Android 13+: READ_MEDIA_IMAGES).
 * Dijalankan oleh layanan yang memang selalu hidup: NotifyService (Debug aktif) dan LanService (Tanpa debug).
 */
object ShotWatch {
  private var observer: ContentObserver? = null
  private var thread: HandlerThread? = null
  private val sent = LinkedHashSet<Long>() // id gambar yang sudah dikirim, supaya satu screenshot tidak terkirim dua kali
  @Volatile var lastResult: String? = null
    private set

  fun allowed(context: Context): Boolean {
    val perm = if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_IMAGES else Manifest.permission.READ_EXTERNAL_STORAGE
    return context.checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED
  }

  /** Mulai jika dinyalakan dan diizinkan; aman dipanggil berkali-kali. */
  @Synchronized
  fun sync(context: Context) {
    val app = context.applicationContext
    val want = Store(app).autoShot && allowed(app)
    if (want && observer == null) start(app)
    else if (!want && observer != null) stop(app)
  }

  private fun start(context: Context) {
    val t = HandlerThread("oneLink-shot").also { it.start() }
    thread = t
    val handler = Handler(t.looper)
    val since = System.currentTimeMillis() / 1000
    val o = object : ContentObserver(handler) {
      override fun onChange(selfChange: Boolean, uri: Uri?) {
        // Galeri sering mengabari beberapa kali untuk satu gambar; tunggu sebentar supaya file selesai ditulis
        handler.removeCallbacksAndMessages(null)
        handler.postDelayed({ scan(context, since) }, 700)
      }
    }
    context.contentResolver.registerContentObserver(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, true, o)
    observer = o
  }

  private fun stop(context: Context) {
    observer?.let { context.contentResolver.unregisterContentObserver(it) }
    observer = null
    thread?.quitSafely()
    thread = null
  }

  /** Cari screenshot yang baru (dalam 30 detik terakhir dan setelah pemantauan dimulai) lalu kirim. */
  private fun scan(context: Context, since: Long) {
    val now = System.currentTimeMillis() / 1000
    val from = maxOf(since, now - 30)
    val cols = mutableListOf(MediaStore.Images.Media._ID, MediaStore.Images.Media.DISPLAY_NAME)
    var selection = "${MediaStore.Images.Media.DATE_ADDED} >= ?"
    if (Build.VERSION.SDK_INT >= 29) {
      cols += MediaStore.Images.Media.RELATIVE_PATH
      selection += " AND ${MediaStore.Images.Media.IS_PENDING} = 0"
    } else {
      @Suppress("DEPRECATION") cols += MediaStore.Images.Media.DATA
    }
    val found = mutableListOf<Pair<Long, String>>()
    runCatching {
      context.contentResolver.query(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cols.toTypedArray(), selection, arrayOf(from.toString()),
        "${MediaStore.Images.Media.DATE_ADDED} DESC")?.use { c ->
        while (c.moveToNext() && found.size < 5) {
          val id = c.getLong(0)
          val name = c.getString(1) ?: ""
          val where = c.getString(2) ?: ""
          if (isScreenshot(name, where) && id !in sent) found += id to name
        }
      }
    }
    for ((id, name) in found.reversed()) {
      synchronized(sent) {
        sent += id
        while (sent.size > 50) sent.remove(sent.first())
      }
      val uri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id)
      val r = DesktopLink.upload(context, uri, "shot", name)
      lastResult = r.name.lowercase()
    }
  }

  /** Screenshot menurut folder atau namanya ("Screenshots", "Screenshot_…", "Tangkapan layar"). */
  fun isScreenshot(name: String, where: String): Boolean {
    val text = "$where/$name".lowercase()
    return "screenshot" in text || "screen_shot" in text || "tangkapan layar" in text || "screencapture" in text
  }
}
