import { describe, expect, test } from "bun:test"

import type { AgentChoice, AgentModelCatalog } from "../../../../packages/tend/src/index"
import { emptyStateDocument, type StateDocument } from "../state/state-document"
import { NO_AGENT_OVERRIDE, nextFallback, resolveStationChoice, resolveStationLaunch, stationAgentsOf } from "./agent-policy"
import { choiceRefusal, markRefusedModels, modelAllowedFor, type StationModelGate } from "./model-limits"

const LUNA = { provider: "litellm", modelId: "openai/us/gpt-5.6-luna" }
const DEEPSEEK = { provider: "litellm", modelId: "fireworks/global/deepseek-v4-1-flash" }
const FABLE = { provider: "litellm", modelId: "anthropic/us/claude-fable-5" }
const MYSTERY = { provider: "litellm", modelId: "mystery" }

const CATALOG: Pick<AgentModelCatalog, "rows"> = {
  rows: [
    { value: "litellm/openai/us/gpt-5.6-luna", name: "GPT 5.6 Luna", cost: { input: 0.2, output: 0.8 } },
    { value: "litellm/fireworks/global/deepseek-v4-1-flash", name: "DeepSeek V4.1 Flash", cost: { input: 0.1, output: 0.3 } },
    { value: "litellm/anthropic/us/claude-fable-5", name: "Claude Fable 5", cost: { input: 10, output: 50 } },
    { value: "litellm/mystery", name: "Mystery" },
  ],
}

const gate = (over: Partial<StationModelGate> = {}): StationModelGate => ({
  title: "Safety",
  maxInputPerMillion: 0.5,
  defaults: [{ program: "pi", model: LUNA }, { program: "pi", model: DEEPSEEK }],
  catalogOf: (program) => (program === "pi" ? CATALOG : undefined),
  ...over,
})

const documentWith = (agent: AgentChoice | undefined, global?: AgentChoice): StateDocument => {
  const empty = emptyStateDocument()
  return {
    ...empty,
    ...(global === undefined ? {} : { agents: { default: global } }),
    stations: [{ id: "safety", title: "Safety", sessions: [], ...(agent === undefined ? {} : { defaults: { agent } }) } as unknown as StateDocument["stations"][number]],
  }
}

describe("modelAllowedFor", () => {
  test("a model priced above the cap is refused with its name, its price and the cap", () => {
    expect(modelAllowedFor(gate(), "litellm/anthropic/us/claude-fable-5", CATALOG.rows[2])).toEqual({
      allowed: false,
      reason: "Claude Fable 5 costs $10.00 per 1M input tokens; Safety allows at most $0.50.",
    })
  })

  test("a model priced within the cap is allowed", () => {
    expect(modelAllowedFor(gate(), "litellm/openai/us/gpt-5.6-luna", CATALOG.rows[0])).toEqual({ allowed: true })
  })

  test("a model whose row reports no price, or that no row names, is refused", () => {
    expect(modelAllowedFor(gate(), "litellm/mystery", CATALOG.rows[3])).toEqual({
      allowed: false,
      reason: "Mystery reports no price per 1M input tokens; Safety allows only priced models up to $0.50.",
    })
    expect(modelAllowedFor(gate(), "litellm/unknown", undefined)).toEqual({
      allowed: false,
      reason: "litellm/unknown reports no price per 1M input tokens; Safety allows only priced models up to $0.50.",
    })
  })

  test("a choice naming no model is refused, since its price cannot be known", () => {
    expect(choiceRefusal(gate(), { program: "pi" })).toBe("Safety runs only a named model priced at most $0.50 per 1M input tokens; this choice names none.")
  })
})

describe("a capped station's launch", () => {
  const station = (models: StationModelGate | undefined) => stationAgentsOf("safety", { id: "pi" }, [{ id: "pi" }, { id: "claude-code" }], models)

  test("a stored over-cap default launches the station's declared in-cap model and says why once", () => {
    const launch = resolveStationLaunch(documentWith({ program: "pi", model: FABLE }), station(gate()), NO_AGENT_OVERRIDE)
    expect(launch).toEqual({
      choice: { program: "pi", model: LUNA },
      replaced: "Claude Fable 5 costs $10.00 per 1M input tokens; Safety allows at most $0.50.",
    })
  })

  test("a stored in-cap default launches as stored", () => {
    expect(resolveStationChoice(documentWith({ program: "pi", model: DEEPSEEK }), station(gate()), NO_AGENT_OVERRIDE)).toEqual({ program: "pi", model: DEEPSEEK })
  })

  test("with nothing stored the station never falls through to the global default", () => {
    const opus = { program: "claude-code", model: { modelId: "claude-opus-5-5" } }
    expect(resolveStationChoice(documentWith(undefined, opus), station(gate()), NO_AGENT_OVERRIDE)).toEqual({ program: "pi", model: LUNA })
  })

  test("a declared default whose price is known to be over the cap is skipped", () => {
    const priced = gate({ defaults: [{ program: "pi", model: FABLE }, { program: "pi", model: DEEPSEEK }] })
    expect(resolveStationChoice(documentWith(undefined), station(priced), NO_AGENT_OVERRIDE)).toEqual({ program: "pi", model: DEEPSEEK })
  })

  test("before the program's catalog is learned, the station's declared default launches", () => {
    const unlearned = gate({ catalogOf: () => undefined })
    expect(resolveStationChoice(documentWith({ program: "pi", model: FABLE }), station(unlearned), NO_AGENT_OVERRIDE)).toEqual({ program: "pi", model: LUNA })
  })

  test("an explicit model over the cap is refused, not replaced", () => {
    expect(() => resolveStationChoice(documentWith(undefined), station(gate()), { program: "pi", model: FABLE }))
      .toThrow("Claude Fable 5 costs $10.00 per 1M input tokens; Safety allows at most $0.50.")
    expect(() => resolveStationChoice(documentWith(undefined), station(gate()), { program: "pi", model: MYSTERY }))
      .toThrow("Mystery reports no price per 1M input tokens; Safety allows only priced models up to $0.50.")
    expect(resolveStationChoice(documentWith(undefined), station(gate()), { program: "pi", model: DEEPSEEK, effort: "high" }))
      .toEqual({ program: "pi", model: DEEPSEEK, effort: "high" })
  })

  test("an uncapped station is unaffected", () => {
    expect(resolveStationChoice(documentWith({ program: "pi", model: FABLE }), station(undefined), NO_AGENT_OVERRIDE)).toEqual({ program: "pi", model: FABLE })
  })
})

describe("a capped station's fallback", () => {
  test("a rung over the cap is skipped", () => {
    const capped = gate()
    const ladder = [{ program: "pi", model: FABLE }, { program: "pi", model: DEEPSEEK }]
    const offered = ladder.filter((rung) => choiceRefusal(capped, rung) === undefined)
    expect(nextFallback(offered, { program: "claude-code" }, { at: 0, marks: [] })).toEqual({ program: "pi", model: DEEPSEEK })
  })
})

describe("markRefusedModels", () => {
  test("each refused row carries its refusal; allowed rows carry none", () => {
    const rows = [{ value: "litellm/openai/us/gpt-5.6-luna", name: "GPT 5.6 Luna", cost: { input: 0.2, output: 0.8 } }, { value: "litellm/anthropic/us/claude-fable-5", name: "Claude Fable 5", cost: { input: 10, output: 50 } }, { provider: "litellm", id: "mystery", name: "Mystery" }]
    expect(markRefusedModels(gate(), rows)).toEqual([
      rows[0],
      { ...rows[1], refusal: "Claude Fable 5 costs $10.00 per 1M input tokens; Safety allows at most $0.50." },
      { ...rows[2], refusal: "Mystery reports no price per 1M input tokens; Safety allows only priced models up to $0.50." },
    ])
    expect(markRefusedModels(undefined, rows)).toEqual(rows)
  })
})
