package com.onecamera

import android.content.Context
import android.graphics.Canvas
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.VelocityTracker
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.accessibility.AccessibilityManager
import android.view.accessibility.AccessibilityNodeInfo
import kotlin.math.abs
import kotlin.math.hypot

/**
 * Bidang gambar satu layar, di atas gambar kamera. Isinya digambar dengan Pen.
 * Semua sentuhan ditangani di sini: jari yang mulai di atas tombol pun tetap bisa menggeser, misalnya di bilah mode.
 * View sungguhan untuk tiap tombol hanya dibuat saat pembaca layar (TalkBack) menyala, supaya pindah layar tetap ringan.
 */
class Stage(context: Context, private val palette: () -> Palette, private val screen: (Pen) -> Unit) : ViewGroup(context) {
  private var taps = emptyList<Tap>()
  private var areas = emptyList<Area>()
  private val slop = ViewConfiguration.get(context).scaledTouchSlop

  private val reader = context.getSystemService(AccessibilityManager::class.java)

  init { setWillNotDraw(false) }

  val unit get() = width / 412f

  override fun onDraw(canvas: Canvas) {
    if (width == 0) return
    canvas.save(); canvas.scale(unit, unit)
    val pen = Pen(canvas, palette(), height / unit); pen.pressed = pressed?.label
    screen(pen)
    canvas.restore()
    areas = pen.areas; taps = pen.taps
    if (reader?.isEnabled == true) { if (!syncing) { syncing = true; postDelayed(::sync, 120) } } else if (childCount > 0 && !syncing) { syncing = true; post(::sync) }
  }

  private fun Tap.same(o: Tap) = label == o.label && x == o.x && y == o.y && w == o.w && h == o.h
  private var syncing = false

  /** Samakan View dengan Tap. View yang ada dipakai lagi, supaya fokus TalkBack tidak meloncat. */
  private fun sync() {
    syncing = false; val now = if (reader?.isEnabled == true) taps else emptyList()
    while (childCount > now.size) removeViewAt(childCount - 1)
    while (childCount < now.size) addView(Spot(context))
    now.forEachIndexed { i, tap -> (getChildAt(i) as Spot).run { set(tap); place(this) } }
  }
  private fun place(s: Spot) { val a = s.tap ?: return; s.layout((a.x * unit).toInt(), (a.y * unit).toInt(), ((a.x + a.w) * unit).toInt(), ((a.y + a.h) * unit).toInt()) }

  override fun onMeasure(w: Int, h: Int) {
    setMeasuredDimension(MeasureSpec.getSize(w), MeasureSpec.getSize(h))
    for (i in 0 until childCount) getChildAt(i).measure(MeasureSpec.makeMeasureSpec(1, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(1, MeasureSpec.EXACTLY))
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) { for (i in 0 until childCount) place(getChildAt(i) as Spot) }

  // ---------- Geser, cubit, dan ketuk di sembarang titik ----------

  private var startX = 0f; private var startY = 0f
  private var drag: ((Float, Boolean) -> Unit)? = null
  private var sketch: ((Float, Float, Boolean) -> Unit)? = null // menggambar kotak bebas
  private var alongX = true; private var fling = false
  private var speed: VelocityTracker? = null
  private var target: List<Area> = emptyList()
  private var pressed: Tap? = null
  private var gripped: Hold? = null
  private val grip = Runnable { val h = pressed?.hold ?: return@Runnable; gripped = h; held = true; performHapticFeedback(HapticFeedbackConstants.LONG_PRESS); h.begin() }
  private var gap = 0f
  private var held = false
  private var spent = false // geseran atau cubitan sudah terjadi: melepas jari bukan ketukan
  private val hold = Runnable {
    val a = target.lastOrNull { it.hold != null } ?: return@Runnable
    held = true; performHapticFeedback(HapticFeedbackConstants.LONG_PRESS); a.hold!!(startX / unit, startY / unit)
  }

  private fun at(x: Float, y: Float) = areas.filter { x / unit in it.x..it.x + it.w && y / unit in it.y..it.y + it.h }
  private fun begin(e: MotionEvent) { startX = e.x; startY = e.y; drag = null; sketch = null; held = false; spent = false; target = at(e.x, e.y); press(taps.lastOrNull { inside(it, e) }) }
  private fun inside(t: Tap, e: MotionEvent) = e.x / unit in t.x..t.x + t.w && e.y / unit in t.y..t.y + t.h
  private fun press(t: Tap?) { if (pressed !== t) { pressed = t; postInvalidateOnAnimation() } }

  /** true jika geseran sudah jelas dan ada yang menanganinya. */
  private fun moved(e: MotionEvent): Boolean {
    sketch?.let { it(e.x / unit, e.y / unit, false); return false }
    if (drag != null) return true
    val dx = e.x - startX; val dy = e.y - startY
    if (abs(dx) < slop && abs(dy) < slop) return false
    removeCallbacks(hold); removeCallbacks(grip)
    target.lastOrNull { it.draw != null }?.draw?.let { d -> sketch = d; spent = true; press(null); d(startX / unit, startY / unit, false); d(e.x / unit, e.y / unit, false); return false }
    alongX = abs(dx) > abs(dy)
    val a = target.lastOrNull { (if (alongX) it.dragX else it.dragY) != null }
    drag = a?.let { if (alongX) it.dragX else it.dragY }; fling = a?.fling == true
    startX = e.x; startY = e.y // geseran dihitung dari sini, supaya awalnya tidak melompat
    if (drag != null) { spent = true; press(null) }
    return drag != null
  }

  override fun onInterceptTouchEvent(e: MotionEvent) = true // View tombol hanya untuk pembaca layar

  override fun onTouchEvent(e: MotionEvent): Boolean {
    speed?.addMovement(e)
    gripped?.let { h -> // jari sedang menahan tombol: hanya geserannya dan saat dilepas yang dihitung
      if (e.actionMasked == MotionEvent.ACTION_MOVE) h.moved((e.x - startX) / unit) else if (e.actionMasked == MotionEvent.ACTION_UP || e.actionMasked == MotionEvent.ACTION_CANCEL) { gripped = null; press(null); h.end() }
      return true
    }
    if (e.actionMasked != MotionEvent.ACTION_MOVE) removeCallbacks(grip)
    when (e.actionMasked) {
      MotionEvent.ACTION_DOWN -> { speed?.recycle(); speed = VelocityTracker.obtain().also { it.addMovement(e) }; begin(e); if (target.isEmpty() && pressed == null) return false; if (pressed?.hold != null) postDelayed(grip, 320) else if (pressed == null && target.any { it.hold != null }) postDelayed(hold, ViewConfiguration.getLongPressTimeout().toLong()) }
      MotionEvent.ACTION_POINTER_DOWN -> { removeCallbacks(hold); press(null); drag?.invoke(0f, true); drag = null; sketch?.invoke(startX / unit, startY / unit, true); sketch = null; spent = true; gap = spread(e) }
      MotionEvent.ACTION_MOVE -> if (e.pointerCount >= 2) {
        val now = spread(e); if (gap > 0 && now > 0) target.lastOrNull { it.pinch != null }?.pinch?.invoke(now / gap); gap = now
      } else if (!held && !(spent && drag == null && sketch == null) && moved(e)) drag?.invoke((if (alongX) e.x - startX else e.y - startY) / unit, false)
      else pressed?.let { if (!inside(it, e)) { press(null); spent = true } }
      MotionEvent.ACTION_UP -> {
        removeCallbacks(hold)
        val d = drag; drag = null; val t = pressed; press(null); val k = sketch; sketch = null
        if (k != null) k(e.x / unit, e.y / unit, true)
        else if (t != null && d == null && !spent) click(t)
        else if (d != null) {
          // Sentilan cepat yang pendek dihitung sejauh jari akan sampai
          val more = if (fling) speed?.run { computeCurrentVelocity(1000); if (alongX) xVelocity else yVelocity } ?: 0f else 0f
          d(((if (alongX) e.x - startX else e.y - startY) + more * 0.09f) / unit, true)
        }
        else if (!held && !spent) { target.lastOrNull { it.tap != null }?.tap?.invoke(e.x / unit, e.y / unit); performClick() }
      }
      MotionEvent.ACTION_CANCEL -> { removeCallbacks(hold); press(null); drag?.invoke(0f, true); drag = null; sketch?.invoke(startX / unit, startY / unit, true); sketch = null }
    }
    return true
  }
  /** Layar bisa sudah berganti sejak jari menyentuh: jalankan hanya jika tombol di tempat itu masih ada. */
  private fun click(t: Tap) { val now = taps.firstOrNull { it.same(t) } ?: taps.firstOrNull { it.x == t.x && it.y == t.y && it.w == t.w && it.h == t.h && it.label.substringBefore(',') == t.label.substringBefore(',') } ?: return; performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK); now.click() }
  override fun performClick(): Boolean { super.performClick(); return true }
  private fun spread(e: MotionEvent) = if (e.pointerCount < 2) 0f else hypot(e.getX(0) - e.getX(1), e.getY(0) - e.getY(1))

  private inner class Spot(context: Context) : View(context) {
    var tap: Tap? = null; private set
    init {
      isClickable = true; isFocusable = true
      setOnClickListener { tap?.let(::click) }
    }
    override fun onTouchEvent(e: MotionEvent) = false
    fun set(t: Tap) { tap = t; if (contentDescription != t.label) contentDescription = t.label }
    override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
      super.onInitializeAccessibilityNodeInfo(info)
      info.className = "android.widget.Button"
      tap?.on?.let { info.isCheckable = true; @Suppress("DEPRECATION") run { info.isChecked = it } }
    }
  }
}
