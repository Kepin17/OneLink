package com.onelink

import android.accessibilityservice.GestureDescription
import android.content.Context
import android.content.Intent
import android.graphics.Path
import android.graphics.Rect
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.util.Log
import android.view.accessibility.AccessibilityNodeInfo
import org.json.JSONObject

/**
 * Kamera bawaan HP yang dikendalikan jam, dipakai jika layanan aksesibilitas oneLink (TouchService) menyala.
 * oneLink membuka app Kamera, lalu mencari tombol rananya dari label atau nama tombol dan mengetuknya.
 * Hanya jendela app kamera yang dilihat. Jam tidak mendapat pratinjau dan tidak bisa membalik kamera.
 * Tanpa layanan itu, kamera milik oneLink (WatchCamera) yang dipakai.
 */
object SystemCamera {
  private const val TAG = "oneLinkKamera"
  private val main = Handler(Looper.getMainLooper())
  private var video = false
  private var delay = 0
  private var count = 0
  private var shots = 0
  private var recordedAt = 0L // 0: tidak merekam
  private var why: String? = null

  // ponytail: kata kunci label tombol rana; merek yang labelnya lain perlu ditambah di sini (lihat logcat oneLinkKamera)
  private val PHOTO = listOf("take photo", "take picture", "shutter", "capture", "ambil gambar", "ambil foto", "jepret")
  private val RECORD = listOf("record video", "start video", "start recording", "rekam video", "mulai merekam", "rekam", "shutter")
  private val STOP = listOf("stop video", "stop recording", "hentikan", "berhenti", "stop", "shutter")
  private val NOT = listOf("switch", "mode", "beralih", "ganti", "gallery", "galeri")

  fun command(context: Context, j: JSONObject) { main.post {
    why = null
    when (j.optString("do")) {
      "open" -> { delay = j.optInt("delay", delay).coerceIn(0, 30); open(context, j.optBoolean("video", video)) }
      "mode" -> if (recordedAt == 0L && count == 0) open(context, j.optBoolean("video"))
      "delay" -> if (count == 0) delay = j.optInt("value").coerceIn(0, 30)
      "shoot" -> if (recordedAt == 0L && count == 0) { if (delay == 0) fire(context) else { count = delay; tick(context) } }
      "stop" -> if (count > 0) stopCount() else if (recordedAt != 0L && press(STOP)) { recordedAt = 0; shots++ }
      "close" -> { stopCount(); return@post }
    }
    report(context)
  } }

  private fun open(context: Context, wantVideo: Boolean) {
    video = wantVideo; recordedAt = 0
    val action = if (video) MediaStore.INTENT_ACTION_VIDEO_CAMERA else MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA
    // Layanan aksesibilitas boleh membuka layar dari latar, jadi HP tidak perlu disentuh
    val service = TouchService.instance
    if (service == null || runCatching { service.startActivity(Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isFailure) why = "Kamera HP tidak bisa dibuka"
  }

  private var countFor: Context? = null
  private val second = Runnable { val c = countFor ?: return@Runnable; count--; if (count <= 0) { count = 0; fire(c) } else tick(c); report(c) }
  private fun tick(context: Context) { countFor = context; main.postDelayed(second, 1000) }
  private fun stopCount() { main.removeCallbacks(second); count = 0 }

  private fun fire(context: Context) {
    if (!press(if (video) RECORD else PHOTO)) return
    if (video) recordedAt = System.currentTimeMillis() else shots++
  }

  /** Ketuk tombol rana di app kamera yang sedang tampil. false jika tidak ketemu; alasannya di why. */
  private fun press(words: List<String>): Boolean {
    val service = TouchService.instance ?: return false.also { why = "Tombol rana tidak ditemukan" }
    val root = service.rootInActiveWindow
    if (root == null || !root.packageName.toString().contains("camera", true)) { why = "Buka kunci HP, lalu buka kameranya lagi"; return false }
    val all = ArrayList<AccessibilityNodeInfo>()
    fun walk(n: AccessibilityNodeInfo) { if (n.isVisibleToUser) all.add(n); for (i in 0 until n.childCount) n.getChild(i)?.let(::walk) }
    walk(root)
    fun name(n: AccessibilityNodeInfo) = "${n.contentDescription ?: ""} ${n.viewIdResourceName?.substringAfter('/')?.replace('_', ' ') ?: ""}".lowercase()
    val found = words.firstNotNullOfOrNull { w -> all.firstOrNull { n -> name(n).let { s -> w in s && NOT.none { it in s } } } }
    if (found == null) {
      why = "Tombol rana tidak ditemukan"
      Log.i(TAG, "tombol di ${root.packageName}: " + all.filter { it.isClickable }.joinToString(" | ") { name(it).trim() })
      return false
    }
    val box = Rect().also(found::getBoundsInScreen)
    val tap = Path().apply { moveTo(box.exactCenterX(), box.exactCenterY()) }
    return service.dispatchGesture(GestureDescription.Builder().addStroke(GestureDescription.StrokeDescription(tap, 0, 60)).build(), null, null)
  }

  private fun report(context: Context) = WatchHub.send(context, "cam") {
    put("state", "open"); put("video", video); put("delay", delay); put("count", count); put("recording", recordedAt != 0L)
    put("secs", if (recordedAt != 0L) (System.currentTimeMillis() - recordedAt) / 1000 else 0); put("shots", shots); put("flip", false)
    put("why", why ?: "Kamera bawaan HP")
  }
}
