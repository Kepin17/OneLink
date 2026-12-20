package com.onelink

import android.content.ComponentName
import android.content.Context
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.SystemClock

/**
 * Kontrol pemutar lewat MediaSession app yang sedang memutar, memakai akses notifikasi oneLink.
 * Lebih tepat daripada tombol media dari adb: tombol itu dikirim Android ke sesi "terakhir",
 * yang bisa saja app lain, sehingga di sebagian HP pause atau next tidak berpengaruh.
 */
object Media {
  /** Hasil: "ok", "nosession" (tidak ada pemutar), "noaccess" (akses notifikasi mati) atau "unknown" (perintah salah). */
  fun control(context: Context, pkg: String, command: String): String {
    val manager = context.getSystemService(MediaSessionManager::class.java)
    val sessions: List<MediaController> = try {
      manager.getActiveSessions(ComponentName(context, NotifyService::class.java))
    } catch (e: SecurityException) {
      return "noaccess"
    }
    // Utamakan app yang tampil di desktop, lalu yang sedang memutar, lalu sesi teratas
    val controller = sessions.firstOrNull { it.packageName == pkg }
      ?: sessions.firstOrNull { it.playbackState?.state == PlaybackState.STATE_PLAYING }
      ?: sessions.firstOrNull()
      ?: return "nosession"
    val controls = controller.transportControls
    when (command) {
      "play-pause" ->
        if (controller.playbackState?.state == PlaybackState.STATE_PLAYING) controls.pause() else controls.play()
      "next" -> controls.skipToNext()
      "previous" -> controls.skipToPrevious()
      else -> return "unknown"
    }
    return "ok"
  }

  private val VIDEO_APPS = setOf("com.google.android.youtube", "app.revanced.android.youtube", "com.google.android.apps.youtube.music")

  /** Posisi video YouTube yang sedang dibuka (detik), atau 0. Dipakai "Buka di laptop" supaya lanjut dari detik yang sama. */
  fun videoPosition(context: Context): Long {
    val manager = context.getSystemService(MediaSessionManager::class.java)
    val sessions = try {
      manager.getActiveSessions(ComponentName(context, NotifyService::class.java))
    } catch (e: SecurityException) {
      return 0
    }
    val state = sessions.firstOrNull { it.packageName in VIDEO_APPS }?.playbackState ?: return 0
    var ms = state.position
    if (state.state == PlaybackState.STATE_PLAYING && state.lastPositionUpdateTime > 0) {
      ms += ((SystemClock.elapsedRealtime() - state.lastPositionUpdateTime) * state.playbackSpeed).toLong()
    }
    return (ms / 1000).coerceAtLeast(0)
  }
}
