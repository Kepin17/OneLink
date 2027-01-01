package com.onelink

import android.app.RemoteInput
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.util.Base64
import java.security.MessageDigest

/**
 * Perintah dari laptop, sama untuk dua jalur: broadcast adb (PairReceiver, mode Debug aktif)
 * dan antrean WiFi (LanService, mode Tanpa debug). Isi teks base64 dan wajib ber-MAC token.
 * Jalankan di thread latar. Hasilnya jawaban untuk laptop.
 */
object Commands {
  fun run(context: Context, intent: Intent): String {
    val store = Store(context)
    when (intent.action) {
      "com.onelink.REPLY" -> {
        val fields = verified(store, intent, "reply", "key", "text") ?: return "denied"
        val (key, text) = fields
        val action = NotifyService.replies[key] ?: return "gone"
        val inputs = action.remoteInputs ?: return "gone"
        val results = Bundle().apply { inputs.forEach { putCharSequence(it.resultKey, text) } }
        val fill = Intent().addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
        RemoteInput.addResultsToIntent(inputs, fill, results)
        return if (runCatching { action.actionIntent.send(context, 0, fill) }.isSuccess) "ok" else "gone"
      }
      "com.onelink.SMS_LIST" -> {
        val (_, before) = verified(store, intent, "sms-list", "nonce", "before") ?: return "denied"
        val json = Sms.list(context, before.toLongOrNull() ?: 0) ?: return "noperm"
        return "ok:" + Base64.encodeToString(json.toByteArray(), Base64.NO_WRAP)
      }
      "com.onelink.SMS_SEND" -> {
        val (to, text) = verified(store, intent, "sms-send", "to", "text") ?: return "denied"
        return Sms.send(context, to, text)
      }
      "com.onelink.APPS_LIST" -> {
        verified(store, intent, "apps", "nonce") ?: return "denied"
        return "ok:" + Base64.encodeToString(Apps.list(context).toByteArray(), Base64.NO_WRAP)
      }
      "com.onelink.USAGE" -> {
        verified(store, intent, "usage", "nonce") ?: return "denied"
        return "ok:" + Base64.encodeToString(UsageLog.json(context).toByteArray(), Base64.NO_WRAP)
      }
      // Perangkat Bluetooth HP untuk halaman Sambung di laptop
      "com.onelink.BT_LIST" -> {
        verified(store, intent, "bt-list", "nonce") ?: return "denied"
        val list = BtLink.devices(context) ?: return "noperm"
        return "ok:" + Base64.encodeToString(list.toString().toByteArray(), Base64.NO_WRAP)
      }
      "com.onelink.APP_ICON" -> {
        val (pkg) = verified(store, intent, "icon", "pkg") ?: return "denied"
        return Apps.icon(context, pkg)?.let { "ok:$it" } ?: "gone"
      }
      "com.onelink.RING" -> {
        verified(store, intent, "ring", "nonce") ?: return "denied"
        Ringer.start(context)
        return "ok"
      }
      "com.onelink.RING_STOP" -> {
        verified(store, intent, "ring-stop", "nonce") ?: return "denied"
        Ringer.stop(context)
        return "ok"
      }
      // Gambar dari clipboard komputer: ambil lewat 127.0.0.1 di thread latar, jawab setelah selesai
      "com.onelink.IMAGE" -> {
        val (id, sha) = verified(store, intent, "image", "id", "sha") ?: return "denied"
        return if (ClipImage.fetch(context, id, sha)) "ok" else "failed"
      }
      // Putar/jeda, berikutnya, sebelumnya untuk pemutar di HP (lihat Media.kt)
      "com.onelink.MEDIA" -> {
        val (pkg, command) = verified(store, intent, "media", "pkg", "command") ?: return "denied"
        return if (command == "state") Media.state(context, pkg) else Media.control(context, pkg, command)
      }
      // File dari laptop sudah ada di folder Download; catat dan kabari pengguna (lihat IncomingFiles.kt)
      "com.onelink.FILE_IN" -> {
        val (names) = verified(store, intent, "filein", "names") ?: return "denied"
        IncomingFiles.record(context, names.split('\n'))
        return "ok"
      }
      // Kabar dari Agent OneDesk di laptop (lihat Agent.kt)
      "com.onelink.AGENT" -> {
        val (json) = verified(store, intent, "agent", "json") ?: return "denied"
        Agent.receive(context, org.json.JSONObject(json))
        return "ok"
      }
      // Angkat panggilan dari laptop (lihat Calls.kt)
      "com.onelink.CALL" -> {
        val (action) = verified(store, intent, "call", "action") ?: return "denied"
        return if (action == "answer") Calls.answer(context) else "unknown"
      }
      "com.onelink.CLIP" -> {
        val (text) = verified(store, intent, "clip", "text") ?: return "denied"
        val clipboard = context.getSystemService(ClipboardManager::class.java)
        clipboard.setPrimaryClip(ClipData.newPlainText("Olyzano Link", text))
        return "ok"
      }
    }
    return "unknown"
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
