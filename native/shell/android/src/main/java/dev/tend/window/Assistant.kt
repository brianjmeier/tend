package dev.tend.window

import android.app.assist.AssistContent
import android.app.assist.AssistStructure
import android.app.role.RoleManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService
import android.speech.RecognitionService
import android.speech.SpeechRecognizer
import androidx.annotation.RequiresApi

object Assistant {
  // From Android 13 an app can say its recognition service is not one for other apps to use. Before that, choosing Tend could take dictation away from them.
  private const val LEAST_API = 33

  fun state(context: Context): String {
    if (Build.VERSION.SDK_INT < LEAST_API) return "unavailable"
    val roles = context.getSystemService(RoleManager::class.java) ?: return "unavailable"
    if (!roles.isRoleAvailable(RoleManager.ROLE_ASSISTANT)) return "unavailable"
    return if (roles.isRoleHeld(RoleManager.ROLE_ASSISTANT)) "on" else "off"
  }

  fun choose(context: Context) {
    for (page in listOf(Settings.ACTION_VOICE_INPUT_SETTINGS, Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS)) {
      try {
        return context.startActivity(Intent(page).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      } catch (missing: ActivityNotFoundException) {
        continue
      }
    }
    throw IllegalArgumentException("this phone shows no page for choosing its assistant: look for the digital assistant app in its settings")
  }
}

class TendAssistant : VoiceInteractionService()

@RequiresApi(Build.VERSION_CODES.TIRAMISU)
class TendAssistantSessions : VoiceInteractionSessionService() {
  override fun onNewSession(args: Bundle?): VoiceInteractionSession = TendAssistantSession(this)
}

// Takes the text of the screen the person was on, then hands over to the card that listens. Android offers Tend as the assistant only from 13.
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
class TendAssistantSession(context: Context) : VoiceInteractionSession(context) {
  private val main = Handler(Looper.getMainLooper())
  private val withoutSight = Runnable { talk(null) }
  private var waiting = false

  override fun onPrepareShow(args: Bundle?, showFlags: Int) {
    super.onPrepareShow(args, showFlags)
    setUiEnabled(false)
  }

  override fun onShow(args: Bundle?, showFlags: Int) {
    super.onShow(args, showFlags)
    waiting = true
    if (showFlags and SHOW_WITH_ASSIST == 0) talk(null) else main.postDelayed(withoutSight, SIGHT_WAIT_MS)
  }

  @Deprecated("The call Android 10 replaced it with still ends here for the window in front")
  override fun onHandleAssist(data: Bundle?, structure: AssistStructure?, content: AssistContent?) {
    if (waiting) talk(runCatching { Sights.of(context, structure) }.getOrNull())
  }

  override fun onHide() {
    waiting = false
    main.removeCallbacks(withoutSight)
    super.onHide()
  }

  private fun talk(seen: Sight?) {
    if (!waiting) return
    waiting = false
    main.removeCallbacks(withoutSight)
    startAssistantActivity(TalkActivity.asking(context, Talks.HOME, seen))
    hide()
  }

  private companion object {
    const val SIGHT_WAIT_MS = 1500L
  }
}

// Android takes no assistant without a recognition service beside it, and drops one whose service is missing at the next start. This one recognizes nothing: the card uses the phone's own.
class NoRecognition : RecognitionService() {
  override fun onStartListening(intent: Intent?, listener: Callback?) {
    runCatching { listener?.error(SpeechRecognizer.ERROR_CLIENT) }
  }

  override fun onCancel(listener: Callback?) = Unit

  override fun onStopListening(listener: Callback?) = Unit
}
