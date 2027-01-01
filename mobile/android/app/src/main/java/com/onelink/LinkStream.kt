package com.onelink

import android.content.Context
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.nio.ByteBuffer
import org.json.JSONObject

/**
 * Aliran dari HP ke laptop: touchpad dan keyboard ("input"), mikrofon ("mic") dan kamera ("cam").
 * Satu POST yang terus terbuka berisi paket [panjang 4 byte | amplop AES-GCM (aad = jenis)].
 * Mode Debug aktif: ke 127.0.0.1:47800/stream lewat adb reverse. Tanpa debug: ke laptop di WiFi (/lan/stream).
 * Isinya selalu tersegel dengan token, jadi app lain di HP yang membuka port yang sama tidak bisa membacanya.
 * Panggil dari thread latar.
 */
class LinkStream private constructor(
  private val conn: HttpURLConnection,
  private val out: OutputStream,
  private val token: String,
  private val kind: String,
) {
  @Volatile var closed = false
    private set

  /** Kirim satu paket. Melempar IOException jika laptop menutup sambungan. */
  @Synchronized
  fun write(packet: ByteArray) {
    if (closed) throw java.io.IOException("Aliran sudah ditutup")
    val sealed = LanLink.seal(token, packet, kind)
    out.write(ByteBuffer.allocate(4).putInt(sealed.size).array())
    out.write(sealed)
    out.flush()
  }

  fun close() {
    if (closed) return
    closed = true
    runCatching { out.close() }
    runCatching { conn.responseCode }
    runCatching { conn.disconnect() }
  }

  companion object {
    /**
     * Tanya laptop dulu apakah aliran ini boleh dibuka. Hasil: null jika boleh, selain itu alasan
     * yang bisa ditampilkan (belum dipasangkan, tidak terjangkau, atau ditolak laptop dengan alasannya).
     */
    fun check(context: Context, kind: String): String? {
      val body = JSONObject().put("kind", kind).toString().toByteArray()
      val (result, reply) = DesktopLink.exchange(context, "/stream-ok", body, "stream:")
      return when (result) {
        DesktopLink.Result.SENT -> null
        DesktopLink.Result.NOT_PAIRED -> "Cocokkan dulu dengan laptop."
        DesktopLink.Result.UNREACHABLE -> "Laptop tidak terjangkau. Pastikan Olyzano Link terbuka."
        DesktopLink.Result.REJECTED -> DesktopLink.lastError ?: "Laptop menolak."
      }
    }

    /** Buka aliran, atau null jika belum dipasangkan atau laptop tidak terjangkau. */
    fun open(context: Context, kind: String): LinkStream? = runCatching {
      val store = Store(context)
      val token = store.token ?: return null
      val url = if (store.mode == "lan") {
        val host = store.lanHost ?: return null
        "http://$host:${store.lanPort}/lan/stream?kind=$kind&id=${store.lanId}"
      } else "http://127.0.0.1:47800/stream?kind=$kind"
      val id = if (store.mode == "lan") store.lanId else (store.deviceId ?: return null)
      val conn = (URL(url).openConnection() as HttpURLConnection).apply {
        requestMethod = "POST"
        doOutput = true
        setChunkedStreamingMode(if (kind == "cam") 64 * 1024 else 4 * 1024)
        setRequestProperty("x-id", id)
        connectTimeout = 4000
        readTimeout = 0
        useCaches = false
      }
      LinkStream(conn, conn.outputStream, token, kind)
    }.getOrNull()
  }
}
