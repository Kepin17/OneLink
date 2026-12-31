package com.onelink.watch

import java.math.BigInteger
import java.nio.ByteBuffer
import java.security.KeyFactory
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPublicKeySpec
import java.util.ArrayDeque
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Pencocokan dan amplop antara jam dan HP, dipakai kedua app. Caranya sama dengan LanLink (HP dan laptop):
 * ECDH P-256, kode 6 digit dari rahasia bersama, lalu AES-256-GCM. Tanpa Android, jadi bisa diuji di komputer.
 */
object WatchCrypto {
  private val random = SecureRandom()

  fun newKeys(): KeyPair = KeyPairGenerator.getInstance("EC").run { initialize(ECGenParameterSpec("secp256r1")); generateKeyPair() }

  /** Kunci publik 65 byte: 0x04 | x | y. */
  fun publicBytes(pair: KeyPair): ByteArray = (pair.public as ECPublicKey).w.let { byteArrayOf(4) + fixed(it.affineX) + fixed(it.affineY) }

  private fun fixed(n: BigInteger): ByteArray {
    val b = n.toByteArray()
    return if (b.size >= 32) b.copyOfRange(b.size - 32, b.size) else ByteArray(32 - b.size) + b
  }

  class Match(val code: String, val token: String)

  /** Kode dan token dari kunci publik lawan. null jika kuncinya bukan titik P-256 yang sah. */
  fun match(mine: KeyPair, other: ByteArray, watchPub: ByteArray, phonePub: ByteArray): Match? = runCatching {
    require(other.size == 65 && other[0] == 4.toByte())
    val params = (mine.public as ECPublicKey).params
    val point = ECPoint(BigInteger(1, other.copyOfRange(1, 33)), BigInteger(1, other.copyOfRange(33, 65)))
    // Titik di luar kurva ditolak, supaya kunci palsu tidak bisa membocorkan kunci kita
    val p = (params.curve.field as java.security.spec.ECFieldFp).p
    require(point.affineX < p && point.affineY < p)
    require((point.affineY.pow(2) - point.affineX.pow(3) - params.curve.a * point.affineX - params.curve.b).mod(p).signum() == 0)
    val shared = KeyAgreement.getInstance("ECDH").run {
      init(mine.private)
      doPhase(KeyFactory.getInstance("EC").generatePublic(ECPublicKeySpec(point, params)), true)
      generateSecret()
    }
    val digest = MessageDigest.getInstance("SHA-256").run { update("onelink-watch-code".toByteArray()); update(shared); update(watchPub); update(phonePub); digest() }
    val code = ((ByteBuffer.wrap(digest, 0, 4).int.toLong() and 0xffffffffL) % 1_000_000).toString().padStart(6, '0')
    Match(code, hex(mac(shared, "onelink-watch-token".toByteArray() + watchPub + phonePub)))
  }.getOrNull()

  private fun mac(key: ByteArray, message: ByteArray) = Mac.getInstance("HmacSHA256").run { init(SecretKeySpec(key, "HmacSHA256")); doFinal(message) }
  private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }

  /** Bukti bahwa pemilik token menekan Cocok. who: "jam" atau "hp". */
  fun proof(token: String, who: String) = hex(mac(token.toByteArray(), "cocok:$who".toByteArray()))
  fun same(a: String, b: String) = MessageDigest.isEqual(a.toByteArray(), b.toByteArray())

  private fun key(token: String) = SecretKeySpec(mac(token.toByteArray(), "onelink-watch".toByteArray()), "AES")

  /** way: "jam>hp" atau "hp>jam", supaya pesan tidak bisa dipantulkan ke pengirimnya. */
  fun seal(token: String, plain: ByteArray, way: String): ByteArray {
    val nonce = ByteArray(12).also { random.nextBytes(it) }
    val c = Cipher.getInstance("AES/GCM/NoPadding")
    c.init(Cipher.ENCRYPT_MODE, key(token), GCMParameterSpec(128, nonce))
    c.updateAAD(way.toByteArray())
    return nonce + c.doFinal(plain)
  }

  /** null jika isinya diubah, tokennya berbeda, atau arahnya salah. */
  fun open(token: String, sealed: ByteArray, way: String): ByteArray? = runCatching {
    require(sealed.size >= 28)
    val c = Cipher.getInstance("AES/GCM/NoPadding")
    c.init(Cipher.DECRYPT_MODE, key(token), GCMParameterSpec(128, sealed, 0, 12))
    c.updateAAD(way.toByteArray())
    c.doFinal(sealed, 12, sealed.size - 12)
  }.getOrNull()
}

/** Tiap pesan membawa nomor yang terus naik. Nomor yang sudah dipakai, atau jauh lebih lama dari yang terbaru, ditolak. */
class Fresh(private val keep: Int = 1024) {
  private val seen = ArrayDeque<Long>()
  private var top = 0L

  @Synchronized fun accept(n: Long): Boolean {
    if (n <= 0 || n < top - WINDOW_MS || n in seen) return false
    seen.addLast(n)
    if (seen.size > keep) seen.removeFirst()
    if (n > top) top = n
    return true
  }

  companion object {
    const val WINDOW_MS = 60_000L
    private var last = 0L

    /** Isi biner dengan nomor di depannya, untuk pesan yang bukan JSON. */
    fun stamped(b: ByteArray, n: Long = next()): ByteArray = ByteBuffer.allocate(8 + b.size).putLong(n).put(b).array()
    /** Nomor dan isinya, atau null jika terlalu pendek. */
    fun split(b: ByteArray): Pair<Long, ByteArray>? = if (b.size <= 8) null else ByteBuffer.wrap(b).long to b.copyOfRange(8, b.size)

    /** Nomor berikutnya: waktu sekarang, dan selalu lebih besar dari yang sebelumnya. */
    @Synchronized fun next(now: Long = System.currentTimeMillis()): Long { last = maxOf(last + 1, now); return last }
  }
}
