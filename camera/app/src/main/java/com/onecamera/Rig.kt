package com.onecamera

import android.content.Context
import android.graphics.SurfaceTexture
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLContext
import android.opengl.EGLDisplay
import android.opengl.EGLExt
import android.opengl.EGLSurface
import android.opengl.GLES11Ext
import android.opengl.GLES20
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.util.Size
import android.view.Surface
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.sqrt

/**
 * Menjalankan kunci tegak di GPU: gambar kamera masuk ke surface, dipotong dan diluruskan menurut Level, lalu dikirim ke
 * layar bidik dan ke perekam. Yang tampil selalu sama dengan yang direkam.
 *
 * Di tempat gelap deraunya dikurangi dengan menumpuk gambar sebelumnya. Geseran antar gambar sudah diketahui dari giroskop, jadi
 * yang diam bertumpuk tepat. Yang bergerak berbeda dari gambar sebelumnya, dan di situ gambar yang baru yang dipakai.
 *
 * sensor: arah sensor kamera. iso: kepekaan yang sedang dipakai kamera. late: jeda dari awal pencahayaan sampai tengah gambarnya, dalam nanodetik.
 */
class Rig(context: Context, size: Size, private val sensor: Int, upright: Boolean, private val late: () -> Long, private val iso: () -> Int, private val broken: (Throwable) -> Unit) : SensorEventListener {
  companion object {
    private const val WIDE = 1080; private const val TALL = 1920; const val STRONG = 0.78f
    fun sense(c: Context): Sensor? = c.getSystemService(SensorManager::class.java)?.let { m -> if (m.getDefaultSensor(Sensor.TYPE_GYROSCOPE) == null) null else m.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR) }
    const val POINT = "attribute vec2 p;uniform mat3 m;uniform vec4 a;uniform float f;uniform mat3 d;varying vec3 q;varying vec3 o;void main(){vec3 v=vec3((a.xy*p.x+a.zw*p.y)/f,-1.);q=m*v;o=d*v;gl_Position=vec4(p,0.,1.);}"
    const val COLOR = "#extension GL_OES_EGL_image_external : require\nprecision highp float;varying vec3 q;uniform samplerExternalOES s;uniform mat4 t;uniform vec2 r;uniform float f;void main(){vec2 u=.5-f*q.xy/(q.z*r);gl_FragColor=texture2D(s,(t*vec4(u,0.,1.)).xy);}"
    /** Mencampur gambar baru dengan tumpukan sebelumnya (z). g: besar deraunya, k: bagian terbesar yang boleh dari tumpukan, b: ukuran video dibagi jarak fokus sebelumnya. */
    const val STACK = "#extension GL_OES_EGL_image_external : require\nprecision highp float;varying vec3 q;varying vec3 o;uniform samplerExternalOES s;uniform sampler2D z;uniform mat4 t;uniform vec2 r;uniform float f;uniform float g;uniform float k;uniform vec2 b;vec3 c(vec2 u){return texture2D(s,(t*vec4(u,0.,1.)).xy).rgb;}void main(){vec2 u=.5-f*q.xy/(q.z*r);vec2 e=1.2/r;vec3 a=c(u);vec3 n=c(u+vec2(e.x,0.));vec3 w=c(u-vec2(e.x,0.));vec3 h=c(u+vec2(0.,e.y));vec3 l=c(u-vec2(0.,e.y));vec3 m=(a*2.+n+w+h+l)/6.;vec2 v=.5-o.xy/(o.z*b);vec3 y=texture2D(z,v).rgb;vec3 d=abs(y-m);float x=k*(1.-smoothstep(g,g*3.,max(d.r,max(d.g,d.b))));if(v.x<0.||v.y<0.||v.x>1.||v.y>1.)x=0.;y=clamp(y,min(a,min(min(n,w),min(h,l)))-g,max(a,max(max(n,w),max(h,l)))+g);gl_FragColor=vec4(mix(a,y,x),1.);}"
    const val FLAT = "attribute vec2 p;uniform vec4 a;varying vec2 q;void main(){q=.5+.5*(a.xy*p.x+a.zw*p.y);gl_Position=vec4(p,0.,1.);}"
    /** Hasil tumpukannya dipertajam sedikit, dibatasi tetangganya supaya tepinya tidak bergaris. */
    const val CRISP = "precision highp float;varying vec2 q;uniform sampler2D z;uniform vec2 e;uniform float k;void main(){vec3 c=texture2D(z,q).rgb;vec3 n=texture2D(z,q+vec2(e.x,0.)).rgb;vec3 w=texture2D(z,q-vec2(e.x,0.)).rgb;vec3 h=texture2D(z,q+vec2(0.,e.y)).rgb;vec3 l=texture2D(z,q-vec2(0.,e.y)).rgb;vec3 a=min(c,min(min(n,w),min(h,l)));vec3 b=max(c,max(max(n,w),max(h,l)));vec3 m=(b-a)*.1;gl_FragColor=vec4(clamp(c+k*(c-(n+w+h+l)*.25),a-m,b+m),1.);}"
  }
  private val high = size.width; private val low = size.height
  val level = Level(low, high, upright)
  private val sensors = context.getSystemService(SensorManager::class.java)
  private val feeling = HandlerThread("arah").also { it.start() }
  private val gl = Handler(HandlerThread("tegak").also { it.start() }.looper)

  private var display: EGLDisplay = EGL14.EGL_NO_DISPLAY; private var context: EGLContext = EGL14.EGL_NO_CONTEXT; private var config: EGLConfig? = null
  private var none: EGLSurface = EGL14.EGL_NO_SURFACE; private var eye: EGLSurface? = null; private var tape: EGLSurface? = null
  private var program = 0; private var stack = 0; private var crisp = 0; private var texture = 0; private val piles = IntArray(2); private val frames = IntArray(2); private var turnOf = 0; private var filled = false; private var before = 1f; private lateinit var source: SurfaceTexture; private var closed = false; private var last = 0L
  private val corners = ByteBuffer.allocateDirect(32).order(ByteOrder.nativeOrder()).asFloatBuffer().put(floatArrayOf(-1f, -1f, 1f, -1f, -1f, 1f, 1f, 1f)).also { it.position(0) }
  /** Tempat kamera menaruh gambarnya. */
  lateinit var surface: Surface; private set

  init {
    try { sync { setUp() } } catch (e: Throwable) { close(0); throw e }
    sensors.registerListener(this, sense(context), 5000, Handler(feeling.looper))
  }

  /** Mengerjakan sesuatu di thread GPU dan menunggunya selesai. */
  private fun sync(what: () -> Unit) { val done = CountDownLatch(1); var e: Throwable? = null; gl.post { try { what() } catch (t: Throwable) { e = t } finally { done.countDown() } }; check(done.await(3, TimeUnit.SECONDS)) { "GPU tidak menjawab" }; e?.let { throw it } }

  private fun setUp() {
    display = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY); val v = IntArray(2); check(EGL14.eglInitialize(display, v, 0, v, 1)) { "EGL tidak mulai" }
    val found = arrayOfNulls<EGLConfig>(1); val n = IntArray(1)
    EGL14.eglChooseConfig(display, intArrayOf(EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8, EGL14.EGL_ALPHA_SIZE, 8, EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT, EGLExt.EGL_RECORDABLE_ANDROID, 1, EGL14.EGL_NONE), 0, found, 0, 1, n, 0)
    config = checkNotNull(found[0]) { "GPU tidak bisa merekam" }
    context = EGL14.eglCreateContext(display, config, EGL14.EGL_NO_CONTEXT, intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE), 0)
    none = EGL14.eglCreatePbufferSurface(display, config, intArrayOf(EGL14.EGL_WIDTH, 1, EGL14.EGL_HEIGHT, 1, EGL14.EGL_NONE), 0); check(EGL14.eglMakeCurrent(display, none, none, context)) { "GPU tidak siap" }
    program = build(POINT, COLOR)
    GLES20.glGenTextures(1, n, 0); texture = n[0]; GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, texture)
    for ((k, x) in listOf(GLES20.GL_TEXTURE_MIN_FILTER to GLES20.GL_LINEAR, GLES20.GL_TEXTURE_MAG_FILTER to GLES20.GL_LINEAR, GLES20.GL_TEXTURE_WRAP_S to GLES20.GL_CLAMP_TO_EDGE, GLES20.GL_TEXTURE_WRAP_T to GLES20.GL_CLAMP_TO_EDGE)) GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, k, x)
    // Penumpuknya hanya tambahan: GPU yang menolaknya tetap bisa mengunci tegak
    runCatching { val a = build(POINT, STACK); crisp = build(FLAT, CRISP); GLES20.glGenTextures(2, piles, 0); GLES20.glGenFramebuffers(2, frames, 0)
      for (i in 0..1) { GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, piles[i]); GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, WIDE, TALL, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null)
        for ((k, x) in listOf(GLES20.GL_TEXTURE_MIN_FILTER to GLES20.GL_LINEAR, GLES20.GL_TEXTURE_MAG_FILTER to GLES20.GL_LINEAR, GLES20.GL_TEXTURE_WRAP_S to GLES20.GL_CLAMP_TO_EDGE, GLES20.GL_TEXTURE_WRAP_T to GLES20.GL_CLAMP_TO_EDGE)) GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, k, x)
        GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, frames[i]); GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, piles[i], 0); check(GLES20.glCheckFramebufferStatus(GLES20.GL_FRAMEBUFFER) == GLES20.GL_FRAMEBUFFER_COMPLETE) { "tempat tumpukan ditolak" } }
      stack = a }.onFailure { Crash.note("penumpuk video tidak dipakai", it) }; GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, 0)
    source = SurfaceTexture(texture); source.setDefaultBufferSize(high, low); source.setOnFrameAvailableListener({ runCatching { frame() }.onFailure(broken) }, gl); surface = Surface(source)
  }

  private fun build(point: String, color: String): Int {
    val made = GLES20.glCreateProgram(); val n = IntArray(1); for ((kind, text) in listOf(GLES20.GL_VERTEX_SHADER to point, GLES20.GL_FRAGMENT_SHADER to color)) { val s = GLES20.glCreateShader(kind); GLES20.glShaderSource(s, text); GLES20.glCompileShader(s); GLES20.glAttachShader(made, s) }
    GLES20.glLinkProgram(made); GLES20.glGetProgramiv(made, GLES20.GL_LINK_STATUS, n, 0); check(n[0] == GLES20.GL_TRUE) { "program GPU ditolak: ${GLES20.glGetProgramInfoLog(made)}" }; return made
  }

  /** Layar bidiknya. Kamera mungkin baru saja memakainya, jadi dicoba beberapa kali. */
  fun show(to: Surface, tries: Int = 8) { gl.post { if (!closed && eye == null && to.isValid) { eye = window(to); if (eye == null) if (tries > 0) gl.postDelayed({ show(to, tries - 1) }, 60) else broken(IllegalStateException("layar bidik tidak bisa dipakai GPU")) } } }
  fun hide() = sync { drop(eye); eye = null }
  private fun window(to: Surface): EGLSurface? { val s = runCatching { EGL14.eglCreateWindowSurface(display, config, to, intArrayOf(EGL14.EGL_NONE), 0) }.getOrNull(); EGL14.eglGetError(); return s?.takeIf { it != EGL14.EGL_NO_SURFACE } }
  private fun drop(s: EGLSurface?) { if (s != null) { EGL14.eglMakeCurrent(display, none, none, context); EGL14.eglDestroySurface(display, s) } }

  fun record(to: Surface) = sync { tape = checkNotNull(window(to)) { "perekam tidak bisa dipakai GPU" }; last = 0 }
  fun cut() { runCatching { sync { drop(tape); tape = null } } }

  private val turned = FloatArray(16)
  private fun frame() {
    if (closed) return
    EGL14.eglMakeCurrent(display, none, none, context); source.updateTexImage(); source.getTransformMatrix(turned); upright(turned)
    // Waktu gambar bisa memakai salah satu dari dua jam HP. Arah HP selalu memakai jam yang tetap jalan saat HP tidur
    val stamp = source.timestamp; val awake = System.nanoTime(); val always = SystemClock.elapsedRealtimeNanos(); val gap = always - awake
    val at = if (abs(stamp - always) <= abs(stamp - awake)) stamp else stamp + gap
    level.aim(at + late()); if (stack != 0) pile()
    val e = eye; if (e != null && paint(e, level.view, 0)) { drop(e); eye = null }
    val r = tape; if (r != null && at - gap > last) { last = at - gap; if (paint(r, level.tape, last)) { drop(r); tape = null; broken(IllegalStateException("perekam berhenti menerima gambar")) } }
  }
  /** Hampir semua HP sudah menyertakan putaran ke posisi tegak. Kalau tidak, diputar sendiri. */
  private fun upright(t: FloatArray) {
    if (sensor % 180 == 0 || abs(t[1]) > abs(t[0])) return
    // x' = 1 - y, y' = x untuk sensor 90, dan kebalikannya untuk 270
    val (a, b, c) = Triple(t.copyOfRange(0, 4), t.copyOfRange(4, 8), t.copyOfRange(12, 16))
    for (i in 0..3) if (sensor == 90) { t[i] = b[i]; t[4 + i] = -a[i]; t[12 + i] = c[i] + a[i] } else { t[i] = -b[i]; t[4 + i] = a[i]; t[12 + i] = c[i] + b[i] }
  }

  private val size = IntArray(2)
  /** Benar jika tujuannya sudah hilang. */
  private fun paint(to: EGLSurface, a: FloatArray, stamp: Long): Boolean {
    if (!EGL14.eglMakeCurrent(display, to, to, context)) return true
    EGL14.eglSwapInterval(display, 0); EGL14.eglQuerySurface(display, to, EGL14.EGL_WIDTH, size, 0); EGL14.eglQuerySurface(display, to, EGL14.EGL_HEIGHT, size, 1); GLES20.glViewport(0, 0, size[0], size[1])
    if (stack != 0) { GLES20.glUseProgram(crisp)
      fun u(n: String) = GLES20.glGetUniformLocation(crisp, n)
      val w = level.short / 2; val h = level.long / 2
      GLES20.glUniform4f(u("a"), a[0] / w, a[1] / h, a[2] / w, a[3] / h); GLES20.glUniform2f(u("e"), 1f / WIDE, 1f / TALL); GLES20.glUniform1f(u("k"), 0.45f); GLES20.glUniform1i(u("z"), 0); GLES20.glActiveTexture(GLES20.GL_TEXTURE0); GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, piles[turnOf]); draw(crisp) }
    else aimed(program, a)
    if (stamp > 0) EGLExt.eglPresentationTimeANDROID(display, to, stamp)
    return !EGL14.eglSwapBuffers(display, to)
  }
  private fun draw(p: Int) { val at = GLES20.glGetAttribLocation(p, "p"); GLES20.glEnableVertexAttribArray(at); GLES20.glVertexAttribPointer(at, 2, GLES20.GL_FLOAT, false, 0, corners); GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4) }
  private fun across(m: FloatArray) = floatArrayOf(m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8])

  /** Gambar kamera yang baru ditumpuk ke hasil sebelumnya, di tempat yang lain. */
  private fun pile() {
    val next = 1 - turnOf; GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, frames[next]); GLES20.glViewport(0, 0, WIDE, TALL); val light = iso().coerceIn(50, 6400); val grain = 0.010f + 0.030f * sqrt(light / 1600f)
    aimed(stack, level.view) { u -> GLES20.glUniform1f(u("g"), grain); GLES20.glUniform1f(u("k"), if (filled) STRONG * ((light - 100) / 700f).coerceIn(0.25f, 1f) else 0f); GLES20.glUniformMatrix3fv(u("d"), 1, false, across(level.drift), 0)
      GLES20.glUniform2f(u("b"), level.short / before, level.long / before); GLES20.glUniform1i(u("z"), 1); GLES20.glActiveTexture(GLES20.GL_TEXTURE1); GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, piles[turnOf]) }
    GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, 0); turnOf = next; filled = true; before = level.focal
  }
  /** Menggambar gambar kamera yang sudah diluruskan. */
  private fun aimed(p: Int, a: FloatArray, more: ((String) -> Int) -> Unit = {}) {
    GLES20.glUseProgram(p)
    fun u(n: String) = GLES20.glGetUniformLocation(p, n)
    GLES20.glUniformMatrix3fv(u("m"), 1, false, across(level.m), 0); GLES20.glUniformMatrix4fv(u("t"), 1, false, turned, 0)
    GLES20.glUniform4f(u("a"), a[0], a[1], a[2], a[3]); GLES20.glUniform2f(u("r"), low.toFloat(), high.toFloat()); GLES20.glUniform1f(u("f"), level.focal); GLES20.glUniform1i(u("s"), 0)
    more(::u); GLES20.glActiveTexture(GLES20.GL_TEXTURE0); GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, texture); draw(p)
  }

  /** Berhenti menggambar sekarang juga. Tempat gambar kameranya dilepas sebentar lagi, setelah kameranya benar-benar selesai. */
  fun close(delay: Long) {
    sensors.unregisterListener(this); feeling.quitSafely()
    runCatching { sync { closed = true; drop(tape); drop(eye); tape = null; eye = null } }
    gl.postDelayed({ if (::surface.isInitialized) { surface.release(); source.release() }
      if (display != EGL14.EGL_NO_DISPLAY) { for (p in intArrayOf(program, stack, crisp)) if (p != 0) GLES20.glDeleteProgram(p); GLES20.glDeleteFramebuffers(2, frames, 0); GLES20.glDeleteTextures(2, piles, 0); EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT); if (none != EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(display, none); if (context != EGL14.EGL_NO_CONTEXT) EGL14.eglDestroyContext(display, context); EGL14.eglReleaseThread() }
      gl.looper.quitSafely() }, delay)
  }

  override fun onSensorChanged(e: SensorEvent) { val v = e.values; val s = if (v.size > 3) v[3] else sqrt((1 - v[0] * v[0] - v[1] * v[1] - v[2] * v[2]).coerceAtLeast(0f)); level.feel(e.timestamp, v[0], v[1], v[2], s) }
  override fun onAccuracyChanged(s: Sensor?, a: Int) = Unit
}
