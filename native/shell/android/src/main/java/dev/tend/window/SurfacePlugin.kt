package dev.tend.window

import androidx.annotation.Keep
import android.Manifest
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
import app.tauri.PermissionState
import app.tauri.annotation.Command
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONException

@Keep
@TauriPlugin(permissions = [Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications")])
class SurfacePlugin(private val activity: Activity) : Plugin(activity) {
  private var askedToNotify = false

  override fun load(webView: WebView) {
    BubbleActivity.garden = java.lang.ref.WeakReference(webView)
    Surface.start(activity)
    Surface.opened(activity, activity.intent)
  }

  override fun onNewIntent(intent: Intent) = Surface.opened(activity, intent)

  override fun onPause(activity: AppCompatActivity) = Sendings.left(activity)

  override fun onResume(activity: AppCompatActivity) = Sendings.back(activity)

  override fun onStop() = Nearby.stop()

  override fun onDestroy(activity: AppCompatActivity) = Sendings.closed(activity)

  @Command
  fun surface(invoke: Invoke) {
    val asked = invoke.getArgs()
    try {
      when (asked.text("kind")) {
        "read" -> invoke.resolve(Surface.read(activity))
        "ack" -> done(invoke) { Shares.ack(activity, asked.text("id")) }
        "piece" -> Shares.piece(activity, asked.text("id"), asked.whole("index"), asked.whole("offset"), asked.whole("length")) { read ->
          read.fold({ invoke.resolve(JSObject().put("data", it)) }, { invoke.reject(if (it is IllegalArgumentException) it.message else "the piece could not be read") })
        }
        "pin" -> done(invoke) { Surface.pin(activity, asked.text("id"), asked.text("name")) }
        "bubble" -> asked.flag("on").let { on -> Surface.bubble(activity, on); withNotifications(invoke, on) }
        "push" -> asked.flag("on").let { on -> Surface.push(activity, on); withNotifications(invoke, on) }
        "talked" -> done(invoke) { Talks.sent(activity, asked.text("id")) }
        "assistant" -> done(invoke) { Assistant.choose(activity) }
        "errand" -> done(invoke) { Errands.run(activity, asked.getJSONObject("errand")) }
        "open" -> done(invoke) { Errands.open(activity, Uri.parse(asked.text("href"))) }
        "nearby" -> invoke.resolve(Nearby.look(activity))
        "stopNearby" -> done(invoke) { Nearby.stop() }
        "clear" -> done(invoke) {
          Nearby.stop()
          Surface.clear(activity)
        }
        "sending" -> {
          Sendings.going(activity, asked.text("what"), if (asked.isNull("percent")) null else asked.whole("percent").toInt())
          val first = !askedToNotify && getPermissionState("notifications") == PermissionState.PROMPT
          askedToNotify = true
          if (first) withNotifications(invoke, true) else invoke.resolve(JSObject())
        }
        "sent" -> done(invoke) { Sendings.gone(activity, if (asked.isNull("failed")) null else asked.text("failed")) }
        "update" -> done(invoke) { Releases.open(activity, asked.text("page")) }
        else -> invoke.reject("unknown surface request")
      }
    } catch (refused: IllegalArgumentException) {
      invoke.reject(refused.message)
    } catch (malformed: JSONException) {
      invoke.reject("the phone could not read the request")
    }
  }

  private fun done(invoke: Invoke, work: () -> Unit) {
    work()
    invoke.resolve(JSObject())
  }

  private fun withNotifications(invoke: Invoke, wanted: Boolean) {
    if (wanted && Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
      requestPermissionForAlias("notifications", invoke, "notified")
      return
    }
    notified(invoke)
  }

  @PermissionCallback
  fun notified(invoke: Invoke) = done(invoke) { Surface.refresh(activity) }

  private fun JSObject.text(key: String): String = opt(key) as? String ?: throw IllegalArgumentException("$key must be a string")

  private fun JSObject.whole(key: String): Long = when (val value = opt(key)) {
    is Int -> value.toLong()
    is Long -> value
    is Double -> value.takeIf { it % 1.0 == 0.0 && Math.abs(it) <= 9007199254740991.0 }?.toLong()
    else -> null
  } ?: throw IllegalArgumentException("$key must be a whole number")

  private fun JSObject.flag(key: String): Boolean = opt(key) as? Boolean ?: throw IllegalArgumentException("$key must be true or false")
}
