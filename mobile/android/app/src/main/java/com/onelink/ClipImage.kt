package com.onelink

import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import java.io.File
import java.io.FileNotFoundException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest

/**
 * Gambar dari clipboard komputer ke clipboard HP.
 * Desktop mengirim id sekali pakai dan sidik SHA-256 lewat broadcast ber-HMAC (lihat PairReceiver),
 * lalu app mengambil gambarnya dari 127.0.0.1 (adb reverse), mencocokkan sidiknya, menyimpannya di cache,
 * dan menaruhnya di clipboard sebagai URI konten dari ClipProvider. Menulis clipboard dari latar diizinkan.
 */
object ClipImage {
  private const val MAX = 25 * 1024 * 1024
  private const val NAME = "clip.png"

  fun dir(context: Context) = File(context.cacheDir, "clip").apply { mkdirs() }

  /** true jika gambar sudah ada di clipboard HP. Panggil dari thread latar. */
  fun fetch(context: Context, id: String, sha: String): Boolean = runCatching { download(context, id, sha) }.getOrDefault(false)

  private fun download(context: Context, id: String, sha: String): Boolean {
    val conn = URL("http://127.0.0.1:47800/clip-image?id=${URLEncoder.encode(id, "UTF-8")}").openConnection() as HttpURLConnection
    conn.connectTimeout = 2000
    conn.readTimeout = 8000
    if (conn.responseCode != 200) return false
    val bytes = conn.inputStream.use { input ->
      val out = java.io.ByteArrayOutputStream()
      val buf = ByteArray(64 * 1024)
      while (true) {
        val n = input.read(buf)
        if (n < 0) break
        out.write(buf, 0, n)
        if (out.size() > MAX) return false
      }
      out.toByteArray()
    }
    val actual = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
    if (!MessageDigest.isEqual(actual.toByteArray(), sha.lowercase().toByteArray())) return false
    // Satu file saja: gambar lama tertimpa, jadi cache tidak menumpuk
    val file = File(dir(context), NAME)
    file.writeBytes(bytes)
    // Nama URI berganti tiap kali, supaya app tujuan tidak memakai salinan lama
    val uri = Uri.parse("content://${context.packageName}.clip/${System.currentTimeMillis()}/$NAME")
    val clipboard = context.getSystemService(ClipboardManager::class.java)
    clipboard.setPrimaryClip(ClipData.newUri(context.contentResolver, "Olyzano Link", uri))
    return true
  }
}

/**
 * Penyedia baca-saja untuk gambar clipboard. Tidak diekspor: app lain hanya bisa membacanya
 * lewat izin URI yang diberikan sistem saat mereka menempel dari clipboard.
 */
class ClipProvider : ContentProvider() {
  override fun onCreate() = true

  override fun getType(uri: Uri) = "image/png"

  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
    if (mode != "r") throw SecurityException("Hanya baca")
    val file = File(ClipImage.dir(context!!), "clip.png")
    if (!file.exists()) throw FileNotFoundException()
    return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
  }

  override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor? {
    // Beberapa app menanyakan nama dan ukuran file sebelum menempel
    val file = File(ClipImage.dir(context!!), "clip.png")
    if (!file.exists()) return null
    val cols = projection ?: arrayOf(android.provider.OpenableColumns.DISPLAY_NAME, android.provider.OpenableColumns.SIZE)
    val cursor = android.database.MatrixCursor(cols)
    // Tipe Any? ditulis jelas: Kotlin 2.3 menolak array dari campuran String dan Long tanpa tipe
    cursor.addRow(cols.map<String, Any?> {
      when (it) {
        android.provider.OpenableColumns.DISPLAY_NAME -> "Olyzano Link.png"
        android.provider.OpenableColumns.SIZE -> file.length()
        else -> null
      }
    }.toTypedArray())
    return cursor
  }

  override fun insert(uri: Uri, values: ContentValues?): Uri? = null
  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?) = 0
  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?) = 0
}
