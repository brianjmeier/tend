import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const MOSS = TendyId.spelled("t-moss")

const columns = (view: ReturnType<typeof drawnLiveAt>["view"]) =>
  [...view.container.querySelectorAll("[data-column]")].map((column) => [column.getAttribute("data-column"), [...column.querySelectorAll("article h3")].map((name) => name.textContent)])

test("Tendies sets each Tendy working directly inside the garden in view in the column of its state, one that waits on the person or holds something that does first", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Tendies("Working here")])', fixture(), MOSS)
  expect(view.getByRole("heading", { name: "Working here" })).toBeTruthy()
  expect(columns(view)).toEqual([
    ["needs", ["tidal wren", "quiet heron"]],
    ["idle", ["dusk otter", "reed"]],
  ])
  expect(within(view.container.querySelector('[data-column="needs"]') as HTMLElement).getByRole("heading", { name: "Needs you 2" })).toBeTruthy()
})

test("a card's need line opens where the question arises, and its Step in steps into that Tendy's garden", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Tendies("Working here")])', fixture(), MOSS)
  const heron = within(view.getAllByRole("article")[1]!)
  fireEvent.click(heron.getByRole("button", { name: "calm moth needs a decision from you" }))
  fireEvent.click(heron.getByRole("button", { name: "Step in" }))
  expect(seen.acts).toEqual([
    { kind: "open", subject: { kind: "tendy", tendy: TendyId.spelled("t-calm-moth") } },
    { kind: "open", subject: { kind: "tendy", tendy: TendyId.spelled("t-quiet-heron") } },
  ])
})

test("a garden with no Tendy working in it says so", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Tendies("Working here")])', fixture(), TendyId.spelled("t-reed"))
  expect(view.getByText("No Tendy works here yet.")).toBeTruthy()
})
