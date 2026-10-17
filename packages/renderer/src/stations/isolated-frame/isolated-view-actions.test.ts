import { expect, test } from "bun:test"

import { testClock } from "../../../../protocol/src/test-clock"
import { UNREACHABLE_AFTER_MS } from "../../../../protocol/src/connection-state"
import { createIsolatedViewActions, ISOLATED_ACTION_TIMEOUT_MS } from "./isolated-view-actions"

const channel = () => {
  const posted: unknown[] = []
  const clock = testClock({ startsAt: 0 })
  const actions = createIsolatedViewActions({
    post: message => { posted.push(message); return true },
    timers: clock.timers,
    timeoutMs: ISOLATED_ACTION_TIMEOUT_MS,
  })
  return { actions, posted, clock }
}

test("a frame presses its own station's action without naming it", async () => {
  const { actions, posted } = channel()
  const answer = actions.dispatch("refresh", { page: 1 })
  expect(posted).toEqual([{ kind: "action", id: 1, name: "refresh", input: { page: 1 } }])
  actions.receive({ kind: "action-result", id: 1, result: { ok: true } })
  expect(await answer).toEqual({ ok: true })
})

test("a frame presses another station's action by naming it", async () => {
  const { actions, posted } = channel()
  const answer = actions.dispatchStation("prs", "refresh", { page: 2 })
  expect(posted).toEqual([{ kind: "action", id: 1, name: "refresh", stationId: "prs", input: { page: 2 } }])
  actions.receive({ kind: "action-result", id: 1, result: { ok: true } })
  expect(await answer).toEqual({ ok: true })
})

test("a name that is not a station id is refused before anything is sent", async () => {
  const { actions, posted } = channel()
  const good = actions.dispatch("refresh", { page: 1 })
  expect(posted).toHaveLength(1)
  await expect(actions.dispatchStation("not a station", "refresh", {})).rejects.toThrow("The name an isolated view pressed is not a station id.")
  expect(posted).toHaveLength(1)
  expect(posted[0]).toEqual({ kind: "action", id: 1, name: "refresh", input: { page: 1 } })
  actions.receive({ kind: "action-result", id: 1, result: {} })
  await good
})

test("a result answers the press and a refusal carries the parent's words", async () => {
  const { actions } = channel()
  const answered = actions.dispatch("read", {})
  actions.receive({ kind: "action-result", id: 1, result: { value: 7 } })
  expect(await answered).toEqual({ value: 7 })
  const refused = actions.dispatch("write", {})
  actions.receive({ kind: "action-error", id: 2, message: "The station refused this." })
  await expect(refused).rejects.toThrow("The station refused this.")
})

test("a refusal without the parent's words falls back to action failed", async () => {
  const { actions } = channel()
  const refused = actions.dispatch("write", {})
  actions.receive({ kind: "action-error", id: 1, message: 404 })
  await expect(refused).rejects.toThrow("Action failed.")
})

test("an answer nobody is waiting for is left to the entry", () => {
  const { actions, posted } = channel()
  expect(actions.receive({ kind: "action-result", id: 1, result: {} })).toBe(false)
  expect(actions.receive({ kind: "update", appearance: "dark" })).toBe(false)
  expect(actions.receive(null)).toBe(false)
  expect(posted).toHaveLength(0)
})

test("a press that is never answered outlasts the ride-out, then gives up and tells the host it gave up", async () => {
  const { actions, posted, clock } = channel()
  let state = "pending"
  const press = actions.dispatch("slow", {})
  void press.then(() => { state = "resolved" }, () => { state = "rejected" })
  await clock.advance(UNREACHABLE_AFTER_MS + 15_000)
  expect(state).toBe("pending")
  await clock.advance(ISOLATED_ACTION_TIMEOUT_MS - UNREACHABLE_AFTER_MS - 15_000 - 1)
  expect(state).toBe("pending")
  await clock.advance(1)
  expect(state).toBe("rejected")
  await expect(press).rejects.toThrow("The isolated view action did not answer in time.")
  expect(posted[1]).toEqual({ kind: "action-abandoned", id: 1 })
  const later = actions.dispatch("again", {})
  expect(posted).toHaveLength(3)
  actions.receive({ kind: "action-result", id: 2, result: {} })
  await later
})

test("the channel holds eight presses and refuses the ninth", async () => {
  const { actions, posted } = channel()
  for (let index = 0; index < 8; index += 1) actions.dispatch("press", { index })
  expect(posted).toHaveLength(8)
  await expect(actions.dispatch("press", { index: 8 })).rejects.toThrow("The isolated view action channel is unavailable.")
  expect(posted).toHaveLength(8)
})

test("a channel with no port refuses a press and sends nothing", async () => {
  const posted: unknown[] = []
  let blocked = true
  const clock = testClock({ startsAt: 0 })
  const actions = createIsolatedViewActions({
    post: message => { if (blocked) return false; posted.push(message); return true },
    timers: clock.timers,
    timeoutMs: ISOLATED_ACTION_TIMEOUT_MS,
  })
  await expect(actions.dispatch("refresh", {})).rejects.toThrow("The isolated view action channel is unavailable.")
  expect(posted).toHaveLength(0)
  blocked = false
  const later = actions.dispatch("refresh", {})
  expect(posted).toEqual([{ kind: "action", id: 1, name: "refresh", input: {} }])
  actions.receive({ kind: "action-result", id: 1, result: {} })
  await later
})

test("the two hundred fifty-seventh press is refused", async () => {
  const { actions, posted } = channel()
  for (let index = 0; index < 256; index += 1) {
    const press = actions.dispatch("press", { index })
    actions.receive({ kind: "action-result", id: index + 1, result: {} })
    await press
  }
  expect(posted).toHaveLength(256)
  await expect(actions.dispatch("press", { index: 256 })).rejects.toThrow("The isolated view action channel is unavailable.")
})
