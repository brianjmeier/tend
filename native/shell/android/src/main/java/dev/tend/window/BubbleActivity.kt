package dev.tend.window

import android.app.Activity
import android.os.Bundle
import android.view.ViewGroup
import android.webkit.WebView
import android.widget.FrameLayout
import java.lang.ref.WeakReference

class BubbleActivity : Activity() {
  companion object {
    var garden = WeakReference<WebView>(null)
  }

  private lateinit var content: FrameLayout
  private var original: ViewGroup? = null
  private var page: WebView? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    content = FrameLayout(this)
    setContentView(content)
  }

  override fun onResume() {
    super.onResume()
    // Wry owns one webview per process. Lend the same paired page to the expanded bubble.
    val view = garden.get()
    val parent = view?.parent as? ViewGroup
    if (view == null || parent == null || (view.context as? Activity)?.isDestroyed == true) {
      Surface.pinnedIntent(this).send()
      finish()
      return
    }
    Surface.opened(this, intent)
    page = view
    original = parent
    parent.removeView(view)
    content.addView(view)
    view.onResume()
    view.requestFocus()
  }

  override fun onPause() {
    page?.let { view ->
      content.removeView(view)
      original?.addView(view)
    }
    original = null
    page = null
    super.onPause()
  }
}
