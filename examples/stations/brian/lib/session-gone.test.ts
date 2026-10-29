import { expect, test } from "bun:test"

import { drawUnlessGone, type SessionAwait } from "./session-gone"

const stillHere: SessionAwait = async () => ({ kind: "timeout" }) as Awaited<ReturnType<SessionAwait>>

test("a draw refused because the station was reloaded is skipped, not a refusal: the new activation draws the card", async () => {
  const retired = () => Promise.reject(new Error('The station "prs" was reloaded; this handle belongs to a retired activation.'))
  expect(await drawUnlessGone(stillHere, "sess-a", retired)).toEqual({ kind: "skipped" })
})

test("a draw the daemon refuses for any other reason is still a refusal naming the session", async () => {
  const refused = () => Promise.reject(new Error("The card is too large."))
  expect(await drawUnlessGone(stillHere, "sess-a", refused)).toEqual({ kind: "refused", words: "Could not draw the worker card of sess-a: The card is too large." })
})
