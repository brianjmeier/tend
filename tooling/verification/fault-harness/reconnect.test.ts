/**
 * The reconnect harness, in process: the real channel client, the real
 * machine supervisor and the real snapshot merger over a mock daemon that
 * drops, stalls, roams and speaks the wrong build. Each case asserts the
 * typed state sequence (`ConnectionState`, CS-03) as the merger publishes
 * it, the `reconnecting` frame the desk shows, and what survives a drop:
 * the last merged snapshot — every session's agent slot, the terminal
 * output the person was reading — stands untouched under the frame, and
 * a request made during the drop is refused within its deadline rather
 * than parked. `fault-harness.md` says what each case proves.
 */
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test"

import { createDaemonRuntime, type DaemonRuntime } from "../../../apps/daemon/src/runtime/daemon-runtime"
import { createDaemonChannelClient, type DaemonChannelClient } from "../../../apps/daemon/src/transport/daemon-channel-client"
import { createRemoteMachineSupervisor } from "../../../apps/daemon/src/machines/remote-machine-supervisor"
import { MachineUnavailable } from "../../../apps/daemon/src/machines/machine-failures"
import { createSnapshotMerger, type SnapshotSource } from "../../../apps/daemon/src/state/snapshot-merge"
import type { WireSnapshot } from "../../../apps/daemon/src/state/state-document"
import { reporter } from "../../../apps/daemon/src/runtime/report"
import { RECONNECT_GRACE_MS, type ConnectionState } from "../../../packages/protocol/src/connection-state"
import { TEND_BUILD_ID } from "../../../packages/protocol/src/wire-vocabulary"
import { createMockChannelTransport, type MockChannelTransport } from "./mock-channel-transport"

const machineId = "brian@dev.internal"
const empty: SnapshotSource = { current: () => ({ revision: 0, contexts: [] }), subscribe: () => () => {} }

let runtime: DaemonRuntime
/* The daemon log's lines, kept for the cases that read them rather than
   printed under every drop the harness makes on purpose. */
let reports: string[] = []
let reporting: ReturnType<typeof spyOn> | undefined
beforeEach(() => {
  runtime = createDaemonRuntime()
  reports = []
  reporting = spyOn(reporter, "report").mockImplementation((message) => { reports.push(message) })
})
afterEach(async () => {
  reporting?.mockRestore()
  await runtime.dispose()
})

const until = async (condition: () => boolean, what: string, ms = 5_000): Promise<void> => {
  const deadline = Date.now() + ms
  while (!condition() && Date.now() < deadline) await Bun.sleep(5)
  if (!condition()) throw new Error(`timed out waiting for ${what}`)
}

/** A remote snapshot with the output a person would be reading: the
 *  agent's slot on a session card is the terminal's last lines. */
const snapshot = (revision: number, output: string[]): WireSnapshot => ({
  revision,
  contexts: [{
    id: "workers",
    title: "Workers",
    updatedRevision: revision,
    draw: { rows: ["PR #15"] },
    view: null,
    pendingVersion: null,
    sessions: [{
      id: "sess-a1",
      displayName: "PR #15",
      alive: true,
      machine: machineId,
      terminal: "zellij",
      mail: { revision: 2, count: 2 },
      card: { context: { status: "reviewing" }, agent: { output } },
    }],
    frame: null,
  }],
})

/** The pieces the reading daemon really runs, wired over the mock. The
 *  "provisioner" here is the smallest honest one: probe the daemon's
 *  health at the forward's current address and hand back a real client
 *  for it, or say the machine is unreachable and why. */
const harness = (transport: MockChannelTransport, options: {
  readonly now?: () => number
  readonly graceMs?: number
  readonly requestTimeoutMs?: number
  readonly idleReadTimeoutMs?: number
} = {}) => {
  const merger = createSnapshotMerger({ local: empty })
  const snapshots = merger.machine(machineId, "dev-brian")
  snapshots.registerContext("workers", "Workers")
  const states: ConnectionState[] = []
  const frames: string[] = []
  merger.subscribe((current) => {
    const state = snapshots.connectionState()
    if (JSON.stringify(states.at(-1)) !== JSON.stringify(state)) states.push(state)
    const frame = current.contexts[0]?.frame
    const word = frame === undefined ? "absent" : frame === null ? "clear" : `${frame.kind}: ${frame.detail}`
    if (frames.at(-1) !== word) frames.push(word)
  })
  const waits: number[] = []
  let deployments = 0
  let client: DaemonChannelClient | undefined
  const supervisor = createRemoteMachineSupervisor({
    runtime,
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
        client = createDaemonChannelClient({
          socketPath,
          machineId,
          fetch: transport.fetch,
          requestTimeoutMs: options.requestTimeoutMs ?? 200,
          idleReadTimeoutMs: options.idleReadTimeoutMs ?? 300,
        })
        return client
      },
    },
    snapshots,
    prepareSnapshot: async () => {},
    /* The real ladder's numbers, run fast: the schedule is recorded, the
       clock is not waited on. */
    wait: async (milliseconds, signal) => {
      waits.push(milliseconds)
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, Math.min(milliseconds, 10))
        signal.addEventListener("abort", () => { clearTimeout(timer); resolve() }, { once: true })
      })
    },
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
    get deployments() { return deployments },
    get client() { return client },
    frame: () => merger.current().contexts[0]?.frame ?? null,
    context: () => merger.current().contexts[0],
    /** Reach the daemon and see its first snapshot published. */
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
    const before = h.context()

    transport.simulateDisconnect()
    await until(() => h.frame()?.kind === "reconnecting", "the reconnecting frame")
    /* The first frame names the drop; the next attempts count from it. */
    expect(h.frames[1]).toBe(`reconnecting: ${unreachable} Reconnecting (the connection dropped).`)
    /* What the person was reading is still there, under the frame. */
    expect(h.context()).toEqual({ ...before, updatedRevision: h.merger.current().revision, frame: h.frame() })
    expect(h.context()?.sessions[0]?.card.agent).toEqual({ output: ["$ bun test", "12 pass"] })

    /* Every retry against the dead socket counts, names its reason, and
       the redial climbs the real ladder. */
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
    expect(h.context()?.sessions[0]?.card.agent).toEqual({ output: ["$ bun test", "12 pass", "$ "] })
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
    const started = Date.now()
    const refused = await client.rpc("sessions.rename", { id: "sess-a1", displayName: "PR #17" }).catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(MachineUnavailable)
    expect((refused as MachineUnavailable).reason).toBe("transport")
    expect((refused as MachineUnavailable).message).toBe(unreachable)
    expect(Date.now() - started).toBeLessThan(150)

    /* A socket that accepts and never answers is the other shape of a
       pending request: it ends at the deadline, and says so. */
    transport.restore()
    transport.stallHeaders()
    const stalled = await client.rpc("sessions.rename", { id: "sess-a1", displayName: "PR #17" }).catch((error: unknown) => error)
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
    expect(reports.filter((line) => line.includes("refused the protocol on /v1/board/stream"))).toHaveLength(1)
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
    expect(h.context()?.sessions[0]?.card.agent).toEqual({ output: ["$ tail -f build.log", "compiling…"] })
    /* Three opens against the old path fail, then the machine is
       re-deployed — the provisioner re-probes and re-forwards. */
    await until(() => h.deployments === 2, "a second deployment")
    expect(transport.refusedConnects).toBeGreaterThanOrEqual(3)
    await until(() => h.frame() === null, "the frame to clear")
    expect(h.client).toBe(h.supervisor.currentClient())
    expect(h.states.at(-1)).toEqual({ kind: "connected" })
    expect(h.context()?.sessions[0]?.card.agent).toEqual({ output: ["$ tail -f build.log", "compiling…"] })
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
    /* The machine keeps reconnecting and the output stands; in production
       the provisioner upgrades an older daemon before a stream is opened. */
    expect(h.context()?.sessions[0]?.card.agent).toEqual({ output: ["ready"] })
    transport.setBuildId(TEND_BUILD_ID)
    await until(() => h.frame() === null, "the frame to clear")
  } finally {
    await h.stop()
  }
})

test(`a newer remote build (0.0.1-alpha.99 against ${TEND_BUILD_ID}) is adopted on the hello, never skew (CS-04)`, async () => {
  const transport = createMockChannelTransport()
  const h = harness(transport)
  try {
    await h.open(snapshot(1, ["ready"]))
    transport.setBuildId("0.0.1-alpha.99")
    transport.simulateDisconnect()
    transport.restore()
    await until(() => h.states.some((state) => state.kind !== "connected"), "the drop to be seen")
    await until(
      () => transport.opens >= 2 && h.states.at(-1)?.kind === "connected" && h.frame() === null,
      "the reconnect to a newer build",
    )
    expect(h.states.some((state) => state.kind === "reconnect-failed" && state.reason === "skew")).toBe(false)
    expect(h.context()?.sessions[0]?.card.agent).toEqual({ output: ["ready"] })
  } finally {
    await h.stop()
  }
})

test("past the grace window the same failure reads as exhausted, and the redial keeps going", async () => {
  let clock = 1_000_000
  const transport = createMockChannelTransport()
  const h = harness(transport, { now: () => clock, graceMs: RECONNECT_GRACE_MS })
  try {
    await h.open(snapshot(1, ["ready"]))
    transport.simulateDisconnect()
    await until(() => h.states.some((state) => state.kind === "reconnect-failed"), "a failed attempt")
    clock += RECONNECT_GRACE_MS
    await until(() => h.states.at(-1)?.kind === "exhausted", "exhaustion")
    expect(h.frame()?.detail).toMatch(/is still unreachable after \d+ reconnect attempts; Tend keeps trying\.$/)
    transport.restore()
    await until(() => h.frame() === null, "the frame to clear")
    expect(h.states.at(-1)).toEqual({ kind: "connected" })
  } finally {
    await h.stop()
  }
})
