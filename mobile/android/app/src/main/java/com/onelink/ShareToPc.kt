package com.onelink

import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import org.json.JSONObject
import java.io.ByteArrayOutputStream

/**
 * "oneLink" di menu Bagikan HP: kirim gambar atau teks langsung ke clipboard komputer.
 * Ini jalan HP ke komputer untuk gambar, karena Android tidak mengizinkan app lain membaca clipboard HP dari latar.
 * Tanpa tampilan: kirim, tampilkan pesan singkat, lalu tutup.
 */
class ShareToPc : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val app = applicationContext
    val stream: Uri? = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
      else @Suppress("DEPRECATION") intent.getParcelableExtra(Intent.EXTRA_STREAM)
    // ACTION_PROCESS_TEXT: "Salin ke laptop" di menu yang muncul saat teks dipilih di app mana pun
    val text = intent.getStringExtra(Intent.EXTRA_TEXT) ?: intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()

    // Alias "File ke laptop": satu atau beberapa file apa pun, disimpan di Unduhan/oneLink laptop
    if (intent.component?.className?.endsWith("FileToPc") == true) return sendFiles()

    if (intent.action !in listOf(Intent.ACTION_SEND, Intent.ACTION_PROCESS_TEXT) || (stream == null && text.isNullOrEmpty())) return finish()

    // Alias "Buka di laptop": tautan dibuka di browser laptop, video YouTube lanjut dari detik yang sama
    val open = intent.component?.className?.endsWith("OpenOnPc") == true
    if (open && text.isNullOrEmpty()) return finish()

    Thread {
      val message = runCatching {
        if (open) {
          val body = JSONObject().put("url", text!!.take(2000)).put("position", Media.videoPosition(app)).toString().toByteArray()
          return@runCatching when (DesktopLink.post(app, "/open", body, macPrefix = "open:")) {
            DesktopLink.Result.SENT -> "Dibuka di laptop"
            DesktopLink.Result.NOT_PAIRED -> "HP belum dicocokkan dengan Olyzano Link di komputer"
            DesktopLink.Result.UNREACHABLE -> "Laptop tidak terjangkau. Pastikan Olyzano Link terbuka dan HP tersambung."
            DesktopLink.Result.REJECTED -> "Laptop menolak. Cocokkan ulang HP di Olyzano Link."
          }
        }
        val result = if (stream != null) {
          val bytes = readImage(stream) ?: return@runCatching "Gambar tidak bisa dibaca atau terlalu besar (maks 25 MB)"
          DesktopLink.post(app, "/clip-image", bytes, macPrefix = "clipimg:", timeoutMs = 20_000)
        } else {
          val body = JSONObject().put("text", text!!.take(4000)).toString().toByteArray()
          DesktopLink.post(app, "/clip", body, macPrefix = "clip:")
        }
        when (result) {
          DesktopLink.Result.SENT -> if (stream != null) "Gambar ada di clipboard komputer" else "Teks ada di clipboard komputer"
          DesktopLink.Result.NOT_PAIRED -> "HP belum dicocokkan dengan Olyzano Link di komputer"
          DesktopLink.Result.UNREACHABLE -> "Komputer tidak terjangkau. Pastikan Olyzano Link terbuka dan HP tersambung."
          DesktopLink.Result.REJECTED -> "Komputer menolak. Cocokkan ulang HP di Olyzano Link."
        }
      }.getOrDefault("Gagal mengirim ke komputer")
      runOnUiThread {
        Toast.makeText(app, message, Toast.LENGTH_SHORT).show()
        finish()
      }
    }.start()
  }

  private fun sendFiles() {
    val uris: List<Uri> = when (intent.action) {
      Intent.ACTION_SEND_MULTIPLE ->
        (if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
          else @Suppress("DEPRECATION") intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)) ?: emptyList()
      Intent.ACTION_SEND -> listOfNotNull(
        if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        else @Suppress("DEPRECATION") intent.getParcelableExtra(Intent.EXTRA_STREAM))
      else -> emptyList()
    }
    if (uris.isEmpty()) return finish()
    val app = applicationContext
    Toast.makeText(app, if (uris.size == 1) "Mengirim ke laptop…" else "Mengirim ${uris.size} file ke laptop…", Toast.LENGTH_SHORT).show()
    Thread {
      val message = FileSend.all(app, uris)
      runOnUiThread {
        Toast.makeText(app, message, Toast.LENGTH_LONG).show()
        finish()
      }
    }.start()
  }

  /** Baca gambar (maks 25 MB). PNG dan JPEG dikirim apa adanya; format lain (HEIC, WebP) diubah ke JPEG. */
  private fun readImage(uri: Uri): ByteArray? {
    val raw = contentResolver.openInputStream(uri)?.use { input ->
      val out = ByteArrayOutputStream()
      val buf = ByteArray(64 * 1024)
      while (true) {
        val n = input.read(buf)
        if (n < 0) break
        out.write(buf, 0, n)
        if (out.size() > MAX) return null
      }
      out.toByteArray()
    } ?: return null
    val png = raw.size > 8 && raw[0] == 0x89.toByte() && raw[1] == 'P'.code.toByte()
    val jpeg = raw.size > 3 && raw[0] == 0xFF.toByte() && raw[1] == 0xD8.toByte()
    if (png || jpeg) return raw
    val bitmap = BitmapFactory.decodeByteArray(raw, 0, raw.size) ?: return null
    return ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.JPEG, 92, it) }.toByteArray()
      .takeIf { it.size <= MAX }
  }

  private companion object {
    const val MAX = 25 * 1024 * 1024
  }
}
