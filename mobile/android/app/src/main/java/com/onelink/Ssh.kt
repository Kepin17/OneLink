package com.onelink

import android.content.Context
import android.hardware.biometrics.BiometricManager
import android.os.Build
import android.net.Uri
import android.provider.OpenableColumns
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.security.KeyStore
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Halaman SSH di HP: satu permintaan JSON `{op, ...}` menjadi satu jawaban JSON, sama bentuknya dengan di laptop (electron/ssh.js).
 * Sambungan tetap hidup selama app hidup. Kunci privat, kata sandi, frasa sandi, dan token disimpan terenkripsi dengan kunci di
 * Android Keystore; kunci privat tidak pernah dikirim kembali ke antarmuka. Server yang "dikunci sidik jari" memakai kunci Keystore
 * yang baru terbuka setelah pengguna memverifikasi diri.
 */
object Ssh {
  private const val LOCK = "onelink-ssh"
  private const val BIO = "onelink-ssh-bio"
  private class Live(val server: String, val link: SshSession, val login: JSONObject)
  private val sessions = ConcurrentHashMap<String, Live>()

  private fun prefs(context: Context) = context.getSharedPreferences("ssh", Context.MODE_PRIVATE)
  private fun load(context: Context): List<JSONObject> = JSONArray(prefs(context).getString("servers", "[]")).let { a -> (0 until a.length()).map { a.getJSONObject(it) } }
  private fun store(context: Context, list: List<JSONObject>) = prefs(context).edit().putString("servers", JSONArray(list).toString()).apply()

  /** `bio`: kunci yang hanya bisa dipakai 30 detik setelah sidik jari atau kunci layar diverifikasi. */
  private fun lockKey(bio: Boolean): SecretKey {
    val alias = if (bio) BIO else LOCK
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(alias, null) as? SecretKey)?.let { return it }
    val maker = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256)
    if (bio) {
      spec.setUserAuthenticationRequired(true)
      if (Build.VERSION.SDK_INT >= 30) spec.setUserAuthenticationParameters(30, KeyProperties.AUTH_BIOMETRIC_STRONG or KeyProperties.AUTH_DEVICE_CREDENTIAL)
      else @Suppress("DEPRECATION") spec.setUserAuthenticationValidityDurationSeconds(30)
    }
    maker.init(spec.build())
    return maker.generateKey()
  }

  private fun seal(text: String, bio: Boolean = false): String {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, lockKey(bio)) }
    return Base64.encodeToString(cipher.iv + cipher.doFinal(text.toByteArray()), Base64.NO_WRAP)
  }

  private fun open(sealed: String, bio: Boolean = false): ByteArray {
    val bytes = Base64.decode(sealed, Base64.NO_WRAP)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, lockKey(bio), GCMParameterSpec(128, bytes, 0, 12)) }
    return cipher.doFinal(bytes, 12, bytes.size - 12)
  }

  /** Verifikasi sidik jari bisa dipakai di HP ini (Android 10 ke atas, dan sudah ada sidik jari atau sejenisnya). */
  private fun canLock(context: Context) = Build.VERSION.SDK_INT >= 29 &&
    @Suppress("DEPRECATION") (context.getSystemService(BiometricManager::class.java)?.canAuthenticate() == BiometricManager.BIOMETRIC_SUCCESS)

  /** Nama server jika permintaan ini butuh sidik jari dulu, null jika tidak. */
  fun needsUnlock(context: Context, r: JSONObject): String? {
    val servers = load(context)
    return when (r.getString("op")) {
      "connect", "remove" -> servers.firstOrNull { it.getString("id") == r.optString("id") }?.takeIf { it.optBoolean("lock") }?.getString("name")
      "save" -> r.optJSONObject("profile")?.let { p ->
        val old = servers.firstOrNull { it.getString("id") == p.optString("id") }
        if (p.optBoolean("lock") || old?.optBoolean("lock") == true) p.optString("name").ifEmpty { p.optString("host") } else null
      }
      else -> null
    }
  }

  private fun list(context: Context) = JSONObject().put("canLock", canLock(context)).put("profiles", JSONArray(load(context).map { p ->
    JSONObject(p.toString()).apply { remove("sealed"); remove("fingerprint"); remove("secrets"); put("hasKey", p.has("sealed")) }
  }))

  private fun save(context: Context, input: JSONObject): JSONObject {
    val all = load(context)
    val old = all.firstOrNull { it.getString("id") == input.optString("id") }
    val host = input.optString("host").trim()
    val user = input.optString("user").trim()
    val port = input.optString("port").trim().toIntOrNull() ?: 0
    // Antarmuka sudah memeriksa isian; ini penjaga terakhir
    if (host.isEmpty() || user.isEmpty() || port !in 1..65535) throw SshSession.Problem("Isian server belum lengkap")
    val p = JSONObject().put("id", old?.getString("id") ?: UUID.randomUUID().toString())
      .put("name", input.optString("name").trim().ifEmpty { host }).put("host", host).put("port", port).put("user", user)
      .put("auth", if (input.optString("auth") == "password") "password" else "key").put("keyName", input.optString("keyName"))
    val key = input.optString("key").trim()
    val lock = p.getString("auth") == "key" && input.optBoolean("lock") && canLock(context)
    val before = old?.optString("sealed")?.ifEmpty { null }
    val wasLocked = old?.optBoolean("lock") == true
    // Kunci dibuka lalu dikunci ulang hanya jika cara menguncinya berubah
    val sealed = when {
      key.isNotEmpty() -> seal(key + "\n", lock)
      before != null && lock != wasLocked -> seal(String(open(before, wasLocked)), lock)
      else -> before
    }
    if (p.getString("auth") == "key") p.put("sealed", sealed ?: throw SshSession.Problem("Pilih berkas kunci SSH."))
    p.put("lock", lock)
    old?.optJSONArray("commands")?.let { p.put("commands", it) }
    old?.optJSONObject("secrets")?.let { p.put("secrets", it) }
    // Alamat atau port lain berarti server lain: identitasnya ditanyakan lagi
    if (old != null && old.optString("host") == host && old.optInt("port") == port) p.put("fingerprint", old.optString("fingerprint"))
    store(context, if (old == null) all + p else all.map { if (it.getString("id") == p.getString("id")) p else it })
    return list(context).put("id", p.getString("id"))
  }

  private fun drop(session: String) {
    sessions.remove(session)?.link?.close()
  }

  private fun get(session: String) = sessions[session] ?: throw SshSession.Problem("Sambungan sudah terputus. Sambungkan lagi.")
  private fun edit(context: Context, id: String, change: (JSONObject) -> Unit) = store(context, load(context).map { if (it.getString("id") == id) it.also(change) else it })

  private fun secretOf(p: JSONObject, name: String) = p.optJSONObject("secrets")?.optString(name)?.ifEmpty { null }?.let { runCatching { String(open(it)) }.getOrNull() } ?: ""
  private fun setSecret(context: Context, id: String, name: String, value: String) = edit(context, id) {
    val secrets = it.optJSONObject("secrets") ?: JSONObject()
    if (value.isEmpty()) secrets.remove(name) else secrets.put(name, seal(value))
    it.put("secrets", secrets)
  }

  private fun connect(context: Context, r: JSONObject): JSONObject {
    val id = r.getString("id")
    val p = load(context).firstOrNull { it.getString("id") == id } ?: throw SshSession.Problem("Server ini sudah dihapus")
    val password = r.optString("password").ifEmpty { secretOf(p, "password") }
    val passphrase = r.optString("passphrase").ifEmpty { secretOf(p, "passphrase") }
    val byKey = p.getString("auth") == "key"
    val expected = r.optString("trust").ifEmpty { p.optString("fingerprint") }
    val link = SshSession(p.getString("host"), r.optInt("port").takeIf { it > 0 } ?: p.getInt("port"), p.getString("user"))
    try {
      link.connect(password.ifEmpty { null }, if (byKey) open(p.getString("sealed"), p.optBoolean("lock")) else null, passphrase.ifEmpty { null }, expected.ifEmpty { null })
    } catch (e: SshSession.Need) {
      if (e.wrong) setSecret(context, id, e.what, "") // yang tersimpan sudah tidak berlaku
      return JSONObject().put("need", e.what).put("wrong", e.wrong)
    } catch (e: SshSession.UnknownHost) {
      return JSONObject().put("hostKey", JSONObject().put("fingerprint", e.fingerprint).put("changed", p.optString("fingerprint").isNotEmpty()))
    }
    if (expected != p.optString("fingerprint")) store(context, load(context).map { if (it.getString("id") == id) it.put("fingerprint", expected) else it })
    if (r.optBoolean("remember", true)) for (name in listOf("password", "passphrase")) r.optString(name).let { if (it.isNotEmpty()) setSecret(context, id, name, it) }
    val session = UUID.randomUUID().toString()
    sessions[session] = Live(id, link, JSONObject(r.toString()).apply { remove("trust") })
    return JSONObject().put("session", session)
  }

  /** Permintaan biasa. Memilih berkas (pickKey, upload) lewat OneLinkModule karena butuh layar pemilih. */
  fun handle(context: Context, r: JSONObject): JSONObject {
    when (r.getString("op")) {
      "list" -> return list(context)
      "save" -> return save(context, r.getJSONObject("profile"))
      "remove" -> {
        val id = r.getString("id")
        sessions.filterValues { it.server == id }.keys.forEach(::drop)
        store(context, load(context).filter { it.getString("id") != id })
        return list(context)
      }
      "connect" -> return connect(context, r)
      "close" -> { drop(r.getString("session")); return JSONObject() }
    }
    val live = get(r.getString("session"))
    val link = live.link
    val done = JSONObject()
    when (r.getString("op")) {
      "read" -> link.read().let { (data, closed) -> done.put("data", data).put("closed", closed) }
      "write" -> link.write(r.getString("data"))
      "resize" -> link.resize(r.getInt("cols"), r.getInt("rows"))
      "exec" -> link.exec(r.getString("command"), r.optString("input"), r.optLong("timeout", 30_000)).let { (text, code) -> done.put("text", text).put("code", code) }
      "commands" -> {
        edit(context, live.server) { it.put("commands", r.getJSONArray("commands")) } // sudah dirapikan antarmuka
        return list(context)
      }
      // Sambungan baru dengan login yang sama, untuk memastikan server masih bisa dimasuki setelah pengaturannya diubah
      "probe" -> {
        val made = connect(context, JSONObject(live.login.toString()).put("port", r.getInt("port")))
        if (!made.has("session")) throw SshSession.Problem("Login percobaan gagal")
        edit(context, live.server) { it.put("port", r.getInt("port")) }
        return made
      }
      "secret" -> {
        val name = r.getString("name")
        val p = load(context).firstOrNull { it.getString("id") == live.server } ?: throw SshSession.Problem("Server ini sudah dihapus")
        if (!r.has("value")) done.put("value", secretOf(p, name)) else setSecret(context, live.server, name, r.getString("value"))
      }
      "tunnel" -> done.put("port", link.tunnel(r.getInt("port")))
      "copy" -> done.put("saved", link.copyTo(get(r.getString("to")).link, r.getString("path"), r.optString("dir")))
      "ls" -> link.list(r.optString("path")).let { (path, items) ->
        done.put("path", path).put("items", JSONArray(items.map { JSONObject().put("name", it.name).put("dir", it.dir).put("size", it.size).put("mtime", it.mtime) }))
      }
      "readFile" -> link.readText(r.getString("path"), 512 * 1024).let { done.put("text", it.text).put("crlf", it.crlf).put("hash", it.hash) }
      "writeFile" -> {
        val hash = link.writeText(r.getString("path"), r.getString("text"), r.optBoolean("crlf"), r.optString("hash"), r.optBoolean("force"))
        if (hash == null) done.put("changed", true) else done.put("hash", hash)
      }
      "mkdir" -> link.mkdir(r.getString("path"))
      "rename" -> link.rename(r.getString("path"), r.getString("to"))
      "delete" -> link.delete(r.getString("path"), r.optBoolean("dir"))
      "download" -> {
        val name = r.getString("path").substringAfterLast('/').replace(Regex("[\\u0000-\\u001f<>:\"|?*\\\\]"), "_").ifEmpty { "berkas" }
        if (!IncomingFiles.toDownloads(context, name) { link.download(r.getString("path"), it) }) throw SshSession.Problem("Unduhan gagal")
        done.put("saved", "Download/$name")
      }
      else -> throw SshSession.Problem("Permintaan SSH tidak dikenal")
    }
    return done
  }

  private fun nameOf(context: Context, uri: Uri): String =
    context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }
      ?.substringAfterLast('/') ?: "berkas"

  /** Berkas kunci yang dipilih pengguna. Kunci privat itu kecil; yang besar pasti bukan kunci. */
  fun readKey(context: Context, uri: Uri): JSONObject {
    val bytes = context.contentResolver.openInputStream(uri)!!.use { it.readNBytesCompat(65_536) }
    val text = String(bytes)
    if (bytes.size >= 65_536 || "PRIVATE KEY" !in text) throw SshSession.Problem("Berkas ini bukan kunci privat SSH. Pilih yang tanpa akhiran .pub.")
    return JSONObject().put("key", text).put("keyName", nameOf(context, uri))
  }

  private fun java.io.InputStream.readNBytesCompat(limit: Int): ByteArray {
    val out = java.io.ByteArrayOutputStream()
    val buffer = ByteArray(4096)
    while (out.size() < limit) {
      val n = read(buffer, 0, minOf(buffer.size, limit - out.size()))
      if (n < 0) break
      out.write(buffer, 0, n)
    }
    return out.toByteArray()
  }

  fun upload(context: Context, session: String, dir: String, uris: List<Uri>): JSONObject {
    val link = get(session).link
    uris.forEach { uri -> context.contentResolver.openInputStream(uri)!!.use { link.upload(it, dir, nameOf(context, uri)) } }
    return JSONObject().put("count", uris.size)
  }

  /** Galat menjadi {error} supaya antarmuka bisa menampilkannya. */
  fun answer(work: () -> JSONObject): String = try {
    work().toString()
  } catch (e: SshSession.Problem) {
    JSONObject().put("error", e.message).toString()
  } catch (e: Exception) {
    JSONObject().put("error", "SSH gagal: ${e.message ?: e.javaClass.simpleName}").toString()
  }
}
