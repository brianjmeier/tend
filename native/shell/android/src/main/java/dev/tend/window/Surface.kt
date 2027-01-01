package dev.tend.window

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import androidx.core.content.ContextCompat
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import app.tauri.plugin.JSObject
import org.json.JSONObject

interface PushSource {
  fun start(context: Context)
  fun stop(context: Context)
}

data class Pin(val id: String, val name: String)

object Surface {
  private const val MOST_PIN = 256
  private const val QUESTIONS = "tend.questions"
  private const val TENDY = "tend.tendy"
  private const val SHORTCUT = "tend.tendy"
  private const val BUBBLE = 1
  private const val PINNED = "tend://pinned"
  private val TICKET = Regex("^[A-Za-z0-9_-]{208}$")
  internal val lock = Any()

  val push: PushSource? = runCatching { Class.forName("dev.tend.window.FirebasePush").getField("INSTANCE").get(null) as PushSource }.getOrNull()

  internal fun prefs(context: Context): SharedPreferences = context.applicationContext.getSharedPreferences("tend.surface", Context.MODE_PRIVATE)

  fun openOf(uri: Uri?): String? {
    if (uri == null || !uri.isHierarchical || uri.scheme != "tend" || !uri.path.isNullOrEmpty()) return null
    if (uri.host == "pinned" && uri.query == null) return PINNED
    val ticket = uri.getQueryParameter("ticket")
    if (uri.host == "ask" && uri.queryParameterNames == setOf("ticket") && ticket != null && TICKET.matches(ticket)) return askLink(ticket)
    return null
  }

  private fun askLink(ticket: String) = "tend://ask?ticket=$ticket"

  fun opened(context: Context, intent: Intent?) {
    if (intent == null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
    val open = openOf(intent.data) ?: return
    synchronized(lock) { prefs(context).edit().putString("open", open).commit() }
  }

  fun read(context: Context): JSObject = synchronized(lock) {
    val prefs = prefs(context)
    val open = prefs.getString("open", null)
    if (open != null) prefs.edit().remove("open").commit()
    JSObject()
      .put("platform", "android")
      .put("push", pushState(context, prefs))
      .put("pin", pinOf(prefs)?.let { JSObject().put("id", it.id).put("name", it.name) } ?: JSONObject.NULL)
      .put("bubble", prefs.getBoolean("bubble", false))
      .put("open", open ?: JSONObject.NULL)
      .put("share", Shares.latest(prefs) ?: JSONObject.NULL)
      .put("update", Releases.published(context))
  }

  private fun pushState(context: Context, prefs: SharedPreferences): JSObject {
    val hosted = context.getString(R.string.tend_alert_sender).isNotEmpty()
    val token = prefs.getString(if (hosted) "address" else "token", null)
    val kind = when {
      !prefs.contains("push") -> "offer"
      !prefs.getBoolean("push", false) -> "off"
      !questionsAllowed(context) -> "denied"
      push == null -> "local"
      token == null -> "pending"
      else -> return JSObject().put("kind", if (hosted) "hosted" else "fcm").put("token", token)
    }
    if (kind == "pending") push?.start(context.applicationContext)
    return JSObject().put("kind", kind)
  }

  private fun pinOf(prefs: SharedPreferences): Pin? {
    val id = prefs.getString("pin.id", null) ?: return null
    return Pin(id, prefs.getString("pin.name", null) ?: return null)
  }

  fun pin(context: Context, id: String, name: String) {
    require(id.length in 1..MOST_PIN && name.length in 1..MOST_PIN) { "a pin needs an id and a name of 1 to $MOST_PIN characters" }
    synchronized(lock) { prefs(context).edit().putString("pin.id", id).putString("pin.name", name).commit() }
    refresh(context)
  }

  fun bubble(context: Context, on: Boolean) {
    synchronized(lock) { prefs(context).edit().putBoolean("bubble", on).commit() }
    refresh(context)
  }

  internal fun forgetAddress(change: SharedPreferences.Editor) =
    change.remove("token").remove("address").remove("challenge").remove("askedAt")

  fun push(context: Context, on: Boolean) {
    val wasOn = synchronized(lock) {
      val prefs = prefs(context)
      val previous = prefs.getBoolean("push", false)
      val change = prefs.edit().putBoolean("push", on)
      if (!on) forgetAddress(change)
      require(change.commit()) { "Could not save the notification preference." }
      previous
    }
    if (!on && wasOn) push?.stop(context.applicationContext)
  }

  private fun questionsAllowed(context: Context): Boolean =
    canNotify(context) && context.getSystemService(NotificationManager::class.java).getNotificationChannel(QUESTIONS)?.importance != NotificationManager.IMPORTANCE_NONE

  fun notificationSettings(context: Context) {
    val channel = canNotify(context) && !questionsAllowed(context)
    val action = if (channel) android.provider.Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS else android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS
    val intent = Intent(action).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, context.packageName)
    if (channel) intent.putExtra(android.provider.Settings.EXTRA_CHANNEL_ID, QUESTIONS)
    runCatching { context.startActivity(intent) }.getOrElse { throw IllegalArgumentException("Open Settings in Android, then Apps, Tend and Notifications.") }
  }

  fun clear(context: Context) {
    push?.stop(context.applicationContext)
    Sendings.gone(context, null)
    synchronized(lock) {
      require(prefs(context).edit().clear().commit()) { "Tend could not clear the previous pairing." }
      Shares.cleared(context)
    }
    NotificationManagerCompat.from(context).cancelAll()
    ShortcutManagerCompat.removeAllDynamicShortcuts(context)
    drawWidgets(context)
  }

  fun start(context: Context) {
    val manager = context.getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(NotificationChannel(QUESTIONS, context.getString(R.string.tend_questions), NotificationManager.IMPORTANCE_HIGH))
    val tendy = NotificationChannel(TENDY, context.getString(R.string.tend_tendy), NotificationManager.IMPORTANCE_DEFAULT)
    if (Build.VERSION.SDK_INT >= 29) tendy.setAllowBubbles(true)
    manager.createNotificationChannel(tendy)
    Sendings.start(context)
    Shares.recoverDrafts(context)
    Shares.sweep(context)
    refresh(context)
  }

  fun refresh(context: Context) {
    drawWidgets(context)
    drawBubble(context)
  }

  internal fun canNotify(context: Context): Boolean {
    val granted = Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
    return granted && NotificationManagerCompat.from(context).areNotificationsEnabled()
  }

  private fun opening(context: Context, link: String, target: Class<*>): Intent =
    Intent(Intent.ACTION_VIEW, Uri.parse(link), context, target).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

  fun pinnedIntent(context: Context): PendingIntent =
    PendingIntent.getActivity(context, 0, opening(context, PINNED, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

  private fun portrait(context: Context, name: String): Bitmap {
    val color = if (name == context.getString(R.string.tend_home)) "blue" else "sage"
    val sheet = context.assets.open("tendy-$color.png").use { BitmapFactory.decodeStream(it) }
    return Bitmap.createBitmap(sheet, 0, 0, sheet.width / 8, sheet.height / 19)
  }

  fun drawWidgets(context: Context) {
    val manager = AppWidgetManager.getInstance(context)
    val name = synchronized(lock) { pinOf(prefs(context)) }?.name ?: context.getString(R.string.tend_home)
    val opening = manager.getAppWidgetIds(ComponentName(context, TendyWidget::class.java))
    if (opening.isNotEmpty()) {
      val views = RemoteViews(context.packageName, R.layout.tend_tendy_widget)
      views.setImageViewBitmap(R.id.tendy_portrait, portrait(context, name))
      views.setTextViewText(R.id.tend_tendy_name, name)
      views.setOnClickPendingIntent(R.id.tend_tendy, pinnedIntent(context))
      manager.updateAppWidget(opening, views)
    }
  }

  private fun drawBubble(context: Context) {
    val (on, pin) = synchronized(lock) { prefs(context).let { it.getBoolean("bubble", false) to pinOf(it) } }
    val notifications = NotificationManagerCompat.from(context)
    if (!on || Build.VERSION.SDK_INT < 30 || !canNotify(context)) {
      notifications.cancel(BUBBLE)
      ShortcutManagerCompat.removeDynamicShortcuts(context, listOf(SHORTCUT))
      return
    }
    val tendy = pin ?: Pin("home", context.getString(R.string.tend_home))
    val icon = IconCompat.createWithBitmap(portrait(context, tendy.name))
    val person = Person.Builder().setName(tendy.name).setKey(tendy.id).setIcon(icon).setImportant(true).build()
    ShortcutManagerCompat.pushDynamicShortcut(
      context,
      ShortcutInfoCompat.Builder(context, SHORTCUT).setLongLived(true).setShortLabel(tendy.name).setIcon(icon).setPerson(person).setIntent(opening(context, PINNED, MainActivity::class.java)).build(),
    )
    val expanded = PendingIntent.getActivity(context, 1, opening(context, PINNED, BubbleActivity::class.java), PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val you = Person.Builder().setName(context.getString(R.string.tend_you)).build()
    val notification = NotificationCompat.Builder(context, TENDY)
      .setSmallIcon(R.drawable.tend_tendy)
      .setContentTitle(tendy.name)
      .setShortcutId(SHORTCUT)
      .addPerson(person)
      .setCategory(NotificationCompat.CATEGORY_MESSAGE)
      .setStyle(NotificationCompat.MessagingStyle(you).addMessage(context.getString(R.string.tend_bubble), 0, person))
      .setContentIntent(pinnedIntent(context))
      .setOngoing(true)
      .setBubbleMetadata(NotificationCompat.BubbleMetadata.Builder(expanded, icon).setDesiredHeight(640).setSuppressNotification(false).build())
      .build()
    runCatching { notifications.notify(BUBBLE, notification) }
  }

  fun ask(context: Context, ticket: String?) {
    if (ticket == null || !TICKET.matches(ticket) || !questionsAllowed(context)) return
    if (!synchronized(lock) { prefs(context).getBoolean("push", false) }) return
    val code = ticket.hashCode()
    val open = PendingIntent.getActivity(context, code, opening(context, askLink(ticket), MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val notification = NotificationCompat.Builder(context, QUESTIONS)
      .setSmallIcon(R.drawable.tend_tendy)
      .setContentTitle(context.getString(R.string.tend_question))
      .setCategory(NotificationCompat.CATEGORY_MESSAGE)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setContentIntent(open)
      .setAutoCancel(true)
      .build()
    NotificationManagerCompat.from(context).notify(ticket, code, notification)
  }
}
