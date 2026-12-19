package dev.tend.window

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri

object Releases {
  private val VERSION = Regex("^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$")

  private fun repository(context: Context): String = context.getString(R.string.tend_releases)

  fun published(context: Context): Boolean = repository(context).isNotEmpty()

  fun open(context: Context, version: String) {
    require(VERSION.matches(version)) { "$version is not a version of Tend" }
    require(published(context)) { "this build of the app does not say where Tend is published" }
    val page = Intent(Intent.ACTION_VIEW, Uri.parse("https://github.com/${repository(context)}/releases/tag/v$version")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try {
      context.startActivity(page)
    } catch (missing: ActivityNotFoundException) {
      throw IllegalArgumentException("no app on this phone opens web pages")
    }
  }
}
