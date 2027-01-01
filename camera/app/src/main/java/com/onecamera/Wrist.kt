package com.onecamera

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import org.json.JSONObject

/**
 * Kendali dari jam Wear OS, lewat oneLink di HP yang sama. Jamnya hanya mengenal oneLink, jadi One Camera menitipkan keadaan
 * dan gambar kecil bidikannya ke sana, lalu menerima perintahnya. Tidak ada yang lewat internet.
 *
 * Hanya bicara dengan oneLink yang ditandatangani kunci yang sama. Bentuk pesannya ada di CameraDoor.kt milik oneLink.
 */
class Wrist(private val context: Context, private val command: (JSONObject) -> Unit, private val changed: (Boolean) -> Unit) {
  companion object {
    const val HELLO = 1; const val STATE = 2; const val FRAME = 3; const val BYE = 4 // ke oneLink
    const val COMMAND = 11; const val WATCH = 12; const val MORE = 13 // dari oneLink: perintah, jamnya ada atau tidak, dan siap menerima gambar berikutnya
    const val ONELINK = "com.onelink"
    fun installed(c: Context) = c.packageManager.checkSignatures(c.packageName, ONELINK) == PackageManager.SIGNATURE_MATCH
  }
  private var link: Messenger? = null; private var bound = false; private var last = ""
  /** Jamnya sedang membuka kendali kamera dan siap menerima gambar. */
  var hungry = false; private set
  private val inbox = Messenger(Handler(Looper.getMainLooper()) { m ->
    if (bound) when (m.what) { COMMAND -> runCatching { command(JSONObject(m.data.getString("j") ?: "{}")) }.onFailure { Crash.note("perintah jam gagal", it) }; WATCH -> changed(m.arg1 == 1); MORE -> hungry = true }
    true
  })
  private val wire = object : ServiceConnection {
    override fun onServiceConnected(n: ComponentName, b: IBinder) { link = Messenger(b); last = ""; tell(HELLO) }
    override fun onServiceDisconnected(n: ComponentName) { link = null; hungry = false; changed(false) }
    override fun onNullBinding(n: ComponentName) { Crash.note("Olyzano Link menolak kendali jam"); changed(false) }
  }

  /** false jika oneLink yang mengerti kendali kamera belum terpasang. */
  fun open(): Boolean {
    if (bound) return true; if (!installed(context)) return false
    bound = runCatching { context.bindService(Intent().setComponent(ComponentName(ONELINK, "$ONELINK.CameraDoor")), wire, Context.BIND_AUTO_CREATE) }.onFailure { Crash.note("Olyzano Link tidak bisa dihubungi", it) }.getOrDefault(false)
    if (!bound) runCatching { context.unbindService(wire) }
    return bound
  }
  fun close() { if (!bound) return; tell(BYE); bound = false; link = null; hungry = false; runCatching { context.unbindService(wire) }; changed(false) }

  /** Hanya dikirim jika ada yang berubah. */
  fun state(j: JSONObject) { val s = j.toString(); if (link != null && s != last) { last = s; tell(STATE) { putString("j", s) } } }
  fun frame(jpeg: ByteArray) { hungry = false; tell(FRAME) { putByteArray("b", jpeg) } }
  private fun tell(what: Int, fill: Bundle.() -> Unit = {}) { val to = link ?: return; runCatching { to.send(Message.obtain(null, what).also { it.replyTo = inbox; it.data = Bundle().apply(fill) }) }.onFailure { link = null; hungry = false } }
}
