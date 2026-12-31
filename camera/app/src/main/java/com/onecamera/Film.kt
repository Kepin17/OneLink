package com.onecamera

import android.content.Context
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraCharacteristics as C
import android.hardware.camera2.CameraMetadata as M
import android.hardware.camera2.params.StreamConfigurationMap
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaRecorder
import android.os.Build
import android.util.Size
import android.view.Surface
import java.io.File
import java.io.FileDescriptor
import kotlin.math.abs

/** Kualitas video yang dipilih. Lebar kali tinggi seperti di sensor, jadi selalu mendatar. */
data class Film(val size: Size, val fps: Int, val stable: Boolean, val level: Boolean = false, val gimbal: Boolean = false) {
  /** Digambar app sendiri lewat GPU, bukan langsung dari kamera. */
  val own get() = level || gimbal
  val name get() = if (size.height >= 2160) "4K" else "${size.height}p"
  /** H.265 untuk 4K: gambarnya sama bagus dengan berkas yang jauh lebih kecil. */
  val hevc get() = size.height >= 2160
  val bits get() = when { hevc -> 42_000_000; size.height >= 1080 -> if (fps > 30) 28_000_000 else 20_000_000; else -> if (fps > 30) 14_000_000 else 10_000_000 }
  val megaPerMinute get() = (bits + Films.SOUND) / 8 * 60L / 1_000_000
}

/** Video yang dibuka satu lensa untuk app lain, dibaca sekali. */
class Films(l: Lens) {
  companion object { const val SOUND = 192_000; val FPS = listOf(24, 25, 30, 60) }
  private val map: StreamConfigurationMap? = l.c.get(C.SCALER_STREAM_CONFIGURATION_MAP)
  private val exact = l.c.get(C.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES)?.filter { it.lower == it.upper }?.map { it.upper }?.toSet() ?: emptySet()
  /** Ukuran dan kecepatan yang bisa dipakai bersama. Paling tinggi 4K 30, sesuai kemampuan HP-nya. */
  val able: Map<Int, List<Int>> = listOf(720 to 1280, 1080 to 1920, 2160 to 3840).mapNotNull { (h, w) ->
    val s = Size(w, h); if (map == null || map.getOutputSizes(MediaRecorder::class.java).orEmpty().none { it == s }) return@mapNotNull null
    val least = runCatching { map!!.getOutputMinFrameDuration(MediaRecorder::class.java, s) }.getOrDefault(0)
    val f = FPS.filter { (it == 30 || it in exact) && (least == 0L && it <= 30 || least > 0 && least <= 1_020_000_000L / it) && (h < 2160 || it <= 30) }
    if (f.isEmpty()) null else h to f
  }.toMap()
  private val modes = l.c.get(C.CONTROL_AVAILABLE_VIDEO_STABILIZATION_MODES)?.toSet() ?: emptySet()
  /** Android 13 ke atas punya mode yang menstabilkan bidikan juga, jadi yang terlihat sama dengan yang direkam. */
  val steady: Int? = when { Build.VERSION.SDK_INT >= 33 && M.CONTROL_VIDEO_STABILIZATION_MODE_PREVIEW_STABILIZATION in modes -> M.CONTROL_VIDEO_STABILIZATION_MODE_PREVIEW_STABILIZATION; M.CONTROL_VIDEO_STABILIZATION_MODE_ON in modes -> M.CONTROL_VIDEO_STABILIZATION_MODE_ON; else -> null }
  /** Android hanya menjamin penstabil sampai 1080p 30. */
  fun canSteady(height: Int, fps: Int) = steady != null && height <= 1080 && fps <= 30

  /** Gambar 4:3 yang dipotong untuk kunci tegak: paling kecil yang masih tajam di 1080p, dan sanggup 30 gambar per detik. */
  val round: Size? = map?.getOutputSizes(SurfaceTexture::class.java).orEmpty().filter { s -> abs(s.width * 3f / (s.height * 4) - 1) < 0.02f && s.height in 1080..3100 && runCatching { map!!.getOutputMinFrameDuration(SurfaceTexture::class.java, s) }.getOrDefault(0) <= 34_000_000 }.let { all -> all.filter { it.height >= 2160 }.minByOrNull { it.height } ?: all.maxByOrNull { it.height } }
  val canLevel get() = round != null && !front && 30 in (able[1080] ?: emptyList())
  private val front = l.front
  /** Pilihan pengguna, atau yang paling dekat jika lensa ini tidak punya. */
  fun pick(height: Int, fps: Int, stable: Boolean): Film? {
    val h = able.keys.filter { it <= height }.maxOrNull() ?: able.keys.minOrNull() ?: return null; val all = able.getValue(h)
    val f = if (fps in all) fps else if (30 in all) 30 else all.last(); return Film(Size(if (h == 2160) 3840 else h * 16 / 9, h), f, stable && canSteady(h, f))
  }
}

/** Satu perekam: gambar dari kamera lewat surface, suara dari mikrofon. */
object Tape {
  /** Profil High memadatkan lebih rapi pada ukuran berkas yang sama. HP yang menolaknya kembali ke pilihan bawaannya. */
  @Volatile private var high = true
  fun make(c: Context, film: Film, surface: Surface, sound: Boolean, turned: Int, to: (MediaRecorder) -> Unit): MediaRecorder {
    if (high && !film.hevc) runCatching { return build(c, film, surface, sound, turned, true, to) }.onFailure { Crash.note("profil High ditolak", it); high = false }
    return build(c, film, surface, sound, turned, false, to)
  }
  private fun build(c: Context, film: Film, surface: Surface, sound: Boolean, turned: Int, high: Boolean, to: (MediaRecorder) -> Unit): MediaRecorder {
    @Suppress("DEPRECATION") val r = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(c) else MediaRecorder()
    try {
      if (sound) r.setAudioSource(MediaRecorder.AudioSource.CAMCORDER)
      r.setVideoSource(MediaRecorder.VideoSource.SURFACE); r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4); to(r)
      r.setVideoEncodingBitRate(film.bits); r.setVideoFrameRate(film.fps); r.setVideoSize(film.size.width, film.size.height)
      r.setVideoEncoder(if (film.hevc) MediaRecorder.VideoEncoder.HEVC else MediaRecorder.VideoEncoder.H264)
      if (high) r.setVideoEncodingProfileLevel(MediaCodecInfo.CodecProfileLevel.AVCProfileHigh, if (film.fps > 30 && film.size.height >= 1080) MediaCodecInfo.CodecProfileLevel.AVCLevel42 else MediaCodecInfo.CodecProfileLevel.AVCLevel41)
      if (sound) { r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC); r.setAudioEncodingBitRate(Films.SOUND); r.setAudioSamplingRate(48_000); r.setAudioChannels(2) }
      r.setOrientationHint(turned); r.setInputSurface(surface); r.prepare(); return r
    } catch (e: Exception) { r.release(); throw e }
  }

  /** Surface yang bisa dipakai banyak rekaman. Perekam pertama hanya untuk memberi tahu ukurannya, sebelum disambung ke kamera. */
  fun surface(c: Context, film: Film): Surface {
    val s = MediaCodec.createPersistentInputSurface(); val f = File(c.cacheDir, "ukuran.mp4")
    try { make(c, film, s, false, 0) { it.setOutputFile(f) }.release() } catch (e: Exception) { s.release(); throw e } finally { f.delete() }
    return s
  }
}
