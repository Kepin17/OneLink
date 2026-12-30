package com.onelink.wear

import android.app.Application

/** Proses jam baru dinyalakan: tanyakan keadaan terbaru ke HP, termasuk permintaan Agent yang sudah dijawab di tempat lain. */
class WatchApp : Application() {
  override fun onCreate() { super.onCreate(); Phone.hello(this) }
}
