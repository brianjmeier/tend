import { expect, test } from "bun:test"

import { emptyMemory, isStalled, type Question, type Session } from "./memory"
import { quitsSince, withRoster } from "./roster"

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const session = (over: Partial<Session> = {}): Session => ({
  id: "conversation", running: true, heldBy: null, checkout: "/checkout", startedAt: 0, lastActiveAt: 0, ...over,
})
const memory = (standing: Session) => ({ ...emptyMemory<null, "fix">(), sessions: { fix: standing } })

test("a conversation resumed after resting gets a fresh watchdog deadline", () => {
  const standing = memory(session({ running: false }))
  const resumed = withRoster(standing, [session({ lastActiveAt: 24 * HOUR })], true)
  expect(isStalled(resumed.sessions.fix!, 24 * HOUR + MINUTE)).toBe(false)
  expect(resumed.sessions.fix!.reported).toBe(false)
})

test("fresh input resets the deadline even when the roster missed the idle interval", () => {
  const standing = memory(session({ inputRevision: 4, reported: true }))
  const resumed = withRoster(standing, [session({ inputRevision: 5, lastActiveAt: 24 * HOUR })], true)
  expect(isStalled(resumed.sessions.fix!, 24 * HOUR + MINUTE)).toBe(false)
  expect(resumed.sessions.fix).toMatchObject({ inputRevision: 5, reported: false })
})

test("old saved lane timing is baselined once when its input revision is first observed", () => {
  const resumed = withRoster(memory(session()), [session({ inputRevision: 28, lastActiveAt: 24 * HOUR })], true)
  expect(isStalled(resumed.sessions.fix!, 24 * HOUR + MINUTE)).toBe(false)
  const stillRunning = withRoster(resumed, [session({ inputRevision: 28, lastActiveAt: 26 * HOUR })], true)
  expect(isStalled(stillRunning.sessions.fix!, 26 * HOUR + MINUTE)).toBe(true)
})

test("ordinary activity preserves both the continuous-run ceiling and the silence limit", () => {
  const standing = memory(session({ inputRevision: 4 }))
  const active = withRoster(standing, [session({ inputRevision: 4, lastActiveAt: 2 * HOUR })], true)
  expect(isStalled(active.sessions.fix!, 2 * HOUR + MINUTE)).toBe(true)
  const silent = withRoster(standing, [session({ inputRevision: 4 })], true)
  expect(isStalled(silent.sessions.fix!, 21 * MINUTE)).toBe(true)
})

test("new input starts its silence budget at observation even when the program status has not changed", () => {
  const resumed = withRoster(memory(session({ inputRevision: 4 })), [session({ inputRevision: 5 })], true, 24 * HOUR)
  expect(isStalled(resumed.sessions.fix!, 24 * HOUR + MINUTE)).toBe(false)
})

test("a filed report's remaining output belongs to its current turn", () => {
  const standing = memory(session({ running: false, reported: true, inputRevision: 4 }))
  const stillSpeaking = withRoster(standing, [session({ inputRevision: 4, lastActiveAt: MINUTE })], true)
  expect(stillSpeaking.sessions.fix).toMatchObject({ startedAt: 0, reported: true })
})

test("input admitted before the program starts still establishes the new deadline", () => {
  const admitted = withRoster(memory(session({ running: false, inputRevision: 4 })), [session({ running: false, inputRevision: 5 })], true, 24 * HOUR)
  const running = withRoster(admitted, [session({ inputRevision: 5 })], true, 24 * HOUR + MINUTE)
  expect(isStalled(running.sessions.fix!, 24 * HOUR + 2 * MINUTE)).toBe(false)
})

const QUESTION: Question = { text: "Do you want me to fix them?", options: [] }

test("an answer typed into the asking worker's conversation retires its question", () => {
  const asked = { ...memory(session({ running: false, inputRevision: 4 })), question: QUESTION }
  const answered = withRoster(asked, [session({ inputRevision: 5 })], true, HOUR)
  expect(answered.question).toBeNull()
})

test("a question stands while its worker has heard nothing new", () => {
  const asked = { ...memory(session({ running: false, inputRevision: 4 })), question: QUESTION }
  const idle = withRoster(asked, [session({ running: false, inputRevision: 4, lastActiveAt: HOUR })], true, HOUR)
  expect(idle.question).toEqual(QUESTION)
})

test("input to another lane's worker leaves the asking worker's question standing", () => {
  const asked = {
    ...emptyMemory<null, "fix" | "review">(),
    sessions: { fix: session({ running: false, inputRevision: 4, lastActiveAt: HOUR }), review: session({ id: "reviewer", running: false, inputRevision: 1 }) },
    question: QUESTION,
  }
  const roster = [session({ running: false, inputRevision: 4, lastActiveAt: HOUR }), session({ id: "reviewer", inputRevision: 2 })]
  expect(withRoster(asked, roster, true, 2 * HOUR).question).toEqual(QUESTION)
})

test("a refused or slow abort cannot masquerade as newly admitted work", () => {
  const stopped = memory(session({ running: false, inputRevision: 4 }))
  const stillRunning = withRoster(stopped, [session({ inputRevision: 4, lastActiveAt: 24 * HOUR })], true, 24 * HOUR)
  expect(isStalled(stillRunning.sessions.fix!, 24 * HOUR + MINUTE)).toBe(true)
})

test("a session whose program waits for memory is still working: not quit, spared the silence limit, but stalled past the two-hour ceiling", () => {
  const working = withRoster(memory(session({ startedAt: HOUR, lastActiveAt: HOUR })), [session({ startedAt: HOUR, lastActiveAt: HOUR })], true, HOUR)
  const waiting = withRoster(working, [session({ running: false, startedAt: HOUR, lastActiveAt: HOUR, waitingForMemory: true })], true, 2 * HOUR)
  expect(waiting.sessions.fix).toMatchObject({ running: true, waitingForMemory: true })
  expect(quitsSince(working, waiting, () => true)).toEqual([])
  expect(isStalled(waiting.sessions.fix!, 3 * HOUR - MINUTE)).toBe(false)
  expect(isStalled(waiting.sessions.fix!, 3 * HOUR + MINUTE)).toBe(true)
  const started = withRoster(waiting, [session({ startedAt: 2 * HOUR, lastActiveAt: 2 * HOUR })], true, 2 * HOUR)
  expect(started.sessions.fix).not.toHaveProperty("waitingForMemory")
  expect(isStalled(started.sessions.fix!, 2 * HOUR + 10 * MINUTE)).toBe(false)
})

test("a session waiting for an agent to come back is still working: not quit, and never stalled", () => {
  const working = withRoster(memory(session({ lastActiveAt: HOUR })), [session({ lastActiveAt: HOUR })], true, HOUR)
  const waiting = withRoster(working, [session({ running: false, lastActiveAt: HOUR, waitingForAgent: true })], true, 2 * HOUR)
  expect(waiting.sessions.fix).toMatchObject({ running: true, waitingForAgent: true })
  expect(quitsSince(working, waiting, () => true)).toEqual([])
  expect(isStalled(waiting.sessions.fix!, 9 * HOUR)).toBe(false)
  const back = withRoster(waiting, [session({ lastActiveAt: 9 * HOUR })], true, 9 * HOUR)
  expect(back.sessions.fix).not.toHaveProperty("waitingForAgent")
  expect(isStalled(back.sessions.fix!, 9 * HOUR + 10 * MINUTE)).toBe(false)
  const quit = withRoster(back, [session({ running: false, lastActiveAt: 9 * HOUR })], true, 10 * HOUR)
  expect(quitsSince(back, quit, () => true).map(([lane]) => lane)).toEqual(["fix"])
})

test("a lane remembered without its clone learns it from the roster, and an empty roster checkout never erases one", () => {
  const launched = withRoster(memory(session({ checkout: "" })), [session({ checkout: "/clones/brian/the-3820" })], true)
  expect(launched.sessions.fix!.checkout).toBe("/clones/brian/the-3820")
  const kept = withRoster(launched, [session({ checkout: "" })], true)
  expect(kept.sessions.fix!.checkout).toBe("/clones/brian/the-3820")
})

test("a worker whose card the daemon refused to draw keeps that refusal on its session, apart from the subject's action error, and stays on the lane", () => {
  const synced = withRoster(memory(session()), [session({ cardRefused: "Could not draw the worker card of conversation: the board is full." })], true)
  expect(synced.actionError).toBeNull()
  expect(synced.sessions.fix).toMatchObject({ id: "conversation", running: true, cardRefused: "Could not draw the worker card of conversation: the board is full." })
})

test("a card refused on one roster and drawn on the next leaves no card error behind", () => {
  const refused = withRoster(memory(session()), [session({ cardRefused: "Could not draw the worker card of conversation: the board is full." })], true)
  const clean = withRoster(refused, [session()], true)
  expect(clean.actionError).toBeNull()
  expect(clean.sessions.fix).not.toHaveProperty("cardRefused")
})

test("a refused card's session that leaves the roster carries no card error off the board", () => {
  const refused = withRoster(memory(session()), [session({ cardRefused: "Could not draw the worker card of conversation: the board is full." })], true)
  const gone = withRoster(refused, [], true)
  expect(gone.sessions.fix).toMatchObject({ offBoard: true })
  expect(gone.sessions.fix).not.toHaveProperty("cardRefused")
})

test("a roster with every card drawn leaves the subject's own action error as it stood", () => {
  const standing = { ...memory(session()), actionError: "Could not convert #4 to draft: no." }
  expect(withRoster(standing, [session()], true).actionError).toBe("Could not convert #4 to draft: no.")
})
