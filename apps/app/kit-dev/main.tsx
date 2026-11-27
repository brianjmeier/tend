import "../src/design-system.css"

import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import { KitPage } from "../src/kit-page/kit-page"
import { browserClock } from "../src/browser-clock"
import { TimersContext } from "../src/kit/timers"

const timers = browserClock

const appearance = new URLSearchParams(location.search).get("appearance")
if (appearance === "dark" || appearance === "light") document.documentElement.dataset.appearance = appearance

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TimersContext.Provider value={timers}>
      <KitPage />
    </TimersContext.Provider>
  </StrictMode>,
)
