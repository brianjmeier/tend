import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { join } from "node:path"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import type { StationProps, Tend } from "../../../../packages/tend/src/index"
import { createConversationPager } from "../conversations/conversation-pages"
import { initialConversationState, withItems } from "../conversations/conversation-state"
import type { ConversationCustody } from "../sessions/session-host"
import { STATION_CLOSURE } from "../sessions/session-mail"
import { makeTendHandle } from "../sessions/tend-handle"
import { NOT_STAGGERED } from "../stations/first-passes"
import { loopPassDeadlineMs, startLoopHost } from "../stations/loop-host"
import type { ArchivedSessionRecord, RequestRecord, SessionRecord } from "../state/state-document"
import { stateDocumentOf, stationRecordOf } from "../test-support/documents"
import type { ProcedureCaller } from "../transport/daemon-server"
import { testIds } from "../test-support/ids"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import { hostedAgentToolInputs } from "../sessions/agent-tool-inputs"
import { GRANT_JOURNAL_BOUNDS, openGrantJournal } from "../sessions/grant-journal"
import { openSessionGrantStore } from "../sessions/grant-store"
import { createSessionFiles, launchedFolderOf, nodeSessionFilesIo } from "../sessions/session-files"
import { createSessionHost } from "../sessions/session-host"
import type { ActionTool } from "../stations/station-hosting"
import { openStateWriter } from "../state/state-writer"
import { buildProcedures } from "../transport/procedures"
import { temporaryDirectories } from "../test-support/temporary-directories"
import { createDaemonRuntime, type DaemonRuntime } from "./daemon-runtime"
import { NOT_SAMPLED } from "./cpu-sample"
import { HOLD_BUDGET_MS, watchMainThread, type MainThreadWatch } from "./main-thread-watch"
import { passStops } from "../stations/pass-handle"

const RUNS = 3
const FIXTURE_STATION = "station-0"
const STATIONS = 8
const SESSIONS_PER_STATION = 25
const ARCHIVED = 600
const REQUESTS = 300
const TRANSCRIPT_ROWS = 260

const temporary = temporaryDirectories()
let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(async () => { await runtime.dispose() })

const conversation = (id: string): SessionRecord => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName: id,
  alive: true,
  machine: "local",
  terminal: "fake",
  terminalSessionId: null,
  token: `tok-${id}`,
  launch: { executable: "sh" },
  card: { station: null, agent: null },
  asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
  run: {
    kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
    program: "pi",
    sessionFile: `/state/${id}.jsonl`,
    summary: { status: "idle", revision: 7, epoch: 1, pendingRequests: 0 },
    boards: { plan: { revision: 1, shapes: [] }, notes: { revision: 1, shapes: [] } },
  },
})

const stationOf = (index: number) => ({
  ...stationRecordOf(`station-${String(index)}`, { title: `Station ${String(index)}` }),
  sessions: Array.from({ length: SESSIONS_PER_STATION }, (_, at) => conversation(`sess-${String(index)}-${String(at)}`)),
})

const archivedOf = (index: number): ArchivedSessionRecord => ({
  stationId: `station-${String(index % STATIONS)}`,
  session: { ...conversation(`gone-${String(index)}`), alive: false },
})

const requestOf = (index: number): RequestRecord => ({
  id: `request-${String(index)}`,
  from: { kind: "station", stationId: `station-${String(index % STATIONS)}` },
  to: `station-${String((index + 1) % STATIONS)}`,
  kind: "delegate",
  input: { goal: `Goal ${String(index)}: ${"detail ".repeat(40)}` },
  openedAt: "2026-10-29T13:00:00.000Z",
  openedRevision: 0,
  outcome: { state: "pending" },
})

const transcriptState = () => {
  const rows = Array.from({ length: TRANSCRIPT_ROWS }, (_, n) => {
    const text = `${String(n)}: ${"x".repeat(21_000)}`
    return { item: { role: "user" as const, parts: [{ kind: "text" as const, text }], detail: { role: "user", content: text } }, cursor: `entry-${String(n)}` }
  })
  return { ...withItems(initialConversationState(1), rows), revision: 7 }
}

type Family = { readonly name: string; readonly run: () => Promise<unknown> }

const holdFor = (ms: number, now: () => number): void => {
  const until = now() + ms
  while (now() < until) {}
}

const overBudget = async (watch: MainThreadWatch, families: readonly Family[]): Promise<string[]> => {
  for (let run = 0; run < RUNS; run++) {
    for (const family of families) await family.run()
  }
  const tally = watch.overBudget()
  return families.flatMap((family) => {
    const holds = [...tally.get(family.name) ?? []]
    const runs = [...holds, ...Array<number>(RUNS - holds.length).fill(0)].sort((left, right) => left - right)
    const median = runs[Math.floor(RUNS / 2)]!
    return median > HOLD_BUDGET_MS ? [`${family.name} held the main thread ${String(Math.round(median))} ms`] : []
  })
}

const ACTIONS = ["delegate", "triage", "review", "hold", "landed", "ask"]

const actionsOf = (stationId: string): ActionTool[] => ACTIONS.map((action) => ({
  name: `actions.${stationId}.${action}`,
  description: `The ${stationId} station's ${action} action.`,
  input: { type: "object", additionalProperties: false, properties: { goal: { type: "string" } } },
}))

const openWorld = async () => {
  const directory = await temporary.create("tend-budget-")
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  await writer.write((document) => stateDocumentOf({
    ...document,
    stations: Array.from({ length: STATIONS }, (_, index) => stationOf(index)),
    archived: Array.from({ length: ARCHIVED }, (_, index) => archivedOf(index)),
    requests: Array.from({ length: REQUESTS }, (_, index) => requestOf(index)),
  }))
  const grantStore = await openSessionGrantStore({ id: testIds(0), path: join(directory, "session-grants.json") })
  const grantJournal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path: join(directory, "grant-calls.json") })
  const sessions = createSessionHost({
    launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: testIds(0), clock: testClock({ startsAt: 0 }),
    scope: runtime.scope("services"), writer, socketPath: join(directory, "tend.sock"), grantStore, grantJournal,
    conversationPager: createConversationPager({ incarnation: "budget-test" }),
  })
  const state = transcriptState()
  sessions.wireConversations({ transcript: () => state, deliverMail: async () => {}, markUnreachableActions: () => {} } as unknown as ConversationCustody)
  await sessions.verbsFor(FIXTURE_STATION).mintGrant!({
    sessionId: "sess-0-0", for: "session", resources: ["@action"], operations: ACTIONS.map((action) => `actions.${FIXTURE_STATION}.${action}`), epoch: "budget-test",
  })
  const agentToolInputs = hostedAgentToolInputs(sessions.toolSurfaceOf, () => "1")
  const procedures = buildProcedures({
    sessions,
    sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(sessions, directory) }),
    agentToolInputs,
    drawStation: async () => {},
    actionTools: (audience) => audience.kind === "agent" ? actionsOf(audience.stationId) : Array.from({ length: STATIONS }, (_, index) => actionsOf(`station-${String(index)}`)).flat(),
    releaseMachinePin: async () => {},
    restartStation: async () => {},
    sendStationHome: async () => {},
    reloadStation: async () => ({ fingerprint: "unused", revision: 0 }),
  })
  const user: ProcedureCaller = { kind: "user" }
  const agent: ProcedureCaller = { kind: "agent", sessionId: "sess-0-0", stationId: FIXTURE_STATION, callsign: "called-sess-0-0", token: "tok-sess-0-0" }
  const call = (name: string, input: unknown, caller: ProcedureCaller) => procedures[name]!(input, { caller })
  const handle = makeTendHandle({ running: STATION_CLOSURE, stationId: FIXTURE_STATION, writer })
  return { writer, call, user, agent, handle }
}

const loopPassOf = async (
  handle: Tend,
  writer: Parameters<typeof makeTendHandle>[0]["writer"],
  watch: MainThreadWatch,
  run: (tend: Tend, props: StationProps) => Promise<void>,
): Promise<void> => {
  const everyMs = 30_000
  const scheduled: Array<() => void> = []
  const host = startLoopHost({ firstPasses: NOT_STAGGERED,
    scope: runtime.scope("services"),
    stationId: "station-0",
    stops: passStops(),
    everyMs,
    run,
    handle,
    writer,
    stationProps: () => ({ machine: "local", id: "station-0", title: "Station 0", sessions: [], requests: [], asked: [], fallback: null }),
    timers: {
      setTimeout: (callback: () => void, delayMs: number) => {
        if (delayMs !== loopPassDeadlineMs(everyMs)) scheduled.push(callback)
        return callback
      },
      clearTimeout: () => {},
    },
    mainThread: watch,
  })
  host.start()
  scheduled.shift()?.()
  await host.settled()
  await host.stop()
}

const familiesOf = (opened: Awaited<ReturnType<typeof openWorld>>, watch: MainThreadWatch, fixtureLoop: (tend: Tend) => Promise<void>): Family[] => {
  const { call, user, agent, handle, writer } = opened
  const procedure = (name: string, procedureName: string, input: unknown, caller: ProcedureCaller): Family =>
    ({ name, run: () => watch.during(name, () => call(procedureName, input, caller)) })
  return [
    procedure("boards.present", "boards.present", { session: "sess-3-7", board: "plan", viewer: { id: "hand-1", kind: "desktop", name: "Brian" } }, user),
    procedure("sessions.archived", "sessions.archived", {}, user),
    procedure("tools for a person", "tools", {}, user),
    procedure("tools for an agent", "tools", {}, agent),
    procedure("requests.list", "requests.list", {}, user),
    procedure("sessions.transcript", "sessions.transcript", { id: "sess-0-0" }, user),
    { name: `the ${FIXTURE_STATION} loop pass`, run: () => loopPassOf(handle, writer, watch, (tend) => fixtureLoop(tend)) },
  ]
}

const FIXTURE_ROWS = Array.from({ length: STATIONS * SESSIONS_PER_STATION }, (_, index) => ({ id: `row-${String(index)}`, title: `Row ${String(index)}`, state: index % 3 === 0 ? "working" : "resting" }))

const fixtureLoop = async (tend: Tend): Promise<void> => {
  const working = FIXTURE_ROWS.filter((row) => row.state === "working")
  await tend.draw({ kind: "fixture", working: working.length, rows: FIXTURE_ROWS })
}

const realWatch = () => {
  const clock = testClock({ startsAt: 0 })
  return watchMainThread({ clock: { now: () => performance.now(), ...clock.timers }, warn: () => {}, sampler: NOT_SAMPLED, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => 0 })
}

describe("the main thread's 50 ms budget", () => {
  test("every known request family and a fixture station's loop pass stay inside it against a realistic state", async () => {
    const opened = await openWorld()
    const watch = realWatch()
    expect(await overBudget(watch, familiesOf(opened, watch, fixtureLoop))).toEqual([])
    watch.stop()
  })

  test("a fixture that holds the thread 100 ms fails the gate, naming its family and time", async () => {
    const opened = await openWorld()
    const watch = realWatch()
    const holding = async (tend: Tend): Promise<void> => {
      holdFor(100, () => performance.now())
      await fixtureLoop(tend)
    }
    const failures = await overBudget(watch, familiesOf(opened, watch, holding))
    expect(failures).toHaveLength(1)
    expect(failures[0]).toMatch(/^the station-0 loop pass held the main thread (\d{3,}) ms$/)
    watch.stop()
  })
})
