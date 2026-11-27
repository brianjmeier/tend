import { createElement, type ReactNode } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"

import { KIT } from "../../../../packages/kit/src/index"
import { frameFor } from "../../../../apps/app/src/frame/frame"
import { FIXTURE_NOW, linkDownFixture } from "../../../../packages/view/src/fake"
import { Description, type Pressed } from "../../../../apps/app/src/descriptions/description"
import { boardIn, GARDEN_IN_VIEW, LiveData, type Live } from "../../../../apps/app/src/descriptions/live"
import { GardenBoard } from "../../../../apps/app/src/board/board"
import { ListingKept } from "../../../../apps/app/src/regions/regions"
import { SeatsIn } from "../../../../apps/app/src/descriptions/seats"
import { KIT_HERE, KIT_SEATS, KitStandIns } from "../../../../apps/app/src/kit-page/kit-page"
import { IN_THE_BOX } from "../../../../apps/app/src/kit-page/box"
import { IN_THE_WINDOW, OverlaysIn } from "../../../../apps/app/src/descriptions/place"
import { scriptedFraming, windowNonce } from "../../../../apps/app/src/regions/framing"
import { browserClock } from "../../../../apps/app/src/browser-clock"
import { TimersContext } from "../../../../apps/app/src/kit/timers"
import { ReachContext, WINDOW_REACH } from "../../../../apps/app/src/kit/offered"
import { OwnFrame } from "../../../../apps/app/src/descriptions/frame-state"

const timers = browserClock

const drawKit = (text: string) => {
  const holder = document.createElement("div")
  document.body.append(holder)
  const pressed: string[] = []
  const root = createRoot(holder)
  flushSync(() => root.render(createElement(TimersContext.Provider, { value: timers }, createElement(OverlaysIn, { place: IN_THE_WINDOW }, createElement(Description, { text, onDo: (one: Pressed) => void pressed.push(one.what) })))))
  holder.querySelector("button")?.click()
  return { holder, pressed }
}

const CONTROLS = 'button, [role="menuitem"], [role="option"], [role="tab"], [role="radio"], [role="switch"], [role="checkbox"]'

const SQUEEZES = [360, 200] as const

const PHONES = [380, 360, 200] as const

const LONG = `${"Read every migration under db/migrations before you touch the charges table, and say which ones still read the legacy columns, ".repeat(5)}then run the one that drops them.`

const ROUNDS = 400

const nextTask = () =>
  new Promise<void>((resolve) => {
    const channel = new MessageChannel()
    channel.port1.onmessage = () => resolve()
    channel.port2.postMessage(null)
  })

const drawnInto = (holder: HTMLElement, drawing: ReactNode) => {
  const root = createRoot(holder)
  flushSync(() => root.render(createElement(TimersContext.Provider, { value: timers }, createElement(ReachContext.Provider, { value: WINDOW_REACH }, drawing))))
  return root
}

const saidBy = (element: HTMLElement): string => JSON.stringify((element.getAttribute("aria-label") ?? element.textContent ?? "").trim())

const cutControls = (box: HTMLElement, where: string): readonly string[] => {
  const edge = box.getBoundingClientRect()
  return [...box.querySelectorAll<HTMLElement>(CONTROLS)].flatMap((control) => {
    const rect = control.getBoundingClientRect()
    if (rect.width === 0 && rect.height === 0) return []
    const text = document.createRange()
    text.selectNodeContents(control)
    const words = text.getBoundingClientRect()
    const worded = text.getClientRects().length > 0
    const wider = control.scrollWidth > control.clientWidth + 1 || (worded && (words.left < rect.left - 1 || words.right > rect.right + 1))
    const outside = worded && (words.left < edge.left - 1 || words.right > edge.right + 1)
    if (wider) return [`${where}: ${saidBy(control)} is wider than its box`]
    return outside ? [`${where}: ${saidBy(control)} reaches past its part's box`] : []
  })
}

const cutShort = (box: HTMLElement, where: string): readonly string[] =>
  [...box.querySelectorAll<HTMLElement>("*")].flatMap((element) => {
    const style = getComputedStyle(element)
    const ellipsis = style.textOverflow === "ellipsis" && element.scrollWidth > element.clientWidth + 1
    const clamp = style.webkitLineClamp !== "none" && style.webkitLineClamp !== "" && element.scrollHeight > element.clientHeight + 1
    const clipped = (style.overflowX === "hidden" || style.overflowX === "clip") && element.scrollWidth > element.clientWidth + 1 && (element.textContent ?? "").trim() !== ""
    const unseen = element.getBoundingClientRect().width <= 1
    return !unseen && (ellipsis || clamp || clipped) ? [`${where}: ${saidBy(element)} is cut short`] : []
  })

const tipWhole = async (): Promise<string | null> => {
  const holder = document.createElement("div")
  holder.style.cssText = "position: fixed; right: 0; bottom: 0"
  document.body.append(holder)
  drawnInto(holder, createElement(OverlaysIn, { place: IN_THE_WINDOW }, createElement(Description, { text: `root = Stack("row", [Press("Run it", "play", @Do("${LONG}"))])`, onDo: () => {} })))
  holder.querySelector("button")?.focus()
  const shown = async (left: number): Promise<HTMLElement | null> => {
    await nextTask()
    const tip = document.querySelector<HTMLElement>('[role="tooltip"]')
    if (tip !== null && tip.getBoundingClientRect().width > 0) return tip
    return left === 0 ? null : shown(left - 1)
  }
  const tip = await shown(ROUNDS)
  if (tip === null) return "focusing a press with a long sentence showed no tooltip"
  await nextTask()
  const rect = tip.getBoundingClientRect()
  const onScreen = rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight
  const whole = tip.textContent === LONG && tip.scrollWidth <= tip.clientWidth + 1 && tip.scrollHeight <= tip.clientHeight + 1
  return onScreen && whole ? null : `the tooltip of a ${LONG.length}-character sentence sat at ${Math.round(rect.left)},${Math.round(rect.top)} to ${Math.round(rect.right)},${Math.round(rect.bottom)} in a ${innerWidth}x${innerHeight} window${whole ? "" : ", and its words were cut"}`
}

const LINED = [{ window: 1440, body: 1186, arranged: "grid" }, { window: 380, body: 380, arranged: "list" }] as const

const HOME_LIVE: Live = { data: linkDownFixture(), now: FIXTURE_NOW, here: KIT_HERE, inView: GARDEN_IN_VIEW, act: () => {} }

const spilled = (box: HTMLElement, where: string): readonly string[] =>
  [...box.querySelectorAll<HTMLElement>('[role="tree"]')].flatMap((tree) => {
    const lines = [...tree.querySelectorAll<HTMLElement>('[role="treeitem"]')]
    const outside = lines.flatMap((line) => {
      const edge = line.getBoundingClientRect()
      return [...line.querySelectorAll<HTMLElement>("[data-said]")].filter((words) => {
        const rect = words.getBoundingClientRect()
        return rect.top < edge.top - 0.5 || rect.bottom > edge.bottom + 0.5
      }).map((words) => `${where}: the words ${saidBy(words)} spill out of their line`)
    })
    const over = lines.slice(1).flatMap((line, at) => (lines[at]!.getBoundingClientRect().bottom > line.getBoundingClientRect().top + 0.5 ? [`${where}: ${saidBy(lines[at]!)} overlaps ${saidBy(line)}`] : []))
    return [...outside, ...over]
  })

const measureKit = async () => {
  const holder = document.createElement("div")
  holder.style.cssText = "position: absolute; left: 0; top: 0; display: flex; flex-direction: column; gap: 24px"
  document.body.append(holder)
  const boxes = [...KIT.flatMap((part) => SQUEEZES.map((width) => ({ where: `${part.name} at ${width} px`, width, height: "auto", text: part.sample.text }))), ...PHONES.map((width) => ({ where: `the frame at ${width} px`, width, height: "820px", text: frameFor(WINDOW_REACH.offered) }))]
  drawnInto(
    holder,
    createElement(
      LiveData,
      { live: HOME_LIVE },
      createElement(
        SeatsIn,
        { seats: KIT_SEATS },
        createElement(
          KitStandIns,
          null,
          createElement(
            OverlaysIn,
            { place: IN_THE_BOX },
            [
              ...boxes.map((box) => createElement("div", { key: box.where, "data-box": box.where, style: { width: `${box.width}px`, height: box.height } }, createElement(OwnFrame, null, createElement(Description, { text: box.text, onDo: () => {} })))),
              ...LINED.map(({ window, body, arranged }) => createElement("div", { key: window, "data-box": `Home's board in a ${window} px window`, style: { width: `${body}px` } }, createElement(ListingKept, { current: null }, createElement(GardenBoard, { board: boardIn(HOME_LIVE)!, onAct: () => {}, seat: null, onSeat: () => {}, arranged })))),
            ],
          ),
        ),
      ),
    ),
  )
  await document.fonts.ready
  await nextTask()
  const drawn = [...holder.querySelectorAll<HTMLElement>("[data-box]")]
  const cut = drawn.flatMap((box) => [...cutControls(box, box.dataset.box ?? ""), ...cutShort(box, box.dataset.box ?? ""), ...spilled(box, box.dataset.box ?? "")])
  const controls = drawn.reduce((count, box) => count + box.querySelectorAll(CONTROLS).length, 0)
  const problems = holder.querySelectorAll("[data-problems]").length
  holder.remove()
  return { samples: drawn.length, controls, problems, cut, tip: await tipWhole() }
}

Object.defineProperty(globalThis, "tendFraming", { value: Object.freeze({ scriptedFraming, windowNonce, drawKit, measureKit }) })
