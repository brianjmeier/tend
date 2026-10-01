/**
 * The ticket adapter for lib/asks, spoken over the world: what the ticket's
 * comments say, what the spec session was mailed, what the ticket's row
 * reads. The store's mount (station.ts, the verbs-and-briefs lane) calls
 * `ticketAnswers` on every read and folds `withAsks` into its build; here
 * both are driven the way it will drive them.
 */

import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ActionProps, Tend } from "tend"

import { answerFrom, askOnTicket, questionComment, ticketAdapter, ticketAnswers, waitOnTicket, withAsks } from "./asks"
import { askActions, settleAndDeliver } from "./lib/asks-actions"
import type { Ask } from "./lib/asks"
import { asksRecord } from "./lib/asks-record"
import { EMPTY_MEMORY, type Subject } from "./memory"
import { hasNoOpenQuestion } from "./rules"
import type { Ticket, TicketComment } from "./sources/contract"
import { rowOf } from "./view"

const garbage: string[] = []
afterEach(() => {
  for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true })
})

const NOW = Date.parse("2026-09-15T10:00:00Z")
let tick = 0
const clock = () => new Date(NOW + tick++ * 60_000).toISOString()

const ticket = (id: string, comments: TicketComment[] = []): Ticket => ({
  id, title: `Ticket ${id}`, body: "", text: `Ticket ${id}`, url: `https://linear.app/the/issue/${id}`, project: null, parent: null, priority: "none", status: "inProgress", state: "In Progress", cycle: null, blockedBy: [], assignee: "me",
  updatedAt: new Date(NOW).toISOString(), isGone: false, comments,
})

/** A Linear that takes comments and numbers them; a mailbox that keeps every body sent. */
const world = () => {
  const record = asksRecord({ path: join(mkdtempSync(join(tmpdir(), "tend-backlog-asks-")), "asks.json"), now: clock })
  garbage.push(record.path.replace(/\/asks\.json$/, ""))
  const comments: { ticket: string; id: string; body: string }[] = []
  const mail: { id: string; body: string }[] = []
  const tend = { sessions: { send: async (input: { id: string; body: string }) => { mail.push(input) } } } as unknown as Tend<unknown, unknown>
  const post = async (id: string, text: string) => {
    const comment = `c${comments.length + 1}`
    comments.push({ ticket: id, id: comment, body: text })
    return comment
  }
  const verbs = askActions<unknown, unknown>({ record, adapters: { ticket: ticketAdapter(post) }, now: clock })
  const ctx = (sessionId: string): ActionProps => ({ machine: "local", id: "backlog", title: "Backlog", sessions: [{ id: sessionId, machine: "local", displayName: `Spec ${sessionId}`, alive: true, refs: [{ kind: "ticket", id: "THE-1" }] }], requests: [], asked: [], fallback: null, caller: { kind: "agent", sessionId } })
  const askAs = (sessionId: string, input: object) => Promise.resolve(verbs.ask.run(tend, input as never, ctx(sessionId))) as Promise<{ id: string; words: string }>
  const answerAs = (input: object) => Promise.resolve(verbs.answer.run(tend, input as never, { ...ctx("sess-spec"), caller: { kind: "user" } }))
  /** The store's read: every ticket ask the comments now answer is settled and mailed. */
  const read = async (tickets: Ticket[]) => {
    for (const { id, answer } of ticketAnswers(record.openAsks(), tickets)) await settleAndDeliver(record, tend.sessions, id, answer, clock)
  }
  return { record, comments, mail, askAs, answerAs, read }
}

test("a spec session asks the ticket: the question goes onto the ticket as a comment in the session's name, and the next comment answers it — mailed to the session, settled on the record, whether the daemon was awake for it or not", async () => {
  const w = world()
  const asked = await w.askAs("sess-spec", { to: { kind: "ticket", id: "THE-1" }, question: "Is the export CSV or JSON?" })
  expect(w.comments).toEqual([{ ticket: "THE-1", id: "c1", body: "Question from Spec sess-spec: Is the export CSV or JSON?" }])
  expect(asked.words).toContain("Posted on THE-1")
  const standing = w.record.find(asked.id)!
  expect(standing).toMatchObject({ to: { kind: "ticket", id: "THE-1", comment: "c1" }, about: { kind: "ticket", id: "THE-1" }, answer: null })
  /* The ticket read again with only the question on it answers nothing. */
  await w.read([ticket("THE-1", [{ id: "c1", body: w.comments[0]!.body, at: standing.askedAt }])])
  expect(w.mail).toEqual([])
  expect(w.record.openAsks()).toHaveLength(1)
  /* The reporter replies while the daemon slept: the next read settles the ask and mails the session. */
  const reply: TicketComment = { id: "c2", body: "CSV — the finance team imports it.", at: clock() }
  await w.read([ticket("THE-1", [{ id: "c1", body: w.comments[0]!.body, at: standing.askedAt }, reply])])
  expect(w.mail).toMatchObject([{ id: "sess-spec", body: `Your ask ${asked.id} — "Is the export CSV or JSON?"\nAnswer: CSV — the finance team imports it.\nAnswered in a comment on THE-1.`, tags: ["ask-answer"] }])
  expect(w.record.find(asked.id)?.answer).toMatchObject({ by: { kind: "ticket", id: "THE-1" }, value: "CSV — the finance team imports it.", deliveredAt: expect.any(String) })
  /* A later comment answers nothing more: the ask is settled once. */
  await w.read([ticket("THE-1", [reply, { id: "c3", body: "Also, JSON later.", at: clock() }])])
  expect(w.mail).toHaveLength(1)
})

test("the question's own comment never answers it, and neither does a comment from before it — with the posted id the question is told exactly, without it by time", () => {
  const before: TicketComment = { id: "c0", body: "Original report.", at: "2026-09-15T09:00:00.000Z" }
  const question: TicketComment = { id: "c1", body: "Question from Spec: CSV or JSON?", at: "2026-09-15T10:01:00.000Z" }
  const reply: TicketComment = { id: "c2", body: "CSV.", at: "2026-09-15T10:02:00.000Z" }
  const asked: Ask = { id: "ask:1", from: { kind: "session", id: "sess-spec" }, about: { kind: "ticket", id: "THE-1" }, to: { kind: "ticket", id: "THE-1", comment: "c1" }, question: "CSV or JSON?", kind: "text", options: [], askedAt: "2026-09-15T10:01:00.000Z", answer: null }
  expect(answerFrom(asked, [before, question])).toBeNull()
  expect(answerFrom(asked, [before, question, reply])).toEqual({ by: { kind: "ticket", id: "THE-1" }, value: "CSV.", confirmed: null })
  /* The same moment, no id: the question is told from the reply by time alone — a comment at the ask's own instant is not after it. */
  const untold: Ask = { ...asked, to: { kind: "ticket", id: "THE-1" } }
  expect(answerFrom(untold, [before, question])).toBeNull()
  expect(answerFrom(untold, [before, question, reply])?.value).toBe("CSV.")
  /* A select's choices are listed on the ticket; a confirm's Yes and No. */
  expect(questionComment({ question: "Which?", kind: "select", options: ["CSV", "JSON"] }, "Spec")).toBe("Question from Spec: Which?\n- CSV\n- JSON")
  expect(questionComment({ question: "Split it?", kind: "confirm", options: [] }, "Spec")).toBe("Question from Spec: Split it?\n- Yes\n- No")
})

test("a builder's ask to Brian about a ticket is the ticket row's `Asks you`, refuses Start while it stands, and clears when Brian answers on the row", async () => {
  const w = world()
  const asked = await w.askAs("sess-builder", { to: { kind: "you" }, question: "Split the migration into two PRs?", kind: "confirm" })
  const subjects: Subject[] = [{ ticket: ticket("THE-1"), memory: { ...EMPTY_MEMORY, handled: { spec: "abc" } } }, { ticket: ticket("THE-2"), memory: EMPTY_MEMORY }]
  const folded = withAsks(subjects, w.record.openAsks())
  expect(askOnTicket(w.record.openAsks(), "THE-1")?.id).toBe(asked.id)
  expect(askOnTicket(w.record.openAsks(), "THE-2")).toBeNull()
  expect(waitOnTicket(w.record.openAsks(), "THE-1")).toBeNull()
  const row = rowOf(folded[0]!, "me", NOW)
  expect(row.headline).toBe("Asks you · Split the migration into two PRs?")
  expect(row.press).toBe("answer")
  expect(hasNoOpenQuestion.holds(folded[0]!, "me")).toBe(false)
  expect(hasNoOpenQuestion.holds(folded[1]!, "me")).toBe(true)
  /* Brian answers on the row; the ask clears from the ticket on the next fold. */
  await w.answerAs({ sessionId: "sess-builder", requestId: asked.id, answer: { kind: "choice", value: "Yes" } })
  expect(w.mail.map((sent) => sent.body.split("\n")[1])).toEqual(["Answer: Yes"])
  const after = withAsks(subjects, w.record.openAsks())
  expect(after[0]!.memory.question).toBeNull()
  expect(hasNoOpenQuestion.holds(after[0]!, "me")).toBe(true)
  /* A session waiting on the ticket is the crew strip's wait, never the row's attention. */
  await w.askAs("sess-spec", { to: { kind: "ticket", id: "THE-1" }, question: "Which schema?" })
  expect(waitOnTicket(w.record.openAsks(), "THE-1")?.question).toBe("Which schema?")
  expect(withAsks(subjects, w.record.openAsks())[0]!.memory.question).toBeNull()
})
