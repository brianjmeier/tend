import { afterEach, beforeEach, expect, test } from "bun:test"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import { join } from "node:path"

import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { createSessionHost, type ConversationCustody } from "../sessions/session-host"
import { makeTendHandle } from "../sessions/tend-handle"
import { STATION_CLOSURE } from "../sessions/session-mail"
import { createSessionFiles, launchedFolderOf, nodeSessionFilesIo } from "../sessions/session-files"
import { initialConversationState } from "../conversations/conversation-state"
import type { SessionRecord } from "../state/state-document"
import { openStateWriter } from "../state/state-writer"
import { stateDocumentOf, stationRecordOf } from "../test-support/documents"
import { testIds } from "../test-support/ids"
import { openSessionGrantStore } from "../sessions/grant-store"
import { GRANT_JOURNAL_BOUNDS, openGrantJournal } from "../sessions/grant-journal"
import { temporaryDirectories } from "../test-support/temporary-directories"
import { buildProcedures } from "./procedures"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { INSTALLATION_SESSIONS_RESOURCE, isRefOutOfReach, isSessionNotFound, type SessionRef } from "../../../../packages/tend/src/index"

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(() => runtime.dispose())

const directories = temporaryDirectories()

const ATLAS: SessionRef = { kind: "epic", id: "atlas", url: "https://linear.example/atlas", target: { station: "backlog", desk: "atlas" } }
const ZEPHYR: SessionRef = { kind: "epic", id: "zephyr" }
const ORION: SessionRef = { kind: "epic", id: "orion" }
const VEGA: SessionRef = { kind: "epic", id: "vega" }
const LYRA: SessionRef = { kind: "epic", id: "lyra" }
const RESTING = new Set(["finished", "retired", "orphan", "shelved"])
const TICKET_A: SessionRef = { kind: "ticket", id: "THE-1" }
const POINTS_AT_BACKLOG: SessionRef = { kind: "ticket", id: "THE-9", target: { station: "backlog", desk: "THE-9" } }
const UNLISTED_POINTS_AT_BACKLOG: SessionRef = { kind: "ticket", id: "THE-7", target: { station: "backlog", desk: "THE-7" } }

const conversation = (id: string, refs: SessionRef[] | null, extra: Partial<SessionRecord> = {}): SessionRecord => ({
  id, callsign: `called-${id}`, identityRevision: 0, displayName: `Session ${id}`, alive: true, machine: "local",
  terminal: "conversation", terminalSessionId: null, token: `token-${id}`,
  launch: { executable: "test" }, card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
  run: { kind: "conversation", program: "pi", rest: { kind: "none" }, sessionFile: `/unused/${id}.jsonl`,
    summary: { status: "idle", revision: 3, epoch: 1, pendingRequests: 0, statusLine: `working on ${id}` } },
  ...(refs === null ? {} : { refs }),
  ...extra,
} as SessionRecord)

const station = (id: string, title: string, sessions: SessionRecord[]) => ({
  ...stationRecordOf(id, { title }), sessions,
})

const openWorld = async () => {
  const directory = await directories.create("tend-session-peers-")
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  await writer.write((document) => stateDocumentOf({
    ...document,
    stations: [
      station("backlog", "Backlog", [
        conversation("spec", [TICKET_A, ATLAS]),
        conversation("draft", [ATLAS], { unlisted: true }),
        conversation("elsewhere", [ZEPHYR]),
      ]),
      station("workers", "Workers", [
        conversation("builder", [ATLAS]),
        conversation("loner", null),
        conversation("namesake", [{ kind: "ticket", id: "atlas" }]),
        conversation("doubled", [LYRA, { ...LYRA, url: "https://linear.example/lyra" }]),
      ]),
      { ...station("sub", "Sub", [conversation("child", [ORION])]), ownerSessionId: "builder" },
      station("prs", "PRs", [
        conversation("reviewer", [POINTS_AT_BACKLOG]),
        conversation("untargeted", [{ kind: "ticket", id: "THE-9" }]),
        conversation("seven", [{ kind: "ticket", id: "THE-7" }]),
      ]),
      station("safety", "Safety", [conversation("reviewing", [UNLISTED_POINTS_AT_BACKLOG], { unlisted: true })]),
    ],
    archived: [
      { stationId: "workers", session: conversation("finished", [ATLAS], { alive: false }) },
      { stationId: "backlog", session: conversation("retired", [VEGA], { alive: false }) },
      { stationId: "gone", session: conversation("orphan", [ATLAS], { alive: false }) },
      { stationId: "backlog", session: conversation("shelved", [ATLAS], { alive: false, unlisted: true }) },
    ],
  }))
  const grantStore = await openSessionGrantStore({ id: testIds(0), path: join(directory, "grants.json") })
  const grantJournal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path: join(directory, "grant-calls.json") })
  const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: testIds(0), clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: join(directory, "x.sock"), grantStore, grantJournal })
  const state = { ...initialConversationState(1), revision: 3 }
  sessions.wireConversations({
    transcript: (id: string) => RESTING.has(id) ? undefined : state,
    readRestingTranscript: async () => [],
  } as unknown as ConversationCustody)
  const procedures = buildProcedures({
    sessions,
    sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(sessions, process.cwd()) }),
    agentToolInputs: sessions.toolSurfaceOf,
    drawStation: async () => {},
    actionTools: () => [],
    releaseMachinePin: async () => {},
    restartStation: async () => {}, sendStationHome: async () => {},
    reloadStation: async () => ({ fingerprint: "unused", revision: 0 }),
  })
  const agent = (sessionId: string, stationId: string) => ({
    caller: { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId, token: `token-${sessionId}` },
  })
  const tendOf = (stationId: string) =>
    makeTendHandle({ running: STATION_CLOSURE, stationId, writer, sessionVerbs: sessions.verbsFor(stationId) })
  const peers = async (sessionId: string, stationId: string, ref: { kind: string; id: string }) =>
    (await procedures["sessions.peers"]!({ ref }, agent(sessionId, stationId))) as { sessions: Array<Record<string, unknown>>; you: { sessionId: string; callsign: string | null } }
  return { writer, procedures, agent, tendOf, peers, sessions }
}

const ids = (answer: { sessions: Array<Record<string, unknown>> }) => answer.sessions.map((session) => session.id).sort()

test("two stations carrying one ref find each other, and the caller is not its own peer", async () => {
  const { peers } = await openWorld()
  const fromWorkers = await peers("builder", "workers", { kind: "epic", id: "atlas" })
  expect(ids(fromWorkers)).toEqual(["finished", "orphan", "spec"])
  const fromBacklog = await peers("spec", "backlog", { kind: "epic", id: "atlas" })
  expect(ids(fromBacklog)).toEqual(["builder", "finished", "orphan"])
  expect(fromBacklog.sessions.find((session) => session.id === "builder")).toEqual({
    id: "builder",
    callsign: "called-builder",
    displayName: "Session builder",
    subtitle: null,
    refs: [ATLAS],
    station: { id: "workers", name: "Workers" },
    archived: false,
    glance: { program: "pi", status: "idle", revision: 3, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 }, statusLine: "working on builder" },
  })
})

test("a session asking for its peers is told itself apart from them, and its own tool listing names it", async () => {
  const { peers, procedures, agent } = await openWorld()
  const answer = await peers("builder", "workers", { kind: "epic", id: "atlas" })
  expect(answer.you).toEqual({ sessionId: "builder", callsign: "called-builder" })
  expect(ids(answer)).not.toContain("builder")
  const tools = (await procedures.tools!({}, agent("builder", "workers")) as { tools: Array<{ name: string; description: string }> }).tools
  expect(tools.find((tool) => tool.name === "sessions.peers")!.description).toContain("You are session called-builder (builder).")
  expect(tools.find((tool) => tool.name === "sessions.transcript")!.description).toContain("You are session called-builder (builder).")
})

test("archived peers are present and say so; unlisted ones are hidden", async () => {
  const { peers } = await openWorld()
  const answer = await peers("builder", "workers", { kind: "epic", id: "atlas" })
  expect(answer.sessions.find((session) => session.id === "finished")).toMatchObject({ archived: true, station: { id: "workers", name: "Workers" } })
  expect(answer.sessions.find((session) => session.id === "orphan")).toMatchObject({ archived: true, station: { id: "gone", name: "gone" } })
  expect(ids(answer)).not.toContain("draft")
  expect(ids(answer)).not.toContain("shelved")
})

test("an unlisted session reads its peers and their transcripts, and stays out of theirs", async () => {
  const { peers, procedures, agent } = await openWorld()
  expect(ids(await peers("draft", "backlog", { kind: "epic", id: "atlas" }))).toEqual(["builder", "finished", "orphan", "spec"])
  const read = (id: string, sessionId: string, stationId: string) =>
    procedures["sessions.transcript"]!({ id }, agent(sessionId, stationId)) as Promise<{ revision: number }>
  expect((await read("builder", "draft", "backlog")).revision).toBe(3)
  expect(ids(await peers("builder", "workers", { kind: "epic", id: "atlas" }))).not.toContain("draft")
  await expect(read("draft", "builder", "workers")).rejects.toThrow(/is not your peer/)
})

test("a ref matches on kind and id together, never on the id alone", async () => {
  const { peers } = await openWorld()
  expect(ids(await peers("namesake", "workers", { kind: "ticket", id: "atlas" }))).toEqual([])
  expect(ids(await peers("spec", "backlog", { kind: "epic", id: "atlas" }))).not.toContain("namesake")
})

test("an agent that does not carry the ref is refused, and the person carries none", async () => {
  const { peers, procedures } = await openWorld()
  await expect(procedures["sessions.peers"]!({ ref: { kind: "epic", id: "atlas" } })).rejects.toThrow(/a ref it carries/)
  await expect(peers("loner", "workers", { kind: "epic", id: "atlas" })).rejects.toThrow(/carry the ref epic "atlas"/)
  await expect(peers("elsewhere", "backlog", { kind: "epic", id: "atlas" })).rejects.toThrow(/carry the ref epic "atlas"/)
})

test("an agent reaches peers without a grant, and its menu names the refs it carries", async () => {
  const { procedures, agent } = await openWorld()
  const tools = (await procedures.tools!({}, agent("spec", "backlog")) as { tools: Array<{ name: string; description: string }> }).tools
  expect(tools.map((tool) => tool.name)).toContain("sessions.transcript")
  const description = tools.find((tool) => tool.name === "sessions.peers")!.description
  expect(description).toContain(`{"kind":"ticket","id":"THE-1"}`)
  expect(description).toContain(`{"kind":"epic","id":"atlas"}`)
  const lonely = (await procedures.tools!({}, agent("loner", "workers")) as { tools: Array<{ name: string; description: string }> }).tools
  expect(lonely.find((tool) => tool.name === "sessions.peers")!.description).toContain("You carry no refs")
})

test("a session carrying one ref twice is listed once and named once", async () => {
  const { procedures, agent, tendOf } = await openWorld()
  expect(ids(await tendOf("workers").sessions.peers(LYRA))).toEqual(["doubled"])
  const tools = (await procedures.tools!({}, agent("doubled", "workers")) as { tools: Array<{ name: string; description: string }> }).tools
  expect(tools.find((tool) => tool.name === "sessions.peers")!.description).toEndWith(` You carry {"kind":"epic","id":"lyra"}: ask with one of them.`)
})

test("a station asks for a ref one of its own sessions carries, and is refused for any other", async () => {
  const { tendOf } = await openWorld()
  const workers = tendOf("workers")
  expect(ids(await workers.sessions.peers({ kind: "epic", id: "atlas" }))).toEqual(["builder", "finished", "orphan", "spec"])
  expect(ids(await workers.sessions.peers({ kind: "epic", id: "orion" }))).toEqual(["child"])
  await expect(tendOf("backlog").sessions.peers({ kind: "epic", id: "orion" })).rejects.toThrow(/no session of "backlog" carries the ref epic "orion"/)
  expect(ids(await tendOf("backlog").sessions.peers({ kind: "epic", id: "vega" }))).toEqual(["retired"])
  await expect(workers.sessions.peers({ kind: "epic", id: "vega" })).rejects.toThrow(/no session of "workers"/)
  await expect(workers.sessions.peers({ kind: "epic", id: "zephyr" })).rejects.toThrow(/no session of "workers" carries the ref epic "zephyr"/)
  expect(ids(await tendOf("backlog").sessions.peers({ kind: "epic", id: "zephyr" }))).toEqual(["elsewhere"])
})

test("an agent reads a peer's transcript by id or callsign; an unrelated session stays closed", async () => {
  const { procedures, agent } = await openWorld()
  const read = (id: string, sessionId: string, stationId: string) =>
    procedures["sessions.transcript"]!({ id }, agent(sessionId, stationId)) as Promise<{ revision: number }>
  expect((await read("spec", "builder", "workers")).revision).toBe(3)
  expect((await read("called-builder", "spec", "backlog")).revision).toBe(3)
  await expect(read("elsewhere", "builder", "workers")).rejects.toThrow(/is not your peer/)
  await expect(read("spec", "loner", "workers")).rejects.toThrow(/is not your peer/)
  await expect(read("builder", "namesake", "workers")).rejects.toThrow(/is not your peer/)
  await expect(read("retired", "builder", "workers")).rejects.toThrow(/is not your peer/)
})

test("an agent reads an archived peer's transcript, even from a station that is gone; an unlisted one stays closed", async () => {
  const { procedures, agent } = await openWorld()
  const read = (id: string, sessionId: string, stationId: string) =>
    procedures["sessions.transcript"]!({ id }, agent(sessionId, stationId)) as Promise<{ revision: number; held: boolean }>
  expect(await read("finished", "builder", "workers")).toMatchObject({ revision: 3, held: false })
  expect(await read("called-orphan", "spec", "backlog")).toMatchObject({ revision: 3, held: false })
  await expect(read("draft", "builder", "workers")).rejects.toThrow(/is not your peer/)
  await expect(read("shelved", "builder", "workers")).rejects.toThrow(/is not your peer/)
})

test("a grant on every session of the installation reads any session's transcript by id or callsign; without it the session stays closed", async () => {
  const { procedures, agent, sessions } = await openWorld()
  const read = (id: string, sessionId: string, stationId: string) =>
    procedures["sessions.transcript"]!({ id }, agent(sessionId, stationId)) as Promise<{ revision: number }>
  await sessions.verbsFor("workers").mintGrant!({ sessionId: "loner", for: "session", resources: [INSTALLATION_SESSIONS_RESOURCE], operations: ["sessions.send", "sessions.transcript"], epoch: "keeper-reach" })
  expect((await read("elsewhere", "loner", "workers")).revision).toBe(3)
  expect((await read("called-spec", "loner", "workers")).revision).toBe(3)
  await expect(read("elsewhere", "builder", "workers")).rejects.toThrow(/is not your peer/)
  const tools = (await procedures.tools!({}, agent("loner", "workers")) as { tools: Array<{ name: string; description: string }> }).tools
  expect(tools.find((tool) => tool.name === "sessions.transcript")!.description).toContain("Your grant reaches every session on every machine of this installation")
})

test("the person and station code keep their transcript reach", async () => {
  const { procedures, tendOf } = await openWorld()
  expect(((await procedures["sessions.transcript"]!({ id: "loner" })) as { revision: number }).revision).toBe(3)
  await expect(tendOf("backlog").sessions.transcript({ id: "builder" })).rejects.toThrow(/own sessions/)
})

test("a station reaches the sessions in other stations whose refs point at it, and is refused for a ref that points elsewhere", async () => {
  const { tendOf } = await openWorld()
  expect(ids(await tendOf("backlog").sessions.peers({ kind: "ticket", id: "THE-9" }))).toEqual(["reviewer", "untargeted"])
  await expect(tendOf("workers").sessions.peers({ kind: "ticket", id: "THE-9" })).rejects.toThrow(/no session of "workers" carries the ref ticket "THE-9"/)
})

test("an agent's reach is unchanged: a ref pointing at its station is not one it carries", async () => {
  const { peers } = await openWorld()
  await expect(peers("spec", "backlog", { kind: "ticket", id: "THE-9" })).rejects.toThrow(/carry the ref ticket "THE-9"/)
  expect(ids(await peers("reviewer", "prs", { kind: "ticket", id: "THE-9" }))).toEqual(["untargeted"])
})

test("an unlisted session pointing a ref at a station grants it no reach: peers leave unlisted sessions out", async () => {
  const { tendOf } = await openWorld()
  await expect(tendOf("backlog").sessions.peers({ kind: "ticket", id: "THE-7" })).rejects.toThrow(/none points it at "backlog"/)
})

test("a refusal for a ref out of reach carries its code and the ref; an asker that does not exist is refused with its own code", async () => {
  const { tendOf, peers } = await openWorld()
  const refusalOf = (asked: Promise<unknown>) => asked.then(() => null, (error: unknown) => error)
  const station = await refusalOf(tendOf("workers").sessions.peers({ kind: "epic", id: "zephyr" }))
  expect(isRefOutOfReach(station)).toBe(true)
  expect(station).toMatchObject({ code: "ref-out-of-reach", ref: { kind: "epic", id: "zephyr" } })
  expect(isRefOutOfReach(await refusalOf(peers("loner", "workers", { kind: "epic", id: "atlas" })))).toBe(true)
  const missing = await refusalOf(peers("nobody", "workers", { kind: "epic", id: "atlas" }))
  expect(missing).toBeInstanceOf(Error)
  expect(isRefOutOfReach(missing)).toBe(false)
  expect(isSessionNotFound(missing)).toBe(true)
})

test("station code reads the identity of its own standing sessions only, and the person has no such read", async () => {
  const { tendOf, procedures } = await openWorld()
  expect(await tendOf("workers").sessions.identity("builder")).toEqual({ identityRevision: 0, displayName: "Session builder", subtitle: null, refs: [ATLAS] })
  expect(await tendOf("workers").sessions.identity("child")).toMatchObject({ displayName: "Session child" })
  await expect(tendOf("prs").sessions.identity("builder")).rejects.toThrow(/reads only its own sessions' identity/)
  await expect(tendOf("workers").sessions.identity("finished")).rejects.toThrow(/does not exist/)
  await expect(procedures["sessions.identity"]!({ id: "builder" })).rejects.toThrow(/read only by trusted station code/)
})
