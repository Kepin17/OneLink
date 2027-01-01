package com.onecamera

import android.graphics.ImageFormat
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraCharacteristics as C
import android.hardware.camera2.CameraExtensionCharacteristics
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CameraMetadata as M
import android.media.MediaRecorder
import android.os.Build
import android.util.Size
import kotlin.math.abs
import kotlin.math.atan

/** Satu kamera yang dipakai app. wide: id kamera lebar terpisah, jika lensa 0,5 tidak bisa dicapai lewat zoom. */
class Lens(val id: String, val c: C, val wide: String?) {
  val caps: Set<Int> = c.get(C.REQUEST_AVAILABLE_CAPABILITIES)?.toSet() ?: emptySet()
  val level: Int = c.get(C.INFO_SUPPORTED_HARDWARE_LEVEL) ?: M.INFO_SUPPORTED_HARDWARE_LEVEL_LEGACY
  val raw get() = M.REQUEST_AVAILABLE_CAPABILITIES_RAW in caps && sizes(ImageFormat.RAW_SENSOR).isNotEmpty()
  val iso = c.get(C.SENSOR_INFO_SENSITIVITY_RANGE)?.let { it.lower..it.upper }
  val time = c.get(C.SENSOR_INFO_EXPOSURE_TIME_RANGE)?.let { it.lower..it.upper }
  val manual get() = M.REQUEST_AVAILABLE_CAPABILITIES_MANUAL_SENSOR in caps && iso != null && time != null
  /** Lima terang berbeda sekaligus hanya mungkin jika ISO dan rana bisa diatur per jepretan. */
  val bracket get() = manual && level != M.INFO_SUPPORTED_HARDWARE_LEVEL_LEGACY
  val boost: Int = c.get(C.CONTROL_POST_RAW_SENSITIVITY_BOOST_RANGE)?.upper ?: 100
  val zooms = c.get(C.CONTROL_ZOOM_RATIO_RANGE)
  val far = c.get(C.LENS_INFO_MINIMUM_FOCUS_DISTANCE) ?: 0f
  val flash = c.get(C.FLASH_INFO_AVAILABLE) == true
  val sensor: Int = c.get(C.SENSOR_ORIENTATION) ?: 90
  val front get() = c.get(C.LENS_FACING) == M.LENS_FACING_FRONT
  val white: Set<Int> = c.get(C.CONTROL_AWB_AVAILABLE_MODES)?.toSet() ?: emptySet()
  /** Penghalus derau dan penajam bawaan yang paling ringan. Penggabungnya mengerjakan keduanya sendiri setelah jepretannya jadi satu, dan hasilnya lebih alami. */
  val calm: Int? = c.get(C.NOISE_REDUCTION_AVAILABLE_NOISE_REDUCTION_MODES)?.let { all -> listOf(M.NOISE_REDUCTION_MODE_MINIMAL, M.NOISE_REDUCTION_MODE_FAST).firstOrNull { it in all } }
  val plain: Boolean = c.get(C.EDGE_AVAILABLE_EDGE_MODES)?.contains(M.EDGE_MODE_OFF) == true
  val zslEdge: Boolean = c.get(C.EDGE_AVAILABLE_EDGE_MODES)?.contains(M.EDGE_MODE_ZERO_SHUTTER_LAG) == true
  val zslNoise: Boolean = c.get(C.NOISE_REDUCTION_AVAILABLE_NOISE_REDUCTION_MODES)?.contains(M.NOISE_REDUCTION_MODE_ZERO_SHUTTER_LAG) == true
  /** Foto ukuran penuh bisa mengalir secepat bidikannya, jadi gambar terakhir selalu siap dipakai. */
  val swift: Boolean by lazy { level != M.INFO_SUPPORTED_HARDWARE_LEVEL_LEGACY && runCatching { c.get(C.SCALER_STREAM_CONFIGURATION_MAP)!!.getOutputMinFrameDuration(ImageFormat.YUV_420_888, still) in 1..42_000_000L }.getOrDefault(false) }
  val focus: Set<Int> = c.get(C.CONTROL_AF_AVAILABLE_MODES)?.toSet() ?: emptySet()
  // Bukan toFloat(): Rational punya metode tersembunyi dengan nama itu, dan Android melarang app memanggilnya
  val evStep = c.get(C.CONTROL_AE_COMPENSATION_STEP)?.let { if (it.denominator == 0) 0f else it.numerator * 1f / it.denominator } ?: 0f
  val evRange = c.get(C.CONTROL_AE_COMPENSATION_RANGE)?.let { it.lower..it.upper } ?: 0..0
  fun sizes(format: Int): List<Size> = c.get(C.SCALER_STREAM_CONFIGURATION_MAP)?.getOutputSizes(format)?.toList() ?: emptyList()

  /** Foto terbesar berbentuk 4:3. Penggabungnya memakai YUV, karena JPEG sudah dipadatkan. */
  val still: Size get() = stills.first()
  /** Terbesar dulu. Yang berikutnya dicoba jika HP menolak ukuran sebelumnya bersama pratinjau. */
  val stills: List<Size> get() {
    val all = sizes(ImageFormat.YUV_420_888).filter { it.width % 2 == 0 && it.height % 2 == 0 && it.width.toLong() * it.height <= 17_000_000 }.sortedByDescending { it.width.toLong() * it.height }
    val good = all.filter(::four).ifEmpty { all }
    return listOfNotNull(good.first(), good.firstOrNull { it.width.toLong() * it.height <= 8_500_000 }, good.firstOrNull { it.width <= 1920 }).distinct()
  }
  val preview: Size get() { val all = c.get(C.SCALER_STREAM_CONFIGURATION_MAP)?.getOutputSizes(SurfaceTexture::class.java).orEmpty().filter { it.width <= 1920 && it.height <= 1440 }
    // Lebar layar bidik 1080 piksel: lebih besar dari itu hanya menambah kerja HP, tidak menambah tajam
    val good = all.filter(::four).ifEmpty { all }; return good.filter { it.height <= 1200 }.maxByOrNull { it.width } ?: good.minBy { it.width } }
  /** Bidikan video: 16:9, selebar layar. */
  val wideView: Size get() { val all = c.get(C.SCALER_STREAM_CONFIGURATION_MAP)?.getOutputSizes(SurfaceTexture::class.java).orEmpty().filter { it.width * 9 == it.height * 16 && it.height <= 1080 }; return all.maxByOrNull { it.width } ?: preview }
  val films by lazy { Films(this) }
  /** Zoom yang benar-benar dipakai kamera untuk zoom yang diminta. */
  fun real(zoom: Float) = zooms?.let { zoom.coerceIn(it.lower, it.upper) } ?: zoom.coerceIn(1f, c.get(C.SCALER_AVAILABLE_MAX_DIGITAL_ZOOM) ?: 1f)
  /** Jarak fokus lensa untuk gambar selebar width titik, pada zoom 1. */
  fun focal(width: Int): Float { val f = c.get(C.LENS_INFO_AVAILABLE_FOCAL_LENGTHS)?.firstOrNull() ?: 0f; val s = c.get(C.SENSOR_INFO_PHYSICAL_SIZE)?.width ?: 0f; return if (f > 0 && s > 0) f / s * width else width * 0.72f }
  private fun four(s: Size) = abs(s.width * 3f / (s.height * 4) - 1) < 0.02f
}

object Probe {
  /** Isi lensa tidak berubah selama app hidup, dan membacanya dari sistem lambat. Jadi cukup sekali per proses. */
  @Volatile var back: Lens? = null; private set
  @Volatile var front: Lens? = null; private set
  @Volatile var wide: Lens? = null; private set
  fun load(m: CameraManager) { if (back == null) back = lens(m, false); if (front == null) front = lens(m, true); if (wide == null) wide = back?.wide?.let { Lens(it, m.getCameraCharacteristics(it), null) }; for (l in listOf(back, front, wide)) if (l != null) { l.films; Extra.load(m, l) } }

  /** Kamera utama untuk satu sisi, atau null jika HP tidak punya. */
  fun lens(m: CameraManager, front: Boolean): Lens? {
    val want = if (front) M.LENS_FACING_FRONT else M.LENS_FACING_BACK
    val side = m.cameraIdList.mapNotNull { id -> runCatching { id to m.getCameraCharacteristics(id) }.getOrNull() }.filter { it.second.get(C.LENS_FACING) == want }
    val main = side.firstOrNull() ?: return null // Android menaruh kamera utama paling depan
    val low = main.second.get(C.CONTROL_ZOOM_RATIO_RANGE)?.lower ?: 1f
    // Lensa lebar: sudut pandangnya paling sedikit 1,35 kali kamera utama
    val wide = if (front || low < 0.9f) null else side.drop(1).filter { angle(it.second) > angle(main.second) * 1.35f }.maxByOrNull { angle(it.second) }?.first
    return Lens(main.first, main.second, wide)
  }

  private fun angle(c: C): Float {
    val f = c.get(C.LENS_INFO_AVAILABLE_FOCAL_LENGTHS)?.minOrNull() ?: return 0f; val s = c.get(C.SENSOR_INFO_PHYSICAL_SIZE) ?: return 0f
    return Math.toDegrees(2 * atan(s.width / (2 * f)).toDouble()).toFloat()
  }

  fun ability(): Ability? {
    val l = back ?: front ?: return null
    val map = l.c.get(C.SCALER_STREAM_CONFIGURATION_MAP)
    val uhd = map?.getOutputSizes(MediaRecorder::class.java)?.firstOrNull { it.width == 3840 && it.height == 2160 }
    val video4k = uhd != null && runCatching { map.getOutputMinFrameDuration(MediaRecorder::class.java, uhd) <= 34_000_000 }.getOrDefault(false)
    val fps = l.c.get(C.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES)?.filter { it.lower == it.upper }?.map { it.upper }?.distinct()?.sorted() ?: emptyList()
    return Ability(l.raw, l.manual, (l.zooms?.lower ?: 1f) < 0.9f || l.wide != null, l.bracket, video4k, fps, level(l.level))
  }

  private fun level(v: Int) = when (v) { 0 -> "LIMITED"; 1 -> "FULL"; 2 -> "LEGACY"; 3 -> "LEVEL_3"; 4 -> "EXTERNAL"; else -> "$v" }

  /** Semua yang perlu diketahui untuk fitur berikutnya (RAW, Steady, HDR, 24 fps), tanpa data pribadi. */
  fun report(m: CameraManager) = buildString {
    appendLine("Olyzano Cam, laporan kamera"); appendLine("HP: ${Build.MANUFACTURER} ${Build.MODEL}, Android ${Build.VERSION.RELEASE} (SDK ${Build.VERSION.SDK_INT})")
    val ids = runCatching { m.cameraIdList.toList() }.getOrElse { appendLine("Daftar kamera tidak terbaca: $it"); emptyList() }; appendLine("Kamera: ${ids.joinToString().ifEmpty { "tidak ada" }}")
    for (id in ids) runCatching {
      val c = m.getCameraCharacteristics(id); val l = Lens(id, c, null)
      fun names(prefix: String, v: Collection<Int>) = v.sorted().joinToString(" ") { n -> M::class.java.fields.firstOrNull { it.name.startsWith(prefix) && it.type == Int::class.javaPrimitiveType && it.getInt(null) == n }?.name?.removePrefix(prefix) ?: "$n" }
      appendLine(); appendLine("Kamera $id, ${if (l.front) "depan" else "belakang"}, level ${level(l.level)}")
      appendLine("  kemampuan: ${names("REQUEST_AVAILABLE_CAPABILITIES_", l.caps)}")
      appendLine("  lensa: ${c.get(C.LENS_INFO_AVAILABLE_FOCAL_LENGTHS)?.joinToString()} mm, f/${c.get(C.LENS_INFO_AVAILABLE_APERTURES)?.joinToString()}, sudut ${angle(c).toInt()} derajat, fokus terdekat ${l.far} dioptri")
      appendLine("  zoom: ${l.zooms ?: "tidak ada"}, lensa fisik: ${c.physicalCameraIds.joinToString().ifEmpty { "-" }}, arah sensor ${l.sensor}")
      appendLine("  ISO: ${l.iso ?: "tertutup"}, rana: ${l.time?.let { "${it.first} sampai ${it.last} ns" } ?: "tertutup"}, penguat: ${l.boost}")
      appendLine("  RAW: ${l.sizes(ImageFormat.RAW_SENSOR).joinToString().ifEmpty { "tidak ada" }}; RAW10: ${l.sizes(ImageFormat.RAW10).joinToString().ifEmpty { "tidak ada" }}")
      appendLine("  YUV terbesar: ${l.sizes(ImageFormat.YUV_420_888).maxByOrNull { it.width * it.height }}; JPEG terbesar: ${l.sizes(ImageFormat.JPEG).maxByOrNull { it.width * it.height }}; Ultra HDR: ${Build.VERSION.SDK_INT >= 34 && l.sizes(ImageFormat.JPEG_R).isNotEmpty()}")
      appendLine("  terang: ${names("CONTROL_AE_MODE_", c.get(C.CONTROL_AE_AVAILABLE_MODES)?.toList() ?: emptyList())}, ${l.evRange} kali ${l.evStep}")
      appendLine("  fokus: ${names("CONTROL_AF_MODE_", l.focus)}; warna: ${names("CONTROL_AWB_MODE_", l.white)}; tonemap: ${names("TONEMAP_MODE_", c.get(C.TONEMAP_AVAILABLE_TONE_MAP_MODES)?.toList() ?: emptyList())}")
      appendLine("  derau: ${names("NOISE_REDUCTION_MODE_", c.get(C.NOISE_REDUCTION_AVAILABLE_NOISE_REDUCTION_MODES)?.toList() ?: emptyList())}; penajam: ${names("EDGE_MODE_", c.get(C.EDGE_AVAILABLE_EDGE_MODES)?.toList() ?: emptyList())}")
      appendLine("  fps: ${c.get(C.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES)?.joinToString()}")
      appendLine("  stabil video: ${names("CONTROL_VIDEO_STABILIZATION_MODE_", c.get(C.CONTROL_AVAILABLE_VIDEO_STABILIZATION_MODES)?.toList() ?: emptyList())}; OIS: ${names("LENS_OPTICAL_STABILIZATION_MODE_", c.get(C.LENS_INFO_AVAILABLE_OPTICAL_STABILIZATION)?.toList() ?: emptyList())}")
      val map = c.get(C.SCALER_STREAM_CONFIGURATION_MAP)
      appendLine("  video: ${map?.getOutputSizes(MediaRecorder::class.java)?.filter { it.width >= 1920 }?.joinToString { s -> "$s ${(1e9 / maxOf(1, map.getOutputMinFrameDuration(MediaRecorder::class.java, s))).toInt()} fps" }}; cepat: ${map?.highSpeedVideoFpsRanges?.joinToString()?.ifEmpty { "-" }}")
      if (Build.VERSION.SDK_INT >= 33) appendLine("  HDR 10-bit: ${c.get(C.REQUEST_AVAILABLE_DYNAMIC_RANGE_PROFILES)?.supportedProfiles?.joinToString() ?: "tidak ada"}")
      appendLine("  kunci tegak: ${l.films.round ?: "tidak ada"}, ukuran 4:3: ${map?.getOutputSizes(SurfaceTexture::class.java)?.filter { it.width * 3 == it.height * 4 && it.width >= 1440 }?.joinToString { s -> "$s ${(1e9 / maxOf(1, map.getOutputMinFrameDuration(SurfaceTexture::class.java, s))).toInt()} fps" }}")
      appendLine("  waktu sensor: ${if (c.get(C.SENSOR_INFO_TIMESTAMP_SOURCE) == M.SENSOR_INFO_TIMESTAMP_SOURCE_REALTIME) "REALTIME" else "UNKNOWN"}")
      if (Build.VERSION.SDK_INT >= 31) appendLine("  mode pabrikan: ${m.getCameraExtensionCharacteristics(id).supportedExtensions.joinToString(" ") { when (it) { CameraExtensionCharacteristics.EXTENSION_NIGHT -> "MALAM"; CameraExtensionCharacteristics.EXTENSION_HDR -> "HDR"; CameraExtensionCharacteristics.EXTENSION_BOKEH -> "BOKEH"; CameraExtensionCharacteristics.EXTENSION_AUTOMATIC -> "AUTO"; else -> "$it" } }.ifEmpty { "tidak ada" }}")
    }.onFailure { appendLine("  tidak terbaca: $it") }
  }
}
