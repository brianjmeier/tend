import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { projectStation, type SessionRecord } from "../state/state-document"
import { openStateWriter } from "../state/state-writer"
import { testIds } from "../test-support/ids"
import { createSessionHost } from "./session-host"
import { askAnswerBody, askUnhandled, createSessionAsks } from "./session-asks"
import type { SessionAsk } from "../../../../packages/protocol/src/session-ask"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import type { TendBoardSession } from "../../../../packages/protocol/src/client"

let runtime: DaemonRuntime
const directories: string[] = []
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(async () => {
  await runtime.dispose()
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

const TOKEN = "a".repeat(32)

const world = async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-session-asks-"))
  directories.push(root)
  const session: SessionRecord = {
    id: "s1",
    callsign: "quiet-otter",
    identityRevision: 0,
    displayName: "Worker",
    alive: true,
    machine: "local",
    terminal: "fake",
    terminalSessionId: null,
    token: TOKEN,
    launch: { executable: "sh", cwd: root },
    card: { station: null, agent: null },
    asks: [],
    run: {
      kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
      program: "pi",
      sessionFile: "/state/s1.jsonl",
      summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 },
    },
  }
  const clock = testClock({ startsAt: Date.parse("2026-10-21T14:02:00.000Z") })
  const writer = await openStateWriter({ now: clock.now, scope: runtime.scope("writer"), stateDirectory: join(root, "state") })
  await writer.write((document) => ({
    ...document,
    stations: [{ id: "workers", title: "Workers", updatedRevision: 0, draw: null, view: null, conditions: [], sessions: [session] }],
  }))
  const host = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: testIds(0), clock, scope: runtime.scope("services"), writer, socketPath: "/tmp/x.sock" })
  const stored = () => writer.current().stations[0]!.sessions[0]!
  const wired = (): TendBoardSession => projectStation(writer.current().stations[0]!).sessions[0] as unknown as TendBoardSession
  const mailed = () => (stored().mail?.messages ?? []).map((message) => message.body)
  return { host, stored, wired, mailed }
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

test("asks that break the limits refuse in words and store nothing", async () => {
  const { host, stored } = await world()
  const agent = host.agentVerbs("s1", TOKEN)
  await expect(agent.ask({ context: "c", questions: [question], waits: false })).rejects.toThrow("assumption must be words.")
  await expect(agent.ask({ context: "c", questions: [question], waits: true, assumption: "x" })).rejects.toThrow("An ask that waits names no assumption")
  await expect(agent.ask({ context: "c", questions: [], waits: true })).rejects.toThrow("An ask holds 1 to 5 questions.")
  await expect(agent.ask({ context: "c", questions: Array.from({ length: 6 }, () => question), waits: true })).rejects.toThrow("An ask holds 1 to 5 questions.")
  await expect(agent.ask({ context: "c".repeat(601), questions: [question], waits: true })).rejects.toThrow("context is 601 characters; it keeps at most 600.")
  await expect(agent.ask({ context: "c", questions: [{ ...question, question: "q".repeat(601) }], waits: true })).rejects.toThrow("Question 1 is 601 characters; it keeps at most 600.")
  await expect(agent.ask({ context: "c", questions: [{ ...question, options: [{ label: "l", consequence: "c".repeat(201) }] }], waits: true })).rejects.toThrow("Question 1 option 1 consequence is 201 characters; it keeps at most 200.")
  await expect(agent.ask({ context: "c", questions: [{ ...question, options: [{ label: "l".repeat(81), consequence: "c" }] }], waits: true })).rejects.toThrow("Question 1 option 1 label is 81 characters; it keeps at most 80.")
  await expect(agent.ask({ context: "c", questions: [question], waits: false, assumption: "a".repeat(301) })).rejects.toThrow("assumption is 301 characters; it keeps at most 300.")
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
    handlers: {
      agent: {
        accepts: () => undefined,
        deliver: async ({ ask, values }) => {
          if (crash) { crash = false; throw new Error("down") }
          sent.push(askAnswerBody(ask, values))
        },
      },
      station: askUnhandled("station"),
      tend: askUnhandled("tend"),
    },
  })
  const asked = await asks.askAsAgent("s1", { context: "c", questions: [question], waits: true })
  await expect(asks.answer("s1", asked.ask, ["Postgres"])).rejects.toThrow("down")
  expect(session.asks[0]!.answer!.delivery.kind).toBe("failed")
  session = { ...session, asks: [{ ...session.asks[0]!, answer: { ...session.asks[0]!.answer!, delivery: { kind: "pending" } } }] } as unknown as SessionRecord
  await asks.answer("s1", asked.ask, ["Postgres"])
  await asks.answer("s1", asked.ask, ["Postgres"])
  expect(sent).toHaveLength(1)
  expect(session.asks[0]!.answer!.delivery.kind).toBe("delivered")
})

test("an answer too long for mail is refused up front and the ask stays open", async () => {
  const { host, stored } = await world()
  const long = "x".repeat(4000)
  const many = await host.agentVerbs("s1", TOKEN).ask({ context: "c".repeat(600), questions: Array.from({ length: 5 }, () => ({ question: "q".repeat(600), options: [] })), waits: true })
  await expect(host.userVerbs().answerAsk("s1", { ask: many.ask, values: Array.from({ length: 5 }, () => long), source: { kind: "verb" } })).rejects.toThrow("too long to send")
  expect(stored().asks.find((ask) => ask.id === many.ask)!.answer).toBeNull()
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
