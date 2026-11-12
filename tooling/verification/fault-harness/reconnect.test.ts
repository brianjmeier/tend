import { readinessSignal } from "../../../apps/daemon/src/conversations/test-support/waits"
import { testClock } from "../../../packages/protocol/src/test-clock"
import { afterEach, beforeEach, expect, test } from "bun:test"

import { createDaemonRuntime, type DaemonRuntime } from "../../../apps/daemon/src/runtime/daemon-runtime"
import { createDaemonChannelClient, type DaemonChannelClient } from "../../../apps/daemon/src/transport/daemon-channel-client"
import { createRemoteMachineSupervisor } from "../../../apps/daemon/src/machines/remote-machine-supervisor"
import { MachineUnavailable } from "../../../apps/daemon/src/machines/machine-failures"
import { createSnapshotMerger, type SnapshotSource } from "../../../packages/protocol/src/snapshot-merge"
import type { WireSnapshot } from "../../../apps/daemon/src/state/state-document"
import type { Report } from "../../../apps/daemon/src/runtime/report"
import { parseBuildVersion } from "../../../packages/protocol/src/build-version"
import { RECONNECT_GRACE_MS, type ConnectionState } from "../../../packages/protocol/src/connection-state"
import { TEND_BUILD_ID } from "../../../packages/protocol/src/wire-vocabulary"
import { createMockChannelTransport, type MockChannelTransport } from "./mock-channel-transport"

const nextBuildIdAfter = (buildId: string): string => {
  const version = parseBuildVersion(buildId)
  if (version === undefined) throw new Error(`Cannot derive a newer build id from ${buildId}.`)
  if (version.prerelease.length === 0) return `${version.major}.${version.minor}.${version.patch + 1}`
  const prerelease = [...version.prerelease]
  const last = prerelease.at(-1)
  if (typeof last === "number") prerelease[prerelease.length - 1] = last + 1
  else prerelease.push(0)
  return `${version.major}.${version.minor}.${version.patch}-${prerelease.join(".")}`
}

const NEWER_BUILD_ID = nextBuildIdAfter(TEND_BUILD_ID)

const machineId = "brian@dev.internal"
const empty: SnapshotSource = { current: () => ({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] }), subscribe: () => () => {} }

let clock: ReturnType<typeof testClock>
let changed: ReturnType<typeof readinessSignal>
let runtime: DaemonRuntime
beforeEach(() => {
  runtime = createDaemonRuntime()
  clock = testClock({ startsAt: 0 })
  changed = readinessSignal()
})
afterEach(async () => {
  await runtime.dispose()
  changed.close()
})

const until = async (condition: () => boolean, _what: string): Promise<void> => {
  while (!condition()) {
    await clock.advance(0)
    if (condition()) return
    const observed = changed.revision()
    if (clock.armed() > 0) await clock.next()
    else await changed.next(observed)
  }
}

const snapshot = (revision: number, output: string[]): WireSnapshot => ({
  revision,
  homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
  stations: [{
    id: "workers",
    title: "Workers",
    updatedRevision: revision,
    draw: { rows: ["PR #15"] },
    childRoles: [],
    view: null,
    sessions: [{       id: "sess-a1",
      callsign: "called-sess-a1",
      identityRevision: 0,
      displayName: "PR #15",
      alive: true,
      machine: machineId,
      terminal: "zellij",
      mail: { revision: 2, count: 2 },
      card: { station: { status: "reviewing" }, agent: { output } },
      board: { template: { id: "garden", regions: [] }, proposals: [] },
    }],
    frame: null,
  }],
})

const harness = (transport: MockChannelTransport, options: {
  readonly now?: () => number
  readonly graceMs?: number
  readonly requestTimeoutMs?: number
  readonly idleReadTimeoutMs?: number
} = {}) => {
  const reports: string[] = []
  const report: Report = (message) => { reports.push(message); changed.changed() }
  const merger = createSnapshotMerger({ local: empty })
  const snapshots = merger.machine(machineId, "dev-brian")
  snapshots.registerStation("workers", "Workers")
  const states: ConnectionState[] = []
  const frames: string[] = []
  merger.subscribe((current) => {
    const state = snapshots.connectionState()
    if (JSON.stringify(states.at(-1)) !== JSON.stringify(state)) states.push(state)
    const frame = current.stations[0]?.frame
    const word = frame === undefined ? "absent" : frame === null ? "clear" : `${frame.kind}: ${frame.detail}`
    if (frames.at(-1) !== word) frames.push(word)
    changed.changed()
  })
  const waits: number[] = []
  let deployments = 0
  let client: DaemonChannelClient | undefined
  const supervisor = createRemoteMachineSupervisor({
    runtime,
    report,
    machine: {
      id: machineId,
      deployDaemon: async () => {
        deployments += 1
        const socketPath = transport.address
        try {
          const health = await transport.fetch("http://tend.local/v1/health", { unix: socketPath })
          if (!health.ok) throw new Error(`health answered ${health.status}`)
        } catch (cause) {
          throw new MachineUnavailable({ machineId, reason: "transport", cause })
        }
        client = createDaemonChannelClient({ now: options.now ?? clock.now, timers: clock,
          socketPath,
          machineId,
          fetch: transport.fetch,
          requestTimeoutMs: options.requestTimeoutMs ?? 200,
          idleReadTimeoutMs: options.idleReadTimeoutMs ?? 300,
          report,
        })
        return client
      },
    },
    snapshots,
    prepareSnapshot: async () => {},
    wait: async (milliseconds, signal) => {
      waits.push(milliseconds)
      changed.changed()
      try { await clock.wait(milliseconds, signal) }
      catch (error) { if (!signal.aborted) throw error }
    },
    now: options.now ?? clock.now,
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.graceMs === undefined ? {} : { graceMs: options.graceMs }),
  })
  return {
    merger,
    snapshots,
    supervisor,
    states,
    frames,
    waits,
    reports,
    get deployments() { return deployments },
    get client() { return client },
    frame: () => merger.current().stations[0]?.frame ?? null,
    station: () => merger.current().stations[0],
    open: async (first: WireSnapshot) => {
      transport.publish(first)
      await supervisor.connect()
      await until(() => merger.current().revision > 0 && frames.at(-1) === "clear", "the first snapshot")
    },
    stop: () => supervisor.stop(),
  }
}

const unreachable = `The machine "${machineId}" is unreachable.`

test("a dropped socket narrates reconnecting, the last output stands under the frame, and the recovered stream clears it", async () => {
  const transport = createMockChannelTransport()
  const h = harness(transport)
  try {
    await h.open(snapshot(1, ["$ bun test", "12 pass"]))
    expect(h.states).toEqual([{ kind: "connected" }])
    const before = h.station()

    transport.simulateDisconnect()
    await until(() => h.frame()?.kind === "reconnecting", "the reconnecting frame")
    expect(h.frames[1]).toBe(`reconnecting: ${unreachable} Reconnecting (the connection dropped).`)
    expect(h.station()).toEqual({ ...before, updatedRevision: h.merger.current().revision, frame: h.frame() })
    expect(h.station()?.sessions[0]?.card.agent).toEqual({ output: ["$ bun test", "12 pass"] })

    await until(() => h.states.some((state) => state.kind === "reconnect-failed" && state.attempt >= 3), "three failed attempts")
    expect(h.states.slice(0, 4)).toEqual([
      { kind: "connected" },
      { kind: "reconnecting", attempt: 1, reason: "transport" },
      { kind: "reconnect-failed", attempt: 1, reason: "transport" },
      { kind: "reconnecting", attempt: 2, reason: "transport" },
    ])
    expect(h.waits.slice(0, 3)).toEqual([100, 200, 400])
    expect(h.frame()?.detail).toMatch(/^The machine "brian@dev.internal" is unreachable\. Reconnect attempt \d+ failed: the connection dropped\.$/)

    transport.restore()
    transport.publish(snapshot(2, ["$ bun test", "12 pass", "$ "]))
    await until(() => h.frame() === null, "the frame to clear")
    expect(h.states.at(-1)).toEqual({ kind: "connected" })
    expect(h.station()?.sessions[0]?.card.agent).toEqual({ output: ["$ bun test", "12 pass", "$ "] })
    expect(h.frames[0]).toBe("clear")
    expect(h.frames.at(-1)).toBe("clear")
    expect(h.frames.slice(1, -1).every((frame) => frame.startsWith("reconnecting: "))).toBe(true)
  } finally {
    await h.stop()
  }
})

test("a request during the drop is refused within its deadline, never parked, and the same request is answered after recovery", async () => {
  const answers: unknown[] = []
  const transport = createMockChannelTransport({ rpc: (name, input) => { answers.push(input); return { name, ok: true } } })
  const h = harness(transport, { requestTimeoutMs: 150 })
  try {
    await h.open(snapshot(1, ["ready"]))
    const client = h.client!
    expect(await client.rpc("sessions.rename", { id: "sess-a1", displayName: "PR #16" })).toEqual({ name: "sessions.rename", ok: true })

    transport.simulateDisconnect()
    const started = clock.now()
    const refused = await client.rpc("sessions.rename", { id: "sess-a1", displayName: "PR #17" }).catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(MachineUnavailable)
    expect((refused as MachineUnavailable).reason).toBe("transport")
    expect((refused as MachineUnavailable).message).toBe(unreachable)
    expect(clock.now()).toBe(started)

    transport.restore()
    transport.stallHeaders()
    const waiting = client.rpc("sessions.rename", { id: "sess-a1", displayName: "PR #17" }).catch((error: unknown) => error)
    await clock.advance(150)
    const stalled = await waiting
    expect(stalled).toBeInstanceOf(MachineUnavailable)
    expect((stalled as MachineUnavailable).reason).toBe("deadline")

    transport.stallHeaders(false)
    await until(() => h.frame() === null, "the frame to clear")
    expect(await client.rpc("sessions.rename", { id: "sess-a1", displayName: "PR #17" })).toEqual({ name: "sessions.rename", ok: true })
    expect(answers).toEqual([
      { id: "sess-a1", displayName: "PR #16" },
      { id: "sess-a1", displayName: "PR #17" },
    ])
  } finally {
    await h.stop()
  }
})

test("a tunnel that accepts the connect and never answers the head is a deadline failure, not a parked machine", async () => {
  const transport = createMockChannelTransport()
  const h = harness(transport, { requestTimeoutMs: 100 })
  try {
    await h.open(snapshot(1, ["ready"]))
    transport.stallHeaders()
    transport.simulateDisconnect()
    transport.restore()
    await until(() => h.states.some((state) => state.kind === "reconnect-failed" && state.reason === "deadline"), "a deadline failure")
    expect(h.frame()?.detail).toContain("the connection went silent past its deadline")
    transport.stallHeaders(false)
    await until(() => h.frame() === null, "the frame to clear")
    expect(h.states.at(-1)).toEqual({ kind: "connected" })
  } finally {
    await h.stop()
  }
})

test("a stream that says hello and then falls silent ends at the idle bound as a deadline failure", async () => {
  const transport = createMockChannelTransport()
  const h = harness(transport, { idleReadTimeoutMs: 100 })
  try {
    await h.open(snapshot(1, ["ready"]))
    transport.stallBody()
    transport.simulateDisconnect()
    transport.restore()
    await until(() => h.states.some((state) => state.kind === "reconnect-failed" && state.reason === "deadline"), "a deadline failure")
    expect(h.frame()?.detail).toContain("the connection went silent past its deadline")
    transport.stallBody(false)
    await until(() => h.frame() === null, "the frame to clear")
  } finally {
    await h.stop()
  }
})

test("a stream that opens without its hello is refused, logged once per streak, and the frame says the daemon refused", async () => {
  const transport = createMockChannelTransport()
  const h = harness(transport)
  try {
    await h.open(snapshot(1, ["ready"]))
    transport.dropHello()
    transport.simulateDisconnect()
    transport.restore()
    await until(() => h.states.filter((state) => state.kind === "reconnect-failed" && state.reason === "refused").length >= 2, "two refusals")
    expect(h.frame()?.detail).toContain("the daemon refused the connection")
    expect(h.reports.filter((line) => line.includes("refused the protocol on /v1/board/stream"))).toHaveLength(1)
    transport.dropHello(false)
    await until(() => h.frame() === null, "the frame to clear")
  } finally {
    await h.stop()
  }
})

test("a forward that moved is found at its new address on the next deployment, and the output stands throughout", async () => {
  const transport = createMockChannelTransport({ address: "/tmp/tend-fault-harness/forward-1.sock" })
  const h = harness(transport)
  try {
    await h.open(snapshot(1, ["$ tail -f build.log", "compiling…"]))
    expect(h.deployments).toBe(1)
    transport.changeAddress("/tmp/tend-fault-harness/forward-2.sock")
    await until(() => h.frame()?.kind === "reconnecting", "the reconnecting frame")
    expect(h.station()?.sessions[0]?.card.agent).toEqual({ output: ["$ tail -f build.log", "compiling…"] })
    await until(() => h.deployments === 2, "a second deployment")
    expect(transport.refusedConnects).toBeGreaterThanOrEqual(3)
    await until(() => h.frame() === null, "the frame to clear")
    expect(h.client).toBe(h.supervisor.currentClient())
    expect(h.states.at(-1)).toEqual({ kind: "connected" })
    expect(h.station()?.sessions[0]?.card.agent).toEqual({ output: ["$ tail -f build.log", "compiling…"] })
  } finally {
    await h.stop()
  }
})

test(`an older remote build (0.0.1-alpha.1 against ${TEND_BUILD_ID}) reads as skew in the state and the frame`, async () => {
  const transport = createMockChannelTransport()
  const h = harness(transport)
  try {
    await h.open(snapshot(1, ["ready"]))
    transport.setBuildId("0.0.1-alpha.1")
    transport.simulateDisconnect()
    transport.restore()
    await until(() => h.states.some((state) => state.kind === "reconnect-failed" && state.reason === "skew"), "a skew failure")
    expect(h.frame()?.detail).toContain("the daemon is another Tend build")
    expect(h.station()?.sessions[0]?.card.agent).toEqual({ output: ["ready"] })
    transport.setBuildId(TEND_BUILD_ID)
    await until(() => h.frame() === null, "the frame to clear")
  } finally {
    await h.stop()
  }
})

test(`a newer remote build (${NEWER_BUILD_ID} against ${TEND_BUILD_ID}) is adopted on the hello, never skew (CS-04)`, async () => {
  const transport = createMockChannelTransport()
  const h = harness(transport)
  try {
    await h.open(snapshot(1, ["ready"]))
    transport.setBuildId(NEWER_BUILD_ID)
    transport.simulateDisconnect()
    transport.restore()
    await until(() => h.states.some((state) => state.kind !== "connected"), "the drop to be seen")
    await until(
      () => transport.opens >= 2 && h.states.at(-1)?.kind === "connected" && h.frame() === null,
      "the reconnect to a newer build",
    )
    expect(h.states.some((state) => state.kind === "reconnect-failed" && state.reason === "skew")).toBe(false)
    expect(h.station()?.sessions[0]?.card.agent).toEqual({ output: ["ready"] })
  } finally {
    await h.stop()
  }
})

test("past the grace window the same failure reads as exhausted, and the redial keeps going", async () => {
  let at = 1_000_000
  const transport = createMockChannelTransport()
  const h = harness(transport, { now: () => at, graceMs: RECONNECT_GRACE_MS })
  try {
    await h.open(snapshot(1, ["ready"]))
    transport.simulateDisconnect()
    await until(() => h.states.some((state) => state.kind === "reconnect-failed"), "a failed attempt")
    at += RECONNECT_GRACE_MS
    await until(() => h.states.at(-1)?.kind === "exhausted", "exhaustion")
    expect(h.frame()?.detail).toMatch(/is still unreachable after \d+ reconnect attempts; Tend keeps trying\. Last failure: the connection dropped\.$/)
    transport.restore()
    await until(() => h.frame() === null, "the frame to clear")
    expect(h.states.at(-1)).toEqual({ kind: "connected" })
  } finally {
    await h.stop()
  }
})
