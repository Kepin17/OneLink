package com.onelink

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Menerima perintah dari desktop lewat `adb shell am broadcast`.
 * Manifest mewajibkan izin DUMP, yang dimiliki shell adb tetapi tidak dimiliki app lain.
 * Jawaban dikirim lewat resultData.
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
    }
  }
}
