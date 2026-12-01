import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLiveAt, MOSS_GARDEN, wrenHelpsMoss } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

test("a Need shows the question its garden's own helper asks, and its Open press opens the garden that asks", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Need("ask-cap")])', wrenHelpsMoss(fixture()), MOSS_GARDEN)
  expect(view.getByText("Safety reviewer for Moss asks: Cap per endpoint, or per plan?")).toBeTruthy()
  fireEvent.click(view.getByRole("button", { name: "Open" }))
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "tendy", tendy: TendyId.spelled("t-tidal-wren") } }])
})

test("a Need for a program's ask says what is asked, not the program's title", () => {
  const shown = wrenHelpsMoss(fixture())
  const program = { ...shown, asks: shown.asks.map((ask) => (ask.id === "ask-cap" ? { ...ask, askedBy: "program" as const, context: "Pi asks", questions: [{ ...ask.questions[0]!, question: "Go on?" }] } : ask)) }
  const { view } = drawnLiveAt('root = Stack("stack", [Need("ask-cap")])', program, MOSS_GARDEN)
  expect(view.getByText("Safety reviewer for Moss asks: Go on?")).toBeTruthy()
  expect(view.queryByText(/Pi asks/)).toBeNull()
})

test("a Need whose ask is not waiting draws one plain line and nothing to press", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Need("ask-gone")])', fixture(), MOSS_GARDEN)
  expect(view.queryByRole("button")).toBeNull()
  expect([view.getByText("That question is not waiting on you.").tagName, view.getByText("ask-gone").tagName]).toEqual(["SPAN", "CODE"])
})

test("a Need for a question asked outside its garden's own Tendy and helpers draws nothing to press", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Need("ask-cap")])', fixture(), MOSS_GARDEN)
  expect(view.queryByRole("button")).toBeNull()
})
