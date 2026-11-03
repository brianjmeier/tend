import { expect, test } from "bun:test"

import type { AgentChoice, AgentLadder, AgentProgram, ConversationAgentInfoAnswer } from "../../../../packages/tend/src/index"
import { emptyStateDocument, type StateDocument } from "../state/state-document"
import { ALLOW_EVERYTHING } from "./agent-fence"
import { stationAgentsOf, stationLadderNamed } from "./agent-policy"
import type { AgentProbes } from "./agent-probes"
import { createAgentSettings } from "./agent-settings"

const rules = { onWarning: "stay" as const, compactFromPercent: 20, returnOnReset: true, probes: [] }
const PI: AgentChoice = { program: "pi", account: "own" }
const ladderServing = (stations: AgentLadder["stations"]): AgentLadder => ({ rungs: [PI], rules, stations })

type Probed = Parameters<AgentProbes["probeNow"]>[0]

const settingsOver = (start: StateDocument, options: { readonly probed?: Probed[]; readonly catalog?: ConversationAgentInfoAnswer; readonly nextTry?: number } = {}) => {
  let document = start
  const unavailable = async (): Promise<never> => { throw new Error("unused") }
  const ROW = { program: "codex" as const, name: "own", state: "own" as const, availability: [], exhausted: { window: "usage", until: null } }
  const settings = createAgentSettings({
    machine: "dev-brian",
    writer: { current: () => document, write: async (update) => { document = update(document); return document } },
    accounts: { list: async () => [ROW], add: unavailable, remove: unavailable, schedule: unavailable, beginSignIn: unavailable, completeSignIn: unavailable, signInStatus: () => { throw new Error("unused") }, has: () => true },
    probes: {
      probeNow: async (probe) => { options.probed?.push(probe); return "answered" },
      nextTryOf: () => options.nextTry,
    },
    proxied: { rows: async () => [] },
    stations: {
      seatsOf: () => [],
      stationAgents: ({ stationId }) => stationAgentsOf(stationId, { id: "pi" }, [{ id: "pi" }], undefined, ALLOW_EVERYTHING, null),
      stationPrograms: unavailable,
      programForPreview: ({ program }) => program === "codex" ? { id: "codex" } as AgentProgram : undefined,
      models: async () => options.catalog ?? unavailable(),
    },
  })
  return { settings, current: () => document }
}

const STATIONS = ["workers", "pantry"].map((id) => ({ id, title: id, updatedRevision: 1, draw: null, view: null, conditions: [], sessions: [] }))

test("two ladders that each serve the rest are refused, naming both", async () => {
  const { settings } = settingsOver({ ...emptyStateDocument(), stations: STATIONS, agents: { ladders: { default: ladderServing("rest") } } })
  await expect(settings.configure({ ladders: { spare: ladderServing("rest") } }))
    .rejects.toThrow('The ladders "default" and "spare" both serve every other station; let one serve the rest.')
})

test("a ladder serving the rest beside one naming workers is accepted, and a station appearing later walks the rest ladder without being named on it", async () => {
  const { settings, current } = settingsOver({ ...emptyStateDocument(), stations: STATIONS })
  await settings.configure({ ladders: { default: ladderServing("rest"), workers: ladderServing(["workers"]) } })
  const appeared: StateDocument = { ...current(), stations: [...current().stations, { ...STATIONS[1]!, id: "wf-x-plan", title: "plan" }] }
  expect(appeared.agents?.ladders).toEqual({ default: ladderServing("rest"), workers: ladderServing(["workers"]) })
  expect(stationLadderNamed(appeared.agents, "wf-x-plan", ALLOW_EVERYTHING)?.name).toBe("default")
  expect(stationLadderNamed(appeared.agents, "workers", ALLOW_EVERYTHING)?.name).toBe("workers")
})

test("a station named on two ladders is still refused", async () => {
  const { settings } = settingsOver({ ...emptyStateDocument(), stations: STATIONS })
  await expect(settings.configure({ ladders: { a: ladderServing(["workers"]), b: ladderServing(["workers"]), c: ladderServing("rest") } }))
    .rejects.toThrow('The station "workers" is served by the ladders "a" and "b"; name it on one.')
})

test("a ladder whose pi·chatgpt rung names a litellm model is refused when written, and an openai-codex rung before the automations key is kept", async () => {
  const { settings, current } = settingsOver({ ...emptyStateDocument(), stations: STATIONS })
  const sol: AgentChoice = { program: "pi", account: "chatgpt", model: { provider: "openai-codex", modelId: "gpt-6.1-sol" }, effort: "xhigh" }
  const automations: AgentChoice = { program: "pi", account: "automations", model: { provider: "litellm", modelId: "fireworks/global/deepseek-v4-1-flash" } }
  await expect(settings.configure({ ladders: { prs: { rungs: [{ ...sol, model: { provider: "litellm", modelId: "openai/us/gpt-5.6-luna" } }], rules, stations: ["workers"] } } }))
    .rejects.toThrow('The ladder "prs" cannot be written: its rung 1 crosses it: the account "chatgpt" is the ChatGPT subscription and runs only openai-codex models.')

  await settings.configure({ ladders: { prs: { rungs: [sol, automations], rules, stations: ["workers"] } } })

  expect(current().agents?.ladders?.prs?.rungs).toEqual([sol, automations])
})

const catalogOf = (models: readonly Record<string, unknown>[], nativeDefault?: string): ConversationAgentInfoAnswer => ({
  status: "ok",
  commands: { commands: [] },
  models: { models, catalog: { updatedAt: "2026-10-30T00:00:00.000Z", stale: false, ...(nativeDefault === undefined ? {} : { nativeDefault: { scope: "environment", model: { value: nativeDefault } } }) } },
  thinkingLevels: { levels: [] },
  stats: null,
} as unknown as ConversationAgentInfoAnswer)

test("Try it now on an account no ladder names probes it with its program's default model from the catalog", async () => {
  const probed: Probed[] = []
  const catalog = catalogOf([{ value: "gpt-big", label: "Big" }, { value: "gpt-mini", label: "Mini" }], "gpt-big")
  const { settings } = settingsOver({ ...emptyStateDocument(), stations: STATIONS }, { probed, catalog })
  await settings.accounts.probe("codex", "own")
  expect(probed).toEqual([{ program: "codex", account: "own", model: { modelId: "gpt-big" } }])
})

test("with no default in the catalog, Try it now probes the cheapest model it lists", async () => {
  const probed: Probed[] = []
  const catalog = catalogOf([
    { value: "gpt-big", label: "Big", cost: { input: 10, output: 30 } },
    { value: "gpt-mini", label: "Mini", cost: { input: 1, output: 3 } },
  ])
  const { settings } = settingsOver({ ...emptyStateDocument(), stations: STATIONS }, { probed, catalog })
  await settings.accounts.probe("codex", "own")
  expect(probed).toEqual([{ program: "codex", account: "own", model: { modelId: "gpt-mini" } }])
})

test("a spent account's row says when the probe loop tries it next", async () => {
  const { settings } = settingsOver({ ...emptyStateDocument(), stations: STATIONS }, { nextTry: Date.parse("2026-10-30T11:35:00.000Z") })
  expect(await settings.accounts.list()).toEqual([
    { program: "codex", name: "own", state: "own", availability: [], exhausted: { window: "usage", until: null }, nextTry: "2026-10-30T11:35:00.000Z" },
  ])
})
