import { describe, expect, test } from "bun:test"

import { interruptedIds, reviveRestedByDaemon, standsIn } from "./boot-revive"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import type { SessionRecord, StateDocument } from "../state/state-document"

const conversation = (
  id: string,
  extra: { released?: true; machine?: string; interrupted?: number } = {},
): SessionRecord => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName: id,
  alive: false,
  machine: extra.machine ?? "local",
  terminal: "conversation",
  terminalSessionId: null,
  token: "t",
  launch: { executable: "bun", args: [] },
  card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
  run: {
    kind: "conversation", keepAlive: false, rest: extra.released === true ? { kind: "released" } : { kind: "none" },
    program: "pi",
    sessionFile: `/state/conversations/${id}.jsonl`,
    summary: { status: "exited", revision: 0, epoch: 1, pendingRequests: 0 },
    ...(extra.interrupted === undefined ? {} : { interruptedTurn: { kind: "lost-host" as const, epoch: extra.interrupted, observedAt: "2026-10-08T00:00:00.000Z" } }),
  },
})

const documentWith = (sessions: SessionRecord[]): StateDocument => ({
  revision: 3,
  homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
  archived: [],
  invocations: {},
  retainedInvocations: [],
  requests: [],
  stations: [
    {
      id: "workers",
      title: "Workers",
      updatedRevision: 0,
      draw: null,
      view: null,
      conditions: [],
      sessions,
    },
  ],
})

describe("the boot revive sweep", () => {
  test("revives exactly the turns the daemon interrupted, in document order, a gap apart", async () => {
    const document = documentWith([
      conversation("a", { released: true, interrupted: 1 }),
      conversation("b"),
      conversation("c", { released: true, interrupted: 1 }),
      conversation("d", { released: true, interrupted: 1 }),
    ])
    expect(interruptedIds(document, "local")).toEqual(["a", "c", "d"])

    const clock = testClock({ startsAt: 0 })
    const revived: Array<{ id: string; at: number }> = []
    const sweeping = reviveRestedByDaemon({
      document,
      machineId: "local",
      revive: async (id) => {
        revived.push({ id, at: clock.now() })
      },
      stands: () => true, stopped: () => false,
      concurrency: 2,
      gapMs: 400,
      clock,
    })
    await clock.advance(800)
    const result = await sweeping
    expect(result).toEqual({ attempted: ["a", "c", "d"], failed: [] })
    expect(revived).toEqual([{ id: "a", at: 0 }, { id: "c", at: 400 }, { id: "d", at: 800 }])
  })

  test("a failure is one line and the sweep goes on", async () => {
    const document = documentWith([
      conversation("a", { released: true, interrupted: 1 }),
      conversation("b", { released: true, interrupted: 1 }),
    ])
    const lines: string[] = []
    const result = await reviveRestedByDaemon({
      document,
      machineId: "local",
      revive: async (id) => {
        if (id === "a") throw new Error("pi is gone")
      },
      stands: () => true, stopped: () => false,
      gapMs: 0,
      clock: testClock({ startsAt: 0 }),
      report: (line) => lines.push(line),
    })
    expect(result).toEqual({ attempted: ["a", "b"], failed: ["a"] })
    expect(lines).toEqual(['[tend] boot revive of "a" failed: pi is gone'])
  })

  test("a session removed before its turn is skipped: neither attempted, failed nor reported", async () => {
    const document = documentWith([
      conversation("a", { released: true, interrupted: 1 }),
      conversation("b", { released: true, interrupted: 1 }),
      conversation("c", { released: true, interrupted: 1 }),
    ])
    const clock = testClock({ startsAt: 0 })
    const standing = new Set(["a", "b", "c"])
    const revived: string[] = []
    const lines: string[] = []
    const notes: string[] = []
    const sweeping = reviveRestedByDaemon({
      document,
      machineId: "local",
      stands: (id) => standing.has(id),
      revive: async (id) => {
        revived.push(id)
        if (id === "a") standing.delete("b")
        if (!standing.has(id)) throw new Error(`The session "${id}" does not exist.`)
      },
      stopped: () => false,
      concurrency: 1,
      gapMs: 400,
      clock,
      report: (line) => lines.push(line),
      note: (line) => notes.push(line),
    })
    for (const _ of [400, 800]) {
      await clock.whenPending((pending) => pending.length > 0)
      await clock.advance(400)
    }
    const result = await sweeping
    expect(revived).toEqual(["a", "c"])
    expect(result).toEqual({ attempted: ["a", "c"], failed: [] })
    expect(lines).toEqual([])
    expect(notes).toEqual([])
  })

  test("a session removed between the check and its revive is one info line, not a failure", async () => {
    const lines: string[] = []
    const notes: string[] = []
    const result = await reviveRestedByDaemon({
      document: documentWith([conversation("x", { released: true, interrupted: 1 })]),
      machineId: "local",
      stands: () => true,
      revive: async () => {
        throw new Error('The session "x" does not exist.')
      },
      stopped: () => false,
      gapMs: 0,
      clock: testClock({ startsAt: 0 }),
      report: (line) => lines.push(line),
      note: (line) => notes.push(line),
    })
    expect(result).toEqual({ attempted: ["x"], failed: [] })
    expect(lines).toEqual([])
    expect(notes).toEqual(["boot revive: x was removed before it could revive"])
  })

  test("standsIn reads the current document: gone, moved or no longer interrupted does not stand", () => {
    let document = documentWith([
      conversation("a", { released: true, interrupted: 1 }),
      conversation("b", { released: true, interrupted: 1 }),
    ])
    const stands = standsIn(() => document, "local")
    expect([stands("a"), stands("b"), stands("gone")]).toEqual([true, true, false])
    document = documentWith([
      conversation("a", { released: true }),
      conversation("b", { released: true, interrupted: 1, machine: "devbox" }),
    ])
    expect([stands("a"), stands("b")]).toEqual([false, false])
  })

  test("a daemon stopping mid-sweep ends it between items", async () => {
    const document = documentWith([
      conversation("a", { released: true, interrupted: 1 }),
      conversation("b", { released: true, interrupted: 1 }),
      conversation("c", { released: true, interrupted: 1 }),
    ])
    let stopping = false
    const revived: string[] = []
    const result = await reviveRestedByDaemon({
      document,
      machineId: "local",
      revive: async (id) => {
        revived.push(id)
        stopping = true
      },
      stands: () => true, stopped: () => stopping,
      concurrency: 1,
      gapMs: 0,
      clock: testClock({ startsAt: 0 }),
    })
    expect(revived).toEqual(["a"])
    expect(result.attempted).toEqual(["a"])
  })

  test("a conversation the daemon rested while it was idle stays resting: its next prompt wakes it", async () => {
    const document = documentWith([
      conversation("idle", { released: true }),
      conversation("cut", { released: true, interrupted: 1 }),
    ])
    expect(interruptedIds(document, "local")).toEqual(["cut"])
  })

  test("a turn interrupted in an earlier incarnation and never continued comes back", async () => {
    const document = documentWith([
      conversation("revived-then-stopped", { released: true, interrupted: 0 }),
      conversation("rested-by-person", { interrupted: 0 }),
    ])
    expect(interruptedIds(document, "local")).toEqual(["revived-then-stopped"])
  })

  test("nothing stamped, nothing revived", async () => {
    const document = documentWith([conversation("a"), conversation("b")])
    let calls = 0
    const result = await reviveRestedByDaemon({
      document,
      machineId: "local",
      revive: async () => {
        calls += 1
      },
      stands: () => true, stopped: () => false,
      gapMs: 0,
      clock: testClock({ startsAt: 0 }),
    })
    expect(calls).toBe(0)
    expect(result).toEqual({ attempted: [], failed: [] })
  })

  test("each daemon revives only its own sessions across stations", async () => {
    const document = documentWith([
      conversation("local-a", { released: true, interrupted: 1 }),
      conversation("remote-a", { released: true, interrupted: 1, machine: "devbox" }),
    ])
    document.stations.push({
      ...document.stations[0]!,
      id: "prs",
      title: "PRs",
      sessions: [
        conversation("remote-b", { released: true, interrupted: 1, machine: "devbox" }),
        conversation("local-b", { released: true, interrupted: 1 }),
      ],
    })
    expect(interruptedIds(document, "local")).toEqual(["local-a", "local-b"])
    expect(interruptedIds(document, "devbox")).toEqual(["remote-a", "remote-b"])
    const local: string[] = []
    await reviveRestedByDaemon({ document, machineId: "local", revive: async id => { local.push(id) }, stands: () => true, stopped: () => false, gapMs: 0, clock: testClock({ startsAt: 0 }) })
    expect(local).toEqual(["local-a", "local-b"])
  })
})

test("runtime shutdown joins an admitted revive and refuses the remaining sweep", async () => {
  const { createDaemonRuntime } = await import("../runtime/daemon-runtime")
  const { startBootRevive } = await import("./boot-revive")
  const runtime = createDaemonRuntime()
  const entered = Promise.withResolvers<void>()
  const released = Promise.withResolvers<void>()
  const seen: string[] = []
  const sweep = startBootRevive(runtime, {
    document: documentWith([conversation("a", { released: true, interrupted: 1 }), conversation("b", { released: true, interrupted: 1 })]),
    machineId: "local",
    stands: () => true,
    concurrency: 1, gapMs: 0, clock: testClock({ startsAt: 0 }),
    revive: async (id) => { seen.push(id); entered.resolve(); await released.promise },
  })
  await entered.promise
  let stopped = false
  const stopping = runtime.dispose().then(() => { stopped = true })
  await Promise.resolve()
  expect(stopped).toBe(false)
  released.resolve()
  await stopping
  expect((await sweep).attempted).toEqual(["a"])
  expect(seen).toEqual(["a"])
})
