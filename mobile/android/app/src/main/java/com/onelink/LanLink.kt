package com.onelink

import android.content.Context
import android.os.Build
import android.os.SystemClock
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.math.BigInteger
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.SocketTimeoutException
import java.net.URL
import java.nio.ByteBuffer
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPublicKeySpec
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Mode "Tanpa debug": HP dan laptop lewat WiFi biasa, sama dengan electron/lan.js di laptop.
 * Cari laptop (UDP), cocokkan kode lewat ECDH P-256, lalu semua isi dienkripsi AES-256-GCM.
 * Panggil dari thread latar, bukan thread UI.
 */
object LanLink {
  const val DISCOVERY_PORT = 47802

  data class Laptop(val name: String, val host: String, val port: Int)

  /** Cari laptop dengan oneLink (mode Tanpa debug menyala) di WiFi yang sama. */
  fun discover(timeoutMs: Int = 1500): List<Laptop> {
    val found = LinkedHashMap<String, Laptop>()
    runCatching {
      DatagramSocket().use { socket ->
        socket.broadcast = true
        socket.soTimeout = 300
        val ask = "ONELINK?".toByteArray()
        val end = System.currentTimeMillis() + timeoutMs
        var nextAsk = 0L
        val buf = ByteArray(2048)
        while (System.currentTimeMillis() < end) {
          if (System.currentTimeMillis() >= nextAsk) {
            socket.send(DatagramPacket(ask, ask.size, InetAddress.getByName("255.255.255.255"), DISCOVERY_PORT))
            nextAsk = System.currentTimeMillis() + 500
          }
          try {
            val packet = DatagramPacket(buf, buf.size)
            socket.receive(packet)
            val j = JSONObject(String(packet.data, 0, packet.length))
            if (j.optString("app") != "oneLink") continue
            val host = packet.address.hostAddress ?: continue
            found[host] = Laptop(j.optString("name", host).take(60), host, j.optInt("port", 47801))
          } catch (_: SocketTimeoutException) {
          } catch (_: Exception) {
          }
        }
      }
    }
    return found.values.toList()
  }

  // ---------- Pencocokan ----------

  class Pairing(val laptop: Laptop, val code: String, val token: String)

  @Volatile var pairing: Pairing? = null
    private set

  /** Mulai mencocokkan: tukar kunci publik, hitung kode yang juga tampil di laptop. null jika laptop tidak menjawab. */
  fun startPairing(context: Context, laptop: Laptop): Pairing? = runCatching {
    val gen = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }
    val pair = gen.generateKeyPair()
    val myPub = encodePoint(pair.public as ECPublicKey)
    val body = JSONObject().put("id", Store(context).lanId).put("model", Build.MODEL ?: "HP")
      .put("pub", Base64.encodeToString(myPub, Base64.NO_WRAP)).toString().toByteArray()
    val conn = open("http://${laptop.host}:${laptop.port}/lan/hello", 5000)
    conn.requestMethod = "POST"
    conn.doOutput = true
    conn.outputStream.use { it.write(body) }
    if (conn.responseCode != 200) return null
    val reply = JSONObject(conn.inputStream.bufferedReader().readText())
    val desktopPub = Base64.decode(reply.getString("pub"), Base64.DEFAULT)
    val shared = agree(pair, desktopPub)
    val (code, token) = derive(shared, myPub, desktopPub)
    Pairing(laptop.copy(name = reply.optString("name", laptop.name).take(60)), code, token).also { pairing = it }
  }.getOrNull()

  /** Jawaban pengguna di HP. Menunggu jawaban laptop. true jika keduanya Cocok dan laptop membuktikan token yang sama. */
  fun confirm(context: Context, match: Boolean): Boolean {
    val p = pairing ?: return false
    pairing = null
    return runCatching {
      val body = JSONObject().put("id", Store(context).lanId).put("match", match)
        .put("mac", Store.hmac(p.token, "confirm".toByteArray())).toString().toByteArray()
      val conn = open("http://${p.laptop.host}:${p.laptop.port}/lan/confirm", 95_000)
      conn.requestMethod = "POST"
      conn.doOutput = true
      conn.outputStream.use { it.write(body) }
      if (conn.responseCode != 200 || !match) return false
      val proof = JSONObject(conn.inputStream.bufferedReader().readText()).optString("proof")
      if (!MessageDigest.isEqual(proof.toByteArray(), Store.hmac(p.token, "desktop-confirm".toByteArray()).toByteArray())) return false
      Store(context).pairedLan(p.token, p.laptop.host, p.laptop.port, p.laptop.name)
      LinkWatch.reset()
      true
    }.getOrDefault(false)
  }

  fun cancel() { pairing = null }

  // ---------- Amplop terenkripsi ----------

  private val random = SecureRandom()
  private fun key(token: String) = Mac.getInstance("HmacSHA256").run {
    init(SecretKeySpec(token.toByteArray(), "HmacSHA256")); doFinal("onelink-lan".toByteArray())
  }

  fun seal(token: String, plain: ByteArray, aad: String): ByteArray {
    val nonce = ByteArray(12).also { random.nextBytes(it) }
    val c = Cipher.getInstance("AES/GCM/NoPadding")
    c.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key(token), "AES"), GCMParameterSpec(128, nonce))
    c.updateAAD(aad.toByteArray())
    return nonce + c.doFinal(plain) // isi terenkripsi diikuti tag 16 byte, sama dengan lan.js
  }

  fun open(token: String, sealed: ByteArray, aad: String): ByteArray {
    require(sealed.size >= 28)
    val c = Cipher.getInstance("AES/GCM/NoPadding")
    c.init(Cipher.DECRYPT_MODE, SecretKeySpec(key(token), "AES"), GCMParameterSpec(128, sealed.copyOfRange(0, 12)))
    c.updateAAD(aad.toByteArray())
    return c.doFinal(sealed, 12, sealed.size - 12)
  }

  /**
   * Kirim satu permintaan ke laptop lewat amplop: path sama dengan jalur adb (/notify, /clip, /file, ...).
   * Hasil: Pair(status HTTP dari laptop, isi jawaban), atau null jika laptop tidak terjangkau.
   */
  fun send(context: Context, path: String, body: ByteArray, extra: Map<String, String> = emptyMap(), timeoutMs: Int = 15_000): Pair<Int, ByteArray>? {
    val store = Store(context)
    val token = store.token ?: return null
    return runCatching {
      val env = JSONObject().put("path", path).put("body", Base64.encodeToString(body, Base64.NO_WRAP))
      extra.forEach { (k, v) -> env.put(k, v) }
      val sealed = seal(token, env.toString().toByteArray(), "up")
      val conn = route(context, "/lan/x", timeoutMs, poll = false) {
        requestMethod = "POST"
        doOutput = true
        setRequestProperty("x-id", store.lanId)
        setFixedLengthStreamingMode(sealed.size)
      } ?: return null
      conn.outputStream.use { it.write(sealed) }
      if (conn.responseCode != 200) return@runCatching (conn.responseCode to ByteArray(0))
      val reply = JSONObject(String(open(token, conn.inputStream.readBytes(), "down")))
      reply.optInt("status", 500) to Base64.decode(reply.optString("body", ""), Base64.DEFAULT)
    }.getOrNull()
  }

  /** Tunggu perintah dari laptop (sampai ~25 detik). Daftar kosong jika tidak ada; null jika laptop tidak terjangkau. */
  fun poll(context: Context): JSONArray? {
    val store = Store(context)
    val token = store.token ?: return null
    return runCatching {
      val conn = route(context, "/lan/poll?id=${store.lanId}", 32_000, poll = true) {} ?: return null
      if (conn.responseCode != 200) return null
      JSONArray(String(open(token, conn.inputStream.readBytes(), "down")))
    }.getOrNull()
  }

  /** WiFi baru saja tidak menjawab: sampai saat ini (elapsedRealtime) langsung lewat Bluetooth. */
  @Volatile private var wifiDownUntil = 0L

  /**
   * Buka sambungan ke laptop: WiFi dulu, lalu Bluetooth (BtLink) jika WiFi tidak terjangkau.
   * Pindah jalur hanya jika sambungannya sendiri gagal, sebelum isi dikirim, supaya tidak ada yang terkirim dua kali.
   */
  private fun route(context: Context, path: String, readMs: Int, poll: Boolean, prepare: HttpURLConnection.() -> Unit): HttpURLConnection? {
    val store = Store(context)
    val host = store.lanHost ?: return null
    val now = SystemClock.elapsedRealtime()
    if (now >= wifiDownUntil || !BtLink.usable(context)) {
      runCatching { return open("http://$host:${store.lanPort}$path", readMs).apply { prepare(); connect() }.also { BtLink.active = false } }
      wifiDownUntil = now + 30_000
    }
    val port = BtLink.port(context, poll) ?: return null
    // Satu permintaan per sambungan, dan batas tunggu lebih longgar karena Bluetooth lebih lambat
    return open("http://127.0.0.1:$port$path", maxOf(readMs, 15_000)).apply { setRequestProperty("Connection", "close"); prepare(); connect() }
  }

  private fun open(url: String, readMs: Int) = (URL(url).openConnection() as HttpURLConnection).apply {
    connectTimeout = 3000
    readTimeout = readMs
    useCaches = false
  }

  // Titik kurva P-256 dalam bentuk tak-terkompresi: 0x04 | x (32) | y (32)
  /** Rahasia ECDH dengan kunci publik laptop (65 byte tak-terkompresi). */
  fun agree(pair: java.security.KeyPair, otherPub: ByteArray): ByteArray {
    val params = (pair.public as ECPublicKey).params
    val other = KeyFactory.getInstance("EC").generatePublic(ECPublicKeySpec(decodePoint(otherPub), params))
    return KeyAgreement.getInstance("ECDH").run {
      init(pair.private)
      doPhase(other, true)
      generateSecret()
    }
  }

  /** Kode 6 digit dan token dari rahasia bersama, sama persis dengan deriveFromShared di lan.js. */
  fun derive(shared: ByteArray, phonePub: ByteArray, desktopPub: ByteArray): Pair<String, String> {
    val digest = MessageDigest.getInstance("SHA-256").run {
      update("onelink-code".toByteArray()); update(shared); update(phonePub); update(desktopPub); digest()
    }
    val code = ((ByteBuffer.wrap(digest, 0, 4).int.toLong() and 0xffffffffL) % 1_000_000).toString().padStart(6, '0')
    val token = Mac.getInstance("HmacSHA256").run {
      init(SecretKeySpec(shared, "HmacSHA256"))
      update("onelink-token".toByteArray()); update(phonePub); update(desktopPub)
      doFinal().joinToString("") { "%02x".format(it) }
    }
    return code to token
  }

  fun encodePoint(key: ECPublicKey): ByteArray {
    fun fixed(n: BigInteger): ByteArray {
      val b = n.toByteArray()
      return when {
        b.size == 32 -> b
        b.size > 32 -> b.copyOfRange(b.size - 32, b.size)
        else -> ByteArray(32 - b.size) + b
      }
    }
    return byteArrayOf(4) + fixed(key.w.affineX) + fixed(key.w.affineY)
  }

  private fun decodePoint(b: ByteArray): ECPoint {
    require(b.size == 65 && b[0] == 4.toByte())
    return ECPoint(BigInteger(1, b.copyOfRange(1, 33)), BigInteger(1, b.copyOfRange(33, 65)))
  }
}
