package dev.tend.window

import android.app.assist.AssistStructure
import android.content.Context
import android.os.Build
import android.text.InputType
import android.view.View
import androidx.annotation.RequiresApi

// Reads the text of the screen the person was on when they called the assistant. Android leaves out windows an app marks as secure.
@RequiresApi(Build.VERSION_CODES.O)
object Sights {
  private const val MOST_TEXT = 4096
  private const val MOST_APP = 256
  private const val DEEPEST = 200
  private val SECRET_TEXT = setOf(InputType.TYPE_TEXT_VARIATION_PASSWORD, InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD, InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD)

  fun of(context: Context, structure: AssistStructure?): Sight? {
    val from = structure?.activityComponent?.packageName ?: return null
    if (from == context.packageName) return null
    val lines = LinkedHashSet<String>()
    for (at in 0 until structure.windowNodeCount) read(structure.getWindowNodeAt(at).rootViewNode, lines, 0)
    return Sight(Text.capped(nameOf(context, from), MOST_APP), Text.capped(lines.joinToString("\n"), MOST_TEXT))
  }

  private fun nameOf(context: Context, from: String): String {
    val packages = context.packageManager
    val label = runCatching { packages.getApplicationLabel(packages.getApplicationInfo(from, 0)).toString().trim() }.getOrDefault("")
    return label.ifEmpty { from }
  }

  private fun read(node: AssistStructure.ViewNode, lines: MutableSet<String>, depth: Int) {
    if (depth > DEEPEST || node.visibility != View.VISIBLE || node.isAssistBlocked || isSecret(node)) return
    val said = (node.text?.toString()?.trim().orEmpty()).ifEmpty { node.contentDescription?.toString()?.trim().orEmpty() }
    if (said.isNotEmpty()) lines.add(said)
    for (at in 0 until node.childCount) read(node.getChildAt(at), lines, depth + 1)
  }

  private fun isSecret(node: AssistStructure.ViewNode): Boolean {
    val kind = node.inputType
    val variation = kind and InputType.TYPE_MASK_VARIATION
    val secret = when (kind and InputType.TYPE_MASK_CLASS) {
      InputType.TYPE_CLASS_TEXT -> variation in SECRET_TEXT
      InputType.TYPE_CLASS_NUMBER -> variation == InputType.TYPE_NUMBER_VARIATION_PASSWORD
      else -> false
    }
    return secret || node.htmlInfo?.attributes.orEmpty().any { it.first.equals("type", true) && it.second.equals("password", true) }
  }
}
