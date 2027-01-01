package dev.tend.window

import androidx.annotation.Keep
import android.content.Context
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import java.net.URL
import java.util.UUID
import javax.net.ssl.HttpsURLConnection
import kotlin.concurrent.thread
import org.json.JSONObject

@Keep
object FirebasePush : PushSource {
  private val addressShape = Regex("^[A-Za-z0-9_-]{123,1403}$")

  override fun start(context: Context) {
    runCatching {
      val messaging = FirebaseMessaging.getInstance()
      messaging.isAutoInitEnabled = true
      messaging.token.addOnSuccessListener { token(context, it) }
    }
  }

  override fun stop(context: Context) {
    runCatching {
      val messaging = FirebaseMessaging.getInstance()
      messaging.isAutoInitEnabled = false
      messaging.deleteToken()
    }
  }

  fun token(context: Context, token: String) {
    val sender = context.getString(R.string.tend_alert_sender)
    val challenge = synchronized(Surface.lock) {
      val prefs = Surface.prefs(context)
      if (!prefs.getBoolean("push", false)) return
      val same = prefs.getString("token", null) == token
      if (!Surface.canNotify(context)) {
        if (!same) Surface.forgetAddress(prefs.edit()).commit()
        return
      }
      val change = prefs.edit().putString("token", token)
      if (sender.isEmpty()) {
        change.commit()
        return
      }
      val now = System.currentTimeMillis()
      if (same &&
        (prefs.contains("address") || now - prefs.getLong("askedAt", 0L) in 0L until 60000L)) return
      val id = UUID.randomUUID().toString()
      if (!change.remove("address").putString("challenge", id).putLong("askedAt", now).commit()) return
      id
    }
    thread(name = "Tend alerts") {
      runCatching {
        val connection = URL(sender).openConnection() as HttpsURLConnection
        try {
          connection.instanceFollowRedirects = false
          connection.connectTimeout = 10000
          connection.readTimeout = 15000
          connection.requestMethod = "POST"
          connection.setRequestProperty("Content-Type", "application/json")
          connection.doOutput = true
          val body = JSONObject().put("token", token).put("challenge", challenge)
          connection.outputStream.use { it.write(body.toString().toByteArray()) }
          connection.responseCode
        } finally {
          connection.disconnect()
        }
      }
    }
  }

  fun registered(context: Context, challenge: String, address: String) = synchronized(Surface.lock) {
    val prefs = Surface.prefs(context)
    if (prefs.getBoolean("push", false) && prefs.getString("challenge", null) == challenge && addressShape.matches(address))
      prefs.edit().putString("address", address).remove("challenge").remove("askedAt").commit()
  }
}

class PushService : FirebaseMessagingService() {
  override fun onNewToken(token: String) = FirebasePush.token(this, token)

  override fun onMessageReceived(message: RemoteMessage) {
    val challenge = message.data["challenge"]
    val address = message.data["address"]
    if (challenge != null && address != null) FirebasePush.registered(this, challenge, address)
    else Surface.ask(this, message.data["ticket"])
  }
}
