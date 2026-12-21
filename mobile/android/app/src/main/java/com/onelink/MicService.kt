package com.onelink

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.NoiseSuppressor
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper

/**
 * HP sebagai mikrofon laptop: suara direkam (PCM 16-bit, 48 kHz, mono, potongan 20 md) dan dialirkan ("mic").
 * Laptop membuat mikrofon virtual dari aliran ini (Linux: oneLink-Mikrofon-HP; Windows: lewat VB-Cable).
 * Harus dimulai dari app yang sedang terbuka (aturan Android untuk mikrofon di latar), lalu tetap berjalan
 * dengan notifikasi selama dipakai. Sumber VOICE_COMMUNICATION memakai peredam derau HP jika ada. Peredam gema sengaja
 * tidak dipakai: HP tidak memutar suara laptop, jadi ia tidak punya acuan gema dan hanya mengecilkan suara.
 * Volume otomatis dan pembersih dengung dikerjakan laptop (micdsp.js).
 */
class MicService : Service() {
  @Volatile private var active = false

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val note = LanService.notification(this, "Mikrofon HP dipakai laptop")
    if (Build.VERSION.SDK_INT >= 30) startForeground(4720, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
    else startForeground(4720, note)
    if (!active) {
      active = true
      running = true
      error = null
      Thread(::record, "oneLink-mic").start()
    }
    return START_NOT_STICKY
  }

  @Suppress("MissingPermission") // izin RECORD_AUDIO diperiksa sebelum layanan dimulai (OneLinkModule.micStart)
  private fun record() {
    var stream: LinkStream? = null
    var rec: AudioRecord? = null
    try {
      LinkStream.check(this, "mic")?.let { error = it; return }
      stream = LinkStream.open(this, "mic") ?: run { error = "Laptop tidak terjangkau."; return }
      val min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
      rec = AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, RATE, AudioFormat.CHANNEL_IN_MONO,
        AudioFormat.ENCODING_PCM_16BIT, maxOf(min, CHUNK * 4))
      if (rec.state != AudioRecord.STATE_INITIALIZED) { error = "Mikrofon HP sedang dipakai app lain."; return }
      if (NoiseSuppressor.isAvailable()) runCatching { NoiseSuppressor.create(rec.audioSessionId)?.enabled = true }
      rec.startRecording()
      val buf = ByteArray(CHUNK)
      val silence = ByteArray(CHUNK)
      while (active) {
        val n = rec.read(buf, 0, buf.size)
        if (n <= 0) continue
        stream.write(if (muted) silence.copyOf(n) else buf.copyOf(n))
      }
    } catch (_: Exception) {
      if (active) error = "Sambungan ke laptop putus."
    } finally {
      runCatching { rec?.stop() }
      runCatching { rec?.release() }
      stream?.close()
      Handler(Looper.getMainLooper()).post { stopSelf() }
    }
  }

  override fun onDestroy() {
    active = false
    running = false
    muted = false
    super.onDestroy()
  }

  companion object {
    const val RATE = 48_000
    const val CHUNK = RATE / 50 * 2 // 20 md, 16-bit mono
    @Volatile var running = false
    @Volatile var muted = false
    @Volatile var error: String? = null

    fun start(context: Context) {
      val intent = Intent(context, MicService::class.java)
      if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
    }

    fun stop(context: Context) = context.stopService(Intent(context, MicService::class.java))
  }
}
