package com.onecamera

import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.graphics.ImageFormat
import android.graphics.Rect
import android.graphics.YuvImage
import android.media.ExifInterface
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.provider.MediaStore
import android.text.format.DateUtils
import android.util.Size
import java.io.File
import java.io.IOException
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import kotlin.math.roundToInt

/** Menyimpan foto ke DCIM/Camera, folder yang juga dibaca Galeri HP dan oneLink. Pembandingnya disimpan di dalam app. */
class Store(private val context: Context) {
  private val resolver = context.contentResolver
  private val folder = File(context.filesDir, "satu").apply { mkdirs() }
  private companion object { const val VIEW = 1900 } // sisi panjang hasil baca paling kecil, cukup untuk selebar layar
  private fun singleOf(id: Long) = File(folder, "$id.jpg")

  /** turned: putaran supaya tegak. Pikselnya tidak diputar, arahnya ditulis di EXIF seperti kamera lain. */
  fun save(w: Int, h: Int, y: ByteArray, vu: ByteArray, turned: Int, meta: Meta, comment: String, at: Long): Uri {
    val temp = File(context.cacheDir, "simpan-$at.jpg")
    try {
      jpeg(w, h, y, vu, 95, temp)
      stamp(temp, turned, meta, comment, at)
      val name = "OC_" + SimpleDateFormat("yyyyMMdd_HHmmss_SSS", Locale.US).format(Date(at)) + ".jpg"
      val uri = resolver.insert(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), ContentValues().apply {
        put(MediaStore.Images.Media.DISPLAY_NAME, name); put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg"); put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_DCIM}/Camera")
        put(MediaStore.Images.Media.DATE_TAKEN, at); put(MediaStore.Images.Media.IS_PENDING, 1)
      }) ?: throw IOException("Galeri menolak foto baru")
      try {
        (resolver.openOutputStream(uri) ?: throw IOException("Galeri tidak bisa ditulis")).use { out -> temp.inputStream().use { it.copyTo(out, 1 shl 16) } }
        resolver.update(uri, ContentValues().apply { put(MediaStore.Images.Media.IS_PENDING, 0) }, null, null)
      } catch (e: Exception) { runCatching { resolver.delete(uri, null, null) }; throw e }
      return uri
    } finally { temp.delete() }
  }
  /** Tempat untuk video baru. Belum terlihat di galeri sampai publish. */
  fun video(at: Long, film: Film): Uri = resolver.insert(MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), ContentValues().apply {
    put(MediaStore.Video.Media.DISPLAY_NAME, "OC_" + SimpleDateFormat("yyyyMMdd_HHmmss_SSS", Locale.US).format(Date(at)) + ".mp4"); put(MediaStore.Video.Media.MIME_TYPE, "video/mp4"); put(MediaStore.Video.Media.RELATIVE_PATH, "${Environment.DIRECTORY_DCIM}/Camera")
    put(MediaStore.Video.Media.DATE_TAKEN, at); put(MediaStore.Video.Media.IS_PENDING, 1)
  }) ?: throw IOException("Galeri menolak video baru")
  fun writable(uri: Uri): ParcelFileDescriptor = resolver.openFileDescriptor(uri, "rw") ?: throw IOException("Galeri tidak bisa ditulis")
  fun publish(uri: Uri) { resolver.update(uri, ContentValues().apply { put(MediaStore.Video.Media.IS_PENDING, 0) }, null, null) }
  fun isVideo(uri: Uri) = uri.path?.contains("/video/") == true

  /** Menulis arah, waktu, dan setelan kamera ke EXIF. */
  internal fun stamp(file: File, turned: Int, meta: Meta, comment: String, at: Long) {
    ExifInterface(file.path).run {
      val stamp = SimpleDateFormat("yyyy:MM:dd HH:mm:ss", Locale.US).format(Date(at)); val zone = SimpleDateFormat("XXX", Locale.US).format(Date(at)).let { if (it == "Z") "+00:00" else it }
      set(ExifInterface.TAG_ORIENTATION, orientation(turned)); set(ExifInterface.TAG_DATETIME, stamp); set(ExifInterface.TAG_DATETIME_ORIGINAL, stamp); set(ExifInterface.TAG_DATETIME_DIGITIZED, stamp)
      set(ExifInterface.TAG_OFFSET_TIME, zone); set(ExifInterface.TAG_OFFSET_TIME_ORIGINAL, zone)
      set(ExifInterface.TAG_MAKE, Build.MANUFACTURER); set(ExifInterface.TAG_MODEL, Build.MODEL); set(ExifInterface.TAG_SOFTWARE, "One Camera")
      if (meta.iso > 0) set(ExifInterface.TAG_ISO_SPEED_RATINGS, "${meta.iso}")
      if (meta.timeNs > 0) set(ExifInterface.TAG_EXPOSURE_TIME, String.format(Locale.US, "%.6f", meta.timeNs / 1e9))
      if (meta.aperture > 0) set(ExifInterface.TAG_F_NUMBER, String.format(Locale.US, "%.2f", meta.aperture))
      if (meta.focal > 0) set(ExifInterface.TAG_FOCAL_LENGTH, "${(meta.focal * 1000).roundToInt()}/1000")
      set(ExifInterface.TAG_FLASH, if (meta.flash) "1" else "0"); set(ExifInterface.TAG_USER_COMMENT, comment)
      saveAttributes()
    }
  }
  private fun ExifInterface.set(tag: String, value: String) = setAttribute(tag, value)

  /** Satu jepretan asli, untuk dibandingkan di layar hasil. Yang lama dibuang supaya app tidak membesar. */
  fun keepSingle(uri: Uri, f: Frame, turned: Int) = runCatching {
    val file = singleOf(ContentUris.parseId(uri)); jpeg(f.w, f.h, f.y, f.vu, 88, file)
    ExifInterface(file.path).run { set(ExifInterface.TAG_ORIENTATION, orientation(turned)); saveAttributes() }
    folder.listFiles()?.sortedByDescending { it.lastModified() }?.drop(30)?.forEach { it.delete() }
  }

  private fun jpeg(w: Int, h: Int, y: ByteArray, vu: ByteArray, quality: Int, to: File) {
    val all = ByteArray(y.size + vu.size); System.arraycopy(y, 0, all, 0, y.size); System.arraycopy(vu, 0, all, y.size, vu.size)
    to.outputStream().buffered(1 shl 16).use { if (!YuvImage(all, ImageFormat.NV21, w, h, null).compressToJpeg(Rect(0, 0, w, h), quality, it)) throw IOException("JPEG gagal dibuat") }
  }
  private fun orientation(turned: Int) = when (turned) { 90 -> "6"; 180 -> "3"; 270 -> "8"; else -> "1" }

  /** Foto atau video terakhir yang dibuat app ini. Tanpa izin galeri, Android hanya memperlihatkan milik sendiri. */
  fun last(): Uri? = listOf(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)).mapNotNull(::newest).maxByOrNull { it.second }?.first
  /** Semua foto dan video milik app ini, terbaru dulu. */
  fun album(): List<Uri> = listOf(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)).flatMap { all ->
    val out = ArrayList<Pair<Uri, Long>>()
    runCatching { resolver.query(all, arrayOf(MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DATE_TAKEN, MediaStore.MediaColumns.DATE_ADDED), "${MediaStore.MediaColumns.OWNER_PACKAGE_NAME} = ?", arrayOf(context.packageName), null)?.use { while (it.moveToNext()) out.add(ContentUris.withAppendedId(all, it.getLong(0)) to (if (it.isNull(1)) it.getLong(2) * 1000 else it.getLong(1))) } }.onFailure { Crash.note("daftar foto tidak terbaca", it) }
    out
  }.sortedByDescending { it.second }.map { it.first }
  private fun newest(all: Uri): Pair<Uri, Long>? = runCatching {
    resolver.query(all, arrayOf(MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DATE_ADDED), "${MediaStore.MediaColumns.OWNER_PACKAGE_NAME} = ?", arrayOf(context.packageName), "${MediaStore.MediaColumns.DATE_ADDED} DESC, ${MediaStore.MediaColumns._ID} DESC")?.use { if (it.moveToFirst()) ContentUris.withAppendedId(all, it.getLong(0)) to it.getLong(1) else null }
  }.getOrNull()

  fun small(uri: Uri): Bitmap? = runCatching { if (isVideo(uri)) resolver.loadThumbnail(uri, Size(320, 320), null) else picture(ImageDecoder.createSource(resolver, uri), 320) }.getOrNull()

  /** Gambarnya langsung ditaruh di memori GPU, jadi tidak tersendat saat pertama kali tampil. */
  private fun picture(s: ImageDecoder.Source, side: Int): Bitmap = ImageDecoder.decodeBitmap(s) { d, info, _ ->
    val k = maxOf(info.size.width, info.size.height) / side; if (k > 1) d.setTargetSampleSize(k)
  }

  fun open(uri: Uri): Shown? = if (isVideo(uri)) film(uri) else photo(uri)

  private fun film(uri: Uri): Shown? = runCatching {
    val m = MediaMetadataRetriever()
    try {
      context.contentResolver.openFileDescriptor(uri, "r")!!.use { m.setDataSource(it.fileDescriptor) }
      fun number(k: Int) = m.extractMetadata(k)?.toDoubleOrNull() ?: 0.0
      val w = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH).toInt(); val h = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT).toInt(); val ms = number(MediaMetadataRetriever.METADATA_KEY_DURATION); val frames = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_FRAME_COUNT)
      var name = ""; var size = 0L; var at = 0L
      resolver.query(uri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.SIZE, MediaStore.MediaColumns.DATE_TAKEN), null, null, null)?.use { if (it.moveToFirst()) { name = it.getString(0) ?: ""; size = it.getLong(1); at = it.getLong(2) } }
      val p = minOf(w, h); val long = "%d:%02d".format((ms / 60000).toInt(), (ms / 1000).toInt() % 60); val fps = if (ms > 0 && frames > 0) "${(frames * 1000 / ms).roundToInt()} fps" else "Video"; val mega = String.format(Locale.US, "%.1f", size / 1e6).replace('.', ',')
      val first = m.getScaledFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, VIEW, VIEW)
      Shown(first, null, day(at), "Video, disimpan di Kamera", listOf(long, if (p >= 2160) "4K" else "${p}p", fps, "$mega MB"), listOf("Lama" to long, "Ukuran" to "$w × $h, $mega MB", "Nama" to name), 1, true)
    } finally { m.release() }
  }.onFailure { Crash.note("video tidak terbuka", it) }.getOrNull()

  private fun photo(uri: Uri): Shown? = runCatching {
    val exif = (resolver.openInputStream(uri) ?: return null).use { ExifInterface(it) }
    var name = ""; var size = 0L; var w = 0; var h = 0; var at = 0L
    resolver.query(uri, arrayOf(MediaStore.Images.Media.DISPLAY_NAME, MediaStore.Images.Media.SIZE, MediaStore.Images.Media.WIDTH, MediaStore.Images.Media.HEIGHT, MediaStore.Images.Media.DATE_TAKEN), null, null, null)?.use { if (it.moveToFirst()) { name = it.getString(0) ?: ""; size = it.getLong(1); w = it.getInt(2); h = it.getInt(3); at = it.getLong(4) } }
    val iso = exif.getAttributeInt(ExifInterface.TAG_ISO_SPEED_RATINGS, 0); val time = exif.getAttributeDouble(ExifInterface.TAG_EXPOSURE_TIME, 0.0); val f = exif.getAttributeDouble(ExifInterface.TAG_F_NUMBER, 0.0)
    val note = Note.read(exif.getAttribute(ExifInterface.TAG_USER_COMMENT) ?: "")
    val facts = ArrayList<String>()
    if (iso > 0) facts += "ISO $iso"; if (time > 0) facts += Values.exposure((time * 1e9).toLong()); if (f > 0) facts += "f/" + String.format(Locale.US, "%.1f", f).removeSuffix(".0"); if (w > 0) facts += "${(w.toLong() * h / 1e6).roundToInt()} MP"
    val details = ArrayList<Pair<String, String>>()
    if (note != null && note.total > 1) details += "Digabung" to "${note.used} dari ${note.total} jepretan"
    if (note != null) details += "Waktu proses" to String.format(Locale.US, "%.1f detik", note.millis / 1000f).replace('.', ',')
    details += "Ukuran" to "$w × $h, ${String.format(Locale.US, "%.1f", size / 1e6).replace('.', ',')} MB"; details += "Nama" to name
    val one = singleOf(ContentUris.parseId(uri)).takeIf { it.exists() }?.let { file -> runCatching { picture(ImageDecoder.createSource(file), VIEW) }.getOrNull() }
    Shown(picture(ImageDecoder.createSource(resolver, uri), VIEW), one, day(at), if (note != null && note.total > 1) "${note.total} foto digabung, disimpan di Kamera" else "Disimpan di Kamera", facts, details, note?.total ?: 1)
  }.getOrNull()

  /** Ukuran penuh, baru dibaca saat fotonya dilihat dari dekat. */
  fun sharp(uri: Uri, single: Boolean): Bitmap? = runCatching { picture(if (single) ImageDecoder.createSource(singleOf(ContentUris.parseId(uri))) else ImageDecoder.createSource(resolver, uri), 4000) }.getOrNull()

  private fun day(at: Long): String {
    val clock = SimpleDateFormat("HH.mm", Locale.US).format(Date(at))
    if (DateUtils.isToday(at)) return "Hari ini, $clock"
    if (DateUtils.isToday(at + DateUtils.DAY_IN_MILLIS)) return "Kemarin, $clock"
    val c = Calendar.getInstance().apply { timeInMillis = at }
    return "${c.get(Calendar.DAY_OF_MONTH)} ${listOf("Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des")[c.get(Calendar.MONTH)]} ${c.get(Calendar.YEAR)}, $clock"
  }

  fun delete(uri: Uri): Boolean = runCatching { resolver.delete(uri, null, null) > 0 }.getOrDefault(false).also { if (it) singleOf(ContentUris.parseId(uri)).delete() }
}

/** Catatan kecil di EXIF: berapa jepretan yang digabung dan berapa lama prosesnya. */
class Note(val used: Int, val total: Int, val millis: Long) {
  override fun toString() = "One Camera $used/$total ${millis}ms"
  companion object { private val FORM = Regex("One Camera (\\d+)/(\\d+) (\\d+)ms"); fun read(s: String) = FORM.find(s)?.destructured?.let { (a, b, c) -> Note(a.toInt(), b.toInt(), c.toLong()) } }
}
