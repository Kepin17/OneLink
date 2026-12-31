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
 * Hanya satu yang berjalan: gerakan ganti slide, atau laser. Saat laser menyala, gerakan tangan tidak mengganti slide.
 */
class SlideService : Service(), SensorEventListener {
  private var thread: HandlerThread? = null
  private var lock: PowerManager.WakeLock? = null
  private lateinit var wave: Wave
  private lateinit var pointer: Pointer
  private val peaks = ArrayList<Float>() // kekuatan tiap gerakan saat kalibrasi
  private var sentAt = 0L
  private var corner = 0.0 to 0.0
  private val told = HashMap<String, String>()
  private fun tell(source: String, why: String) { if (why.isNotEmpty() && told.put(source, why) != why) android.util.Log.i("oneLinkGerak", "$source: $why") }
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
    wave = if (calibrating) Wave(1, Wave.LEARN) else Wave(m.level, m.lift); pointer = Pointer(m.rightWrist)
    peaks.clear()
    m.screen?.let { (w, h) -> pointer.size(w, h) }
    val want = when {
      laser -> sensors.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR)
      gestures || calibrating -> sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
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
      val (x, y) = pointer.feed(e.values[0], e.values[1], e.values[2], e.values[3], at)
      if (aiming > 0) return // titik belum dikirim selama pojok layar ditandai
      if (at - sentAt < 45) return // sekitar 20 kali per detik. Tetap dikirim saat tangan diam, karena laptop menyembunyikan titik setelah 3 detik
      sentAt = at
      Phone.laser(this, x, y)
      return
    }
    if (laser || (!gestures && !calibrating)) return
    val (x, y, z) = e.values
    val done = wave.feed(at, x, y, z)
    tell("naikturun", wave.why)
    if (!calibrating) { if (done) slide(this, true); return } // satu gerakan untuk maju; mundur lewat tombol
    learnLift = wave.lift; learnSwings = wave.swings.coerceAtMost(4); learnHint = wave.hint
    if (done) learn()
  }

  /** Tiga gerakan yang benar mengajari seberapa kuat gerakan pemakainya. */
  private fun learn() {
    peaks.add(wave.lastPeak)
    learned = peaks.size
    Buzz.next(this)
    if (peaks.size >= NEEDED) {
      val m = Memory(this); m.lift = (peaks.sorted()[peaks.size / 2] * 0.45f).coerceIn(1.5f, 4.5f); m.calibrated = true
      calibrating = false; refresh()
    }
    Phone.changed()
  }

  /** Ketukan saat kalibrasi laser: tandai pojok kiri atas, lalu kanan bawah. */
  private fun markCorner() {
    if (aiming == 1) { corner = pointer.mark(); aiming = 2; aimNote = ""; Buzz.next(this) }
    else if (aiming == 2) {
      val end = pointer.mark()
      // Selisih kedua arah dalam derajat: positif berarti pojok pertama memang di kiri dan di atas
      val across = Math.toDegrees(Math.IEEEremainder(corner.first - end.first, 2 * Math.PI))
      val down = Math.toDegrees(corner.second - end.second)
      val ok = pointer.fit(corner, end)
      android.util.Log.i("oneLinkGerak", "pojok: lebar %.1f tinggi %.1f derajat, %s".format(java.util.Locale.ROOT, across, down, if (ok) "diterima" else "ditolak"))
      if (ok) { Memory(this).screen = pointer.width to pointer.height; Memory(this).rightWrist = pointer.rightWrist; aiming = 0; aimNote = ""; Buzz.next(this) }
      else {
        aiming = 1; Buzz.wrong(this)
        aimNote = if (across <= -5) "Pojoknya terbalik, ulangi" else "Titiknya terlalu dekat, ulangi"
      }
    }
    Phone.changed()
  }

  override fun onDestroy() {
    getSystemService(SensorManager::class.java).unregisterListener(this)
    thread?.quitSafely()
    lock?.takeIf { it.isHeld }?.release()
    if (self === this) { self = null; startedAt = 0; laser = false; calibrating = false }
    super.onDestroy()
  }

  companion object {
    const val NEEDED = 3
    @Volatile private var self: SlideService? = null
    /** Kapan presentasi dimulai (elapsedRealtime), untuk waktu di layar. */
    @Volatile var startedAt = 0L; private set
    @Volatile var gestures = true; private set
    @Volatile var laser = false; private set
    @Volatile var calibrating = false; private set
    @Volatile var learned = 0; private set
    /** Gerakan tangan saat kalibrasi, untuk animasi yang mengikutinya. */
    @Volatile var learnLift = 0f; private set
    @Volatile var learnSwings = 0; private set
    @Volatile var learnHint = ""; private set
    @Volatile var missing = false; private set
    @Volatile private var recenter = false
    /** Kalibrasi laser: 0 tidak sedang, 1 menunggu pojok kiri atas, 2 menunggu pojok kanan bawah. */
    @Volatile var aiming = 0; private set
    /** Kenapa kalibrasi terakhir ditolak; kosong jika tidak. */
    @Volatile var aimNote = ""; private set
    fun mark() { self?.markCorner() }
    fun aim(on: Boolean) { aiming = if (on) 1 else 0; aimNote = ""; Phone.changed() }
    const val FLIP_MS = 700L
    /** Slide yang baru diganti, untuk animasi balik halaman sebentar. */
    @Volatile var flash: Boolean? = null; private set
    @Volatile var flashUntil = 0L; private set
    @Volatile private var asked: Boolean? = null

    fun start(context: Context) { context.startForegroundService(Intent(context, SlideService::class.java)) }
    fun stop(context: Context) { if (laser) laser(context, false); context.stopService(Intent(context, SlideService::class.java)) }
    private fun refresh() { self?.apply(); Phone.changed() }

    fun gestures(on: Boolean) { gestures = on; refresh() }
    fun laser(context: Context, on: Boolean) {
      laser = on; recenter = on
      aiming = if (on && Memory(context).screen == null) 1 else 0
      if (!on) Phone.send(context, Phone.say("laser-off"), quiet = true)
      refresh()
    }
    /** Kepekaan baru dipakai langsung, tanpa memulai ulang. */
    fun reload() = refresh()
    fun center() { recenter = true }
    fun calibrate(on: Boolean) { learned = 0; learnLift = 0f; learnSwings = 0; learnHint = ""; calibrating = on; refresh() }

    fun slide(context: Context, next: Boolean) {
      asked = next
      flash = next; flashUntil = SystemClock.elapsedRealtime() + FLIP_MS
      Phone.changed()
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
