package com.onecamera

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

/** Tombol di panel atas HP: sekali ketuk, kameranya terbuka dari app mana pun. */
class CameraTile : TileService() {
  companion object { fun icon(c: Context): Icon = Icon.createWithResource(c, c.resources.getIdentifier("ic_launcher_mono", "drawable", c.packageName)) }
  override fun onStartListening() { qsTile?.run { state = Tile.STATE_INACTIVE; updateTile() } }
  override fun onClick() = if (isLocked) unlockAndRun(::go) else go()
  private fun go() {
    val i = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(PendingIntent.getActivity(this, 0, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    else @Suppress("DEPRECATION", "StartActivityAndCollapseDeprecated") startActivityAndCollapse(i)
  }
}
