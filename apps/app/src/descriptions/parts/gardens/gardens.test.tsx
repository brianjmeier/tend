import { openMenu } from "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, within } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLive, drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const at = (id: string) => TendyId.spelled(id)

const GARDENS = 'root = Stack("stack", [Gardens("Gardens")])'

type View = ReturnType<typeof drawnLive>["view"]

const tree = (view: View) => within(view.getByRole("tree", { name: "Gardens" }))

const levels = (view: View) => tree(view).getAllByRole("treeitem").map((item) => [item.dataset.garden, item.getAttribute("aria-level")])

test("Gardens is a tree: Home first, each garden directly under Home a heading with what grows inside it beneath, and a press steps in", () => {
  const { view, seen } = drawnLive(GARDENS, fixture())
  expect(levels(view)).toEqual([
    ["t-juniper", "1"],
    ["t-moss", "2"],
    ["t-tidal-wren", "3"],
    ["t-quiet-heron", "3"],
    ["t-calm-moth", "4"],
    ["t-dusk-otter", "3"],
    ["t-reed", "3"],
    ["t-fern", "2"],
    ["t-ember", "3"],
  ])
  expect(tree(view).getByRole("treeitem", { name: "Home" }).getAttribute("aria-current")).toBe("page")
  expect(tree(view).getAllByRole("treeitem").filter((one) => one.hasAttribute("data-group")).map((one) => one.dataset.garden)).toEqual(["t-moss", "t-fern"])
  fireEvent.click(tree(view).getByRole("treeitem", { name: /^Fern/ }))
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "tendy", tendy: at("t-fern") } }])
})

test("Home's row keeps its house, and a garden row with nothing to fold shows the sprout that stands for a Tendy", () => {
  const { view } = drawnLive(GARDENS, fixture())
  const glyph = (name: RegExp | string) => tree(view).getByRole("treeitem", { name }).querySelector("svg")!.dataset.glyph
  expect([glyph("Home"), glyph(/^Linden/), glyph(/^Maple/)]).toEqual(["home", "sprout", "sprout"])
})

test("Home is opened with Home's own act, and the garden in view is marked", () => {
  const { view, seen } = drawnLiveAt(GARDENS, fixture(), at("t-quiet-heron"))
  expect(tree(view).getByRole("treeitem", { name: /^Rowan/ }).getAttribute("aria-current")).toBe("page")
  fireEvent.click(tree(view).getByRole("treeitem", { name: "Home" }))
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "home" } }])
})

test("a garden out of view with something waiting inside carries a mark, and the one in view and those around it do not", () => {
  const atHome = tree(drawnLive(GARDENS, fixture()).view)
  expect(atHome.getByRole("treeitem", { name: "Moss" })).toBeTruthy()
  cleanup()
  const away = tree(drawnLiveAt(GARDENS, fixture(), at("t-fern")).view)
  expect(away.getByRole("treeitem", { name: "Moss, waits on you" })).toBeTruthy()
  expect(away.getByRole("treeitem", { name: "Fern" })).toBeTruthy()
})

test("a name proposed deep inside a garden marks it as waiting on you, as a question does", () => {
  const data = fixture()
  const naming = { ...data, asks: [], waiting: [], deletions: [], tendies: data.tendies.map((one) => ({ ...one, proposedName: one.id === at("t-calm-moth") ? "moth two" : null })) }
  expect(tree(drawnLiveAt(GARDENS, naming, at("t-fern")).view).getByRole("treeitem", { name: "Moss, waits on you" })).toBeTruthy()
})

test("the tree's keys: one stop, arrows walk it, left folds a garden and right unfolds it, and Enter steps in", () => {
  const { view, seen } = drawnLive(GARDENS, fixture())
  const item = (name: string) => tree(view).getByRole("treeitem", { name })
  expect(tree(view).getAllByRole("treeitem").filter((one) => one.tabIndex === 0)).toEqual([item("Home")])
  act(() => item("Home").focus())
  fireEvent.keyDown(item("Home"), { key: "ArrowDown" })
  expect(document.activeElement).toBe(item("Moss"))
  fireEvent.keyDown(item("Moss"), { key: "ArrowLeft" })
  expect(item("Moss").getAttribute("aria-expanded")).toBe("false")
  expect(tree(view).queryByRole("treeitem", { name: /^Willow/ })).toBeNull()
  fireEvent.keyDown(item("Moss"), { key: "ArrowRight" })
  expect(tree(view).getByRole("treeitem", { name: /^Willow/ })).toBeTruthy()
  fireEvent.keyDown(item("Moss"), { key: "Enter" })
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "tendy", tendy: at("t-moss") } }])
})

test("a garden's ⋯ menu offers what the app's tree offers, and acts through the page", async () => {
  const { view, seen } = drawnLive(GARDENS, fixture())
  const moss = tree(view).getByRole("treeitem", { name: "Moss" })
  await act(async () => openMenu(within(moss).getByRole("button", { name: "More" })))
  expect(view.getAllByRole("menuitem").map((one) => one.textContent)).toEqual(["Open terminal", "RenameR", expect.stringMatching(/^Role/), expect.stringMatching(/^Grows in/), "Start over", "Archive"])
  await act(async () => fireEvent.click(view.getByRole("menuitem", { name: "Rename" })))
  expect(seen.acts).toEqual([{ kind: "rename", tendy: at("t-moss"), spot: "side:t-moss" }])
  expect(within(tree(view).getByRole("treeitem", { name: "Home" })).queryByRole("button", { name: "More" })).toBeNull()
})

test("a garden with calls waiting for a link says how many", () => {
  const { view } = drawnLive(GARDENS, fixture())
  expect(tree(view).getByRole("treeitem", { name: /^Thistle/ }).querySelector("[data-row-waiting]")?.textContent).toBe("1 waiting")
})

test("no row of the tree keeps space of its own above it, so Home and each garden under it sit as evenly apart as every other row", () => {
  const { view } = drawnLive(GARDENS, fixture())
  expect(tree(view).getAllByRole("treeitem").filter((one) => /(^|\s)(mt|my|m)-/.test(one.className)).map((one) => one.dataset.garden)).toEqual([])
})

test("an ask Safety raised on a garden's own Tendy marks that garden as waiting on you while it is out of view, as any ask does; the garden in view says it on its card instead", () => {
  const data = fixture()
  const refused = {
    ...data.asks[1]!,
    from: at("t-moss"),
    context: "Moss made a call, and Safety refused it: Its reviewer did not answer within 40 s, so the call is refused.",
    questions: [{ ...data.asks[1]!.questions[0]!, question: 'Safety refused "echo sowing": let it run?' }],
  }
  const safety = { ...data, asks: [refused], waiting: [], deletions: [] }
  expect(tree(drawnLiveAt(GARDENS, safety, at("t-fern")).view).getByRole("treeitem", { name: "Moss, waits on you" }).querySelector(".bg-waits")).not.toBeNull()
  cleanup()
  expect(tree(drawnLiveAt(GARDENS, safety, at("t-moss")).view).getByRole("treeitem", { name: "Moss" })).toBeTruthy()
})

test("a Tendy's Safety reviewer has no row, and with the reviewer open the Tendy it reviews is the row chosen", () => {
  const { view } = drawnLiveAt(GARDENS, fixture(), at("t-still-sedge"))
  const items = tree(view).getAllByRole("treeitem")
  expect([items.some((one) => one.dataset.garden === "t-still-sedge" || one.dataset.garden === "t-pale-rush"), items.filter((one) => one.getAttribute("aria-current") === "page").map((one) => one.dataset.garden)]).toEqual([false, ["t-fern"]])
})
