package dev.tend.window

import android.app.Notification
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import androidx.annotation.RequiresApi

@RequiresApi(34)
class SendJob : JobService(), Awake {
  companion object {
    private const val JOB = 1

    fun start(context: Context) {
      val network = NetworkRequest.Builder().addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).removeCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN).build()
      val job = JobInfo.Builder(JOB, ComponentName(context, SendJob::class.java)).setUserInitiated(true).setRequiredNetwork(network).build()
      context.getSystemService(JobScheduler::class.java).schedule(job)
    }

    fun cancel(context: Context) = context.getSystemService(JobScheduler::class.java).cancel(JOB)
  }

  private var running: JobParameters? = null

  override fun onStartJob(job: JobParameters): Boolean {
    running = job
    if (Sendings.hold(this)) return true
    running = null
    // Android takes a notification tied to this job away with it, even one it was asked to leave.
    if (Sendings.lostItsPage()) Sendings.say(this, Sendings.unfinished(this))
    return false
  }

  override fun onStopJob(job: JobParameters): Boolean {
    running = null
    Sendings.letGo(this)
    return job.stopReason != JobParameters.STOP_REASON_USER
  }

  override fun show(note: Notification) {
    running?.let { setNotification(it, Sendings.NOTE, note, JOB_END_NOTIFICATION_POLICY_REMOVE) }
  }

  override fun end() {
    running?.let { jobFinished(it, false) }
    running = null
  }
}
