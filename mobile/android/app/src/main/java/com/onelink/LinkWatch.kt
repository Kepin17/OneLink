package com.onelink

import android.content.Context
import android.os.SystemClock
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Status sambungan ke laptop untuk app HP, diperiksa di latar selama app dibuka.
 * Tersambung langsung tampil begitu satu pemeriksaan berhasil. Putus tampil setelah dua kegagalan berturut-turut
 * (yang kedua langsung diulang, jadi sekitar 1 sampai 3 detik), supaya satu jawaban lambat tidak membuat status berkedip.
 */
object LinkWatch {
  /** connected | offline | rejected | unpaired | paused | unknown */
  @Volatile var state = "unknown"
    private set
  @Volatile var checkedAt = 0L
    private set

  private const val INTERVAL_MS = 2000L
  private val running = AtomicBoolean(false)
  private val worker = Executors.newSingleThreadExecutor()
  @Volatile private var failures = 0

  /** Dipanggil saat app membaca status (tiap 0,7 detik). Memulai pemeriksaan jika yang terakhir sudah lama. */
  fun touch(context: Context) {
    if (SystemClock.elapsedRealtime() - checkedAt >= (if (BtLink.active) 10_000L else INTERVAL_MS)) checkAsync(context)
  }

  fun checkAsync(context: Context, then: ((String) -> Unit)? = null) {
    val app = context.applicationContext
    if (!running.compareAndSet(false, true)) { then?.let { cb -> worker.execute { cb(state) } }; return }
    worker.execute {
      try {
        check(app)
        // Gagal sekali: langsung pastikan sekali lagi sebelum menyatakan putus
        if (failures == 1) check(app)
      } finally {
        running.set(false)
      }
      then?.invoke(state)
      if (state == "connected") Update.background(app)
    }
  }

  private fun check(context: Context) {
    val result = DesktopLink.ping(context)
    checkedAt = SystemClock.elapsedRealtime()
    when (result) {
      DesktopLink.Result.SENT -> { failures = 0; state = "connected"; Cloud.kick(context) }
      DesktopLink.Result.NOT_PAIRED -> { failures = 0; state = if (Store.off) "paused" else "unpaired" }
      DesktopLink.Result.REJECTED -> { failures = 0; state = "rejected" }
      DesktopLink.Result.UNREACHABLE -> {
        failures++
        if (failures >= 2 || state == "unknown") state = "offline"
        if (state == "offline" && Direct.ready(context)) Cloud.kick(context) // unggahan lanjut langsung ke server
      }
    }
  }

  /** Setelah cocok atau dilupakan, status lama tidak berlaku lagi. */
  fun reset() {
    failures = 0
    state = "unknown"
    checkedAt = 0L
  }
}
