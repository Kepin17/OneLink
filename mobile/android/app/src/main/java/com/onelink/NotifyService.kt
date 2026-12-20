package com.onelink

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.Executors

/**
 * Meneruskan notifikasi ke desktop lewat 127.0.0.1 (diteruskan oleh `adb reverse`).
 * Sebelum mengirim isi, desktop harus membuktikan bahwa ia memegang token.
 */
class NotifyService : NotificationListenerService() {
  private val worker = Executors.newSingleThreadExecutor()
  private val base = "http://127.0.0.1:47800"

  override fun onNotificationPosted(sbn: StatusBarNotification) = forward(sbn, removed = false)
  override fun onNotificationRemoved(sbn: StatusBarNotification) = forward(sbn, removed = true)

  private fun forward(sbn: StatusBarNotification, removed: Boolean) {
    if (sbn.packageName == packageName || sbn.isOngoing) return
    val store = Store(this)
    val token = store.token ?: return
    val id = store.deviceId ?: return
    val extras = sbn.notification.extras
    val appName = runCatching {
      packageManager.getApplicationLabel(packageManager.getApplicationInfo(sbn.packageName, 0)).toString()
    }.getOrDefault(sbn.packageName)
    val body = JSONObject()
      .put("key", sbn.key)
      .put("app", appName)
      .put("title", extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: "")
      .put("text", extras.getCharSequence(Notification.EXTRA_TEXT)?.toString() ?: "")
      .put("removed", removed)
      .toString().toByteArray()

    worker.execute {
      // Desktop tidak tersambung: abaikan diam diam
      runCatching {
        val nonce = UUID.randomUUID().toString()
        val hello = open("$base/hello?id=$id&nonce=$nonce")
        val proof = hello.inputStream.bufferedReader().readText()
        val expected = Store.hmac(token, "desktop:$nonce".toByteArray())
        if (!MessageDigest.isEqual(proof.toByteArray(), expected.toByteArray())) return@execute

        val post = open("$base/notify")
        post.requestMethod = "POST"
        post.doOutput = true
        post.setRequestProperty("x-id", id)
        post.setRequestProperty("x-mac", Store.hmac(token, body))
        post.outputStream.use { it.write(body) }
        post.responseCode
      }
    }
  }

  private fun open(url: String) = (URL(url).openConnection() as HttpURLConnection).apply {
    connectTimeout = 1500
    readTimeout = 1500
  }

  override fun onDestroy() {
    worker.shutdown()
    super.onDestroy()
  }
}
