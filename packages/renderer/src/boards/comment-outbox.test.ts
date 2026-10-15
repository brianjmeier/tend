import { expect, test } from "bun:test"

import type { BoardComment } from "../../../boards/src/board-comments"
import type { TendBoardCommentsPort } from "../../../protocol/src/client"
import { wireVerbs, type ProcedureCall } from "../client/shared-verbs"
import { createRideOut } from "../../../protocol/src/ride-out"
import { TransientFailure } from "../../../protocol/src/connection-state"
import { testClock } from "../../../protocol/src/test-clock"
import { createCommentOutbox } from "./comment-outbox"

const HOLDER = "plan"
const at = { session: "sess-plan", board: "plan" }
const target = { shape: "note", at: { x: 110, y: 250 } }

const landed = (id: string, body: string, extra: Partial<BoardComment> = {}): BoardComment =>
  ({ id, target, author: "user", body, state: "draft", revision: 3, createdAt: "2026-10-15T15:35:00.000Z", ...extra }) as BoardComment

type Call = { readonly name: string; readonly input: object; readonly answer: ReturnType<typeof Promise.withResolvers<unknown>> }

const heldPort = () => {
  const calls: Call[] = []
  const held = <T,>(name: string, input: object): Promise<T> => {
    const answer = Promise.withResolvers<unknown>()
    calls.push({ name, input, answer })
    return answer.promise as Promise<T>
  }
  const port: TendBoardCommentsPort = {
    draft: (input) => held("draft", input),
    send: (input) => held("send", input),
    reply: (input) => held("reply", input),
    resolve: (input) => held("resolve", input),
    delete: (input) => held("delete", input),
  }
  return { port, calls }
}

const outboxOver = (port: TendBoardCommentsPort) => {
  let keys = 0
  const reports: unknown[] = []
  const outbox = createCommentOutbox({ port, mintKey: () => `pending-${++keys}`, now: () => "2026-10-15T15:35:00.000Z", report: (error) => { reports.push(error) } })
  return { outbox, reports }
}

const settle = () => new Promise((resolve) => setImmediate(resolve))

test("a new comment shows the instant it is added, marked as going, before the daemon answers", () => {
  const { port, calls } = heldPort()
  const { outbox } = outboxOver(port)
  const key = outbox.add(HOLDER, { ...at, target, body: "Rename it" }, [], 3)
  const shown = outbox.shown(HOLDER, [])
  expect(shown.comments.map((comment) => [comment.id, comment.body, comment.state])).toEqual([[key, "Rename it", "draft"]])
  expect(shown.marks.get(key)).toEqual({ phase: "going", key, kind: "add" })
  expect(calls.map((call) => call.name)).toEqual(["draft"])
})

test("the daemon's comment takes the new comment's place with no duplicate, whether the board or the answer arrives first", async () => {
  const { port, calls } = heldPort()
  const { outbox } = outboxOver(port)
  outbox.add(HOLDER, { ...at, target, body: "Board first" }, [], 3)
  const real = [landed("bc-1", "Board first")]
  outbox.reconcile(HOLDER, real)
  expect(outbox.shown(HOLDER, real).comments.map((comment) => comment.id)).toEqual(["bc-1"])
  calls[0]!.answer.resolve({ comment: "bc-1" })
  await settle()
  expect(outbox.shown(HOLDER, real).comments.map((comment) => comment.id)).toEqual(["bc-1"])

  const key = outbox.add(HOLDER, { ...at, target, body: "Answer first" }, real, 3)
  calls[1]!.answer.resolve({ comment: "bc-2" })
  await settle()
  expect(outbox.shown(HOLDER, real).comments.map((comment) => comment.id)).toEqual(["bc-1", key])
  const both = [...real, landed("bc-2", "Answer first")]
  outbox.reconcile(HOLDER, both)
  expect(outbox.shown(HOLDER, both).comments.map((comment) => comment.id)).toEqual(["bc-1", "bc-2"])
  expect(outbox.shown(HOLDER, both).marks.size).toBe(0)
})

test("a slow first comment does not hold the second: both go at once and each lands on its own", async () => {
  const { port, calls } = heldPort()
  const { outbox } = outboxOver(port)
  const first = outbox.add(HOLDER, { ...at, target, body: "Slow" }, [], 3)
  const second = outbox.add(HOLDER, { ...at, target, body: "Quick" }, [], 3)
  expect(calls.map((call) => (call.input as { body: string }).body)).toEqual(["Slow", "Quick"])
  calls[1]!.answer.resolve({ comment: "bc-2" })
  await settle()
  const real = [landed("bc-2", "Quick")]
  outbox.reconcile(HOLDER, real)
  const shown = outbox.shown(HOLDER, real)
  expect(shown.comments.map((comment) => comment.id)).toEqual(["bc-2", first])
  expect(shown.marks.get(first)?.phase).toBe("going")
  expect(shown.marks.has(second)).toBe(false)
})

test("a failed comment stays shown with its error, and Retry sends the same words again", async () => {
  const { port, calls } = heldPort()
  const { outbox } = outboxOver(port)
  const key = outbox.add(HOLDER, { ...at, target, body: "Stays" }, [], 3)
  calls[0]!.answer.reject(new Error('The machine "brian_theoai_ai@dev-brian" is unreachable.'))
  await settle()
  expect(outbox.shown(HOLDER, []).marks.get(key)).toEqual({ phase: "failed", error: 'The machine "brian_theoai_ai@dev-brian" is unreachable.', key, kind: "add" })
  expect(outbox.shown(HOLDER, []).comments.map((comment) => comment.body)).toEqual(["Stays"])
  outbox.retry(key)
  expect(calls[1]!.input).toEqual(calls[0]!.input)
  expect(outbox.shown(HOLDER, []).marks.get(key)?.phase).toBe("going")
  outbox.discard(key)
  expect(outbox.shown(HOLDER, []).comments).toEqual([])
})

test("a comment that failed while its first attempt landed late is shown once, and a retry rides the first attempt's invocation id", async () => {
  const clock = testClock({ startsAt: 0 })
  let minted = 0
  let isAway = true
  const bodies: Array<Record<string, unknown>> = []
  const call: ProcedureCall = async (_name, body) => {
    bodies.push(body as Record<string, unknown>)
    if (isAway) throw new TransientFailure('The machine "brian_theoai_ai@dev-brian" is unreachable.')
    return { comment: "bc-1" }
  }
  const ports = wireVerbs(call, createRideOut({ timers: clock.timers, mintInvocationId: () => `inv-${++minted}` }))
  const { outbox } = outboxOver(ports.boardComments)
  const key = outbox.add(HOLDER, { ...at, target, body: "Late" }, [], 3)
  for (let rung = 0; rung < 40 && outbox.shown(HOLDER, []).marks.get(key)?.phase === "going"; rung += 1) {
    await clock.next()
    await settle()
  }
  expect(outbox.shown(HOLDER, []).marks.get(key)?.phase).toBe("failed")
  isAway = false
  outbox.retry(key)
  await settle()
  expect(new Set(bodies.map((body) => body.invocationId))).toEqual(new Set(["inv-1"]))
  const real = [landed("bc-1", "Late")]
  outbox.reconcile(HOLDER, real)
  expect(outbox.shown(HOLDER, real).comments.map((comment) => comment.id)).toEqual(["bc-1"])

  const failed = outbox.add(HOLDER, { ...at, target, body: "Landed while away" }, real, 3)
  isAway = true
  for (let rung = 0; rung < 40 && outbox.shown(HOLDER, real).marks.get(failed)?.phase === "going"; rung += 1) {
    await clock.next()
    await settle()
  }
  const late = [...real, landed("bc-2", "Landed while away")]
  outbox.reconcile(HOLDER, late)
  expect(outbox.shown(HOLDER, late).comments.map((comment) => comment.id)).toEqual(["bc-1", "bc-2"])
})

test("a delete hides the comment at once and brings it back with the error only when it really failed", async () => {
  const { port, calls } = heldPort()
  const { outbox } = outboxOver(port)
  const real = [landed("bc-1", "Gone soon"), landed("bc-2", "Stays")]
  const key = outbox.remove(HOLDER, { ...at, comment: "bc-1" })
  expect(outbox.shown(HOLDER, real).comments.map((comment) => comment.id)).toEqual(["bc-2"])
  calls[0]!.answer.reject(new Error("The board \"plan\" holds no comment \"bc-1\"."))
  await settle()
  const back = outbox.shown(HOLDER, real)
  expect(back.comments.map((comment) => comment.id)).toEqual(["bc-1", "bc-2"])
  expect(back.marks.get("bc-1")).toMatchObject({ phase: "failed", key, kind: "delete" })

  const again = outbox.remove(HOLDER, { ...at, comment: "bc-2" })
  calls[1]!.answer.resolve(undefined)
  await settle()
  expect(outbox.shown(HOLDER, real).comments.map((comment) => comment.id)).toEqual(["bc-1"])
  outbox.reconcile(HOLDER, [real[0]!])
  expect(outbox.shown(HOLDER, [real[0]!]).marks.has("bc-2")).toBe(false)
  expect(again).not.toBe(key)
})

test("a reply shows under its comment at once; the thread's own reply replaces it with no duplicate", async () => {
  const { port, calls } = heldPort()
  const { outbox } = outboxOver(port)
  const sent = landed("bc-1", "Shorter", { state: "sent", to: "sess-plan", sentAt: "2026-10-15T15:30:00.000Z" })
  outbox.reply(HOLDER, { ...at, comment: "bc-1", body: "The heading." }, [sent])
  expect(outbox.shown(HOLDER, [sent]).comments[0]!.replies?.map((reply) => reply.body)).toEqual(["The heading."])
  expect(outbox.shown(HOLDER, [sent]).replyMarks.get("bc-1")?.map((mark) => mark.phase)).toEqual(["going"])
  calls[0]!.answer.resolve(undefined)
  await settle()
  const answered = { ...sent, replies: [{ author: "user" as const, body: "The heading.", at: "2026-10-15T15:35:01.000Z" }] }
  outbox.reconcile(HOLDER, [answered])
  expect(outbox.shown(HOLDER, [answered]).comments[0]!.replies).toHaveLength(1)
  expect(outbox.shown(HOLDER, [answered]).replyMarks.size).toBe(0)
})

test("sending flips the drafts to sent at once; a refused send puts them back as drafts beside the error", async () => {
  const { port, calls } = heldPort()
  const { outbox } = outboxOver(port)
  const drafts = [landed("bc-1", "One"), landed("bc-2", "Two")]
  const sending = outbox.send(HOLDER, { ...at, to: "sess-plan", comments: ["bc-1"] })
  expect(outbox.shown(HOLDER, drafts).comments.map((comment) => comment.state)).toEqual(["sent", "draft"])
  calls[0]!.answer.reject(new Error("The session \"sess-plan\" is archived."))
  await expect(sending).rejects.toThrow("archived")
  const shown = outbox.shown(HOLDER, drafts)
  expect(shown.comments.map((comment) => comment.state)).toEqual(["draft", "draft"])
  expect(shown.sendFailure).toMatchObject({ phase: "failed", error: "The session \"sess-plan\" is archived." })
})
