import "./design-system.css"
import "@xterm/xterm/css/xterm.css"

import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import { realClient } from "../../../packages/client/src/real"
import { shellCommandsIn, shellIn } from "../../desktop/src/shell"
import type { Clock, Ids } from "../../../packages/world/src/index"
import type { Every } from "./conversation/transcript"
import type { FilePorts } from "./composer/attachments"
import { stashKey, type Stashes } from "./composer/stash"
import { QUIET_NOTIFIER, type Alerts, type WindowFocus } from "./asks/alerts"
import { GardenApp } from "./garden-app"
import { bindingsOf } from "./shell-bridge"
import { appearanceKept, keptAppearance } from "./settings/appearance"
import { boardOfQuery, boardWindowAddress, ownWindowOpening, OWN_WINDOW_SIZE } from "./shell/own-window"
import { revealInBrowser } from "./files/downloads"
import type { BoardWindows, Place } from "./shell/tabs"
import type { Outside } from "./transcript/markdown"
import { updatesPortOf } from "./updates/updates"
import type { Scroll } from "./transcript/scroll"
import { screensOf, type ScreenWindow } from "./screen/screen"
import type { Leaves } from "./transcript/tail-loader"
import type { ViewerClock } from "./transcript/turn-time"

const clock: Clock = {
  now: () => Date.now(),
  monotonic: () => performance.now(),
  setTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
  clearTimeout: (handle) => window.clearTimeout(handle as number),
}

const ids: Ids = { mint: () => crypto.randomUUID() }

const every: Every = (ms, act) => {
  const timer = window.setInterval(act, ms)
  return () => window.clearInterval(timer)
}

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)")

const coarse = window.matchMedia("(pointer: coarse)")

const screenWindow: ScreenWindow = {
  measure: () => {
    const seen = window.visualViewport
    return { width: window.innerWidth, height: window.innerHeight, touch: coarse.matches, settled: document.readyState === "complete", seen: { height: seen?.height ?? window.innerHeight, top: seen?.offsetTop ?? 0 } }
  },
  onChange: (changed) => {
    const seen = window.visualViewport
    window.addEventListener("load", changed)
    window.addEventListener("resize", changed)
    coarse.addEventListener("change", changed)
    seen?.addEventListener("resize", changed)
    seen?.addEventListener("scroll", changed)
    return () => {
      window.removeEventListener("load", changed)
      window.removeEventListener("resize", changed)
      coarse.removeEventListener("change", changed)
      seen?.removeEventListener("resize", changed)
      seen?.removeEventListener("scroll", changed)
    }
  },
  reveal: () => {
    const field = document.activeElement
    if (field instanceof HTMLElement && field.matches("textarea, input")) field.scrollIntoView({ block: "nearest" })
  },
}

const screens = screensOf(screenWindow, document.documentElement)

const leaves: Leaves = { random: () => Math.random(), still: () => reducedMotion.matches }

const { timeZone, locale } = Intl.DateTimeFormat().resolvedOptions()

const viewer: ViewerClock = { timeZone, locale }

const dark = window.matchMedia("(prefers-color-scheme: dark)")

const keptAt = (key: string): Place => ({
  read: () => window.localStorage.getItem(key),
  write: (text) => window.localStorage.setItem(key, text),
})

const stashes: Stashes = (tendy) => keptAt(stashKey(tendy))

const browserOutside: Outside = {
  open: (href) => void window.open(href, "_blank", "noopener,noreferrer"),
  copy: (text) => navigator.clipboard.writeText(text),
  file: async () => ({ kind: "desktop" }),
}

const browserWindows: BoardWindows = {
  open: async (tab) => {
    const address = boardWindowAddress(tab)
    const opened = window.open(`${window.location.pathname}?${address.query}`, address.name, `popup,width=${OWN_WINDOW_SIZE.width},height=${OWN_WINDOW_SIZE.height},left=${window.screenX + 120},top=${window.screenY + 120}`)
    if (opened === null) return "The browser refused to open the window."
    opened.focus()
    return null
  },
}

const { client, outside, windows, reveal, notifier } = bindingsOf(shellIn(window), { client: realClient(window.location.origin), outside: browserOutside, windows: browserWindows, reveal: revealInBrowser, notifier: QUIET_NOTIFIER }, (why) => console.error(why))

const focus: WindowFocus = {
  focused: () => document.hasFocus(),
  onFocus: (listener) => {
    window.addEventListener("focus", listener)
    return () => window.removeEventListener("focus", listener)
  },
}

const alerts: Alerts = boardOfQuery(window.location.search) === null ? { kind: "main", notifier, focus } : { kind: "none" }

const commands = shellCommandsIn(window)

const updates = commands === null || boardOfQuery(window.location.search) !== null ? null : updatesPortOf(commands)

const entries = (log: HTMLElement): readonly HTMLElement[] => [...log.querySelectorAll<HTMLElement>("[data-entry-key]")]

const rowOf = (entry: HTMLElement): number => Number(entry.dataset.entryKey)

const scroll: Scroll = {
  anchor: (log) => {
    const top = log.getBoundingClientRect().top
    const first = entries(log).find((entry) => entry.getBoundingClientRect().bottom > top)
    return first === undefined ? null : { row: rowOf(first), offset: first.getBoundingClientRect().top - top }
  },
  hold: (log, anchor) => {
    const entry = log.querySelector<HTMLElement>(`[data-entry-key="${anchor.row}"]`)
    if (entry === null) return false
    log.scrollTop += entry.getBoundingClientRect().top - log.getBoundingClientRect().top - anchor.offset
    return true
  },
  seen: (log) => {
    const box = log.getBoundingClientRect()
    return entries(log)
      .filter((entry) => {
        const at = entry.getBoundingClientRect()
        return at.bottom > box.top && at.top < box.bottom
      })
      .map(rowOf)
  },
  near: (log, within) => log.scrollTop + log.clientHeight >= log.scrollHeight - within,
  bottom: (log) => {
    log.scrollTop = log.scrollHeight
  },
  resized: (log, changed) => {
    const observer = new ResizeObserver(changed)
    observer.observe(log)
    return () => observer.disconnect()
  },
}

const files: FilePorts = {
  pick: () =>
    new Promise((resolve) => {
      const input = document.createElement("input")
      input.type = "file"
      input.multiple = true
      input.addEventListener("change", () => resolve([...(input.files ?? [])]))
      input.addEventListener("cancel", () => resolve([]))
      input.click()
    }),
  read: async (file) => new Uint8Array(await file.arrayBuffer()),
}

const opening = ownWindowOpening(window.location.search, { keptAt, windows, reload: () => window.location.reload() })

const shownAgain = (shown: () => void): void => {
  window.addEventListener("focus", shown)
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") shown()
  })
}

void keptAppearance({
  ...appearanceKept(client.call),
  machineDark: () => dark.matches,
  onMachine: (changed) => dark.addEventListener("change", changed),
  onShown: shownAgain,
  paint: (face) => {
    document.documentElement.dataset.appearance = face
  },
}).then((appearance) =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <GardenApp stashes={stashes} client={client} clock={clock} every={every} opening={opening} viewer={viewer} outside={outside} leaves={leaves} appearance={appearance} ids={ids} scroll={scroll} files={files} reveal={reveal} alerts={alerts} updates={updates} screens={screens} />
    </StrictMode>,
  ),
)
