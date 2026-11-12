import { afterEach, beforeEach, expect, test } from "bun:test"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import { join } from "node:path"

import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { createSessionHost, type ConversationCustody } from "../sessions/session-host"
import { makeTendHandle } from "../sessions/tend-handle"
import { STATION_CLOSURE } from "../sessions/session-mail"
import { createSessionFiles, launchedFolderOf, nodeSessionFilesIo } from "../sessions/session-files"
import type { SessionRecord } from "../state/state-document"
import { openStateWriter } from "../state/state-writer"
import { stateDocumentOf, stationRecordOf } from "../test-support/documents"
import { testIds } from "../test-support/ids"
import { temporaryDirectories } from "../test-support/temporary-directories"
import { buildProcedures } from "./procedures"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { isRefOutOfReach, type MessageAuthor, type SessionMessage, type SessionRef } from "../../../../packages/tend/src/index"

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(() => runtime.dispose())

const directories = temporaryDirectories()

const ATLAS: SessionRef = { kind: "epic", id: "atlas", target: { station: "backlog", desk: "atlas" } }
const ZEPHYR: SessionRef = { kind: "epic", id: "zephyr" }
const HIDDEN: SessionRef = { kind: "ticket", id: "THE-7", target: { station: "backlog", desk: "THE-7" } }
const POINTS_AT_PRS: SessionRef = { kind: "ticket", id: "THE-9", target: { station: "prs", desk: "THE-9" } }

const agentFrom = (sessionId: string): MessageAuthor => ({ kind: "agent", sessionId })

const letter = (id: string, revision: number, from: MessageAuthor, at: string, extra: Partial<SessionMessage> = {}): SessionMessage => ({
  id, revision, from, body: `words of ${id}`, createdAt: `2026-10-15T10:00:0${at}.000Z`,
  when: "now", meta: { delivery: "steer" }, ...extra,
})

const mailbox = (spoken: number, messages: SessionMessage[]) => ({
  mail: { revision: messages.length, bytes: 0, spoken, messages },
})

const conversation = (id: string, refs: SessionRef[] | null, extra: Partial<SessionRecord> = {}): SessionRecord => ({
  id, callsign: `called-${id}`, identityRevision: 0, displayName: `Session ${id}`, alive: true, machine: "local",
  terminal: "conversation", terminalSessionId: null, token: `token-${id}`,
  launch: { executable: "test" }, card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
  run: { kind: "conversation", program: "pi", rest: { kind: "none" }, sessionFile: `/unused/${id}.jsonl`,
    summary: { status: "idle", revision: 3, epoch: 1, pendingRequests: 0 } },
  ...(refs === null ? {} : { refs }),
  ...extra,
} as SessionRecord)

const station = (id: string, title: string, sessions: SessionRecord[]) => ({
  ...stationRecordOf(id, { title }), sessions,
})

const openWorld = async (heard: "never" | "at once") => {
  const directory = await directories.create("tend-mail-among-")
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  await writer.write((document) => stateDocumentOf({
    ...document,
    stations: [
      station("backlog", "Backlog", [
        conversation("spec", [ATLAS], mailbox(2, [
          letter("finished-to-spec", 1, agentFrom("finished"), "1"),
          letter("builder-to-spec", 2, agentFrom("builder"), "3", { meta: { delivery: "steer", via: { stationId: "workers", action: "tell", pressedBy: { kind: "user" } }, tags: ["review"] } }),
          letter("station-to-spec", 3, { kind: "station", stationId: "backlog" }, "4"),
          letter("person-to-spec", 4, { kind: "user" }, "4"),
          letter("loner-to-spec", 5, agentFrom("loner"), "4"),
          letter("draft-to-spec", 6, agentFrom("draft"), "4"),
          letter("shelved-to-spec", 7, agentFrom("shelved"), "4"),
          letter("gone-to-spec", 8, agentFrom("deleted"), "4"),
        ])),
        conversation("draft", [ATLAS], { unlisted: true, ...mailbox(0, [letter("builder-to-draft", 1, agentFrom("builder"), "4")]) }),
        conversation("elsewhere", [ZEPHYR], mailbox(0, [letter("builder-to-elsewhere", 1, agentFrom("builder"), "4")])),
      ]),
      station("workers", "Workers", [
        conversation("builder", [ATLAS], mailbox(0, [
          letter("spec-to-builder", 1, agentFrom("spec"), "2", { meta: { delivery: "queue" } }),
          letter("spec-to-person", 2, agentFrom("spec"), "4", { to: { kind: "user" } }),
          letter("builder-to-itself", 3, agentFrom("builder"), "4", { meta: { delivery: "queue", via: { stationId: "workers", action: "remind", pressedBy: { kind: "user" } } } }),
          letter("spec-again", 4, agentFrom("spec"), "5"),
        ])),
        conversation("loner", null, mailbox(0, [letter("spec-to-loner", 1, agentFrom("spec"), "4")])),
      ]),
      station("prs", "PRs", [conversation("reviewer", [POINTS_AT_PRS])]),
      station("safety", "Safety", [conversation("reviewing", [HIDDEN], { unlisted: true })]),
    ],
    archived: [
      { stationId: "workers", session: conversation("finished", [ATLAS], { alive: false, ...mailbox(1, [letter("spec-to-finished", 1, agentFrom("spec"), "0")]) }) },
      { stationId: "backlog", session: conversation("shelved", [ATLAS], { alive: false, unlisted: true, ...mailbox(0, [letter("spec-to-shelved", 1, agentFrom("spec"), "4")]) }) },
    ],
  }))
  const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: testIds(0), clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: join(directory, "x.sock") })
  sessions.wireConversations({
    deliverMail: async () => ({ spoken: heard === "at once" ? Promise.resolve() : new Promise<void>(() => {}) }),
    canSteer: () => true,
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
  type Page = { messages: Array<Record<string, unknown>>; older: string | null }
  const mailAmong = async (sessionId: string, stationId: string, input: { ref: { kind: string; id: string }; before: string | null; limit: number }) =>
    (await procedures["sessions.mailAmong"]!(input, agent(sessionId, stationId))) as Page
  const actionOf = (stationId: string, action: string, sessionId: string, callerStation: string) =>
    makeTendHandle({ running: { kind: "action", action, caller: { kind: "agent", sessionId, callsign: `called-${sessionId}`, stationId: callerStation, refs: [] }, tags: [] }, stationId, writer, sessionVerbs: sessions.verbsFor(stationId) })
  return { procedures, agent, tendOf, actionOf, mailAmong, sessions }
}

const ATLAS_ASK = { ref: { kind: "epic", id: "atlas" }, before: null, limit: 32 }
const ids = (page: { messages: Array<Record<string, unknown>> }) => page.messages.map((message) => message.id)

test("the mail among the sessions carrying a ref, oldest first, names both ends by id and callsign", async () => {
  const { mailAmong } = await openWorld("never")
  const page = await mailAmong("builder", "workers", ATLAS_ASK)
  expect(ids(page)).toEqual(["spec-to-finished", "finished-to-spec", "spec-to-builder", "builder-to-spec", "spec-again"])
  expect(page.older).toBeNull()
  expect(page.messages[3]).toEqual({
    id: "builder-to-spec",
    revision: 2,
    at: "2026-10-15T10:00:03.000Z",
    from: { id: "builder", callsign: "called-builder" },
    to: { id: "spec", callsign: "called-spec" },
    delivery: "steer",
    body: "words of builder-to-spec",
    tags: ["review"],
    via: { stationId: "workers", action: "tell", pressedBy: { kind: "user" } },
    spoken: true,
  })
  expect(page.messages[2]).toMatchObject({ delivery: "queue", tags: [], via: null, spoken: false })
})

test("mail from a station, the person, a session without the ref or a deleted one is left out, and so is mail to the person or to oneself", async () => {
  const { mailAmong } = await openWorld("never")
  const heard = ids(await mailAmong("spec", "backlog", ATLAS_ASK))
  for (const left of ["station-to-spec", "person-to-spec", "loner-to-spec", "gone-to-spec", "spec-to-loner", "builder-to-elsewhere", "spec-to-person", "builder-to-itself"]) {
    expect(heard).not.toContain(left)
  }
})

test("a note a member leaves through a station's action and the station delivers to another member is in the thread, in the presser's name, via that action", async () => {
  const { actionOf, mailAmong } = await openWorld("never")
  await actionOf("backlog", "ticketNote", "builder", "workers").sessions.send({ id: "spec", body: "called-builder left a note on THE-1", delivery: "steer", when: "now", requestId: "note-1" })
  const page = await mailAmong("spec", "backlog", ATLAS_ASK)
  expect(page.messages.filter((message) => message.via !== null && (message.via as { action?: string }).action === "ticketNote")).toEqual([expect.objectContaining({
    from: { id: "builder", callsign: "called-builder" },
    to: { id: "spec", callsign: "called-spec" },
    delivery: "steer",
    body: "called-builder left a note on THE-1",
    via: { stationId: "backlog", action: "ticketNote", pressedBy: { kind: "agent", sessionId: "builder" } },
  })])
})

test("an archived member's mail is in, an unlisted member's is out both ways", async () => {
  const { mailAmong } = await openWorld("never")
  const heard = ids(await mailAmong("spec", "backlog", ATLAS_ASK))
  expect(heard).toContain("spec-to-finished")
  expect(heard).toContain("finished-to-spec")
  for (const left of ["draft-to-spec", "builder-to-draft", "shelved-to-spec", "spec-to-shelved"]) {
    expect(heard).not.toContain(left)
  }
})

test("a page is the newest messages up to its limit, oldest first, and its cursor reads the page before", async () => {
  const { mailAmong } = await openWorld("never")
  const newest = await mailAmong("builder", "workers", { ...ATLAS_ASK, limit: 2 })
  expect(ids(newest)).toEqual(["builder-to-spec", "spec-again"])
  expect(newest.older).toEqual(expect.any(String))
  const middle = await mailAmong("builder", "workers", { ...ATLAS_ASK, before: newest.older, limit: 2 })
  expect(ids(middle)).toEqual(["finished-to-spec", "spec-to-builder"])
  const first = await mailAmong("builder", "workers", { ...ATLAS_ASK, before: middle.older, limit: 2 })
  expect(ids(first)).toEqual(["spec-to-finished"])
  expect(first.older).toBeNull()
  await expect(mailAmong("builder", "workers", { ...ATLAS_ASK, before: "not a cursor" })).rejects.toThrow(/cursor/)
})

test("an agent that does not carry the ref is refused, and the person has no such read", async () => {
  const { mailAmong, procedures } = await openWorld("never")
  await expect(mailAmong("loner", "workers", ATLAS_ASK)).rejects.toThrow(/carry the ref epic "atlas"/)
  await expect(mailAmong("elsewhere", "backlog", ATLAS_ASK)).rejects.toThrow(/carry the ref epic "atlas"/)
  await expect(mailAmong("spec", "backlog", { ...ATLAS_ASK, ref: { kind: "ticket", id: "THE-9" } })).rejects.toThrow(/carry the ref ticket "THE-9"/)
  await expect(procedures["sessions.mailAmong"]!(ATLAS_ASK)).rejects.toThrow(/tend.sessions.mailAmong/)
})

test("an agent reads the mail without a grant, and its menu names the refs it carries", async () => {
  const { procedures, agent } = await openWorld("never")
  const tools = (await procedures.tools!({}, agent("spec", "backlog")) as { tools: Array<{ name: string; description: string }> }).tools
  expect(tools.find((tool) => tool.name === "sessions.mailAmong")!.description).toEndWith(` You carry {"kind":"epic","id":"atlas"}: ask with one of them.`)
  const lonely = (await procedures.tools!({}, agent("loner", "workers")) as { tools: Array<{ name: string; description: string }> }).tools
  expect(lonely.find((tool) => tool.name === "sessions.mailAmong")!.description).toContain("You carry no refs")
})

test("a station reads the mail for a ref its sessions carry or one that points at it, and no other", async () => {
  const { tendOf } = await openWorld("never")
  expect(ids(await tendOf("workers").sessions.mailAmong(ATLAS_ASK))).toHaveLength(5)
  expect(ids(await tendOf("backlog").sessions.mailAmong({ ...ATLAS_ASK, ref: { kind: "epic", id: "zephyr" } }))).toEqual([])
  expect(ids(await tendOf("prs").sessions.mailAmong({ ...ATLAS_ASK, ref: { kind: "ticket", id: "THE-9" } }))).toEqual([])
  await expect(tendOf("workers").sessions.mailAmong({ ...ATLAS_ASK, ref: { kind: "epic", id: "zephyr" } })).rejects.toThrow(/no session of "workers" carries the ref epic "zephyr"/)
  await expect(tendOf("backlog").sessions.mailAmong({ ...ATLAS_ASK, ref: { kind: "ticket", id: "THE-7" } })).rejects.toThrow(/none points it at "backlog"/)
  await expect(tendOf("workers").sessions.mailAmong({ ...ATLAS_ASK, limit: 0 })).rejects.toThrow("A mail page holds 1 to 32 messages.")
})

test("mail out of reach is refused with the ref-out-of-reach code; a malformed page is not", async () => {
  const { tendOf } = await openWorld("never")
  const refusalOf = (asked: Promise<unknown>) => asked.then(() => null, (error: unknown) => error)
  expect(isRefOutOfReach(await refusalOf(tendOf("workers").sessions.mailAmong({ ...ATLAS_ASK, ref: { kind: "epic", id: "zephyr" } })))).toBe(true)
  expect(isRefOutOfReach(await refusalOf(tendOf("workers").sessions.mailAmong({ ...ATLAS_ASK, limit: 0 })))).toBe(false)
})

test("the thread keeps the members' heard mail deeper than a lone conversation's tail, page after page", async () => {
  const { mailAmong, sessions } = await openWorld("at once")
  const told = Array.from({ length: 40 }, (_, index) => `tell ${index + 1}`)
  for (const body of told) {
    await sessions.mail.send({ requestId: body.replace(" ", "-"), id: "spec", delivery: "queue", when: "now", body }, { kind: "agent", sessionId: "builder" })
    await sessions.mailDelivery.settled()
  }
  const pages: Array<Array<Record<string, unknown>>> = []
  let before: string | null = null
  do {
    const page: Awaited<ReturnType<typeof mailAmong>> = await mailAmong("builder", "workers", { ...ATLAS_ASK, before, limit: 8 })
    pages.unshift(page.messages)
    before = page.older
  } while (before !== null)
  const bodies = pages.flat().map((message) => message.body)
  expect(bodies.filter((body) => typeof body === "string" && body.startsWith("tell "))).toEqual(told)
  expect(pages.flat().filter((message) => message.to !== null && (message.to as { id: string }).id === "spec").every((message) => message.spoken === true)).toBe(true)
})
