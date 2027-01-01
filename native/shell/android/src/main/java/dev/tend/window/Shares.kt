package dev.tend.window

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Process
import android.provider.OpenableColumns
import android.util.Base64
import android.webkit.MimeTypeMap
import app.tauri.plugin.JSObject
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.io.RandomAccessFile
import java.util.UUID
import java.util.concurrent.Executors

private class Refused : Exception()

private data class Shared(val id: String, val name: String, val mimeType: String, val sizeBytes: Long)

object Shares {
  const val MOST_TEXT = 32768
  const val MOST_PIECE = 262144
  private const val MOST_SHARES = 64
  private const val MOST_FILES = 8
  private const val MOST_SHARE_BYTES = 64L * 1024 * 1024
  private const val MOST_QUEUED_BYTES = 256L * 1024 * 1024
  private const val MOST_LABEL = 255
  private const val OCTETS = "application/octet-stream"
  private val ID = Regex("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
  private val MIME = Regex("^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$")
  private val admissions = Executors.newSingleThreadExecutor()
  private val pieces = Executors.newSingleThreadExecutor()
  private val waiting = HashMap<String, MutableList<(Boolean) -> Unit>>()
  private val outcomes = object : LinkedHashMap<String, Boolean>() {
    override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Boolean>?) = size > 16
  }
  private var generation = 0L

  private fun root(context: Context) = File(context.applicationContext.noBackupFilesDir, "tend-shares")

  private fun queue(prefs: SharedPreferences) = JSONArray(prefs.getString("shares", "[]"))

  fun recoverDrafts(context: Context) = synchronized(Surface.lock) {
    val prefs = Surface.prefs(context)
    val legacy = prefs.getString("talks", null) ?: return@synchronized
    val talks = runCatching { JSONArray(legacy) }.getOrDefault(JSONArray())
    val shares = queue(prefs)
    val ids = (0 until shares.length()).mapTo(mutableSetOf()) { shares.getJSONObject(it).getString("id") }
    val drafts = JSONArray()
    for (at in talks.length() - 1 downTo 0) {
      val talk = talks.optJSONObject(at) ?: continue
      val id = talk.opt("id") as? String ?: continue
      val words = talk.opt("words") as? String ?: continue
      if (ID.matches(id) && words.isNotBlank() && words.length <= MOST_TEXT && ids.add(id))
        drafts.put(JSONObject().put("id", id).put("text", words))
    }
    for (at in 0 until shares.length()) drafts.put(shares.getJSONObject(at))
    prefs.edit().remove("talks").putString("shares", drafts.toString()).commit()
  }

  private fun filesOf(entry: JSONObject): List<Shared> {
    val files = entry.optJSONArray("files") ?: return emptyList()
    return (0 until files.length()).map { at ->
      files.getJSONObject(at).let { Shared(it.getString("id"), it.getString("name"), it.getString("mimeType"), it.getLong("sizeBytes")) }
    }
  }

  fun latest(prefs: SharedPreferences): JSObject? {
    val shares = queue(prefs)
    val entry = shares.optJSONObject(shares.length() - 1) ?: return null
    val seen = JSObject().put("id", entry.getString("id")).put("text", entry.getString("text"))
    if (!entry.has("files")) return seen
    val files = JSONArray()
    for (file in filesOf(entry)) files.put(JSONObject().put("name", file.name).put("mimeType", file.mimeType).put("sizeBytes", file.sizeBytes))
    seen.put("files", files)
    return seen
  }

  fun admit(context: Context, id: String, intent: Intent, told: (Boolean) -> Unit) {
    val app = context.applicationContext
    val known = synchronized(Surface.lock) {
      val outcome = outcomes[id] ?: if (isQueued(Surface.prefs(app), id)) true else null
      if (outcome == null) {
        val first = !waiting.containsKey(id)
        waiting.getOrPut(id) { mutableListOf() }.add(told)
        if (first) {
          val at = generation
          admissions.execute { settle(id, admitted(app, id, intent, at)) }
        }
      }
      outcome
    }
    if (known != null) told(known)
  }

  fun forget(id: String, told: (Boolean) -> Unit) = synchronized(Surface.lock) { waiting[id]?.remove(told) }

  private fun settle(id: String, admitted: Boolean) {
    val listeners = synchronized(Surface.lock) {
      outcomes[id] = admitted
      waiting.remove(id).orEmpty()
    }
    listeners.forEach { it(admitted) }
  }

  private fun isQueued(prefs: SharedPreferences, id: String): Boolean {
    val shares = queue(prefs)
    return (0 until shares.length()).any { shares.getJSONObject(it).getString("id") == id }
  }

  private fun admitted(context: Context, id: String, intent: Intent, at: Long): Boolean {
    val staging = File(root(context), ".staging-$id")
    return try {
      val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString().orEmpty()
      if (text.length > MOST_TEXT) throw Refused()
      val streams = streamsOf(intent)
      if (streams.isEmpty() && text.isBlank()) throw Refused()
      val files = if (streams.isEmpty()) null else staged(context, streams, intent.type, staging)
      enqueue(context, id, text, files, staging, at)
    } catch (refused: Exception) {
      false
    } finally {
      staging.deleteRecursively()
    }
  }

  @Suppress("DEPRECATION")
  private fun streamsOf(intent: Intent): List<Uri> {
    val extras = intent.extras
    val given: List<Any?> = when (intent.action) {
      Intent.ACTION_SEND -> listOfNotNull(extras?.get(Intent.EXTRA_STREAM))
      Intent.ACTION_SEND_MULTIPLE -> (extras?.get(Intent.EXTRA_STREAM) as? List<*>) ?: if (extras?.containsKey(Intent.EXTRA_STREAM) == true) throw Refused() else emptyList()
      else -> throw Refused()
    }
    if (given.any { it !is Uri }) throw Refused()
    val clipped = intent.clipData?.let { clip -> (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri } }.orEmpty()
    val streams = given.filterIsInstance<Uri>().ifEmpty { clipped }.distinct()
    if (streams.size > MOST_FILES) throw Refused()
    return streams
  }

  private fun isReadable(context: Context, uri: Uri, own: Set<String>): Boolean {
    val authority = uri.authority ?: return false
    if (uri.scheme != ContentResolver.SCHEME_CONTENT || authority.contains('@') || authority in own) return false
    val provider = runCatching { context.packageManager.resolveContentProvider(authority, 0) }.getOrNull()
    if (provider != null && provider.packageName == context.packageName) return false
    return context.checkUriPermission(uri, Process.myPid(), Process.myUid(), Intent.FLAG_GRANT_READ_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED
  }

  private fun ownAuthorities(context: Context): Set<String> {
    @Suppress("DEPRECATION")
    val providers = context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_PROVIDERS).providers.orEmpty()
    return providers.flatMap { it.authority.orEmpty().split(';') }.toSet()
  }

  private fun staged(context: Context, streams: List<Uri>, sharedType: String?, staging: File): List<Shared> {
    val own = ownAuthorities(context)
    if (!streams.all { isReadable(context, it, own) }) throw Refused()
    val resolver = context.contentResolver
    val budget = minOf(MOST_SHARE_BYTES, MOST_QUEUED_BYTES - synchronized(Surface.lock) { queuedBytes(queue(Surface.prefs(context))) })
    val opened = mutableListOf<InputStream>()
    try {
      for (uri in streams) opened.add(resolver.openInputStream(uri) ?: throw Refused())
      staging.deleteRecursively()
      if (!staging.mkdirs()) throw Refused()
      var left = budget
      return streams.mapIndexed { at, uri ->
        val (named, declared) = describe(resolver, uri)
        if (declared != null && declared > left) throw Refused()
        val mimeType = mimeOf(resolver.getType(uri)) ?: mimeOf(sharedType) ?: OCTETS
        val file = UUID.randomUUID().toString()
        val size = copy(opened[at], File(staging, file), left)
        if (size == 0L) throw Refused()
        left -= size
        Shared(file, labelOf(named) ?: fallbackName(at, mimeType), mimeType, size)
      }
    } finally {
      opened.forEach { runCatching { it.close() } }
    }
  }

  private fun describe(resolver: ContentResolver, uri: Uri): Pair<String?, Long?> = runCatching {
    resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { row ->
      if (!row.moveToFirst()) return@use null
      val name = row.getColumnIndex(OpenableColumns.DISPLAY_NAME).takeIf { it >= 0 && !row.isNull(it) }?.let { row.getString(it) }
      val size = row.getColumnIndex(OpenableColumns.SIZE).takeIf { it >= 0 && !row.isNull(it) }?.let { row.getLong(it) }
      name to size
    }
  }.getOrNull() ?: (null to null)

  private fun copy(input: InputStream, to: File, most: Long): Long {
    var total = 0L
    FileOutputStream(to).use { out ->
      val buffer = ByteArray(65536)
      while (true) {
        val read = input.read(buffer)
        if (read < 0) break
        total += read
        if (total > most) throw Refused()
        out.write(buffer, 0, read)
      }
      out.fd.sync()
    }
    return total
  }

  private fun wellFormed(text: String): String = buildString {
    var at = 0
    while (at < text.length) {
      val char = text[at]
      val paired = char.isHighSurrogate() && at + 1 < text.length && text[at + 1].isLowSurrogate()
      when {
        paired -> append(char).append(text[at + 1]).also { at += 1 }
        char.isSurrogate() || char.isISOControl() || char == ' ' || char == ' ' -> {}
        else -> append(char)
      }
      at += 1
    }
  }

  private fun clipped(text: String): String {
    if (text.length <= MOST_LABEL) return text
    val cut = text.substring(0, MOST_LABEL)
    return if (cut.last().isHighSurrogate()) cut.dropLast(1) else cut
  }

  private fun labelOf(raw: String?): String? {
    val name = clipped(wellFormed(raw.orEmpty().substringAfterLast('/').substringAfterLast('\\')).trim()).trim()
    return name.takeUnless { it.isEmpty() || it == "." || it == ".." }
  }

  private fun mimeOf(raw: String?): String? = raw?.substringBefore(';')?.trim()?.lowercase()?.takeIf { it.length <= MOST_LABEL && MIME.matches(it) }

  private fun fallbackName(at: Int, mimeType: String): String {
    val extension = MimeTypeMap.getSingleton().getExtensionFromMimeType(mimeType)?.takeIf { Regex("^[a-z0-9]{1,16}$").matches(it) }
    return "shared-${at + 1}" + (extension?.let { ".$it" } ?: "")
  }

  private fun queuedBytes(shares: JSONArray): Long = (0 until shares.length()).sumOf { at -> filesOf(shares.getJSONObject(at)).sumOf { it.sizeBytes } }

  private fun enqueue(context: Context, id: String, text: String, files: List<Shared>?, staging: File, at: Long): Boolean = synchronized(Surface.lock) {
    val prefs = Surface.prefs(context)
    val shares = queue(prefs)
    if (isQueued(prefs, id)) return true
    if (at != generation || shares.length() >= MOST_SHARES) return false
    val entry = JSONObject().put("id", id).put("text", text)
    if (files != null) {
      if (queuedBytes(shares) + files.sumOf { it.sizeBytes } > MOST_QUEUED_BYTES) return false
      val kept = File(root(context), id)
      if (!staging.renameTo(kept)) return false
      val listed = JSONArray()
      for (file in files) listed.put(JSONObject().put("id", file.id).put("name", file.name).put("mimeType", file.mimeType).put("sizeBytes", file.sizeBytes))
      entry.put("files", listed)
      if (!prefs.edit().putString("shares", shares.put(entry).toString()).commit()) {
        kept.deleteRecursively()
        return false
      }
      return true
    }
    prefs.edit().putString("shares", shares.put(entry).toString()).commit()
  }

  fun ack(context: Context, id: String) {
    synchronized(Surface.lock) {
      val prefs = Surface.prefs(context)
      val shares = queue(prefs)
      val kept = JSONArray()
      for (at in 0 until shares.length()) shares.getJSONObject(at).takeIf { it.getString("id") != id }?.let { kept.put(it) }
      require(prefs.edit().putString("shares", kept.toString()).commit()) { "Tend could not clear this share." }
    }
    if (ID.matches(id)) admissions.execute { File(root(context), id).deleteRecursively() }
  }

  fun cleared(context: Context) {
    synchronized(Surface.lock) { generation += 1 }
    sweep(context)
  }

  fun sweep(context: Context) {
    val app = context.applicationContext
    admissions.execute {
      val queued = synchronized(Surface.lock) { queue(Surface.prefs(app)).let { shares -> (0 until shares.length()).map { shares.getJSONObject(it).getString("id") }.toSet() } }
      root(app).listFiles().orEmpty().filter { it.name !in queued }.forEach { it.deleteRecursively() }
    }
  }

  fun piece(context: Context, id: String, index: Long, offset: Long, length: Long, answer: (Result<String>) -> Unit) {
    val app = context.applicationContext
    pieces.execute { answer(runCatching { read(app, id, index, offset, length) }) }
  }

  private fun read(context: Context, id: String, index: Long, offset: Long, length: Long): String {
    require(length in 1..MOST_PIECE.toLong()) { "length must be from 1 to $MOST_PIECE" }
    require(offset >= 0) { "offset must not be negative" }
    val (file, size) = synchronized(Surface.lock) {
      val entry = queue(Surface.prefs(context)).let { shares -> (0 until shares.length()).map { shares.getJSONObject(it) }.firstOrNull { it.getString("id") == id } }
      requireNotNull(entry) { "no share with that id is waiting" }
      val files = filesOf(entry)
      require(index >= 0 && index < files.size) { "the share has no file at that index" }
      val shared = files[index.toInt()]
      require(ID.matches(id) && ID.matches(shared.id)) { "the share is not readable" }
      File(File(root(context), id), shared.id) to shared.sizeBytes
    }
    require(offset <= size - length) { "the piece reads past the end of the file" }
    val bytes = ByteArray(length.toInt())
    RandomAccessFile(file, "r").use { raf ->
      require(raf.length() == size) { "the share is not readable" }
      raf.seek(offset)
      raf.readFully(bytes)
    }
    return Base64.encodeToString(bytes, Base64.NO_WRAP)
  }
}
