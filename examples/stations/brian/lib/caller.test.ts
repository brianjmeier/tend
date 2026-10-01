import { expect, test } from "bun:test"

import { handOf } from "./caller"

const sessions = [{ id: "own-worker" }]

test("an agent that is none of the station's own sessions reached a delegable action only by the person's grant, so it is the person's hand", () => {
  expect(handOf({ kind: "agent", sessionId: "day-assistant" }, sessions)).toEqual({ kind: "user" })
  expect(handOf({ kind: "agent", sessionId: "own-worker" }, sessions)).toEqual({ kind: "agent", sessionId: "own-worker" })
  expect(handOf({ kind: "user" }, sessions)).toEqual({ kind: "user" })
})
