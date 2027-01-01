package com.onelink

import org.bouncycastle.crypto.engines.XSalsa20Engine
import org.bouncycastle.crypto.generators.SCrypt
import org.bouncycastle.crypto.macs.Poly1305
import org.bouncycastle.crypto.params.KeyParameter
import org.bouncycastle.crypto.params.ParametersWithIV
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.spec.SecretKeySpec

/**
 * Format enkripsi OneDesk Cloud, sama dengan `crypt` milik rclone yang dipakai laptop.
 * https://rclone.org/crypt/#file-formats
 *
 * 1. Kunci: scrypt dari kunci pemulihan, 32 byte untuk isi, 32 untuk nama, dan 16 untuk tweak nama.
 * 2. Nama: tiap bagian alamat diisi sampai kelipatan 16 (PKCS#7), dienkripsi AES dengan mode EME, lalu ditulis base32hex huruf kecil.
 * 3. Isi: "RCLONE" dan dua byte nol, nonce 24 byte, lalu potongan 64 KB. Tiap potongan XSalsa20 dan Poly1305 dengan 16 byte tanda di depannya.
 *
 * Primitifnya dari Bouncy Castle dan Android. Yang ditulis sendiri hanya susunannya. Tanpa kelas Android, jadi bisa diuji di laptop.
 */
class CloudCrypt(password: String) {
  private val dataKey: ByteArray
  private val tweak: ByteArray
  private val seal = Cipher.getInstance("AES/ECB/NoPadding")
  private val open = Cipher.getInstance("AES/ECB/NoPadding")
  private val masks: Array<ByteArray>

  init {
    val keys = SCrypt.generate(password.toByteArray(), SALT, 16384, 8, 1, 80)
    dataKey = keys.copyOfRange(0, 32)
    val name = SecretKeySpec(keys.copyOfRange(32, 64), "AES")
    tweak = keys.copyOfRange(64, 80)
    seal.init(Cipher.ENCRYPT_MODE, name)
    open.init(Cipher.DECRYPT_MODE, name)
    var l = seal.doFinal(ByteArray(16))
    masks = Array(128) { l = twice(l); l }
  }

  // ---------- Nama ----------

  fun hidePath(path: String): String = path.split('/').filter { it.isNotEmpty() }.joinToString("/") { hide(it) }

  fun hide(name: String): String {
    val plain = name.toByteArray()
    val pad = 16 - plain.size % 16
    val bytes = eme(plain + ByteArray(pad) { pad.toByte() }, seal)
    // base32hex tanpa "=", huruf kecil
    val out = StringBuilder()
    var bits = 0
    var n = 0
    for (b in bytes) {
      bits = (bits shl 8) or (b.toInt() and 255)
      n += 8
      while (n >= 5) { n -= 5; out.append(ABC[(bits shr n) and 31]) }
      bits = bits and ((1 shl n) - 1)
    }
    if (n > 0) out.append(ABC[(bits shl (5 - n)) and 31])
    return out.toString()
  }

  /** Nama asli, atau null jika bukan nama buatan kunci ini. */
  fun show(name: String): String? {
    val raw = ByteArray(name.length * 5 / 8)
    var bits = 0
    var n = 0
    var at = 0
    for (ch in name.lowercase()) {
      val v = ABC.indexOf(ch)
      if (v < 0) return null
      bits = (bits shl 5) or v
      n += 5
      if (n >= 8) { n -= 8; raw[at++] = (bits shr n).toByte() }
      bits = bits and ((1 shl n) - 1)
    }
    if (raw.isEmpty() || raw.size % 16 != 0 || raw.size > masks.size * 16) return null
    val plain = eme(raw, open)
    val pad = plain.last().toInt()
    if (pad !in 1..16 || (plain.size - pad until plain.size).any { plain[it].toInt() != pad }) return null
    return String(plain, 0, plain.size - pad)
  }

  /** EME dari Halevi dan Rogaway: satu bit yang berubah mengubah seluruh nama. */
  @Synchronized
  private fun eme(input: ByteArray, aes: Cipher): ByteArray {
    val m = input.size / 16
    require(m in 1..masks.size) { "nama terlalu panjang" }
    val c = Array(m) { j -> aes.doFinal(xor(input.copyOfRange(j * 16, j * 16 + 16), masks[j])) }
    val mp = c.fold(tweak) { a, b -> xor(a, b) }
    val mc = aes.doFinal(mp)
    var step = xor(mp, mc)
    for (j in 1 until m) { step = twice(step); c[j] = xor(c[j], step) }
    c[0] = c.drop(1).fold(xor(mc, tweak)) { a, b -> xor(a, b) }
    val out = ByteArray(input.size)
    for (j in 0 until m) xor(aes.doFinal(c[j]), masks[j]).copyInto(out, j * 16)
    return out
  }

  // ---------- Isi ----------

  private fun box(key: ByteArray, nonce: ByteArray): Pair<XSalsa20Engine, Poly1305> {
    val stream = XSalsa20Engine().apply { init(true, ParametersWithIV(KeyParameter(key), nonce)) }
    val first = ByteArray(32)
    stream.processBytes(first, 0, 32, first, 0)
    return stream to Poly1305().apply { init(KeyParameter(first)) }
  }

  /** Membuka isi. limit menghentikannya setelah sekian byte, untuk gambar kecil. Potongan yang berubah di server ditolak. */
  fun open(from: InputStream, to: OutputStream, limit: Long = Long.MAX_VALUE) {
    val head = ByteArray(HEAD)
    if (fill(from, head) != HEAD || !head.copyOf(8).contentEquals(MAGIC)) throw IOException("Berkas ini bukan dari Olyzano Cloud")
    val nonce = head.copyOfRange(8, HEAD)
    val part = ByteArray(PART + TAG)
    var done = 0L
    while (done < limit) {
      val n = fill(from, part)
      if (n == 0) break
      if (n <= TAG) throw IOException("Berkas di server terpotong")
      val (stream, mac) = box(dataKey, nonce)
      val tag = ByteArray(TAG)
      mac.update(part, TAG, n - TAG)
      mac.doFinal(tag, 0)
      if (!MessageDigest.isEqual(tag, part.copyOf(TAG))) throw IOException("Berkas di server rusak atau kuncinya berbeda")
      stream.processBytes(part, TAG, n - TAG, part, TAG)
      to.write(part, TAG, n - TAG)
      done += n - TAG
      next(nonce)
      if (n < part.size) break
    }
  }

  /** Mengunci isi. Hasilnya banyaknya byte asli. */
  fun seal(from: InputStream, to: OutputStream): Long {
    val nonce = ByteArray(24).also { SecureRandom().nextBytes(it) }
    to.write(MAGIC)
    to.write(nonce)
    val part = ByteArray(PART)
    var done = 0L
    while (true) {
      val n = fill(from, part)
      if (n == 0) break
      val (stream, mac) = box(dataKey, nonce)
      stream.processBytes(part, 0, n, part, 0)
      val tag = ByteArray(TAG)
      mac.update(part, 0, n)
      mac.doFinal(tag, 0)
      to.write(tag)
      to.write(part, 0, n)
      done += n
      next(nonce)
      if (n < PART) break
    }
    return done
  }

  companion object {
    const val PART = 65536
    const val TAG = 16
    const val HEAD = 32
    private const val ABC = "0123456789abcdefghijklmnopqrstuv"
    private val MAGIC = "RCLONE\u0000\u0000".toByteArray()
    // Garam bawaan rclone untuk crypt tanpa password2
    private val SALT = intArrayOf(0xA8, 0x0D, 0xF4, 0x3A, 0x8F, 0xBD, 0x03, 0x08, 0xA7, 0xCA, 0xB8, 0x3E, 0x58, 0x1F, 0x86, 0xB1).map { it.toByte() }.toByteArray()

    /** Ukuran asli dari ukuran di server. */
    fun size(stored: Long): Long {
      val body = maxOf(0, stored - HEAD)
      return body / (PART + TAG) * PART + maxOf(0, body % (PART + TAG) - TAG)
    }

    private fun xor(a: ByteArray, b: ByteArray) = ByteArray(16) { (a[it].toInt() xor b[it].toInt()).toByte() }

    private fun twice(a: ByteArray) = ByteArray(16) { i ->
      val carry = if (i == 0) (if (a[15] < 0) 135 else 0) else (if (a[i - 1] < 0) 1 else 0)
      ((a[i].toInt() shl 1) xor carry).toByte()
    }

    private fun next(nonce: ByteArray) {
      for (i in nonce.indices) if (++nonce[i] != 0.toByte()) return
    }

    private fun fill(from: InputStream, into: ByteArray): Int {
      var n = 0
      while (n < into.size) {
        val got = from.read(into, n, into.size - n)
        if (got < 0) break
        n += got
      }
      return n
    }
  }
}
