import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, within } from "@testing-library/react"

import { fixture, FIXTURE_NOW } from "../../../../../../packages/view/src/fake"
import { GARDEN_IN_VIEW } from "../../live"
import { windowOf } from "../../window"
import { drawnWith, portsFor, SEEN_SEATS, UNSCRIPTED, windowFactsOn } from "../../../../test-support/descriptions/ports"
import { recordedPresses, MOSS_GARDEN } from "../../../../test-support/descriptions/seen-live"
import { boxHeightPx, PHONE_LIGHT } from "../../../../test-support/drawn-style"
import { fakeScroll } from "../../../../test-support/scroll"

afterEach(cleanup)

const BOARD = [
  'root = Stack("stack", [talk])',
  'talk = Conversation("Talk", [asks, work, plan])',
  'asks = Asks("own")',
  'work = Tendies("Working here")',
  'plan = Card([Title("The order of the projects"), Markdown("1. Mossfield\\n2. Bramblegate")])',
].join("\n")

const TALL_NOTE = 3000

const drawnOn = (width: number, tall: number) => {
  const scroll = fakeScroll()
  scroll.wide = width
  scroll.tall = tall
  scroll.placeOf = (element) => (element.hasAttribute("data-board-column") ? { width: Number.parseFloat(element.style.width), height: TALL_NOTE } : null)
  const beside = { ...SEEN_SEATS.beside, drawn: () => () => {} }
  const ports = { ...portsFor({ data: fixture(), now: FIXTURE_NOW, here: MOSS_GARDEN, inView: GARDEN_IN_VIEW }, recordedPresses(UNSCRIPTED).presses, () => {}), window: windowOf({ ...windowFactsOn(UNSCRIPTED, []), scroll }), seats: { ...SEEN_SEATS, beside } }
  return { view: drawnWith(BOARD, ports), scroll }
}

type View = ReturnType<typeof drawnOn>["view"]

const columnOf = (view: View) => view.container.querySelector<HTMLElement>("[data-board-column]")!

const cameraOf = (view: View) => {
  const [x, y, scale] = (columnOf(view).style.transform.match(/-?[\d.]+(e-?\d+)?/g) ?? []).map(Number)
  return { x: Math.round(x! * 1000) / 1000, y: Math.round(y! * 1000) / 1000, scale: Math.round(scale! * 1000) / 1000 }
}

const opened = (view: View): void => void fireEvent.click(view.container.querySelector<HTMLElement>("[data-tendy-press]")!)

const roomOf = (view: View) => [columnOf(view).style.width, columnOf(view).dataset.room]

const BUBBLE_AT_1440 = Math.round((1440 - 32) / 3)

test("the board's column is as wide as the canvas less 24 px each side, never a fixed 720 px, so the board opens at 100 % on a phone as on a wide screen", () => {
  const wide = drawnOn(1000, 600).view
  const wideRoom = [roomOf(wide), cameraOf(wide)]
  cleanup()
  const phone = drawnOn(380, 700).view
  expect([wideRoom, [roomOf(phone), cameraOf(phone)]]).toEqual([
    [["952px", "one"], { x: 24, y: 24, scale: 1 }],
    [["332px", "one"], { x: 24, y: 24, scale: 1 }],
  ])
})

test("where the room holds a note and Working here side by side, 1134 px, the column says so, and below it the parts stack", () => {
  const sides = [1440, 1134, 1133].map((width) => {
    const { view } = drawnOn(width, 800)
    const room = roomOf(view)
    cleanup()
    return room
  })
  expect(sides).toEqual([
    ["1392px", "both"],
    ["1086px", "both"],
    ["1085px", "one"],
  ])
})

test("an open conversation narrows the room by the bubble's width, so nothing on the board is under it, Fit uses that room, and folding it gives the room back", () => {
  const { view } = drawnOn(1440, 900)
  opened(view)
  const open = roomOf(view)
  fireEvent.wheel(view.container.querySelector("[data-conversation]")!, { deltaX: 0, deltaY: 40, deltaMode: 0, ctrlKey: true, clientX: 300, clientY: 300 })
  fireEvent.click(view.getByRole("button", { name: "Fit the widest card across the canvas, from the top" }))
  const fitted = cameraOf(view)
  opened(view)
  expect([open, fitted, roomOf(view)]).toEqual([[`${1440 - BUBBLE_AT_1440 - 16 - 48}px`, "one"], { x: 24, y: 24, scale: 1 }, ["1392px", "both"]])
})

test("on a phone the open conversation is a sheet below, so the room keeps the whole width", () => {
  const { view } = drawnOn(380, 700)
  opened(view)
  expect(roomOf(view)).toEqual(["332px", "one"])
})

test("on a phone every press inside the board is drawn at least 40 px tall, since the board opens at 100 %", () => {
  const { view } = drawnOn(390, 800)
  const presses = within(columnOf(view)).getAllByRole("button").filter((press) => press.getAttribute("tabindex") !== "-1")
  const drawn = presses.map((press) => [press.textContent, boxHeightPx(press, PHONE_LIGHT) * cameraOf(view).scale >= 40])
  expect([presses.length > 0, drawn.filter(([, tall]) => !tall)]).toEqual([true, []])
})

test("with a note taller than the view the camera settles: after two frames nothing on the canvas changes, with the conversation open and closed, at 390, 1120 and 1440", async () => {
  const settles = async (width: number, talk: "open" | "closed") => {
    const { view, scroll } = drawnOn(width, 800)
    if (talk === "open") opened(view)
    await act(async () => scroll.resize())
    await act(async () => scroll.resize())
    const changes: string[] = []
    const watching = new MutationObserver((records) => records.forEach((record) => changes.push(`${record.type} ${record.attributeName ?? ""}`)))
    watching.observe(view.container.querySelector("[data-conversation]")!, { attributes: true, childList: true, subtree: true })
    await act(async () => scroll.resize())
    await act(async () => scroll.resize())
    watching.disconnect()
    const camera = cameraOf(view)
    cleanup()
    return [width, talk, camera.scale, changes]
  }
  const seen = []
  for (const width of [390, 1120, 1440]) for (const talk of ["closed", "open"] as const) seen.push(await settles(width, talk))
  expect(seen).toEqual([390, 1120, 1440].flatMap((width) => [[width, "closed", 1, []], [width, "open", 1, []]]))
})
