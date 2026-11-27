import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import type { Act } from "../../../../../../packages/view/src/index"
import { drawnLive, drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const at = (id: string) => TendyId.spelled(id)

test("a Path steps from Home to the garden in view, each step pressed to go there, and Out goes to the garden around it", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Path("Where you are")])', fixture(), at("t-quiet-heron"))
  const path = within(view.getByRole("navigation", { name: "Where you are" }))
  expect(path.getAllByRole("button").map((step) => step.textContent)).toEqual(["Home", "moss", "quiet heron", "OutEsc"])
  expect(path.getByRole("button", { name: "quiet heron" }).getAttribute("aria-current")).toBe("page")
  fireEvent.click(path.getByRole("button", { name: "moss" }))
  fireEvent.click(path.getByRole("button", { name: "Out" }))
  fireEvent.click(path.getByRole("button", { name: "Home" }))
  const moss: Act = { kind: "open", subject: { kind: "tendy", tendy: at("t-moss") } }
  expect(seen.acts).toEqual([moss, moss, { kind: "open", subject: { kind: "home" } }])
})

test("at Home there is nowhere out to go", () => {
  const { view } = drawnLive('root = Stack("stack", [Path("Where you are")])', fixture())
  expect((view.getByRole("button", { name: "Out" }) as HTMLButtonElement).disabled).toBe(true)
})
