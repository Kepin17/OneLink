package com.onelink

import com.jcraft.jsch.ChannelSftp
import com.jcraft.jsch.Identity
import com.jcraft.jsch.JSch
import com.jcraft.jsch.JSchException
import com.jcraft.jsch.Session
import com.jcraft.jsch.SftpException
import java.io.Closeable
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.math.BigInteger
import java.security.interfaces.ECPublicKey

/**
 * Server OneDesk Cloud lewat SFTP, tanpa laptop. Dipakai Direct.kt. Tanpa kelas Android, jadi bisa diuji di laptop.
 *
 * 1. Yang dibaca `current`, yaitu salinan folder di laptop, dan `inbox`.
 * 2. Kiriman dari HP hanya masuk `inbox`. Laptop yang memindahkannya ke foldernya (awan.py), karena laptop menyamakan `current` dengan
 *    folder itu dan berkas yang tidak dikenalnya akan tersingkir.
 * 3. Kiriman ditulis dulu ke nama sementara, lalu dipindah setelah utuh. Yang sudah ada tidak pernah ditimpa atau dihapus.
 * 4. Identitas server dibawa dari laptop, jadi server lain di alamat yang sama ditolak.
 */
class CloudServer(private val host: String, private val port: Int, known: String, identity: Identity, private val crypt: CloudCrypt, private val user: String = "onedesk-cloud", private val root: String = "data") : Closeable {
  class Item(val rel: String, val size: Long, val at: Long, val path: String)

  /** Pesan untuk pengguna. away berarti servernya tidak terjangkau, jadi dicoba lagi nanti. */
  class Problem(message: String, val away: Boolean = false) : IOException(message)

  private val jsch = JSch()
  private var session: Session? = null
  private var sftp: ChannelSftp? = null
  private val types: List<String>

  init {
    val rows = known.lines().filter { it.isNotBlank() && !it.startsWith("#") }
    jsch.setKnownHosts(rows.joinToString("\n", postfix = "\n").byteInputStream())
    jsch.addIdentity(identity, null)
    val has = rows.mapNotNull { it.split(' ').getOrNull(1) }.toSet()
    // Hanya jenis yang identitasnya sudah dikenal. Yang tersedia di semua versi Android didahulukan
    types = listOf("ecdsa-sha2-nistp256", "ecdsa-sha2-nistp384", "ecdsa-sha2-nistp521").filter { it in has } +
      (if ("ssh-rsa" in has) listOf("rsa-sha2-512", "rsa-sha2-256") else emptyList()) + listOf("ssh-ed25519").filter { it in has }
  }

  private fun link(): ChannelSftp {
    sftp?.takeIf { it.isConnected && session?.isConnected == true }?.let { return it }
    close()
    val s = jsch.getSession(user, host, port)
    s.setConfig("StrictHostKeyChecking", "yes")
    s.setConfig("server_host_key", types.joinToString(","))
    s.setConfig("PreferredAuthentications", "publickey")
    // Android lama belum punya X25519 dan Ed25519, jadi keduanya dari Bouncy Castle
    s.setConfig("xdh", "com.jcraft.jsch.bc.XDH")
    s.setConfig("ssh-ed25519", "com.jcraft.jsch.bc.SignatureEd25519")
    s.setConfig("kex", "curve25519-sha256,curve25519-sha256@libssh.org,ecdh-sha2-nistp256,ecdh-sha2-nistp384,ecdh-sha2-nistp521,diffie-hellman-group14-sha256")
    s.serverAliveInterval = 15_000
    s.serverAliveCountMax = 3
    s.timeout = 60_000
    s.connect(12_000)
    session = s
    return (s.openChannel("sftp") as ChannelSftp).also { it.connect(12_000); sftp = it }
  }

  /** Menjalankan satu pekerjaan. Galat jaringan menjadi kalimat, dan sambungannya dibuang supaya yang berikutnya mulai bersih. */
  @Synchronized
  private fun <T> run(work: (ChannelSftp) -> T): T {
    try {
      return work(link())
    } catch (e: Problem) {
      throw e
    } catch (e: SftpException) {
      if (e.id == ChannelSftp.SSH_FX_NO_SUCH_FILE) throw Problem("Berkas ini sudah tidak ada di server")
      close()
      throw if (e.id == ChannelSftp.SSH_FX_PERMISSION_DENIED) Problem("Server menolak. Jalankan lagi perintah dari Pengaturan di laptop") else Problem("Sambungan ke server terputus", away = true)
    } catch (e: JSchException) {
      close()
      val text = e.message.orEmpty()
      throw when {
        "HostKey" in text || "UnknownHostKey" in text || "Algorithm negotiation" in text && types.isEmpty() -> Problem("Identitas server berubah. Pasang ulang aksesnya dari Pengaturan di laptop")
        "Auth" in text -> Problem("Server belum mengizinkan HP ini. Jalankan perintahnya di server")
        else -> Problem("Server tidak terjangkau", away = true)
      }
    }
  }

  @Synchronized
  override fun close() {
    runCatching { sftp?.disconnect() }
    runCatching { session?.disconnect() }
    sftp = null
    session = null
  }

  // ---------- Membaca ----------

  /** Semua berkas, yang baru lebih dulu. Nama tersembunyi dilewati, sama dengan daftar dari laptop. */
  fun tree(): List<Item> = run { ftp ->
    val out = LinkedHashMap<String, Item>()
    // ponytail: satu permintaan per folder setiap kali. Simpan waktu tiap folder jika foldernya ribuan
    fun walk(path: String, rel: String) {
      for (e in list(ftp, path)) {
        val name = crypt.show(e.filename) ?: continue
        if (name.startsWith(".") || '/' in name) continue
        val inside = if (rel.isEmpty()) name else "$rel/$name"
        val next = "$path/${e.filename}"
        if (e.attrs.isDir) walk(next, inside)
        else if (e.attrs.isReg) out.getOrPut(inside) { Item(inside, CloudCrypt.size(e.attrs.size), e.attrs.mTime.toLong() and 0xffffffffL, next) }
      }
    }
    walk("$root/${crypt.hide("current")}", "")
    walk("$root/${crypt.hide("inbox")}", "")
    out.values.sortedByDescending { it.at }
  }

  private fun list(ftp: ChannelSftp, path: String): List<ChannelSftp.LsEntry> = try {
    ftp.ls(path).filter { it.filename != "." && it.filename != ".." }
  } catch (e: SftpException) {
    if (e.id != ChannelSftp.SSH_FX_NO_SUCH_FILE) throw e
    emptyList()
  }

  fun read(item: Item, to: OutputStream) = run { ftp ->
    val now = ftp.stat(item.path)
    if (CloudCrypt.size(now.size) != item.size) throw Problem("Berkas ini baru saja berubah. Muat ulang, lalu coba lagi.")
    ftp.setBulkRequests(32)
    ftp.get(item.path).use { crypt.open(it, to) }
  }

  /** Awal berkas saja, untuk gambar kecil yang disimpan kamera di dalam fotonya. */
  fun start(item: Item, limit: Long, to: OutputStream) = run { ftp ->
    ftp.setBulkRequests(4)
    ftp.get(item.path).use { crypt.open(it, to, limit) }
  }

  /** (terpakai, seluruhnya) dalam byte, atau null jika servernya tidak memberi tahu. */
  fun space(): Pair<Long, Long>? = run { ftp ->
    runCatching { ftp.statVFS(root).let { it.used * 1024 to it.size * 1024 } }.getOrNull()
  }

  // ---------- Mengirim ----------

  /** taken: nama yang sudah dipakai di server. Hasilnya berkas yang tersimpan. */
  fun put(from: InputStream, rel: String, size: Long, at: Long, taken: Set<String>): Item = run { ftp ->
    val free = runCatching { ftp.statVFS(root).availForNonRoot * 1024 }.getOrNull()
    if (free != null && free < size + 50_000_000) throw Problem("Ruang di server hampir habis")
    val now = System.currentTimeMillis()
    // Sisa kiriman yang terputus kemarin atau sebelumnya. Hanya nama sementara buatan HP
    list(ftp, root).filter { TEMP.matches(it.filename) && now - it.attrs.mTime * 1000L > 86_400_000 }.forEach { runCatching { ftp.rm("$root/${it.filename}") } }

    val temp = "$root/hp-${java.util.UUID.randomUUID()}.part"
    try {
      val length = ftp.put(temp, ChannelSftp.OVERWRITE).use { crypt.seal(from, it) }
      if (CloudCrypt.size(ftp.stat(temp).size) != length) throw IOException("tidak utuh")
      ftp.setMtime(temp, (if (at > 0) at else now / 1000).toInt())
      val folder = rel.substringBeforeLast('/', "")
      var path = "$root/${crypt.hide("inbox")}"
      runCatching { ftp.mkdir(path) }
      for (step in folder.split('/').filter { it.isNotEmpty() }) { path += "/${crypt.hide(step)}"; runCatching { ftp.mkdir(path) } }
      val file = rel.substringAfterLast('/')
      val dot = file.lastIndexOf('.').takeIf { it > 0 } ?: file.length
      var name = file
      var n = 2
      while (true) {
        val whole = if (folder.isEmpty()) name else "$folder/$name"
        val target = "$path/${crypt.hide(name)}"
        if (whole !in taken && runCatching { ftp.lstat(target) }.isFailure) {
          ftp.rename(temp, target)
          return@run Item(whole, length, if (at > 0) at else now / 1000, target)
        }
        name = "${file.substring(0, dot)} (${n++})${file.substring(dot)}"
      }
      @Suppress("UNREACHABLE_CODE") error("")
    } catch (e: Exception) {
      runCatching { ftp.rm(temp) }
      if (e is SftpException && e.id == ChannelSftp.SSH_FX_FAILURE) throw Problem("Server tidak bisa menyimpan berkas ini. Ruangnya mungkin penuh")
      throw if (e is IOException && e !is Problem) SftpException(ChannelSftp.SSH_FX_CONNECTION_LOST, e.message, e) else e
    }
  }

  // ---------- Tautan berbagi (ShareLinks.kt) ----------
  // Isinya di `links`, catatan unduhannya di `share` yang ditulis halaman web, dan kartunya di `tautan` yang dienkripsi dengan kunci cloud.
  // Kartu dibaca dan ditulis laptop juga (meet_cards di tautan.py), jadi daftarnya satu.

  private val kept = HashMap<String, Pair<String, String>>() // nama berkas: ukuran dan waktunya, isinya
  private val deck get() = "$root/${crypt.hide("tautan")}"

  private fun texts(ftp: ChannelSftp, path: String, name: (String) -> String?, read: (InputStream) -> String): Map<String, String> {
    val out = HashMap<String, String>()
    for (e in list(ftp, path)) {
      val id = name(e.filename)?.takeIf { it.endsWith(".json") }?.removeSuffix(".json") ?: continue
      if (!e.attrs.isReg || e.attrs.size > 1_000_000) continue
      val mark = "${e.attrs.size} ${e.attrs.mTime}"
      val old = kept["$path/$id"]?.takeIf { it.first == mark }
      // Yang sedang ditulis laptop saat dibaca bisa terpotong. Berikutnya terbaca lagi
      out[id] = old?.second ?: runCatching { ftp.get("$path/${e.filename}").use(read) }.getOrNull()?.also { kept["$path/$id"] = mark to it } ?: continue
    }
    return out
  }

  fun cards(): Map<String, String> = run { ftp ->
    texts(ftp, deck, crypt::show) { from -> java.io.ByteArrayOutputStream().also { crypt.open(from, it) }.toString("UTF-8") }
  }

  fun counts(): Map<String, String> = run { ftp -> texts(ftp, "share", { it }) { from -> from.readBytes().toString(Charsets.UTF_8) } }

  fun putCard(id: String, text: String) = run { ftp ->
    runCatching { ftp.mkdir(deck) }
    ftp.put("$deck/${crypt.hide("$id.json")}", ChannelSftp.OVERWRITE).use { crypt.seal(text.byteInputStream(), it) }
    kept.remove("$deck/$id")
  }

  fun dropCard(id: String) = run { ftp -> runCatching { ftp.rm("$deck/${crypt.hide("$id.json")}") } }

  fun hasLink(link: String): Boolean = run { ftp -> runCatching { ftp.stat("$root/links/$link") }.isSuccess }

  fun free(): Long? = run { ftp -> runCatching { ftp.statVFS(root).availForNonRoot * 1024 }.getOrNull() }

  /** Satu file terenkripsi. Galat dari write diteruskan apa adanya, jadi pembatalan tidak terbaca sebagai sambungan putus. */
  fun <T> putLink(link: String, name: String, write: (OutputStream) -> T): T = run { ftp ->
    runCatching { ftp.mkdir("$root/links") }
    runCatching { ftp.mkdir("$root/links/$link") }
    ftp.setBulkRequests(32)
    var why: Problem? = null
    try {
      ftp.put("$root/links/$link/$name", ChannelSftp.OVERWRITE).use { to -> try { write(to) } catch (e: Problem) { why = e; throw e } }
    } catch (e: Exception) {
      why?.let { throw it }
      if (e is SftpException && e.id == ChannelSftp.SSH_FX_FAILURE) throw Problem("Ruang di server mungkin penuh")
      throw if (e is IOException) SftpException(ChannelSftp.SSH_FX_CONNECTION_LOST, e.message, e) else e
    }
  }

  fun putInfo(link: String, text: String) = putLink(link, "info.json") { it.write(text.toByteArray()) }

  /** info.json lebih dulu, jadi tautannya langsung mati walau sambungannya putus di tengah. */
  fun dropLink(link: String) = run { ftp ->
    val path = "$root/links/$link"
    runCatching { ftp.rm("$path/info.json") }
    for (e in list(ftp, path)) if (e.filename != "info.json") ftp.rm("$path/${e.filename}")
    if (runCatching { ftp.stat(path) }.isSuccess) ftp.rmdir(path)
  }

  companion object {
    private val TEMP = Regex("hp-[0-9a-f-]{36}\\.part")
  }
}

/** Kunci SSH ECDSA P-256. sign menerima data dan mengembalikan tanda tangan DER, jadi kunci pribadinya bisa tetap di Android Keystore. */
class EcIdentity(private val public: ECPublicKey, private val sign: (ByteArray) -> ByteArray) : Identity {
  private fun text(b: ByteArray) = byteArrayOf((b.size ushr 24).toByte(), (b.size ushr 16).toByte(), (b.size ushr 8).toByte(), b.size.toByte()) + b
  private fun fixed(n: BigInteger): ByteArray = n.toByteArray().takeLast(32).toByteArray().let { ByteArray(32 - it.size) + it }

  override fun getPublicKeyBlob(): ByteArray =
    text(ALG.toByteArray()) + text("nistp256".toByteArray()) + text(byteArrayOf(4) + fixed(public.w.affineX) + fixed(public.w.affineY))

  /** Dari bentuk DER ke bentuk SSH: dua bilangan, masing masing dengan panjang 4 byte. */
  override fun getSignature(data: ByteArray): ByteArray {
    val der = sign(data)
    var at = 2 // P-256 selalu di bawah 128 byte, jadi panjangnya satu byte
    var both = ByteArray(0)
    repeat(2) {
      val n = der[at + 1].toInt()
      both += text(der.copyOfRange(at + 2, at + 2 + n))
      at += 2 + n
    }
    return text(ALG.toByteArray()) + text(both)
  }

  override fun getSignature(data: ByteArray, alg: String): ByteArray = getSignature(data)
  override fun getAlgName() = ALG
  override fun getName() = "onelink"
  override fun isEncrypted() = false
  override fun setPassphrase(passphrase: ByteArray?) = true
  override fun clear() = Unit

  companion object { const val ALG = "ecdsa-sha2-nistp256" }
}
