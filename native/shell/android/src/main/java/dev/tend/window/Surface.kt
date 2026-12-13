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
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

interface PushSource {
  fun start(context: Context)
  fun stop(context: Context)
}

data class Pin(val id: String, val name: String)

object Surface {
  const val MOST_SHARE = 32768
  private const val MOST_PIN = 256
  private const val QUESTIONS = "tend.questions"
  private const val TENDY = "tend.tendy"
  private const val SHORTCUT = "tend.tendy"
  private const val BUBBLE = 1
  private const val PINNED = "tend://pinned"
  private val TICKET = Regex("^[A-Za-z0-9_-]{208}$")
  private val lock = Any()

  val push: PushSource? = runCatching { Class.forName("dev.tend.window.FirebasePush").getField("INSTANCE").get(null) as PushSource }.getOrNull()

  private fun prefs(context: Context): SharedPreferences = context.applicationContext.getSharedPreferences("tend.surface", Context.MODE_PRIVATE)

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
    val share = shares(prefs).let { it.optJSONObject(it.length() - 1) }
    JSObject()
      .put("platform", "android")
      .put("push", pushState(context, prefs))
      .put("pin", pinOf(prefs)?.let { JSObject().put("id", it.id).put("name", it.name) } ?: JSONObject.NULL)
      .put("bubble", prefs.getBoolean("bubble", false))
      .put("open", open ?: JSONObject.NULL)
      .put("share", share?.let { JSObject().put("id", it.getString("id")).put("text", it.getString("text")) } ?: JSONObject.NULL)
  }

  private fun pushState(context: Context, prefs: SharedPreferences): JSObject {
    val token = prefs.getString("token", null)
    val kind = when {
      push == null -> "unavailable"
      !prefs.getBoolean("push", false) -> "off"
      !canNotify(context) -> "denied"
      token == null -> "pending"
      else -> return JSObject().put("kind", "fcm").put("token", token)
    }
    if (kind == "pending") push?.start(context.applicationContext)
    return JSObject().put("kind", kind)
  }

  private fun pinOf(prefs: SharedPreferences): Pin? {
    val id = prefs.getString("pin.id", null) ?: return null
    return Pin(id, prefs.getString("pin.name", null) ?: return null)
  }

  private fun shares(prefs: SharedPreferences) = JSONArray(prefs.getString("shares", "[]"))

  fun share(context: Context, text: String): Boolean = synchronized(lock) {
    if (text.isBlank() || text.length > MOST_SHARE) return false
    val prefs = prefs(context)
    val shares = shares(prefs)
    if (shares.length() >= 64) return false
    shares.put(JSONObject().put("id", UUID.randomUUID().toString()).put("text", text))
    prefs.edit().putString("shares", shares.toString()).commit()
  }

  fun ack(context: Context, id: String) = synchronized(lock) {
    val prefs = prefs(context)
    val shares = shares(prefs)
    val kept = JSONArray()
    for (at in 0 until shares.length()) shares.getJSONObject(at).takeIf { it.getString("id") != id }?.let { kept.put(it) }
    prefs.edit().putString("shares", kept.toString()).commit()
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

  fun push(context: Context, on: Boolean) {
    val source = push
    require(!on || source != null) { "this build has no push" }
    synchronized(lock) { prefs(context).edit().putBoolean("push", on).remove("token").commit() }
    if (on) source?.start(context.applicationContext) else source?.stop(context.applicationContext)
  }

  fun token(context: Context, token: String) = synchronized(lock) {
    val prefs = prefs(context)
    if (prefs.getBoolean("push", false)) prefs.edit().putString("token", token).commit()
  }

  fun clear(context: Context) {
    push?.stop(context.applicationContext)
    synchronized(lock) { prefs(context).edit().clear().commit() }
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
    refresh(context)
  }

  fun refresh(context: Context) {
    drawWidgets(context)
    drawBubble(context)
  }

  private fun canNotify(context: Context): Boolean {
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
    val ids = manager.getAppWidgetIds(ComponentName(context, TendyWidget::class.java))
    if (ids.isEmpty()) return
    val name = synchronized(lock) { pinOf(prefs(context)) }?.name ?: context.getString(R.string.tend_home)
    val views = RemoteViews(context.packageName, R.layout.tend_tendy_widget)
    views.setImageViewBitmap(R.id.tendy_portrait, portrait(context, name))
    views.setTextViewText(R.id.tend_tendy_name, name)
    views.setOnClickPendingIntent(R.id.tend_tendy, pinnedIntent(context))
    manager.updateAppWidget(ids, views)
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
    if (ticket == null || !TICKET.matches(ticket) || !canNotify(context)) return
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
