package com.onelink

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.os.SystemClock
import org.json.JSONObject

/**
 * Pintu untuk One Camera, app kamera terpisah dari ekosistem yang sama. Selama kameranya terbuka dan Kendali dari jam
 * dinyalakan di sana, perintah kamera dari jam diteruskan ke One Camera, dan gambar kecil bidikannya dikirim ke jam.
 *
 * Terbuka untuk app lain di HP, jadi tiap pesan diperiksa: pengirimnya harus ditandatangani kunci yang sama dengan oneLink.
 * Nomor pesannya sama dengan Wrist.kt di One Camera.
 */
class CameraDoor : Service() {
  private val inbox by lazy { Messenger(Handler(Looper.getMainLooper()) { m -> take(applicationContext, m); true }) }
  override fun onBind(intent: Intent): IBinder = inbox.binder
  override fun onUnbind(intent: Intent): Boolean { leave(applicationContext); return false }

  companion object {
    private const val HELLO = 1; private const val STATE = 2; private const val FRAME = 3; private const val BYE = 4
    private const val COMMAND = 11; private const val WATCH = 12; private const val MORE = 13
    const val CAMERA = "com.onecamera"
    /** Gambar yang tidak dikabarkan sampai dalam waktu ini dianggap hilang. */
    private const val LOST_MS = 1500L

    @Volatile private var camera: Messenger? = null
    @Volatile private var state: String? = null
    private val main = Handler(Looper.getMainLooper())
    private var sent = 0L; private var lost = 0

    fun installed(context: Context) = context.packageManager.checkSignatures(context.packageName, CAMERA) == PackageManager.SIGNATURE_MATCH
    val open get() = camera != null

    private fun take(context: Context, m: Message) {
      if (context.packageManager.checkSignatures(m.sendingUid, context.applicationInfo.uid) != PackageManager.SIGNATURE_MATCH) return
      when (m.what) {
        HELLO -> { camera = m.replyTo; WatchHub.clearCameraNote(context); tell(WATCH, if (WatchHub.paired(context)) 1 else 0) }
        STATE -> { state = m.data.getString("j"); share(context) }
        FRAME -> m.data.getByteArray("b")?.let { b -> sent = SystemClock.elapsedRealtime(); val mine = sent; WatchHub.frame(context, b); main.postDelayed({ if (sent == mine && ++lost < 4) more() }, LOST_MS) }
        BYE -> leave(context)
      }
    }

    private fun leave(context: Context) {
      if (camera == null) return
      camera = null; state = null; sent = 0
      WatchHub.send(context, "cam") { put("state", "closed"); put("why", "Kamera di HP sudah ditutup") }
    }

    /** Keadaan kamera untuk jam, dalam bentuk yang sama dengan WatchCamera. */
    private fun share(context: Context) { val s = state ?: return; WatchHub.send(context, "cam") { val j = JSONObject(s); for (k in j.keys()) put(k, j.get(k)); put("seen", true) } }

    /** Perintah dari jam. false jika One Camera tidak terbuka. */
    fun command(context: Context, j: JSONObject): Boolean {
      if (camera == null) return false
      when (j.optString("do")) {
        "seen" -> main.post { lost = 0; more() } // gambar terakhir sudah tampil di jam: kirim yang berikutnya
        "open" -> { tell(COMMAND, 0, j.toString()); share(context); main.post { lost = 0; more() } }
        else -> tell(COMMAND, 0, j.toString())
      }
      return true
    }
    private fun more() { sent = 0; tell(MORE) }
    private fun tell(what: Int, arg: Int = 0, j: String? = null) {
      val to = camera ?: return
      runCatching { to.send(Message.obtain(null, what, arg, 0).also { m -> if (j != null) m.data = Bundle().apply { putString("j", j) } }) }.onFailure { camera = null }
    }
  }
}
