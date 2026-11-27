import { createElement, type ReactNode } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"

import { KIT } from "../../../../packages/kit/src/index"
import type { Call } from "../../../../packages/client/src/index"
import { LadderName, ProgramName } from "../../../../packages/protocol/src/index"
import { frameFor } from "../../../../apps/app/src/frame/frame"
import { FIXTURE_NOW, linkDownFixture } from "../../../../packages/view/src/fake"
import { answersOn } from "../../../../apps/app/src/answers"
import { pressesOf } from "../../../../apps/app/src/descriptions/acts"
import { NOTHING_COVERED } from "../../../../apps/app/src/descriptions/covered"
import { portsOf, Surface, type Ports, type Pressed } from "../../../../apps/app/src/descriptions/description"
import { boardIn, GARDEN_IN_VIEW, LiveData, type Moment } from "../../../../apps/app/src/descriptions/live"
import { ListingKept, type Listing } from "../../../../apps/app/src/descriptions/listing"
import { IN_THE_WINDOW, OverlaysIn, type Place } from "../../../../apps/app/src/descriptions/place"
import { Surfacing } from "../../../../apps/app/src/descriptions/room"
import { SeatsIn } from "../../../../apps/app/src/descriptions/seats"
import { startNotes } from "../../../../apps/app/src/descriptions/starts"
import { WindowGiven, type WindowPorts } from "../../../../apps/app/src/descriptions/window"
import type { RoutesOffered } from "../../../../apps/app/src/descriptions/parts/routefield/routefield"
import { GardenBoard } from "../../../../apps/app/src/board/board"
import type { Drafting } from "../../../../apps/app/src/comments/book"
import { KIT_HERE, KIT_SEATS } from "../../../../apps/app/src/kit-page/kit-page"
import { IN_THE_BOX } from "../../../../apps/app/src/kit-page/box"
import type { FoldersOn } from "../../../../apps/app/src/kit/folder-picker"
import { WINDOW_REACH } from "../../../../apps/app/src/kit/offered"
import { pageBook } from "../../../../apps/app/src/pages/book"
import { scriptedFraming, windowNonce } from "../../../../apps/app/src/descriptions/region-kinds/framing"
import { browserClock } from "../../../../apps/app/src/browser-clock"
import { browserScroll, browserVisibility } from "../../../../apps/app/src/browser-window"
import { NO_TENDY_REFS } from "../../../../apps/app/src/transcript/tendy-refs"

const timers = browserClock

const NO_DAEMON = "The seal bed has no daemon."

const noDaemon: Call = () => Promise.reject(new Error(NO_DAEMON))

const NO_DRAFTS: Drafting = { book: { drafts: [], unsent: new Map(), sends: new Map() }, add: () => {}, reword: () => {}, remove: () => {}, keepUnsent: () => {}, send: () => {}, retry: () => {} }

const kept = new Map<string, string>()

const WINDOW: WindowPorts = {
  granted: WINDOW_REACH,
  timers,
  words: { open: () => {}, copy: () => Promise.reject(new Error(NO_DAEMON)), file: async () => ({ kind: "refused", why: NO_DAEMON }), notice: () => {}, tendies: NO_TENDY_REFS, machine: null },
  comments: { drafting: NO_DRAFTS, threads: [], waiting: [], whoOf: (hand) => hand.kind, now: FIXTURE_NOW, viewer: { timeZone: "UTC", locale: "en-US" }, aim: null, aimAt: () => {}, spend: () => {} },
  downloads: null,
  scroll: browserScroll,
  visibility: browserVisibility,
  pages: pageBook(noDaemon),
  startNotes: startNotes((key) => ({ read: () => kept.get(key) ?? null, write: (text) => (kept.set(key, text), { kind: "written" }), clear: () => void kept.delete(key) })),
}

const FOLDERS: FoldersOn = {
  kind: "on",
  where: "the seal bed",
  browse: async (at) => ({ kind: "read", listing: { at: at ?? "/Users/reed", folders: ["notes", "shop", "work"], known: ["/Users/reed/work/shop"] } }),
}

const ROUTES: RoutesOffered = {
  picks: { kind: "read", pickable: { entries: [{ name: ProgramName.spelled("pi"), kind: "pi", on: true, models: null, accounts: [] }], ladders: [LadderName.spelled("cheap"), LadderName.spelled("strong")] } },
  ladders: "each",
  host: { now: FIXTURE_NOW, viewer: { timeZone: "UTC", locale: "en-US" }, recents: { read: async () => [], note: () => {} } },
  onSettings: () => {},
}

const NO_FOLDS: Listing = { current: null, folds: new Map(), fold: () => {} }

const HOME: Moment = { data: linkDownFixture(), now: FIXTURE_NOW, here: KIT_HERE, inView: GARDEN_IN_VIEW }

const PRESSES = pressesOf(() => {}, answersOn(noDaemon))

const portsIn = (place: Place, toTendy: (pressed: Pressed) => void): Ports =>
  portsOf(WINDOW, {
    live: HOME,
    presses: PRESSES,
    toTendy,
    seats: KIT_SEATS,
    place,
    covered: NOTHING_COVERED,
    frame: { kind: "own" },
    offers: { folders: FOLDERS, routes: ROUTES },
    surfaces: { conversation: () => null },
    arranged: "grid",
    footRoom: 0,
    listing: NO_FOLDS,
    renaming: null,
  })

const drawKit = (text: string) => {
  const holder = document.createElement("div")
  document.body.append(holder)
  const pressed: string[] = []
  const root = createRoot(holder)
  flushSync(() => root.render(createElement(Surface, { text, ports: portsIn(IN_THE_WINDOW, (one) => void pressed.push(one.what)) })))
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
  flushSync(() => root.render(drawing))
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
  drawnInto(holder, createElement(Surface, { text: `root = Stack("row", [Press("Run it", "play", @Do("${LONG}"))])`, ports: portsIn(IN_THE_WINDOW, () => {}) }))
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
  const boxed = portsIn(IN_THE_BOX, () => {})
  const board = boardIn({ ...HOME, act: PRESSES.send })!
  drawnInto(holder, [
    ...boxes.map((box) => createElement("div", { key: box.where, "data-box": box.where, style: { width: `${box.width}px`, height: box.height } }, createElement(Surface, { text: box.text, ports: boxed }))),
    ...LINED.map(({ window, body, arranged }) =>
      createElement(
        "div",
        { key: window, "data-box": `Home's board in a ${window} px window`, style: { width: `${body}px` } },
        createElement(WindowGiven, {
          window: WINDOW,
          children: createElement(LiveData, {
            live: { ...HOME, act: PRESSES.send },
            children: createElement(SeatsIn, {
              seats: KIT_SEATS,
              children: createElement(OverlaysIn, {
                place: IN_THE_BOX,
                children: createElement(ListingKept, { current: null, children: createElement(Surfacing.Provider, { value: boxed.surfaces }, createElement(GardenBoard, { board, presses: PRESSES, seat: null, onSeat: () => {}, arranged })) }),
              }),
            }),
          }),
        }),
      ),
    ),
  ])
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
