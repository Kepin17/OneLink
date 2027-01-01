package com.onelink

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.util.Base64
import com.google.android.gms.tasks.Tasks
import com.google.android.gms.wearable.CapabilityClient
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService
import com.onelink.watch.Fresh
import com.onelink.watch.Path
import com.onelink.watch.WatchCrypto
import com.onelink.watch.WatchShape
import com.onelink.watch.Words.tr
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/** Yang disimpan HP tentang jam. Terpisah dari Store, jadi melupakan laptop tidak ikut melupakan jam. */
class WatchMemory(context: Context) {
  private val p = context.getSharedPreferences("onelink-jam", Context.MODE_PRIVATE)
  var token: String? get() = p.getString("token", null); set(v) = p.edit().putString("token", v).apply()
  /** {name, model, maker, round, stems, crown}, seperti dilaporkan jam. */
  var about: JSONObject get() = runCatching { JSONObject(p.getString("about", "{}")!!) }.getOrDefault(JSONObject()); set(v) = p.edit().putString("about", v.toString()).apply()
  var battery: Int get() = p.getInt("battery", -1); set(v) = p.edit().putInt("battery", v).apply()
  var seen: Long get() = p.getLong("seen", 0); set(v) = p.edit().putLong("seen", v).apply()
  /** Diputuskan dari jam: tidak ada yang dikirim sampai jam menyapa lagi. */
  var paused: Boolean get() = p.getBoolean("paused", false); set(v) = p.edit().putBoolean("paused", v).apply()
  var awayOn: Boolean get() = p.getBoolean("awayOn", true); set(v) = p.edit().putBoolean("awayOn", v).apply()
  var nearLaptop: Boolean get() = p.getBoolean("nearLaptop", false); set(v) = p.edit().putBoolean("nearLaptop", v).apply()
  var laptopName: String get() = p.getString("laptopName", "") ?: ""; set(v) = p.edit().putString("laptopName", v.take(60)).apply()
  /** Balasan baterai laptop terakhir, supaya watch face tidak bertanya ke laptop lebih sering dari perlu. */
  var laptopBattery: Pair<Int, Long> get() = p.getInt("laptopLevel", -1) to p.getLong("laptopAt", 0); set(v) = p.edit().putInt("laptopLevel", v.first).putLong("laptopAt", v.second).apply()
  fun forget() = p.edit().remove("token").remove("about").remove("battery").remove("seen").remove("paused").apply()
}

/** Pesan dari jam. Google Play memastikan pengirimnya app oneLink di jam; isinya masih harus terbuka dengan token pencocokan. */
class WatchService : WearableListenerService() {
  override fun onMessageReceived(event: MessageEvent) = WatchHub.receive(applicationContext, event.sourceNodeId, event.path, event.data)
}

/**
 * Jam Wear OS di sisi HP: pencocokan kode, lalu perintah dari jam. Slide, laser, kendali laptop, dan jawaban Agent
 * diteruskan lewat jalur HP ke laptop yang sudah ada, jadi jam tidak pernah berbicara langsung dengan laptop.
 */
object WatchHub {
  // ---------- Kirim ----------
  private val line = Executors.newSingleThreadExecutor()
  @Volatile private var node: String? = null

  fun paired(context: Context) = WatchMemory(context).token != null

  private fun find(context: Context): String? {
    val nodes = Tasks.await(Wearable.getCapabilityClient(context).getCapability(Path.CAN_WATCH, CapabilityClient.FILTER_REACHABLE), 6, TimeUnit.SECONDS).nodes
    return (nodes.firstOrNull { it.isNearby } ?: nodes.firstOrNull())?.id
  }

  private fun post(context: Context, path: String, body: ByteArray, to: String? = null): Boolean = runCatching {
    val id = to ?: node ?: find(context)?.also { node = it } ?: return@runCatching false
    Tasks.await(Wearable.getMessageClient(context).sendMessage(id, path, body), 6, TimeUnit.SECONDS)
    true
  }.getOrElse { node = null; false }

  /** Kirim ke jam di latar. Tanpa jam yang dicocokkan, tidak melakukan apa pun. */
  fun send(context: Context, type: String, fill: JSONObject.() -> Unit = {}) {
    val app = context.applicationContext
    val m = WatchMemory(app)
    if (m.token == null || m.paused) return
    line.execute {
      val token = m.token ?: return@execute
      val j = JSONObject().put("t", type).apply(fill).put("n", Fresh.next())
      post(app, Path.SEALED, WatchCrypto.seal(token, j.toString().toByteArray(), Path.PHONE_TO_WATCH))
    }
  }

  private val film = Executors.newSingleThreadExecutor()
  /** Gambar kecil bidikan kamera. Jalurnya sendiri supaya perintah lain tidak ikut menunggu. */
  fun frame(context: Context, jpeg: ByteArray) {
    val app = context.applicationContext; val m = WatchMemory(app)
    if (m.token == null || m.paused || jpeg.size > Path.FRAME_MAX) return
    film.execute { val token = m.token ?: return@execute; post(app, Path.FRAME, WatchCrypto.seal(token, Fresh.stamped(jpeg), Path.PHONE_TO_WATCH)) }
  }

  /** Keadaan lengkap untuk jam: baterai HP, laptop, dan semua permintaan Agent yang masih terbuka. */
  fun push(context: Context) {
    if (!paired(context)) return
    val m = WatchMemory(context)
    val bi = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
    val level = bi?.let { it.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) * 100 / it.getIntExtra(BatteryManager.EXTRA_SCALE, 100).coerceAtLeast(1) } ?: -1
    send(context, "state") {
      put("name", phoneName(context)); put("battery", level); put("charging", (bi?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0)
      put("laptop", laptopState(context)); put("laptopName", Store(context).lanName ?: m.laptopName)
      put("agent", JSONArray(Agent.waiting(context).map(Agent::json)))
    }
  }

  private fun laptopState(context: Context) = Store(context).run { if (!hasToken) "unpaired" else if (paused) "paused" else if (LinkWatch.state == "rejected") "offline" else LinkWatch.state }
  private fun phoneName(context: Context) = (if (Build.VERSION.SDK_INT >= 25) Settings.Global.getString(context.contentResolver, Settings.Global.DEVICE_NAME) else null)?.ifBlank { null } ?: Build.MODEL ?: "HP"

  // ---------- Pencocokan ----------
  private class Pairing(val node: String, val about: JSONObject, val match: WatchCrypto.Match, val until: Long) { var proof: String? = null; var yes = false }
  @Volatile private var pairing: Pairing? = null
  @Volatile private var pairError: String? = null

  private fun pair(context: Context, from: String, j: JSONObject) {
    val p = pairing?.takeIf { SystemClock.elapsedRealtime() < it.until }
    when (j.optString("do")) {
      "hello" -> {
        if (p != null && p.node != from) return reply(context, from, JSONObject().put("do", "busy").put("why", "HP sedang mencocokkan jam lain"))
        val other = Base64.decode(j.getString("pub"), Base64.DEFAULT)
        val keys = WatchCrypto.newKeys(); val mine = WatchCrypto.publicBytes(keys)
        val match = WatchCrypto.match(keys, other, other, mine) ?: return reply(context, from, JSONObject().put("do", "busy").put("why", "Coba lagi dari jam"))
        val about = JSONObject()
        for (k in listOf("name", "model", "maker")) about.put(k, j.optString(k).take(60))
        for (k in listOf("round", "crown")) about.put(k, j.optBoolean(k))
        about.put("stems", j.optInt("stems"))
        pairError = null
        pairing = Pairing(from, about, match, SystemClock.elapsedRealtime() + Path.PAIR_MS)
        reply(context, from, JSONObject().put("do", "hello").put("pub", Base64.encodeToString(mine, Base64.NO_WRAP)).put("name", phoneName(context)))
        if (!AppState.visible) invite(context, about.optString("name"))
      }
      "yes" -> if (p?.node == from) { p.proof = j.optString("proof"); settle(context, p) }
      "no" -> if (p?.node == from) { pairing = null; pairError = "Dibatalkan di jam"; note(context).cancel(PAIR_ID) }
    }
  }

  /** Jawaban di HP. Token baru dipakai setelah jam juga menekan Cocok dan membuktikan kunci yang sama. */
  fun answer(context: Context, same: Boolean) = line.execute {
    val p = pairing ?: return@execute
    note(context).cancel(PAIR_ID)
    if (!same || SystemClock.elapsedRealtime() > p.until) { pairing = null; return@execute reply(context, p.node, JSONObject().put("do", "no")) }
    p.yes = true
    reply(context, p.node, JSONObject().put("do", "yes").put("proof", WatchCrypto.proof(p.match.token, "hp")))
    settle(context, p)
  }

  private fun settle(context: Context, p: Pairing) {
    val proof = p.proof ?: return
    if (!p.yes) return
    pairing = null
    if (!WatchCrypto.same(proof, WatchCrypto.proof(p.match.token, "jam"))) { pairError = "Kode tidak cocok. Coba lagi dari jam."; return }
    WatchMemory(context).run { token = p.match.token; about = p.about; paused = false; seen = System.currentTimeMillis() }
    node = p.node
  }

  private fun reply(context: Context, to: String, j: JSONObject) { post(context, Path.PAIR, j.toString().toByteArray(), to) }

  private const val PAIR_ID = 4731
  private const val CAM_ID = 4732
  fun note(context: Context): NotificationManager = context.getSystemService(NotificationManager::class.java)

  /** Notifikasi yang harus diketuk, karena Android tidak mengizinkan app membuka layarnya sendiri dari latar. */
  private fun tapNote(context: Context, id: Int, title: String, text: String, intent: Intent) {
    val manager = note(context)
    if (Build.VERSION.SDK_INT >= 26) manager.createNotificationChannel(NotificationChannel("watch", tr("Jam"), NotificationManager.IMPORTANCE_HIGH))
    val open = PendingIntent.getActivity(context, id, intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    @Suppress("DEPRECATION")
    val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, "watch").setTimeoutAfter(90_000) else Notification.Builder(context).setPriority(Notification.PRIORITY_HIGH)
    manager.notify(id, b.setSmallIcon(android.R.drawable.ic_menu_camera).setContentTitle(title).setContentText(text).setContentIntent(open).setAutoCancel(true).setLocalOnly(true).build())
  }

  private fun main(context: Context, open: String) = Intent(context, MainActivity::class.java).setData(Uri.parse(open)).putExtra("open", open)
  private fun invite(context: Context, name: String) = tapNote(context, PAIR_ID, tr("%s ingin tersambung", name), tr("Ketuk untuk mencocokkan kode"), main(context, "watch"))

  // ---------- Terima ----------
  private val fresh = Fresh()

  fun receive(context: Context, from: String, path: String, data: ByteArray) {
    val app = context.applicationContext
    if (path == Path.PAIR) { runCatching { pair(app, from, JSONObject(String(data))) }; return }
    if (path != Path.SEALED) return
    val m = WatchMemory(app)
    val token = m.token
    val j = token?.let { WatchCrypto.open(it, data, Path.WATCH_TO_PHONE) }?.let { runCatching { JSONObject(String(it)) }.getOrNull() }
    // Jam memakai pencocokan yang sudah tidak dikenal HP: beri tahu, supaya jam menawarkan mencocokkan lagi
    if (j == null) return reply(app, from, JSONObject().put("do", "lost"))
    if (!fresh.accept(j.optLong("n"))) return
    node = from
    m.seen = System.currentTimeMillis()
    val t = j.optString("t")
    if (t != "bye" && t != "forget" && m.paused) m.paused = false
    when (t) {
      "hi" -> hello(app, m, j)
      "slide" -> slide(app, j.optBoolean("next"))
      "laser" -> laser(app, j.optDouble("x", 0.5), j.optDouble("y", 0.5))
      "laser-off" -> laser(app, -1.0, -1.0)
      "pc" -> laptop(app, m, j)
      "battery" -> battery(app, m)
      "ring" -> if (j.optBoolean("on")) RingService.start(app) else RingService.stop(app)
      "cam" -> camera(app, j)
      "agent" -> agent(app, j.optString("id"), j.optString("what"))
      "agent-open" -> Agent.reopen(app, j.optString("id"))
      "away" -> { m.awayOn = j.optBoolean("on", true); m.nearLaptop = j.optBoolean("near") }
      "laptop" -> { LaptopPause.run(app, j.optString("do")); push(app) }
      "bye" -> m.paused = true
      "forget" -> { m.forget(); node = null }
    }
  }

  private fun hello(app: Context, m: WatchMemory, j: JSONObject) {
    m.battery = j.optInt("battery", -1)
    m.about = m.about.apply { for (k in listOf("name", "model", "maker", "round", "crown", "stems")) if (j.has(k)) put(k, j.get(k)) }
    push(app)
    // Status laptop yang tersimpan bisa sudah lama: periksa, lalu kirim lagi jika berubah
    val before = laptopState(app)
    LinkWatch.checkAsync(app) { if (laptopState(app) != before) push(app) }
  }

  private fun slide(app: Context, next: Boolean) {
    val body = JSONObject().put("action", if (next) "next" else "prev").toString().toByteArray()
    val r = DesktopLink.post(app, "/remote", body, macPrefix = "remote:")
    send(app, "slide") { put("next", next); put("why", if (r == DesktopLink.Result.SENT) JSONObject.NULL else Laptop.explain(r)) }
  }

  /** Laser: antrean sendiri, hanya posisi terbaru. Posisi negatif berarti dimatikan. */
  private val aim = AtomicReference<Pair<Double, Double>?>(null)
  private val laserLine = Executors.newSingleThreadExecutor()
  private fun laser(app: Context, x: Double, y: Double) {
    if (aim.getAndSet(x to y) != null) return
    laserLine.execute {
      val (px, py) = aim.getAndSet(null) ?: return@execute
      val body = JSONObject().put("action", if (px < 0) "laser-end" else "laser").put("x", px.coerceIn(0.0, 1.0)).put("y", py.coerceIn(0.0, 1.0)).toString().toByteArray()
      DesktopLink.post(app, "/remote", body, macPrefix = "remote:", verifyDesktop = false)
    }
  }

  private val ALLOWED = setOf("playpause", "next", "prev", "volume", "lock") // mematikan laptop sengaja tidak bisa dari jam

  private fun laptop(app: Context, m: WatchMemory, j: JSONObject) {
    val action = j.optString("action")
    val ask = JSONObject()
    if (action.isNotEmpty()) { if (action !in ALLOWED) return; ask.put("action", action); if (j.has("value")) ask.put("value", j.optInt("value").coerceIn(0, 100)) }
    val (r, text) = Laptop.send(app, ask)
    val a = text?.let { runCatching { JSONObject(it) }.getOrNull() }
    if (r != DesktopLink.Result.SENT || a == null) return send(app, "pc") { put("problem", DesktopLink.lastError ?: Laptop.explain(r)) }
    keep(m, a)
    send(app, "pc") { for (k in listOf("supported", "error", "battery", "volume", "media")) if (a.has(k)) put(k, a.get(k)); put("at", System.currentTimeMillis()) }
  }

  private fun keep(m: WatchMemory, a: JSONObject) {
    a.optString("name").takeIf { it.isNotBlank() }?.let { m.laptopName = it }
    a.optJSONObject("battery")?.optInt("level", -1)?.takeIf { it in 0..100 }?.let { m.laptopBattery = it to System.currentTimeMillis() }
  }

  /** Watch face meminta baterai. Laptop ditanya paling sering tiap 10 menit, dan hanya jika terjangkau. */
  private fun battery(app: Context, m: WatchMemory) {
    push(app)
    if (System.currentTimeMillis() - m.laptopBattery.second > 10 * 60_000) {
      val (r, text) = Laptop.send(app, JSONObject())
      if (r == DesktopLink.Result.SENT && text != null) runCatching { keep(m, JSONObject(text)) }
    }
    val (level, at) = m.laptopBattery
    if (level >= 0) send(app, "charge") { put("level", level); put("at", at) }
  }

  private fun agent(app: Context, id: String, what: String) {
    val box = Agent.box(app)
    val ask = box.find(id) ?: return send(app, "gone") { put("id", id); put("by", "laptop") } // sudah dijawab: ketukan terlambat diabaikan
    if (what != "allow" && what != "deny" || !ask.easy) return send(app, "agent") { put("id", id); put("why", "Jawab permintaan ini di HP") }
    if (!box.begin(id, "jam")) return
    val r = Agent.ask(app, JSONObject().put("do", "answer").put("chat", ask.chat).put("id", id).put("what", what))
    if (r.has("problem")) send(app, "agent") { put("id", id); put("why", r.optString("problem")) }
  }

  private fun camera(app: Context, j: JSONObject) {
    // One Camera terbuka dan menerima kendali jam: perintahnya diteruskan ke sana
    if (CameraDoor.command(app, j)) return
    // Layanan aksesibilitas menyala: pakai kamera bawaan HP. Mati: kamera milik oneLink.
    val pro = Store(app).watchPro // dipilih di app HP, tab Atur
    // Mode HP: kamera bawaan. Mode Pro, atau layanan aksesibilitas mati: kamera milik oneLink.
    if (j.optString("do") == "open" && !pro && TouchService.enabled()) { WatchCamera.now?.leave(); return SystemCamera.command(app, j) }
    if (j.optString("do") != "open" && WatchCamera.now == null && TouchService.enabled()) return SystemCamera.command(app, j)
    val open = WatchCamera.now
    if (j.optString("do") != "open") { open?.command(j) ?: send(app, "cam") { put("state", "closed"); put("why", if (j.optString("do") == "close") JSONObject.NULL else "Kamera di HP sudah ditutup") }; if (j.optString("do") == "close") note(app).cancel(CAM_ID); return }
    if (open != null) return open.command(j)
    // One Camera terpasang: kameranya yang dipakai, lengkap dengan gambar bidikannya di jam
    if (CameraDoor.installed(app)) {
      val to = Intent("com.onecamera.JAM").setClassName(CameraDoor.CAMERA, CameraDoor.CAMERA + ".MainActivity").putExtra("video", j.optBoolean("video")).putExtra("delay", j.optInt("delay")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      if (AppState.visible && runCatching { app.startActivity(to) }.isSuccess) return
      tapNote(app, CAM_ID, tr("Buka Olyzano Cam untuk jam"), tr("Ketuk, lalu ambil foto dari jam"), to)
      return send(app, "cam") { put("state", "asked") }
    }
    if (Build.VERSION.SDK_INT < 29) return send(app, "cam") { put("state", "closed"); put("why", "Butuh Android 10 ke atas di HP") }
    val intent = Intent(app, WatchCamera::class.java).putExtra("video", j.optBoolean("video")).putExtra("delay", j.optInt("delay")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    // Layanan aksesibilitas boleh membuka layar dari latar, jadi HP tidak perlu disentuh
    TouchService.instance?.let { s -> if (runCatching { s.startActivity(intent) }.isSuccess) return }
    if (AppState.visible && runCatching { app.startActivity(intent) }.isSuccess) return
    tapNote(app, CAM_ID, tr("Buka kamera untuk jam"), tr("Ketuk, lalu ambil foto dari jam"), intent)
    send(app, "cam") { put("state", "asked") }
  }
  fun clearCameraNote(context: Context) = note(context).cancel(CAM_ID)

  // ---------- Untuk halaman Jam di app ----------
  @Volatile private var reachable = false
  @Volatile private var checkedAt = 0L

  fun json(context: Context): String {
    val m = WatchMemory(context)
    val now = SystemClock.elapsedRealtime()
    if (m.token != null && now - checkedAt > 5000) { checkedAt = now; line.execute { reachable = runCatching { find(context) != null }.getOrDefault(false) } }
    val p = pairing?.takeIf { now < it.until }
    val about = p?.about ?: m.about
    val out = JSONObject().put("paired", m.token != null).put("paused", m.paused).put("connected", m.token != null && reachable && !m.paused)
      .put("name", m.about.optString("name").ifBlank { tr("Jam") }).put("battery", m.battery).put("seen", m.seen).put("awayOn", m.awayOn).put("nearLaptop", m.nearLaptop)
      .put("shape", WatchShape.of(about.optBoolean("round", true), about.optString("name"), about.optString("model"), about.optString("maker"), about.optInt("stems"), about.optBoolean("crown")))
      .put("error", pairError?.let { tr(it) } ?: JSONObject.NULL)
    if (p != null) out.put("code", p.match.code).put("left", (p.until - now) / 1000).put("asking", p.about.optString("name")).put("waiting", p.yes)
    return out.toString()
  }

  fun away(context: Context, on: Boolean, near: Boolean) {
    WatchMemory(context).run { awayOn = on; nearLaptop = near }
    send(context, "away") { put("on", on); put("near", near) }
  }

  /** Lupakan jam dari HP: kabari jam dulu selagi kuncinya masih ada. */
  fun forget(context: Context) {
    send(context, "forget")
    line.execute { WatchMemory(context).forget(); node = null; reachable = false }
  }
}

/** Putuskan laptop tanpa melupakannya. Selama diputuskan, Store.token kosong bagi semua fitur, jadi tidak ada yang lolos. */
object LaptopPause {
  fun run(context: Context, what: String) {
    val store = Store(context)
    when (what) {
      "pause" -> if (store.token != null) {
        // Laptop diberi tahu dulu, supaya tidak mengira HP pergi lalu mengunci dirinya
        Laptop.send(context, JSONObject().put("action", "pause"))
        store.paused = true
        Agent.clear(context)
      }
      "resume" -> {
        store.paused = false
        LanService.ensure(context)
        Laptop.send(context, JSONObject().put("action", "resume"))
        LinkWatch.reset()
        LinkWatch.checkAsync(context) { WatchHub.push(context) }
        return
      }
      "forget" -> {
        store.paused = false // supaya laptop sempat diberi tahu
        Laptop.send(context, JSONObject().put("action", "forget"))
        store.clear(all = true); Cloud.forget(context); Agent.clear(context); LanService.stop(context)
      }
    }
    LinkWatch.reset()
  }
}
