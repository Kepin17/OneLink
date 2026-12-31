package com.onelink

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator

/**
 * "Cari HP": bunyikan nada alarm dengan volume penuh selama 30 detik.
 * Memakai jalur suara alarm sehingga tetap terdengar walau HP dalam mode senyap atau getar
 * (kecuali mode Jangan Ganggu yang juga memblokir alarm).
 */
object Ringer {
  private const val DURATION_MS = 30_000L
  private val main = Handler(Looper.getMainLooper())
  private var player: MediaPlayer? = null
  private var savedVolume: Int? = null

  val ringing: Boolean get() = player != null

  fun start(context: Context) {
    val app = context.applicationContext
    main.post {
      // Langsung, bukan stop(): stop() menunda dirinya, sehingga dering yang baru dinyalakan ikut dimatikan
      halt(app)
      val audio = app.getSystemService(AudioManager::class.java)
      savedVolume = audio.getStreamVolume(AudioManager.STREAM_ALARM)
      runCatching { audio.setStreamVolume(AudioManager.STREAM_ALARM, audio.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0) }
      val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
        ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
      player = runCatching {
        MediaPlayer().apply {
          setAudioAttributes(AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
          setDataSource(app, uri)
          isLooping = true
          prepare()
          start()
        }
      }.getOrNull()
      app.getSystemService(Vibrator::class.java)?.vibrate(
        VibrationEffect.createWaveform(longArrayOf(0, 800, 400), 0),
        AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build())
      main.postDelayed({ stop(app) }, DURATION_MS)
    }
  }

  fun stop(context: Context) {
    val app = context.applicationContext
    main.post { halt(app) }
  }

  /** Hanya dari utas utama. */
  private fun halt(app: Context) {
      main.removeCallbacksAndMessages(null)
      player?.run { runCatching { stop() }; release() }
      player = null
      app.getSystemService(Vibrator::class.java)?.cancel()
      savedVolume?.let { v ->
        runCatching { app.getSystemService(AudioManager::class.java).setStreamVolume(AudioManager.STREAM_ALARM, v, 0) }
      }
      savedVolume = null
  }
}
