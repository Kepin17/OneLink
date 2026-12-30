package com.onelink.wear

import android.Manifest
import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.hardware.display.DisplayManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Display
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.WindowManager

/** Satu Activity per layar, jadi geser ke kanan untuk kembali memakai cara bawaan Wear OS. Isi tiap layar ada di Screens.kt. */
class WatchActivity : Activity() {
  private lateinit var stage: Stage
  var screen: Screen? = null; private set
  private val main = Handler(Looper.getMainLooper())
  private val redraw: () -> Unit = { screen?.changed(); stage.invalidate() }
  private val pulse = object : Runnable {
    override fun run() {
      stage.invalidate()
      val every = screen?.every ?: 0
      if (every > 0 && !stage.dim) main.postDelayed(this, every)
    }
  }
  private val display = object : DisplayManager.DisplayListener {
    override fun onDisplayAdded(id: Int) = Unit
    override fun onDisplayRemoved(id: Int) = Unit
    override fun onDisplayChanged(id: Int) = light()
  }
  private val minute = object : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) = stage.invalidate() }

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    stage = Stage(this) { screen }
    setContentView(stage)
    show(intent)
  }

  override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); setIntent(intent); screen?.stop(); show(intent); screen?.start(); beat() }

  private fun show(intent: Intent) {
    val parts = intent.data?.schemeSpecificPart.orEmpty().split('/', limit = 2)
    Phone.problem = null // masalah dari layar sebelumnya
    screen = Screens.make(this, parts[0], parts.getOrElse(1) { "" })
    keepOn(screen?.awake == true)
    stage.invalidate()
  }

  override fun onStart() {
    super.onStart()
    getSystemService(DisplayManager::class.java).registerDisplayListener(display, main)
    registerReceiver(minute, IntentFilter(Intent.ACTION_TIME_TICK))
    Phone.watch(redraw)
    light()
    screen?.start(); beat()
  }

  override fun onStop() {
    main.removeCallbacks(pulse)
    screen?.stop()
    Phone.unwatch(redraw)
    unregisterReceiver(minute)
    getSystemService(DisplayManager::class.java).unregisterDisplayListener(display)
    super.onStop()
  }

  /** Layar jam redup (always-on): gambar ulang dengan garis tipis, dan hanya tiap menit. */
  private fun light() {
    val state = getSystemService(DisplayManager::class.java).getDisplay(Display.DEFAULT_DISPLAY)?.state
    val dim = state == Display.STATE_DOZE || state == Display.STATE_DOZE_SUSPEND
    if (stage.dim == dim) return
    stage.dim = dim
    beat()
  }

  private fun beat() { main.removeCallbacks(pulse); main.post(pulse) }
  fun refresh() = beat()
  fun later(ms: Long, run: () -> Unit) { main.postDelayed({ if (!isDestroyed) run() }, ms) }
  fun keepOn(on: Boolean) { if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
  fun go(name: String, id: String? = null) = startActivity(Phone.open(this, name, id))

  /** Kabar Agent dan HP tertinggal butuh izin notifikasi. Diminta sekali, setelah jam tersambung. */
  fun askNotifications() {
    val p = getSharedPreferences("layar", MODE_PRIVATE)
    if (Build.VERSION.SDK_INT < 33 || p.getBoolean("asked", false) || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return
    p.edit().putBoolean("asked", true).apply()
    requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
  }

  /** Bezel atau crown. Searah jarum jam bernilai positif. */
  override fun onGenericMotionEvent(event: MotionEvent): Boolean {
    if (event.action == MotionEvent.ACTION_SCROLL && event.isFromSource(InputDevice.SOURCE_ROTARY_ENCODER) && screen?.rotary(-event.getAxisValue(MotionEvent.AXIS_SCROLL)) == true) { stage.invalidate(); return true }
    return super.onGenericMotionEvent(event)
  }

  /** Tombol samping yang boleh dibaca app, jika jamnya punya. Tombol Home selalu milik sistem. */
  override fun onKeyDown(code: Int, event: KeyEvent): Boolean {
    val n = when (code) { KeyEvent.KEYCODE_STEM_1 -> 1; KeyEvent.KEYCODE_STEM_2 -> 2; KeyEvent.KEYCODE_STEM_3 -> 3; else -> 0 }
    if (n > 0 && event.repeatCount == 0 && screen?.side(n) == true) { stage.invalidate(); return true }
    return super.onKeyDown(code, event)
  }
}
