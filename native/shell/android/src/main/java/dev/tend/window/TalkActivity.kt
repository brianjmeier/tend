package dev.tend.window

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Build
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.ProgressBar
import android.widget.TextView

// Listens for one sentence, shows it as it is heard, and leaves it for the page to send. Closing the card sends nothing.
class TalkActivity : Activity(), RecognitionListener {
  private var recognizer: SpeechRecognizer? = null
  private var asking = false
  private var over = false
  private var onDevice = true
  // The text of the app the person called the assistant over. It goes only if they press Include, each time.
  private var offered: Sight? = null
  private var included = false
  private lateinit var heading: TextView
  private lateinit var words: TextView
  private lateinit var level: ProgressBar
  private lateinit var beside: TextView
  private lateinit var include: Button
  private lateinit var press: Button

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setContentView(R.layout.tend_talk)
    window.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
    window.setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.WRAP_CONTENT)
    window.setGravity(Gravity.BOTTOM)
    heading = findViewById(R.id.tend_talk_heading)
    words = findViewById(R.id.tend_talk_words)
    level = findViewById(R.id.tend_talk_level)
    beside = findViewById(R.id.tend_talk_beside)
    include = findViewById(R.id.tend_talk_include)
    press = findViewById(R.id.tend_talk_press)
    findViewById<Button>(R.id.tend_talk_cancel).setOnClickListener { close() }
    include.setOnClickListener {
      included = !included
      showBeside()
    }
    begin(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    begin(intent)
  }

  private fun begin(intent: Intent) {
    val app = intent.getStringExtra(APP)
    offered = if (app == null) null else Sight(app, intent.getStringExtra(TEXT).orEmpty())
    included = false
    showBeside()
    onDevice = Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(this)
    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) return listen()
    asking = true
    requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), ASKED)
  }

  override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    if (requestCode != ASKED) return
    asking = false
    if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) listen() else stopped(R.string.tend_talk_denied)
  }

  override fun onStop() {
    super.onStop()
    if (!asking) close()
  }

  override fun onDestroy() {
    over = true
    drop()
    super.onDestroy()
  }

  private fun sent(): Sight? = if (included) offered else null

  private fun showBeside() {
    val sight = offered
    include.visibility = if (sight == null) View.GONE else View.VISIBLE
    beside.visibility = if (sent() == null) View.GONE else View.VISIBLE
    if (sight == null) return
    beside.text = getString(R.string.tend_talk_beside, sight.app)
    include.text = if (included) getString(R.string.tend_talk_leave_out) else getString(R.string.tend_talk_include, sight.app)
  }

  private fun listen() {
    drop()
    if (!onDevice && !SpeechRecognizer.isRecognitionAvailable(this)) return stopped(R.string.tend_talk_none)
    words.text = ""
    level.progress = 0
    level.visibility = View.VISIBLE
    heading.setText(if (onDevice) R.string.tend_talk_listening else R.string.tend_talk_listening_through)
    press.setText(R.string.tend_talk_done)
    press.setOnClickListener { recognizer?.stopListening() }
    val made = if (onDevice && Build.VERSION.SDK_INT >= 31) SpeechRecognizer.createOnDeviceSpeechRecognizer(this) else SpeechRecognizer.createSpeechRecognizer(this)
    recognizer = made
    made.setRecognitionListener(this)
    made.startListening(
      Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true),
    )
  }

  private fun drop() {
    recognizer?.destroy()
    recognizer = null
  }

  private fun stopped(why: Int) {
    drop()
    level.visibility = View.INVISIBLE
    heading.setText(why)
    val again = why != R.string.tend_talk_denied && why != R.string.tend_talk_none
    press.setText(if (again) R.string.tend_talk_again else R.string.tend_talk_open)
    press.setOnClickListener { if (again) listen() else openTend() }
  }

  private fun close() {
    over = true
    drop()
    if (!isFinishing) finish()
  }

  private fun openTend() {
    startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    close()
  }

  private fun heardIn(results: Bundle?): String =
    results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim().orEmpty()

  override fun onReadyForSpeech(params: Bundle?) = Unit

  override fun onBeginningOfSpeech() = Unit

  override fun onRmsChanged(rmsdB: Float) {
    level.progress = ((rmsdB + 2f) * 100f / 12f).toInt().coerceIn(0, 100)
  }

  override fun onBufferReceived(buffer: ByteArray?) = Unit

  override fun onEndOfSpeech() {
    level.progress = 0
  }

  override fun onEvent(eventType: Int, params: Bundle?) = Unit

  override fun onPartialResults(partialResults: Bundle?) {
    val heard = heardIn(partialResults)
    if (!over && heard.isNotEmpty()) words.text = heard
  }

  override fun onResults(results: Bundle?) {
    if (over) return
    val heard = heardIn(results)
    if (heard.isEmpty()) return stopped(R.string.tend_talk_nothing)
    words.text = heard
    if (offered == null) return keep(heard)
    drop()
    level.visibility = View.INVISIBLE
    heading.setText(R.string.tend_talk_heard)
    press.setText(R.string.tend_talk_send)
    press.setOnClickListener { keep(heard) }
  }

  private fun keep(heard: String) {
    if (!Talks.add(this, heard, intent.getStringExtra(TO) ?: Talks.HOME, sent())) return stopped(R.string.tend_talk_full)
    openTend()
  }

  override fun onError(error: Int) {
    if (over) return
    if (onDevice && error in NOT_ON_DEVICE) {
      onDevice = false
      return listen()
    }
    stopped(
      when (error) {
        SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> R.string.tend_talk_nothing
        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> R.string.tend_talk_denied
        SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> R.string.tend_talk_offline
        else -> R.string.tend_talk_failed
      },
    )
  }

  companion object {
    private const val ASKED = 1
    private const val TO = "tend.to"
    private const val APP = "tend.app"
    private const val TEXT = "tend.text"

    // The language is not one the phone hears by itself, or its files are not on the phone yet.
    private val NOT_ON_DEVICE = setOf(12, 13)

    fun asking(context: Context, to: String, seen: Sight?): Intent {
      val intent = Intent(context, TalkActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra(TO, to)
      return if (seen == null) intent else intent.putExtra(APP, seen.app).putExtra(TEXT, seen.text)
    }
  }
}
