import { expect, test } from "bun:test"

import { publicModelChoices } from "./program-palette"

test("qualified choices keep Claude and Codex aliases exactly, using only the program's selectable options", () => {
  const choices = publicModelChoices([
    { value: "sonnet", label: "Claude Sonnet" },
    { value: "gpt-5.3-codex", label: "Codex 5.3" },
  ], { models: [
    { value: "sonnet", label: "Wrong label", apiKey: "private" },
    { value: "gpt-5.3-codex", label: "Wrong label", endpoint: "private" },
    { value: "not-offered", label: "Ghost" },
  ] })
  expect(choices).toEqual([
    { value: "sonnet", label: "Claude Sonnet", name: "Claude Sonnet" },
    { value: "gpt-5.3-codex", label: "Codex 5.3", name: "Codex 5.3" },
  ])
  expect(JSON.stringify(choices)).not.toContain("private")
})

test("a qualified choice keeps the model its alias resolves to, so a station names it by its exact id", () => {
  expect(publicModelChoices([{ value: "opus", label: "Opus 5.5", resolves: "claude-opus-5-5" }, { value: "claude-opus-5", label: "Opus 5" }], { models: [] }))
    .toEqual([{ value: "opus", label: "Opus 5.5", name: "Opus 5.5", resolves: "claude-opus-5-5" }, { value: "claude-opus-5", label: "Opus 5", name: "Opus 5" }])
})

test("qualified choices keep an explicit legacy marker from an offered program model", () => {
  expect(publicModelChoices([{ value: "gpt-5.6-sol", label: "GPT-5.6 Sol" }], {
    models: [{ value: "gpt-5.6-sol", legacy: true, apiKey: "private" }],
  })).toEqual([{ value: "gpt-5.6-sol", label: "GPT-5.6 Sol", name: "GPT-5.6 Sol", legacy: true }])
})

test("qualified Pi routes keep validated public metadata and omit arbitrary or invalid fields", () => {
  const choices = publicModelChoices([
    { value: "litellm/fireworks/global/flash", label: "Flash" },
    { value: "litellm/venice/global/flash", label: "Flash" },
  ], { models: [
    { provider: "litellm", id: "fireworks/global/flash", cost: { input: 0.22, output: 0.66, cacheRead: 0.1 },
      contextWindow: 128_000, maxTokens: 8_000, reasoning: true, input: ["text", "image"], apiKey: "private" },
    { provider: "litellm", id: "venice/global/flash", cost: { input: -1, output: 2 },
      contextWindow: -1, maxTokens: Infinity, reasoning: false, input: ["image"], endpoint: "private" },
    { provider: "litellm", id: "other", cost: { input: 1, output: 1 } },
  ] })
  expect(choices).toEqual([
    { value: "litellm/fireworks/global/flash", label: "Flash", name: "Flash", provider: "litellm", id: "fireworks/global/flash",
      cost: { input: 0.22, output: 0.66 }, contextWindow: 128_000, maxTokens: 8_000, reasoning: true, input: ["text", "image"], image: true },
    { value: "litellm/venice/global/flash", label: "Flash", name: "Flash", provider: "litellm", id: "venice/global/flash", reasoning: false },
  ])
  expect(JSON.stringify(choices)).not.toContain("private")
})
