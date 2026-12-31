package com.onecamera

import android.content.Context
import android.graphics.Canvas
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.accessibility.AccessibilityNodeInfo
import kotlin.math.abs
import kotlin.math.hypot

/**
 * Bidang gambar satu layar, di atas gambar kamera. Isinya digambar dengan Pen.
 * Tap menjadi View transparan, supaya TalkBack membacanya sebagai tombol. Geseran dan cubitan di Area ditangani di sini:
 * jari yang mulai di atas tombol pun tetap bisa menggeser, misalnya di bilah mode.
 */
class Stage(context: Context, private val palette: () -> Palette, private val screen: (Pen) -> Unit) : ViewGroup(context) {
  private var taps = emptyList<Tap>()
  private var areas = emptyList<Area>()
  private val slop = ViewConfiguration.get(context).scaledTouchSlop

  init { setWillNotDraw(false); setLayerType(LAYER_TYPE_HARDWARE, null) }

  val unit get() = width / 412f

  override fun onDraw(canvas: Canvas) {
    if (width == 0) return
    canvas.save(); canvas.scale(unit, unit)
    val pen = Pen(canvas, palette(), height / unit)
    screen(pen)
    canvas.restore()
    areas = pen.areas.toList()
    val now = pen.taps.toList()
    val same = now.size == taps.size && now.zip(taps).all { (a, b) -> a.same(b) }
    taps = now
    if (!same) post(::sync)
  }

  private fun Tap.same(o: Tap) = label == o.label && on == o.on && x == o.x && y == o.y && w == o.w && h == o.h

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
    for (i in 0 until childCount) (getChildAt(i) as Spot).run {
      val a = tap ?: return@run
      layout((a.x * unit).toInt(), (a.y * unit).toInt(), ((a.x + a.w) * unit).toInt(), ((a.y + a.h) * unit).toInt())
    }
  }

  // ---------- Geser, cubit, dan ketuk di sembarang titik ----------

  private var startX = 0f; private var startY = 0f
  private var drag: ((Float, Boolean) -> Unit)? = null
  private var alongX = true
  private var target: List<Area> = emptyList()
  private var gap = 0f
  private var held = false
  private var spent = false // geseran atau cubitan sudah terjadi: melepas jari bukan ketukan
  private val hold = Runnable {
    val a = target.lastOrNull { it.hold != null } ?: return@Runnable
    held = true; performHapticFeedback(HapticFeedbackConstants.LONG_PRESS); a.hold!!(startX / unit, startY / unit)
  }

  private fun at(x: Float, y: Float) = areas.filter { x / unit in it.x..it.x + it.w && y / unit in it.y..it.y + it.h }
  private fun begin(e: MotionEvent) { startX = e.x; startY = e.y; drag = null; held = false; spent = false; target = at(e.x, e.y) }

  /** true jika geseran sudah jelas dan ada yang menanganinya. */
  private fun moved(e: MotionEvent): Boolean {
    if (drag != null) return true
    val dx = e.x - startX; val dy = e.y - startY
    if (abs(dx) < slop && abs(dy) < slop) return false
    removeCallbacks(hold)
    alongX = abs(dx) > abs(dy)
    drag = target.lastOrNull { (if (alongX) it.dragX else it.dragY) != null }?.let { if (alongX) it.dragX else it.dragY }
    if (drag != null) spent = true
    return drag != null
  }

  override fun onInterceptTouchEvent(e: MotionEvent): Boolean = when (e.actionMasked) {
    MotionEvent.ACTION_DOWN -> { begin(e); false }
    MotionEvent.ACTION_MOVE -> !held && moved(e)
    MotionEvent.ACTION_POINTER_DOWN -> target.any { it.pinch != null }
    else -> false
  }

  override fun onTouchEvent(e: MotionEvent): Boolean {
    when (e.actionMasked) {
      MotionEvent.ACTION_DOWN -> { begin(e); if (target.isEmpty()) return false; if (target.any { it.hold != null }) postDelayed(hold, ViewConfiguration.getLongPressTimeout().toLong()) }
      MotionEvent.ACTION_POINTER_DOWN -> { removeCallbacks(hold); drag?.invoke(0f, true); drag = null; spent = true; gap = spread(e) }
      MotionEvent.ACTION_MOVE -> if (e.pointerCount >= 2) {
        val now = spread(e); if (gap > 0 && now > 0) target.lastOrNull { it.pinch != null }?.pinch?.invoke(now / gap); gap = now
      } else if (!held && !(spent && drag == null) && moved(e)) drag?.invoke((if (alongX) e.x - startX else e.y - startY) / unit, false)
      MotionEvent.ACTION_UP -> {
        removeCallbacks(hold)
        val d = drag; drag = null
        if (d != null) d((if (alongX) e.x - startX else e.y - startY) / unit, true)
        else if (!held && !spent) { target.lastOrNull { it.tap != null }?.tap?.invoke(e.x / unit, e.y / unit); performClick() }
      }
      MotionEvent.ACTION_CANCEL -> { removeCallbacks(hold); drag?.invoke(0f, true); drag = null }
    }
    return true
  }
  override fun performClick(): Boolean { super.performClick(); return true }
  private fun spread(e: MotionEvent) = if (e.pointerCount < 2) 0f else hypot(e.getX(0) - e.getX(1), e.getY(0) - e.getY(1))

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
    override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
      super.onInitializeAccessibilityNodeInfo(info)
      info.className = "android.widget.Button"
      tap?.on?.let { info.isCheckable = true; @Suppress("DEPRECATION") run { info.isChecked = it } }
    }
  }
}
