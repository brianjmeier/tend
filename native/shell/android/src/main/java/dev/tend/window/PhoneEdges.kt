package dev.tend.window

import android.content.res.Configuration
import android.graphics.Color
import android.os.Build
import android.view.View
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

object PhoneEdges {
  fun install(activity: MainActivity) {
    val clear = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT)
    activity.enableEdgeToEdge(statusBarStyle = clear, navigationBarStyle = clear)
    if (Build.VERSION.SDK_INT >= 29) {
      activity.window.isNavigationBarContrastEnforced = false
      activity.window.isStatusBarContrastEnforced = false
    }
    appearance(activity)
    val content = activity.findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime())
      view.setPadding(0, 0, 0, keyboard.bottom)
      insets
    }
  }

  fun appearance(activity: MainActivity) {
    val mode = activity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
    val light = mode != Configuration.UI_MODE_NIGHT_YES
    val controller = WindowCompat.getInsetsController(activity.window, activity.window.decorView)
    controller.isAppearanceLightStatusBars = light
    controller.isAppearanceLightNavigationBars = light
  }

  // Older WebViews leave the CSS safe areas at zero. Only the page reserves space for the system bars.
  fun watch(webView: WebView) {
    ViewCompat.setOnApplyWindowInsetsListener(webView) { view, insets ->
      publish(webView, insets)
      ViewCompat.onApplyWindowInsets(view, insets)
    }
    ViewCompat.requestApplyInsets(webView)
  }

  fun apply(webView: WebView) {
    ViewCompat.getRootWindowInsets(webView)?.let { publish(webView, it) }
  }

  private fun publish(webView: WebView, insets: WindowInsetsCompat) {
    val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
    val script = """
      (() => {
        const root = document.documentElement
        if (!root) return
        const sides = {top: ${bars.top}, right: ${bars.right}, bottom: ${bars.bottom}, left: ${bars.left}}
        for (const [side, pixels] of Object.entries(sides)) {
          root.style.setProperty('--android-' + side, pixels / window.devicePixelRatio + 'px')
        }
      })()
    """.trimIndent()
    webView.evaluateJavascript(script, null)
  }
}
