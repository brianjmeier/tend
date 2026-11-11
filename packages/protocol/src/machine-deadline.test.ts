import { describe, expect, test } from "bun:test"

import { machineDeadlineMessage, refusalForPerson } from "./machine-deadline"

describe("a refusal shown to a person", () => {
  test("a machine's missed deadline is said in plain words, without the agent's retry instruction", () => {
    expect(refusalForPerson(machineDeadlineMessage("brian@dev-brian", "board.patch", 5_000)))
      .toBe("brian@dev-brian didn't answer in time; the change may still land.")
  })

  test("any other refusal is the daemon's sentence unchanged", () => {
    expect(refusalForPerson('The session "sess-plan" does not exist.')).toBe('The session "sess-plan" does not exist.')
  })
})
