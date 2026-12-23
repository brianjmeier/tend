package dev.tend.window

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri

object Releases {
  private val PAGE = Regex("^(v(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)|candidate-[0-9a-f]{8})$")

  private fun repository(context: Context): String = context.getString(R.string.tend_releases)

  fun published(context: Context): Boolean = repository(context).isNotEmpty()

  fun open(context: Context, page: String) {
    require(PAGE.matches(page)) { "$page is not a page of Tend's releases" }
    require(published(context)) { "this build of the app does not say where Tend is published" }
    val opened = Intent(Intent.ACTION_VIEW, Uri.parse("https://github.com/${repository(context)}/releases/tag/$page")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try {
      context.startActivity(opened)
    } catch (missing: ActivityNotFoundException) {
      throw IllegalArgumentException("no app on this phone opens web pages")
    }
  }
}
