import { frame, openMenu } from "../../../../test-support/dom"

import { afterEach, beforeEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, within } from "@testing-library/react"
import { flushSync } from "react-dom"

import { AskId, orderRefusal, TendyId, type WorkState } from "../../../../../../packages/protocol/src/index"
import { backyardsFixture, FIXTURE_AT, FIXTURE_NOW, fixture, snoozedFixture } from "../../../../../../packages/view/src/fake"
import { focusablesIn } from "../../../kit/use-overlay-focus"
import { withPlacing } from "../../../shell/ordering"
import { GARDEN_IN_VIEW } from "../../live"
import { portsFor, UNSCRIPTED, drawnWith, windowFactsOn } from "../../../../test-support/descriptions/ports"
import { windowOf } from "../../window"
import { drawnLive, drawnLiveAt, recordedPresses } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const at = (id: string) => TendyId.spelled(id)

const GARDENS = 'root = Stack("stack", [Gardens("Gardens")])'
const SIDEBAR = 'root = Stack("stack", [Sidebar("Gardens", [Jump("Jump"), Gardens("Gardens")])])'

type View = ReturnType<typeof drawnLive>["view"]

const tree = (view: View) => within(view.getByRole("tree", { name: "Gardens" }))

const levels = (view: View) => tree(view).getAllByRole("treeitem").map((item) => [item.dataset.garden, item.getAttribute("aria-level")])

test("Gardens is a tree: Home first, each garden directly under Home a heading with what grows inside it beneath, and a press steps in", () => {
  const { view, seen } = drawnLive(GARDENS, fixture())
  expect(tree(view).getByRole("treeitem", { name: "Moss" }).querySelector("[data-garden-role]")?.textContent).toBe("Builder")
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

const byNeed = (...calling: string[]): ReturnType<typeof fixture> => {
  const data = fixture()
  return {
    ...data,
    tendies: data.tendies.map((one) => ({ ...one, sidebar: { order: "needs", pinned: false } })),
    asks: calling.map((id) => ({ ...data.asks[0]!, from: at(id), id: AskId.spelled(`ask-${id}`) })),
    waiting: [],
  }
}

const order = (view: View) => levels(view).map(([id]) => id)
const placed = ["t-juniper", "t-moss", "t-tidal-wren", "t-quiet-heron", "t-dusk-otter", "t-reed", "t-fern", "t-ember"]

test("three callers rise within their own siblings in placed order, taking their children with them; a pinned garden keeps its slot", () => {
  const data = byNeed("t-reed", "t-fern", "t-dusk-otter")
  const { view, seen } = drawnLive(GARDENS, { ...data, tendies: data.tendies.map((one) => one.id === "t-quiet-heron" ? { ...one, sidebar: { ...one.sidebar, pinned: true } } : one) })
  expect(order(view)).toEqual(["t-juniper", "t-fern", "t-ember", "t-moss", "t-dusk-otter", "t-quiet-heron", "t-reed", "t-tidal-wren"])
  fireEvent.keyDown(tree(view).getByRole("treeitem", { name: "Home" }), { key: "ArrowDown" })
  expect(document.activeElement).toBe(tree(view).getByRole("treeitem", { name: "Fern" }))
  expect(seen.acts).toEqual([])
})

test("Home's order leaves a garden that chose as placed alone", () => {
  const data = byNeed("t-reed", "t-fern")
  const { view } = drawnLive(GARDENS, { ...data, tendies: data.tendies.map((one) => one.id === "t-moss" ? { ...one, sidebar: { order: "placed", pinned: false } } : one) })
  expect(order(view)).toEqual(["t-juniper", "t-fern", "t-ember", ...placed.slice(1, 6)])
})

test("the whole sidebar holds still under the pointer or focus; leaves update now and only the latest order lands after a minute", () => {
  const { view, movedTo, clock } = drawnLive(SIDEBAR, byNeed())
  const nav = view.getByRole("navigation")
  const home = tree(view).getByRole("treeitem", { name: "Home" })
  fireEvent.pointerEnter(nav)
  movedTo(byNeed("t-fern"), FIXTURE_NOW)
  expect([order(view), leafOf(view, "t-fern").look]).toEqual([placed, "waits"])
  act(() => home.focus())
  fireEvent.pointerLeave(nav)
  expect(order(view)).toEqual(placed)
  act(() => home.blur())
  const floated = ["t-juniper", "t-fern", "t-ember", ...placed.slice(1, 6)]
  expect(order(view)).toEqual(floated)
  movedTo(byNeed("t-reed"), FIXTURE_NOW)
  act(() => clock.advance(59_999))
  expect(order(view)).toEqual(floated)
  fireEvent.pointerEnter(nav)
  act(() => clock.advance(1))
  movedTo(byNeed(), FIXTURE_NOW)
  expect(order(view)).toEqual(floated)
  fireEvent.pointerLeave(nav)
  expect(order(view)).toEqual(placed)
})

for (const backwards of [false, true]) {
  test(`${backwards ? "Shift+Tab" : "Tab"} inside the sidebar keeps the keyboard route even if a live update lands during focus transfer`, () => {
    const { view, movedTo } = drawnLive(SIDEBAR, byNeed())
    const jump = view.getByRole("button", { name: /^Jump/ })
    const home = tree(view).getByRole("treeitem", { name: "Home" })
    const from = backwards ? home : jump
    const to = backwards ? jump : home
    act(() => from.focus())
    movedTo(byNeed("t-reed"), FIXTURE_NOW)
    from.addEventListener("focusout", () => flushSync(() => movedTo(byNeed("t-reed"), FIXTURE_NOW + 1)), { once: true })
    fireEvent.keyDown(from, { key: "Tab", shiftKey: backwards })
    act(() => to.focus())
    expect(document.activeElement).toBe(to)
    expect(order(view)).toEqual(placed)
    act(() => to.blur())
    expect(order(view)[2]).toBe("t-reed")
  })
}

test("the narrow sheet keeps its order when Tab wraps both ways, then releases it on exit", () => {
  const sheet = 'root = Stack("stack", [Shell([Sidebar("Gardens", [Gardens("Gardens"), Bar("foot", [Open("Settings", "settings", "settings")])]), Bar("top", [Jump("Jump")]), Text("Body")])])'
  const { view, movedTo } = drawnLive(sheet, byNeed())
  const open = view.getByRole("button", { name: "Gardens" })
  fireEvent.click(open)
  const first = view.getByRole("button", { name: "Hide" })
  const last = view.getByRole("button", { name: "Settings" })
  movedTo(byNeed("t-reed"), FIXTURE_NOW)
  const update = () => flushSync(() => movedTo(byNeed("t-reed"), FIXTURE_NOW + 1))
  first.addEventListener("focusout", update, { once: true })
  last.addEventListener("focusout", update, { once: true })
  fireEvent.keyDown(first, { key: "Tab", shiftKey: true })
  expect(document.activeElement).toBe(last)
  expect(order(view)).toEqual(placed)
  fireEvent.keyDown(last, { key: "Tab" })
  expect(document.activeElement).toBe(first)
  expect(order(view)).toEqual(placed)
  fireEvent.keyDown(first, { key: "Escape" })
  expect(document.activeElement).toBe(open)
  expect(order(view)[2]).toBe("t-reed")
})

test("a folded row floats for the call it hides; opening it lets the row sink at the next calm minute", () => {
  const { view, clock } = drawnLive(GARDENS, byNeed("t-calm-moth"))
  fireEvent.click(view.getByRole("button", { name: "Fold Rowan" }))
  expect(order(view).slice(2, 4)).toEqual(["t-quiet-heron", "t-tidal-wren"])
  fireEvent.click(view.getByRole("button", { name: "Unfold Rowan" }))
  act(() => clock.advance(59_999))
  expect(order(view).slice(2, 5)).toEqual(["t-quiet-heron", "t-calm-moth", "t-tidal-wren"])
  act(() => clock.advance(1))
  expect(order(view).slice(2, 5)).toEqual(["t-tidal-wren", "t-quiet-heron", "t-calm-moth"])
})

test("the floated first row offers only Move down, to the second saved slot", async () => {
  const { view, seen } = drawnLive(GARDENS, byNeed("t-reed"))
  await more(view, /^Thistle/)
  expect(view.queryByRole("menuitem", { name: "Move up" })).toBeNull()
  await act(async () => fireEvent.click(view.getByRole("menuitem", { name: "Move down" })))
  expect(seen.acts).toEqual([{ kind: "order", tendy: at("t-reed"), after: at("t-tidal-wren") }])
})

test("Home's row keeps its house, and a garden row with nothing to fold shows the sprout that stands for a Tendy", () => {
  const { view } = drawnLive(GARDENS, fixture())
  const glyph = (name: RegExp | string) => tree(view).getByRole("treeitem", { name }).querySelector<HTMLElement>("[data-leaf]")!.dataset.leaf
  expect([glyph("Home"), glyph(/^Linden/), glyph(/^Maple/)]).toEqual(["home", "sprout", "sprout"])
})

test("Home is opened with Home's own act, and the garden in view is marked", () => {
  const { view, seen } = drawnLiveAt(GARDENS, fixture(), at("t-quiet-heron"))
  expect(tree(view).getByRole("treeitem", { name: /^Rowan/ }).getAttribute("aria-current")).toBe("page")
  fireEvent.click(tree(view).getByRole("treeitem", { name: "Home" }))
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "home" } }])
})

const leafOf = (view: View, id: string) => {
  const row = view.container.querySelector<HTMLElement>(`[data-garden="${id}"]`)!
  return { look: row.querySelector<HTMLElement>("[data-leaf]")!.dataset.look, told: row.getAttribute("aria-description"), ground: [...row.classList].filter((name) => name.startsWith("bg-")).join(" ") }
}

test("each row's leaf says what its Tendy is doing: working, waiting on you, not moving, or resting, and nothing else marks the row: it keeps the sidebar's own ground", () => {
  const { view } = drawnLive(GARDENS, fixture())
  expect([leafOf(view, "t-moss"), leafOf(view, "t-tidal-wren"), leafOf(view, "t-ember"), leafOf(view, "t-dusk-otter")]).toEqual([
    { look: "working", told: "working", ground: "" },
    { look: "waits", told: "waits on you", ground: "" },
    { look: "stuck", told: "not moving", ground: "" },
    { look: "resting", told: null, ground: "" },
  ])
  expect(view.container.querySelector(".bg-waits")).toBeNull()
})

test("a garden whose helper is at work is working, though the garden itself has gone silent", () => {
  expect(leafOf(drawnLive(GARDENS, fixture()).view, "t-fern")).toEqual({ look: "working", told: "working", ground: "" })
})

test("a folded garden says for what it hides who waits on you inside, and an open one leaves that to the rows it shows", () => {
  const { view } = drawnLive(GARDENS, fixture())
  expect(leafOf(view, "t-quiet-heron")).toEqual({ look: "resting", told: null, ground: "" })
  fireEvent.keyDown(tree(view).getByRole("treeitem", { name: "Rowan" }), { key: "ArrowLeft" })
  expect(leafOf(view, "t-quiet-heron")).toEqual({ look: "waits", told: "inside, waits on you: Maple", ground: "" })
})

test("a folded garden says what it does itself and what is under it, so a screen reader hears both", () => {
  const MAPLE = TendyId.spelled("t-calm-moth")
  const ROWAN = TendyId.spelled("t-quiet-heron")
  const base = fixture()
  const foldedRowan = (data: typeof base) => {
    const { view } = drawnLive(GARDENS, data)
    fireEvent.keyDown(tree(view).getByRole("treeitem", { name: "Rowan" }), { key: "ArrowLeft" })
    const told = leafOf(view, "t-quiet-heron").told
    cleanup()
    return told
  }
  const quiet = (state: WorkState) => ({ ...base, asks: base.asks.filter((ask) => ask.from !== MAPLE), tendies: base.tendies.map((tendy) => (tendy.id === MAPLE ? { ...tendy, state } : tendy)) })
  const gate = base.asks.find((ask) => ask.from === MAPLE)!
  expect([
    foldedRowan({ ...base, asks: [...base.asks, { ...gate, id: AskId.spelled("ask-rowan"), from: ROWAN }] }),
    foldedRowan(quiet({ kind: "working", verb: "reading" })),
    foldedRowan(quiet({ kind: "stalled", silentFor: 18 * 60_000 })),
  ]).toEqual(["waits on you, and inside: Maple", "working inside", "not moving inside"])
})

test("the garden in view shows its leaf standing up when it waits on you, on the selected ground", () => {
  const { view } = drawnLiveAt(GARDENS, fixture(), at("t-tidal-wren"))
  expect(leafOf(view, "t-tidal-wren")).toEqual({ look: "waits", told: "waits on you", ground: "bg-selected" })
})

test("a parent row's leaf is its fold press, and a caret beside it points down while open and right once folded", () => {
  const { view } = drawnLive(GARDENS, fixture())
  const moss = () => tree(view).getByRole("treeitem", { name: "Moss" })
  const caret = () => moss().querySelector<HTMLElement>('[data-glyph^="chevron"]')!.dataset.glyph
  expect([within(moss()).getByRole("button", { name: "Fold Moss" }).querySelector("[data-leaf]") !== null, caret()]).toEqual([true, "chevron_d"])
  fireEvent.keyDown(moss(), { key: "ArrowLeft" })
  expect(caret()).toBe("chevron_r")
})

test("the arrow and sprout toggle the same garden without opening it", () => {
  const { view, seen } = drawnLive(GARDENS, fixture())
  const row = tree(view).getByRole("treeitem", { name: "Moss" })
  const arrow = () => row.querySelector('[data-glyph^="chevron"]')!
  fireEvent.click(arrow())
  expect(row.getAttribute("aria-expanded")).toBe("false")
  expect(tree(view).queryByRole("treeitem", { name: /^Willow/ })).toBeNull()
  fireEvent.click(arrow())
  expect(row.getAttribute("aria-expanded")).toBe("true")
  expect(arrow().closest("button")).toBe(within(row).getByRole("button", { name: "Fold Moss" }))
  fireEvent.click(row.querySelector("[data-leaf]")!)
  expect(row.getAttribute("aria-expanded")).toBe("false")
  expect(seen.acts).toEqual([])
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

test("going into a garden whose gardens above were folded by hand, at every depth, unfolds them so the garden in view shows, and a fold made after that stays", () => {
  const { view, wentTo } = drawnLive(GARDENS, fixture())
  const row = (id: string) => view.container.querySelector<HTMLElement>(`[data-garden="${id}"]`)
  fireEvent.keyDown(row("t-quiet-heron")!, { key: "ArrowLeft" })
  expect([row("t-quiet-heron")?.getAttribute("aria-expanded"), row("t-calm-moth")]).toEqual(["false", null])
  fireEvent.keyDown(tree(view).getByRole("treeitem", { name: "Moss" }), { key: "ArrowLeft" })
  expect(row("t-quiet-heron")).toBeNull()
  wentTo(at("t-calm-moth"))
  expect([row("t-moss")?.getAttribute("aria-expanded"), row("t-quiet-heron")?.getAttribute("aria-expanded"), row("t-calm-moth")?.getAttribute("aria-current")]).toEqual(["true", "true", "page"])
  fireEvent.keyDown(row("t-moss")!, { key: "ArrowLeft" })
  expect([row("t-moss")?.getAttribute("aria-expanded"), row("t-calm-moth")]).toEqual(["false", null])
})

test("going into a garden keeps every fold made by hand elsewhere, and a garden unfolded by hand stays open after the person leaves it", () => {
  const MAPLE = TendyId.spelled("t-calm-moth")
  const base = fixture()
  const data = { ...base, asks: base.asks.filter((ask) => ask.from !== MAPLE), tendies: base.tendies.map((tendy) => (tendy.id === MAPLE ? { ...tendy, state: { kind: "idle" as const } } : tendy)) }
  const { view, wentTo } = drawnLive(GARDENS, data)
  const row = (id: string) => view.container.querySelector<HTMLElement>(`[data-garden="${id}"]`)!
  expect(row("t-quiet-heron").getAttribute("aria-expanded")).toBe("false")
  fireEvent.keyDown(row("t-quiet-heron"), { key: "ArrowRight" })
  fireEvent.keyDown(row("t-fern"), { key: "ArrowLeft" })
  wentTo(MAPLE)
  wentTo(at("t-reed"))
  expect([row("t-quiet-heron").getAttribute("aria-expanded"), row("t-fern").getAttribute("aria-expanded")]).toEqual(["true", "false"])
})

test("going into a garden brings its row into the sidebar's view", () => {
  const { wentTo, scroll } = drawnLive(GARDENS, fixture())
  scroll.revealed.length = 0
  wentTo(at("t-calm-moth"))
  expect(scroll.revealed.map(({ element, way }) => [element.dataset.garden, way])).toEqual([["t-calm-moth", "nearest"]])
})

test("a garden's ⋯ menu offers what the app's tree offers, and acts through the page", async () => {
  const { view, seen } = drawnLive(GARDENS, fixture())
  const moss = tree(view).getByRole("treeitem", { name: "Moss" })
  await act(async () => openMenu(within(moss).getByRole("button", { name: "More: Moss" })))
  expect(view.getAllByRole("menuitem").map((one) => one.textContent)).toEqual(["Open terminal", "RenameR", expect.stringMatching(/^Role/), expect.stringMatching(/^Grows in/), "Move down", "Snooze", "Start over", "Archive"])
  await act(async () => fireEvent.click(view.getByRole("menuitem", { name: "Rename" })))
  expect(seen.acts).toEqual([{ kind: "rename", tendy: at("t-moss"), spot: "side:t-moss" }])
  expect(within(tree(view).getByRole("treeitem", { name: "Home" })).queryByRole("button", { name: /^More: / })).toBeNull()
})

test("Grows in opens a picker of the gardens in the tree's order and depth, the current one checked and not pickable; typing narrows it and Enter asks why before the move", async () => {
  const { view, seen } = drawnLive(GARDENS, fixture())
  const linden = tree(view).getByRole("treeitem", { name: /^Linden/ })
  await act(async () => openMenu(within(linden).getByRole("button", { name: /^More: / })))
  await act(async () => fireEvent.click(view.getByRole("menuitem", { name: /^Grows in/ })))
  const picker = view.getByRole("dialog", { name: "Move Linden into…" })
  const options = () => within(picker).getAllByRole("option")
  expect(options().map((one) => [one.textContent, one.style.paddingLeft, one.getAttribute("aria-disabled")])).toEqual([
    ["Home", "12px", null],
    ["Moss", "28px", "true"],
    ["Rowan", "44px", null],
    ["Maple", "60px", null],
    ["Willow", "44px", null],
    ["Thistle", "44px", null],
    ["Fern", "28px", null],
  ])
  await act(async () => fireEvent.click(within(picker).getByRole("option", { name: "Moss" })))
  expect(view.getByRole("dialog", { name: "Move Linden into…" })).toBe(picker)
  const find = within(picker).getByRole("combobox", { name: "Move Linden into…" })
  fireEvent.change(find, { target: { value: "th" } })
  expect(options().map((one) => one.textContent)).toEqual(["Thistle"])
  await act(async () => fireEvent.keyDown(find, { key: "Enter" }))
  const why = view.getByRole("alertdialog", { name: "Move Linden into Thistle?" })
  fireEvent.change(within(why).getByRole("textbox", { name: "Why" }), { target: { value: "the review work sits there" } })
  await act(async () => fireEvent.submit(why))
  expect(seen.acts).toEqual([{ kind: "move", tendy: at("t-tidal-wren"), parent: at("t-reed"), why: "the review work sits there" }])
})

test("a garden with calls held for a link says how many, and never says waiting", () => {
  const { view } = drawnLive(GARDENS, fixture())
  expect(tree(view).getByRole("treeitem", { name: /^Thistle/ }).querySelector("[data-row-held]")?.textContent).toBe("1 call held")
})

test("no row of the tree keeps space of its own above it, so Home and each garden under it sit as evenly apart as every other row", () => {
  const { view } = drawnLive(GARDENS, fixture())
  expect(tree(view).getAllByRole("treeitem").filter((one) => /(^|\s)(mt|my|m)-/.test(one.className)).map((one) => one.dataset.garden)).toEqual([])
})

test("an ask Safety raised on a garden's own Tendy stands that garden's leaf up as waiting on you, as any ask does, and keeps the sidebar's own ground", () => {
  const data = fixture()
  const refused = {
    ...data.asks[1]!,
    from: at("t-moss"),
    context: "Moss made a call, and Safety refused it: Its reviewer did not answer within 40 s, so the call is refused.",
    questions: [{ ...data.asks[1]!.questions[0]!, question: 'Safety refused "echo sowing": let it run?' }],
  }
  const safety = { ...data, asks: [refused], waiting: [] }
  expect(leafOf(drawnLiveAt(GARDENS, safety, at("t-fern")).view, "t-moss")).toEqual({ look: "waits", told: "waits on you", ground: "" })
  cleanup()
  expect(leafOf(drawnLiveAt(GARDENS, safety, at("t-moss")).view, "t-moss")).toEqual({ look: "waits", told: "waits on you", ground: "bg-selected" })
})

test("a Tendy's Safety reviewer has no row, and with the reviewer open the Tendy it reviews is the row chosen", () => {
  const { view } = drawnLiveAt(GARDENS, fixture(), at("t-still-sedge"))
  const items = tree(view).getAllByRole("treeitem")
  expect([items.some((one) => one.dataset.garden === "t-still-sedge" || one.dataset.garden === "t-pale-rush"), items.filter((one) => one.getAttribute("aria-current") === "page").map((one) => one.dataset.garden)]).toEqual([false, ["t-fern"]])
})

const ROW_HEIGHT = 32

const laidOut = () => {
  const real = HTMLElement.prototype.getBoundingClientRect
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this.dataset.garden === undefined) return real.call(this)
    const at = [...document.querySelectorAll("[data-garden]")].indexOf(this)
    const box = { left: 0, top: at * ROW_HEIGHT, width: 240, height: ROW_HEIGHT }
    return { ...box, x: 0, y: box.top, right: 240, bottom: box.top + ROW_HEIGHT, toJSON: () => box } as DOMRect
  }
  return () => {
    HTMLElement.prototype.getBoundingClientRect = real
  }
}

let restored = () => {}

beforeEach(() => {
  restored = laidOut()
})

afterEach(() => restored())

const rowAt = (view: View, name: RegExp | string): number => tree(view).getAllByRole("treeitem").indexOf(tree(view).getByRole("treeitem", { name }))

const held = async (view: View, from: RegExp | string, onto: RegExp | string, part: number): Promise<number> => {
  const y = (rowAt(view, onto) + part) * ROW_HEIGHT
  await act(async () => void fireEvent.pointerDown(tree(view).getByRole("treeitem", { name: from }), { button: 0, pointerId: 1, pointerType: "mouse", clientX: 40, clientY: rowAt(view, from) * ROW_HEIGHT + 16 }))
  await act(async () => void fireEvent.pointerMove(window, { pointerId: 1, clientX: 40, clientY: y }))
  return y
}

const dragged = async (view: View, from: RegExp | string, onto: RegExp | string, part: number) => {
  const y = await held(view, from, onto, part)
  await act(async () => void fireEvent.pointerUp(window, { pointerId: 1, clientX: 40, clientY: y }))
}

const TOP = 0.1

const MIDDLE = 0.5

const BOTTOM = 0.9

const answered = async (view: View, title: string, words: string, verb: string) => {
  const dialog = view.getByRole("alertdialog", { name: title })
  await act(async () => {
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Why" }), { target: { value: words } })
    fireEvent.click(within(dialog).getByRole("button", { name: verb }))
  })
}

const more = async (view: View, name: RegExp | string) => {
  const row = tree(view).getByRole("treeitem", { name })
  await act(async () => openMenu(within(row).getByRole("button", { name: /^More: / })))
}

const moveDown = async (view: View, name: RegExp) => {
  await more(view, name)
  await act(async () => fireEvent.click(view.getByRole("menuitem", { name: "Move down" })))
}

const placing = (data: ReturnType<typeof fixture>) => {
  const { view, seen, movedTo } = drawnLive(GARDENS, data)
  const redraw = () => {
    expect(seen.acts).toHaveLength(1)
    const action = seen.acts[0]!
    if (!("kind" in action) || action.kind !== "order") throw new Error("Expected a placement")
    const { tendy, after } = action
    const onRoster = (id: TendyId) => data.tendies.find((one) => one.id === id)!
    expect(orderRefusal(onRoster(tendy), after === "first" ? "first" : onRoster(after), data.tendies.find((one) => one.parent === null)!.machine)).toBeNull()
    const settled = withPlacing(data, [{ tendy, after, landed: true }])
    movedTo(settled, FIXTURE_NOW)
    return order(view)
  }
  return { view, redraw }
}

test("a drop in a floated band pins the visible slot, even when that slot was already the garden's in the saved order", async () => {
  const { view, redraw } = placing(byNeed("t-reed"))
  await dragged(view, /^Linden/, /^Thistle/, TOP)
  expect(redraw().slice(2, 4)).toEqual(["t-tidal-wren", "t-reed"])
})

for (const move of ["drag", "menu"]) {
  test(`${move}: moving a floated caller below a pinned sibling leaves it directly below that sibling`, async () => {
    const data = byNeed("t-reed")
    const { view, redraw } = placing({ ...data, tendies: data.tendies.map((one) => one.id === "t-quiet-heron" ? { ...one, sidebar: { ...one.sidebar, pinned: true } } : one) })
    expect(order(view).slice(2, 6)).toEqual(["t-reed", "t-quiet-heron", "t-tidal-wren", "t-dusk-otter"])
    if (move === "drag") await dragged(view, /^Thistle/, /^Rowan/, BOTTOM)
    else await moveDown(view, /^Thistle/)
    expect(redraw().slice(2, 6)).toEqual(["t-tidal-wren", "t-quiet-heron", "t-reed", "t-dusk-otter"])
  })

  test(`${move}: a remote caller floats without becoming a local placement's predecessor`, async () => {
    const data = byNeed("t-reed")
    const { view, redraw } = placing({ ...data, tendies: data.tendies.map((one) => one.id === "t-reed" ? { ...one, machine: "devbox" } : one) })
    if (move === "drag") await dragged(view, /^Rowan/, /^Willow/, BOTTOM)
    else await moveDown(view, /^Rowan/)
    expect(redraw().slice(2, 6)).toEqual(["t-reed", "t-tidal-wren", "t-dusk-otter", "t-quiet-heron"])
    await more(view, /^Rowan/)
    expect(view.queryByRole("menuitem", { name: "Move down" })).toBeNull()
  })
}

test("a remote sibling is not a drop target for a local placement", async () => {
  const data = byNeed("t-reed")
  const { view, seen } = drawnLive(GARDENS, { ...data, tendies: data.tendies.map((one) => one.id === "t-reed" ? { ...one, machine: "devbox" } : one) })
  await dragged(view, /^Willow/, /^Thistle/, TOP)
  expect([seen.acts, view.queryByRole("alertdialog")]).toEqual([[], null])
})

test("a row's open menu holds the order and the focused action until the menu closes", async () => {
  const { view, movedTo } = drawnLive(GARDENS, byNeed())
  await more(view, /^Thistle/)
  const up = view.getByRole("menuitem", { name: "Move up" })
  act(() => up.focus())
  movedTo(byNeed("t-reed"), FIXTURE_NOW)
  expect([order(view), document.activeElement?.textContent]).toEqual([placed, "Move up"])
  movedTo(byNeed("t-fern"), FIXTURE_NOW)
  expect(order(view)).toEqual(placed)
  await act(async () => fireEvent.keyDown(up, { key: "Escape" }))
  await act(async () => (document.activeElement as HTMLElement).blur())
  expect(order(view)[1]).toBe("t-fern")
})

test("Escape returns to the same slot and Tab stays in placed order until focus leaves the sidebar", async () => {
  const { view, seen, movedTo } = drawnLive(SIDEBAR, byNeed())
  const thistle = view.getByRole("button", { name: "More: Thistle" })
  act(() => thistle.focus())
  await act(async () => fireEvent.click(thistle, { detail: 0 }))
  const up = view.getByRole("menuitem", { name: "Move up" })
  act(() => up.focus())
  movedTo(byNeed("t-reed"), FIXTURE_NOW)
  fireEvent.keyDown(up, { key: "Escape" })
  // A live update can arrive while the menu is closing, before focus returns.
  movedTo(byNeed("t-reed"), FIXTURE_NOW + 1)
  await act(frame)
  expect(seen.acts).toEqual([])
  expect(document.activeElement).toBe(thistle)
  expect(order(view)).toEqual(placed)
  expect(fireEvent.keyDown(thistle, { key: "Tab" })).toBe(true)
  const stops = focusablesIn(view.getByRole("navigation")).filter((one) => one.tabIndex >= 0)
  const next = stops[stops.indexOf(thistle) + 1]!
  act(() => next.focus())
  expect(document.activeElement).toBe(view.getByRole("button", { name: "More: Fern" }))
  expect(order(view)).toEqual(placed)
  await act(async () => {
    flushSync(() => next.blur())
    expect(order(view)[2]).toBe("t-reed")
  })
})

test("removing a focused row releases the order even when the browser sends no blur", () => {
  const { view, movedTo } = drawnLive(GARDENS, byNeed())
  act(() => tree(view).getByRole("treeitem", { name: /^Willow/ }).focus())
  const data = byNeed("t-reed")
  movedTo({ ...data, tendies: data.tendies.filter((one) => one.id !== "t-dusk-otter") }, FIXTURE_NOW)
  expect(document.activeElement).toBe(document.body)
  expect(order(view)[2]).toBe("t-reed")
})

test("a floated garden joins a manual garden in saved order, without waiting for a minute", () => {
  const data = byNeed("t-reed")
  const { view, movedTo } = drawnLive(GARDENS, data)
  expect(order(view)[2]).toBe("t-reed")
  movedTo({ ...data, tendies: data.tendies.map((one) => {
    if (one.id === "t-reed") return { ...one, parent: at("t-fern") }
    if (one.id === "t-fern") return { ...one, sidebar: { order: "placed", pinned: false } }
    return one
  }) }, FIXTURE_NOW)
  expect(order(view).slice(-3)).toEqual(["t-fern", "t-ember", "t-reed"])
})

test("a row dragged onto another garden asks why, and asks the move with the reason given", async () => {
  const { view, seen } = drawnLive(GARDENS, fixture())
  await dragged(view, /^Willow/, "Fern", MIDDLE)
  expect(seen.acts).toEqual([])
  await answered(view, "Move Willow into Fern?", "the billing work lives in Fern", "Ask to move")
  expect(seen.acts).toEqual([{ kind: "move", tendy: at("t-dusk-otter"), parent: at("t-fern"), why: "the billing work lives in Fern" }])
  expect(view.queryByRole("alertdialog")).toBeNull()
})

test("a row dragged onto Home or into a garden nested deeper asks to grow there, and Escape asks nothing", async () => {
  const { view, seen } = drawnLive(GARDENS, fixture())
  await dragged(view, /^Maple/, "Home", MIDDLE)
  await act(async () => void fireEvent.keyDown(view.getByRole("textbox", { name: "Why" }), { key: "Escape" }))
  expect(view.queryByRole("alertdialog")).toBeNull()
  await dragged(view, "Fern", /^Linden/, MIDDLE)
  await answered(view, "Move Fern into Linden?", "Linden now runs the planting", "Ask to move")
  expect(seen.acts).toEqual([{ kind: "move", tendy: at("t-fern"), parent: at("t-tidal-wren"), why: "Linden now runs the planting" }])
})

test("a row dragged to the top or bottom edge of a row beside it is placed there, with nobody asked", async () => {
  const { view, seen } = drawnLive(GARDENS, fixture())
  await dragged(view, /^Willow/, /^Linden/, TOP)
  await dragged(view, /^Willow/, /^Thistle/, BOTTOM)
  await dragged(view, "Moss", "Fern", BOTTOM)
  expect(seen.acts).toEqual([
    { kind: "order", tendy: at("t-dusk-otter"), after: "first" },
    { kind: "order", tendy: at("t-dusk-otter"), after: at("t-reed") },
    { kind: "order", tendy: at("t-moss"), after: at("t-fern") },
  ])
  expect(view.queryByRole("alertdialog")).toBeNull()
})

test("a row dropped where it already grows, where it already stands, or inside its own garden asks and places nothing", async () => {
  const { view, seen } = drawnLive(GARDENS, fixture())
  await dragged(view, /^Willow/, "Moss", MIDDLE)
  await dragged(view, /^Willow/, /^Rowan/, BOTTOM)
  await dragged(view, /^Rowan/, /^Maple/, MIDDLE)
  await dragged(view, /^Rowan/, /^Rowan/, MIDDLE)
  expect([seen.acts, view.queryByRole("alertdialog")]).toEqual([[], null])
})

test("a row held below an open garden shows where it lands: after everything inside that garden, at that garden's depth", async () => {
  const { view } = drawnLive(GARDENS, fixture())
  await held(view, /^Thistle/, /^Rowan/, BOTTOM)
  const line = document.querySelector<HTMLElement>("[data-drop-line]")!
  const rowan = tree(view).getByRole("treeitem", { name: /^Rowan/ })
  expect([line.style.top, line.style.left]).toEqual([`${(rowAt(view, /^Maple/) + 1) * ROW_HEIGHT - 1}px`, rowan.style.paddingLeft])
})

test("a reason is asked before a move is: Ask to move and Refuse stay off while Why is blank", async () => {
  const { view, seen } = drawnLive(GARDENS, fixture())
  await dragged(view, /^Willow/, "Fern", MIDDLE)
  const dialog = view.getByRole("alertdialog", { name: "Move Willow into Fern?" })
  fireEvent.change(within(dialog).getByRole("textbox", { name: "Why" }), { target: { value: "  " } })
  fireEvent.submit(dialog)
  expect([within(dialog).getByRole<HTMLButtonElement>("button", { name: "Ask to move" }).disabled, seen.acts, view.queryByRole("alertdialog") === null]).toEqual([true, [], false])
})

test("a drag is never a press: the row dropped is not opened", async () => {
  const { view, seen } = drawnLive(GARDENS, fixture())
  await dragged(view, /^Willow/, /^Linden/, TOP)
  fireEvent.click(tree(view).getByRole("treeitem", { name: /^Willow/ }))
  expect(seen.acts).toEqual([{ kind: "order", tendy: at("t-dusk-otter"), after: "first" }])
})

test("Move up and Move down in a row's menu place it among the rows beside it, and the first offers no Move up", async () => {
  const { view, seen } = drawnLive(GARDENS, fixture())
  await more(view, "Moss")
  expect(view.queryByRole("menuitem", { name: "Move up" })).toBeNull()
  await act(async () => fireEvent.click(view.getByRole("menuitem", { name: "Move down" })))
  await more(view, /^Willow/)
  await act(async () => fireEvent.click(view.getByRole("menuitem", { name: "Move up" })))
  expect(seen.acts).toEqual([
    { kind: "order", tendy: at("t-moss"), after: at("t-fern") },
    { kind: "order", tendy: at("t-dusk-otter"), after: at("t-tidal-wren") },
  ])
})

test("a Gardener reads what a move changes before it agrees", () => {
  const data = waitingOnBoth()
  const safety = { id: "gate.safety", label: "Safety", critical: true, was: "reviewing", becomes: "yolo" }
  const { view } = drawnLive(GARDENS, { ...data, moves: data.moves.map((move) => ({ ...move, changes: [safety] })) })
  expect(tree(view).getByRole("group", { name: "Take Willow in from Moss?" }).textContent).toContain("Safety (critical): reviewing, then yolo")
})

const waitingOnBoth = () => {
  const data = fixture()
  const move = { id: "move-1", by: { kind: "person" as const }, asker: "the person", tendy: at("t-dusk-otter"), name: "Willow", from: at("t-moss"), to: at("t-fern"), about: "", why: "the work belongs there", at: FIXTURE_AT, changes: [], above: { from: [], to: [] }, due: FIXTURE_AT, waiting: [at("t-moss"), at("t-fern")] }
  return { ...data, moves: [move] }
}

test("a move waiting on its Gardeners reads on the moved row, and under each Gardener's row it is asked from that side with Agree and Refuse", async () => {
  const { view, seen } = drawnLive(GARDENS, waitingOnBoth())
  expect(tree(view).getByRole("treeitem", { name: /^Willow/ }).textContent).toContain("moving into Fern, waiting on Moss and Fern")
  const asked = (question: string) => tree(view).getByRole("group", { name: question })
  expect([asked("Let Willow go to Fern?").textContent, asked("Take Willow in from Moss?").textContent]).toEqual(["Let Willow go to Fern?The person: the work belongs there", "Take Willow in from Moss?The person: the work belongs there"])
  fireEvent.click(within(asked("Let Willow go to Fern?")).getByRole("button", { name: "Agree to move Willow from Moss into Fern" }))
  fireEvent.click(within(asked("Take Willow in from Moss?")).getByRole("button", { name: "Refuse moving Willow from Moss into Fern…" }))
  expect(seen.acts).toEqual([{ kind: "answerMove", tendy: at("t-dusk-otter"), head: at("t-moss"), answer: "agree", words: "" }])
  await answered(view, "Refuse moving Willow from Moss into Fern?", "Fern is full this week", "Refuse")
  expect(seen.acts).toEqual([
    { kind: "answerMove", tendy: at("t-dusk-otter"), head: at("t-moss"), answer: "agree", words: "" },
    { kind: "answerMove", tendy: at("t-dusk-otter"), head: at("t-fern"), answer: "refuse", words: "Fern is full this week" },
  ])
})

test("a move asked of a Gardener stands apart from its row: pressing its words opens nothing, and the row's name stays its own", () => {
  const { view, seen } = drawnLive(GARDENS, waitingOnBoth())
  const fern = tree(view).getByRole("treeitem", { name: "Fern" })
  const asked = tree(view).getByRole("group", { name: "Take Willow in from Moss?" })
  fireEvent.click(within(asked).getByText("The person: the work belongs there"))
  expect([fern.contains(asked), fern.textContent?.includes("Willow"), seen.acts]).toEqual([false, false, []])
})

test("a pointer drawn across a name being typed selects its words and drags no garden", async () => {
  const { presses, seen } = recordedPresses(UNSCRIPTED)
  const moss = at("t-moss")
  const view = drawnWith(GARDENS, { ...portsFor({ data: fixture(), now: FIXTURE_NOW, here: at("t-juniper"), inView: GARDEN_IN_VIEW }, presses, () => {}), renaming: { tendy: moss, spot: "side:t-moss", refusal: null } })
  const field = within(view.getByRole("tree", { name: "Gardens" })).getByRole("textbox", { name: "Tendy name" })
  await act(async () => void fireEvent.pointerDown(field, { button: 0, pointerId: 1, pointerType: "mouse", clientX: 40, clientY: ROW_HEIGHT + 16 }))
  await act(async () => void fireEvent.pointerMove(window, { pointerId: 1, clientX: 40, clientY: 7 * ROW_HEIGHT + 16 }))
  await act(async () => void fireEvent.pointerUp(window, { pointerId: 1, clientX: 40, clientY: 7 * ROW_HEIGHT + 16 }))
  expect([seen.filter((one) => "kind" in one && (one.kind === "order" || one.kind === "move")), view.queryByRole("alertdialog"), document.querySelector("[data-drop-line]")]).toEqual([[], null, null])
})

test("a garden row's fold arrow and its More press each say their whole name in the app's tip on keyboard focus, with no browser title, and More names its garden", async () => {
  const { view } = drawnLive(GARDENS, fixture())
  const moss = tree(view).getByRole("treeitem", { name: "Moss" })
  const fold = within(moss).getByRole("button", { name: /^(Fold|Unfold) Moss$/ })
  const more = within(moss).getByRole("button", { name: "More: Moss" })
  const tips: (string | null)[] = []
  for (const press of [fold, more]) {
    await act(async () => void fireEvent.focus(press))
    tips.push((await view.findByRole("tooltip")).textContent)
    await act(async () => void fireEvent.blur(press))
  }
  expect([tips, [fold, more].map((press) => press.hasAttribute("title")), more.querySelector("svg")?.getAttribute("width")]).toEqual([[fold.getAttribute("aria-label"), "More: Moss"], [false, false], "14"])
})

const rowsOf = (view: View) => tree(view).getAllByRole("treeitem").map((item) => [item.dataset.garden, item.getAttribute("aria-level"), item.querySelector("[data-row-wakes]")?.textContent ?? null])

const unfolded = (view: View, ...names: readonly (RegExp | string)[]) => {
  for (const name of names) fireEvent.keyDown(tree(view).getByRole("treeitem", { name }), { key: "ArrowRight" })
}

test("each Backyard stands after the whole tree, folded at first, a second machine's named for its machine, and holds its gardens soonest wake first, with no time on a garden snoozed inside another", () => {
  const { view } = drawnLive(GARDENS, backyardsFixture())
  expect(rowsOf(view).slice(-2)).toEqual([
    ["t-backyard", "2", null],
    ["t-backyard-devbox", "2", null],
  ])
  expect(tree(view).getByRole("treeitem", { name: "Backyard · devbox" }).getAttribute("aria-expanded")).toBe("false")
  unfolded(view, "Backyard", "Backyard · devbox", /^Rowan/)
  expect(rowsOf(view)).toEqual([
    ["t-juniper", "1", null],
    ["t-moss", "2", null],
    ["t-tidal-wren", "3", null],
    ["t-dusk-otter", "3", null],
    ["t-reed", "3", null],
    ["t-backyard", "2", null],
    ["t-quiet-heron", "3", "Fri 9:00"],
    ["t-calm-moth", "4", null],
    ["t-fern", "3", "25 Nov 9:00"],
    ["t-backyard-devbox", "2", null],
    ["t-ember", "3", "27 Nov 9:00"],
  ])
  expect(tree(view).getByRole("treeitem", { name: /^Rowan/ }).getAttribute("aria-label")).toBe("Rowan, waits for the wake, wakes Fri 9:00")
})

test("the keys walk from the tree into a Backyard: down reaches it, right unfolds it and steps onto the first garden in it, and Enter opens that garden", () => {
  const { view, seen } = drawnLive(GARDENS, backyardsFixture())
  const item = (name: RegExp | string) => tree(view).getByRole("treeitem", { name })
  act(() => item(/^Thistle/).focus())
  fireEvent.keyDown(item(/^Thistle/), { key: "ArrowDown" })
  expect(document.activeElement).toBe(item("Backyard"))
  fireEvent.keyDown(item("Backyard"), { key: "ArrowRight" })
  fireEvent.keyDown(item("Backyard"), { key: "ArrowRight" })
  expect(document.activeElement).toBe(item(/^Rowan/))
  fireEvent.keyDown(item(/^Rowan/), { key: "Enter" })
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "tendy", tendy: at("t-quiet-heron") } }])
})

test("a Backyard stands outside the order of the gardens: its row cannot be dragged, a row dropped on its edge is snoozed, never placed after it, and Move down passes it by", async () => {
  const { view, seen } = drawnLive(GARDENS, snoozedFixture())
  await dragged(view, "Backyard", "Moss", MIDDLE)
  await dragged(view, "Fern", "Backyard", BOTTOM)
  expect([seen.acts, view.getByRole("alertdialog", { name: "Snooze Fern until…" }) !== null]).toEqual([[], true])
  await act(async () => fireEvent.click(view.getByRole("button", { name: "Cancel" })))
  const menu = async (name: RegExp | string) => {
    await act(async () => openMenu(within(tree(view).getByRole("treeitem", { name })).getByRole("button", { name: /^More: / })))
    return view.getAllByRole("menuitem").map((one) => one.textContent)
  }
  expect(await menu("Fern")).not.toContain("Move down")
  await act(async () => fireEvent.click(view.getByRole("menuitem", { name: "Start over" })))
  await menu("Moss")
  await act(async () => fireEvent.click(view.getByRole("menuitem", { name: "Move down" })))
  expect(seen.acts).toEqual([
    { kind: "restart", tendy: at("t-fern") },
    { kind: "order", tendy: at("t-moss"), after: at("t-fern") },
  ])
})

const opened = async (view: View, row: RegExp | string, item: RegExp | string) => {
  await act(async () => {
    openMenu(within(tree(view).getByRole("treeitem", { name: row })).getByRole("button", { name: /^More: / }))
    await frame()
  })
  await act(async () => {
    fireEvent.click(view.getByRole("menuitem", { name: item }))
    await frame()
    await frame()
  })
}

test("a garden's menu snoozes it until a preset, each with the time it lands on, and the press sends the preset, not a time", async () => {
  const { view, seen } = drawnLive(GARDENS, backyardsFixture())
  await opened(view, "Moss", "Snooze")
  const presets = within(view.getByRole("menu", { name: "Snooze" })).getAllByRole("menuitem")
  expect(presets.map((one) => one.textContent)).toEqual(["Later today18:00", "Tomorrow morningThu 9:00", "Next MondayMon 9:00", "In a week18 Nov 11:30", "Pick a date…"])
  await act(async () => fireEvent.click(presets[1]!))
  expect(seen.acts).toEqual([{ kind: "snooze", tendy: at("t-moss"), until: { kind: "preset", preset: "tomorrowMorning" } }])
})

test("a snoozed garden's menu wakes it now or sets a new end, and the Backyard's own menu offers nothing that moves, renames, snoozes or ends it", async () => {
  const { view, seen } = drawnLive(GARDENS, backyardsFixture())
  unfolded(view, "Backyard")
  await opened(view, /^Fern/, "Wake now")
  await opened(view, /^Fern/, "Snooze until")
  await act(async () => fireEvent.click(within(view.getByRole("menu", { name: "Snooze until" })).getByRole("menuitem", { name: /^In a week/ })))
  expect(seen.acts).toEqual([
    { kind: "snooze", tendy: at("t-fern"), until: { kind: "awake" } },
    { kind: "snooze", tendy: at("t-fern"), until: { kind: "preset", preset: "inAWeek" } },
  ])
  await act(async () => openMenu(within(tree(view).getByRole("treeitem", { name: "Backyard" })).getByRole("button", { name: /^More: / })))
  expect(view.getAllByRole("menuitem").map((one) => one.textContent)).toEqual(["Open terminal", "Start over"])
})

test("Pick a date opens a moment in the person's zone, and Snooze stays off until one is picked", async () => {
  const recorded = recordedPresses(UNSCRIPTED)
  const seen = { acts: recorded.seen }
  const window = windowOf({ ...windowFactsOn(UNSCRIPTED, []), viewer: { timeZone: "America/New_York", locale: "en-US" } })
  const data = backyardsFixture()
  const view = drawnWith(GARDENS, { ...portsFor({ data, now: FIXTURE_NOW, here: at("t-juniper"), inView: GARDEN_IN_VIEW }, recorded.presses, () => {}), window })
  await opened(view, "Moss", "Snooze")
  await act(async () => fireEvent.click(within(view.getByRole("menu", { name: "Snooze" })).getByRole("menuitem", { name: "Pick a date…" })))
  const dialog = view.getByRole("alertdialog", { name: "Snooze Moss until…" })
  const snooze = within(dialog).getByRole<HTMLButtonElement>("button", { name: "Snooze" })
  expect(snooze.disabled).toBe(true)
  fireEvent.change(within(dialog).getByLabelText("Pick a date", { selector: "input" }), { target: { value: "2026-12-01T08:30" } })
  await act(async () => fireEvent.click(snooze))
  expect(seen.acts).toEqual([{ kind: "snooze", tendy: at("t-moss"), until: { kind: "at", at: "2026-12-01T13:30:00.000Z" } }])
})

test("a garden dropped on its machine's Backyard is offered the presets in place of a reason, and one press snoozes it", async () => {
  const { view, seen } = drawnLive(GARDENS, backyardsFixture())
  await dragged(view, "Moss", "Backyard · devbox", MIDDLE)
  expect(view.queryByRole("alertdialog")).toBeNull()
  await dragged(view, "Moss", "Backyard", MIDDLE)
  const dialog = view.getByRole("alertdialog", { name: "Snooze Moss until…" })
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: /^Next Monday/ })))
  expect([seen.acts, view.queryByRole("alertdialog")]).toEqual([[{ kind: "snooze", tendy: at("t-moss"), until: { kind: "preset", preset: "nextMonday" } }], null])
})

test("a snoozed garden dragged out of the Backyard onto a garden wakes it and asks why it moves there; it can be dropped on no garden in a Backyard", async () => {
  const { view, seen } = drawnLive(GARDENS, backyardsFixture())
  unfolded(view, "Backyard", /^Rowan/)
  await dragged(view, /^Fern/, /^Maple/, MIDDLE)
  expect(view.queryByRole("alertdialog")).toBeNull()
  await dragged(view, /^Fern/, "Moss", MIDDLE)
  await answered(view, "Wake Fern and move it into Moss?", "the rounding work is back", "Wake and move")
  expect(seen.acts).toEqual([{ kind: "wakeInto", tendy: at("t-fern"), parent: at("t-moss"), why: "the rounding work is back" }])
})

test("Grows in offers no Backyard and no garden asleep in one, and a garden snoozed inside another offers no move at all", async () => {
  const { view } = drawnLive(GARDENS, backyardsFixture())
  await opened(view, /^Linden/, /^Grows in/)
  expect(within(view.getByRole("dialog", { name: "Move Linden into…" })).getAllByRole("option").map((one) => one.textContent)).toEqual(["Home", "Moss", "Willow", "Thistle"])
  await act(async () => fireEvent.keyDown(within(view.getByRole("dialog")).getByRole("combobox"), { key: "Escape" }))
  unfolded(view, "Backyard", /^Rowan/)
  await act(async () => openMenu(within(tree(view).getByRole("treeitem", { name: /^Maple/ })).getByRole("button", { name: /^More: / })))
  expect(view.getAllByRole("menuitem").map((one) => one.textContent).filter((one) => /^(Grows in|Move)/.test(one ?? ""))).toEqual([])
})
