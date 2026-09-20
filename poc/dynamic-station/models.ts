/**
 * What each model on the ladder accepts, learned by probing the endpoint
 * once (2026-09-18). A 400 is the teacher: `kimi-k2.7-code` refuses any
 * temperature but 1, and the models that report reasoning tokens each
 * answer to a different knob. Latencies are the probe's own, on a
 * one-line question.
 */

import type { ReasoningStyle } from "./opencode"

export type ModelEntry = {
  readonly id: string
  readonly reasoning: ReasoningStyle
  readonly isJsonModeOk: boolean
  readonly temperature: number
  readonly isPremium: boolean
  readonly probedLatencyMs: number
  readonly note: string
}

export const MODELS: readonly ModelEntry[] = [
  {
    id: "glm-5.3-flash",
    reasoning: "as-is",
    isJsonModeOk: true,
    temperature: 0,
    isPremium: false,
    probedLatencyMs: 1803,
    note: "reports no reasoning tokens — no knob needed",
  },
  {
    id: "deepseek-v4-flash",
    reasoning: "as-is",
    isJsonModeOk: true,
    temperature: 0,
    isPremium: false,
    probedLatencyMs: 1003,
    note: "reports no reasoning tokens — no knob needed",
  },
  {
    id: "deepseek-v4.1-flash",
    reasoning: "thinking-disabled",
    isJsonModeOk: true,
    temperature: 0,
    isPremium: false,
    probedLatencyMs: 1183,
    note: "reasoning_effort is accepted and ignored; thinking:{type:disabled} takes reasoning to zero",
  },
  {
    id: "qwen3.8-flash",
    reasoning: "thinking-disabled",
    isJsonModeOk: true,
    temperature: 0,
    isPremium: false,
    probedLatencyMs: 1120,
    note: "same: only thinking:{type:disabled} takes reasoning to zero",
  },
  {
    id: "kimi-k2.7-code",
    reasoning: "as-is",
    isJsonModeOk: true,
    temperature: 1,
    isPremium: false,
    probedLatencyMs: 2181,
    note: "400s on any temperature but 1, so its answers vary run to run",
  },
  {
    id: "glm-5.3",
    reasoning: "effort-low",
    isJsonModeOk: true,
    temperature: 0,
    isPremium: false,
    probedLatencyMs: 2527,
    note: "reasoning_effort:low takes reasoning to zero",
  },
  {
    id: "kimi-k3",
    reasoning: "effort-minimal",
    isJsonModeOk: true,
    temperature: 1,
    isPremium: true,
    probedLatencyMs: 2295,
    note: "premium cap — reasoning never reaches zero; minimal is the floor. Temperature 1 like its sibling",
  },
]

export const LADDER: readonly string[] = MODELS.map((model) => model.id)

const FALLBACK: ModelEntry = {
  id: "glm-5.3-flash",
  reasoning: "as-is",
  isJsonModeOk: true,
  temperature: 0,
  isPremium: false,
  probedLatencyMs: 1803,
  note: "",
}

export const entryOf = (id: string): ModelEntry => MODELS.find((model) => model.id === id) ?? { ...FALLBACK, id }
