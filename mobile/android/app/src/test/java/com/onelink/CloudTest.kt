package com.onelink

import java.io.ByteArrayOutputStream
import java.io.File
import java.net.ServerSocket
import java.nio.file.Files
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.util.Base64
import kotlin.random.Random

/**
 * Format OneDesk Cloud harus sama persis dengan rclone di laptop. Tes kedua membandingkannya dengan rclone asli,
 * lewat server SFTP buatan di 127.0.0.1, dan dilewati jika rclone tidak terpasang.
 *
 * Jalankan di mobile/android: ./gradlew --offline :app:cekCloud
 */
fun main() {
  CloudTest().run { bolakBalik(); samaDenganRclone() }
  println("cloud: ok")
}

private class CloudTest {
  private val key = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

  private fun assertEquals(a: Any?, b: Any?) = check(a == b) { "$a bukan $b" }
  private fun assertEquals(why: String, a: Any?, b: Any?) = check(a == b) { why }
  private fun assertArrayEquals(a: ByteArray, b: ByteArray) = check(a.contentEquals(b)) { "isinya berbeda: ${a.size} dan ${b.size} byte" }
  private fun assertTrue(ok: Boolean) = check(ok)
  private fun assertTrue(why: String?, ok: Boolean) = check(ok) { why ?: "" }
  private inline fun <reified T : Throwable> throws(work: () -> Unit): T =
    runCatching(work).exceptionOrNull().let { it as? T ?: throw IllegalStateException("harusnya ditolak, hasilnya $it", it) }

  private fun CloudCrypt.sealed(data: ByteArray) = ByteArrayOutputStream().also { seal(data.inputStream(), it) }.toByteArray()
  private fun CloudCrypt.opened(data: ByteArray, limit: Long = Long.MAX_VALUE) = ByteArrayOutputStream().also { open(data.inputStream(), it, limit) }.toByteArray()

  fun bolakBalik() {
    val c = CloudCrypt(key)
    for (n in listOf(0, 1, 65535, 65536, 65537, 200_000)) {
      val data = Random(n).nextBytes(n)
      val stored = c.sealed(data)
      assertEquals(n.toLong(), CloudCrypt.size(stored.size.toLong()))
      assertArrayEquals(data, c.opened(stored))
      if (n > 0) throws<java.io.IOException> { c.opened(stored.also { it[it.size - 1] = (it[it.size - 1] + 1).toByte() }) }
    }
    for (name in listOf("a", "lima belas huruf", "Tugas basis data (2).docx", "é日本😀.jpg", "x".repeat(200))) {
      assertEquals(name, c.show(c.hide(name)))
      assertEquals(null, CloudCrypt("lain").show(c.hide(name)))
    }
    assertEquals(null, c.show("hp-1234.part"))
  }

  fun samaDenganRclone() {
    if (!runCatching { ProcessBuilder("rclone", "version").start().waitFor() == 0 }.getOrDefault(false)) return println("rclone tidak terpasang, perbandingannya dilewati")
    val base = Files.createTempDirectory("cloud").toFile()
    val plain = File(base, "asli").apply { mkdirs() }
    val server = File(base, "server/data").apply { mkdirs() }
    fun sh(vararg args: String, env: Map<String, String> = emptyMap()): String {
      val p = ProcessBuilder(*args).redirectErrorStream(true).apply { environment().apply { put("RCLONE_CONFIG", "/dev/null"); putAll(env) } }.start()
      return p.inputStream.readBytes().decodeToString().also { assertEquals("${args.toList()}: $it", 0, p.waitFor()) }
    }
    val crypt = mapOf("RCLONE_CONFIG_CLOUD_TYPE" to "crypt", "RCLONE_CONFIG_CLOUD_REMOTE" to server.path, "RCLONE_CONFIG_CLOUD_PASSWORD" to sh("rclone", "obscure", key).trim())
    val big = Random(7).nextBytes(3_000_123)
    File(plain, "Kuliah/Semester 5").mkdirs()
    File(plain, "Kuliah/Semester 5/tugas.bin").apply { writeBytes(big); setLastModified(1_700_000_000_000) }
    File(plain, "é日本.txt").writeText("isi")
    File(plain, ".rahasia").writeText("x")
    sh("rclone", "copy", plain.path, "cloud:current", env = crypt)

    // Kunci HP dengan cara yang sama seperti Direct.kt, hanya tempat menyimpannya yang berbeda
    val pair = KeyPairGenerator.getInstance("EC").apply { initialize(256) }.generateKeyPair()
    fun identity(p: KeyPair = pair) = EcIdentity(p.public as ECPublicKey) { d -> Signature.getInstance("SHA256withECDSA").run { initSign(p.private); update(d); sign() } }
    File(base, "kunci.pub").writeText("${EcIdentity.ALG} ${Base64.getEncoder().encodeToString(identity().publicKeyBlob)} hp\n")
    sh("ssh-keygen", "-l", "-f", "$base/kunci.pub")
    for (type in listOf("ed25519", "ecdsa", "rsa")) {
      sh("ssh-keygen", "-q", "-t", type, "-N", "", "-f", "$base/host-$type")
      val port = ServerSocket(0).use { it.localPort }
      val serving = ProcessBuilder("rclone", "serve", "sftp", server.parent, "--addr", "127.0.0.1:$port", "--user", "onedesk-cloud", "--authorized-keys", "$base/kunci.pub", "--key", "$base/host-$type",
        "--vfs-cache-mode", "writes", "--vfs-write-back", "0s", "--cache-dir", "$base/cache", "--dir-cache-time", "0s").redirectErrorStream(true).redirectOutput(File(base, "log")).apply { environment()["RCLONE_CONFIG"] = "/dev/null" }.start()
      try {
        for (i in 0..50) { if (runCatching { java.net.Socket("127.0.0.1", port).close() }.isSuccess) break; Thread.sleep(100) }
        val known = "[127.0.0.1]:$port " + File("$base/host-$type.pub").readText().split(' ').take(2).joinToString(" ")
        CloudServer("127.0.0.1", port, known, identity(), CloudCrypt(key)).use { s ->
          val tree = s.tree()
          val item = tree.first { it.rel == "Kuliah/Semester 5/tugas.bin" }
          assertTrue(tree.any { it.rel == "é日本.txt" } && tree.none { "rahasia" in it.rel })
          assertEquals(big.size.toLong() to 1_700_000_000L, item.size to item.at)
          assertArrayEquals(big, ByteArrayOutputStream().also { s.read(item, it) }.toByteArray())
          assertArrayEquals(big.copyOf(65536), ByteArrayOutputStream().also { s.start(item, 1000, it) }.toByteArray())

          val taken = tree.map { it.rel }.toSet()
          val sent = s.put(big.inputStream(), "Kuliah/Semester 5/tugas.bin", big.size.toLong(), 1_710_000_000, taken)
          assertTrue(sent.rel, sent.rel.startsWith("Kuliah/Semester 5/tugas (") && sent.rel.endsWith(").bin"))
          assertTrue(s.tree().any { it.rel == sent.rel && it.size == big.size.toLong() && it.at == 1_710_000_000L })
          val back = File(base, "balik-$type")
          Thread.sleep(1500) // server buatan ini menulis ke disk sedikit terlambat
          sh("rclone", "copy", "cloud:inbox/${sent.rel}", back.path, env = crypt)
          assertArrayEquals(big, File(back, sent.rel.substringAfterLast('/')).readBytes())
          assertTrue(server.list()!!.none { it.endsWith(".part") })
        }
        val other = known.dropLast(9) + "AAAA" + known.takeLast(5)
        val wrong = throws<CloudServer.Problem> { CloudServer("127.0.0.1", port, other, identity(), CloudCrypt(key)).use { it.tree() } }
        assertTrue(wrong.message, !wrong.away)
        val stranger = KeyPairGenerator.getInstance("EC").apply { initialize(256) }.generateKeyPair()
        val no = throws<CloudServer.Problem> { CloudServer("127.0.0.1", port, known, identity(stranger), CloudCrypt(key)).use { it.tree() } }
        assertTrue(no.message, "belum mengizinkan" in no.message!!)
      } finally {
        serving.destroy(); serving.waitFor()
      }
    }
    base.deleteRecursively()
  }
}
