import { afterEach, beforeEach, expect, test } from "bun:test"
import { join } from "node:path"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import type { BoardsRecord } from "../../../../packages/boards/src/board-geometry"
import { ASKS_WIDGET_SHAPE, type SessionAsk } from "../../../../packages/protocol/src/session-ask"
import { TEND_BOARD_COMMENTS_HEADER } from "../../../../packages/tend/src/agent-guidance"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import type { SessionRecord } from "../state/state-document"
import { openStateWriter } from "../state/state-writer"
import { testIds } from "../test-support/ids"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import { temporaryDirectories } from "../test-support/temporary-directories"
import { createSessionHost } from "./session-host"
import { openAskSessionsOf } from "./open-asks"

const temporary = temporaryDirectories()

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(() => runtime.dispose())

const TOKEN_A = "a".repeat(32)
const TOKEN_B = "b".repeat(32)
const PERSON = { kind: "user" } as const
const AGENT_A = { kind: "agent", sessionId: "s1" } as const
const AGENT_B = { kind: "agent", sessionId: "s2" } as const

const question = (asked: string) => ({ question: asked, options: [{ label: "Postgres", consequence: "Keeps joins" }, { label: "SQLite", consequence: "Single file" }] })

const conversation = (id: string, token: string, root: string): SessionRecord => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName: id,
  alive: true,
  machine: "local",
  terminal: "fake",
  terminalSessionId: null,
  token,
  launch: { executable: "sh", cwd: root },
  card: { station: null, agent: null },
  asks: [],
  run: {
    kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
    program: "pi",
    sessionFile: `/state/${id}.jsonl`,
    summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 },
  },
})

const world = async () => {
  const root = await temporary.create("tend-board-answers-")
  const clock = testClock({ startsAt: Date.parse("2026-10-28T16:00:00.000Z") })
  const writer = await openStateWriter({ now: clock.now, scope: runtime.scope("writer"), stateDirectory: join(root, "state") })
  await writer.write((document) => ({
    ...document,
    stations: [{ id: "workers", title: "Workers", updatedRevision: 0, draw: null, view: null, conditions: [], sessions: [conversation("s1", TOKEN_A, root), conversation("s2", TOKEN_B, root)] }],
  }))
  const host = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: testIds(0), clock, scope: runtime.scope("services"), writer, socketPath: "/tmp/x.sock" })
  const record = (id: string) => writer.current().stations[0]!.sessions.find((session) => session.id === id)!
  const boardsOf = (id: string): BoardsRecord => (record(id).run as unknown as { boards?: BoardsRecord }).boards ?? {}
  const mailOf = (id: string) => record(id).mail?.messages ?? []
  const askOf = (id: string): SessionAsk => record("s1").asks.find((ask) => ask.id === id)!
  const first = await host.agentVerbs("s1", TOKEN_A).ask({ context: "Choosing storage", questions: [question("Which database?")], waits: true })
  const second = await host.agentVerbs("s1", TOKEN_A).ask({ context: "Choosing a cache", questions: [question("Which cache?")], waits: false, assumption: "Postgres" })
  const board = Object.keys(boardsOf("s1"))[0]!
  await host.boards.patch({ session: "s1", board, expectedRevision: boardsOf("s1")[board]!.revision, ops: [{ op: "add", shape: { id: "note", kind: "rect", x: -400, y: 0, w: 120, h: 40, text: "B" } }] }, PERSON)
  await host.boards.patch({ session: "s1", board, ops: [{ op: "link", id: "note", session: "s2" }] }, PERSON)
  const comment = (id: string, body: string) =>
    host.boardComments.draft({ session: "s1", board, id, target: { shape: "note", at: { x: -380, y: 10 } }, body }, PERSON)
  const answer = (ask: string, values: string[]) => host.boardComments.draft({ session: "s1", board, answer: { ask, values } }, PERSON)
  const draftsOf = () => (boardsOf("s1")[board]!.comments ?? []).filter((entry) => entry.state === "draft")
  return { host, writer, board, first: first.ask, second: second.ask, record, boardsOf, mailOf, askOf, comment, answer, draftsOf }
}

test("answers to two asks and a comment to a linked session draft without mail; one send gives each recipient one message and records both answers delivered", async () => {
  const { host, board, first, second, mailOf, askOf, comment, answer, draftsOf } = await world()
  await answer(first, ["SQLite"])
  await answer(second, ["Redis"])
  await comment("c-1", "Take this note on")
  expect(draftsOf().map((entry) => entry.answer?.ask ?? entry.id)).toEqual([first, second, "c-1"])
  expect(mailOf("s1")).toEqual([])
  expect(mailOf("s2")).toEqual([])
  expect(askOf(first).answer).toBeNull()

  const sent = await host.boardComments.send({ session: "s1", board, to: "s2" }, PERSON)

  expect(sent.kept).toEqual([])
  expect(mailOf("s1")).toHaveLength(1)
  const toAsker = mailOf("s1")[0]!.body
  expect(toAsker).toContain(`[tend answer] ${first}`)
  expect(toAsker).toContain("1. Which database? → SQLite")
  expect(toAsker).toContain(`[tend answer] ${second}`)
  expect(toAsker).toContain("1. Which cache? → Redis")
  expect(toAsker).toContain("You went on assuming: Postgres.")
  expect(toAsker).not.toContain("Take this note on")
  expect(mailOf("s1")[0]!.meta.delivery).toBe("steer")
  expect(mailOf("s2")).toHaveLength(1)
  expect(mailOf("s2")[0]!.body).toStartWith(TEND_BOARD_COMMENTS_HEADER)
  expect(mailOf("s2")[0]!.body).toContain("Take this note on")
  expect(mailOf("s2")[0]!.body).not.toContain("[tend answer]")
  expect(askOf(first).answer).toMatchObject({ values: ["SQLite"], by: { kind: "person" }, delivery: { kind: "delivered" } })
  expect(askOf(second).answer).toMatchObject({ values: ["Redis"], delivery: { kind: "delivered" } })
  expect(draftsOf()).toEqual([])
})

test("a comment sent to the asker rides in the same message, after its answers", async () => {
  const { host, board, first, mailOf, comment, answer } = await world()
  await answer(first, ["SQLite"])
  await comment("c-1", "And look at this")
  await host.boardComments.send({ session: "s1", board, to: "s1" }, PERSON)
  expect(mailOf("s1")).toHaveLength(1)
  const body = mailOf("s1")[0]!.body
  expect(body).toStartWith(`[tend answer] ${first}`)
  expect(body.indexOf(TEND_BOARD_COMMENTS_HEADER)).toBeGreaterThan(body.indexOf("Which database? → SQLite"))
  expect(body).toContain("And look at this")
})

test("answers alone send without naming a recipient, and an answer draft is rewritten in place", async () => {
  const { host, board, first, mailOf, askOf, answer, draftsOf } = await world()
  await answer(first, ["SQLite"])
  await answer(first, ["Postgres"])
  expect(draftsOf()).toHaveLength(1)
  expect(draftsOf()[0]!.answer).toEqual({ ask: first, values: ["Postgres"] })
  await host.boardComments.send({ session: "s1", board }, PERSON)
  expect(askOf(first).answer!.values).toEqual(["Postgres"])
  expect(mailOf("s1")).toHaveLength(1)
})

test("a comment draft still needs a recipient to send", async () => {
  const { host, board, comment, mailOf } = await world()
  await comment("c-1", "Who gets this?")
  await expect(host.boardComments.send({ session: "s1", board }, PERSON)).rejects.toThrow("names the session")
  expect(mailOf("s1")).toEqual([])
})

test("answer drafts are the person's alone: no board read or comment list shows them to an agent", async () => {
  const { host, board, first, answer } = await world()
  await answer(first, ["Lighthouse words"])
  const listed = await host.boardComments.list({ session: "s1", board, state: "all" }, AGENT_A)
  expect(listed.boards[board]!.comments).toEqual([])
  const linked = await host.boardComments.list({ session: "s1", board, state: "all" }, AGENT_B)
  expect(linked.boards[board]!.comments).toEqual([])
  const read = await host.boards.read({ session: "s1", board }, AGENT_A)
  expect(JSON.stringify(read)).not.toContain("Lighthouse words")
  await expect(host.boardComments.draft({ session: "s1", board, answer: { ask: first, values: ["mine"] } }, AGENT_A)).rejects.toThrow("Only the person")
})

test("the asker withdrawing drops the answer drafted for it, and the board shows it withdrawn", async () => {
  const { host, board, first, boardsOf, mailOf, answer, draftsOf } = await world()
  await answer(first, ["SQLite"])
  await host.agentVerbs("s1", TOKEN_A).withdrawAsk({ ask: first, why: "Found it in the docs" })
  expect(draftsOf()).toEqual([])
  const widget = boardsOf("s1")[board]!.shapes.find((shape) => shape.id === ASKS_WIDGET_SHAPE)!
  expect(widget.kind === "html" ? widget.html : "").toContain("withdrawn")
  await expect(host.boardComments.send({ session: "s1", board }, PERSON)).rejects.toThrow("no draft to send")
  expect(mailOf("s1")).toEqual([])
})

test("when delivery to one recipient fails its drafts stay drafts, and the asker's answers still go", async () => {
  const { host, writer, board, first, mailOf, askOf, comment, answer, draftsOf } = await world()
  await answer(first, ["SQLite"])
  await comment("c-1", "For B")
  await writer.write((document) => ({
    ...document,
    stations: document.stations.map((station) => ({ ...station, sessions: station.sessions.filter((session) => session.id !== "s2") })),
  }))
  const sent = await host.boardComments.send({ session: "s1", board, to: "s2" }, PERSON)
  expect(sent.sent).toEqual([expect.stringContaining("ask")])
  expect(sent.kept).toEqual([{ to: "s2", comments: ["c-1"], detail: expect.stringContaining("s2") }])
  expect(mailOf("s1")).toHaveLength(1)
  expect(askOf(first).answer!.delivery.kind).toBe("delivered")
  expect(draftsOf().map((entry) => entry.id)).toEqual(["c-1"])
})

test("a sign-in ask on the board is never drafted, and no draft holds its code", async () => {
  const { writer, record, answer } = await world()
  const secret: SessionAsk = {
    id: "ask:sign-in",
    askedAt: "2026-10-28T16:00:00.000Z",
    raisedBy: { kind: "tend", purpose: { kind: "sign-in", machine: "local", program: "claude-code", account: "default" } },
    context: "Sign in again",
    questions: [{ question: "Paste the code", options: [], answer: { kind: "secret" } }],
    wait: { waits: true },
    answer: null,
  }
  await writer.write((document) => ({
    ...document,
    stations: document.stations.map((station) => ({ ...station, sessions: station.sessions.map((session) => (session.id === "s1" ? { ...session, asks: [...session.asks, secret] } : session)) })),
  }))
  await expect(answer("ask:sign-in", ["CODE-123"])).rejects.toThrow("sent at once")
  expect(JSON.stringify(record("s1"))).not.toContain("CODE-123")
})

test("the open questions list names the board a question sits on and which answers wait there as drafts", async () => {
  const { writer, board, first, second, answer } = await world()
  await answer(first, ["SQLite"])
  const [listed] = openAskSessionsOf(writer.current()).filter((session) => session.id === "s1")
  expect(listed!.board).toEqual({ id: board, name: "Board 1", drafted: [first] })
  expect(listed!.asks.map((ask) => ask.id)).toEqual([first, second])
})
