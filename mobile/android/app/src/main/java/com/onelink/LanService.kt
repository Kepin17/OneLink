package com.onelink

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.BatteryManager
import android.os.Build
import android.os.IBinder
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * Mode Tanpa debug: layanan latar yang menunggu perintah dari laptop lewat WiFi (GET /lan/poll),
 * menjalankannya (Commands.kt, mirroring, sentuhan), lalu mengirim jawaban. Juga mengabari baterai tiap menit.
 * Notifikasi tetap tampil selama berjalan, karena Android mewajibkannya untuk layanan latar.
 */
class LanService : Service() {
  @Volatile private var running = false
  private val workers = Executors.newFixedThreadPool(3)

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val store = Store(this)
    if (store.mode != "lan" || !store.hasToken) { stopSelf(); return START_NOT_STICKY }
    val notification = notification(this, if (store.paused) "Sambungan ke ${store.lanName ?: "laptop"} diputuskan" else "Tersambung ke ${store.lanName ?: "laptop"} lewat WiFi (tanpa debug)")
    if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
    else startForeground(NOTE_ID, notification)
    Cloud.sync(this) // foto kamera dan unggahan OneDesk Cloud yang menunggu
    ShotWatch.sync(this) // screenshot otomatis ikut hidup selama layanan ini berjalan
    if (!running) {
      running = true
      Thread(::loop, "oneLink-lan").start()
    }
    return START_STICKY
  }

  override fun onDestroy() {
    running = false
    workers.shutdownNow()
    super.onDestroy()
  }

  private fun loop() {
    var failures = 0
    var lastState = 0L
    var lastSeek = 0L
    while (running) {
      val store = Store(this)
      if (store.mode != "lan" || !store.hasToken) break
      // Diputuskan: diam, tetapi layanan tetap ada, karena Android bisa menolak memulainya lagi dari latar saat jam menekan Sambungkan
      if (store.paused) { failures = 0; lastState = 0; Thread.sleep(2000); continue }
      if (System.currentTimeMillis() - lastState > 60_000) {
        workers.execute { pushState(this) }
        Cloud.kick(this) // lanjutkan unggahan yang menunggu
        workers.execute { Update.check(this) } // versi baru di laptop (dibatasi jeda di dalamnya)
        lastState = System.currentTimeMillis()
      }
      val items = LanLink.poll(this)
      if (items == null) {
        failures++
        // Laptop mati atau alamatnya berubah: cari lagi di WiFi tiap beberapa kali gagal
        if (failures % 4 == 0) LanLink.discover().firstOrNull { it.name == store.lanName }?.let { store.moveLan(it.host, it.port) }
        Thread.sleep(minOf(15_000L, 2_000L * failures))
        continue
      }
      failures = 0
      // Lewat Bluetooth: bisa jadi alamat laptop di WiFi sudah berganti. Poll tetap berhasil, jadi pencarian di atas
      // tidak pernah jalan, dan tanpa ini HP terus memakai Bluetooth.
      if (BtLink.active && System.currentTimeMillis() - lastSeek > 60_000) {
        lastSeek = System.currentTimeMillis()
        workers.execute {
          LanLink.discover().firstOrNull { it.name == store.lanName }?.let { store.moveLan(it.host, it.port) }
        }
      }
      for (i in 0 until items.length()) {
        val cmd = items.getJSONObject(i)
        workers.execute { handle(cmd) }
      }
    }
    stopSelf()
  }

  private fun handle(cmd: JSONObject) {
    val action = cmd.optString("action")
    val extras = cmd.optJSONObject("extras") ?: JSONObject()
    val result = runCatching {
      when (action) {
        // Khusus jalur WiFi: mirroring dan sentuhan dari laptop
        "MIRROR_START" -> ScreenCast.ask(this, extras.optString("name", "laptop"))
        "MIRROR_STOP" -> { ScreenCast.stop(this); "ok" }
        "TOUCH" -> TouchService.perform(extras)
        "FILE_FETCH" -> IncomingFiles.fetchLan(this, extras.optString("id"), extras.optString("name"))
        else -> {
          val intent = Intent("com.onelink.$action")
          extras.keys().forEach { k -> intent.putExtra(k, extras.optString(k)) }
          Commands.run(this, intent)
        }
      }
    }.getOrDefault("failed")
    val cid = cmd.optString("cid")
    if (cid.isNotEmpty()) {
      LanLink.send(this, "/lan/result", JSONObject().put("cid", cid).put("data", result).toString().toByteArray())
    }
  }

  companion object {
    private const val CHANNEL = "link"
    private const val NOTE_ID = 4703

    /** Nyalakan layanan jika mode Tanpa debug dan HP sudah dicocokkan. Aman dipanggil berkali-kali. */
    fun ensure(context: Context) {
      val store = Store(context)
      if (store.mode != "lan" || !store.hasToken) return
      runCatching {
        val intent = Intent(context, LanService::class.java)
        if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
      }
    }

    fun stop(context: Context) {
      context.stopService(Intent(context, LanService::class.java))
    }

    fun pushState(context: Context) {
      val battery = context.getSystemService(BatteryManager::class.java)
      val state = JSONObject()
        .put("battery", battery?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1)
        .put("charging", battery?.isCharging == true)
        .put("sdk", Build.VERSION.SDK_INT)
      LanLink.send(context, "/lan/state", state.toString().toByteArray())
    }

    fun notification(context: Context, text: String): Notification {
      val manager = context.getSystemService(NotificationManager::class.java)
      manager.createNotificationChannel(NotificationChannel(CHANNEL, "Sambungan ke laptop", NotificationManager.IMPORTANCE_MIN))
      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: Intent()
      val open = PendingIntent.getActivity(context, 0, launch, PendingIntent.FLAG_IMMUTABLE)
      return Notification.Builder(context, CHANNEL)
        .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
        .setContentTitle("Olyzano Link")
        .setContentText(text)
        .setContentIntent(open)
        .setOngoing(true)
        .build()
    }
  }
}
