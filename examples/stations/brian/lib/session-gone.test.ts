import { expect, test } from "bun:test"

import { drawUnlessGone, runningOrUnread, type SessionAwait } from "./session-gone"

const stillHere: SessionAwait = async () => ({ kind: "timeout" }) as Awaited<ReturnType<SessionAwait>>

test("a draw refused because the station was reloaded is skipped, not a refusal: the new activation draws the card", async () => {
  const retired = () => Promise.reject(new Error('The station "fixers" was reloaded; this handle belongs to a retired activation.'))
  expect(await drawUnlessGone(stillHere, "sess-a", retired)).toEqual({ kind: "skipped" })
})

test("a draw the daemon refuses for any other reason is still a refusal naming the session", async () => {
  const refused = () => Promise.reject(new Error("The card is too large."))
  expect(await drawUnlessGone(stillHere, "sess-a", refused)).toEqual({ kind: "refused", words: "Could not draw the worker card of sess-a: The card is too large." })
})

test("a lane whose wait times out is not running; one whose wait cannot be read counts as running, so nothing is taken from it", async () => {
  expect(await runningOrUnread(stillHere, "sess-a")).toBe(false)
  expect(await runningOrUnread((async () => ({ kind: "session", state: "running" })) as unknown as SessionAwait, "sess-a")).toBe(true)
  expect(await runningOrUnread(() => Promise.reject(new Error("no such session")), "sess-a")).toBe(true)
})
