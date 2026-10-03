import type { TendClientPort } from "../../../protocol/src/client"

import type { Timers } from "../../../protocol/src/timers"

export const PHONE_HEARTBEAT_MS = 15_000

export type PhonePage = EventTarget & { readonly visibilityState: DocumentVisibilityState }

export const installPhoneConnection = (options: {
  readonly client: TendClientPort
  readonly heartbeat: () => Promise<void>
  readonly page: PhonePage
  readonly browser: EventTarget
  readonly timers: Timers
}): (() => void) => {
  const { page, browser, timers } = options
  const beat = (): void => {
    void options.heartbeat().catch(() => {})
  }
  const resume = (): void => {
    if (page.visibilityState === "hidden") return
    const state = options.client.getState()
    if (
      state.status === "unavailable" &&
      (state.issue.code === "device-unpaired" || state.issue.code === "daemon-build-skew")
    ) {
      return
    }
    void options.client.retry().then(beat, () => {})
  }
  const visible = (): void => {
    if (page.visibilityState === "visible") resume()
  }
  let hasStopped = false
  const tick = (): void => {
    if (hasStopped) return
    beat()
    handle = timers.setTimeout(tick, PHONE_HEARTBEAT_MS)
  }
  let handle = timers.setTimeout(tick, PHONE_HEARTBEAT_MS)

  page.addEventListener("visibilitychange", visible)
  browser.addEventListener("pageshow", resume)
  browser.addEventListener("online", resume)
  return () => {
    if (hasStopped) return
    hasStopped = true
    timers.clearTimeout(handle)
    page.removeEventListener("visibilitychange", visible)
    browser.removeEventListener("pageshow", resume)
    browser.removeEventListener("online", resume)
  }
}
