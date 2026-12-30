package com.onelink.wear

import android.content.Context
import android.graphics.Canvas
import android.view.HapticFeedbackConstants
import android.view.View
import android.view.ViewGroup
import android.view.accessibility.AccessibilityNodeInfo
import kotlin.math.min

/**
 * Bidang gambar satu layar. Isinya digambar dengan Pen, dan tiap Tap menjadi View transparan di atasnya:
 * TalkBack membacanya sebagai tombol, dan sentuhannya memakai cara Android yang biasa.
 */
class Stage(context: Context, private val screen: () -> Screen?) : ViewGroup(context) {
  private var taps = emptyList<Tap>()
  var dim = false
    set(v) { if (field != v) { field = v; invalidate() } }

  init { setWillNotDraw(false); setBackgroundColor(0xFF000000.toInt()) }

  private val round get() = resources.configuration.isScreenRound
  private val unit get() = min(width, height) / 480f

  override fun onDraw(canvas: Canvas) {
    val s = screen() ?: return
    canvas.save()
    canvas.translate((width - 480 * unit) / 2, (height - 480 * unit) / 2)
    canvas.scale(unit, unit)
    val pen = Pen(context, canvas, round, dim)
    s.draw(pen)
    canvas.restore()
    val now = if (dim) emptyList() else pen.taps.toList()
    val same = now.size == taps.size && now.zip(taps).all { (a, b) -> a.same(b) }
    taps = now
    if (!same) post(::sync)
  }

  private fun Tap.same(o: Tap) = label == o.label && x == o.x && y == o.y && w == o.w && h == o.h

  /** Samakan View dengan Tap. View yang ada dipakai lagi, supaya fokus TalkBack tidak meloncat. */
  private fun sync() {
    while (childCount > taps.size) removeViewAt(childCount - 1)
    while (childCount < taps.size) addView(Spot(context))
    taps.forEachIndexed { i, tap -> (getChildAt(i) as Spot).set(tap) }
    requestLayout()
  }

  override fun onMeasure(w: Int, h: Int) {
    setMeasuredDimension(MeasureSpec.getSize(w), MeasureSpec.getSize(h))
    for (i in 0 until childCount) getChildAt(i).measure(MeasureSpec.makeMeasureSpec(1, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(1, MeasureSpec.EXACTLY))
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    val dx = (width - 480 * unit) / 2; val dy = (height - 480 * unit) / 2
    for (i in 0 until childCount) (getChildAt(i) as Spot).run {
      val a = tap ?: return@run
      layout((dx + a.x * unit).toInt(), (dy + a.y * unit).toInt(), (dx + (a.x + a.w) * unit).toInt(), (dy + (a.y + a.h) * unit).toInt())
    }
  }

  private inner class Spot(context: Context) : View(context) {
    var tap: Tap? = null; private set
    init {
      isClickable = true; isFocusable = true
      setOnClickListener {
        // Layar bisa sudah berganti sejak View ini dibuat: jalankan hanya jika tombol yang sama masih ada
        val mine = tap ?: return@setOnClickListener
        taps.firstOrNull { it.same(mine) }?.let { performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK); it.click() }
      }
    }
    fun set(t: Tap) { tap = t; if (contentDescription != t.label) contentDescription = t.label }
    override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) { super.onInitializeAccessibilityNodeInfo(info); info.className = "android.widget.Button" }
  }
}
