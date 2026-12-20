package com.onelink

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.telecom.TelecomManager

/** Angkat panggilan dari laptop. Butuh izin Angkat panggilan (ANSWER_PHONE_CALLS) yang diminta di app. */
object Calls {
  fun canAnswer(context: Context) =
    context.checkSelfPermission(Manifest.permission.ANSWER_PHONE_CALLS) == PackageManager.PERMISSION_GRANTED

  /** "ok", "noperm" (izin belum ada) atau "failed". */
  @Suppress("MissingPermission")
  fun answer(context: Context): String {
    if (!canAnswer(context)) return "noperm"
    return runCatching {
      context.getSystemService(TelecomManager::class.java).acceptRingingCall()
      "ok"
    }.getOrDefault("failed")
  }
}
