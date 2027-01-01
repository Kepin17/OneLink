package com.onelink

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import android.os.PersistableBundle
import android.os.PowerManager
import android.os.SystemClock
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultReactActivityDelegate
import org.json.JSONArray
import org.json.JSONObject
import java.io.FileInputStream
import java.net.HttpURLConnection
import java.net.URL

/**
 * Tautan berbagi dari HP, tanpa laptop. Enkripsinya di ShareLinks.kt, sambungan ke server di Direct.kt.
 *
 * 1. Filenya dari cloud, dari laptop yang tersambung, dari pemilih file HP, atau dari menu Bagikan di app lain (LinkActivity).
 * 2. Pengirimannya di LinkService, jadi tetap jalan setelah app ditutup.
 * 3. Daftarnya satu dengan laptop: kartu terenkripsi di server, ditulis setelah tiap perubahan. Susunannya dihitung linkRows() di shared/cloud.js.
 * 4. Domainnya dibaca dari kartu "domain" yang ditulis laptop setelah Share links siap.
 */
object Links {
  class Job(val files: List<File>, val hours: Int, val once: Boolean, val password: String)
  class File(val name: String, val size: Long, val uri: Uri?, val id: String?, val at: Long)

  /** Kemajuan untuk panel di app. Dibaca lewat json(). */
  @Volatile private var now = JSONObject()
  @Volatile private var stop = false
  @Volatile private var seen = 0L
  private var job: Job? = null

  @Synchronized
  fun start(context: Context, ask: JSONObject): String? {
    if (now.optBoolean("busy")) return "Tunggu tautan yang sebelumnya selesai"
    if (Direct.state(context).isEmpty()) return "Pasang dulu akses cloud di tab Cloud, saat HP tersambung ke laptop"
    val list = ask.getJSONArray("files")
    val files = (0 until list.length()).map { list.getJSONObject(it) }
      .map { File(it.getString("name"), it.optLong("size", -1), it.optString("uri").ifEmpty { null }?.let(Uri::parse), it.optString("id").ifEmpty { null }, it.optLong("at")) }
    if (files.any { it.uri != null && !fair(context, it.uri) }) return "File ini tidak bisa dibagikan"
    job = Job(files, ask.getInt("hours"), ask.optBoolean("once"), ask.optString("password"))
    stop = false
    now = JSONObject().put("busy", true).put("name", files.firstOrNull()?.name).put("count", files.size)
    val intent = Intent(context, LinkService::class.java).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    // Izin membaca file dari app lain ikut ke layanan, karena izin milik panelnya habis saat panel ditutup
    val uris = files.mapNotNull { it.uri }
    if (uris.isNotEmpty()) intent.clipData = ClipData.newRawUri("", uris[0]).apply { uris.drop(1).forEach { addItem(ClipData.Item(it)) } }
    return try {
      if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
      null
    } catch (e: Exception) {
      now = JSONObject()
      "Android tidak mengizinkan pengiriman sekarang. Coba lagi."
    }
  }

  /** App lain tidak boleh menitipkan alamat file milik oneLink sendiri. */
  fun fair(context: Context, uri: Uri) = uri.scheme == "content" && uri.authority?.substringAfterLast('@')?.startsWith(context.packageName) != true

  fun json(): String {
    seen = SystemClock.elapsedRealtime()
    return now.toString()
  }

  /** Hasilnya sudah dilihat, jadi panel berikutnya mulai dari awal. */
  @Synchronized fun clear() { if (!now.optBoolean("busy")) now = JSONObject() }
  fun cancel() { stop = true }

  /** Panelnya sedang dilihat, jadi tidak perlu kabar lewat notifikasi. */
  fun watched() = SystemClock.elapsedRealtime() - seen < 2500

  /** Seluruh pengiriman, dijalankan LinkService. tell: bagian yang sudah terkirim, 0 sampai 1. */
  fun run(context: Context, tell: (Float) -> Unit): JSONObject {
    val job = this.job ?: return JSONObject()
    val start = now
    now = try {
      val total = job.files.sumOf { maxOf(it.size, 0) }
      if (total > ShareLinks.LIMIT) throw CloudServer.Problem("Isi satu tautan paling besar 1 GB (sekitar 953 MB)")
      var sent = 0L
      val sources = job.files.map { f -> ShareLinks.Source(f.name) { open(context, f) } }
      Direct.with(context, "tautan") { server ->
        val host = domain(server)
        if ((server.free() ?: Long.MAX_VALUE) < total * 1.05 + 50_000_000) throw CloudServer.Problem("Ruang di server tidak cukup untuk tautan ini")
        val made = ShareLinks.send(server, sources, job.hours, job.once, job.password) { got ->
          if (stop) throw CloudServer.Problem("Dibatalkan")
          sent += got
          val share = if (total > 0) minOf(1f, sent.toFloat() / total) else 0f
          now = JSONObject(start.toString()).put("share", share.toDouble())
          tell(share)
        }
        if (!answers("https://$host/i/${made.link}")) {
          runCatching { server.dropLink(made.link) }
          throw CloudServer.Problem("Isinya terkirim, tetapi halamannya tidak bisa dibuka. Tekan Check di laptop: Pengaturan Olyzano Desk, Share links")
        }
        val url = "https://$host/${made.link}#${made.secret}"
        val seconds = System.currentTimeMillis() / 1000.0
        val card = JSONObject().put("url", url).put("made", seconds.toLong()).put("names", JSONArray(made.names)).put("info", JSONObject(made.info)).put("rev", seconds).put("from", "hp")
        // Tanpa kartu tautannya tidak bisa dimatikan dari daftar, jadi lebih baik dibatalkan
        try { server.putCard(made.link, card.toString()) } catch (e: Exception) { runCatching { server.dropLink(made.link) }; throw e }
        copy(context, url)
        JSONObject().put("url", url).put("name", made.names[0]).put("count", made.names.size).put("expires", made.expires).put("once", job.once).put("password", job.password.isNotEmpty())
      }
    } catch (e: CloudServer.Problem) {
      JSONObject().put("problem", e.message).put("stopped", stop)
    } catch (e: Exception) {
      JSONObject().put("problem", "Tautan gagal dibuat: ${e.message ?: e.javaClass.simpleName}")
    }
    this.job = null
    return now
  }

  private fun open(context: Context, f: File) = if (f.uri != null) context.contentResolver.openInputStream(f.uri) ?: throw CloudServer.Problem("${f.name} tidak bisa dibaca")
    else Cloud.fetch(context, f.id!!, f.name, f.size, f.at).let { (file, why) -> FileInputStream(file ?: throw CloudServer.Problem("${f.name}: $why")) }

  private fun domain(server: CloudServer): String {
    val host = server.cards()["domain"]?.let { runCatching { JSONObject(it).getString("host") }.getOrNull() }
    if (host == null || !Regex("[a-z0-9.-]{4,200}").matches(host)) throw CloudServer.Problem("Domainnya belum siap. Di laptop buka Pengaturan Olyzano Desk, Cloud, lalu siapkan Share links sampai tertulis Ready.")
    return host
  }

  private fun answers(url: String): Boolean = runCatching {
    val c = URL(url).openConnection() as HttpURLConnection
    c.connectTimeout = 20_000
    c.readTimeout = 20_000
    c.setRequestProperty("User-Agent", "Mozilla/5.0 (compatible; OneDesk)") // Cloudflare menolak nama bawaan
    try { c.responseCode == 200 } finally { c.disconnect() }
  }.getOrDefault(false)

  /** Ditandai rahasia, jadi Android 13 ke atas tidak menampilkan isinya di pratinjau salinan. */
  fun copy(context: Context, text: String) {
    val clip = ClipData.newPlainText("Tautan Olyzano Desk", text)
    if (Build.VERSION.SDK_INT >= 33) clip.description.extras = PersistableBundle().apply { putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true) }
    runCatching { context.getSystemService(ClipboardManager::class.java).setPrimaryClip(clip) }
  }

  // ---------- Daftar ----------

  private fun <T> safe(work: () -> T): Pair<T?, JSONObject?> = try {
    work() to null
  } catch (e: CloudServer.Problem) {
    null to JSONObject().put("problem", e.message).put("offline", e.away)
  } catch (e: Exception) {
    null to JSONObject().put("problem", "Daftar tautan tidak bisa dibuka: ${e.message ?: e.javaClass.simpleName}")
  }

  private fun all(texts: Map<String, String>) = JSONObject().also { out -> texts.forEach { (id, text) -> runCatching { out.put(id, JSONObject(text)) } } }

  /** {ready, cards, counts}, atau {problem, offline}. */
  fun list(context: Context): String {
    val (got, problem) = safe {
      Direct.with(context, "lihat") { s ->
        val cards = all(s.cards())
        val host = cards.remove("domain")
        JSONObject().put("ready", host != null).put("cards", cards).put("counts", if (cards.length() > 0) all(s.counts()) else JSONObject())
      }
    }
    return (got ?: problem).toString()
  }

  /** hours 0 mematikan. Selain itu masa berlakunya dihitung lagi mulai sekarang. Hasil: kalimat jika gagal, atau null. */
  fun change(context: Context, id: String, hours: Int): String? = safe {
    Direct.with(context, "lihat") { s ->
      val card = JSONObject(s.cards()[id] ?: throw CloudServer.Problem("Tautan ini sudah tidak ada"))
      val seconds = System.currentTimeMillis() / 1000
      if (hours == 0) {
        s.dropLink(id)
        card.put("off", seconds)
      } else {
        val info = card.getJSONObject("info")
        if (card.has("off") || info.getLong("expires") <= seconds || !s.hasLink(id)) throw CloudServer.Problem("Tautan ini sudah berakhir. Buat tautan baru.")
        s.putInfo(id, info.put("expires", seconds + hours * 3600L).toString())
      }
      // Jam HP dan laptop bisa berbeda sedikit, jadi selalu lebih baru dari yang dibaca
      s.putCard(id, card.put("rev", maxOf(System.currentTimeMillis() / 1000.0, card.optDouble("rev", 0.0) + 0.001)).toString())
    }
  }.second?.optString("problem")

  /** Nama dan ukuran file dari app lain atau pemilih file, untuk panelnya. */
  fun describe(context: Context, uris: List<Uri>): JSONArray = JSONArray().also { out ->
    uris.filter { fair(context, it) }.forEach { uri ->
      val (name, size) = DesktopLink.describe(context, uri)
      out.put(JSONObject().put("uri", uri.toString()).put("name", name.replace(Regex("[\\u0000-\\u001f/\\\\]"), "_").take(150).ifBlank { "file" }).put("size", size)
        .put("picture", context.contentResolver.getType(uri)?.startsWith("image/") == true))
    }
  }
}

/** Mengirim isi tautan di latar, dengan kemajuan di notifikasi. Berhenti sendiri setelah selesai. */
class LinkService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val first = note("Menyiapkan tautan", 0f)
    if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE, first, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) else startForeground(NOTE, first)
    val awake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "oneLink:tautan").apply { acquire(3_600_000) }
    Thread {
      val manager = getSystemService(NotificationManager::class.java)
      var last = -1
      val done = Links.run(applicationContext) { share ->
        val step = (share * 100).toInt()
        if (step >= last + 3) { last = step; manager.notify(NOTE, note("Mengunggah, $step%", share)) }
      }
      runCatching { awake.release() }
      @Suppress("DEPRECATION") stopForeground(true)
      if (!Links.watched() && !done.optBoolean("stopped")) manager.notify(DONE, note(if (done.has("url")) "Tautan siap dan sudah disalin" else done.optString("problem"), null))
      stopSelf(startId)
    }.start()
    return START_NOT_STICKY
  }

  /** Android 15 ke atas membatasi layanan jenis ini 6 jam sehari. */
  override fun onTimeout(startId: Int, fgsType: Int) { Links.cancel(); stopSelf() }

  /** share null: kabar terakhir, bisa digeser. */
  private fun note(text: String, share: Float?): Notification {
    getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel("links", "Tautan berbagi", NotificationManager.IMPORTANCE_LOW))
    val open = Intent(this, MainActivity::class.java).putExtra("open", "links").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return Notification.Builder(this, "links").setSmallIcon(if (share == null) android.R.drawable.stat_sys_upload_done else android.R.drawable.stat_sys_upload)
      .setContentTitle("Tautan berbagi").setContentText(text).setStyle(Notification.BigTextStyle().bigText(text)).setAutoCancel(share == null).setOngoing(share != null)
      .setContentIntent(PendingIntent.getActivity(this, 4710, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
      .apply { if (share != null) setProgress(100, (share * 100).toInt(), share == 0f) }.build()
  }

  private companion object { const val NOTE = 4711; const val DONE = 4712 }
}

/**
 * "Buat tautan" di menu Bagikan HP. Panelnya tampil di atas app asalnya, jadi oneLink tidak perlu dibuka.
 * Isinya komponen OneLinkShare (mobile/Links.jsx).
 */
class LinkActivity : ReactActivity() {
  override fun getMainComponentName() = "OneLinkShare"
  override fun createReactActivityDelegate(): ReactActivityDelegate = DefaultReactActivityDelegate(this, mainComponentName)

  override fun onCreate(savedInstanceState: Bundle?) {
    uris = when (intent.action) {
      Intent.ACTION_SEND_MULTIPLE -> if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java) else @Suppress("DEPRECATION") intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)
      else -> listOfNotNull(if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else @Suppress("DEPRECATION") intent.getParcelableExtra(Intent.EXTRA_STREAM))
    } ?: emptyList()
    super.onCreate(null) // tampilan React tidak dipulihkan dari keadaan lama
    window.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
  }

  companion object {
    /** File yang dititipkan app lain, dibaca panelnya lewat linkFiles(). */
    @Volatile var uris: List<Uri> = emptyList()
  }
}
