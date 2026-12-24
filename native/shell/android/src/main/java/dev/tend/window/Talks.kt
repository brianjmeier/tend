package dev.tend.window

import android.content.Context
import android.content.SharedPreferences
import app.tauri.plugin.JSObject
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

data class Sight(val app: String, val text: String)

// What the person said to the phone, kept until the page has sent it.
object Talks {
  const val HOME = "home"
  const val PINNED = "pinned"
  const val MOST_WORDS = 8192
  private const val MOST_TALKS = 16
  private const val KEY = "talks"

  private fun queue(prefs: SharedPreferences) = JSONArray(prefs.getString(KEY, "[]"))

  // Keeps what the assistant offered beside whether the person pressed Include. The page decides what goes.
  fun add(context: Context, words: String, to: String, offered: Sight?, included: Boolean): Boolean = synchronized(Surface.lock) {
    val prefs = Surface.prefs(context)
    val talks = queue(prefs)
    val said = words.trim()
    if (said.isEmpty() || talks.length() >= MOST_TALKS) return false
    talks.put(
      JSONObject()
        .put("id", UUID.randomUUID().toString())
        .put("words", Text.capped(said, MOST_WORDS))
        .put("at", System.currentTimeMillis())
        .put("to", to)
        .put("offered", offered?.let { JSONObject().put("app", it.app).put("text", it.text) } ?: JSONObject.NULL)
        .put("included", included),
    )
    prefs.edit().putString(KEY, talks.toString()).commit()
  }

  fun next(prefs: SharedPreferences): JSObject? = queue(prefs).optJSONObject(0)?.let { JSObject(it.toString()) }

  fun sent(context: Context, id: String) = synchronized(Surface.lock) {
    val prefs = Surface.prefs(context)
    val talks = queue(prefs)
    val left = JSONArray()
    for (at in 0 until talks.length()) talks.getJSONObject(at).let { if (it.getString("id") != id) left.put(it) }
    require(prefs.edit().putString(KEY, left.toString()).commit()) { "the phone could not clear what you said" }
  }
}

object Text {
  // Never ends on half of a character that takes two.
  fun capped(text: String, most: Int): String {
    if (text.length <= most) return text
    return text.substring(0, if (Character.isHighSurrogate(text[most - 1])) most - 1 else most)
  }
}
