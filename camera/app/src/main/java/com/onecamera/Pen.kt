package com.onecamera

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import android.text.TextPaint
import android.text.TextUtils
import kotlin.math.sqrt

/** Tombol. Stage membuat View sungguhan untuk tiap Tap, jadi pembaca layar juga bisa memakainya. */
class Tap(val x: Float, val y: Float, val w: Float, val h: Float, val label: String, val on: Boolean? = null, val hold: Hold? = null, val click: () -> Unit)

/** Tombol yang juga bisa ditahan. moved: jarak mendatar dari tempat jari mulai. */
interface Hold { fun begin(); fun moved(dx: Float); fun end() }

/** Bidang yang bisa diketuk di titik mana pun, digeser, atau dicubit. Yang ditambahkan terakhir berada paling atas. */
class Area(
  val x: Float, val y: Float, val w: Float, val h: Float,
  val tap: ((Float, Float) -> Unit)? = null,
  val hold: ((Float, Float) -> Unit)? = null,
  /** Digeser mendatar atau tegak: jarak dari awal geseran, lalu true saat jari dilepas. */
  val dragX: ((Float, Boolean) -> Unit)? = null,
  val dragY: ((Float, Boolean) -> Unit)? = null,
  val pinch: ((Float) -> Unit)? = null,
  /** Sentilan cepat ikut dihitung. */
  val fling: Boolean = false,
  /** Digeser ke mana saja: letak jari sejak awal, lalu true saat dilepas. Menggantikan dragX dan dragY. */
  val draw: ((Float, Float, Boolean) -> Unit)? = null,
)

/** Alat gambar dengan lebar acuan 412, sama dengan rancangannya. */
class Pen(private val canvas: Canvas, var p: Palette, val height: Float) {
  val taps = ArrayList<Tap>()
  val areas = ArrayList<Area>()
  private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
  private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND }
  private val picture = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
  private val type = TextPaint(Paint.ANTI_ALIAS_FLAG)
  /** Tombol yang sedang ditekan jari. */
  var pressed: String? = null
  private var alpha = 1f
  private fun c(color: Int) = if (alpha >= 1f) color else (color and 0xFFFFFF) or (((color ushr 24) * alpha).toInt() shl 24)

  fun circle(x: Float, y: Float, r: Float, color: Int) { fill.color = c(color); canvas.drawCircle(x, y, r, fill) }
  fun hoop(x: Float, y: Float, r: Float, color: Int, width: Float) { line.color = c(color); line.strokeWidth = width; canvas.drawCircle(x, y, r, line) }
  fun box(x: Float, y: Float, w: Float, h: Float, r: Float, color: Int) { fill.color = c(color); canvas.drawRoundRect(x, y, x + w, y + h, r, r, fill) }
  fun frame(x: Float, y: Float, w: Float, h: Float, r: Float, color: Int, width: Float) { line.color = c(color); line.strokeWidth = width; canvas.drawRoundRect(x, y, x + w, y + h, r, r, line) }
  fun stroke(x1: Float, y1: Float, x2: Float, y2: Float, color: Int, width: Float) { line.color = c(color); line.strokeWidth = width; canvas.drawLine(x1, y1, x2, y2, line) }
  /** Busur, derajat searah jarum jam dari atas. */
  fun arc(x: Float, y: Float, r: Float, from: Float, to: Float, color: Int, width: Float) { line.color = c(color); line.strokeWidth = width; canvas.drawArc(RectF(x - r, y - r, x + r, y + r), from - 90, to - from, false, line) }
  /** Mengisi seluruh layar kecuali satu kotak bersudut bulat, tempat gambar kamera terlihat dari belakang. */
  fun around(x: Float, y: Float, w: Float, h: Float, r: Float, color: Int) {
    fill.color = c(color)
    canvas.drawRect(0f, 0f, 412f, y, fill); canvas.drawRect(0f, y + h, 412f, height, fill)
    canvas.drawDoubleRoundRect(RectF(0f, y, 412f, y + h), 0f, 0f, RectF(x, y, x + w, y + h), r, r, fill)
  }

  fun inside(x: Float, y: Float, w: Float, h: Float, r: Float, draw: () -> Unit) { canvas.save(); canvas.clipPath(Path().apply { addRoundRect(RectF(x, y, x + w, y + h), r, r, Path.Direction.CW) }); draw(); canvas.restore() }
  /** Memudarkan tiap bentuk satu per satu. Ringan, asal isinya tidak saling menumpuk. */
  inline fun faded(by: Float, draw: () -> Unit) { val was = fade(by); draw(); unfade(was) }
  @PublishedApi internal fun fade(by: Float): Float { val was = alpha; alpha *= by.coerceIn(0f, 1f); return was }
  @PublishedApi internal fun unfade(was: Float) { alpha = was }
  /** Memudarkan semuanya sebagai satu gambar. Lebih berat, hanya untuk pergantian halaman. */
  fun sheet(by: Float, draw: () -> Unit) { if (by >= 1f) return draw(); canvas.saveLayerAlpha(null, (by.coerceIn(0f, 1f) * 255).toInt()); draw(); canvas.restore() }
  /** Yang digambar bergeser atau membesar, tetapi letak tombolnya tetap di tujuan. */
  inline fun moved(dx: Float, dy: Float, size: Float = 1f, cx: Float = 206f, cy: Float = 0f, turn: Float = 0f, draw: () -> Unit) { shift(dx, dy, size, cx, cy, turn); draw(); back() }
  @PublishedApi internal fun shift(dx: Float, dy: Float, size: Float, cx: Float, cy: Float, turn: Float) { canvas.save(); canvas.translate(dx, dy); if (size != 1f) canvas.scale(size, size, cx, cy); if (turn != 0f) canvas.rotate(turn, cx, cy) }
  @PublishedApi internal fun back() = canvas.restore()
  /** Menggambar tanpa membuat tombol, misalnya halaman yang sedang pergi. */
  fun ghost(draw: () -> Unit) { val t = ArrayList(taps); val a = ArrayList(areas); draw(); taps.clear(); taps.addAll(t); areas.clear(); areas.addAll(a) }

  /** Gambar memenuhi kotak, sisanya terpotong. zoom dan geseran untuk melihat dari dekat. */
  fun photo(b: Bitmap, x: Float, y: Float, w: Float, h: Float, zoom: Float = 1f, dx: Float = 0f, dy: Float = 0f, whole: Boolean = false) {
    val k = (if (whole) minOf(w / b.width, h / b.height) else maxOf(w / b.width, h / b.height)) * zoom
    val cx = x + w / 2 + dx; val cy = y + h / 2 + dy
    canvas.drawBitmap(b, null, RectF(cx - b.width * k / 2, cy - b.height * k / 2, cx + b.width * k / 2, cy + b.height * k / 2), picture.also { it.alpha = (alpha * 255).toInt() })
  }
  /** Foto di antara kotak kecil yang terpotong (t 0) dan kotak besar yang utuh (t 1). */
  fun growing(b: Bitmap, x: Float, y: Float, w: Float, h: Float, t: Float) {
    val k = mix(maxOf(w / b.width, h / b.height), minOf(w / b.width, h / b.height), t); val cx = x + w / 2; val cy = y + h / 2
    canvas.drawBitmap(b, null, RectF(cx - b.width * k / 2, cy - b.height * k / 2, cx + b.width * k / 2, cy + b.height * k / 2), picture.also { it.alpha = 255 })
  }

  /** Penutup dan watermark dari bagikan aman, digambar persis seperti di salinannya. */
  fun guarded(s: Safe, x: Float, y: Float, k: Float) { canvas.save(); canvas.translate(x, y); Guard.paint(canvas, s, k); canvas.restore() }

  fun icon(name: String, x: Float, y: Float, size: Float, color: Int, width: Float = 1.7f) {
    canvas.save()
    canvas.translate(x - size / 2, y - size / 2); canvas.scale(size / 24, size / 24)
    line.color = c(color); line.strokeWidth = width; canvas.drawPath(svgPath(Look.ICONS.getValue(name)), line)
    canvas.restore()
  }

  private fun font(size: Float, weight: Int) { type.typeface = faces.getOrPut(weight) { Typeface.create(Typeface.DEFAULT, weight, false) }; type.textSize = size; type.fontFeatureSettings = "tnum" }
  fun wide(value: String, size: Float, weight: Int): Float { font(size, weight); return type.measureText(value) }

  /** Satu baris. Yang lebih lebar dari max dikecilkan sampai 85%, lalu dipotong. */
  fun text(value: String, x: Float, y: Float, size: Float, color: Int = p.text, weight: Int = 500, align: Paint.Align = Paint.Align.CENTER, max: Float = 396f) {
    font(size, weight); type.color = c(color); type.textAlign = align
    val wide = type.measureText(value)
    if (wide > max) type.textSize = size * maxOf(0.85f, max / wide)
    canvas.drawText(if (type.measureText(value) > max) TextUtils.ellipsize(value, type, max, TextUtils.TruncateAt.END).toString() else value, x, y, type)
  }
  fun left(value: String, x: Float, y: Float, size: Float, color: Int = p.text, weight: Int = 500, max: Float = 396f) = text(value, x, y, size, color, weight, Paint.Align.LEFT, max)

  /** Beberapa baris, dipecah sendiri di lebar max. Mengembalikan jumlah barisnya. */
  fun lines(value: String, x: Float, y: Float, size: Float, color: Int, max: Float, step: Float, align: Paint.Align = Paint.Align.LEFT): Int {
    val rows = split(value, size, max); rows.forEachIndexed { i, s -> text(s, x, y + i * step, size, color, 400, align, max) }; return rows.size
  }
  fun split(value: String, size: Float, max: Float): List<String> {
    font(size, 400); val out = ArrayList<String>(); var now = ""
    for (word in value.split(' ')) { val next = if (now.isEmpty()) word else "$now $word"; if (type.measureText(next) > max && now.isNotEmpty()) { out.add(now); now = word } else now = next }
    out.add(now); return out
  }

  fun tap(x: Float, y: Float, w: Float, h: Float, label: String, on: Boolean? = null, click: () -> Unit) { taps.add(Tap(x, y, w, h, label, on, null, click)) }
  fun tapOrHold(x: Float, y: Float, w: Float, h: Float, label: String, hold: Hold, click: () -> Unit) { taps.add(Tap(x, y, w, h, label, null, hold, click)) }

  /** Keterangan pendek di atas gambar kamera. */
  fun pill(x: Float, y: Float, icon: String?, said: String) {
    val w = wide(said, 13f, 600) + if (icon != null) 50 else 28; val left = x - w / 2
    box(left, y, w, 32f, 16f, GLASS)
    if (icon != null) icon(icon, left + 21, y + 16, 17f, WHITE, 1.8f)
    left(said, left + if (icon != null) 36 else 14, y + 20.6f, 13f, WHITE, 600)
  }

  fun switch(x: Float, y: Float, on: Boolean) { box(x - 46, y - 13.5f, 46f, 27f, 13.5f, if (on) p.accent else p.tile); circle(if (on) x - 13.5f else x - 32.5f, y, 10f, WHITE) }

  companion object {
    const val WHITE = Color.WHITE
    const val INK = 0xFF111214.toInt()
    const val GLASS = 0xB3101113.toInt()
    const val SHEET = 0xF0121315.toInt()

    private val paths = HashMap<String, Path>()
    private val faces = HashMap<Int, Typeface>()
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
  }
}
