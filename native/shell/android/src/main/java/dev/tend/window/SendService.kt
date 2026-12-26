package dev.tend.window

import android.app.Notification
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.IBinder
import android.os.PowerManager

/** Android before 14 has no transfer jobs. */
class SendService : Service(), Awake {
  companion object {
    private const val LONGEST = 10 * 60 * 1000L

    // Android 12 and later refuse a start once Tend is off the screen; the page then goes on when Tend is opened.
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
    // Android restarts a service whose process it ended without the intent it began with.
    if (intent == null) Sendings.say(this, Sendings.unfinished(this))
    // Android ends an app that was asked for a foreground service and shows none, even one that has nothing left to do.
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
