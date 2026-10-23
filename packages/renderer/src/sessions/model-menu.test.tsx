import "../../test-support/test-dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "../../test-support/render"

import { ModelMenu } from "./model-menu"
import type { ModelChoice } from "./use-chat"

afterEach(cleanup)

test("the model menu prints upstream provider and input/output price for same-name routes", () => {
  const rows: ModelChoice[] = [
    { value: "litellm/fireworks/global/deepseek-v4-1-flash", provider: "litellm", id: "fireworks/global/deepseek-v4-1-flash", name: "DeepSeek V4.1 Flash", cost: { input: 0.22, output: 0.66 }, contextWindow: 128000, maxTokens: 8192, reasoning: true, images: false },
    { value: "litellm/venice/us/deepseek-v4-1-flash", provider: "litellm", id: "venice/us/deepseek-v4-1-flash", name: "DeepSeek V4.1 Flash", cost: { input: 0.375, output: 1.5 } },
  ]
  const view = render(<div style={{ width: 280 }}><ModelMenu rows={rows} current={rows[0]!.value} defaultKey={null} onChoose={() => {}} onDefault={() => {}} /></div>)
  const choices = within(view.getByRole("menu", { name: "Model" })).getAllByRole("menuitemradio")
  expect(choices.map(choice => choice.textContent)).toEqual([
    "DeepSeek V4.1 Flashlitellm/fireworks/global$0.22 in · $0.66 out / 1M",
    "DeepSeek V4.1 Flashlitellm/venice/us$0.375 in · $1.5 out / 1M",
  ])
  expect(choices.map(choice => choice.getAttribute("aria-checked"))).toEqual(["true", "false"])
  expect(view.getByRole("menu", { name: "Model" }).className).toContain("w-full max-w-[360px]")
  expect(view.getAllByRole("button", { name: /Make DeepSeek/ })).toHaveLength(2)
  expect(choices[0]!.className).toContain("phone:min-h-11")
  expect(view.getAllByRole("button", { name: /Make DeepSeek/ })[0]!.className).toContain("phone:size-11")
  expect(choices[0]!.querySelectorAll("span.block")).toHaveLength(3)
  expect(choices[0]!.getAttribute("aria-description")).toBe("Context 128,000 tokens · Output up to 8,192 tokens · Reasoning")
})

test("a model menu without a default action renders no star", () => {
  const row: ModelChoice = { value: "anthropic/claude-sonnet-5", provider: "anthropic", id: "claude-sonnet-5", name: "Sonnet 5" }
  const view = render(<ModelMenu rows={[row]} current={null} defaultKey={null} onChoose={() => {}} />)
  expect(view.getByRole("menuitemradio", { name: /Sonnet 5/ })).toBeDefined()
  expect(view.queryByRole("button", { name: /station's default/ })).toBeNull()
})

test("legacy rows are collapsed until opened, and select with one click", () => {
  const calls: string[] = []
  const rows: ModelChoice[] = [
    { value: "sonnet", id: "sonnet", name: "Sonnet" },
    { value: "opus-old", id: "opus-old", name: "Opus Old", legacy: true },
  ]
  const view = render(<ModelMenu rows={rows} current={null} defaultKey={null} onChoose={choice => calls.push(choice.value)} />)
  expect(view.getByRole("menuitemradio", { name: /Sonnet/ })).toBeDefined()
  expect(view.queryByRole("menuitemradio", { name: /Opus Old/ })).toBeNull()
  const section = view.getByRole("button", { name: /Legacy models/ })
  expect(section.getAttribute("aria-expanded")).toBe("false")
  fireEvent.click(section)
  expect(section.getAttribute("aria-expanded")).toBe("true")
  fireEvent.click(view.getByRole("menuitemradio", { name: /Opus Old/ }))
  expect(calls).toEqual(["opus-old"])
})

test("the selected legacy model is visible when the menu opens", () => {
  const row: ModelChoice = { value: "opus-old", id: "opus-old", name: "Opus Old", legacy: true }
  const view = render(<ModelMenu rows={[row]} current={row.value} defaultKey={null} onChoose={() => {}} />)
  expect(view.getByRole("button", { name: /Legacy models/ }).getAttribute("aria-expanded")).toBe("true")
  expect(view.getByRole("menuitemradio", { name: /Opus Old/ }).getAttribute("aria-checked")).toBe("true")
})

test("a starred legacy default is visible when the menu opens", () => {
  const row: ModelChoice = { value: "opus-old", id: "opus-old", name: "Opus Old", legacy: true }
  const view = render(<ModelMenu rows={[row]} current={null} defaultKey={row.value} onChoose={() => {}} onDefault={() => {}} />)
  expect(view.getByRole("button", { name: /Legacy models/ }).getAttribute("aria-expanded")).toBe("true")
  expect(view.getByRole("button", { name: /Opus Old.*is the station's default/ })).toBeDefined()
})

test("a capped station's picker shows over-cap and unpriced rows disabled with their reason, and choosing one sends nothing", () => {
  const chosen: string[] = []
  const defaults: (string | null)[] = []
  const rows: ModelChoice[] = [
    { value: "litellm/openai/us/gpt-5.6-luna", provider: "litellm", id: "openai/us/gpt-5.6-luna", name: "GPT 5.6 Luna", cost: { input: 0.2, output: 0.8 } },
    { value: "litellm/anthropic/us/claude-fable-5", provider: "litellm", id: "anthropic/us/claude-fable-5", name: "Claude Fable 5", cost: { input: 10, output: 50 }, refusal: "Claude Fable 5 costs $10.00 per 1M input tokens; Safety allows at most $0.50." },
    { value: "litellm/mystery", provider: "litellm", id: "mystery", name: "Mystery", refusal: "Mystery reports no price per 1M input tokens; Safety allows only priced models up to $0.50." },
  ]
  const view = render(<ModelMenu rows={rows} current={null} defaultKey={null} onChoose={choice => chosen.push(choice.value)} onDefault={choice => defaults.push(choice?.value ?? null)} />)
  const fable = view.getByRole("menuitemradio", { name: /Claude Fable 5/ })
  const mystery = view.getByRole("menuitemradio", { name: /Mystery/ })
  expect(fable.getAttribute("aria-disabled")).toBe("true")
  expect(fable.textContent).toContain("Claude Fable 5 costs $10.00 per 1M input tokens; Safety allows at most $0.50.")
  expect(mystery.getAttribute("aria-disabled")).toBe("true")
  expect(mystery.textContent).toContain("Mystery reports no price per 1M input tokens")
  fireEvent.click(fable)
  fireEvent.click(mystery)
  for (const star of view.getAllByRole("button", { name: /Make (Claude Fable 5|Mystery)/ })) fireEvent.click(star)
  expect(chosen).toEqual([])
  expect(defaults).toEqual([])
  fireEvent.click(view.getByRole("menuitemradio", { name: /GPT 5.6 Luna/ }))
  expect(chosen).toEqual(["litellm/openai/us/gpt-5.6-luna"])
})
