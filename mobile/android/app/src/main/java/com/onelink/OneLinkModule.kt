package com.onelink

import android.app.Activity
import android.content.ClipboardManager
import android.net.Uri
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.LifecycleEventListener
import android.os.BatteryManager
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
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

  // Pemilih file untuk tombol Kirim file: hasilnya diunggah ke laptop satu per satu
  private var pickPromise: Promise? = null
  private val PICK = 4702
  init {
    // Mirroring diminta dari laptop: pertanyaan bisa langsung tampil hanya jika app sedang terbuka
    context.addLifecycleEventListener(object : LifecycleEventListener {
      override fun onHostResume() { AppState.visible = true }
      override fun onHostPause() { AppState.visible = false }
      override fun onHostDestroy() { AppState.visible = false }
    })
    context.addActivityEventListener(object : BaseActivityEventListener() {
      override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == Scan.REQ) return scanned(resultCode, data)
        if (requestCode != PICK) return
        val promise = pickPromise ?: return
        pickPromise = null
        if (resultCode != Activity.RESULT_OK || data == null) return promise.resolve(null)
        val uris = mutableListOf<Uri>()
        data.clipData?.let { clip -> for (i in 0 until clip.itemCount) uris.add(clip.getItemAt(i).uri) }
        if (uris.isEmpty()) data.data?.let { uris.add(it) }
        if (uris.isEmpty()) return promise.resolve(null)
        Thread { promise.resolve(FileSend.all(context, uris)) }.start()
      }
    })
  }

  /** Kirim file: buka pemilih file HP, lalu kirim yang dipilih ke Unduhan/oneLink di laptop. Hasil: kalimat ringkas, atau null jika batal. */
  @ReactMethod
  fun pickFiles(promise: Promise) {
    val activity = reactApplicationContext.currentActivity ?: return promise.resolve(null)
    pickPromise?.resolve(null)
    pickPromise = promise
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
      .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
    activity.startActivityForResult(intent, PICK)
  }

  // ---------- Scan dokumen ke PDF ----------

  private var scanPromise: Promise? = null

  /** Buka pemindai dokumen; PDF hasilnya dikirim ke laptop. Hasil: kalimat ringkas, atau null jika batal. */
  @ReactMethod
  fun scanDocument(promise: Promise) {
    val activity = reactApplicationContext.currentActivity ?: return promise.resolve(null)
    scanPromise?.resolve(null)
    scanPromise = promise
    activity.runOnUiThread {
      Scan.start(activity) { message ->
        scanPromise = null
        promise.resolve(message)
      }
    }
  }

  private fun scanned(resultCode: Int, data: Intent?) {
    val promise = scanPromise ?: return
    scanPromise = null
    val (uri, pages) = Scan.result(resultCode, data) ?: return promise.resolve(null)
    Thread {
      val name = Scan.fileName()
      val r = DesktopLink.upload(context, uri, "file", name)
      promise.resolve(when (r) {
        DesktopLink.Result.SENT -> "$name ($pages halaman) terkirim ke Unduhan/oneLink di laptop."
        DesktopLink.Result.NOT_PAIRED -> "Cocokkan dulu dengan laptop."
        DesktopLink.Result.UNREACHABLE -> "Laptop tidak terjangkau. Pastikan oneLink terbuka."
        DesktopLink.Result.REJECTED -> "Laptop menolak file. Coba cocokkan ulang."
      })
    }.start()
  }

  // ---------- Screenshot otomatis, touchpad, mikrofon, webcam ----------

  /** Nyalakan atau matikan screenshot otomatis ke laptop (izin membaca foto diminta antarmuka lebih dulu). */
  @ReactMethod
  fun setAutoShot(on: Boolean) {
    Store(context).autoShot = on
    ShotWatch.sync(context)
  }

  /**
   * Getaran halus. kind: tick (paling ringan), tap, double, heavy. Memakai efek bawaan Android 10 ke atas (terasa tajam
   * seperti haptic asli); di HP lama jatuh ke getar singkat. Mengikuti pengaturan getar HP dan mode Jangan Ganggu.
   */
  @ReactMethod
  fun haptic(kind: String) {
    val vibrator = context.getSystemService(Vibrator::class.java) ?: return
    if (!vibrator.hasVibrator()) return
    val effect = if (Build.VERSION.SDK_INT >= 29) {
      VibrationEffect.createPredefined(when (kind) {
        "tick" -> VibrationEffect.EFFECT_TICK
        "double" -> VibrationEffect.EFFECT_DOUBLE_CLICK
        "heavy" -> VibrationEffect.EFFECT_HEAVY_CLICK
        else -> VibrationEffect.EFFECT_CLICK
      })
    } else {
      VibrationEffect.createOneShot(if (kind == "heavy") 30L else 12L, VibrationEffect.DEFAULT_AMPLITUDE)
    }
    vibrator.vibrate(effect)
  }

  /** Mulai touchpad. Hasil: null jika siap, selain itu alasan (mis. belum diizinkan di laptop). */
  @ReactMethod
  fun inputStart(promise: Promise) {
    Thread { promise.resolve(InputLink.start(context)) }.start()
  }

  @ReactMethod fun inputSend(json: String) = InputLink.send(json)
  @ReactMethod fun inputStop() = InputLink.stop()

  /** Mulai mikrofon. Hasil: null jika dimulai, selain itu alasan. Izin RECORD_AUDIO diminta antarmuka lebih dulu. */
  @ReactMethod
  fun micStart(promise: Promise) {
    if (context.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != android.content.pm.PackageManager.PERMISSION_GRANTED)
      return promise.resolve("Izinkan mikrofon untuk oneLink dulu.")
    Thread {
      val why = LinkStream.check(context, "mic")
      if (why == null) MicService.start(context)
      promise.resolve(why)
    }.start()
  }

  @ReactMethod fun micStop() { MicService.stop(context) }
  @ReactMethod fun micMute(on: Boolean) { MicService.muted = on }

  /** Mulai webcam (front: kamera depan). Hasil: null jika dimulai, selain itu alasan. */
  @ReactMethod
  fun camStart(front: Boolean, promise: Promise) {
    if (context.checkSelfPermission(android.Manifest.permission.CAMERA) != android.content.pm.PackageManager.PERMISSION_GRANTED)
      return promise.resolve("Izinkan kamera untuk oneLink dulu.")
    Thread {
      val why = LinkStream.check(context, "cam")
      if (why == null) {
        // Ganti kamera: tunggu layanan lama benar-benar berhenti, supaya permintaan baru tidak diabaikan
        if (CamService.running) {
          CamService.stop(context)
          var waited = 0
          while (CamService.running && waited < 2000) { Thread.sleep(50); waited += 50 }
        }
        CamService.start(context, front)
      }
      promise.resolve(why)
    }.start()
  }

  @ReactMethod fun camStop() { CamService.stop(context) }

  // ---------- Mode Tanpa debug ----------

  /** Pilih mode: "debug" (adb) atau "lan" (WiFi). Mengganti mode melupakan laptop yang dicocokkan di mode lain. */
  @ReactMethod
  fun setMode(mode: String) {
    val store = Store(context)
    if (store.mode == mode) return
    store.clear(all = true)
    store.mode = mode
    LinkWatch.reset()
    if (mode != "lan") LanService.stop(context)
  }

  /** Cari laptop di WiFi yang sama: [{name, host, port}]. */
  @ReactMethod
  fun discover(promise: Promise) {
    Thread {
      val list = Arguments.createArray()
      LanLink.discover(2000).forEach { l ->
        list.pushMap(Arguments.createMap().apply { putString("name", l.name); putString("host", l.host); putInt("port", l.port) })
      }
      promise.resolve(list)
    }.start()
  }

  /** Mulai mencocokkan dengan laptop yang dipilih. Hasil: kode 6 digit, atau null jika laptop tidak menjawab. */
  @ReactMethod
  fun lanPair(name: String, host: String, port: Int, promise: Promise) {
    Thread { promise.resolve(LanLink.startPairing(context, LanLink.Laptop(name, host, port))?.code) }.start()
  }

  /** Jawaban Cocok / Tidak cocok di HP. Menunggu laptop; hasil true jika tersambung. */
  @ReactMethod
  fun lanConfirm(match: Boolean, promise: Promise) {
    Thread {
      val ok = LanLink.confirm(context, match)
      if (ok) LanService.ensure(context)
      promise.resolve(ok)
    }.start()
  }

  /** Buka Setelan Aksesibilitas untuk menyalakan kontrol dari laptop. */
  @ReactMethod
  fun openAccessibility() {
    context.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }

  @ReactMethod fun stopCast() = ScreenCast.stop(context)

  /** File yang baru dikirim laptop ke HP (JSON [{name, at}]). */
  @ReactMethod fun incomingFiles(promise: Promise) = promise.resolve(IncomingFiles.list(context))

  @ReactMethod fun openDownloads() = IncomingFiles.openDownloads(context)

  /**
   * Equalizer laptop: kirim perubahan ({enabled?, preset?, gains?} sebagai JSON, atau "{}" untuk membaca)
   * dan terima keadaannya. Hasil: JSON keadaan, atau "not_paired" / "unreachable" / "rejected".
   */
  @ReactMethod
  fun eq(patch: String, promise: Promise) {
    val body = runCatching { JSONObject(patch).toString() }.getOrDefault("{}").toByteArray()
    remoteQueue.execute {
      val (result, reply) = DesktopLink.exchange(context, "/eq", body, macPrefix = "eq:")
      promise.resolve(if (result == DesktopLink.Result.SENT && reply != null) reply else result.name.lowercase())
    }
  }

  /** Kendali laptop: {} untuk membaca, atau {action, value} (lihat Laptop.kt). Hasil seperti eq(). */
  @ReactMethod
  fun laptop(request: String, promise: Promise) {
    remoteQueue.execute {
      val (result, reply) = Laptop.send(context, runCatching { JSONObject(request) }.getOrDefault(JSONObject()))
      promise.resolve(if (result == DesktopLink.Result.SENT && reply != null) reply else result.name.lowercase())
    }
  }

  /**
   * Perangkat Bluetooth laptop dan HP. request: {} untuk membaca, atau {action: connect|disconnect, mac}
   * untuk menyambungkan atau melepas headset di laptop. Daftar perangkat HP ikut dikirim. Hasil seperti eq().
   */
  @ReactMethod
  fun bluetooth(request: String, promise: Promise) {
    remoteQueue.execute {
      val body = runCatching { JSONObject(request) }.getOrDefault(JSONObject())
      body.put("phone", BtLink.devices(context) ?: "noperm")
      val (result, reply) = DesktopLink.exchange(context, "/bt", body.toString().toByteArray(), macPrefix = "bt:")
      promise.resolve(if (result == DesktopLink.Result.SENT && reply != null) reply else result.name.lowercase())
    }
  }

  @ReactMethod
  fun getUsage(promise: Promise) {
    Thread { promise.resolve(runCatching { UsageLog.json(context) }.getOrDefault("{}")) }.start()
  }

  /** Buka Setelan Akses penggunaan (izin khusus, tidak ada dialog izin biasa). */
  @ReactMethod
  fun openUsageAccess() {
    context.startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }

  @ReactMethod
  fun getState(promise: Promise) {
    val store = Store(context)
    val listeners = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners") ?: ""
    promise.resolve(Arguments.createMap().apply {
      putString("code", store.pendingCode)
      putDouble("codeExpires", store.codeExpires.toDouble())
      putBoolean("usbDebug", Settings.Global.getInt(context.contentResolver, Settings.Global.ADB_ENABLED, 0) == 1)
      putBoolean("paired", store.token != null)
      putBoolean("notifications", listeners.contains("${context.packageName}/"))
      putBoolean("sms", Sms.granted(context, android.Manifest.permission.READ_SMS) && Sms.granted(context, android.Manifest.permission.SEND_SMS))
      putBoolean("ringing", Ringer.ringing)
      // Baterai untuk kartu status di beranda (tanpa izin tambahan)
      val battery = context.getSystemService(BatteryManager::class.java)
      putInt("battery", battery?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1)
      putBoolean("charging", battery?.isCharging == true)
      // Kesehatan baterai: tiap nilai -1 atau "unknown" jika HP tidak melaporkannya. runCatching: galat di sini tidak boleh menjatuhkan seluruh status
      runCatching {
        val bi = context.registerReceiver(null, android.content.IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        putString("batHealth", when (bi?.getIntExtra(BatteryManager.EXTRA_HEALTH, 0)) {
          BatteryManager.BATTERY_HEALTH_GOOD -> "good"
          BatteryManager.BATTERY_HEALTH_OVERHEAT -> "overheat"
          BatteryManager.BATTERY_HEALTH_DEAD -> "dead"
          BatteryManager.BATTERY_HEALTH_OVER_VOLTAGE -> "overvoltage"
          BatteryManager.BATTERY_HEALTH_COLD -> "cold"
          BatteryManager.BATTERY_HEALTH_UNSPECIFIED_FAILURE -> "failure"
          else -> "unknown"
        })
        putDouble("batTemp", (bi?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE) ?: Int.MIN_VALUE).let { if (it == Int.MIN_VALUE) -1000.0 else it / 10.0 })
        // Siklus pengisian dan persen kesehatan: hanya Android 14 ke atas, dan hanya jika pabrikan mengisinya
        putInt("batCycles", if (Build.VERSION.SDK_INT >= 34) (bi?.getIntExtra(BatteryManager.EXTRA_CYCLE_COUNT, -1) ?: -1).let { if (it > 0) it else -1 } else -1)
        // Kapasitas desain (PowerProfile, API tersembunyi: bisa gagal) dan kapasitas penuh perkiraan dari muatan sekarang / persen.
        // Pabrikan tertentu (mis. Samsung) mengisi muatan dari persen x desain, jadi perkiraan ini bisa selalu mendekati 100%.
        val design = runCatching {
          val pp = Class.forName("com.android.internal.os.PowerProfile")
          (pp.getMethod("getBatteryCapacity").invoke(pp.getConstructor(android.content.Context::class.java).newInstance(context)) as Double)
        }.getOrDefault(-1.0)
        val counter = battery?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CHARGE_COUNTER) ?: 0
        val lvl = battery?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1
        putDouble("batDesign", design)
        putDouble("batFull", if (counter > 0 && lvl >= 20) counter / 1000.0 / (lvl / 100.0) else -1.0)
        putInt("batSoh", if (Build.VERSION.SDK_INT >= 34) (battery?.getIntProperty(10 /* BATTERY_PROPERTY_STATE_OF_HEALTH, belum ada di stub SDK */)?.takeIf { it in 1..100 } ?: -1) else -1)
      }
      putBoolean("answerCalls", Calls.canAnswer(context))
      putBoolean("postNotifications", android.os.Build.VERSION.SDK_INT < 33 ||
        context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED)
      // Sambungan ke laptop, diperiksa di latar (LinkWatch): connected | offline | rejected | unpaired | unknown
      LinkWatch.touch(context)
      putString("link", if (store.token == null) "unpaired" else LinkWatch.state)
      // Mode Tanpa debug
      putString("mode", store.mode)
      putString("open", MainActivity.open)
      MainActivity.open = null
      putString("lanName", store.lanName)
      putBoolean("bluetooth", BtLink.allowed(context))
      putBoolean("viaBluetooth", store.mode == "lan" && BtLink.active)
      putString("lanCode", LanLink.pairing?.code)
      putString("lanPairName", LanLink.pairing?.laptop?.name)
      putBoolean("touch", TouchService.enabled())
      putBoolean("casting", CastService.running)
      // Fitur dari HP ke laptop
      putBoolean("autoShot", store.autoShot)
      putBoolean("shotAllowed", ShotWatch.allowed(context))
      putString("shotResult", ShotWatch.lastResult)
      putBoolean("inputActive", InputLink.active)
      putString("inputError", InputLink.error)
      putBoolean("mic", MicService.running)
      putBoolean("micMuted", MicService.muted)
      putString("micError", MicService.error)
      putBoolean("cam", CamService.running)
      putBoolean("camFront", CamService.front)
      putString("camError", CamService.error)
      LanService.ensure(context)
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
