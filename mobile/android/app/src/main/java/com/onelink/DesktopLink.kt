package com.onelink

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.util.UUID

/**
 * Kirim data ke desktop lewat 127.0.0.1 (diteruskan oleh `adb reverse`).
 * Desktop harus lebih dulu membuktikan bahwa ia memegang token (GET /hello),
 * lalu isi dikirim dengan MAC = HMAC(token, awalan + isi).
 * Panggil dari thread latar, bukan thread UI.
 */
object DesktopLink {
  private const val BASE = "http://127.0.0.1:47800"

  enum class Result { SENT, NOT_PAIRED, UNREACHABLE, REJECTED }

  /** Alasan penolakan terakhir dari laptop (isi jawaban 4xx exchange), jika ada. Hanya teks pendek untuk ditampilkan. */
  @Volatile var lastError: String? = null
    private set

  /**
   * `verifyDesktop` false melewati GET /hello. Hanya untuk perintah tanpa isi rahasia (ganti slide, posisi laser),
   * supaya tiap gerakan laser cukup satu permintaan. MAC tetap membuktikan HP ke desktop.
   */
  fun post(context: Context, path: String, body: ByteArray, macPrefix: String = "", timeoutMs: Int = 1500, verifyDesktop: Boolean = true): Result {
    if (lan(context)) return lanResult(context, path, body)
    val store = Store(context)
    val token = store.token ?: return Result.NOT_PAIRED
    val id = store.deviceId ?: return Result.NOT_PAIRED
    return runCatching {
      if (verifyDesktop) {
        val nonce = UUID.randomUUID().toString()
        val hello = open("$BASE/hello?id=${URLEncoder.encode(id, "UTF-8")}&nonce=$nonce")
        if (hello.responseCode != 200) return Result.REJECTED
        val proof = hello.inputStream.bufferedReader().readText()
        val expected = Store.hmac(token, "desktop:$nonce".toByteArray())
        if (!MessageDigest.isEqual(proof.toByteArray(), expected.toByteArray())) return Result.REJECTED
      }

      val post = open("$BASE$path", timeoutMs)
      post.requestMethod = "POST"
      post.doOutput = true
      post.setRequestProperty("x-id", id)
      post.setRequestProperty("x-mac", Store.hmac(token, macPrefix.toByteArray() + body))
      post.outputStream.use { it.write(body) }
      if (post.responseCode in 200..299) Result.SENT else Result.REJECTED
    }.getOrDefault(Result.UNREACHABLE)
  }

  /** Buktikan bahwa laptop memegang token yang sama (GET /hello). */
  private fun desktopProves(token: String, id: String, timeoutMs: Int = 1500): Boolean {
    val nonce = UUID.randomUUID().toString()
    val hello = open("$BASE/hello?id=${URLEncoder.encode(id, "UTF-8")}&nonce=$nonce", timeoutMs, timeoutMs)
    if (hello.responseCode != 200) return false
    val proof = hello.inputStream.bufferedReader().readText()
    return MessageDigest.isEqual(proof.toByteArray(), Store.hmac(token, "desktop:$nonce".toByteArray()).toByteArray())
  }

  /** Jawaban laptop: isi jika diterima, alasan jika ditolak. */
  class Reply(val result: Result, val bytes: ByteArray? = null, val why: String? = null)

  /** Kirim isi kecil dan baca jawabannya apa adanya, juga untuk potongan file dari OneDesk Cloud. */
  fun ask(context: Context, path: String, body: ByteArray, macPrefix: String, timeoutMs: Int = 15_000): Reply {
    val store = Store(context)
    val token = store.token ?: return Reply(Result.NOT_PAIRED)
    if (lan(context)) {
      val r = LanLink.send(context, path, body, timeoutMs = timeoutMs) ?: return Reply(Result.UNREACHABLE)
      return if (r.first in 200..299) Reply(Result.SENT, r.second) else Reply(Result.REJECTED, why = String(r.second).take(200).ifBlank { null })
    }
    val id = store.deviceId ?: return Reply(Result.NOT_PAIRED)
    return runCatching {
      if (!desktopProves(token, id)) return Reply(Result.REJECTED)
      val post = open("$BASE$path", timeoutMs)
      post.requestMethod = "POST"
      post.doOutput = true
      post.setRequestProperty("x-id", id)
      post.setRequestProperty("x-mac", Store.hmac(token, macPrefix.toByteArray() + body))
      post.outputStream.use { it.write(body) }
      if (post.responseCode in 200..299) Reply(Result.SENT, post.inputStream.readBytes())
      else Reply(Result.REJECTED, why = refusal(post))
    }.getOrDefault(Reply(Result.UNREACHABLE))
  }

  private fun refusal(post: HttpURLConnection): String? =
    runCatching { post.errorStream?.bufferedReader()?.readText()?.take(200) }.getOrNull()?.ifBlank { null }

  /**
   * Seperti ask(), dengan jawaban berupa teks (mis. POST /eq yang menjawab keadaan equalizer laptop).
   * Hasil: Pair(Result, isi jawaban atau null). Alasan penolakan ada di lastError.
   */
  fun exchange(context: Context, path: String, body: ByteArray, macPrefix: String): Pair<Result, String?> {
    val r = ask(context, path, body, macPrefix)
    lastError = r.why
    return r.result to r.bytes?.let { String(it) }
  }

  /** Nama dan ukuran file dari URI (menu Bagikan atau pemilih file). */
  fun describe(context: Context, uri: Uri): Pair<String, Long> {
    var name = uri.lastPathSegment?.substringAfterLast('/') ?: "file"
    var size = -1L
    runCatching {
      context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
        if (c.moveToFirst()) {
          c.getString(0)?.let { name = it }
          if (!c.isNull(1)) size = c.getLong(1)
        }
      }
    }
    return name to size
  }

  /**
   * Kirim satu file ke laptop (POST /file), mengalir tanpa memuat seluruh file ke memori.
   * MAC dihitung dulu dengan membaca file sekali, lalu file dikirim pada bacaan kedua.
   * Laptop menyimpannya di Unduhan/oneLink. target "shot": screenshot otomatis (folder sementara 24 jam di laptop).
   * target "cloud-file": OneDesk Cloud, dengan nameOverride berisi JSON (lihat Cloud.kt).
   */
  fun upload(context: Context, uri: Uri, target: String = "file", nameOverride: String? = null): Result {
    lastError = null
    if (lan(context)) return uploadLan(context, uri, target, nameOverride)
    val store = Store(context)
    val token = store.token ?: return Result.NOT_PAIRED
    val id = store.deviceId ?: return Result.NOT_PAIRED
    val resolver = context.contentResolver
    return runCatching {
      if (!desktopProves(token, id)) return Result.REJECTED
      val (described, size) = describe(context, uri)
      val name = nameOverride ?: described
      val nameB64 = Base64.encodeToString(name.toByteArray(), Base64.NO_WRAP)
      val mac = Mac.getInstance("HmacSHA256").apply { init(SecretKeySpec(token.toByteArray(), "HmacSHA256")) }
      mac.update("$target:$nameB64:".toByteArray())
      val buf = ByteArray(256 * 1024)
      resolver.openInputStream(uri)?.use { input ->
        while (true) {
          val n = input.read(buf)
          if (n < 0) break
          mac.update(buf, 0, n)
        }
      } ?: return Result.REJECTED
      val signature = mac.doFinal().joinToString("") { "%02x".format(it) }
      val post = open("$BASE/$target", 120_000, 5_000)
      post.requestMethod = "POST"
      post.doOutput = true
      if (size >= 0) post.setFixedLengthStreamingMode(size) else post.setChunkedStreamingMode(256 * 1024)
      post.setRequestProperty("x-id", id)
      post.setRequestProperty("x-name", nameB64)
      post.setRequestProperty("x-mac", signature)
      post.outputStream.use { out ->
        resolver.openInputStream(uri)?.use { input ->
          while (true) {
            val n = input.read(buf)
            if (n < 0) break
            out.write(buf, 0, n)
          }
        }
      }
      if (post.responseCode in 200..299) Result.SENT else { lastError = refusal(post); Result.REJECTED }
    }.getOrDefault(Result.UNREACHABLE)
  }

  /**
   * Apakah laptop yang dicocokkan bisa dijangkau sekarang: GET /hello lewat adb reverse, dengan bukti token.
   * SENT berarti tersambung. Laptop mati, kabel dicabut atau WiFi putus memberi UNREACHABLE
   * (koneksi ditolak, atau tidak ada jawaban dalam batas waktu).
   */
  fun ping(context: Context, timeoutMs: Int = 1200): Result {
    if (lan(context)) {
      val store = Store(context)
      val token = store.token ?: return Result.NOT_PAIRED
      val nonce = UUID.randomUUID().toString()
      val r = LanLink.send(context, "/hello", ByteArray(0), mapOf("nonce" to nonce), timeoutMs = 4000) ?: return Result.UNREACHABLE
      if (r.first != 200) return Result.REJECTED
      return if (MessageDigest.isEqual(r.second, Store.hmac(token, "desktop:$nonce".toByteArray()).toByteArray())) Result.SENT else Result.REJECTED
    }
    val store = Store(context)
    val token = store.token ?: return Result.NOT_PAIRED
    val id = store.deviceId ?: return Result.NOT_PAIRED
    return runCatching {
      val nonce = UUID.randomUUID().toString()
      val hello = open("$BASE/hello?id=${URLEncoder.encode(id, "UTF-8")}&nonce=$nonce", timeoutMs, timeoutMs)
      if (hello.responseCode != 200) return Result.REJECTED
      val proof = hello.inputStream.bufferedReader().readText()
      val expected = Store.hmac(token, "desktop:$nonce".toByteArray())
      if (MessageDigest.isEqual(proof.toByteArray(), expected.toByteArray())) Result.SENT else Result.REJECTED
    }.getOrDefault(Result.UNREACHABLE)
  }

  // ---------- Mode Tanpa debug: semua lewat amplop terenkripsi LanLink ----------

  private fun lan(context: Context) = Store(context).mode == "lan"

  private fun lanResult(context: Context, path: String, body: ByteArray): Result {
    if (Store(context).token == null) return Result.NOT_PAIRED
    val r = LanLink.send(context, path, body) ?: return Result.UNREACHABLE
    return if (r.first in 200..299) Result.SENT else if (r.first == 403) Result.REJECTED else Result.UNREACHABLE
  }

  /** Lewat WiFi file dikirim utuh dalam satu amplop, jadi dibatasi 100 MB. */
  const val LAN_FILE_MAX = 100L * 1024 * 1024

  private fun uploadLan(context: Context, uri: Uri, target: String, nameOverride: String?): Result {
    val (described, size) = describe(context, uri)
    val name = nameOverride ?: described
    // ponytail: Bluetooth sekitar 100 sampai 200 KB per detik dan satu saluran kirim, jadi dibatasi 10 MB
    if (size > (if (BtLink.active) 10L * 1024 * 1024 else LAN_FILE_MAX)) {
      lastError = if (BtLink.active) "Lebih dari 10 MB, menunggu WiFi" else "Lebih dari 100 MB. Lewat WiFi paling besar 100 MB, sambungkan kabel untuk file ini"
      return Result.REJECTED
    }
    val bytes = context.contentResolver.openInputStream(uri)?.use { input ->
      val out = java.io.ByteArrayOutputStream()
      val buf = ByteArray(256 * 1024)
      while (true) {
        val n = input.read(buf)
        if (n < 0) break
        out.write(buf, 0, n)
        if (out.size() > LAN_FILE_MAX) return Result.REJECTED
      }
      out.toByteArray()
    } ?: return Result.REJECTED
    val nameB64 = Base64.encodeToString(name.toByteArray(), Base64.NO_WRAP)
    val r = LanLink.send(context, "/$target", bytes, mapOf("name" to nameB64), timeoutMs = 120_000) ?: return Result.UNREACHABLE
    if (r.first in 200..299) return Result.SENT
    lastError = String(r.second).take(200).ifBlank { null }
    return Result.REJECTED
  }

  private fun open(url: String, readMs: Int = 1500, connectMs: Int = 1500) = (URL(url).openConnection() as HttpURLConnection).apply {
    connectTimeout = connectMs
    useCaches = false
    readTimeout = readMs
  }
}
