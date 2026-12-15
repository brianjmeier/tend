import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react"

import { AskId, RegionId, TendyId, type Ask, type AskField, type AskReply, type Question } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import type { Act, Data } from "../../../../../../packages/view/src/index"
import { GARDEN_TEMPLATE } from "../../../../../../toolkits/board/index"
import { drawnLiveAt, wrenHelpsMoss } from "../../../../test-support/descriptions/seen-live"
import { boxHeightPx, computedStyleOf, DESKTOP_LIGHT, PHONE_LIGHT } from "../../../../test-support/drawn-style"

afterEach(cleanup)

const WREN = TendyId.spelled("t-tidal-wren")
const MOSS = TendyId.spelled("t-moss")
const CHOICES = [
  { label: "Per endpoint", consequence: "Each endpoint gets its own limit.", lean: false, whole: null },
  { label: "Per plan", consequence: "One limit covers every call a plan makes.", lean: false, whole: null },
]

const asked = (id: string, words: string, change: Partial<Question>, field: AskField, askedBy: Ask["askedBy"]): Ask => ({
  id: AskId.spelled(id),
  from: WREN,
  askedBy,
  key: null,
  holdsUp: null,
  version: 1,
  changes: [],
  overdue: false,
  argument: { kind: "none" },
  context: `Why ${words}`,
  questions: [{ question: words, options: CHOICES, several: false, ownWords: "none", settings: null, ...change }],
  wait: { kind: "blocks" },
  raisedAt: "2026-11-11T10:50:00Z",
  answerBy: "2026-11-11T13:00:00Z",
  field,
})

const CHOICE: AskField = { kind: "choice" }

const EVERY_KIND: readonly Ask[] = [
  asked("ask-one", "One cap?", {}, CHOICE, "tendy"),
  asked("ask-several", "Which caps?", { several: true }, CHOICE, "tendy"),
  asked("ask-own", "Which cap, in your words?", { ownWords: "shown" }, CHOICE, "tendy"),
  asked("ask-free", "How many a minute?", { options: [], ownWords: "shown" }, CHOICE, "tendy"),
  asked("ask-secret", "The rate limiter's key?", { options: [], ownWords: "masked" }, { kind: "secret", signIn: "https://keys.example.test/new" }, "tendy"),
  asked("ask-program", "Let the tool run?", {}, CHOICE, "program"),
]

const withAsks = (asks: readonly Ask[]): Data => {
  const data = fixture()
  return { ...data, asks: [...asks, ...data.asks.filter((ask) => ask.from !== WREN)] }
}

const answering = (id: string, replies: readonly AskReply[]): Act => ({ kind: "answer", ask: AskId.spelled(id), version: 1, replies })

test("a worker's template draws each of its own questions as a kit Decision, and every kind of answer reaches the asks call", () => {
  const { view, seen } = drawnLiveAt(GARDEN_TEMPLATE, withAsks(EVERY_KIND), WREN)
  expect(view.container.querySelector("article[data-ask]")).toBeNull()
  const opened = (words: string) => {
    const line = view.container.querySelector(`[data-asks-line="${words}"]`)
    if (line !== null) fireEvent.click(within(line as HTMLElement).getByRole("button", { name: /Open/ }))
    return within(view.getByRole("region", { name: words }))
  }
  fireEvent.click(opened("One cap?").getByRole("radio", { name: /Per plan/ }))
  const several = opened("Which caps?")
  fireEvent.click(several.getByRole("checkbox", { name: /Per endpoint/ }))
  fireEvent.click(several.getByRole("checkbox", { name: /Per plan/ }))
  fireEvent.click(several.getByRole("button", { name: "Answer" }))
  const own = opened("Which cap, in your words?")
  fireEvent.change(own.getByRole("textbox"), { target: { value: "Per plan, doubled" } })
  fireEvent.click(own.getByRole("button", { name: "Answer" }))
  const free = opened("How many a minute?")
  fireEvent.change(free.getByRole("textbox"), { target: { value: "Ten" } })
  fireEvent.click(free.getByRole("button", { name: "Answer" }))
  const secret = opened("Why The rate limiter's key?")
  expect(secret.getByText("https://keys.example.test/new")).toBeTruthy()
  fireEvent.change(secret.getByLabelText("The rate limiter's key?"), { target: { value: "sk-1" } })
  fireEvent.click(secret.getByRole("button", { name: "Keep" }))
  fireEvent.click(opened("Let the tool run?").getByRole("button", { name: /^Clear without answering/ }))
  fireEvent.click(within(view.getByRole("alertdialog", { name: "Clear Linden's question?" })).getByRole("button", { name: "Clear" }))
  expect(seen.acts).toEqual([
    answering("ask-one", [{ kind: "picked", labels: ["Per plan"], words: "" }]),
    answering("ask-several", [{ kind: "picked", labels: ["Per endpoint", "Per plan"], words: "" }]),
    answering("ask-own", [{ kind: "words", words: "Per plan, doubled" }]),
    answering("ask-free", [{ kind: "words", words: "Ten" }]),
    answering("ask-secret", [{ kind: "words", words: "sk-1" }]),
    { kind: "dismiss", ask: AskId.spelled("ask-program") },
  ])
})

test("a question waiting as a line offers Clear beside Open, and the open card, as the oldest of its Tendy's Safety asks, offers to clear them together, which asks first and then clears each", async () => {
  const safety = [asked("ask-one", "One cap?", {}, CHOICE, "safety"), asked("ask-several", "Which caps?", { several: true }, CHOICE, "safety")]
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Asks("own")])', withAsks(safety), WREN)
  const line = view.container.querySelector<HTMLElement>('[data-asks-line="Which caps?"]')!
  fireEvent.click(within(line).getByRole("button", { name: /^Clear without answering/ }))
  const card = within(view.getByRole("region", { name: "One cap?" }))
  fireEvent.click(card.getByRole("button", { name: "Clear the 2 Safety asks" }))
  const confirm = within(view.getByRole("alertdialog", { name: "Clear these 2 Safety asks?" }))
  expect(confirm.getByText(/without an answer/)).toBeTruthy()
  fireEvent.click(confirm.getByRole("button", { name: "Clear the 2 Safety asks" }))
  await waitFor(() => expect(seen.acts).toEqual([{ kind: "dismiss", ask: AskId.spelled("ask-several") }, { kind: "dismiss", ask: AskId.spelled("ask-one") }, { kind: "dismiss", ask: AskId.spelled("ask-several") }]))
})

test.each([
  { width: 390, options: CHOICES.map((option) => ({ ...option, consequence: "" })), desktop: "flex" },
  { width: 620, options: CHOICES, desktop: "grid" },
])("at $width px the ask on the canvas stacks both answers in a single column", ({ width, options, desktop }) => {
  const ask = asked("ask-one", "One cap?", { options }, CHOICE, "tendy")
  const { view } = drawnLiveAt(GARDEN_TEMPLATE, withAsks([ask]), WREN)
  const group = view.getByRole("radiogroup", { name: "One cap?" })
  expect(within(group).getAllByRole("radio")).toHaveLength(2)
  const phone = computedStyleOf(group, { ...PHONE_LIGHT, containerWidth: width })
  expect([phone.get("display"), phone.get("flex-direction")]).toEqual(["flex", "column"])
  const wide = computedStyleOf(group, DESKTOP_LIGHT)
  expect(wide.get("display")).toBe(desktop)
  expect(wide.get("flex-direction")).not.toBe("column")
})

test("on a phone a question waiting as a line keeps room for its words, so its presses wrap under it", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Asks("own")])', withAsks(EVERY_KIND.slice(0, 2)), WREN)
  const line = view.container.querySelector<HTMLElement>('[data-asks-line="Which caps?"]')!
  expect(within(line).getByText("Which caps?").parentElement!.className.split(" ")).toContain("basis-[16rem]")
})

test("a Tendy's own questions are cleared one at a time, with no press clearing several", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Asks("own")])', withAsks(EVERY_KIND.slice(0, 2)), WREN)
  expect(view.queryByRole("button", { name: /^Clear (the|all)/ })).toBeNull()
})

test("the first question is open and the rest wait as lines that open in place", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Asks("own")])', withAsks(EVERY_KIND.slice(0, 2)), WREN)
  expect([view.getByRole("region", { name: "One cap?" }) !== null, view.queryByRole("region", { name: "Which caps?" }), view.container.querySelector('[data-asks-line="Which caps?"]') !== null]).toEqual([true, null, true])
})

test("a question waiting as a line carries the alert mark, and in the asker's own garden does not say who asks", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Asks("own")])', withAsks(EVERY_KIND.slice(0, 2)), WREN)
  const line = view.container.querySelector<HTMLElement>('[data-asks-line="Which caps?"]')!
  expect([line.querySelector("[data-alert-mark]") !== null, line.textContent?.includes("Linden asks")]).toEqual([true, false])
})

test("a helper's program ask waiting as a line is its question, with the Tendy that asks named once below it", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Asks("own")])', wrenHelpsMoss(withAsks([asked("ask-one", "One cap?", {}, CHOICE, "program"), asked("ask-two", "Which caps?", {}, CHOICE, "program")])), MOSS)
  const line = view.container.querySelector<HTMLElement>("[data-asks-line]")!
  expect([line.dataset.asksLine, line.textContent]).toEqual(["Which caps?", "Which caps?Safety reviewer for Moss asksClearOpen"])
})

test("with inside, a question asked further in is a line that steps into the garden it arose in, never answered here", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Asks("inside")])', fixture(), MOSS)
  expect(view.queryByRole("radio")).toBeNull()
  const lines = [...view.container.querySelectorAll("[data-need]")]
  expect(lines.map((line) => line.textContent)).toEqual(["Linden asks: Cap per endpoint, or per plan?", "Maple asks: Let Maple run bun install?"])
  fireEvent.click(lines[0]!)
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "tendy", tendy: WREN } }])
})

test("with own, nothing asked further in is drawn, and a garden with no question of its own draws nothing", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Asks("own")])', fixture(), MOSS)
  expect([view.container.querySelector("[data-need]"), view.container.querySelector("[data-asks]")]).toEqual([null, null])
})

test("on a touch screen each question waiting further in is a line at least 40 px tall", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Asks("inside")])', fixture(), MOSS)
  const lines = [...view.container.querySelectorAll("[data-need]")]
  expect(lines.map((line) => boxHeightPx(line, PHONE_LIGHT) >= 40)).toEqual([true, true])
})

test("a card a toolkit drew in the region named for it stands with the asks on any board, its words and presses whole and what each press runs folded", () => {
  const card: Data["drawn"][number] = {
    by: WREN,
    region: RegionId.spelled("settings"),
    view: { kind: "card", items: [{ kind: "prose", markdown: "Change in Linden:\n\n- **Automations**: On (now Off)" }, { kind: "press", label: "Change 1 setting", tool: "settings.change", input: { garden: WREN, changes: [] }, open: [], glyph: "play" }, { kind: "press", label: "Drop", tool: "settings.change", input: { garden: WREN, changes: [] }, open: [], glyph: "trash" }] },
    made: { kind: "toolkit", toolkit: "settings" as never },
    at: "2026-11-11T11:00:00Z",
  }
  const data = fixture()
  const { view } = drawnLiveAt(GARDEN_TEMPLATE, { ...data, drawn: [...data.drawn, card] }, WREN)
  const asks = view.container.querySelector("[data-asks]") as HTMLElement
  const presses = within(asks).getAllByRole("button").map((one) => one.textContent)
  expect([within(asks).getByText("Automations").closest("[data-drawing-card]") !== null, presses.includes("Change 1 setting"), presses.includes("Drop"), presses.filter((one) => one === "Show what these run").length, asks.querySelector("[data-runs]")]).toEqual([true, true, true, 1, null])
})

test("a Tendy's ask for two secrets is titled by the garden that needs them, takes each hidden as it is typed beside its name, says the Tendy never hears the words, and sends them only in the one answer Keep gives", () => {
  const secrets: Ask = {
    ...asked("ask-secrets", "Linear API key", { options: [], ownWords: "masked" }, { kind: "secret", signIn: null }, "tendy"),
    context: "Shed needs 2 secrets",
    questions: [
      { question: "Linear API key", options: [], several: false, ownWords: "masked", settings: null },
      { question: "GitHub token", options: [], several: false, ownWords: "masked", settings: null },
    ],
  }
  const { view, seen } = drawnLiveAt(GARDEN_TEMPLATE, withAsks([secrets]), WREN)
  const card = within(view.getByRole("region", { name: "Shed needs 2 secrets" }))
  const fields = [card.getByLabelText("Linear API key"), card.getByLabelText("GitHub token")] as HTMLInputElement[]
  const keep = card.getByRole("button", { name: "Keep" }) as HTMLButtonElement
  const unready = keep.disabled
  expect([fields.map((field) => [field.type, field.placeholder]), unready, card.getByText(/hears that you typed them, never what they are\.$/) !== null]).toEqual([[["password", "Paste…"], ["password", "Paste…"]], true, true])
  fireEvent.change(fields[0]!, { target: { value: "lin_made_up" } })
  fireEvent.change(fields[1]!, { target: { value: "ghp_made_up" } })
  expect(view.container.textContent?.includes("made_up")).toBe(false)
  fireEvent.click(keep)
  expect(seen.acts).toEqual([answering("ask-secrets", [{ kind: "words", words: "lin_made_up" }, { kind: "words", words: "ghp_made_up" }])])
})
