package com.onelink

import android.content.Context
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/** Penyimpanan privat app: token komputer tepercaya dan permintaan pencocokan. */
class Store(context: Context) {
  private val prefs = context.getSharedPreferences("onelink", Context.MODE_PRIVATE)

  /** Kosong juga selama sambungan diputuskan (paused), jadi semua fitur ke laptop ikut berhenti tanpa diubah satu per satu. */
  val token: String? get() = if (paused) null else prefs.getString("token", null)
  val hasToken: Boolean get() = prefs.contains("token")
  /** Laptop diputuskan dari jam atau HP. Pencocokannya tetap tersimpan, dan tidak menyambung sendiri. */
  var paused: Boolean
    get() = prefs.getBoolean("paused", false).also { off = it }
    set(v) { prefs.edit().putBoolean("paused", v).apply(); off = v }
  val deviceId: String? get() = prefs.getString("id", null)
  val rejected: Boolean get() = prefs.getBoolean("rejected", false)

  /** "debug" (adb, bawaan) atau "lan" (Tanpa debug, lewat WiFi). */
  var mode: String
    get() = prefs.getString("mode", "debug") ?: "debug"
    set(v) = prefs.edit().putString("mode", if (v == "lan") "lan" else "debug").apply()

  /** Id acak HP ini untuk mode Tanpa debug (app tidak bisa membaca nomor seri HP). */
  val lanId: String
    get() = prefs.getString("lanId", null) ?: java.util.UUID.randomUUID().toString().also { prefs.edit().putString("lanId", it).apply() }

  /** Screenshot otomatis ke laptop (mati secara bawaan). */
  /** Jam membuka kamera oneLink (Pro), bukan app Kamera bawaan. */
  var watchPro: Boolean
    get() = prefs.getBoolean("watchPro", false)
    set(v) = prefs.edit().putBoolean("watchPro", v).apply()

  var autoShot: Boolean
    get() = prefs.getBoolean("autoShot", false)
    set(v) = prefs.edit().putBoolean("autoShot", v).apply()

  val lanHost: String? get() = prefs.getString("lanHost", null)
  val lanPort: Int get() = prefs.getInt("lanPort", 47801)
  val lanName: String? get() = prefs.getString("lanName", null)

  /** Simpan laptop yang dicocokkan lewat WiFi. */
  fun pairedLan(token: String, host: String, port: Int, name: String) {
    prefs.edit().putString("token", token).putString("id", lanId).putString("lanHost", host).putInt("lanPort", port)
      .putString("lanName", name).putString("mode", "lan").remove("code").remove("rejected").remove("paused").apply()
  }

  /** Alamat laptop berubah (DHCP): perbarui dari hasil Cari laptop. */
  fun moveLan(host: String, port: Int) = prefs.edit().putString("lanHost", host).putInt("lanPort", port).apply()

  /** Kode yang sedang menunggu jawaban, atau null jika tidak ada atau kedaluwarsa. */
  val pendingCode: String?
    get() = prefs.getString("code", null)?.takeIf { System.currentTimeMillis() < prefs.getLong("expires", 0) }

  /** Kapan kode pencocokan kedaluwarsa (ms sejak epoch); 0 jika tidak ada. */
  val codeExpires: Long get() = prefs.getLong("expires", 0)

  fun startPairing(code: String, token: String, id: String) {
    prefs.edit()
      .putString("code", code).putString("newToken", token).putString("newId", id)
      .putLong("expires", System.currentTimeMillis() + 60_000)
      .putBoolean("rejected", false).apply()
  }

  fun answer(match: Boolean) {
    if (pendingCode == null) return
    val edit = prefs.edit()
    if (match) edit.putString("token", prefs.getString("newToken", null)).putString("id", prefs.getString("newId", null)).remove("paused")
    else edit.putBoolean("rejected", true)
    edit.remove("code").remove("newToken").remove("newId").apply()
  }

  /** Batalkan pencocokan; `all` juga menghapus komputer tepercaya. */
  fun clear(all: Boolean) {
    if (all) {
      // Pilihan mode dan id HP untuk mode Tanpa debug tetap disimpan
      val mode = mode
      val lanId = lanId
      prefs.edit().clear().putString("mode", mode).putString("lanId", lanId).apply()
      // autoShot ikut terhapus: laptop baru harus dipilih lagi sebelum screenshot dikirim otomatis
    }
    else prefs.edit().remove("code").remove("newToken").remove("newId").remove("rejected").apply()
  }

  companion object {
    /** Salinan paused terakhir, untuk kalimat yang dibuat tanpa Context. */
    @Volatile var off = false
      private set

    fun hmac(key: String, message: ByteArray): String {
      val mac = Mac.getInstance("HmacSHA256")
      mac.init(SecretKeySpec(key.toByteArray(), "HmacSHA256"))
      return mac.doFinal(message).joinToString("") { "%02x".format(it) }
    }
  }
}
