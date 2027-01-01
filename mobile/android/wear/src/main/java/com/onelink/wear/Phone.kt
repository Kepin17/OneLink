package com.onelink.wear

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.util.Base64
import android.view.InputDevice
import android.view.KeyCharacterMap
import android.view.KeyEvent
import com.google.android.gms.tasks.Tasks
import com.google.android.gms.wearable.CapabilityClient
import com.google.android.gms.wearable.Wearable
import com.onelink.watch.AgentBox
import com.onelink.watch.Away
import com.onelink.watch.Battery
import com.onelink.watch.Fresh
import com.onelink.watch.Path
import com.onelink.watch.WatchCrypto
import org.json.JSONArray
import org.json.JSONObject
import java.security.KeyPair
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/** Yang disimpan jam: token HP, pilihan, dan kabar terakhir. */
class Memory(context: Context) {
  private val p = context.getSharedPreferences("onelink-jam", Context.MODE_PRIVATE)
  var token: String? get() = p.getString("token", null); set(v) = p.edit().putString("token", v).apply()
  var phoneName: String get() = p.getString("phone", null) ?: "HP"; set(v) = p.edit().putString("phone", v.take(60)).apply()
  /** Diputuskan dari jam: pencocokan tetap ada, tetapi tidak menyambung sendiri. */
  var paused: Boolean get() = p.getBoolean("paused", false); set(v) = p.edit().putBoolean("paused", v).apply()
  var delay: Int get() = p.getInt("delay", 0); set(v) = p.edit().putInt("delay", v.coerceIn(0, 30)).apply()
  var video: Boolean get() = p.getBoolean("video", false); set(v) = p.edit().putBoolean("video", v).apply()
  var rightWrist: Boolean get() = p.getBoolean("right", false); set(v) = p.edit().putBoolean("right", v).apply()
  /** Kunci baru: kalibrasi gerakan lama tidak berlaku untuk naik turun. */
  var calibrated: Boolean get() = p.getBoolean("waveReady", false); set(v) = p.edit().putBoolean("waveReady", v).apply()
  /** Ambang gerakan naik turun (m/s²) dari kalibrasi, dan kepekaan 0 sampai 2. */
  var lift: Float get() = p.getFloat("lift", Wave.DEFAULT); set(v) = p.edit().putFloat("lift", v).apply()
  var level: Int get() = p.getInt("level", 1); set(v) = p.edit().putInt("level", v).apply()
  /** Ukuran layar presentasi (radian) dari kalibrasi laser dua titik. Null: belum pernah. */
  var screen: Pair<Double, Double>?
    get() = if (p.contains("screenW")) p.getFloat("screenW", 0f).toDouble() to p.getFloat("screenH", 0f).toDouble() else null
    set(v) { if (v != null) p.edit().putFloat("screenW", v.first.toFloat()).putFloat("screenH", v.second.toFloat()).apply() }
  var awayOn: Boolean get() = p.getBoolean("awayOn", true); set(v) = p.edit().putBoolean("awayOn", v).apply()
  var awayUntil: Long get() = p.getLong("awayUntil", 0); set(v) = p.edit().putLong("awayUntil", v).apply()
  var nearLaptop: Boolean get() = p.getBoolean("nearLaptop", false); set(v) = p.edit().putBoolean("nearLaptop", v).apply()
  var lostAt: Long get() = p.getLong("lostAt", 0); set(v) = p.edit().putLong("lostAt", v).apply()
  var last: Away.Last?
    get() = p.getLong("lastAt", 0).takeIf { it > 0 }?.let { Away.Last(it, p.getBoolean("lastCharging", false), p.getBoolean("lastLaptop", false)) }
    set(v) = p.edit().putLong("lastAt", v?.at ?: 0).putBoolean("lastCharging", v?.charging == true).putBoolean("lastLaptop", v?.laptop == true).apply()

  fun battery(who: String) = p.getLong("$who-at", 0).takeIf { it > 0 }?.let { Battery.Level(p.getInt("$who-level", -1), it) }
  fun battery(who: String, b: Battery.Level) = p.edit().putLong("$who-at", b.at).putInt("$who-level", b.percent).apply()

  fun forget() = p.edit().remove("token").remove("phone").remove("paused").remove("lastAt").remove("lostAt")
    .remove("hp-at").remove("laptop-at").apply()
}

/**
 * Sambungan jam ke HP lewat Data Layer, dan keadaan yang ditampilkan layar. HP yang meneruskan perintah ke laptop.
 * Semua isinya dienkripsi dengan token dari pencocokan kode, di atas enkripsi milik Data Layer sendiri.
 */
object Phone {
  // ---------- Keadaan untuk layar ----------
  @Volatile var linked = false; private set          // HP terjangkau
  @Volatile var laptop = "unknown"; private set      // connected | offline | paused | unpaired | unknown
  @Volatile var laptopName = "Laptop"; private set
  @Volatile var pc: JSONObject? = null; private set  // baterai, volume, dan musik laptop
  @Volatile var cam: JSONObject? = null; private set
  /** Gambar terakhir dari bidikan One Camera, dan kapan datangnya. */
  @Volatile var frame: Bitmap? = null; private set
  @Volatile var frameAt = 0L; private set
  fun dropFrame() { frame = null; frameAt = 0 }
  @Volatile var ringUntil = 0L; private set          // elapsedRealtime
  @Volatile var code: String? = null; private set
  @Volatile var codeUntil = 0L; private set
  @Volatile var waiting = false; private set         // sudah menekan Cocok, menunggu HP
  @Volatile var problem: String? = null              // satu kalimat untuk layar yang sedang terbuka
  @Volatile var syncedAt = 0L; private set           // elapsedRealtime kabar lengkap terakhir dari HP
  val agent = AgentBox()
  @Volatile var agentNote: Pair<String, String>? = null; private set // id dan kalimat setelah dijawab

  private val main = Handler(Looper.getMainLooper())
  private val watchers = LinkedHashSet<() -> Unit>()
  fun watch(f: () -> Unit) { watchers.add(f) }
  fun unwatch(f: () -> Unit) { watchers.remove(f) }
  fun changed() { main.post { watchers.toList().forEach { it() } } }

  // ---------- Kirim ----------
  private val line = Executors.newSingleThreadExecutor()
  private val fresh = Fresh()
  @Volatile private var node: String? = null

  /** ID HP yang terjangkau dan punya app oneLink. Panggil di thread latar. */
  private fun findNode(context: Context): String? {
    val nodes = Tasks.await(Wearable.getCapabilityClient(context).getCapability(Path.CAN_PHONE, CapabilityClient.FILTER_REACHABLE), 6, TimeUnit.SECONDS).nodes
    return (nodes.firstOrNull { it.isNearby } ?: nodes.firstOrNull())?.id
  }

  private fun post(context: Context, path: String, body: ByteArray): Boolean = runCatching {
    val to = node ?: findNode(context)?.also { node = it } ?: return@runCatching false
    Tasks.await(Wearable.getMessageClient(context).sendMessage(to, path, body), 6, TimeUnit.SECONDS)
    true
  }.getOrElse { node = null; false }

  private fun seal(token: String, j: JSONObject) = WatchCrypto.seal(token, j.put("n", Fresh.next()).toString().toByteArray(), Path.WATCH_TO_PHONE)

  /** Kirim perintah ke HP. Gagal berarti HP tidak terjangkau; keadaannya langsung terlihat di layar. */
  fun send(context: Context, j: JSONObject, quiet: Boolean = false, then: ((Boolean) -> Unit)? = null) {
    val app = context.applicationContext
    line.execute {
      val memory = Memory(app)
      val token = memory.token
      val ok = token != null && !memory.paused && post(app, Path.SEALED, seal(token, j))
      if (ok != linked) linked = ok
      if (!ok && !quiet) problem = "HP tidak terjangkau"
      changed()
      then?.let { main.post { it(ok) } }
    }
  }
  fun say(type: String) = JSONObject().put("t", type)

  /** Titik laser: hanya posisi terbaru yang dikirim, jadi sambungan yang lambat tidak menumpuk posisi lama. */
  private val aim = AtomicReference<Pair<Float, Float>?>(null)
  fun laser(context: Context, x: Float, y: Float) {
    if (aim.getAndSet(x to y) != null) return
    val app = context.applicationContext
    line.execute {
      val (px, py) = aim.getAndSet(null) ?: return@execute
      val token = Memory(app).token ?: return@execute
      post(app, Path.SEALED, seal(token, say("laser").put("x", px.toDouble()).put("y", py.toDouble())))
    }
  }

  /** Sapa HP: kabarkan jam ini dan minta keadaan terbaru, termasuk permintaan Agent yang masih terbuka. */
  fun hello(context: Context) {
    if (Memory(context).token == null) return
    send(context, about(context).put("t", "hi"), quiet = true)
  }

  /** Yang dilaporkan jam tentang dirinya, untuk nama dan gambar jam di HP. */
  private fun about(context: Context): JSONObject {
    val memory = Memory(context)
    val crown = InputDevice.getDeviceIds().any { id -> InputDevice.getDevice(id)?.supportsSource(InputDevice.SOURCE_ROTARY_ENCODER) == true }
    val stems = KeyCharacterMap.deviceHasKeys(intArrayOf(KeyEvent.KEYCODE_STEM_1, KeyEvent.KEYCODE_STEM_2, KeyEvent.KEYCODE_STEM_3)).count { it }
    return JSONObject().put("name", Settings.Global.getString(context.contentResolver, "device_name")?.ifBlank { null } ?: Build.MODEL)
      .put("model", Build.MODEL).put("maker", Build.MANUFACTURER).put("round", context.resources.configuration.isScreenRound)
      .put("crown", crown).put("stems", stems)
      .put("battery", context.getSystemService(BatteryManager::class.java)?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1)
      .put("awayOn", memory.awayOn).put("nearLaptop", memory.nearLaptop)
  }

  // ---------- Pencocokan ----------
  private var keys: KeyPair? = null
  private var match: WatchCrypto.Match? = null
  private var phoneProof: String? = null

  fun startPairing(context: Context) {
    val app = context.applicationContext
    problem = null
    line.execute {
      clearPairing()
      node = null
      val k = WatchCrypto.newKeys().also { keys = it }
      val body = about(app).put("do", "hello").put("pub", b64(WatchCrypto.publicBytes(k)))
      if (!post(app, Path.PAIR, body.toString().toByteArray())) problem = "HP tidak ditemukan. Pasang Olyzano Link terbaru di HP, lalu coba lagi."
      changed()
    }
  }

  private fun clearPairing() { keys = null; match = null; phoneProof = null; code = null; waiting = false }

  /** Jawaban di jam. Token baru disimpan setelah kedua perangkat menekan Cocok. */
  fun answer(context: Context, same: Boolean) {
    val app = context.applicationContext
    line.execute {
      val m = match
      if (!same || m == null || SystemClock.elapsedRealtime() > codeUntil) {
        post(app, Path.PAIR, JSONObject().put("do", "no").toString().toByteArray())
        clearPairing()
      } else {
        waiting = true
        post(app, Path.PAIR, JSONObject().put("do", "yes").put("proof", WatchCrypto.proof(m.token, "jam")).toString().toByteArray())
        settle(app)
      }
      changed()
    }
  }

  private fun settle(context: Context) {
    val m = match ?: return
    val proof = phoneProof ?: return
    if (!waiting) return
    if (WatchCrypto.same(proof, WatchCrypto.proof(m.token, "hp"))) {
      Memory(context).run { token = m.token; paused = false }
      clearPairing()
      hello(context)
    } else { clearPairing(); problem = "Kode tidak cocok. Coba lagi." }
  }

  private fun b64(b: ByteArray) = Base64.encodeToString(b, Base64.NO_WRAP)

  // ---------- Terima ----------

  /** Pesan dari HP, dari PhoneService di thread latar. */
  fun receive(context: Context, from: String, path: String, data: ByteArray) {
    val app = context.applicationContext
    val memory = Memory(app)
    if (path == Path.PAIR) return line.execute { runCatching { pairing(app, from, JSONObject(String(data))) }; changed() }
    val token = memory.token ?: return
    if (path == Path.FRAME && !memory.paused) return picture(app, token, data)
    if (path != Path.SEALED || memory.paused) return
    val j = WatchCrypto.open(token, data, Path.PHONE_TO_WATCH)?.let { runCatching { JSONObject(String(it)) }.getOrNull() } ?: return
    if (!fresh.accept(j.optLong("n"))) return
    node = from; linked = true
    when (j.optString("t")) {
      "state" -> state(app, memory, j)
      "pc" -> laptopNews(app, memory, j)
      "cam" -> { cam = j.put("got", SystemClock.elapsedRealtime()); CameraBuzz.on(app, j) }
      "ring" -> { ringUntil = if (j.optBoolean("on")) SystemClock.elapsedRealtime() + j.optLong("left", 30_000) else 0; if (j.has("why")) problem = j.optString("why") }
      "charge" -> { memory.battery("laptop", Battery.Level(j.optInt("level", -1), j.optLong("at"))); BatteryFace.refresh(app) }
      "slide" -> { problem = if (j.isNull("why")) null else j.optString("why"); SlideService.answered(app, problem == null) }
      "ask" -> AgentNote.asked(app, ask(j))
      "gone" -> agentGone(app, j.optString("id"), j.optString("by", "laptop"))
      "agent" -> { agent.failed(j.optString("id")); problem = j.optString("why") } // jawaban tidak sampai ke laptop
      "away" -> { memory.awayOn = j.optBoolean("on", true); memory.nearLaptop = j.optBoolean("near") }
      "forget" -> forgetHere(app)
    }
    changed()
  }

  /** Satu gambar bidikan. Setelah terbaca, HP diminta mengirim yang berikutnya, jadi cepatnya mengikuti sambungan. */
  private fun picture(app: Context, token: String, data: ByteArray) {
    val (n, jpeg) = WatchCrypto.open(token, data, Path.PHONE_TO_WATCH)?.let(Fresh::split) ?: return
    if (!fresh.accept(n) || cam?.optString("state") != "open" || watchers.isEmpty()) return // layarnya sudah ditutup: tidak meminta gambar lagi
    val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }; BitmapFactory.decodeByteArray(jpeg, 0, jpeg.size, size)
    if (size.outWidth !in 1..1024 || size.outHeight !in 1..1024) return
    frame = BitmapFactory.decodeByteArray(jpeg, 0, jpeg.size) ?: return; frameAt = SystemClock.elapsedRealtime()
    send(app, say("cam").put("do", "seen")); changed()
  }

  private fun pairing(app: Context, from: String, j: JSONObject) {
    node = from
    when (j.optString("do")) {
      "hello" -> {
        val k = keys ?: return
        val pub = Base64.decode(j.getString("pub"), Base64.DEFAULT)
        val m = WatchCrypto.match(k, pub, WatchCrypto.publicBytes(k), pub) ?: run { problem = "HP mengirim kunci yang salah. Coba lagi."; return }
        match = m; code = m.code; codeUntil = SystemClock.elapsedRealtime() + Path.PAIR_MS
        Memory(app).phoneName = j.optString("name", "HP")
      }
      "yes" -> { phoneProof = j.optString("proof"); settle(app) }
      "no" -> { clearPairing(); problem = "Dibatalkan di HP" }
      "busy" -> { clearPairing(); problem = j.optString("why", "HP belum siap") }
      "lost" -> if (Memory(app).token != null) { forgetHere(app); problem = "HP sudah melupakan jam ini. Cocokkan lagi." }
    }
  }

  private fun state(app: Context, memory: Memory, j: JSONObject) {
    val now = System.currentTimeMillis()
    laptop = j.optString("laptop", "unknown")
    laptopName = j.optString("laptopName").ifBlank { "Laptop" }
    memory.phoneName = j.optString("name", memory.phoneName)
    val before = memory.last?.charging
    memory.last = Away.Last(now, j.optBoolean("charging"), laptop == "connected")
    memory.lostAt = 0
    AwayAlarm.cancel(app)
    val level = j.optInt("battery", -1)
    if (level in 0..100) memory.battery("hp", Battery.Level(level, now))
    j.optJSONObject("pc")?.let { laptopNews(app, memory, it) }
    if (before != j.optBoolean("charging") || level >= 0) BatteryFace.refresh(app)
    val asks = j.optJSONArray("agent") ?: JSONArray()
    val open = (0 until asks.length()).map { ask(asks.getJSONObject(it)) }
    val known = agent.all().map { it.id }
    agent.sync(open)
    AgentNote.keep(app, open.map { it.id }) // dijawab selama jam terputus, atau app jam sempat dimatikan sistem
    syncedAt = SystemClock.elapsedRealtime()
    open.filter { it.id !in known }.forEach { AgentNote.show(app, it) }
  }

  private fun laptopNews(app: Context, memory: Memory, j: JSONObject) {
    if (j.has("problem")) { problem = j.optString("problem"); return }
    pc = j
    problem = if (j.isNull("error")) null else j.optString("error")
    val b = j.optJSONObject("battery") ?: return
    memory.battery("laptop", Battery.Level(b.optInt("level", -1), j.optLong("at", System.currentTimeMillis())))
    BatteryFace.refresh(app)
  }

  private fun ask(j: JSONObject) = AgentBox.Ask(j.getString("id"), j.optString("chat"), j.optString("title"), j.optString("what"), j.optString("text"), j.optBoolean("easy"), j.optLong("at"))

  private fun agentGone(app: Context, id: String, by: String) {
    AgentNote.close(app, id)
    val gone = agent.close(id, by) ?: return
    agentNote = id to if (gone.by == "jam") "" else "Sudah dijawab di ${gone.by}"
  }

  // ---------- Putuskan, sambungkan, lupakan ----------

  /** Putuskan HP: pencocokan tetap ada, tidak ada yang dikirim atau diterima sampai Sambungkan ditekan. */
  fun pausePhone(context: Context) = send(context, say("bye"), quiet = true) {
    val app = context.applicationContext
    Memory(app).run { paused = true; lostAt = 0 }
    linked = false; cam = null; dropFrame(); pc = null; laptop = "unknown"; ringUntil = 0
    agent.sync(emptyList()); AgentNote.keep(app, emptyList())
    AwayAlarm.cancel(app); SlideService.stop(app); changed()
  }

  fun resumePhone(context: Context) { Memory(context).paused = false; problem = null; hello(context) }

  fun forgetPhone(context: Context) {
    val app = context.applicationContext
    Memory(app).paused = false // supaya kabarnya sempat terkirim
    send(app, say("forget"), quiet = true) { forgetHere(app); changed() }
  }

  private fun forgetHere(app: Context) {
    Memory(app).forget()
    linked = false; cam = null; dropFrame(); pc = null; laptop = "unknown"; ringUntil = 0
    agent.sync(emptyList()); AgentNote.keep(app, emptyList())
    AwayAlarm.cancel(app); SlideService.stop(app); BatteryFace.refresh(app)
  }

  /** Laptop: pause, resume, atau forget. HP yang mengerjakannya. */
  fun laptopLink(context: Context, what: String) = send(context, say("laptop").put("do", what))

  /** HP hilang dari jangkauan, atau kembali (PhoneService). */
  fun nearby(context: Context, near: Boolean) {
    val app = context.applicationContext
    node = null
    val memory = Memory(app)
    if (memory.token == null || memory.paused) return
    if (near) { AwayAlarm.cancel(app); hello(app) }
    else { linked = false; if (memory.lostAt == 0L) memory.lostAt = System.currentTimeMillis(); AwayAlarm.start(app); changed() }
  }

  /** Apakah HP ada di dekat jam sekarang. Panggil di thread latar. */
  fun nearNow(context: Context): Boolean = runCatching {
    Tasks.await(Wearable.getCapabilityClient(context).getCapability(Path.CAN_PHONE, CapabilityClient.FILTER_REACHABLE), 6, TimeUnit.SECONDS).nodes.any { it.isNearby }
  }.getOrDefault(true) // tidak bisa memeriksa: jangan menggetarkan jam tanpa alasan

  fun open(context: Context, screen: String, id: String? = null) = Intent(Intent.ACTION_VIEW).setComponent(ComponentName(context, WatchActivity::class.java))
    .setData(android.net.Uri.parse("onelink-jam:$screen/${id ?: ""}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
}
