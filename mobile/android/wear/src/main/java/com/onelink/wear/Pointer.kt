package com.onelink.wear

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.asin
import kotlin.math.atan2

/**
 * Arah lengan menjadi posisi titik laser 0..1 di slide. Masukannya posisi jam (quaternion dari sensor rotasi tanpa kompas).
 * Hanya arah lengan yang dihitung, jadi memutar pergelangan tidak menggeser titik. Tanpa Android, bisa diuji di komputer.
 */
class Pointer(rightWrist: Boolean = false) {
  /** Sumbu jam menuju siku, bukan jari. Ditebak dari pilihan tangan, dan dibetulkan sendiri oleh kalibrasi. */
  var rightWrist = rightWrist; private set
  private var yaw0 = 0.0
  private var pitch0 = 0.0
  private var centered = false
  private var sx = 0.5
  private var sy = 0.5
  private var lastYaw = 0.0
  private var lastPitch = 0.0
  private var lastAt = 0L
  private var vx = 0.0
  private var vy = 0.0
  /** Arah beberapa saat terakhir: (waktu, yaw, pitch). */
  private val past = ArrayDeque<Triple<Long, Double, Double>>()
  /** Tengahnya sudah ditetapkan pemakai, jadi menunjuk ke luar layar tidak boleh menggesernya. */
  private var fixed = false
  /** Lebar dan tinggi layar dalam radian dilihat dari tempat berdiri. Ditebak sampai dikalibrasi. */
  var width = WIDTH; private set
  var height = HEIGHT; private set

  /** Pakai ukuran layar dari kalibrasi sebelumnya. */
  fun size(w: Double, h: Double) { width = w; height = h }

  /**
   * Arah lengan (yaw, pitch) sesaat sebelum layar jam diketuk. Ketukan itu sendiri mengguncang tangan yang menunjuk,
   * jadi bacaan terakhir tidak dipakai; yang dipakai rata rata 0,6 sampai 0,2 detik sebelumnya.
   */
  fun mark(): Pair<Double, Double> {
    val calm = past.filter { lastAt - it.first in STEADY }
    if (calm.isEmpty()) return lastYaw to lastPitch
    return (lastYaw + calm.map { turn(it.second - lastYaw) }.average()) to calm.map { it.third }.average()
  }

  /** Kalibrasi dua titik: arah pojok kiri atas dan kanan bawah. false jika kedua titik tidak masuk akal. */
  fun fit(topLeft: Pair<Double, Double>, bottomRight: Pair<Double, Double>): Boolean {
    var end = bottomRight
    val w = turn(topLeft.first - end.first)
    var h = topLeft.second - end.second
    // Lebarnya benar tetapi tingginya terbalik: arah jam dibaca mundur (ke siku), misalnya jam dipakai dengan tombol menghadap
    // ke arah lain. Membaliknya menggeser yaw setengah putaran (selisihnya tetap) dan membalik pitch
    if (w >= 0.1 && h <= -0.05) {
      rightWrist = !rightWrist
      end = turn(end.first + PI) to -end.second
      h = -h
      lastYaw = turn(lastYaw + PI); lastPitch = -lastPitch; past.clear()
    }
    if (w < 0.1 || h < 0.05) return false
    width = w; height = h
    yaw0 = end.first + w / 2; pitch0 = end.second + h / 2
    centered = true; fixed = true; sx = 0.5; sy = 0.5; vx = 0.0; vy = 0.0
    return true
  }

  /** Jadikan arah tangan sekarang sebagai tengah layar. Sebelum ada bacaan, arah pertama yang dipakai. */
  fun center() {
    if (past.isEmpty()) { centered = false; return }
    val (yaw, pitch) = mark()
    yaw0 = yaw; pitch0 = pitch; centered = true; fixed = true; sx = 0.5; sy = 0.5; vx = 0.0; vy = 0.0
  }

  fun feed(qx: Float, qy: Float, qz: Float, qw: Float, at: Long = lastAt + 20): Pair<Float, Float> {
    // Sumbu x jam di dunia nyata. Di tangan kiri sumbu itu menuju jari, di tangan kanan menuju siku.
    val side = if (rightWrist) -1.0 else 1.0
    val dx = side * (1 - 2.0 * (qy * qy + qz * qz))
    val dy = side * 2.0 * (qx * qy + qz * qw)
    val dz = side * 2.0 * (qx * qz - qy * qw)
    val yaw = atan2(dy, dx)
    val pitch = asin(dz.coerceIn(-1.0, 1.0))
    val dt = ((at - lastAt) / 1000.0).coerceIn(0.005, 0.1)
    lastYaw = yaw; lastPitch = pitch; lastAt = at
    past.addLast(Triple(at, yaw, pitch))
    while (at - past.first().first > STEADY.last) past.removeFirst()
    if (!centered) { yaw0 = yaw; pitch0 = pitch; centered = true; sx = 0.5; sy = 0.5 }
    var x = 0.5 - turn(yaw - yaw0) / width   // ke kanan berarti yaw mengecil
    var y = 0.5 - (pitch - pitch0) / height
    // Lewat tepi titik tertahan. Selama tengahnya belum ditetapkan, tengah ikut bergeser supaya tangan yang kembali langsung terbaca
    if (x < 0 || x > 1) { val c = x.coerceIn(0.0, 1.0); if (!fixed) yaw0 -= (x - c) * width; x = c }
    if (y < 0 || y > 1) { val c = y.coerceIn(0.0, 1.0); if (!fixed) pitch0 -= (y - c) * height; y = c }
    // Penghalus menyesuaikan kecepatan (One Euro): tangan diam dihaluskan kuat supaya tidak gemetar, tangan bergerak hampir tanpa jeda
    vx += ((x - sx) / dt - vx) * mix(1.0, dt)
    vy += ((y - sy) / dt - vy) * mix(1.0, dt)
    sx += (x - sx) * mix(STILL + FOLLOW * abs(vx), dt)
    sy += (y - sy) * mix(STILL + FOLLOW * abs(vy), dt)
    return sx.toFloat() to sy.toFloat()
  }

  /** Bobot penghalus untuk frekuensi potong (Hz) dan jarak waktu dt (detik). */
  private fun mix(cutoff: Double, dt: Double) = 1 / (1 + 1 / (2 * PI * cutoff * dt))

  private fun turn(a: Double): Double { var d = a; while (d > PI) d -= 2 * PI; while (d < -PI) d += 2 * PI; return d }

  companion object {
    private const val WIDTH = 0.70   // sekitar 40 derajat dari tepi ke tepi
    private const val HEIGHT = 0.42  // sekitar 24 derajat
    private const val STILL = 0.9 // Hz saat diam: makin kecil makin tenang, tetapi makin lambat menyusul
    private const val FOLLOW = 6.0 // tambahan per layar per detik
    private val STEADY = 150L..450L // jendela arah yang dipakai saat menandai, milidetik sebelum ketukan
  }
}
