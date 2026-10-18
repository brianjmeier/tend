import { afterEach, expect, test } from "bun:test"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { createPageCaptures } from "./page-captures"

const LISTEN_MS = 20_000
const ANSWER_MS = 4_000
const GRACE_MS = 2_000
const shot = { png: "iVBORw0KGgo=", width: 744, height: 900, revision: 7 }
const runtimes: ReturnType<typeof createDaemonRuntime>[] = []

afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.dispose()
})

const world = () => {
  const clock = testClock({ startsAt: 0 })
  const runtime = createDaemonRuntime()
  runtimes.push(runtime)
  let minted = 0
  const captures = createPageCaptures({ scope: runtime.scope("services"), clock, mintId: () => `ask-${++minted}`, listenMs: LISTEN_MS, answerMs: ANSWER_MS, graceMs: GRACE_MS })
  return { clock, captures }
}

const plan = { session: "sess-plan" }

test("with no app holding the board, a capture answers nothing at once and arms no wait", async () => {
  const { clock, captures } = world()
  expect(await captures.capture(plan, "plan", 7, ["doc"])).toEqual(new Map())
  expect(clock.armed()).toBe(0)
})

test("the app listening on the board is asked for its pages, and its answer is the capture, without pages it was not asked for", async () => {
  const { captures } = world()
  const listening = captures.listen(plan, "plan", undefined)
  const capturing = captures.capture(plan, "plan", 7, ["doc"])
  expect(await listening).toEqual({ ask: "ask-1", revision: 7, pages: ["doc"] })
  captures.answer(plan, "ask-1", { doc: shot, other: shot })
  expect(await capturing).toEqual(new Map([["doc", shot]]))
})

test("an app listening on another board, or for another holder, is not asked", async () => {
  const { captures } = world()
  const elsewhere = captures.listen(plan, "notes", undefined)
  const station = captures.listen({ station: "prs" }, "plan", undefined)
  expect(await captures.capture(plan, "plan", 7, ["doc"])).toEqual(new Map())
  await captures.stop()
  expect(await elsewhere).toBeNull()
  expect(await station).toBeNull()
})

test("an app that never answers leaves the capture empty once the answer's time is up", async () => {
  const { clock, captures } = world()
  const listening = captures.listen(plan, "plan", undefined)
  const capturing = captures.capture(plan, "plan", 7, ["doc"])
  await listening
  await clock.advance(ANSWER_MS)
  expect(await capturing).toEqual(new Map())
  captures.answer(plan, "ask-1", { doc: shot })
})

test("a listen with nothing asked ends empty; an ask in the grace before the app listens again waits for it", async () => {
  const { clock, captures } = world()
  const first = captures.listen(plan, "plan", undefined)
  await clock.advance(LISTEN_MS)
  expect(await first).toBeNull()
  const capturing = captures.capture(plan, "plan", 7, ["doc"])
  await clock.advance(GRACE_MS / 2)
  expect(await captures.listen(plan, "plan", undefined)).toEqual({ ask: "ask-1", revision: 7, pages: ["doc"] })
  captures.answer(plan, "ask-1", { doc: shot })
  expect(await capturing).toEqual(new Map([["doc", shot]]))
  await clock.advance(GRACE_MS + LISTEN_MS)
  expect(await captures.capture(plan, "plan", 7, ["doc"])).toEqual(new Map())
})

test("a listen the app gives up on ends empty, and stopping ends every listen and capture", async () => {
  const { captures } = world()
  const leaving = new AbortController()
  const left = captures.listen(plan, "plan", leaving.signal)
  leaving.abort()
  expect(await left).toBeNull()
  const waiting = captures.listen(plan, "notes", undefined)
  await captures.stop()
  expect(await waiting).toBeNull()
  expect(await captures.capture(plan, "plan", 7, ["doc"])).toEqual(new Map())
})

test("a shot of another revision than the one asked is left out, and an answer from another holder is not the answer", async () => {
  const { captures } = world()
  const listening = captures.listen(plan, "plan", undefined)
  const capturing = captures.capture(plan, "plan", 7, ["doc", "notes"])
  await listening
  captures.answer({ station: "prs" }, "ask-1", { doc: shot, notes: shot })
  captures.answer(plan, "ask-1", { doc: { ...shot, revision: 6 }, notes: shot })
  expect(await capturing).toEqual(new Map([["notes", shot]]))
})

test("every app listening on the board is asked, and the first shot of each page is kept", async () => {
  const { captures } = world()
  const one = captures.listen(plan, "plan", undefined)
  const two = captures.listen(plan, "plan", undefined)
  const capturing = captures.capture(plan, "plan", 7, ["doc", "notes"])
  expect(await one).toEqual({ ask: "ask-1", revision: 7, pages: ["doc", "notes"] })
  expect(await two).toEqual({ ask: "ask-1", revision: 7, pages: ["doc", "notes"] })
  const first = { ...shot, png: "Zmlyc3Q=" }
  captures.answer(plan, "ask-1", { doc: first })
  captures.answer(plan, "ask-1", { doc: shot, notes: shot })
  expect(await capturing).toEqual(new Map([["doc", first], ["notes", shot]]))
})

test("a capture just after the app left the board answers nothing at once", async () => {
  const { clock, captures } = world()
  const leaving = new AbortController()
  const left = captures.listen(plan, "plan", leaving.signal)
  leaving.abort()
  expect(await left).toBeNull()
  expect(await captures.capture(plan, "plan", 7, ["doc"])).toEqual(new Map())
  expect(clock.armed()).toBe(0)
})

test("a listen that leaves after its ask was delivered puts the ask back for a listener already waiting", async () => {
  const { clock, captures } = world()
  const leaving = new AbortController()
  const first = captures.listen(plan, "plan", leaving.signal)
  const capturing = captures.capture(plan, "plan", 7, ["doc"])
  expect(await first).toEqual({ ask: "ask-1", revision: 7, pages: ["doc"] })
  const waiting = captures.listen(plan, "plan", undefined)
  leaving.abort()
  expect(await waiting).toEqual({ ask: "ask-1", revision: 7, pages: ["doc"] })
  captures.answer(plan, "ask-1", { doc: shot })
  expect(await capturing).toEqual(new Map([["doc", shot]]))
  expect(clock.now()).toBe(0)
})

test("a listen that leaves after its ask was delivered leaves the ask queued for the next listener", async () => {
  const { clock, captures } = world()
  const leaving = new AbortController()
  const first = captures.listen(plan, "plan", leaving.signal)
  const capturing = captures.capture(plan, "plan", 7, ["doc"])
  await first
  leaving.abort()
  expect(await captures.listen(plan, "plan", undefined)).toEqual({ ask: "ask-1", revision: 7, pages: ["doc"] })
  captures.answer(plan, "ask-1", { doc: shot })
  expect(await capturing).toEqual(new Map([["doc", shot]]))
  expect(clock.now()).toBe(0)
})

test("a listen that leaves after it answered its ask changes nothing", async () => {
  const { captures } = world()
  const leaving = new AbortController()
  const first = captures.listen(plan, "plan", leaving.signal)
  const capturing = captures.capture(plan, "plan", 7, ["doc"])
  await first
  captures.answer(plan, "ask-1", { doc: shot })
  leaving.abort()
  expect(await capturing).toEqual(new Map([["doc", shot]]))
})
