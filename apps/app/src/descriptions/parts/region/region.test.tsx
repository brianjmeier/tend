import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, within } from "@testing-library/react"

import { RegionId, TendyId } from "../../../../../../packages/protocol/src/index"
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

const proposalCard = (view: { container: HTMLElement }) => view.container.querySelector("[data-proposal]")!.closest<HTMLElement>("[data-card]")!

test("Region shows each change proposed to it in its card, with no press until the card is selected; selected, its bar's Drop sends the drop", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Region("canvas")])', fixture(), FERN)
  const proposal = view.container.querySelector("[data-proposal]")!
  const card = proposalCard(view)
  expect([proposal.textContent, within(card).queryAllByRole("button").length]).toEqual(['Proposed by Fern · removes "Page"', 0])
  fireEvent.click(card)
  fireEvent.click(within(card).getByRole("button", { name: 'Drop what Fern proposed: removes "Page"' }))
  expect(seen.acts).toEqual([{ kind: "drop", tendy: FERN, proposal: "p-pairing-1" }])
})

test("Region's bar holds Keep and Drop as glyphs named with their whole action, and no Delete while a change waits, and Keep sends the keep with the Tendy and the change", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Region("canvas")])', fixture(), FERN)
  fireEvent.click(proposalCard(view))
  const bar = within(view.getByRole("toolbar", { name: "What you can do with Page" }))
  const presses = bar.getAllByRole("button")
  expect(presses.map((press) => [press.getAttribute("aria-label"), press.textContent, press.querySelector("svg") !== null])).toEqual([
    ["Comment on Page (M)", "", true],
    ['Keep what Fern proposed: removes "Page"', "", true],
    ['Drop what Fern proposed: removes "Page"', "", true],
  ])
  fireEvent.click(presses[1]!)
  expect(seen.acts).toEqual([{ kind: "keep", tendy: FERN, proposal: "p-pairing-1" }])
})

test("Region's bar on a region drawn in deletes what is drawn: Delete sends the erase of the drawing in that region, the same erase an agent's board.erase makes", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Region("plan")])', fixture(), TendyId.spelled("t-moss"))
  fireEvent.click(view.container.querySelector<HTMLElement>('[data-card="plan"]')!)
  fireEvent.click(view.getByRole("button", { name: /^Delete / }))
  expect(seen.acts).toEqual([{ kind: "erase", tendy: TendyId.spelled("t-moss"), card: { kind: "drawn", region: RegionId.spelled("plan") } }])
})

test("Region's bar on a region with nothing drawn in it deletes the region: Delete sends the erase of that region", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Region("asks")])', fixture(), TendyId.spelled("t-reed"))
  fireEvent.click(view.container.querySelector<HTMLElement>('[data-card="asks"]')!)
  fireEvent.click(view.getByRole("button", { name: /^Delete / }))
  expect(seen.acts).toEqual([{ kind: "erase", tendy: TendyId.spelled("t-reed"), card: { kind: "region", region: RegionId.spelled("asks") } }])
})

test("Region lists each change waiting on one region with its own Keep and Drop in the bar, and a Drop sends only its own", () => {
  const given = fixture()
  const twice: Data = { ...given, tendies: given.tendies.map((one) => (one.id === FERN ? { ...one, board: { ...one.board, proposals: [...one.board.proposals, { ...one.board.proposals[0]!, id: "p-pairing-2" }] } } : one)) }
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Region("canvas")])', twice, FERN)
  fireEvent.click(proposalCard(view))
  expect(view.getAllByRole("button", { name: /^Keep what/ }).length).toBe(2)
  fireEvent.click(view.getAllByRole("button", { name: /^Drop what/ })[1]!)
  expect(seen.acts).toEqual([{ kind: "drop", tendy: FERN, proposal: "p-pairing-2" }])
})

test("Region of a move that pushes others down says, on the card and on its Keep, every region it moves and where, each as the person reads it and none by its id", () => {
  const given = fixture()
  const toTop = { kind: "move" as const, region: "conversation", area: { column: 1, row: 1, columns: 12, rows: 1 }, displaced: [{ region: "canvas", area: { column: 1, row: 2, columns: 8, rows: 2 } }, { region: "asks", area: { column: 9, row: 2, columns: 4, rows: 1 } }] }
  const moved: Data = { ...given, tendies: given.tendies.map((one) => (one.id === FERN ? { ...one, board: { ...one.board, proposals: [{ ...one.board.proposals[0]!, edit: toTop }] } } : one)) }
  const { view } = drawnLiveAt('root = Stack("stack", [Region("conversation")])', moved, FERN)
  const said = 'moves "Talk" here, and moves "Page" and "Needs you" down'
  fireEvent.click(proposalCard(view))
  expect([view.container.querySelector("[data-proposal]")!.textContent, view.getAllByRole("button", { name: `Keep what Fern proposed: ${said}` }).length]).toEqual([`Proposed by Fern · ${said}`, 1])
})

test("Region of a region the garden lacks draws nothing", () => {
  const { view } = drawnLive('root = Stack("stack", [Region("canvas")])', fixture())
  expect(view.container.textContent).toBe("")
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
