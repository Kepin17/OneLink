package com.onelink

import android.app.AlarmManager
import android.app.AppOpsManager
import android.app.PendingIntent
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Process
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Calendar

/**
 * Statistik pemakaian hari ini untuk kartu "Hari ini" di HP dan layar Statistik di laptop.
 * - Waktu layar dan pemakaian per app: dari UsageStatsManager (butuh izin khusus "Akses penggunaan").
 * - Baterai dan charger: Android tidak menyimpan riwayatnya untuk app, jadi dicatat sendiri
 *   (persen, mengisi atau tidak) tiap ~15 menit dan saat charger dicolok atau dicabut. Disimpan 7 hari.
 * Perhitungan ringkasan (lama mengisi, sesi, persen turun) ada di shared/usage.js, bukan di sini.
 */
object UsageLog {
  private const val FILE = "usage-log.txt"
  private const val KEEP_MS = 7L * 86_400_000
  private const val MIN_GAP_MS = 4 * 60_000L
  private const val TICK = "com.onelink.USAGE_TICK"
  private val lock = Any()

  /** Catat satu titik baterai. Dilewati jika baru dicatat < 4 menit lalu dan status charger sama. */
  fun sample(context: Context) {
    val bi = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED)) ?: return
    val scale = bi.getIntExtra(BatteryManager.EXTRA_SCALE, 100).coerceAtLeast(1)
    val level = bi.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) * 100 / scale
    if (level < 0) return
    val plugged = if (bi.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0) 1 else 0
    val now = System.currentTimeMillis()
    synchronized(lock) {
      val f = File(context.filesDir, FILE)
      val lines = if (f.exists()) f.readLines() else emptyList()
      val last = lines.lastOrNull()?.split(',')
      if (last != null && last.size == 3 && now - (last[0].toLongOrNull() ?: 0) < MIN_GAP_MS && last[2] == plugged.toString()) return
      val kept = lines.filter { (it.substringBefore(',').toLongOrNull() ?: 0) >= now - KEEP_MS }
      f.writeText((kept + "$now,$level,$plugged").joinToString("\n") + "\n")
    }
  }

  /** Jadwalkan pencatatan tiap ~15 menit (tanpa izin tambahan; Android boleh menggeser waktunya). */
  fun schedule(context: Context) {
    val alarm = context.getSystemService(AlarmManager::class.java) ?: return
    val pi = PendingIntent.getBroadcast(context, 7, Intent(context, UsageReceiver::class.java).setAction(TICK),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    alarm.setInexactRepeating(AlarmManager.RTC, System.currentTimeMillis() + 60_000, AlarmManager.INTERVAL_FIFTEEN_MINUTES, pi)
  }

  fun granted(context: Context): Boolean {
    val ops = context.getSystemService(AppOpsManager::class.java) ?: return false
    @Suppress("DEPRECATION")
    val mode = if (android.os.Build.VERSION.SDK_INT >= 29) ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
      else ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
    return mode == AppOpsManager.MODE_ALLOWED
  }

  private fun midnight(): Long = Calendar.getInstance().apply {
    set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
  }.timeInMillis

  /** Waktu layar menyala sejak tengah malam (ms), dari kejadian layar hidup dan mati. */
  private fun screenMs(usm: UsageStatsManager, start: Long, now: Long): Long {
    val events = usm.queryEvents(start, now)
    val e = UsageEvents.Event()
    var total = 0L
    var on = -1L
    var first = true
    while (events.hasNextEvent()) {
      events.getNextEvent(e)
      when (e.eventType) {
        UsageEvents.Event.SCREEN_INTERACTIVE -> { on = e.timeStamp; first = false }
        UsageEvents.Event.SCREEN_NON_INTERACTIVE -> {
          // Layar mati tanpa pernah tercatat hidup: sudah menyala sejak tengah malam
          if (on >= 0) total += e.timeStamp - on else if (first) total += e.timeStamp - start
          on = -1; first = false
        }
      }
    }
    if (on >= 0) total += now - on
    return total
  }

  /** Semua data hari ini sebagai JSON: izin, waktu layar, app terlama, dan titik baterai. */
  fun json(context: Context): String {
    sample(context)
    schedule(context)
    val now = System.currentTimeMillis()
    val start = midnight()
    val out = JSONObject().put("day", start).put("now", now)
    val ok = granted(context)
    out.put("granted", ok)
    if (ok) runCatching {
      val usm = context.getSystemService(UsageStatsManager::class.java)
      out.put("screenMs", screenMs(usm, start, now))
      val pm = context.packageManager
      val apps = JSONArray()
      usm.queryAndAggregateUsageStats(start, now).values
        .filter { it.totalTimeInForeground >= 30_000 && it.packageName != context.packageName }
        .sortedByDescending { it.totalTimeInForeground }.take(8)
        .forEach {
          val label = runCatching { pm.getApplicationLabel(pm.getApplicationInfo(it.packageName, 0)).toString() }.getOrDefault(it.packageName)
          apps.put(JSONObject().put("pkg", it.packageName).put("label", label).put("ms", it.totalTimeInForeground))
        }
      out.put("apps", apps)
    }
    val samples = JSONArray()
    synchronized(lock) {
      val f = File(context.filesDir, FILE)
      if (f.exists()) f.readLines().forEach { line ->
        val p = line.split(',')
        if (p.size == 3 && (p[0].toLongOrNull() ?: 0) >= start) samples.put(JSONArray().put(p[0].toLong()).put(p[1].toInt()).put(p[2].toInt()))
      }
    }
    return out.put("samples", samples).toString()
  }
}

/** Charger dicolok atau dicabut, dan detak tiap ~15 menit: catat titik baterai. */
class UsageReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val pending = goAsync()
    Thread { runCatching { UsageLog.sample(context); WatchHub.push(context) }; pending.finish() }.start()
  }
}
