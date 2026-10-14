import { expect, test } from "bun:test"

import { handOf, speakerOf } from "./caller"

const sessions = [{ id: "own-worker" }]

test("an agent that is none of the station's own sessions reached a delegable action only by the person's grant, so it is the person's hand", () => {
  expect(handOf({ kind: "agent", sessionId: "day-assistant" }, sessions)).toEqual({ kind: "user" })
  expect(handOf({ kind: "agent", sessionId: "own-worker" }, sessions)).toEqual({ kind: "agent", sessionId: "own-worker" })
  expect(handOf({ kind: "user" }, sessions)).toEqual({ kind: "user" })
})

test("an agent speaks under its callsign, or its session id when this station does not hold it; the person speaks as the person", () => {
  const named = [{ id: "own-worker", callsign: "amber-otter" }]
  expect(speakerOf({ kind: "agent", sessionId: "own-worker" }, named)).toEqual({ by: "agent", callsign: "amber-otter" })
  expect(speakerOf({ kind: "agent", sessionId: "sess-elsewhere" }, named)).toEqual({ by: "agent", callsign: "sess-elsewhere" })
  expect(speakerOf({ kind: "user" }, named)).toEqual({ by: "user" })
})
