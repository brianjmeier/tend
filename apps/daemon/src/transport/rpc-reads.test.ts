import { expect, test } from "bun:test"
import { retriesAcrossReconnect } from "./rpc-reads"

test("a stop is retried across a reconnect, like reads; an ordinary write is not", () => {
  expect(retriesAcrossReconnect("sessions.recall", { id: "session-remote" })).toBe(true)
  expect(retriesAcrossReconnect("sessions.archived", {})).toBe(true)
  expect(retriesAcrossReconnect("sessions.prompt", { id: "session-remote" })).toBe(false)
})
