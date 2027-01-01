package com.onelink

import org.bouncycastle.crypto.digests.SHA256Digest
import org.bouncycastle.crypto.generators.HKDFBytesGenerator
import org.bouncycastle.crypto.generators.PKCS5S2ParametersGenerator
import org.bouncycastle.crypto.params.HKDFParameters
import org.bouncycastle.crypto.params.KeyParameter
import org.bouncycastle.util.encoders.Base64
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.security.SecureRandom
import java.text.Normalizer
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Tautan berbagi OneDesk yang dibuat di HP. Bentuk enkripsinya harus sama persis dengan app/tautan.py dan app/tautan/app.js di OneDesk.
 *
 * 1. Tiap tautan punya kunci acak sendiri. Kunci cloud hanya dipakai untuk kartu catatannya.
 * 2. Rahasianya ada di tautan setelah tanda #, jadi server dan Cloudflare tidak pernah melihatnya.
 * 3. File dienkripsi sambil dikirim, tanpa salinan terenkripsi di HP.
 * 4. info.json dikirim paling akhir, jadi tautannya baru hidup setelah isinya lengkap.
 *
 * Tanpa kelas Android, jadi bisa diuji di laptop (ShareTest.kt).
 */
object ShareLinks {
  const val PART = 1 shl 20
  const val LIMIT = 1_000_000_000L
  const val MOST = 200
  private const val MANIFEST = 0xffffffffL

  class Keys(val key: ByteArray, val gate: String)
  class Source(val name: String, val open: () -> InputStream)
  class Made(val link: String, val secret: String, val info: String, val expires: Long, val names: List<String>)

  fun b64(raw: ByteArray): String = Base64.toBase64String(raw).trimEnd('=').replace('+', '-').replace('/', '_')
  private fun hex(raw: ByteArray) = raw.joinToString("") { "%02x".format(it) }
  private fun random() = ByteArray(16).also { SecureRandom().nextBytes(it) }

  /** Buktinya (gate) boleh dilihat server, dan kuncinya tidak bisa dihitung dari sana. */
  fun derive(link: String, secret: ByteArray, password: String): Keys {
    val salt = link.toByteArray()
    val more = if (password.isEmpty()) ByteArray(0) else PKCS5S2ParametersGenerator(SHA256Digest()).run {
      init(Normalizer.normalize(password, Normalizer.Form.NFKC).toByteArray(), salt, 600_000)
      (generateDerivedMacParameters(256) as KeyParameter).key
    }
    fun part(info: String) = ByteArray(32).also { out -> HKDFBytesGenerator(SHA256Digest()).apply { init(HKDFParameters(secret + more, salt, info.toByteArray())) }.generateBytes(out, 0, 32) }
    return Keys(part("onedesk key"), hex(part("onedesk gate")))
  }

  /** Nomor file, nomor potongan, dan tanda terakhir masuk ke nonce, jadi potongan yang ditukar atau dibuang ketahuan. */
  private fun seal(key: SecretKeySpec, number: Long, part: Long, last: Boolean, data: ByteArray, size: Int): ByteArray {
    val nonce = ByteBuffer.allocate(12).putInt(number.toInt()).putLong(part * 2 + if (last) 1 else 0).array()
    return Cipher.getInstance("AES/GCM/NoPadding").run { init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, nonce)); doFinal(data, 0, size) }
  }

  /** step dipanggil dengan banyaknya byte tiap potongan. Ia boleh melempar galat untuk membatalkan. */
  private fun lock(key: SecretKeySpec, number: Long, from: InputStream, to: OutputStream, step: (Int) -> Unit): Long {
    fun fill(into: ByteArray): Int { var n = 0; while (n < into.size) { val got = from.read(into, n, into.size - n); if (got < 0) break; n += got }; return n }
    var now = ByteArray(PART)
    var next = ByteArray(PART)
    var n = fill(now)
    var size = 0L
    var part = 0L
    while (true) {
      val after = if (n < PART) 0 else fill(next)
      to.write(seal(key, number, part++, after == 0, now, n))
      size += n
      step(n)
      if (after == 0) return size
      now = next.also { next = now }
      n = after
    }
  }

  /** Nama yang sama diberi nomor, dengan aturan yang sama seperti gather() di tautan.py. */
  fun unique(names: List<String>): List<String> {
    val taken = HashSet<String>()
    return names.map { name ->
      val dot = name.lastIndexOf('.').takeIf { it > name.lastIndexOf('/') + 1 } ?: name.length
      var n = 1
      var now = name
      while (!taken.add(now)) now = "${name.substring(0, dot)} (${++n})${name.substring(dot)}"
      now
    }
  }

  /** Teks JSON. org.json tidak ada di tes yang berjalan di laptop. */
  fun quote(text: String): String = buildString {
    append('"')
    for (ch in text) if (ch == '"' || ch == '\\') append('\\').append(ch) else if (ch < ' ') append("\\u%04x".format(ch.code)) else append(ch)
    append('"')
  }

  fun send(server: CloudServer, files: List<Source>, hours: Int, once: Boolean, password: String, step: (Int) -> Unit): Made {
    if (files.isEmpty()) throw CloudServer.Problem("Tidak ada file yang bisa dibagikan")
    if (files.size > MOST) throw CloudServer.Problem("Paling banyak $MOST file dalam satu tautan")
    if (password.isNotEmpty() && password.length < 6) throw CloudServer.Problem("Kata sandi paling sedikit 6 huruf")
    val link = b64(random())
    val secret = random()
    val keys = derive(link, secret, password)
    val key = SecretKeySpec(keys.key, "AES")
    val names = unique(files.map { it.name })
    var total = 0L
    try {
      val sizes = files.mapIndexed { n, file ->
        val from = try { file.open() } catch (e: CloudServer.Problem) { throw e } catch (e: Exception) { throw CloudServer.Problem("${file.name} tidak bisa dibaca") }
        from.use {
          server.putLink(link, n.toString()) { to ->
            lock(key, n.toLong(), it, to) { got ->
              total += got
              if (total > LIMIT) throw CloudServer.Problem("Isi satu tautan paling besar 1 GB (sekitar 953 MB)")
              step(got)
            }
          }
        }
      }
      val manifest = names.zip(sizes).joinToString(",", "{\"files\":[", "]}") { (name, size) -> "{\"name\":${quote(name)},\"size\":$size}" }.toByteArray()
      val expires = System.currentTimeMillis() / 1000 + hours * 3600L
      val gate = hex(MessageDigest.getInstance("SHA-256").digest(keys.gate.toByteArray()))
      val info = "{\"expires\":$expires,\"once\":$once,\"password\":${password.isNotEmpty()},\"gate\":\"$gate\"," +
        "\"manifest\":\"${b64(seal(key, MANIFEST, 0, true, manifest, manifest.size))}\",\"files\":[${sizes.joinToString(",")}]}"
      step(0)
      server.putInfo(link, info)
      return Made(link, b64(secret), info, expires, names)
    } catch (e: IOException) {
      // Sisa yang tidak terhapus dibersihkan server setelah sehari, karena tanpa info.json
      runCatching { server.dropLink(link) }
      throw e
    }
  }
}
