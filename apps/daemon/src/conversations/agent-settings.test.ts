import { expect, test } from "bun:test"

import type { AgentChoice, AgentLadder } from "../../../../packages/tend/src/index"
import { emptyStateDocument, type StateDocument } from "../state/state-document"
import { ALLOW_EVERYTHING } from "./agent-fence"
import { stationAgentsOf, stationLadderNamed } from "./agent-policy"
import { createAgentSettings } from "./agent-settings"

const rules = { onWarning: "stay" as const, compactFromPercent: 20, returnOnReset: true, probes: [] }
const PI: AgentChoice = { program: "pi", account: "own" }
const ladderServing = (stations: AgentLadder["stations"]): AgentLadder => ({ rungs: [PI], rules, stations })

const settingsOver = (start: StateDocument) => {
  let document = start
  const unavailable = async (): Promise<never> => { throw new Error("unused") }
  const settings = createAgentSettings({
    machine: "dev-brian",
    writer: { current: () => document, write: async (update) => { document = update(document); return document } },
    accounts: { list: async () => [], add: unavailable, remove: unavailable, schedule: unavailable, beginSignIn: unavailable, completeSignIn: unavailable, signInStatus: () => { throw new Error("unused") }, has: () => true },
    probes: { probeNow: unavailable },
    stations: {
      stationAgents: ({ stationId }) => stationAgentsOf(stationId, { id: "pi" }, [{ id: "pi" }], undefined, ALLOW_EVERYTHING),
      stationPrograms: unavailable,
      programForPreview: () => undefined,
      models: unavailable,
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
