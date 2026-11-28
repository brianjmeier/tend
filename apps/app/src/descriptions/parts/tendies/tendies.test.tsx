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
    ["needs", ["Linden", "Rowan", "Thistle"]],
    ["idle", ["Willow"]],
  ])
  expect(within(view.container.querySelector('[data-column="needs"]') as HTMLElement).getByRole("heading", { name: "Needs you 3" })).toBeTruthy()
})

test("a card that holds a question from a Tendy inside it carries it in a need box saying who asks, whose Open goes to where it arose, with no Step in beside it", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Tendies("Working here")])', fixture(), MOSS)
  const heron = within(view.getAllByRole("article")[1]!)
  const need = heron.getByText("Maple asks: Let Maple run bun install?").closest("[data-need]") as HTMLElement
  expect(heron.queryByRole("button", { name: "Step in" })).toBeNull()
  fireEvent.click(heron.getByRole("button", { name: "Rowan" }))
  seen.acts.splice(0)
  fireEvent.click(within(need).getByRole("button", { name: "Open" }))
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "tendy", tendy: TendyId.spelled("t-calm-moth") } }])
})

test("a card with nothing waiting is itself the press into its garden, named by its Tendy, with no Step in row", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Tendies("Working here")])', fixture(), MOSS)
  const otter = within(view.getAllByRole("article")[3]!)
  expect(otter.queryByRole("button", { name: "Step in" })).toBeNull()
  fireEvent.click(otter.getByRole("button", { name: "Willow" }))
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "tendy", tendy: TendyId.spelled("t-dusk-otter") } }])
})

test("a card's own question is the box's whole text, without its own name again; a name it proposes is a box too", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Tendies("Working here")])', fixture(), MOSS)
  const boxes = (at: number) => [...view.getAllByRole("article")[at]!.querySelectorAll("[data-need]")].map((box) => box.textContent)
  expect([boxes(0), boxes(2)]).toEqual([["Cap per endpoint, or per plan?Open"], ["Proposes the name “rate limiter”Open", "Rename Thistle was refused on devbox: t-reed has ended on devboxOpen"]])
})

test("a card's line is its Tendy's own state, short and quiet, without its column's word", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Tendies("Working here")])', fixture(), MOSS)
  const line = (at: number) => view.getAllByRole("article")[at]!.querySelector("p")!
  expect([line(0).textContent, line(1).textContent, line(3).textContent]).toEqual(["3h · Home's machine", "Waits for spec · 3h · Home's machine", "3h · Home's machine"])
  expect(line(0).className.split(" ")).toContain("text-muted")
})

test("a garden with no Tendy working in it draws nothing", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Tendies("Working here")])', fixture(), TendyId.spelled("t-reed"))
  expect([view.queryByRole("region", { name: "Working here" }), view.container.textContent]).toEqual([null, ""])
})

test("a card's need box carries the alert glyph, not a small dot", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Tendies("Working here")])', fixture(), MOSS)
  const box = view.getAllByRole("article")[0]!.querySelector("[data-need]")!
  expect([box.querySelector("[data-alert-mark]") !== null, box.querySelector("[data-state]")]).toEqual([true, null])
})

test("the columns are laid on the plots' own grid, so each is a plot wide and they sit at the left, not stretched across the paper", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Tendies("Working here")])', fixture(), MOSS)
  const grid = view.container.querySelector("[data-column]")!.parentElement!.className.split(" ")
  expect([grid.includes("grid-cols-[repeat(auto-fill,minmax(min(var(--container-plot),100%),1fr))]"), grid.some((name) => name.includes("auto-cols-fr"))]).toEqual([true, false])
})
