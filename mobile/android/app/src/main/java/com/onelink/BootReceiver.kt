package com.onelink

import android.bluetooth.BluetoothDevice
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Mode Tanpa debug: sambungkan lagi ke laptop setelah HP dinyalakan ulang. */
class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == Intent.ACTION_BOOT_COMPLETED) LanService.ensure(context)
  }
}

/**
 * Mode Tanpa debug: bangunkan LanService saat laptop tersambung lewat Bluetooth, misalnya setelah Android mematikannya.
 * Siaran ini termasuk yang boleh memulai layanan latar depan dari latar belakang, asal izin Perangkat terdekat diberikan.
 */
class LaptopNearReceiver : BroadcastReceiver() {
  @Suppress("DEPRECATION")
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != BluetoothDevice.ACTION_ACL_CONNECTED) return
    val device = intent.getParcelableExtra<BluetoothDevice>(BluetoothDevice.EXTRA_DEVICE) ?: return
    if (BtLink.laptopNear(context, device)) LanService.ensure(context)
  }
}
