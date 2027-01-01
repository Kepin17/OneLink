package com.onelink

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.database.ContentObserver
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * OneDesk Cloud di HP. Lewat laptop (POST /cloud dan /cloud-file) selama terjangkau. Jika tidak, langsung dari server lewat Direct.kt,
 * setelah aksesnya dipasang dari laptop.
 *
 * 1. Antrean unggahan: file yang dipilih pengguna dicatat di pengaturan app, foto kamera dibaca langsung dari galeri HP.
 *    Keduanya bertahan walau app ditutup atau HP dimulai ulang, dan dilanjutkan saat laptop terjangkau lagi.
 * 2. Foto dan file di HP hanya dibaca. Tidak ada yang dihapus dari HP.
 * 3. File dari cloud diambil sepotong demi sepotong, jadi besarnya tidak dibatasi memori HP.
 *
 * Pemantau kamera dijalankan oleh layanan yang sama dengan ShotWatch: NotifyService dan LanService.
 */
object Cloud {
  private const val PART = 8 * 1024 * 1024 // sama dengan CLOUD_PART di onedesk.js
  private const val RETRY_MS = 20_000L
  private const val REFUSED_MS = 600_000L // setelah ditolak, supaya foto yang sama tidak dikirim percuma terus menerus

  private class Item(val uri: Uri, val name: String, val size: Long, val folder: String, val at: Long, val camera: Long?)

  private val worker = Executors.newSingleThreadExecutor()
  private val running = AtomicBoolean(false)
  private val refused = HashMap<String, Int>() // yang pernah ditolak dicoba paling akhir, supaya tidak menahan yang lain
  private var observer: ContentObserver? = null
  private var thread: HandlerThread? = null
  @Volatile private var lastTry = 0L
  @Volatile private var rest = RETRY_MS
  @Volatile private var sending: String? = null
  @Volatile private var error: String? = null

  /** Dihapus saat laptop dilupakan (forget), jadi antrean dan nama file tidak ikut ke laptop berikutnya. */
  private fun prefs(context: Context): SharedPreferences = context.getSharedPreferences("cloud", Context.MODE_PRIVATE)
  private fun keepFile(context: Context) = File(context.filesDir, "cloud-names.json")

  // ---------- Antrean ----------

  private fun allowed(context: Context): Boolean = ShotWatch.allowed(context)

  /** Foto kamera baru sejak dinyalakan yang belum terkirim, yang lama lebih dulu. */
  private fun photos(context: Context): List<Item> {
    val p = prefs(context)
    if (!p.getBoolean("camera", false) || !allowed(context)) return emptyList()
    val modern = Build.VERSION.SDK_INT >= 29
    @Suppress("DEPRECATION")
    val place = if (modern) MediaStore.Images.Media.RELATIVE_PATH else MediaStore.Images.Media.DATA
    val cols = arrayOf(MediaStore.Images.Media._ID, MediaStore.Images.Media.DISPLAY_NAME, MediaStore.Images.Media.SIZE, MediaStore.Images.Media.DATE_MODIFIED, place)
    val where = "${MediaStore.Images.Media.DATE_ADDED} >= ? AND $place LIKE ?" + if (modern) " AND ${MediaStore.Images.Media.IS_PENDING} = 0" else ""
    val out = mutableListOf<Item>()
    runCatching {
      context.contentResolver.query(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cols, where,
        arrayOf(p.getLong("since", 0).toString(), if (modern) "DCIM/%" else "%/DCIM/%"), "${MediaStore.Images.Media._ID} ASC")?.use { c ->
        while (c.moveToNext()) {
          val id = c.getLong(0)
          val name = c.getString(1) ?: "foto.jpg"
          if (p.contains("sent:$id") || ShotWatch.isScreenshot(name, c.getString(4) ?: "")) continue
          out += Item(ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id), name, c.getLong(2), "", c.getLong(3), id)
        }
      }
    }
    return out
  }

  private fun picked(context: Context): List<Item> {
    val list = runCatching { JSONArray(prefs(context).getString("queue", "[]")) }.getOrDefault(JSONArray())
    return (0 until list.length()).map { list.getJSONObject(it) }
      .map { Item(Uri.parse(it.getString("uri")), it.getString("name"), it.optLong("size"), it.optString("folder"), it.optLong("at"), null) }
  }

  @Synchronized
  private fun save(context: Context, items: List<Item>) {
    val list = JSONArray()
    items.forEach { list.put(JSONObject().put("uri", it.uri.toString()).put("name", it.name).put("size", it.size).put("folder", it.folder).put("at", it.at)) }
    prefs(context).edit().putString("queue", list.toString()).apply()
  }

  /** File yang dipilih pengguna masuk antrean, lalu langsung dicoba dikirim. */
  fun add(context: Context, uris: List<Uri>, folder: String) {
    val fresh = uris.map { uri ->
      // Izin membaca harus tetap berlaku setelah app ditutup
      runCatching { context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) }
      val (name, size) = DesktopLink.describe(context, uri)
      Item(uri, name, maxOf(size, 0), folder, 0, null)
    }
    synchronized(this) { save(context, picked(context).filter { o -> fresh.none { it.uri == o.uri && it.folder == o.folder } } + fresh) }
    kick(context, force = true)
  }

  /** Keluarkan satu file dari antrean. Filenya di HP tidak disentuh. */
  @Synchronized
  fun cancel(context: Context, uri: String) {
    val left = picked(context).filter { it.uri.toString() != uri }
    save(context, left)
    runCatching { context.contentResolver.releasePersistableUriPermission(Uri.parse(uri), Intent.FLAG_GRANT_READ_URI_PERMISSION) }
  }

  /** Coba kirim yang menunggu. Aman dipanggil sesering apa pun. */
  fun kick(context: Context, force: Boolean = false) {
    val app = context.applicationContext
    if (Store(app).token == null) return
    if (!force && SystemClock.elapsedRealtime() - lastTry < rest) return
    if (!running.compareAndSet(false, true)) return
    lastTry = SystemClock.elapsedRealtime()
    worker.execute {
      try {
        drain(app)
      } catch (e: Throwable) { // termasuk kehabisan memori: antreannya tetap tersimpan
        error = "Unggahan terhenti: ${e.message ?: e.javaClass.simpleName}"
      } finally {
        sending = null
        running.set(false)
      }
    }
  }

  private fun drain(context: Context) {
    rest = RETRY_MS
    if (picked(context).isEmpty() && (BtLink.active || photos(context).isEmpty())) return
    // Tanya dulu dengan permintaan kecil, daripada mengirim foto utuh ke cloud yang belum tersambung
    val hello = DesktopLink.ask(context, "/cloud", "{\"do\":\"list\"}".toByteArray(), "cloud:", 60_000)
    if (hello.result == DesktopLink.Result.NOT_PAIRED) return
    val direct = hello.result == DesktopLink.Result.UNREACHABLE
    if (direct && !Direct.ready(context)) return
    // Foto menunggu WiFi. File yang dipilih sendiri tetap dikirim lewat data seluler
    val photosToo = if (direct) !Direct.metered(context) else !BtLink.active
    if (direct) Unit else if (hello.bytes == null || !JSONObject(String(hello.bytes)).optBoolean("on")) {
      error = if (hello.bytes == null) reason(hello) else "Olyzano Cloud belum tersambung di laptop"
      rest = REFUSED_MS
      return
    }
    val tried = HashSet<String>()
    var no = 0
    while (no < 3) {
      // Bluetooth sekitar 100 KB per detik, jadi foto kamera menunggu WiFi atau kabel
      val waiting = picked(context) + if (photosToo) photos(context) else emptyList()
      val item = waiting.filter { it.uri.toString() + it.folder !in tried }.minByOrNull { refused[it.uri.toString()] ?: 0 } ?: break
      val key = item.uri.toString()
      tried += key + item.folder
      if (runCatching { context.contentResolver.openInputStream(item.uri)?.close() ?: throw java.io.IOException("kosong") }.isFailure) {
        // Sudah dihapus atau dipindah di HP. Foto kamera hilang sendiri dari daftar galeri
        if (item.camera == null) { cancel(context, key); error = "${item.name} sudah tidak bisa dibaca di HP" }
        continue
      }
      sending = item.name
      val label = JSONObject().put("name", item.name).put("folder", item.folder).put("at", item.at).put("camera", item.camera != null).toString()
      var why: String? = null
      val result = if (!direct) DesktopLink.upload(context, item.uri, "cloud-file", label).also { why = DesktopLink.lastError }
        else try {
          Direct.put(context, item.uri, item.name, item.folder, item.size, item.at, item.camera != null)
          DesktopLink.Result.SENT
        } catch (e: CloudServer.Problem) {
          why = e.message
          if (e.away) DesktopLink.Result.UNREACHABLE else DesktopLink.Result.REJECTED
        }
      when (result) {
        DesktopLink.Result.SENT -> {
          error = null
          refused.remove(key)
          // ponytail: satu tanda per foto terkirim. Pakai SQLite jika sudah puluhan ribu
          if (item.camera != null) prefs(context).edit().putBoolean("sent:${item.camera}", true).apply() else cancel(context, key)
        }
        DesktopLink.Result.REJECTED -> {
          no++
          rest = REFUSED_MS
          refused[key] = (refused[key] ?: 0) + 1
          error = why ?: "${item.name} ditolak"
        }
        else -> return // tidak terjangkau: sisanya menunggu
      }
    }
  }

  /** Keadaan untuk tab Cloud. */
  fun state(context: Context): String {
    val all = picked(context) + photos(context)
    val list = JSONArray()
    all.take(30).forEach { list.put(JSONObject().put("name", it.name).put("size", it.size).put("uri", it.uri.toString()).put("camera", it.camera != null)) }
    return JSONObject().put("camera", prefs(context).getBoolean("camera", false)).put("allowed", allowed(context))
      .put("waiting", list).put("count", all.size).put("bytes", all.sumOf { it.size }).put("sending", sending).put("error", error).put("direct", Direct.state(context)).toString()
  }

  // ---------- Pemantau foto kamera ----------

  /** Hanya foto yang diambil setelah dinyalakan yang ikut, supaya galeri lama tidak memenuhi cloud. */
  fun setCamera(context: Context, on: Boolean) {
    val p = prefs(context)
    val edit = p.edit().putBoolean("camera", on)
    if (on && !p.getBoolean("camera", false)) {
      p.all.keys.filter { it.startsWith("sent:") }.forEach { edit.remove(it) }
      edit.putLong("since", System.currentTimeMillis() / 1000)
    }
    edit.apply()
    sync(context)
  }

  /** Mulai atau berhenti memantau galeri menurut sakelar dan izin; aman dipanggil berkali-kali. */
  @Synchronized
  fun sync(context: Context) {
    val app = context.applicationContext
    val want = prefs(app).getBoolean("camera", false) && allowed(app)
    if (want && observer == null) {
      val t = HandlerThread("oneLink-cloud").also { it.start() }
      val handler = Handler(t.looper)
      val o = object : ContentObserver(handler) {
        override fun onChange(selfChange: Boolean, uri: Uri?) {
          handler.removeCallbacksAndMessages(null)
          handler.postDelayed({ kick(app, force = true) }, 2000) // foto selesai ditulis dulu
        }
      }
      app.contentResolver.registerContentObserver(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, true, o)
      observer = o
      thread = t
    } else if (!want && observer != null) {
      observer?.let { app.contentResolver.unregisterContentObserver(it) }
      observer = null
      thread?.quitSafely()
      thread = null
    }
    kick(app)
  }

  fun forget(context: Context) {
    picked(context).forEach { cancel(context, it.uri.toString()) }
    prefs(context).edit().clear().apply()
    keepFile(context).delete()
    File(context.cacheDir, "cloud").deleteRecursively()
    Links.cancel()
    Direct.forget(context)
    error = null
    sync(context)
  }

  // ---------- Daftar terakhir, untuk dicari saat laptop tidak terhubung ----------

  fun keep(context: Context, text: String) {
    runCatching { keepFile(context).writeText(text) }
  }

  fun kept(context: Context): String? = runCatching { keepFile(context).readText() }.getOrNull()

  // ---------- Mengambil file ----------

  /** Ambil file ke penyimpanan sementara app. Hasil: file, atau alasan gagal. */
  internal fun fetch(context: Context, id: String, name: String, size: Long, at: Long): Pair<File?, String?> {
    val home = File(context.cacheDir, "cloud")
    // Yang diambil kemarin dan sebelumnya dibersihkan
    home.listFiles()?.filter { System.currentTimeMillis() - it.lastModified() > 86_400_000 }?.forEach { it.deleteRecursively() }
    val safe = name.substringAfterLast('/').replace(Regex("[\\u0000-\\u001f<>:\"|?*\\\\]"), "_").trim('.', ' ').take(120).ifEmpty { "file" }
    val dir = File(home, Store.hmac("cloud", "$id|$size|$at".toByteArray()).take(24)).also { it.mkdirs() }
    val done = File(dir, safe)
    if (done.isFile && done.length() == size) return done to null
    if (context.cacheDir.usableSpace < size + 50_000_000) return null to "Ruang di HP tidak cukup"
    val part = File(dir, "potongan")
    // Tanpa laptop, atau lewat Bluetooth yang pelan, file cloud diambil langsung dari server
    if (id.startsWith("awan/") && Direct.ready(context) && (LinkWatch.state != "connected" || BtLink.active)) {
      try {
        Direct.fetch(context, id, size, at, part)
      } catch (e: CloudServer.Problem) {
        return null to e.message
      }
      return if (part.length() == size && part.renameTo(done)) done to null else null to "File tidak terkirim utuh. Coba lagi."
    }
    part.outputStream().use { out ->
      var from = 0L
      while (from < size) {
        val ask = JSONObject().put("do", "get").put("id", id).put("size", size).put("at", at).put("from", from)
        val r = DesktopLink.ask(context, "/cloud", ask.toString().toByteArray(), "cloud:", 120_000)
        val bytes = r.bytes
        if (r.result != DesktopLink.Result.SENT || bytes == null) return null to reason(r)
        if (bytes.size.toLong() != minOf(PART.toLong(), size - from)) return null to "File tidak terkirim utuh. Coba lagi."
        out.write(bytes)
        from += bytes.size
      }
    }
    return if (part.renameTo(done)) done to null else null to "File tidak bisa disimpan di HP"
  }

  /** Bagikan beberapa file sekaligus. json: [{id, name, size, at}]. Hasil sama dengan use(). */
  fun shareAll(context: Context, json: String): String? {
    val list = JSONArray(json)
    if (list.length() == 0) return "Tidak ada file di dalamnya"
    val uris = ArrayList<Uri>()
    val types = HashSet<String>()
    for (i in 0 until list.length()) {
      val f = list.getJSONObject(i)
      val (file, why) = runCatching { fetch(context, f.getString("id"), f.getString("name"), f.getLong("size"), f.getLong("at")) }.getOrElse { null to "File tidak bisa disimpan di HP" }
      if (file == null) return "${f.getString("name")}: $why"
      uris += FileProvider.getUriForFile(context, "${context.packageName}.cloud", file)
      types += MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase()) ?: "application/octet-stream"
    }
    // Jenis bersama, supaya app foto tetap muncul jika semuanya foto
    val groups = types.map { it.substringBefore('/') }.toSet()
    val type = types.singleOrNull() ?: groups.singleOrNull()?.let { "$it/*" } ?: "*/*"
    val intent = Intent(Intent.ACTION_SEND_MULTIPLE).setType(type).putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris)
    intent.clipData = android.content.ClipData.newRawUri("", uris[0]).apply { uris.drop(1).forEach { addItem(android.content.ClipData.Item(it)) } }
    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    context.startActivity(Intent.createChooser(intent, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
    return null
  }

  fun reason(r: DesktopLink.Reply): String = when (r.result) {
    DesktopLink.Result.NOT_PAIRED -> "Cocokkan dulu dengan laptop."
    DesktopLink.Result.UNREACHABLE -> "Laptop tidak terjangkau."
    else -> r.why ?: "Laptop menolak, atau Olyzano Link di laptop perlu diperbarui."
  }

  /** what: open, share, atau save. Hasil: kalimat untuk ditampilkan, atau null jika app lain sudah terbuka. */
  fun use(context: Context, what: String, id: String, name: String, size: Long, at: Long): String? {
    val (file, why) = runCatching { fetch(context, id, name, size, at) }.getOrElse { null to "File tidak bisa disimpan di HP" }
    if (file == null) return why
    if (what == "save") {
      val ok = IncomingFiles.toDownloads(context, file.name) { out -> file.inputStream().use { it.copyTo(out) } }
      return if (ok) "Tersimpan di folder Download HP" else "File tidak bisa disimpan di HP"
    }
    val uri = FileProvider.getUriForFile(context, "${context.packageName}.cloud", file)
    val type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase()) ?: "application/octet-stream"
    val intent = if (what == "share") Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri)
      .apply { clipData = android.content.ClipData.newRawUri("", uri) } // izin membaca ikut sampai ke app yang dipilih
    else Intent(Intent.ACTION_VIEW).setDataAndType(uri, type)
    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    return try {
      context.startActivity((if (what == "share") Intent.createChooser(intent, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION) else intent).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      null
    } catch (_: ActivityNotFoundException) {
      "Belum ada app di HP yang bisa membuka jenis file ini"
    }
  }
}
