package com.onelink

import android.content.ClipboardManager
import android.os.BatteryManager
import android.view.WindowManager
import java.util.concurrent.Executors
import android.content.Intent
import android.provider.Settings
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import org.json.JSONObject

/** Jembatan antara antarmuka React Native dan Android. */
class OneLinkModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "OneLink"

  @ReactMethod
  fun getState(promise: Promise) {
    val store = Store(context)
    val listeners = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners") ?: ""
    promise.resolve(Arguments.createMap().apply {
      putString("code", store.pendingCode)
      putBoolean("usbDebug", Settings.Global.getInt(context.contentResolver, Settings.Global.ADB_ENABLED, 0) == 1)
      putBoolean("paired", store.token != null)
      putBoolean("notifications", listeners.contains("${context.packageName}/"))
      putBoolean("sms", Sms.granted(context, android.Manifest.permission.READ_SMS) && Sms.granted(context, android.Manifest.permission.SEND_SMS))
      putBoolean("ringing", Ringer.ringing)
      // Baterai untuk kartu status di beranda (tanpa izin tambahan)
      val battery = context.getSystemService(BatteryManager::class.java)
      putInt("battery", battery?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1)
      putBoolean("charging", battery?.isCharging == true)
      putBoolean("answerCalls", Calls.canAnswer(context))
      // Sambungan ke laptop, diperiksa di latar (LinkWatch): connected | offline | rejected | unpaired | unknown
      LinkWatch.touch(context)
      putString("link", if (store.token == null) "unpaired" else LinkWatch.state)
    })
  }

  /** Tombol Cek sekarang: periksa sambungan ke laptop saat itu juga. */
  @ReactMethod
  fun checkLink(promise: Promise) {
    LinkWatch.checkAsync(context) { promise.resolve(it) }
  }

  @ReactMethod fun answer(match: Boolean) {
    Store(context).answer(match)
    LinkWatch.reset()
  }

  @ReactMethod fun forget() {
    Store(context).clear(all = true)
    LinkWatch.reset()
  }

  @ReactMethod fun stopRing() = Ringer.stop(context)

  /**
   * Kirim isi clipboard HP ke komputer. Android 10+ hanya mengizinkan membaca clipboard
   * saat app tampil di depan, jadi ini dipanggil dari tombol di app.
   */
  @ReactMethod
  fun sendClipboard(promise: Promise) {
    val clipboard = context.getSystemService(ClipboardManager::class.java)
    val text = clipboard.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(context)?.toString()
    if (text.isNullOrEmpty()) return promise.resolve("empty")
    val body = JSONObject().put("text", text.take(4000)).toString().toByteArray()
    Thread {
      promise.resolve(DesktopLink.post(context, "/clip", body, macPrefix = "clip:").name.lowercase())
    }.start()
  }

  // Mode presentasi: satu antrean, supaya urutan slide dan gerakan laser tidak tertukar
  private val remoteQueue = Executors.newSingleThreadExecutor()

  /** Kirim perintah presentasi ke laptop: next, prev, laser (x, y 0..1) atau laser-end. */
  @ReactMethod
  fun remote(action: String, x: Double, y: Double, promise: Promise) {
    val body = JSONObject().put("action", action).put("x", x).put("y", y).toString().toByteArray()
    remoteQueue.execute {
      // Gerakan laser tanpa GET /hello (lihat DesktopLink); ganti slide tetap memeriksa laptop dulu
      val laser = action == "laser" || action == "laser-end"
      promise.resolve(DesktopLink.post(context, "/remote", body, macPrefix = "remote:", verifyDesktop = !laser).name.lowercase())
    }
  }

  /** Layar HP tetap menyala selama mode presentasi terbuka. */
  @ReactMethod
  fun keepAwake(on: Boolean) {
    val activity = reactApplicationContext.currentActivity ?: return
    activity.runOnUiThread {
      if (on) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }
  }

  @ReactMethod
  fun openSettings(kind: String) {
    val action = if (kind == "notifications") Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS
    else Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS
    val fallback = Intent(Settings.ACTION_SETTINGS)
    val intent = Intent(action)
    for (i in listOf(intent, fallback)) {
      if (runCatching { context.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess) return
    }
  }
}

class OneLinkPackage : ReactPackage {
  @Deprecated("Deprecated in Java")
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(OneLinkModule(context))
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
