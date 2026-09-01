import { expect, test } from "bun:test"

import { isDaemonMachineId, isRemoteMachineId } from "./machine-id"

test("one machine-id grammar distinguishes the local daemon from SSH identities", () => {
  expect(isDaemonMachineId("local")).toBe(true)
  expect(isRemoteMachineId("local")).toBe(false)

  for (const value of [
    "brian@dev.internal",
    "build_user@10.0.0.4:2222",
    `${"u".repeat(64)}@${"h".repeat(255)}`,
  ]) {
    expect(isDaemonMachineId(value)).toBe(true)
    expect(isRemoteMachineId(value)).toBe(true)
  }

  for (const value of [
    "",
    "brian",
    "@dev.internal",
    "brian@",
    "brian@-dev.internal",
    "brian@dev internal",
    "brian@dev.internal\n--phone-home-machine-id=attacker@elsewhere",
    `${"u".repeat(65)}@dev.internal`,
    `brian@${"h".repeat(256)}`,
  ]) {
    expect(isDaemonMachineId(value)).toBe(false)
    expect(isRemoteMachineId(value)).toBe(false)
  }
})
