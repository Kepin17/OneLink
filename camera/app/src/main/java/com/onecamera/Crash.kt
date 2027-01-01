package com.onecamera

import android.app.Activity
import android.app.Application
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Process
import android.util.Log
import android.view.WindowInsets
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.system.exitProcess

/** Mencatat error yang menghentikan app. Catatannya tetap di HP, dan hanya keluar jika pengguna menyalinnya. */
class App : Application() {
  override fun onCreate() { super.onCreate(); if (getProcessName() == packageName) Crash.watch(this) }
}

object Crash {
  private fun file(c: Context) = File(c.filesDir, "error.txt")

  fun watch(c: Context) {
    Thread.setDefaultUncaughtExceptionHandler { thread, e ->
      Log.e("OneCamera", "Berhenti di thread ${thread.name}", e)
      runCatching {
        val text = "Olyzano Cam ${version(c)}, ${Build.MODEL}, Android ${Build.VERSION.RELEASE}\n${SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(Date())}, thread ${thread.name}\n${Log.getStackTraceString(e)}".take(8000)
        file(c).writeText(text)
        c.startActivity(Intent(c, CrashActivity::class.java).putExtra("text", text).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK))
      }
      Process.killProcess(Process.myPid()); exitProcess(10)
    }
  }
  private val notes = ArrayDeque<String>()
  /** Kejadian kamera sejak app dibuka, untuk laporan. */
  fun note(what: String, e: Throwable? = null) = synchronized(notes) {
    Log.i("OneCamera", what, e)
    notes.addLast(SimpleDateFormat("HH:mm:ss.SSS", Locale.US).format(Date()) + " " + what + if (e == null) "" else "\n" + Log.getStackTraceString(e).take(1500)); while (notes.size > 40) notes.removeFirst()
  }
  fun head(c: Context) = "Olyzano Cam ${version(c)}, ${Build.MANUFACTURER} ${Build.MODEL}, Android ${Build.VERSION.RELEASE}\n"
  fun story() = synchronized(notes) { "\nKejadian\n" + notes.joinToString("\n") }
  private fun version(c: Context) = runCatching { c.packageManager.getPackageInfo(c.packageName, 0).versionName }.getOrNull()

  /** Error terakhir, untuk disalin bersama laporan kamera. Kosong jika belum pernah berhenti. */
  fun last(c: Context) = runCatching { "\nError terakhir\n" + file(c).readText() }.getOrDefault("")
}

/** Sengaja memakai tombol dan teks bawaan Android, bukan Pen: layar ini harus tetap tampil saat gambar layar utama yang rusak. */
class CrashActivity : Activity() {
  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    val text = intent.getStringExtra("text") ?: ""; val edge = (20 * resources.displayMetrics.density).toInt()
    title = "Olyzano Cam berhenti"
    val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(edge, edge, edge, edge) }
    box.addView(TextView(this).apply { textSize = 17f; this.text = "Olyzano Cam berhenti karena error. Salin laporannya, lalu kirim supaya bisa diperbaiki." })
    box.addView(Button(this).apply { this.text = "Salin laporan"; setOnClickListener { this@CrashActivity.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("Error Olyzano Cam", text)); this.text = "Laporan disalin" } })
    box.addView(Button(this).apply { this.text = "Buka Olyzano Cam lagi"; setOnClickListener { startActivity(Intent(this@CrashActivity, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); finish() } })
    box.addView(TextView(this).apply { textSize = 12f; setTextIsSelectable(true); this.text = text })
    val scroll = ScrollView(this).apply { addView(box); clipToPadding = false }
    scroll.setOnApplyWindowInsetsListener { v, i -> val bars = i.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout()); v.setPadding(0, bars.top, 0, bars.bottom); i }
    setContentView(scroll)
  }
}
