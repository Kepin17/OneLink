package com.onelink

import android.content.Intent
import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (savedInstanceState == null && (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) open = intent.getStringExtra("open")
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    open = intent.getStringExtra("open")
  }

  companion object {
    /** Layar yang diminta tombol Setelan Cepat ("touchpad") atau notifikasi ("links", "agent:ID obrolan"). Dibaca sekali oleh getState. */
    @Volatile var open: String? = null
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "OneLink"

  /**
   * Returns the instance of the [ReactActivityDelegate].
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName)
}
