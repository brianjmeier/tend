import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLive, drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const names = (view: ReturnType<typeof drawnLive>["view"]): readonly string[] => view.getAllByRole("article").map((plot) => within(plot).getByRole("heading").textContent ?? "")

test("Plots shows each garden growing directly inside the garden in view as a plot, and nothing deeper or beside", () => {
  const { view } = drawnLive('root = Stack("stack", [Plots("Growing here", "cards")])', fixture())
  expect(view.getByRole("heading", { name: "Growing here" })).toBeTruthy()
  expect(names(view)).toEqual(["moss", "fern"])
  cleanup()
  const inside = drawnLiveAt('root = Stack("stack", [Plots("Growing here", "cards")])', fixture(), TendyId.spelled("t-moss")).view
  expect(names(inside)).toEqual(["tidal wren", "quiet heron", "dusk otter", "reed"])
})

test("each plot carries one line per question waiting inside it, at the plot's own level, and the plot itself steps in", () => {
  const { view, seen } = drawnLive('root = Stack("stack", [Plots("Growing here", "cards")])', fixture())
  const moss = within(view.getAllByRole("article")[0]!)
  expect(moss.getAllByRole("button", { name: / asks: / }).map((one) => one.textContent)).toEqual(["tidal wren asks: Cap per endpoint, or per plan?", "calm moth asks: Let calm-moth run bun install?"])
  fireEvent.click(moss.getByRole("button", { name: "moss" }))
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "tendy", tendy: TendyId.spelled("t-moss") } }])
})

test("the person switches the plots between cards and rows, starting where the description says, and that tells nobody", () => {
  const { view, seen } = drawnLive('root = Stack("stack", [Plots("Growing here", "rows")])', fixture())
  const shown = () => view.container.querySelector("[data-plots]")?.getAttribute("data-plots")
  expect([shown(), view.getByRole("radio", { name: "Rows" }).getAttribute("aria-checked")]).toEqual(["rows", "true"])
  fireEvent.click(view.getByRole("radio", { name: "Cards" }))
  expect([shown(), seen.said, seen.acts]).toEqual(["cards", [], []])
})

test("a garden with nothing growing inside says so", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Plots("Growing here", "cards")])', fixture(), TendyId.spelled("t-reed"))
  expect(view.getByText("Nothing grows here yet.")).toBeTruthy()
})

test("cards fill the room at the plot's own width, as many across as fit", () => {
  const { view } = drawnLive('root = Stack("stack", [Plots("Growing here", "cards")])', fixture())
  expect(view.container.querySelector("[data-plots]")!.className.split(" ")).toContain("grid-cols-[repeat(auto-fill,minmax(min(var(--container-plot),100%),1fr))]")
})
