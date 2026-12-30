package com.onelink.wear

// Dibuat oleh desktop/scripts/wear-look.mjs dari shared/theme.js dan shared/icons.js, jangan diubah dengan tangan.
object Look {
  const val CARD = 0xFF292A2E.toInt()
  const val TEXT = 0xFFECECEE.toInt()
  const val MUTED = 0xFFA0A2A8.toInt()
  const val ACCENT = 0xFF3B73D1.toInt()
  const val LINK = 0xFF8AB0F0.toInt()
  const val WASH = 0xFF2D3C56.toInt()
  const val OBJECT = 0xFFA9ACB4.toInt()
  const val GOOD = 0xFF5CC2B6.toInt()
  const val BAD = 0xFFF08A82.toInt()
  const val CAUTION = 0xFFE5B567.toInt()

  val ICONS = mapOf(
    "back" to "M15 6l-6 6l6 6",
    "bell" to "M6 16v-5.5a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 21h4",
    "camera" to "M4 7.5h3.5l1.5-2.5h6l1.5 2.5h3.5a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-16a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1zM12 10a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z",
    "check" to "M5 12.5l4.5 4.5l9.5-9.5",
    "clock" to "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17zM12 7.5v4.8l3.2 1.9",
    "close" to "M6.5 6.5l11 11M17.5 6.5l-11 11",
    "flip" to "M5 9.5a7.5 7.5 0 0 1 13.2-2.2M18.8 3.8v3.8h-3.8M19 14.5a7.5 7.5 0 0 1-13.2 2.2M5.2 20.2v-3.8h3.8",
    "lock" to "M6.5 11h11a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5h-11a1.5 1.5 0 0 1-1.5-1.5v-6a1.5 1.5 0 0 1 1.5-1.5zM8 11v-3a4 4 0 0 1 8 0v3",
    "minus" to "M6 12h12",
    "monitor" to "M4.5 4h15a1.5 1.5 0 0 1 1.5 1.5v9.5a1.5 1.5 0 0 1-1.5 1.5h-15a1.5 1.5 0 0 1-1.5-1.5v-9.5a1.5 1.5 0 0 1 1.5-1.5zM9 20h6M12 16.5v3.5",
    "moon" to "M20 14.5a8.5 8.5 0 1 1-10.5-10.5a7 7 0 0 0 10.5 10.5z",
    "next" to "M9 6l6 6l-6 6",
    "pause" to "M8.5 5.5v13M15.5 5.5v13",
    "phone" to "M8.5 3h7a1.8 1.8 0 0 1 1.8 1.8v14.4a1.8 1.8 0 0 1-1.8 1.8h-7a1.8 1.8 0 0 1-1.8-1.8v-14.4a1.8 1.8 0 0 1 1.8-1.8zM11 18h2",
    "play" to "M8.5 5.5l10 6.5l-10 6.5z",
    "plus" to "M12 6v12M6 12h12",
    "previous" to "M18 6.5v11l-8.5-5.5zM6 6.5v11",
    "settings" to "M4 7h8.8M17.2 7h2.8M4 17h2.8M11.2 17h8.8M15 4.8a2.2 2.2 0 1 0 0 4.4a2.2 2.2 0 1 0 0-4.4zM9 14.8a2.2 2.2 0 1 0 0 4.4a2.2 2.2 0 1 0 0-4.4z",
    "skip" to "M6 6.5v11l8.5-5.5zM18 6.5v11",
    "spark" to "M11 4c.7 4.6 2.4 6.3 7 7c-4.6.7-6.3 2.4-7 7c-.7-4.6-2.4-6.3-7-7c4.6-.7 6.3-2.4 7-7zM18.5 16c.3 1.7.8 2.2 2.5 2.5c-1.7.3-2.2.8-2.5 2.5c-.3-1.7-.8-2.2-2.5-2.5c1.7-.3 2.2-.8 2.5-2.5z",
    "unlock" to "M6.5 11h11a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5h-11a1.5 1.5 0 0 1-1.5-1.5v-6a1.5 1.5 0 0 1 1.5-1.5zM8 11v-3a4 4 0 0 1 7.6-1.7",
    "volume" to "M11 5l-4.5 3.5h-3.5v7h3.5l4.5 3.5zM15.5 9a4.2 4.2 0 0 1 0 6M18.3 6a8.5 8.5 0 0 1 0 12",
  )
}
