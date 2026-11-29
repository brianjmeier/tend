import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { FIXTURE_NOW, fixture } from "../../../../../../packages/view/src/fake"
import type { Data } from "../../../../../../packages/view/src/index"
import { Surface } from "../../../descriptions/description"
import { GARDEN_IN_VIEW } from "../../../descriptions/live"
import { NOTHING_BESIDE, type Seats } from "../../../descriptions/seats"
import { portsFor, SEEN_SEATS, UNSCRIPTED } from "../../../../test-support/descriptions/ports"
import { drawnLive, drawnLiveAt, recordedPresses } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const at = (id: string) => TendyId.spelled(id)

test("a Tendy shows the garden in view's Tendy and starts one in its garden", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Tendy("on", "on", [])])', fixture(), at("t-moss"))
  expect(view.getByText("Moss")).toBeTruthy()
  expect(view.getByText("Builder")).toBeTruthy()
  expect(view.container.querySelector('[data-stop-seat="t-moss"]')).not.toBeNull()
  expect(view.getByRole("button", { name: "Start a Tendy" }).querySelector("svg")!.dataset.glyph).toBe("sprout")
  fireEvent.click(view.getByRole("button", { name: "Start a Tendy" }))
  expect(seen.acts).toEqual([{ kind: "spawn", parent: at("t-moss") }])
})

test("pressing the talk field opens the talk with that Tendy over a dimmed garden, and Put away or Esc closes it", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Shell([Text("The garden"), Bar("foot", [Tendy("on", "on", [])])])])', fixture(), at("t-moss"))
  expect(view.queryByRole("dialog")).toBeNull()
  fireEvent.click(view.getByRole("button", { name: "Say something to Moss" }))
  const talk = view.getByRole("dialog", { name: "Talking to Moss" })
  expect(talk.querySelector('[data-talk-seat="t-moss"]')).not.toBeNull()
  expect(view.container.querySelector("[data-talk-dim]")).not.toBeNull()
  fireEvent.click(within(talk).getByRole("button", { name: "Put away" }))
  expect(view.queryByRole("dialog")).toBeNull()
  fireEvent.click(view.getByRole("button", { name: "Say something to Moss" }))
  fireEvent.keyDown(view.getByRole("dialog"), { key: "Escape" })
  expect(view.queryByRole("dialog")).toBeNull()
  fireEvent.click(view.getByRole("button", { name: "Say something to Moss" }))
  fireEvent.click(view.container.querySelector("[data-talk-dim]")!)
  expect(view.queryByRole("dialog")).toBeNull()
})

test("while talk is open the bar holds no second field, Start a Tendy and Stop stay, and putting talk away puts the field back with the focus in it", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Shell([Text("The garden"), Bar("foot", [Tendy("on", "on", [])])])])', fixture(), at("t-moss"))
  fireEvent.click(view.getByRole("button", { name: "Say something to Moss" }))
  expect([view.queryByRole("button", { name: "Say something to Moss" }), view.getByRole("button", { name: "Start a Tendy" }) !== null, view.container.querySelector('[data-stop-seat="t-moss"]') !== null]).toEqual([null, true, true])
  fireEvent.click(within(view.getByRole("dialog")).getByRole("button", { name: "Put away" }))
  expect(document.activeElement).toBe(view.getByRole("button", { name: "Say something to Moss" }))
})

test("with talk off a Tendy has no talk field", () => {
  const { view } = drawnLive('root = Stack("stack", [Tendy("off", "on", [])])', fixture())
  expect(view.queryByRole("button", { name: /^Say something/ })).toBeNull()
  expect(view.getByRole("button", { name: "Start a Tendy" })).toBeTruthy()
})

test("where the Shell is narrow the bar's Tendy stacks: its face and name with Start a Tendy and Stop beside them where they fit, then the talk field on a row of its own", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Tendy("on", "on", [])])', fixture(), at("t-moss"))
  const field = view.getByRole("button", { name: "Say something to Moss" })
  const presses = view.getByRole("button", { name: "Start a Tendy" }).parentElement!
  expect([field.className.includes("@max-[720px]/shell:order-last"), field.className.includes("@max-[720px]/shell:basis-full"), presses.className.includes("ml-auto")]).toEqual([true, true, true])
})

test("inside a Shell the talk panel sits over the garden's body, as wide as the body allows up to its measure, and no taller than a share of the screen's room or the body itself, so it rises with the keyboard and is never cut by it", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Shell([Text("The garden"), Bar("foot", [Tendy("on", "on", [])])])])', fixture(), at("t-moss"))
  fireEvent.click(view.getByRole("button", { name: "Say something to Moss" }))
  const panel = view.getByRole("dialog", { name: "Talking to Moss" }).className.split(" ")
  const talk = view.getByRole("dialog", { name: "Talking to Moss" })
  expect(talk.parentElement!.hasAttribute("data-shell-over")).toBe(true)
  expect([panel.includes("left-2"), panel.includes("right-2"), panel.some((one) => one.includes("var(--screen-height") && one.includes("100%-16px"))]).toEqual([true, true, true])
})

test("a Tendy with start off offers no Start a Tendy, and keeps its talk field and Stop", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Tendy("on", "off", [])])', fixture(), at("t-moss"))
  expect([view.queryByRole("button", { name: /^Start a Tendy/ }), view.getByRole("button", { name: "Say something to Moss" }) !== null, view.container.querySelector('[data-stop-seat="t-moss"]') !== null]).toEqual([null, true, true])
})

test("where the Shell is phone narrow the foot keeps the face and the talk field on one row, and Actions opens a sheet named Actions with what acts on the garden, which a press in it puts away", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Shell([Text("The garden"), Bar("foot", [Tendy("on", "on", [Next("Tend")])])])])', fixture(), at("t-moss"))
  const more = view.getByRole("button", { name: "Actions" })
  expect(more.querySelector("svg")!.dataset.glyph).toBe("play")
  fireEvent.click(more)
  const sheet = within(view.getByRole("dialog", { name: "Actions" }))
  expect([sheet.queryByRole("button", { name: /^Tend/ }) !== null, sheet.queryByRole("button", { name: /^Start a Tendy/ }) !== null, view.getByRole("dialog", { name: "Actions" }).querySelector('[data-stop-seat="t-moss"]') !== null]).toEqual([true, true, true])
  fireEvent.click(sheet.getByRole("button", { name: /^Start a Tendy/ }))
  expect([seen.acts, view.queryByRole("dialog", { name: "Actions" })]).toEqual([[{ kind: "spawn", parent: at("t-moss") }], null])
})

const MOSS = at("t-moss")

const FOOT = 'root = Stack("stack", [Tendy("on", "on", [])])'

const standingMoss = (): Data => ({ ...fixture(), tendies: fixture().tendies.map((tendy) => (tendy.id === MOSS ? { ...tendy, standing: { kind: "set", line: "Walking the beds before the frost", at: "2026-11-11T11:27:00.000Z" } } : tendy)) })

const footFor = (data: Data, besideShown: boolean) => {
  const { presses } = recordedPresses(UNSCRIPTED)
  const seats: Seats = { ...SEEN_SEATS, beside: { ...NOTHING_BESIDE, shown: (tendy) => besideShown && tendy === MOSS } }
  const ports = { ...portsFor({ data, now: FIXTURE_NOW, here: MOSS, inView: GARDEN_IN_VIEW }, presses, () => {}), seats }
  return render(<Surface text={FOOT} ports={ports} />)
}

test("with the conversation not on screen, the foot says where its Tendy stands and how long ago, and nothing else", () => {
  const view = footFor(standingMoss(), false)
  expect(view.container.querySelector("[data-standing]")!.textContent).toBe("Walking the beds before the frost · 3m ago")
})

test("a Tendy with no standing says its state words in the foot instead", () => {
  const view = footFor(fixture(), false)
  expect(view.container.querySelector("[data-standing]")!.textContent).toMatch(/^Working · .+ · 5 Tendies$/)
})

test("with the conversation beside, the foot leaves the standing to the conversation", () => {
  const view = footFor(standingMoss(), true)
  expect([view.container.querySelector("[data-standing]"), view.queryByText(/Walking the beds/)]).toEqual([null, null])
})

test("a Tendy gone silent says how long in the foot, and not how long it has grown", () => {
  const { view } = drawnLiveAt(FOOT, fixture(), at("t-fern"))
  expect(view.container.querySelector("[data-standing]")!.textContent).toBe("Silent 18 min · 1 Tendy")
})

test("a Tendy waiting on the person says so in the foot, never an empty line", () => {
  const { view } = drawnLiveAt(FOOT, fixture(), at("t-tidal-wren"))
  expect(view.container.querySelector("[data-standing]")?.textContent ?? null).toMatch(/^Needs you · /)
})
