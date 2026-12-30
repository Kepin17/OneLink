package com.onelink.wear

import kotlin.math.PI
import kotlin.math.asin
import kotlin.math.atan2

/**
 * Arah lengan menjadi posisi titik laser 0..1 di slide. Masukannya posisi jam (quaternion dari sensor rotasi tanpa kompas).
 * Hanya arah lengan yang dihitung, jadi memutar pergelangan tidak menggeser titik. Tanpa Android, bisa diuji di komputer.
 */
class Pointer(private val rightWrist: Boolean = false) {
  private var yaw0 = 0.0
  private var pitch0 = 0.0
  private var centered = false
  private var sx = 0.5
  private var sy = 0.5

  /** Jadikan arah tangan berikutnya sebagai tengah layar. */
  fun center() { centered = false }

  fun feed(qx: Float, qy: Float, qz: Float, qw: Float): Pair<Float, Float> {
    // Sumbu x jam di dunia nyata. Di tangan kiri sumbu itu menuju jari, di tangan kanan menuju siku.
    val side = if (rightWrist) -1.0 else 1.0
    val dx = side * (1 - 2.0 * (qy * qy + qz * qz))
    val dy = side * 2.0 * (qx * qy + qz * qw)
    val dz = side * 2.0 * (qx * qz - qy * qw)
    val yaw = atan2(dy, dx)
    val pitch = asin(dz.coerceIn(-1.0, 1.0))
    if (!centered) { yaw0 = yaw; pitch0 = pitch; centered = true; sx = 0.5; sy = 0.5 }
    var x = 0.5 - turn(yaw - yaw0) / WIDTH   // ke kanan berarti yaw mengecil
    var y = 0.5 - (pitch - pitch0) / HEIGHT
    // Lewat tepi: titik tertahan dan tengahnya ikut bergeser, jadi tangan yang kembali langsung terbaca
    if (x < 0 || x > 1) { val c = x.coerceIn(0.0, 1.0); yaw0 -= (x - c) * WIDTH; x = c }
    if (y < 0 || y > 1) { val c = y.coerceIn(0.0, 1.0); pitch0 -= (y - c) * HEIGHT; y = c }
    sx += (x - sx) * SMOOTH
    sy += (y - sy) * SMOOTH
    return sx.toFloat() to sy.toFloat()
  }

  private fun turn(a: Double): Double { var d = a; while (d > PI) d -= 2 * PI; while (d < -PI) d += 2 * PI; return d }

  companion object {
    private const val WIDTH = 0.70   // sekitar 40 derajat dari tepi ke tepi
    private const val HEIGHT = 0.42  // sekitar 24 derajat
    private const val SMOOTH = 0.45
  }
}
