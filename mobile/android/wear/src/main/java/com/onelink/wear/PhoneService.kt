package com.onelink.wear

import com.google.android.gms.wearable.CapabilityInfo
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.WearableListenerService
import com.onelink.watch.Path

/** Dibangunkan sistem saat HP mengirim pesan, atau saat HP datang dan hilang. Jam tidak memeriksa sendiri terus menerus, jadi hemat baterai. */
class PhoneService : WearableListenerService() {
  override fun onMessageReceived(event: MessageEvent) = Phone.receive(this, event.sourceNodeId, event.path, event.data)

  override fun onCapabilityChanged(info: CapabilityInfo) {
    if (info.name == Path.CAN_PHONE) Phone.nearby(this, info.nodes.any { it.isNearby })
  }
}
