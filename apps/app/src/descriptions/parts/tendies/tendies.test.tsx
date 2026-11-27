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

test("a card that holds a question carries it in a need box whose Open goes to where it arose, with no Step in beside it", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Tendies("Working here")])', fixture(), MOSS)
  const heron = within(view.getAllByRole("article")[1]!)
  const need = heron.getByText("Let calm-moth run bun install?").closest("[data-need]") as HTMLElement
  expect([within(need).getByText("calm moth asks") !== null, heron.queryByRole("button", { name: "Step in" })]).toEqual([true, null])
  fireEvent.click(within(need).getByRole("button", { name: "Open" }))
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "tendy", tendy: TendyId.spelled("t-calm-moth") } }])
})

test("a card with nothing waiting keeps its Step in", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Tendies("Working here")])', fixture(), MOSS)
  const otter = within(view.getAllByRole("article")[2]!)
  fireEvent.click(otter.getByRole("button", { name: "Step in" }))
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "tendy", tendy: TendyId.spelled("t-dusk-otter") } }])
})

test("a garden with no Tendy working in it says so", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Tendies("Working here")])', fixture(), TendyId.spelled("t-reed"))
  expect(view.getByText("No Tendy works here yet.")).toBeTruthy()
})
