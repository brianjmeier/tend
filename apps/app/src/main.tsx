import "./design-system.css"
import "@xterm/xterm/css/xterm.css"

import { StrictMode, type ReactElement } from "react"
import { createRoot } from "react-dom/client"

import type { Client } from "../../../packages/client/src/index"
import { realClient } from "../../../packages/client/src/real"
import { WIRE_MARK } from "../../../packages/protocol/src/wire"
import { deviceNameOf, phoneWordsFor } from "../../../packages/view/src/phone-line"
import { shellCommandsIn, shellIn, trayIn } from "../../desktop/src/shell"
import { systemCryptography } from "../../../packages/world/src/crypto"
import { VERSION_PIN } from "../../../packages/world/src/install"
import { realLines } from "../../../packages/world/src/real-line"
import { browserClock } from "./browser-clock"
import type { Ids } from "../../../packages/world/src/index"
import type { Every } from "./conversation/transcript"
import type { FilePorts } from "./composer/attachments"
import { stashKey, type Stashes } from "./composer/stash"
import { QUIET_NOTIFIER, type Alerts, type WindowFocus } from "./asks/alerts"
import { GardenApp } from "./garden-app"
import { bindingsOf, type Bindings, type Shell } from "./shell-bridge"
import { devPhoneShell } from "./phone/dev-shell"
import { PAIRING_KEY, storageKeep } from "./phone/keep"
import { startNotes, storageKeeps } from "./regions/starts"
import { PhoneApp, type Links } from "./phone/phone-app"
import type { GardenReach } from "./kit/offered"
import { pageFor, PHONE_SHOWN, shownIn, startOf, WINDOW_SHOWN } from "./phone/start"
import type { Opening } from "./shell/tabs"
import type { Appearances } from "./settings/appearance"
import type { UpdatesPort } from "./updates/updates"
import { appearanceKept, keptAppearance } from "./settings/appearance"
import { boardOfQuery, boardWindowAddress, ownWindowOpening, OWN_WINDOW_SIZE } from "./shell/own-window"
import { revealInBrowser } from "./files/downloads"
import type { BoardWindows, Place } from "./shell/tabs"
import type { Outside } from "./transcript/markdown"
import { updatesPortOf } from "./updates/updates"
import { keptOverlay, overlayKept, overlayShellOf, type OverlaySwitch } from "./overlay/switch"
import { OverlayApp } from "./overlay/overlay-app"
import type { Scroll } from "./transcript/scroll"
import type { Visibility } from "./transcript/visibility"
import { screensOf, type ScreenWindow } from "./screen/screen"
import type { Leaves } from "./transcript/tail-loader"
import type { ViewerClock } from "./transcript/turn-time"

const clock = browserClock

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

const starts = startNotes(storageKeeps(window.localStorage))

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

const browserBindings = (client: Client): Bindings => ({ client, outside: browserOutside, windows: browserWindows, reveal: revealInBrowser, notifier: QUIET_NOTIFIER })

const focus: WindowFocus = {
  focused: () => document.hasFocus(),
  onFocus: (listener) => {
    window.addEventListener("focus", listener)
    return () => window.removeEventListener("focus", listener)
  },
}

const alertsOf = (notifier: Bindings["notifier"]): Alerts => (boardOfQuery(window.location.search) === null ? { kind: "main", notifier, focus } : { kind: "none" })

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
  width: (element) => element.getBoundingClientRect().width,
  size: (element) => {
    const box = element.getBoundingClientRect()
    return { width: box.width, height: box.height }
  },
}

const visibility: Visibility = {
  watch: (changed) => {
    const seen = (): void => changed(document.visibilityState === "hidden" ? "hidden" : "shown")
    document.addEventListener("visibilitychange", seen)
    return () => document.removeEventListener("visibilitychange", seen)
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

const paintedOn = (shownAgain: Links["shown"]) => ({
  machineDark: () => dark.matches,
  onMachine: (changed: () => void) => dark.addEventListener("change", changed),
  onShown: (shown: () => void) => void shownAgain(shown),
  paint: (face: string) => {
    document.documentElement.dataset.appearance = face
  },
})

const openingFor = (windows: BoardWindows): Opening => ownWindowOpening(window.location.search, { keptAt, windows, reload: () => window.location.reload() })

const garden = (bindings: Bindings, opening: Opening, appearance: Appearances, updates: UpdatesPort | null, overlay: OverlaySwitch | null, reach: GardenReach) => (
  <GardenApp
    stashes={stashes}
    starts={starts}
    client={bindings.client}
    clock={clock}
    every={every}
    opening={opening}
    viewer={viewer}
    outside={bindings.outside}
    leaves={leaves}
    appearance={appearance}
    ids={ids}
    scroll={scroll}
    visibility={visibility}
    files={files}
    reveal={bindings.reveal}
    alerts={alertsOf(bindings.notifier)}
    updates={updates}
    overlay={overlay}
    screens={screens}
    reach={reach}
  />
)

const drawn = (page: ReactElement): void => createRoot(document.getElementById("root")!).render(<StrictMode>{page}</StrictMode>)

const startWindow = async (shell: Shell | null, reach: GardenReach): Promise<void> => {
  const bindings = bindingsOf(shell, browserBindings(realClient(window.location.origin)), (why) => console.error(why))
  const commands = shell === null ? null : shellCommandsIn(window)
  const main = shell !== null && boardOfQuery(window.location.search) === null
  const updates = commands === null || !main ? null : updatesPortOf(commands)
  const appearance = await keptAppearance({ ...appearanceKept(bindings.client.call), ...paintedOn(shownIn(window, WINDOW_SHOWN)) })
  const overlay = shell === null || !main ? null : await keptOverlay({ ...overlayKept(bindings.client.call), ...overlayShellOf(shell), onShown: (shown) => void shownIn(window, WINDOW_SHOWN)(shown) })
  drawn(garden(bindings, openingFor(bindings.windows), appearance, updates, overlay, reach))
}

const startOverlay = async (shell: Shell): Promise<void> => {
  const said = (why: unknown): void => console.error(why)
  const client = bindingsOf(shell, browserBindings(realClient(window.location.origin)), said).client
  const tray = trayIn(window, said)
  await keptAppearance({ ...appearanceKept(client.call), ...paintedOn(shownIn(window, WINDOW_SHOWN)) })
  if (tray === null) return
  document.documentElement.dataset.overlay = ""
  drawn(<OverlayApp client={client} clock={clock} ids={ids} viewer={viewer} leaves={leaves} scroll={scroll} visibility={visibility} files={files} stashes={stashes} tray={tray} />)
}

const startPhone = async (links: Links): Promise<void> => {
  const named = deviceNameOf(navigator.userAgent, navigator.maxTouchPoints)
  const { appearance: followed } = phoneWordsFor(named.device)
  const appearance = await keptAppearance({ read: async () => null, write: async () => followed, ...paintedOn(links.shown) })
  const opening = openingFor(browserWindows)
  drawn(
    <PhoneApp
      keep={storageKeep(window.localStorage, PAIRING_KEY)}
      reach={{ lines: realLines, crypto: systemCryptography, clock }}
      ours={{ wire: WIRE_MARK, version: VERSION_PIN }}
      named={named}
      links={links}
      clock={clock}
      every={every}
      garden={(client, reach) => garden(browserBindings(client), opening, appearance, null, null, reach)}
    />,
  )
}

const devServer = (import.meta as ImportMeta & { readonly env?: { readonly DEV?: boolean } }).env?.DEV === true

void startOf(shellIn(window) ?? devPhoneShell(window.location.search, devServer), shownIn(window, PHONE_SHOWN)).then((start) => pageFor(start, { phone: startPhone, window: startWindow, overlay: startOverlay }, window.location.search))
