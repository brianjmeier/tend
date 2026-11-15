import "./design-system.css"

import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import { realClient } from "../../../packages/client/src/real"
import type { Clock } from "../../../packages/world/src/index"
import type { Every } from "./conversation/transcript"
import { GardenApp, HOME_OPENING } from "./garden-app"
import type { Outside } from "./transcript/markdown"
import type { Leaves } from "./transcript/tail-loader"
import type { ViewerClock } from "./transcript/turn-time"

const clock: Clock = {
  now: () => Date.now(),
  monotonic: () => performance.now(),
  setTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
  clearTimeout: (handle) => window.clearTimeout(handle as number),
}

const every: Every = (ms, act) => {
  const timer = window.setInterval(act, ms)
  return () => window.clearInterval(timer)
}

const outside: Outside = {
  open: (href) => void window.open(href, "_blank", "noopener,noreferrer"),
  copy: (text) => navigator.clipboard.writeText(text),
}

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)")

const leaves: Leaves = { random: () => Math.random(), still: () => reducedMotion.matches }

const { timeZone, locale } = Intl.DateTimeFormat().resolvedOptions()

const viewer: ViewerClock = { timeZone, locale }

const dark = window.matchMedia("(prefers-color-scheme: dark)")

const followTheMachine = (): void => {
  document.documentElement.dataset.appearance = dark.matches ? "dark" : "light"
}

followTheMachine()
dark.addEventListener("change", followTheMachine)

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <GardenApp client={realClient(window.location.origin)} clock={clock} every={every} opening={HOME_OPENING} viewer={viewer} outside={outside} leaves={leaves} />
  </StrictMode>,
)
