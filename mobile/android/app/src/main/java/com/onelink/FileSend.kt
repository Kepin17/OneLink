package com.onelink

import android.content.Context
import android.net.Uri

/** Kirim beberapa file ke laptop berurutan dan rangkum hasilnya dalam satu kalimat. */
object FileSend {
  fun all(context: Context, uris: List<Uri>): String {
    var sent = 0
    var last = DesktopLink.Result.SENT
    for (uri in uris) {
      last = DesktopLink.upload(context, uri)
      if (last == DesktopLink.Result.SENT) sent++ else if (last != DesktopLink.Result.REJECTED) break
    }
    return when {
      sent == uris.size -> if (sent == 1) "Terkirim ke laptop, ada di Unduhan/oneLink" else "$sent file terkirim ke laptop, ada di Unduhan/oneLink"
      last == DesktopLink.Result.NOT_PAIRED -> "HP belum dicocokkan dengan Olyzano Link di laptop"
      last == DesktopLink.Result.UNREACHABLE -> "Laptop tidak terjangkau. Pastikan Olyzano Link terbuka dan HP tersambung."
      sent > 0 -> "$sent dari ${uris.size} file terkirim. Sisanya ditolak laptop."
      else -> "Laptop menolak. Cocokkan ulang HP di Olyzano Link."
    }
  }
}
