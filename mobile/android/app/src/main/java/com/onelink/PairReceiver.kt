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

      "com.onelink.REPLY" -> {
        val fields = verified(store, intent, "reply", "key", "text") ?: run { resultData = "denied"; return }
        val (key, text) = fields
        val action = NotifyService.replies[key] ?: run { resultData = "gone"; return }
        val inputs = action.remoteInputs ?: run { resultData = "gone"; return }
        val results = Bundle().apply { inputs.forEach { putCharSequence(it.resultKey, text) } }
        val fill = Intent().addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
        RemoteInput.addResultsToIntent(inputs, fill, results)
        resultData = if (runCatching { action.actionIntent.send(context, 0, fill) }.isSuccess) "ok" else "gone"
      }
      "com.onelink.SMS_LIST" -> {
        val (_, before) = verified(store, intent, "sms-list", "nonce", "before") ?: run { resultData = "denied"; return }
        val json = Sms.list(context, before.toLongOrNull() ?: 0) ?: run { resultData = "noperm"; return }
        resultData = "ok:" + Base64.encodeToString(json.toByteArray(), Base64.NO_WRAP)
      }
      "com.onelink.SMS_SEND" -> {
        val (to, text) = verified(store, intent, "sms-send", "to", "text") ?: run { resultData = "denied"; return }
        resultData = Sms.send(context, to, text)
      }
      "com.onelink.APPS_LIST" -> {
        verified(store, intent, "apps", "nonce") ?: run { resultData = "denied"; return }
        resultData = "ok:" + Base64.encodeToString(Apps.list(context).toByteArray(), Base64.NO_WRAP)
      }
      "com.onelink.APP_ICON" -> {
        val (pkg) = verified(store, intent, "icon", "pkg") ?: run { resultData = "denied"; return }
        resultData = Apps.icon(context, pkg)?.let { "ok:$it" } ?: "gone"
      }
      "com.onelink.RING" -> {
        verified(store, intent, "ring", "nonce") ?: run { resultData = "denied"; return }
        Ringer.start(context)
        resultData = "ok"
      }
      "com.onelink.RING_STOP" -> {
        verified(store, intent, "ring-stop", "nonce") ?: run { resultData = "denied"; return }
        Ringer.stop(context)
        resultData = "ok"
      }
      // Gambar dari clipboard komputer: ambil lewat 127.0.0.1 di thread latar, jawab setelah selesai
      "com.onelink.IMAGE" -> {
        val (id, sha) = verified(store, intent, "image", "id", "sha") ?: run { resultData = "denied"; return }
        val pending = goAsync()
        Thread {
          pending.resultData = if (ClipImage.fetch(context, id, sha)) "ok" else "failed"
          pending.finish()
        }.start()
      }
      // Putar/jeda, berikutnya, sebelumnya untuk pemutar di HP (lihat Media.kt)
      "com.onelink.MEDIA" -> {
        val (pkg, command) = verified(store, intent, "media", "pkg", "command") ?: run { resultData = "denied"; return }
        resultData = if (command == "state") Media.state(context, pkg) else Media.control(context, pkg, command)
      }
      // File dari laptop sudah ada di folder Download; catat dan kabari pengguna (lihat IncomingFiles.kt)
      "com.onelink.FILE_IN" -> {
        val (names) = verified(store, intent, "filein", "names") ?: run { resultData = "denied"; return }
        IncomingFiles.record(context, names.split('\n'))
        resultData = "ok"
      }
      // Angkat panggilan dari laptop (lihat Calls.kt)
      "com.onelink.CALL" -> {
        val (action) = verified(store, intent, "call", "action") ?: run { resultData = "denied"; return }
        resultData = if (action == "answer") Calls.answer(context) else "unknown"
      }
      "com.onelink.CLIP" -> {
        val (text) = verified(store, intent, "clip", "text") ?: run { resultData = "denied"; return }
        val clipboard = context.getSystemService(ClipboardManager::class.java)
        clipboard.setPrimaryClip(ClipData.newPlainText("oneLink", text))
        resultData = "ok"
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
