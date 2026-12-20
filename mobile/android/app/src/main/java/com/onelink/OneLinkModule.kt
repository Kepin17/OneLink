package com.onelink

import android.content.Intent
import android.provider.Settings
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager

/** Jembatan antara antarmuka React Native dan Android. */
class OneLinkModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "OneLink"

  @ReactMethod
  fun getState(promise: Promise) {
    val store = Store(context)
    val listeners = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners") ?: ""
    promise.resolve(Arguments.createMap().apply {
      putString("code", store.pendingCode)
      putBoolean("paired", store.token != null)
      putBoolean("notifications", listeners.contains("${context.packageName}/"))
    })
  }

  @ReactMethod fun answer(match: Boolean) = Store(context).answer(match)

  @ReactMethod fun forget() = Store(context).clear(all = true)

  @ReactMethod
  fun openSettings(kind: String) {
    val action = if (kind == "notifications") Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS
    else Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS
    val fallback = Intent(Settings.ACTION_SETTINGS)
    val intent = Intent(action)
    for (i in listOf(intent, fallback)) {
      if (runCatching { context.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess) return
    }
  }
}

class OneLinkPackage : ReactPackage {
  @Deprecated("Deprecated in Java")
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(OneLinkModule(context))
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
