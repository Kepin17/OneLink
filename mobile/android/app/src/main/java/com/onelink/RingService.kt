package com.onelink

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import com.onelink.watch.Words.tr

/**
 * Cari HP dari jam. Android 17 membungkam suara dari app di latar, jadi deringnya berjalan di layanan latar depan.
 * Jika Android menolak layanan itu dimulai dari latar, dicoba lagi lewat alarm tepat waktu, yang diizinkan memulainya.
 */
class RingService : Service() {
  private val main = Handler(Looper.getMainLooper())
  private var endAt = 0L
  private val watch = object : Runnable {
    override fun run() {
      val left = endAt - SystemClock.elapsedRealtime()
      if (left > 0 && Ringer.ringing) main.postDelayed(this, 500) else stopSelf() // selesai, atau dihentikan di HP
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val manager = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26) manager.createNotificationChannel(NotificationChannel("ring", tr("Cari HP dari jam"), NotificationManager.IMPORTANCE_LOW))
    val stop = PendingIntent.getBroadcast(this, 0, Intent(this, RingReceiver::class.java).setAction(STOP), PendingIntent.FLAG_IMMUTABLE)
    @Suppress("DEPRECATION")
    val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, "ring") else Notification.Builder(this)
    val note = b.setSmallIcon(android.R.drawable.ic_lock_silent_mode_off).setContentTitle(tr("HP dicari dari jam")).setContentText(tr("Ketuk Hentikan jika sudah ketemu")).setLocalOnly(true)
      .addAction(Notification.Action.Builder(null as android.graphics.drawable.Icon?, tr("Hentikan"), stop).build()).build()
    if (Build.VERSION.SDK_INT >= 29) startForeground(4733, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK) else startForeground(4733, note)
    main.removeCallbacksAndMessages(null)
    Ringer.start(this)
    endAt = SystemClock.elapsedRealtime() + 30_000
    main.postDelayed({
      if (Ringer.ringing) WatchHub.send(this, "ring") { put("on", true); put("left", endAt - SystemClock.elapsedRealtime()) }
      else WatchHub.send(this, "ring") { put("on", false); put("why", "Nada alarm HP tidak bisa diputar") }
      watch.run()
    }, 700)
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    main.removeCallbacksAndMessages(null)
    Ringer.stop(this)
    WatchHub.send(this, "ring") { put("on", false) }
    super.onDestroy()
  }

  companion object {
    const val GO = "com.onelink.RING_GO"
    const val STOP = "com.onelink.RING_END"

    fun begin(context: Context) = Intent(context, RingService::class.java).let { if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(it) else context.startService(it) }

    fun start(context: Context) {
      if (runCatching { begin(context) }.isSuccess) return
      val alarm = context.getSystemService(AlarmManager::class.java)
      val go = PendingIntent.getBroadcast(context, 1, Intent(context, RingReceiver::class.java).setAction(GO), PendingIntent.FLAG_IMMUTABLE)
      if (runCatching { alarm.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + 100, go) }.isFailure)
        WatchHub.send(context, "ring") { put("on", false); put("why", "Android menolak. Buka Olyzano Link di HP sekali, lalu coba lagi") }
    }

    fun stop(context: Context) { context.stopService(Intent(context, RingService::class.java)) }
  }
}

class RingReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == RingService.STOP) RingService.stop(context)
    else if (runCatching { RingService.begin(context) }.isFailure) WatchHub.send(context, "ring") { put("on", false); put("why", "Android menolak. Buka Olyzano Link di HP sekali, lalu coba lagi") }
  }
}
