package dev.tend.window

import android.app.Notification
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.IBinder
import android.os.PowerManager

class SendService : Service(), Awake {
  companion object {
    private const val LONGEST = 10 * 60 * 1000L

    fun start(context: Context) {
      runCatching { context.startForegroundService(Intent(context, SendService::class.java)) }
    }
  }

  private lateinit var lock: PowerManager.WakeLock

  override fun onCreate() {
    super.onCreate()
    lock = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tend:sending").apply { setReferenceCounted(false) }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (Sendings.hold(this)) return START_STICKY
    if (intent == null) Sendings.say(this, Sendings.unfinished(this))
    else startForeground(Sendings.NOTE, Sendings.unfinished(this))
    end()
    return START_NOT_STICKY
  }

  override fun show(note: Notification) {
    lock.acquire(LONGEST)
    startForeground(Sendings.NOTE, note)
  }

  override fun end() {
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  override fun onDestroy() {
    Sendings.letGo(this)
    if (lock.isHeld) lock.release()
    super.onDestroy()
  }

  override fun onBind(intent: Intent): IBinder? = null
}
