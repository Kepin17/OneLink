package com.onelink

import android.content.ComponentName
import android.content.Context
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.MediaMetadata
import android.media.session.PlaybackState
import android.os.SystemClock
import android.util.Base64
import org.json.JSONObject

/**
 * Kontrol pemutar lewat MediaSession app yang sedang memutar, memakai akses notifikasi oneLink.
 * Lebih tepat daripada tombol media dari adb: tombol itu dikirim Android ke sesi "terakhir",
 * yang bisa saja app lain, sehingga di sebagian HP pause atau next tidak berpengaruh.
 */
object Media {
  private val ACTIVE = setOf(PlaybackState.STATE_PLAYING, PlaybackState.STATE_BUFFERING, PlaybackState.STATE_CONNECTING,
    PlaybackState.STATE_FAST_FORWARDING, PlaybackState.STATE_REWINDING, PlaybackState.STATE_SKIPPING_TO_NEXT,
    PlaybackState.STATE_SKIPPING_TO_PREVIOUS, PlaybackState.STATE_SKIPPING_TO_QUEUE_ITEM)

  private fun sessions(context: Context): List<MediaController>? = try {
    context.getSystemService(MediaSessionManager::class.java).getActiveSessions(ComponentName(context, NotifyService::class.java))
  } catch (e: SecurityException) {
    null
  }

  /** Utamakan app yang tampil di desktop, lalu yang sedang memutar, lalu sesi teratas. */
  private fun pick(list: List<MediaController>, pkg: String) =
    list.firstOrNull { it.packageName == pkg }
      ?: list.firstOrNull { it.playbackState?.state in ACTIVE }
      ?: list.firstOrNull()

  /**
   * Perintah: play-pause, play, pause, next, previous, seek:<ms>.
   * Hasil: "ok", "nosession" (tidak ada pemutar), "noaccess" (akses notifikasi mati) atau "unknown" (perintah salah).
   */
  fun control(context: Context, pkg: String, command: String): String {
    val list = sessions(context) ?: return "noaccess"
    val controller = pick(list, pkg) ?: return "nosession"
    val controls = controller.transportControls
    when {
      command == "play-pause" ->
        if (controller.playbackState?.state in ACTIVE) controls.pause() else controls.play()
      command == "play" -> controls.play()
      command == "pause" -> controls.pause()
      command == "next" -> controls.skipToNext()
      command == "previous" -> controls.skipToPrevious()
      command.startsWith("seek:") -> controls.seekTo(command.removePrefix("seek:").toLongOrNull()?.coerceAtLeast(0) ?: return "unknown")
      else -> return "unknown"
    }
    return "ok"
  }

  /**
   * Keadaan pemutar untuk desktop, langsung dari MediaSession (lebih tepat daripada membaca dumpsys,
   * yang formatnya berubah antar versi Android). "ok:" + base64(JSON), atau "noaccess" / "nosession".
   */
  fun state(context: Context, pkg: String): String {
    val list = sessions(context) ?: return "noaccess"
    val controller = pick(list, pkg) ?: return "nosession"
    val playback = controller.playbackState
    val meta = controller.metadata
    var position = playback?.position ?: 0L
    val playing = playback?.state in ACTIVE
    if (playing && playback != null && playback.lastPositionUpdateTime > 0) {
      position += ((SystemClock.elapsedRealtime() - playback.lastPositionUpdateTime) * playback.playbackSpeed).toLong()
    }
    val actions = playback?.actions ?: 0L
    val json = JSONObject()
      .put("app", controller.packageName)
      .put("title", meta?.getString(MediaMetadata.METADATA_KEY_TITLE) ?: "")
      .put("artist", meta?.getString(MediaMetadata.METADATA_KEY_ARTIST) ?: meta?.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST) ?: "")
      .put("album", meta?.getString(MediaMetadata.METADATA_KEY_ALBUM) ?: "")
      .put("playing", playing)
      .put("position", position.coerceAtLeast(0))
      .put("duration", meta?.getLong(MediaMetadata.METADATA_KEY_DURATION)?.coerceAtLeast(0) ?: 0)
      .put("canSeek", actions and PlaybackState.ACTION_SEEK_TO != 0L)
      .put("canNext", actions and PlaybackState.ACTION_SKIP_TO_NEXT != 0L)
      .put("canPrevious", actions and PlaybackState.ACTION_SKIP_TO_PREVIOUS != 0L)
    return "ok:" + Base64.encodeToString(json.toString().toByteArray(), Base64.NO_WRAP)
  }

  private val VIDEO_APPS = setOf("com.google.android.youtube", "app.revanced.android.youtube", "com.google.android.apps.youtube.music")

  /** Posisi video YouTube yang sedang dibuka (detik), atau 0. Dipakai "Buka di laptop" supaya lanjut dari detik yang sama. */
  fun videoPosition(context: Context): Long {
    val state = (sessions(context) ?: return 0).firstOrNull { it.packageName in VIDEO_APPS }?.playbackState ?: return 0
    var ms = state.position
    if (state.state == PlaybackState.STATE_PLAYING && state.lastPositionUpdateTime > 0) {
      ms += ((SystemClock.elapsedRealtime() - state.lastPositionUpdateTime) * state.playbackSpeed).toLong()
    }
    return (ms / 1000).coerceAtLeast(0)
  }
}
