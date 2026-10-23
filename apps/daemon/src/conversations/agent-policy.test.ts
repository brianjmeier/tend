import { describe, expect, test } from "bun:test"

import type { AgentChoice, AgentProgram, ProgramEffort } from "../../../../packages/tend/src/index"
import { claudeCode, codex } from "../../../../packages/tend/src/agents"
import { emptyStateDocument, type StateDocument } from "../state/state-document"
import { createAgentSettings, type AgentAccountsPort } from "./agent-settings"
import { NO_AGENT_OVERRIDE, exhaustedUntilOf, fallbackLadderOf, isExhausted, ledgerAccountOf, nextFallback, probeOf, resolveAgentChoice, resolveLaunchPreview as resolvePreview, returnDueAt, stationAgentsOf, type AgentLayers } from "./agent-policy"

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

const preview = (
  choice: Parameters<typeof resolvePreview>[0],
  program: Parameters<typeof resolvePreview>[1],
  catalog: Parameters<typeof resolvePreview>[2],
  launchScope: Parameters<typeof resolvePreview>[3] = { kind: "unknown", account: "own" },
) => resolvePreview(choice, program, catalog, launchScope)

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

describe("resolveLaunchPreview", () => {
  const codex = { id: "codex", label: "Codex", effort: { kind: "live", levels: ["low", "medium", "high", "xhigh"] } satisfies ProgramEffort, launchWear: { model: "gpt-configured", effort: "medium" } }
  const catalog = {
    rows: [{ value: "gpt-policy", name: "GPT Policy" }, { value: "gpt-configured", name: "GPT Configured" }, { value: "gpt-native", name: "GPT Native" }],
    nativeDefault: { scope: "workspace" as const, model: { value: "gpt-native", name: "GPT Native" }, effort: "low" },
    observationCwd: "/station", updatedAt: "2026-10-02T00:00:00.000Z", stale: false,
  }

  test("a station policy wins over configured and native program defaults without consulting past sessions", () => {
    expect(preview({ program: "codex", model: { modelId: "gpt-policy" }, effort: "high" }, codex, catalog)).toEqual({
      program: { id: "codex", label: "Codex" },
      model: { kind: "named", value: "gpt-policy", name: "GPT Policy" },
      effort: { kind: "named", name: "high" },
    })
  })

  test("the program's configured launch variant beats its native default", () => {
    expect(preview({ program: "codex" }, codex, catalog)).toEqual({
      program: { id: "codex", label: "Codex" },
      model: { kind: "named", value: "gpt-configured", name: "GPT Configured" },
      effort: { kind: "named", name: "medium" },
    })
  })

  test("a program-reported native default stands only for the same workspace and account", () => {
    expect(preview({ program: "codex" }, { id: "codex", label: "Codex", effort: { kind: "live", levels: ["low", "medium", "high", "xhigh"] } satisfies ProgramEffort }, catalog, { kind: "known", cwd: "/station", account: "own" })).toEqual({
      program: { id: "codex", label: "Codex" },
      model: { kind: "named", value: "gpt-native", name: "GPT Native" },
      effort: { kind: "named", name: "low" },
    })
    expect(preview({ program: "codex" }, { id: "codex", label: "Codex", effort: { kind: "live", levels: ["low", "medium", "high", "xhigh"] } satisfies ProgramEffort }, catalog).model).toEqual({ kind: "unknown" })
    expect(preview({ program: "codex" }, { id: "codex", label: "Codex", effort: { kind: "live", levels: ["low", "medium", "high", "xhigh"] } satisfies ProgramEffort }, catalog, { kind: "known", cwd: "/future-clone", account: "own" }).effort).toEqual({ kind: "unknown" })
    expect(preview({ program: "codex", account: "work" }, { id: "codex", label: "Codex", effort: { kind: "live", levels: ["low", "medium", "high", "xhigh"] } satisfies ProgramEffort }, catalog, { kind: "known", cwd: "/station", account: "work" }).model).toEqual({ kind: "unknown" })
  })

  test("an exact id an alias resolves to reads by the alias's name", () => {
    const claude = { id: "claude-code", label: "Claude Code", effort: { kind: "relaunch", levels: ["low", "high"] } satisfies ProgramEffort }
    const offered = { rows: [{ value: "opus", name: "Opus 5.5", resolves: "claude-opus-5-5" }], updatedAt: "2026-10-17T00:00:00.000Z", stale: false }
    expect(preview({ program: "claude-code", model: { modelId: "claude-opus-5-5" } }, claude, offered).model).toEqual({ kind: "named", value: "claude-opus-5-5", name: "Opus 5.5" })
  })

  test("an unresolved program alias never appears as a raw default model", () => {
    const program = { id: "claude-code", label: "Claude Code", opaqueModelAliases: ["default"], effort: { kind: "relaunch", levels: ["low", "medium", "high", "xhigh", "max"] } satisfies ProgramEffort }
    expect(preview({ program: "claude-code", model: { modelId: "default" } }, program, undefined).model).toEqual({ kind: "unknown" })
    expect(preview({ program: "claude-code", model: { modelId: "default" } }, program, {
      rows: [{ value: "default", name: "Default" }],
    }).model).toEqual({ kind: "unknown" })
    expect(preview({ program: "claude-code", model: { modelId: "default" } }, program, {
      rows: [{ value: "opus", name: "Opus 5.5" }], aliases: { scope: "workspace", rows: [{ value: "default", name: "Opus 5.5" }] }, observationCwd: "/station",
    }, { kind: "known", cwd: "/station", account: "own" }).model).toEqual({ kind: "named", value: "default", name: "Opus 5.5" })
    expect(preview({ program: "claude-code", model: { modelId: "default" } }, program, {
      rows: [{ value: "opus", name: "Opus 5.5" }], aliases: { scope: "workspace", rows: [{ value: "default", name: "Opus 5.5" }] }, observationCwd: "/station",
    }).model).toEqual({ kind: "unknown" })
    expect(preview({ program: "claude-code" }, program, {
      rows: [{ value: "opus", name: "Opus 5.5" }], aliases: { scope: "workspace", rows: [{ value: "default", name: "Opus 5.5" }] }, observationCwd: "/station",
    }).model).toEqual({ kind: "unknown" })
  })

  test("a reported native model without a reported effort names only the model", () => {
    const program = { id: "pi", label: "Pi", effort: { kind: "live", levels: ["off", "low", "high"] } satisfies ProgramEffort }
    const observed = { rows: [{ value: "litellm/opus", name: "Opus" }], nativeDefault: { scope: "workspace" as const, model: { value: "litellm/opus", name: "Opus" } }, observationCwd: "/station" }
    expect(preview({ program: "pi" }, program, observed, { kind: "known", cwd: "/station", account: "own" })).toEqual({
      program: { id: "pi", label: "Pi" },
      model: { kind: "named", value: "litellm/opus", name: "Opus" },
      effort: { kind: "unknown" },
    })
  })

  test("a program that cannot name a model or effort says so, not Default or the first model in the catalog", () => {
    expect(preview({ program: "custom" }, { id: "custom", label: "Custom", effort: { kind: "live", levels: ["low", "high"] } satisfies ProgramEffort }, { ...catalog, nativeDefault: undefined })).toEqual({
      program: { id: "custom", label: "Custom" },
      model: { kind: "unknown" },
      effort: { kind: "unknown" },
    })
  })
})

test("Settings reports the station's and machine default's actual policy choice before any session, then changes with policy", async () => {
  const configured = codex({ model: "gpt-configured", effort: "medium" })
  const claude = claudeCode({ model: "sonnet", effort: "low" })
  const programs: readonly AgentProgram[] = [configured, claude]
  let document: StateDocument = {
    ...emptyStateDocument(),
    agents: { default: { program: "codex", model: { modelId: "gpt-policy" }, effort: "high" } },
    stations: [{ id: "workers", title: "Workers", updatedRevision: 0, agent: "claude-code", draw: null, view: null, conditions: [], sessions: [] }],
  }
  const unavailable = async (): Promise<never> => { throw new Error("unused") }
  const accounts: AgentAccountsPort = {
    list: async () => [], add: unavailable, remove: unavailable, beginSignIn: unavailable, completeSignIn: unavailable,
    signInStatus: () => { throw new Error("unused") },
  }
  const settings = createAgentSettings({
    machine: "dev-brian", accounts,
    writer: { current: () => document, write: async update => { document = update(document); return document } },
    stations: {
      stationAgents: () => ({ stationId: "workers", declared: "claude-code", offered: ["codex", "claude-code"], models: undefined }),
      stationPrograms: async () => ({ currentProgram: "claude-code", programs: programs.map(program => ({ id: program.id, label: program.label ?? program.id, state: "installed" as const, available: true })) }),
      programForPreview: ({ program }) => programs.find(candidate => candidate.id === program),
      models: async ({ program }) => ({ status: "ok" as const, sourceProgram: program, commands: { commands: [] }, thinkingLevels: { levels: [] }, stats: null,
        models: program === "codex"
          ? { models: [{ value: "gpt-policy", label: "GPT Policy" }, { value: "gpt-configured", label: "GPT Configured" }], catalog: { nativeDefault: { model: { value: "gpt-native", name: "GPT Native" }, effort: "low" } } }
          : { models: [{ value: "sonnet", label: "Sonnet 5.5" }, { value: "opus", label: "Opus 5.5" }], catalog: { aliases: { scope: "workspace", rows: [{ value: "default", name: "Opus 5.5" }] } } },
      }),
    },
  })
  const first = await settings.policy()
  expect(first.stations[0]?.launchPreview).toMatchObject({ program: { id: "codex", label: "Codex" }, model: { kind: "named", name: "GPT Policy" }, effort: { kind: "named", name: "high" } })
  expect(first.defaultPreview).toEqual(first.stations[0]?.launchPreview)
  await settings.configure({ default: { program: "claude-code", model: { modelId: "opus" }, effort: "max" } })
  const changed = await settings.policy()
  expect(changed.stations[0]?.launchPreview).toMatchObject({ program: { id: "claude-code", label: "Claude Code" }, model: { kind: "named", name: "Opus 5.5" }, effort: { kind: "named", name: "max" } })
  expect(changed.defaultPreview).toEqual(changed.stations[0]?.launchPreview)
  expect(changed.rungPreviews).toBeUndefined()
  await settings.configure({ fallback: { rungs: [{ program: "codex" }, { program: "claude-code", effort: "low" }], rules: { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] } } })
  const laddered = await settings.policy()
  expect(laddered.rungPreviews).toMatchObject([
    { program: { id: "codex" }, model: { kind: "named", name: "GPT Configured" }, effort: { kind: "named", name: "medium" } },
    { program: { id: "claude-code" }, effort: { kind: "named", name: "low" } },
  ])
})

test("two machines preview their own configured program variants, not a shared shipped default", async () => {
  const policyOn = async (machine: string, configured: AgentProgram) => {
    const document: StateDocument = { ...emptyStateDocument(), stations: [
      { id: "workers", title: "Workers", updatedRevision: 0, agent: "claude-code", draw: null, view: null, conditions: [], sessions: [] },
    ] }
    const unavailable = async (): Promise<never> => { throw new Error("unused") }
    return createAgentSettings({
      machine,
      writer: { current: () => document, write: async () => document },
      accounts: { list: async () => [], add: unavailable, remove: unavailable, beginSignIn: unavailable, completeSignIn: unavailable, signInStatus: () => { throw new Error("unused") } },
      stations: {
        stationAgents: () => ({ stationId: "workers", declared: "claude-code", offered: ["claude-code"], models: undefined }),
        stationPrograms: async () => ({ currentProgram: "claude-code", programs: [{ id: "claude-code", label: "Claude Code", state: "installed", available: true }] }),
        programForPreview: () => configured,
        models: async () => ({ status: "ok", sourceProgram: "claude-code", commands: { commands: [] }, models: { models: [{ value: "opus", label: "Opus 5.5" }, { value: "sonnet", label: "Sonnet 5.5" }] }, thinkingLevels: { levels: [] }, stats: null }),
      },
    }).policy()
  }
  const mac = await policyOn("mac", claudeCode({ model: "opus", effort: "high" }))
  const devbox = await policyOn("devbox", claudeCode({ model: "sonnet", effort: "low" }))
  expect(mac.stations[0]?.launchPreview).toMatchObject({ model: { name: "Opus 5.5" }, effort: { name: "high" } })
  expect(devbox.stations[0]?.launchPreview).toMatchObject({ model: { name: "Sonnet 5.5" }, effort: { name: "low" } })
  expect(mac.stations[0]?.launchPreview).not.toEqual(devbox.stations[0]?.launchPreview)
})

test("a machine with different station variants does not pretend its global default has one model", async () => {
  const document: StateDocument = { ...emptyStateDocument(), agents: { default: { program: "claude-code" } }, stations: ["workers", "prs"].map(id => ({
    id, title: id, updatedRevision: 0, agent: "claude-code", draw: null, view: null, conditions: [], sessions: [],
  })) }
  const unavailable = async (): Promise<never> => { throw new Error("unused") }
  const programs = { workers: claudeCode({ model: "opus", effort: "high" }), prs: claudeCode({ model: "sonnet", effort: "low" }) }
  const settings = createAgentSettings({
    machine: "devbox", writer: { current: () => document, write: async () => document },
    accounts: { list: async () => [], add: unavailable, remove: unavailable, beginSignIn: unavailable, completeSignIn: unavailable, signInStatus: () => { throw new Error("unused") } },
    stations: {
      stationAgents: ({ stationId }) => ({ stationId, declared: "claude-code", offered: ["claude-code"], models: undefined }),
      stationPrograms: async () => ({ currentProgram: "claude-code", programs: [{ id: "claude-code", label: "Claude Code", state: "installed", available: true }] }),
      programForPreview: ({ stationId }) => programs[stationId as keyof typeof programs],
      models: async () => ({ status: "ok", sourceProgram: "claude-code", commands: { commands: [] }, models: { models: [{ value: "opus", label: "Opus 5.5" }, { value: "sonnet", label: "Sonnet 5.5" }] }, thinkingLevels: { levels: [] }, stats: null }),
    },
  })
  const policy = await settings.policy()
  expect(policy.stations.map(row => row.launchPreview?.model)).toEqual([{ kind: "named", value: "opus", name: "Opus 5.5" }, { kind: "named", value: "sonnet", name: "Sonnet 5.5" }])
  expect(policy.defaultPreview).toBeUndefined()
})

describe("stationAgentsOf", () => {
  test("the station's declared agent is offered beside its machine's catalog, even where the catalog lacks it", () => {
    expect(stationAgentsOf("dir:gone", { id: "repair" }, [{ id: "pi" }], undefined)).toEqual({ stationId: "dir:gone", declared: "repair", offered: ["pi", "repair"], models: undefined })
    expect(stationAgentsOf("workers", { id: "pi" }, [{ id: "pi" }, { id: "codex" }], undefined)).toEqual({ stationId: "workers", declared: "pi", offered: ["pi", "codex"], models: undefined })
    expect(stationAgentsOf("shells", undefined, [], undefined)).toEqual({ stationId: "shells", declared: undefined, offered: [], models: undefined })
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
  const claudeRung: AgentChoice = { program: "claude-code", model: { modelId: "claude-opus-5-5" }, effort: "medium" }
  const piRung: AgentChoice = { program: "pi", model: { provider: "litellm", modelId: "modal/us/kimi-k3" }, effort: "xhigh" }
  const ladder = [claudeRung, piRung]

  test("the ladder is the one written in Settings; none written is no fallback", () => {
    expect(fallbackLadderOf({ fallback: { rungs: ladder, rules: { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] } } })).toEqual(ladder)
    expect(fallbackLadderOf(undefined)).toEqual([])
    expect(fallbackLadderOf({ handoff: "compact-on-target" })).toEqual([])
  })

  test("a spent Claude subscription moves to Pi, and Pi spent moves back to Claude once its reset has come", () => {
    const marks = [{ program: "claude-code", until: "2026-10-01T14:00:00Z" }]
    expect(nextFallback(ladder, claudeRung, { at: AT, marks })).toEqual(piRung)
    expect(nextFallback(ladder, piRung, { at: AT, marks: [...marks, { program: "pi", account: "litellm" }] })).toBeUndefined()
    expect(nextFallback(ladder, piRung, { at: Date.parse("2026-10-01T14:00:00Z"), marks })).toEqual(claudeRung)
  })

  test("another Claude subscription is just another rung, tried before Pi", () => {
    const second: AgentChoice = { ...claudeRung, account: "second" }
    const marks = [{ program: "claude-code", until: "2026-10-01T14:00:00Z" }]
    expect(nextFallback([claudeRung, second, piRung], claudeRung, { at: AT, marks })).toEqual(second)
    expect(nextFallback([claudeRung, second, piRung], second, { at: AT, marks: [...marks, { program: "claude-code", account: "second" }] })).toEqual(piRung)
  })
})

describe("a Pi pick's account is its provider", () => {
  const AT = Date.parse("2026-10-22T18:00:00Z")
  const deepseek: AgentChoice = { program: "pi", model: { provider: "fireworks", modelId: "accounts/fireworks/models/deepseek-v4-1-flash" }, effort: "high" }
  const opus: AgentChoice = { program: "pi", model: { provider: "litellm", modelId: "anthropic/us/claude-opus-5-5" }, effort: "medium" }

  test("a spent provider account moves only the picks on that provider", () => {
    expect(isExhausted(deepseek, { at: AT, marks: [{ program: "pi", account: "openai-codex" }] })).toBe(false)
    expect(isExhausted(deepseek, { at: AT, marks: [{ program: "pi", account: "fireworks" }] })).toBe(true)
    expect(isExhausted(opus, { at: AT, marks: [{ program: "pi", account: "fireworks" }] })).toBe(false)
  })

  test("an old Pi mark that names no provider moves no provider's pick", () => {
    expect(isExhausted(deepseek, { at: AT, marks: [{ program: "pi" }] })).toBe(false)
  })

  test("a mark on another program never moves a Pi pick", () => {
    expect(isExhausted(deepseek, { at: AT, marks: [{ program: "claude-code", account: "fireworks" }] })).toBe(false)
  })

  test("a spent provider falls to the next provider on the same program", () => {
    expect(nextFallback([deepseek, opus], deepseek, { at: AT, marks: [{ program: "pi", account: "fireworks" }] })).toEqual(opus)
  })

  test("the ledger records a pick under its named account, else its provider", () => {
    expect(ledgerAccountOf(deepseek)).toBe("fireworks")
    expect(ledgerAccountOf({ program: "claude-code", model: { modelId: "claude-opus-5-5" }, account: "work" })).toBe("work")
    expect(ledgerAccountOf({ program: "claude-code", model: { modelId: "claude-opus-5-5" } })).toBeUndefined()
  })
})

describe("exhaustedUntilOf", () => {
  const at = Date.parse("2026-09-30T12:00:00.000Z")

  test("a spent limit holds until the reset its program named", () => {
    expect(exhaustedUntilOf({ window: "seven_day", resetsAt: "2026-10-01T14:10:00.000Z" }, at, false)).toBe("2026-10-01T14:10:00.000Z")
    expect(exhaustedUntilOf({ window: "usage", resetsAt: "2026-10-01T14:10:00.000Z" }, at, true)).toBe("2026-10-01T14:10:00.000Z")
  })

  test("without a reset, an account a probe watches holds until the probe is answered", () => {
    expect(exhaustedUntilOf({ window: "usage" }, at, true)).toBeNull()
    expect(exhaustedUntilOf({ window: "five_hour" }, at, true)).toBeNull()
  })

  test("without a reset it holds for the window's length, as Claude or Codex names the window", () => {
    expect(exhaustedUntilOf({ window: "five_hour" }, at, false)).toBe("2026-09-30T17:00:00.000Z")
    expect(exhaustedUntilOf({ window: "seven_day_opus" }, at, false)).toBe("2026-10-07T12:00:00.000Z")
    expect(exhaustedUntilOf({ window: "7_day" }, at, false)).toBe("2026-10-07T12:00:00.000Z")
    expect(exhaustedUntilOf({ window: "90_minute" }, at, false)).toBe("2026-09-30T13:30:00.000Z")
  })

  test("a window that says no length holds for five hours", () => {
    expect(exhaustedUntilOf({ window: "primary" }, at, false)).toBe("2026-09-30T17:00:00.000Z")
    expect(exhaustedUntilOf({ window: "many_day" }, at, false)).toBe("2026-09-30T17:00:00.000Z")
  })
})

describe("probeOf", () => {
  const probe = { program: "pi", model: { provider: "litellm", modelId: "cheap" }, effort: "off", everyMinutes: 15 }
  const workProbe = { program: "claude-code", account: "work", model: { modelId: "haiku" }, effort: "off", everyMinutes: 30 }

  test("names the probe that watches the choice's program and account", () => {
    expect(probeOf([probe, workProbe], { program: "pi", model: { provider: "litellm", modelId: "other" } })).toEqual(probe)
    expect(probeOf([probe, workProbe], { program: "pi", model: { provider: "fireworks", modelId: "other" } })).toBeUndefined()
    expect(probeOf([probe, workProbe], { program: "claude-code", account: "work" })).toEqual(workProbe)
    expect(probeOf([probe, workProbe], { program: "claude-code" })).toBeUndefined()
    expect(probeOf([], { program: "pi" })).toBeUndefined()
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
