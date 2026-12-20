package com.onelink

import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.graphics.Bitmap
import android.graphics.Canvas
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream

/**
 * Daftar app yang bisa dibuka (punya ikon di peluncur) untuk desktop, beserta ikonnya.
 * Visibilitas app diatur lewat <queries> di manifest, tanpa izin QUERY_ALL_PACKAGES.
 */
object Apps {
  private const val ICON_PX = 72

  private fun launcherIntent() = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)

  /** JSON: [{pkg, label, system, version}] */
  fun list(context: Context): String {
    val pm = context.packageManager
    val out = JSONArray()
    val seen = HashSet<String>()
    for (info in pm.queryIntentActivities(launcherIntent(), 0)) {
      val app = info.activityInfo?.applicationInfo ?: continue
      if (!seen.add(app.packageName)) continue
      val version = runCatching { pm.getPackageInfo(app.packageName, 0).versionName }.getOrNull() ?: ""
      out.put(JSONObject()
        .put("pkg", app.packageName)
        .put("label", info.loadLabel(pm).toString())
        .put("system", (app.flags and ApplicationInfo.FLAG_SYSTEM) != 0 && (app.flags and ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) == 0)
        .put("version", version))
    }
    return out.toString()
  }

  /** Ikon app sebagai PNG base64, atau null jika app tidak ada. */
  fun icon(context: Context, pkg: String): String? {
    val drawable = runCatching { context.packageManager.getApplicationIcon(pkg) }.getOrNull() ?: return null
    val bitmap = Bitmap.createBitmap(ICON_PX, ICON_PX, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    drawable.setBounds(0, 0, ICON_PX, ICON_PX)
    drawable.draw(canvas)
    val bytes = ByteArrayOutputStream().use { stream ->
      bitmap.compress(Bitmap.CompressFormat.PNG, 100, stream)
      stream.toByteArray()
    }
    bitmap.recycle()
    return Base64.encodeToString(bytes, Base64.NO_WRAP)
  }

}
