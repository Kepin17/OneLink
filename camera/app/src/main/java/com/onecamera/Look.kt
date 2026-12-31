package com.onecamera

// Dibuat oleh camera/alat/rupa.mjs dari shared/theme.js dan shared/icons.js, jangan diubah dengan tangan.
class Palette(val window: Int, val card: Int, val text: Int, val muted: Int, val line: Int, val tile: Int, val accent: Int, val link: Int, val wash: Int, val outline: Int, val good: Int, val bad: Int)

object Look {
  val LIGHT = Palette(0xFFEEF0F4.toInt(), 0xFFFFFFFF.toInt(), 0xFF1D1E20.toInt(), 0xFF5F6166.toInt(), 0x16000000, 0x0E000000, 0xFF2468D6.toInt(), 0xFF1F5DC2.toInt(), 0xFFE4ECFA.toInt(), 0xFF5F646E.toInt(), 0xFF0F766E.toInt(), 0xFFB3372D.toInt())
  val DARK = Palette(0xFF1B1C1F.toInt(), 0xFF292A2E.toInt(), 0xFFECECEE.toInt(), 0xFFA0A2A8.toInt(), 0x16FFFFFF, 0x13FFFFFF, 0xFF3B73D1.toInt(), 0xFF8AB0F0.toInt(), 0xFF2D3C56.toInt(), 0xFFA9ACB4.toInt(), 0xFF5CC2B6.toInt(), 0xFFF08A82.toInt())

  val ICONS = mapOf(
    "archive" to "M4.5 4.5h15a1 1 0 0 1 1 1v3h-17v-3a1 1 0 0 1 1-1zM5 8.5v10a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5v-10M10 12.5h4",
    "back" to "M15 6l-6 6l6 6",
    "bolt" to "M13 3l-7.5 10.5h5.5l-1 7.5l7.5-10.5h-5.5z",
    "boltoff" to "M10.2 6.9l2.8-3.9l-1 7.5h5.5l-2.7 3.8M13.2 16.5l-3.2 4.5l1-7.5h-5.5l2.6-3.6M4 4l16 16",
    "camera" to "M4 7.5h3.5l1.5-2.5h6l1.5 2.5h3.5a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-16a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1zM12 10a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z",
    "check" to "M5 12.5l4.5 4.5l9.5-9.5",
    "clock" to "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17zM12 7.5v4.8l3.2 1.9",
    "close" to "M6.5 6.5l11 11M17.5 6.5l-11 11",
    "compare" to "M12 3.5v17M9 6h-3.5a1.5 1.5 0 0 0-1.5 1.5v9a1.5 1.5 0 0 0 1.5 1.5h3.5M15 6h3.5a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-3.5",
    "dial" to "M4 16.5a8.5 8.5 0 1 1 16 0M12 14.5l3.5-5M4.5 19.5h15",
    "flip" to "M5 9.5a7.5 7.5 0 0 1 13.2-2.2M18.8 3.8v3.8h-3.8M19 14.5a7.5 7.5 0 0 1-13.2 2.2M5.2 20.2v-3.8h3.8",
    "grid" to "M5.5 4h13a1.5 1.5 0 0 1 1.5 1.5v13a1.5 1.5 0 0 1-1.5 1.5h-13a1.5 1.5 0 0 1-1.5-1.5v-13a1.5 1.5 0 0 1 1.5-1.5zM9.3 4v16M14.7 4v16M4 9.3h16M4 14.7h16",
    "hand" to "M12 3v3M12 18v3M3 12h3M18 12h3M12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z",
    "hash" to "M9.5 4l-2 16M16.5 4l-2 16M4.5 9h15.5M4 15h15.5",
    "info" to "M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16zM12 11.5v4.5M12 8v0.01",
    "lens" to "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17zM12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z",
    "lock" to "M6.5 11h11a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5h-11a1.5 1.5 0 0 1-1.5-1.5v-6a1.5 1.5 0 0 1 1.5-1.5zM8 11v-3a4 4 0 0 1 8 0v3",
    "mic" to "M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0v-5a3 3 0 0 1 3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5v3.5",
    "moon" to "M20 14.5a8.5 8.5 0 1 1-10.5-10.5a7 7 0 0 0 10.5 10.5z",
    "more" to "M6 11.3a.7.7 0 1 0 0 1.4a.7.7 0 1 0 0-1.4zM12 11.3a.7.7 0 1 0 0 1.4a.7.7 0 1 0 0-1.4zM18 11.3a.7.7 0 1 0 0 1.4a.7.7 0 1 0 0-1.4z",
    "next" to "M9 6l6 6l-6 6",
    "palm" to "M8 13v-6.5a1.4 1.4 0 0 1 2.8 0v4.5M10.8 10.8v-6.3a1.4 1.4 0 0 1 2.8 0v6.3M13.6 11v-5a1.4 1.4 0 0 1 2.8 0v8.5a6.2 6.2 0 0 1-6.2 6.2c-2.6 0-4-1.2-5.3-3.4l-2-3.4a1.4 1.4 0 0 1 2.4-1.4l2.5 2.8",
    "pause" to "M8.5 5.5v13M15.5 5.5v13",
    "phone" to "M8.5 3h7a1.8 1.8 0 0 1 1.8 1.8v14.4a1.8 1.8 0 0 1-1.8 1.8h-7a1.8 1.8 0 0 1-1.8-1.8v-14.4a1.8 1.8 0 0 1 1.8-1.8zM11 18h2",
    "pin" to "M12 21c-4-4.6-6.5-7.6-6.5-11a6.5 6.5 0 0 1 13 0c0 3.4-2.5 6.4-6.5 11zM12 7.7a2.3 2.3 0 1 0 0 4.6a2.3 2.3 0 1 0 0-4.6z",
    "play" to "M8.5 5.5l10 6.5l-10 6.5z",
    "share" to "M18 3.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5zM6 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5zM18 15.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5zM8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6",
    "shield" to "M12 3l7.5 3v5.5c0 4.6-3 7.9-7.5 9.5c-4.5-1.6-7.5-4.9-7.5-9.5v-5.5z",
    "stack" to "M9 8.5h9a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5h-9a1.5 1.5 0 0 1-1.5-1.5v-8.5a1.5 1.5 0 0 1 1.5-1.5zM4.5 15v-9a1.8 1.8 0 0 1 1.8-1.8h9.2",
    "sun" to "M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6l1.4 1.4M5 19l1.4-1.4M17.6 6.4l1.4-1.4",
    "trail" to "M3.5 17c4.5-1 6-9 10.5-10M6.5 20.5c4.5-1 6.5-9 11-10M18.5 3.5v4M16.5 5.5h4",
    "trash" to "M5 7h14M10 7v-2.5h4v2.5M7 7l.8 12a1.5 1.5 0 0 0 1.5 1.5h5.4a1.5 1.5 0 0 0 1.5-1.5l.8-12M10.5 11v5.5M13.5 11v5.5",
    "type" to "M5 7.5v-2.5h14v2.5M12 5v14M9 19h6",
    "upright" to "M9 7h6a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zM12 15.5v-5M10.3 12l1.7-1.7l1.7 1.7M4 9a9 9 0 0 1 5-5M20 15a9 9 0 0 1-5 5",
    "user" to "M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM4.5 20.5a7.5 7.5 0 0 1 15 0",
    "video" to "M5 6h9a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-9a1.5 1.5 0 0 1-1.5-1.5v-9a1.5 1.5 0 0 1 1.5-1.5zM15.5 10.8l5-3v8.4l-5-3",
  )
}
