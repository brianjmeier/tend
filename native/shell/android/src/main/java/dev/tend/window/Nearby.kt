package dev.tend.window

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import app.tauri.plugin.JSObject
import org.json.JSONArray

object Nearby {
  private const val SERVICE = "_tend._tcp"
  private val lock = Any()
  private var manager: NsdManager? = null
  private var listener: NsdManager.DiscoveryListener? = null
  private var round = 0
  private val found = mutableMapOf<String, JSObject>()
  private val waiting = ArrayDeque<NsdServiceInfo>()
  private var resolving = false

  fun look(context: Context): JSObject = synchronized(lock) {
    if (listener == null) start(context)
    val computers = JSONArray()
    found.values.sortedBy { it.getString("name") }.forEach { computers.put(it) }
    JSObject().put("kind", "searching").put("computers", computers)
  }

  fun stop() {
    val stopping = synchronized(lock) {
      val was = manager to listener
      round += 1
      manager = null
      listener = null
      found.clear()
      waiting.clear()
      resolving = false
      was
    }
    val (was, heard) = stopping
    if (was != null && heard != null) runCatching { was.stopServiceDiscovery(heard) }
  }

  private fun start(context: Context) {
    val nsd = context.applicationContext.getSystemService(Context.NSD_SERVICE) as NsdManager
    val mine = round
    val heard = object : NsdManager.DiscoveryListener {
      override fun onDiscoveryStarted(serviceType: String) {}

      override fun onDiscoveryStopped(serviceType: String) {}

      override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) = synchronized(lock) {
        if (round == mine) {
          round += 1
          listener = null
          manager = null
        }
      }

      override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}

      override fun onServiceFound(service: NsdServiceInfo) = synchronized(lock) {
        if (round != mine) return@synchronized
        waiting.add(service)
        next(nsd, mine)
      }

      override fun onServiceLost(service: NsdServiceInfo) = synchronized(lock) {
        if (round != mine) return@synchronized
        found.remove(service.serviceName)
        waiting.removeAll { it.serviceName == service.serviceName }
      }
    }
    manager = nsd
    listener = heard
    nsd.discoverServices(SERVICE, NsdManager.PROTOCOL_DNS_SD, heard)
  }

  private fun next(nsd: NsdManager, mine: Int) {
    if (resolving) return
    val service = waiting.removeFirstOrNull() ?: return
    resolving = true
    @Suppress("DEPRECATION")
    nsd.resolveService(service, object : NsdManager.ResolveListener {
      override fun onResolveFailed(failed: NsdServiceInfo, errorCode: Int) = synchronized(lock) {
        if (round != mine) return@synchronized
        resolving = false
        next(nsd, mine)
      }

      override fun onServiceResolved(resolved: NsdServiceInfo) = synchronized(lock) {
        if (round != mine) return@synchronized
        computerOf(resolved)?.let { found[resolved.serviceName] = it }
        resolving = false
        next(nsd, mine)
      }
    })
  }

  private fun computerOf(service: NsdServiceInfo): JSObject? {
    val record = service.attributes
    fun said(key: String): String? = record[key]?.toString(Charsets.UTF_8)
    val relay = said("relay") ?: return null
    val route = said("route") ?: return null
    val seal = said("seal") ?: return null
    val name = said("name")?.takeIf { it.isNotEmpty() } ?: service.serviceName
    return JSObject().put("name", name).put("relay", relay).put("route", route).put("seal", seal).put("code", said("code") == "1")
  }
}
