package dev.tend.window

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/** Holds Tend awake off the screen: a transfer job where Android has them, a foreground service before that. */
interface Awake {
  fun show(note: Notification)
  fun end()
}

/** The page sends. This keeps it awake while it does and the person is elsewhere, and says how far it is. */
object Sendings {
  const val NOTE = 2
  private const val ENDED = 3
  private const val CHANNEL = "tend.sendings"
  private const val UNSENT = "tend.unsent"
  private const val STOP = "window.dispatchEvent(new Event('tend-stop-sending'))"
  private const val STUCK = 10 * 60 * 1000L
  private const val STOPPING = 10 * 1000L

  private data class Going(val what: String, val percent: Int?)

  private val main = Handler(Looper.getMainLooper())
  private var going: Going? = null
  private var away = false
  private var awake: Awake? = null
  private var givesUp: Runnable? = null

  fun start(context: Context) {
    val manager = context.getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(NotificationChannel(CHANNEL, context.getString(R.string.tend_sendings), NotificationManager.IMPORTANCE_LOW))
    manager.createNotificationChannel(NotificationChannel(UNSENT, context.getString(R.string.tend_unsent), NotificationManager.IMPORTANCE_DEFAULT))
  }

  fun going(context: Context, what: String, percent: Int?) {
    val before = going
    val now = Going(what, percent)
    going = now
    if (!away) return
    val holding = awake
    if (holding == null) {
      if (before == null) keepAwake(context)
      return
    }
    if (now != before) holding.show(note(context, now))
    giveUpWhenStuck(context)
  }

  fun gone(context: Context, failed: String?) {
    going = null
    rest(context)
    if (failed == null) NotificationManagerCompat.from(context).cancel(ENDED)
    else if (away) say(context, ended(context, context.getString(R.string.tend_send_failed), failed))
  }

  fun left(context: Context) {
    away = true
    if (going != null) keepAwake(context)
  }

  fun back(context: Context) {
    away = false
    rest(context)
    NotificationManagerCompat.from(context).cancel(ENDED)
  }

  fun closed(context: Context) {
    val unfinished = going != null
    going = null
    away = false
    rest(context)
    if (unfinished) say(context, unfinished(context))
  }

  fun stop(context: Context) {
    BubbleActivity.garden.get()?.evaluateJavascript(STOP, null)
    // The page says at once what Stop could not reach. Of the rest it only has the pieces to remove, and goes on with that when it is next opened.
    going = null
    awake?.show(progress(context, context.getString(R.string.tend_send_stopping), null).build())
    after(STOPPING) { rest(context.applicationContext) }
  }

  /** Takes the job or service Android started; false when nothing is left for it to do. */
  fun <T> hold(holding: T): Boolean where T : Context, T : Awake {
    val now = going
    if (!away || now == null) return false
    awake = holding
    holding.show(note(holding, now))
    giveUpWhenStuck(holding)
    return true
  }

  fun letGo(holding: Awake) {
    if (awake !== holding) return
    awake = null
    neverGiveUp()
  }

  /** Whether the page that was sending went with its process, so that only opening Tend goes on with it. */
  fun lostItsPage(): Boolean = BubbleActivity.garden.get() == null

  fun unfinished(context: Context): Notification = ended(context, context.getString(R.string.tend_send_unfinished), context.getString(R.string.tend_send_open))

  fun say(context: Context, note: Notification) {
    if (Surface.canNotify(context)) NotificationManagerCompat.from(context).notify(ENDED, note)
  }

  private fun keepAwake(context: Context) {
    if (Build.VERSION.SDK_INT >= 34) SendJob.start(context) else SendService.start(context)
  }

  private fun rest(context: Context) {
    neverGiveUp()
    val holding = awake
    awake = null
    if (holding != null) holding.end() else if (Build.VERSION.SDK_INT >= 34) SendJob.cancel(context)
  }

  private fun giveUpWhenStuck(context: Context) {
    val app = context.applicationContext
    after(STUCK) {
      rest(app)
      say(app, unfinished(app))
    }
  }

  private fun after(wait: Long, work: () -> Unit) {
    neverGiveUp()
    givesUp = Runnable(work).also { main.postDelayed(it, wait) }
  }

  private fun neverGiveUp() {
    givesUp?.let(main::removeCallbacks)
    givesUp = null
  }

  private fun note(context: Context, now: Going): Notification {
    val stop = PendingIntent.getBroadcast(context, 0, Intent(context, StopSending::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    return progress(context, context.getString(R.string.tend_sending, now.what), now.percent)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setPublicVersion(progress(context, context.getString(R.string.tend_sending_unnamed), now.percent).build())
      .addAction(0, context.getString(R.string.tend_send_stop), stop)
      .build()
  }

  private fun progress(context: Context, title: String, percent: Int?): NotificationCompat.Builder =
    NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(R.drawable.tend_tendy)
      .setContentTitle(title)
      .setContentText(percent?.let { "$it%" })
      .setProgress(100, percent ?: 0, percent == null)
      .setCategory(NotificationCompat.CATEGORY_PROGRESS)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setContentIntent(opening(context))

  private fun ended(context: Context, title: String, text: String): Notification =
    titled(context, title)
      .setContentText(text)
      .setStyle(NotificationCompat.BigTextStyle().bigText(text))
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setPublicVersion(titled(context, title).build())
      .build()

  private fun titled(context: Context, title: String): NotificationCompat.Builder =
    NotificationCompat.Builder(context, UNSENT)
      .setSmallIcon(R.drawable.tend_tendy)
      .setContentTitle(title)
      .setContentIntent(opening(context))
      .setAutoCancel(true)

  private fun opening(context: Context): PendingIntent =
    PendingIntent.getActivity(context, 3, Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
}

class StopSending : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) = Sendings.stop(context)
}
