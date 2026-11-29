import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, within } from "@testing-library/react"

import type { TendyId } from "../../../../../../packages/protocol/src/index"
import type { Data } from "../../../../../../packages/view/src/index"
import { FIXTURE_NOW, fixture } from "../../../../../../packages/view/src/fake"
import { GARDEN_IN_VIEW } from "../../live"
import { windowOf } from "../../window"
import { drawnWith, portsFor, SEEN_SEATS, talkShownFor, UNSCRIPTED, windowFactsOn } from "../../../../test-support/descriptions/ports"
import { recordedPresses, MOSS_GARDEN } from "../../../../test-support/descriptions/seen-live"
import { fakeScroll } from "../../../../test-support/scroll"

afterEach(cleanup)

const TALK = 'root = Stack("stack", [Conversation("Talk", [Title("The plan")])])'

const MOSS_STANDS = (): Data => ({ ...fixture(), tendies: fixture().tendies.map((tendy) => (tendy.id === MOSS_GARDEN ? { ...tendy, standing: { kind: "set", line: "Walking the beds before the frost", at: "2026-11-11T11:27:00.000Z" } } : tendy)) })

const drawnAt = (width: number, data: Data) => {
  const scroll = fakeScroll()
  scroll.wide = width
  const drawnBeside: TendyId[] = []
  const beside = { talk: talkShownFor, shown: () => false, drawn: (tendy: TendyId) => (drawnBeside.push(tendy), () => {}) }
  const ports = { ...portsFor({ data, now: FIXTURE_NOW, here: MOSS_GARDEN, inView: GARDEN_IN_VIEW }, recordedPresses(UNSCRIPTED).presses, () => {}), window: windowOf({ ...windowFactsOn(UNSCRIPTED, []), scroll }), seats: { ...SEEN_SEATS, beside } }
  return { view: drawnWith(TALK, ports), scroll, drawnBeside }
}

test("at 720px and wider it holds what it holds beside the garden's conversation, and says the conversation is drawn beside", () => {
  const { view, drawnBeside } = drawnAt(720, fixture())
  const column = view.container.querySelector<HTMLElement>("[data-talk-column]")!
  expect([within(column).getByText(`Talk with ${MOSS_GARDEN}`) !== null, column.getAttribute("aria-label"), view.container.querySelector("[data-board-column]")!.textContent, drawnBeside]).toEqual([true, "Talk", "The plan", [MOSS_GARDEN]])
})

test("narrower than 720px it holds only what it holds, and draws the conversation again when its room grows", async () => {
  const { view, scroll, drawnBeside } = drawnAt(719, fixture())
  expect([view.container.querySelector("[data-talk-column]"), view.container.querySelector("[data-board-column]")!.textContent, drawnBeside]).toEqual([null, "The plan", []])
  scroll.wide = 900
  await act(async () => scroll.resize())
  expect([view.container.querySelector("[data-talk-column]") !== null, drawnBeside]).toEqual([true, [MOSS_GARDEN]])
})

test("its conversation takes the room left under it, and follows that room when only the height changes", async () => {
  const { view, scroll } = drawnAt(900, fixture())
  scroll.room = 700
  await act(async () => scroll.resize())
  const column = view.container.querySelector<HTMLElement>("[data-talk-column]")!
  const tall = column.style.height
  scroll.room = 300
  await act(async () => scroll.resize())
  expect([tall, column.style.height]).toEqual(["660px", "420px"])
})

test("the conversation beside opens on a line with its Tendy's small picture, where it stands and how long ago", () => {
  const { view } = drawnAt(900, MOSS_STANDS())
  const column = view.container.querySelector<HTMLElement>("[data-talk-column]")!
  const first = column.firstElementChild as HTMLElement
  expect([first.hasAttribute("data-standing"), first.textContent, first.querySelector("[data-sprite]") !== null]).toEqual([true, "Walking the beds before the frost · 3m ago", true])
})

test("with no standing the conversation's first line says its Tendy's state words", () => {
  const { view } = drawnAt(900, fixture())
  expect(view.container.querySelector("[data-talk-column] [data-standing]")!.textContent).toMatch(/^Working · .+ · 5 Tendies$/)
})

test("narrower than 720px the conversation is not on screen, so it draws no standing", () => {
  const { view } = drawnAt(719, MOSS_STANDS())
  expect(view.container.querySelector("[data-standing]")).toBeNull()
})
