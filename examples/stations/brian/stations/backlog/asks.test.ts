import { agentCaller } from "tend/testing";
import { stationIoFixture } from "../../testing/station-io";

import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ActionProps, SessionAsk, Tend } from "tend"

import { answerFrom, questionComment, ticketAdapter, ticketAnswers, waitOnTicket, withAsks } from "./asks"
import { ASK_THE_PERSON, askActions, settleAndDeliver } from "./lib/asks-actions"
import type { Ask } from "./lib/asks"
import { asksRecord } from "./lib/asks-record"
import { emptyLedger } from "./lib/rules-engine"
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
  id, title: `Ticket ${id}`, body: "", text: `Ticket ${id}`, url: `https://linear.app/the/issue/${id}`, project: null, parent: null, priority: "none", status: "inProgress", state: "In Progress", cycle: null, estimate: null, labels: [], blockedBy: [], sortOrder: 0, assignee: "me",
  updatedAt: new Date(NOW).toISOString(), isGone: false, duplicateOf: null, comments,
})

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
  const verbs = askActions<unknown, unknown>({ newId: stationIoFixture().io.newId, record, adapters: { ticket: ticketAdapter(post) }, now: clock })
  const ctx = (sessionId: string): ActionProps => ({ machine: "local", id: "backlog", title: "Backlog", sessions: [{ id: sessionId, callsign: `called-${sessionId}`, identityRevision: 0, asks: [], machine: "local", displayName: `Spec ${sessionId}`, alive: true, refs: [{ kind: "ticket", id: "THE-1" }] }], requests: [], asked: [], fallback: null, signal: new AbortController().signal, caller: agentCaller(sessionId), checked: null, agentChoice: { kind: "not-requested" } })
  const askAs = (sessionId: string, input: object) => Promise.resolve(verbs.ask.run(tend, input as never, ctx(sessionId))) as Promise<{ id: string; words: string }>
  const answerAs = (input: object) => Promise.resolve(verbs.answer.run(tend, input as never, { ...ctx("sess-spec"), caller: { kind: "user" } }))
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
  await w.read([ticket("THE-1", [{ id: "c1", body: w.comments[0]!.body, at: standing.askedAt }])])
  expect(w.mail).toEqual([])
  expect(w.record.openAsks()).toHaveLength(1)
  const reply: TicketComment = { id: "c2", body: "CSV — the finance team imports it.", at: clock() }
  await w.read([ticket("THE-1", [{ id: "c1", body: w.comments[0]!.body, at: standing.askedAt }, reply])])
  expect(w.mail).toMatchObject([{ id: "sess-spec", body: `Your ask ${asked.id} — "Is the export CSV or JSON?"\nAnswer: CSV — the finance team imports it.\nAnswered in a comment on THE-1.`, tags: ["ask-answer"] }])
  expect(w.record.find(asked.id)?.answer).toMatchObject({ by: { kind: "ticket", id: "THE-1" }, value: "CSV — the finance team imports it.", deliveredAt: expect.any(String) })
  await w.read([ticket("THE-1", [reply, { id: "c3", body: "Also, JSON later.", at: clock() }])])
  expect(w.mail).toHaveLength(1)
})

test("the question's own comment never answers it, and neither does a comment from before it — with the posted id the question is told exactly, without it by time", () => {
  const before: TicketComment = { id: "c0", body: "Original report.", at: "2026-09-15T09:00:00.000Z" }
  const question: TicketComment = { id: "c1", body: "Question from Spec: CSV or JSON?", at: "2026-09-15T10:01:00.000Z" }
  const reply: TicketComment = { id: "c2", body: "CSV.", at: "2026-09-15T10:02:00.000Z" }
  const asked: Ask = { id: "ask:1", from: { kind: "session", id: "sess-spec" }, about: { kind: "ticket", id: "THE-1" }, to: { kind: "ticket", id: "THE-1", comment: "c1" }, question: "CSV or JSON?", kind: "text", options: [], askedAt: "2026-09-15T10:01:00.000Z", answer: null, movedTo: null }
  expect(answerFrom(asked, [before, question])).toBeNull()
  expect(answerFrom(asked, [before, question, reply])).toEqual({ by: { kind: "ticket", id: "THE-1" }, value: "CSV.", confirmed: null })
  const untold: Ask = { ...asked, to: { kind: "ticket", id: "THE-1" } }
  expect(answerFrom(untold, [before, question])).toBeNull()
  expect(answerFrom(untold, [before, question, reply])?.value).toBe("CSV.")
  expect(questionComment({ question: "Which?", kind: "select", options: ["CSV", "JSON"] }, "Spec")).toBe("Question from Spec: Which?\n- CSV\n- JSON")
  expect(questionComment({ question: "Split it?", kind: "confirm", options: [] }, "Spec")).toBe("Question from Spec: Split it?\n- Yes\n- No")
})

const specAsk = (over: Partial<SessionAsk> = {}): SessionAsk => ({
  id: "ask:core-1", askedAt: "2026-09-15T10:00:00.000Z", raisedBy: { kind: "agent" }, context: "Speccing THE-1",
  questions: [{ question: "Split the migration into two PRs?", options: [{ label: "Yes", consequence: "Two smaller reviews" }, { label: "No", consequence: "One large review" }], answer: { kind: "words" } }],
  wait: { waits: true }, answer: null, ...over,
})

const withSpecSession = (subject: Subject, id: string): Subject =>
  ({ ...subject, memory: { ...subject.memory, sessions: { spec: { id, handle: id, running: false, heldBy: null, checkout: "", startedAt: NOW, lastActiveAt: NOW } } } })

test("a spec worker's open question on its board is the ticket row's `Asks you`, refuses Start while it stands, lists its options and what each does, opens that session, and clears when the answer lands", async () => {
  const w = world()
  await expect(w.askAs("sess-spec", { to: { kind: "you" }, question: "Split the migration into two PRs?", kind: "confirm" })).rejects.toThrow(ASK_THE_PERSON)
  const subjects: Subject[] = [withSpecSession({ ticket: ticket("THE-1"), memory: { ...EMPTY_MEMORY, handled: { spec: "abc" } } }, "sess-spec"), { ticket: ticket("THE-2"), memory: EMPTY_MEMORY }]
  const folded = withAsks(subjects, new Map([["sess-spec", [specAsk()]]]))
  expect(waitOnTicket(w.record.openAsks(), "THE-1")).toBeNull()
  const row = rowOf(folded[0]!, "me", NOW, emptyLedger())
  expect(row.headline).toBe("Asks you · Split the migration into two PRs?")
  expect(row.press).toBe("answer")
  expect(row.askedOn).toBe("sess-spec")
  expect(row.questions).toEqual([{ text: "Split the migration into two PRs?", options: [{ label: "Yes", consequence: "Two smaller reviews" }, { label: "No", consequence: "One large review" }] }])
  expect(hasNoOpenQuestion.holds(folded[0]!, "me")).toBe(false)
  expect(hasNoOpenQuestion.holds(folded[1]!, "me")).toBe(true)
  const answered = specAsk({ answer: { at: "2026-09-15T10:05:00.000Z", by: { kind: "person" }, values: ["Yes"], delivery: { kind: "delivered", at: "2026-09-15T10:05:01.000Z" } } })
  const after = withAsks(subjects, new Map([["sess-spec", [answered]]]))
  expect(after[0]!.memory.question).toBeNull()
  expect(rowOf(after[0]!, "me", NOW, emptyLedger())).toMatchObject({ askedOn: null, questions: [] })
  expect(hasNoOpenQuestion.holds(after[0]!, "me")).toBe(true)
  await w.askAs("sess-spec", { to: { kind: "ticket", id: "THE-1" }, question: "Which schema?" })
  expect(waitOnTicket(w.record.openAsks(), "THE-1")?.question).toBe("Which schema?")
  expect(withAsks(subjects, new Map())[0]!.memory.question).toBeNull()
})

test("a question on a session that is not the ticket's spec worker does not count, and a question the station itself filed neither shows nor blocks Start: only the spec worker's board questions do", () => {
  const spec = withSpecSession({ ticket: ticket("THE-1"), memory: { ...EMPTY_MEMORY } }, "sess-spec")
  const other = withAsks([spec], new Map([["sess-builder", [specAsk()]]]))[0]!
  expect(other.memory.question).toBeNull()
  expect(other.asked).toBeUndefined()
  const filed = { ...spec, memory: { ...spec.memory, question: { text: "Filed by the station", options: [] } } }
  const folded = withAsks([filed], new Map())[0]!
  expect(folded.memory.question).toBeNull()
  expect(hasNoOpenQuestion.holds(folded, "me")).toBe(true)
  expect(rowOf(folded, "me", NOW, emptyLedger()).headline).not.toContain("Asks you")
  const both = withAsks([filed], new Map([["sess-spec", [specAsk()]]]))[0]!
  expect(rowOf(both, "me", NOW, emptyLedger()).questions.map((question) => question.text)).toEqual(["Split the migration into two PRs?"])
})
