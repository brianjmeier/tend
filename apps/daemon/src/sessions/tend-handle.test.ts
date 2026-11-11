import { testClock } from "../../../../packages/protocol/src/test-clock"
import { afterAll as removeTemporaryDirectoriesAfterAll } from "bun:test"
import { STATION_CLOSURE } from "./session-mail"
import { rm as removeTemporaryDirectory } from "node:fs/promises"

const createdTemporaryDirectories: string[] = []
const mkdtemp = async (prefix: string): Promise<string> => {
  const directory = await createTemporaryDirectory(prefix)
  createdTemporaryDirectories.push(directory)
  return directory
}

import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { afterEach, describe, expect, test } from "bun:test"
import { mkdtemp as createTemporaryDirectory } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { runInNewContext } from "node:vm"

import type { StationRecord } from "../state/state-document"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { createManagedWorkScope } from "../stations/managed-work"
import { createIsolateRunner, spawnIsolate } from "../isolate/isolate-runner"
import { isolateCommand } from "../isolate/isolate-command"
import {
  makeTendHandle,
  retiredActivationError,
  toJsonPaint,
  type SessionVerbs,
} from "./tend-handle"

let sentKeys = 0
const nextKey = (): string => `send-${++sentKeys}`

const managedRuntimes: DaemonRuntime[] = []
afterEach(async () => { for (const runtime of managedRuntimes.splice(0)) await runtime.dispose() })
const managedScope = () => {
  const runtime = createDaemonRuntime()
  managedRuntimes.push(runtime)
  return createManagedWorkScope({ scope: runtime.scope("hosting") })
}

const sessionVerbsRefusing = (): SessionVerbs => {
  const refuse = () => Promise.reject(new Error("not exercised"))
  return {
    spawn: refuse,
    landing: refuse,
    ladder: refuse,
    revive: refuse,
    move: refuse,
    adopt: refuse,
    gardenBoards: { read: refuse, propose: refuse, drop: refuse },
    draw: refuse,
    reveal: refuse,
    ask: refuse,
    askForStation: refuse,
    answerAsk: refuse,
    withdrawAsk: refuse,
    archive: refuse,
    restore: refuse,
    delete: refuse,
    deleteArchived: refuse,
    rename: refuse,
    identity: refuse,
    withdrawMail: refuse,
    show: refuse,
    keepAlive: refuse,
    pin: refuse,
    unpin: refuse,
    rest: refuse,
    send: refuse,
    relay: refuse,
    messages: refuse,
    await: refuse,
    prompt: refuse,
    draft: refuse,
    fork: refuse,
    restart: refuse,
    abort: refuse,
    withdraw: refuse,
    recall: refuse,
    steer: refuse,
    respond: refuse,
    configure: refuse,
    transcript: refuse,
    peers: refuse,
    mailAmong: refuse,
    agentInfo: refuse,
    programs: refuse,
    models: refuse,
    patchBoard: refuse,
    readBoard: refuse,
    openRequest: refuse,
    progressRequest: refuse,
    settleRequest: refuse,
    forgetRequest: refuse,
    listRequests: refuse,
    boardComments: { list: refuse, draft: refuse, send: refuse, reply: refuse, resolve: refuse, clearResolved: refuse, delete: refuse },
  }
}

const bareStation = (id: string): StationRecord => ({
  id,
  title: id,
  updatedRevision: 0,
  draw: null,
  view: null,
  conditions: [],
  sessions: [],
})

const openSeededWriter = async (): Promise<StateWriter> => {
  const directory = await mkdtemp(join(tmpdir(), "tend-handle-"))
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  await writer.write((document) => ({
    ...document,
    stations: [bareStation("pr-babysitters")],
  }))
  return writer
}

describe("tend.permissions", () => {
  test("only an action the person invoked may allow a refused call once; an agent's action or a loop may not, whatever it holds", async () => {
    const writer = await openSeededWriter()
    const allowed: unknown[] = []
    const verbs: SessionVerbs = { ...sessionVerbsRefusing(), allowOnce: async (input) => { allowed.push(input); return {} as never } }
    const asPerson = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer, sessionVerbs: verbs, actor: { kind: "user" } })
    await asPerson.permissions.allowOnce({ checkId: "chk-1" })
    expect(allowed).toEqual([{ checkId: "chk-1" }])
    const asAgent = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer, sessionVerbs: verbs, actor: { kind: "session", id: "worker-1", machine: "local" } })
    await expect(asAgent.permissions.allowOnce({ checkId: "chk-1" })).rejects.toThrow("Only the person allows a refused call once.")
    const loop = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer, sessionVerbs: verbs })
    await expect(loop.permissions.allowOnce({ checkId: "chk-1" })).rejects.toThrow("Only the person allows a refused call once.")
    expect(allowed).toHaveLength(1)
    await writer.close()
  })
})

describe("tend.code", () => {
  test("station code neither keeps nor reads saved code through the session's own verbs", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer })
    const refusal = "Saved code belongs to the session that saved it; station code only reads, with code.held, the saved code of a session it holds."
    await expect(tend.code.save({ name: "gather", kind: "program", source: "return 1" })).rejects.toThrow(refusal)
    await expect(tend.code.list()).rejects.toThrow(refusal)
    await expect(tend.code.get({ name: "gather" })).rejects.toThrow(refusal)
    await expect(tend.code.remove({ name: "gather" })).rejects.toThrow(refusal)
    await expect(tend.code.run({ name: "gather" })).rejects.toThrow(refusal)
    await writer.close()
  })

  test("station code reads the saved code of a session it holds and is refused another station's", async () => {
    const writer = await openSeededWriter()
    const record = "(data) => data.title"
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: [{
          id: "sess-a", callsign: "called-a", identityRevision: 0, displayName: "a", alive: true, machine: "local", terminal: "fake", terminalSessionId: null,
          token: "tok-a", launch: { executable: "sh" }, card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
          run: {
            kind: "conversation", keepAlive: false, rest: { kind: "none" }, program: "pi", sessionFile: "/state/a.jsonl",
            summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 },
            savedCode: { card: { name: "card", kind: "render", source: record, sha256: "a".repeat(64), revision: 2, savedBy: { session: "sess-a", callsign: "called-a" }, savedAt: "2026-10-25T09:00:00.000Z" } },
          },
        }],
      })),
    }))
    const tend = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer })
    const other = makeTendHandle({ running: STATION_CLOSURE, stationId: "elsewhere", writer })
    expect(await tend.code.held({ session: "sess-a" })).toEqual({
      code: [{ name: "card", kind: "render", source: record, sha256: "a".repeat(64), revision: 2, savedBy: { session: "sess-a", callsign: "called-a" }, savedAt: "2026-10-25T09:00:00.000Z" }],
    })
    await expect(other.code.held({ session: "sess-a" })).rejects.toThrow(/does not hold/)
    expect(await tend.code.heldList({ session: "sess-a" })).toEqual({
      code: [{ name: "card", kind: "render", sha256: "a".repeat(64), revision: 2, savedBy: { session: "sess-a", callsign: "called-a" }, savedAt: "2026-10-25T09:00:00.000Z" }],
    })
    await expect(other.code.heldList({ session: "sess-a" })).rejects.toThrow(/does not hold/)
    await writer.close()
  })
})

describe("tend.isolate", () => {
  const exits: Promise<number>[] = []
  const isolate = createIsolateRunner({
    spawn: (command, options) => {
      const child = spawnIsolate(command, options)
      exits.push(child.exited)
      return child
    },
    command: isolateCommand(),
    timers: { setTimeout: () => 0, clearTimeout: () => {} },
  })

  test("station code runs a source in the isolate, and its api calls reach the station's own handlers", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer, managedWork: managedScope(), isolate })
    const logged: unknown[] = []
    expect(await tend.isolate.run({ source: `api.log("checked"); return { open: await api.count() }`, api: { log: ([line]) => { logged.push(line) }, count: () => 3 }, timeoutMs: 5_000 }))
      .toEqual({ kind: "returned", value: { open: 3 } })
    expect(logged).toEqual(["checked"])
    await writer.close()
  })

  test("a retired activation stops its run in flight, and a handle with no isolate says so", async () => {
    const writer = await openSeededWriter()
    const managedWork = managedScope()
    const tend = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer, managedWork, isolate })
    const started = Promise.withResolvers<void>()
    const running = tend.isolate.run({ source: `await api.ready(); await new Promise(() => {})`, api: { ready: () => started.resolve() }, timeoutMs: 5_000 })
    await started.promise
    await managedWork.retire(retiredActivationError("pr-babysitters"))
    await expect(running).rejects.toThrow(/retired activation/)
    expect(await exits.at(-1)).not.toBe(0)
    const bare = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer, managedWork: managedScope() })
    await expect(bare.isolate.run({ source: "return 1", api: {}, timeoutMs: 1_000 })).rejects.toThrow("This daemon runs no isolates.")
    await writer.close()
  })
})

describe("tend.updates", () => {
  test("station code reads the update line the daemon holds, and a daemon without one says so", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer, readUpdateStatus: async () => ({ line: "alpha.86 ready" }) })
    expect(await tend.updates.status()).toEqual({ line: "alpha.86 ready" })
    const bare = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer })
    await expect(bare.updates.status()).rejects.toThrow("Update status is unavailable on this daemon.")
    await writer.close()
  })
})

describe("tend.reports", () => {
  test("station code files a report as its own station and reads every machine's reports; a daemon without reports says so", async () => {
    const writer = await openSeededWriter()
    const filed: unknown[] = []
    const listing = { hosts: [{ machine: "local", local: true, reports: [] }], unreachable: [] }
    const asked: unknown[] = []
    const tend = makeTendHandle({ running: STATION_CLOSURE, stationId: "retrospective", writer, reports: {
      file: async (stationId, input) => { filed.push({ stationId, input }); return { machine: "local", number: 4, title: input.title, joined: 0 } },
      list: async (input) => { asked.push(input); return listing },
    } })
    const input = { title: "A finding", tried: "t", happened: "h", expected: "e", evidence: [] }
    expect(await tend.reports.file(input)).toEqual({ machine: "local", number: 4, title: "A finding", joined: 0 })
    expect(filed).toEqual([{ stationId: "retrospective", input }])
    expect(await tend.reports.list()).toEqual(listing)
    expect(await tend.reports.list({ since: { local: 3 } })).toEqual(listing)
    expect(asked).toEqual([{}, { since: { local: 3 } }])
    await expect(tend.reports.list({ since: { local: "3" } } as never)).rejects.toThrow()
    await expect(tend.reports.file({ ...input, title: "" })).rejects.toThrow()
    const bare = makeTendHandle({ running: STATION_CLOSURE, stationId: "retrospective", writer })
    await expect(bare.reports.list()).rejects.toThrow("Reports are unavailable on this daemon.")
    await writer.close()
  })
})

describe("tend.logs", () => {
  test("station code reads every machine's log groups only when the daemon reads its log", async () => {
    const writer = await openSeededWriter()
    const listing = { hosts: [{ machine: "local", local: true, groups: [] }], unreachable: [] }
    expect(await makeTendHandle({ running: STATION_CLOSURE, stationId: "upkeep", writer, readLogGroups: async () => listing }).logs.groups()).toEqual(listing)
    await expect(makeTendHandle({ running: STATION_CLOSURE, stationId: "upkeep", writer }).logs.groups()).rejects.toThrow("The log is not read on this daemon.")
    await writer.close()
  })
})

describe("tend.stations.health", () => {
  test("station code reads every machine's station health only where the daemon reads it", async () => {
    const writer = await openSeededWriter()
    const listing = { hosts: [{ machine: "local", local: true, stations: [{ stationId: "prs", title: "PRs", destinationName: "prs", activation: null, conditions: [{ kind: "loop-failing", detail: "It threw." }], stack: ["at head (prs/queue.ts:3:15)"] }] }], unreachable: [] }
    expect(await makeTendHandle({ running: STATION_CLOSURE, stationId: "upkeep", writer, readStationHealth: async () => listing }).stations.health()).toEqual(listing)
    await expect(makeTendHandle({ running: STATION_CLOSURE, stationId: "upkeep", writer }).stations.health()).rejects.toThrow("Station health is not read on this daemon.")
    await writer.close()
  })
})

describe("tend.draw", () => {
  test("a draw lands in the station's region slot", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer })
    await tend.draw({ stacks: [["PR #15"]] })
    expect(writer.current().stations[0].draw).toEqual({ stacks: [["PR #15"]] })
    await writer.close()
  })

  test("last write wins on the slot", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer })
    await tend.draw({ pass: 1 })
    await tend.draw({ pass: 2 })
    expect(writer.current().stations[0].draw).toEqual({ pass: 2 })
    await writer.close()
  })

  test("drawing null clears the slot", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer })
    await tend.draw({ pass: 1 })
    await tend.draw(null)
    expect(writer.current().stations[0].draw).toBeNull()
    await writer.close()
  })

  test("the document keeps its own copy — the author's object stays the author's", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer })
    const mine = { count: 1 }
    await tend.draw(mine)
    mine.count = 2
    expect(writer.current().stations[0].draw).toEqual({ count: 1 })
    expect(Object.isFrozen(mine)).toBe(false)
    await writer.close()
  })

  test("a value JSON cannot carry is refused, naming the path", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer })
    await expect(
      tend.draw({ sessions: [{ onClick: () => {} }] }),
    ).rejects.toThrow(/sessions\[0\]\.onClick/)
    await writer.close()
  })

  test("a cycle is refused speakably, not with a stack overflow", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer })
    const cycle: Record<string, unknown> = {}
    cycle.self = cycle
    await expect(tend.draw(cycle)).rejects.toThrow(
      "draw cannot be carried as JSON — it contains a cycle.",
    )
    await writer.close()
  })

  test("draw keeps its established JSON.stringify preflight refusal", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer })
    const refusal = "draw cannot be carried as JSON — it contains a cycle."

    await expect(tend.draw({ value: 1n })).rejects.toThrow(refusal)
    await expect(
      tend.draw({
        toJSON() {
          throw new Error("toJSON exploded")
        },
      }),
    ).rejects.toThrow(refusal)
    await writer.close()
  })

  test("drawing to a station that is not on the board is a speakable error", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ running: STATION_CLOSURE, stationId: "gone", writer })
    await expect(tend.draw({ any: "thing" })).rejects.toThrow(/gone/)
    await writer.close()
  })

  test("a draw queued before revocation still checks its lease at commit", async () => {
    const writer = await openSeededWriter()
    let revoked = false
    const tend = makeTendHandle({ running: STATION_CLOSURE,
      stationId: "pr-babysitters",
      writer,
      revoked: () => revoked,
    })

    const drawing = tend.draw({ stale: true })
    revoked = true

    await expect(drawing).rejects.toThrow(/retired activation/)
    expect(writer.current().stations[0].draw).toBeNull()
    await writer.close()
  })
})

describe("tend.manage", () => {
  test("starts synchronously and tears fulfilled work down exactly once", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer, managedWork: managedScope() })
    let started = false
    let teardowns = 0

    const managed = tend.manage(() => {
      started = true
      return {
        result: Promise.resolve("finished"),
        teardown: () => {
          teardowns += 1
        },
      }
    })

    expect(started).toBe(true)
    await expect(managed).resolves.toBe("finished")
    expect(teardowns).toBe(1)
    await writer.close()
  })
})

describe("the shared JSON carrying boundary", () => {
  test("boxed primitives serialize like native JSON at every depth", () => {
    const crossRealm = runInNewContext(`({
      number: new Number(7),
      boolean: new Boolean(false),
      string: new String("ab")
    })`) as Record<string, unknown>
    const overridden = new Number(8)
    Object.defineProperty(overridden, "valueOf", {
      value() {
        throw new Error("spoofed valueOf was called")
      },
    })
    const value = {
      rootNumber: new Number(3),
      nested: {
        boolean: new Boolean(false),
        string: new String("xy"),
        crossRealm,
      },
      list: [new Number(4), new Boolean(true), new String("z")],
    }

    expect(toJsonPaint(new Number(9), "the action result")).toBe(9)
    expect(toJsonPaint(new Boolean(false), "the action result")).toBe(false)
    expect(toJsonPaint(new String("root"), "the action result")).toBe(
      "root",
    )
    expect(toJsonPaint(value, "the action result")).toEqual(
      JSON.parse(JSON.stringify(value)),
    )
    expect(
      toJsonPaint({ overridden }, "the action result"),
    ).toEqual({ overridden: 8 })
  })

  test("boxed unsupported primitives keep the explicit refusal boundary", () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        toJsonPaint(Object(value), "the action result"),
      ).toThrow(`the action result is ${value}, which JSON cannot carry.`)
    }
    expect(() =>
      toJsonPaint(Object(1n), "the action result"),
    ).toThrow("the action result is a bigint, which JSON cannot carry.")
    expect(() =>
      toJsonPaint({ nested: Object(2n) }, "the action result"),
    ).toThrow(
      "the action result.nested is a bigint, which JSON cannot carry.",
    )
    expect(toJsonPaint(Object(Symbol("kept native")), "the action result"))
      .toEqual(JSON.parse(JSON.stringify(Object(Symbol("kept native")))))
  })

  test("arrays walk native indices without consulting map, iterators, or species", () => {
    let mapReads = 0
    let iteratorReads = 0
    let speciesReads = 0
    class HostileArray extends Array<unknown> {
      static get [Symbol.species](): ArrayConstructor {
        speciesReads += 1
        throw new Error("species was read")
      }
    }
    const value = new HostileArray(2)
    value[0] = 1
    value[1] = 2
    Object.defineProperty(value, "map", {
      get() {
        mapReads += 1
        throw new Error("map was read")
      },
    })
    Object.defineProperty(value, Symbol.iterator, {
      get() {
        iteratorReads += 1
        throw new Error("iterator was read")
      },
    })
    const expected = JSON.parse(JSON.stringify(value))

    expect(toJsonPaint(value, "the action result")).toEqual(expected)
    expect({ mapReads, iteratorReads, speciesReads }).toEqual({
      mapReads: 0,
      iteratorReads: 0,
      speciesReads: 0,
    })

    let lengthReads = 0
    const changingLength = new Proxy([1, 2], {
      get(target, property, receiver) {
        if (property === "length") {
          lengthReads += 1
          return lengthReads === 1 ? 2 : 0
        }
        return Reflect.get(target, property, receiver)
      },
    })
    expect(toJsonPaint(changingLength, "the action result")).toEqual([1, 2])
    expect(lengthReads).toBe(1)
  })

  test("array proxies do not gain a non-JSON has trap for present values", () => {
    let hasReads = 0
    const value = new Proxy([1, 2], {
      has() {
        hasReads += 1
        throw new Error("array presence was inspected before its value")
      },
    })

    expect(JSON.parse(JSON.stringify(value))).toEqual([1, 2])
    expect(toJsonPaint(value, "the action result")).toEqual([1, 2])
    expect(hasReads).toBe(0)
  })

  test("arrays preserve inherited indices, sparse holes, and explicit refusals", () => {
    const prototype = Object.create(Array.prototype) as unknown[]
    Object.defineProperty(prototype, "0", {
      configurable: true,
      value: "inherited",
    })
    const sparse = new Array(3)
    Object.setPrototypeOf(sparse, prototype)
    sparse[1] = "own"

    const normalized = toJsonPaint(sparse, "the action result") as unknown[]
    expect(JSON.stringify(normalized)).toBe(JSON.stringify(sparse))
    expect(normalized[0]).toBe("inherited")
    expect(Object.hasOwn(normalized, 0)).toBe(true)
    expect(Object.hasOwn(normalized, 2)).toBe(false)
    expect(() =>
      toJsonPaint([undefined], "the action result"),
    ).toThrow(
      "the action result[0] is a undefined, which JSON cannot carry.",
    )
  })

  test("a cyclic action result gets the same speakable refusal as draw", () => {
    const cycle: Record<string, unknown> = {}
    cycle.self = cycle

    expect(() => toJsonPaint(cycle, "the action result")).toThrow(
      "the action result cannot be carried as JSON — it contains a cycle.",
    )
  })

  test("non-cycle action refusals keep their path and toJSON error", () => {
    expect(() =>
      toJsonPaint({ value: 1n }, "the action result"),
    ).toThrow(
      "the action result.value is a bigint, which JSON cannot carry.",
    )
    expect(() =>
      toJsonPaint({ nested: { run: () => {} } }, "the action result"),
    ).toThrow(
      "the action result.nested.run is a function, which JSON cannot carry.",
    )
    expect(() =>
      toJsonPaint(
        {
          toJSON() {
            throw new Error("toJSON exploded")
          },
        },
        "the action result",
      ),
    ).toThrow("toJSON exploded")
  })

  test("toJSON may return its receiver, while ordinary replacements stay faithful", () => {
    const selfReturning = {
      value: 1,
      toJSON() {
        return this
      },
    }

    expect(toJsonPaint(selfReturning, "the action result")).toEqual({
      value: 1,
    })
    expect(
      toJsonPaint(new Date("2026-08-04T12:00:00.000Z"), "the action result"),
    ).toBe("2026-08-04T12:00:00.000Z")
    expect(
      toJsonPaint(
        {
          ignored: true,
          toJSON() {
            return { carried: "yes" }
          },
        },
        "the action result",
      ),
    ).toEqual({ carried: "yes" })
    let replacementHookCalled = false
    const replacement = {
      value: 1,
      toJSON() {
        replacementHookCalled = true
        return { wrong: true }
      },
    }
    expect(
      toJsonPaint(
        {
          toJSON() {
            return replacement
          },
        },
        "the action result",
      ),
    ).toEqual({ value: 1 })
    expect(replacementHookCalled).toBe(false)

    const boxedWithHook = new Number(5) as Number & {
      toJSON(): { fromHook: boolean }
    }
    boxedWithHook.toJSON = () => ({ fromHook: true })
    expect(toJsonPaint(boxedWithHook, "the action result")).toEqual({
      fromHook: true,
    })

    const boxedReplacement = new Number(6) as Number & {
      toJSON(): never
    }
    boxedReplacement.toJSON = () => {
      throw new Error("replacement hook was called")
    }
    expect(
      toJsonPaint(
        {
          toJSON() {
            return boxedReplacement
          },
        },
        "the action result",
      ),
    ).toBe(6)
  })

  test("toJSON receives JSON's root, property, and array-index keys exactly once", () => {
    const makeResult = (calls: string[][]) => ({
      toJSON(rootKey: string) {
        calls.push(["root", rootKey])
        return {
          rootKey,
          nested: {
            toJSON(propertyKey: string) {
              calls.push(["nested", propertyKey])
              return { key: propertyKey }
            },
          },
          list: [
            {
              toJSON(indexKey: string) {
                calls.push(["array", indexKey])
                return { key: indexKey }
              },
            },
          ],
          calls,
          toJSON(replacementKey: string) {
            calls.push(["replacement", replacementKey])
            return { wrong: replacementKey }
          },
        }
      },
    })
    const expected = {
      rootKey: "",
      nested: { key: "nested" },
      list: [{ key: "0" }],
      calls: [
        ["root", ""],
        ["nested", "nested"],
        ["array", "0"],
      ],
    }
    const nativeCalls: string[][] = []
    const native = JSON.parse(JSON.stringify(makeResult(nativeCalls)))
    const normalizedCalls: string[][] = []

    expect(native).toEqual(expected)
    expect(
      toJsonPaint(makeResult(normalizedCalls), "the action result"),
    ).toEqual(expected)
    expect(normalizedCalls).toEqual(expected.calls)
  })

  test("property reads follow JSON's sequential hook order", () => {
    const result = () => {
      let phase = 0
      return {
        first: {
          toJSON() {
            phase = 1
            return "first"
          },
        },
        get second() {
          return phase
        },
      }
    }

    expect(toJsonPaint(result(), "the action result")).toEqual(
      JSON.parse(JSON.stringify(result())),
    )
  })

  test("a replacement root does not even read a suppressed toJSON hook", () => {
    let replacementHookReads = 0
    const replacement = { value: 1 }
    Object.defineProperty(replacement, "toJSON", {
      get() {
        replacementHookReads += 1
        throw new Error("the replacement hook was read")
      },
    })

    expect(
      toJsonPaint(
        {
          toJSON() {
            return replacement
          },
        },
        "the action result",
      ),
    ).toEqual({ value: 1 })
    expect(replacementHookReads).toBe(0)
  })

  test("a shared hook-bearing value is visited once per property, not mistaken for a cycle", () => {
    const keys: string[] = []
    const shared = {
      toJSON(key: string) {
        keys.push(key)
        return { key }
      },
    }

    expect(
      toJsonPaint({ first: shared, second: shared }, "the action result"),
    ).toEqual({
      first: { key: "first" },
      second: { key: "second" },
    })
    expect(keys).toEqual(["first", "second"])
  })
})

describe("session verbs before sessions land", () => {
  test("a handle bound to a start (stations.start, AG-03) puts the picked agent choice on a conversation spawn that names none — never on a named one or a terminal launch", async () => {
    const writer = await openSeededWriter()
    const calls: unknown[] = []
    const verbs: SessionVerbs = {
      ...sessionVerbsRefusing(),
      spawn: async (input) => { calls.push(input); return { id: "s" } },
    }
    const bound = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer, sessionVerbs: verbs, managedWork: managedScope(), start: { program: "codex", model: { modelId: "gpt-5.5" }, effort: "high", account: "work" } })
    await bound.sessions.spawn({ displayName: "Picked", conversation: { keepAlive: false, prompt: "go" } })
    await bound.sessions.spawn({ displayName: "Named", conversation: { keepAlive: false, program: "pi" } })
    await bound.sessions.spawn({ displayName: "Shell", launch: { executable: "sh" } })
    const plain = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer, sessionVerbs: verbs, managedWork: managedScope() })
    await plain.sessions.spawn({ displayName: "Unbound", conversation: { keepAlive: false } })
    expect(calls).toEqual([
      { displayName: "Picked", conversation: { keepAlive: false, prompt: "go", program: "codex", model: { modelId: "gpt-5.5" }, thinkingLevel: "high", account: "work" } },
      { displayName: "Named", conversation: { keepAlive: false, program: "pi" } },
      { displayName: "Shell", launch: { executable: "sh" } },
      { displayName: "Unbound", conversation: { keepAlive: false } },
    ])
    await writer.close()
  })

  test("spawn and rename forward authored subtitle identity without reinterpretation", async () => {
    const writer = await openSeededWriter()
    const calls: unknown[] = []
    const verbs: SessionVerbs = {
      ...sessionVerbsRefusing(),
      spawn: async (input) => { calls.push(input); return { id: "s" } },
      rename: async (id, identity) => { calls.push({ id, identity }) },
    }
    const tend = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer, sessionVerbs: verbs, managedWork: managedScope() })
    await tend.sessions.spawn({ displayName: "Name", subtitle: "Second line", launch: { executable: "sh" } })
    await tend.sessions.rename("s", { displayName: "Renamed", subtitle: null, expectedIdentityRevision: 0 })
    const onTicket = { kind: "ticket", id: "TEN-12", target: { station: "backlog", desk: "TEN-12" } }
    await tend.sessions.spawn({ displayName: "Builder", refs: [onTicket], launch: { executable: "sh" } })
    await tend.sessions.rename("s", { displayName: "Builder", refs: [onTicket, { kind: "pr", id: "41" }], expectedIdentityRevision: 1 })
    await tend.sessions.rename("s", { displayName: "Builder", refs: null, expectedIdentityRevision: 2 })
    expect(calls).toEqual([
      { displayName: "Name", subtitle: "Second line", launch: { executable: "sh" } },
      { id: "s", identity: { displayName: "Renamed", subtitle: null, expectedIdentityRevision: 0 } },
      { displayName: "Builder", refs: [onTicket], launch: { executable: "sh" } },
      { id: "s", identity: { displayName: "Builder", refs: [onTicket, { kind: "pr", id: "41" }], expectedIdentityRevision: 1 } },
      { id: "s", identity: { displayName: "Builder", refs: null, expectedIdentityRevision: 2 } },
    ])
    await writer.close()
  })

  test("each answers honestly that it is not built", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer, managedWork: managedScope() })
    await expect(
      tend.sessions.spawn({ displayName: "PR #15", launch: { executable: "sh" } }),
    ).rejects.toThrow(/not built/)
    await expect(tend.sessions.revive("s", { then: "continue" })).rejects.toThrow(/not built/)
    await expect(tend.sessions.move("s", "c")).rejects.toThrow(/not built/)
    await expect(tend.sessions.draw("s", {})).rejects.toThrow(/not built/)
    await expect(tend.sessions.delete("s")).rejects.toThrow(/not built/)
    await expect(tend.sessions.deleteArchived()).rejects.toThrow(/not built/)
    await expect(tend.sessions.send({ requestId: nextKey(), id: "s", delivery: "queue", when: "now", body: "hi" })).rejects.toThrow(
      /not built/,
    )
    await expect(tend.sessions.messages()).rejects.toThrow(/not built/)
    await expect(
      tend.sessions.await({ session: { id: "s", until: "gone" } }),
    ).rejects.toThrow(/not built/)
    await writer.close()
  })
})

describe("the mail reads on the handle", () => {
  const parkingVerbs = () => {
    const cancellations: AbortSignal[] = []
    return {
      cancellations,
      verbs: {
        ...sessionVerbsRefusing(),
        await: (_input: unknown, options?: { signal?: AbortSignal }) => {
          if (options?.signal !== undefined) cancellations.push(options.signal)
          return new Promise<never>((_resolve, reject) => {
            options?.signal?.addEventListener("abort", () => {
              reject(new Error("The wait was cancelled before it had an answer."))
            })
          })
        },
      } as SessionVerbs,
    }
  }

  test("a retired activation's parked wait is cancelled with the activation", async () => {
    const writer = await openSeededWriter()
    const managedWork = managedScope()
    const { verbs, cancellations } = parkingVerbs()
    const tend = makeTendHandle({ running: STATION_CLOSURE,
      stationId: "pr-babysitters",
      writer,
      sessionVerbs: verbs,
      managedWork,
    })

    const parked = tend.sessions.await({
      session: { id: "sess-1", until: "gone" },
    })
    await Promise.resolve()
    expect(cancellations).toHaveLength(1)
    expect(cancellations[0]!.aborted).toBe(false)

    await managedWork.retire(retiredActivationError("pr-babysitters"))

    expect(cancellations[0]!.aborted).toBe(true)
    await expect(parked).rejects.toThrow(/retired activation/)
    await writer.close()
  })

  test("a read from a retired activation refuses before it reaches the seam", async () => {
    const writer = await openSeededWriter()
    let revoked = false
    const { verbs } = parkingVerbs()
    const tend = makeTendHandle({ running: STATION_CLOSURE,
      stationId: "pr-babysitters",
      writer,
      sessionVerbs: verbs,
      revoked: () => revoked,
    })
    revoked = true

    await expect(tend.sessions.messages({ id: "s" })).rejects.toThrow(
      /retired activation/,
    )
    await expect(
      tend.sessions.send({ requestId: nextKey(), id: "s", delivery: "queue", when: "now", body: "hi" }),
    ).rejects.toThrow(/retired activation/)
    await expect(
      tend.sessions.await({ session: { id: "s", until: "gone" } }),
    ).rejects.toThrow(/retired activation/)
    await writer.close()
  })
})

describe("the request verbs on the handle", () => {
  test("carry their input whole to the station's seam, and refuse from a retired activation before reaching it", async () => {
    const writer = await openSeededWriter()
    const reached: Array<[string, unknown]> = []
    let revoked = false
    const tend = makeTendHandle({ running: STATION_CLOSURE,
      stationId: "pr-babysitters",
      writer,
      revoked: () => revoked,
      sessionVerbs: {
        ...sessionVerbsRefusing(),
        openRequest: async (input) => { reached.push(["open", input]); return { id: "r-1" } },
        settleRequest: async (input) => { reached.push(["settle", input]) },
        forgetRequest: async (input) => { reached.push(["forget", input]) },
        listRequests: async (input) => { reached.push(["list", input]); return { requests: [] } },
      },
    })
    expect(await tend.requests.open({ to: "workers", kind: "delegate", input: { goal: "g" } })).toEqual({ id: "r-1" })
    await tend.requests.settle({ id: "r-0", result: { slot: "a" } })
    await tend.requests.forget({ id: "r-0" })
    expect(await tend.requests.list()).toEqual({ requests: [] })
    expect(reached).toEqual([
      ["open", { to: "workers", kind: "delegate", input: { goal: "g" } }],
      ["settle", { id: "r-0", result: { slot: "a" } }],
      ["forget", { id: "r-0" }],
      ["list", undefined],
    ])
    revoked = true
    await expect(tend.requests.open({ to: "workers", kind: "delegate", input: {} })).rejects.toThrow(/retired activation/)
    await expect(tend.requests.settle({ id: "r-0", refusal: "No." })).rejects.toThrow(/retired activation/)
    await expect(tend.requests.forget({ id: "r-0" })).rejects.toThrow(/retired activation/)
    await expect(tend.requests.list()).rejects.toThrow(/retired activation/)
    expect(reached).toHaveLength(4)
    await writer.close()
  })
})

test("the station model read forwards its exact target through a live scoped handle", async () => {
  const writer = await openSeededWriter()
  const seen: unknown[] = []
  let revoked = false
  const tend = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer, revoked: () => revoked,
    sessionVerbs: { ...sessionVerbsRefusing(), models: async input => {
      seen.push(input)
      return { status: "ok", sourceProgram: input.program, commands: { commands: [] }, models: { models: [] }, thinkingLevels: { levels: [] }, stats: null }
    } },
  })
  const input = { stationId: "pr-babysitters", program: "codex" }
  expect(await tend.stations.models(input)).toMatchObject({ status: "ok", sourceProgram: "codex" })
  expect(seen).toEqual([input])
  revoked = true
  await expect(tend.stations.models(input)).rejects.toThrow(/retired/)
  expect(seen).toHaveLength(1)
  await writer.close()
})

 test("identical region draws do not rewrite the durable snapshot", async () => {
  const writer = await openSeededWriter()
  try {
    const tend = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer })
    await tend.draw({ first: [1, null], second: { ok: true } })
    const committed = writer.current()
    await Promise.all(Array.from({ length: 12 }, () => tend.draw({ second: { ok: true }, first: [1, null] })))
    expect(writer.current()).toBe(committed)
    await tend.draw({ first: [2, null], second: { ok: true } })
    expect(writer.current().revision).toBe(committed.revision + 1)
  } finally { await writer.close() }
})


test("a drawing-only handle refuses managed work without starting an unowned resource", async () => {
  const writer = await openSeededWriter()
  try {
    const handle = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer })
    let started = false
    await expect(handle.manage(() => { started = true; throw new Error("must not start") })).rejects.toThrow("no activation owner")
    expect(started).toBe(false)
    await expect(handle.draw({ title: "still a drawing" })).resolves.toBeUndefined()
  } finally { await writer.close() }
})


test("stations.load hands admitted work to its daemon owner while retired handles cannot start another", async () => {
  const writer = await openSeededWriter(), release = Promise.withResolvers<import("../../../../packages/tend/src/index").StationLoadReceipt>()
  let retired = false, calls = 0
  const tend = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer, revoked: () => retired,
    loadStation: async (_input, lease) => { lease.assertLive(); calls++; return release.promise } })
  const input = { requestId: "one", source: { machine: "local", directory: "/tmp/source" }, destinationName: "new", operation: { kind: "create" as const } }
  const receipt = { requestId: "one", stationId: "new", sourceDigest: "a".repeat(64), destinationName: "new", activation: { machine: "local", fingerprint: "version", revision: 1 }, viewStatus: "absent" as const }
  try {
    const loading = tend.stations.load(input)
    retired = true; release.resolve(receipt)
    expect(await loading).toEqual(receipt)
    await expect(tend.stations.load(input)).rejects.toThrow("retired")
    expect(calls).toBe(1)
  } finally { release.resolve(receipt); await writer.close() }
})

test("only trusted station code can mint or revoke a session grant through its live handle", async () => {
  const writer = await openSeededWriter()
  const minted: unknown[] = []
  const revoked: unknown[] = []
  const verbs = { ...sessionVerbsRefusing(), mintGrant: async (input: unknown) => { minted.push(input); return { id: "grant-one" } }, revokeGrant: async (input: unknown) => { revoked.push(input) } }
  const input = { sessionId: "double-one", for: "user" as const, resources: ["worker-one"], operations: ["sessions.prompt"], epoch: "afk-one" }
  let retired = false
  const trusted = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer, sessionVerbs: verbs, revoked: () => retired })
  const agentAction = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer, sessionVerbs: verbs, actor: { kind: "session", id: "double-one", machine: "local" } })
  const owned = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer, sessionVerbs: verbs, owned: true })
  try {
    expect(await trusted.grants.mint(input)).toEqual({ id: "grant-one" })
    await trusted.grants.revoke({ id: "grant-one" })
    expect(minted).toEqual([input])
    expect(revoked).toEqual([{ id: "grant-one" }])
    await expect(agentAction.grants.mint(input)).rejects.toThrow("Only trusted station code")
    await expect(owned.grants.revoke({ id: "grant-one" })).rejects.toThrow("Only trusted station code")
    retired = true
    await expect(trusted.grants.mint(input)).rejects.toThrow("retired")
    expect(minted).toHaveLength(1)
  } finally { await writer.close() }
})

test("stations.host and stations.release reach their daemon owner with the handle's lease, and a handle given neither refuses speakably", async () => {
  const writer = await openSeededWriter()
  const input = { directory: "/tmp/tree", owner: { session: "s-1", stationId: "pr-babysitters" }, expectedStationId: "wf-review" }
  const receipt = { stationId: "wf-review", fingerprint: "version", revision: 2 }
  let retired = false
  const seen: unknown[] = []
  const released: unknown[] = []
  const hosting = makeTendHandle({ running: STATION_CLOSURE, stationId: "pr-babysitters", writer, revoked: () => retired,
    hostStation: async (given, lease) => { lease.assertLive(); seen.push(given); return receipt },
    releaseStation: async (given, lease) => { lease.assertLive(); released.push(given) } })
  const bare = makeTendHandle({ running: STATION_CLOSURE, stationId: "wf-review", writer })
  const owned = makeTendHandle({ running: STATION_CLOSURE, stationId: "wf-review", writer, owned: true,
    hostStation: async () => receipt, releaseStation: async () => {}, loadStation: async () => { throw new Error("never") }, readStationSource: async () => { throw new Error("never") } })
  try {
    expect(await hosting.stations.host(input)).toEqual(receipt)
    expect(seen).toEqual([input])
    await hosting.stations.release({ stationId: "wf-review" })
    expect(released).toEqual([{ stationId: "wf-review" }])
    retired = true
    await expect(hosting.stations.host(input)).rejects.toThrow("retired")
    await expect(hosting.stations.release({ stationId: "wf-review" })).rejects.toThrow("retired")
    await expect(bare.stations.host(input)).rejects.toThrow("Station hosting is unavailable on this daemon.")
    await expect(bare.stations.release({ stationId: "wf-review" })).rejects.toThrow("Station release is unavailable on this daemon.")
    await expect(bare.stations.actions()).rejects.toThrow("Station action listing is unavailable on this daemon.")
    for (const verb of [owned.stations.host(input), owned.stations.release({ stationId: "wf-review" }), owned.stations.load({} as never), owned.stations.source({} as never), owned.stations.models({} as never), owned.stations.history({} as never), owned.stations.actions()]) {
      await expect(verb).rejects.toThrow("A session-owned station has no stations.* verbs; its owner hosts, loads and releases for it.")
    }
  } finally { await writer.close() }
})

test("tend.credentials reaches the station's own store while live; a bare, retired or session-owned handle refuses", async () => {
  const writer = await openSeededWriter()
  const written: Array<[string, string]> = []
  let retired = false
  const credentials = {
    read: async (name: string) => `value of ${name}`,
    write: async (name: string, value: string) => { written.push([name, value]) },
  }
  const station = makeTendHandle({ running: STATION_CLOSURE, stationId: "day", writer, revoked: () => retired, credentials })
  const bare = makeTendHandle({ running: STATION_CLOSURE, stationId: "day", writer })
  const owned = makeTendHandle({ running: STATION_CLOSURE, stationId: "wf-review", writer, owned: true, credentials })
  try {
    expect(await station.credentials.read("TOKEN")).toBe("value of TOKEN")
    await station.credentials.write("TOKEN", "rotated")
    expect(written).toEqual([["TOKEN", "rotated"]])
    retired = true
    await expect(station.credentials.read("TOKEN")).rejects.toThrow("retired")
    await expect(station.credentials.write("TOKEN", "late")).rejects.toThrow("retired")
    expect(written).toEqual([["TOKEN", "rotated"]])
    await expect(bare.credentials.read("TOKEN")).rejects.toThrow("Credentials are unavailable on this daemon.")
    await expect(bare.credentials.write("TOKEN", "x")).rejects.toThrow("Credentials are unavailable on this daemon.")
    for (const call of [owned.credentials.read("TOKEN"), owned.credentials.write("TOKEN", "x")]) {
      await expect(call).rejects.toThrow("A session-owned station holds no credentials; its owner reads them.")
    }
  } finally { await writer.close() }
})

let runtime: ReturnType<typeof createDaemonRuntime>
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())

removeTemporaryDirectoriesAfterAll(async () => {
  await Promise.all(createdTemporaryDirectories.splice(0).map((directory) => removeTemporaryDirectory(directory, { recursive: true, force: true })))
})
