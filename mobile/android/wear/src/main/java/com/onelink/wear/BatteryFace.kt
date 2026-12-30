package com.onelink.wear

import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.graphics.drawable.Icon
import androidx.wear.watchface.complications.data.ComplicationData
import androidx.wear.watchface.complications.data.ComplicationType
import androidx.wear.watchface.complications.data.MonochromaticImage
import androidx.wear.watchface.complications.data.NoDataComplicationData
import androidx.wear.watchface.complications.data.PlainComplicationText
import androidx.wear.watchface.complications.data.RangedValueComplicationData
import androidx.wear.watchface.complications.datasource.ComplicationDataSourceService
import androidx.wear.watchface.complications.datasource.ComplicationDataSourceUpdateRequester
import androidx.wear.watchface.complications.datasource.ComplicationDataTimeline
import androidx.wear.watchface.complications.datasource.ComplicationRequest
import androidx.wear.watchface.complications.datasource.TimeInterval
import androidx.wear.watchface.complications.datasource.TimelineEntry
import com.onelink.watch.Battery
import com.onelink.watch.Words.tr
import java.time.Instant

/**
 * Baterai laptop dan HP untuk watch face OneDesk (dan watch face lain). Sistem memintanya tiap 15 menit.
 * Angka yang lebih lama dari 45 menit hilang sendiri, jadi watch face tidak pernah menampilkan angka lama seolah baru.
 */
abstract class BatterySource(private val who: String, private val life: Long, private val label: String, private val icon: Int) : ComplicationDataSourceService() {
  override fun onComplicationRequest(request: ComplicationRequest, listener: ComplicationRequestListener) {
    val level = Memory(this).battery(who)
    if (Memory(this).token != null) Phone.send(this, Phone.say("battery"), quiet = true) // jawabannya datang belakangan, lalu refresh()
    if (request.complicationType != ComplicationType.RANGED_VALUE || !Battery.valid(level, System.currentTimeMillis(), life)) return listener.onComplicationData(NoDataComplicationData())
    val until = Instant.ofEpochMilli(level!!.at + life)
    listener.onComplicationDataTimeline(ComplicationDataTimeline(NoDataComplicationData(), listOf(TimelineEntry(TimeInterval(Instant.ofEpochMilli(level.at - 60_000), until), data(level.percent)))))
  }

  override fun getPreviewData(type: ComplicationType): ComplicationData? = if (type == ComplicationType.RANGED_VALUE) data(72) else null

  private fun data(percent: Int) = RangedValueComplicationData.Builder(percent.toFloat(), 0f, 100f, PlainComplicationText.Builder(tr("$label %s persen", percent)).build())
    .setText(PlainComplicationText.Builder("$percent%").build())
    .setMonochromaticImage(MonochromaticImage.Builder(Icon.createWithResource(this, icon)).build())
    .setTapAction(PendingIntent.getActivity(this, 0, Phone.open(this, if (who == "laptop") "laptop" else "home"), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    .build()
}

class LaptopBattery : BatterySource("laptop", Battery.LAPTOP_MS, "Baterai laptop", R.drawable.ic_laptop)
class PhoneBattery : BatterySource("hp", Battery.PHONE_MS, "Baterai HP", R.drawable.ic_phone)

object BatteryFace {
  private var shown = ""
  private var at = 0L

  /** Minta watch face membaca ulang, hanya jika angkanya berubah dan tidak lebih sering dari tiap 5 menit (batas dari Google). */
  @Synchronized fun refresh(context: Context) {
    val m = Memory(context); val now = System.currentTimeMillis()
    val value = "${m.battery("laptop")?.percent} ${m.battery("hp")?.percent} ${m.token != null}"
    if (value == shown || (now - at < 5 * 60_000 && m.token != null)) return
    shown = value; at = now
    for (c in listOf(LaptopBattery::class.java, PhoneBattery::class.java)) ComplicationDataSourceUpdateRequester.create(context, ComponentName(context, c)).requestUpdateAll()
  }
}
