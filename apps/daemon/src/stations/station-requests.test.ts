import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import { testIds } from "../test-support/ids"
const TEST_IDS = testIds(0)
import { afterEach as afterRuntime, beforeEach as beforeRuntime, describe, expect, test } from "bun:test"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { createSessionHost } from "../sessions/session-host"
import type { StationRecord, RequestRecord, SessionRecord, StateDocument } from "../state/state-document"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import type { Caller } from "../transport/caller"
import { startTestHosting } from "../test-support/test-daemon"
import { stateDocumentOf, withStationAdded } from "../test-support/documents"
import { tendiesOfRole, withoutTendy } from "../state/tendies"
import {
  createStationRequests,
  pendingRequestsFor,
  REQUEST_AGENT_SCOPE_MESSAGE,
  REQUEST_MAX_PENDING_PER_RECEIVER,
  REQUEST_MAX_PENDING_PER_SENDER_TO_RECEIVER,
  REQUEST_MAX_STANDING_PER_SENDER,
  REQUEST_PROGRESS_BY_RECEIVER_MESSAGE,
  REQUEST_SETTLED_BY_RECEIVER_MESSAGE,
  requestReceiverGoneRefusal,
  requestsAskedBy,
  requestUnroutableMessage,
  REQUESTS_SHUTDOWN_MESSAGE,
  type StationRequests,
} from "./station-requests"
import { CARRY_CONFLICT_INPUT_MESSAGE } from "../../../../packages/tend/src/request-rules"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import type { Clock } from "../runtime/timers"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

let runtime: DaemonRuntime
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())


const BACKLOG: Caller = { kind: "station", stationId: "backlog" }
const WORKERS: Caller = { kind: "station", stationId: "workers" }
const USER: Caller = { kind: "user" }

const bareStation = (id: string): Omit<StationRecord, "sessions"> => ({
  id,
  title: id,
  updatedRevision: 0,
  draw: null,
  view: null,
  conditions: [],
})

const session = (id: string): SessionRecord => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName: id,
  alive: true,
  machine: "local",
  terminal: "fake",
  terminalSessionId: null,
  token: `tok-${id}`,
  launch: { executable: "pi" },
  card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
})

const steppingClock = () => {
  let minute = 0
  return { now: () => Date.UTC(2026, 8, 23, 10, minute++) }
}

type World = { writer: StateWriter; requests: StationRequests; close(): Promise<void> }

const openWorld = async (clock: Pick<Clock, "now"> = steppingClock()): Promise<World> => {
  const directory = await temporary.create("tend-requests-")
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  await writer.write((document) => stateDocumentOf({
    ...document,
    stations: [
      { ...bareStation("backlog"), sessions: [session("sess-planner")] },
      { ...bareStation("workers"), sessions: [session("sess-worker")] },
    ],
  }))
  const scope = runtime.scope("services")
  const requests = createStationRequests({mintId: () => `req_${TEST_IDS()}`,  scope, writer, clock })
  return { writer, requests, close: () => scope.close() }
}

const recordsOf = (world: World): readonly RequestRecord[] => world.writer.current().requests

const withoutStation = (document: StateDocument, id: string): StateDocument => ({
  ...tendiesOfRole(document, id).reduce((remaining, session) => withoutTendy(remaining, session.id), document),
  stations: document.stations.filter((station) => station.id !== id),
})

const settledWrites = async (writer: StateWriter): Promise<void> => {
  await writer.write((document) => document)
}

describe("a carry-conflict request", () => {
  const carried = "a".repeat(64)
  const onMachine = "b".repeat(64)

  test("is admitted with the slot and each file's path and both digests", async () => {
    const world = await openWorld()
    const input = { slot: "setup", files: [{ path: "pi/lessons.md", carried, onMachine }, { path: "skills/gone.md", carried: null, onMachine }] }
    const { id } = await world.requests.open({ to: "workers", kind: "carry-conflict", input }, BACKLOG)
    expect(pendingRequestsFor(world.writer.current(), "workers")).toMatchObject([{ id, kind: "carry-conflict", input }])
  })

  test.each([
    ["no files", { slot: "setup", files: [] }],
    ["a missing digest key", { slot: "setup", files: [{ path: "a.md", carried }] }],
    ["a digest that is not sha256", { slot: "setup", files: [{ path: "a.md", carried: "nope", onMachine }] }],
    ["an extra key", { slot: "setup", files: [{ path: "a.md", carried, onMachine }], note: "x" }],
    ["equal sides", { slot: "setup", files: [{ path: "a.md", carried, onMachine: carried }] }],
  ])("is refused with %s", async (_, input) => {
    const world = await openWorld()
    await expect(world.requests.open({ to: "workers", kind: "carry-conflict", input }, BACKLOG)).rejects.toThrow(CARRY_CONFLICT_INPUT_MESSAGE)
    expect(recordsOf(world)).toEqual([])
  })
})

describe("opening a request", () => {
  test("the receiver's props hold it with its sender stamped from the caller, never from input", async () => {
    const world = await openWorld()
    const { id } = await world.requests.open(
      { to: "workers", kind: "delegate", input: { goal: "Ship it", from: { kind: "user" } } },
      BACKLOG,
    )
    expect(id).toMatch(/^req_[0-9a-f-]{36}$/)
    const document = world.writer.current()
    expect(pendingRequestsFor(document, "workers")).toEqual([{
      id,
      from: { kind: "station", stationId: "backlog" },
      to: "workers",
      kind: "delegate",
      input: { goal: "Ship it", from: { kind: "user" } },
      openedAt: "2026-09-23T10:00:00.000Z",
      outcome: { state: "pending" },
    }])
    expect(requestsAskedBy(document, "backlog").map((request) => request.id)).toEqual([id])
    expect(pendingRequestsFor(document, "backlog")).toEqual([])
    expect(requestsAskedBy(document, "workers")).toEqual([])
  })

  test("an agent is stamped as its session, and the user and a paired phone as the person", async () => {
    const world = await openWorld()
    await world.requests.open({ to: "workers", kind: "ask", input: 1, id: "by-agent" }, { kind: "agent", sessionId: "sess-planner" })
    await world.requests.open({ to: "workers", kind: "ask", input: 2, id: "by-user" }, USER)
    await world.requests.open({ to: "workers", kind: "ask", input: 3, id: "by-phone" }, { kind: "device", deviceId: "d1", name: "Phone" })
    expect(recordsOf(world).map((request) => [request.id, request.from])).toEqual([
      ["by-agent", { kind: "agent", sessionId: "sess-planner" }],
      ["by-user", { kind: "user" }],
      ["by-phone", { kind: "user" }],
    ])
  })

  test("two concurrent opens from one sender stand in commit order, whatever their clocks say", async () => {
    let minute = 59
    const world = await openWorld({ now: () => Date.UTC(2026, 8, 23, 10, minute--) })
    const first = world.requests.open({ to: "workers", kind: "delegate", input: { n: 1 }, id: "first" }, BACKLOG)
    const second = world.requests.open({ to: "workers", kind: "delegate", input: { n: 2 }, id: "second" }, BACKLOG)
    await Promise.all([first, second])
    const pending = pendingRequestsFor(world.writer.current(), "workers")
    expect(pending.map((request) => request.id)).toEqual(["first", "second"])
    expect(pending[0]!.openedAt > pending[1]!.openedAt).toBe(true)
    const [a, b] = recordsOf(world)
    expect(a!.openedRevision).toBeLessThan(b!.openedRevision)
  })

  test("a request reaches only a station this daemon holds", async () => {
    const world = await openWorld()
    const before = world.writer.current().revision
    await expect(world.requests.open({ to: "elsewhere", kind: "delegate", input: {} }, BACKLOG))
      .rejects.toThrow(requestUnroutableMessage("elsewhere"))
    expect(requestUnroutableMessage("elsewhere")).toBe(
      "No station elsewhere on this daemon; a request reaches only stations this daemon holds.",
    )
    expect(world.writer.current().revision).toBe(before)
  })

  test("the kind is a label and the input is JSON: both are checked and neither is read", async () => {
    const world = await openWorld()
    await expect(world.requests.open({ to: "workers", kind: "Delegate", input: {} }, BACKLOG)).rejects.toThrow(/kind/)
    await expect(world.requests.open({ to: "workers", kind: "delegate" }, BACKLOG)).rejects.toThrow(/input/)
    await expect(world.requests.open({ to: "workers", kind: "delegate", input: { run: () => 1 } }, BACKLOG))
      .rejects.toThrow(/input\.run is a function, which JSON cannot carry/)
    await expect(world.requests.open({ to: "workers", kind: "delegate", input: {}, id: "has space" }, BACKLOG)).rejects.toThrow(/id/)
    expect(recordsOf(world)).toEqual([])
  })
})

describe("the caller's key", () => {
  test("the same sender reopening the same id, receiver, kind and input gets back the request that stands", async () => {
    const world = await openWorld()
    await world.requests.open({ to: "workers", kind: "delegate", input: { n: 1, goal: "a" }, id: "delegate-7" }, BACKLOG)
    const revision = world.writer.current().revision
    expect(await world.requests.open({ to: "workers", kind: "delegate", input: { goal: "a", n: 1 }, id: "delegate-7" }, BACKLOG))
      .toEqual({ id: "delegate-7" })
    expect(world.writer.current().revision).toBe(revision)
  })

  test("the same key with another input is refused, so a caller never takes a request it did not open for its own", async () => {
    const world = await openWorld()
    await world.requests.open({ to: "workers", kind: "delegate", input: { session: "s-fix" }, id: "babysit-42" }, BACKLOG)
    const revision = world.writer.current().revision
    await expect(world.requests.open({ to: "workers", kind: "delegate", input: { session: "s-other" }, id: "babysit-42" }, BACKLOG))
      .rejects.toThrow('Request "babysit-42" already stands with another input; forget it once it is answered, or open another id.')
    expect(world.writer.current().revision).toBe(revision)
    expect(recordsOf(world).map((request) => request.input)).toEqual([{ session: "s-fix" }])
  })

  test("another kind or another receiver under the same id is refused, naming what stands", async () => {
    const world = await openWorld()
    await world.requests.open({ to: "workers", kind: "delegate", input: {}, id: "delegate-7" }, BACKLOG)
    await expect(world.requests.open({ to: "workers", kind: "babysit", input: {}, id: "delegate-7" }, BACKLOG))
      .rejects.toThrow('Request "delegate-7" is a delegate request to workers, not a babysit request to workers.')
    await expect(world.requests.open({ to: "backlog", kind: "delegate", input: {}, id: "delegate-7" }, BACKLOG))
      .rejects.toThrow('Request "delegate-7" is a delegate request to workers, not a delegate request to backlog.')
  })

  test("another sender's id is refused, and the request it names is left alone", async () => {
    const world = await openWorld()
    await world.requests.open({ to: "workers", kind: "delegate", input: { mine: true }, id: "delegate-7" }, BACKLOG)
    await expect(world.requests.open({ to: "workers", kind: "delegate", input: {}, id: "delegate-7" }, USER))
      .rejects.toThrow('The request id "delegate-7" is already taken by another sender; choose another id.')
    expect(recordsOf(world).map((request) => [request.from, request.input])).toEqual([
      [{ kind: "station", stationId: "backlog" }, { mine: true }],
    ])
  })

  test("a forgotten id is free again", async () => {
    const world = await openWorld()
    await world.requests.open({ to: "workers", kind: "delegate", input: {}, id: "again" }, BACKLOG)
    await world.requests.settle({ id: "again", result: { slot: "a" } }, WORKERS)
    await world.requests.forget({ id: "again" }, BACKLOG)
    await world.requests.open({ to: "workers", kind: "babysit", input: {}, id: "again" }, BACKLOG)
    expect(pendingRequestsFor(world.writer.current(), "workers").map((request) => [request.id, request.kind]))
      .toEqual([["again", "babysit"]])
  })
})

describe("settling a request", () => {
  test("the receiver answers once; the sender reads the outcome and forgets it", async () => {
    const world = await openWorld()
    const { id } = await world.requests.open({ to: "workers", kind: "delegate", input: {} }, BACKLOG)
    await world.requests.settle({ id, result: { slot: "worker-3" } }, WORKERS)
    const document = world.writer.current()
    expect(pendingRequestsFor(document, "workers")).toEqual([])
    expect(requestsAskedBy(document, "backlog").map((request) => request.outcome)).toEqual([
      { state: "settled", result: { slot: "worker-3" }, at: "2026-09-23T10:01:00.000Z", by: { kind: "station", stationId: "workers" } },
    ])
    await expect(world.requests.settle({ id, refusal: "Too late." }, WORKERS))
      .rejects.toThrow(`Request "${id}" is already settled; a request is answered once.`)
    await world.requests.forget({ id }, BACKLOG)
    expect(requestsAskedBy(world.writer.current(), "backlog")).toEqual([])
  })

  test("a refusal is one line the sender reads in its own words", async () => {
    const world = await openWorld()
    const { id } = await world.requests.open({ to: "workers", kind: "delegate", input: {} }, BACKLOG)
    await expect(world.requests.settle({ id, refusal: "No\nroom." }, WORKERS)).rejects.toThrow(/one line/)
    await expect(world.requests.settle({ id }, WORKERS)).rejects.toThrow("exactly one of result or refusal")
    await expect(world.requests.settle({ id, result: 1, refusal: "No." }, WORKERS)).rejects.toThrow("exactly one of result or refusal")
    await world.requests.settle({ id, refusal: "No machine is free." }, WORKERS)
    expect(requestsAskedBy(world.writer.current(), "backlog")[0]!.outcome).toEqual({
      state: "refused",
      refusal: "No machine is free.",
      at: "2026-09-23T10:01:00.000Z",
      by: { kind: "station", stationId: "workers" },
    })
  })

  test("the receiver settles, and so does the person; not the sender, not a session of another station", async () => {
    const world = await openWorld()
    const { id } = await world.requests.open({ to: "workers", kind: "delegate", input: {} }, BACKLOG)
    const refusal = `${REQUEST_SETTLED_BY_RECEIVER_MESSAGE} Request "${id}" is addressed to workers.`
    await expect(world.requests.settle({ id, result: 1 }, BACKLOG)).rejects.toThrow(refusal)
    await expect(world.requests.settle({ id, result: 1 }, { kind: "agent", sessionId: "sess-planner" })).rejects.toThrow(refusal)
    expect(pendingRequestsFor(world.writer.current(), "workers").map((request) => request.id)).toEqual([id])
    await world.requests.settle({ id, result: { slot: "x" } }, { kind: "agent", sessionId: "sess-worker" })
    expect(requestsAskedBy(world.writer.current(), "backlog")[0]!.outcome).toMatchObject({
      state: "settled",
      result: { slot: "x" },
      by: { kind: "agent", sessionId: "sess-worker" },
    })
    const stuck = await world.requests.open({ to: "workers", kind: "unknown", input: {} }, BACKLOG)
    await world.requests.settle({ id: stuck.id, refusal: "Nobody here reads unknown." }, USER)
    await world.requests.open({ to: "workers", kind: "unknown", input: {}, id: "by-phone" }, BACKLOG)
    await world.requests.settle({ id: "by-phone", result: null }, { kind: "device", deviceId: "d1", name: "Phone" })
    expect(requestsAskedBy(world.writer.current(), "backlog").slice(1).map((request) => request.outcome)).toEqual([
      { state: "refused", refusal: "Nobody here reads unknown.", at: expect.any(String), by: { kind: "user" } },
      { state: "settled", result: null, at: expect.any(String), by: { kind: "user" } },
    ])
  })

  test("a request that stands nowhere cannot be settled", async () => {
    const world = await openWorld()
    await expect(world.requests.settle({ id: "ghost", result: 1 }, WORKERS)).rejects.toThrow('No request "ghost" stands on this daemon.')
  })
})

describe("a pending request's progress", () => {
  test("the receiver's note reaches the sender on the pending outcome, replaced by the next and cleared by null", async () => {
    const world = await openWorld()
    const { id } = await world.requests.open({ to: "workers", kind: "delegate", input: {} }, BACKLOG)
    await world.requests.progress({ id, note: "waiting for disk" }, WORKERS)
    expect(requestsAskedBy(world.writer.current(), "backlog")[0]!.outcome).toEqual({ state: "pending", progress: "waiting for disk" })
    await world.requests.progress({ id, note: "starting its database" }, { kind: "agent", sessionId: "sess-worker" })
    expect(pendingRequestsFor(world.writer.current(), "workers")[0]!.outcome).toEqual({ state: "pending", progress: "starting its database" })
    await world.requests.progress({ id, note: null }, WORKERS)
    expect(requestsAskedBy(world.writer.current(), "backlog")[0]!.outcome).toEqual({ state: "pending" })
  })

  test("a changed note moves the receiver's and the sender's stations, and the same note moves nothing", async () => {
    const world = await openWorld()
    const { id } = await world.requests.open({ to: "workers", kind: "delegate", input: {} }, { kind: "agent", sessionId: "sess-planner" })
    const revisionsOf = () => world.writer.current().stations.map((station) => [station.id, station.updatedRevision])
    const opened = revisionsOf()
    await world.requests.progress({ id, note: "waiting for disk" }, WORKERS)
    const noted = world.writer.current().revision
    expect(revisionsOf()).toEqual([["backlog", noted], ["workers", noted]])
    expect(opened).not.toEqual(revisionsOf())
    await world.requests.progress({ id, note: "waiting for disk" }, WORKERS)
    expect(world.writer.current().revision).toBe(noted)
  })

  test("only the receiver or a session it holds writes a note, one line, and only while the request is pending", async () => {
    const world = await openWorld()
    const { id } = await world.requests.open({ to: "workers", kind: "delegate", input: {} }, BACKLOG)
    const refusal = `${REQUEST_PROGRESS_BY_RECEIVER_MESSAGE} Request "${id}" is addressed to workers.`
    await expect(world.requests.progress({ id, note: "mine" }, BACKLOG)).rejects.toThrow(refusal)
    await expect(world.requests.progress({ id, note: "mine" }, { kind: "agent", sessionId: "sess-planner" })).rejects.toThrow(refusal)
    await expect(world.requests.progress({ id, note: "mine" }, USER)).rejects.toThrow(refusal)
    await expect(world.requests.progress({ id, note: "two\nlines" }, WORKERS)).rejects.toThrow(/one non-empty line/)
    await expect(world.requests.progress({ id, note: "   " }, WORKERS)).rejects.toThrow(/one non-empty line/)
    await expect(world.requests.progress({ id }, WORKERS)).rejects.toThrow()
    await world.requests.settle({ id, result: 1 }, WORKERS)
    await expect(world.requests.progress({ id, note: "late" }, WORKERS)).rejects.toThrow(`Request "${id}" is already settled; progress belongs to pending requests.`)
    await expect(world.requests.progress({ id: "ghost", note: "x" }, WORKERS)).rejects.toThrow('No request "ghost" stands on this daemon.')
  })

  test("an over-long note is refused naming the station or session that wrote it, and keeps its input-shape code", async () => {
    const world = await openWorld()
    const { id } = await world.requests.open({ to: "workers", kind: "delegate", input: {} }, BACKLOG)
    const long = "x".repeat(1294)
    const fromStation = world.requests.progress({ id, note: long }, WORKERS)
    await expect(fromStation).rejects.toThrow('From station "workers": requests.progress.note is 1294 characters; it keeps at most 1000.')
    await expect(fromStation).rejects.toMatchObject({ code: "input-shape" })
    await expect(world.requests.progress({ id, note: long }, { kind: "agent", sessionId: "sess-worker" })).rejects.toThrow('From session "sess-worker": requests.progress.note is 1294 characters')
    expect(pendingRequestsFor(world.writer.current(), "workers")[0]!.outcome).toEqual({ state: "pending" })
  })
})

describe("forgetting a request", () => {
  test("its sender forgets it once it is answered; forgetting nothing is fine", async () => {
    const world = await openWorld()
    const { id } = await world.requests.open({ to: "workers", kind: "delegate", input: {} }, BACKLOG)
    await expect(world.requests.forget({ id }, BACKLOG)).rejects.toThrow(`Request "${id}" is still pending; forget it once it is settled or refused.`)
    await world.requests.settle({ id, result: 1 }, WORKERS)
    await expect(world.requests.forget({ id }, WORKERS)).rejects.toThrow(`Request "${id}" was opened by another sender; only its sender or the person forgets it.`)
    await world.requests.forget({ id }, BACKLOG)
    const revision = world.writer.current().revision
    await world.requests.forget({ id }, BACKLOG)
    await world.requests.forget({ id: "never-opened" }, BACKLOG)
    expect(world.writer.current().revision).toBe(revision)
  })

  test("the person forgets any request, pending or answered, whoever opened it", async () => {
    const world = await openWorld()
    await world.requests.open({ to: "workers", kind: "flood", input: {}, id: "pending" }, { kind: "agent", sessionId: "sess-planner" })
    await world.requests.open({ to: "workers", kind: "delegate", input: {}, id: "answered" }, BACKLOG)
    await world.requests.settle({ id: "answered", result: 1 }, WORKERS)
    await world.requests.forget({ id: "pending" }, USER)
    await world.requests.forget({ id: "answered" }, { kind: "device", deviceId: "d1", name: "Phone" })
    expect(recordsOf(world)).toEqual([])
  })
})

describe("stations coming and going", () => {
  test("a receiver leaving the document refuses what waits for it, in its name, and the sender reads that", async () => {
    const world = await openWorld()
    const { id } = await world.requests.open({ to: "workers", kind: "delegate", input: {} }, BACKLOG)
    await world.writer.write((document) => withoutStation(document, "workers"))
    await settledWrites(world.writer)
    expect(requestsAskedBy(world.writer.current(), "backlog")).toEqual([
      expect.objectContaining({
        id,
        outcome: { state: "refused", refusal: requestReceiverGoneRefusal("workers"), at: "2026-09-23T10:01:00.000Z" },
      }),
    ])
    expect(requestReceiverGoneRefusal("workers")).toBe("Station workers is no longer on this daemon.")
  })

  test("a receiver that is only failing keeps its record, so what waits for it stays pending", async () => {
    const world = await openWorld()
    const { id } = await world.requests.open({ to: "workers", kind: "delegate", input: {} }, BACKLOG)
    await world.writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) =>
        station.id === "workers"
          ? { ...station, view: null, conditions: [{ kind: "reload-failing", detail: "The build failed." }] }
          : station),
    }))
    await settledWrites(world.writer)
    expect(pendingRequestsFor(world.writer.current(), "workers").map((request) => request.id)).toEqual([id])
  })

  test("a request from a sender that has gone is kept while pending and dropped once it is answered", async () => {
    const world = await openWorld()
    const { id } = await world.requests.open({ to: "workers", kind: "delegate", input: {} }, BACKLOG)
    await world.writer.write((document) => withoutStation(document, "backlog"))
    await settledWrites(world.writer)
    expect(pendingRequestsFor(world.writer.current(), "workers").map((request) => request.id)).toEqual([id])
    await world.requests.settle({ id, result: { slot: "a" } }, WORKERS)
    expect(recordsOf(world)).toEqual([])
  })

  test("a session that has gone takes its requests with it, pending ones included, so what it asked never holds a receiver's room", async () => {
    const world = await openWorld()
    await world.requests.open({ to: "workers", kind: "flood", input: {}, id: "from-planner" }, { kind: "agent", sessionId: "sess-planner" })
    await world.requests.open({ to: "workers", kind: "delegate", input: {}, id: "from-backlog" }, BACKLOG)
    await world.writer.write((document) => ({
      ...withoutTendy(document, "sess-planner"),
      archived: [{ stationId: "backlog", session: session("sess-planner") }],
    }))
    await settledWrites(world.writer)
    expect(recordsOf(world).map((request) => request.id)).toEqual(["from-planner", "from-backlog"])
    await world.writer.write((document) => ({ ...document, archived: [] }))
    await settledWrites(world.writer)
    expect(recordsOf(world).map((request) => request.id)).toEqual(["from-backlog"])
  })

  test("a daemon that stopped between a departure and its sweep finishes the sweep as it starts", async () => {
    const directory = await temporary.create("tend-requests-boot-")
    const first = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await first.write((document) => stateDocumentOf({ ...document, stations: [{ ...bareStation("backlog"), sessions: [] }] }))
    const scope = runtime.scope("services")
    const requests = createStationRequests({mintId: () => `req_${TEST_IDS()}`,  scope, writer: first, clock: steppingClock() })
    await first.write((document) => withStationAdded(document, { ...bareStation("workers"), sessions: [] }))
    await requests.open({ to: "workers", kind: "delegate", input: {}, id: "left-behind" }, BACKLOG)
    await scope.close()
    await first.write((document) => ({ ...document, stations: document.stations.filter((station) => station.id !== "workers") }))
    expect(pendingRequestsFor(first.current(), "workers").map((request) => request.id)).toEqual(["left-behind"])
    await first.close()

    const second = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    createStationRequests({mintId: () => `req_${TEST_IDS()}`,  scope: runtime.scope("services"), writer: second, clock: steppingClock() })
    await settledWrites(second)
    expect(requestsAskedBy(second.current(), "backlog").map((request) => request.outcome)).toEqual([
      { state: "refused", refusal: requestReceiverGoneRefusal("workers"), at: "2026-09-23T10:00:00.000Z" },
    ])
  })

  test("an answered request is dropped when its sender goes after the answer", async () => {
    const world = await openWorld()
    const { id } = await world.requests.open({ to: "workers", kind: "delegate", input: {} }, BACKLOG)
    await world.requests.settle({ id, result: 1 }, WORKERS)
    await world.writer.write((document) => withoutStation(document, "backlog"))
    await settledWrites(world.writer)
    expect(recordsOf(world)).toEqual([])
  })
})

describe("bounds refuse, and nothing is dropped to make room", () => {
  const seeded = (count: number, overrides: (index: number) => Partial<RequestRecord>): RequestRecord[] =>
    Array.from({ length: count }, (_, index) => ({
      id: `seed-${index}`,
      from: { kind: "user" },
      to: "workers",
      kind: "seed",
      input: null,
      openedAt: "2026-09-23T09:00:00.000Z",
      openedRevision: index + 2,
      outcome: { state: "pending" },
      ...overrides(index),
    }))

  test("an input or a result over 16 KiB is refused", async () => {
    const world = await openWorld()
    const large = "x".repeat(16 * 1024)
    await expect(world.requests.open({ to: "workers", kind: "delegate", input: large }, BACKLOG))
      .rejects.toThrow(/A request's input is at most 16 KiB; this one is 16386 bytes\./)
    const { id } = await world.requests.open({ to: "workers", kind: "delegate", input: "x".repeat(16 * 1024 - 2) }, BACKLOG)
    await expect(world.requests.settle({ id, result: large }, WORKERS))
      .rejects.toThrow(/A request's result is at most 16 KiB/)
    expect(pendingRequestsFor(world.writer.current(), "workers").map((request) => request.id)).toEqual([id])
  })

  test(`a receiver holds at most ${REQUEST_MAX_PENDING_PER_RECEIVER} waiting requests`, async () => {
    const world = await openWorld()
    await world.writer.write((document) => ({
      ...document,
      revision: document.revision + REQUEST_MAX_PENDING_PER_RECEIVER,
      requests: seeded(REQUEST_MAX_PENDING_PER_RECEIVER, () => ({})),
    }))
    await expect(world.requests.open({ to: "workers", kind: "delegate", input: {} }, BACKLOG))
      .rejects.toThrow(`Station workers already has ${REQUEST_MAX_PENDING_PER_RECEIVER} requests waiting; it must settle some before it takes more.`)
    await world.requests.settle({ id: "seed-0", result: null }, WORKERS)
    await world.requests.open({ to: "workers", kind: "delegate", input: {}, id: "fits" }, BACKLOG)
    expect(recordsOf(world)).toHaveLength(REQUEST_MAX_PENDING_PER_RECEIVER + 1)
  })

  test(`one sender holds at most ${REQUEST_MAX_PENDING_PER_SENDER_TO_RECEIVER} of the requests waiting for one station, so it never fills the room for the others`, async () => {
    const world = await openWorld()
    const planner: Caller = { kind: "agent", sessionId: "sess-planner" }
    for (let index = 0; index < REQUEST_MAX_PENDING_PER_SENDER_TO_RECEIVER; index += 1) {
      await world.requests.open({ to: "workers", kind: "flood", input: index }, planner)
    }
    await expect(world.requests.open({ to: "workers", kind: "flood", input: "one more" }, planner))
      .rejects.toThrow(`The sender (session sess-planner) already has ${REQUEST_MAX_PENDING_PER_SENDER_TO_RECEIVER} requests waiting for workers; wait for answers before asking it more.`)
    await world.requests.open({ to: "workers", kind: "delegate", input: {}, id: "backlog-fits" }, BACKLOG)
    await world.requests.open({ to: "backlog", kind: "flood", input: {}, id: "elsewhere" }, planner)
    expect(pendingRequestsFor(world.writer.current(), "workers")).toHaveLength(REQUEST_MAX_PENDING_PER_SENDER_TO_RECEIVER + 1)
  })

  test(`a sender holds at most ${REQUEST_MAX_STANDING_PER_SENDER} requests it has not forgotten`, async () => {
    const world = await openWorld()
    await world.writer.write((document) => ({
      ...document,
      revision: document.revision + REQUEST_MAX_STANDING_PER_SENDER,
      requests: seeded(REQUEST_MAX_STANDING_PER_SENDER, () => ({
        from: { kind: "station", stationId: "backlog" },
        to: "backlog",
        outcome: { state: "settled", result: null, at: "2026-09-23T09:30:00.000Z" },
      })),
    }))
    await expect(world.requests.open({ to: "workers", kind: "delegate", input: {} }, BACKLOG))
      .rejects.toThrow(`The sender (station backlog) already holds ${REQUEST_MAX_STANDING_PER_SENDER} requests it has not forgotten; forget the answered ones before opening more.`)
    await world.requests.forget({ id: "seed-0" }, BACKLOG)
    await world.requests.open({ to: "workers", kind: "delegate", input: {}, id: "fits" }, BACKLOG)
    expect(recordsOf(world)).toHaveLength(REQUEST_MAX_STANDING_PER_SENDER)
  })

  test("once admission closes, every write is refused with the shutdown sentence", async () => {
    const world = await openWorld()
    const { id } = await world.requests.open({ to: "workers", kind: "delegate", input: {} }, BACKLOG)
    await world.close()
    const revision = world.writer.current().revision
    await expect(world.requests.open({ to: "workers", kind: "delegate", input: {} }, BACKLOG)).rejects.toThrow(REQUESTS_SHUTDOWN_MESSAGE)
    await expect(world.requests.settle({ id, result: 1 }, WORKERS)).rejects.toThrow(REQUESTS_SHUTDOWN_MESSAGE)
    await expect(world.requests.forget({ id }, BACKLOG)).rejects.toThrow(REQUESTS_SHUTDOWN_MESSAGE)
    expect(world.writer.current().revision).toBe(revision)
  })
})

describe("an activation's lease", () => {
  test("a write from an activation retired before its commit is refused at the commit", async () => {
    const world = await openWorld()
    const retired = () => { throw new Error("The station \"backlog\" was reloaded; this handle belongs to a retired activation.") }
    await expect(world.requests.open({ to: "workers", kind: "delegate", input: {} }, BACKLOG, { assertLive: retired }))
      .rejects.toThrow(/retired activation/)
    expect(recordsOf(world)).toEqual([])
  })
})

describe("reading requests", () => {
  test("the person reads every request whole, or one station's, or one by id", async () => {
    const world = await openWorld()
    await world.requests.open({ to: "workers", kind: "delegate", input: { goal: "a" }, id: "a" }, BACKLOG)
    await world.requests.open({ to: "backlog", kind: "triage", input: { goal: "b" }, id: "b" }, WORKERS)
    await world.requests.open({ to: "backlog", kind: "note", input: "c", id: "c" }, USER)
    const ids = async (input: unknown, caller: Caller) => (await world.requests.list(input, caller)).requests.map((request) => request.id)
    expect(await ids({}, USER)).toEqual(["a", "b", "c"])
    expect(await ids({ stationId: "workers" }, USER)).toEqual(["a", "b"])
    expect(await ids({ id: "c" }, USER)).toEqual(["c"])
    expect((await world.requests.list({ id: "b" }, USER)).requests[0]).toMatchObject({ input: { goal: "b" }, from: { kind: "station", stationId: "workers" } })
    expect(await ids({}, BACKLOG)).toEqual(["a", "b", "c"])
    expect(await ids({}, WORKERS)).toEqual(["a", "b"])
  })

  test("a session reads the requests of the station that holds it and the ones it opened, and no others", async () => {
    const world = await openWorld()
    await world.requests.open({ to: "workers", kind: "delegate", input: {}, id: "to-workers" }, BACKLOG)
    await world.requests.open({ to: "backlog", kind: "note", input: {}, id: "to-backlog" }, USER)
    await world.requests.open({ to: "backlog", kind: "note", input: {}, id: "mine" }, { kind: "agent", sessionId: "sess-worker" })
    const worker: Caller = { kind: "agent", sessionId: "sess-worker" }
    expect((await world.requests.list({}, worker)).requests.map((request) => request.id)).toEqual(["to-workers", "mine"])
    await expect(world.requests.list({ stationId: "backlog" }, worker)).rejects.toThrow(REQUEST_AGENT_SCOPE_MESSAGE)
    expect((await world.requests.list({ id: "to-backlog" }, worker)).requests).toEqual([])
  })
})


const TERMINAL = `
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}`

const ASKER = `
import { defineStation, local, type Terminal } from "tend"
${TERMINAL}
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "asker",
  title: "Asker",
  machine: local({ terminal }),
  actions: {
    ask: {
      description: "Ask the answerer for something.",
      input: { goal: "string" },
      async run(tend, input: { goal: string }) {
        return tend.requests.open({ to: "answerer", kind: "errand", input: { goal: input.goal }, id: "errand-1" })
      },
    },
    asked: {
      description: "What this station asked, as its props say.",
      input: {},
      run(_tend, _input, ctx) { return { asked: ctx.asked, waiting: ctx.requests } },
    },
    done: {
      description: "Forget the answered errand.",
      input: {},
      async run(tend) { await tend.requests.forget({ id: "errand-1" }); return {} },
    },
  },
})
`

const ANSWERER = `
import { defineStation, local, type Terminal } from "tend"
${TERMINAL}
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "answerer",
  title: "Answerer",
  machine: local({ terminal }),
  actions: {
    waiting: {
      description: "What waits for this station, as its props say.",
      input: {},
      run(_tend, _input, ctx) { return { waiting: ctx.requests } },
    },
    answer: {
      description: "Settle every waiting request with its goal done.",
      input: {},
      async run(tend, _input, ctx) {
        for (const request of ctx.requests) {
          const { goal } = request.input as { goal: string }
          await tend.requests.settle({ id: request.id, result: { done: goal } })
        }
        return { answered: ctx.requests.length }
      },
    },
  },
})
`

const writeStation = async (stationsRoot: string, name: string, source: string): Promise<void> => {
  await mkdir(join(stationsRoot, name), { recursive: true })
  await writeFile(join(stationsRoot, name, "tend.station.ts"), source)
}

const bootDaemon = async (root: string) => {
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: join(root, "state") })
  const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: join(root, "tend.sock") })
  const host = startTestHosting({
    runtime,
    stationsRoot: join(root, "stations"),
    stateDirectory: join(root, "state"),
    writer,
    pollIntervalMs: 0,
    sessions,
    rehomeSessions: (from, to) => sessions.moveAll(from, to),
  })
  sessions.wireHosting(host)
  await host.tick()
  return {
    writer,
    sessions,
    host,
    drain: async () => {
      await host.stop()
      await sessions.stop()
      await writer.close()
    },
  }
}

describe("a request between two hosted stations", () => {
  test("survives a daemon restart between the open and the settle", async () => {
    const root = await temporary.create("tend-requests-restart-")
    await writeStation(join(root, "stations"), "asker", ASKER)
    await writeStation(join(root, "stations"), "answerer", ANSWERER)

    const first = await bootDaemon(root)
    expect(await first.host.invokeAction("asker", "ask", { goal: "water the plants" })).toEqual({ id: "errand-1" })
    const waitingBefore = (await first.host.invokeAction("answerer", "waiting", {})) as { waiting: unknown[] }
    expect(waitingBefore.waiting).toEqual([{
      id: "errand-1",
      from: { kind: "station", stationId: "asker" },
      to: "answerer",
      kind: "errand",
      input: { goal: "water the plants" },
      openedAt: expect.any(String),
      outcome: { state: "pending" },
    }])
    await first.drain()

    const second = await bootDaemon(root)
    expect(await second.host.invokeAction("answerer", "waiting", {})).toEqual(waitingBefore)
    expect(await second.host.invokeAction("answerer", "answer", {})).toEqual({ answered: 1 })
    expect(await second.host.invokeAction("answerer", "waiting", {})).toEqual({ waiting: [] })
    const asked = (await second.host.invokeAction("asker", "asked", {})) as { asked: Array<{ outcome: unknown }>; waiting: unknown[] }
    expect(asked.waiting).toEqual([])
    expect(asked.asked.map((request) => request.outcome)).toEqual([
      { state: "settled", result: { done: "water the plants" }, at: expect.any(String), by: { kind: "station", stationId: "answerer" } },
    ])
    await second.host.invokeAction("asker", "done", {})
    expect(await second.host.invokeAction("asker", "asked", {})).toEqual({ asked: [], waiting: [] })
    await second.drain()
  })
})
