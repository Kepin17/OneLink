package com.onelink

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.util.UUID

/**
 * Pembaruan app dari laptop (update.js). Laptop membawa APK; HP bertanya versinya, memberi tahu sekali per versi,
 * lalu atas tekanan tombol mengunduhnya per potongan dan membuka pemasang Android, yang tetap meminta konfirmasi.
 */
object Update {
  private const val CHANNEL = "update"
  private const val NOTE_ID = 4713
  private const val PAUSE_MS = 10 * 60_000L

  @Volatile private var offer: JSONObject? = null // {code, size, sha, at} versi yang lebih baru di laptop
  @Volatile private var percent = -1 // -1: tidak sedang mengunduh
  @Volatile private var message = ""
  @Volatile private var checkedAt = 0L

  private fun current(context: Context): Long {
    val info = context.packageManager.getPackageInfo(context.packageName, 0)
    @Suppress("DEPRECATION")
    return if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()
  }

  /** Untuk layar app: "" jika sudah terbaru, selain itu {code, size, at, percent, message}. */
  fun status(): String {
    val o = offer ?: return ""
    return JSONObject(o.toString()).put("percent", percent).put("message", message).put("bluetooth", BtLink.active).toString()
  }

  private fun ask(context: Context, request: JSONObject): DesktopLink.Reply {
    request.put("to", "update").put("at", System.currentTimeMillis()).put("nonce", UUID.randomUUID().toString())
    return DesktopLink.ask(context, "/agent", request.toString().toByteArray(), "agent:", 120_000)
  }

  /** Untuk pemanggil yang sering (LinkWatch, tiap 2 detik): utas baru hanya kalau sudah waktunya. */
  fun background(context: Context) {
    if (System.currentTimeMillis() - checkedAt >= PAUSE_MS) Thread { runCatching { check(context) } }.start()
  }

  /** Tanyakan versi di laptop. force: abaikan jeda. Hasil false jika laptop tidak bisa ditanya. Jangan di utas utama. */
  @Synchronized
  fun check(context: Context, force: Boolean = false): Boolean {
    if (!force && System.currentTimeMillis() - checkedAt < PAUSE_MS) return true
    checkedAt = System.currentTimeMillis()
    val reply = ask(context, JSONObject())
    val info = reply.bytes?.takeIf { reply.result == DesktopLink.Result.SENT }?.let { runCatching { JSONObject(String(it)) }.getOrNull() }
    if (info == null || !info.has("code")) return false // laptop tidak terjangkau atau oneLink di sana masih versi lama
    val manager = context.getSystemService(NotificationManager::class.java)
    if (info.optLong("code") <= current(context)) {
      offer = null
      manager.cancel(NOTE_ID)
      File(context.cacheDir, "update").deleteRecursively()
      return true
    }
    if (offer?.optLong("code") != info.optLong("code")) message = ""
    offer = info
    notify(context, info)
    return true
  }

  private fun notify(context: Context, info: JSONObject) {
    val seen = context.getSharedPreferences("update", Context.MODE_PRIVATE)
    if (seen.getLong("told", 0) == info.optLong("code")) return
    if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
    val manager = context.getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26) manager.createNotificationChannel(NotificationChannel(CHANNEL, "Pembaruan Olyzano Link", NotificationManager.IMPORTANCE_LOW))
    val open = PendingIntent.getActivity(context, NOTE_ID,
      Intent(context, MainActivity::class.java).putExtra("open", "update").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    @Suppress("DEPRECATION")
    val note = (if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, CHANNEL) else Notification.Builder(context).setPriority(Notification.PRIORITY_LOW))
      .setSmallIcon(android.R.drawable.stat_sys_download_done)
      .setContentTitle("Versi baru Olyzano Link")
      .setContentText("Dari laptop, ${(info.optLong("size") + 500_000) / 1_000_000} MB")
      .setContentIntent(open)
      .setAutoCancel(true)
      .addAction(Notification.Action.Builder(null as Icon?, "Perbarui", open).build())
    manager.notify(NOTE_ID, note.build())
    seen.edit().putLong("told", info.optLong("code")).apply()
  }

  /** Android 8 ke atas: pemasangan dari app ini harus diizinkan sekali oleh pengguna. */
  fun allowed(context: Context) = Build.VERSION.SDK_INT < 26 || context.packageManager.canRequestPackageInstalls()

  fun openPermission(context: Context) {
    if (Build.VERSION.SDK_INT < 26) return
    context.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }

  /** Unduh (atau pakai yang sudah utuh), lalu buka pemasang. Berjalan di utas sendiri; kemajuannya di status(). */
  fun start(context: Context) {
    val info = offer ?: return
    if (percent >= 0) return
    percent = 0
    message = ""
    val app = context.applicationContext
    Thread {
      val file = File(File(app.cacheDir, "update").apply { mkdirs() }, "oneLink.apk")
      val problem = runCatching { download(app, info, file) ?: install(app, file) }.getOrElse { "Gagal memasang pembaruan. Coba lagi." }
      message = problem ?: ""
      percent = -1
    }.start()
  }

  /** Null jika file di HP sama persis dengan yang dibawa laptop. */
  private fun download(context: Context, info: JSONObject, file: File): String? {
    val size = info.getLong("size")
    if (file.length() == size && sha(file) == info.getString("sha")) return null
    if (context.cacheDir.usableSpace < size * 3) return "Ruang di HP tidak cukup"
    // ponytail: diulang dari awal jika terputus; lanjutkan dari potongan terakhir kalau APK membesar atau sering lewat Bluetooth
    file.outputStream().use { out ->
      var from = 0L
      while (from < size) {
        val r = ask(context, JSONObject().put("from", from).put("code", info.getLong("code")))
        val bytes = r.bytes
        if (r.result != DesktopLink.Result.SENT || bytes == null || bytes.isEmpty()) return r.why ?: "Laptop tidak terjangkau. Coba lagi."
        out.write(bytes)
        from += bytes.size
        percent = (from * 100 / size).toInt().coerceAtMost(100)
      }
    }
    return if (file.length() == size && sha(file) == info.getString("sha")) null else "File tidak terkirim utuh. Coba lagi."
  }

  private fun sha(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input ->
      val buffer = ByteArray(1 shl 16)
      while (true) {
        val n = input.read(buffer)
        if (n < 0) break
        digest.update(buffer, 0, n)
      }
    }
    return digest.digest().joinToString("") { "%02x".format(it) }
  }

  /** Tanda tangan diperiksa Android sendiri: APK dengan kunci lain ditolak pemasang. */
  private fun install(context: Context, file: File): String? {
    if (context.packageManager.getPackageArchiveInfo(file.path, 0)?.packageName != context.packageName) return "Berkas itu bukan Olyzano Link"
    val uri = FileProvider.getUriForFile(context, "${context.packageName}.cloud", file)
    context.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION))
    return null
  }
}
