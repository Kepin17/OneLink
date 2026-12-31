package com.onecamera

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.database.MatrixCursor
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import java.io.File
import java.io.FileNotFoundException
import kotlin.math.hypot
import kotlin.math.max

/** Satu bagian foto yang bisa ditutup. spot dalam titik gambar yang diperiksa. fill: isinya, hanya beberapa warna rata-rata. */
class Cover(val spot: Spot, val kind: String, val face: Boolean, val fill: Bitmap, val own: Boolean = false) { var off = false }

/** Salinan yang akan dibagikan. Foto aslinya tidak pernah diubah. */
class Safe(val picture: Bitmap) {
  var covers = emptyList<Cover>(); var faces = true; var numbers = true
  var mark = true; var text = ""; var tone = 1
  var progress = 0f // 1 berarti selesai diperiksa
  var failed = false; var sending = false
  var draft: Spot? = null // kotak yang sedang ditarik jari
  fun shut(c: Cover) = !c.off && (c.own || if (c.face) faces else numbers)
}

object Guard {
  val TONES = listOf("Tipis", "Sedang", "Tebal")

  /**
   * Isi penutup dibuat dari beberapa warna rata-rata saja. Jadi yang ditutup benar-benar hilang dari salinannya,
   * bukan sekadar buram yang bisa ditajamkan lagi.
   */
  fun cover(p: Pic, spot: Spot, kind: String, face: Boolean, own: Boolean = false): Cover {
    val cols = if (face) 6 else 3; val rows = if (face) 7 else if (own) 3 else 1; val n = 8; val px = IntArray(cols * rows)
    val r = FloatArray(px.size); val g = FloatArray(px.size); val b = FloatArray(px.size)
    p.patch(spot.x, spot.y, spot.w, spot.h, spot.angle, cols * n, rows * n) { o, x, y, z -> val c = o / (cols * n) / n * cols + o % (cols * n) / n; r[c] += x; g[c] += y; b[c] += z }
    for (i in px.indices) px[i] = Color.rgb((r[i] / (n * n)).toInt().coerceIn(0, 255), (g[i] / (n * n)).toInt().coerceIn(0, 255), (b[i] / (n * n)).toInt().coerceIn(0, 255))
    return Cover(spot, kind, face, Bitmap.createBitmap(px, cols, rows, Bitmap.Config.ARGB_8888), own)
  }

  /** Menggambar semua penutup dan watermark. k: ukuran tujuan dibanding gambar yang diperiksa. */
  fun paint(c: Canvas, s: Safe, k: Float) {
    val brush = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
    for (v in s.covers) if (s.shut(v)) {
      val a = v.spot; val box = RectF(-a.w * k / 2, -a.h * k / 2, a.w * k / 2, a.h * k / 2); c.save(); c.translate(a.x * k, a.y * k); c.rotate(Math.toDegrees(a.angle.toDouble()).toFloat())
      c.clipPath(Path().apply { if (v.face) addOval(box, Path.Direction.CW) else { val r = minOf(box.width(), box.height()) * 0.18f; addRoundRect(box, r, r, Path.Direction.CW) } }); c.drawBitmap(v.fill, null, box, brush); c.restore()
    }
    if (s.mark && s.text.isNotBlank()) mark(c, s.picture.width * k, s.picture.height * k, s.text.trim(), s.tone)
  }

  /** Tulisan miring berulang di seluruh foto. Gelap di pinggir dan terang di tengah, jadi terbaca di latar apa pun. */
  private fun mark(c: Canvas, w: Float, h: Float, text: String, tone: Int) {
    val size = max(w, h) * 0.026f; val type = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = size; typeface = Typeface.create(Typeface.DEFAULT, 600, false) }
    val alpha = floatArrayOf(0.24f, 0.4f, 0.62f)[tone.coerceIn(0, 2)]; val wide = type.measureText(text) + size * 2.4f; val step = size * 4.2f; val reach = hypot(w, h) / 2
    c.save(); c.clipRect(0f, 0f, w, h); c.translate(w / 2, h / 2); c.rotate(-28f)
    var y = -reach; var row = 0
    while (y < reach + step) { var x = -reach - wide - if (row % 2 == 0) 0f else wide / 2
      while (x < reach) {
        type.style = Paint.Style.STROKE; type.strokeWidth = size * 0.09f; type.color = Color.argb((alpha * 150).toInt(), 0, 0, 0); c.drawText(text, x, y, type)
        type.style = Paint.Style.FILL; type.color = Color.argb((alpha * 255).toInt(), 255, 255, 255); c.drawText(text, x, y, type); x += wide }
      y += step; row++ }
    c.restore()
  }

  /** Waktu dan tempat di pojok kiri bawah foto. */
  fun stamp(b: Bitmap, lines: List<String>) {
    val c = Canvas(b); val size = minOf(b.width, b.height) * 0.032f; val pad = size * 1.1f
    val type = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = size; typeface = Typeface.create(Typeface.DEFAULT, 600, false) }
    var y = b.height - pad - (lines.size - 1) * size * 1.35f
    for (s in lines) { while (type.measureText(s) > b.width - pad * 2 && type.textSize > size * 0.5f) type.textSize *= 0.94f
      type.style = Paint.Style.STROKE; type.strokeWidth = size * 0.16f; type.strokeJoin = Paint.Join.ROUND; type.color = 0x99000000.toInt(); c.drawText(s, pad, y, type)
      type.style = Paint.Style.FILL; type.color = Color.WHITE; c.drawText(s, pad, y, type); y += size * 1.35f; type.textSize = size }
  }
}

/** Memberikan salinan yang dibagikan ke app tujuan, satu berkas dengan izin sekali pakai. Tidak bisa dibuka app lain tanpa izin itu. */
class Shelf : ContentProvider() {
  companion object { fun uri(pack: String, name: String): Uri = Uri.Builder().scheme("content").authority("$pack.salinan").appendPath(name).build() }
  private fun file(uri: Uri): File { val name = uri.lastPathSegment ?: throw FileNotFoundException(); if (uri.pathSegments.size != 1 || name.contains('/') || name.startsWith(".")) throw FileNotFoundException(); return File(File(context!!.cacheDir, "bagikan"), name).also { if (!it.isFile) throw FileNotFoundException() } }
  override fun onCreate() = true
  override fun getType(uri: Uri) = if (uri.lastPathSegment?.endsWith(".pdf") == true) "application/pdf" else "image/jpeg"
  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor { if (mode != "r") throw FileNotFoundException("Hanya bisa dibaca"); return ParcelFileDescriptor.open(file(uri), ParcelFileDescriptor.MODE_READ_ONLY) }
  override fun query(uri: Uri, p: Array<out String>?, s: String?, a: Array<out String>?, o: String?): Cursor { val f = file(uri); val cols = (p ?: arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)).filter { it == OpenableColumns.DISPLAY_NAME || it == OpenableColumns.SIZE }
    return MatrixCursor(cols.toTypedArray(), 1).apply { addRow(cols.map { if (it == OpenableColumns.SIZE) f.length() else f.name }) } }
  override fun insert(uri: Uri, v: ContentValues?): Uri? = null
  override fun update(uri: Uri, v: ContentValues?, s: String?, a: Array<out String>?) = 0
  override fun delete(uri: Uri, s: String?, a: Array<out String>?) = 0
}
