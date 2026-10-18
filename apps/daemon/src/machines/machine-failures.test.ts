import { expect, test } from "bun:test"

import { failureDetail, MachineUnavailable, PublicationAuthorityBusy } from "./machine-failures"

test("an unreachable machine or a busy publication authority is told as one line, and any other failure keeps its stack", () => {
  const preparation = new Error("The managed persistent phone preparation is unavailable.")
  expect(failureDetail(new MachineUnavailable({ machineId: "brian@dev.internal", cause: preparation })))
    .toBe('The machine "brian@dev.internal" is unreachable. The managed persistent phone preparation is unavailable.')
  expect(failureDetail(new MachineUnavailable({ machineId: "brian@dev.internal", reason: "auth-required" })))
    .toBe('The machine "brian@dev.internal" is unreachable. (auth-required)')
  expect(failureDetail(new PublicationAuthorityBusy())).toBe("Publication authority reconciliation is busy; retry.")
  const unexpected = new TypeError("undefined is not a function")
  expect(failureDetail(unexpected)).toBe(unexpected)
})

test("a machine refusal whose cause is an aggregate names each member", () => {
  const both = new AggregateError([new Error("the transient stop failed"), new Error("the ssh join timed out")], "Transient stop and SSH join both failed.")
  expect(failureDetail(new MachineUnavailable({ machineId: "brian@dev.internal", cause: both })))
    .toBe('The machine "brian@dev.internal" is unreachable. Transient stop and SSH join both failed.\n    the transient stop failed\n    the ssh join timed out')
})
