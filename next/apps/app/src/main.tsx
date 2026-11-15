import "./design-system.css"

import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import { realClient } from "../../../packages/client/src/real"
import { Page } from "./page"
import type { Every } from "./transcript"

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
    <Page client={realClient(window.location.origin)} every={every} />
  </StrictMode>,
)
