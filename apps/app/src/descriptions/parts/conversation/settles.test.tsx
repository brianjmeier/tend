import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent } from "@testing-library/react"

import { PageId, RegionId } from "../../../../../../packages/protocol/src/index"
import { manualClock } from "../../../../../../packages/world/src/fake"
import type { Data } from "../../../../../../packages/view/src/index"
import { fixture, FIXTURE_NOW } from "../../../../../../packages/view/src/fake"
import { GARDEN_IN_VIEW } from "../../live"
import { windowOf } from "../../window"
import { showsOf } from "../../shows"
import { fakeStored } from "../../../stored/fake"
import type { Box } from "../../../transcript/scroll"
import { drawnWith, portsFor, SEEN_SEATS, UNSCRIPTED, windowFactsOn } from "../../../../test-support/descriptions/ports"
import { recordedPresses, MOSS_GARDEN } from "../../../../test-support/descriptions/seen-live"
import { fakeScroll } from "../../../../test-support/scroll"
import { fakeVisibility } from "../../../../test-support/visibility"

afterEach(cleanup)

const BOARD = 'root = Stack("stack", [Conversation("Talk", [Regions()])])'

const CANVAS = RegionId.spelled("canvas")

const TALL_CARD: Box = { x: 0, y: 0, width: 720, height: 1800 }

const NOTHING: Box = { x: 0, y: 0, width: 0, height: 0 }

const withTallCard = (): Data => {
  const data = fixture()
  return { ...data, drawn: [{ by: MOSS_GARDEN, region: CANVAS, view: { kind: "page", tendy: MOSS_GARDEN, page: PageId.spelled("rounding-notes") }, made: { kind: "tendy", tendy: MOSS_GARDEN }, at: "2026-11-11T11:20:00.000Z" }] }
}

const cameraOf = (container: HTMLElement): string => container.querySelector<HTMLElement>("[data-board-column]")!.style.transform

const zoomOut = (container: HTMLElement): HTMLButtonElement | null => [...container.querySelectorAll<HTMLButtonElement>("button[aria-label^='Zoom out to']")].find((press) => press.getAttribute("aria-disabled") !== "true") ?? null

test("a card taller than the open part of the board, wished for with the conversation open, leaves the camera still at every zoom from 100 % to 50 %", async () => {
  const shows = showsOf()
  const scroll = fakeScroll()
  scroll.wide = 815
  scroll.tall = 540
  scroll.extent = { width: 720, height: 1800 }
  scroll.boxOf = (element) => (element.getAttribute("data-card") === "canvas" ? TALL_CARD : NOTHING)
  const ports = {
    ...portsFor({ data: withTallCard(), now: FIXTURE_NOW, here: MOSS_GARDEN, inView: GARDEN_IN_VIEW }, recordedPresses(UNSCRIPTED).presses, () => {}),
    window: windowOf({ ...windowFactsOn(UNSCRIPTED, []), scroll, timers: manualClock(0), visibility: fakeVisibility(), stored: fakeStored(), shows }),
    seats: { ...SEEN_SEATS, beside: { ...SEEN_SEATS.beside, drawn: () => () => {} } },
  }
  const view = drawnWith(BOARD, ports)
  await act(async () => {})
  fireEvent.click(view.container.querySelector<HTMLButtonElement>("[data-tendy-press]")!)
  const seen: string[] = []
  const settledAt = (): readonly [string, string] => {
    act(() => shows.want({ tendy: MOSS_GARDEN, region: CANVAS }))
    const placed = cameraOf(view.container)
    act(() => scroll.resize())
    return [placed, cameraOf(view.container)]
  }
  const first = settledAt()
  seen.push(first[1])
  const steps: (readonly [string, string])[] = [first]
  Array.from({ length: 6 }).forEach(() => {
    const press = zoomOut(view.container)
    if (press === null || /scale\(0\.[0-4]/.test(cameraOf(view.container))) return
    fireEvent.click(press)
    steps.push(settledAt())
  })

  expect(steps.length).toBeGreaterThan(3)
  expect(steps.filter(([placed, after]) => placed !== after)).toEqual([])
})
