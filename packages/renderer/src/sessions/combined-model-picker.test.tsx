import "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "@testing-library/react"
import type { ConversationProgramsAnswer } from "../../../tend/src/index"
import { CombinedModelPicker } from "./combined-model-picker"
import type { ModelChoice } from "./use-chat"

afterEach(cleanup)

const programs: ConversationProgramsAnswer = {
  currentProgram: "pi",
  programs: [
    { id: "pi", label: "Pi", state: "ready", available: true },
    { id: "claude-code", label: "Claude Code", state: "ready", available: true },
  ],
}
const rows: ModelChoice[] = [
  { value: "litellm/fireworks/global/deepseek-v4-1-flash", provider: "litellm", id: "fireworks/global/deepseek-v4-1-flash", name: "DeepSeek V4.1 Flash", cost: { input: 0.22, output: 0.66 } },
  { value: "litellm/venice/us/deepseek-v4-1-flash", provider: "litellm", id: "venice/us/deepseek-v4-1-flash", name: "DeepSeek V4.1 Flash", cost: { input: 0.375, output: 1.5 } },
]

function mount(overrides: Partial<Parameters<typeof CombinedModelPicker>[0]> = {}) {
  const calls: unknown[] = []
  const props: Parameters<typeof CombinedModelPicker>[0] = {
    sessionId: "s1", face: { program: "pi", label: "Pi" }, active: true, busy: false,
    open: true, onOpenChange: () => {}, modelName: null, currentModel: null,
    rows, defaultKey: null, onModel: choice => { calls.push(["model", choice.value]) },
    onDefault: () => {}, loadPrograms: async () => programs,
    ...overrides,
  }
  return { ...render(<CombinedModelPicker {...props} />), calls }
}

test("one trigger opens the catalog even when the resting worker has no model name", async () => {
  const openings: boolean[] = []
  const view = mount({ open: false, rows: [], onOpenChange: open => { openings.push(open) } })
  const trigger = view.getByRole("button", { name: /Provider and model: Pi, choose model/i })
  expect(trigger.getAttribute("aria-haspopup")).toBe("dialog")
  fireEvent.click(trigger)
  expect(openings).toEqual([true])
  expect(view.calls).toEqual([])
})

test("tabs and search browse without configuring the running program", async () => {
  const view = mount()
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  const claude = await within(dialog).findByRole("tab", { name: "Claude Code" })
  const pi = within(dialog).getByRole("tab", { name: "Pi" })
  expect(claude.tabIndex).toBe(-1)
  pi.focus()
  fireEvent.keyDown(pi, { key: "ArrowDown" })
  expect(claude.getAttribute("aria-selected")).toBe("true")
  expect(document.activeElement).toBe(claude)
  expect(within(dialog).queryByRole("menuitemradio", { name: /DeepSeek/ })).toBeNull()
  expect(view.calls).toEqual([])
  fireEvent.click(pi)
  fireEvent.change(within(dialog).getByRole("searchbox", { name: "Search models" }), { target: { value: "venice" } })
  expect(within(dialog).getAllByRole("menuitemradio", { name: /DeepSeek/ })).toHaveLength(1)
  expect(within(dialog).getByRole("menuitemradio", { name: /DeepSeek/ }).textContent).toContain("$0.375 in · $1.5 out / 1M")
  expect(view.calls).toEqual([])
})

test("duplicate names keep route and input/output cost, and choose one exact route", async () => {
  const view = mount()
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  await within(dialog).findByRole("tab", { name: "Pi" })
  const choices = within(dialog).getAllByRole("menuitemradio", { name: /DeepSeek/ })
  expect(choices.map(choice => choice.textContent)).toEqual([
    "DeepSeek V4.1 Flashlitellm/fireworks/global$0.22 in · $0.66 out / 1M",
    "DeepSeek V4.1 Flashlitellm/venice/us$0.375 in · $1.5 out / 1M",
  ])
  fireEvent.click(choices[1]!)
  expect(view.calls).toEqual([["model", rows[1]!.value]])
})

test("a stale nonselectable catalog remains visible and cannot configure", async () => {
  const view = mount({ disabled: true, note: "Catalog too old to select" })
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  await within(dialog).findByRole("tab", { name: "Pi" })
  expect(within(dialog).getByRole("status").textContent).toContain("too old")
  const choice = within(dialog).getAllByRole("menuitemradio", { name: /DeepSeek/ })[0]!
  expect(choice.getAttribute("aria-disabled")).toBe("true")
  fireEvent.click(choice)
  expect(view.calls).toEqual([])
})

test("another program tab explains the pending atomic choice without an intermediate write", async () => {
  const view = mount()
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  fireEvent.click(await within(dialog).findByRole("tab", { name: "Claude Code" }))
  expect(view.calls).toEqual([])
  expect(dialog.textContent).toContain("Choosing one will switch the program and model together.")
  expect(within(dialog).queryByRole("button", { name: /Switch to/ })).toBeNull()
})
