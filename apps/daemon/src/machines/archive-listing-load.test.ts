import { expect, test } from "bun:test"

import { createInstallationView } from "../../../../packages/protocol/src/installation-view"
import { NOT_SAMPLED } from "../runtime/cpu-sample"
import { watchMainThread } from "../runtime/main-thread-watch"
import type { Clock } from "../runtime/timers"
import type { Procedure } from "../transport/daemon-server"
import { createRemoteProcedureRouter } from "./remote-routing"

const ARCHIVED = 120
const CALLS = 40
const REVISION = "rev-1"

const archivedEntry = (index: number) => ({
  id: `gone-${String(index)}`,
  callsign: `called-${String(index)}`,
  stationId: "fixers",
  displayName: `Worker ${String(index)}`,
  machine: "local",
})

const steppedClock = () => {
  let now = 0
  let beat: (() => void) | null = null
  const clock: Clock = {
    now: () => now,
    setTimeout: (callback) => { beat = callback; return callback },
    clearTimeout: () => { beat = null },
  }
  const minute = () => {
    for (let step = 0; step < 240; step++) {
      now += 250
      const fire = beat
      beat = null
      fire?.()
    }
  }
  return { clock, minute }
}

test("forty sessions.archived calls at one revision build the archive listing once", async () => {
  const sessions = Array.from({ length: ARCHIVED }, (_, index) => archivedEntry(index))
  const localArchived: Procedure = async (input) =>
    (input as { revision?: string }).revision === REVISION ? { unchanged: true, revision: REVISION } : { sessions, revision: REVISION }
  const view = createInstallationView({ local: { current: () => ({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] }), subscribe: () => () => {} } })
  const routed = createRemoteProcedureRouter({
    local: { "sessions.archived": localArchived },
    localAction: () => undefined,
    view,
    remote: {
      activate: async (_stationId, fingerprint) => ({ fingerprint: fingerprint ?? "synced", revision: 1 }),
      clientForStation: () => undefined,
      updatingTo: () => null, unreachableCause: () => undefined,
      clientForMachine: () => undefined,
      terminalForStation: () => undefined,
      machineIds: () => [],
      wrapAttach: (_machineId, command) => command,
    },
    admitAgentAction: (_call, forward) => forward(),
    admitAgentMail: (_call, forward) => forward(),
    admitInstallationRead: (_call, _forward, local) => local(),
    localFacts: () => undefined,
  })
  const { clock, minute } = steppedClock()
  let cpu = 0
  const warnings: string[] = []
  const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => cpu })
  const first = await watch.during("sessions.archived", () => routed.procedures["sessions.archived"]!({}, undefined)) as { sessions: unknown[]; revision: string }
  expect(first.sessions).toHaveLength(ARCHIVED)
  for (let call = 1; call < CALLS; call++) {
    expect(await watch.during("sessions.archived", () => routed.procedures["sessions.archived"]!({ revision: first.revision }, undefined)))
      .toEqual({ unchanged: true, revision: first.revision })
  }
  cpu = 60_000
  minute()
  expect(warnings[0]).toContain(`sessions.archived ×${String(CALLS)} (1 archive listings)`)
  watch.stop()
})
