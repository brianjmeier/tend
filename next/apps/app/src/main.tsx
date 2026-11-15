import "./design-system.css"

import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import { realClient } from "../../../packages/client/src/real"
import type { Clock } from "../../../packages/world/src/index"
import type { Every } from "./conversation/transcript"
import { GardenApp, HOME_OPENING } from "./garden-app"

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

const dark = window.matchMedia("(prefers-color-scheme: dark)")

const followTheMachine = (): void => {
  document.documentElement.dataset.appearance = dark.matches ? "dark" : "light"
}

followTheMachine()
dark.addEventListener("change", followTheMachine)

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <GardenApp client={realClient(window.location.origin)} clock={clock} every={every} opening={HOME_OPENING} />
  </StrictMode>,
)
