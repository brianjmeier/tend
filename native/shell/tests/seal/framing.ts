import { createElement } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"

import { Description } from "../../../../apps/app/src/descriptions/description"
import { IN_THE_WINDOW, OverlaysIn } from "../../../../apps/app/src/descriptions/place"
import { scriptedFraming, windowNonce } from "../../../../apps/app/src/regions/framing"

const drawKit = (text: string) => {
  const holder = document.createElement("div")
  document.body.append(holder)
  const pressed: string[] = []
  const root = createRoot(holder)
  flushSync(() => root.render(createElement(OverlaysIn, { place: IN_THE_WINDOW }, createElement(Description, { text, onDo: (what: string) => void pressed.push(what) }))))
  holder.querySelector("button")?.click()
  return { holder, pressed }
}

Object.defineProperty(globalThis, "tendFraming", { value: Object.freeze({ scriptedFraming, windowNonce, drawKit }) })
