import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { AskId, TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import type { Act, Data } from "../../../../../../packages/view/src/index"
import { drawnLive } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const open = (tendy: string): Act => ({ kind: "open", subject: { kind: "tendy", tendy: TendyId.spelled(tendy) } })

test("a Plot shows its garden's Tendy, role, how long it has grown and where, and is itself the press that steps in, named by its garden, with no Step in row", () => {
  const { view, seen } = drawnLive('root = Stack("stack", [Plot("t-moss", [])])', fixture())
  const plot = within(view.getByRole("article"))
  expect(plot.getByText("Builder")).toBeTruthy()
  expect(plot.getByText("Working · 3h · Home's machine")).toBeTruthy()
  expect(view.container.querySelector('[data-sprite="role-1"][data-pose="working"]')).not.toBeNull()
  expect(plot.getByRole("heading", { name: "moss" })).toBeTruthy()
  expect(plot.queryByRole("button", { name: "Step in" })).toBeNull()
  fireEvent.click(plot.getByRole("button", { name: "moss" }))
  expect(seen.acts).toEqual([open("t-moss")])
})

test("a Plot has one line for each ask waiting anywhere inside its garden, naming who asks and what kind of ask without quoting it, and pressing one opens the garden that asks", () => {
  const { view, seen } = drawnLive('root = Stack("stack", [Plot("t-moss", [])])', fixture())
  const plot = within(view.getByRole("article"))
  fireEvent.click(plot.getByRole("button", { name: "calm moth asks: Let calm-moth run bun install?" }))
  expect(plot.getByRole("button", { name: "tidal wren asks: Cap per endpoint, or per plan?" })).toBeTruthy()
  expect(seen.acts).toEqual([open("t-calm-moth")])
})

test("past two waiting questions a Plot says how many more wait inside", () => {
  const data = fixture()
  const [cap] = data.asks
  const more: Data = { ...data, asks: [...data.asks, { ...cap!, id: AskId.spelled("ask-more"), from: TendyId.spelled("t-dusk-otter") }], tendies: data.tendies.map((tendy) => ({ ...tendy, proposedName: null })), waiting: [] }
  const { view } = drawnLive('root = Stack("stack", [Plot("t-moss", [])])', more)
  expect(view.getAllByRole("button", { name: / asks: / })).toHaveLength(2)
  expect(view.getByText("and 1 more inside")).toBeTruthy()
})

test("a Plot holds its Ties, and a garden with nothing waiting has no need lines", () => {
  const { view } = drawnLive('root = Stack("stack", [Plot("t-fern", [Tie("waits for the rate limiter to land", "t-reed")])])', fixture())
  const plot = within(view.getByRole("article"))
  expect(plot.getByText("Silent 18 min · Home's machine")).toBeTruthy()
  expect(plot.queryByRole("button", { name: / asks: / })).toBeNull()
  expect(plot.getByRole("button", { name: "waits for the rate limiter to land reed" })).toBeTruthy()
})

test("a Plot of a garden that is not here draws one plain line", () => {
  const { view } = drawnLive('root = Stack("stack", [Plot("t-nobody", [])])', fixture())
  expect(view.queryByRole("article")).toBeNull()
  expect([view.getByText("That garden is not here.").tagName, view.getByText("t-nobody").tagName]).toEqual(["SPAN", "CODE"])
})

const linesOf = (data: Data): readonly string[] =>
  [...drawnLive('root = Stack("stack", [Plot("t-moss", [])])', data).view.container.querySelectorAll("article button")].map((line) => line.textContent ?? "").filter((words) => words.includes(" asks: ")).sort()

test("a Plot's line says who asks and the question itself, whatever kind of answer it takes", () => {
  const data = fixture()
  const [cap, gate] = data.asks
  const asking: Data = { ...data, asks: [{ ...cap!, questions: cap!.questions.map((question) => ({ ...question, options: [], ownWords: "shown" })) }, { ...gate!, field: { kind: "secret", signIn: null } }] }
  const signing: Data = { ...data, asks: [{ ...gate!, field: { kind: "signIn", url: "https://sign.invalid/" } }] }
  expect([...linesOf(asking), ...linesOf(signing)]).toEqual(["calm moth asks: Let calm-moth run bun install?", "tidal wren asks: Cap per endpoint, or per plan?", "calm moth asks: Let calm-moth run bun install?"])
})

test("a Plot names its Tendy's role in quiet words under its name, with no coloured chip", () => {
  const { view } = drawnLive('root = Stack("stack", [Plot("t-moss", [])])', fixture())
  const plot = view.getByRole("article")
  expect([plot.querySelector("[data-role-chip]"), plot.querySelector("[data-plot-who]")?.textContent]).toEqual([null, "Builder"])
})

test("a name proposed and a call that waits inside a garden are one line each on its plot, not drawn there in full, and each steps into the garden it is about", () => {
  const data = fixture()
  const { view, seen } = drawnLive('root = Stack("stack", [Plot("t-moss", [])])', { ...data, asks: [] })
  const plot = within(view.getByRole("article"))
  expect(plot.getAllByRole("button").map((line) => line.textContent).filter((words) => words !== "")).toEqual(["reed proposes the name “rate limiter”", "Rename reed was refused on devbox: t-reed has ended on devbox", "and 1 more inside"])
  expect(view.queryByRole("button", { name: "Keep" })).toBeNull()
  fireEvent.click(plot.getByRole("button", { name: "and 1 more inside" }))
  expect(seen.acts).toEqual([open("t-moss")])
  seen.acts.length = 0
  fireEvent.click(plot.getByRole("button", { name: "reed proposes the name “rate limiter”" }))
  expect(seen.acts).toEqual([open("t-reed")])
})

test("a call that only waits for a machine's link is a quiet line, not one that waits on you", () => {
  const data = fixture()
  const { view } = drawnLive('root = Stack("stack", [Plot("t-moss", [])])', { ...data, asks: [], tendies: data.tendies.map((tendy) => ({ ...tendy, proposedName: null })), waiting: data.waiting.slice(0, 1) })
  const line = within(view.getByRole("article")).getByRole("button", { name: "Words to reed waits for the link to devbox" })
  expect(line.className.includes("text-waits-text")).toBe(false)
})

test("a need line carries the alert glyph in the colour that means waits on you, not a small dot", () => {
  const { view } = drawnLive('root = Stack("stack", [Plot("t-moss", [])])', fixture())
  const line = within(view.getByRole("article")).getByRole("button", { name: "tidal wren asks: Cap per endpoint, or per plan?" })
  expect([line.querySelector("[data-alert-mark]")?.className.includes("bg-waits"), line.querySelector("[data-state]")]).toEqual([true, null])
})
