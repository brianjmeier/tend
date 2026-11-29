import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent } from "@testing-library/react"

import { PageId, RegionId } from "../../../../../../packages/protocol/src/index"
import { manualClock } from "../../../../../../packages/world/src/fake"
import type { Data } from "../../../../../../packages/view/src/index"
import { fixture, FIXTURE_NOW } from "../../../../../../packages/view/src/fake"
import { GARDEN_IN_VIEW } from "../../live"
import { windowOf } from "../../window"
import { showsOf, type Shows } from "../../shows"
import { fakeStored } from "../../../stored/fake"
import type { Box } from "../../../transcript/scroll"
import { drawnWith, portsFor, SEEN_SEATS, UNSCRIPTED, windowFactsOn } from "../../../../test-support/descriptions/ports"
import { recordedPresses, MOSS_GARDEN } from "../../../../test-support/descriptions/seen-live"
import { fakeScroll } from "../../../../test-support/scroll"
import { fakeVisibility } from "../../../../test-support/visibility"

afterEach(cleanup)

const BOARD = 'root = Stack("stack", [Conversation("Talk", [Regions()])])'

const NOTES_AT = "2026-11-11T11:20:00.000Z"

const CANVAS = RegionId.spelled("canvas")

const withNotes = (): Data => {
  const data = fixture()
  return { ...data, drawn: [...data.drawn, { by: MOSS_GARDEN, region: CANVAS, view: { kind: "page", tendy: MOSS_GARDEN, page: PageId.spelled("rounding-notes") }, made: { kind: "tendy", tendy: MOSS_GARDEN }, at: NOTES_AT }] }
}

const NOTHING: Box = { x: 0, y: 0, width: 0, height: 0 }

const BOXES: Readonly<Record<string, Box>> = { plan: { x: 0, y: 0, width: 600, height: 200 }, canvas: { x: 0, y: 700, width: 600, height: 200 } }

const drawnShowing = async (shows: Shows) => {
  const stored = fakeStored()
  await stored.write(`tend.canvas.seen.${MOSS_GARDEN}`, { plan: "2026-11-11T11:18:00.000Z", canvas: `${NOTES_AT}#1` })
  const scroll = fakeScroll()
  scroll.wide = 1000
  scroll.tall = 600
  scroll.extent = { width: 600, height: 900 }
  scroll.boxOf = (element) => BOXES[element.getAttribute("data-card") ?? element.getAttribute("data-region-part") ?? element.getAttribute("data-page-part") ?? ""] ?? NOTHING
  const ports = {
    ...portsFor({ data: withNotes(), now: FIXTURE_NOW, here: MOSS_GARDEN, inView: GARDEN_IN_VIEW }, recordedPresses(UNSCRIPTED).presses, () => {}),
    window: windowOf({ ...windowFactsOn(UNSCRIPTED, []), scroll, timers: manualClock(0), visibility: fakeVisibility(), stored, shows }),
    seats: { ...SEEN_SEATS, beside: { ...SEEN_SEATS.beside, drawn: () => () => {} } },
  }
  const view = drawnWith(BOARD, ports)
  await act(async () => {})
  return view
}

type View = Awaited<ReturnType<typeof drawnShowing>>

const cameraOf = (view: View) => {
  const world = view.container.querySelector<HTMLElement>("[data-board-column]")!
  const [x, y, scale] = (world.style.transform.match(/-?[\d.]+(e-?\d+)?/g) ?? []).map(Number)
  return { x: Math.round(x! * 1000) / 1000, y: Math.round(y! * 1000) / 1000, scale: Math.round(scale! * 1000) / 1000 }
}

const outlinedIn = (view: View): readonly string[] => [...view.container.querySelectorAll("[data-region-part].outline-accent")].map((one) => one.getAttribute("data-region-part")!)

const focusedCard = (): string | null => (document.activeElement instanceof HTMLElement ? document.activeElement.getAttribute("data-card") : null)

test("a card wished for before its garden is drawn is brought wholly into the open part and marked as a card link marks it once the canvas has it, and the wish is taken", async () => {
  const shows = showsOf()
  shows.want({ tendy: MOSS_GARDEN, region: CANVAS })
  const view = await drawnShowing(shows)
  expect([cameraOf(view), outlinedIn(view), focusedCard(), shows.wanted(MOSS_GARDEN)]).toEqual([{ x: 44, y: -344, scale: 1 }, ["canvas"], "canvas", null])
})

test("with the garden already drawn, a wish only moves its canvas to the card and marks it", async () => {
  const shows = showsOf()
  const view = await drawnShowing(shows)
  const before = [cameraOf(view), outlinedIn(view)]
  act(() => shows.want({ tendy: MOSS_GARDEN, region: CANVAS }))
  expect([before, cameraOf(view), outlinedIn(view), shows.wanted(MOSS_GARDEN)]).toEqual([[{ x: 24, y: 24, scale: 1 }, []], { x: 44, y: -344, scale: 1 }, ["canvas"], null])
})

test("a canvas zoomed out past the size at which a card counts as seen is brought back to 100 % before the card is brought in", async () => {
  const shows = showsOf()
  const view = await drawnShowing(shows)
  ;["Zoom out to 75 %", "Zoom out to 67 %", "Zoom out to 50 %", "Zoom out to 33 %"].forEach((name) => fireEvent.click(view.getByRole("button", { name })))
  act(() => shows.want({ tendy: MOSS_GARDEN, region: CANVAS }))
  expect([cameraOf(view).scale, outlinedIn(view)]).toEqual([1, ["canvas"]])
})

test("a wish for a card the garden does not hold moves nothing, marks nothing and says nothing, and is dropped when the garden is left", async () => {
  const shows = showsOf()
  const gone = RegionId.spelled("gone")
  shows.want({ tendy: MOSS_GARDEN, region: gone })
  const view = await drawnShowing(shows)
  const shown = [cameraOf(view), outlinedIn(view), view.queryAllByRole("status").length, shows.wanted(MOSS_GARDEN)]
  view.unmount()
  expect([shown, shows.wanted(MOSS_GARDEN)]).toEqual([[{ x: 24, y: 24, scale: 1 }, [], 0, gone], null])
})
