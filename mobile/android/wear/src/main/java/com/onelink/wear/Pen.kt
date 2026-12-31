package com.onelink.wear

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.text.TextUtils
import android.text.TextPaint
import android.text.format.DateFormat
import com.onelink.watch.Words.tr
import java.util.Date
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/** Tempat yang bisa disentuh. Stage membuat View sungguhan untuk tiap Tap, jadi pembaca layar juga bisa memakainya. */
class Tap(val x: Float, val y: Float, val w: Float, val h: Float, val label: String, val click: () -> Unit)

/**
 * Alat gambar dengan ukuran acuan 480 x 480, sama dengan rancangannya, lalu disesuaikan ke layar jam apa pun.
 * Tepi layar bundar dipakai sebagai cincin dengan celah di atas untuk jam, bentuk yang sama dengan logo oneLink.
 * dim: layar redup (always-on). Isian besar tidak digambar supaya sedikit piksel yang menyala.
 */
class Pen(private val context: Context, private val canvas: Canvas, val round: Boolean, val dim: Boolean) {
  val taps = ArrayList<Tap>()
  private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
  private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND }
  private val type = TextPaint(Paint.ANTI_ALIAS_FLAG)

  /** Warna untuk layar redup: abu abu, tanpa warna terang. */
  private fun soft(color: Int) = if (!dim) color else if (color == Look.CARD || color == Look.WASH || color == GREY) 0xFF3A3B3F.toInt() else 0xFF8E8E93.toInt()

  fun circle(x: Float, y: Float, r: Float, color: Int, alpha: Float = 1f) {
    if (dim && alpha < 1f) return
    if (dim && r > 14) return hoop(x, y, r - 1, GREY, 2f)
    fill.color = fade(soft(color), alpha); canvas.drawCircle(x, y, r, fill)
  }
  fun hoop(x: Float, y: Float, r: Float, color: Int, width: Float) { line.color = soft(color); line.strokeWidth = thin(width); canvas.drawCircle(x, y, r, line) }
  fun box(x: Float, y: Float, w: Float, h: Float, r: Float, color: Int) {
    if (dim && h > 24) return frame(x, y, w, h, r, GREY, 2f)
    fill.color = soft(color); canvas.drawRoundRect(x, y, x + w, y + h, r, r, fill)
  }
  private fun thin(width: Float) = if (dim) minOf(width, 3f) else width
  fun frame(x: Float, y: Float, w: Float, h: Float, r: Float, color: Int, width: Float) { line.color = soft(color); line.strokeWidth = thin(width); canvas.drawRoundRect(x, y, x + w, y + h, r, r, line) }
  fun stroke(d: String, color: Int, width: Float) { line.color = soft(color); line.strokeWidth = width; canvas.drawPath(svgPath(d), line) }

  /** Bidang terisi, untuk bentuk yang berubah tiap bingkai (svgPath menyimpan tiap teksnya, jadi tidak dipakai di sini). */
  fun shape(path: android.graphics.Path, color: Int) { fill.color = soft(color); canvas.drawPath(path, fill) }

  /** Busur di tepi, derajat searah jarum jam dari atas. */
  fun arc(from: Float, to: Float, color: Int, width: Float = 8f, r: Float = EDGE) {
    if (to <= from) return
    line.color = soft(color); line.strokeWidth = thin(width)
    canvas.drawArc(RectF(240 - r, 240 - r, 240 + r, 240 + r), from - 90, to - from, false, line)
  }
  /** Cincin tepi, terisi sampai part (0..1). */
  fun ring(color: Int, part: Float = 1f, width: Float = 8f) = arc(GAP, GAP + (360 - 2 * GAP) * part.coerceIn(0f, 1f), color, width)

  private val picture = Paint(Paint.FILTER_BITMAP_FLAG)
  /** Bidikan kamera, utuh setinggi atau selebar layar jam. Bagian atas dan bawahnya digelapkan supaya tombolnya terbaca. */
  fun view(b: Bitmap) {
    val k = 480f / maxOf(b.width, b.height); val w = b.width * k / 2; val h = b.height * k / 2
    canvas.drawBitmap(b, null, RectF(240 - w, 240 - h, 240 + w, 240 + h), picture)
    for ((from, to) in listOf(0f to 110f, 480f to 290f)) { fill.shader = LinearGradient(0f, from, 0f, to, 0xC8000000.toInt(), 0, Shader.TileMode.CLAMP); canvas.drawRect(0f, minOf(from, to), 480f, maxOf(from, to), fill); fill.shader = null }
  }

  /** Gambar dengan titik nol dan ukuran sendiri. */
  fun shifted(x: Float, y: Float, scale: Float, scaleY: Float = scale, draw: () -> Unit) { canvas.save(); canvas.translate(x, y); canvas.scale(scale, scaleY); draw(); canvas.restore() }

  fun icon(name: String, x: Float, y: Float, size: Float, color: Int, width: Float = 1.7f) {
    canvas.save()
    canvas.translate(x - size / 2, y - size / 2); canvas.scale(size / 24, size / 24)
    stroke(Look.ICONS.getValue(name), color, width)
    canvas.restore()
  }

  /** Teks satu baris dalam bahasa jam. Yang lebih lebar dari max dikecilkan sampai 80%, lalu dipotong. own: isi milik pengguna (nama, lagu, perintah), tidak diterjemahkan. */
  fun text(said: String, x: Float, y: Float, size: Float, color: Int = Look.TEXT, weight: Int = 500, max: Float = 400f, align: Paint.Align = Paint.Align.CENTER, mono: Boolean = false, own: Boolean = false) {
    val value = if (own) said else tr(said)
    type.typeface = if (mono) Typeface.MONOSPACE else Typeface.create(Typeface.DEFAULT, weight, false)
    type.textSize = size; type.color = soft(color); type.textAlign = align
    type.fontFeatureSettings = "tnum"
    val wide = type.measureText(value)
    if (wide > max) type.textSize = size * maxOf(0.8f, max / wide)
    val shown = if (type.measureText(value) > max) TextUtils.ellipsize(value, type, max, TextUtils.TruncateAt.END).toString() else value
    canvas.drawText(shown, x, y, type)
  }

  fun clock() = text(DateFormat.getTimeFormat(context).format(Date()), 240f, 40f, 25f, Look.MUTED, 600, 110f)

  fun tap(x: Float, y: Float, w: Float, h: Float, label: String, click: () -> Unit) { taps.add(Tap(x, y, w, h, tr(label), click)) }

  /** Tombol bulat dengan ikon. */
  fun button(x: Float, y: Float, r: Float, icon: String, label: String, color: Int = Look.CARD, tint: Int = Look.TEXT, size: Float = r * 0.92f, click: () -> Unit) {
    circle(x, y, r, color); icon(icon, x, y, size, tint)
    val t = maxOf(r, 30f); tap(x - t, y - t, 2 * t, 2 * t, label, click)
  }

  /** Tombol panjang dengan tulisan, dan ikon di depannya jika ada. */
  fun pill(x: Float, y: Float, w: Float, h: Float, said: String, color: Int = Look.CARD, tint: Int = Look.TEXT, icon: String? = null, size: Float = 25f, spoken: String = said, click: () -> Unit) {
    val label = tr(said)
    box(x - w / 2, y - h / 2, w, h, h / 2, color)
    type.typeface = Typeface.create(Typeface.DEFAULT, 600, false); type.textSize = size
    val wide = type.measureText(label).coerceAtMost(w - 40)
    if (icon != null) { icon(icon, x - wide / 2 - 8, y, 30f, tint, 1.9f); text(label, x + 19, y + size * 0.36f, size, tint, 600, w - 74) }
    else text(label, x, y + size * 0.36f, size, tint, 600, w - 28)
    tap(x - w / 2, y - h / 2, w, h, spoken, click)
  }

  /** Titik berwarna dan keterangan pendek di atas. */
  fun status(y: Float, said: String, color: Int, more: Boolean = false) {
    val label = tr(said)
    type.typeface = Typeface.create(Typeface.DEFAULT, 500, false); type.textSize = 23f
    val wide = type.measureText(label).coerceAtMost(280f)
    circle(240 - wide / 2 - 8, y - 8, 6f, color); text(label, 248f, y, 23f, Look.MUTED, 500, 280f)
    if (more) icon("next", 248 + wide / 2 + 16, y - 8, 24f, Look.MUTED, 2f) // bisa diketuk
  }

  private fun fade(color: Int, a: Float) = if (a >= 1f) color else Color.argb((255 * a).toInt(), Color.red(color), Color.green(color), Color.blue(color))

  companion object {
    const val GAP = 25f
    const val EDGE = 229f
    const val GREY = 0xFF4A4C52.toInt()
    const val WHITE = Color.WHITE
    const val RED = 0xFFFF3B30.toInt()     // laser
    const val RECORD = 0xFFE5484D.toInt()  // merekam, dan tindakan yang tidak bisa dibatalkan

    private val paths = HashMap<String, Path>()
    private val TOKEN = Regex("[a-zA-Z]|-?(?:\\d+\\.?\\d*|\\.\\d+)")

    /** Jalur SVG seperti di shared/icons.js: M L H V C A Z, huruf besar atau kecil. Lengkungannya selalu bagian lingkaran. */
    fun svgPath(d: String): Path = paths.getOrPut(d) {
      val p = Path(); val t = TOKEN.findAll(d).map { it.value }.toList()
      var i = 0; var cmd = 'M'; var x = 0f; var y = 0f; var sx = 0f; var sy = 0f
      fun n() = t[i++].toFloat()
      while (i < t.size) {
        if (t[i][0].isLetter()) cmd = t[i++][0]
        val rel = cmd.isLowerCase(); val ox = if (rel) x else 0f; val oy = if (rel) y else 0f
        when (cmd.uppercaseChar()) {
          'M' -> { x = ox + n(); y = oy + n(); p.moveTo(x, y); sx = x; sy = y; cmd = if (rel) 'l' else 'L' }
          'L' -> { x = ox + n(); y = oy + n(); p.lineTo(x, y) }
          'H' -> { x = ox + n(); p.lineTo(x, y) }
          'V' -> { y = oy + n(); p.lineTo(x, y) }
          'C' -> { val a = n() + ox; val b = n() + oy; val c = n() + ox; val e = n() + oy; x = ox + n(); y = oy + n(); p.cubicTo(a, b, c, e, x, y) }
          'A' -> { val r = n(); n(); n(); val large = n() != 0f; val sweep = n() != 0f; val ex = ox + n(); val ey = oy + n(); curve(p, x, y, r, large, sweep, ex, ey); x = ex; y = ey }
          'Z' -> { p.close(); x = sx; y = sy }
          else -> error("Jalur tidak dikenal: $cmd")
        }
      }
      p
    }

    private fun curve(p: Path, x1: Float, y1: Float, r0: Float, large: Boolean, sweep: Boolean, x2: Float, y2: Float) {
      val hx = (x1 - x2) / 2.0; val hy = (y1 - y2) / 2.0; val half = hx * hx + hy * hy
      val r = maxOf(r0.toDouble(), sqrt(half))
      val k = sqrt(maxOf(0.0, (r * r - half) / half)) * (if (large == sweep) -1 else 1)
      val cx = k * hy + (x1 + x2) / 2; val cy = -k * hx + (y1 + y2) / 2
      fun angle(x: Float, y: Float) = Math.toDegrees(kotlin.math.atan2(y - cy, x - cx))
      val from = angle(x1, y1); var turn = angle(x2, y2) - from
      if (sweep && turn <= 0) turn += 360 else if (!sweep && turn >= 0) turn -= 360
      p.arcTo(RectF((cx - r).toFloat(), (cy - r).toFloat(), (cx + r).toFloat(), (cy + r).toFloat()), from.toFloat(), turn.toFloat())
    }

    fun edge(degrees: Float, r: Float) = (degrees * PI / 180).let { Pair((240 + r * sin(it)).toFloat(), (240 - r * cos(it)).toFloat()) }
  }
}
