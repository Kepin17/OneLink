package com.onelink.watch

/** Alamat pesan di Data Layer. */
object Path {
  const val PAIR = "/onelink/pair"
  const val SEALED = "/onelink/x"
  /** Gambar kecil bidikan kamera: nomor 8 bita, lalu JPEG. */
  const val FRAME = "/onelink/gambar"
  const val FRAME_MAX = 90_000 // Data Layer menolak pesan di atas 100 KB
  const val WATCH_TO_PHONE = "jam>hp"
  const val PHONE_TO_WATCH = "hp>jam"
  const val CAN_PHONE = "onelink_phone"
  const val CAN_WATCH = "onelink_watch"
  const val PAIR_MS = 90_000L
}

/** Bentuk gambar jam, dari yang dilaporkan jam tentang dirinya sendiri. Gambarnya umum, buatan sendiri. */
object WatchShape {
  private val RUGGED = Regex("ultra|sm-l705|rugged|t-?rex", RegexOption.IGNORE_CASE)

  /** stems: tombol yang bisa dibaca app. crown: ada pemutar. */
  fun of(round: Boolean, name: String, model: String, maker: String, stems: Int, crown: Boolean): String = when {
    !round -> "kotak"
    RUGGED.containsMatchIn("$name $model") -> "tangguh"
    // Pemutar di jam Samsung adalah tepi layarnya, bukan crown
    maker.equals("samsung", ignoreCase = true) -> "dua"
    crown && stems > 0 -> "tiga"
    crown -> "crown"
    else -> "dua"
  }
}

/** HP tertinggal: kapan jam perlu bergetar. Tanpa lokasi, hanya dari kabar terakhir HP. */
object Away {
  /** Kabar terakhir HP yang masih dianggap berlaku. HP mengirimnya tiap sekitar 15 menit dan saat charger berubah. */
  const val NEWS_MS = 40 * 60_000L
  /** Sambungan yang sempat putus sebentar tidak dihitung. */
  const val WAIT_MS = 25_000L

  class Last(val at: Long, val charging: Boolean, val laptop: Boolean)

  /** null: getarkan. Selain itu alasan untuk diam. */
  fun quiet(on: Boolean, now: Long, until: Long, nearLaptop: Boolean, last: Last?): String? {
    val fresh = last != null && now - last.at in 0..NEWS_MS
    return when {
      !on -> "mati"
      now < until -> "didiamkan"
      fresh && last.charging -> "dicas"
      fresh && nearLaptop && last.laptop -> "dekat laptop"
      else -> null
    }
  }

  /** Awal hari berikutnya menurut selisih zona waktu, untuk Sampai besok (jam 6 pagi). */
  fun tomorrow(now: Long, offsetMs: Int): Long {
    val day = 86_400_000L
    val local = now + offsetMs
    val six = Math.floorDiv(local, day) * day + 6 * 3_600_000L
    return (if (local < six) six else six + day) - offsetMs
  }
}

/** Baterai untuk watch face. Angka laptop yang sudah lama disembunyikan, bukan ditampilkan seolah baru. */
object Battery {
  const val LAPTOP_MS = 45 * 60_000L
  const val PHONE_MS = 45 * 60_000L

  class Level(val percent: Int, val at: Long)

  fun valid(b: Level?, now: Long, life: Long) = b != null && b.percent in 0..100 && now - b.at in -60_000L until life
}

/**
 * Permintaan Agent yang masih terbuka, dicocokkan dengan ID-nya. Dijawab di perangkat mana pun, permintaan hilang dari sini,
 * dan ketukan yang terlambat pada permintaan lama tidak pernah mengenai permintaan yang lebih baru.
 */
class AgentBox {
  class Ask(val id: String, val chat: String, val title: String, val what: String, val text: String, val easy: Boolean, val at: Long)
  class Gone(val ask: Ask, val by: String)

  private val open = LinkedHashMap<String, Ask>()
  private val answering = HashMap<String, String>()

  @Synchronized fun all(): List<Ask> = open.values.toList()
  @Synchronized fun find(id: String): Ask? = open[id]

  /** true jika baru. Permintaan yang sama dikirim ulang tidak menggetarkan jam lagi. */
  @Synchronized fun add(ask: Ask): Boolean {
    val new = ask.id !in open
    open[ask.id] = ask
    while (open.size > MAX) open.keys.first().let { open.remove(it); answering.remove(it) }
    return new
  }

  /** Mulai menjawab dari perangkat ini. false jika permintaannya sudah tidak ada atau sedang dijawab. */
  @Synchronized fun begin(id: String, device: String): Boolean {
    if (id !in open || id in answering) return false
    answering[id] = device
    return true
  }

  /** Jawaban gagal sampai ke laptop: permintaan tetap terbuka dan boleh dicoba lagi. */
  @Synchronized fun failed(id: String) { answering.remove(id) }

  /** Sudah dijawab. by: perangkat yang menjawab, atau null jika hanya laptop yang memberi kabar. */
  @Synchronized fun close(id: String, by: String? = null): Gone? {
    val from = answering.remove(id) ?: by ?: "laptop"
    return open.remove(id)?.let { Gone(it, from) }
  }

  /** Samakan dengan daftar dari HP setelah sempat terputus. Hasil: yang ternyata sudah dijawab. */
  @Synchronized fun sync(now: List<Ask>): List<Ask> {
    val keep = now.map { it.id }.toSet()
    val gone = open.values.filter { it.id !in keep }
    gone.forEach { open.remove(it.id); answering.remove(it.id) }
    now.forEach { open[it.id] = it }
    return gone
  }

  companion object { const val MAX = 20 }
}
