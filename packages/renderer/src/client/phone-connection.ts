import type { TendClientPort } from "../../../protocol/src/client"

export const PHONE_HEARTBEAT_MS = 15_000

type IntervalTimers = {
  readonly setInterval: (callback: () => void, ms: number) => unknown
  readonly clearInterval: (handle: unknown) => void
}

const browserTimers: IntervalTimers = {
  setInterval: (callback, ms) => setInterval(callback, ms),
  clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
}

/** Reopens a phone's stream as soon as a suspended page returns and keeps
 * the daemon's device liveness separate from the board's viewer presence. */
export const installPhoneConnection = (options: {
  readonly client: TendClientPort
  readonly heartbeat: () => Promise<void>
  readonly page?: Document
  readonly browser?: Window
  readonly timers?: IntervalTimers
}): (() => void) => {
  const page = options.page ?? document
  const browser = options.browser ?? window
  const timers = options.timers ?? browserTimers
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
  const interval = timers.setInterval(beat, PHONE_HEARTBEAT_MS)

  page.addEventListener("visibilitychange", visible)
  browser.addEventListener("pageshow", resume)
  browser.addEventListener("online", resume)
  return () => {
    timers.clearInterval(interval)
    page.removeEventListener("visibilitychange", visible)
    browser.removeEventListener("pageshow", resume)
    browser.removeEventListener("online", resume)
  }
}
