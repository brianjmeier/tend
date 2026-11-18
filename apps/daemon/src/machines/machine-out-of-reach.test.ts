import { afterEach, beforeEach, expect, test } from "bun:test"

import { MINUTE, SECOND, testClock, type TestClock } from "../../../../packages/protocol/src/test-clock"
import { createSnapshotMerger, type SnapshotMerger } from "../../../../packages/protocol/src/snapshot-merge"
import type { WireMachineOutOfReach } from "../../../../packages/protocol/src/machine-reach"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import type { DaemonChannelClient } from "../transport/daemon-channel-client"
import { MachineUnavailable } from "./machine-failures"
import { createRemoteMachineSupervisor, type RemoteMachineSupervisor } from "./remote-machine-supervisor"
import { RemoteUserServiceProofFailure } from "./remote-user-service"

const machineId = "brian_theoai_ai@dev-brian"
const STARTS_AT = Date.parse("2026-11-13T21:56:00.000Z")
const SETTINGS = "its Tend service has settings this build doesn't recognise (50-CPUWeight.conf)"

let runtime: DaemonRuntime
let supervisor: RemoteMachineSupervisor | undefined
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(async () => {
  await supervisor?.stop()
  supervisor = undefined
  runtime.dispose()
})

const turns = async (count = 20): Promise<void> => {
  for (let turn = 0; turn < count; turn += 1) await Bun.sleep(0)
}

const elapse = async (clock: TestClock, ms: number): Promise<void> => {
  const until = clock.now() + ms
  while (clock.now() < until) {
    await clock.advance(Math.min(15 * SECOND, until - clock.now()))
    await turns()
  }
}

const connectedClient = (): DaemonChannelClient => ({
  openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
  rpc: async () => { throw new Error("unexpected rpc") },
  view: async () => "",
  ping: async () => true,
  readSnapshots: async ({ signal, onOpen }) => {
    onOpen?.({ daemonInstanceId: "daemon", streamId: "stream" })
    await new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve(), { once: true }))
  },
})

const redialing = (options: { readonly reachableAt: () => boolean }) => {
  const clock = testClock({ startsAt: STARTS_AT })
  const merger: SnapshotMerger = createSnapshotMerger({ local: { current: () => ({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [] }), subscribe: () => () => {} } })
  const seen: WireMachineOutOfReach[][] = []
  merger.subscribe(() => seen.push(merger.machinesOutOfReach()))
  let attempts = 0
  supervisor = createRemoteMachineSupervisor({
    runtime,
    machine: {
      id: machineId,
      deployDaemon: async () => {
        attempts += 1
        if (options.reachableAt()) return connectedClient()
        const cause = clock.now() - STARTS_AT < 5 * MINUTE
          ? new Error("the connection dropped while deploying")
          : new RemoteUserServiceProofFailure("DropInPaths=/run/x/50-CPUWeight.conf", ["50-CPUWeight.conf"])
        throw new MachineUnavailable({ machineId, cause })
      },
    },
    snapshots: merger.machine(machineId, "dev-brian"),
    prepareSnapshot: async () => {},
    now: clock.now,
    wait: clock.wait,
    attemptWait: clock.wait,
    report: () => {},
  })
  return { clock, merger, seen, attempts: () => attempts }
}

test("a machine whose redials keep failing is out of reach from its first failure, and alerting from 10 minutes, with the latest cause", async () => {
  const { clock, merger, attempts } = redialing({ reachableAt: () => false })
  await supervisor!.connect()
  await turns()
  await elapse(clock, 9 * MINUTE)
  expect(attempts()).toBeGreaterThan(2)
  expect(merger.machinesOutOfReach()).toEqual([{
    machineId, label: "dev-brian", since: "2026-11-13T21:56:00.000Z", cause: SETTINGS, alerting: false,
  }])
  await elapse(clock, 1 * MINUTE)
  expect(merger.machinesOutOfReach()).toEqual([{
    machineId, label: "dev-brian", since: "2026-11-13T21:56:00.000Z", cause: SETTINGS, alerting: true,
  }])
})

test("a reconnect clears it", async () => {
  let reachable = false
  const { clock, merger } = redialing({ reachableAt: () => reachable })
  await supervisor!.connect()
  await elapse(clock, 11 * MINUTE)
  expect(merger.machinesOutOfReach()[0]?.alerting).toBe(true)
  reachable = true
  await elapse(clock, 2 * MINUTE)
  expect(merger.machinesOutOfReach()).toEqual([])
})

test("a brief drop that reconnects in 2 minutes never alerts", async () => {
  const { clock, merger, seen } = redialing({ reachableAt: () => clock.now() - STARTS_AT >= 2 * MINUTE })
  await supervisor!.connect()
  await turns()
  expect(merger.machinesOutOfReach()[0]?.alerting).toBe(false)
  await elapse(clock, 12 * MINUTE)
  expect(merger.machinesOutOfReach()).toEqual([])
  expect(seen.flat().some((machine) => machine.alerting)).toBe(false)
})
