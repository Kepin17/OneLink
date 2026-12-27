package com.onelink

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothClass
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.SystemClock
import org.json.JSONArray
import org.json.JSONObject
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.UUID
import kotlin.concurrent.thread

/**
 * Bluetooth HP: daftar perangkat, dan jalur cadangan ke laptop untuk mode Tanpa debug.
 * Jalurnya hanya pipa: port lokal di HP diteruskan lewat RFCOMM ke server WiFi laptop (btlink.js di laptop),
 * jadi enkripsi dan token tetap yang di LanLink. HP dan laptop harus sudah dipasangkan di Setelan Bluetooth.
 */
@SuppressLint("MissingPermission") // tiap pintu masuk memeriksa allowed() dulu
object BtLink {
  // Satu saluran RFCOMM hanya memuat satu sambungan, jadi menunggu perintah dan mengirim dipisah. Sama dengan UUIDS di btlink.js
  private val UUID_POLL = UUID.fromString("6f6e654c-696e-6b00-8001-00805f9b34fb")
  private val UUID_SEND = UUID.fromString("6f6e654c-696e-6b00-8002-00805f9b34fb")

  /** Sambungan terakhir ke laptop lewat Bluetooth, bukan WiFi. */
  @Volatile var active = false

  /** Laptop tidak terjangkau lewat Bluetooth: jangan dicoba lagi sebelum ini, karena mencari perangkat menguras baterai. */
  @Volatile private var retryAt = 0L
  private val ports = HashMap<UUID, ServerSocket>()

  fun allowed(context: Context) = Build.VERSION.SDK_INT < 31 ||
    context.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED

  private fun adapter(context: Context): BluetoothAdapter? =
    if (!allowed(context)) null else context.getSystemService(BluetoothManager::class.java)?.adapter?.takeIf { it.isEnabled }

  /** Perangkat Bluetooth HP [{mac, name, connected, battery}], atau null jika izin belum diberikan. */
  fun devices(context: Context): JSONArray? {
    if (!allowed(context)) return null
    val out = JSONArray()
    adapter(context)?.bondedDevices?.forEach { d ->
      // isConnected dan getBatteryLevel tersembunyi di SDK; jika diblokir, perangkat dianggap tidak tersambung
      val connected = hidden(d, "isConnected") == true
      if (connected) out.put(JSONObject().put("mac", d.address).put("name", d.name ?: d.address).put("connected", true).put("battery", hidden(d, "getBatteryLevel") ?: -1))
    }
    return out
  }

  private fun hidden(d: BluetoothDevice, method: String) = runCatching { BluetoothDevice::class.java.getMethod(method).invoke(d) }.getOrNull()

  /** Laptop di antara perangkat yang sudah dipasangkan: yang bernama sama dengan laptop oneLink, atau satu-satunya komputer. */
  private fun laptop(context: Context): BluetoothDevice? {
    val computers = adapter(context)?.bondedDevices?.filter { it.bluetoothClass?.majorDeviceClass == BluetoothClass.Device.Major.COMPUTER } ?: return null
    return computers.firstOrNull { it.name == Store(context).lanName } ?: computers.singleOrNull()
  }

  /** Laptop baru tersambung? Jika ya, jalur Bluetooth langsung boleh dicoba lagi. */
  fun laptopNear(context: Context, device: BluetoothDevice): Boolean {
    if (laptop(context)?.address != device.address) return false
    retryAt = 0L
    return true
  }

  fun usable(context: Context) = SystemClock.elapsedRealtime() >= retryAt && laptop(context) != null

  /** Port lokal yang diteruskan ke laptop, atau null jika Bluetooth tidak bisa dipakai. */
  @Synchronized
  fun port(context: Context, poll: Boolean): Int? {
    if (!usable(context)) return null
    val uuid = if (poll) UUID_POLL else UUID_SEND
    val app = context.applicationContext
    return ports.getOrPut(uuid) {
      ServerSocket(0, 20, InetAddress.getByName("127.0.0.1")).also { server ->
        // Satu per satu: sambungan berikutnya menunggu di antrean sampai yang ini selesai
        thread(name = "oneLink-bt", isDaemon = true) {
          while (true) {
            val local = server.accept()
            runCatching { forward(app, uuid, local) }
            runCatching { local.close() }
          }
        }
      }
    }.localPort
  }

  private fun forward(context: Context, uuid: UUID, local: Socket) {
    val remote = laptop(context)?.createRfcommSocketToServiceRecord(uuid) ?: return
    try {
      try {
        remote.connect()
      } catch (e: java.io.IOException) {
        active = false
        retryAt = SystemClock.elapsedRealtime() + 20_000
        throw e
      }
      active = true
      val up = thread(isDaemon = true) {
        pipe(local.getInputStream(), remote.outputStream)
        runCatching { remote.close() } // app berhenti menunggu: lepaskan saluran supaya permintaan berikutnya bisa masuk
      }
      pipe(remote.inputStream, local.getOutputStream()) // selesai saat laptop menutup sesudah menjawab
      runCatching { local.close() }
      up.join(2000)
    } finally {
      runCatching { remote.close() }
    }
  }

  private fun pipe(from: InputStream, to: OutputStream) {
    runCatching {
      val buf = ByteArray(16 * 1024)
      while (true) {
        val n = from.read(buf)
        if (n < 0) break
        to.write(buf, 0, n)
        to.flush()
      }
    }
  }
}
