import { afterEach, beforeEach, expect, test } from "bun:test"
import { join } from "node:path"

import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { createSessionHost, type ConversationCustody } from "../sessions/session-host"
import { makeTendHandle } from "../sessions/tend-handle"
import { STATION_CLOSURE } from "../sessions/session-mail"
import { createSessionFiles, launchedFolderOf, nodeSessionFilesIo } from "../sessions/session-files"
import { initialConversationState } from "../conversations/conversation-state"
import type { SessionRecord, StationRecord } from "../state/state-document"
import { openStateWriter } from "../state/state-writer"
import { testIds } from "../test-support/ids"
import { temporaryDirectories } from "../test-support/temporary-directories"
import { buildProcedures } from "./procedures"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import type { SessionRef } from "../../../../packages/tend/src/index"

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(() => runtime.dispose())

const directories = temporaryDirectories()

const PROJECT: SessionRef = { kind: "project", id: "atlas", url: "https://linear.example/atlas", target: { station: "backlog", desk: "atlas" } }
const OTHER_PROJECT: SessionRef = { kind: "project", id: "zephyr" }
const TICKET_A: SessionRef = { kind: "ticket", id: "THE-1" }

const conversation = (id: string, refs: SessionRef[] | null, extra: Partial<SessionRecord> = {}): SessionRecord => ({
  id, callsign: `called-${id}`, displayName: `Session ${id}`, alive: true, machine: "local",
  terminal: "conversation", terminalSessionId: null, token: `token-${id}`,
  launch: { executable: "test" }, card: { station: null, agent: null },
  run: { kind: "conversation", program: "pi", sessionFile: `/unused/${id}.jsonl`,
    summary: { status: "idle", revision: 3, epoch: 1, pendingRequests: 0, statusLine: `working on ${id}` } },
  ...(refs === null ? {} : { refs }),
  ...extra,
} as SessionRecord)

const station = (id: string, title: string, sessions: SessionRecord[]): StationRecord => ({
  id, title, updatedRevision: 0, draw: null, view: null, conditions: [], sessions,
})

const openWorld = async () => {
  const directory = await directories.create("tend-session-peers-")
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  await writer.write((document) => ({
    ...document,
    stations: [
      station("backlog", "Backlog", [
        conversation("spec", [TICKET_A, PROJECT]),
        conversation("draft", [PROJECT], { unlisted: true }),
        conversation("elsewhere", [OTHER_PROJECT]),
      ]),
      station("workers", "Workers", [
        conversation("builder", [PROJECT]),
        conversation("loner", null),
        conversation("namesake", [{ kind: "ticket", id: "atlas" }]),
      ]),
    ],
    archived: [{ stationId: "workers", session: conversation("finished", [PROJECT], { alive: false }) }],
  }))
  const sessions = createSessionHost({ randomId: testIds(0), clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: join(directory, "x.sock") })
  const state = { ...initialConversationState(1), revision: 3 }
  sessions.wireConversations({ transcript: () => state } as unknown as ConversationCustody)
  const procedures = buildProcedures({
    sessions,
    sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(sessions, process.cwd()) }),
    drawStation: async () => {},
    actionTools: () => [],
    releaseMachinePin: async () => {},
    reloadStation: async () => ({ fingerprint: "unused", revision: 0 }),
  })
  const agent = (sessionId: string, stationId: string) => ({
    caller: { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId, token: `token-${sessionId}` },
  })
  const tendOf = (stationId: string) =>
    makeTendHandle({ running: STATION_CLOSURE, stationId, writer, sessionVerbs: sessions.verbsFor(stationId) })
  const peers = async (sessionId: string, stationId: string, ref: { kind: string; id: string }) =>
    (await procedures["sessions.peers"]!({ ref }, agent(sessionId, stationId))) as { sessions: Array<Record<string, unknown>> }
  return { writer, procedures, agent, tendOf, peers }
}

const ids = (answer: { sessions: Array<Record<string, unknown>> }) => answer.sessions.map((session) => session.id).sort()

test("two stations carrying one ref find each other, and the caller is not its own peer", async () => {
  const { peers } = await openWorld()
  const fromWorkers = await peers("builder", "workers", { kind: "project", id: "atlas" })
  expect(ids(fromWorkers)).toEqual(["finished", "spec"])
  const fromBacklog = await peers("spec", "backlog", { kind: "project", id: "atlas" })
  expect(ids(fromBacklog)).toEqual(["builder", "finished"])
  expect(fromBacklog.sessions.find((session) => session.id === "builder")).toEqual({
    id: "builder",
    callsign: "called-builder",
    displayName: "Session builder",
    subtitle: null,
    refs: [PROJECT],
    station: { id: "workers", name: "Workers" },
    archived: false,
    glance: { program: "pi", status: "idle", revision: 3, epoch: 1, pendingRequests: 0, statusLine: "working on builder" },
  })
})

test("archived peers are present and say so; unlisted ones are hidden", async () => {
  const { peers } = await openWorld()
  const answer = await peers("builder", "workers", { kind: "project", id: "atlas" })
  expect(answer.sessions.find((session) => session.id === "finished")).toMatchObject({ archived: true, station: { id: "workers", name: "Workers" } })
  expect(ids(answer)).not.toContain("draft")
})

test("a ref matches on kind and id together, never on the id alone", async () => {
  const { peers } = await openWorld()
  expect(ids(await peers("namesake", "workers", { kind: "ticket", id: "atlas" }))).toEqual([])
  expect(ids(await peers("spec", "backlog", { kind: "project", id: "atlas" }))).not.toContain("namesake")
})

test("an agent that does not carry the ref is refused, and the person carries none", async () => {
  const { peers, procedures } = await openWorld()
  await expect(procedures["sessions.peers"]!({ ref: { kind: "project", id: "atlas" } })).rejects.toThrow(/a ref it carries/)
  await expect(peers("loner", "workers", { kind: "project", id: "atlas" })).rejects.toThrow(/carry the ref project "atlas"/)
  await expect(peers("elsewhere", "backlog", { kind: "project", id: "atlas" })).rejects.toThrow(/carry the ref project "atlas"/)
})

test("an agent reaches peers without a grant, and its menu names the refs it carries", async () => {
  const { procedures, agent } = await openWorld()
  const tools = (await procedures.tools!({}, agent("spec", "backlog")) as { tools: Array<{ name: string; description: string }> }).tools
  expect(tools.map((tool) => tool.name)).toContain("sessions.transcript")
  const description = tools.find((tool) => tool.name === "sessions.peers")!.description
  expect(description).toContain(`{"kind":"ticket","id":"THE-1"}`)
  expect(description).toContain(`{"kind":"project","id":"atlas"}`)
  const lonely = (await procedures.tools!({}, agent("loner", "workers")) as { tools: Array<{ name: string; description: string }> }).tools
  expect(lonely.find((tool) => tool.name === "sessions.peers")!.description).toContain("You carry no refs")
})

test("a station asks for a ref one of its own sessions carries, and is refused for any other", async () => {
  const { tendOf } = await openWorld()
  const workers = tendOf("workers")
  expect(ids(await workers.sessions.peers({ kind: "project", id: "atlas" }))).toEqual(["builder", "finished", "spec"])
  await expect(workers.sessions.peers({ kind: "project", id: "zephyr" })).rejects.toThrow(/no session of "workers" carries the ref project "zephyr"/)
  expect(ids(await tendOf("backlog").sessions.peers({ kind: "project", id: "zephyr" }))).toEqual(["elsewhere"])
})

test("an agent reads a peer's transcript by id or callsign; an unrelated session stays closed", async () => {
  const { procedures, agent } = await openWorld()
  const read = (id: string, sessionId: string, stationId: string) =>
    procedures["sessions.transcript"]!({ id }, agent(sessionId, stationId)) as Promise<{ revision: number }>
  expect((await read("spec", "builder", "workers")).revision).toBe(3)
  expect((await read("called-builder", "spec", "backlog")).revision).toBe(3)
  await expect(read("elsewhere", "builder", "workers")).rejects.toThrow(/shares no ref/)
  await expect(read("spec", "loner", "workers")).rejects.toThrow(/shares no ref/)
  await expect(read("builder", "namesake", "workers")).rejects.toThrow(/shares no ref/)
})

test("the person and station code keep their transcript reach", async () => {
  const { procedures, tendOf } = await openWorld()
  expect(((await procedures["sessions.transcript"]!({ id: "loner" })) as { revision: number }).revision).toBe(3)
  await expect(tendOf("backlog").sessions.transcript({ id: "builder" })).rejects.toThrow(/own sessions/)
})
