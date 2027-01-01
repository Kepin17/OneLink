package com.onecamera

import android.content.Context
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.io.OutputStream
import java.util.Locale

/** Satu halaman yang dipindai. file: foto aslinya, tegak. quad: tepi kertasnya. */
class Slip(val file: File, val small: Bitmap, var quad: Quad, var turned: Int, val lens: Float) { var view: Bitmap? = null; @Volatile var version = 0 }

/** Dokumen yang sedang disusun. Diubah hanya di thread utama. */
class Sheaf {
  var slips = emptyList<Slip>(); var at = 0; var look = Scan.Look.CLEAN
  var draft: Quad? = null // tepinya sedang diatur
  var working = -1f // kemajuan membuat PDF
  val now get() = slips.getOrNull(at)
}

object Papers {
  const val FULL = 3200; const val VIEW = 1500
  private fun folder(c: Context) = File(c.cacheDir, "pindai").apply { mkdirs() }
  /** Memulai dokumen baru: foto dari dokumen sebelumnya dibuang. */
  fun clear(c: Context) { folder(c).listFiles()?.forEach { it.delete() } }
  fun empty(c: Context) = File(folder(c), "halaman-${System.nanoTime()}.jpg")

  /** Mencari tepi kertas di foto ini. Yang tidak ketemu memakai hint, lalu hampir seluruh fotonya. Mengembalikan juga apakah tepinya ketemu. */
  fun slip(file: File, hint: Quad?, lens: Float): Pair<Slip, Boolean> { val b = read(file, VIEW); val q = Scan.find(pic(b)) ?: hint; return Slip(file, b, q ?: Quad.whole(0.04f), 0, lens) to (q != null) }

  fun view(l: Slip, look: Scan.Look): Bitmap = draw(pic(l.small), l, look, 1400)
  /** Ukuran penuh, sebagai JPEG untuk isi PDF. */
  fun page(l: Slip, look: Scan.Look): Pdf.Page { val b = read(l.file, FULL); val p = pic(b); b.recycle(); val r = draw(p, l, look, 2400); val out = ByteArrayOutputStream(1 shl 20); if (!r.compress(Bitmap.CompressFormat.JPEG, if (look == Scan.Look.INK) 72 else 84, out)) throw IOException("JPEG gagal dibuat"); return Pdf.Page(out.toByteArray(), r.width, r.height).also { r.recycle() } }

  private fun draw(p: Pic, l: Slip, look: Scan.Look, long: Int): Bitmap { val r = Scan.turn(Scan.dress(Scan.flat(p, l.quad, l.lens, long), look), l.turned); return Bitmap.createBitmap(r.px, r.w, r.h, Bitmap.Config.ARGB_8888) }
  private fun pic(b: Bitmap) = Pic(b.width, b.height, IntArray(b.width * b.height).also { b.getPixels(it, 0, b.width, 0, 0, b.width, b.height) })
  private fun read(f: File, side: Int): Bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(f)) { d, info, _ -> d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE; val long = maxOf(info.size.width, info.size.height); if (long > side) d.setTargetSize(maxOf(1, info.size.width * side / long), maxOf(1, info.size.height * side / long)) }
    .let { if (it.config == Bitmap.Config.ARGB_8888) it else it.copy(Bitmap.Config.ARGB_8888, false) }
}

/** Menulis PDF dari halaman JPEG. Pembuat PDF bawaan Android menyimpan gambar tanpa dipadatkan, jadi berkasnya jauh lebih besar. */
object Pdf {
  class Page(val jpeg: ByteArray, val w: Int, val h: Int)

  fun write(out: OutputStream, count: Int, title: String, page: (Int) -> Page) {
    var size = 0L; val at = LongArray(count * 3 + 4)
    fun put(b: ByteArray) { out.write(b); size += b.size }
    fun put(s: String) = put(s.toByteArray(Charsets.ISO_8859_1))
    fun begin(n: Int) { at[n] = size; put("$n 0 obj\n") }
    fun f(v: Float) = String.format(Locale.US, "%.2f", v)
    put("%PDF-1.4\n"); put(byteArrayOf(37, -30, -29, -49, -45, 10))
    begin(1); put("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")
    begin(2); put("<< /Type /Pages /Count $count /Kids [${(0 until count).joinToString(" ") { "${4 + it * 3} 0 R" }}] >>\nendobj\n")
    begin(3); put("<< /Producer (Olyzano Cam) /Title (${title.filter { it.code in 32..126 && it !in "()\\" }}) >>\nendobj\n")
    for (i in 0 until count) { val p = page(i); val n = 4 + i * 3; val k = 841.89f / maxOf(p.w, p.h); val w = f(p.w * k); val h = f(p.h * k); val draw = "q $w 0 0 $h 0 0 cm /G Do Q\n" // sisi panjangnya sepanjang A4
      begin(n); put("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 $w $h] /Contents ${n + 1} 0 R /Resources << /XObject << /G ${n + 2} 0 R >> >> >>\nendobj\n")
      begin(n + 1); put("<< /Length ${draw.length} >>\nstream\n${draw}endstream\nendobj\n")
      begin(n + 2); put("<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.size} >>\nstream\n"); put(p.jpeg); put("\nendstream\nendobj\n") }
    val table = size; put("xref\n0 ${at.size}\n0000000000 65535 f \n"); for (n in 1 until at.size) put(String.format(Locale.US, "%010d 00000 n \n", at[n]))
    put("trailer\n<< /Size ${at.size} /Root 1 0 R /Info 3 0 R >>\nstartxref\n$table\n%%EOF\n")
  }
}
