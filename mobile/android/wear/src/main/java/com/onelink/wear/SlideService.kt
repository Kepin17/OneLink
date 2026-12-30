package com.onelink.wear

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import com.onelink.watch.Words.tr

/**
 * Mode presentasi di jam. Layanan ini membuat gerakan tetap terbaca saat layar jam redup, selama paling lama tiga jam.
 * Hanya satu yang berjalan: gerakan ganti slide, atau laser. Saat laser menyala, putaran pergelangan tidak mengganti slide.
 */
class SlideService : Service(), SensorEventListener {
  private var thread: HandlerThread? = null
  private var lock: PowerManager.WakeLock? = null
  private lateinit var twist: Twist
  private lateinit var pointer: Pointer
  private var calibration: Calibration? = null
  private var sentAt = 0L
  private var reading: Sensor? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val manager = getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(NotificationChannel("slide", tr("Presentasi"), NotificationManager.IMPORTANCE_LOW))
    val note = Notification.Builder(this, "slide").setSmallIcon(R.drawable.ic_note).setContentTitle(tr("Presentasi berjalan")).setContentText(tr("Ketuk untuk membuka tombol slide"))
      .setOngoing(true).setCategory(Notification.CATEGORY_SERVICE).setLocalOnly(true)
      .setContentIntent(PendingIntent.getActivity(this, 1, Phone.open(this, "slides"), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)).build()
    if (Build.VERSION.SDK_INT >= 34) startForeground(41, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE) else startForeground(41, note)
    if (self !== this) {
      self = this
      if (startedAt == 0L) startedAt = SystemClock.elapsedRealtime()
      thread = HandlerThread("oneLink-gerak").also { it.start() }
      lock = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "onelink:slide").also { it.acquire(3 * 3_600_000L) }
      apply()
    }
    return START_NOT_STICKY
  }

  /** Pasang sensor yang dibutuhkan keadaan sekarang, dan lepas yang tidak. */
  private fun apply() {
    val sensors = getSystemService(SensorManager::class.java)
    val m = Memory(this)
    twist = Twist(m.twist); pointer = Pointer(m.rightWrist)
    calibration = if (calibrating) Calibration() else null
    val want = when {
      laser -> sensors.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR)
      gestures || calibrating -> sensors.getDefaultSensor(Sensor.TYPE_GYROSCOPE)
      else -> null
    }
    missing = want == null && (laser || gestures || calibrating)
    if (want === reading) return
    sensors.unregisterListener(this)
    reading = want
    want?.let { sensors.registerListener(this, it, 20_000, Handler(thread!!.looper)) }
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

  override fun onSensorChanged(e: SensorEvent) {
    val at = e.timestamp / 1_000_000
    if (e.sensor.type == Sensor.TYPE_GAME_ROTATION_VECTOR) {
      if (!laser) return
      if (recenter) { recenter = false; pointer.center() }
      val (x, y) = pointer.feed(e.values[0], e.values[1], e.values[2], e.values[3])
      if (at - sentAt < 45) return // sekitar 20 kali per detik. Tetap dikirim saat tangan diam, karena laptop menyembunyikan titik setelah 3 detik
      sentAt = at
      Phone.laser(this, x, y)
      return
    }
    calibration?.let { c ->
      if (!c.feed(at, e.values[0], e.values[1], e.values[2])) return
      learned = c.count
      Buzz.next(this)
      if (c.done) { val m = Memory(this); m.twist = c.result(m.twist.level); m.calibrated = true; calibrating = false; refresh() }
      return Phone.changed()
    }
    if (gestures && !laser) twist.feed(at, e.values[0], e.values[1], e.values[2])?.let { slide(this, it == Twist.Move.NEXT, byHand = true) }
  }

  override fun onDestroy() {
    getSystemService(SensorManager::class.java).unregisterListener(this)
    thread?.quitSafely()
    lock?.takeIf { it.isHeld }?.release()
    if (self === this) { self = null; startedAt = 0; laser = false; calibrating = false }
    super.onDestroy()
  }

  companion object {
    @Volatile private var self: SlideService? = null
    /** Kapan presentasi dimulai (elapsedRealtime), untuk waktu di layar. */
    @Volatile var startedAt = 0L; private set
    @Volatile var gestures = true; private set
    @Volatile var laser = false; private set
    @Volatile var calibrating = false; private set
    @Volatile var learned = 0; private set
    @Volatile var missing = false; private set
    @Volatile private var recenter = false
    /** Slide yang baru diganti dengan gerakan, untuk ditampilkan sebentar. */
    @Volatile var flash: Boolean? = null; private set
    @Volatile var flashUntil = 0L; private set
    @Volatile private var asked: Boolean? = null

    fun start(context: Context) { context.startForegroundService(Intent(context, SlideService::class.java)) }
    fun stop(context: Context) { if (laser) laser(context, false); context.stopService(Intent(context, SlideService::class.java)) }
    private fun refresh() { self?.apply(); Phone.changed() }

    fun gestures(on: Boolean) { gestures = on; refresh() }
    fun laser(context: Context, on: Boolean) {
      laser = on; recenter = on
      if (!on) Phone.send(context, Phone.say("laser-off"), quiet = true)
      refresh()
    }
    /** Kepekaan baru dipakai langsung, tanpa memulai ulang. */
    fun reload() = refresh()
    fun center() { recenter = true }
    fun calibrate(on: Boolean) { learned = 0; calibrating = on; refresh() }

    fun slide(context: Context, next: Boolean, byHand: Boolean = false) {
      asked = next
      if (byHand) { flash = next; flashUntil = SystemClock.elapsedRealtime() + 1100 }
      Phone.send(context, Phone.say("slide").put("next", next)) { ok -> if (!ok) Buzz.wrong(context) }
    }

    /** Jam baru bergetar setelah laptop benar benar menerima, jadi getaran berarti slide sudah berganti. */
    fun answered(context: Context, ok: Boolean) {
      val next = asked ?: return
      asked = null
      if (!ok) { flash = null; Buzz.wrong(context) } else if (next) Buzz.next(context) else Buzz.previous(context)
    }
  }
}
