package dev.tend.window

import androidx.annotation.Keep
import android.content.Context
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

@Keep
object FirebasePush : PushSource {
  override fun start(context: Context) {
    runCatching {
      val messaging = FirebaseMessaging.getInstance()
      messaging.isAutoInitEnabled = true
      messaging.token.addOnSuccessListener { Surface.token(context, it) }
    }
  }

  override fun stop(context: Context) {
    runCatching {
      val messaging = FirebaseMessaging.getInstance()
      messaging.isAutoInitEnabled = false
      messaging.deleteToken()
    }
  }
}

class PushService : FirebaseMessagingService() {
  override fun onNewToken(token: String) = Surface.token(this, token)

  override fun onMessageReceived(message: RemoteMessage) = Surface.ask(this, message.data["ticket"])
}
