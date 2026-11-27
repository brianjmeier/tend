import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLive, drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

test("Out steps from the garden in view to the garden around it", () => {
  const { view, seen } = drawnLiveAt('root = Stack("row", [Out("Out")])', fixture(), TendyId.spelled("t-quiet-heron"))
  fireEvent.click(view.getByRole("button", { name: "Out" }))
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "tendy", tendy: TendyId.spelled("t-moss") } }])
})

test("at Home there is nowhere out to go", () => {
  const { view } = drawnLive('root = Stack("row", [Out("Out")])', fixture())
  expect((view.getByRole("button", { name: "Out" }) as HTMLButtonElement).disabled).toBe(true)
})

test("where the Shell is narrow the top row holds the sidebar's press, where you are and Out, in that order, and the rest of the bar wraps after them", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Shell([Sidebar("Gardens", [Text("A row")]), Bar("top", [Path("Where you are"), Next("Next that needs you"), Out("Out"), Jump("Jump")]), Text("Body")])])', fixture(), TendyId.spelled("t-quiet-heron"))
  const orderOf = (element: Element): string => element.className.split(" ").find((one) => one.startsWith("@max-[720px]/shell:order-")) ?? "none"
  const top = view.container.querySelector<HTMLElement>("[data-shell-top]")!
  const out = view.getByRole("button", { name: "Out" }).parentElement!
  expect([orderOf(top.querySelector("[data-shell-unfold]")!), orderOf(view.getByRole("navigation", { name: "Where you are" })), orderOf(out), orderOf(view.getByRole("button", { name: /^Next/ }))]).toEqual(["@max-[720px]/shell:order-[-3]", "@max-[720px]/shell:order-[-2]", "@max-[720px]/shell:order-[-1]", "none"])
})
