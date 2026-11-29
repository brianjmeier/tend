import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { FIXTURE_NOW, fixture } from "../../../../../../packages/view/src/fake"
import type { Data } from "../../../../../../packages/view/src/index"
import { GARDEN_IN_VIEW } from "../../live"
import { UNSTORED, type Talking } from "../../seats"
import { windowOf } from "../../window"
import { drawnWith, portsFor, SEEN_SEATS, talkShownFor, UNSCRIPTED, windowFactsOn } from "../../../../test-support/descriptions/ports"
import { MOSS_GARDEN, recordedPresses } from "../../../../test-support/descriptions/seen-live"
import { fakeScroll } from "../../../../test-support/scroll"
import type { Json } from "../../../../../../packages/protocol/src/index"
import type { Stored, StoredRead } from "../../../stored/stored"

afterEach(cleanup)

const ALONE = 'root = Stack("stack", [Tendy()])'

const NOTHING_WAITS = (): Data => {
  const data = fixture()
  return { ...data, asks: [], waiting: [], deletions: [], tendies: data.tendies.map((one) => ({ ...one, proposedName: null })) }
}

const drawnAt = (width: number, tall: number, data: Data, stored: Stored = UNSTORED) => {
  const scroll = fakeScroll()
  scroll.wide = width
  scroll.tall = tall
  const talks = new Map<TendyId, Talking>()
  const beside = {
    stored,
    talk: talkShownFor,
    drawn: (tendy: TendyId, talking: Talking) => {
      talks.set(tendy, talking)
      return () => {
        if (talks.get(tendy) === talking) talks.delete(tendy)
      }
    },
  }
  const ports = { ...portsFor({ data, now: FIXTURE_NOW, here: MOSS_GARDEN, inView: GARDEN_IN_VIEW }, recordedPresses(UNSCRIPTED).presses, () => {}), window: windowOf({ ...windowFactsOn(UNSCRIPTED, []), scroll }), seats: { ...SEEN_SEATS, beside } }
  const view = drawnWith(ALONE, ports)
  return { view, scroll, talks }
}

type View = ReturnType<typeof drawnAt>["view"]

const tendyOf = (view: View) => view.container.querySelector<HTMLButtonElement>("[data-tendy-press]")!

const bubbleOf = (view: View) => view.container.querySelector<HTMLElement>("[data-bubble]")

const sizeOf = (view: View) => [bubbleOf(view)!.style.width, bubbleOf(view)!.style.height]

const step = (view: View) => fireEvent.click(view.getByRole("button", { name: /^Make it (bigger|smaller)$/ }))

test("folded, only the garden's Tendy stands in the corner: its picture, as a press that says the whole action and its key", () => {
  const { view } = drawnAt(1000, 600, NOTHING_WAITS())
  const tendy = tendyOf(view)
  expect([tendy.getAttribute("aria-label"), tendy.getAttribute("aria-expanded"), tendy.querySelector("[data-sprite]") !== null, bubbleOf(view), view.container.querySelector("[data-waits-dot]")]).toEqual(["Say something to Moss (S)", "false", true, null, null])
})

test("the Tendy's words show as a tooltip when it takes the keyboard's focus", async () => {
  const { view } = drawnAt(1000, 600, NOTHING_WAITS())
  fireEvent.focus(tendyOf(view))
  expect((await view.findByRole("tooltip")).textContent).toBe("Say something to Moss (S)")
})

test("something in the garden waiting on the person puts the one dot on its Tendy", () => {
  const { view } = drawnAt(1000, 600, fixture())
  expect(tendyOf(view).querySelector("[data-waits-dot]")?.className).toContain("bg-waits")
})

test("pressing the Tendy opens its bubble: where it stands first, then the conversation; pressing it again folds it", () => {
  const { view } = drawnAt(1000, 600, NOTHING_WAITS())
  fireEvent.click(tendyOf(view))
  const bubble = bubbleOf(view)!
  expect([tendyOf(view).getAttribute("aria-label"), tendyOf(view).getAttribute("aria-expanded"), bubble.firstElementChild!.querySelector("[data-standing]") !== null, bubble.textContent!.includes("Talk with t-moss")]).toEqual(["Fold Moss's bubble (Esc)", "true", true, true])
  fireEvent.click(tendyOf(view))
  expect([bubbleOf(view), tendyOf(view).getAttribute("aria-label")]).toEqual([null, "Say something to Moss (S)"])
})

test("the bubble first opens at reading size, a third of its room and its whole height", () => {
  const { view } = drawnAt(1000, 600, NOTHING_WAITS())
  fireEvent.click(tendyOf(view))
  expect(sizeOf(view)).toEqual(["323px", "512px"])
})

test("the step press goes through reading size, wide and tall and the whole pane, says Make it smaller there, and then brings back the composer alone and the last exchange", () => {
  const { view } = drawnAt(1000, 600, NOTHING_WAITS())
  fireEvent.click(tendyOf(view))
  const seen: string[][] = []
  const words: string[] = []
  ;[1, 2, 3, 4, 5].forEach(() => {
    words.push(view.getByRole("button", { name: /^Make it (bigger|smaller)$/ }).getAttribute("aria-label")!)
    step(view)
    seen.push(sizeOf(view))
  })
  expect([words, seen]).toEqual([
    ["Make it bigger", "Make it bigger", "Make it bigger", "Make it smaller", "Make it bigger"],
    [["400px", "512px"], ["645px", "512px"], ["968px", "512px"], ["400px", "0px"], ["400px", "205px"]],
  ])
})

test("a drag on the free corner grows the bubble up and to the left by the pointer's travel, the top edge only its height and the left edge only its width", () => {
  const { view } = drawnAt(1000, 600, NOTHING_WAITS())
  fireEvent.click(tendyOf(view))
  ;[1, 2, 3, 4].forEach(() => step(view))
  const drag = (grip: string, by: number) => {
    const handle = view.container.querySelector<HTMLElement>(`[data-grip="${grip}"]`)!
    fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientX: 500, clientY: 500 })
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 500 - by, clientY: 500 - by })
    fireEvent.pointerUp(handle, { pointerId: 1, clientX: 500 - by, clientY: 500 - by })
    return sizeOf(view)
  }
  expect([drag("corner", 100), drag("top", 50), drag("side", 50)]).toEqual([
    ["500px", "100px"],
    ["500px", "150px"],
    ["550px", "150px"],
  ])
})

test("on a phone the bubble takes the pane's width, opens on the whole screen, and steps to the composer alone and to half the screen, with one grip on its top edge", () => {
  const { view } = drawnAt(388, 700, NOTHING_WAITS())
  fireEvent.click(tendyOf(view))
  const opened = sizeOf(view)
  step(view)
  const alone = sizeOf(view)
  step(view)
  expect([opened, alone, sizeOf(view), [...view.container.querySelectorAll("[data-grip]")].map((grip) => grip.getAttribute("data-grip"))]).toEqual([["356px", "612px"], ["356px", "0px"], ["356px", "306px"], ["top"]])
})

test("the bubble's size follows the pane, kept as shares of it", async () => {
  const { view, scroll } = drawnAt(1000, 600, NOTHING_WAITS())
  fireEvent.click(tendyOf(view))
  step(view)
  scroll.wide = 1432
  scroll.tall = 900
  await act(async () => scroll.resize())
  expect(sizeOf(view)).toEqual(["579px", "812px"])
})

test("Esc in the bubble folds it and gives the keyboard back to the Tendy", () => {
  const { view } = drawnAt(1000, 600, NOTHING_WAITS())
  fireEvent.click(tendyOf(view))
  fireEvent.keyDown(bubbleOf(view)!, { key: "Escape" })
  expect([bubbleOf(view), document.activeElement]).toEqual([null, tendyOf(view)])
})

test("the garden's keys reach the bubble: talk opens it, and a fold is offered only while it is open", () => {
  const { view, talks } = drawnAt(1000, 600, NOTHING_WAITS())
  const folded = talks.get(MOSS_GARDEN)!.fold
  act(() => talks.get(MOSS_GARDEN)!.open())
  const open = bubbleOf(view) !== null
  const fold = talks.get(MOSS_GARDEN)!.fold
  act(() => fold!())
  expect([folded, open, bubbleOf(view)]).toEqual([null, true, null])
})

test("with no conversation handed in, as on a page that is not a garden, no Tendy stands in the corner", () => {
  const scroll = fakeScroll()
  const ports = { ...portsFor({ data: fixture(), now: FIXTURE_NOW, here: MOSS_GARDEN, inView: GARDEN_IN_VIEW }, recordedPresses(UNSCRIPTED).presses, () => {}), window: windowOf({ ...windowFactsOn(UNSCRIPTED, []), scroll }) }
  const view = drawnWith(ALONE, { ...ports, seats: { ...SEEN_SEATS, beside: { talk: null, drawn: () => () => {}, stored: UNSTORED } } })
  expect(view.container.querySelector("[data-tendy-press]")).toBeNull()
})

const heldStore = (writing: string | null) => {
  const heard: ((read: StoredRead) => void)[] = []
  const written: (readonly [string, Json | null])[] = []
  const stored: Stored = {
    read: () => new Promise(() => {}),
    write: async (key, value) => {
      written.push([key, value])
      return writing
    },
    follow: (key, told) => {
      written.push([`follow ${key}`, null])
      heard.push(told)
      return () => {}
    },
  }
  const answer = (read: StoredRead) => act(() => heard.forEach((told) => told(read)))
  return { stored, written, answer }
}

const KEPT_OPEN = { open: true, width: 0.5, height: 0.25 }

test("the bubble shows folded until the store answers for its garden, then as the person left it", () => {
  const { stored, written, answer } = heldStore(null)
  const { view } = drawnAt(1000, 600, NOTHING_WAITS(), stored)
  const before = [bubbleOf(view), tendyOf(view).getAttribute("aria-expanded"), written]
  answer({ kind: "read", value: KEPT_OPEN })
  expect([before, sizeOf(view)]).toEqual([[null, "false", [["follow tend.bubble.t-moss", null]]], ["484px", "128px"]])
})

test("opening, stepping and folding the bubble each keep its fold and its size, as shares, under its garden's key", () => {
  const { stored, written, answer } = heldStore(null)
  const { view } = drawnAt(1000, 600, NOTHING_WAITS(), stored)
  answer({ kind: "read", value: null })
  fireEvent.click(tendyOf(view))
  step(view)
  fireEvent.click(tendyOf(view))
  expect(written.slice(1)).toEqual([
    ["tend.bubble.t-moss", { open: true, width: 1 / 3, height: 1 }],
    ["tend.bubble.t-moss", { open: true, width: 400 / 968, height: 1 }],
    ["tend.bubble.t-moss", { open: false, width: 400 / 968, height: 1 }],
  ])
})

test("a drag shows the size as it goes and keeps it once, where the pointer lets go", () => {
  const { stored, written, answer } = heldStore(null)
  const { view } = drawnAt(1000, 600, NOTHING_WAITS(), stored)
  answer({ kind: "read", value: KEPT_OPEN })
  const handle = view.container.querySelector<HTMLElement>('[data-grip="corner"]')!
  fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientX: 500, clientY: 500 })
  fireEvent.pointerMove(handle, { pointerId: 1, clientX: 450, clientY: 450 })
  fireEvent.pointerMove(handle, { pointerId: 1, clientX: 400, clientY: 400 })
  const shown = sizeOf(view)
  fireEvent.pointerUp(handle, { pointerId: 1, clientX: 400, clientY: 400 })
  expect([shown, written.length]).toEqual([["584px", "228px"], 2])
})

test("what another window keeps for the garden's bubble is shown here as it is heard", () => {
  const { stored, answer } = heldStore(null)
  const { view } = drawnAt(1000, 600, NOTHING_WAITS(), stored)
  answer({ kind: "read", value: KEPT_OPEN })
  const open = bubbleOf(view) !== null
  answer({ kind: "read", value: { ...KEPT_OPEN, open: false } })
  expect([open, bubbleOf(view)]).toEqual([true, null])
})

test("a store that refuses leaves the bubble working in this window and says nothing of it", async () => {
  const { stored, answer } = heldStore("The store is not reachable.")
  const { view } = drawnAt(1000, 600, NOTHING_WAITS(), stored)
  answer({ kind: "refused", why: "The store is not reachable." })
  fireEvent.click(tendyOf(view))
  step(view)
  await act(async () => {})
  expect([sizeOf(view), view.container.textContent!.includes("not reachable"), view.queryByRole("alert")]).toEqual([["400px", "512px"], false, null])
})
