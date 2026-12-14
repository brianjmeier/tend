package dev.tend.window

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.widget.Toast
import java.util.UUID

class ShareActivity : Activity() {
  private lateinit var id: String
  private val told: (Boolean) -> Unit = { admitted -> runOnUiThread { done(admitted) } }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    id = savedInstanceState?.getString(SHARE) ?: UUID.randomUUID().toString()
    Shares.admit(this, id, intent, told)
  }

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    outState.putString(SHARE, id)
  }

  override fun onDestroy() {
    Shares.forget(id, told)
    super.onDestroy()
  }

  private fun done(admitted: Boolean) {
    if (isFinishing || isDestroyed) return
    if (admitted) {
      startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } else {
      Toast.makeText(this, R.string.tend_share_failed, Toast.LENGTH_LONG).show()
    }
    finish()
  }

  private companion object {
    const val SHARE = "tend.share"
  }
}
