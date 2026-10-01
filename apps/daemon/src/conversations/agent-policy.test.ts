import { describe, expect, test } from "bun:test"

import { claudeCode } from "../../../../packages/tend/src/agents"
import type { AgentChoice } from "../../../../packages/tend/src/index"
import { TENDS_FALLBACK_LADDER, NO_AGENT_OVERRIDE, exhaustedUntilOf, fallbackLadderOf, nextFallback, resolveAgentChoice, returnDueAt, stationAgentsOf, type AgentLayers } from "./agent-policy"

const OPUS = { provider: "anthropic", modelId: "claude-opus-5-5" }
const SONNET = { provider: "anthropic", modelId: "claude-sonnet-5" }
const GPT = { provider: "openai", modelId: "gpt-5.6" }

const layers = (overrides: Partial<AgentLayers>): AgentLayers => ({
  explicit: NO_AGENT_OVERRIDE,
  station: NO_AGENT_OVERRIDE,
  global: NO_AGENT_OVERRIDE,
  declared: "pi",
  offered: ["pi", "claude-code", "codex"],
  stationTitle: "Workers",
  ...overrides,
})

describe("resolveAgentChoice", () => {
  test.each<[string, Partial<AgentLayers>, AgentChoice]>([
    ["nothing said: the station's declared agent", {}, { program: "pi" }],
    ["the global default beats the declared agent", { global: { program: "claude-code", model: OPUS, effort: "medium" } },
      { program: "claude-code", model: OPUS, effort: "medium" }],
    ["the station override beats the global default", {
      global: { program: "claude-code", model: OPUS },
      station: { program: "codex", effort: "high" },
    }, { program: "codex", effort: "high" }],
    ["the explicit choice beats every layer", {
      global: { program: "claude-code", model: OPUS },
      station: { program: "codex", effort: "high" },
      explicit: { program: "pi" },
    }, { program: "pi" }],
    ["a layer on the same program keeps the lower layers' words it does not replace", {
      global: { program: "claude-code", model: OPUS, effort: "medium", account: "work" },
      station: { program: "claude-code", effort: "high" },
    }, { program: "claude-code", model: OPUS, effort: "high", account: "work" }],
    ["a layer naming no program refines whichever program stands", {
      global: { program: "claude-code", model: OPUS },
      explicit: { model: SONNET },
    }, { program: "claude-code", model: SONNET }],
    ["a model with no program named anywhere wears the declared agent", { station: { model: GPT } }, { program: "pi", model: GPT }],
    ["another program discards the lower model, effort and account", {
      global: { program: "claude-code", model: OPUS, effort: "max", account: "work" },
      explicit: { program: "codex" },
    }, { program: "codex" }],
    ["an undefined field is silence, not an erasure", {
      global: { program: "claude-code", model: OPUS },
      explicit: { model: undefined, effort: "low" },
    }, { program: "claude-code", model: OPUS, effort: "low" }],
  ])("%s", (_, given, expected) => {
    expect(resolveAgentChoice(layers(given))).toEqual(expected)
  })

  test("a program the station does not offer is refused with the station's name", () => {
    expect(() => resolveAgentChoice(layers({ global: { program: "opencode" } }))).toThrow(
      'The station "Workers" does not offer the agent "opencode".',
    )
  })
})

describe("stationAgentsOf", () => {
  test("the station's declared agent is offered beside its machine's catalog, even where the catalog lacks it", () => {
    expect(stationAgentsOf("dir:gone", { id: "repair" }, [{ id: "pi" }])).toEqual({ stationId: "dir:gone", declared: "repair", offered: ["pi", "repair"] })
    expect(stationAgentsOf("workers", { id: "pi" }, [{ id: "pi" }, { id: "codex" }])).toEqual({ stationId: "workers", declared: "pi", offered: ["pi", "codex"] })
    expect(stationAgentsOf("shells", undefined, [])).toEqual({ stationId: "shells", declared: undefined, offered: [] })
  })
})

describe("nextFallback", () => {
  const AT = Date.parse("2026-09-30T12:00:00Z")
  const claude: AgentChoice = { program: "claude-code", model: OPUS }
  const claudeWork: AgentChoice = { program: "claude-code", account: "work" }
  const codex: AgentChoice = { program: "codex", effort: "high" }
  const ladder = [claude, claudeWork, codex]

  test("the first rung on another program or account is next", () => {
    expect(nextFallback(ladder, claude, { at: AT, marks: [{ program: "claude-code" }] })).toEqual(claudeWork)
  })

  test("a rung on the current program and account is never next, whatever its model", () => {
    expect(nextFallback([{ program: "claude-code", model: SONNET }, codex], claude, { at: AT, marks: [] })).toEqual(codex)
  })

  test("an exhausted rung is skipped until its reset, then offered again", () => {
    const marks = [{ program: "claude-code", account: "work", until: "2026-09-30T14:00:00Z" }]
    expect(nextFallback(ladder, claude, { at: AT, marks })).toEqual(codex)
    expect(nextFallback(ladder, claude, { at: Date.parse("2026-09-30T14:00:00Z"), marks })).toEqual(claudeWork)
  })

  test("a mark without a reset holds until it is cleared", () => {
    expect(nextFallback(ladder, claude, { at: AT + 1e12, marks: [{ program: "claude-code", account: "work" }] })).toEqual(codex)
  })

  test("a rung already passed is offered again once its reset has come", () => {
    const marks = [{ program: "claude-code", until: "2026-09-30T11:00:00Z" }, { program: "claude-code", account: "work" }]
    expect(nextFallback(ladder, codex, { at: AT, marks })).toEqual(claude)
  })

  test("\"own\" and no account are the one account the program signs in with", () => {
    const own: AgentChoice = { program: "claude-code", account: "own" }
    const unnamed: AgentChoice = { program: "claude-code" }
    expect(nextFallback([own, codex], unnamed, { at: AT, marks: [] })).toEqual(codex)
    expect(nextFallback([unnamed, codex], own, { at: AT, marks: [] })).toEqual(codex)
    expect(nextFallback([own, codex], claudeWork, { at: AT, marks: [{ program: "claude-code" }] })).toEqual(codex)
    expect(nextFallback([unnamed, codex], claudeWork, { at: AT, marks: [{ program: "claude-code", account: "own" }] })).toEqual(codex)
  })

  test("no rung left answers nothing", () => {
    const marks = [{ program: "claude-code", account: "work" }, { program: "codex" }]
    expect(nextFallback(ladder, claude, { at: AT, marks })).toBeUndefined()
    expect(nextFallback([], claude, { at: AT, marks: [] })).toBeUndefined()
  })
})

describe("the fallback ladder", () => {
  const AT = Date.parse("2026-10-01T12:00:00Z")
  const [claudeRung, piRung] = TENDS_FALLBACK_LADDER

  test("Tend's ladder is the person's own Claude subscription on Opus 5.5 at Claude Code's lowest effort, then Pi on Kimi K3 at xhigh", () => {
    expect(TENDS_FALLBACK_LADDER).toEqual([
      { program: "claude-code", model: { provider: "", modelId: "claude-opus-5-5" }, effort: "low" },
      { program: "pi", model: { provider: "litellm", modelId: "modal/us/kimi-k3" }, effort: "xhigh" },
    ])
    expect(claudeRung!.effort).toBe(claudeCode().efforts![0]!)
  })

  test("a policy that names no ladder walks Tend's; a ladder written, even an empty one, is the one walked", () => {
    expect(fallbackLadderOf(undefined)).toEqual(TENDS_FALLBACK_LADDER)
    expect(fallbackLadderOf({ handoff: "compact-on-target" })).toEqual(TENDS_FALLBACK_LADDER)
    expect(fallbackLadderOf({ fallback: [] })).toEqual([])
    expect(fallbackLadderOf({ fallback: [{ program: "codex" }] })).toEqual([{ program: "codex" }])
  })

  test("a spent Claude subscription moves to Pi, and Pi spent moves back to Claude once its reset has come", () => {
    const marks = [{ program: "claude-code", until: "2026-10-01T14:00:00Z" }]
    expect(nextFallback(TENDS_FALLBACK_LADDER, claudeRung!, { at: AT, marks })).toEqual(piRung)
    expect(nextFallback(TENDS_FALLBACK_LADDER, piRung!, { at: AT, marks: [...marks, { program: "pi" }] })).toBeUndefined()
    expect(nextFallback(TENDS_FALLBACK_LADDER, piRung!, { at: Date.parse("2026-10-01T14:00:00Z"), marks })).toEqual(claudeRung)
  })

  test("another Claude subscription is just another rung, tried before Pi", () => {
    const second: AgentChoice = { ...claudeRung!, account: "second" }
    const marks = [{ program: "claude-code", until: "2026-10-01T14:00:00Z" }]
    expect(nextFallback([claudeRung!, second, piRung!], claudeRung!, { at: AT, marks })).toEqual(second)
    expect(nextFallback([claudeRung!, second, piRung!], second, { at: AT, marks: [...marks, { program: "claude-code", account: "second" }] })).toEqual(piRung)
  })
})

describe("exhaustedUntilOf", () => {
  const at = Date.parse("2026-09-30T12:00:00.000Z")

  test("a spent limit holds until the reset its program named", () => {
    expect(exhaustedUntilOf({ window: "seven_day", resetsAt: "2026-10-01T14:10:00.000Z" }, at)).toBe("2026-10-01T14:10:00.000Z")
  })

  test("without a reset it holds for the window's length, as Claude or Codex names the window", () => {
    expect(exhaustedUntilOf({ window: "five_hour" }, at)).toBe("2026-09-30T17:00:00.000Z")
    expect(exhaustedUntilOf({ window: "seven_day_opus" }, at)).toBe("2026-10-07T12:00:00.000Z")
    expect(exhaustedUntilOf({ window: "7_day" }, at)).toBe("2026-10-07T12:00:00.000Z")
    expect(exhaustedUntilOf({ window: "90_minute" }, at)).toBe("2026-09-30T13:30:00.000Z")
  })

  test("a window that says no length holds for five hours", () => {
    expect(exhaustedUntilOf({ window: "primary" }, at)).toBe("2026-09-30T17:00:00.000Z")
    expect(exhaustedUntilOf({ window: "many_day" }, at)).toBe("2026-09-30T17:00:00.000Z")
  })
})

describe("returnDueAt", () => {
  const from = { choice: { program: "claude-code", account: "work" }, resetsAt: "2026-10-01T14:10:00.000Z" }
  const at = Date.parse("2026-10-01T12:00:00.000Z")

  test("a moved conversation may go back at its origin's recorded reset", () => {
    expect(returnDueAt(from, { at, marks: [] })).toBe(Date.parse(from.resetsAt))
    expect(returnDueAt(from, { at, marks: [{ program: "claude-code", until: "2026-10-09T00:00:00.000Z" }] })).toBe(Date.parse(from.resetsAt))
  })

  test("a later mark on the same program and account holds it back until that mark resets; one without a reset holds it for good", () => {
    expect(returnDueAt(from, { at, marks: [{ program: "claude-code", account: "work", until: "2026-10-02T09:00:00.000Z" }] })).toBe(Date.parse("2026-10-02T09:00:00.000Z"))
    expect(returnDueAt(from, { at, marks: [{ program: "claude-code", account: "work" }] })).toBe(Number.POSITIVE_INFINITY)
  })
})
