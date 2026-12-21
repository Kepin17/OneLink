package com.onelink

import android.content.Context
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/**
 * HP sebagai touchpad dan keyboard laptop. Antarmuka mengirim kejadian dalam JSON (gerak, klik, gulir, tombol, teks);
 * satu thread meneruskannya lewat aliran "input" yang tetap terbuka, supaya penunjuk bergerak tanpa jeda per permintaan.
 * Laptop harus mengizinkannya dulu (Pintasan, Touchpad dari HP).
 */
object InputLink {
  private var stream: LinkStream? = null
  private val queue = LinkedBlockingQueue<String>()
  @Volatile var error: String? = null
    private set

  val active: Boolean get() = stream?.closed == false

  /** Buka aliran. Hasil: null jika siap, selain itu alasan untuk ditampilkan. Panggil dari thread latar. */
  @Synchronized
  fun start(context: Context): String? {
    if (active) return null
    error = null
    LinkStream.check(context, "input")?.let { return it }
    val s = LinkStream.open(context, "input") ?: return "Laptop tidak terjangkau. Pastikan oneLink terbuka."
    stream = s
    queue.clear()
    Thread({ pump(s) }, "oneLink-input").start()
    return null
  }

  /** Satu paket kejadian (larik JSON). Dibuang jika antrean menumpuk, supaya gerakan lama tidak menyusul belakangan. */
  fun send(json: String) {
    if (!active || json.length > 16_000) return
    if (queue.size > 60) queue.clear()
    queue.offer(json)
  }

  @Synchronized
  fun stop() {
    stream?.close()
    stream = null
    queue.offer("[]") // bangunkan thread supaya selesai
  }

  private fun pump(s: LinkStream) {
    try {
      while (!s.closed) {
        // Larik kosong tiap 15 detik menjaga sambungan tetap hidup saat jari diam
        val item = queue.poll(15, TimeUnit.SECONDS) ?: "[]"
        if (s.closed) break
        s.write(item.toByteArray())
      }
    } catch (_: Exception) {
      if (!s.closed) error = "Sambungan ke laptop putus."
    } finally {
      s.close()
      synchronized(this) { if (stream === s) stream = null }
    }
  }
}
