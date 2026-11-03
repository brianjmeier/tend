import { createAgentSettings } from "../../../apps/daemon/src/conversations/agent-settings"
import type { World } from "../../../tests/acceptance/world"
import { join } from "node:path"

const noAccounts = async (): Promise<never> => { throw new Error("Account/auth operations are outside the owned QA fixture.") }
const noSignInStatus = (): never => { throw new Error("Account/auth operations are outside the owned QA fixture.") }
export function createOwnedAgentSettings(world: World, catalogue?: "known" | "unknown") {
  const offered = (stationId: string) => world.host.agentPrograms(stationId).filter(program => program.id === "fake-agent")
  const catalogueMode = async () => {
    if (catalogue) return catalogue
    const file = Bun.file(join(world.stateDirectory, "qa-model-catalogue.json"))
    if (!await file.exists()) return "known"
    const value: unknown = await file.json()
    if (value && typeof value === "object" && "mode" in value && (value.mode === "known" || value.mode === "unknown")) return value.mode
    throw new Error("The owned QA catalogue port state is invalid.")
  }
  return createAgentSettings({
    machine: "local",
    writer: world.writer,
    accounts: { list: async () => [], add: noAccounts, remove: noAccounts, schedule: noAccounts, beginSignIn: noAccounts, completeSignIn: noAccounts, signInStatus: noSignInStatus, has: () => true },
    probes: { probeNow: noAccounts, nextTryOf: () => undefined },
    proxied: { rows: async () => [] },
    stations: {
      seatsOf: () => [],
      stationAgents: ({ stationId }) => ({ stationId, declared: world.host.agentProgram(stationId)?.id, offered: offered(stationId).map(program => program.id), models: undefined, seatLadder: null, fence: {} }),
      stationPrograms: async ({ stationId }) => ({ currentProgram: world.host.agentProgram(stationId)?.id ?? "", programs: offered(stationId).map(program => ({ id: program.id, label: "QA protocol fixture", state: "installed" as const, available: true, reason: "Deterministic owned stdio peer; no provider or auth scan" })) }),
      models: async () => await catalogueMode() === "unknown" ? { status: "unavailable" as const, message: "Fixture model catalogue is unknown; no provider scan is performed.", commands: { commands: [] }, models: { models: [] }, thinkingLevels: { levels: [] }, stats: null } : { status: "ok" as const, commands: { commands: [] }, models: { models: [{ value: "fake-1", name: "QA fixture model one" }, { value: "fake-2", name: "QA fixture model two" }], catalog: { nativeDefault: { scope: "environment", model: { value: "fake-1", name: "QA fixture model one" } } } }, thinkingLevels: { levels: [] }, stats: null },
      programForPreview: ({ stationId, program }) => offered(stationId).find(candidate => candidate.id === program),
    },
  })
}

export async function prepareOwnedAgentPolicy(world: World, state: "unchosen" | "configured" | "fallback", catalogue: "known" | "unknown" = "known") {
  const owner = createOwnedAgentSettings(world, catalogue)
  const stations = world.writer.current().stations.map(station => station.id)
  const ladder = { rungs: [{ program: "fake-agent", model: { modelId: "fake-1" } }, { program: "fake-agent", model: { modelId: "fake-2" } }], rules: { onWarning: "stay" as const, compactFromPercent: 20, returnOnReset: true, probes: [] }, stations }
  if (state === "unchosen") await owner.configure({ default: null, ladders: { default: null } })
  else await owner.configure({ default: { program: "fake-agent", model: { modelId: "fake-2" } }, ladders: { default: state === "fallback" ? ladder : null } })
  return owner
}
