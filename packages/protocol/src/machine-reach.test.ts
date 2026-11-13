import { expect, test } from "bun:test"

import { decodeMachinesOutOfReach } from "./machine-reach"

const refuse = (why: string): never => { throw new Error(why) }

const devBrian = {
  machineId: "brian_theoai_ai@dev-brian",
  label: "dev-brian",
  since: "2026-11-13T21:56:00.000Z",
  cause: "its Tend service has settings this build doesn't recognise",
  alerting: true,
}

test("the machines out of reach decode as the daemon wrote them", () => {
  expect(decodeMachinesOutOfReach([devBrian], "machinesOutOfReach", refuse)).toEqual([devBrian])
})

test.each([
  ["not a list", devBrian],
  ["a missing cause", [{ ...devBrian, cause: undefined }]],
  ["an unknown key", [{ ...devBrian, attempts: 3 }]],
  ["a since that is not a time", [{ ...devBrian, since: "yesterday-ish" }]],
  ["an alerting that is not a boolean", [{ ...devBrian, alerting: "yes" }]],
  ["an empty cause", [{ ...devBrian, cause: "" }]],
])("a bad shape is refused: %s", (_name, value) => {
  expect(() => decodeMachinesOutOfReach(value, "machinesOutOfReach", refuse)).toThrow()
})
