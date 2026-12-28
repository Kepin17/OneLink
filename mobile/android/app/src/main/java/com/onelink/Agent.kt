package com.onelink

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import org.json.JSONObject
import java.util.UUID

/**
 * Agent OneDesk di laptop: notifikasi saat ia menunggu jawaban atau selesai, dan jawabannya dari HP (POST /agent).
 * Yang boleh dijawab diputuskan laptop (agen_hp.py di OneDesk). Kata sandi tidak pernah lewat sini.
 */
object Agent {
  private const val CHANNEL = "agent"
  private const val NOTE_ID = 4711
  private val TITLES = mapOf(
    "command" to "Agent ingin menjalankan perintah", "change" to "Agent ingin mengubah berkas", "question" to "Agent punya pertanyaan",
    "plan" to "Rencana Agent siap ditinjau", "sudo" to "Agent butuh kata sandi di laptop", "skill" to "Agent ingin memasang skill", "remember" to "Agent mengusulkan catatan proyek",
    "ok" to "Agent selesai", "bad" to "Agent berhenti karena masalah",
  )

  /** Satu permintaan ke laptop. Hasil: jawabannya, atau {problem} berisi kalimat untuk ditampilkan. */
  fun ask(context: Context, request: JSONObject): JSONObject {
    request.put("at", System.currentTimeMillis()).put("nonce", UUID.randomUUID().toString())
    val r = DesktopLink.ask(context, "/agent", request.toString().toByteArray(), "agent:")
    val reply = r.bytes?.takeIf { r.result == DesktopLink.Result.SENT }?.let { runCatching { JSONObject(String(it)) }.getOrNull() }
    return reply ?: JSONObject().put("problem", r.why ?: Laptop.explain(r.result))
  }

  /** Kabar dari laptop: {kind: ask|done|gone, id, chat, title, what, text, easy}. */
  fun receive(context: Context, news: JSONObject) {
    val manager = context.getSystemService(NotificationManager::class.java)
    val id = news.optString("id")
    if (news.optString("kind").startsWith("video")) return Continue.receive(context, news)
    if (news.optString("kind") == "gone") return manager.cancel(id, NOTE_ID)
    if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
    if (Build.VERSION.SDK_INT >= 26) manager.createNotificationChannel(NotificationChannel(CHANNEL, "Agent di laptop", NotificationManager.IMPORTANCE_HIGH))
    val chat = news.optString("chat")
    val open = PendingIntent.getActivity(context, 0,
      Intent(context, MainActivity::class.java).setData(Uri.parse("agent:$chat")).putExtra("open", "agent:$chat").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val name = news.optString("title").ifBlank { "Obrolan baru" }
    val text = news.optString("text")
    @Suppress("DEPRECATION")
    val note = (if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, CHANNEL) else Notification.Builder(context))
      .setSmallIcon(android.R.drawable.stat_notify_chat)
      .setContentTitle(TITLES[news.optString("what")] ?: "Agent menunggu jawabanmu")
      .setContentText(text.ifBlank { name })
      .setStyle(Notification.BigTextStyle().bigText(if (text.isBlank()) name else "$text\n$name"))
      .setContentIntent(open)
      .setOnlyAlertOnce(true)
      .setAutoCancel(true)
    // Izinkan dari layar terkunci harus membuka HP dulu. Android sebelum 12 tidak bisa memintanya, jadi di sana hanya ada Tolak.
    if (news.optBoolean("easy")) {
      if (Build.VERSION.SDK_INT >= 31) note.addAction(action(context, chat, id, "allow", "Izinkan").setAuthenticationRequired(true).build())
      note.addAction(action(context, chat, id, "deny", "Tolak").build())
    }
    manager.notify(id, NOTE_ID, note.build())
  }

  private fun action(context: Context, chat: String, id: String, what: String, title: String): Notification.Action.Builder {
    val intent = Intent(context, AgentReceiver::class.java).setData(Uri.parse("agent:$id/$what")).putExtra("chat", chat).putExtra("id", id).putExtra("what", what)
    return Notification.Action.Builder(null as Icon?, title, PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
  }

  fun close(context: Context, id: String) = context.getSystemService(NotificationManager::class.java).cancel(id, NOTE_ID)
}

/** Tombol Izinkan dan Tolak di notifikasi. Notifikasinya tetap ada jika laptop tidak menerimanya. */
class AgentReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val app = context.applicationContext
    val id = intent.getStringExtra("id") ?: return
    val pending = goAsync()
    Thread {
      runCatching {
        val r = Agent.ask(app, JSONObject().put("do", "answer").put("chat", intent.getStringExtra("chat")).put("id", id).put("what", intent.getStringExtra("what")))
        if (r.has("problem")) Laptop.toast(app, r.getString("problem")) else Agent.close(app, id)
      }
      pending.finish()
    }.start()
  }
}
