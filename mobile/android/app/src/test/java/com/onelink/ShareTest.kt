package com.onelink

import java.io.File
import java.security.KeyPairGenerator
import java.security.Signature
import java.security.interfaces.ECPublicKey

/**
 * Dijalankan app/tautan.py cek_hp di OneDesk, yang menyediakan server SFTP dan halaman webnya, lalu membuka hasilnya seperti penerima.
 * Argumen: folder kerja. Isinya port, known, kunci (rclone), dan file yang dibagikan.
 */
fun main(args: Array<String>) {
  val base = File(args[0])
  fun text(name: String) = File(base, name).readText().trim()
  val pair = KeyPairGenerator.getInstance("EC").apply { initialize(256) }.generateKeyPair()
  val identity = EcIdentity(pair.public as ECPublicKey) { d -> Signature.getInstance("SHA256withECDSA").run { initSign(pair.private); update(d); sign() } }
  File(base, "hp.pub").writeText("${EcIdentity.ALG} ${java.util.Base64.getEncoder().encodeToString(identity.publicKeyBlob)} hp\n")
  while (!File(base, "mulai").exists()) Thread.sleep(50) // servernya membaca kunci di atas saat dinyalakan
  check(ShareLinks.unique(listOf("a.txt", "a.txt", "b/a.txt", ".env", ".env")) == listOf("a.txt", "a (2).txt", "b/a.txt", ".env", ".env (2)"))
  CloudServer("127.0.0.1", text("port").toInt(), text("known"), identity, CloudCrypt(text("kunci"))).use { s ->
    val files = listOf("laporan.pdf" to "laporan.pdf", "kosong.txt" to "kosong.txt", "pas.bin" to "Liburan/é \"kutip\".bin", "kosong.txt" to "kosong.txt").map { (n, name) -> ShareLinks.Source(name) { File(base, n).inputStream() } }
    var sent = 0L
    val out = listOf("" to false, "kopi susu é" to true).map { (password, once) ->
      val t = System.currentTimeMillis()
      val made = ShareLinks.send(s, files, 24, once, password) { sent += it }
      System.err.println("${System.currentTimeMillis() - t} ms, kata sandi: ${password.isNotEmpty()}")
      s.putCard(made.link, "{\"url\":\"https://share.example.com/${made.link}#${made.secret}\",\"made\":${made.expires - 86400},\"names\":[${made.names.joinToString(",") { ShareLinks.quote(it) }}],\"info\":${made.info},\"rev\":${made.expires},\"from\":\"hp\"}")
      "${made.link} ${made.secret}"
    }
    check(sent == files.sumOf { it.open().use { f -> f.readBytes().size.toLong() } } * 2)
    check(s.cards().keys.containsAll(out.map { it.substringBefore(' ') }) && s.cards()["domain"]!!.contains("share.example.com")) { s.cards().keys }
    // Dibatalkan di tengah: alasannya diteruskan, dan sisanya dihapus dari server
    val before = File(base, "srv/data/links").list()!!.toSet()
    val no = runCatching { ShareLinks.send(s, files, 1, false, "") { throw CloudServer.Problem("Dibatalkan") } }.exceptionOrNull()
    check(no is CloudServer.Problem && no.message == "Dibatalkan") { "$no" }
    val big = runCatching { ShareLinks.send(s, List(201) { files[1] }, 1, false, "") {} }.exceptionOrNull()
    check(big?.message?.contains("200") == true)
    val gone = ShareLinks.send(s, files.take(1), 1, false, "") {}
    check(s.hasLink(gone.link)); s.dropLink(gone.link); check(!s.hasLink(gone.link))
    Thread.sleep(1500)
    check(File(base, "srv/data/links").list()!!.toSet() == before) { File(base, "srv/data/links").list()!!.toList() }
    File(base, "hasil").writeText(out.joinToString("\n"))
  }
}
