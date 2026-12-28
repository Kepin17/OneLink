package com.onelink

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * Meneruskan notifikasi ke desktop (lihat DesktopLink) dan menyimpan aksi "Balas"
 * di memori supaya desktop bisa membalas lewat PairReceiver (REPLY).
 */
class NotifyService : NotificationListenerService() {
  private val worker = Executors.newSingleThreadExecutor()

  override fun onNotificationPosted(sbn: StatusBarNotification) = forward(sbn, removed = false)
  override fun onNotificationRemoved(sbn: StatusBarNotification) = forward(sbn, removed = true)

  // Layanan ini selalu hidup selama izin notifikasi diberikan, jadi juga menjadi rumah pemantau screenshot
  override fun onListenerConnected() {
    super.onListenerConnected()
    ShotWatch.sync(this)
    Cloud.sync(this)
  }

  override fun onListenerDisconnected() {
    replies.clear()
    super.onListenerDisconnected()
  }

  private fun forward(sbn: StatusBarNotification, removed: Boolean) {
    // Notifikasi berjalan dilewati, kecuali panggilan masuk (desktop memastikan HP berdering lewat adb)
    val isCall = sbn.notification.category == Notification.CATEGORY_CALL
    if (sbn.packageName == packageName || (sbn.isOngoing && !isCall)) return
    // Kartu pemutar (YouTube, musik) dikirim ulang tiap jeda, iklan dan ganti video; pemutar sudah punya jalurnya sendiri
    if (sbn.notification.extras.containsKey(Notification.EXTRA_MEDIA_SESSION) ||
      sbn.notification.category == Notification.CATEGORY_TRANSPORT) return
    // Ringkasan grup (mis. "2 pesan baru" dari WhatsApp) menggandakan pesan yang sudah dikirim terpisah
    if ((sbn.notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return
    if (removed) replies.remove(sbn.key)
    val action = if (removed || isCall) null else replyAction(sbn.notification)
    if (action != null) replies[sbn.key] = action else replies.remove(sbn.key)
    if (Store(this).token == null) return

    val extras = sbn.notification.extras
    val appName = runCatching {
      packageManager.getApplicationLabel(packageManager.getApplicationInfo(sbn.packageName, 0)).toString()
    }.getOrDefault(sbn.packageName)
    val body = JSONObject()
      .put("key", sbn.key)
      .put("app", appName)
      .put("pkg", sbn.packageName)
      .put("title", extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: "")
      .put("text", extras.getCharSequence(Notification.EXTRA_TEXT)?.toString() ?: "")
      .put("removed", removed)
      .put("canReply", action != null)
      .put("call", isCall)
      .toString().toByteArray()

    // Desktop tidak tersambung: abaikan diam diam
    worker.execute { DesktopLink.post(this, "/notify", body); Cloud.kick(this) }
  }

  override fun onDestroy() {
    worker.shutdown()
    replies.clear()
    super.onDestroy()
  }

  companion object {
    /** key notifikasi -> aksi balas. Hanya di memori, hilang saat service berhenti. */
    val replies = ConcurrentHashMap<String, Notification.Action>()

    /** Aksi yang menerima teks bebas, seperti tombol Balas di WhatsApp atau Telegram. */
    fun replyAction(n: Notification): Notification.Action? =
      n.actions?.firstOrNull { a -> a.remoteInputs?.any { it.allowFreeFormInput } == true }
  }
}
