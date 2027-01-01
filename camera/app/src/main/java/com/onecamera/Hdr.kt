package com.onecamera

import java.io.ByteArrayOutputStream
import java.util.Locale

/**
 * Ultra HDR: foto JPEG biasa yang membawa peta terang di belakangnya. Layar HDR memakai petanya, app dan layar lain cukup
 * membaca foto biasanya. Susunannya mengikuti spesifikasi Ultra HDR 1.0 dari Android (XMP hdrgm dan daftar gambar MPF).
 * Fotonya tidak dipadatkan ulang, jadi mutunya tidak turun. Tanpa kelas Android.
 */
object Hdr {
  private const val NS = "http://ns.adobe.com/xap/1.0/\u0000"
  private const val HEAD = "<x:xmpmeta xmlns:x=\"adobe:ns:meta/\" x:xmptk=\"Olyzano Cam\"><rdf:RDF xmlns:rdf=\"http://www.w3.org/1999/02/22-rdf-syntax-ns#\">"
  private const val TAIL = "</rdf:RDF></x:xmpmeta>"

  /** photo: JPEG yang sudah jadi, termasuk EXIF-nya. map: peta terang sebagai JPEG abu-abu. null jika fotonya bukan JPEG yang dikenal. */
  fun join(photo: ByteArray, map: ByteArray, stops: Float): ByteArray? {
    if (!jpeg(photo) || !jpeg(map)) return null
    val s = String.format(Locale.US, "%.4f", stops)
    val about = xmp("$HEAD<rdf:Description rdf:about=\"\" xmlns:hdrgm=\"http://ns.adobe.com/hdr-gain-map/1.0/\" hdrgm:Version=\"1.0\" hdrgm:BaseRenditionIsHDR=\"False\" hdrgm:GainMapMin=\"0.0\" hdrgm:GainMapMax=\"$s\" hdrgm:Gamma=\"1.0\" hdrgm:OffsetSDR=\"0.015625\" hdrgm:OffsetHDR=\"0.015625\" hdrgm:HDRCapacityMin=\"0.0\" hdrgm:HDRCapacityMax=\"$s\"/>$TAIL")
    val second = map.copyOfRange(0, 2) + about + map.copyOfRange(2, map.size)
    val list = xmp("$HEAD<rdf:Description rdf:about=\"\" xmlns:Container=\"http://ns.google.com/photos/1.0/container/\" xmlns:Item=\"http://ns.google.com/photos/1.0/container/item/\" xmlns:hdrgm=\"http://ns.adobe.com/hdr-gain-map/1.0/\" hdrgm:Version=\"1.0\"><Container:Directory><rdf:Seq><rdf:li rdf:parseType=\"Resource\"><Container:Item Item:Semantic=\"Primary\" Item:Mime=\"image/jpeg\"/></rdf:li><rdf:li rdf:parseType=\"Resource\"><Container:Item Item:Semantic=\"GainMap\" Item:Mime=\"image/jpeg\" Item:Length=\"${second.size}\"/></rdf:li></rdf:Seq></Container:Directory></rdf:Description>$TAIL")
    // Daftarnya ditaruh setelah JFIF dan EXIF yang sudah ada
    var at = 2; while (at + 4 < photo.size && photo[at] == 0xFF.toByte() && (photo[at + 1] == 0xE0.toByte() || photo[at + 1] == 0xE1.toByte())) at += 2 + word(photo, at + 2)
    val mpf = 2 + 2 + 4 + 8 + 2 + 3 * 12 + 4 + 2 * 16; val whole = photo.size + list.size + mpf; val from = at + list.size + 8 // titik nol MPF: awal kepala TIFF-nya
    val o = ByteArrayOutputStream(whole + second.size); o.write(photo, 0, at); o.write(list); o.write(mpf(whole, second.size, whole - from)); o.write(photo, at, photo.size - at); o.write(second); return o.toByteArray()
  }

  private fun jpeg(b: ByteArray) = b.size > 4 && b[0] == 0xFF.toByte() && b[1] == 0xD8.toByte()
  private fun word(b: ByteArray, i: Int) = (b[i].toInt() and 255 shl 8) or (b[i + 1].toInt() and 255)
  private fun xmp(s: String): ByteArray { val body = (NS + s).toByteArray(Charsets.UTF_8); val n = body.size + 2; return byteArrayOf(-1, 0xE1.toByte(), (n shr 8).toByte(), n.toByte()) + body }

  private fun mpf(first: Int, second: Int, offset: Int): ByteArray {
    val o = ByteArrayOutputStream()
    fun s(v: Int) { o.write(v shr 8); o.write(v) }
    fun l(v: Int) { s(v ushr 16); s(v and 0xFFFF) }
    s(0xFFE2); s(2 + 4 + 8 + 2 + 3 * 12 + 4 + 2 * 16); o.write("MPF\u0000".toByteArray(Charsets.ISO_8859_1))
    s(0x4D4D); s(42); l(8); s(3)
    s(0xB000); s(7); l(4); o.write("0100".toByteArray()); s(0xB001); s(4); l(1); l(2); s(0xB002); s(7); l(32); l(8 + 2 + 36 + 4); l(0)
    l(0x030000); l(first); l(0); l(0); l(0); l(second); l(offset); l(0)
    return o.toByteArray()
  }
}
