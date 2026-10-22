import { expect, test } from "bun:test"
import { CREDENTIAL_CANNOT_REACH, isCredentialRefusal, sessionInOtherStation, sessionNotRunning } from "./station-refusals"

test("a session held by another station or stopped on this daemon is a credential refusal, read back from its sentence alone", () => {
  expect(isCredentialRefusal(new Error(CREDENTIAL_CANNOT_REACH))).toBe(true)
  expect(isCredentialRefusal(new Error(sessionInOtherStation("sess-1", "planner", "workers")))).toBe(true)
  expect(isCredentialRefusal(new Error(sessionNotRunning("sess-1").message))).toBe(true)
  expect(isCredentialRefusal(new Error('The session "sess-1" does not exist.'))).toBe(false)
})
