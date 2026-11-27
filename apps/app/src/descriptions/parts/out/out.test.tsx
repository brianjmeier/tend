import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { PHONE_CALLS } from "../../../../../../packages/protocol/src/phone"
import { EVERY_CALL, offeredBy, type Offered } from "../../../../../../packages/view/src/offered"
import { drawnLive, drawnLiveAt } from "../../../../test-support/descriptions/seen-live"
import { frameFor } from "../../../frame/frame"

afterEach(cleanup)

test("Out steps from the garden in view to the garden around it", () => {
  const { view, seen } = drawnLiveAt('root = Stack("row", [Out("Out")])', fixture(), TendyId.spelled("t-quiet-heron"))
  fireEvent.click(view.getByRole("button", { name: "Out" }))
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "tendy", tendy: TendyId.spelled("t-moss") } }])
})

test("at Home there is nowhere out to go, so Out is not drawn at all, for the eye or a screen reader", () => {
  const { view } = drawnLive('root = Stack("row", [Out("Out")])', fixture())
  expect([view.queryByRole("button", { name: "Out", hidden: true }) === null, view.container.textContent]).toEqual([true, ""])
})

test("the frame's top bar holds Out inside a garden and not at Home, on the Mac and through the relay alike", () => {
  const topOf = (offered: Offered, at: TendyId | null): readonly string[] => {
    const { view } = at === null ? drawnLive(frameFor(offered), fixture()) : drawnLiveAt(frameFor(offered), fixture(), at)
    const names = [...view.container.querySelector("[data-shell-top]")!.querySelectorAll("button")].map((button) => button.getAttribute("aria-label") ?? button.textContent ?? "")
    cleanup()
    return names.filter((name) => name.startsWith("Out"))
  }
  const phone = offeredBy((name) => PHONE_CALLS.has(name))
  const mac = offeredBy(EVERY_CALL)
  expect([topOf(mac, null), topOf(phone, null), topOf(mac, TendyId.spelled("t-moss")), topOf(phone, TendyId.spelled("t-moss"))]).toEqual([[], [], ["OutEsc"], ["OutEsc"]])
})

test("where the Shell is narrow the top row holds the sidebar's press, where you are and Out, in that order, and the rest of the bar wraps after them", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Shell([Sidebar("Gardens", [Text("A row")]), Bar("top", [Path("Where you are"), Next("Tend"), Out("Out"), Jump("Jump")]), Text("Body")])])', fixture(), TendyId.spelled("t-quiet-heron"))
  const orderOf = (element: Element): string => element.className.split(" ").find((one) => one.startsWith("@max-[720px]/shell:order-")) ?? "none"
  const top = view.container.querySelector<HTMLElement>("[data-shell-top]")!
  const out = view.getByRole("button", { name: "Out" }).parentElement!
  expect([orderOf(top.querySelector("[data-shell-unfold]")!), orderOf(view.getByRole("navigation", { name: "Where you are" })), orderOf(out), orderOf(view.getByRole("button", { name: "Tend" }))]).toEqual(["@max-[720px]/shell:order-[-3]", "@max-[720px]/shell:order-[-2]", "@max-[720px]/shell:order-[-1]", "none"])
})
