package com.onelink

import android.Manifest
import android.app.DownloadManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject

/**
 * File dari laptop (didorong ke folder Download lewat adb): daftar "Dari laptop" di app dan notifikasi singkat.
 * Isi daftar hanya nama file dan waktu, paling banyak 20, di penyimpanan privat app.
 */
object IncomingFiles {
  private const val CHANNEL = "files"
  private const val KEY = "incoming"

  fun record(context: Context, names: List<String>) {
    val clean = names.map { it.trim() }.filter { it.isNotEmpty() }.take(20)
    val prefs = context.getSharedPreferences("onelink", Context.MODE_PRIVATE)
    val old = runCatching { JSONArray(prefs.getString(KEY, "[]")) }.getOrDefault(JSONArray())
    val now = System.currentTimeMillis()
    val list = JSONArray()
    clean.forEach { list.put(JSONObject().put("name", it.take(200)).put("at", now)) }
    for (i in 0 until old.length()) if (list.length() < 20) list.put(old.get(i))
    prefs.edit().putString(KEY, list.toString()).apply()
    notify(context, clean)
  }

  fun list(context: Context): String =
    context.getSharedPreferences("onelink", Context.MODE_PRIVATE).getString(KEY, "[]") ?: "[]"

  /** Buka daftar unduhan HP, tempat file dari laptop disimpan. */
  fun openDownloads(context: Context) {
    context.startActivity(Intent(DownloadManager.ACTION_VIEW_DOWNLOADS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }

  private fun notify(context: Context, names: List<String>) {
    if (names.isEmpty()) return
    if (Build.VERSION.SDK_INT >= 33 &&
      context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
    val manager = context.getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(NotificationChannel(CHANNEL, "File dari laptop", NotificationManager.IMPORTANCE_DEFAULT))
    val open = PendingIntent.getActivity(context, 0,
      Intent(DownloadManager.ACTION_VIEW_DOWNLOADS), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val title = if (names.size == 1) "File dari laptop" else "${names.size} file dari laptop"
    val notification = Notification.Builder(context, CHANNEL)
      .setSmallIcon(android.R.drawable.stat_sys_download_done)
      .setContentTitle(title)
      .setContentText(names.joinToString(", ").take(200))
      .setContentIntent(open)
      .setAutoCancel(true)
      .build()
    manager.notify(4701, notification)
  }
}
