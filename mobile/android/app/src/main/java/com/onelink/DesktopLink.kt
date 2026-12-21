package com.onelink

import android.content.Context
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

  /**
   * `verifyDesktop` false melewati GET /hello. Hanya untuk perintah tanpa isi rahasia (ganti slide, posisi laser),
   * supaya tiap gerakan laser cukup satu permintaan. MAC tetap membuktikan HP ke desktop.
   */
  fun post(context: Context, path: String, body: ByteArray, macPrefix: String = "", timeoutMs: Int = 1500, verifyDesktop: Boolean = true): Result {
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

  /**
   * Apakah laptop yang dicocokkan bisa dijangkau sekarang: GET /hello lewat adb reverse, dengan bukti token.
   * SENT berarti tersambung. Laptop mati, kabel dicabut atau WiFi putus memberi UNREACHABLE
   * (koneksi ditolak, atau tidak ada jawaban dalam batas waktu).
   */
  fun ping(context: Context, timeoutMs: Int = 1200): Result {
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

  private fun open(url: String, readMs: Int = 1500, connectMs: Int = 1500) = (URL(url).openConnection() as HttpURLConnection).apply {
    connectTimeout = connectMs
    useCaches = false
    readTimeout = readMs
  }
}
