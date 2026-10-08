import { describe, expect, test } from "bun:test"

import { restedByDaemonIds, reviveRestedByDaemon } from "./boot-revive"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import type { SessionRecord, StateDocument } from "../state/state-document"

const conversation = (
  id: string,
  extra: { restedByDaemon?: true; machine?: string } = {},
): SessionRecord => ({
  id,
  callsign: `called-${id}`,
  displayName: id,
  alive: false,
  machine: extra.machine ?? "local",
  terminal: "conversation",
  terminalSessionId: null,
  token: "t",
  launch: { executable: "bun", args: [] },
  card: { station: null, agent: null },
  run: {
    kind: "conversation",
    program: "pi",
    sessionFile: `/state/conversations/${id}.jsonl`,
    summary: { status: "exited", revision: 0, epoch: 1, pendingRequests: 0 },
    ...(extra.restedByDaemon === true ? { restedByDaemon: true } : {}),
  },
})

const documentWith = (sessions: SessionRecord[]): StateDocument => ({
  revision: 3,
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
      pendingVersion: null,
      conditions: [],
      sessions,
    },
  ],
})

describe("the boot revive sweep", () => {
  test("revives exactly the records the daemon rested, in document order, a gap apart", async () => {
    const document = documentWith([
      conversation("a", { restedByDaemon: true }),
      conversation("b"),
      conversation("c", { restedByDaemon: true }),
      conversation("d", { restedByDaemon: true }),
    ])
    expect(restedByDaemonIds(document, "local")).toEqual(["a", "c", "d"])

    const clock = testClock({ startsAt: 0 })
    const revived: Array<{ id: string; at: number }> = []
    const sweeping = reviveRestedByDaemon({
      document,
      machineId: "local",
      revive: async (id) => {
        revived.push({ id, at: clock.now() })
      },
      stopped: () => false,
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
      conversation("a", { restedByDaemon: true }),
      conversation("b", { restedByDaemon: true }),
    ])
    const lines: string[] = []
    const result = await reviveRestedByDaemon({
      document,
      machineId: "local",
      revive: async (id) => {
        if (id === "a") throw new Error("pi is gone")
      },
      stopped: () => false,
      gapMs: 0,
      clock: testClock({ startsAt: 0 }),
      report: (line) => lines.push(line),
    })
    expect(result).toEqual({ attempted: ["a", "b"], failed: ["a"] })
    expect(lines).toEqual(['[tend] boot revive of "a" failed: pi is gone'])
  })

  test("a daemon stopping mid-sweep ends it between items", async () => {
    const document = documentWith([
      conversation("a", { restedByDaemon: true }),
      conversation("b", { restedByDaemon: true }),
      conversation("c", { restedByDaemon: true }),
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
      stopped: () => stopping,
      concurrency: 1,
      gapMs: 0,
      clock: testClock({ startsAt: 0 }),
    })
    expect(revived).toEqual(["a"])
    expect(result.attempted).toEqual(["a"])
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
      stopped: () => false,
      gapMs: 0,
      clock: testClock({ startsAt: 0 }),
    })
    expect(calls).toBe(0)
    expect(result).toEqual({ attempted: [], failed: [] })
  })

  test("each daemon revives only its own sessions across stations", async () => {
    const document = documentWith([
      conversation("local-a", { restedByDaemon: true }),
      conversation("remote-a", { restedByDaemon: true, machine: "devbox" }),
    ])
    document.stations.push({
      ...document.stations[0]!,
      id: "prs",
      title: "PRs",
      sessions: [
        conversation("remote-b", { restedByDaemon: true, machine: "devbox" }),
        conversation("local-b", { restedByDaemon: true }),
      ],
    })
    expect(restedByDaemonIds(document, "local")).toEqual(["local-a", "local-b"])
    expect(restedByDaemonIds(document, "devbox")).toEqual(["remote-a", "remote-b"])
    const local: string[] = []
    await reviveRestedByDaemon({ document, machineId: "local", revive: async id => { local.push(id) }, stopped: () => false, gapMs: 0, clock: testClock({ startsAt: 0 }) })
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
    document: documentWith([conversation("a", { restedByDaemon: true }), conversation("b", { restedByDaemon: true })]),
    machineId: "local",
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
