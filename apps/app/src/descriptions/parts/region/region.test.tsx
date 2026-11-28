import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, within } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import type { Data } from "../../../../../../packages/view/src/index"
import { drawnLive, drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const FERN = TendyId.spelled("t-fern")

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

test("Region's Keep and Drop each carry a glyph: Keep settles the change in place and sends nothing, and Drop sends the drop with the Tendy and the change", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Region("canvas")])', fixture(), FERN)
  const proposal = view.container.querySelector("[data-proposal]") as HTMLElement
  const keep = within(proposal).getByRole("button", { name: "Keep" })
  expect([keep, within(proposal).getByRole("button", { name: "Drop" })].every((press) => press.querySelector("svg") !== null)).toBe(true)
  fireEvent.click(keep)
  expect([within(proposal).queryByRole("button", { name: "Keep" }), proposal.textContent?.startsWith("Kept · Proposed by"), seen.acts]).toEqual([null, true, []])
  fireEvent.click(within(proposal).getByRole("button", { name: "Drop" }))
  expect(seen.acts).toEqual([{ kind: "drop", tendy: FERN, proposal: proposal.getAttribute("data-proposal")! }])
})

test("Region lists each change waiting on one region with its own Keep and Drop, and a Drop sends only its own", () => {
  const given = fixture()
  const twice: Data = { ...given, tendies: given.tendies.map((one) => (one.id === FERN ? { ...one, board: { ...one.board, proposals: [...one.board.proposals, { ...one.board.proposals[0]!, id: "p-pairing-2" }] } } : one)) }
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Region("canvas")])', twice, FERN)
  const proposals = [...view.container.querySelectorAll("[data-proposal]")]
  expect([proposals.map((one) => one.getAttribute("data-proposal")), view.getAllByRole("button", { name: "Keep" }).length]).toEqual([["p-pairing-1", "p-pairing-2"], 2])
  fireEvent.click(within(proposals[1] as HTMLElement).getByRole("button", { name: "Drop" }))
  expect(seen.acts).toEqual([{ kind: "drop", tendy: FERN, proposal: "p-pairing-2" }])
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

test("a board's conversation region draws no box, since the talk is drawn in the frame's foot, and the regions around it draw as before", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Region("canvas"), Region("conversation"), Region("plan")])', fixture(), TendyId.spelled("t-moss"))
  const parts = [...view.container.querySelectorAll("[data-region-part]")]
  expect(parts.map((part) => [part.getAttribute("data-region-part"), part.childElementCount > 0])).toEqual([["canvas", true], ["conversation", false], ["plan", true]])
  expect(view.getAllByRole("heading", { name: "Plan" }).length).toBeGreaterThan(0)
})
