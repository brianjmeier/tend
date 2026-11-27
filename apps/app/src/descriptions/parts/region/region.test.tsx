import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import type { Data } from "../../../../../../packages/view/src/index"
import { drawnLive, drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

test("Region draws one region of the garden in view as its board draws it: Needs you with its names and waiting calls", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Region("asks")])', fixture(), TendyId.spelled("t-reed"))
  expect(view.getByRole("heading", { name: /Needs you/ })).toBeTruthy()
  expect([view.container.querySelectorAll("[data-name]").length, view.container.querySelectorAll("[data-waiting-call]").length]).toEqual([1, 2])
})

test("Region shows each change proposed to it, and Drop sends the drop", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Region("canvas")])', fixture(), TendyId.spelled("t-fern"))
  const proposal = view.container.querySelector("[data-proposal]")!
  expect(proposal.textContent).toContain("removes this")
  fireEvent.click(view.getByRole("button", { name: "Drop" }))
  expect(seen.acts).toEqual([{ kind: "drop", tendy: TendyId.spelled("t-fern"), proposal: proposal.getAttribute("data-proposal")! }])
})

test("Region of a region the garden lacks draws one plain line", () => {
  const { view } = drawnLive('root = Stack("stack", [Region("canvas")])', fixture())
  expect(view.getByText("This garden has no region by that name.")).toBeTruthy()
})

test("Region's press sends the board's press as an act of the garden in view, with its place, its label, its tool and its input", async () => {
  const data = fixture()
  const ping = { kind: "press", label: "Ping", tool: "pr.ping", input: { pr: 7 }, open: [], glyph: null } as const
  const pressing: Data = { ...data, drawn: data.drawn.map((one) => (one.region === "plan" ? { ...one, view: { kind: "stack", items: [ping] } } : one)) }
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Region("plan")])', pressing, TendyId.spelled("t-moss"))
  await act(async () => fireEvent.click(view.getByRole("button", { name: "Ping" })))
  expect(seen.acts.map((one) => (one.kind === "pressBoard" ? [one.on, one.press.at, one.press.label, one.press.tool, one.input] : one.kind))).toEqual([[{ board: { kind: "tendy", tendy: "t-moss" }, region: "plan" }, 0, "Ping", "pr.ping", { pr: 7 }]])
})
