package dev.tend.window

import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.AlarmClock
import org.json.JSONObject

// Does the one thing the person just pressed for, by handing it to the app that does it. The page has shown them all of it.
object Errands {
  private const val MOST_LINK = 4096
  private const val MOST_TEXT = 8192
  private const val DAY_SECONDS = 86400

  fun run(context: Context, errand: JSONObject) {
    when (val kind = errand.getString("kind")) {
      "link" -> link(context, errand.getString("url"))
      "app" -> app(context, errand.getString("name"))
      "message" -> message(context, if (errand.isNull("to")) null else errand.getString("to"), errand.getString("text"))
      "alarm" -> alarm(context, errand.getInt("hour"), errand.getInt("minute"), errand.getString("label"))
      "timer" -> timer(context, errand.getInt("seconds"), errand.getString("label"))
      else -> throw IllegalArgumentException("$kind is not something this phone does")
    }
  }

  private fun start(context: Context, intent: Intent, missing: String) {
    try {
      context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (none: ActivityNotFoundException) {
      throw IllegalArgumentException(missing)
    } catch (kept: SecurityException) {
      throw IllegalArgumentException("Android did not let Tend open the app that does this.")
    }
  }

  private fun link(context: Context, url: String) {
    val uri = Uri.parse(url)
    require(url.length <= MOST_LINK && (uri.scheme == "https" || uri.scheme == "http") && !uri.host.isNullOrEmpty()) { "That is not a web address." }
    open(context, uri)
  }

  fun open(context: Context, uri: Uri) =
    start(context, Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE), if (uri.scheme == "mailto") "No app on this phone sends email." else "No app on this phone opens web pages.")

  private fun app(context: Context, name: String) {
    val packages = context.packageManager
    val wanted = name.trim()
    val found = packages.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)
      .map { it.loadLabel(packages).toString().trim() to it.activityInfo }
      .filter { (label) -> label.equals(wanted, true) }
    require(found.isNotEmpty()) { "No app called $wanted is on this phone." }
    require(found.size == 1) { "More than one app called $wanted is on this phone." }
    val (_, activity) = found.single()
    val opens = packages.getLaunchIntentForPackage(activity.packageName)?.setComponent(ComponentName(activity.packageName, activity.name))
    start(context, requireNotNull(opens) { "$wanted cannot be opened." }, "$wanted cannot be opened.")
  }

  private fun message(context: Context, to: String?, text: String) {
    require(text.isNotBlank() && text.length <= MOST_TEXT) { "The message is empty or too long." }
    if (to == null) {
      val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
      val picks = Intent.createChooser(send, null).putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, arrayOf(ComponentName(context, ShareActivity::class.java)))
      return start(context, picks, "No app on this phone sends messages.")
    }
    val mail = to.contains('@')
    val draft = Intent(Intent.ACTION_SENDTO, Uri.fromParts(if (mail) "mailto" else "smsto", to, null)).putExtra(if (mail) Intent.EXTRA_TEXT else "sms_body", text)
    start(context, draft, if (mail) "No app on this phone sends email." else "No app on this phone sends text messages.")
  }

  private fun alarm(context: Context, hour: Int, minute: Int, label: String) {
    require(hour in 0..23 && minute in 0..59) { "That is not a time of day." }
    val set = Intent(AlarmClock.ACTION_SET_ALARM).putExtra(AlarmClock.EXTRA_HOUR, hour).putExtra(AlarmClock.EXTRA_MINUTES, minute)
    start(context, labelled(set, label), "No clock app on this phone takes alarms.")
  }

  private fun timer(context: Context, seconds: Int, label: String) {
    require(seconds in 1..DAY_SECONDS) { "A timer runs a second to a day." }
    start(context, labelled(Intent(AlarmClock.ACTION_SET_TIMER).putExtra(AlarmClock.EXTRA_LENGTH, seconds), label), "No clock app on this phone takes timers.")
  }

  private fun labelled(intent: Intent, label: String): Intent {
    if (label.isNotBlank()) intent.putExtra(AlarmClock.EXTRA_MESSAGE, label)
    return intent.putExtra(AlarmClock.EXTRA_SKIP_UI, false)
  }
}
