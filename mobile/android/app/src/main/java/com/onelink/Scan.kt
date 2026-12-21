package com.onelink

import android.app.Activity
import android.content.Intent
import android.net.Uri
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Scan dokumen ke PDF dengan pemindai dokumen ML Kit (bagian dari Layanan Google Play):
 * mendeteksi tepi kertas, memotong dan meluruskan otomatis, bisa beberapa halaman, lalu menghasilkan PDF.
 * App tidak butuh izin kamera untuk ini; kamera dibuka oleh Layanan Google Play.
 * PDF-nya lalu dikirim ke laptop seperti file biasa (Unduhan/oneLink).
 */
object Scan {
  const val REQ = 4730

  fun start(activity: Activity, onError: (String) -> Unit) {
    val options = GmsDocumentScannerOptions.Builder()
      .setGalleryImportAllowed(true)
      .setPageLimit(30)
      .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_PDF)
      .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
      .build()
    GmsDocumentScanning.getClient(options).getStartScanIntent(activity)
      .addOnSuccessListener { sender ->
        runCatching { activity.startIntentSenderForResult(sender, REQ, null, 0, 0, 0) }
          .onFailure { onError("Pemindai dokumen tidak bisa dibuka.") }
      }
      .addOnFailureListener { onError("Pemindai dokumen butuh Layanan Google Play yang terbaru.") }
  }

  /** PDF hasil scan: (uri, jumlah halaman), atau null jika batal. */
  fun result(resultCode: Int, data: Intent?): Pair<Uri, Int>? {
    if (resultCode != Activity.RESULT_OK) return null
    val pdf = GmsDocumentScanningResult.fromActivityResultIntent(data)?.pdf ?: return null
    return pdf.uri to pdf.pageCount
  }

  fun fileName(at: Long = System.currentTimeMillis()): String =
    "Scan ${SimpleDateFormat("yyyy-MM-dd HH.mm.ss", Locale.ROOT).format(Date(at))}.pdf"
}
