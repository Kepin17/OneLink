package com.onelink

import android.app.Activity
import android.app.PendingIntent
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.widget.Toast
import org.json.JSONObject
import java.util.UUID

/** Kendali laptop (POST /pc): musik, volume, kunci, tidur, matikan. Lihat laptop.js di laptop. */
object Laptop {
  /** request: {} untuk membaca, atau {action, value}. Waktu dan nilai acak membuat perintah tidak bisa diputar ulang. */
  fun send(context: Context, request: JSONObject): Pair<DesktopLink.Result, String?> {
    request.put("at", System.currentTimeMillis()).put("nonce", UUID.randomUUID().toString())
    return DesktopLink.exchange(context, "/pc", request.toString().toByteArray(), macPrefix = "pc:")
  }

  fun explain(result: DesktopLink.Result) = when (result) {
    DesktopLink.Result.SENT -> "Terkirim"
    DesktopLink.Result.NOT_PAIRED -> if (Store.off) "Sambungan ke laptop sedang diputuskan" else "HP belum dicocokkan dengan Olyzano Link di laptop"
    DesktopLink.Result.UNREACHABLE -> "Laptop tidak terjangkau"
    DesktopLink.Result.REJECTED -> "Laptop menolak. Cocokkan ulang HP di Olyzano Link."
  }

  fun toast(context: Context, text: String) =
    Handler(Looper.getMainLooper()).post { Toast.makeText(context, text, Toast.LENGTH_SHORT).show() }
}

/** Tombol di Setelan Cepat. Bukan status nyala atau mati, jadi selalu tampil siap dipakai. */
abstract class QuickTile : TileService() {
  override fun onStartListening() {
    qsTile?.apply { state = Tile.STATE_INACTIVE; updateTile() }
  }

  /** Buka layar dan tutup panel. HP yang terkunci diminta dibuka dulu. */
  @Suppress("DEPRECATION")
  protected fun open(intent: Intent) = unlockAndRun {
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    else startActivityAndCollapse(intent)
  }
}

/** Kunci laptop. Tetap bisa saat HP terkunci: mengunci tidak membuka apa pun. */
class LockTile : QuickTile() {
  override fun onClick() {
    val app = applicationContext
    Thread {
      val (result, reply) = Laptop.send(app, JSONObject().put("action", "lock"))
      val error = reply?.let { r -> runCatching { JSONObject(r) }.getOrNull()?.takeIf { !it.isNull("error") }?.optString("error") }
      Laptop.toast(app, error ?: if (result == DesktopLink.Result.SENT) "Laptop dikunci" else Laptop.explain(result))
    }.start()
  }
}

class ClipTile : QuickTile() {
  override fun onClick() = open(Intent(this, ClipToPc::class.java))
}

class PadTile : QuickTile() {
  override fun onClick() = open(Intent(this, MainActivity::class.java).putExtra("open", "touchpad"))
}

/** Kirim clipboard HP ke laptop tanpa tampilan. Harus berupa layar, karena Android hanya mengizinkan app yang sedang tampil membaca clipboard. */
class ClipToPc : Activity() {
  private var done = false

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (!hasFocus || done) return
    done = true
    val app = applicationContext
    val text = getSystemService(ClipboardManager::class.java).primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(this)?.toString()
    finish()
    if (text.isNullOrEmpty()) { Laptop.toast(app, "Clipboard HP kosong"); return }
    Thread {
      val r = DesktopLink.post(app, "/clip", JSONObject().put("text", text.take(4000)).toString().toByteArray(), macPrefix = "clip:")
      Laptop.toast(app, if (r == DesktopLink.Result.SENT) "Teks ada di clipboard laptop" else Laptop.explain(r))
    }.start()
  }
}
