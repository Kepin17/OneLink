package com.onelink

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.view.accessibility.AccessibilityEvent
import org.json.JSONObject

/**
 * Kontrol layar HP dari laptop saat mirroring tanpa debug: ketuk, geser, Kembali, Beranda, Terbaru.
 * Lewat Layanan Aksesibilitas, yang harus dinyalakan sendiri di Setelan HP. Mengetik teks tidak didukung.
 */
class TouchService : AccessibilityService() {
  override fun onServiceConnected() { instance = this }
  override fun onUnbind(intent: android.content.Intent?): Boolean { instance = null; return super.onUnbind(intent) }
  override fun onAccessibilityEvent(event: AccessibilityEvent?) {}
  override fun onInterrupt() {}

  companion object {
    @Volatile var instance: TouchService? = null

    /** {kind: tap|swipe|back|home|recents, x, y, x2, y2 (0..1), ms}. Hasil: "ok", "off" (layanan mati) atau "bad". */
    fun perform(e: JSONObject): String {
      val s = instance ?: return "off"
      when (e.optString("kind")) {
        "back" -> s.performGlobalAction(GLOBAL_ACTION_BACK)
        "home" -> s.performGlobalAction(GLOBAL_ACTION_HOME)
        "recents" -> s.performGlobalAction(GLOBAL_ACTION_RECENTS)
        "tap", "swipe" -> {
          val m = s.resources.displayMetrics
          fun px(v: Double, max: Int) = (v.coerceIn(0.0, 1.0) * (max - 1)).toFloat()
          val path = Path().apply {
            moveTo(px(e.optDouble("x"), m.widthPixels), px(e.optDouble("y"), m.heightPixels))
            if (e.optString("kind") == "swipe") lineTo(px(e.optDouble("x2"), m.widthPixels), px(e.optDouble("y2"), m.heightPixels))
          }
          val ms = e.optLong("ms", 60).coerceIn(40, 3000)
          s.dispatchGesture(GestureDescription.Builder().addStroke(GestureDescription.StrokeDescription(path, 0, ms)).build(), null, null)
        }
        else -> return "bad"
      }
      return "ok"
    }

    fun enabled() = instance != null
  }
}
