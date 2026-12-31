package com.onelink

import android.graphics.Rect
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraMetadata
import android.hardware.camera2.CaptureRequest
import android.hardware.camera2.params.MeteringRectangle
import android.os.Build
import org.json.JSONObject
import java.util.Locale
import kotlin.math.roundToInt

/**
 * Pengaturan mode Pro kamera oneLink (WatchCamera): zoom, preset, lampu, dan kendali manual.
 * Yang tidak didukung kamera HP tidak ditawarkan, jadi daftar di jam mengikuti kemampuan HP.
 */
class ProCamera {
  private class Option(val label: String, val set: CaptureRequest.Builder.() -> Unit)
  private class Control(val key: String, val name: String, val options: List<Option>, val manualOnly: Boolean = false) { var at = 0 }

  private var controls = listOf<Control>()
  var zoom = 1f; private set
  private var zoomMin = 1f
  private var zoomMax = 1f
  private var active: Rect? = null
  private var iso: Int? = null
  private var exposure: Long? = null
  private var flash = 0 // 0 mati, 1 kilat, 2 senter
  private var regions = false

  /** Titik yang disentuh untuk fokus, dalam koordinat sensor 0 sampai 1. null: fokus biasa. */
  var point: Pair<Float, Float>? = null

  val preset get() = controls.firstOrNull { it.key == "preset" }?.let { it.options[it.at].label } ?: "Otomatis"
  fun presets() = controls.firstOrNull { it.key == "preset" }?.options?.map { it.label } ?: emptyList()
  fun preset(label: String) { val i = presets().indexOf(label); if (i >= 0) pick("preset", i) }

  /** Semua kendali Pro kembali ke otomatis. */
  fun reset() { controls.filter { it.key != "preset" && it.key != "lamp" }.forEach { it.at = 0 } }
  val lamp get() = controls.firstOrNull { it.key == "lamp" }?.let { it.options[it.at].label }
  fun nextLamp() { controls.firstOrNull { it.key == "lamp" }?.let { pick("lamp", (it.at + 1) % it.options.size) } }

  private val manual get() = preset == "Manual"

  /** Baca kemampuan kamera yang sedang dibuka. Pilihan yang sama dipertahankan saat balik kamera. */
  fun load(c: CameraCharacteristics) {
    val before = controls.associate { it.key to it.options[it.at].label }
    active = c.get(CameraCharacteristics.SENSOR_INFO_ACTIVE_ARRAY_SIZE)
    val range = if (Build.VERSION.SDK_INT >= 30) c.get(CameraCharacteristics.CONTROL_ZOOM_RATIO_RANGE) else null
    zoomMin = range?.lower ?: 1f
    zoomMax = range?.upper ?: c.get(CameraCharacteristics.SCALER_AVAILABLE_MAX_DIGITAL_ZOOM) ?: 1f
    zoom = zoom.coerceIn(zoomMin, zoomMax)
    point = null
    regions = (c.get(CameraCharacteristics.CONTROL_MAX_REGIONS_AF) ?: 0) > 0

    val scenes = c.get(CameraCharacteristics.CONTROL_AVAILABLE_SCENE_MODES)?.toSet() ?: emptySet()
    val manualSensor = c.get(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES)?.contains(CameraMetadata.REQUEST_AVAILABLE_CAPABILITIES_MANUAL_SENSOR) == true
    val nearest = c.get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE) ?: 0f
    val isoRange = c.get(CameraCharacteristics.SENSOR_INFO_SENSITIVITY_RANGE)
    val timeRange = c.get(CameraCharacteristics.SENSOR_INFO_EXPOSURE_TIME_RANGE)
    val evRange = c.get(CameraCharacteristics.CONTROL_AE_COMPENSATION_RANGE)
    val evStep = c.get(CameraCharacteristics.CONTROL_AE_COMPENSATION_STEP)?.toFloat() ?: 0f
    val whites = c.get(CameraCharacteristics.CONTROL_AWB_AVAILABLE_MODES)?.toSet() ?: emptySet()

    fun scene(mode: Int): CaptureRequest.Builder.() -> Unit = { set(CaptureRequest.CONTROL_MODE, CameraMetadata.CONTROL_MODE_USE_SCENE_MODE); set(CaptureRequest.CONTROL_SCENE_MODE, mode) }

    // Preset memakai mode adegan kamera jika ada, selain itu ditiru dengan pengaturan biasa
    val presets = ArrayList<Option>()
    presets.add(Option("Otomatis") {})
    if (CameraMetadata.CONTROL_SCENE_MODE_NIGHT in scenes) presets.add(Option("Malam", scene(CameraMetadata.CONTROL_SCENE_MODE_NIGHT)))
    else if (evRange != null && evRange.upper > 0 && evStep > 0) presets.add(Option("Malam") {
      set(CaptureRequest.CONTROL_AE_EXPOSURE_COMPENSATION, (1f / evStep).roundToInt().coerceAtMost(evRange.upper))
      set(CaptureRequest.NOISE_REDUCTION_MODE, CameraMetadata.NOISE_REDUCTION_MODE_HIGH_QUALITY)
    })
    if (CameraMetadata.CONTROL_SCENE_MODE_SPORTS in scenes) presets.add(Option("Gerak cepat", scene(CameraMetadata.CONTROL_SCENE_MODE_SPORTS)))
    else if (manualSensor && isoRange != null && timeRange != null) presets.add(Option("Gerak cepat") {
      set(CaptureRequest.CONTROL_AE_MODE, CameraMetadata.CONTROL_AE_MODE_OFF)
      set(CaptureRequest.SENSOR_SENSITIVITY, isoRange.clamp(800)); set(CaptureRequest.SENSOR_EXPOSURE_TIME, timeRange.clamp(2_000_000L))
    })
    if (CameraMetadata.CONTROL_SCENE_MODE_LANDSCAPE in scenes) presets.add(Option("Pemandangan", scene(CameraMetadata.CONTROL_SCENE_MODE_LANDSCAPE)))
    else if (manualSensor && nearest > 0) presets.add(Option("Pemandangan") {
      set(CaptureRequest.CONTROL_AF_MODE, CameraMetadata.CONTROL_AF_MODE_OFF); set(CaptureRequest.LENS_FOCUS_DISTANCE, 0f)
    })
    presets.add(Option("Manual") {})

    val list = arrayListOf(Control("preset", "Preset", presets))
    if (c.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true) list.add(Control("lamp", "Lampu", listOf("Mati", "Kilat", "Senter").mapIndexed { i, label -> Option(label) { flash = i } }))
    if (evRange != null && evRange.upper > evRange.lower && evStep > 0) {
      val values = listOf(0f, 0.5f, 1f, 1.5f, 2f, -2f, -1.5f, -1f, -0.5f)
      list.add(Control("ev", "Terang", values.map { ev -> Option(if (ev == 0f) "0" else "%+.1f".format(Locale.US, ev)) { set(CaptureRequest.CONTROL_AE_EXPOSURE_COMPENSATION, (ev / evStep).roundToInt().coerceIn(evRange.lower, evRange.upper)) } }))
    }
    if (manualSensor && isoRange != null && timeRange != null) {
      list.add(Control("iso", "ISO", listOf(Option("Otomatis") { iso = null }) + listOf(50, 100, 200, 400, 800, 1600, 3200, 6400).filter { isoRange.contains(it) }.map { v -> Option("$v") { iso = v } }, true))
      val times = listOf(4000, 2000, 1000, 500, 250, 125, 60, 30, 15, 8, 4, 2, 1).map { it to 1_000_000_000L / it }.filter { timeRange.contains(it.second) }
      list.add(Control("shutter", "Rana", listOf(Option("Otomatis") { exposure = null }) + times.map { (d, ns) -> Option(if (d == 1) "1 dtk" else "1/$d") { exposure = ns } }, true))
    }
    val colors = listOf("Otomatis" to CameraMetadata.CONTROL_AWB_MODE_AUTO, "Cerah" to CameraMetadata.CONTROL_AWB_MODE_DAYLIGHT, "Mendung" to CameraMetadata.CONTROL_AWB_MODE_CLOUDY_DAYLIGHT,
      "Lampu pijar" to CameraMetadata.CONTROL_AWB_MODE_INCANDESCENT, "Neon" to CameraMetadata.CONTROL_AWB_MODE_FLUORESCENT).filter { it.second in whites }
    if (colors.size > 1) list.add(Control("wb", "Warna", colors.map { (label, mode) -> Option(label) { set(CaptureRequest.CONTROL_AWB_MODE, mode) } }, true))
    if (manualSensor && nearest > 0) list.add(Control("focus", "Fokus", listOf(Option("Otomatis") {}) + listOf("Jauh" to 0f, "2 m" to 0.5f, "1 m" to 1f, "50 cm" to 2f, "25 cm" to 4f, "10 cm" to 10f)
      .filter { it.second <= nearest }.map { (label, d) -> Option(label) { set(CaptureRequest.CONTROL_AF_MODE, CameraMetadata.CONTROL_AF_MODE_OFF); set(CaptureRequest.LENS_FOCUS_DISTANCE, d) } }, true))
    list.forEach { ctl -> ctl.at = ctl.options.indexOfFirst { it.label == before[ctl.key] }.coerceAtLeast(0) }
    controls = list
    flash = list.firstOrNull { it.key == "lamp" }?.at ?: 0
  }

  fun zoom(ratio: Double) { if (!ratio.isNaN()) zoom = ratio.toFloat().coerceIn(zoomMin, zoomMax) }

  /** Satu baris pengaturan untuk layar kamera: nama, pilihan, dan yang sedang dipakai. */
  class Row(val key: String, val name: String, val labels: List<String>, val at: Int)

  /** Yang tampil sekarang. Kendali manual hanya ada saat preset Manual. */
  fun rows() = controls.filter { !it.manualOnly || manual }.map { c -> Row(c.key, c.name, c.options.map { it.label }, c.at) }

  /** Zoom yang tersedia sebagai tombol; yang di bawah 1x hanya ada jika HP membuka lensa ultrawide. */
  fun zoomSteps() = if (zoomMax <= zoomMin) emptyList() else (listOf(zoomMin, 1f, 2f, 5f, 10f)).filter { it in zoomMin..zoomMax }.distinct()

  fun pick(key: String, index: Int) {
    val c = controls.firstOrNull { it.key == key } ?: return
    c.at = index.coerceIn(0, c.options.lastIndex)
    if (key == "lamp") flash = c.at
  }

  /** Pasang semua pilihan ke permintaan kamera. still: jepretan foto, bukan pratinjau atau video. */
  fun apply(b: CaptureRequest.Builder, still: Boolean) = with(b) {
    if (Build.VERSION.SDK_INT >= 30) set(CaptureRequest.CONTROL_ZOOM_RATIO, zoom)
    else active?.let { a ->
      val w = (a.width() / zoom).toInt(); val h = (a.height() / zoom).toInt()
      set(CaptureRequest.SCALER_CROP_REGION, Rect((a.width() - w) / 2, (a.height() - h) / 2, (a.width() + w) / 2, (a.height() + h) / 2))
    }
    iso = null; exposure = null
    // Fokus dan terang di titik yang disentuh; pilihan manual di bawah tetap menang
    point?.takeIf { regions }?.let { (x, y) ->
      active?.let { a ->
        // Di Android 11 ke atas titik dihitung dari gambar sesudah zoom; sebelumnya dari daerah potongnya
        val z = if (Build.VERSION.SDK_INT >= 30) 1f else zoom
        val cx = a.width() / 2 + ((x - 0.5f) * a.width() / z).toInt(); val cy = a.height() / 2 + ((y - 0.5f) * a.height() / z).toInt()
        val r = (a.width() / z / 16).toInt()
        val area = arrayOf(MeteringRectangle((cx - r).coerceIn(0, a.width() - 2 * r), (cy - r).coerceIn(0, a.height() - 2 * r), 2 * r, 2 * r, MeteringRectangle.METERING_WEIGHT_MAX - 1))
        set(CaptureRequest.CONTROL_AF_REGIONS, area); set(CaptureRequest.CONTROL_AE_REGIONS, area)
        set(CaptureRequest.CONTROL_AF_MODE, CameraMetadata.CONTROL_AF_MODE_AUTO)
      }
    }
    for (c in controls) if (c.key != "lamp" && (!c.manualOnly || manual)) c.options[c.at].set(b)
    if (manual && (iso != null || exposure != null)) {
      set(CaptureRequest.CONTROL_AE_MODE, CameraMetadata.CONTROL_AE_MODE_OFF)
      set(CaptureRequest.SENSOR_SENSITIVITY, iso ?: 200); set(CaptureRequest.SENSOR_EXPOSURE_TIME, exposure ?: 16_666_666L)
    }
    if (flash == 2) set(CaptureRequest.FLASH_MODE, CameraMetadata.FLASH_MODE_TORCH)
    else if (flash == 1 && still) set(CaptureRequest.CONTROL_AE_MODE, CameraMetadata.CONTROL_AE_MODE_ON_ALWAYS_FLASH)
  }

  /** Keterangan untuk layar jam: cukup zoom, sisanya diatur di HP. */
  fun describe(j: JSONObject) { j.put("pro", true).put("zoom", zoom.toDouble()).put("zoomMin", zoomMin.toDouble()).put("zoomMax", zoomMax.toDouble()) }
}
