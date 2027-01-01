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
  private companion object { const val VIEW = 1900
    val KEPT = listOf(ExifInterface.TAG_DATETIME, ExifInterface.TAG_DATETIME_ORIGINAL, ExifInterface.TAG_DATETIME_DIGITIZED, ExifInterface.TAG_OFFSET_TIME, ExifInterface.TAG_OFFSET_TIME_ORIGINAL, ExifInterface.TAG_MAKE, ExifInterface.TAG_MODEL, ExifInterface.TAG_SOFTWARE, ExifInterface.TAG_ISO_SPEED_RATINGS, ExifInterface.TAG_EXPOSURE_TIME, ExifInterface.TAG_F_NUMBER, ExifInterface.TAG_FOCAL_LENGTH, ExifInterface.TAG_FLASH) } // sisi panjang hasil baca paling kecil, cukup untuk selebar layar
  private fun singleOf(id: Long) = File(folder, "$id.jpg")

  /** turned: putaran supaya tegak. Pikselnya tidak diputar, arahnya ditulis di EXIF seperti kamera lain. */
  fun save(w: Int, h: Int, y: ByteArray, vu: ByteArray, turned: Int, meta: Meta, comment: String, at: Long, redo: ((Bitmap) -> Unit)? = null, glow: Glow? = null): Uri {
    return put({ jpeg(w, h, y, vu, 95, it) }, turned, meta, comment, at, redo, glow)
  }
  /** Foto yang sudah jadi JPEG dari HP. */
  fun keep(jpeg: ByteArray, turned: Int, meta: Meta, comment: String, at: Long, redo: ((Bitmap) -> Unit)?): Uri = put({ it.writeBytes(jpeg) }, turned, meta, comment, at, redo, null)
  private fun put(write: (File) -> Unit, turned: Int, meta: Meta, comment: String, at: Long, redo: ((Bitmap) -> Unit)?, glow: Glow?): Uri {
    val temp = File(context.cacheDir, "simpan-$at.jpg")
    try {
      write(temp)
      if (redo == null) stamp(temp, turned, meta, comment, at) else { point(temp, turned); redraw(temp, temp, redo); stamp(temp, 0, meta, comment, at) }
      // Peta terangnya dari foto yang belum diubah, jadi hanya untuk foto yang disimpan apa adanya
      if (glow != null && redo == null) runCatching { Hdr.join(temp.readBytes(), map(glow), glow.stops)?.let(temp::writeBytes) }.onFailure { Crash.note("peta terang tidak disimpan", it) }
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
  private fun map(g: Glow): ByteArray { val b = Bitmap.createBitmap(IntArray(g.w * g.h) { val v = g.v[it].toInt() and 255; (255 shl 24) or (v shl 16) or (v shl 8) or v }, g.w, g.h, Bitmap.Config.ARGB_8888); val o = java.io.ByteArrayOutputStream(); b.compress(Bitmap.CompressFormat.JPEG, 88, o); b.recycle(); return o.toByteArray() }
  /** Tempat untuk video baru. Belum terlihat di galeri sampai publish. */
  fun video(at: Long, film: Film): Uri = resolver.insert(MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), ContentValues().apply {
    put(MediaStore.Video.Media.DISPLAY_NAME, "OC_" + SimpleDateFormat("yyyyMMdd_HHmmss_SSS", Locale.US).format(Date(at)) + ".mp4"); put(MediaStore.Video.Media.MIME_TYPE, "video/mp4"); put(MediaStore.Video.Media.RELATIVE_PATH, "${Environment.DIRECTORY_DCIM}/Camera")
    put(MediaStore.Video.Media.DATE_TAKEN, at); put(MediaStore.Video.Media.IS_PENDING, 1)
  }) ?: throw IOException("Galeri menolak video baru")
  fun writable(uri: Uri): ParcelFileDescriptor = resolver.openFileDescriptor(uri, "rw") ?: throw IOException("Galeri tidak bisa ditulis")
  fun publish(uri: Uri) { resolver.update(uri, ContentValues().apply { put(MediaStore.Video.Media.IS_PENDING, 0) }, null, null) }
  private fun point(f: File, turned: Int) = ExifInterface(f.path).run { set(ExifInterface.TAG_ORIENTATION, orientation(turned)); saveAttributes() }
  /** Membuka foto ukuran penuh dalam keadaan tegak, mengubahnya, lalu menulisnya lagi sebagai JPEG. */
  private fun redraw(from: File, to: File, work: (Bitmap) -> Unit, quality: Int = 95) {
    val b = whole(ImageDecoder.createSource(from)); work(b); to.outputStream().buffered(1 shl 16).use { if (!b.compress(Bitmap.CompressFormat.JPEG, quality, it)) throw IOException("JPEG gagal dibuat") }; b.recycle()
  }
  private fun whole(s: ImageDecoder.Source, side: Int = 0): Bitmap = ImageDecoder.decodeBitmap(s) { d, info, _ -> d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE; d.isMutableRequired = true
    val long = maxOf(info.size.width, info.size.height); if (side in 1 until long) d.setTargetSize(info.size.width * side / long, info.size.height * side / long) }.let { if (it.config == Bitmap.Config.ARGB_8888) it else it.copy(Bitmap.Config.ARGB_8888, true) }
    .also { if (Build.VERSION.SDK_INT >= 34) it.gainmap = null } // yang ditutup atau diburamkan tidak boleh masih terbaca di peta terangnya
  /** Gambar yang boleh dibaca titik per titik, sisi panjangnya paling besar side. */
  fun plain(uri: Uri, side: Int): Bitmap = whole(ImageDecoder.createSource(resolver, uri), side)

  /** Menyimpan foto sebelum latarnya diburamkan, supaya buramnya masih bisa diubah. */
  fun keepSharp(uri: Uri, w: Int, h: Int, y: ByteArray, vu: ByteArray, turned: Int, cut: Cut) = runCatching {
    val id = ContentUris.parseId(uri); val f = singleOf(id); jpeg(w, h, y, vu, 93, f); point(f, turned); File(folder, "$id.cut").writeBytes(ByteArray(cut.v.size) { (cut.v[it] * 255).roundToInt().toByte() }); tidy()
  }
  fun cutOf(uri: Uri): Cut? = File(folder, "${ContentUris.parseId(uri)}.cut").takeIf { it.isFile && singleOf(ContentUris.parseId(uri)).isFile }?.readBytes()?.let { Cut.of(it) }
  fun sharpBase(uri: Uri, side: Int): Bitmap = whole(ImageDecoder.createSource(singleOf(ContentUris.parseId(uri))), side)
  private fun tidy() { val old = folder.listFiles { f -> f.name.endsWith(".jpg") }?.sortedByDescending { it.lastModified() }?.drop(30) ?: return; for (f in old) { f.delete(); File(folder, f.name.removeSuffix(".jpg") + ".cut").delete() } }

  /** Menulis ulang foto Potret dengan buram yang lain. Waktu dan setelan kameranya tetap. */
  fun reblur(uri: Uri, percent: Int, work: (Bitmap) -> Unit) {
    val temp = File(context.cacheDir, "ubah.jpg")
    try {
      val old = (resolver.openInputStream(uri) ?: throw IOException("Foto tidak terbuka")).use { ExifInterface(it) }
      redraw(singleOf(ContentUris.parseId(uri)), temp, work)
      ExifInterface(temp.path).run { for (t in KEPT) old.getAttribute(t)?.let { setAttribute(t, it) }; Note.read(old.getAttribute(ExifInterface.TAG_USER_COMMENT) ?: "")?.let { set(ExifInterface.TAG_USER_COMMENT, Note(it.used, it.total, it.millis, percent, it.lines).toString()) }; set(ExifInterface.TAG_ORIENTATION, "1"); saveAttributes() }
      (resolver.openOutputStream(uri, "rwt") ?: throw IOException("Foto tidak bisa ditulis")).use { out -> temp.inputStream().use { it.copyTo(out, 1 shl 16) } }
    } finally { temp.delete() }
  }
  fun note(uri: Uri): Note? = runCatching { resolver.openInputStream(uri)?.use { Note.read(ExifInterface(it).getAttribute(ExifInterface.TAG_USER_COMMENT) ?: "") } }.getOrNull()

  /** Salinan untuk dibagikan, tanpa EXIF sama sekali. Yang lama dibuang. */
  fun copy(uri: Uri, work: (Bitmap) -> Unit): Uri {
    val f = File(shelf(), "foto-aman-" + SimpleDateFormat("HHmmss", Locale.US).format(Date()) + ".jpg"); val b = whole(ImageDecoder.createSource(resolver, uri)); work(b); f.outputStream().buffered(1 shl 16).use { if (!b.compress(Bitmap.CompressFormat.JPEG, 92, it)) throw IOException("JPEG gagal dibuat") }; b.recycle()
    return Shelf.uri(context.packageName, f.name)
  }
  /** Menyimpan PDF di folder Unduhan, One Camera. */
  fun document(name: String, write: (java.io.OutputStream) -> Unit): Uri {
    val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, ContentValues().apply { put(MediaStore.Downloads.DISPLAY_NAME, name); put(MediaStore.Downloads.MIME_TYPE, "application/pdf"); put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/Olyzano Cam"); put(MediaStore.Downloads.IS_PENDING, 1) }) ?: throw IOException("Folder Unduhan menolak berkas baru")
    try { (resolver.openOutputStream(uri) ?: throw IOException("Unduhan tidak bisa ditulis")).use { it.buffered(1 shl 16).run { write(this); flush() } }; resolver.update(uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null) } catch (e: Exception) { runCatching { resolver.delete(uri, null, null) }; throw e }
    return uri
  }
  /** PDF yang hanya untuk dibagikan atau dikirim. */
  fun leaflet(name: String, write: (java.io.OutputStream) -> Unit): Uri { File(shelf(), name).outputStream().buffered(1 shl 16).use(write); return Shelf.uri(context.packageName, name) }
  private fun shelf(): File { val shelf = File(context.cacheDir, "bagikan").apply { mkdirs() }; shelf.listFiles()?.filter { System.currentTimeMillis() - it.lastModified() > DateUtils.DAY_IN_MILLIS }?.forEach { it.delete() }; return shelf }
  fun stampName(at: Long): String = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date(at))
  /** Foto kertas untuk dipindai: ukuran penuh, arahnya di EXIF. */
  fun paper(w: Int, h: Int, y: ByteArray, vu: ByteArray, turned: Int, to: File) { jpeg(w, h, y, vu, 94, to); point(to, turned) }
  fun paper(jpeg: ByteArray, turned: Int, to: File) { to.writeBytes(jpeg); point(to, turned) }
  fun paper(uri: Uri, to: File) { (resolver.openInputStream(uri) ?: throw IOException("Foto tidak terbuka")).use { i -> to.outputStream().use { i.copyTo(it, 1 shl 16) } } }
  fun isVideo(uri: Uri) = uri.path?.contains("/video/") == true

  /** Menulis arah, waktu, dan setelan kamera ke EXIF. */
  internal fun stamp(file: File, turned: Int, meta: Meta, comment: String, at: Long) {
    ExifInterface(file.path).run {
      val stamp = SimpleDateFormat("yyyy:MM:dd HH:mm:ss", Locale.US).format(Date(at)); val zone = SimpleDateFormat("XXX", Locale.US).format(Date(at)).let { if (it == "Z") "+00:00" else it }
      set(ExifInterface.TAG_ORIENTATION, orientation(turned)); set(ExifInterface.TAG_DATETIME, stamp); set(ExifInterface.TAG_DATETIME_ORIGINAL, stamp); set(ExifInterface.TAG_DATETIME_DIGITIZED, stamp)
      set(ExifInterface.TAG_OFFSET_TIME, zone); set(ExifInterface.TAG_OFFSET_TIME_ORIGINAL, zone)
      set(ExifInterface.TAG_MAKE, Build.MANUFACTURER); set(ExifInterface.TAG_MODEL, Build.MODEL); set(ExifInterface.TAG_SOFTWARE, "Olyzano Cam")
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
    tidy()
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
      Shown(first, null, day(at), "Video, disimpan di Kamera", listOf(long, if (p >= 2160) "4K" else "${p}p", fps, "$mega MB"), listOf("Lama" to long, "Kualitas" to "${if (p >= 2160) "4K" else "${p}p"}, $fps", "Ukuran" to "$w × $h, $mega MB", "Nama" to name), 1, true)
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
    Shown(picture(ImageDecoder.createSource(resolver, uri), VIEW), one, day(at), if (note?.blur != null && one != null) "Potret, buramnya masih bisa diubah" else if (note != null && note.total > 1) "${note.total} foto digabung, disimpan di Kamera" else "Disimpan di Kamera", facts, details, note?.total ?: 1).also { if (note?.blur != null && one != null && cutOf(uri) != null) it.blur = note.blur / 100f }
  }.getOrNull()

  /** Ukuran penuh, baru dibaca saat fotonya dilihat dari dekat. */
  fun sharp(uri: Uri, single: Boolean): Bitmap? = runCatching { picture(if (single) ImageDecoder.createSource(singleOf(ContentUris.parseId(uri))) else ImageDecoder.createSource(resolver, uri), 4000) }.getOrNull()

  /** Waktu untuk cap di foto. */
  fun clock(at: Long): String { val c = Calendar.getInstance().apply { timeInMillis = at }; return "${c.get(Calendar.DAY_OF_MONTH)} ${MONTHS[c.get(Calendar.MONTH)]} ${c.get(Calendar.YEAR)}, ${SimpleDateFormat("HH.mm", Locale.US).format(Date(at))}" }
  private val MONTHS get() = listOf("Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des")

  private fun day(at: Long): String {
    val clock = SimpleDateFormat("HH.mm", Locale.US).format(Date(at))
    if (DateUtils.isToday(at)) return "Hari ini, $clock"
    if (DateUtils.isToday(at + DateUtils.DAY_IN_MILLIS)) return "Kemarin, $clock"
    val c = Calendar.getInstance().apply { timeInMillis = at }
    return "${c.get(Calendar.DAY_OF_MONTH)} ${MONTHS[c.get(Calendar.MONTH)]} ${c.get(Calendar.YEAR)}, $clock"
  }

  fun delete(uri: Uri): Boolean = runCatching { resolver.delete(uri, null, null) > 0 }.getOrDefault(false).also { if (it) { singleOf(ContentUris.parseId(uri)).delete(); File(folder, "${ContentUris.parseId(uri)}.cut").delete() } }
}

/** Catatan kecil di EXIF: berapa jepretan yang digabung, berapa lama prosesnya, buram Potret dalam persen, dan cap yang ikut ditulis. */
class Note(val used: Int, val total: Int, val millis: Long, val blur: Int? = null, val lines: List<String> = emptyList()) {
  override fun toString() = "Olyzano Cam $used/$total ${millis}ms" + (if (blur != null) " b$blur" else "") + if (lines.isNotEmpty()) " cap:" + lines.joinToString("|") { java.net.URLEncoder.encode(it, "UTF-8") } else ""
  companion object { private val FORM = Regex("(?:Olyzano Cam|One Camera) (\\d+)/(\\d+) (\\d+)ms(?: b(\\d+))?(?: cap:(\\S+))?")
    fun read(s: String) = FORM.find(s)?.destructured?.let { (a, b, c, d, e) -> Note(a.toInt(), b.toInt(), c.toLong(), d.toIntOrNull(), if (e.isEmpty()) emptyList() else e.split("|").map { java.net.URLDecoder.decode(it, "UTF-8") }) } }
}
