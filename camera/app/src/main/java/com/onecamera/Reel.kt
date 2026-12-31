package com.onecamera

import android.content.Context
import android.graphics.SurfaceTexture
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.Surface
import android.view.TextureView
import java.util.concurrent.Executor

/** Memutar satu video di halaman hasil. changed: ada yang perlu digambar ulang. */
class Reel(private val context: Context, private val view: TextureView, private val io: Executor, private val changed: () -> Unit) : TextureView.SurfaceTextureListener {
  private val main = Handler(Looper.getMainLooper()); private val audio = context.getSystemService(AudioManager::class.java)
  private val what = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build()
  private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(what).setOnAudioFocusChangeListener({ if (it < 0) pause() }, main).build()
  private var player: MediaPlayer? = null; private var surface: Surface? = null; private var ready = false; private var want = false; private var over = false
  var uri: Uri? = null; private set
  /** Gambar pertamanya sudah tampil, jadi foto diamnya boleh dilepas. */
  var seen = false; private set
  var failed = false; private set
  var wide = 0; private set
  var tall = 0; private set
  var long = 0; private set
  private var jump = -1; private var last = 0
  val playing get() = want && !over && !failed
  /** Letaknya sekarang, dalam milidetik. */
  val at: Int get() { if (jump >= 0) return jump; val p = player; if (ready && p != null) last = if (over) long else runCatching { p.currentPosition }.getOrDefault(last); return last }

  init { view.isOpaque = false; view.surfaceTextureListener = this }

  /** Menyiapkan video lalu langsung memutarnya. */
  fun open(u: Uri) {
    if (u == uri) return; close(); uri = u; want = true
    val p = MediaPlayer(); player = p
    p.setAudioAttributes(what)
    p.setOnPreparedListener { if (player === p) { ready = true; long = p.duration.coerceAtLeast(0); go(); changed() } }
    p.setOnVideoSizeChangedListener { _, w, h -> if (player === p && w > 0 && h > 0) { wide = w; tall = h; changed() } }
    p.setOnInfoListener { _, k, _ -> if (player === p && k == MediaPlayer.MEDIA_INFO_VIDEO_RENDERING_START) { seen = true; changed() }; false }
    p.setOnCompletionListener { if (player === p) { over = true; want = false; quiet(); changed() } }
    p.setOnSeekCompleteListener { if (player === p) { jump = -1; changed() } }
    p.setOnErrorListener { _, a, b -> if (player === p) { Crash.note("video tidak bisa diputar $a $b"); failed = true; quiet(); changed() }; true }
    surface?.let(p::setSurface)
    io.execute { val e = runCatching { p.setDataSource(context, u); p.prepareAsync() }.exceptionOrNull(); if (e != null) main.post { if (player === p) { Crash.note("video tidak bisa dibuka", e); failed = true; changed() } } }
  }
  private fun go() { val p = player ?: return; if (!ready || !want || surface == null) return; audio.requestAudioFocus(focus); over = false; runCatching { p.start() } }
  private fun quiet() { audio.abandonAudioFocusRequest(focus) }
  fun toggle() { if (failed) return; if (playing) pause() else { if (over) { jump = -1; last = 0 }; want = true; go(); changed() } }
  fun pause() { if (!want) return; want = false; if (ready) runCatching { player?.pause() }; quiet(); changed() }
  fun seek(ms: Int) { val p = player ?: return; if (!ready) return; over = false; jump = ms.coerceIn(0, long); runCatching { p.seekTo(jump.toLong(), MediaPlayer.SEEK_CLOSEST) }; changed() }
  fun close() { val p = player; if (p != null) { player = null; quiet(); runCatching { p.setSurface(null) }; io.execute { runCatching { p.release() } } }; uri = null; ready = false; want = false; over = false; seen = false; failed = false; jump = -1; last = 0; long = 0; wide = 0; tall = 0 }

  override fun onSurfaceTextureAvailable(t: SurfaceTexture, w: Int, h: Int) { surface = Surface(t); player?.setSurface(surface); go() }
  override fun onSurfaceTextureSizeChanged(t: SurfaceTexture, w: Int, h: Int) = Unit
  override fun onSurfaceTextureDestroyed(t: SurfaceTexture): Boolean { runCatching { player?.setSurface(null) }; surface?.release(); surface = null; return true }
  override fun onSurfaceTextureUpdated(t: SurfaceTexture) = Unit
}
