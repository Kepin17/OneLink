package com.onelink

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.ContactsContract
import android.provider.Telephony
import android.telephony.SmsManager
import org.json.JSONArray
import org.json.JSONObject

/** Baca dan kirim SMS untuk desktop. Butuh izin READ_SMS / SEND_SMS (dan READ_CONTACTS untuk nama, opsional). */
object Sms {
  private const val LIMIT = 200
  private const val MAX_BODY = 600

  fun granted(context: Context, permission: String) =
    context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

  /**
   * Satu halaman SMS (terbaru dulu) sebagai JSON: [{id, thread, address, name, body, date, type, read}].
   * before = 0 untuk halaman terbaru, selain itu hanya pesan bertanggal sampai before.
   */
  fun list(context: Context, before: Long): String? {
    if (!granted(context, Manifest.permission.READ_SMS)) return null
    val names = HashMap<String, String?>()
    val canContacts = granted(context, Manifest.permission.READ_CONTACTS)
    val out = JSONArray()
    val projection = arrayOf(
      Telephony.Sms._ID, Telephony.Sms.THREAD_ID, Telephony.Sms.ADDRESS, Telephony.Sms.BODY,
      Telephony.Sms.DATE, Telephony.Sms.TYPE, Telephony.Sms.READ,
    )
    context.contentResolver.query(Telephony.Sms.CONTENT_URI, projection,
      if (before > 0) "${Telephony.Sms.DATE} <= ?" else null,
      if (before > 0) arrayOf(before.toString()) else null,
      "${Telephony.Sms.DATE} DESC")?.use { c ->
      while (c.moveToNext() && out.length() < LIMIT) {
        val address = c.getString(2) ?: continue
        val name = if (canContacts) names.getOrPut(address) { contactName(context, address) } else null
        out.put(JSONObject()
          .put("id", c.getLong(0))
          .put("thread", c.getLong(1))
          .put("address", address)
          .put("name", name ?: "")
          .put("body", (c.getString(3) ?: "").take(MAX_BODY))
          .put("date", c.getLong(4))
          .put("type", c.getInt(5))
          .put("read", c.getInt(6) == 1))
      }
    }
    return out.toString()
  }

  private fun contactName(context: Context, number: String): String? = runCatching {
    val uri = Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(number))
    context.contentResolver.query(uri, arrayOf(ContactsContract.PhoneLookup.DISPLAY_NAME), null, null, null)?.use { c ->
      if (c.moveToFirst()) c.getString(0) else null
    }
  }.getOrNull()

  private val NUMBER = Regex("^\\+?[0-9][0-9 ()-]{1,24}$")

  /** Kirim SMS (dipecah otomatis jika panjang). Mengembalikan "ok", "noperm", atau "invalid". */
  fun send(context: Context, to: String, text: String): String {
    if (!granted(context, Manifest.permission.SEND_SMS)) return "noperm"
    if (!NUMBER.matches(to.trim()) || text.isBlank() || text.length > 1600) return "invalid"
    val sms: SmsManager = if (Build.VERSION.SDK_INT >= 31) {
      context.getSystemService(SmsManager::class.java) ?: return "invalid"
    } else {
      @Suppress("DEPRECATION") SmsManager.getDefault()
    }
    val parts = sms.divideMessage(text)
    val dest = to.filter { it.isDigit() || it == '+' }
    return runCatching {
      if (parts.size > 1) sms.sendMultipartTextMessage(dest, null, parts, null, null)
      else sms.sendTextMessage(dest, null, text, null, null)
      "ok"
    }.getOrDefault("invalid")
  }
}
