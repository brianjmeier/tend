import { expect, test } from "bun:test"
import { agentCaller } from "tend/testing"

import { handOf, speakerOf } from "./caller"

const sessions = [{ id: "own-worker" }]

test("an agent that is none of the station's own sessions reached a delegable action only by the person's grant, so it is the person's hand", () => {
  expect(handOf(agentCaller("day-assistant"), sessions)).toEqual({ kind: "user" })
  expect(handOf(agentCaller("own-worker"), sessions)).toEqual({ kind: "agent", sessionId: "own-worker" })
  expect(handOf({ kind: "user" }, sessions)).toEqual({ kind: "user" })
})

test("an agent speaks under the callsign the daemon stamped on its call, held here or not; the person speaks as the person", () => {
  expect(speakerOf({ kind: "agent", sessionId: "sess-elsewhere", callsign: "amber-otter" })).toEqual({ by: "agent", callsign: "amber-otter", sessionId: "sess-elsewhere", brian: null })
  expect(speakerOf({ kind: "user" })).toEqual({ by: "user" })
})
