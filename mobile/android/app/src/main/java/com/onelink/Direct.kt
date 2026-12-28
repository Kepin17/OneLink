package com.onelink

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * OneDesk Cloud langsung dari server, saat laptop mati atau jauh. SFTP dan enkripsinya di CloudServer.kt dan CloudCrypt.kt.
 *
 * 1. Dipasang sekali dari laptop: pemiliknya menekan Set up di Pengaturan (dengan wajah atau kata sandi), lalu Pasang di HP.
 * 2. Kunci SSH HP dibuat di Android Keystore dan tidak bisa dikeluarkan dari HP. Yang dikirim hanya kunci publiknya.
 * 3. Kunci cloud dan alamat server datang dari laptop lewat sambungan yang terenkripsi, lalu disimpan terkunci dengan kunci lain di Keystore.
 * 4. Melupakan laptop menghapus semuanya. HP yang hilang dicabut dari server lewat Pengaturan di laptop.
 */
object Direct {
  private const val SSH = "onelink-cloud-ssh"
  private const val LOCK = "onelink-cloud-kunci"
  private const val IDLE_S = 60L
  private const val FRESH_MS = 20_000L

  private class Tree(val items: List<CloudServer.Item>, val space: Pair<Long, Long>?, val at: Long)

  @Volatile private var conf: JSONObject? = null
  @Volatile private var tree: Tree? = null
  // Unggahan besar memakai sambungannya sendiri, supaya daftar file tetap terbuka
  private val servers = HashMap<String, CloudServer>()
  private val closer = Executors.newSingleThreadScheduledExecutor()
  private val uses = HashMap<String, Int>()

  private fun prefs(context: Context) = context.getSharedPreferences("cloud-langsung", Context.MODE_PRIVATE)
  private fun small(context: Context) = File(context.cacheDir, "cloud-kecil")
  private val store: KeyStore get() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

  /** "" belum dipasang, "ready" menunggu izin di server, "works" sudah pernah berhasil. */
  fun state(context: Context): String = when {
    !prefs(context).contains("isi") -> ""
    prefs(context).getBoolean("works", false) -> "works"
    else -> "ready"
  }

  fun ready(context: Context) = state(context) == "works"

  // ---------- Memasang ----------

  /** Minta kunci ke laptop. Hasil: kalimat jika gagal, atau null. */
  fun setup(context: Context): String? {
    val public = runCatching { newKey() }.getOrElse { return "HP ini tidak bisa membuat kunci SSH" }
    val name = "${Build.MANUFACTURER} ${Build.MODEL}".trim().take(60)
    val r = DesktopLink.ask(context, "/cloud", JSONObject().put("do", "direct").put("pub", public).put("name", name).toString().toByteArray(), "cloud:", 60_000)
    val got = r.bytes?.let { runCatching { JSONObject(String(it)) }.getOrNull() }
    if (r.result != DesktopLink.Result.SENT || got == null || !got.has("key")) return Cloud.reason(r)
    keep(context, got)
    return null
  }

  private fun newKey(): String {
    store.deleteEntry(SSH)
    val maker = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore")
    maker.initialize(KeyGenParameterSpec.Builder(SSH, KeyProperties.PURPOSE_SIGN).setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1")).setDigests(KeyProperties.DIGEST_SHA256).build())
    maker.generateKeyPair()
    return "${EcIdentity.ALG} ${Base64.encodeToString(phoneKey().publicKeyBlob, Base64.NO_WRAP)}"
  }

  private fun lock(): SecretKey = (store.getKey(LOCK, null) as? SecretKey) ?: KeyGenerator.getInstance("AES", "AndroidKeyStore").run {
    init(KeyGenParameterSpec.Builder(LOCK, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build())
    generateKey()
  }

  private fun keep(context: Context, new: JSONObject) {
    val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, lock()) }
    val text = Base64.encodeToString(c.iv + c.doFinal(new.toString().toByteArray()), Base64.NO_WRAP)
    prefs(context).edit().putString("isi", text).putBoolean("works", false).apply()
    drop()
    conf = new
  }

  private fun setting(context: Context): JSONObject = conf ?: run {
    val raw = Base64.decode(prefs(context).getString("isi", null) ?: throw CloudServer.Problem("Akses langsung belum dipasang"), Base64.NO_WRAP)
    val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, lock(), GCMParameterSpec(128, raw, 0, 12)) }
    JSONObject(String(c.doFinal(raw, 12, raw.size - 12))).also { conf = it }
  }

  private fun drop() {
    synchronized(servers) { servers.values.toList().also { servers.clear() } }.forEach { it.close() }
    tree = null
    conf = null
  }

  fun forget(context: Context) {
    prefs(context).edit().clear().apply()
    runCatching { store.deleteEntry(SSH); store.deleteEntry(LOCK) }
    small(context).deleteRecursively()
    drop()
  }

  // ---------- Sambungan ----------

  internal fun <T> with(context: Context, line: String, work: (CloudServer) -> T): T {
    val c = setting(context)
    val server = synchronized(servers) {
      uses[line] = (uses[line] ?: 0) + 1
      servers.getOrPut(line) { CloudServer(c.getString("host"), c.getInt("port"), c.getString("known"), phoneKey(), CloudCrypt(c.getString("key"))) }
    }
    try {
      return work(server)
    } finally {
      // Sambungan ditutup setelah semenit tidak dipakai, supaya baterai dan servernya tidak menahan apa pun
      closer.schedule({ synchronized(servers) { uses[line] = (uses[line] ?: 1) - 1; if (uses[line] == 0) servers.remove(line) else null }?.close() }, IDLE_S, TimeUnit.SECONDS)
    }
  }

  @Synchronized
  private fun look(context: Context, fresh: Boolean = false): Tree {
    tree?.takeIf { !fresh && System.currentTimeMillis() - it.at < FRESH_MS }?.let { return it }
    val got = with(context, "lihat") { Tree(it.tree(), it.space(), System.currentTimeMillis()) }
    if (!ready(context)) prefs(context).edit().putBoolean("works", true).apply()
    tree = got
    return got
  }

  /** Kuota berbayar, misalnya data seluler. Foto kamera menunggu WiFi. */
  fun metered(context: Context) = (context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager).isActiveNetworkMetered

  // ---------- Permintaan tab Cloud ----------

  fun answer(context: Context, ask: JSONObject): JSONObject = try {
    when (ask.optString("do")) {
      "names" -> names(context)
      "thumbs" -> thumbs(context, ask.getJSONArray("ids"))
      else -> JSONObject().put("problem", "Ini butuh laptop yang tersambung")
    }
  } catch (e: CloudServer.Problem) {
    JSONObject().put("problem", e.message).put("offline", e.away)
  } catch (e: Exception) {
    JSONObject().put("problem", "Cloud tidak bisa dibuka: ${e.message ?: e.javaClass.simpleName}")
  }

  private fun names(context: Context): JSONObject {
    val t = look(context)
    val list = JSONArray()
    t.items.take(5000).forEach { list.put(JSONObject().put("id", "awan/${it.rel}").put("name", it.rel.substringAfterLast('/')).put("size", it.size).put("at", it.at)) }
    val photos = t.items.filter { it.rel.startsWith("$CAMERA/") }
    val gb = setting(context).optInt("gb", 20)
    // Sistem berkas sedikit lebih kecil dari ruangnya. Angka dari laptop dipakai selama masih cocok
    val now = t.space?.second?.let { Math.round(it / 1073741824.0 / 0.977).toInt() } ?: gb
    return JSONObject().put("names", list).put("on", true).put("direct", true).put("gb", if (kotlin.math.abs(now - gb) * 10 <= gb) gb else now)
      .put("used", t.space?.first ?: t.items.sumOf { it.size }).put("camera", JSONObject().put("count", photos.size).put("at", photos.maxOfOrNull { it.at } ?: 0))
  }

  /** Gambar kecil yang sudah ada di dalam foto kamera, jadi fotonya tidak perlu diunduh utuh. Tanpa itu tampil ikonnya. */
  private fun thumbs(context: Context, ids: JSONArray): JSONObject {
    val out = JSONObject()
    val all = look(context).items.associateBy { "awan/${it.rel}" }
    for (i in 0 until minOf(ids.length(), 24)) {
      val item = all[ids.getString(i)] ?: continue
      val kept = File(small(context).also { it.mkdirs() }, Store.hmac("kecil", "${item.rel}|${item.size}|${item.at}".toByteArray()).take(32))
      if (!kept.isFile) {
        if (!Regex("\\.(jpe?g|png|webp|heic|heif)$", RegexOption.IGNORE_CASE).containsMatchIn(item.rel)) continue
        val whole = item.size <= 400_000
        val start = ByteArrayOutputStream()
        with(context, "lihat") { it.start(item, if (whole) Long.MAX_VALUE else 1, start) }
        kept.writeBytes(runCatching { shrink(start.toByteArray(), whole) }.getOrNull() ?: ByteArray(0)) // kosong berarti memang tidak ada
      }
      if (kept.length() > 0) out.put(ids.getString(i), Base64.encodeToString(kept.readBytes(), Base64.NO_WRAP))
    }
    return JSONObject().put("thumbs", out)
  }

  private fun shrink(bytes: ByteArray, whole: Boolean): ByteArray? {
    val exif = runCatching { ExifInterface(bytes.inputStream()) }.getOrNull()
    val source = exif?.takeIf { it.hasThumbnail() }?.thumbnail ?: if (whole) bytes else return null
    val box = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(source, 0, source.size, box)
    var step = 1
    while (maxOf(box.outWidth, box.outHeight) / (step * 2) >= 360) step *= 2
    val picture = BitmapFactory.decodeByteArray(source, 0, source.size, BitmapFactory.Options().apply { inSampleSize = step }) ?: return null
    val turn = exif?.rotationDegrees ?: 0
    val right = if (turn == 0) picture else Bitmap.createBitmap(picture, 0, 0, picture.width, picture.height, Matrix().apply { postRotate(turn.toFloat()) }, true)
    return ByteArrayOutputStream().also { right.compress(Bitmap.CompressFormat.JPEG, 82, it) }.toByteArray()
  }

  private val ExifInterface.rotationDegrees get() = when (getAttributeInt(ExifInterface.TAG_ORIENTATION, 1)) { 3 -> 180; 6 -> 90; 8 -> 270; else -> 0 }

  // ---------- Mengambil dan mengirim ----------

  fun fetch(context: Context, id: String, size: Long, at: Long, to: File) {
    val rel = id.removePrefix("awan/")
    val match = { t: Tree -> t.items.firstOrNull { it.rel == rel } }
    // Kiriman HP pindah tempat setelah diambil laptop, jadi daftarnya dibaca sekali lagi sebelum menyerah
    val item = match(look(context)) ?: match(look(context, fresh = true)) ?: throw CloudServer.Problem("Berkas ini sudah tidak ada di server")
    if (item.size != size || item.at != at) throw CloudServer.Problem("Berkas ini baru saja berubah. Muat ulang, lalu coba lagi.")
    with(context, "ambil") { s -> to.outputStream().use { s.read(item, it) } }
  }

  /** Hasil sama dengan DesktopLink.upload. Alasan penolakan ada di Problem. */
  fun put(context: Context, uri: Uri, name: String, folder: String, size: Long, at: Long, camera: Boolean) {
    val clean = name.replace(Regex("[\\u0000-\\u001f<>:\"|?*\\\\/]"), "_").trim().trimStart('.').trim().ifEmpty { "berkas" }
    val dot = clean.lastIndexOf('.').takeIf { it > 0 && clean.length - it <= 12 } ?: clean.length
    var stem = clean.substring(0, dot)
    while ((stem + clean.substring(dot)).toByteArray().size > 130) stem = stem.dropLast(1) // nama terenkripsi lebih panjang, dan batas server 255
    val place = if (camera) CAMERA else folder.trim('/')
    val rel = (if (place.isEmpty()) "" else "$place/") + stem + clean.substring(dot)
    val items = look(context).items
    if (at > 0 && items.any { it.rel == rel && it.size == size && it.at == at }) return // sudah terkirim sebelum sempat dicatat
    val sent = with(context, "kirim") { s -> context.contentResolver.openInputStream(uri)!!.use { s.put(it, rel, size, at, items.map { i -> i.rel }.toSet()) } }
    synchronized(this) { tree = tree?.let { Tree(listOf(sent) + it.items, it.space, it.at) } }
  }

  /** Tanda tangan dibuat di Keystore, jadi kunci pribadinya tidak pernah masuk ke memori app. */
  private fun phoneKey() = EcIdentity(store.getCertificate(SSH).publicKey as ECPublicKey) { data ->
    Signature.getInstance("SHA256withECDSA").run { initSign(store.getKey(SSH, null) as PrivateKey); update(data); sign() }
  }

  private const val CAMERA = "Foto HP" // sama dengan CAMERA di awan_hp.py
}
