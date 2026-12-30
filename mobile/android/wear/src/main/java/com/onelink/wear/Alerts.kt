package com.onelink.wear

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import com.onelink.watch.AgentBox
import com.onelink.watch.Away
import com.onelink.watch.Words.tr
import org.json.JSONObject

/** Getaran jam. Tiap arti punya pola sendiri, supaya terasa tanpa melihat layar. */
object Buzz {
  fun next(c: Context) = play(c, VibrationEffect.createPredefined(VibrationEffect.EFFECT_HEAVY_CLICK))
  fun previous(c: Context) = play(c, VibrationEffect.createPredefined(VibrationEffect.EFFECT_DOUBLE_CLICK))
  fun tick(c: Context) = play(c, VibrationEffect.createPredefined(VibrationEffect.EFFECT_TICK))
  fun wrong(c: Context) = play(c, VibrationEffect.createWaveform(longArrayOf(0, 60, 60, 60, 60, 60), -1))
  private fun play(c: Context, e: VibrationEffect) { c.getSystemService(Vibrator::class.java)?.takeIf { it.hasVibrator() }?.vibrate(e) }
}

/** Kamera: getar pelan tiap detik hitungan, getar tegas saat foto jadi atau rekaman mulai dan selesai. */
object CameraBuzz {
  private var count = 0
  private var shots = 0
  private var recording = false
  fun on(context: Context, j: JSONObject) {
    val c = j.optInt("count"); val s = j.optInt("shots"); val r = j.optBoolean("recording")
    if (c in 1 until count || (c > 0 && count == 0)) Buzz.tick(context)
    if (s > shots || r != recording) Buzz.next(context)
    count = c; shots = s; recording = r
  }
}

private fun channel(context: Context, id: String, name: String, importance: Int) =
  context.getSystemService(NotificationManager::class.java).also { it.createNotificationChannel(NotificationChannel(id, tr(name), importance).apply { enableVibration(true) }) }

private fun broadcast(context: Context, action: String, id: String = "") = PendingIntent.getBroadcast(context, 0,
  Intent(context, WatchReceiver::class.java).setAction(action).setData(Uri.parse("onelink-jam:$id")), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

private fun screen(context: Context, name: String, id: String? = null) =
  PendingIntent.getActivity(context, 0, Phone.open(context, name, id), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

/**
 * Permintaan Agent di jam. Notifikasinya hanya membuka layar permintaan; Izinkan ditekan di sana, setelah isinya terbaca
 * dan jam dipastikan dipakai dan tidak terkunci. Hilang begitu dijawab di perangkat mana pun.
 */
object AgentNote {
  private const val ID = 31
  private val TITLES = mapOf("command" to "Agent ingin menjalankan perintah", "change" to "Agent ingin mengubah berkas", "question" to "Agent punya pertanyaan",
    "plan" to "Rencana Agent siap ditinjau", "sudo" to "Agent butuh kata sandi di laptop", "skill" to "Agent ingin memasang skill", "remember" to "Agent mengusulkan catatan proyek")
  fun title(what: String) = TITLES[what] ?: "Agent menunggu jawabanmu"

  fun asked(context: Context, ask: AgentBox.Ask) { if (Phone.agent.add(ask)) show(context, ask) }

  fun show(context: Context, ask: AgentBox.Ask) {
    channel(context, "agent", "Agent di laptop", NotificationManager.IMPORTANCE_HIGH).notify(ask.id, ID, Notification.Builder(context, "agent")
      .setSmallIcon(R.drawable.ic_note).setContentTitle(tr(title(ask.what))).setContentText(ask.text.ifBlank { ask.title })
      .setContentIntent(screen(context, "agent", ask.id)).setCategory(Notification.CATEGORY_REMINDER).setLocalOnly(true).setAutoCancel(false).setOnlyAlertOnce(true).build())
  }

  fun close(context: Context, id: String) = context.getSystemService(NotificationManager::class.java).cancel(id, ID)

  /** Tutup semua notifikasi Agent kecuali yang masih terbuka. Membaca dari sistem, jadi benar juga setelah app dimatikan. */
  fun keep(context: Context, open: List<String>) = context.getSystemService(NotificationManager::class.java)
    .run { activeNotifications.filter { it.id == ID && it.tag !in open }.forEach { cancel(it.tag, ID) } }
}

/** HP hilang dari jangkauan: tunggu sebentar, periksa lagi, lalu getarkan jam kecuali ada alasan untuk diam (lihat Away). */
object AwayAlarm {
  const val CHECK = "com.onelink.wear.AWAY_CHECK"
  const val HOUR = "com.onelink.wear.AWAY_HOUR"
  private const val ID = 32

  fun start(context: Context) = context.getSystemService(AlarmManager::class.java)
    .setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + Away.WAIT_MS, broadcast(context, CHECK))

  fun cancel(context: Context) {
    context.getSystemService(AlarmManager::class.java).cancel(broadcast(context, CHECK))
    context.getSystemService(NotificationManager::class.java).cancel(ID)
  }

  /** Di thread latar. */
  fun check(context: Context) {
    val m = Memory(context)
    if (m.token == null || m.paused || m.lostAt == 0L) return
    if (Phone.nearNow(context)) return Phone.nearby(context, true)
    if (Away.quiet(m.awayOn, System.currentTimeMillis(), m.awayUntil, m.nearLaptop, m.last) != null) return
    channel(context, "away", "HP tertinggal", NotificationManager.IMPORTANCE_HIGH).notify(ID, Notification.Builder(context, "away")
      .setSmallIcon(R.drawable.ic_note).setContentTitle(tr("HP tertinggal?")).setContentText(tr("Sambungan ke %s terputus", m.phoneName))
      .setContentIntent(screen(context, "away")).setCategory(Notification.CATEGORY_ALARM).setLocalOnly(true).setAutoCancel(true)
      .addAction(Notification.Action.Builder(null as Icon?, tr("Diamkan 1 jam"), broadcast(context, HOUR)).build()).build())
  }

  fun hush(context: Context, until: Long) { Memory(context).awayUntil = until; context.getSystemService(NotificationManager::class.java).cancel(ID) }
}

class WatchReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val app = context.applicationContext
    when (intent.action) {
      AwayAlarm.HOUR -> AwayAlarm.hush(app, System.currentTimeMillis() + 3_600_000)
      AwayAlarm.CHECK -> goAsync().let { pending -> Thread { runCatching { AwayAlarm.check(app) }; pending.finish() }.start() }
    }
  }
}
