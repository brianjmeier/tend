import { createElement } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"

import { Description, type Pressed } from "../../../../apps/app/src/descriptions/description"
import { IN_THE_WINDOW, OverlaysIn } from "../../../../apps/app/src/descriptions/place"
import { scriptedFraming, windowNonce } from "../../../../apps/app/src/regions/framing"
import { TimersContext, type Timers } from "../../../../apps/app/src/kit/timers"

const timers: Timers = {
  now: () => Date.now(),
  setTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
  clearTimeout: (handle) => window.clearTimeout(handle as number),
}

const drawKit = (text: string) => {
  const holder = document.createElement("div")
  document.body.append(holder)
  const pressed: string[] = []
  const root = createRoot(holder)
  flushSync(() => root.render(createElement(TimersContext.Provider, { value: timers }, createElement(OverlaysIn, { place: IN_THE_WINDOW }, createElement(Description, { text, onDo: (one: Pressed) => void pressed.push(one.what) })))))
  holder.querySelector("button")?.click()
  return { holder, pressed }
}

Object.defineProperty(globalThis, "tendFraming", { value: Object.freeze({ scriptedFraming, windowNonce, drawKit }) })
