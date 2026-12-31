package com.onelink

import android.util.Base64
import com.jcraft.jsch.ChannelExec
import com.jcraft.jsch.ChannelSftp
import com.jcraft.jsch.ChannelShell
import com.jcraft.jsch.HostKey
import com.jcraft.jsch.HostKeyRepository
import com.jcraft.jsch.JSch
import com.jcraft.jsch.JSchException
import com.jcraft.jsch.KeyPair
import com.jcraft.jsch.Session
import com.jcraft.jsch.SftpException
import com.jcraft.jsch.UserInfo
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction
import java.security.MessageDigest

/**
 * Satu sambungan SSH: terminal dan SFTP. Dari Android hanya memakai Base64, jadi bisa diuji di laptop.
 * Identitas server harus sama dengan `expected` (sidik jari yang sudah disetujui pengguna), selain itu ditolak sebelum masuk.
 */
class SshSession(private val host: String, private val port: Int, private val user: String) {
  class Entry(val name: String, val dir: Boolean, val size: Long, val mtime: Long)

  /** Yang perlu ditanyakan ke pengguna sebelum bisa tersambung. */
  class Need(val what: String, val wrong: Boolean) : Exception()
  class UnknownHost(val fingerprint: String) : Exception()
  class Problem(message: String) : Exception(message)

  private var session: Session? = null
  private var shell: ChannelShell? = null
  private var input: OutputStream? = null
  private var ftp: ChannelSftp? = null
  private val out = StringBuilder()
  private val lock = Object()
  @Volatile private var ended = false
  private var cols = 48
  private var rows = 30

  companion object {
    private const val BUFFER = 500_000 // keluaran yang belum dibaca antarmuka; yang lebih lama dibuang

    /** Sama bentuknya dengan `ssh-keygen -lf`. */
    fun fingerprint(key: ByteArray): String = "SHA256:" + Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(key), Base64.NO_WRAP or Base64.NO_PADDING)
  }

  fun connect(password: String?, key: ByteArray?, passphrase: String?, expected: String?) {
    val jsch = JSch()
    if (key != null) {
      val pair = runCatching { KeyPair.load(jsch, key, null) }.getOrElse { throw Problem("Berkas ini bukan kunci privat SSH yang bisa dibaca") }
      val locked = pair.isEncrypted
      if (locked && (passphrase.isNullOrEmpty() || !pair.decrypt(passphrase))) throw Need("passphrase", !passphrase.isNullOrEmpty())
      pair.dispose()
      jsch.addIdentity("onelink", key, null, passphrase?.toByteArray())
    } else if (password.isNullOrEmpty()) throw Need("password", false)

    var seen: String? = null
    jsch.hostKeyRepository = object : HostKeyRepository {
      override fun check(host: String?, k: ByteArray): Int {
        seen = fingerprint(k)
        return if (seen == expected) HostKeyRepository.OK else HostKeyRepository.NOT_INCLUDED
      }
      override fun add(hostkey: HostKey?, ui: UserInfo?) {}
      override fun remove(host: String?, type: String?) {}
      override fun remove(host: String?, type: String?, key: ByteArray?) {}
      override fun getKnownHostsRepositoryID() = "onelink"
      override fun getHostKey(): Array<HostKey> = emptyArray()
      override fun getHostKey(host: String?, type: String?): Array<HostKey> = emptyArray()
    }
    val s = jsch.getSession(user, host, port)
    s.setConfig("StrictHostKeyChecking", "yes")
    s.setConfig("PreferredAuthentications", if (key != null) "publickey" else "password,keyboard-interactive")
    // Android lama belum punya X25519 dan Ed25519, jadi keduanya dari Bouncy Castle (sama dengan CloudServer)
    s.setConfig("xdh", "com.jcraft.jsch.bc.XDH")
    s.setConfig("ssh-ed25519", "com.jcraft.jsch.bc.SignatureEd25519")
    if (key == null) s.setPassword(password)
    s.serverAliveInterval = 15_000
    s.serverAliveCountMax = 3
    try {
      s.connect(15_000)
    } catch (e: JSchException) {
      s.disconnect()
      val found = seen
      if (found != null && found != expected) throw UnknownHost(found)
      if ("Auth" in e.message.orEmpty()) {
        if (key == null) throw Need("password", true)
        throw Problem("Server menolak kunci ini. Pasang kunci publiknya di authorized_keys server.")
      }
      throw Problem("Tidak bisa tersambung ke $host:$port")
    }
    session = s
  }

  private fun live() = session?.takeIf { it.isConnected } ?: throw Problem("Sambungan sudah terputus. Sambungkan lagi.")

  // ---------- Terminal ----------

  /** Shell dibuka saat terminal pertama kali dipakai, jadi File Manager saja tidak membukanya. */
  @Synchronized
  private fun openShell() {
    if (shell != null) return
    val channel = live().openChannel("shell") as ChannelShell
    channel.setPtyType("xterm-256color", cols, rows, 0, 0)
    val from = channel.inputStream.reader(Charsets.UTF_8) // huruf UTF-8 yang terpotong disambung di sini
    input = channel.outputStream
    channel.connect(15_000)
    shell = channel
    Thread {
      val buffer = CharArray(8192)
      runCatching {
        while (true) {
          val n = from.read(buffer)
          if (n < 0) break
          synchronized(lock) {
            out.append(buffer, 0, n)
            if (out.length > BUFFER) out.delete(0, out.length - BUFFER)
            lock.notifyAll()
          }
        }
      }
      ended = true
      synchronized(lock) { lock.notifyAll() }
    }.start()
  }

  /** Keluaran baru (menunggu paling lama satu detik), dan apakah shell sudah berakhir. */
  fun read(): Pair<String, Boolean> {
    if (!ended) openShell()
    synchronized(lock) {
      if (out.isEmpty() && !ended) lock.wait(1000)
    }
    Thread.sleep(16) // supaya keluaran terkumpul
    synchronized(lock) {
      val data = out.toString()
      out.setLength(0)
      return data to (data.isEmpty() && ended)
    }
  }

  fun write(data: String) {
    openShell()
    input?.apply { write(data.toByteArray()); flush() }
  }

  fun resize(c: Int, r: Int) {
    cols = c.coerceAtLeast(2)
    rows = r.coerceAtLeast(2)
    shell?.setPtySize(cols, rows, 0, 0)
  }

  // ---------- Perintah ----------

  /** Jalankan satu perintah, isi `input` lewat stdin. Hasil: keluaran (stdout dan stderr) dan kode keluar. */
  fun exec(command: String, input: String, timeoutMs: Long): Pair<String, Int> {
    val channel = live().openChannel("exec") as ChannelExec
    channel.setCommand(command)
    channel.inputStream = ByteArrayInputStream(input.toByteArray())
    val all = ByteArrayOutputStream()
    val sink = object : OutputStream() {
      @Synchronized override fun write(b: Int) { if (all.size() < BUFFER * 2) all.write(b) }
      @Synchronized override fun write(b: ByteArray, off: Int, len: Int) { if (all.size() < BUFFER * 2) all.write(b, off, len) }
    }
    channel.outputStream = sink
    channel.setErrStream(sink)
    channel.connect(15_000)
    try {
      val end = System.currentTimeMillis() + timeoutMs.coerceAtMost(3_600_000)
      while (!channel.isClosed) {
        if (System.currentTimeMillis() > end) throw Problem("Server tidak menjawab tepat waktu")
        Thread.sleep(50)
      }
      return synchronized(sink) { all.toByteArray() }.toString(Charsets.UTF_8) to channel.exitStatus
    } finally {
      channel.disconnect()
    }
  }

  // ---------- Tunnel ----------

  private val tunnels = HashMap<Int, Int>()

  /** Port di HP yang diteruskan lewat SSH ke port di server (hanya bisa dipakai dari HP ini). */
  @Synchronized
  fun tunnel(remote: Int): Int {
    if (remote !in 1..65535) throw Problem("Port tidak dikenal")
    return tunnels.getOrPut(remote) { live().setPortForwardingL("127.0.0.1", 0, "127.0.0.1", remote) }
  }

  // ---------- Edit dan salin ----------

  class Text(val text: String, val crlf: Boolean, val hash: String)

  private fun digest(bytes: ByteArray) = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it.toInt() and 0xff) }
  private fun bytesOf(c: ChannelSftp, path: String) = ByteArrayOutputStream().also { c.get(exact(path), it) }.toByteArray()

  /** Isi file teks untuk diedit. File biner atau terlalu besar ditolak, supaya tidak rusak saat disimpan. */
  fun readText(path: String, limit: Long): Text = files { c ->
    if (c.stat(exact(path)).size > limit) throw Problem("File ini terlalu besar untuk diedit di sini. Unduh saja.")
    val bytes = bytesOf(c, path)
    val text = runCatching {
      Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString()
    }.getOrNull()
    if (text == null || '\u0000' in text) throw Problem("Ini bukan file teks, jadi tidak bisa diedit di sini")
    val crlf = "\r\n" in text
    Text(if (crlf) text.replace("\r\n", "\n") else text, crlf, digest(bytes))
  }

  /** Simpan di tempatnya, jadi izin dan pemilik file tidak berubah. null kalau file di server sudah berubah. */
  fun writeText(path: String, text: String, crlf: Boolean, hash: String, force: Boolean): String? = files { c ->
    if (!force && digest(bytesOf(c, path)) != hash) return@files null
    val bytes = (if (crlf) text.replace("\n", "\r\n") else text).toByteArray()
    c.put(ByteArrayInputStream(bytes), exact(path))
    digest(bytes)
  }

  /** Salin satu berkas (dan catatan .info-nya) ke server lain, lewat perangkat ini. Tidak menimpa. */
  fun copyTo(other: SshSession, from: String, dir: String): String {
    val info = runCatching { files { c -> bytesOf(c, "$from.info") } }.getOrNull()
    return other.files { b ->
      val home = dir.ifEmpty { "${b.realpath(".").trimEnd('/')}/oneLink-backup" }
      if (!other.exists(b, other.exact(home))) { b.mkdir(other.exact(home)); b.chmod(448, other.exact(home)) }
      val name = from.substringAfterLast('/')
      val dot = name.indexOf('.').takeIf { it > 0 } ?: name.length
      var to = "$home/$name"
      var n = 1
      while (other.exists(b, other.exact(to))) to = "$home/${name.substring(0, dot)} (${n++})${name.substring(dot)}"
      // Keluaran satu sambungan langsung menjadi masukan sambungan lain, tanpa menyimpan di perangkat
      files { a -> a.get(exact(from)).use { b.put(it, other.exact(to)) } }
      b.chmod(384, other.exact(to))
      if (info != null) b.put(ByteArrayInputStream(info), other.exact("$to.info"))
      to
    }
  }

  // ---------- File ----------

  /** Satu pekerjaan SFTP pada satu waktu: kanalnya tidak aman dipakai bersamaan. */
  @Synchronized
  private fun <T> files(work: (ChannelSftp) -> T): T {
    try {
      val channel = ftp?.takeIf { it.isConnected } ?: (live().openChannel("sftp") as ChannelSftp).also { it.connect(15_000); ftp = it }
      return work(channel)
    } catch (e: SftpException) {
      throw Problem(when (e.id) {
        ChannelSftp.SSH_FX_PERMISSION_DENIED -> "Server menolak: tidak ada izin"
        ChannelSftp.SSH_FX_NO_SUCH_FILE -> "File atau folder itu sudah tidak ada"
        else -> "Server menolak perintah ini" // mis. folder yang belum kosong
      })
    }
  }

  private fun exists(c: ChannelSftp, path: String) = try {
    c.lstat(path)
    true
  } catch (e: SftpException) {
    if (e.id != ChannelSftp.SSH_FX_NO_SUCH_FILE) throw e
    false
  }

  fun list(dir: String): Pair<String, List<Entry>> = files { c ->
    val at = dir.ifEmpty { c.realpath(".") }
    val items = c.ls(exact(at)).filter { it.filename != "." && it.filename != ".." }.map { e ->
      // Tautan simbolik: yang dilihat tujuannya, supaya tautan ke folder bisa dibuka
      val real = if (e.attrs.isLink) runCatching { c.stat(exact("${at.trimEnd('/')}/${e.filename}")) }.getOrDefault(e.attrs) else e.attrs
      Entry(e.filename, real.isDir, real.size, (real.mTime.toLong() and 0xffffffffL) * 1000)
    }
    at to items
  }

  // Jalur diberikan apa adanya; JSch membaca * dan ? sebagai pola, jadi keduanya diberi garis miring terbalik
  private fun exact(path: String) = path.replace("\\", "\\\\").replace("*", "\\*").replace("?", "\\?")

  fun mkdir(path: String) = files { it.mkdir(exact(path)) }

  fun rename(from: String, to: String) = files { c ->
    if (exists(c, exact(to))) throw Problem("Nama itu sudah dipakai")
    c.rename(exact(from), exact(to))
  }

  fun delete(path: String, dir: Boolean) = files { if (dir) it.rmdir(exact(path)) else it.rm(exact(path)) }

  fun download(path: String, to: OutputStream) = files { it.get(exact(path), to) }

  /** Unggah tanpa pernah menimpa: "a.txt" menjadi "a (1).txt" jika sudah ada. */
  fun upload(from: InputStream, dir: String, name: String) = files { c ->
    val dot = name.lastIndexOf('.').takeIf { it > 0 } ?: name.length
    var path = "${dir.trimEnd('/')}/$name"
    var n = 1
    while (exists(c, exact(path))) path = "${dir.trimEnd('/')}/${name.substring(0, dot)} (${n++})${name.substring(dot)}"
    c.put(from, exact(path))
  }

  fun close() {
    runCatching { shell?.disconnect() }
    runCatching { ftp?.disconnect() }
    runCatching { session?.disconnect() }
    ended = true
    synchronized(lock) { lock.notifyAll() }
  }
}
