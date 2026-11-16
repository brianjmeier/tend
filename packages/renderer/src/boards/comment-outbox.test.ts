import { expect, test } from "bun:test"

import type { BoardComment } from "../../../boards/src/board-comments"
import type { TendBoardCommentsPort } from "../../../protocol/src/client"
import { wireVerbs, type ProcedureCall } from "../client/shared-verbs"
import { createRideOut, SustainedAway, type RideOut } from "../../../protocol/src/ride-out"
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
    clearResolved: (input) => held("clearResolved", input),
    delete: (input) => held("delete", input),
  }
  return { port, calls }
}

const outboxOver = (port: TendBoardCommentsPort, prefix = "") => {
  let keys = 0
  return { outbox: createCommentOutbox({ port, mint: () => `${prefix}${++keys}` }) }
}

const AT = "2026-10-15T15:35:00.000Z"

const settle = () => new Promise((resolve) => setImmediate(resolve))

test("a new comment shows the instant it is added, under the id its client chose, marked as going, before the daemon answers", () => {
  const { port, calls } = heldPort()
  const { outbox } = outboxOver(port)
  const key = outbox.add(HOLDER, { ...at, target, body: "Rename it" }, 3, AT)
  const shown = outbox.shown(HOLDER, [])
  expect(shown.comments.map((comment) => [comment.id, comment.body, comment.state])).toEqual([["bc-1", "Rename it", "draft"]])
  expect(shown.marks.get("bc-1")).toEqual({ phase: "going", key, kind: "add" })
  expect(calls.map((call) => [call.name, (call.input as { id?: string }).id])).toEqual([["draft", "bc-1"]])
})

test("the daemon's comment takes the new comment's place by its id with no duplicate, whether the board or the answer arrives first", async () => {
  const { port, calls } = heldPort()
  const { outbox } = outboxOver(port)
  outbox.add(HOLDER, { ...at, target, body: "Board first" }, 3, AT)
  const real = [landed("bc-1", "Board first")]
  outbox.reconcile(HOLDER, real)
  expect(outbox.shown(HOLDER, real).comments.map((comment) => comment.id)).toEqual(["bc-1"])
  calls[0]!.answer.resolve({ comment: "bc-1" })
  await settle()
  expect(outbox.shown(HOLDER, real).comments.map((comment) => comment.id)).toEqual(["bc-1"])

  outbox.add(HOLDER, { ...at, target, body: "Answer first" }, 3, AT)
  calls[1]!.answer.resolve({ comment: "bc-2" })
  await settle()
  expect(outbox.shown(HOLDER, real).comments.map((comment) => comment.id)).toEqual(["bc-1", "bc-2"])
  const both = [...real, landed("bc-2", "Answer first")]
  outbox.reconcile(HOLDER, both)
  expect(outbox.shown(HOLDER, both).comments.map((comment) => comment.id)).toEqual(["bc-1", "bc-2"])
  expect(outbox.shown(HOLDER, both).marks.size).toBe(0)
})

test("two clients making the same comment on the same shape at once never take each other's place", async () => {
  const desk = heldPort()
  const pad = heldPort()
  const fromDesk = outboxOver(desk.port, "desk-").outbox
  const fromPad = outboxOver(pad.port, "pad-").outbox
  fromDesk.add(HOLDER, { ...at, target, body: "Same words" }, 3, AT)
  fromPad.add(HOLDER, { ...at, target, body: "Same words" }, 3, AT)
  const onlyPad = [landed("bc-pad-1", "Same words")]
  fromDesk.reconcile(HOLDER, onlyPad)
  fromPad.reconcile(HOLDER, onlyPad)
  expect(fromDesk.shown(HOLDER, onlyPad).comments.map((comment) => comment.id)).toEqual(["bc-pad-1", "bc-desk-1"])
  expect(fromDesk.shown(HOLDER, onlyPad).marks.get("bc-desk-1")?.phase).toBe("going")
  expect(fromPad.shown(HOLDER, onlyPad).comments.map((comment) => comment.id)).toEqual(["bc-pad-1"])
  const both = [...onlyPad, landed("bc-desk-1", "Same words")]
  fromDesk.reconcile(HOLDER, both)
  expect(fromDesk.shown(HOLDER, both).comments.map((comment) => comment.id)).toEqual(["bc-pad-1", "bc-desk-1"])
  expect(fromDesk.shown(HOLDER, both).marks.size).toBe(0)
})

test("a slow first comment does not hold the second: both go at once and each lands on its own", async () => {
  const { port, calls } = heldPort()
  const { outbox } = outboxOver(port)
  outbox.add(HOLDER, { ...at, target, body: "Slow" }, 3, AT)
  outbox.add(HOLDER, { ...at, target, body: "Quick" }, 3, AT)
  expect(calls.map((call) => (call.input as { body: string }).body)).toEqual(["Slow", "Quick"])
  calls[1]!.answer.resolve({ comment: "bc-2" })
  await settle()
  const real = [landed("bc-2", "Quick")]
  outbox.reconcile(HOLDER, real)
  const shown = outbox.shown(HOLDER, real)
  expect(shown.comments.map((comment) => comment.id)).toEqual(["bc-2", "bc-1"])
  expect(shown.marks.get("bc-1")?.phase).toBe("going")
  expect(shown.marks.has("bc-2")).toBe(false)
})

test("a failed comment stays shown with its error, and Retry sends the same words under the same id", async () => {
  const { port, calls } = heldPort()
  const { outbox } = outboxOver(port)
  const key = outbox.add(HOLDER, { ...at, target, body: "Stays" }, 3, AT)
  calls[0]!.answer.reject(new Error('The machine "brian_theoai_ai@dev-brian" is unreachable.'))
  await settle()
  expect(outbox.shown(HOLDER, []).marks.get("bc-1")).toEqual({ phase: "failed", error: 'The machine "brian_theoai_ai@dev-brian" is unreachable.', key, kind: "add" })
  expect(outbox.shown(HOLDER, []).comments.map((comment) => comment.body)).toEqual(["Stays"])
  outbox.retry(key)
  expect(calls[1]!.input).toEqual(calls[0]!.input)
  expect(outbox.shown(HOLDER, []).marks.get("bc-1")?.phase).toBe("going")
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
    return { comment: (body as { id: string }).id }
  }
  const ports = wireVerbs(call, createRideOut({ clock, mintInvocationId: () => `inv-${++minted}` }))
  const { outbox } = outboxOver(ports.boardComments)
  const key = outbox.add(HOLDER, { ...at, target, body: "Late" }, 3, AT)
  for (let rung = 0; rung < 40 && outbox.shown(HOLDER, []).marks.get("bc-1")?.phase === "going"; rung += 1) {
    await clock.next()
    await settle()
  }
  expect(outbox.shown(HOLDER, []).marks.get("bc-1")?.phase).toBe("failed")
  isAway = false
  outbox.retry(key)
  await settle()
  expect(new Set(bodies.map((body) => body.invocationId))).toEqual(new Set([key]))
  expect(new Set(bodies.map((body) => body.id))).toEqual(new Set(["bc-1"]))
  const real = [landed("bc-1", "Late")]
  outbox.reconcile(HOLDER, real)
  expect(outbox.shown(HOLDER, real).comments.map((comment) => comment.id)).toEqual(["bc-1"])

  outbox.add(HOLDER, { ...at, target, body: "Landed while away" }, 3, AT)
  isAway = true
  for (let rung = 0; rung < 40 && outbox.shown(HOLDER, real).marks.get("bc-2")?.phase === "going"; rung += 1) {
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
  outbox.reply(HOLDER, { ...at, comment: "bc-1", body: "The heading." }, [sent], AT)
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
  const sending = outbox.send(HOLDER, { ...at, to: "sess-plan", comments: ["bc-1"] }, AT)
  expect(outbox.shown(HOLDER, drafts).comments.map((comment) => comment.state)).toEqual(["sent", "draft"])
  calls[0]!.answer.reject(new Error("The session \"sess-plan\" is archived."))
  await expect(sending).rejects.toThrow("archived")
  const shown = outbox.shown(HOLDER, drafts)
  expect(shown.comments.map((comment) => comment.state)).toEqual(["draft", "draft"])
  expect(shown.sendFailure).toMatchObject({ phase: "failed", error: "The session \"sess-plan\" is archived." })
})

test("two identical replies sent quickly are two replies: each goes under its own invocation id and each stands until its own reply lands", async () => {
  const applied: string[] = []
  const call: ProcedureCall = async (_name, body) => {
    applied.push((body as { invocationId: string }).invocationId)
    return null
  }
  const ports = wireVerbs(call, createRideOut({ clock: testClock({ startsAt: 0 }), mintInvocationId: () => "inv-ride" }))
  const { outbox } = outboxOver(ports.boardComments)
  const sent = landed("bc-1", "Shorter", { state: "sent", to: "sess-plan", sentAt: "2026-10-15T15:30:00.000Z" })
  outbox.reply(HOLDER, { ...at, comment: "bc-1", body: "ok" }, [sent], AT)
  outbox.reply(HOLDER, { ...at, comment: "bc-1", body: "ok" }, [sent], AT)
  await settle()
  expect(new Set(applied).size).toBe(2)
  const once = { ...sent, replies: [{ author: "user" as const, body: "ok", at: AT }] }
  outbox.reconcile(HOLDER, [once])
  expect(outbox.shown(HOLDER, [once]).comments[0]!.replies?.map((reply) => reply.body)).toEqual(["ok", "ok"])
  const twice = { ...sent, replies: [...once.replies, { author: "user" as const, body: "ok", at: AT }] }
  outbox.reconcile(HOLDER, [twice])
  expect(outbox.shown(HOLDER, [twice]).comments[0]!.replies).toHaveLength(2)
})

test("a Retry after a refusal goes under a fresh invocation id, so the daemon judges the words anew, while a Retry after the machine stayed away keeps its id", async () => {
  const bodies: Array<{ invocationId: string }> = []
  let answer: () => unknown = () => { throw new Error("The board \"plan\" holds no shape \"note\".") }
  const call: ProcedureCall = async (_name, body) => {
    bodies.push(body as { invocationId: string })
    return answer()
  }
  const awayAtOnce: RideOut = async (attempt) => {
    try {
      return await attempt("inv-ride")
    } catch (error) {
      if (error instanceof TransientFailure) throw new SustainedAway(error.message, { cause: error })
      throw error
    }
  }
  const { outbox } = outboxOver(wireVerbs(call, awayAtOnce).boardComments)
  const key = outbox.add(HOLDER, { ...at, target, body: "Again" }, 3, AT)
  await settle()
  answer = () => { throw new TransientFailure('The machine "dev-brian" is unreachable.') }
  outbox.retry(key)
  await settle()
  answer = () => ({ comment: "bc-1" })
  outbox.retry(key)
  await settle()
  const [refused, judgedAnew, afterAway] = bodies.map((body) => body.invocationId)
  expect(judgedAnew).not.toBe(refused)
  expect(afterAway).toBe(judgedAnew)
})
