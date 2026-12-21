package com.onelink

import android.app.RemoteInput
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.util.Base64
import java.security.MessageDigest

/**
 * Menerima perintah dari desktop lewat `adb shell am broadcast`.
 * Manifest mewajibkan izin DUMP, yang dimiliki shell adb tetapi tidak dimiliki app lain.
 * REPLY dan CLIP juga harus membawa MAC dari token, jadi program adb lain tanpa token ditolak.
 * Teks dikirim dalam base64 agar aman melewati shell. Jawaban dikirim lewat resultData.
 */
class PairReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val store = Store(context)
    when (intent.action) {
      "com.onelink.PAIR" -> {
        val code = intent.getStringExtra("code") ?: return
        val token = intent.getStringExtra("token") ?: return
        val id = intent.getStringExtra("id") ?: return
        store.startPairing(code, token, id)
        resultData = "pending"
      }
      "com.onelink.STATUS" -> {
        val nonce = intent.getStringExtra("nonce") ?: return
        val token = store.token
        resultData = when {
          store.pendingCode != null -> "pending"
          store.rejected -> "rejected"
          token != null -> "ok:" + Store.hmac(token, "phone:$nonce".toByteArray())
          else -> "none"
        }
      }
      // Pencocokan gagal atau desktop melupakan perangkat
      "com.onelink.FORGET" -> store.clear(all = store.pendingCode == null && !store.rejected)

      // Semua perintah lain sama dengan jalur WiFi (lihat Commands.kt); dijalankan di thread latar
      else -> {
        val pending = goAsync()
        Thread {
          pending.resultData = runCatching { Commands.run(context, intent) }.getOrDefault("failed")
          pending.finish()
        }.start()
      }
    }
  }

  /** Cek MAC = HMAC(token, "tujuan:b64_1:b64_2...") lalu kembalikan teks yang sudah didekode. */
  private fun verified(store: Store, intent: Intent, purpose: String, vararg names: String): List<String>? {
    val token = store.token ?: return null
    val encoded = names.map { intent.getStringExtra(it) ?: return null }
    val mac = intent.getStringExtra("mac") ?: return null
    val expected = Store.hmac(token, (listOf(purpose) + encoded).joinToString(":").toByteArray())
    if (!MessageDigest.isEqual(mac.toByteArray(), expected.toByteArray())) return null
    return encoded.map { runCatching { String(Base64.decode(it, Base64.DEFAULT), Charsets.UTF_8) }.getOrNull() ?: return null }
  }
}
