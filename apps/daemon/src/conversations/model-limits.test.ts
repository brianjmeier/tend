import { describe, expect, test } from "bun:test"

import type { AgentChoice, AgentModelCatalog } from "../../../../packages/tend/src/index"
import { emptyStateDocument, type StateDocument } from "../state/state-document"
import { ALLOW_EVERYTHING, decide } from "./agent-routing"
import { NO_AGENT_OVERRIDE, resolveStationChoice, resolveStationLaunch, stationAgentsOf } from "./agent-policy"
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
  prices: {},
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

describe("a station's pinned prices", () => {
  const UNPRICED: Pick<AgentModelCatalog, "rows"> = {
    rows: CATALOG.rows.map(({ cost: _cost, ...row }) => row),
  }
  const pinned = gate({
    catalogOf: () => UNPRICED,
    prices: { "litellm/fireworks/global/deepseek-v4-1-flash": { input: 0.22, output: 0.66 }, "litellm/anthropic/us/claude-fable-5": { input: 10, output: 50 } },
  })

  test("a declared model whose catalog row has no cost passes by its pinned price", () => {
    expect(choiceRefusal(pinned, { program: "pi", model: DEEPSEEK })).toBeUndefined()
  })

  test("a pinned price over the cap is refused", () => {
    expect(choiceRefusal(pinned, { program: "pi", model: FABLE })).toBe("Claude Fable 5 costs $10.00 per 1M input tokens; Safety allows at most $0.50.")
  })

  test("a model with neither a catalog price nor a pinned one is still refused", () => {
    expect(choiceRefusal(pinned, { program: "pi", model: MYSTERY })).toBe("Mystery reports no price per 1M input tokens; Safety allows only priced models up to $0.50.")
  })

  test("the catalog's price wins over the pinned one", () => {
    const pricier = gate({ prices: { "litellm/openai/us/gpt-5.6-luna": { input: 9, output: 9 } } })
    expect(choiceRefusal(pricier, { program: "pi", model: LUNA })).toBeUndefined()
  })
})

describe("a capped station's launch", () => {
  const station = (models: StationModelGate | undefined) => stationAgentsOf("safety", { id: "pi" }, [{ id: "pi" }, { id: "claude-code" }], models, ALLOW_EVERYTHING, null)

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

  test("a stored choice that is the declared default it would fall to launches without saying it was replaced", () => {
    const unlearned = gate({ catalogOf: () => undefined, defaults: [{ program: "pi", model: DEEPSEEK }] })
    expect(resolveStationLaunch(documentWith({ program: "pi", model: DEEPSEEK }), station(unlearned), NO_AGENT_OVERRIDE)).toEqual({ choice: { program: "pi", model: DEEPSEEK } })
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
    const rules = { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] } as const
    const limit = { window: "five_hour", exhausted: true, detail: "rejected" }
    expect(decide({ standing: { route: { program: "claude-code" }, home: undefined }, event: { kind: "limit", limit }, ladder: { rungs: offered, rules }, fence: ALLOW_EVERYTHING, ledger: { at: 0, marks: [] } }))
      .toMatchObject({ kind: "move", to: { program: "pi", model: DEEPSEEK } })
  })
})

describe("markRefusedModels", () => {
  test("each refused row carries its refusal; allowed rows carry none", () => {
    const rows = [{ value: "litellm/openai/us/gpt-5.6-luna", name: "GPT 5.6 Luna", cost: { input: 0.2, output: 0.8 } }, { value: "litellm/anthropic/us/claude-fable-5", name: "Claude Fable 5", cost: { input: 10, output: 50 } }, { provider: "litellm", id: "mystery", name: "Mystery" }]
    expect(markRefusedModels(gate(), "pi", rows)).toEqual([
      rows[0],
      { ...rows[1], refusal: "Claude Fable 5 costs $10.00 per 1M input tokens; Safety allows at most $0.50." },
      { ...rows[2], refusal: "Mystery reports no price per 1M input tokens; Safety allows only priced models up to $0.50." },
    ])
    expect(markRefusedModels(undefined, "pi", rows)).toEqual(rows)
  })
})

describe("a subscription model costs no per-token spend", () => {
  const SUBSCRIPTION_LUNA = { provider: "openai-codex", modelId: "gpt-6-luna" }

  test("pi·chatgpt's unpriced openai-codex model passes Safety's ceiling, while an unpriced or over-ceiling litellm model is still refused", () => {
    expect(choiceRefusal(gate(), { program: "pi", account: "chatgpt", model: SUBSCRIPTION_LUNA, effort: "high" })).toBeUndefined()
    expect(modelAllowedFor(gate(), "openai-codex/gpt-6-luna", undefined)).toEqual({ allowed: true })
    expect(choiceRefusal(gate(), { program: "pi", model: MYSTERY })).toBe("Mystery reports no price per 1M input tokens; Safety allows only priced models up to $0.50.")
    expect(choiceRefusal(gate(), { program: "pi", account: "automations", model: FABLE })).toBe("Claude Fable 5 costs $10.00 per 1M input tokens; Safety allows at most $0.50.")
  })

  test("the picker offers openai-codex rows unrefused beside refused litellm ones", () => {
    const rows = markRefusedModels(gate(), "pi", [{ value: "openai-codex/gpt-6-luna", name: "GPT 6 Luna" }, { value: "litellm/mystery", name: "Mystery" }])
    expect(rows.map((row) => "refusal" in row)).toEqual([false, true])
  })
})

describe("a sign-in program's model costs no per-token spend", () => {
  const HAIKU = { modelId: "claude-haiku-5-5" }
  const signedIn = gate({ catalogOf: (program) => (program === "pi" ? CATALOG : program === "claude-code" ? { rows: [{ value: "haiku", resolves: "claude-haiku-5-5", name: "Haiku" }] } : undefined) })

  test("Safety's Haiku fallback on Claude Code passes the ceiling though its catalog row has no price, and launches as asked", () => {
    expect(choiceRefusal(signedIn, { program: "claude-code", model: HAIKU })).toBeUndefined()
    expect(choiceRefusal(signedIn, { program: "claude-code", account: "work", model: HAIKU })).toBeUndefined()
    const station = stationAgentsOf("safety", { id: "pi" }, [{ id: "pi" }, { id: "claude-code" }], signedIn, ALLOW_EVERYTHING, null)
    expect(resolveStationChoice(documentWith(undefined), station, { program: "claude-code", model: HAIKU })).toEqual({ program: "claude-code", model: HAIKU })
  })

  test("a pi model on a LiteLLM key is still held to the ceiling", () => {
    expect(choiceRefusal(signedIn, { program: "pi", account: "automations", model: MYSTERY })).toBe("Mystery reports no price per 1M input tokens; Safety allows only priced models up to $0.50.")
  })
})

describe("Claude Code runs on a person's subscription, never a per-token key", () => {
  test("Safety offers Claude Code's Haiku and Sonnet unrefused, while LiteLLM's Opus on pi is still refused on price", () => {
    const claude = [{ value: "haiku", resolves: "claude-haiku-4-5-20251001", name: "Haiku" }, { value: "sonnet", resolves: "claude-sonnet-5", name: "Sonnet" }]
    expect(markRefusedModels(gate(), "claude-code", claude)).toEqual(claude)
    const opus = [{ value: "litellm/anthropic/us/claude-opus-5-5", name: "Opus 5.5", cost: { input: 5, output: 25 } }]
    expect(markRefusedModels(gate(), "pi", opus)).toEqual([{ ...opus[0]!, refusal: "Opus 5.5 costs $5.00 per 1M input tokens; Safety allows at most $0.50." }])
    expect(choiceRefusal(gate(), { program: "claude-code", account: "work", model: { modelId: "haiku" } })).toBeUndefined()
  })
})
