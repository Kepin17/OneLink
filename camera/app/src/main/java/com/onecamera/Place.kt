package com.onecamera

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Geocoder
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.CancellationSignal
import android.os.SystemClock
import java.util.Locale
import kotlin.math.abs

/** Nama tempat untuk cap foto. Hanya dipakai jika capnya dinyalakan, dan hanya selama kameranya terbuka. */
class Place(private val context: Context, private val changed: (String?) -> Unit) {
  @Volatile var said: String? = null; private set
  private var stop: CancellationSignal? = null; private var last: Location? = null; private var named = 0L
  fun allowed() = listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION).any { context.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }

  @SuppressLint("MissingPermission")
  fun look() {
    if (!allowed() || stop != null || said != null && SystemClock.elapsedRealtime() - named < 60_000) return
    val m = context.getSystemService(LocationManager::class.java) ?: return
    runCatching {
      val on = m.getProviders(true); val from = listOf("fused", LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER).filter { it in on }; if (from.isEmpty()) return
      from.mapNotNull { runCatching { m.getLastKnownLocation(it) }.getOrNull() }.filter { System.currentTimeMillis() - it.time < 300_000 }.maxByOrNull { it.time }?.let(::got)
      val c = CancellationSignal(); stop = c
      m.getCurrentLocation(from.first(), c, context.mainExecutor) { l -> if (stop === c) stop = null; if (l != null) got(l) }
    }.onFailure { stop = null; Crash.note("lokasi tidak terbaca", it) }
  }
  fun quit() { stop?.cancel(); stop = null }

  private fun got(l: Location) {
    val same = last?.let { it.distanceTo(l) < 80 } == true; last = l; named = SystemClock.elapsedRealtime(); if (same && said != null) return
    set(points(l)) // sampai namanya ketemu, atau jika HP tidak sedang online
    if (!Geocoder.isPresent()) return
    val g = Geocoder(context, Locale("id", "ID"))
    if (Build.VERSION.SDK_INT >= 33) runCatching { g.getFromLocation(l.latitude, l.longitude, 1, Geocoder.GeocodeListener { a -> a.firstOrNull()?.let(::name)?.let { n -> context.mainExecutor.execute { set(n) } } }) }
    else Thread { @Suppress("DEPRECATION") runCatching { g.getFromLocation(l.latitude, l.longitude, 1) }.getOrNull()?.firstOrNull()?.let(::name)?.let { n -> context.mainExecutor.execute { set(n) } } }.start()
  }
  private fun set(s: String) { said = s; changed(s) }
  private fun name(a: android.location.Address) = listOfNotNull(a.subLocality ?: a.thoroughfare, a.locality ?: a.subAdminArea, a.adminArea).distinct().take(3).joinToString(", ").ifEmpty { null }
  private fun points(l: Location) = String.format(Locale.US, "%.4f° %s, %.4f° %s", abs(l.latitude), if (l.latitude < 0) "LS" else "LU", abs(l.longitude), if (l.longitude < 0) "BB" else "BT").replace('.', ',').replace(", ", "  ")
}
