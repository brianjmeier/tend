import { describe, expect, test } from "bun:test"

import type { AgentChoice } from "../../../../packages/tend/src/index"
import { emptyStateDocument, type StateDocument } from "../state/state-document"
import { ALLOW_EVERYTHING, type Fence } from "./agent-fence"
import { resolveStationChoice, servingCrossingOf, stationAgentsOf } from "./agent-policy"
import { createAgentSettings } from "./agent-settings"
import { withLadderCrossings } from "./ladder-crossings"

const rules = { onWarning: "stay" as const, compactFromPercent: 20, returnOnReset: true, probes: [] }
const KIMI = { provider: "litellm", modelId: "fireworks/global/kimi-k3" }
const OWN_RUNG: AgentChoice = { program: "pi", model: KIMI, effort: "medium", account: "own" }
const TEND_PRS: AgentChoice = { program: "pi", model: KIMI, effort: "medium", account: "tend-prs" }
const PRS_FENCE: Fence = { programs: ["pi"], credentials: { pi: ["tag"] } }
const CROSSING = 'The station "PRs" is served by the ladder "default" (pi · own), which its fence refuses: its rung 1 crosses it: pi on its own sign-in is outside its fence. Apply a ladder for "PRs" whose rungs its fence admits in Settings › Agents.'

const documentServedBy = (ladders: NonNullable<StateDocument["agents"]>["ladders"]): StateDocument => ({
  ...emptyStateDocument(),
  stations: ["prs", "shells"].map((id) => ({ id, title: id === "prs" ? "PRs" : "Shells", updatedRevision: 1, draw: null, view: null, conditions: [], sessions: [] })),
  agents: { ladders },
})

const SEEDED = documentServedBy({ default: { rungs: [OWN_RUNG], rules, onRefusal: { program: "pi", model: KIMI, account: "own" }, stations: ["prs", "shells"] } })
const fenceOf = (stationId: string): Fence => (stationId === "prs" ? PRS_FENCE : ALLOW_EVERYTHING)
const prsAgents = stationAgentsOf("prs", { id: "pi" }, [{ id: "pi" }, { id: "claude-code" }], undefined, PRS_FENCE)

describe("a ladder serving a station whose fence it crosses is surfaced", () => {
  test("the crossing names the ladder, the station, its rungs and why the fence refuses them", () => {
    expect(servingCrossingOf(SEEDED, "prs", PRS_FENCE)).toBe(CROSSING)
    expect(servingCrossingOf(SEEDED, "shells", ALLOW_EVERYTHING)).toBeUndefined()
  })

  test("the station it crosses wears the trouble; the others do not", () => {
    const stations = withLadderCrossings(SEEDED, fenceOf).stations
    expect(stations.find((station) => station.id === "prs")?.conditions).toEqual([{ kind: "ladder-crosses-fence", detail: CROSSING }])
    expect(stations.find((station) => station.id === "shells")?.conditions).toEqual([])
  })

  test("a spawn from that station is refused with the crossing sentence", () => {
    expect(() => resolveStationChoice(SEEDED, prsAgents, { program: "pi", model: KIMI })).toThrow(CROSSING)
    expect(() => resolveStationChoice(SEEDED, prsAgents, { program: "claude-code" }))
      .toThrow('The station "PRs" may not run claude-code: the agent "claude-code" is outside its fence.')
  })

  test("a prs ladder on a key tag clears the trouble and lets the spawn through on that tag", () => {
    const troubled = withLadderCrossings(SEEDED, fenceOf)
    const configured: StateDocument = {
      ...troubled,
      agents: { ladders: { default: { rungs: [OWN_RUNG], rules, stations: ["shells"] }, prs: { rungs: [TEND_PRS], rules, stations: ["prs"] } } },
    }
    expect(withLadderCrossings(configured, fenceOf).stations.find((station) => station.id === "prs")?.conditions).toEqual([])
    expect(resolveStationChoice(configured, prsAgents, { program: "pi", model: KIMI })).toEqual(TEND_PRS)
  })

  test("a document with no crossings comes back as it was", () => {
    const clean = documentServedBy({ prs: { rungs: [TEND_PRS], rules, stations: ["prs"] } })
    expect(withLadderCrossings(clean, fenceOf)).toBe(clean)
  })
})

test("agents.configure installing a prs ladder on a key tag clears the trouble the default ladder raised", async () => {
  let document = withLadderCrossings(SEEDED, fenceOf)
  const unavailable = async (): Promise<never> => { throw new Error("unused") }
  const settings = createAgentSettings({
    machine: "dev-brian",
    writer: { current: () => document, write: async (update) => { document = update(document); return document } },
    accounts: { list: async () => [], add: unavailable, remove: unavailable, schedule: unavailable, beginSignIn: unavailable, completeSignIn: unavailable, signInStatus: () => { throw new Error("unused") } },
    stations: {
      stationAgents: ({ stationId }) => stationAgentsOf(stationId, { id: "pi" }, [{ id: "pi" }], undefined, fenceOf(stationId)),
      stationPrograms: unavailable,
      programForPreview: () => undefined,
      models: unavailable,
    },
  })
  await settings.configure({ ladders: { prs: { rungs: [TEND_PRS], rules, stations: ["prs"] }, default: { rungs: [OWN_RUNG], rules, stations: ["shells"] } } })
  expect(document.stations.find((station) => station.id === "prs")?.conditions).toEqual([])
  expect(resolveStationChoice(document, prsAgents, { program: "pi", model: KIMI })).toEqual(TEND_PRS)
})
