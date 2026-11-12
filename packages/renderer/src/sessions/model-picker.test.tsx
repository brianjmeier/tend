import "../../test-support/test-dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "../../test-support/render"

import { lastKnownModels, ModelPicker } from "./model-picker"
import type { ModelChoice } from "./use-chat"

afterEach(cleanup)

const LUNA: ModelChoice = { value: "litellm/openai/us/gpt-5.6-luna", provider: "litellm", id: "openai/us/gpt-5.6-luna", name: "GPT 5.6 Luna", cost: { input: 0.2, output: 0.8 } }
const FLASH: ModelChoice = { value: "litellm/fireworks/global/deepseek-v4-1-flash", provider: "litellm", id: "fireworks/global/deepseek-v4-1-flash", name: "DeepSeek V4.1 Flash" }
const FABLE: ModelChoice = { value: "litellm/anthropic/us/claude-fable-5", provider: "litellm", id: "anthropic/us/claude-fable-5", name: "Claude Fable 5", refusal: "Claude Fable 5 costs $10.00 per 1M input tokens; Safety allows at most $0.50." }
const SONNET: ModelChoice = { value: "anthropic/claude-sonnet-5", provider: "anthropic", id: "claude-sonnet-5", name: "Sonnet 5" }

const picker = (rows: readonly ModelChoice[], chosen: string[] = [], refreshing = false) =>
  render(<ModelPicker rows={rows} refreshing={refreshing} current={LUNA.value} defaultKey={null} label="Model" onChoose={choice => chosen.push(choice.value)} />)

const shown = (view: ReturnType<typeof picker>) =>
  within(view.getByRole("menu", { name: "Model" })).queryAllByRole("menuitemradio").map(row => row.getAttribute("aria-label")?.split(",")[0])

test("search filters the choices by name or route, and clearing it brings them back", () => {
  const view = picker([LUNA, FLASH, SONNET])
  const search = view.getByRole("searchbox", { name: "Search models" })
  fireEvent.change(search, { target: { value: "deepseek" } })
  expect(shown(view)).toEqual(["DeepSeek V4.1 Flash"])
  fireEvent.change(search, { target: { value: "anthropic sonnet" } })
  expect(shown(view)).toEqual(["Sonnet 5"])
  fireEvent.change(search, { target: { value: "nothing-like-this" } })
  expect(view.getByText("No model matches “nothing-like-this”")).toBeDefined()
  fireEvent.change(search, { target: { value: "" } })
  expect(shown(view)).toEqual(["GPT 5.6 Luna", "DeepSeek V4.1 Flash", "Sonnet 5"])
})

test("choices are grouped under their program's route, the current one checked", () => {
  const view = picker([LUNA, SONNET, FLASH])
  const groups = within(view.getByRole("menu", { name: "Model" })).getAllByRole("group")
  expect(groups.map(group => group.getAttribute("aria-label"))).toEqual(["litellm/openai/us", "anthropic", "litellm/fireworks/global"])
  expect(within(groups[0]!).getByRole("menuitemradio", { name: /GPT 5.6 Luna/ }).getAttribute("aria-checked")).toBe("true")
})

test("refused choices wait behind a toggle; shown, each names its reason in place and cannot be picked", () => {
  const chosen: string[] = []
  const view = picker([LUNA, FABLE], chosen)
  expect(shown(view)).toEqual(["GPT 5.6 Luna"])
  const toggle = view.getByRole("button", { name: "Show 1 refused" })
  fireEvent.click(toggle)
  expect(toggle.getAttribute("aria-pressed")).toBe("true")
  const fable = view.getByRole("menuitemradio", { name: /Claude Fable 5/ })
  expect(fable.getAttribute("aria-disabled")).toBe("true")
  expect(fable.textContent).toContain("Safety allows at most $0.50.")
  fireEvent.click(fable)
  expect(chosen).toEqual([])
})

test("while the list refreshes behind it, the last known choices stay pickable and say so", () => {
  const chosen: string[] = []
  const view = picker([LUNA], chosen, true)
  expect(view.getByRole("status").textContent).toBe("Refreshing the list…")
  fireEvent.click(view.getByRole("menuitemradio", { name: /GPT 5.6 Luna/ }))
  expect(chosen).toEqual([LUNA.value])
})

test("the last known list is kept per owner and key", () => {
  const owner = {}
  expect(lastKnownModels(owner).get("prs")).toBeUndefined()
  lastKnownModels(owner).set("prs", [LUNA])
  expect(lastKnownModels(owner).get("prs")).toEqual([LUNA])
  expect(lastKnownModels({}).get("prs")).toBeUndefined()
})
