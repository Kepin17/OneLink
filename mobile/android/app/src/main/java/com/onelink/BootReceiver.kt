package com.onelink

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Mode Tanpa debug: sambungkan lagi ke laptop setelah HP dinyalakan ulang. */
class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == Intent.ACTION_BOOT_COMPLETED) LanService.ensure(context)
  }
}
