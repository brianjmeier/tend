import { afterEach, beforeEach, expect, test } from "bun:test"
import { rm } from "node:fs/promises"
import { join } from "node:path"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { projectSnapshot, type SessionRecord } from "../state/state-document"
import { openStateWriter } from "../state/state-writer"
import { tendyIn, withEachTendy, withoutTendy } from "../state/tendies"
import { stateDocumentOf, stationRecordOf } from "../test-support/documents"
import { testIds } from "../test-support/ids"
import { createSessionHost } from "./session-host"
import { openSessionGrantStore } from "./grant-store"
import { readFile } from "node:fs/promises"
import { ASK_TEXTS_INLINE, askAnswerBody, askUnhandled, createSessionAsks } from "./session-asks"
import { asksWidgetHtmlOf } from "./asks-widget"
import { openAskSessionsOf } from "./open-asks"
import { createMachineFileStore } from "../machines/machine-files"
import { PLENTY_OF_FREE_STORAGE } from "../conversations/test-support/conversation-host-world"
import { longPreviewOf } from "../../../../packages/protocol/src/long-message"
import type { SessionAsk } from "../../../../packages/protocol/src/session-ask"
import type { BoardsRecord } from "../../../../packages/boards/src/board-geometry"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import type { TendBoardSession } from "../../../../packages/protocol/src/client"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

let runtime: DaemonRuntime
const directories: string[] = []
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(async () => {
  await runtime.dispose()
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

const TOKEN = "a".repeat(32)

const world = async () => {
  const root = await temporary.create("tend-session-asks-")
  directories.push(root)
  const sessionOf = (id: string, callsign: string, displayName: string): SessionRecord => ({
    id,
    callsign,
    identityRevision: 0,
    displayName,
    alive: true,
    machine: "local",
    terminal: "fake",
    terminalSessionId: null,
    token: TOKEN,
    launch: { executable: "sh", cwd: root },
    card: { station: null, agent: null },
    asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
    run: {
      kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
      program: "pi",
      sessionFile: "/state/s1.jsonl",
      summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 },
    },
  })
  const session = sessionOf("s1", "quiet-otter", "Worker")
  const clock = testClock({ startsAt: Date.parse("2026-10-21T14:02:00.000Z") })
  const writer = await openStateWriter({ now: clock.now, scope: runtime.scope("writer"), stateDirectory: join(root, "state") })
  await writer.write((document) => stateDocumentOf({
    ...document,
    stations: [
      { ...stationRecordOf("workers", { title: "Workers" }), sessions: [session, sessionOf("lead", "calm-heron", "Lead")] },
      { ...stationRecordOf("elsewhere", { title: "Elsewhere" }), sessions: [sessionOf("away", "far-crane", "Away")] },
    ],
  }))
  const grantStore = await openSessionGrantStore({ id: testIds(0), path: join(root, "grants.json") })
  await grantStore.mint({ issuer: "workers", sessionId: "lead", for: "user", resources: ["@action"], operations: ["actions.workers.answer"], epoch: "lead-1" })
  const host = createSessionHost({ grantStore, launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: testIds(0), clock, scope: runtime.scope("services"), writer, socketPath: "/tmp/x.sock" })
  const files = createMachineFileStore({ timers: clock.timers, now: clock.now, randomId: testIds(100), availableBytes: PLENTY_OF_FREE_STORAGE,
    scope: runtime.scope("services"), machineId: "local", directory: join(root, "files") })
  await files.start()
  host.wireMachineFiles(files)
  const fileText = async (file: { readonly type: "file"; readonly machine: string; readonly id: string; readonly name: string; readonly mimeType: string; readonly sizeBytes: number }) =>
    readFile(await files.resolve(file), "utf8")
  const stored = () => tendyIn(writer.current(), "s1")!.session
  const wired = (): TendBoardSession => projectSnapshot(writer.current()).stations[0]!.sessions[0] as unknown as TendBoardSession
  const mailed = () => (stored().mail?.messages ?? []).map((message) => message.body)
  return { root, writer, host, grantStore, stored, wired, mailed, fileText, workers: host.verbsFor("workers"), elsewhere: host.verbsFor("elsewhere") }
}

const question = { question: "Which database?", options: [{ label: "Postgres", consequence: "Keeps joins" }, { label: "SQLite", consequence: "Single file" }] }

test("an ask that does not wait is stored, answers at once with its assumption, and never needs the person", async () => {
  const { host, stored, wired } = await world()
  const answer = await host.agentVerbs("s1", TOKEN).ask({ context: "Choosing storage", questions: [question], waits: false, assumption: "Postgres" })
  expect(answer.message).toBe(`Asked (${answer.ask}). Go on assuming: Postgres. When the answer arrives, check the work that relied on it.`)
  expect(stored().asks.map((ask) => ask.id)).toEqual([answer.ask])
  expect(wired().conversation!.asks).toEqual({ waiting: 0, open: 1 })
})

test("an ask that waits makes the session need the person", async () => {
  const { host, wired } = await world()
  const answer = await host.agentVerbs("s1", TOKEN).ask({ context: "Choosing storage", questions: [question], waits: true })
  expect(answer.message).toBe(`Asked (${answer.ask}). Finish what does not depend on the answer, then end your turn. The answer arrives as a message.`)
  expect(wired().conversation!.asks).toEqual({ waiting: 1, open: 1 })
})

test("the person's answer reaches the agent once, as one steered message, and a retry sends nothing new", async () => {
  const { host, stored, wired, mailed } = await world()
  const agent = host.agentVerbs("s1", TOKEN)
  const user = host.userVerbs()
  const waits = await agent.ask({ context: "Choosing storage", questions: [question, { question: "Name?", options: [] }], waits: true })
  await user.answerAsk("s1", { ask: waits.ask, values: ["Postgres", "orders"], source: { kind: "verb" } })
  expect(mailed()).toEqual([
    `[tend answer] ${waits.ask} — asked 14:02 UTC, while: Choosing storage\n1. Which database? → Postgres\n2. Name? → orders\nCheck the work since then that relied on this, redo what the answer changes, and say what changed.`,
  ])
  expect(stored().asks[0]!.answer!.delivery.kind).toBe("delivered")
  expect(wired().conversation!.asks).toEqual({ waiting: 0, open: 0 })
  await user.answerAsk("s1", { ask: waits.ask, values: ["Postgres", "orders"], source: { kind: "verb" } })
  expect(mailed()).toHaveLength(1)
  await expect(user.answerAsk("s1", { ask: waits.ask, values: ["SQLite", "orders"], source: { kind: "verb" } })).rejects.toThrow("was already answered with other words.")
})

test("an ask that went on assuming says so in its answer", async () => {
  const { host, mailed } = await world()
  const asked = await host.agentVerbs("s1", TOKEN).ask({ context: "Choosing storage", questions: [question], waits: false, assumption: "Postgres" })
  await host.userVerbs().answerAsk("s1", { ask: asked.ask, values: ["SQLite"], source: { kind: "verb" } })
  expect(mailed()).toEqual([
    `[tend answer] ${asked.ask} — asked 14:02 UTC, while: Choosing storage\n1. Which database? → SQLite\nYou went on assuming: Postgres.\nCheck the work since then that relied on this, redo what the answer changes, and say what changed.`,
  ])
})

test("an ask keeps 1500 characters of what the agent was doing and names the work that relies on its assumption; the answer says what to recheck", async () => {
  const { host, stored, mailed } = await world()
  const doing = "c".repeat(1500)
  const asked = await host.agentVerbs("s1", TOKEN).ask({ context: doing, questions: [question], waits: false, assumption: "Postgres", reliesOn: ["slice 2", "PR #12"] })
  expect(stored().asks[0]).toMatchObject({ context: doing, reliesOn: ["slice 2", "PR #12"] })
  await host.userVerbs().answerAsk("s1", { ask: asked.ask, values: ["SQLite"], source: { kind: "verb" } })
  expect(mailed()).toEqual([
    `[tend answer] ${asked.ask} — asked 14:02 UTC, while: ${doing}\n1. Which database? → SQLite\nYou went on assuming: Postgres.\nRecheck:\n- slice 2\n- PR #12\nRedo what the answer changes, and say what changed.`,
  ])
})

test("an option's reasoning of 346 characters over several lines is asked whole, and an answer in two lines reaches the agent intact", async () => {
  const { host, stored, mailed } = await world()
  const reasoning = `Keeps the lease per worker.\n${"r".repeat(318)}`
  expect(reasoning.length).toBe(346)
  const asked = await host.agentVerbs("s1", TOKEN).ask({ context: "Picking the lease model for THE-6172", questions: [{ question: "Which lease?", options: [{ label: "Per worker", consequence: reasoning }] }], waits: true })
  expect(stored().asks[0]!.questions[0]!.options[0]!.consequence).toBe(reasoning)
  await host.userVerbs().answerAsk("s1", { ask: asked.ask, values: ["line one\nline two"], source: { kind: "verb" } })
  expect(mailed()[0]).toContain("1. Which lease? → line one\nline two")
})

test("an ask without reliesOn stores none, and a short ask keeps no files", async () => {
  const { host, stored } = await world()
  await host.agentVerbs("s1", TOKEN).ask({ context: "c", questions: [question], waits: false, assumption: "a", reliesOn: [] })
  expect("reliesOn" in stored().asks[0]!).toBe(false)
  expect("files" in stored().asks[0]!).toBe(false)
})

test("an ask with a 5,000-character consequence and 3,000 characters of what the agent was doing is asked, kept as previews with the full text in files", async () => {
  const { host, stored, fileText } = await world()
  const consequence = `Keeps the lease per worker.\n${"r".repeat(4972)}`
  const context = "c".repeat(3000)
  const asked = await host.agentVerbs("s1", TOKEN).ask({ context, questions: [{ question: "Which lease?", options: [{ label: "Per worker", consequence }, { label: "Shared", consequence: "One lease" }] }], waits: true })
  const ask = stored().asks[0]!
  expect(ask.id).toBe(asked.ask)
  expect(ask.context).toBe(longPreviewOf(context))
  expect(ask.questions[0]!.options.map((option) => option.consequence)).toEqual([longPreviewOf(consequence), "One lease"])
  expect(Object.keys(ask.files!).sort()).toEqual(["context", "q1.o1.consequence"])
  expect(await fileText(ask.files!.context!)).toBe(context)
  expect(await fileText(ask.files!["q1.o1.consequence"]!)).toBe(consequence)
})

test("a 10,000-character answer in the person's own words reaches the asking agent whole with what it was doing echoed, and is kept as a preview and a file", async () => {
  const { host, stored, mailed, fileText } = await world()
  const context = "c".repeat(3000)
  const words = `First, ${"w".repeat(9993)}`
  const asked = await host.agentVerbs("s1", TOKEN).ask({ context, questions: [{ question: "How should the lease work?", options: [] }], waits: false, assumption: "a".repeat(2500) })
  await host.userVerbs().answerAsk("s1", { ask: asked.ask, values: [words], source: { kind: "verb" } })
  expect(mailed()).toEqual([
    `[tend answer] ${asked.ask} — asked 14:02 UTC, while: ${context}\n1. How should the lease work? → ${words}\nYou went on assuming: ${"a".repeat(2500)}.\nCheck the work since then that relied on this, redo what the answer changes, and say what changed.`,
  ])
  const answer = stored().asks[0]!.answer!
  expect(answer.values).toEqual([longPreviewOf(words)])
  expect(await fileText(stored().asks[0]!.files!["answer.1"]!)).toBe(words)
  await host.userVerbs().answerAsk("s1", { ask: asked.ask, values: [words], source: { kind: "verb" } })
  expect(mailed()).toHaveLength(1)
  await expect(host.userVerbs().answerAsk("s1", { ask: asked.ask, values: [`${words}!`], source: { kind: "verb" } })).rejects.toThrow("was already answered with other words.")
})

test("the open control of a long field gives the file on the session's machine; a short field has none", async () => {
  const { host, stored, fileText } = await world()
  const asked = await host.agentVerbs("s1", TOKEN).ask({ context: "c".repeat(3000), questions: [question], waits: true })
  const opened = await host.userVerbs().askOpen("s1", asked.ask, "context")
  expect(opened).toEqual({ file: { machine: "local", path: expect.any(String) } })
  expect("file" in opened && await readFile(opened.file.path, "utf8")).toBe(await fileText(stored().asks[0]!.files!.context!))
  await expect(host.userVerbs().askOpen("s1", asked.ask, "q1.question")).rejects.toThrow("That question keeps no longer text there.")
})

test("asks that break the limits refuse in words and store nothing", async () => {
  const { host, stored } = await world()
  const agent = host.agentVerbs("s1", TOKEN)
  await expect(agent.ask({ context: "c", questions: [question], waits: false })).rejects.toThrow("assumption must be words.")
  await expect(agent.ask({ context: "c", questions: [question], waits: true, assumption: "x" })).rejects.toThrow("An ask that waits names no assumption")
  await expect(agent.ask({ context: "c", questions: [], waits: true })).rejects.toThrow("An ask holds 1 to 5 questions.")
  await expect(agent.ask({ context: "c", questions: Array.from({ length: 6 }, () => question), waits: true })).rejects.toThrow("An ask holds 1 to 5 questions.")
  await expect(agent.ask({ context: "c", questions: [{ ...question, options: Array.from({ length: 7 }, () => question.options[0]!) }], waits: true })).rejects.toThrow("at most 6.")
  await expect(agent.ask({ context: "c", questions: [question], waits: false, assumption: "a", reliesOn: Array.from({ length: 11 }, () => "slice") })).rejects.toThrow("reliesOn names at most 10 pieces of work.")
  await expect(agent.ask({ context: "c", questions: [question], waits: false, assumption: "a", reliesOn: "slice 2" })).rejects.toThrow("reliesOn lists the work that relies on the assumption")
  expect(stored().asks).toEqual([])
})

const PLAN_BOARD = { plan: { revision: 1, shapes: [{ id: "parse", kind: "rect", x: 0, y: 0, w: 100, h: 40 }, { id: "doc", kind: "html", x: 0, y: 100, w: 600, h: 400, html: "<h1 id='intro'>Hi</h1>" }] } } satisfies BoardsRecord

const withPlanBoard = (session: SessionRecord): SessionRecord => session.id !== "s1" || session.run?.kind !== "conversation" ? session : {
  ...session,
  run: { ...session.run, boards: PLAN_BOARD },
} as SessionRecord

test("an ask about a thing on one of the session's boards is kept with it and listed open", async () => {
  const { host, writer, stored } = await world()
  await writer.write((document) => withEachTendy(document, withPlanBoard))
  const agent = host.agentVerbs("s1", TOKEN)
  await agent.ask({ context: "c", questions: [question], waits: true, about: { board: "plan", shape: "doc", element: "intro" } })
  await agent.ask({ context: "c", questions: [question], waits: true, about: { board: "plan", shape: "parse" } })
  expect(stored().asks.map((ask) => ask.about)).toEqual([{ board: "plan", shape: "doc", element: "intro" }, { board: "plan", shape: "parse", element: null }])
  expect(openAskSessionsOf(writer.current()).find((session) => session.id === "s1")!.asks.map((ask) => ask.about)).toEqual(stored().asks.map((ask) => ask.about))
})

test("an ask about a board, shape or element the session does not have refuses in words and keeps nothing", async () => {
  const { host, writer, stored } = await world()
  await writer.write((document) => withEachTendy(document, withPlanBoard))
  const agent = host.agentVerbs("s1", TOKEN)
  const asked = { context: "c", questions: [question], waits: true }
  await expect(agent.ask({ ...asked, about: { board: "nope", shape: "doc" } })).rejects.toThrow('This session has no board "nope"; its boards are plan.')
  await expect(agent.ask({ ...asked, about: { board: "plan", shape: "nope" } })).rejects.toThrow('The board "plan" has no shape "nope".')
  await expect(agent.ask({ ...asked, about: { board: "plan", shape: "parse", element: "intro" } })).rejects.toThrow('The shape "parse" is not a doc; an element is named inside an html shape.')
  await expect(agent.ask({ ...asked, about: { board: "plan", shape: "doc", element: "gone" } })).rejects.toThrow('The doc "doc" has no element "gone".')
  expect(stored().asks).toEqual([])
})

test("an agent's question cannot ask for a secret", async () => {
  const { host, stored } = await world()
  await expect(host.agentVerbs("s1", TOKEN).ask({ context: "c", questions: [{ ...question, answer: { kind: "secret" } }], waits: true })).rejects.toThrow("Question 1 is answered in words; leave out answer.")
  expect(stored().asks).toEqual([])
})

test("an answer needs one value per question, and only the right credential asks", async () => {
  const { host } = await world()
  const asked = await host.agentVerbs("s1", TOKEN).ask({ context: "c", questions: [question], waits: true })
  await expect(host.userVerbs().answerAsk("s1", { ask: asked.ask, values: [], source: { kind: "verb" } })).rejects.toThrow("has 1 question; answer each with one value.")
  await expect(host.userVerbs().answerAsk("s1", { ask: "ask:none", values: ["x"], source: { kind: "verb" } })).rejects.toThrow("That question is no longer open.")
  await expect(host.agentVerbs("s1", "b".repeat(32)).ask({ context: "c", questions: [question], waits: true })).rejects.toThrow("The Tend session credential is invalid.")
})

test("only the last twenty answered asks are kept, and open ones never drop", async () => {
  const { host, stored } = await world()
  const agent = host.agentVerbs("s1", TOKEN)
  const open = await agent.ask({ context: "c", questions: [question], waits: false, assumption: "a" })
  for (let n = 0; n < 22; n += 1) {
    const asked = await agent.ask({ context: "c", questions: [question], waits: false, assumption: "a" })
    await host.userVerbs().answerAsk("s1", { ask: asked.ask, values: ["Postgres"], source: { kind: "verb" } })
  }
  expect(stored().asks.filter((ask) => ask.answer !== null)).toHaveLength(20)
  expect(stored().asks.some((ask) => ask.id === open.ask)).toBe(true)
})

test("an answer stranded at pending is sent by the person's retry, once", async () => {
  const sent: string[] = []
  let session = { id: "s1", asks: [] as SessionAsk[] } as unknown as SessionRecord
  let crash = true
  const asks = createSessionAsks({
    read: () => session,
    patch: async (_id, change) => { session = change(session) },
    now: () => "2026-10-21T14:02:00.000Z",
    mintId: () => "1",
    redraw: async () => undefined,
    texts: () => ASK_TEXTS_INLINE,
    handlers: {
      agent: {
        ...askUnhandled("agent"),
        accepts: () => undefined,
        deliver: async ({ ask, values, by }) => {
          if (crash) { crash = false; throw new Error("down") }
          sent.push(askAnswerBody(ask, values, by))
        },
      },
      station: askUnhandled("station"),
      tend: askUnhandled("tend"),
    },
  })
  const asked = await asks.askAsAgent("s1", { context: "c", questions: [question], waits: true })
  await expect(asks.answer("s1", asked.ask, ["Postgres"], { kind: "person" })).rejects.toThrow("down")
  expect(session.asks[0]!.answer!.delivery.kind).toBe("failed")
  session = { ...session, asks: [{ ...session.asks[0]!, answer: { ...session.asks[0]!.answer!, delivery: { kind: "pending" } } }] } as unknown as SessionRecord
  await asks.answer("s1", asked.ask, ["Postgres"], { kind: "person" })
  await asks.answer("s1", asked.ask, ["Postgres"], { kind: "person" })
  expect(sent).toHaveLength(1)
  expect(session.asks[0]!.answer!.delivery.kind).toBe("delivered")
})

test("an answer longer than 16 KiB is delivered whole, not refused", async () => {
  const { host, stored, mailed } = await world()
  const long = "x".repeat(4000)
  const many = await host.agentVerbs("s1", TOKEN).ask({ context: "c".repeat(600), questions: Array.from({ length: 5 }, () => ({ question: "q".repeat(600), options: [] })), waits: true })
  await host.userVerbs().answerAsk("s1", { ask: many.ask, values: Array.from({ length: 5 }, () => long), source: { kind: "verb" } })
  expect(stored().asks.find((ask) => ask.id === many.ask)!.answer!.delivery.kind).toBe("delivered")
  expect(new TextEncoder().encode(mailed()[0]!).byteLength).toBeGreaterThan(16 * 1024)
  expect(mailed()[0]!.split(long)).toHaveLength(6)
})

test("answering an old open ask after twenty newer answers keeps it and delivers", async () => {
  const { host, stored, mailed } = await world()
  const agent = host.agentVerbs("s1", TOKEN)
  const old = await agent.ask({ context: "c", questions: [question], waits: false, assumption: "a" })
  for (let n = 0; n < 21; n += 1) {
    const asked = await agent.ask({ context: "c", questions: [question], waits: false, assumption: "a" })
    await host.userVerbs().answerAsk("s1", { ask: asked.ask, values: ["Postgres"], source: { kind: "verb" } })
  }
  await host.userVerbs().answerAsk("s1", { ask: old.ask, values: ["SQLite"], source: { kind: "verb" } })
  expect(stored().asks.find((ask) => ask.id === old.ask)!.answer!.delivery.kind).toBe("delivered")
  expect(mailed().at(-1)).toContain(old.ask)
  expect(stored().asks.filter((ask) => ask.answer !== null)).toHaveLength(20)
})

const askRequest = { context: "Moving the ledger", questions: [question], waits: true }
const double = { kind: "session" as const, sessionId: "lead" }

test("a station raises an ask on a session it holds, and not on one another station holds", async () => {
  const { stored, wired, workers, elsewhere } = await world()
  const raised = await workers.ask("s1", askRequest)
  expect(raised.raisedBy).toEqual({ kind: "station", stationId: "workers" })
  expect(stored().asks.map((ask) => ask.id)).toEqual([raised.id])
  expect(wired().conversation!.asks).toEqual({ waiting: 1, open: 1 })
  await expect(elsewhere.ask("s1", askRequest)).rejects.toThrow('The session "s1" belongs to "workers"')
  expect(stored().asks).toHaveLength(1)
})

test("the person's answer to a station's ask reaches the asking session as the same steered message", async () => {
  const { stored, mailed, workers, host } = await world()
  const raised = await workers.ask("s1", askRequest)
  await host.userVerbs().answerAsk("s1", { ask: raised.id, values: ["SQLite"], source: { kind: "verb" } })
  expect(mailed()).toEqual([
    `[tend answer] ${raised.id} — asked 14:02 UTC, while: Moving the ledger\n1. Which database? → SQLite\nCheck the work since then that relied on this, redo what the answer changes, and say what changed.`,
  ])
  expect(stored().asks[0]!.answer!.by).toEqual({ kind: "person" })
})

test("the person's double answers an agent's ask: the agent hears who answered, and the widget says so", async () => {
  const { writer, host, stored, mailed, workers } = await world()
  const asked = await host.agentVerbs("s1", TOKEN).ask(askRequest)
  await workers.answerAsk("s1", { ask: asked.ask, values: ["SQLite"], by: double })
  expect(mailed()).toEqual([
    `[tend answer] ${asked.ask} — asked 14:02 UTC, while: Moving the ledger\n1. Which database? → SQLite\nAnswered by Lead for the person.\nCheck the work since then that relied on this, redo what the answer changes, and say what changed.`,
  ])
  expect(stored().asks[0]!.answer!.by).toEqual({ ...double, name: "Lead" })
  expect(asksWidgetHtmlOf(stored().asks)).toContain("answered by Lead")
  await writer.write((document) => withoutTendy(document, "lead"))
  const later = await host.agentVerbs("s1", TOKEN).ask(askRequest)
  expect(stored().asks.map((ask) => ask.id)).toContain(later.ask)
  expect(asksWidgetHtmlOf(stored().asks)).toContain("answered by Lead")
  await host.userVerbs().answerAsk("s1", { ask: later.ask, values: ["Postgres"], source: { kind: "verb" } })
  await host.userVerbs().answerAsk("s1", { ask: asked.ask, values: ["SQLite"], source: { kind: "verb" } }).catch(() => undefined)
  expect(stored().asks[0]!.answer!.delivery.kind).toBe("delivered")
})

test("the double is refused on a station's ask and on a Tend question, and a station cannot answer as the person", async () => {
  const { host, stored, mailed, workers, elsewhere } = await world()
  const raised = await workers.ask("s1", askRequest)
  await expect(workers.answerAsk("s1", { ask: raised.id, values: ["SQLite"], by: double })).rejects.toThrow("Only the person answers this question.")
  const agent = await host.agentVerbs("s1", TOKEN).ask(askRequest)
  await expect(workers.answerAsk("s1", { ask: agent.ask, values: ["SQLite"], by: { kind: "person" } } as never)).rejects.toThrow("Only the person answers this question.")
  await expect(elsewhere.answerAsk("s1", { ask: agent.ask, values: ["SQLite"], by: double })).rejects.toThrow('belongs to "workers"')
  expect(stored().asks.every((ask) => ask.answer === null)).toBe(true)
  expect(mailed()).toEqual([])
})

test("the answerer must hold the grant the action gate admits it by: a session with none, one granted by a station other than its own, and the asking session itself are refused; a granted session of another station succeeds", async () => {
  const { host, stored, grantStore, workers } = await world()
  const asked = await host.agentVerbs("s1", TOKEN).ask(askRequest)
  const away = { kind: "session" as const, sessionId: "away" }
  const answer = (by: { kind: "session"; sessionId: string }) => workers.answerAsk("s1", { ask: asked.ask, values: ["SQLite"], by })
  await expect(answer(away)).rejects.toThrow("holds no grant")
  await expect(answer({ kind: "session", sessionId: "nobody" })).rejects.toThrow()
  await grantStore.mint({ issuer: "workers", sessionId: "away", for: "user", resources: ["@action"], operations: ["actions.workers.answer"], epoch: "e1" })
  await expect(answer(away)).rejects.toThrow("holds no grant")
  await grantStore.mint({ issuer: "workers", sessionId: "s1", for: "user", resources: ["@action"], operations: ["actions.workers.answer"], epoch: "e3" })
  await expect(answer({ kind: "session", sessionId: "s1" })).rejects.toThrow("does not answer its own question")
  expect(stored().asks[0]!.answer).toBeNull()
  await grantStore.mint({ issuer: "elsewhere", sessionId: "away", for: "user", resources: ["@action"], operations: ["actions.workers.answer"], epoch: "e4" })
  await answer(away)
  expect(stored().asks[0]!.answer!.by).toEqual({ ...away, name: "Away" })
})

test("a long answer racing another long answer with the same opening is refused, not taken as the same words", async () => {
  const sent: string[] = []
  let session = { id: "s1", asks: [] as SessionAsk[] } as unknown as SessionRecord
  let rival: SessionAsk["answer"] = null
  const kept = new Map<string, string>()
  const asks = createSessionAsks({
    read: () => session,
    patch: async (_id, change) => {
      if (rival !== null) session = { ...session, asks: session.asks.map((ask) => ({ ...ask, answer: rival })) } as unknown as SessionRecord
      session = change(session)
    },
    now: () => "2026-10-21T14:02:00.000Z",
    mintId: () => String(kept.size + 1),
    redraw: async () => undefined,
    texts: () => ({
      keep: async (_sessionId, { field, text }) => {
        kept.set(field, text)
        return { type: "file", machine: "local", id: `${field}.txt`, name: `${field}.txt`, mimeType: "text/plain", sizeBytes: text.length }
      },
      read: async (file) => kept.get(file.id.replace(/\.txt$/, "")) ?? "",
      pathOf: async (file) => `/files/${file.id}`,
    }),
    handlers: {
      agent: { ...askUnhandled("agent"), accepts: () => undefined, deliver: async ({ values }) => { sent.push(values[0]!) } },
      station: askUnhandled("station"),
      tend: askUnhandled("tend"),
    },
  })
  const asked = await asks.askAsAgent("s1", { context: "c", questions: [{ question: "How?", options: [] }], waits: true })
  const opening = "o".repeat(2500)
  rival = { at: "2026-10-21T14:03:00.000Z", by: { kind: "person" }, values: [`${opening.slice(0, 599)}…`], delivery: { kind: "pending" } }
  await expect(asks.answer("s1", asked.ask, [`${opening} mine`], { kind: "person" })).rejects.toThrow("was already answered with other words.")
  expect(sent).toEqual([])
})

test("the asker withdraws its own open ask: it leaves Questions, its history says why, and no answer is mailed", async () => {
  const { host, stored, wired, mailed, workers } = await world()
  const raised = await workers.ask("s1", askRequest)
  const asked = await host.agentVerbs("s1", TOKEN).ask(askRequest)
  await workers.withdrawAsk("s1", { ask: raised.id, why: "no longer needed: a reviewer is requested" })
  await host.agentVerbs("s1", TOKEN).withdrawAsk({ ask: asked.ask, why: "no longer needed: settled in chat" })
  expect(stored().asks.map((ask) => ask.answer?.by)).toEqual([{ kind: "asker" }, { kind: "asker" }])
  expect(stored().asks[0]!.answer!.values).toEqual(["no longer needed: a reviewer is requested"])
  expect(wired().conversation!.asks).toEqual({ waiting: 0, open: 0 })
  const html = asksWidgetHtmlOf(stored().asks)
  expect(html).toContain("<h1>Questions <span class=\"tend-chip\">0 open</span></h1>")
  expect(html).toContain("withdrawn")
  expect(html).toContain("no longer needed: a reviewer is requested")
  expect(mailed()).toEqual([])
})

test("another agent session closes an open ask with a why: it leaves Questions, its history names who and why, and the asker is told who closed it", async () => {
  const { host, stored, wired, mailed } = await world()
  const asked = await host.agentVerbs("s1", TOKEN).ask(askRequest)
  await host.agentVerbs("lead", TOKEN).withdrawAsk({ ask: asked.ask, why: "stale: the PR it asked about merged" })
  expect(stored().asks[0]!.answer!.by).toEqual({ kind: "closed", closedBy: { sessionId: "lead", callsign: "calm-heron" }, why: "stale: the PR it asked about merged", elsewhere: false })
  expect(wired().conversation!.asks).toEqual({ waiting: 0, open: 0 })
  expect(mailed()).toEqual([`[tend answer] ${asked.ask} — asked 14:02 UTC, while: Moving the ledger\nClosed by calm-heron: stale: the PR it asked about merged`])
  expect(asksWidgetHtmlOf(stored().asks)).toContain("closed by calm-heron")
})

test("another agent session closes an open ask with the answer the person gave elsewhere, and the asker receives it as the answer", async () => {
  const { host, stored, mailed } = await world()
  const asked = await host.agentVerbs("s1", TOKEN).ask(askRequest)
  await host.agentVerbs("lead", TOKEN).withdrawAsk({ ask: asked.ask, why: "Brian answered in chat", answeredElsewhere: "SQLite" })
  expect(stored().asks[0]!.answer!.values).toEqual(["SQLite"])
  expect(stored().asks[0]!.answer!.by).toEqual({ kind: "closed", closedBy: { sessionId: "lead", callsign: "calm-heron" }, why: "Brian answered in chat", elsewhere: true })
  expect(mailed()).toEqual([
    `[tend answer] ${asked.ask} — asked 14:02 UTC, while: Moving the ledger\n1. Which database? → SQLite\nAnswered elsewhere; calm-heron passed it on.\nCheck the work since then that relied on this, redo what the answer changes, and say what changed.`,
  ])
})

test("the asker closes its own ask with the answer it got in chat: the answer is kept and nothing is mailed", async () => {
  const { host, stored, mailed } = await world()
  const asked = await host.agentVerbs("s1", TOKEN).ask(askRequest)
  await host.agentVerbs("s1", TOKEN).withdrawAsk({ ask: asked.ask, why: "answered in chat", answeredElsewhere: "Postgres" })
  expect(stored().asks[0]!.answer!.by).toEqual({ kind: "asker" })
  expect(stored().asks[0]!.answer!.values).toEqual(["Postgres"])
  expect(mailed()).toEqual([])
})

test("a station still withdraws only its own asks, another session cannot close a station's ask, and an answered ask stays answered", async () => {
  const { host, stored, workers, elsewhere } = await world()
  const raised = await workers.ask("s1", askRequest)
  const asked = await host.agentVerbs("s1", TOKEN).ask(askRequest)
  await expect(host.agentVerbs("lead", TOKEN).withdrawAsk({ ask: raised.id, why: "mine now" })).rejects.toThrow("A station's question closes through its station or the person.")
  await expect(host.agentVerbs("s1", TOKEN).withdrawAsk({ ask: raised.id, why: "mine now" })).rejects.toThrow("A station's question closes through its station or the person.")
  await expect(workers.withdrawAsk("s1", { ask: asked.ask, why: "mine now" })).rejects.toThrow("Only the one who asked withdraws this question.")
  await expect(elsewhere.withdrawAsk("s1", { ask: raised.id, why: "mine now" })).rejects.toThrow('belongs to "workers"')
  await expect(host.agentVerbs("lead", TOKEN).withdrawAsk({ ask: "ask:nowhere", why: "gone" })).rejects.toThrow("That question is no longer open.")
  await expect(host.agentVerbs("lead", TOKEN).withdrawAsk({ ask: asked.ask, why: " " })).rejects.toThrow("Say why the question is closed.")
  expect(stored().asks.every((ask) => ask.answer === null)).toBe(true)
  await host.userVerbs().answerAsk("s1", { ask: raised.id, values: ["SQLite"], source: { kind: "verb" } })
  await expect(workers.withdrawAsk("s1", { ask: raised.id, why: "late" })).rejects.toThrow("That question was already answered.")
  await host.userVerbs().answerAsk("s1", { ask: asked.ask, values: ["Postgres"], source: { kind: "verb" } })
  await expect(host.agentVerbs("lead", TOKEN).withdrawAsk({ ask: asked.ask, why: "late" })).rejects.toThrow("That question was already answered.")
  expect(stored().asks.map((ask) => ask.answer!.values)).toEqual([["SQLite"], ["Postgres"]])
})

test("archiving a session closes its open asks: its session was archived", async () => {
  const { host, writer, workers } = await world()
  await workers.ask("s1", askRequest)
  await host.agentVerbs("s1", TOKEN).ask(askRequest)
  await writer.write((document) => withEachTendy(document, (session) => ({ ...session, alive: false })))
  await host.userVerbs().archive("s1")
  const archived = writer.current().archived.find((entry) => entry.session.id === "s1")!.session
  expect(archived.asks.map((ask) => ask.answer?.by)).toEqual([
    { kind: "closed", closedBy: null, why: "its session was archived", elsewhere: false },
    { kind: "closed", closedBy: null, why: "its session was archived", elsewhere: false },
  ])
  expect(archived.asks.map((ask) => ask.answer!.values)).toEqual([["its session was archived"], ["its session was archived"]])
})

test("a load with an archived session holding open asks closes them", async () => {
  const { writer, root } = await world()
  const open: SessionAsk = { id: "ask:old", askedAt: "2026-10-20T09:00:00.000Z", raisedBy: { kind: "agent" }, context: "c", questions: [{ question: "How?", options: [], answer: { kind: "words" } }], wait: { waits: true }, answer: null }
  await writer.write((document) => {
    const first = tendyIn(document, "s1")!.session
    return { ...withoutTendy(document, "s1"), archived: [{ stationId: "workers", session: { ...first, alive: false, asks: [open] } }] }
  })
  await writer.close()
  const reopened = await openStateWriter({ now: testClock({ startsAt: Date.parse("2026-10-22T08:00:00.000Z") }).now, scope: runtime.scope("writer"), stateDirectory: join(root, "state") })
  const answer = reopened.current().archived[0]!.session.asks[0]!.answer!
  expect(answer.by).toEqual({ kind: "closed", closedBy: null, why: "its session was archived", elsewhere: false })
  expect(answer.at).toBe("2026-10-22T08:00:00.000Z")
  await reopened.close()
})

const CODE = "4/0AQSTgQ-secret-code-7731"

const stationAsked = () => {
  const heard: string[] = []
  const closed: string[] = []
  let refuseNext = ""
  const secret = {
    context: "Signing in to Google Cloud",
    question: "Paste the Google authorization code",
    answer: { kind: "secret" as const, open: async () => "https://accounts.google.com/o/oauth2/auth?client_id=fake" },
    answered: async (value: string) => {
      if (refuseNext !== "") {
        const why = refuseNext
        refuseNext = ""
        throw new Error(why)
      }
      heard.push(value)
      return "Authenticated (login) as brian@example.com."
    },
    closed: (why: string) => { closed.push(why) },
  }
  return { heard, closed, secret, refuse: (why: string) => { refuseNext = why } }
}

test("a station's secret ask shows as a secret question with its open address, and the person's answer reaches the station's code alone", async () => {
  const { host, stored, workers, mailed, writer } = await world()
  const station = stationAsked()
  const raised = await workers.askForStation("s1", station.secret)
  expect(raised.raisedBy).toEqual({ kind: "station", stationId: "workers" })
  expect(stored().asks[0]!.questions).toEqual([{ question: "Paste the Google authorization code", options: [], answer: { kind: "secret" } }])
  expect(asksWidgetHtmlOf(stored().asks)).toContain('type="password"')
  expect(await host.userVerbs().askOpen("s1", raised.id, null)).toEqual({ url: "https://accounts.google.com/o/oauth2/auth?client_id=fake" })

  await host.userVerbs().answerAsk("s1", { ask: raised.id, values: [CODE], source: { kind: "verb" } })
  expect(station.heard).toEqual([CODE])
  expect(mailed()).toEqual([
    `[tend answer] ${raised.id} — asked 14:02 UTC, while: Signing in to Google Cloud\n1. Paste the Google authorization code → Authenticated (login) as brian@example.com.\nCheck the work since then that relied on this, redo what the answer changes, and say what changed.`,
  ])
  expect(stored().asks[0]!.answer!.values).toEqual(["Answered; the value went to its station only."])
  expect(JSON.stringify(writer.current())).not.toContain(CODE)
  expect(asksWidgetHtmlOf(stored().asks)).not.toContain(CODE)
  expect(station.closed).toEqual([])
})

test("a station that refuses the secret leaves the question open with its reason for the person, and nothing is mailed", async () => {
  const { host, stored, workers, mailed, writer } = await world()
  const station = stationAsked()
  const raised = await workers.askForStation("s1", station.secret)
  station.refuse("gcloud refused that code: invalid_grant. Open the sign-in page again.")
  await expect(host.userVerbs().answerAsk("s1", { ask: raised.id, values: [CODE], source: { kind: "verb" } })).rejects.toThrow("gcloud refused that code: invalid_grant")
  expect(stored().asks[0]!.answer).toBeNull()
  expect(mailed()).toEqual([])
  expect(JSON.stringify(writer.current())).not.toContain(CODE)
  await host.userVerbs().answerAsk("s1", { ask: raised.id, values: ["good-code"], source: { kind: "verb" } })
  expect(station.heard).toEqual(["good-code"])
})

test("a station's words ask goes to its code: the session hears the words the station answers, not a choice to act on", async () => {
  const { host, workers, mailed } = await world()
  const chosen: string[] = []
  const raised = await workers.askForStation("s1", {
    context: "Asking for Google Cloud access",
    question: "Allow gcloud for: read gs://acme-staging; no writes?",
    answer: { kind: "words", options: [{ label: "Allow", consequence: "Starts the sign-in" }, { label: "Deny", consequence: "Nothing runs" }] },
    answered: async (value) => { chosen.push(value); return "Denied; carry on without gcloud." },
    closed: () => {},
  })
  await host.userVerbs().answerAsk("s1", { ask: raised.id, values: ["Deny"], source: { kind: "verb" } })
  expect(chosen).toEqual(["Deny"])
  expect(mailed()[0]).toContain("→ Denied; carry on without gcloud.")
})

test("a station's waiting ask hears it closed unanswered when the station withdraws it or its session is archived", async () => {
  const withdrawn = await world()
  const first = stationAsked()
  const raised = await withdrawn.workers.askForStation("s1", first.secret)
  await withdrawn.workers.withdrawAsk("s1", { ask: raised.id, why: "the scope changed" })
  expect(first.closed).toEqual(["the scope changed"])
  expect(withdrawn.mailed()).toEqual([])

  const archived = await world()
  const second = stationAsked()
  await archived.workers.askForStation("s1", second.secret)
  await archived.writer.write((document) => ({ ...document, stations: document.stations.map((station) => ({ ...station, sessions: station.sessions.map((session) => ({ ...session, alive: false })) })) }))
  await archived.host.userVerbs().archive("s1")
  expect(second.closed).toEqual(["its session was archived"])
})

test("a secret answered after its station stopped waiting goes nowhere: the session hears it was closed, never the value", async () => {
  const { host, workers, mailed, writer } = await world()
  let live = true
  const station = stationAsked()
  const raised = await host.verbsFor("workers", { assertLive: () => { if (!live) throw new Error("retired") } }).askForStation("s1", station.secret)
  live = false
  await host.userVerbs().answerAsk("s1", { ask: raised.id, values: [CODE], source: { kind: "verb" } })
  expect(station.heard).toEqual([])
  expect(mailed()[0]).toContain("Closed: its station had stopped waiting, so the answer went nowhere. Ask again.")
  expect(mailed().join("\n")).not.toContain(CODE)
  expect(JSON.stringify(writer.current())).not.toContain(CODE)
  await expect(workers.askForStation("s1", { ...station.secret, question: " " })).rejects.toThrow("The question must be words.")
})

test("only the person answers a station's own ask: the person's double is refused and the station's code never hears it", async () => {
  const { workers, stored } = await world()
  const chosen: string[] = []
  const raised = await workers.askForStation("s1", {
    context: "Asking for Google Cloud access",
    question: "Allow gcloud for: read gs://acme-staging; no writes?",
    answer: { kind: "words", options: [{ label: "Allow", consequence: "Starts the sign-in" }, { label: "Deny", consequence: "Nothing runs" }] },
    answered: async (value) => { chosen.push(value); return "Allowed." },
    closed: () => {},
  })
  await expect(workers.answerAsk("s1", { ask: raised.id, values: ["Allow"], by: double })).rejects.toThrow("Only the person answers this question.")
  const secret = await workers.askForStation("s1", stationAsked().secret)
  await expect(workers.answerAsk("s1", { ask: secret.id, values: [CODE], by: double })).rejects.toThrow("Only the person answers this question.")
  expect(chosen).toEqual([])
  expect(stored().asks.every((ask) => ask.answer === null)).toBe(true)
})
