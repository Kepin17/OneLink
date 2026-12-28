package com.onelink

import android.Manifest
import android.app.Activity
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
import android.os.Bundle
import org.json.JSONObject

/**
 * Video yang sedang dibuka di laptop, ditawarkan untuk dilanjutkan di HP (handoff.js di laptop).
 * Satu notifikasi tanpa bunyi yang selalu digantikan, jadi menonton beberapa video tidak menumpuk notifikasi.
 */
object Continue {
  private const val CHANNEL = "continue"
  private const val NOTE_ID = 4712

  /** {kind: video, url, site, title, playing, position} atau {kind: video-gone}. */
  fun receive(context: Context, news: JSONObject) {
    val manager = context.getSystemService(NotificationManager::class.java)
    val url = web(news.optString("url"))
    if (news.optString("kind") != "video" || url == null) return manager.cancel(NOTE_ID)
    if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
    if (Build.VERSION.SDK_INT >= 26) manager.createNotificationChannel(NotificationChannel(CHANNEL, "Lanjutkan dari laptop", NotificationManager.IMPORTANCE_LOW))
    val open = PendingIntent.getActivity(context, 0, Intent(context, ContinueHere::class.java).setData(url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val at = news.optLong("position")
    val time = if (at >= 3600) "%d:%02d:%02d".format(at / 3600, at / 60 % 60, at % 60) else "%d:%02d".format(at / 60, at % 60)
    @Suppress("DEPRECATION")
    val note = (if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, CHANNEL) else Notification.Builder(context).setPriority(Notification.PRIORITY_LOW))
      .setSmallIcon(android.R.drawable.ic_media_play)
      .setContentTitle("Lanjutkan dari laptop")
      .setContentText(news.optString("title"))
      // Selama masih diputar detiknya terus berubah, jadi baru ditanyakan ke laptop saat tombolnya ditekan
      .setSubText(news.optString("site") + if (news.optBoolean("playing")) "" else ", mulai $time")
      .setContentIntent(open)
      .setOnlyAlertOnce(true)
      .setAutoCancel(true)
      .setVisibility(Notification.VISIBILITY_PRIVATE)
      .addAction(Notification.Action.Builder(null as Icon?, "Lanjutkan di sini", open).build())
    if (Build.VERSION.SDK_INT >= 26) note.setTimeoutAfter(3 * 60 * 60_000L)
    manager.notify(NOTE_ID, note.build())
  }

  fun close(context: Context) = context.getSystemService(NotificationManager::class.java).cancel(NOTE_ID)

  /** Hanya alamat web yang dibuka. */
  fun web(text: String?): Uri? = text?.let(Uri::parse)?.takeIf { it.scheme in listOf("http", "https") && !it.host.isNullOrEmpty() }
}

/** Tanpa tampilan: menanyakan detik terakhir ke laptop, yang sekaligus menjeda videonya, lalu membukanya di HP. */
class ContinueHere : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val given = Continue.web(intent.dataString) ?: return finish()
    val app = applicationContext
    var opened = false
    fun open(url: Uri) {
      if (opened) return
      opened = true
      Continue.close(app)
      if (runCatching { startActivity(Intent(Intent.ACTION_VIEW, url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isFailure) Laptop.toast(app, "Tidak ada app untuk membuka video ini")
      finish()
    }
    // Laptop yang tidak menjawab tidak menghalangi: videonya tetap dibuka dari detik saat ditawarkan
    window.decorView.postDelayed({ open(given) }, 3000)
    Thread {
      val fresh = runCatching { Continue.web(Agent.ask(app, JSONObject().put("to", "video")).optString("url")) }.getOrNull()
      runOnUiThread { open(fresh ?: given) }
    }.start()
  }
}
